import { randomBytes } from 'node:crypto'
import { asset, secureHeaders } from './html'
import { loadLupaTracking } from './content'
import { allowMetaPixel, metaPixelMarkup, safeMetaPixelId } from './tracking'

function replaceRequired(source:string,search:string,replacement:string) {
  if(!source.includes(search)) throw new Error(`Quiz source is missing expected content: ${search.slice(0,60)}`)
  return source.replace(search,replacement)
}

function quizCheckoutUrl() {
  return '/conhecalupa#planos'
}

export async function lupaQuiz() {
  const nonce=randomBytes(18).toString('base64')
  const [source,tracking]=await Promise.all([asset('quiz.html'),loadLupaTracking()])
  let html=source

  // Preserve the supplied quiz and adapt its copy and destination to the real Lupa funnel.
  html=html.replaceAll('<script>',`<script nonce="${nonce}">`)
  html=replaceRequired(
    html,
    'var LUPA_URL = "https://claude.ai/artifact/MLpZyjuQR91WkawQUUubNf";  /* troque pela oferta/checkout */',
    `var LUPA_URL = ${JSON.stringify(quizCheckoutUrl())};`,
  )
  html=replaceRequired(
    html,
    'Opinião todo mundo tem, e muita gente que fala de investimento nas redes tem parceria comercial que nem sempre aparece. O que muda o jogo é conseguir abrir o dado e verificar, sem depender de quem falou mais alto.',
    'Opiniões podem partir de contextos, objetivos e interesses diferentes, e isso nem sempre fica claro. O que muda o jogo é conseguir abrir o dado e verificar, sem depender de quem falou mais alto.',
  )
  html=replaceRequired(html,'Ver dividendo pingando todo mês na conta','Entender se os rendimentos são sustentáveis')
  html=replaceRequired(html,'Um dia não depender só do salário','Construir mais tranquilidade financeira no longo prazo')
  html=replaceRequired(html,'Pra fechar o seu retrato: onde você está hoje?','Pra entender seu momento: onde você está hoje?')
  html=replaceRequired(
    html,
    'Imagine digitar os números de um ativo e, em 2 minutos, receber a tradução de cada indicador, com o que investigar antes de decidir.',
    'Imagine digitar os indicadores de um ativo e receber uma leitura organizada, com explicações e pontos para investigar antes de decidir.',
  )
  html=replaceRequired(
    html,
    'Para ver o dividendo pingar com tranquilidade, primeiro você precisa saber <b>de onde ele vem</b>, e se ele se sustenta.',
    'Para avaliar um rendimento com tranquilidade, primeiro você precisa saber <b>de onde ele vem</b> e se ele se sustenta.',
  )
  html=replaceRequired(
    html,
    'Depender menos do salário é um caminho longo. Ele fica mais seguro quando cada passo é <b>entendido</b>, não copiado.',
    'Construir tranquilidade financeira é um caminho longo. Ele fica mais consciente quando cada passo é <b>entendido</b>, não copiado.',
  )
  html=replaceRequired(
    html,
    '    if(window.LUPA_DEBUG) console.log("[quiz]", evt, payload);',
    '    try{if(window.lupaTrackClick)window.lupaTrackClick(evt,payload);}catch(e){}\n    if(window.LUPA_DEBUG) console.log("[quiz]", evt, payload);',
  )
  html=replaceRequired(
    html,
    '    try{ if(typeof window.fbq==="function") window.fbq("trackCustom", evt, payload); }catch(e){}',
    '    try{ if(typeof window.fbq==="function" && window.LUPA_CLICK_EVENTS && window.LUPA_CLICK_EVENTS[evt]) window.fbq("trackCustom", evt, payload); }catch(e){}',
  )
  html=replaceRequired(
    html,
    '          track("quiz_answer", { step: QUESTIONS.indexOf(sc)+1, scene: sc.id, option: i+1, option_label: sc.opts[i][1] });',
    '          track("quiz_answer", { step: QUESTIONS.indexOf(sc)+1, scene: sc.id });',
  )
  html=replaceRequired(html,'      track("quiz_complete", summary()); track("quiz_result_view", summary());','')
  html=replaceRequired(html,'      fc.addEventListener("click", function(){ track("quiz_cta_click", summary()); window.location.href = LUPA_URL; });','      fc.addEventListener("click", function(){ track("quiz_cta_click", {}); window.location.href = LUPA_URL; });')
  html=replaceRequired(
    html,
    '    if(!started && sc.kind === "intro"){ started = true; track("quiz_start", {}); }\n    go(state.i + 1);',
    '    if(!started && sc.kind === "intro"){ started = true; track("quiz_start", {}); }\n    track("quiz_continue", {scene:sc.id});\n    if(sc.id === "compromisso") track("quiz_finish_click", {});\n    go(state.i + 1);',
  )
  html=replaceRequired(
    html,
    '  backBtn.addEventListener("click", function(){\n    var prev = state.i - 1;',
    '  backBtn.addEventListener("click", function(){\n    track("quiz_back", {scene:SCENES[state.i].id});\n    var prev = state.i - 1;',
  )

  const clickTracker=`<script nonce="${nonce}">(function(){var allowed={quiz_start:1,quiz_answer:1,quiz_continue:1,quiz_back:1,quiz_finish_click:1,quiz_cta_click:1};window.LUPA_CLICK_EVENTS=allowed;var key='lupa.quiz.session',session='';try{session=sessionStorage.getItem(key)||'';if(!session){session=(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));sessionStorage.setItem(key,session);}}catch(e){session=Date.now().toString(36)+Math.random().toString(36).slice(2);}window.lupaTrackClick=function(event,data){if(!allowed[event])return;fetch('/api/lupa/events',{method:'POST',credentials:'same-origin',keepalive:true,headers:{'Content-Type':'application/json','X-Lupa-Request':'1'},body:JSON.stringify({session_id:session,event_type:event,data:data||{}})}).catch(function(){});};})();</script>`
  const pixelEnabled=tracking.quiz_enabled && !!safeMetaPixelId(tracking.meta_pixel_id)
  html=html.replace('</head>',`${clickTracker}${metaPixelMarkup(nonce,tracking,pixelEnabled)}</head>`)

  const headers=secureHeaders(nonce)
  headers['Content-Security-Policy']=headers['Content-Security-Policy'].replace("img-src 'self' data: https://img.youtube.com", "img-src 'self' data:")
  return new Response(html,{headers:allowMetaPixel(headers,pixelEnabled)})
}
