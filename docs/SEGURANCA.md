# Segurança

O que a Lupa guarda são anotações de estudo de uma pessoa sobre o próprio
dinheiro. O modelo inteiro parte de uma frase: **essas anotações pertencem a ela,
não a mim**, e quem garante isso é o banco, não o código da aplicação.

## Isolamento no banco

Uma tabela é alcançável pelo navegador: `lupa_state`.

```sql
grant select on public.lupa_state to authenticated;
grant insert(user_id, state, revision) on public.lupa_state to authenticated;
grant update(state, revision, updated_at) on public.lupa_state to authenticated;
```

Permissão por coluna, não por tabela. Quatro políticas comparam `user_id` com
`auth.uid()`, e `force row level security` vale também para o dono da tabela.

As outras doze tabelas têm RLS ligado, forçado e **nenhuma política**, mais
`revoke all from public, anon, authenticated`. Tabela com RLS forçado e sem
política não é "quase privada", ela é invisível: assinaturas, eventos de
pagamento, transações, overrides e auditoria só existem para a chave de serviço,
que nunca sai do servidor.

Isso é verificado contra um Postgres de verdade, não contra a intenção: o teste
em `tests/lupa/core.test.mjs` aplica a migration real no PGlite e tenta quebrar o
isolamento de fora. Leitura anônima negada, usuário A não vê nem atualiza a linha
de B, `user_id` imutável, escrita velha recusada.

## Escrita concorrente

A mesma pessoa com o aplicativo aberto no celular e no computador. Duas gravações
disputam, e a anotação da perdedora desaparece sem rastro. É perda de dado que
parece com nada.

A revisão é checada por trigger, no banco:

```sql
if new.user_id <> old.user_id or new.revision <> old.revision + 1 then
  raise exception 'invalid revision' using errcode = '23514';
end if;
```

Um update tem de ser exatamente `revision + 1`. Cliente velho recebe recusa, a
ponte recarrega, e a pessoa é avisada em vez de perder um parágrafo. O mesmo
trigger torna `user_id` imutável, então nenhum update caminha uma linha para a
conta de outra pessoa.

Tamanho também é limite de banco, não só de aplicação: `octet_length(state::text)
<= 600000` no check, com a validação da aplicação em 512 KB antes disso.

## Sessão

Cookie próprio (`lupa-auth`), `httpOnly`, `sameSite: lax`, `secure` em produção.
A renovação acontece em `src/proxy.ts`, antes de qualquer Server Component
renderizar, porque Server Component não escreve cookie: sem essa etapa a sessão
expira em uso normal, e o PWA instalado no iOS cai na tela de login sem motivo
aparente.

`authenticated()` exige `email_confirmed_at`. Conta criada e não confirmada não
abre o aplicativo.

Autenticação nunca roda com verificação de TLS desligada: `lupaClient()` recusa
subir se `NODE_TLS_REJECT_UNAUTHORIZED` estiver em `0`.

## Mutação

Toda rota de escrita passa por `mutationGuard`, que exige três coisas ao mesmo
tempo: `Origin` igual à origem canônica, `sec-fetch-site` diferente de
`cross-site` e o cabeçalho `x-lupa-request: 1`, que um formulário HTML de outro
site não consegue mandar. Mais `Content-Type: application/json`, que tira o
pedido do conjunto de requisições simples que o navegador envia sem preflight.

Corpo é lido com limite de bytes em streaming, abortando no meio da leitura, e
não depois de carregar tudo na memória.

Limite de taxa por IP e por rota, em memória, com varredura dos buckets vencidos
para não crescer sem fim em instância reaproveitada.

## Autorização do painel

```ts
if (user.app_metadata?.lupa_admin === true) return true
return allowedEmails.includes(user.email.toLowerCase())
```

A marca fica em `app_metadata`, não em `user_metadata`: a segunda é editável pelo
próprio usuário, e autorização em campo editável pelo usuário não é
autorização. A lista de e-mails em `LUPA_ADMIN_EMAILS` é a porta de entrada.

Toda ação de admin que muda acesso grava em `lupa_admin_audit_logs` com autor e
motivo. Override exige motivo com 3 caracteres no mínimo, por check do banco.

## HTML e CSP

O aplicativo é um HTML preservado, servido pelo servidor com uma ponte injetada,
que é exatamente a forma que normalmente termina em `unsafe-inline`. Aqui cada
script injetado leva um nonce por resposta, a política nomeia esse nonce, e
`script-src-attr 'none'` mata atributo de evento inline.

```
default-src 'none'; script-src 'nonce-...'; script-src-attr 'none';
connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'
```

Dado de usuário interpolado nesse HTML é escapado nas duas pontas, e o teste
alimenta `</script><script>alert(1)</script>` como nome. O teste também conta os
scripts com nonce, exige que não exista `onclick=` e roda cada bloco em
`new Function`, para erro de sintaxe falhar no teste e não no navegador.

O service worker nunca guarda resposta de API autenticada e nunca guarda
navegação, então aplicativo instalado não serve dado de uma pessoa para a sessão
seguinte.

## Cobrança

- Webhook verifica token em tempo constante sobre os bytes crus, antes de
  interpretar o JSON, e falha fechado sem segredo configurado.
- Idempotência é restrição de banco: `unique (provider, provider_event_id)`.
- Evento que não dá para atribuir a um usuário é marcado `ignored`, nunca
  descartado em silêncio.
- A rota de cron se autoprotege por `CRON_SECRET` e fica fora do proxy, porque
  não tem sessão de usuário.
- E-mail transacional é deduplicado por `dedupe_key` único: evento reprocessado
  não reenvia mensagem para o cliente.

## Dado que não é guardado

CPF e CNPJ são validados, repassados ao provedor de pagamento e esquecidos. Não
existe coluna para eles no esquema, e eles não entram em log. O modelo é passa e
descarta.

Log de erro registra código, não conteúdo: `console.error('[lupa] checkout
failed', { code })`. Nenhuma chave, nenhum token e nenhum dado pessoal vai para o
log.

## Segredos

Tudo vem de variável de ambiente, nada tem valor padrão em produção. O
repositório traz `.env.example` com os nomes e os valores vazios, e a CI falha se
um arquivo de ambiente for versionado, se um valor aparecer preenchido no
exemplo, ou se algo com cara de credencial aparecer em arquivo rastreado. A
invariante é verificada pela CI, não pela memória de quem comita.
