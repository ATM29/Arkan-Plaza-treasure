// Chromium + in-memory backend. All URLs are intercepted; no live Supabase writes.
// Dependencies: playwright-core and @sparticuz/chromium installed under .cache.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
const mockScript=`window.supabase={createClient:()=>({from(table){const q={table,op:'select',filters:[]};const api={select(){return api},order(){return api},limit(){return api},eq(k,v){q.filters.push([k,v]);return api},neq(){return api},update(values){q.op='update';q.values=values;return api},insert(values){q.op='insert';q.values=values;return api},upsert(values){q.op='upsert';q.values=values;return api},then(a,b){return window.__db(q).then(a,b)}};return api},rpc(name,args){return window.__db({rpc:name,args})},channel(){const c={on(){return c},subscribe(){return c}};return c}})};`;
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390,1440]){
  const writes=[],errors=[],now=()=>new Date().toISOString();let broadcasts=[];
  const state={teams,players:[{id:'p1',name:'Star',team_id:teams[0].id}],settings:[{key:'hunt_started_at',value:now()}],stops_progress:[],game_meta:teams.map(t=>({team_id:t.id,free_hints_left:1,gauntlet_done:false,finished:false})),score_events:[],finishes:[],christmas_missions:[]};
  async function db(q){
   if(q.rpc==='read_broadcast_state')return {data:{server_now:now(),broadcasts:structuredClone(broadcasts),responses:[]},error:null};
   if(q.rpc)throw Error('Unexpected RPC '+q.rpc);
   const rows=state[q.table];if(!rows)throw Error('Unexpected table '+q.table);
   const found=rows.filter(r=>q.filters.every(([k,v])=>r[k]===v));
   if(q.op==='select')return {data:structuredClone(found),error:null};
   writes.push(q);
   if(q.op==='update'){found.forEach(r=>Object.assign(r,q.values));return {data:structuredClone(found),error:null};}
   if(q.op==='upsert'){
    const r=rows.find(r=>r.team_id===q.values.team_id&&r.stop_number===q.values.stop_number);
    if(r)return {data:[structuredClone(r)],error:null};
   }
   const r={...(q.table==='stops_progress'?{riddle_solved:false,dare_done:false,attempts:0}:{}),...q.values};rows.push(r);return {data:[structuredClone(r)],error:null};
  }
  const context=await browser.newContext({viewport:{width,height:900}});
  await context.route('https://cdn.jsdelivr.net/**',r=>r.fulfill({contentType:'application/javascript',body:mockScript}));
  await context.route('https://game.test/**',r=>{
   let f=new URL(r.request().url()).pathname;f=['/play','/host','/play.html','/host.html'].includes(f)?'game.html':f.slice(1);
   if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
   return r.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html',body:fs.readFileSync(f)});
  });
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('__db',db);
  await p.addInitScript(id=>{localStorage.setItem('ght_team',id);Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail){fail();}}});},teams[0].id);
  const lang=async code=>{await p.locator(`[data-language="${code}"]`).click();await p.waitForFunction(l=>document.documentElement.lang===l,code);};
  const noOverflow=async()=>assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`No overflow at ${width}`);
  await p.goto('https://game.test/play');await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded);
  await p.locator('#ansIn').fill('بيتس أوفيس');
  const before=await p.evaluate(()=>({team:S.team,score:myScore(),progress:JSON.stringify(S.progress),tab:S.tab}));
  await p.evaluate(()=>window.originalAnswer=document.getElementById('ansIn'));
  await lang('ar');
  assert.equal(await p.locator('html').getAttribute('dir'),'rtl');
  assert.equal(await p.locator('#ansIn').inputValue(),'بيتس أوفيس');
  assert.ok((await p.locator('#ansIn').getAttribute('placeholder')).includes('اكتبوا'));
  assert.ok(await p.evaluate(()=>originalAnswer===document.getElementById('ansIn')),'Same input DOM node');
  assert.deepEqual(await p.evaluate(()=>({team:S.team,score:myScore(),progress:JSON.stringify(S.progress),tab:S.tab})),before);
  assert.equal(writes.length,0,'Switch makes no backend writes');
  assert.ok((await p.locator('.riddle').textContent()).includes('عُملا سانتا'));
  assert.ok((await p.locator('#teamPill').textContent()).includes('زلاجات التلج'));
  assert.ok((await p.locator('#tabLetters').textContent()).includes('الحروف'));
  await noOverflow();
  await lang('en');assert.ok((await p.locator('.riddle').textContent()).includes("Santa's clients"));
  assert.equal(await p.locator('#ansIn').inputValue(),'بيتس أوفيس');
  await lang('ar');await p.evaluate(()=>submitAnswer(1));
  await p.locator('#revealOv').waitFor();
  assert.ok((await p.locator('#revealOv').textContent()).includes('اتحل اللغز'));
  assert.equal(state.score_events.filter(e=>e.description==='Stop 1 riddle solved').reduce((n,e)=>n+e.points,0),5,'Arabic answer scores existing +5 once');
  await p.evaluate(()=>closeReveal());await p.locator('#claimBtn').waitFor({state:'hidden'});
  // Select a dare and attach captured media without involving a live upload.
  await p.evaluate(()=>{localStorage.setItem(dareChoiceKey(1),'3');S.photo='data:video/webm;base64,GkXfow==';S.mediaType='video';renderDare(STOPS[0]);window.originalVideo=document.querySelector('#screen video');window.originalCamera=document.getElementById('videoCam');originalCamera.onchange=null;});
  await p.locator('#videoCam').setInputFiles({name:'retained.webm',mimeType:'video/webm',buffer:Buffer.from([1,2,3])});
  // The media input handler may replace the video preview; capture it afterwards.
  await p.evaluate(()=>{window.originalVideo=document.querySelector('#screen video');window.savedMedia=S.photo;window.savedType=S.mediaType;});
  await lang('en');await lang('ar');
  assert.ok(await p.evaluate(()=>originalVideo===document.querySelector('#screen video')&&originalCamera===document.getElementById('videoCam')&&S.photo===savedMedia&&S.mediaType===savedType),'Video preview, media state and file-input node preserved');
  assert.equal(await p.locator('#videoCam').evaluate(e=>e.files[0]?.name),'retained.webm');
  assert.ok((await p.locator('#screen').textContent()).includes('مهمة')||(await p.locator('#screen').textContent()).includes('التحدي'));
  await noOverflow();
  // A language toggle never restarts a running workshop or wipes its answer.
  await p.evaluate(()=>{S.meta.gauntlet_card=4;S.quiz={started:true,i:2,correct:1};S.gStart=serverNow()-20000;renderGauntlet();});
  await p.locator('#quizIn').fill('هدايا');
  const runtime=await p.evaluate(()=>({start:S.gStart,quiz:JSON.stringify(S.quiz)}));
  await lang('en');await lang('ar');
  assert.deepEqual(await p.evaluate(()=>({start:S.gStart,quiz:JSON.stringify(S.quiz)})),runtime);
  assert.equal(await p.locator('#quizIn').inputValue(),'هدايا');
  // All letter slots and the completed phrase remain left-to-right, even in RTL.
  await p.evaluate(()=>{S.progress=Array.from({length:18},(_,i)=>({team_id:S.team,stop_number:i+1,riddle_solved:true,dare_done:true}));S.tab='letters';renderLetters()});
  assert.equal(await p.locator('.letters').evaluate(e=>getComputedStyle(e).direction),'ltr');
  const positions=await p.locator('.lbox').evaluateAll(els=>els.map(e=>e.getBoundingClientRect().left));
  assert.ok(positions[0]<positions[1],'Puzzle slot 1 precedes slot 2 visually');
  assert.equal(await p.locator('.words').evaluate(e=>getComputedStyle(e).direction),'ltr');
  assert.equal(await p.locator('.words').textContent(),'GOLDENGOBLET');await noOverflow();
  // New authored nudges translate without disclosing name initials/length.
  await p.evaluate(()=>{const h=document.createElement('div');h.id='authoredHint';h.dataset.hintStop='14';h.textContent='❄️ '+STOPS[13].hint+' (free Snowflake used)';document.body.appendChild(h)});
  await p.waitForFunction(()=>document.getElementById('authoredHint').textContent.includes('عاصمة'));
  assert.ok(!/الاسم بالعربي|البيروتي|letters|starts with/.test(await p.locator('#authoredHint').textContent()));
  await lang('en');assert.ok((await p.locator('#authoredHint').textContent()).includes("Lebanon's coastal capital"));await lang('ar');
  await p.evaluate(()=>document.getElementById('authoredHint').remove());
  // Legacy contextual Arabic hints are reversible and don't expose the venue name.
  await p.evaluate(()=>{const h=document.createElement('div');h.id='hintTest';h.dataset.hintStop='14';h.textContent='❄️ Clue: starts with "A" · 9 letters (free Snowflake used)';document.body.appendChild(h)});
  await p.waitForFunction(()=>document.getElementById('hintTest').textContent.includes('الاسم بالعربي'));
  assert.ok((await p.locator('#hintTest').textContent()).includes('«ب»'));
  assert.ok(!(await p.locator('#hintTest').textContent()).includes('البيروتي'));
  await lang('en');assert.ok((await p.locator('#hintTest').textContent()).includes('starts with "A"'));await lang('ar');
  await p.evaluate(()=>document.getElementById('hintTest').remove());
  // Broadcast UI is Arabic, but custom host-written content is verbatim.
  // Keep the mocked read endpoint consistent so fallback polling cannot erase
  // the active test broadcast during a slower language-switch interaction.
  broadcasts=[{id:'test-broadcast',state:'active',title:'Star',instructions:'Please show the whole task',points:17,started_at:new Date(Date.now()-1000).toISOString(),video_url:'data:video/webm;base64,GkXfow=='}];
  await p.evaluate(items=>{S.broadcasts=items;syncBroadcastOverlay();},broadcasts);
  assert.ok((await p.locator('#broadcastLayer').textContent()).includes('قفوا في مكان آمن'));
  assert.equal(await p.locator('#broadcastTitle').textContent(),'Star');
  assert.ok((await p.locator('#broadcastLayer').textContent()).includes('Please show the whole task'));
  assert.ok(await p.locator('[data-language="en"]').isVisible(),'Language switch reachable during broadcast');
  await lang('en');await lang('ar');
  assert.ok(await p.locator('#broadcastLayer').isVisible());await noOverflow();
  await p.reload();await p.waitForFunction(()=>S._loaded);
  assert.equal(await p.locator('html').getAttribute('lang'),'ar','Preference persists after reload');
  // Every journey page uses the preference; a player called Star is not renamed.
  for(const file of ['index.html','join.html','scoreboard.html','arkan-treasure-hunt.html']){
   await p.goto('https://game.test/'+file);await p.waitForFunction(()=>!!globalThis.ArkanI18n);
   assert.equal(await p.locator('html').getAttribute('dir'),'rtl',file);
   await noOverflow();
   if(file==='join.html')assert.equal(await p.locator('#teams li').first().textContent(),'Star');
  }
  // Native destructive dialogs are translated, while PIN/RESET inputs remain literal.
  let dialog='';p.once('dialog',async d=>{dialog=d.message();await d.dismiss()});
  await p.evaluate(()=>confirm('Delete ALL score events? Teams stay. This cannot be undone.'));
  assert.ok(dialog.includes('تمسح كل'));
  p.once('dialog',d=>d.accept('RESET'));
  assert.equal(await p.evaluate(()=>prompt('Type RESET to wipe all scores, letters, workshop progress, missions, broadcasts and finishes.')),'RESET');
  assert.deepEqual(errors,[]);
  await context.close();
  console.log(`PASS Chromium ${width}px: bilingual pages, Arabic solve/scoring, live toggle, retained inputs/media, workshop clock, LTR puzzle, broadcast, persistence, custom text, dialogs and RTL layout.`);
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
