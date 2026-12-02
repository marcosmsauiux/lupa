import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile,mkdir } from 'node:fs/promises';
import { chromium } from '@playwright/test';
import { renderLupa } from '../../src/lib/lupa/render.ts';
import { secureHeaders } from '../../src/lib/lupa/html.ts';
import { STATE_KEYS,validateState } from '../../src/lib/lupa/state.ts';

// Isolated browser fixture only: production has no demo user or authentication bypass.
test('browser: onboarding, analysis, history, studies, notes, profile, persistence, conflicts, isolation', {timeout:180000},async()=>{
  const [original,bridge]=await Promise.all([readFile('assets/lupa/original.html','utf8'),readFile('assets/lupa/bridge.js','utf8')]);
  const accounts=new Map([['alice',{state:{},revision:0}],['bob',{state:{},revision:0}]]);
  let refuseWrites=false,conflict=false;
  const server=createServer(async(req,res)=>{
    const url=new URL(req.url,'http://localhost');
    const account=(req.headers.cookie||'').includes('account=bob')?'bob':'alice';
    const current=accounts.get(account);
    if(url.pathname==='/api/lupa/state' && req.method==='PUT'){
      if(req.headers['x-lupa-user']!==account){res.writeHead(401);res.end('{}');return;}
      if(refuseWrites){res.writeHead(503);res.end('{}');return;}
      let body='';for await(const chunk of req)body+=chunk;
      const parsed=JSON.parse(body);
      if(conflict || parsed.revision!==current.revision){res.writeHead(409);res.end('{}');return;}
      try{current.state=validateState(parsed.state);current.revision++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({revision:current.revision}));}catch{res.writeHead(400);res.end('{}');}
      return;
    }
    if(url.pathname==='/api/lupa/auth'){res.setHeader('Content-Type','application/json');res.end('{"redirect":"/lupa/entrar"}');return;}
    const {html,nonce}=renderLupa(original,bridge,{...current,keys:STATE_KEYS,user:{id:account,email:account+'@example.test',name:account==='alice'?'Alice':'Bob'}},[
      {id:'video-row-1',topic_index:0,title:'Vídeo publicado no admin',channel:'Canal verificado',youtube_id:'3orM78ExPHQ',sort_order:0,is_active:true},
    ]);
    res.writeHead(200,secureHeaders(nonce));res.end(html);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({headless:true});
    const context=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});
    const page=await context.newPage();const errors=[];page.on('pageerror',error=>errors.push(error.message));
    // External font availability is independent of persistence and application flows.
    await page.goto(base+'/lupa');await page.locator('#agree').click();
    await page.locator('[data-q="obj"] [data-v="equil"]').click();await page.locator('[data-q="tol"] [data-v="estab"]').click();await page.locator('[data-q="uso"] [data-v="reinv"]').click();await page.locator('#onbDone').click();
    assert.equal(await page.locator('#formFii').isVisible(),true);
    assert.equal(await page.locator('#lupaSectionNav').isVisible(),false);
    assert.equal(await page.locator('#nav').isVisible(),true);
    await page.setViewportSize({width:1024,height:844});
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#lupaSectionNav')).display==='grid');
    assert.equal(await page.locator('#lupaSectionNav').isVisible(),true);
    await page.locator('#lupaSectionNav [data-section="estudos"]').click();assert.equal(await page.locator('#tab-estudos').isVisible(),true);
    await page.locator('#lupaSectionNav [data-section="relatorios"]').click();assert.equal(await page.locator('#tab-relatorios').isVisible(),true);
    await page.locator('#lupaSectionNav [data-section="perfil"]').click();assert.equal(await page.locator('#tab-perfil').isVisible(),true);
    await page.locator('#lupaSectionNav [data-section="analise"]').click();assert.equal(await page.locator('#formFii').isVisible(),true);
    await page.setViewportSize({width:390,height:844});
    const values={f_ticker:'GGRC11',f_preco:'10',f_vp:'11',f_dy:'10',f_cagr:'5',f_liq:'20',f_pl:'3000',f_cot:'100000',f_vac:'2',f_inad:'1',f_conc:'10',f_txadm:'1'};
    for(const [id,value] of Object.entries(values))await page.locator('#'+id).fill(value);
    await page.locator('#analyze').click();
    await page.locator('#teseWhy').fill('Estudo de teste');await page.locator('#teseRisk').fill('Ler o relatório');await page.locator('#save').click();
    await page.waitForFunction(()=>document.querySelector('#lupaSync').hidden);
    assert.equal(JSON.parse(accounts.get('alice').state.ativos_analises_v1)[0].ticker,'GGRC11');
    await page.locator('#nav [data-tab="perfil"]').click();
    assert.equal(await page.locator('.pmail').textContent(),'alice@example.test');assert.equal(await page.locator('.stat .n').first().textContent(),'1');
    await page.locator('#tab-perfil .prow').first().click();await page.locator('#lupaName').fill('Alice Investidora');await page.getByText('Salvar perfil',{exact:true}).click();
    await page.getByText('Refazer minhas preferências',{exact:true}).click();await page.locator('[data-q="obj"] [data-v="renda"]').click();await page.locator('#onbDone').click();
    await page.locator('#nav [data-tab="estudos"]').click();await page.locator('.tcard').first().click();await page.locator('.vid').first().click();
    assert.equal(await page.locator('.vid .vt').first().textContent(),'Vídeo publicado no admin');
    assert.equal(await page.locator('.vid .ch').first().textContent(),'Canal verificado');
    assert.equal(await page.locator('#myt').getAttribute('href'),'https://www.youtube.com/watch?v=3orM78ExPHQ');
    await page.locator('#mwatch').click();await page.locator('#mnotetext').fill('Minha anotação privada');await page.locator('#mclose').click();
    await page.waitForFunction(()=>document.querySelector('#lupaSync').hidden);
    await page.reload();await page.locator('#nav [data-tab="perfil"]').click();
    assert.equal(await page.locator('.pname').textContent(),'Alice Investidora');
    assert.deepEqual(await page.locator('.stat .n').allTextContents(),['1','1','1']);
    await page.locator('#nav [data-tab="relatorios"]').click();await page.locator('#rTicker').fill('GGRC11');assert.equal(await page.locator('#rLinks a').count(),3);
    await page.locator('#nav [data-tab="analise"]').click();
    await page.locator('#cmpFii .arow td').first().click();await page.locator('.reav').click();assert.equal(await page.locator('#f_preco').inputValue(),'10');
    assert.equal(await page.locator('#teseWhy').inputValue(),'Estudo de teste');
    assert.equal(await page.locator('#teseRisk').inputValue(),'Ler o relatório');
    await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#lupaSync').hidden);
    assert.equal(JSON.parse(accounts.get('alice').state.ativos_analises_v1)[0].snapshots.length,2);
    // Backup import is validated before replacing the account's data.
    await page.locator('#nav [data-tab="perfil"]').click();
    await page.locator('#lupaImport').click();
    const backupState=structuredClone(accounts.get('alice').state);
    await page.locator('#lupaBackupFile').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({state:{lupa_account_v1:'{}'}}))});
    await page.getByRole('button',{name:'Restaurar meus dados',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('#lupaImportMessage').textContent.includes('Não foi possível'));
    assert.deepEqual(accounts.get('alice').state,backupState);
    await page.locator('#lupaBackupFile').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({state:backupState}))});
    await page.getByRole('button',{name:'Restaurar meus dados',exact:true}).click();
    await page.waitForFunction(()=>!document.querySelector('dialog[open]'));
    await page.locator('#nav [data-tab="analise"]').click();
    // An action has its own notes, and clearing the form also clears its draft.
    await page.locator('[data-t="acao"]').click();
    for(const [id,value] of Object.entries({a_ticker:'BBAS3',a_pl:'8',a_pvp:'1',a_roe:'15',a_margem:'20',a_divida:'1',a_cresc:'5',a_dy:'6',a_payout:'40',a_liq:'20',a_mkt:'100000'}))await page.locator('#'+id).fill(value);
    await page.locator('#analyze').click();
    if(await page.locator('#wGo').isVisible())await page.locator('#wGo').click();
    assert.equal(await page.locator('#teseWhy').inputValue(),'');
    await page.locator('#teseWhy').fill('Rascunho da ação');
    await page.locator('#analyze').click();
    if(await page.locator('#wGo').isVisible())await page.locator('#wGo').click();
    assert.equal(await page.locator('#teseWhy').inputValue(),'Rascunho da ação');
    await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#lupaSync').hidden);
    assert.ok(JSON.parse(accounts.get('alice').state.ativos_analises_v1).some(a=>a.type==='acao'&&a.ticker==='BBAS3'));
    await page.locator('#clear').click();await page.waitForFunction(()=>document.querySelector('#lupaSync').hidden);
    assert.equal(accounts.get('alice').state.lupa_draft_v1,undefined);
    await page.locator('[data-t="fii"]').click();
    for(const [id,value] of Object.entries(values))await page.locator('#'+id).fill(value);
    await page.locator('#analyze').click();
    // Stored ticker must remain text, not an HTML injection.
    await page.locator('#saveName').fill('<img src=x onerror=alert(1)>');await page.locator('#save').click();await page.waitForFunction(()=>document.querySelector('#lupaSync').hidden);
    assert.equal(await page.locator('#cmpFii img').count(),0);
    await page.locator('#nav [data-tab="perfil"]').click();
    await mkdir('test-results',{recursive:true});await page.screenshot({path:'test-results/lupa-mobile.png',fullPage:true});
    // A second account starts empty, even in the same browser storage partition.
    await context.addCookies([{name:'account',value:'bob',url:base}]);await page.goto(base+'/lupa');assert.equal(await page.locator('#agree').isVisible(),true);
    assert.deepEqual(accounts.get('bob').state,{});
    await context.addCookies([{name:'account',value:'alice',url:base}]);await page.goto(base+'/lupa');
    // Network failures retain unsaved changes, then retry successfully.
    refuseWrites=true;await page.locator('#f_preco').fill('12');
    await page.waitForFunction(()=>document.querySelector('#lupaSync').dataset.error==='true');
    assert.ok(await page.evaluate(()=>localStorage.getItem('lupa.pending.alice')));
    refuseWrites=false;await page.evaluate(()=>window.dispatchEvent(new Event('online')));await page.waitForFunction(()=>document.querySelector('#lupaSync').hidden);
    // Concurrent edits never silently overwrite the server.
    conflict=true;await page.locator('#f_preco').fill('13');await page.waitForFunction(()=>document.querySelector('#lupaSync').textContent.includes('outro aparelho'));
    assert.equal(JSON.parse(accounts.get('alice').state.ativos_form_v1).f_preco,'12');
    assert.deepEqual(errors,[]);
  }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
});
