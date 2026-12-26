// Every URL is intercepted. Shared in-memory event, real native MP3 playback;
// actual start/roster constraints are separately tested in a local PostgreSQL DB.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/i18n-browser.cjs','utf8').match(/const mockScript=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
const scriptText='Santa stopped at Arkan Plaza for a Christmas visit. While he was checking his list, a mischievous elf hid his Golden Goblet and scattered twelve letters around the plaza! All Christmas teams must follow the festive clues, complete the performance dares, and recover the letters. After the first six stops, the Head Elf will test you at the Elf Workshop Challenge. Six final stops lead to the last word. Return to the Christmas tree, name Santa’s missing goblet, and save the Christmas celebration!';
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of (process.env.STORY_TEST_WIDTHS||'320,390,1440').split(',').map(Number))for(const lang of ['en','ar']){
  const errors=[],writes=[],requests=[],contexts=[];let broadcasts=[],brokenAudio=false,failFinish=false;
  const state={teams,players:[],settings:[{key:'hunt_started_at',value:''},{key:'roster_locked',value:'false'},{key:'host_pin_sha256',value:crypto.createHash('sha256').update('goblet').digest('hex')}],stops_progress:[],game_meta:teams.map(t=>({team_id:t.id,gauntlet_done:false,finished:false,free_hints_left:1})),score_events:[],finishes:[],christmas_missions:[]};
  const get=k=>state.settings.find(x=>x.key===k)?.value||'';
  const set=(k,v)=>{const row=state.settings.find(x=>x.key===k);if(row)row.value=v;else state.settings.push({key:k,value:v});};
  const intro=()=>JSON.parse(get('hunt_opening_story')||'null');
  async function db(q){
   if(q.op==='select')await new Promise(resolve=>setTimeout(resolve,25));
   if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:structuredClone(broadcasts),responses:[]},error:null};
   if(q.rpc){
    writes.push(q);
    if(q.rpc==='join_christmas_team'){
     if(get('roster_locked')==='true')return {error:{message:'The roster is locked. Ask the host to update your name or team.'}};
     let row=state.players.find(p=>p.id===q.args.p_player);
     if(!row){row={id:crypto.randomUUID(),created_at:new Date().toISOString()};state.players.push(row);}
     Object.assign(row,{name:q.args.p_name,team_id:q.args.p_team});return {data:[structuredClone(row)],error:null};
    }
    if(q.rpc==='begin_hunt_story'){
     const value=intro()||{id:crypto.randomUUID(),state:'narrating',started_at:new Date().toISOString()};set('hunt_opening_story',JSON.stringify(value));return {data:value,error:null};
    }
    if(q.rpc==='complete_hunt_story'){
     if(failFinish)return {error:{message:'Temporary connection error — try again.'}};
     if(q.args.p_intro_id!==intro()?.id)return {error:{message:'This opening story was reset or replaced. Refresh the host page.'}};
     const started=get('hunt_started_at')||new Date().toISOString();set('hunt_started_at',started);set('hunt_opening_story',JSON.stringify({...intro(),state:'complete'}));return {data:started,error:null};
    }
    throw Error('Unexpected RPC '+q.rpc);
   }
   if(q.op!=='select'){
    if(q.table==='game_meta'&&q.op==='upsert')return {data:state.game_meta.filter(x=>x.team_id===q.values.team_id),error:null};
    throw Error('Unexpected write '+JSON.stringify(q));
   }
   return {data:structuredClone((state[q.table]||[]).filter(row=>q.filters.every(([k,v])=>row[k]===v))),error:null};
  }
  async function page({host=false,team=null,soundOff=false,path=host?'host':'play'}={}){
   const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<700,hasTouch:width<700});contexts.push(ctx);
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
    return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
   });
   const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.exposeFunction('__db',db);
   await p.addInitScript(({lang,team,soundOff})=>{
    localStorage.setItem('arkan_language',lang);if(team)localStorage.setItem('ght_team',team);if(soundOff)localStorage.setItem('arkan_sound','off');
    window.__story={attempts:0,denyOnce:true};const nativePlay=HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play=function(...args){if(this.id==='storyAudio'){__story.attempts++;if(__story.denyOnce){__story.denyOnce=false;return Promise.reject(new DOMException('Tap required','NotAllowedError'));}}return nativePlay.apply(this,args);};
   },{lang,team,soundOff});
   await p.goto('https://game.test/'+path);if(path!=='join.html')await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded&&globalThis.ArkanOpeningStory);
   return p;
  }
  const loaded=p=>p.evaluate(()=>loadAll());
  const p=await page();
  await p.fill('#crewName','<b>مريم</b>');await p.locator('#tg .teamcard').first().click();await p.waitForFunction(()=>S.team&&S._loaded);
  assert.equal(state.players.length,1);assert.equal(state.players[0].name,'<b>مريم</b>');assert.equal(await p.evaluate(()=>localStorage.getItem('ght_player_id')),state.players[0].id);
  assert.ok(await p.locator('#openingStory').isHidden());assert.equal(await p.evaluate(()=>__story.attempts),0);assert.ok(!requests.some(u=>u.endsWith('.mp3')));
  // Optional means blank crew access performs no named-roster write.
  const anonymous=await page();await anonymous.locator('#tg .teamcard').nth(1).click();await anonymous.waitForFunction(()=>S.team);assert.equal(state.players.length,1);
  await anonymous.context().close();
  const h=await page({host:true,team:teams[0].id});await h.fill('#pinIn','goblet');await h.locator('button[onclick="hostLogin()"]').click();await h.waitForFunction(()=>S.hostMode);
  assert.ok((await h.locator('#screen').textContent()).includes('<b>مريم</b>'));assert.equal(await h.locator('#screen li b').count(),0,'Names are text, not HTML');
  await h.locator('button[onclick="startHunt()"]').click();await h.waitForFunction(()=>document.getElementById('storyPanel').hidden===false);
  assert.equal(get('hunt_started_at'),'','Starting narration never starts the clock');assert.ok(await h.locator('#startHuntButton').isEnabled());
  await loaded(p);await p.waitForFunction(()=>__story.attempts===1);
  assert.ok(await p.locator('#storyPanel').isVisible());assert.ok(await p.locator('#storySkip').isHidden());assert.equal(await p.locator('#ansIn').count(),0);
  assert.ok((await p.locator('#storyStatus').textContent()).includes(lang==='ar'?'موبايلك':'Your phone'));
  await loaded(p);await loaded(p);assert.equal(await p.evaluate(()=>__story.attempts),1,'No repeated autoplay from polling');
  await p.evaluate(()=>{go('missions');go('letters');});assert.equal(await p.locator('#ansIn').count(),0);assert.equal(await p.evaluate(()=>S.tab),'play');assert.ok(await p.locator('#tabPlay').evaluate(e=>e.classList.contains('on')));
  await p.evaluate(()=>ArkanI18n.setLanguage('en'));
  assert.equal((await p.locator('#storyTranscript').evaluate(e=>[...e.querySelectorAll('p')].map(p=>p.textContent).join(' '))).replace(/\s+/g,' ').trim(),scriptText);
  await p.evaluate(lang=>ArkanI18n.setLanguage(lang),lang);if(lang==='ar')await p.waitForFunction(()=>document.getElementById('storyTranscript').textContent.includes('كل فرق الكريسماس'));
  await p.click('#storyPlay');await p.waitForFunction(()=>document.getElementById('storyAudio').currentTime>.08);
  const duration=await p.locator('#storyAudio').evaluate(e=>e.duration);assert.ok(duration>38&&duration<41);
  await p.click('#storyPlay');await loaded(p);assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused));
  // The visible experience is an illustrated book, never a native audio player.
  assert.ok(await p.locator('#storyAudio').isHidden());assert.equal(await p.locator('#storyAudio').getAttribute('controls'),null);
  assert.equal(await p.locator('[data-story-scene]').count(),7);assert.equal(await p.locator('[data-story-scene="letters"] text').count(),12);
  assert.equal(await p.locator('[data-story-scene="crews"] use').count(),2);
  assert.ok(!(await p.locator('#storyStage').getAttribute('class')).includes('is-playing'));
  const chapters=[[0,'arrival','زيارة'],[5,'elf','المشاغب'],[10.5,'letters','حرف'],[14,'crews','مهمة'],[23,'workshop','مستنيكم'],[29,'trail','أماكن'],[33,'finale','سحر']];
  for(const [time,id,arabicTitle] of chapters){
   await p.locator('#storyAudio').evaluate((e,t)=>e.currentTime=t,time);
   await p.waitForFunction(id=>document.getElementById('storyStage').dataset.scene===id,id);
   assert.equal(await p.locator('.sb-scene.is-current').count(),1);
   assert.ok(await p.locator(`#storyStage [data-story-scene="${id}"]`).evaluate(e=>e.classList.contains('is-current')));
   if(lang==='ar')await p.waitForFunction(text=>document.getElementById('storySceneTitle').textContent.includes(text),arabicTitle);
   assert.equal(await p.locator('#ansIn').count(),0,'Chapter changes never release clues');
   await p.waitForFunction(()=>[...document.querySelectorAll('[data-story-scene]')].every(e=>getComputedStyle(e).opacity===(e.classList.contains('is-current')?'1':'0')));
   if(width===390){fs.mkdirSync('.cache/story-visual',{recursive:true});await p.locator('#storyStage').screenshot({path:`.cache/story-visual/storybook-${lang}-${id}.png`});}
  }
  assert.ok(Number(await p.locator('#storyProgress').getAttribute('aria-valuenow'))>80);
  await p.evaluate(()=>{window.keptBook=document.getElementById('storyStage');window.keptAudio=document.getElementById('storyAudio');ArkanI18n.setLanguage(ArkanI18n.language==='ar'?'en':'ar');render();});
  assert.ok(await p.evaluate(()=>keptBook===document.getElementById('storyStage')&&keptAudio===document.getElementById('storyAudio')&&keptAudio.currentTime>=33));
  await p.evaluate(lang=>ArkanI18n.setLanguage(lang),lang);
  await p.locator('#storyAudio').evaluate(e=>e.currentTime=0);await p.waitForFunction(()=>document.getElementById('storyStage').dataset.scene==='arrival');
  await p.emulateMedia({reducedMotion:'reduce'});await p.click('#storyPlay');await p.waitForFunction(()=>!document.getElementById('storyAudio').paused);
  assert.ok(!(await p.locator('#storyStage').getAttribute('class')).includes('is-playing'));
  assert.equal(await p.locator('.sb-scene.is-current .sb-bob').evaluate(e=>getComputedStyle(e).animationName),'none');
  await p.click('#storySound');await p.waitForFunction(()=>document.getElementById('storyAudio').muted&&document.getElementById('storySound').getAttribute('aria-pressed')==='true');
  assert.equal(await p.locator('#storySound').getAttribute('aria-pressed'),'true');assert.ok(await p.locator('#storyAudio').evaluate(e=>!e.paused),'Mute does not stop the story');
  await p.click('#storySound');await p.waitForFunction(()=>!document.getElementById('storyAudio').muted);
  await p.emulateMedia({reducedMotion:'no-preference'});await p.waitForFunction(()=>document.getElementById('storyStage').classList.contains('is-playing'));
  await p.locator('#storyAudio').evaluate(e=>e.dispatchEvent(new Event('waiting')));assert.ok(!(await p.locator('#storyStage').getAttribute('class')).includes('is-playing'),'Buffering freezes decorative animation');
  await p.locator('#storyAudio').evaluate(e=>e.dispatchEvent(new Event('playing')));await p.waitForFunction(()=>document.getElementById('storyStage').classList.contains('is-playing'));
  await p.click('#storyPlay');await p.waitForFunction(()=>document.getElementById('storyAudio').paused);
  // A PLAYER finishing cannot release the group.
  await p.click('#storyPlay');await p.locator('#storyAudio').evaluate(e=>e.currentTime=e.duration-.15);await p.waitForFunction(()=>document.getElementById('storyAudio').ended);
  assert.equal(get('hunt_started_at'),'');assert.equal(writes.filter(q=>q.rpc==='complete_hunt_story').length,0);
  await p.reload();await p.waitForFunction(()=>S._loaded&&globalThis.ArkanOpeningStory);assert.equal(await p.evaluate(()=>__story.attempts),0,'A completed player reload waits without replay');assert.ok(await p.locator('#storyPanel').isVisible());
  const muted=await page({team:teams[0].id,soundOff:true});assert.equal(await muted.evaluate(()=>__story.attempts),0);assert.ok(await muted.locator('#storyPanel').isVisible());await muted.context().close();
  // Named entry updates/moves on the same phone, never by matching another name.
  await p.evaluate(()=>changeTeam());await p.fill('#crewName','Mariam');await p.locator('#tg .teamcard').nth(1).click();await p.waitForFunction(()=>S.team===S.teams[1].id);assert.equal(state.players.length,1);assert.equal(state.players[0].team_id,teams[1].id);
  // Join-page handoff follows the prelude, not a prematurely set start time.
  const j=await page({team:teams[1].id,path:'join.html'});await j.waitForURL('**/play');assert.equal(get('hunt_started_at'),'');await j.context().close();
  // Host fallback is explicit and unavailable until the shared story interval elapses.
  assert.ok(await h.locator('#storyReadAloud').isDisabled());assert.ok(await h.locator('#storyHostFallback').isVisible());
  // Real host playback survives polls/language changes and pauses when hidden.
  await h.click('#storyPlay');await h.waitForFunction(()=>document.getElementById('storyAudio').currentTime>.08);
  await h.evaluate(()=>{window.keptAudio=document.getElementById('storyAudio');ArkanI18n.setLanguage('ar');render();});assert.ok(await h.evaluate(()=>keptAudio===document.getElementById('storyAudio')&&!keptAudio.paused));
  await h.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});assert.ok(await h.locator('#storyAudio').evaluate(e=>e.paused));
  await h.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});await loaded(h);assert.ok(await h.locator('#storyAudio').evaluate(e=>e.paused));
  const phaseBeforeReload=intro().id;await h.reload();await h.waitForFunction(()=>S._loaded);assert.ok(await h.locator('#openingStory').isHidden());assert.equal(get('hunt_started_at'),'');await h.fill('#pinIn','goblet');await h.locator('button[onclick="hostLogin()"]').click();await h.waitForFunction(()=>__story.attempts===1);assert.equal(intro().id,phaseBeforeReload);
  failFinish=true;await h.click('#storyPlay');await h.locator('#storyAudio').evaluate(e=>e.currentTime=e.duration-.15);
  await h.waitForFunction(()=>document.getElementById('storyStatus').textContent.includes('Temporary connection'));
  assert.equal(get('hunt_started_at'),'');assert.ok(await h.locator('#storyFinish').isVisible());
  failFinish=false;await h.click('#storyFinish');await h.waitForFunction(()=>!!S.settings.hunt_started_at);
  const shared=get('hunt_started_at');await loaded(p);await p.waitForSelector('#ansIn');assert.ok(await p.locator('#storyPanel').isHidden());
  assert.equal(await p.evaluate(()=>S.settings.hunt_started_at),shared);assert.equal(await h.evaluate(()=>S.settings.hunt_started_at),shared);
  await p.fill('#ansIn','Keep this answer');await loaded(p);assert.equal(await p.locator('#ansIn').inputValue(),'Keep this answer');
  const completions=writes.filter(q=>q.rpc==='complete_hunt_story').length;await loaded(h);await loaded(h);assert.equal(writes.filter(q=>q.rpc==='complete_hunt_story').length,completions);
  // Late arrivals don't launch the prelude or hold the game; replay stays manual.
  const late=await page({team:teams[0].id});assert.equal(await late.evaluate(()=>__story.attempts),0);await late.waitForSelector('#ansIn');assert.ok(await late.locator('#storyReplay').isVisible());await late.context().close();
  await p.evaluate(()=>__story.denyOnce=false);await p.click('#storyReplay');await p.waitForFunction(()=>!document.getElementById('storyAudio').paused);await loaded(p);await p.click('#storyPlay');await loaded(p);assert.ok(await p.locator('#storyPanel').isVisible(),'Paused replay survives polls');
  await p.click('#storySkip');assert.ok(await p.locator('#storyPanel').isHidden());assert.equal(await p.locator('#ansIn').inputValue(),'Keep this answer');
  // A fresh phase resets completion flags, and broken audio exposes the transcript.
  set('hunt_started_at','');set('hunt_opening_story',JSON.stringify({id:crypto.randomUUID(),state:'narrating',started_at:new Date().toISOString()}));brokenAudio=true;await loaded(p);
  await p.waitForFunction(()=>document.getElementById('storyTranscript').open);assert.equal(get('hunt_started_at'),'');assert.ok(await p.locator('#storySkip').isHidden());
  brokenAudio=false;await p.click('#storyPlay');await p.waitForFunction(()=>!document.getElementById('storyAudio').paused);
  broadcasts=[{id:'broadcast',state:'active',title:'Host request',instructions:'Pause',started_at:new Date(Date.now()-1000).toISOString(),points:5}];await loaded(p);assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused));assert.ok(await p.locator('#openingStory').isHidden());broadcasts=[];
  await loaded(p);assert.ok(await p.locator('#storyAudio').evaluate(e=>e.paused),'No silent auto-resume after broadcast');assert.ok(await p.locator('#storyPanel').isVisible(),'Narration can be resumed after the broadcast');
  // Successful native end is the only normal release: NO second Start click.
  const completedBefore=writes.filter(q=>q.rpc==='complete_hunt_story').length;
  await loaded(h);await h.waitForFunction(()=>!document.getElementById('storyAudio').paused&&document.getElementById('storyAudio').readyState>=3);
  assert.equal(get('hunt_started_at'),'','Shared clock is still stopped during the story');
  await h.locator('#storyAudio').evaluate(e=>e.currentTime=e.duration-.15);
  await h.waitForFunction(()=>!!S.settings.hunt_started_at);
  await loaded(p);await p.waitForSelector('#ansIn');
  assert.ok(await p.locator('#storyPanel').isHidden(),'Player automatically leaves the story for the first clue');
  assert.equal(await p.evaluate(()=>S.settings.hunt_started_at),get('hunt_started_at'),'Player receives the shared start, not a local-only clock');
  await loaded(h);await loaded(h);
  assert.equal(writes.filter(q=>q.rpc==='complete_hunt_story').length,completedBefore+1,'Native story end starts everyone once without another button press');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);assert.ok(writes.every(q=>['join_christmas_team','begin_hunt_story','complete_hunt_story'].includes(q.rpc)));
  if(width===390){fs.mkdirSync('.cache/story-visual',{recursive:true});await p.screenshot({path:`.cache/story-visual/prelude-${lang}.png`,fullPage:true});}
  for(const ctx of contexts)await ctx.close();
  console.log(`PASS ${width}px ${lang}: seven illustrated chapters/captions, real MP3 sync, reduced motion, mute, optional names, host roster, narration before shared start, blocked autoplay, player cannot start, retries, late entry, mute, broadcast, failed audio and untouched answers.`);
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
