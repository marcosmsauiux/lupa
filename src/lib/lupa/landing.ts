import { randomBytes } from 'node:crypto'
import { asset, secureHeaders } from './html'
import { loadLupaTracking } from './content'
import { allowMetaPixel, metaPixelMarkup, safeMetaPixelId } from './tracking'

function checkoutUrl() {
  return '/lupaapp/assinatura'
}

function plansMarkup() {
  const features = `<ul class="feats">
    <li><span class="lupa-plan-check">✓</span> Análise de ações e FIIs</li>
    <li><span class="lupa-plan-check">✓</span> Explicação de indicadores</li>
    <li><span class="lupa-plan-check">✓</span> Trilhas de estudos organizadas</li>
    <li><span class="lupa-plan-check">✓</span> Relatórios, fontes e anotações</li>
    <li><span class="lupa-plan-check">✓</span> Novos conteúdos e ferramentas</li>
  </ul>`
  return `<!-- PLANOS -->
<section class="sec tint" id="planos">
  <div class="wrap">
    <div class="rv lupa-plan-heading">
      <p class="eyebrow">Planos</p>
      <h2 class="big">Escolha como acessar<br><span class="accent">a Lupa.</span></h2>
      <p class="lead">O mesmo acesso completo nos dois planos. Economize no anual ou comece pelo mensal.</p>
    </div>
    <div class="plans rv d1">
      <article class="plan lupa-plan">
        <span class="tag">Plano mensal</span>
        <h3>Mensal</h3>
        <div class="price">R$ 9,97 <small>/mês</small></div>
        <div class="was">Renovação mensal automática · cancele quando quiser</div>
        ${features}
        <a class="btn" href="/api/lupa/checkout/start?plano=mensal">Assinar mensal →</a>
        <a class="lupa-plan-alt" href="/lupaapp/assinatura?plano=mensal">Ou pagar com Pix Automático</a>
      </article>
      <article class="plan lupa-plan main best">
        <span class="tag">Melhor escolha</span>
        <h3>Anual</h3>
        <div class="price">R$ 99,70 <small>/ano</small></div>
        <div class="was"><b>2 meses grátis</b> · equivale a R$ 8,31/mês</div>
        ${features}
        <a class="btn" href="/api/lupa/checkout/start?plano=anual">Assinar anual →</a>
        <span class="lupa-plan-alt">Economize R$ 19,94 por ano</span>
      </article>
    </div>
    <p class="lupa-payment-note rv d2">Pagamento processado com segurança pelo provedor. O acesso é liberado após a confirmação.</p>
  </div>
</section>`
}

