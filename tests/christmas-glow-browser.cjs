// Visual-only regression. All pages, media and backend requests intercepted.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
const mock=`window.supabase={createClient:()=>({from(table){const api={select(){return api},order(){return api},then(a,b){return window.__read({table}).then(a,b)}};return api},rpc:(name,args)=>window.__read({rpc:name,args}),channel(){const c={on(){return c},subscribe(){return c}};return c}})};`;
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390,1440])for(const lang of ['en','ar']){
  const context=await browser.newContext({viewport:{width,height:844},isMobile:width<700,hasTouch:width<700});
  const errors=[],calls=[],state={teams,players:[],settings:[{key:'hunt_started_at',value:new Date().toISOString()}],game_meta:teams.map(t=>({team_id:t.id,free_hints_left:1})),stops_progress:[],score_events:[],finishes:[],christmas_missions:[],christmas_albums:[{id:'album',created_at:'2026-12-25T12:00:00Z',is_current:true,published_at:'2026-12-25T15:00:00Z'}]};
  const memories=Array.from({length:8},(_,i)=>({id:'memory'+i,album_id:'album',team_id:teams[0].id,team_name:teams[0].name,source:'dare',label:'Venue ID '+(i+1),media_type:'video',media_url:'https://media.test/proof.webm'}));
  await context.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
   if(u.hostname==='media.test')return r.fulfill({contentType:'video/webm',body:fs.readFileSync('tests/fixtures/christmas-video.webm')});
   if(u.hostname!=='game.test')return r.abort();
   let f=u.pathname.slice(1)||'index.html';if(f==='play')f='game.html';
   if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
   return r.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html',body:fs.readFileSync(f)});
  });
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('__read',q=>{calls.push(q);return {data:q.rpc==='read_broadcast_state'?{server_now:new Date().toISOString(),broadcasts:[],responses:[]}:q.rpc==='read_christmas_album'?memories:state[q.table]||[],error:null};});
  await p.addInitScript(({lang,team})=>{localStorage.setItem('arkan_language',lang);localStorage.setItem('ght_team',team);sessionStorage.setItem('ght_jumped','1');},{lang,team:teams[0].id});
  await p.goto('https://game.test/index.html');await p.waitForFunction(()=>document.documentElement.dataset.motion==='ready');
  await p.waitForTimeout(800);
  const snow=await p.evaluate(()=>{document.querySelector('.festive-magic').click();return {layers:document.querySelectorAll('.snow-shower').length,flakes:document.querySelectorAll('.snow-shower i').length,animated:document.querySelector('.snow-shower')?.getAnimations({subtree:true}).length,pointer:getComputedStyle(document.querySelector('.snow-shower')).pointerEvents};});
  assert.deepEqual(snow,{layers:1,flakes:22,animated:22,pointer:'none'});
  await p.evaluate(()=>{document.querySelector('.festive-magic').click();document.querySelector('.festive-magic').click();});
  assert.equal(await p.locator('.snow-shower').count(),1,'Repeated taps never stack snow layers');
  await p.waitForFunction(()=>document.querySelectorAll('.snow-shower').length===0);
  await p.waitForFunction(()=>!document.querySelector('.magic-lit'));
  if(width===1440){
   const box=await p.locator('.festive-scene').boundingBox();await p.mouse.move(box.x+box.width*.8,box.y+box.height*.3);
   await p.waitForFunction(()=>document.querySelector('.festive-scene').style.getPropertyValue('--scene-ry')!=='');
   await p.mouse.move(1,70);await p.waitForFunction(()=>document.querySelector('.festive-scene').style.getPropertyValue('--scene-ry')==='');
  }else{
   await p.locator('.festive-scene').tap();assert.equal(await p.locator('.festive-scene').evaluate(e=>e.style.getPropertyValue('--scene-ry')),'','No touch tilt/scroll capture');
  }
  // Keyboard users get the same finite effect; all reduced-motion changes cancel it.
  await p.locator('.festive-magic').focus();await p.keyboard.press('Enter');assert.equal(await p.locator('.snow-shower').count(),1);
  await p.emulateMedia({reducedMotion:'reduce'});await p.waitForFunction(()=>!document.querySelector('.snow-shower'));
  await p.locator('.festive-magic').click();assert.equal(await p.locator('.snow-shower').count(),0);
  assert.ok(await p.locator('.magic-lit').count());
  assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length),0);
  assert.ok((await p.locator('.magic-announcement').textContent()).includes(lang==='ar'?'الكريسماس':'Christmas'));
  await p.emulateMedia({reducedMotion:'no-preference'});
  await p.goto('https://game.test/play');await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded);await p.waitForTimeout(700);
  await p.fill('#ansIn','Do not lose my answer');
  const snapshot=await p.evaluate(()=>({team:S.team,progress:JSON.stringify(S.progress),score:myScore()}));
  await p.evaluate(()=>{document.querySelector('.festive-magic').click();render();});
  assert.equal(await p.locator('#ansIn').inputValue(),'Do not lose my answer');
  assert.deepEqual(await p.evaluate(()=>({team:S.team,progress:JSON.stringify(S.progress),score:myScore()})),snapshot);
  await p.evaluate(()=>scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
  await p.waitForFunction(()=>document.querySelector('.scroll-magic i').style.transform!=='scaleX(0)');
  assert.ok(await p.locator('.scroll-magic').evaluate(e=>getComputedStyle(e).pointerEvents==='none'));
  assert.equal(await p.locator('.scroll-magic i').evaluate(e=>getComputedStyle(e).transformOrigin.split(' ')[0]),lang==='ar'?width+'px':'0px');
  // Album filter rerenders retain media IDs, so the same memories stay still.
  await p.goto('https://game.test/album.html');await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===8);await p.waitForTimeout(1000);
  await p.evaluate(()=>scrollTo({top:document.querySelector('#albumGrid').offsetTop,behavior:'instant'}));await p.waitForTimeout(800);
  assert.ok(await p.locator('.memory-card').first().getAttribute('data-memory-id'));
  await p.selectOption('#typeFilter','video');await p.waitForTimeout(60);
  assert.equal(await p.locator('#albumGrid').evaluate(e=>e.getAnimations({subtree:true}).length),0,'Already revealed memories do not reanimate on filter/language rebuild');
  await p.locator('[data-memory="0"]').click();await p.locator('#viewerMedia video').waitFor();
  await p.evaluate(()=>document.querySelector('#viewerMedia video').play());await p.waitForFunction(()=>document.querySelector('#viewerMedia video').currentTime>0);
  const playing=await p.evaluate(()=>{window.keptVideo=document.querySelector('#viewerMedia video');ArkanI18n.setLanguage(ArkanI18n.language==='ar'?'en':'ar');return window.keptVideo===document.querySelector('#viewerMedia video');});assert.ok(playing);
  assert.ok(!(await p.locator('#viewerMedia video').evaluate(e=>e.paused)),'Language and motion never pause/recreate media');
  await p.click('#closeViewer');await p.waitForFunction(()=>!document.getElementById('memoryViewer').open);
  await p.evaluate(lang=>ArkanI18n.setLanguage(lang),lang);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.ok(calls.every(q=>!q.rpc||['read_broadcast_state','read_christmas_album'].includes(q.rpc)),'Visual enhancements only read existing state');
  if(width===1440&&lang==='ar'){
   await p.addInitScript(()=>{Element.prototype.animate=undefined;Element.prototype.getAnimations=undefined;window.IntersectionObserver=undefined;});
   await p.goto('https://game.test/index.html');await p.waitForFunction(()=>document.documentElement.dataset.motion==='ready');
   await p.evaluate(()=>{document.querySelector('.festive-magic').click();document.querySelector('.festive-magic').click();});
   await p.waitForFunction(()=>!document.querySelector('.snow-shower'));
   assert.ok(await p.locator('h1').isVisible(),'Unsupported motion APIs keep the page usable');
  }
  assert.deepEqual(errors,[]);
  console.log(`PASS Christmas glow ${width}px ${lang}: finite/touch/keyboard snow, cleanup, reduced motion, mouse-only depth, scroll progress, retained answer/points, stable gallery IDs and uninterrupted native video.`);
  await context.close();
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
