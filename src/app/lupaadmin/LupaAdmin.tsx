'use client'

import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'

type Topic={index:number;category:string;subject:string}
type Video={id:string;topic_index:number;title:string;channel:string;youtube_id:string;is_active:boolean}
type Tracking={meta_pixel_id:string;landing_enabled:boolean;quiz_enabled:boolean}
type FunnelStep={key:string;label:string;count:number}
type Data={topics:Topic[];videos:Video[];tracking:Tracking;funnel:FunnelStep[]}
type Subscription={id:string;user_id:string;billing_status:string;access_status:string;access_reason:string|null;plan_name:string|null;amount:number|null;currency:string;payment_method:string|null;started_at:string|null;last_renewal_at:string|null;access_until:string|null;canceled_at:string|null;last_event:string|null;last_event_at:string|null;provider_subscription_id:string|null;provider_customer_id:string|null;plan_id:string|null}
type Subscriber={id:string;name:string;email:string;role:string;created_at:string;subscription:Subscription|null}
type Detail={user:{id:string;name:string;email:string;created_at:string};subscriptions:Subscription[];overrides:Array<{id:string;type:string;reason:string;starts_at:string;ends_at:string|null}>;events:Array<{id:string;event_type:string;processed:boolean;ignored:boolean;processing_error:string|null;received_at:string}>;audit:Array<{id:string;action:string;created_at:string}>;email_deliveries:Array<{id:string;template:string;status:string;last_error:string|null;created_at:string;sent_at:string|null}>}
type AdminEvent={id:string;event_type:string;processed:boolean;ignored:boolean;processing_error:string|null;received_at:string;user_id:string|null}
type Integration={webhook_configured:boolean;api_configured:boolean;email_configured:boolean;product_filter_configured:boolean;event_count:number;subscription_count:number}
type FinanceNotification={id:string;title:string;message:string;type:string;status:string;created_at:string;metadata:Record<string,unknown>|null}

const empty:Data={topics:[],videos:[],tracking:{meta_pixel_id:'',landing_enabled:true,quiz_enabled:true},funnel:[]}

async function adminRequest(url:string,init?:RequestInit) {
  const response=await fetch(url,{cache:'no-store',...init})
  const body=await response.json()
  if(response.status===401) {
    // Recarga de documento, de propósito: a sessão expirou, e uma navegação do
    // router manteria em memória o estado de um painel que já não vale. Aqui o
    // certo é jogar fora tudo o que está na tela.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    location.assign('/lupaadmin/entrar?next=/lupaadmin')
    throw new Error('Sua sessão expirou. Redirecionando para entrar novamente…')
  }
  return {response,body}
}

async function fetchAdminData():Promise<Data> {
  const {response,body}=await adminRequest('/api/lupa/admin')
  if(!response.ok)throw new Error(body.error||'Não foi possível carregar o painel.')
  return body
}