export async function lupaLanding() {
  const nonce=randomBytes(18).toString('base64')
  const cta=checkoutUrl()
  const [source,tracking]=await Promise.all([asset('landing.html'),loadLupaTracking()])
  let html=source

  // Keep the supplied design intact while connecting it to the real product.
  html=html.replaceAll('<script>',`<script nonce="${nonce}">`)
  html=html.replace(
    '<a class="btn sm" href="#planos">Quero acessar</a>',
    `<div class="lupa-nav-actions"><a class="lupa-login-link" href="/lupaapp/entrar?mode=login">Entrar</a><a class="btn sm" href="${cta}">Quero acessar</a></div>`,
  )
  html=html.replaceAll(
    '<a class="btn lg" href="#planos">Quero conhecer a Lupa →</a>',
    '<a class="btn lg" href="#planos">Quero conhecer a Lupa →</a>',
  )
  html=html.replace(
    '<a href="#faq">FAQ</a>',
    '<a href="/conhecalupa/quiz">Teste rápido</a><a href="#faq">FAQ</a>',
  )
  html=html.replace(
    '<a class="btn" href="#top">Quero ser um fundador →</a>',
    `<a class="btn" href="${cta}">Assinar a Lupa →</a><a class="lupa-quiz-prompt" href="/conhecalupa/quiz">Ainda não sabe se a Lupa é para você? Faça o diagnóstico gratuito de 2 minutos →</a>`,
  )
  html=html.replace(
    '<div class="rv d3" style="margin-top:14px"><a class="btn lg" href="#planos">Quero conhecer a Lupa →</a></div>',
    '<div class="rv d3" style="margin-top:14px"><a class="btn lg" href="#planos">Quero conhecer a Lupa →</a></div>',
  )
  html=html.replace('<a href="#faq">Termos de uso</a>','<a href="/termos">Termos de uso</a>')
  html=html.replace('<a href="#faq">Política de privacidade</a>','<a href="/privacidade">Política de privacidade</a>')
  html=html.replace('<a href="#faq">Contato</a>','<a href="/ajuda">Contato</a>')
  html=html.replaceAll('conteúdos selecionados e organizados por assunto','temas organizados por assunto para buscar conteúdos no YouTube')
  html=html.replaceAll('Conteúdos selecionados para você estudar. Vídeos de profissionais reconhecidos, organizados por assunto, do básico ao avançado.','Temas organizados para você estudar com vídeos de profissionais do mercado no YouTube e avançar do básico ao aprofundamento.')
  html=html.replaceAll('Trilhas de estudos com conteúdos selecionados','Trilhas de estudos organizadas por tema')
  html=html.replace(/<!-- PLANOS -->[\s\S]*?<\/section>\s*\n\s*<!-- O QUE VOCÊ RECEBE -->/,`${plansMarkup()}\n\n<!-- O QUE VOCÊ RECEBE -->`)
  html=html.replace('</style>',`.lupa-nav-actions{display:flex;align-items:center;gap:16px}.lupa-login-link{color:#fff;font:600 .88rem "Space Grotesk",sans-serif}.lupa-login-link:hover{color:var(--accent-lt)}.lupa-quiz-prompt{display:block;margin:14px auto 0;color:#dce4ea;font-size:.9rem;text-align:center;text-decoration:underline;text-decoration-color:rgba(46,203,143,.55);text-underline-offset:4px}.lupa-quiz-prompt:hover{color:var(--accent-lt)}.plans{grid-template-columns:repeat(2,minmax(0,1fr));max-width:940px;gap:20px;align-items:stretch;margin-top:38px}.lupa-plan{position:relative;background:#fff;border:1px solid var(--line);display:flex;flex-direction:column;box-shadow:0 16px 42px rgba(16,24,40,.08)}.lupa-plan.main{box-shadow:0 30px 70px rgba(16,21,27,.22)}.lupa-plan h3{font:700 1.15rem "Space Grotesk",sans-serif;margin:2px 0 18px}.lupa-plan:not(.main) .feats li{color:var(--ink)}.lupa-plan:not(.main) .price small{color:var(--mut)}.lupa-plan .feats{flex:1}.lupa-plan-check{flex:0 0 auto;width:19px;height:19px;border-radius:50%;display:grid;place-items:center;background:var(--accent-bg);color:var(--accent);font-weight:800;font-size:.72rem;margin-top:1px}.lupa-plan-alt{display:block;text-align:center;margin-top:13px;font-size:.82rem;color:var(--mut);text-decoration:underline;text-underline-offset:3px}.lupa-plan.main .lupa-plan-alt{color:#aeb8c4}.lupa-plan:not(.main) .btn{width:100%;justify-content:center}.lupa-plan .was b{color:var(--accent-lt)}.lupa-payment-note{text-align:center;color:var(--mut);font-size:.84rem;margin-top:22px}.lupa-plan-heading{text-align:center}.lupa-plan-heading .lead{margin-left:auto;margin-right:auto}@media(max-width:820px){.plans{grid-template-columns:1fr;max-width:540px;gap:28px}}@media(max-width:520px){.lupa-nav-actions{gap:10px}.lupa-login-link{font-size:.8rem}.nav .btn.sm{padding:9px 12px}.lupa-quiz-prompt{line-height:1.5}.lupa-plan{padding:26px 22px}}</style>`)
  const pixelEnabled=tracking.landing_enabled && !!safeMetaPixelId(tracking.meta_pixel_id)
  html=html.replace('</head>',`${metaPixelMarkup(nonce,tracking,pixelEnabled)}</head>`)

  const headers=secureHeaders(nonce)
  headers['Content-Security-Policy']=headers['Content-Security-Policy'].replace("img-src 'self' data: https://img.youtube.com", "img-src 'self' data:")
  return new Response(html,{headers:allowMetaPixel(headers,pixelEnabled)})
}
