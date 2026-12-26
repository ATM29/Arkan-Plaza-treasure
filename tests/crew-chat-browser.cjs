// Real Chromium + isolated local PostgreSQL chat RPCs. All network intercepted.
// No production writes, remote realtime service or background OS delivery claims.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/i18n-browser.cjs','utf8').match(/const mockScript=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 try{for(const width of [320,390])for(const lang of ['en','ar']){
  const db=new PGlite(),pages=[],contexts=[],errors=[],gameWrites=[],calls=[],offline=new Set(),lostAck=new Set();let queue=Promise.resolve();
  const rows=async(q,p=[])=>(await db.query(q,p)).rows,sql=q=>db.exec(q);
  try{
   await sql('create role anon;create role authenticated;grant usage on schema public to anon,authenticated;');
   const schema=fs.readFileSync('schema.sql','utf8');
   for(const t of ['teams','players','settings'])await sql(schema.match(new RegExp('create table if not exists public\\.'+t+' \\([\\s\\S]*?\\n\\);'))[0]);
   await sql('alter table teams add active boolean not null default true');
   for(const t of teams)await db.query('insert into teams(id,name) values($1,$2)',[t.id,t.name]);
   const player=crypto.randomUUID();await db.query('insert into players(id,team_id,name) values($1,$2,$3)',[player,teams[0].id,'مريم <b>Star</b>']);
   const hash=crypto.createHash('sha256').update('goblet').digest('hex');await db.query('insert into settings values($1,$2)',['host_pin_sha256',hash]);
   await sql(fs.readFileSync('migrations/20261124_crew_chat.sql','utf8'));
   const state={teams,players:[{id:player,team_id:teams[0].id,name:'مريم <b>Star</b>'}],settings:[{key:'hunt_started_at',value:'2026-11-24T12:00:00Z'},{key:'host_pin_sha256',value:hash},{key:'crew_chat_enabled',value:'true'}],game_meta:teams.map(t=>({team_id:t.id,free_hints_left:1})),stops_progress:[],score_events:[],finishes:[],christmas_missions:[]};
   const signatures={open_crew_chat:['p_token','p_team','p_player','p_host_pin'],read_crew_chat:['p_token','p_team','p_before'],send_crew_chat:['p_token','p_id','p_body','p_team']};
   async function execute(q,label){
    if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:[],responses:[],views:[]},error:null};
    if(q.rpc){
     assert.ok(signatures[q.rpc],'Unexpected RPC '+q.rpc);calls.push({label,...q});
     if(offline.has(label))return {data:null,error:{message:'Offline'}};
     const args=signatures[q.rpc].map(k=>q.args?.[k]??null);
     try{const data=(await rows(`select ${q.rpc}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args))[0].result;
      if(q.rpc==='send_crew_chat'&&lostAck.delete(label))return {data:null,error:{message:'Response lost after commit'}};
      return {data,error:null};
     }catch(e){return {data:null,error:{message:e.message}};}
    }
    const source=state[q.table];assert.ok(source,'Unexpected table '+q.table);
    if(q.op!=='select'){gameWrites.push(q);throw Error('Chat must never write gameplay');}
    return {data:structuredClone(source.filter(r=>q.filters.every(([k,v])=>r[k]===v))),error:null};
   }
   async function page(label,team,mode='play',named=false){
    const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});contexts.push(context);
    await context.route('**/*',r=>{
     const url=new URL(r.request().url());if(url.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
     if(url.hostname!=='game.test')return r.abort();let f=url.pathname.slice(1);if(['play','host'].includes(f))f='game.html';
     if(!fs.existsSync(f))return r.fulfill({status:404,body:''});return r.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html',body:fs.readFileSync(f)});
    });
    const p=await context.newPage();pages.push(p);p.on('pageerror',e=>errors.push(e.message));
    await p.exposeFunction('__db',q=>{const job=queue.then(()=>execute(q,label));queue=job.catch(()=>{});return job;});
    await p.addInitScript(({team,lang,player,named})=>{localStorage.setItem('ght_team',team);localStorage.setItem('arkan_language',lang);if(named)localStorage.setItem('ght_player_id',player);window.__chatHidden=false;Object.defineProperty(document,'hidden',{get:()=>__chatHidden});Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail){fail();}}});},{team,lang,player,named});
    await p.goto('https://game.test/'+mode);await p.waitForFunction(()=>S._loaded);return p;
   }
   const a=await page('a',teams[0].id,'play',true),mate=await page('mate',teams[0].id),b=await page('b',teams[1].id),host=await page('host',teams[0].id,'host');
   await host.locator('#pinIn').fill('goblet');await host.locator('[onclick="hostLogin()"]').click();
   for(const p of [a,mate,b,host]){await p.locator('#chatLaunch').waitFor({state:'visible'});await p.waitForFunction(()=>!document.getElementById('chatSend').disabled);}
   const send=async(p,text)=>{await p.locator('#chatText').fill(text);await p.locator('#chatSend').click();await p.waitForFunction(()=>!document.getElementById('chatSend').disabled);};
   await a.locator('#chatLaunch').click();await a.locator('#chatText').fill('draft مرحبًا');
   await a.locator(`[data-language="${lang==='en'?'ar':'en'}"]`).evaluate(el=>el.click());
   assert.equal(await a.locator('#chatText').inputValue(),'draft مرحبًا','Language toggle preserves draft');
   await a.evaluate(lang=>ArkanI18n.setLanguage(lang),lang);
   const text='Hello hosts مرحبًا <img src=x onerror="window.__chatInjected=1">';await send(a,text);
   await mate.waitForFunction(()=>!document.getElementById('chatUnread').hidden);await host.waitForFunction(()=>!document.getElementById('chatUnread').hidden);
   assert.equal(await b.locator('#chatUnread').isVisible(),false,'No other-crew unread leak');
   await mate.locator('#chatLaunch').click();await mate.locator('.chat-message p').filter({hasText:text}).waitFor();
   assert.ok(await mate.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1&&document.getElementById('chatDialog').scrollWidth<=document.getElementById('chatDialog').clientWidth+1),'Open chat has no horizontal overflow');
   assert.equal(await mate.locator('.chat-message img').count(),0,'No message HTML execution');assert.equal(await mate.evaluate(()=>window.__chatInjected),undefined);
   assert.equal(await mate.locator('.chat-meta b').first().textContent(),'مريم <b>Star</b>','Roster name rendered verbatim');
   await host.locator('#chatLaunch').click();await host.locator('.chat-message p').filter({hasText:text}).waitFor();
   await send(host,'Reply to crew A رد خاص للفريق الأول');await a.locator('.chat-message p').filter({hasText:'Reply to crew A'}).waitFor();
   await b.locator('#chatLaunch').click();await b.waitForTimeout(3500);assert.ok(!(await b.locator('#chatMessages').innerText()).includes(text),'No other-crew history');
   await b.locator('#chatClose').click();
   await host.locator(`#chatRooms button[data-team="${teams[1].id}"]`).click();await send(host,'Reply only to crew B');
   await b.waitForFunction(()=>!document.getElementById('chatUnread').hidden);await b.locator('#chatLaunch').click();await b.locator('.chat-message p').filter({hasText:'Reply only to crew B'}).waitFor();
   assert.ok(!(await a.locator('#chatMessages').innerText()).includes('Reply only to crew B'),'Host reply stays in selected room');
   // A saved-but-unacknowledged send retries the same ID, including after reload.
   lostAck.add('a');await send(a,'Saved but response lost');await a.waitForFunction(()=>document.getElementById('chatText').value==='Saved but response lost');
   assert.match(await a.locator('#chatStatus').textContent(),lang==='ar'?/المسوّدة/:/draft/);
   await a.reload();await a.waitForFunction(()=>S._loaded);await a.locator('#chatLaunch').waitFor({state:'visible'});await a.waitForFunction(()=>!document.getElementById('chatSend').disabled);await a.locator('#chatLaunch').click();
   assert.equal(await a.locator('#chatText').inputValue(),'Saved but response lost');await a.locator('#chatSend').click();await a.waitForFunction(()=>!document.getElementById('chatSend').disabled&&document.getElementById('chatText').value==='');
   assert.equal((await rows("select count(*)::int n from crew_chat_messages where body='Saved but response lost'"))[0].n,1,'Reload/retry remains exactly once');
   // Offline drafts and unread retention while the phone is hidden.
   offline.add('a');await a.locator('#chatText').fill('Offline draft نص');await a.locator('#chatSend').click();await a.waitForFunction(()=>!document.getElementById('chatSend').disabled);assert.equal(await a.locator('#chatText').inputValue(),'Offline draft نص');
   offline.delete('a');await a.locator('#chatSend').click();await a.waitForFunction(()=>document.getElementById('chatText').value==='');
   await a.locator('#chatClose').click();await a.evaluate(()=>{window.__chatHidden=true;});
   await host.locator(`#chatRooms button[data-team="${teams[0].id}"]`).click();await send(host,'While player was away');
   await a.evaluate(()=>{window.__chatHidden=false;document.dispatchEvent(new Event('visibilitychange'));});await a.waitForFunction(()=>!document.getElementById('chatUnread').hidden);
   await a.locator('#chatLaunch').click();await a.locator('.chat-message p').filter({hasText:'While player was away'}).waitFor();await a.locator('#chatClose').click();
   if(width===320&&lang==='en'){
    await sql("insert into crew_chat_messages(id,team_id,sender_role,sender_name,body) select gen_random_uuid(),'"+teams[0].id+"','host','Host','history '||i from generate_series(1,205)i");
    await a.locator('#chatLaunch').click();await a.waitForFunction(()=>document.querySelectorAll('#chatMessages .chat-message').length===100);
    await a.locator('#chatOlder').click();await a.waitForFunction(()=>document.querySelectorAll('#chatMessages .chat-message').length===200);
    await a.evaluate(()=>{document.getElementById('chatMessages').scrollTop=0;window.keptMessage=document.querySelector('#chatMessages article');});
    await send(host,'New while reading history');await a.locator('#chatNew').waitFor({state:'visible'});
    assert.ok(await a.evaluate(()=>keptMessage===document.querySelector('#chatMessages article')),'Appending preserves message DOM and scrollback');
    assert.ok(await a.locator('#chatUnread').isVisible(),'Reading older history does not mark unseen messages read');
    await a.locator('#chatNew').click();await a.waitForFunction(()=>document.getElementById('chatUnread').hidden);
    await a.locator('#chatClose').click();
   }
   // Chat never rebuilds captured proof or a running game's DOM.
   await a.evaluate(()=>{loadAll=async()=>true;S.progress=[{team_id:S.team,stop_number:1,riddle_solved:true}];localStorage.setItem(dareChoiceKey(1),'1');S.photo='data:image/png;base64,iVBORw0KGgo=';S.mediaType='image';renderDare(STOPS[0]);window.keptPreview=document.querySelector('#screen img');window.keptCamera=document.getElementById('camera');});
   await a.locator('#chatLaunch').click();await a.locator('#chatText').fill('unsent draft');await a.locator('#chatClose').click();
   assert.ok(await a.evaluate(()=>keptPreview===document.querySelector('#screen img')&&keptCamera===document.getElementById('camera')&&S.photo.includes('base64')),'Proof survives chat');
   // Paused game still has host contact; closing chat does not resume the hunt.
   await a.evaluate(()=>{S.broadcasts=[{id:'test-pause',state:'active',title:'Paused',instructions:'Wait for host',points:5,started_at:new Date().toISOString()}];render();});
   await a.locator('#broadcastLayer').waitFor({state:'visible'});await a.locator('#chatLaunch').click();await a.locator('#chatDialog').waitFor({state:'visible'});await a.locator('#chatClose').click();assert.ok(await a.locator('#broadcastLayer').isVisible());
   // Host lock must immediately close host chat and hide its content.
   await host.locator('#chatClose').click();await host.evaluate(()=>{S.hostMode=false;render();});assert.ok(await host.locator('#chatLaunch').isHidden());assert.ok(await host.locator('#chatOverlay').isHidden());assert.equal(await host.locator('.chat-message').count(),0,'Lock clears host transcript DOM');
   // Feature kill switch does not change gameplay.
   await b.evaluate(()=>{S.settings.crew_chat_enabled='false';ArkanCrewChat.sync();});assert.ok(await b.locator('#chatLaunch').isHidden());
   assert.equal(gameWrites.length,0);assert.deepEqual(state.score_events,[]);assert.deepEqual(errors,[]);
   for(const p of [a,mate,b,host])assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}px ${lang} no overflow`);
   assert.equal(calls.filter(q=>q.label==='a'&&q.rpc==='send_crew_chat'&&q.args.p_body==='Saved but response lost').length,2);
   console.log(`PASS crew chat ${width}px ${lang}: host/two crews/teammate, scoped messages, unread, Arabic, safe text, lost-ack reload retry, offline draft, proof/pause preservation, lock and kill switch; no gameplay writes/errors/overflow.`);
  }finally{await Promise.all(contexts.map(c=>c.close()));await queue;await db.close();}
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
