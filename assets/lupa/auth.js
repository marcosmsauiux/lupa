(() => {
  'use strict';
  const form=document.getElementById('authForm');
  const message=document.getElementById('authMessage');
  const modeInput=document.getElementById('authAction');
  const title=document.getElementById('authTitle');
  const submit=document.getElementById('authSubmit');
  const password=document.getElementById('password');
  const passwordToggle=document.getElementById('passwordToggle');
  const resendConfirmation=document.getElementById('resendConfirmation');
  let loginAttempts=0;
  function showPassword(visible) {
    password.type=visible?'text':'password';
    const label=visible?'Ocultar senha':'Mostrar senha';
    passwordToggle.setAttribute('aria-label',label);
    passwordToggle.setAttribute('aria-pressed',String(visible));
    passwordToggle.title=label;
    document.getElementById('passwordEyeSlash').toggleAttribute('hidden',!visible);
  }
  passwordToggle.addEventListener('click',()=>showPassword(password.type==='password'));
  const modes={login:['Entre na sua conta','Entrar'],signup:['Comece sua jornada','Criar conta'],recover:['Recupere seu acesso','Enviar link'],resend:['Confirme seu e-mail','Reenviar e-mail'],password:['Defina uma nova senha','Salvar senha']};
  function mode(value) {
    if(!Object.prototype.hasOwnProperty.call(modes,value)) value='login';
    modeInput.value=value; title.textContent=modes[value][0]; submit.textContent=modes[value][1];
    for(const el of form.querySelectorAll('[data-modes]')) {
      const show=el.dataset.modes.split(' ').includes(value);
      el.hidden=!show;
      for(const input of el.querySelectorAll('input')) {input.disabled=!show;input.required=show;}
    }
    showPassword(false);
    password.minLength=value==='login'?1:12;
    password.autocomplete=value==='login'?'current-password':'new-password';
    message.textContent='';
  }
  document.querySelectorAll('[data-mode]').forEach(button=>button.addEventListener('click',()=>mode(button.dataset.mode)));
  const query=new URLSearchParams(location.search);
  const next=query.get('next');
  mode(['login','signup','recover','resend','password'].includes(query.get('mode'))?query.get('mode'):'login');
  if(query.get('error')==='link') message.textContent='Esse link expirou ou já foi usado. Solicite outro link de recuperação.';
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    const body=Object.fromEntries(new FormData(form));
    if(body.action==='login' && next==='/lupaadmin') body.next=next;
    if(body.action==='login' && ++loginAttempts>1) resendConfirmation.hidden=false;
    submit.disabled=true; message.textContent='Aguarde…';
    try {
      const controller=typeof AbortController==='function'?new AbortController():null;
      const timeout=controller?setTimeout(()=>controller.abort(),20000):null;
      const response=await fetch('/api/lupa/auth',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Lupa-Request':'1'},body:JSON.stringify(body),...(controller?{signal:controller.signal}:{})});
      if(timeout)clearTimeout(timeout);
      const data=await response.json();
      if(!response.ok) throw new Error(data.error||'Não foi possível continuar.');
      if(data.redirect) {location.assign(data.redirect);return;}
      message.textContent=data.message;
    } catch(error) {message.textContent=error.name==='TimeoutError'?'O serviço demorou para responder. Confira a conexão e tente novamente.':error.message||'Confira a conexão e tente novamente.';}
    finally {submit.disabled=false;}
  });
})();
