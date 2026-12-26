// Mock backend + real Chromium; never writes live game data. Run from repository root.
// Install playwright-core and @sparticuz/chromium under .cache; use available system browser libs.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {chromium}=require('../.cache/node_modules/playwright-core');
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
const mockScript=`window.supabase={createClient:()=>({from(table){const q={table,op:'select',filters:[]};const api={select(){return api},order(){return api},limit(){return api},eq(k,v){q.filters.push([k,v]);return api},neq(k,v){return api},update(values){q.op='update';q.values=values;return api},insert(values){q.op='insert';q.values=values;return api},upsert(values){q.op='insert';q.values=values;return api},delete(){q.op='delete';return api},then(a,b){return window.__db(q).then(a,b)}};return api},rpc(name,args){return window.__db({rpc:name,args})},storage:{from(){return {async upload(p,blob,options){await window.__upload(p,Array.from(new Uint8Array(await blob.arrayBuffer())),options.contentType);return {error:null}},getPublicUrl(p){return {data:{publicUrl:'https://game.test/media/'+p}}}}}},channel(){const a={on(){return a},subscribe(){return a}};return a}})};`;
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390,1440]){
  const now=()=>new Date().toISOString(),[a,b]=teams;
  const state={teams,players:[],settings:[{key:'hunt_started_at',value:now()},{key:'host_pin_sha256',value:crypto.createHash('sha256').update('goblet').digest('hex')}],stops_progress:Array.from({length:12},(_,i)=>({team_id:b.id,stop_number:i+1,riddle_solved:true,dare_done:true,host_status:'approved',dare_rejections:0})),game_meta:teams.map(t=>({team_id:t.id,free_hints_left:1,gauntlet_card:t.id===b.id?4:null,gauntlet_done:false,finished:false})),score_events:[],finishes:[],christmas_missions:[],host_broadcasts:[],broadcast_responses:[],broadcast_views:[]};
  const files=new Map(),errors=[];
  async function db(q){
   if(q.rpc==='read_broadcast_state')return {data:{server_now:now(),broadcasts:structuredClone(state.host_broadcasts),responses:structuredClone(state.broadcast_responses),views:structuredClone(state.broadcast_views)},error:null};
   if(q.rpc==='start_host_broadcast'){const r=state.host_broadcasts.find(b=>b.id===q.args.p_id);r.state='active';r.started_at=now();r.deadline_at=!r.timer_after_video&&r.duration_seconds?new Date(Date.now()+r.duration_seconds*1000).toISOString():null;return {data:null,error:null};}
   if(q.rpc==='complete_broadcast_video'){let v=state.broadcast_views.find(v=>v.broadcast_id===q.args.p_id&&v.team_id===q.args.p_team);if(!v){const b=state.host_broadcasts.find(b=>b.id===q.args.p_id);v={broadcast_id:b.id,team_id:q.args.p_team,video_finished_at:now(),deadline_at:b.duration_seconds?new Date(Date.now()+b.duration_seconds*1000).toISOString():null};state.broadcast_views.push(v);}return {data:structuredClone(v),error:null};}
   if(q.rpc==='end_host_broadcast'){const r=state.host_broadcasts.find(b=>b.id===q.args.p_id);r.state='ended';r.ended_at=now();return {data:null,error:null};}
   const rows=state[q.table];if(!rows)throw new Error('Unexpected table '+q.table);
   const matches=r=>q.filters.every(([k,v])=>r[k]===v);
   if(q.op==='select')return {data:structuredClone(rows.filter(matches)),error:null};
   if(q.op==='insert'){
    let r={...q.values};
    if(q.table==='host_broadcasts')Object.assign(r,{id:crypto.randomUUID(),state:'draft',created_at:now(),started_at:null,ended_at:null,deadline_at:null});
    if(q.table==='broadcast_responses')Object.assign(r,{host_status:r.host_status||'pending',dare_rejections:0,submitted_at:now()});
    rows.push(r);return {data:[structuredClone(r)],error:null};
   }
   if(q.op==='update'){
    const found=rows.filter(matches);for(const r of found){const was=r.host_status;Object.assign(r,q.values);
     if(q.table==='broadcast_responses'&&was==='pending'&&r.host_status==='approved'){const req=state.host_broadcasts.find(b=>b.id===r.broadcast_id);state.score_events.push({id:crypto.randomUUID(),team_id:r.team_id,points:req.points,description:'Broadcast',broadcast_id:req.id});}
     if(q.table==='broadcast_responses'&&was==='pending'&&r.host_status==='denied'){r.dare_rejections++;if(r.dare_rejections>=3)r.host_status='failed';}
    }return {data:structuredClone(found),error:null};
   }
   throw new Error('Unexpected write '+JSON.stringify(q));
  }
  const context=await browser.newContext({viewport:{width,height:900}});
  await context.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:mockScript}));
  await context.route('https://game.test/**',async r=>{
   const p=new URL(r.request().url()).pathname;
   if(p.startsWith('/media/')){const f=files.get(p.slice(7));return r.fulfill({status:f?200:404,contentType:f?.type||'text/plain',body:f?.bytes||''});}
   const f=['/play','/host'].includes(p)?'game.html':p.slice(1);
   if(!fs.existsSync(f))return r.fulfill({status:404,body:'Not found'});
   await r.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html',body:fs.readFileSync(f)});
  });
  async function open(team,route){
   const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
   await p.exposeFunction('__db',db);await p.exposeFunction('__upload',(name,bytes,type)=>{files.set(name,{bytes:Buffer.from(bytes),type});});
   await p.addInitScript(id=>localStorage.setItem('ght_team',id),team);
   await p.goto('https://game.test/'+route);await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded);return p;
  }
  const host=await open(a.id,'host');await host.locator('#pinIn').fill('goblet');await host.getByRole('button',{name:'Unlock',exact:true}).click();
  const player=await open(a.id,'play');await player.locator('#ansIn').fill('my unfinished venue answer');
  const workshop=await open(b.id,'play');
  await workshop.evaluate(()=>{S.gStart=serverNow()-40000;S.quiz={started:true,i:2,correct:1};persistWorkshopRuntime();render();});
  const videoBytes=fs.readFileSync('tests/fixtures/christmas-video.webm');
  await host.locator('#bcTitle').fill('Santa needs a campaign advert');await host.locator('#bcInstructions').fill('Record a festive advert with a slogan. Safe crew-only performance.');await host.locator('#bcPoints').fill('17');await host.locator('#bcMinutes').fill('5');
  await host.locator('#bcVideo').setInputFiles({name:'host.webm',mimeType:'video/webm',buffer:Buffer.from(videoBytes)});
  await host.getByRole('button',{name:'Save draft',exact:true}).click();
  await host.getByRole('button',{name:'📹 Broadcast & Pause Hunt',exact:true}).waitFor();
  assert.equal(state.host_broadcasts[0].state,'draft');await player.evaluate(()=>loadAll());assert.equal(await player.locator('#broadcastLayer').isVisible(),false,'Draft does not interrupt');
  await host.getByRole('button',{name:'📹 Broadcast & Pause Hunt',exact:true}).click();
  await player.evaluate(()=>loadAll());await workshop.evaluate(()=>loadAll());
  await player.locator('#broadcastTitle').waitFor({state:'visible'});assert.equal(await player.locator('#gameContent').evaluate(e=>e.inert),true);
  assert.ok((await player.locator('#broadcastLayer').textContent()).includes('+17 points'));
  
  assert.ok(await player.locator('#broadcastLayer video').count()===1||await player.getByRole('link',{name:'▶️ Open it',exact:true}).count()===1,'Inline playback or direct-open fallback available');
  for(const p of [player]){assert.equal(await p.locator('#broadcastFile').count(),0);await p.locator('#broadcastVideo').evaluate(v=>v.play());await p.waitForFunction(()=>S.broadcastViews.length>0);await p.waitForSelector('#broadcastFile');}
  await host.evaluate(()=>loadAll());
  const manual=host.locator('button[onclick^="hostStartBroadcastTimer"]');
  await manual.evaluate(e=>e.closest('details').open=true);await manual.click();await workshop.evaluate(()=>loadAll());await workshop.waitForSelector('#broadcastFile');
  const manualDeadline=state.broadcast_views.find(v=>v.team_id===b.id).deadline_at;
  await host.evaluate(({id,tid})=>hostStartBroadcastTimer(id,tid),{id:state.host_broadcasts[0].id,tid:b.id});assert.equal(state.broadcast_views.find(v=>v.team_id===b.id).deadline_at,manualDeadline,'Host briefing retry cannot extend timer');
  const freezeBefore=await workshop.evaluate(()=>workshopElapsed());
  // Response media is independent of a crew's main dare media.
  await player.evaluate(()=>{S.photo='blob:preserved-normal-proof';S.mediaType='video';});
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO5cAAAAASUVORK5CYII=','base64');
  await player.locator('#broadcastFile').setInputFiles({name:'response.png',mimeType:'image/png',buffer:png});assert.equal(await player.locator('#broadcastPreview img').count(),1);
  await player.getByRole('button',{name:'📤 Send proof',exact:true}).click();await player.getByText(/Proof sent. Waiting/).waitFor();
  assert.equal(await player.evaluate(()=>S.photo),'blob:preserved-normal-proof');
  assert.equal(await workshop.locator('[onclick*=declineBroadcast]').count(),0);assert.ok(await workshop.locator('#broadcastLayer').isVisible());
  await workshop.reload();await workshop.waitForFunction(()=>S._loaded&&S.overlayBroadcast);assert.equal(await workshop.evaluate(()=>S.quiz.i),2,'Quiz cursor survives refresh during pause');
  assert.ok(Math.abs((await workshop.evaluate(()=>workshopElapsed()))-freezeBefore)<1000,'Workshop elapsed frozen even across reload');
  await host.evaluate(()=>loadAll());await host.getByRole('button',{name:'✅ Accept +17',exact:true}).click();await player.evaluate(()=>loadAll());await player.getByText(/Accepted — \+17 points/).waitFor();
  assert.equal(state.score_events.filter(e=>e.broadcast_id).reduce((n,e)=>n+e.points,0),17);
  // Bonus review didn't disturb the other crew's timer or its quiz state.
  await host.getByRole('button',{name:'Resume hunt',exact:true}).click();await player.evaluate(()=>loadAll());await workshop.evaluate(()=>loadAll());
  assert.equal(await player.locator('#broadcastLayer').isVisible(),false);assert.equal(await player.locator('#ansIn').inputValue(),'my unfinished venue answer');assert.equal(await player.locator('#gameContent').evaluate(e=>e.inert),false);
  assert.equal(await workshop.evaluate(()=>S.quiz.i),2);assert.ok((await workshop.evaluate(()=>workshopElapsed()))-freezeBefore<2000,'Resume excludes broadcast interval');
  await player.getByRole('button',{name:'📹 Host requests & results',exact:true}).click();assert.ok((await player.locator('#screen').textContent()).includes('+17 points'));
  for(const p of [host,player,workshop]){assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+2),false,'No horizontal overflow at '+width);}
  assert.deepEqual(errors,[]);
  console.log(`PASS Chromium ${width}px: real host video upload/draft/launch; two crew interruption; photo response; native post-video timers without decline; workshop reload/frozen timing; host +17 acceptance; resume and typed answer recovery; history; no page errors/overflow.`);
  await context.close();
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
