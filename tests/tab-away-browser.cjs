// Real page/file-chooser handlers + local PostgreSQL scoring. Visibility events
// are simulated deterministically; this is NOT a claim about mobile OS delivery.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite'),{chromium}=require('../.cache/node_modules/playwright-core');
const mock=fs.readFileSync('tests/full-hunt-integration.cjs','utf8').match(/const fakeClient=`([\s\S]*?)`;/)[1];
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
(async()=>{const db=new PGlite();let browser;
 const sql=q=>db.exec(q),rows=async(q,p=[])=>(await db.query(q,p)).rows,plain=x=>JSON.parse(JSON.stringify(x));
 try{
 await sql('create role anon;create role authenticated;grant usage on schema public to anon,authenticated;');const schema=fs.readFileSync('schema.sql','utf8');
 for(const table of ['teams','players','settings','score_events','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+table+' \\([\\s\\S]*?\\n\\);'))[0]);
 for(const m of ['dare_chances_and_points','dare_difficulty_choices','host_broadcasts'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
 await sql('alter table teams add active boolean not null default true;');for(const t of teams)await db.query('insert into teams(id,name,color,mascot,god,chant) values($1,$2,$3,$4,$5,$6)',Object.values(t));
 await sql("insert into game_meta(team_id) select id from teams;insert into settings values('hunt_started_at',(clock_timestamp()-interval '1 hour')::text)");
 for(const m of ['broadcast_video_timer','tab_away_penalties'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390])for(const lang of ['en','ar']){
  await sql('delete from tab_away_events;delete from score_events;');const contexts=[],errors=[],reports=[];let offline=false;
  async function bridge(q){
   if(q.rpc==='read_broadcast_state')return {data:{server_now:new Date().toISOString(),broadcasts:[],responses:[],views:[]},error:null};
   if(q.rpc==='report_tab_away'){
    reports.push(q.args);if(offline)return {error:{message:'Offline'}};
    const a=q.args;try{return {data:(await rows('select report_tab_away($1,$2,$3,$4,$5,$6,$7,$8) result',[a.p_id,a.p_device,a.p_team,a.p_hunt,a.p_departed,a.p_returned,a.p_context,a.p_player]))[0].result,error:null};}catch(e){return {error:{message:e.message}};}
   }
   if(q.table==='christmas_missions')return {data:[],error:null};
   if(q.op!=='select')throw Error('Unexpected write '+JSON.stringify(q));
   const allowed=['teams','players','settings','score_events','stops_progress','game_meta','finishes'];assert.ok(allowed.includes(q.table));
   return {data:plain((await rows('select * from '+q.table)).filter(r=>q.filters.every(([k,v])=>r[k]===v))),error:null};
  }
  async function open(route='play'){
   const ctx=await browser.newContext({viewport:{width,height:880},hasTouch:true,isMobile:true});contexts.push(ctx);
   await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});if(u.hostname!=='game.test')return r.abort();let f=u.pathname.slice(1);if(['play','host'].includes(f))f='game.html';if(!fs.existsSync(f))return r.fulfill({status:404,body:''});return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html'});});
   await ctx.addInitScript(({team,lang})=>{localStorage.setItem('ght_team',team);localStorage.setItem('arkan_language',lang);window.__awayHidden=false;Object.defineProperty(document,'hidden',{get:()=>__awayHidden});},{team:teams[0].id,lang});
   const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.exposeFunction('__db',bridge);await p.goto('https://game.test/'+route);await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded);return p;
  }
  const a=await open(),b=await open(),host=await open('host');
  const hidden=async(p,value)=>p.evaluate(value=>{window.__awayHidden=value;document.dispatchEvent(new Event('visibilitychange'));},value);
  assert.ok(await a.locator('#tabAwayRule').isVisible());if(lang==='ar')await a.waitForFunction(()=>document.getElementById('tabAwayRule').textContent.includes('٣ ثواني'));
  await hidden(a,true);await hidden(b,true);await hidden(host,true);await a.waitForTimeout(5150);await hidden(a,false);await hidden(b,false);await hidden(host,false);
  await a.waitForFunction(()=>myScore()<=-10);await b.waitForFunction(()=>myScore()===-20||myScore()===-10);await a.evaluate(()=>loadAll());await b.evaluate(()=>loadAll());
  assert.equal((await rows('select sum(points)::int n from score_events'))[0].n,-20,'Two teammates each lose 10, not one crew-level departure');
  assert.equal(reports.length,2,'Host never reports a departure');assert.equal(await a.evaluate(()=>myScore()),-20);assert.equal(await b.evaluate(()=>myScore()),-20);
  // Quick tab switch: no charged full second after the grace period.
  await hidden(a,true);await a.waitForTimeout(200);await hidden(a,false);await a.waitForFunction(()=>JSON.parse(localStorage.getItem('ght_tab_away_queue')||'[]').length===0);assert.equal((await rows('select sum(points)::int n from score_events'))[0].n,-20);
  // Test the actual trusted photo button -> synthetic hidden-input click chain.
  await a.evaluate(()=>{S.progress=[{team_id:S.team,stop_number:1,riddle_solved:true,dare_done:false,dare_rejections:0}];localStorage.setItem(dareChoiceKey(1),'1');renderDare(STOPS[0]);});
  const chooserPromise=a.waitForEvent('filechooser');await a.locator('[data-away-picker="camera"]').click();const chooser=await chooserPromise;
  const before=reports.length;await hidden(a,true);await a.waitForTimeout(4150);
  await chooser.setFiles({name:'proof.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aO5cAAAAASUVORK5CYII=','base64')});await hidden(a,false);
  assert.equal(reports.length,before,'Required camera capture never enters the scoring queue');assert.equal((await rows('select sum(points)::int n from score_events'))[0].n,-20);
  // Offline return persists the SAME report ID until reconnect, then updates all.
  offline=true;await hidden(a,true);await a.waitForTimeout(4150);await hidden(a,false);await a.waitForFunction(()=>JSON.parse(localStorage.getItem('ght_tab_away_queue')||'[]').length===1);
  const pending=reports.at(-1).p_id;offline=false;await a.evaluate(()=>dispatchEvent(new Event('online')));await a.waitForFunction(()=>JSON.parse(localStorage.getItem('ght_tab_away_queue')||'[]').length===0);assert.equal(reports.at(-1).p_id,pending);
  assert.equal((await rows('select sum(points)::int n from score_events'))[0].n,-25);await b.evaluate(()=>loadAll());assert.equal(await b.evaluate(()=>myScore()),-25);
  for(const p of [a,b,host])assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),'No horizontal overflow');assert.deepEqual(errors,[]);
  for(const ctx of contexts)await ctx.close();console.log(`PASS tab-away ${width}px ${lang}: visible rule, two teammate devices, host exemption, grace, real file-chooser exemption, offline retry, atomic SQL, shared negative score and no page errors/overflow.`);
 }
 }finally{await browser?.close();await db.close();}
})().catch(e=>{console.error(e);process.exit(1)});
