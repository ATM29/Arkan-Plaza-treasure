// New goblet narrative, 12 slots and real answer/finish handlers.
// All network traffic is intercepted; fixtures never touch the live game.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/i18n-browser.cjs','utf8').match(/const mockScript=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390])for(const lang of ['en','ar']){
  const team='sapphire_scarabs',errors=[],writes=[];
  const state={teams,players:[],settings:[{key:'hunt_started_at',value:new Date().toISOString()}],stops_progress:[],game_meta:teams.map(t=>({team_id:t.id,gauntlet_done:false,finished:false,free_hints_left:1})),score_events:[],finishes:[],christmas_missions:[]};
  let rank=1;
  const context=await browser.newContext({viewport:{width,height:844},isMobile:true,hasTouch:true});
  await context.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
   if(url.hostname!=='game.test')return r.abort();
   let f=url.pathname.slice(1)||'index.html';if(['play','host'].includes(f))f='game.html';
   if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
   return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});
  });
  const p=await context.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.exposeFunction('__db',q=>{
   if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:[],responses:[]},error:null};
   assert.ok(!q.rpc,'Unexpected RPC '+q.rpc);
   const rows=state[q.table];assert.ok(rows,'Unexpected table '+q.table);
   const found=rows.filter(row=>q.filters.every(([key,value])=>row[key]===value));
   if(q.op==='select')return {data:structuredClone(found),error:null};
   writes.push(q);
   if(q.op==='update'){found.forEach(row=>Object.assign(row,q.values));return {data:structuredClone(found),error:null};}
   if(q.op==='upsert'){
    const existing=rows.find(row=>row.team_id===q.values.team_id&&row.stop_number===q.values.stop_number);
    if(existing)return {data:[structuredClone(existing)],error:null};
   }
   const row={...(q.table==='stops_progress'?{riddle_solved:false,dare_done:false,attempts:0}:{}),...(q.table==='finishes'?{finish_order:rank}:{}),...q.values};
   rows.push(row);return {data:[structuredClone(row)],error:null};
  });
  await p.addInitScript(({lang,team})=>{
   localStorage.setItem('arkan_language',lang);localStorage.setItem('ght_team',team);sessionStorage.setItem('ght_jumped','1');
   Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail){fail();}}});
  },{lang,team});
  const clean=async()=>{
   assert.doesNotMatch(await p.locator('body').innerText(),/gelato|gelateria|جيلات|جيلاط/iu);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${width}px ${lang} no overflow`);
  };
  await p.goto('https://game.test/play');await p.waitForFunction(()=>S._loaded);
  assert.equal(writes.length,0,'Content update never resets/migrates progress');
  await clean();
  assert.ok((await p.locator('.riddle').textContent()).includes(lang==='ar'?'سانتا':'Santa'));
  await p.locator('#ansIn').fill(lang==='ar'?'بيتس أوفيس':'PetsOffice');
  await p.locator('[onclick="submitAnswer(1)"]').tap();await p.locator('#revealOv').waitFor();
  assert.equal(await p.locator('#revealOv .big').textContent(),'G','Stop 1 reveals its revised fixed-slot letter');
  assert.equal(state.score_events[0].points,5,'Same riddle points');
  await p.evaluate(()=>closeReveal());await clean();
  // Existing completed venue IDs fill the revised phrase without a reset.
  state.stops_progress=Array.from({length:18},(_,i)=>({team_id:team,stop_number:i+1,riddle_solved:true,dare_done:true,host_status:'approved'}));
  const meta=state.game_meta.find(m=>m.team_id===team);meta.gauntlet_done=true;
  await p.evaluate(async()=>{await loadAll();go('letters');});
  assert.equal((await p.locator('.lbox').allTextContents()).map(s=>s.replace(/^\d+/,'' )).join(''),'GOLDENGOBLET');
  assert.equal(await p.locator('.words').textContent(),'GOLDENGOBLET');
  assert.equal(await p.locator('.letters').evaluate(e=>getComputedStyle(e).direction),'ltr');await clean();
  await p.locator('[data-language="en"]').tap();await p.locator('[data-language="ar"]').tap();
  assert.equal(await p.locator('.words').textContent(),'GOLDENGOBLET','Puzzle survives live language switch');
  // Type complete answers in either language, regardless of UI language.
  const candidates=['golden goblet','GOLDEN GOBLET','The Golden Goblet','الكأس الذهبي'];
  for(let i=0;i<candidates.length;i++){
   rank=i+1;meta.finished=false;state.finishes=[];
   state.score_events=state.score_events.filter(e=>e.stop_number===1);
   await p.evaluate(async()=>{await loadAll();go('play');});
   const before=writes.length;
   await p.locator('#finIn').fill('golden gelato goblet');
   await p.locator('[onclick="claimFinish()"]').tap();await p.locator('#playMsg.show').waitFor();
   assert.equal(writes.length,before,'Retired finale phrase cannot finish');
   await p.locator('#finIn').fill(candidates[i]);
   await p.locator('[onclick="claimFinish()"]').tap();await p.waitForFunction(()=>S.meta.finished);
   assert.equal(meta.finished,true,candidates[i]);assert.equal(state.finishes.length,1);
   assert.equal(state.score_events.filter(e=>e.description?.startsWith('Finish bonus')).reduce((n,e)=>n+e.points,0),[10,6,3,0][i],'Finish bonuses unchanged');
   const after=writes.length;await p.evaluate(()=>loadAll());
   assert.equal(writes.length,after,'Finished polling awards nothing again');await clean();
  }
  for(const file of ['index.html','join.html','scoreboard.html','host','arkan-treasure-hunt.html']){
   await p.goto('https://game.test/'+file);await p.waitForFunction(()=>globalThis.ArkanI18n&&document.documentElement.dir);
   if(file==='scoreboard.html'){
    await p.waitForFunction(()=>document.querySelectorAll('.ltr.got').length===12);
    assert.equal((await p.locator('.ltr.got').allTextContents()).join(''),'GOLDENGOBLET');
    assert.deepEqual(await p.locator('#stop option').evaluateAll(es=>es.map(e=>e.value)),['','1','2','4','5','8','9','13','14','15','16','17','18']);
   }
   await clean();
   await p.locator('[data-language="en"]').tap();await clean();
   await p.locator('[data-language="ar"]').tap();await clean();
   if(file==='arkan-treasure-hunt.html')assert.ok((await p.locator('#finale').textContent()).includes('كاس'));
  }
  assert.deepEqual(errors,[]);await context.close();
  console.log(`PASS goblet ${width}px ${lang}: new stop-1 clue/reveal, 12 fixed slots, bilingual finale answers, unchanged finish points, no reset or retired copy across six views.`);
 }
 await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
