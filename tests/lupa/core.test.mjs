import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { validateState, STATE_KEYS } from '../../src/lib/lupa/state.ts';
import { renderLupa } from '../../src/lib/lupa/render.ts';

test('original preserved, identical styles, executable source and safe interpolation',async()=>{
  const original=await readFile('assets/lupa/original.html','utf8');
  assert.equal(createHash('sha256').update(original).digest('hex'),'39ea03f796b5a900b0e4078c0085541aa0cc78485812d1e984761b512cf669c4');
  const bridge=await readFile('assets/lupa/bridge.js','utf8');
  const {html,nonce}=renderLupa(original,bridge,{state:{},revision:0,keys:STATE_KEYS,user:{id:'a',email:'test@example.test',name:'</script><script>alert(1)</script>'}});
  assert.equal(html.match(/<style>[\s\S]*?<\/style>/)[0],original.match(/<style>[\s\S]*?<\/style>/)[0]);
  assert.ok(!html.includes('onclick='));
  assert.ok(html.includes('+esc(tkName)+'));
  assert.ok(html.includes('+esc(as.ticker)+'));
  assert.ok(html.includes('+window.lupaEscape(s.lastTicker)+'));
  assert.ok(!html.includes('name":"</script>'));
  assert.equal(html.split('<script nonce="'+nonce+'">').length-1,5);
  assert.ok(html.includes("$('teseWhy').value=s.why||''"));
  assert.ok(html.includes('ADMIN_VIDEOS=[]'));
  assert.ok(html.includes('Conteúdo selecionado pela <b>equipe da Lupa</b>'));
  assert.ok(!html.includes('Busque <b>conteúdo de terceiros</b>'));
  assert.ok(html.includes("window.lupaEscape(v.t)+'</p><p class=\"ch\">'+window.lupaEscape(v.ch)"));
  for(const [,script] of html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g))assert.doesNotThrow(()=>new Function(script));
});

