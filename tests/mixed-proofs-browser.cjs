// Real camera file handlers, upload blobs and host review against a mocked backend.
// No request ever reaches live Supabase or Storage.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/broadcast-browser.cjs','utf8').match(/const mockScript=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390])for(const lang of ['en','ar']){
  const team=teams[0].id,errors=[],uploads=new Map();
  const state={teams,players:[],settings:[{key:'hunt_started_at',value:new Date().toISOString()}],stops_progress:[{team_id:team,stop_number:1,riddle_solved:true,dare_done:false,dare_rejections:0,dare_level:1,dare_choice_locked:false,dare_legacy:false,dare_format_version:2},{team_id:team,stop_number:3,riddle_solved:true,dare_done:true,host_status:'approved'}],game_meta:teams.map(t=>({team_id:t.id,gauntlet_done:false,finished:false,free_hints_left:1})),score_events:[{team_id:team,stop_number:3,points:10,description:'Previous venue points'}],finishes:[],christmas_missions:[]};
  const context=await browser.newContext({viewport:{width,height:844},hasTouch:true,isMobile:true});
  await context.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
   if(url.hostname!=='game.test')return r.abort();
   if(url.pathname.startsWith('/media/')){const f=uploads.get(url.pathname.slice(7));return r.fulfill({status:f?200:404,body:f?.bytes||'',contentType:f?.type||'text/plain'});}
   let f=url.pathname.slice(1)||'index.html';if(['play','host'].includes(f))f='game.html';
   return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
  });
  const db=q=>{
   if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:[],responses:[]},error:null};
   assert.ok(!q.rpc,'Unexpected RPC');const rows=state[q.table];assert.ok(rows,'Unexpected table '+q.table);
   const found=rows.filter(row=>q.filters.every(([k,v])=>row[k]===v));
   if(q.op==='select')return {data:structuredClone(found),error:null};
   if(q.op==='update'){
    for(const row of found){const was=row.host_status;Object.assign(row,q.values);
     if(q.table==='stops_progress'){
      if(row.host_status==='pending'&&was!=='pending')row.dare_choice_locked=true;
      if(was==='pending'&&row.host_status==='denied'){row.dare_rejections++;if(row.dare_rejections===3)row.host_status='failed';}
      if(was==='pending'&&row.host_status==='approved'){row.dare_done=true;state.score_events.push({team_id:team,stop_number:row.stop_number,points:5+(row.dare_level-1)*5,description:'Approved dare'});}
     }
    }return {data:structuredClone(found),error:null};
   }
   throw new Error('Unexpected write '+q.op);
  };
  await context.addInitScript(({team,lang})=>{localStorage.setItem('ght_team',team);localStorage.setItem('arkan_language',lang);sessionStorage.setItem('ght_jumped','1');},{team,lang});
  const open=async route=>{
   const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
   await p.exposeFunction('__db',db);await p.exposeFunction('__upload',(path,bytes,type)=>{uploads.set(path,{bytes:Buffer.from(bytes),type});});
   await p.goto('https://game.test/'+route);await p.waitForFunction(()=>S._loaded);return p;
  };
  const p=await open('play');
  const choose=async(n,level)=>{const button=p.locator(`[onclick="chooseDare(${n},${level})"]`);if(!await button.isVisible())await button.locator('..').locator('summary').tap();await button.tap();await p.waitForFunction(([n,level])=>document.querySelector(`[onclick="chooseDare(${n},${level})"]`)?.classList.contains('main'),[n,level]);};
  await choose(1,1);
  assert.equal(await p.locator('[onclick="$(\'camera\').click()"] ').count(),1);
  assert.equal(await p.locator('[onclick="$(\'videoCam\').click()"] ').count(),0,'Photo task does not misleadingly offer video');
  const png=Buffer.from(await p.evaluate(async()=>{const c=document.createElement('canvas');c.width=16;c.height=16;c.getContext('2d').fillRect(0,0,16,16);return [...new Uint8Array(await (await new Promise(r=>c.toBlob(r))).arrayBuffer())];}));
  await p.locator('#camera').setInputFiles({name:'tableau.png',mimeType:'image/png',buffer:png});await p.locator('#claimBtn').waitFor();
  await p.locator('[data-language="en"]').tap();await p.locator('[data-language="ar"]').tap();
  assert.equal(await p.evaluate(()=>S.mediaType),'image','Language switch preserves photo');
  await p.reload();await p.waitForFunction(()=>S._loaded);await p.locator('#claimBtn').waitFor();
  assert.equal(await p.evaluate(()=>S.mediaType),'image','Photo survives reload in IndexedDB');
  const host=await open('host');await host.evaluate(()=>{S.hostMode=true;go('host');});
  for(let attempt=1;attempt<=3;attempt++){
   if(attempt>1){await p.locator('#camera').setInputFiles({name:'retake.png',mimeType:'image/png',buffer:png});}
   await p.locator('#claimBtn').tap();await p.waitForFunction(()=>S.progress.find(r=>r.stop_number===1).host_status==='pending');
   await host.evaluate(()=>loadAll());
   const key=team+'_1';assert.ok((await host.locator('#reviewList').textContent()).includes(lang==='ar'?JSON.parse(fs.readFileSync('locales/ar.json'))['Christmas Celebrity Freeze']:'Christmas Celebrity Freeze'));
   assert.doesNotMatch(await host.locator('#reviewList').textContent(),/\b0\+ seconds|\b0-second/);
   await host.locator('#rc_'+key).fill('Please show the whole photo checklist');
   await host.locator(`[onclick^="reviewDecision('${team}',1,false"]`).tap();
   await p.evaluate(()=>loadAll());
   assert.equal(state.stops_progress[0].dare_rejections,attempt);
   if(attempt<3){
    assert.equal(await p.locator('[onclick^="chooseDare("]').count(),0,'Retry cannot change difficulty');
    assert.equal(await p.evaluate(()=>S.progress[0].dare_format_version),2);
   }
  }
  assert.equal(state.stops_progress[0].host_status,'failed');
  assert.equal(await p.evaluate(()=>activeStop()),2,'Only this dare closes; next active venue opens');
  assert.equal(await p.evaluate(()=>lettersCount()),1,'Retired completed venue adds no letter');
  assert.equal(state.score_events.reduce((n,e)=>n+e.points,0),10,'No deduction from previously earned points');
  state.stops_progress.push({team_id:team,stop_number:2,riddle_solved:true,dare_done:false,dare_rejections:0,dare_level:1,dare_choice_locked:false,dare_format_version:2});
  await p.evaluate(()=>loadAll());await choose(2,1);
  await p.locator('#camera').setInputFiles({name:'switch.png',mimeType:'image/png',buffer:png});
  await choose(2,2);
  assert.equal(await p.evaluate(()=>S.photo),null,'Switch before submission clears incompatible media');
  assert.equal(await p.locator('[onclick="$(\'camera\').click()"] ').count(),0);
  assert.equal(await p.locator('[onclick="$(\'videoCam\').click()"] ').count(),1);
  const before=uploads.size;
  await p.evaluate(()=>{S.photo='data:image/png;base64,AA==';S.mediaType='image';return acceptDare(2);});
  assert.equal(uploads.size,before,'Wrong photo for a video task is rejected before upload');
  const bytes=await p.evaluate(async()=>{
   const canvas=document.createElement('canvas');canvas.width=32;canvas.height=32;const g=canvas.getContext('2d');g.fillRect(0,0,32,32);
   const recorder=new MediaRecorder(canvas.captureStream(5),{mimeType:'video/webm'}),chunks=[];
   return new Promise(resolve=>{recorder.ondataavailable=e=>chunks.push(e.data);recorder.onstop=async()=>resolve([...new Uint8Array(await new Blob(chunks,{type:'video/webm'}).arrayBuffer())]);recorder.start();setTimeout(()=>recorder.stop(),300);});
  });
  await p.locator('#videoCam').setInputFiles({name:'performance.webm',mimeType:'video/webm',buffer:Buffer.from(bytes)});await p.locator('#claimBtn').tap();
  await p.waitForFunction(()=>S.progress.find(r=>r.stop_number===2).host_status==='pending');
  await host.evaluate(()=>loadAll());await host.locator(`[onclick^="reviewDecision('${team}',2,true"]`).tap();
  await p.evaluate(()=>loadAll());
  assert.equal(state.score_events.reduce((n,e)=>n+e.points,0),20,'Approved level-2 video adds +10 once');
  state.stops_progress.push({team_id:team,stop_number:4,riddle_solved:true,dare_done:false,dare_rejections:0,dare_level:1,dare_choice_locked:false,dare_format_version:2});
  await p.evaluate(()=>loadAll());await choose(4,3);
  const beforePhoto=uploads.size;
  await p.evaluate(()=>{S.photo='data:video/webm;base64,AA==';S.mediaType='video';return acceptDare(4);});
  assert.equal(uploads.size,beforePhoto,'Wrong video for a photo task is rejected before upload');
  await p.locator('#camera').setInputFiles({name:'hard-tableau.png',mimeType:'image/png',buffer:png});
  await p.locator('#claimBtn').tap();await p.waitForFunction(()=>S.progress.find(r=>r.stop_number===4).host_status==='pending');
  await host.evaluate(()=>loadAll());await host.locator(`[onclick^="reviewDecision('${team}',4,true"]`).tap();
  await p.evaluate(()=>loadAll());
  assert.equal(state.score_events.reduce((n,e)=>n+e.points,0),35,'Approved hard photo adds +15 once');
  assert.ok([...uploads.values()].some(f=>f.type==='image/png'));
  assert.ok([...uploads.values()].some(f=>f.type==='video/webm'));
  await p.locator('#tabLetters').tap();assert.equal(await p.locator('.lbox').count(),12);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);await context.close();
  console.log(`PASS mixed proofs ${width}px ${lang}: real PNG/WebM uploads, capture controls, reload/language retention, photo retries, host review, archived-score retention and 12 active slots.`);
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
