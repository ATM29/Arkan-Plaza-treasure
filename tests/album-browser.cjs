// Every request intercepted. No live game/database/storage writes.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=`globalThis.supabase={createClient:()=>({from:table=>({select:()=>({order:()=>window.__db({table})})}),rpc:(rpc,args)=>window.__db({rpc,args})})};`;
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6fFQAAAAASUVORK5CYII=','base64');
 for(const width of [320,390,1440])for(const lang of ['en','ar']){
  const errors=[],calls=[];let failReads=false;
  const albums=[{id:'current',created_at:'2026-12-25T12:00:00Z',published_at:null,is_current:true},{id:'previous',created_at:'2026-12-24T12:00:00Z',published_at:'2026-12-24T15:00:00Z',is_current:false}];
  const entries=Array.from({length:65},(_,i)=>({id:'memory'+i,album_id:'current',source:i===0?'dare':i===1?'broadcast':i===2?'mission':'dare',source_key:String(i),team_id:i%2?'b':'a',team_name:i%2?'Sugarplum Stars':'Snowflake Sleighs',label:i===1?'Host <img src=x onerror=alert(1)> request':`Venue ID ${i+1}`,media_url:i===3?'javascript:alert(1)':i===4?'https://media.test/missing.jpg':i%2?'https://media.test/proof.webm':'https://media.test/proof.png',media_type:i%2?'video':'image',created_at:'2026-12-25T12:00:00Z'}));
  const ctx=await browser.newContext({viewport:{width,height:900},isMobile:width<700,hasTouch:width<700});
  const video=fs.readFileSync('tests/fixtures/christmas-video.webm');
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
   if(u.hostname==='media.test')return u.pathname.includes('missing')?r.fulfill({status:404,body:''}):r.fulfill({contentType:u.pathname.endsWith('webm')?'video/webm':'image/png',body:u.pathname.endsWith('webm')?video:png});
   if(u.hostname!=='game.test')return r.abort();
   let f=u.pathname.slice(1);if(f==='album')f='album.html';if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
   return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html'});
  });
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('__db',q=>{
   calls.push(q);
   if(q.table==='christmas_albums'&&failReads)return {data:null,error:{message:'Offline'}};
   if(q.table==='christmas_albums')return {data:structuredClone(albums),error:null};
   if(q.rpc==='read_christmas_album'){
    const a=albums.find(a=>a.id===q.args.p_album);
    if(!a.published_at&&q.args.p_pin!=='goblet')return {data:null,error:{message:'Still wrapped'}};
    const list=a.id==='current'?entries:entries.slice(0,2);
    return {data:structuredClone(list.slice(q.args.p_offset,q.args.p_offset+60)),error:null};
   }
   if(q.rpc==='publish_christmas_album'){
    if(q.args.p_pin!=='goblet')return {data:null,error:{message:'Wrong PIN'}};
    albums.find(a=>a.id===q.args.p_album).published_at='2026-12-25T15:00:00Z';return {data:null,error:null};
   }
   throw Error('Unexpected request '+JSON.stringify(q));
  });
  await p.addInitScript(lang=>localStorage.setItem('arkan_language',lang),lang);
  await p.goto('https://game.test/album.html');
  await p.waitForFunction(()=>document.querySelectorAll('#albumSelect option').length===2);
  assert.equal(await p.locator('.memory-card').count(),0,'Locked album sends no media');
  assert.equal(calls.filter(q=>q.rpc==='read_christmas_album').length,0);
  // Refresh remains usable while locked; host PIN never persisted or put in URL.
  await p.click('#refreshAlbum');await p.waitForFunction(()=>!document.getElementById('refreshAlbum').disabled);
  await p.locator('#hostControls summary').click();await p.fill('#albumPin','wrong');await p.locator('#hostForm button').click();
  await p.waitForFunction(()=>document.getElementById('hostStatus').textContent.length>0);
  assert.equal(await p.locator('.memory-card').count(),0);
  await p.fill('#albumPin','goblet');await p.locator('#hostForm button').click();
  await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===60);
  assert.equal(await p.locator('#albumPin').inputValue(),'');
  assert.ok(!p.url().includes('goblet'));assert.ok(!(await p.evaluate(()=>JSON.stringify(localStorage))).includes('goblet'));
  assert.equal(await p.locator('#albumGrid video').count(),0,'No grid video preloads');
  assert.equal(await p.locator('#albumGrid img[src="x"]').count(),0,'Host labels remain text');
  // Full-screen native video, retained through language change, no autoplay.
  await p.locator('[data-memory="1"]').click();await p.waitForFunction(()=>document.getElementById('memoryViewer').open);
  assert.equal(await p.locator('#viewerMedia video').getAttribute('autoplay'),null);
  assert.equal(await p.locator('#viewerMedia video').getAttribute('playsinline'),'');
  await p.evaluate(()=>{window.originalVideo=document.querySelector('#viewerMedia video');ArkanI18n.setLanguage(ArkanI18n.language==='ar'?'en':'ar');});
  assert.ok(await p.evaluate(()=>window.originalVideo===document.querySelector('#viewerMedia video')));
  await p.keyboard.press('Escape');await p.waitForFunction(()=>!document.getElementById('memoryViewer').open&&document.getElementById('viewerMedia').childElementCount===0);assert.equal(await p.locator('#viewerMedia video').count(),0);
  // Play the deterministic VP8 WebM fixture recorded locally from a canvas.

  await p.locator('[data-memory="1"]').click();await p.locator('#viewerMedia video').waitFor();await p.evaluate(()=>document.querySelector('#viewerMedia video').play());
  await p.waitForFunction(()=>document.querySelector('#viewerMedia video').currentTime>0);
  await p.click('#closeViewer');assert.equal(await p.locator('#viewerMedia video').count(),0);
  await p.locator('[data-memory="0"]').click();assert.equal(await p.locator('#viewerMedia img').count(),1);
  await p.click('#nextMemory');assert.equal(await p.locator('#viewerMedia video').count(),1);
  await p.keyboard.press('Escape');await p.waitForFunction(()=>!document.getElementById('memoryViewer').open&&document.getElementById('viewerMedia').childElementCount===0);
  await p.locator('[data-memory="3"]').click();assert.ok(await p.locator('#openOriginal').isHidden());await p.keyboard.press('Escape');await p.waitForFunction(()=>!document.getElementById('memoryViewer').open&&document.getElementById('viewerMedia').childElementCount===0);
  await p.selectOption('#typeFilter','image');assert.equal(await p.locator('.memory-card').count(),30);
  await p.selectOption('#crewFilter','b');assert.equal(await p.locator('.memory-card').count(),0);
  await p.selectOption('#typeFilter','video');assert.equal(await p.locator('.memory-card').count(),30);
  await p.selectOption('#crewFilter','');await p.selectOption('#typeFilter','');await p.click('#loadMore');
  await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===65);assert.ok(await p.locator('#loadMore').isHidden());
  await p.evaluate(lang=>ArkanI18n.setLanguage(lang),lang);
  assert.equal(await p.locator('html').getAttribute('dir'),lang==='ar'?'rtl':'ltr');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'No horizontal overflow');
  p.once('dialog',d=>d.dismiss());await p.click('#publishAlbum');assert.equal(albums[0].published_at,null,'Cancel publishes nothing');
  p.once('dialog',d=>d.accept());await p.click('#publishAlbum');await p.waitForFunction(()=>document.getElementById('publishAlbum').hidden);
  assert.ok(albums[0].published_at);
  // Public after reload, no PIN needed; old albums remain selectable.
  await p.reload();await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===60);
  await p.selectOption('#albumSelect','previous');await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===2);
  assert.ok(p.url().includes('id=previous'));
  assert.ok(!(await p.locator('h1').textContent()).includes(lang==='ar'?'Our very':'أحلى'));
  await p.evaluate(()=>Object.defineProperty(navigator,'share',{value:async data=>{window.sharedAlbum=data;},configurable:true}));
  await p.click('#shareAlbum');assert.ok((await p.evaluate(()=>window.sharedAlbum.url)).endsWith('album.html?id=previous'));
  // Broken network and empty state are recoverable without touching game tables.
  failReads=true;await p.click('#refreshAlbum');await p.waitForFunction(()=>!document.getElementById('refreshAlbum').disabled);
  assert.ok((await p.locator('#albumStatus').textContent()).includes(lang==='ar'?'مش قادرين':'Could not load'));
  failReads=false;await p.click('#refreshAlbum');await p.waitForFunction(()=>!document.getElementById('refreshAlbum').disabled);

  assert.ok(calls.every(q=>q.table==='christmas_albums'||['read_christmas_album','publish_christmas_album'].includes(q.rpc)));
  assert.deepEqual(errors,[]);
  if(width===390){fs.mkdirSync('.cache/album-visual',{recursive:true});await p.screenshot({path:`.cache/album-visual/album-${lang}.png`,fullPage:true});}
  console.log(`PASS album ${width}px ${lang}: locked/public/host flow, 65 memories, crew/type filters, photo/video viewer, native WebM playback, retries, pagination, safe labels/URLs, old albums, RTL and overflow.`);
  await ctx.close();
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