// Invariante verificada no banco, não no texto da migration: toda tabela que
// não é lupa_state tem RLS ligado, forçado, nenhuma policy e nenhum grant para
// anon ou authenticated. Tabela com RLS forçado e sem policy não é "quase
// privada", é invisível.
test('PostgreSQL: só lupa_state é alcançável por chave de cliente',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;`);
    await db.exec(await readFile('supabase/migrations/001_lupa.sql','utf8'));

    const tables=await db.query(`select c.relname,c.relrowsecurity,c.relforcerowsecurity,
      (select count(*) from pg_policy p where p.polrelid=c.oid) as policies
      from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='public' and c.relkind='r' order by c.relname`);
    assert.equal(tables.rows.length,13);
    for(const table of tables.rows) {
      assert.equal(table.relrowsecurity,true,`${table.relname} sem RLS`);
      assert.equal(table.relforcerowsecurity,true,`${table.relname} sem force RLS`);
      if(table.relname==='lupa_state')assert.equal(Number(table.policies),4);
      else assert.equal(Number(table.policies),0,`${table.relname} tem policy`);
    }

    const grants=await db.query(`select table_name,grantee,privilege_type
      from information_schema.table_privileges
      where table_schema='public' and grantee in ('anon','authenticated')`);
    for(const grant of grants.rows)assert.equal(grant.table_name,'lupa_state',`grant indevido em ${grant.table_name}`);
    // lupa_state é liberada por coluna, e user_id não está entre as atualizáveis.
    const columnGrants=await db.query(`select column_name from information_schema.column_privileges
      where table_schema='public' and table_name='lupa_state' and grantee='authenticated' and privilege_type='UPDATE'`);
    assert.deepEqual(columnGrants.rows.map(row=>row.column_name).sort(),['revision','state','updated_at']);
  }finally{await db.close();}
});

test('conteúdo e cobrança mantêm as restrições de forma no banco',async()=>{
  const migration=await readFile('supabase/migrations/001_lupa.sql','utf8');
  assert.match(migration,/quiz_finish_click/);
  assert.match(migration,/youtube_id ~ '\^\[A-Za-z0-9_-\]\{11\}\$'/);
  // Idempotência do webhook é restrição de banco, não caminho de código.
  assert.match(migration,/unique \(provider, provider_event_id\)/);
  // E-mail transacional não reenvia quando um evento é reprocessado.
  assert.match(migration,/dedupe_key varchar\(700\) not null unique/);
  // A coluna provider não tem lista fechada: trocar de provedor não pede migration.
  assert.doesNotMatch(migration,/provider[a-z_]* in \('/);
});

test('login centers the brand and only reveals confirmation resend after another attempt',async()=>{
  const [html,route,script]=await Promise.all([
    readFile('src/lib/lupa/html.ts','utf8'),
    readFile('src/app/lupa/entrar/route.ts','utf8'),
    readFile('assets/lupa/auth.js','utf8'),
  ]);
  assert.match(html,/\.auth-header\{text-align:center\}/);
  assert.match(html,/<header class="auth-header">/);
  assert.match(route,/id="resendConfirmation"[^>]*hidden/);
  assert.match(script,/body\.action==='login' && \+\+loginAttempts>1/);
});

test('app is installable as a privacy-safe PWA and teaches Android and iPhone from Profile',async()=>{
  const [bridge,manifest,worker,render,headers]=await Promise.all([
    readFile('assets/lupa/bridge.js','utf8'),
    readFile('src/app/lupaapp/manifest.webmanifest/route.ts','utf8'),
    readFile('src/app/lupaapp/sw.js/route.ts','utf8'),
    readFile('src/lib/lupa/render.ts','utf8'),
    readFile('src/lib/lupa/html.ts','utf8'),
  ]);
  assert.match(render,/rel="manifest" href="\/lupaapp\/manifest\.webmanifest"/);
  assert.match(render,/rel="apple-touch-icon"/);
  assert.match(manifest,/display: 'standalone'/);
  assert.match(manifest,/purpose: 'maskable'/);
  assert.match(bridge,/serviceWorker\.register\('\/lupaapp\/sw\.js'/);
  assert.match(bridge,/updateViaCache:'none'/);
  assert.match(bridge,/\/api\/app-version/);
  assert.match(bridge,/A Lupa pode funcionar como um app/);
  assert.match(bridge,/tela inicial do celular/);
  assert.match(bridge,/android:\[/);
  assert.match(bridge,/ios:\[/);
  assert.match(bridge,/beforeinstallprompt/);
  assert.match(bridge,/Entrar na comunidade do WhatsApp/);
  assert.match(bridge,/boot\.communityUrl/);
  assert.match(bridge,/class="t" style="color:var\(--accent\)"/);
  assert.doesNotMatch(worker,/\/api\/lupa/);
  assert.doesNotMatch(worker,/cache\.put\(request,[\s\S]*request\.mode === 'navigate'/);
  assert.match(headers,/worker-src 'self'/);
  assert.match(headers,/manifest-src 'self'/);
});

test('Lupa Admin has its own install scope and all installed apps force fresh deployments',async()=>{
  const [layout,manifest,worker,adminRegister,versionRoute]=await Promise.all([
    readFile('src/app/lupaadmin/layout.tsx','utf8'),
    readFile('src/app/lupaadmin/manifest.webmanifest/route.ts','utf8'),
    readFile('src/app/lupaadmin/sw.js/route.ts','utf8'),
    readFile('src/app/lupaadmin/PwaRegister.tsx','utf8'),
    readFile('src/app/api/app-version/route.ts','utf8'),
  ]);
  assert.match(layout,/manifest: '\/lupaadmin\/manifest\.webmanifest'/);
  assert.match(manifest,/start_url: '\/lupaadmin'/);
  assert.match(manifest,/scope: '\/lupaadmin'/);
  assert.match(worker,/Service-Worker-Allowed': '\/lupaadmin'/);
  for(const register of [adminRegister]){
    assert.match(register,/updateViaCache: 'none'/);
    assert.match(register,/\/api\/app-version/);
    assert.match(register,/location\.reload\(\)/);
  }
  assert.match(versionRoute,/Cache-Control': 'no-store/);
});

test('admin stays restricted while regular signup and login lead to the app',async()=>{
  const [adminPage,adminGuard,authRoute,proxy]=await Promise.all([
    readFile('src/app/lupaadmin/page.tsx','utf8'),
    readFile('src/lib/lupa/admin.ts','utf8'),
    readFile('src/app/api/lupa/auth/route.ts','utf8'),
    readFile('src/proxy.ts','utf8'),
  ]);
  assert.match(adminPage,/if\(!isLupaAdmin\(auth\.user\)\)/);
  assert.match(adminGuard,/LUPA_ADMIN_EMAILS/);
  assert.match(authRoute,/body\.next\?\?'\/lupaapp'/);
  assert.match(authRoute,/data\.session && data\.user\?\.email_confirmed_at\) return json\(\{redirect:'\/lupaapp'\}\)/);
  assert.match(proxy,/pathname === '\/lupaadmin'/);
  assert.match(proxy,/refreshLupaSession\(request\)/);
  assert.match(proxy,/await supabase\.auth\.getUser\(\)/);
});

test('state validates both asset kinds and rejects malformed, unknown, oversized input',()=>{
  const snap={date:new Date().toISOString(),att:1,coreBad:false,vClass:'v-warn',keys:{pl:5,roe:20,dy:4,divida:1},why:'Meu estudo',risk:'<script>not executable text</script>',inputs:{a_pl:'5'}};
  const good={ativos_analises_v1:JSON.stringify([{ticker:'BBAS3',type:'acao',snapshots:[snap]}]),ativos_consent_v1:'1',ativos_perfil_v1:JSON.stringify({obj:'renda',tol:'estab',uso:'reinv'})};
  assert.deepEqual(validateState(good),good);
  assert.throws(()=>validateState({...good,owner_id:'"someone-else"'}));
  assert.throws(()=>validateState({ativos_analises_v1:'{}'}));
  assert.throws(()=>validateState({lupa_notas_video_v1:JSON.stringify({video:'a'.repeat(12001)})}));
  assert.throws(()=>validateState({ativos_perfil_v1:JSON.stringify({obj:'other',tol:'estab',uso:'reinv'})}));
  assert.throws(()=>validateState({ativos_analises_v1:JSON.stringify([{ticker:'A',type:'acao',snapshots:[]}])}));
});

test('PostgreSQL: anonymous denied, users isolated, owner immutable, stale writes refused',async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;
      insert into auth.users values('00000000-0000-0000-0000-000000000001'),('00000000-0000-0000-0000-000000000002');`);
    await db.exec(await readFile('supabase/migrations/001_lupa.sql','utf8'));
    async function asUser(id,fn){return db.transaction(async tx=>{
      await tx.exec('set local role authenticated');
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[id]);return fn(tx);
    });}
    const a='00000000-0000-0000-0000-000000000001',b='00000000-0000-0000-0000-000000000002';
    await asUser(a,tx=>tx.query('insert into public.lupa_state(user_id) values($1)',[a]));
    await asUser(b,tx=>tx.query('insert into public.lupa_state(user_id) values($1)',[b]));
    const rows=await asUser(a,tx=>tx.query('select user_id from public.lupa_state'));assert.deepEqual(rows.rows,[{user_id:a}]);
    await assert.rejects(asUser(a,tx=>tx.query('insert into public.lupa_state(user_id) values($1)',[b])));
    const other=await asUser(a,tx=>tx.query("update public.lupa_state set state='{}',revision=revision+1 where user_id=$1 returning user_id",[b]));assert.equal(other.rows.length,0);
    await assert.rejects(asUser(a,tx=>tx.query('update public.lupa_state set user_id=$1 where user_id=$2',[b,a])));
    await assert.rejects(asUser(a,tx=>tx.query('update public.lupa_state set revision=revision+2 where user_id=$1',[a])));
    const save=await asUser(a,tx=>tx.query("update public.lupa_state set state='{}',revision=1 where user_id=$1 and revision=0 returning revision",[a]));assert.equal(save.rows[0].revision,1);
    const stale=await asUser(a,tx=>tx.query("update public.lupa_state set state='{}',revision=1 where user_id=$1 and revision=0 returning revision",[a]));assert.equal(stale.rows.length,0);
    const deleted=await asUser(a,tx=>tx.query('delete from public.lupa_state where user_id=$1 returning user_id',[b]));assert.equal(deleted.rows.length,0);
    await assert.rejects(db.transaction(async tx=>{await tx.exec('set local role anon');await tx.query('select * from public.lupa_state');}));
  }finally{await db.close();}
});
