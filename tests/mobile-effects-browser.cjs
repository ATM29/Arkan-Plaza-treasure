// Touch + native Web Audio regression. Every backend request is intercepted.
// Uses real Chromium oscillators (headless output is muted), with instrumentation
// for scheduling/activation assertions. Never connects to the live event.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
const mock=fs.readFileSync('tests/i18n-browser.cjs','utf8').match(/const mockScript=`([\s\S]*?)`;/)[1];
async function setup(browser,width=390,lang='en',mode='native'){
 const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
 const state={teams,players:[],settings:[{key:'hunt_started_at',value:new Date().toISOString()}],stops_progress:[],game_meta:teams.map(t=>({team_id:t.id,free_hints_left:1,gauntlet_done:false,finished:false})),score_events:[],finishes:[],christmas_missions:[]};
 const writes=[],errors=[],requests=[];
 await context.route('**/*',r=>{
  const url=new URL(r.request().url());requests.push(url.hostname);
  if(url.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
  if(url.hostname!=='game.test')return r.abort();
  let f=url.pathname.slice(1)||'index.html';if(['play','host'].includes(f))f='game.html';
  if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
  return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
 });
 const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
 await p.exposeFunction('__db',q=>{
  if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:[],responses:[]},error:null};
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
 });
 await p.addInitScript(({lang,team,mode})=>{
  localStorage.setItem('arkan_language',lang);localStorage.setItem('ght_team',team);sessionStorage.setItem('ght_jumped','1');
  Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail){fail();}}});
  window.__audio={created:0,resumed:0,starts:0,frequencies:[]};window.__contexts=[];
  const Native=window.AudioContext;
  if(mode==='unsupported'){window.AudioContext=undefined;window.webkitAudioContext=undefined;return;}
  window.AudioContext=class extends Native{
   constructor(...args){super(...args);window.__audio.created++;window.__contexts.push(this);}
   resume(){window.__audio.resumed++;return mode==='blocked'?Promise.reject(new Error('Simulated browser activation denial')):super.resume();}
   createOscillator(){const o=super.createOscillator(),start=o.start.bind(o);o.start=(...args)=>{window.__audio.starts++;window.__audio.frequencies.push(o.frequency.value);return start(...args)};return o;}
  };
 },{lang,team:teams[0].id,mode});
 const open=async(path='play')=>{await p.goto('https://game.test/'+path);await p.locator('.sound-toggle').waitFor();if(path==='play')await p.waitForFunction(()=>S._loaded);};
 return {context,p,state,writes,errors,requests,open};
}
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390])for(const lang of ['en','ar']){
  const {context,p,state,writes,errors,requests,open}=await setup(browser,width,lang);
  await open();await p.waitForTimeout(650);
  assert.equal(await p.locator('.sound-toggle').getAttribute('aria-pressed'),'false');
  assert.equal(await p.evaluate(()=>__audio.created),0,'No AudioContext or autoplay on fresh load');
  await p.locator('#ansIn').fill('retained answer');
  const markerBefore=await p.locator('.tab-marker').evaluate(e=>e.style.transform);
  await p.evaluate(()=>{
   window.__touchSnapshot=null;
   document.addEventListener('click',()=>{
    // Sample inside the animation window, not after a remote tap round-trip.
    queueMicrotask(()=>{
     window.__touchSnapshot={rings:document.querySelectorAll('.touch-ring').length,
      moving:document.querySelector('#screen').getAnimations({subtree:true}).some(a=>a.playState==='running'),
      marker:document.querySelector('.tab-marker').style.transform};
    });
   },{once:true});
  });
  await p.locator('#tabLetters').tap();await p.waitForFunction(()=>__touchSnapshot!==null);
  const touch=await p.evaluate(()=>__touchSnapshot);
  assert.ok(touch.rings>0,'Touch gets a visible ripple without hovering');
  assert.ok(touch.moving,'Touch tab changes animate');
  assert.notEqual(touch.marker,markerBefore,'The active tab marker moves');
  assert.equal(await p.evaluate(()=>__audio.starts),0,'Taps are silent before opt-in');
  await p.waitForTimeout(520);
  await p.waitForFunction(()=>Math.abs(document.querySelector('.tab-marker').getBoundingClientRect().left-document.querySelector('#tabLetters').getBoundingClientRect().left)<2);
  await p.locator('#tabPlay').tap();await p.waitForTimeout(550);
  // Opting in is a trusted touch gesture, not a programmatic sound/autoplay call.
  const original=await p.locator('#ansIn').inputValue();
  await p.locator('.sound-toggle').tap();await p.waitForFunction(()=>__audio.starts>=2);
  assert.equal(await p.locator('.sound-toggle').getAttribute('aria-pressed'),'true');
  assert.equal(await p.evaluate(()=>localStorage.getItem('arkan_sound')),'on');
  assert.equal(await p.locator('#ansIn').inputValue(),original,'Sound control leaves answers alone');
  assert.equal(writes.length,0,'Motion and sound opt-in never write gameplay');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Three top controls fit narrow phone');
  await p.waitForTimeout(500);
  // Exercise the actual Arabic/English answer handler and its letter feedback.
  await p.locator('#ansIn').fill(lang==='ar'?'بيتس أوفيس':'PetsOffice');
  const countBefore=await p.evaluate(()=>__audio.starts);
  await p.locator('[onclick="submitAnswer(1)"]').tap();
  await p.locator('#revealOv').waitFor();await p.waitForTimeout(90);
  assert.ok(await p.locator('.celebration i').count()>=10,'Letter unlock visibly celebrates');
  assert.ok(await p.evaluate(()=>__audio.starts>=3),'Native chimes were scheduled after activation');
  await p.waitForTimeout(500);
  const afterLetter=await p.evaluate(()=>__audio.starts);assert.ok(afterLetter>countBefore);
  await p.evaluate(()=>renderReveal());await p.waitForTimeout(90);
  assert.equal(await p.evaluate(()=>__audio.starts),afterLetter,'Repeated reveal/poll never replays the same sound');
  assert.equal(state.score_events.filter(e=>e.description==='Stop 1 riddle solved').reduce((n,e)=>n+e.points,0),5,'Existing score remains +5 once');
  await p.evaluate(()=>{document.getElementById('revealOv').remove();S.reveal=null;renderRiddle(STOPS[0]);});
  await p.waitForTimeout(600);
  // Real shared dare approval arrives through the existing loader.
  state.stops_progress[0].dare_done=true;state.stops_progress[0].host_status='approved';
  const beforeApproval=await p.evaluate(()=>__audio.starts);
  await p.evaluate(()=>loadAll());await p.waitForTimeout(100);
  assert.ok(await p.evaluate(()=>__audio.starts)>beforeApproval,'Approved challenge produces a completion cue');
  const approved=await p.evaluate(()=>__audio.starts);await p.evaluate(()=>loadAll());await p.waitForTimeout(100);
  assert.equal(await p.evaluate(()=>__audio.starts),approved,'Identical approval polling stays quiet');
  // Media playback suppresses effects and stops anything already ringing.
  await p.evaluate(()=>{const video=document.createElement('video');video.id='mediaTest';Object.defineProperty(video,'paused',{get:()=>false});Object.defineProperty(video,'ended',{get:()=>false});document.body.appendChild(video);video.dispatchEvent(new Event('play'));uiFeedback('correct','during-media');});
  const mediaCount=await p.evaluate(()=>__audio.starts);await p.waitForTimeout(180);
  assert.equal(await p.evaluate(()=>__audio.starts),mediaCount,'No cues over host/proof video');
  await p.evaluate(()=>document.getElementById('mediaTest').remove());
  await p.locator('.sound-toggle').tap();await p.waitForTimeout(100);
  assert.equal(await p.locator('.sound-toggle').getAttribute('aria-pressed'),'false');
  assert.equal(await p.evaluate(()=>__contexts[0].state),'suspended','Mute releases the audio engine');
  const muted=await p.evaluate(()=>__audio.starts);await p.evaluate(()=>uiFeedback('finish','muted-test'));await p.waitForTimeout(100);
  assert.equal(await p.evaluate(()=>__audio.starts),muted,'Muted success cues remain silent');
  // Saved preference persists between all pages, but never unlocks by itself.
  await p.locator('.sound-toggle').tap();await p.waitForFunction(()=>__contexts[0].state==='running');
  for(const page of ['index.html','join.html','scoreboard.html','host','arkan-treasure-hunt.html']){
   await open(page);await p.waitForTimeout(80);
   assert.equal(await p.locator('.sound-toggle').getAttribute('aria-pressed'),'true',page);
   assert.equal(await p.evaluate(()=>__audio.created),0,'Saved-on page waits for a trusted gesture');
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),page+' fits');
  }
  await p.locator('.sound-toggle').tap();await p.waitForFunction(()=>__audio.starts>0);
  // Reduced motion cancels enhancements immediately; sound preference is separate.
  await p.emulateMedia({reducedMotion:'reduce'});
  await p.locator('.sound-toggle').tap();await p.waitForTimeout(80);
  assert.equal(await p.locator('.touch-ring,.celebration').count(),0);
  assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length),0);
  await open();assert.equal(await p.locator('.sound-toggle').getAttribute('aria-pressed'),'false','Mute remembered on reload/navigation');
  assert.equal(await p.evaluate(()=>__audio.created),0);
  assert.ok(requests.every(h=>['game.test','cdn.jsdelivr.net'].includes(h)),'No sound files or external audio services');
  assert.deepEqual(errors,[]);await context.close();
  console.log(`PASS touch ${width}px ${lang}: visible ripple/tab motion, real answer/approval cues, default mute, gesture activation, deduplication, media suppression, persistent control, narrow layout and reduced motion.`);
 }
 for(const mode of ['unsupported','blocked']){
  const {p,context,errors,open}=await setup(browser,390,'en',mode);await open('index.html');
  if(mode==='unsupported')assert.ok(await p.locator('.sound-toggle').isDisabled());
  else{await p.locator('.sound-toggle').tap();await p.waitForTimeout(150);assert.ok((await p.locator('.sound-toggle').textContent()).includes('Retry'));assert.equal(await p.evaluate(()=>__audio.starts),0);}
  assert.ok(await p.locator('a.play').isVisible());assert.deepEqual(errors,[]);await context.close();
 }
 await browser.close();console.log('PASS: unsupported/blocked audio fails safely without blocking the website.');
})().catch(e=>{console.error(e);process.exit(1)});
