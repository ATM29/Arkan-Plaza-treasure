// All network traffic is intercepted; never writes to production.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=`window.__listeners=[];window.__polls=[];window.__status=null;
const nativeInterval=setInterval;window.setInterval=(fn,ms,...args)=>ms===5000?(__polls.push(fn),0):nativeInterval(fn,ms,...args);
window.__emit=table=>__listeners.filter(s=>s.table===table).forEach(s=>s.fn());
window.supabase={createClient:()=>({from:table=>({select:()=>({order:()=>__db({table})})}),rpc:(rpc,args)=>__db({rpc,args}),channel(){const c={on(type,opts,fn){__listeners.push({...opts,fn});return c;},subscribe(fn){__status=fn;fn('SUBSCRIBED');return c;}};return c;}})};`;
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 try{for(const lang of ['en','ar']){
  const errors=[],calls=[];let offline=false,delayNext=false,release=null,refreshStarted=null;
  const albums=[{id:'current',created_at:'2026-12-25T12:00:00Z',published_at:null,is_current:true},{id:'previous',created_at:'2026-12-24T12:00:00Z',published_at:'2026-12-24T15:00:00Z',is_current:false}];
  const entry=i=>({id:'memory'+i,album_id:'current',source:'dare',team_id:i%2?'b':'a',team_name:i%2?'Sugarplum Stars':'Snowflake Sleighs',label:'Christmas '+i,media_url:i%2?'https://media.test/proof.webm':'https://media.test/proof.png',media_type:i%2?'video':'image',created_at:'2026-12-25T12:00:00Z'});
  const memories=Array.from({length:80},(_,i)=>entry(i));
  const ctx=await browser.newContext({viewport:{width:390,height:880},isMobile:true,hasTouch:true});
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
   if(u.hostname==='media.test')return r.fulfill({contentType:u.pathname.endsWith('webm')?'video/webm':'image/png',body:u.pathname.endsWith('webm')?fs.readFileSync('tests/fixtures/christmas-video.webm'):Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=','base64')});
   if(u.hostname!=='game.test')return r.abort();const f=u.pathname.slice(1);if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
   return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html'});
  });
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('__db',async q=>{
   calls.push(q);if(offline)return {data:null,error:{message:'offline'}};
   if(q.table==='christmas_albums'){
    const snapshot=structuredClone(albums);
    if(delayNext){delayNext=false;refreshStarted?.();await new Promise(r=>release=r);}
    return {data:snapshot,error:null};
   }
   if(q.rpc==='read_christmas_album'){
    const a=albums.find(a=>a.id===q.args.p_album);if(!a?.published_at&&q.args.p_pin!=='goblet')return {data:null,error:{message:'locked'}};
    const list=a.id==='current'?memories:memories.slice(0,2);
    return {data:structuredClone(list.slice(q.args.p_offset,q.args.p_offset+60)),error:null};
   }throw Error('Unexpected request '+JSON.stringify(q));
  });
  await p.exposeFunction('__callCount',()=>calls.length);
  await p.addInitScript(lang=>localStorage.setItem('arkan_language',lang),lang);
  await p.goto('https://game.test/album.html');await p.waitForFunction(()=>document.querySelectorAll('#albumSelect option').length===2&&!document.getElementById('refreshAlbum').disabled);
  assert.equal(await p.locator('.memory-card').count(),0);assert.equal(calls.filter(q=>q.rpc).length,0,'Locked album never requests private keepsakes');
  albums[0].published_at='2026-12-25T15:00:00Z';await p.evaluate(()=>__emit('christmas_albums'));
  await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===60);
  await p.click('#loadMore');await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===80);
  await p.selectOption('#crewFilter','b');await p.selectOption('#typeFilter','video');assert.equal(await p.locator('.memory-card').count(),40);
  await p.locator('[data-memory="0"]').click();await p.evaluate(()=>window.savedVideo=document.querySelector('#viewerMedia video'));
  memories.push({...entry(80),team_id:'b',team_name:'Sugarplum Stars',media_type:'video',media_url:'https://media.test/proof.webm'});
  await p.evaluate(()=>{for(let i=0;i<15;i++)__emit('christmas_album_media');});
  await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===41);
  assert.equal(await p.locator('#crewFilter').inputValue(),'b');assert.equal(await p.locator('#typeFilter').inputValue(),'video');
  assert.ok(await p.evaluate(()=>document.getElementById('memoryViewer').open&&savedVideo===document.querySelector('#viewerMedia video')),'Live updates preserve the open video element');
  assert.ok(await p.locator('#loadMore').isHidden(),'All loaded pages remain loaded');
  await p.evaluate(()=>window.savedCard=document.querySelector('.memory-card'));const before=calls.length;
  await p.evaluate(()=>__polls.forEach(fn=>fn()));await p.waitForFunction(async before=>(await __callCount())>before,before);assert.ok(await p.evaluate(()=>savedCard===document.querySelector('.memory-card')),'Unchanged polling does not rebuild the grid');
  offline=true;await p.evaluate(()=>__emit('christmas_album_media'));await p.waitForTimeout(350);assert.equal(await p.locator('.memory-card').count(),41);
  offline=false;memories.push({...entry(81),team_id:'b',media_type:'video'});
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===42);
  memories.push({...entry(82),team_id:'b',media_type:'video'});await p.evaluate(()=>window.dispatchEvent(new Event('focus')));await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===43);
  await p.click('#closeViewer');
  // Foreground album selection wins over a delayed background response.
  const started=new Promise(r=>refreshStarted=r);delayNext=true;await p.evaluate(()=>__emit('christmas_album_media'));await started;
  await p.selectOption('#albumSelect','previous');await p.waitForFunction(()=>document.querySelectorAll('.memory-card').length===2);
  release();await p.waitForTimeout(350);assert.equal(await p.locator('#albumSelect').inputValue(),'previous');assert.equal(await p.locator('.memory-card').count(),2);
  albums.unshift({id:'new',created_at:'2026-12-26T12:00:00Z',published_at:null,is_current:true});albums[1].is_current=false;
  await p.evaluate(()=>__status('SUBSCRIBED'));await p.waitForFunction(()=>document.querySelectorAll('#albumSelect option').length===3);
  assert.equal(await p.locator('#albumSelect').inputValue(),'previous','Reconnect must not switch a selected archived album');
  assert.deepEqual(errors,[]);assert.ok(calls.every(q=>q.table==='christmas_albums'||q.rpc==='read_christmas_album'));
  console.log(`PASS album realtime ${lang}: push unlock/new media, burst coalescing, pagination/filter/viewer retention, unchanged-poll stability, outage recovery, online/focus/reconnect, stale-selection fencing; no live writes.`);
  await ctx.close();
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
