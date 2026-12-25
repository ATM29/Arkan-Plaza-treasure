// All network traffic intercepted; actual generated MP3/native playback, no live writes.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/i18n-browser.cjs','utf8').match(/const mockScript=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
const scriptText='Santa stopped at Arkan Plaza for a Christmas visit. While he was checking his list, a mischievous elf hid his Golden Goblet and scattered twelve letters around the plaza! All Christmas teams must follow the festive clues, complete the performance dares, and recover the letters. After the first six stops, the Head Elf will test you at the Elf Workshop Challenge. Six final stops lead to the last word. Return to the fountain, name Santa’s missing goblet, and save the Christmas celebration!';
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390,1440])for(const lang of ['en','ar']){
  const errors=[],writes=[],requests=[];let broadcasts=[],brokenAudio=false;
  const state={teams,players:[],settings:[{key:'hunt_started_at',value:''}],stops_progress:[],game_meta:teams.map(t=>({team_id:t.id,gauntlet_done:false,finished:false,free_hints_left:1})),score_events:[],finishes:[],christmas_missions:[]};
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<700,hasTouch:width<700});
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());requests.push(u.pathname);
   if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
   if(u.hostname!=='game.test')return r.abort();
   let f=u.pathname.slice(1);if(['play','host'].includes(f))f='game.html';
   if(f.endsWith('.mp3')){
    if(brokenAudio)return r.fulfill({status:503,body:''});
    const bytes=fs.readFileSync(f),range=r.request().headers()['range']?.match(/bytes=(\d+)-(\d*)/);
    if(range){const start=+range[1],end=range[2]?Math.min(+range[2],bytes.length-1):bytes.length-1;return r.fulfill({status:206,contentType:'audio/mpeg',headers:{'accept-ranges':'bytes','content-range':`bytes ${start}-${end}/${bytes.length}`},body:bytes.subarray(start,end+1)});}
    return r.fulfill({contentType:'audio/mpeg',headers:{'accept-ranges':'bytes'},body:bytes});
   }
   if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
   return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':f.endsWith('.webm')?'video/webm':'text/html'});
  });
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('__db',async q=>{
   if(q.op==='select')await new Promise(resolve=>setTimeout(resolve,35));
   if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:structuredClone(broadcasts),responses:[]},error:null};
   if(q.rpc)throw Error('Unexpected RPC '+q.rpc);
   if(q.op!=='select'){writes.push(q);throw Error('Narration made a game write');}
   return {data:structuredClone((state[q.table]||[]).filter(row=>q.filters.every(([k,v])=>row[k]===v))),error:null};
  });
  await p.addInitScript(({lang,team})=>{
   localStorage.setItem('arkan_language',lang);localStorage.setItem('ght_team',team);sessionStorage.setItem('ght_jumped','1');
   window.__story={attempts:0,denyOnce:true};const nativePlay=HTMLMediaElement.prototype.play;
   HTMLMediaElement.prototype.play=function(...args){if(this.id==='storyAudio'){__story.attempts++;if(__story.denyOnce){__story.denyOnce=false;return Promise.reject(new DOMException('Tap required','NotAllowedError'));}}return nativePlay.apply(this,args);};
  },{lang,team:teams[0].id});
  const open=async(path='play')=>{await p.goto('https://game.test/'+path);await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded&&globalThis.ArkanOpeningStory);};
  const loaded=()=>p.evaluate(()=>loadAll());
  await open();assert.ok(await p.locator('#openingStory').isHidden());assert.equal(await p.evaluate(()=>__story.attempts),0);
  assert.ok(!requests.some(u=>u.endsWith('.mp3')),'No audio fetch on waiting screen');
  assert.equal(await p.locator('.festive-magic,.snow-shower').count(),0);
  const hunt='2026-12-25T12:00:00Z';state.settings[0].value=hunt;await loaded();
  await p.waitForFunction(()=>document.getElementById('storyStatus').textContent.includes(ArkanI18n.language==='ar'?'موبايلك':'Your phone'));
  assert.equal(await p.evaluate(()=>__story.attempts),1,'Live start attempts narration once');
  await loaded();await loaded();assert.equal(await p.evaluate(()=>__story.attempts),1,'Polling never restarts narration');
  // Exact approved script in English, authored Arabic transcript when switched.
  await p.evaluate(()=>ArkanI18n.setLanguage('en'));
  assert.equal((await p.locator('#storyTranscript').evaluate(e=>[...e.querySelectorAll('p')].map(p=>p.textContent).join(' '))).replace(/\s+/g,' ').trim(),scriptText);
  await p.evaluate(lang=>ArkanI18n.setLanguage(lang),lang);
  if(lang==='ar')await p.waitForFunction(()=>document.getElementById('storyTranscript').textContent.includes('كل فرق الكريسماس'));
  await p.click('#storyPlay');await p.waitForFunction(()=>document.getElementById('storyAudio').currentTime>.08);
  const duration=await p.locator('#storyAudio').evaluate(e=>e.duration);assert.ok(duration>38&&duration<41,'Slower 39-second generated recording decodes');
  assert.equal(await p.evaluate(()=>localStorage.getItem('arkan_opening_story_seen')),hunt);
  await p.fill('#ansIn','Keep this answer');
  const identity=await p.evaluate(()=>{window.keptAudio=document.getElementById('storyAudio');window.storyTime=keptAudio.currentTime;ArkanI18n.setLanguage(ArkanI18n.language==='ar'?'en':'ar');render();return keptAudio===document.getElementById('storyAudio');});assert.ok(identity);
  assert.ok(await p.locator('#storyAudio').evaluate(e=>!e.paused));assert.equal(await p.locator('#ansIn').inputValue(),'Keep this answer');
  await p.click('#storyPlay');await p.waitForFunction(()=>document.getElementById('storyAudio').paused);
  await p.click('#storyPlay');await p.waitForFunction(()=>!document.getElementById('storyAudio').paused);
  await p.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused));
  await p.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused),'Never auto-resumes after hidden tab');
  await p.click('#storyPlay');await p.waitForFunction(()=>!document.getElementById('storyAudio').paused);
  broadcasts=[{id:'bc',title:'Host request',instructions:'Safe acting',points:10,state:'active',started_at:new Date(Date.now()-1000).toISOString(),video_url:'https://game.test/tests/fixtures/christmas-video.webm'}];await loaded();
  assert.ok(await p.locator('#openingStory').isHidden());assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused));
  const attempts=await p.evaluate(()=>__story.attempts);broadcasts=[];await loaded();
  assert.ok(await p.locator('#storyReplay').isVisible());assert.equal(await p.evaluate(()=>__story.attempts),attempts,'Broadcast end does not restart story');
  await p.click('#storyReplay');await p.waitForFunction(()=>!document.getElementById('storyAudio').paused);
  assert.ok(await p.locator('#storyAudio').evaluate(e=>e.currentTime<1));
  await p.evaluate(()=>{const v=document.createElement('video');v.id='otherVideo';v.muted=true;v.src='tests/fixtures/christmas-video.webm';document.body.append(v);return v.play();});
  assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused),'Other media pauses narration');await p.evaluate(()=>document.getElementById('otherVideo').remove());
  await p.click('#storySkip');assert.ok(await p.locator('#storyPanel').isHidden());
  await open();assert.equal(await p.evaluate(()=>__story.attempts),0);assert.ok(await p.locator('#storyReplay').isVisible());
  await p.evaluate(()=>__story.denyOnce=false);await p.click('#storyReplay');await p.waitForFunction(()=>document.getElementById('storyAudio').currentTime>.05);
  await p.waitForFunction(()=>{const a=document.getElementById('storyAudio');return a.readyState>=3&&a.seekable.length&&a.seekable.end(0)>a.duration-.3;});
  await p.locator('#storyAudio').evaluate(e=>e.currentTime=e.duration-.15);await p.waitForFunction(()=>document.getElementById('storyPanel').hidden);
  assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused));
  // Reset/new start offers it again; an explicitly saved mute prevents autoplay.
  state.settings[0].value='';await loaded();assert.ok(await p.locator('#openingStory').isHidden());
  await p.evaluate(()=>localStorage.setItem('arkan_sound','off'));state.settings[0].value='2026-12-25T15:00:00Z';const before=await p.evaluate(()=>__story.attempts);await loaded();
  assert.ok(await p.locator('#storyPanel').isVisible());assert.equal(await p.evaluate(()=>__story.attempts),before);
  // Error path is readable and retryable without blocking any clue.
  brokenAudio=true;await p.evaluate(()=>{document.getElementById('storyAudio').src='audio/christmas-opening-en.mp3?offline';});await p.click('#storyPlay');
  await p.waitForFunction(()=>document.getElementById('storyTranscript').open);
  assert.ok(await p.locator('#ansIn').isEnabled());brokenAudio=false;await p.click('#storyPlay');await p.waitForFunction(()=>!document.getElementById('storyAudio').paused);
  await p.click('#storySkip');
  // A new phone already in a progressing hunt only gets a replay control.
  await p.evaluate(()=>localStorage.removeItem('arkan_opening_story_seen'));state.stops_progress=[{team_id:teams[0].id,stop_number:1,riddle_solved:true,dare_done:true}];await open();
  assert.ok(await p.locator('#storyReplay').isVisible());assert.ok(await p.locator('#storyPanel').isHidden());assert.equal(await p.evaluate(()=>__story.attempts),0);
  await open('host');assert.ok(await p.locator('#openingStory').isHidden());assert.equal(await p.evaluate(()=>__story.attempts),0);
  // Direct entry to a fresh started game offers manual play, never surprise audio.
  state.stops_progress=[];await open();assert.ok(await p.locator('#storyPanel').isVisible());assert.equal(await p.evaluate(()=>__story.attempts),0);
  await p.evaluate(lang=>ArkanI18n.setLanguage(lang),lang);await p.locator('#storyTranscript summary').click();
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(width===390){fs.mkdirSync('.cache/story-visual',{recursive:true});await p.screenshot({path:`.cache/story-visual/story-${lang}.png`,fullPage:true});}
  // Join's start handoff may attempt autoplay on arrival; rejection is harmless.
  await p.evaluate(value=>{localStorage.removeItem('arkan_sound');sessionStorage.setItem('arkan_story_start_pending',value);},state.settings[0].value);await open();
  await p.waitForFunction(()=>__story.attempts===1);assert.ok(await p.locator('#storyPanel').isVisible());
  assert.equal(await p.evaluate(()=>sessionStorage.getItem('arkan_story_start_pending')),null);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log(`PASS opening story ${width}px ${lang}: real slow MP3, exact teams script, live start/handoff, blocked autoplay, manual/replay/skip, no poll/reload repeats, pause/broadcast/media, retry/transcript, mute, mid-hunt/host exclusions and unchanged inputs/data.`);
  await ctx.close();
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