export default function LupaAdmin() {
  const [tab,setTab]=useState<'notifications'|'videos'|'tracking'|'funnel'|'subscriptions'>('notifications')
  const [data,setData]=useState<Data>(empty)
  const [loading,setLoading]=useState(true)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [category,setCategory]=useState('Fundamentos')
  const [topicIndex,setTopicIndex]=useState(0)
  const [youtubeUrl,setYoutubeUrl]=useState('')
  const [videoCategoryFilter,setVideoCategoryFilter]=useState('all')
  const [videoStatusFilter,setVideoStatusFilter]=useState<'all'|'active'|'inactive'>('all')
  const [videoSearch,setVideoSearch]=useState('')
  const [subscribers,setSubscribers]=useState<Subscriber[]>([])
  const [subscriptionFilter,setSubscriptionFilter]=useState('all')
  const [subscriptionSearch,setSubscriptionSearch]=useState('')
  const [selectedUser,setSelectedUser]=useState<string|null>(null)
  const [detail,setDetail]=useState<Detail|null>(null)
  const [recentEvents,setRecentEvents]=useState<AdminEvent[]>([])
  const [integration,setIntegration]=useState<Integration|null>(null)
  const [financeNotifications,setFinanceNotifications]=useState<FinanceNotification[]>([])

  const load=useCallback(async()=>{
    try {
      setData(await fetchAdminData())
    } catch(error) { setMessage(error instanceof Error?error.message:'Não foi possível carregar o painel.') }
    finally { setLoading(false) }
  },[])
  const loadSubscriptions=useCallback(async()=>{
    const {response,body}=await adminRequest('/api/lupa/admin/subscriptions')
    if(!response.ok)throw new Error(body.error||'Não foi possível carregar as assinaturas.')
    setSubscribers(body.rows);setRecentEvents(body.recent_events??[]);setFinanceNotifications(body.notifications??[]);setIntegration(body.integration??null)
  },[])
  const openSubscriber=async(userId:string)=>{
    setBusy(true);setMessage('');setSelectedUser(userId)
    try {const {response,body}=await adminRequest(`/api/lupa/admin/subscriptions?user_id=${encodeURIComponent(userId)}`);if(!response.ok)throw new Error(body.error);setDetail(body)}
    catch(error){setMessage(error instanceof Error?error.message:'Não foi possível carregar o usuário.')}
    finally{setBusy(false)}
  }
  const subscriptionAction=async(body:Record<string,unknown>)=>{
    setBusy(true);setMessage('')
    try {
      const {response,body:result}=await adminRequest('/api/lupa/admin/subscriptions',{method:'POST',headers:{'Content-Type':'application/json','X-Lupa-Request':'1'},body:JSON.stringify(body)})
      if(!response.ok)throw new Error(result.error)
      await loadSubscriptions();if(selectedUser)await openSubscriber(selectedUser)
      const summary=result.summary as {checked?:number;imported?:number;skipped?:number;failed?:number}|undefined
      setMessage(summary?'Provedor consultado.':'Ação concluída e registrada na auditoria.')
    }
    catch(error){setMessage(error instanceof Error?error.message:'Não foi possível concluir a ação.')}
    finally{setBusy(false)}
  }
  const requestOverride=(type:'grant'|'block')=>{
    const label=type==='grant'?'liberação':'bloqueio'
    const reason=window.prompt(`Informe o motivo da ${label}:`,'Ação manual do administrador')
    if(reason?.trim())void subscriptionAction({action:'override',user_id:selectedUser,type,reason:reason.trim(),ends_at:null})
  }
  const sendPushTest=async()=>{
    setBusy(true);setMessage('')
    try {
      const {response,body}=await adminRequest('/api/lupa/admin/push/test',{method:'POST',headers:{'X-Lupa-Request':'1'}})
      if(!response.ok)throw new Error(body.error||'Não foi possível enviar o teste.')
      setMessage(body.sent?'Alerta de teste enviado para os telefones inscritos.':'Nenhum telefone inscrito. Ative os alertas neste iPhone primeiro.')
    } catch(error) { setMessage(error instanceof Error?error.message:'Não foi possível enviar o teste.') }
    finally { setBusy(false) }
  }
  useEffect(()=>{
    let active=true
    fetchAdminData().then(body=>{if(active)setData(body)}).catch(error=>{if(active)setMessage(error instanceof Error?error.message:'Não foi possível carregar o painel.')}).finally(()=>{if(active)setLoading(false)})
    return()=>{active=false}
  },[])

  const categories=useMemo(()=>[...new Set(data.topics.map(topic=>topic.category))],[data.topics])
  const subjects=data.topics.filter(topic=>topic.category===category)
  const filteredVideos=useMemo(()=>data.videos.filter(video=>{
    const topic=data.topics.find(item=>item.index===video.topic_index)
    const search=videoSearch.trim().toLowerCase()
    return (videoCategoryFilter==='all'||topic?.category===videoCategoryFilter)&&(videoStatusFilter==='all'||(video.is_active?'active':'inactive')===videoStatusFilter)&&(!search||[video.title,video.channel,topic?.subject,topic?.category].some(value=>value?.toLowerCase().includes(search)))
  }).sort((a,b)=>a.topic_index-b.topic_index||a.title.localeCompare(b.title,'pt-BR')),[data.videos,data.topics,videoCategoryFilter,videoStatusFilter,videoSearch])
  const send=async(body:Record<string,unknown>)=>{
    setBusy(true);setMessage('')
    try {
      const {response,body:result}=await adminRequest('/api/lupa/admin',{method:'POST',headers:{'Content-Type':'application/json','X-Lupa-Request':'1'},body:JSON.stringify(body)})
      if(!response.ok)throw new Error(result.error||'Não foi possível salvar.')
      await load()
      return true
    } catch(error) {setMessage(error instanceof Error?error.message:'Não foi possível salvar.');return false}
    finally {setBusy(false)}
  }
  const addVideo=async(event:FormEvent)=>{
    event.preventDefault()
    if(await send({action:'add_video',topic_index:topicIndex,youtube_url:youtubeUrl})) {
      setYoutubeUrl('');setMessage('Vídeo adicionado ao assunto.')
    }
  }
  const changeCategory=(value:string)=>{
    setCategory(value)
    const first=data.topics.find(topic=>topic.category===value)
    if(first)setTopicIndex(first.index)
  }
  const saveTracking=async(event:FormEvent)=>{
    event.preventDefault()
    if(await send({action:'save_tracking',...data.tracking}))setMessage('Rastreamento atualizado.')
  }
  const start=data.funnel[0]?.count??0
  const filteredSubscribers=useMemo(()=>subscribers.filter(row=>{
    const sub=row.subscription,q=subscriptionSearch.trim().toLowerCase()
    const matchesSearch=!q||[row.name,row.email,sub?.provider_subscription_id].some(value=>value?.toLowerCase().includes(q))
    const matchesFilter=subscriptionFilter==='all'||(subscriptionFilter==='active'&&sub?.billing_status==='active'&&sub.access_status!=='blocked')||(subscriptionFilter==='canceled'&&sub?.billing_status==='canceled')||(subscriptionFilter==='past_due'&&sub?.billing_status==='past_due')||(subscriptionFilter==='blocked'&&(!sub||sub.access_status==='blocked'))||(subscriptionFilter==='refunded'&&sub?.billing_status==='refunded')||(subscriptionFilter==='chargeback'&&sub?.billing_status==='chargeback')
    return matchesSearch&&matchesFilter
  }),[subscribers,subscriptionFilter,subscriptionSearch])

  return <>
    <style>{css}</style>
    <style>{'.la-video-filters{display:grid;grid-template-columns:minmax(0,2fr) minmax(180px,1fr) minmax(150px,.8fr);gap:10px;margin-bottom:14px}.la-video-filters input,.la-video-filters select{min-width:0;border:1px solid #d8dee5;border-radius:10px;background:#f8fafb;padding:11px 12px;color:#1b2a3a;font:400 .9rem "IBM Plex Sans",sans-serif}.la-video{grid-template-columns:150px minmax(0,1fr) auto}.la-shell{font-family:"IBM Plex Sans",Arial,sans-serif;padding-bottom:96px}.la-shell aside{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:80;width:min(720px,calc(100% - 32px));height:74px;background:rgba(16,21,27,.96);padding:9px 12px;border:1px solid rgba(255,255,255,.08);border-radius:22px;box-shadow:0 16px 40px rgba(16,24,40,.22);display:flex;align-items:center}.la-brand,.la-shell aside>a{display:none}.la-shell nav{display:flex;align-items:stretch;justify-content:space-around;gap:4px;width:100%;height:100%}.la-shell nav button{min-width:0;flex:1;text-align:center;padding:7px 8px;border-radius:14px;font:500 .69rem "IBM Plex Sans",sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px}.la-shell nav button svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}.la-shell nav button span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}.la-shell main{padding-bottom:24px}.la-title h1,.la-card h2,.la-video h3{font-family:"Space Grotesk",sans-serif}.la-title>span,.la-help,.la-empty,.la-table,.la-form input,.la-form select,.la-video p{font-family:"IBM Plex Sans",sans-serif}@media (max-width:760px){.la-video-filters{grid-template-columns:1fr}.la-video{grid-template-columns:88px minmax(0,1fr);gap:10px}.la-video img{width:88px}.la-video>button{grid-column:2;justify-self:start}.la-shell aside{bottom:10px;width:calc(100% - 20px)}.la-shell main{padding:24px 16px 28px}}'}</style>
    <style>{'.la-shell nav button span{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}'}</style>
    <style>{'.la-shell aside{position:fixed!important;left:50%;bottom:16px!important;top:auto!important;transform:translateX(-50%);height:74px!important;width:min(720px,calc(100% - 32px));z-index:80}@media(max-width:760px){.la-shell aside{position:fixed!important;left:50%;bottom:10px!important;top:auto!important;width:calc(100% - 20px);height:70px!important}}'}</style>
    <style>{'.la-shell{display:block!important;padding-bottom:112px!important}.la-shell aside{display:flex!important;position:fixed!important;inset:auto auto 16px 50%!important;transform:translateX(-50%)!important;width:min(720px,calc(100% - 32px))!important;height:74px!important;flex-direction:row!important}.la-shell aside nav{display:flex!important;flex:1!important;width:100%!important; height:100%!important;grid-template-columns:none!important}.la-shell aside nav button{display:flex!important;flex:1!important;min-width:0!important;align-items:center!important;justify-content:center!important;text-align:center!important}@media(max-width:760px){.la-shell aside{bottom:10px!important;width:calc(100% - 20px)!important;height:70px!important}}'}</style>
    <div className="la-shell">
      <aside>
        <div className="la-brand"><img className="la-logo" src="/lupaapp/icon?size=180" alt="Logo Lupa" /><div><b>Lupa</b><small>Admin</small></div></div>
        <nav aria-label="Seções do painel">
          <button title="Notificações" aria-label="Notificações" className={tab==='notifications'?'on':''} onClick={()=>setTab('notifications')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4"/></svg><span>Notificações</span></button>
          <button title="Conteúdos" aria-label="Conteúdos" className={tab==='videos'?'on':''} onClick={()=>setTab('videos')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M4 5.5v16M8 7h8M8 11h8"/></svg><span>Conteúdos</span></button>
          <button title="Pixel" aria-label="Pixel" className={tab==='tracking'?'on':''} onClick={()=>setTab('tracking')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 19V5M4 19h16"/><path d="m7 15 3-4 3 2 5-7"/></svg><span>Pixel</span></button>
          <button title="Funil do quiz" aria-label="Funil do quiz" className={tab==='funnel'?'on':''} onClick={()=>setTab('funnel')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16l-6 7v5l-4 2v-7z"/></svg><span>Funil do quiz</span></button>
          <button title="Cobrança" aria-label="Cobrança" className={tab==='subscriptions'?'on':''} onClick={()=>{setTab('subscriptions');if(!subscribers.length)void loadSubscriptions().catch(error=>setMessage(error instanceof Error?error.message:'Não foi possível carregar as assinaturas.'))}}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h4"/></svg><span>Cobrança</span></button>
        </nav>
        <a href="/lupaapp">Abrir a Lupa ↗</a>
      </aside>
      <main>
        {message&&<div className="la-message" role="status">{message}</div>}
        {loading?<div className="la-card">Carregando…</div>:<>
          {tab==='notifications'&&<section><div className="la-title"><div><p>Central da Lupa</p><h1>Notificações</h1></div><span>{financeNotifications.length} recentes</span></div><div className="la-card la-notification-log"><div className="la-notification-item" style={{display:'flex',alignItems:'center',gap:16,background:'#f3f4f5',borderRadius:14,padding:'15px 18px'}}><img src="/lupaapp/icon?size=96" alt="Logo Lupa" width="58" height="58" style={{borderRadius:16,flex:'0 0 auto'}}/><div style={{minWidth:0}}><b style={{display:'block'}}>Assinatura Lupa efetuada 🤩</b><small style={{display:'block',color:'#12885d',fontWeight:600}}>Sua taxa: R$9,97</small><time style={{color:'#12885d',fontSize:'.72rem',display:'block',marginTop:3}}>{financeNotifications[0]?formatDateTime(financeNotifications[0].created_at):'Exemplo de notificação'}</time></div></div></div></section>}
          {tab==='videos'&&<section>
            <div className="la-title"><div><p>Biblioteca</p><h1>Vídeos por assunto</h1></div><span>{filteredVideos.length} de {data.videos.length} cadastrados</span></div>
            <form className="la-card la-form" onSubmit={addVideo}>
              <h2>Adicionar vídeo</h2>
              <div className="la-grid2">
                <label>Categoria<select value={category} onChange={event=>changeCategory(event.target.value)}>{categories.map(item=><option key={item}>{item}</option>)}</select></label>
                <label>Assunto<select value={topicIndex} onChange={event=>setTopicIndex(Number(event.target.value))}>{subjects.map(topic=><option value={topic.index} key={topic.index}>{topic.subject}</option>)}</select></label>
              </div>
              <label>Link do YouTube<input required type="url" value={youtubeUrl} onChange={event=>setYoutubeUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=..." /></label>
              <p className="la-help">O assunto selecionado será usado automaticamente. O vídeo aparecerá dentro do app e terá um botão para abrir no YouTube.</p>
              <button className="la-primary" disabled={busy}>Adicionar à Lupa</button>
            </form>
            <div className="la-card la-video-filters"><input aria-label="Buscar conteúdo" value={videoSearch} onChange={event=>setVideoSearch(event.target.value)} placeholder="Buscar por assunto, categoria ou canal" /><select value={videoCategoryFilter} onChange={event=>setVideoCategoryFilter(event.target.value)}><option value="all">Todas as categorias</option>{categories.map(item=><option key={item}>{item}</option>)}</select><select value={videoStatusFilter} onChange={event=>setVideoStatusFilter(event.target.value as 'all'|'active'|'inactive')}><option value="all">Todos os status</option><option value="active">Ativos</option><option value="inactive">Inativos</option></select></div>
            <div className="la-list">
              {data.videos.length===0?<div className="la-card la-empty">Nenhum vídeo cadastrado. Enquanto isso, a Lupa mantém as buscas de exemplo.</div>:!filteredVideos.length?<div className="la-card la-empty">Nenhum conteúdo corresponde aos filtros.</div>:filteredVideos.map(video=>{
                const topic=data.topics.find(item=>item.index===video.topic_index)
                return <article className="la-card la-video" key={video.id}>
                  <img src={`https://img.youtube.com/vi/${video.youtube_id}/mqdefault.jpg`} alt="" />
                  <div><small>{topic?.category} · {topic?.subject}</small><h3>{topic?.subject || video.title}</h3><p>{video.channel || 'YouTube'}</p><a href={`https://www.youtube.com/watch?v=${video.youtube_id}`} target="_blank" rel="noreferrer">Abrir no YouTube ↗</a></div>
                  <button aria-label={`Remover ${video.title}`} disabled={busy} onClick={()=>void send({action:'delete_video',id:video.id})}>Remover</button>
                </article>
              })}
            </div>
          </section>}
          {tab==='tracking'&&<section>
            <div className="la-title"><div><p>Rastreamento</p><h1>Meta Pixel</h1></div></div>
            <form className="la-card la-form" onSubmit={saveTracking}>
              <h2>Configuração segura</h2>
              <p className="la-help">Cole somente o ID numérico do pixel. O script oficial é inserido automaticamente.</p>
              <label>Meta Pixel ID<input inputMode="numeric" pattern="[0-9]*" value={data.tracking.meta_pixel_id} onChange={event=>setData(current=>({...current,tracking:{...current.tracking,meta_pixel_id:event.target.value}}))} placeholder="123456789012345" /></label>
              <label className="la-check"><input type="checkbox" checked={data.tracking.landing_enabled} onChange={event=>setData(current=>({...current,tracking:{...current.tracking,landing_enabled:event.target.checked}}))} /> Ativar na página de vendas</label>
              <label className="la-check"><input type="checkbox" checked={data.tracking.quiz_enabled} onChange={event=>setData(current=>({...current,tracking:{...current.tracking,quiz_enabled:event.target.checked}}))} /> Ativar no quiz</label>
              <button className="la-primary" disabled={busy}>Salvar pixel</button>
            </form>
          </section>}
          {tab==='funnel'&&<section>
            <div className="la-title"><div><p>Últimos 30 dias</p><h1>Fluxo de cliques do quiz</h1></div><span>Sem pageviews</span></div>
            <div className="la-card la-funnel">
              {data.funnel.map((step,index)=>{
                const percent=start?Math.round(step.count/start*100):0
                const previous=index?data.funnel[index-1].count:start
                const retention=previous?Math.round(step.count/previous*100):0
                return <div className="la-step" key={step.key}>
                  <div><b>{step.label}</b><small>{index===0?'Clique inicial':`${retention}% da etapa anterior`}</small></div>
                  <div className="la-bar"><i style={{width:`${Math.min(100,percent)}%`}} /></div>
                  <strong>{step.count}</strong>
                </div>
              })}
              {!data.funnel.length&&<p>Ainda não há cliques registrados.</p>}
            </div>
          </section>}
          {tab==='subscriptions'&&<section>
            <div className="la-title"><div><p>Cobrança</p><h1>Assinaturas</h1></div><div className="la-title-actions"><span>{filteredSubscribers.length} usuários</span><button type="button" disabled={busy} onClick={()=>void loadSubscriptions()}>Atualizar</button></div></div>
            {integration&&<div className="la-integration" aria-label="Status da integração de cobrança">
              <IntegrationStatus ok={integration.webhook_configured} label="Webhook" detail={integration.webhook_configured?`${integration.event_count} eventos recebidos`:'Não configurado'} />
              <IntegrationStatus ok={integration.product_filter_configured} label="Identificação Lupa" detail={integration.product_filter_configured?'Referência exclusiva ativa':'Sem referência'} />
              <IntegrationStatus ok={integration.api_configured} label="Sincronização" detail={integration.api_configured?'Provedor conectado':'Credenciais ausentes'} />
              <IntegrationStatus ok={integration.email_configured} label="E-mail de acesso" detail={integration.email_configured?'Envio automático ativo':'Resend não configurado'} />
            </div>}
            <div className="la-card la-notification-log"><div className="la-card-heading"><div><p>Central de alertas</p><h2>Log de notificações</h2></div><span>{financeNotifications.length} recentes</span></div>{financeNotifications.length?<div className="la-notification-list">{financeNotifications.map(item=><div className="la-notification-item" key={item.id}><i className={item.status==='sent'?'ok':'error'} /><div><b>{item.title}</b><small>{item.message}</small><time>{formatDateTime(item.created_at)}</time></div></div>)}</div>:<p className="la-empty">As notificações de compras aparecerão aqui quando o provedor confirmar um evento.</p>}</div>
            {integration&&integration.event_count===0&&<div className="la-alert"><b>Nenhuma compra chegou pelo webhook.</b> Atualize depois de uma nova cobrança confirmada pelo provedor.</div>}
            <div className="la-card la-sub-tools">
              <input aria-label="Buscar assinatura" placeholder="Buscar nome, e-mail, assinatura ou ref ID" value={subscriptionSearch} onChange={event=>setSubscriptionSearch(event.target.value)} />
              <select aria-label="Filtrar assinaturas" value={subscriptionFilter} onChange={event=>setSubscriptionFilter(event.target.value)}><option value="all">Todos</option><option value="active">Ativas</option><option value="canceled">Canceladas</option><option value="past_due">Atrasadas</option><option value="blocked">Bloqueadas</option><option value="refunded">Reembolsadas</option><option value="chargeback">Chargeback</option></select>
              <button type="button" onClick={()=>void loadSubscriptions().then(()=>setMessage('Lista atualizada.')).catch(error=>setMessage(error instanceof Error?error.message:'Não foi possível atualizar.'))}>Atualizar lista</button><button type="button" disabled={busy} onClick={()=>void sendPushTest()}>Testar alerta no telefone</button>
            </div>
            <div className="la-card la-table-wrap"><table className="la-table"><thead><tr><th>Nome / e-mail</th><th>Acesso</th><th>Cobrança</th><th>Plano</th><th>Valor</th><th>Pagamento</th><th>Compra</th><th>Renovação</th><th>Acesso até</th><th>Último evento</th><th>ID no provedor</th><th>Ação</th></tr></thead><tbody>{filteredSubscribers.map(row=>{const sub=row.subscription;return <tr key={row.id} onClick={()=>void openSubscriber(row.id)} tabIndex={0} onKeyDown={event=>{if(event.key==='Enter'&&event.target===event.currentTarget)void openSubscriber(row.id)}}><td><b>{row.name||'Sem nome'}</b><small>{row.email}</small></td><td><span className={`la-status ${sub?.access_status??'blocked'}`}>{sub?.access_status==='active'?'Ativo':sub?.access_status==='grace_period'?'Carência':'Bloqueado'}</span></td><td>{billingLabel(sub?.billing_status)}</td><td>{sub?.plan_name||'—'}</td><td>{formatMoney(sub?.amount,sub?.currency)}</td><td>{sub?.payment_method||'—'}</td><td>{formatDate(sub?.started_at||row.created_at)}</td><td>{formatDate(sub?.last_renewal_at)}</td><td>{formatDate(sub?.access_until)}</td><td>{sub?.last_event||'—'}</td><td><code>{sub?.provider_subscription_id||'—'}</code></td><td><button type="button" className="la-sync" disabled={busy||!sub?.provider_subscription_id||!integration?.api_configured} onClick={event=>{event.stopPropagation();if(sub)void subscriptionAction({action:'sync',subscription_id:sub.id})}}>Sincronizar com o provedor</button></td></tr>})}</tbody></table>{!filteredSubscribers.length&&<p className="la-empty">Nenhuma assinatura encontrada.</p>}</div>
            <div className="la-title la-events-title"><div><p>Rastreabilidade</p><h2>Webhooks recentes</h2></div></div><div className="la-card la-timeline">{recentEvents.map(event=><div key={event.id}><i className={event.processed?'ok':'error'} /><div><b>{event.event_type}</b><small>{formatDateTime(event.received_at)} · {event.processed?(event.ignored?'Ignorado':'Processado'):event.processing_error||'Pendente'}</small></div>{!event.processed&&<button disabled={busy} onClick={()=>void subscriptionAction({action:'reprocess',event_id:event.id})}>Reprocessar</button>}</div>)}</div>
            {detail&&selectedUser&&<div className="la-detail-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget){setDetail(null);setSelectedUser(null)}}}><section className="la-detail" role="dialog" aria-modal="true" aria-label="Detalhes da assinatura"><button type="button" className="la-detail-close" onClick={()=>{setDetail(null);setSelectedUser(null)}}>Fechar ×</button><p className="la-kicker">Usuário</p><h2>{detail.user.name||'Sem nome'}</h2><p>{detail.user.email}</p>{detail.subscriptions.slice(0,1).map(sub=><div key={sub.id}><div className="la-detail-grid"><Info label="Status de cobrança" value={billingLabel(sub.billing_status)} /><Info label="Status de acesso" value={sub.access_status} /><Info label="Produto" value={sub.plan_id} /><Info label="Oferta" value={sub.plan_id} /><Info label="Plano" value={sub.plan_name} /><Info label="Valor" value={formatMoney(sub.amount,sub.currency)} /><Info label="Pagamento" value={sub.payment_method} /><Info label="Início" value={formatDate(sub.started_at)} /><Info label="Última renovação" value={formatDate(sub.last_renewal_at)} /><Info label="Acesso até" value={formatDate(sub.access_until)} /><Info label="Cancelamento" value={formatDate(sub.canceled_at)} /><Info label="ID da assinatura" value={sub.provider_subscription_id} /></div><div className="la-actions"><button type="button" disabled={busy||!sub.provider_subscription_id} onClick={()=>void subscriptionAction({action:'sync',subscription_id:sub.id})}>Sincronizar com o provedor</button><button type="button" disabled={busy} onClick={()=>void subscriptionAction({action:'resend_access',user_id:selectedUser})}>Reenviar link para criar senha</button><button type="button" disabled={busy} onClick={()=>requestOverride('grant')}>Liberar acesso</button><button type="button" className="danger" disabled={busy} onClick={()=>requestOverride('block')}>Bloquear acesso</button></div></div>)}{!detail.subscriptions.length&&<div className="la-actions"><button type="button" disabled={busy} onClick={()=>void subscriptionAction({action:'resend_access',user_id:selectedUser})}>Reenviar link para criar senha</button><button type="button" disabled={busy} onClick={()=>requestOverride('grant')}>Liberar acesso</button><button type="button" className="danger" disabled={busy} onClick={()=>requestOverride('block')}>Bloquear acesso</button></div>}<h3>Entrega do acesso por e-mail</h3><div className="la-timeline">{detail.email_deliveries.map(item=><div key={item.id}><i className={item.status==='sent'?'ok':'error'} /><div><b>{item.template==='access'?'Acesso à Lupa':item.template}</b><small>{item.status==='sent'?`Enviado em ${formatDateTime(item.sent_at)}`:`Falhou · ${item.last_error||'aguardando nova tentativa'}`}</small></div></div>)}{!detail.email_deliveries.length&&<p>Nenhum e-mail transacional registrado para esta conta.</p>}</div><h3>Eventos recentes</h3><div className="la-timeline">{detail.events.map(event=><div key={event.id}><i className={event.processed?'ok':'error'} /><div><b>{event.event_type}</b><small>{formatDateTime(event.received_at)} · {event.processed?'Processado':event.processing_error||'Pendente'} {event.ignored?'· Ignorado':''}</small></div>{!event.processed&&<button type="button" disabled={busy} onClick={()=>void subscriptionAction({action:'reprocess',event_id:event.id})}>Reprocessar</button>}</div>)}</div><h3>Overrides e auditoria</h3><div className="la-timeline">{detail.overrides.map(item=><div key={item.id}><i /><div><b>{item.type==='grant'?'Liberação manual':'Bloqueio manual'}</b><small>{item.reason} · {formatDateTime(item.starts_at)}</small></div></div>)}{detail.audit.map(item=><div key={item.id}><i /><div><b>{item.action}</b><small>{formatDateTime(item.created_at)}</small></div></div>)}</div></section></div>}
          </section>}
        </>}
      </main>
    </div>
  </>
}

function formatDate(value?:string|null){return value?new Date(value).toLocaleDateString('pt-BR'):'—'}
function formatDateTime(value?:string|null){return value?new Date(value).toLocaleString('pt-BR'):'—'}
function formatMoney(value?:number|null,currency='BRL'){return value===null||value===undefined?'—':new Intl.NumberFormat('pt-BR',{style:'currency',currency:currency||'BRL'}).format(value)}
function billingLabel(value?:string|null){return ({active:'Ativa',inactive:'Inativa',paused:'Pausada',past_due:'Atrasada',canceled:'Cancelada',expired:'Expirada',refunded:'Reembolsada',chargeback:'Chargeback',unknown:'Desconhecida'} as Record<string,string>)[value??'']??'Sem assinatura'}
function Info({label,value}:{label:string;value:unknown}){return <div><small>{label}</small><b>{String(value||'—')}</b></div>}
function IntegrationStatus({ok,label,detail}:{ok:boolean;label:string;detail:string}){return <div className={`la-card la-integration-item ${ok?'ok':'warn'}`}><i aria-hidden="true" /><div><b>{label}</b><small>{detail}</small></div></div>}

const css=`
*{box-sizing:border-box}.la-shell{min-height:100vh;background:#eef1f4;color:#1b2a3a;font-family:Arial,sans-serif;display:grid;grid-template-columns:250px 1fr}.la-shell aside{background:#10151b;color:#fff;padding:28px 20px;display:flex;flex-direction:column;position:sticky;top:0;height:100vh}.la-brand{display:flex;gap:12px;align-items:center;margin-bottom:38px}.la-logo{display:block;width:40px;height:40px;border-radius:12px}.la-brand b{font:600 1.35rem 'Genova',Arial,sans-serif;letter-spacing:.01em}.la-brand small{display:block;color:#9aa5b1;margin-top:3px;font:500 .8rem 'Genova',Arial,sans-serif;letter-spacing:.04em}.la-shell nav{display:grid;gap:7px}.la-shell nav button{border:0;background:transparent;color:#c7d0da;text-align:left;padding:12px 14px;border-radius:10px;font:600 .92rem Arial;cursor:pointer}.la-shell nav button.on,.la-shell nav button:hover{background:rgba(46,203,143,.13);color:#2ecb8f}.la-shell aside>a{margin-top:auto;color:#c7d0da;text-decoration:none;padding:12px}.la-shell main{width:100%;max-width:1200px;padding:42px;margin:0 auto}.la-title{display:flex;justify-content:space-between;gap:20px;align-items:end;margin-bottom:22px}.la-title p{text-transform:uppercase;letter-spacing:.12em;color:#12885d;font-size:.72rem;font-weight:700;margin:0 0 7px}.la-title h1{font-size:2rem;margin:0}.la-title>span{font-size:.82rem;color:#66727f}.la-title-actions{display:flex;align-items:center;gap:12px}.la-title-actions span{font-size:.82rem;color:#66727f}.la-title-actions button{border:0;border-radius:10px;padding:11px 15px;background:#12885d;color:#fff;font-weight:700}.la-title-actions button:disabled{opacity:.5}.la-card{background:#fff;border:1px solid #e2e7ec;border-radius:16px;padding:22px;box-shadow:0 8px 24px rgba(16,24,40,.06)}.la-form{display:grid;gap:16px;margin-bottom:22px}.la-form h2{margin:0;font-size:1.1rem}.la-help{margin:-5px 0 3px;color:#66727f;font-size:.9rem}.la-grid2{display:grid;grid-template-columns:1fr 1fr;gap:15px}.la-form label{display:grid;gap:7px;font-size:.78rem;font-weight:700;color:#52606d}.la-form input,.la-form select{width:100%;border:1px solid #d8dee5;border-radius:10px;background:#f8fafb;padding:12px;color:#1b2a3a;font:400 .92rem Arial;outline:none}.la-primary{justify-self:start;background:#12885d;color:#fff;border:0;border-radius:10px;padding:12px 19px;font-weight:700;cursor:pointer}.la-list{display:grid;gap:12px}.la-video{display:grid;grid-template-columns:150px 1fr auto;align-items:center;gap:18px}.la-video img{width:150px;aspect-ratio:16/9;object-fit:cover;border-radius:10px}.la-empty{color:#66727f;text-align:center}.la-check{display:flex!important;align-items:center}.la-check input{width:18px!important;height:18px}.la-funnel{display:grid;gap:18px}.la-step{display:grid;grid-template-columns:minmax(220px,1.4fr) minmax(160px,3fr) 54px;gap:18px;align-items:center}.la-bar{height:10px;border-radius:10px;background:#e9edf0;overflow:hidden}.la-bar i{display:block;height:100%;background:#2ecb8f}.la-message{position:fixed;right:24px;top:20px;z-index:110;background:#10151b;color:#fff;padding:12px 17px;border-radius:10px}.la-integration{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin-bottom:14px}.la-integration-item{display:flex;align-items:center;gap:10px;padding:14px;border-radius:12px}.la-integration-item i{width:10px;height:10px;border-radius:50%;background:#d64b4b;flex:none}.la-integration-item.ok i{background:#2ecb8f}.la-integration-item b,.la-integration-item small{display:block}.la-integration-item small{margin-top:4px;color:#66727f;font-size:.75rem}.la-alert{margin:0 0 14px;padding:13px 15px;border:1px solid #f0c36a;border-radius:10px;background:#fff7df;color:#6b4b00;font-size:.88rem}.la-sub-tools{display:flex;gap:12px;margin-bottom:14px;padding:14px}.la-sub-tools input,.la-sub-tools select{border:1px solid #d8dee5;border-radius:10px;padding:11px 12px}.la-sub-tools input{flex:1}.la-sub-tools button,.la-sync{border:0;border-radius:9px;padding:10px 13px;background:#12885d;color:#fff;font-weight:700;white-space:nowrap}.la-sub-tools button:disabled,.la-sync:disabled{opacity:.5}.la-table-wrap{overflow:auto;padding:0}.la-table{width:100%;min-width:1600px;border-collapse:collapse;font-size:.78rem}.la-table th,.la-table td{text-align:left;padding:12px;border-bottom:1px solid #e2e7ec;vertical-align:top}.la-table th{background:#f7f9fa;color:#66727f}.la-table tbody tr{cursor:pointer}.la-table tbody tr:hover{background:#f5fbf8}.la-table td small{display:block;color:#66727f;margin-top:3px}.la-status{display:inline-block;padding:5px 8px;border-radius:20px;background:#edf0f2;font-weight:700}.la-status.active{background:#dcf8ea;color:#08754f}.la-status.grace_period{background:#fff3cd;color:#7a5900}.la-status.blocked{background:#fde8e8;color:#a12d2d}.la-detail-backdrop{position:fixed;inset:0;z-index:100;background:#08100eb8;display:grid;justify-items:end}.la-detail{width:min(720px,94vw);height:100vh;overflow:auto;background:#f4f6f7;padding:32px}.la-detail-close{float:right;border:0;background:#fff;border-radius:8px;padding:9px 12px}.la-kicker{color:#12885d;text-transform:uppercase;font-size:.72rem;font-weight:700}.la-detail-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:24px 0}.la-detail-grid>div{padding:12px;background:#fff;border-radius:10px;overflow-wrap:anywhere}.la-detail-grid small,.la-detail-grid b{display:block}.la-actions{display:flex;flex-wrap:wrap;gap:8px;margin:18px 0 28px}.la-actions button,.la-timeline button{border:0;border-radius:9px;padding:10px 13px;background:#12885d;color:#fff;font-weight:700}.la-actions button.danger{background:#a12d2d}.la-timeline{display:grid;gap:8px}.la-timeline>div{display:flex;align-items:center;gap:10px;padding:11px;background:#fff;border-radius:10px}.la-timeline i{width:9px;height:9px;border-radius:50%;background:#9aa5b1}.la-timeline i.ok{background:#2ecb8f}.la-timeline i.error{background:#d64b4b}.la-timeline div div{flex:1}.la-timeline small{display:block;color:#66727f}@media(max-width:900px){.la-integration{grid-template-columns:repeat(2,minmax(0,1fr))}}@media(max-width:760px){.la-shell{display:block}.la-shell aside{height:auto;position:static}.la-shell nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;overflow:visible}.la-shell nav button{width:100%;min-width:0}.la-shell main{padding:24px 16px}.la-title{align-items:flex-start}.la-title-actions{align-items:flex-end;flex-direction:column}.la-grid2,.la-detail-grid,.la-integration{grid-template-columns:1fr}.la-step{grid-template-columns:minmax(0,1fr) 48px;gap:8px 12px}.la-step .la-bar{grid-column:1 / -1;grid-row:2;width:100%}.la-step>strong{text-align:right}.la-sub-tools{display:grid}.la-detail{padding:22px 16px}}
`

