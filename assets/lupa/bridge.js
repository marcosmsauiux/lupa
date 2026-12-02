/* Account-scoped persistence for the unmodified Lupa document. No auth tokens in JS. */
(() => {
  'use strict';
  const boot=window.__LUPA__;
  delete window.__LUPA__;
  let state={...boot.state}, revision=boot.revision, generation=0, savedGeneration=0;
  let timer, inFlight=null, blocked=false;
  let installPrompt=null,updateReloading=false,lastVersionCheck=0;
  const outboxKey='lupa.pending.'+boot.user.id;
  const keys=new Set(boot.keys);
  let pending=null;
  try {pending=JSON.parse(localStorage.getItem(outboxKey));} catch {}
  if(pending && pending.state && Number.isInteger(pending.revision)) {
    state=pending.state; generation=1;
    blocked=pending.revision!==revision;
  }
  function notify(text,error=false) {
    const el=document.getElementById('lupaSync'); if(!el)return;
    el.textContent=text;el.hidden=!text;el.style.color=error?'var(--bad)':'var(--mut)';
    el.dataset.error=String(error);
  }
  function checkpoint() {
    try {localStorage.setItem(outboxKey,JSON.stringify({revision,state}));}
    catch {notify('Armazenamento local indisponível. Mantenha esta aba aberta até salvar.',true);}
  }
  function parse(key,fallback) {try {return JSON.parse(state[key])??fallback;}catch{return fallback;}}
  function changed() {
    generation++;checkpoint();clearTimeout(timer);
    if(!blocked) timer=setTimeout(flush,500);
    notify(blocked?'Há alterações em outro aparelho. Exporte suas alterações antes de recarregar.':'Salvando…',blocked);
    window.dispatchEvent(new Event('lupa:change'));
  }
  window.lupaStorage={
    getItem:key=>Object.hasOwn(state,key)?state[key]:null,
    setItem(key,value){if(!keys.has(key))throw new Error('Chave inválida');value=String(value);if(state[key]===value)return;state[key]=value;changed();},
    removeItem(key){if(Object.hasOwn(state,key)){delete state[key];changed();}},
  };
  window.lupaEscape=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function flush() {
    clearTimeout(timer);timer=null;
    if(inFlight)return inFlight;
    if(blocked || generation===savedGeneration)return !blocked;
    const sending=generation;
    const payload=JSON.stringify({revision,state});
    inFlight=(async()=>{
      try {
        const response=await fetch('/api/lupa/state',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Lupa-Request':'1','X-Lupa-User':boot.user.id},body:payload,signal:AbortSignal.timeout(15000)});
        const data=await response.json();
        if(response.status===409) {blocked=true;throw new Error('Há alterações em outro aparelho. Exporte suas alterações e recarregue antes de continuar.');}
        if(response.status===401) {blocked=true;throw new Error('Entre novamente para continuar. Suas alterações estão preservadas neste navegador.');}
        if(response.status===400) {blocked=true;throw new Error(data.error);}
        if(!response.ok)throw new Error('Sem conexão com o salvamento. Tentaremos novamente.');
        revision=data.revision;savedGeneration=sending;
        if(generation===sending) {try {localStorage.removeItem(outboxKey);}catch {} notify('');}
        else checkpoint();
        window.dispatchEvent(new Event('lupa:saved'));
        return true;
      } catch(error) {
        notify(error.message||'Não foi possível salvar agora.',true);
        if(!blocked)timer=setTimeout(flush,5000);
        return false;
      } finally {inFlight=null;if(!blocked && generation!==savedGeneration && !timer)timer=setTimeout(flush,500);}
    })();
    const result=await inFlight;
    if(result && generation!==savedGeneration)return flush();
    return result;
  }
  window.addEventListener('online',()=>{if(!blocked)flush();});
  window.addEventListener('beforeinstallprompt',event=>{
    event.preventDefault();installPrompt=event;
    window.dispatchEvent(new Event('lupa:install-ready'));
  });
  window.addEventListener('appinstalled',()=>{
    installPrompt=null;window.dispatchEvent(new Event('lupa:installed'));
  });
  async function checkAppVersion() {
    if(updateReloading || document.visibilityState!=='visible' || boot.version==='development' || Date.now()-lastVersionCheck<15000)return;
    lastVersionCheck=Date.now();
    try {
      const response=await fetch('/api/app-version',{cache:'no-store',signal:AbortSignal.timeout(10000)});
      const data=await response.json();
      if(data.version && data.version!==boot.version) {
        notify('Atualizando a Lupa para a versão mais recente…');
        if(generation!==savedGeneration && !await flush())return;
        updateReloading=true;location.reload();
      }
    } catch {}
  }
  if('serviceWorker' in navigator) {
    let hadController=Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(hadController && !updateReloading){updateReloading=true;location.reload();}
      hadController=true;
    });
    window.addEventListener('load',async()=>{
      try {
        const registration=await navigator.serviceWorker.register('/lupaapp/sw.js',{scope:'/lupaapp',updateViaCache:'none'});
        await registration.update();registration.waiting?.postMessage({type:'SKIP_WAITING'});
      } catch {}
      checkAppVersion();
    });
  }
  window.addEventListener('online',checkAppVersion);
  window.addEventListener('beforeunload',event=>{if(generation!==savedGeneration){checkpoint();event.preventDefault();event.returnValue='';}});
  window.addEventListener('pagehide',()=>{if(generation!==savedGeneration)checkpoint();});
  window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden && !blocked)flush();else if(!document.hidden)checkAppVersion();});
  setInterval(checkAppVersion,60000);
  function exportBackup() {
    const blob=new Blob([JSON.stringify({exportedAt:new Date().toISOString(),state},null,2)],{type:'application/json'});
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='lupa-meus-dados.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  document.addEventListener('DOMContentLoaded',()=>{
    // Keep all four areas visible at the top as well as in the bottom navigation.
    // This also provides a reliable navigation control on desktop and in browsers
    // whose toolbar can cover the fixed bottom bar.
    const sectionNav=document.createElement('nav');
    sectionNav.id='lupaSectionNav';
    sectionNav.setAttribute('aria-label','Áreas da Lupa');
    sectionNav.innerHTML='<button type="button" data-section="analise">Análise</button><button type="button" data-section="estudos">Estudos</button><button type="button" data-section="relatorios">Relatórios</button><button type="button" data-section="perfil">Perfil</button>';
    sectionNav.style.cssText='position:sticky;top:0;z-index:49;display:none;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;width:calc(100% - 36px);max-width:524px;margin:8px auto 4px;padding:4px;background:rgba(255,255,255,.96);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);backdrop-filter:blur(10px)';
    document.querySelector('.wrap').before(sectionNav);
    const sectionButtons=[...sectionNav.querySelectorAll('button')];
    function syncSectionNav(tab='analise') {
      sectionButtons.forEach(button=>{
        const active=button.dataset.section===tab;
        button.style.cssText='min-width:0;padding:10px 4px;border:0;border-radius:9px;background:'+(active?'var(--accent)':'transparent')+';color:'+(active?'#fff':'var(--mut)')+';font:600 .78rem "IBM Plex Sans",sans-serif;cursor:pointer';
        button.setAttribute('aria-current',active?'page':'false');
      });
    }
    const desktopNav=window.matchMedia('(min-width:721px)');
    function sectionNavVisibility(){sectionNav.style.display=!document.getElementById('app').classList.contains('hide')&&desktopNav.matches?'grid':'none';}
    sectionButtons.forEach(button=>button.addEventListener('click',()=>{window.lupaShowTab(button.dataset.section);syncSectionNav(button.dataset.section);}));
    document.querySelectorAll('#nav button').forEach(button=>button.addEventListener('click',()=>syncSectionNav(button.dataset.tab)));
    new MutationObserver(sectionNavVisibility).observe(document.getElementById('app'),{attributes:true,attributeFilter:['class']});
    desktopNav.addEventListener('change',sectionNavVisibility);
    syncSectionNav();sectionNavVisibility();
    const sync=document.createElement('div');sync.id='lupaSync';sync.setAttribute('role','status');sync.setAttribute('aria-live','polite');sync.hidden=true;
    sync.style.cssText='position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:10001;background:var(--panel);box-shadow:var(--shadow);border:1px solid var(--line);border-radius:10px;padding:8px 12px;font:12px IBM Plex Sans,sans-serif;max-width:90vw;cursor:pointer';
    sync.title='Toque para exportar suas alterações';sync.addEventListener('click',()=>{
      exportBackup();
      if(blocked && confirm('Seu backup foi solicitado. Depois de guardar o arquivo, deseja carregar a versão atual da conta? As alterações locais serão substituídas.')){
        try{localStorage.removeItem(outboxKey);}catch{}
        savedGeneration=generation;location.reload();
      }
    });document.body.appendChild(sync);
    if(generation) {if(blocked)notify('Há alterações pendentes e uma versão mais recente na conta. Toque aqui para exportar antes de recarregar.',true);else flush();}
    function profile() {
      const account=parse('lupa_account_v1',{}),name=account.name||boot.user.name||'Investidor';
      document.querySelector('.pname').textContent=name;
      document.querySelector('.pmail').textContent=boot.user.email;
      document.querySelector('.avatar').textContent=name.split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase();
      const assets=parse('ativos_analises_v1',[]),watched=parse('lupa_watched_v1',{});
      const numbers=[assets.length,assets.reduce((sum,a)=>sum+a.snapshots.length,0),Object.values(watched).filter(Boolean).length];
      document.querySelectorAll('#tab-perfil .stat .n').forEach((el,i)=>{el.textContent=numbers[i]||0;});
    }
    profile();window.addEventListener('lupa:change',profile);
    let homeQueued=false;
    window.addEventListener('lupa:change',()=>{
      if(homeQueued)return;
      homeQueued=true;queueMicrotask(()=>{homeQueued=false;if(window.renderHome)window.renderHome();});
    });
    const rows=document.querySelectorAll('#tab-perfil .prow');
    rows.forEach(row=>{row.tabIndex=0;row.setAttribute('role','button');row.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();row.click();}});});
    const dialog=document.createElement('dialog');
    dialog.className='card';dialog.style.cssText='width:calc(100% - 36px);max-width:450px;color:var(--ink)';
    dialog.innerHTML='<form method="dialog"><h2>Editar perfil</h2><label for="lupaName">Seu nome</label><input id="lupaName" maxlength="100" required autocomplete="name"><p class="where">Seu e-mail identifica esta conta.</p><button class="btn" type="submit">Salvar perfil</button><button class="btn ghost" type="button" id="lupaCloseProfile">Cancelar</button></form>';
    document.body.appendChild(dialog);
    rows[0].addEventListener('click',()=>{dialog.querySelector('input').value=parse('lupa_account_v1',{}).name||boot.user.name||'';dialog.showModal();});
    dialog.querySelector('form').addEventListener('submit',event=>{const name=dialog.querySelector('input').value.trim();if(!name){event.preventDefault();return;}window.lupaStorage.setItem('lupa_account_v1',JSON.stringify({name}));});
    dialog.querySelector('#lupaCloseProfile').addEventListener('click',()=>dialog.close());
    rows[1].addEventListener('click',()=>window.lupaEditPreferences());
    rows[2].addEventListener('click',()=>{window.lupaShowTab('analise');document.getElementById('savedCard').scrollIntoView({behavior:'smooth'});});
    if(boot.communityUrl){
      const communityRow=document.createElement('a');
      communityRow.className='prow';communityRow.id='lupaCommunityRow';communityRow.href=boot.communityUrl;communityRow.target='_blank';communityRow.rel='noopener noreferrer';
      communityRow.style.textDecoration='none';communityRow.innerHTML='<span class="ic" style="color:var(--accent)">●</span><span class="t" style="color:var(--accent)">Entrar na comunidade do WhatsApp</span><span class="ch" style="color:var(--accent)">↗</span>';
      document.getElementById('aboutRow').before(communityRow);
    }
    const installStyles=document.createElement('style');
    installStyles.textContent=`
      [hidden]{display:none!important}.lupa-install{margin-top:10px;padding:20px;background:linear-gradient(145deg,#fff,#f1faf6);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow)}
      .lupa-install h3{margin:0 0 8px;font-family:"Space Grotesk",sans-serif;font-size:1.16rem}.lupa-install>p{margin:0;color:var(--mut);line-height:1.55}.pwa-benefits{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin:16px 0}.pwa-benefit{padding:10px 7px;border-radius:10px;background:#fff;border:1px solid var(--line);text-align:center;font-size:.74rem;color:var(--mut)}.pwa-benefit b{display:block;margin-bottom:3px;color:var(--ink);font-size:.8rem}
      .pwa-tabs{display:flex;gap:6px;margin:16px 0 12px;padding:4px;background:#e6eee9;border-radius:12px}.pwa-tabs button{flex:1;border:0;border-radius:9px;padding:9px;background:transparent;color:var(--mut);font:600 .84rem "IBM Plex Sans",sans-serif;cursor:pointer}.pwa-tabs button[aria-selected="true"]{background:#fff;color:var(--accent);box-shadow:0 2px 9px #102a2615}
      .pwa-tutorial{display:grid;grid-template-columns:150px 1fr;align-items:center;gap:18px}.pwa-phone{width:138px;padding:7px;border-radius:25px;background:#152b27;box-shadow:0 14px 35px #102a2630}.pwa-screen{position:relative;overflow:hidden;min-height:258px;border-radius:19px;background:#f5f5f1}.pwa-status{display:flex;justify-content:space-between;padding:8px 12px 5px;font:700 8px system-ui;color:#17332d}.pwa-browser{display:flex;align-items:center;gap:5px;margin:2px 7px;padding:6px 7px;border-radius:7px;background:#fff;color:#49615c;font:7px system-ui}.pwa-browser .url{flex:1}.pwa-target{display:grid;place-items:center;min-width:18px;height:18px;border-radius:6px;background:#d9f7eb;color:#08754f;font-size:12px;box-shadow:0 0 0 3px #25c68a55}.pwa-app-preview{display:grid;place-items:center;padding:18px 8px 10px;text-align:center;font:700 11px "Space Grotesk",sans-serif;color:#17332d}.pwa-app-preview img{width:48px;height:48px;margin-bottom:7px;border-radius:12px;box-shadow:0 5px 13px #102a2630}.pwa-demo{margin:5px 9px;padding:9px;border-radius:10px;background:#fff;box-shadow:0 5px 18px #102a2617;color:#17332d;font:8px system-ui;line-height:1.45}.pwa-demo strong{display:block;margin-bottom:4px;font-size:9px}.pwa-demo .choice{display:block;margin-top:6px;padding:6px;border-radius:6px;background:#dff8ed;color:#08754f;font-weight:700}.pwa-home{display:grid;grid-template-columns:repeat(3,1fr);gap:9px;padding:12px}.pwa-home span{display:grid;place-items:center;gap:4px;font:6px system-ui;color:#49615c}.pwa-home img{width:33px;height:33px;border-radius:9px}.pwa-step-count{margin:0 0 5px;color:var(--accent);font-size:.76rem;font-weight:700;text-transform:uppercase;letter-spacing:.06em}.pwa-step-copy h4{margin:0 0 7px;font-size:1rem}.pwa-step-copy p{margin:0;color:var(--mut);font-size:.86rem;line-height:1.5}.pwa-controls{display:flex;gap:7px;margin-top:14px}.pwa-controls button{flex:1;border:1px solid var(--line);border-radius:9px;padding:9px;background:#fff;color:var(--ink);font:600 .8rem "IBM Plex Sans",sans-serif;cursor:pointer}.pwa-controls button:last-child{background:var(--ink);border-color:var(--ink);color:#fff}.pwa-controls button:disabled{opacity:.4;cursor:default}.pwa-dots{display:flex;gap:5px;margin-top:10px}.pwa-dot{width:7px;height:7px;border-radius:50%;background:#cbd8d3}.pwa-dot.on{width:20px;border-radius:8px;background:var(--accent)}.pwa-native{width:100%;margin-top:15px}.pwa-install-status{margin-top:10px!important;color:var(--good)!important;font-weight:600}
      @media(max-width:480px){.pwa-benefits{grid-template-columns:1fr}.pwa-benefit{text-align:left}.pwa-tutorial{grid-template-columns:1fr;justify-items:center}.pwa-step-copy{width:100%}}
    `;
    document.head.appendChild(installStyles);
    const installRow=document.createElement('div');
    installRow.className='prow';installRow.id='lupaInstallRow';installRow.tabIndex=0;installRow.setAttribute('role','button');installRow.setAttribute('aria-expanded','false');installRow.setAttribute('aria-controls','lupaInstallGuide');
    installRow.innerHTML='<span class="ic">⇩</span><span class="t">Instalar a Lupa no celular</span><span class="ch">›</span>';
    const installGuide=document.createElement('section');
    installGuide.id='lupaInstallGuide';installGuide.className='lupa-install';installGuide.hidden=true;
    installGuide.innerHTML=`<h3>A Lupa pode funcionar como um app</h3>
      <p>Você pode colocar a Lupa na <b>tela inicial do celular</b>, com o ícone próprio. Depois, ela abre em uma janela de app, sem precisar procurar o site ou baixar pela loja.</p>
      <div class="pwa-benefits"><div class="pwa-benefit"><b>Ícone na tela</b>Abra com um toque</div><div class="pwa-benefit"><b>Jeito de app</b>Abre sem a barra do navegador</div><div class="pwa-benefit"><b>Mesma conta</b>Seus estudos continuam salvos</div></div>
      <div class="pwa-tabs" role="tablist" aria-label="Escolha seu celular"><button type="button" role="tab" data-os="android">Android</button><button type="button" role="tab" data-os="ios">iPhone</button></div>
      <div class="pwa-tutorial"><div class="pwa-phone" aria-label="Simulação da tela do celular"><div class="pwa-screen"><div class="pwa-status"><span>9:41</span><span>● ● ◕</span></div><div id="pwaMock"></div></div></div><div class="pwa-step-copy"><p class="pwa-step-count" id="pwaStepCount"></p><h4 id="pwaStepTitle"></h4><p id="pwaStepText"></p><div class="pwa-controls"><button type="button" id="pwaPrev">Voltar</button><button type="button" id="pwaNext">Próximo</button></div><div class="pwa-dots" id="pwaDots" aria-hidden="true"></div></div></div>
      <button class="btn pwa-native" type="button" id="pwaNativeInstall" hidden>Instalar a Lupa agora</button><p class="pwa-install-status" id="pwaInstallStatus" role="status" hidden></p>`;
    const aboutRow=document.getElementById('aboutRow');aboutRow.before(installRow,installGuide);
    const installSteps={
      android:[
        {title:'Abra a Lupa no Chrome',text:'Use o Google Chrome no Android e entre normalmente na sua conta.',mock:'<div class="pwa-browser"><span class="url">🔒 alq.app.br/lupaapp</span><span>⋮</span></div><div class="pwa-app-preview"><img src="/lupaapp/icon?size=192" alt="">Lupa<small>Análise que te ensina</small></div><div class="pwa-demo">Você já está no lugar certo. Agora vamos criar o atalho.</div>'},
        {title:'Toque no menu de três pontos',text:'No canto superior direito do Chrome, toque em ⋮ para abrir as opções.',mock:'<div class="pwa-browser"><span class="url">🔒 alq.app.br/lupaapp</span><span class="pwa-target">⋮</span></div><div class="pwa-app-preview"><img src="/lupaapp/icon?size=192" alt="">Lupa</div><div class="pwa-demo"><strong>Menu do Chrome</strong>Nova guia<br>Histórico<br><span class="choice">Instalar app</span></div>'},
        {title:'Escolha “Instalar app”',text:'Em alguns aparelhos aparece “Adicionar à tela inicial”. As duas opções colocam a Lupa na sua tela.',mock:'<div class="pwa-browser"><span class="url">Menu do Chrome</span><span>×</span></div><div class="pwa-demo"><strong>Adicionar Lupa?</strong>O ícone será colocado na sua tela inicial.<span class="choice">Instalar</span></div><div class="pwa-app-preview"><img src="/lupaapp/icon?size=192" alt="">Lupa</div>'},
        {title:'Pronto: a Lupa virou app',text:'O ícone da Lupa aparecerá na tela inicial. Toque nele sempre que quiser estudar.',mock:'<div class="pwa-home"><span><i></i>Fotos</span><span><img src="/lupaapp/icon?size=192" alt="">Lupa</span><span><i></i>Agenda</span><span><i></i>Notas</span><span><i></i>Chrome</span><span><i></i>Câmera</span></div><div class="pwa-demo"><strong>Na tela inicial ✓</strong>Agora é só tocar no ícone da Lupa.</div>'}
      ],
      ios:[
        {title:'Abra a Lupa no Safari',text:'No iPhone, use o Safari e entre normalmente na sua conta da Lupa.',mock:'<div class="pwa-browser"><span class="url">aA　alq.app.br/lupaapp</span><span>↻</span></div><div class="pwa-app-preview"><img src="/lupaapp/icon?size=192" alt="">Lupa<small>Análise que te ensina</small></div><div class="pwa-demo">A instalação no iPhone é feita pelo menu Compartilhar.</div>'},
        {title:'Toque em Compartilhar',text:'Na barra do Safari, toque no quadrado com uma seta apontando para cima.',mock:'<div class="pwa-browser"><span>‹</span><span class="url">alq.app.br</span><span class="pwa-target">□↑</span></div><div class="pwa-app-preview"><img src="/lupaapp/icon?size=192" alt="">Lupa</div><div class="pwa-demo"><strong>Compartilhar</strong>Copiar　Favorito<br><span class="choice">＋ Tela de Início</span></div>'},
        {title:'Escolha “Adicionar à Tela de Início”',text:'Role as opções, toque nessa opção e depois confirme em “Adicionar”.',mock:'<div class="pwa-browser"><span>Cancelar</span><span class="url">Adicionar à Tela de Início</span></div><div class="pwa-app-preview"><img src="/lupaapp/icon?size=192" alt="">Lupa</div><div class="pwa-demo"><strong>Lupa</strong>alq.app.br/lupaapp<span class="choice">Adicionar</span></div>'},
        {title:'Pronto: a Lupa virou app',text:'O ícone da Lupa aparecerá na tela inicial do iPhone e abrirá com aparência de app.',mock:'<div class="pwa-home"><span><i></i>Fotos</span><span><img src="/lupaapp/icon?size=192" alt="">Lupa</span><span><i></i>Agenda</span><span><i></i>Notas</span><span><i></i>Safari</span><span><i></i>Câmera</span></div><div class="pwa-demo"><strong>Na Tela de Início ✓</strong>Toque no ícone para abrir a Lupa.</div>'}
      ]
    };
    let installOS=/iPhone|iPad|iPod/i.test(navigator.userAgent)?'ios':'android',installStep=0;
    const nativeInstall=document.getElementById('pwaNativeInstall'),installStatus=document.getElementById('pwaInstallStatus');
    function isStandalone(){return matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;}
    function updateNativeInstall(){
      const installed=isStandalone();
      nativeInstall.hidden=installed||installOS!=='android'||!installPrompt;
      installStatus.hidden=!installed;installStatus.textContent=installed?'✓ A Lupa já está aberta como app neste aparelho.':'';
    }
    function renderInstallStep(){
      const steps=installSteps[installOS],step=steps[installStep];
      installGuide.querySelectorAll('[data-os]').forEach(button=>button.setAttribute('aria-selected',String(button.dataset.os===installOS)));
      document.getElementById('pwaMock').innerHTML=step.mock;
      document.getElementById('pwaStepCount').textContent=`Passo ${installStep+1} de ${steps.length}`;
      document.getElementById('pwaStepTitle').textContent=step.title;document.getElementById('pwaStepText').textContent=step.text;
      document.getElementById('pwaPrev').disabled=installStep===0;document.getElementById('pwaNext').textContent=installStep===steps.length-1?'Ver novamente':'Próximo';
      document.getElementById('pwaDots').innerHTML=steps.map((_,index)=>`<span class="pwa-dot${index===installStep?' on':''}"></span>`).join('');updateNativeInstall();
    }
    function toggleInstallGuide(){const open=installGuide.hidden;installGuide.hidden=!open;installRow.setAttribute('aria-expanded',String(open));installRow.querySelector('.ch').textContent=open?'⌄':'›';if(open){renderInstallStep();installGuide.scrollIntoView({behavior:'smooth',block:'nearest'});}}
    installRow.addEventListener('click',toggleInstallGuide);installRow.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();toggleInstallGuide();}});
    installGuide.querySelectorAll('[data-os]').forEach(button=>button.addEventListener('click',()=>{installOS=button.dataset.os;installStep=0;renderInstallStep();}));
    document.getElementById('pwaPrev').addEventListener('click',()=>{if(installStep>0){installStep--;renderInstallStep();}});
    document.getElementById('pwaNext').addEventListener('click',()=>{const last=installSteps[installOS].length-1;installStep=installStep===last?0:installStep+1;renderInstallStep();});
    nativeInstall.addEventListener('click',async()=>{if(!installPrompt)return;installPrompt.prompt();const result=await installPrompt.userChoice;if(result.outcome==='accepted'){installStatus.hidden=false;installStatus.textContent='Instalação iniciada. O ícone aparecerá na tela inicial.';}installPrompt=null;updateNativeInstall();});
    window.addEventListener('lupa:install-ready',updateNativeInstall);window.addEventListener('lupa:installed',updateNativeInstall);
    const controls=document.createElement('div');
    controls.innerHTML='<button class="btn ghost" id="lupaExport">Exportar meus dados</button><button class="btn ghost" id="lupaImport">Restaurar backup</button><button class="btn ghost" id="lupaLogout">Sair da conta</button>';
    document.querySelector('#tab-perfil .lpwrap').appendChild(controls);
    document.getElementById('lupaExport').addEventListener('click',exportBackup);
    const restore=document.createElement('dialog');
    restore.className='card';restore.style.cssText='width:calc(100% - 36px);max-width:450px;color:var(--ink)';
    restore.innerHTML='<form><h2>Restaurar backup</h2><p>O arquivo substituirá os dados desta conta. Antes de continuar, exporte seus dados atuais.</p><label for="lupaBackupFile">Backup da Lupa (.json)</label><input id="lupaBackupFile" type="file" accept="application/json,.json" required><p id="lupaImportMessage" role="status"></p><button class="btn" type="submit">Restaurar meus dados</button><button class="btn ghost" type="button" id="lupaCancelImport">Cancelar</button></form>';
    document.body.appendChild(restore);
    let importing=false;
    document.getElementById('lupaImport').addEventListener('click',()=>{restore.querySelector('form').reset();document.getElementById('lupaImportMessage').textContent='';restore.showModal();});
    restore.addEventListener('cancel',event=>{if(importing)event.preventDefault();});
    document.getElementById('lupaCancelImport').addEventListener('click',()=>restore.close());
    restore.querySelector('form').addEventListener('submit',async event=>{
      event.preventDefault();if(importing)return;
      const message=document.getElementById('lupaImportMessage');
      importing=true;restore.querySelectorAll('button,input').forEach(el=>el.disabled=true);
      try {
        const file=document.getElementById('lupaBackupFile').files[0];
        if(!file || file.size>1024*1024)throw new Error('Escolha um backup de até 1 MB.');
        let backup;try{backup=JSON.parse(await file.text());}catch{throw new Error('Este arquivo não é um backup JSON válido.');}
        const imported=backup?.state;
        if(!imported || typeof imported!=='object' || Array.isArray(imported) || Object.entries(imported).some(([key,value])=>!keys.has(key)||typeof value!=='string'))throw new Error('Este arquivo não é um backup da Lupa.');
        if(!await flush())throw new Error('Resolva o aviso de salvamento antes de restaurar um backup.');
        message.textContent='Restaurando…';
        const response=await fetch('/api/lupa/state',{method:'PUT',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Lupa-Request':'1','X-Lupa-User':boot.user.id},body:JSON.stringify({revision,state:imported}),signal:AbortSignal.timeout(15000)});
        const data=await response.json();
        if(!response.ok)throw new Error(data.error||'Não foi possível restaurar. Seus dados locais foram mantidos.');
        state=imported;revision=data.revision;savedGeneration=generation;
        try{localStorage.removeItem(outboxKey);}catch{}
        location.reload();
      }catch(error){message.textContent=error.message||'Não foi possível restaurar o backup.';}
      finally{importing=false;restore.querySelectorAll('button,input').forEach(el=>el.disabled=false);}
    });
    document.getElementById('lupaLogout').addEventListener('click',async()=>{
      if(generation!==savedGeneration && !await flush()){notify('Não foi possível salvar. Exporte suas alterações antes de sair.',true);return;}
      try {
        const response=await fetch('/api/lupa/auth',{method:'POST',headers:{'Content-Type':'application/json','X-Lupa-Request':'1','X-Lupa-User':boot.user.id},body:JSON.stringify({action:'logout'})});
        if(!response.ok)throw new Error();
        try{localStorage.removeItem(outboxKey);}catch{}state={};savedGeneration=generation;location.replace('/lupaapp/entrar');
      } catch {notify('Não foi possível sair. Tente novamente.',true);}
    });
    document.addEventListener('click',event=>{if(event.target.closest('[data-lupa-studies]'))window.lupaShowTab('estudos');});
    document.addEventListener('keydown',event=>{if(event.key==='Escape')document.getElementById('mclose').click();});
    // Associate the original labels without changing layout or copy.
    document.querySelectorAll('.field,.lpfield').forEach(field=>{const label=field.querySelector('label'),input=field.querySelector('input[id],select[id]');if(label&&input)label.htmlFor=input.id;});
    const why=document.getElementById('teseWhy'),risk=document.getElementById('teseRisk');
    for(const input of [why,risk]){input.maxLength=12000;input.addEventListener('input',()=>window.lupaStorage.setItem('lupa_draft_v1',JSON.stringify({why:why.value,risk:risk.value,ticker:window._last?.ticker||'',type:window._last?.type||'fii'})));}
    window.lupaRestoreDraft=()=>{const draft=parse('lupa_draft_v1',{});if((!draft.ticker || draft.ticker===window._last?.ticker)&&(!draft.type || draft.type===window._last?.type)){why.value=draft.why||'';risk.value=draft.risk||'';}};
    document.getElementById('clear').addEventListener('click',()=>{why.value='';risk.value='';window.lupaStorage.removeItem('lupa_draft_v1');});
    document.getElementById('mnotetext').maxLength=12000;
    for(const id of ['f_ticker','a_ticker','saveName'])document.getElementById(id).maxLength=40;
    // Existing optimistic labels refer to the browser; confirm only after the server saves.
    window.addEventListener('lupa:change',()=>{document.getElementById('mnotesaved').textContent='Salvando…';});
    window.addEventListener('lupa:saved',()=>{document.getElementById('mnotesaved').textContent='Salvo ✓';});
  });
})();
