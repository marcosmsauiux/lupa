import { asset, shell } from '@/lib/lupa/html'

export const runtime='nodejs'
export async function GET() {
  return shell('Acesse sua conta',`<section class="card"><h1 id="authTitle">Entre na sua conta</h1><p class="hint">Seus estudos e análises acompanham você.</p>
  <form id="authForm"><input id="authAction" name="action" type="hidden" value="login">
  <div class="field" data-modes="signup"><label for="name">Seu nome</label><input id="name" name="name" autocomplete="name" maxlength="100"></div>
  <div class="field" data-modes="login signup recover resend"><label for="email">E-mail</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" required></div>
  <div class="field" data-modes="login signup password"><label for="password">Senha</label><div class="auth-password"><input id="password" name="password" type="password" autocomplete="current-password" maxlength="128" required><button class="auth-password-toggle" id="passwordToggle" type="button" aria-label="Mostrar senha" title="Mostrar senha" aria-controls="password" aria-pressed="false"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/><path id="passwordEyeSlash" d="m3 3 18 18" hidden/></svg></button></div><p class="where">Ao criar uma senha, use pelo menos 12 caracteres.</p></div>
  <p id="authMessage" role="status" aria-live="polite"></p><button class="btn" id="authSubmit" type="submit">Entrar</button></form>
  <div class="auth-links"><button data-mode="login">Já tenho conta</button><button data-mode="signup">Criar conta</button><button data-mode="recover">Esqueci a senha</button><button id="resendConfirmation" data-mode="resend" hidden>Reenviar confirmação</button></div>
  <p class="where">A sessão permanece neste navegador. Em aparelhos compartilhados, saia pelo Perfil ao terminar.</p></section>`,await asset('auth.js'))
}
