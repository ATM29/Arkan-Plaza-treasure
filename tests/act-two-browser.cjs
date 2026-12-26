// Real game UI, isolated multi-phone fixtures. No production requests or writes.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/full-hunt-integration.cjs','utf8').match(/const fakeClient=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 try{for(const width of (process.env.ACT_TWO_TEST_WIDTHS||'320,390').split(',').map(Number))for(const lang of (process.env.ACT_TWO_TEST_LANGS||'en,ar').split(',')){
  const pages=[],errors=[],contexts=[];let beginCalls=0;
  const phase={id:crypto.randomUUID(),state:'break'};
  const state={teams,players:[],settings:[{key:'hunt_started_at',value:new Date().toISOString()},{key:'hunt_act_two',value:JSON.stringify(phase)},{key:'host_pin_sha256',value:crypto.createHash('sha256').update('goblet').digest('hex')}],game_meta:teams.map(t=>({team_id:t.id,gauntlet_card:null,gauntlet_done:false,finished:false,free_hints_left:1})),stops_progress:[],score_events:[],finishes:[],christmas_missions:[]};
  for(let i=0;i<2;i++)for(const n of [1,2,4,5,8,9])state.stops_progress.push({team_id:teams[i].id,stop_number:n,riddle_solved:true,dare_done:!(i===1&&n===9),host_status:i===1&&n===9?'pending':'approved',dare_rejections:0,dare_level:1});
  const save=()=>state.settings.find(s=>s.key==='hunt_act_two').value=JSON.stringify(phase);
  async function db(q){
   if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:[],responses:[]},error:null};
   if(q.rpc==='begin_act_two'){beginCalls++;phase.state='cinematic';phase.started_at=new Date().toISOString();save();return {data:phase,error:null};}
   if(q.op==='select')return {data:structuredClone(state[q.table].filter(r=>q.filters.every(([k,v])=>r[k]===v))),error:null};
   throw Error('Unexpected write '+JSON.stringify(q));
  }
  async function open(host,index){
   const ctx=await browser.newContext({viewport:{width,height:880},isMobile:true,hasTouch:true,reducedMotion:width===320?'reduce':'no-preference'});contexts.push(ctx);
   await ctx.route('**/*',r=>{
    const u=new URL(r.request().url());if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});if(u.hostname!=='game.test')return r.abort();
    let f=u.pathname.slice(1);if(['play','host'].includes(f))f='game.html';if(!fs.existsSync(f))return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.mp3')?'audio/mpeg':'text/html'});
   });
   await ctx.addInitScript(({lang,team})=>{localStorage.setItem('arkan_language',lang);localStorage.setItem('ght_team',team);const original=setInterval;window.setInterval=(fn,ms,...args)=>ms===250?0:original(fn,ms,...args);},{lang,team:teams[index].id});
   const p=await ctx.newPage();pages.push(p);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.exposeFunction('__db',db);
   await p.goto('https://game.test/'+(host?'host':'play'));await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded&&globalThis.ArkanActTwo);
   if(host){await p.fill('#pinIn','goblet');await p.evaluate(()=>hostLogin());await p.waitForFunction(()=>S.hostMode);}return p;
  }
  const p=await open(false,0),late=await open(false,1),host=await open(true,0);
  assert.ok(await p.locator('.is-break').isVisible());assert.equal(await p.locator('#ansIn').count(),0);assert.equal(await p.locator('[onclick="drawCard()"]').count(),0);
  assert.equal(await late.locator('.is-break').count(),0,'Unfinished crews continue Act I');assert.ok(await host.locator('#beginActTwo').isEnabled());
  await host.click('#beginActTwo');assert.equal(beginCalls,1);
  await Promise.all(pages.map(p=>p.evaluate(()=>__rtDispatch(['settings']))));await p.waitForSelector('.is-playing');
  for(let chapter=0;chapter<4;chapter++){
   await p.evaluate(chapter=>ArkanActTwo.tick({phase:actTwoPhase(),host:false,now:Date.parse(actTwoPhase().started_at)+chapter*5000,complete:()=>{throw Error('Player cannot release Act II');}}),chapter);
   assert.equal(await p.locator('[data-act2-film]').getAttribute('data-chapter'),String(chapter));
   if(lang==='ar')await p.waitForFunction(()=>/[\u0600-\u06ff]/.test(document.querySelector('[data-act2-title]').textContent));
   if(width===390&&chapter===3){fs.mkdirSync('.cache/act-two',{recursive:true});await p.screenshot({path:`.cache/act-two/act-two-${lang}.png`,fullPage:true,animations:'disabled',timeout:60000});}
  }
  await p.reload();await p.waitForSelector('.is-playing');assert.equal(beginCalls,1,'Reload cannot launch/restart shared cinematic');
  // A slower crew reaches its own break while the shared cinematic is playing.
  const last=state.stops_progress.find(r=>r.team_id===teams[1].id&&r.stop_number===9);last.dare_done=true;last.host_status='approved';
  await late.evaluate(()=>__rtDispatch(['stops_progress']));await late.waitForSelector('.is-playing');
  phase.state='active';save();await Promise.all(pages.map(p=>p.evaluate(()=>__rtDispatch(['settings']))));
  for(const player of [p,late])await player.waitForSelector('[onclick="drawCard()"]');
  assert.equal(await p.locator('#ansIn').count(),0,'Workshop still precedes Act II riddles');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);
  console.log(`PASS Act II ${width}px ${lang}: per-team break readiness, host-only UI launch, four cinematic chapters, RTL/reduced motion, reload continuity, late crew, realtime release and preserved workshop gate.`);
  for(const ctx of contexts)await ctx.close();
 }}finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
