// Native local video, shared mock DB; every external request is intercepted.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/full-hunt-integration.cjs','utf8').match(/const fakeClient=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
(async()=>{const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 try{for(const width of [320,390])for(const lang of ['en','ar']){
 const contexts=[],pages=[],errors=[],now=()=>new Date().toISOString(),id=crypto.randomUUID();let failTimer=false;
 const b={id,title:'Santa needs a pose',instructions:'Show your safe festive team pose.',points:17,video_url:'https://game.test/tests/fixtures/christmas-video.webm',state:'active',started_at:now(),timer_after_video:true,duration_seconds:60,deadline_at:null};
 const state={teams,players:[],settings:[{key:'hunt_started_at',value:now()}],game_meta:teams.map(t=>({team_id:t.id,gauntlet_done:false,free_hints_left:1})),stops_progress:[],score_events:[],finishes:[],christmas_missions:[],views:[],responses:[]};
 async function db(q){
 if(q.rpc==='read_broadcast_state')return {data:{server_now:now(),broadcasts:[structuredClone(b)],responses:structuredClone(state.responses),views:structuredClone(state.views)},error:null};
 if(q.rpc==='complete_broadcast_video'){
  if(failTimer)return {error:{message:'Offline'}};
  let v=state.views.find(v=>v.team_id===q.args.p_team);if(!v){v={broadcast_id:id,team_id:q.args.p_team,video_finished_at:now(),deadline_at:new Date(Date.now()+60000).toISOString()};state.views.push(v);}return {data:structuredClone(v),error:null};
 }
 if(q.op==='select')return {data:structuredClone((state[q.table]||[]).filter(r=>q.filters.every(([k,v])=>r[k]===v))),error:null};
 throw Error('Unexpected write '+JSON.stringify(q));
 }
 async function open(index){const ctx=await browser.newContext({viewport:{width,height:880},isMobile:true,hasTouch:true});contexts.push(ctx);
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});if(u.hostname!=='game.test')return r.abort();let f=u.pathname.slice(1);if(f==='play')f='game.html';if(!fs.existsSync(f))return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.webm')?'video/webm':'text/html'});});
 await ctx.addInitScript(({team,lang})=>{localStorage.setItem('ght_team',team);localStorage.setItem('arkan_language',lang);},{team:teams[index].id,lang});const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));pages.push(p);await p.exposeFunction('__db',db);await p.goto('https://game.test/play');await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded&&S.overlayBroadcast);return p;
 }
 const p=await open(0),peer=await open(0),late=await open(1);
 assert.equal(state.views.length,0,'Launch/load does not start a timer');
 for(const page of pages){assert.equal(await page.locator('#broadcastFile').count(),0);assert.equal(await page.locator('[onclick*=declineBroadcast]').count(),0);assert.ok(await page.locator('#gameContent').evaluate(e=>e.inert));}
 await p.evaluate(()=>window.originalVideo=document.getElementById('broadcastVideo'));await p.evaluate(()=>loadAll());assert.ok(await p.evaluate(()=>originalVideo===document.getElementById('broadcastVideo')),'Polling never replaces the playing video');
 await p.locator('#broadcastVideo').evaluate(v=>v.play());await p.waitForFunction(id=>!!broadcastView(id),id);
 assert.equal(state.views.length,1);assert.ok(await p.locator('#broadcastFile').isVisible());
 const original={...state.views[0]};await peer.evaluate(()=>__rtDispatch(['broadcast_views']));await peer.waitForSelector('#broadcastFile');assert.equal(await peer.evaluate(id=>broadcastView(id).deadline_at,id),original.deadline_at);
 await p.reload();await p.waitForSelector('#broadcastFile');assert.equal(state.views[0].deadline_at,original.deadline_at,'Reload cannot replenish time');
 await p.locator('#broadcastVideo').evaluate(v=>v.play());await p.waitForFunction(()=>document.getElementById('broadcastVideo').ended);assert.equal(state.views[0].deadline_at,original.deadline_at,'Replay cannot restart countdown');
 assert.equal(await late.locator('#broadcastFile').count(),0,'Unwatched crew still has no timer');
 // Failure after native ended keeps the window, with an explicit retry.
 failTimer=true;await late.locator('#broadcastVideo').evaluate(v=>v.play());await late.waitForSelector('#broadcastTimerRetry:not([hidden])');assert.equal(state.views.length,1);
 failTimer=false;await late.click('#broadcastTimerRetry');await late.waitForSelector('#broadcastFile');assert.equal(state.views.length,2);assert.ok(state.views[1].deadline_at>original.deadline_at);
 // Time expiry closes upload controls, but not the request window or global pause.
 state.views[0].deadline_at=new Date(Date.now()-1000).toISOString();await p.evaluate(()=>loadAll());await p.evaluate(()=>broadcastTick());
 assert.equal(await p.locator('#broadcastFile').count(),0);assert.ok(await p.locator('#broadcastLayer').isVisible());assert.ok(await p.evaluate(()=>!!currentBroadcast()));assert.ok(await p.locator('#gameContent').evaluate(e=>e.inert));
 assert.ok(await late.locator('#broadcastFile').isVisible(),'Later crew still has time');
 state.responses.push({broadcast_id:id,team_id:teams[1].id,host_status:'approved',dare_rejections:0});await late.evaluate(()=>loadAll());assert.ok(await late.locator('#broadcastLayer').isVisible(),'Approval does not dismiss window');
 if(lang==='ar'){await p.waitForFunction(()=>document.getElementById('broadcastCountdown').textContent.includes('الوقت خلص'));assert.ok(!/Watch the video|Stay here|Send proof/.test(await p.locator('#broadcastLayer').innerText()));}
 b.state='ended';b.ended_at=now();for(const page of pages){await page.evaluate(()=>__rtDispatch(['host_broadcasts']));await page.waitForSelector('#broadcastLayer',{state:'hidden'});assert.ok(!await page.locator('#gameContent').evaluate(e=>e.inert));assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false);}
 assert.deepEqual(errors,[]);for(const ctx of contexts)await ctx.close();
 console.log(`PASS broadcast video timer ${width}px ${lang}: native ended, no launch timer/decline, persistent video and overlay, teammate/reload/replay sync, retry after offline, independent later crew, deadline hold, host-only resume, no errors/overflow.`);
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
