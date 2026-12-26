// Every URL is intercepted. Archived rows remain in this backend fixture.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/full-hunt-integration.cjs','utf8').match(/const fakeClient=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant,active:true}));
const archived=['emerald_ibises','golden_jackals','violet_vultures'].map((id,i)=>({id,name:'Archived crew '+i,color:'#888888',active:false}));
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});let checks=0;
 try{for(const lang of ['en','ar']){
  const errors=[],state={teams:[...teams,...archived],players:[{id:'old-player',name:'Archived Explorer',team_id:archived[0].id}],settings:[{key:'hunt_started_at',value:new Date().toISOString()},{key:'roster_locked',value:'false'}],stops_progress:[{team_id:archived[0].id,stop_number:1,riddle_solved:true,dare_done:true}],game_meta:[],finishes:[{team_id:archived[0].id,finish_order:1}],score_events:[{team_id:archived[0].id,points:999,description:'ARCHIVED SCORE',created_at:new Date().toISOString()}],christmas_missions:[]};
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});if(u.hostname!=='game.test')return r.abort();
   let f=u.pathname.slice(1);if(f==='play')f='game.html';if(f==='tiny.html')return r.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="https://cdn.jsdelivr.net/test.js"></script><script src="tiny-app.js"></script>'});
   if(!fs.existsSync(f))return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':'text/html'});
  });
  await ctx.addInitScript(({lang,id})=>{localStorage.setItem('arkan_language',lang);localStorage.setItem('ght_team',id);localStorage.setItem('ght_player_id','old-player');},{lang,id:archived[0].id});
  async function open(path){const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.exposeFunction('__db',async q=>{
   if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:[],responses:[]},error:null};
   assert.equal(q.op,'select','These checks must not mutate fixture history');return {data:structuredClone(state[q.table]||[]),error:null};
  });await p.goto('https://game.test/'+path);return p;}
  const game=await open('play');await game.waitForFunction(()=>typeof S!=='undefined'&&S._loaded);
  assert.equal(await game.locator('#tg .teamcard').count(),2);checks++;
  assert.equal(await game.evaluate(()=>S.team),null);assert.equal(await game.evaluate(()=>localStorage.getItem('ght_team')),null);checks+=2;
  assert.deepEqual(await game.evaluate(()=>[S.events.length,S.progress.length,S.finishes.length,S.teams.length]),[0,0,0,2]);checks++;
  const join=await open('join.html');await join.waitForFunction(()=>TEAMS.length===2);
  assert.equal(await join.locator('#teams .team').count(),2);assert.equal(await join.locator('#team option').count(),3);checks+=2;
  assert.equal(new URL(join.url()).pathname,'/join.html');assert.ok(await join.locator('#huntBanner').isHidden());checks+=2;
  await join.evaluate(()=>{hostMode=true;renderHost();});assert.ok(await join.locator('#hostlist').textContent().then(t=>t.includes('Archived Explorer')));checks++;
  assert.equal(await join.locator('#hostlist select').inputValue(),'');checks++;
  const board=await open('scoreboard.html');await board.waitForFunction(()=>TEAMS.length===2);
  assert.equal(await board.locator('#team option').count(),2);assert.equal(await board.evaluate(()=>EVENTS.length),0);checks+=2;
  const tiny=await open('tiny.html');await tiny.waitForFunction(()=>T.length===2);
  assert.equal(await tiny.locator('#team option').count(),2);assert.equal(await tiny.evaluate(()=>E.length),0);checks+=2;
  // Reloading while the database still returns all five teams never restores them.
  await board.selectOption('#team',teams[1].id);await board.evaluate(()=>loadAll());assert.equal(await board.locator('#team').inputValue(),teams[1].id);checks++;
  assert.deepEqual(errors,[]);checks++;await ctx.close();
 }
 console.log(`PASS ${checks} two-team browser checks: English/Arabic mobile pickers, stale archived selection, active-only scores/progress/finishes, roster retention/reassignment placeholder, both scoreboards and selection continuity.`);
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
