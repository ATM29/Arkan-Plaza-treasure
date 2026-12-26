// Full fake-player run: actual page handlers + actual local PostgreSQL triggers.
// EVERY network request is intercepted. Push delivery is simulated, not a claim
// about the production WebSocket service. Polls stay disabled to catch push regressions.
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
const {chromium}=require('../.cache/node_modules/playwright-core');
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
// Existing production tables plus the additive realtime migration below.
const published=new Set(['broadcast_responses','finishes','game_meta','host_broadcasts','players','score_events','settings','stops_progress','teams']);
const tables=[...published,'christmas_missions','christmas_albums','christmas_album_media','broadcast_views'];
const fakeClient=`(()=>{
 window.__rt=[];window.__rtEvents=[];window.__pollsDisabled=0;window.__fallbackPolls=[];
 const interval=window.setInterval.bind(window);window.setInterval=(fn,ms,...args)=>{if(ms===5000||ms===6000){window.__pollsDisabled++;window.__fallbackPolls.push(fn);return 0;}return interval(fn,ms,...args);};
 window.__rtDispatch=tables=>{const called=new Set();for(const s of __rt)if(tables.includes(s.table)&&!called.has(s.fn.toString())){called.add(s.fn.toString());__rtEvents.push(s.table);s.fn();}};
 window.supabase={createClient:()=>({from(table){const q={table,op:'select',filters:[]};const a={select(){return a},order(col,opts){q.order=[col,opts?.ascending!==false];return a},limit(n){q.limit=n;return a},eq(k,v){q.filters.push([k,v]);return a},insert(values){q.op='insert';q.values=values;return a},update(values){q.op='update';q.values=values;return a},upsert(values,opts){q.op='upsert';q.values=values;q.options=opts;return a},then(yes,no){return __db(q).then(yes,no)}};return a},rpc(name,args){return __db({rpc:name,args})},channel(){const s=[];const a={on(type,opts,fn){s.push({...opts,fn});return a},subscribe(fn){__rt.push(...s);fn?.('SUBSCRIBED');return a}};return a},storage:{from(){return {async upload(path,blob,opts){await __upload(path,[...new Uint8Array(await blob.arrayBuffer())],opts.contentType);return {error:null}},getPublicUrl(path){return {data:{publicUrl:'https://game.test/media/'+path}}}}}}})};
})();`;
(async()=>{
 const db=new PGlite(),errors=[],alerts=[],findings=[],pages=[],uploads=new Map(),coverage=[],metrics={pushBatches:0,gameWrites:0,photoUploads:0,videoUploads:0};let browser,queue=Promise.resolve(),delivery=new Set(),closing=false;
 const sql=q=>db.exec(q),rows=async(q,p=[])=>(await db.query(q,p)).rows;
 const schema=fs.readFileSync('schema.sql','utf8');
 await sql('create role anon;create role authenticated;grant usage on schema public to anon,authenticated;');
 for(const table of ['teams','players','settings','score_events','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+table+' \\([\\s\\S]*?\\n\\);'))[0]);
 for(const m of ['dare_chances_and_points','dare_difficulty_choices','host_broadcasts','twelve_stop_mixed_proofs','christmas_album','roster_and_prelude','act_two_intermission'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
 await sql('create publication supabase_realtime');
 await sql('alter publication supabase_realtime add table '+[...published].map(t=>'public.'+t).join(','));
 const realtimeMigration=fs.readFileSync('migrations/20261124_realtime_missions_and_album.sql','utf8');
 await sql(realtimeMigration);await sql(realtimeMigration);
 const publication=await rows("select tablename from pg_publication_tables where pubname='supabase_realtime'");
 for(const {tablename} of publication)published.add(tablename);
 assert.equal(published.size,12,'Idempotent migration publishes all three missing tables');
 for(const t of teams)await db.query('insert into teams(id,name,color,mascot,god,chant) values($1,$2,$3,$4,$5,$6)',Object.values(t));
 await sql("insert into teams(id,name) values('emerald_ibises','Archived Elves'),('golden_jackals','Archived Gingerbread'),('violet_vultures','Archived Stars')");
 await sql(fs.readFileSync('migrations/20261124_two_christmas_teams.sql','utf8'));
 await sql(fs.readFileSync('migrations/20261124_sugarplum_stars.sql','utf8'));
 await sql(fs.readFileSync('migrations/20261124_broadcast_video_timer.sql','utf8'));published.add('broadcast_views');
 await sql(fs.readFileSync('migrations/20261124_tab_away_penalties.sql','utf8'));
 await sql(fs.readFileSync('migrations/20261124_crew_chat.sql','utf8'));
 assert.equal((await rows('select count(*)::int n from teams'))[0].n,5,'Archived team history remains');
 assert.equal((await rows('select count(*)::int n from teams where active'))[0].n,2);
 await db.query("insert into settings values('hunt_started_at',''),('roster_locked','false'),('host_pin_sha256',$1)",[crypto.createHash('sha256').update('goblet').digest('hex')]);
 await sql(`create table _test_changes(tab text);create function _test_capture() returns trigger language plpgsql as $$ begin insert into _test_changes values(TG_TABLE_NAME);return null;end $$;`);
 for(const t of tables)await sql(`create trigger test_capture after insert or update or delete on ${t} for each statement execute function _test_capture()`);
 const ident=s=>{assert.match(s,/^[a-z_][a-z_0-9]*$/);return '"'+s+'"';};
 function send(changed){
  const emitted=changed.filter(t=>published.has(t));if(!emitted.length||closing)return;
  const job=new Promise(resolve=>setImmediate(resolve)).then(async()=>{metrics.pushBatches++;await Promise.all(pages.filter(p=>!p.isClosed()).map(p=>p.evaluate(t=>window.__rtDispatch?.(t),emitted).catch(e=>{if(!closing&&!p.isClosed())errors.push('Push: '+e.message);})));});
  delivery.add(job);job.finally(()=>delivery.delete(job));
 }
 async function execute(q){
  if(q.op==='select'){
   assert.ok(tables.includes(q.table));const params=[];let where=q.filters.map(([k,v])=>`${ident(k)}=$${params.push(v)}`).join(' and ');
   let query=`select * from ${ident(q.table)}`+(where?' where '+where:'');
   if(q.order)query+=` order by ${ident(q.order[0])} ${q.order[1]?'asc':'desc'}`;if(q.limit)query+=' limit '+Number(q.limit);
   return {data:await rows(query,params),error:null};
  }
  try{
   let data;
   if(q.rpc){
    const signatures={open_crew_chat:['p_token','p_team','p_player','p_host_pin'],read_crew_chat:['p_token','p_team','p_before'],send_crew_chat:['p_token','p_id','p_body','p_team'],join_christmas_team:['p_team','p_name','p_player'],begin_hunt_story:[],begin_act_two:[],complete_act_two:['p_phase'],complete_hunt_story:['p_intro_id'],reserve_santa_double:['p_team','p_stop'],read_broadcast_state:[],report_tab_away:['p_id','p_device','p_team','p_hunt','p_departed','p_returned','p_context','p_player'],complete_broadcast_video:['p_id','p_team'],start_host_broadcast:['p_id'],end_host_broadcast:['p_id'],read_christmas_album:['p_album','p_pin','p_offset'],publish_christmas_album:['p_album','p_pin']};
    assert.ok(q.rpc in signatures,'Unknown RPC '+q.rpc);const args=signatures[q.rpc].map(k=>q.args?.[k]??null);
    const result=await rows(`select * from ${ident(q.rpc)}(${args.map((_,i)=>'$'+(i+1)).join(',')})`,args);
    data=['join_christmas_team','read_christmas_album'].includes(q.rpc)?result:result[0]?.[q.rpc]??null;
   }else{
    assert.ok(tables.includes(q.table));const params=[],values=q.values,keys=Object.keys(values);let query;
    if(q.op==='update'){
     const set=keys.map(k=>`${ident(k)}=$${params.push(values[k])}`).join(',');
     const where=q.filters.map(([k,v])=>`${ident(k)}=$${params.push(v)}`).join(' and ');assert.ok(where);
     query=`update ${ident(q.table)} set ${set} where ${where} returning *`;
    }else{
     query=`insert into ${ident(q.table)} (${keys.map(ident)}) values (${keys.map(k=>'$'+params.push(values[k]))})`;
     if(q.op==='upsert'){
      const conflict=(q.options?.onConflict||'').split(',');assert.ok(conflict[0]);query+=` on conflict (${conflict.map(ident)}) `;
      query+=q.options?.ignoreDuplicates?'do nothing':`do update set ${keys.map(k=>`${ident(k)}=excluded.${ident(k)}`).join(',')}`;
     }query+=' returning *';
    }
    data=await rows(query,params);metrics.gameWrites++;
   }
   const changed=(await rows('delete from _test_changes returning tab')).map(x=>x.tab);send([...new Set(changed)]);
   return {data,error:null};
  }catch(e){return {data:null,error:{message:e.message}};}
 }
 const request=q=>{const next=queue.then(()=>execute(q));queue=next.catch(()=>{});return next;};
 async function settle(){for(let i=0;i<8;i++){await queue;await Promise.all([...delivery]);await new Promise(r=>setTimeout(r,15));if(!delivery.size)await queue;}}
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 browser=await chromium.launch({executablePath:await chrome.executablePath(),args:[...chrome.args,'--autoplay-policy=no-user-gesture-required'],headless:true});
 async function open(path,{team=null,lang='en',soundOff=true}={}){
  const ctx=await browser.newContext({viewport:{width:390,height:880},isMobile:true,hasTouch:true});
  await ctx.route('**/*',r=>{
   const u=new URL(r.request().url());if(u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:fakeClient});
   if(u.hostname!=='game.test')return r.abort();let bytes,type,f=u.pathname.slice(1);if(['play','host'].includes(f))f='game.html';if(f==='album')f='album.html';
   if(f.startsWith('media/')){const media=uploads.get(f.slice(6));if(!media)return r.fulfill({status:404,body:''});bytes=media.bytes;type=media.type;}
   else{if(!fs.existsSync(f))return r.fulfill({status:404,body:''});bytes=fs.readFileSync(f);type=f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':f.endsWith('.mp3')?'audio/mpeg':'text/html';}
   if(type==='audio/mpeg'||type.startsWith('video/')){const range=r.request().headers().range?.match(/bytes=(\d+)-(\d*)/);if(range){const start=+range[1],end=range[2]?Math.min(+range[2],bytes.length-1):bytes.length-1;return r.fulfill({status:206,contentType:type,headers:{'accept-ranges':'bytes','content-range':`bytes ${start}-${end}/${bytes.length}`},body:bytes.subarray(start,end+1)});}}
   return r.fulfill({body:bytes,contentType:type,headers:{'accept-ranges':'bytes'}});
  });
  await ctx.addInitScript(({team,lang,soundOff})=>{if(team)localStorage.setItem('ght_team',team);localStorage.setItem('arkan_language',lang);if(soundOff)localStorage.setItem('arkan_sound','off');Object.defineProperty(navigator,'geolocation',{value:{getCurrentPosition(ok,fail){fail();}}});},{team,lang,soundOff});
  const p=await ctx.newPage();pages.push(p);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',async d=>{if(d.type()==='confirm')await d.accept();else{alerts.push(d.message());await d.accept();}});
  await p.exposeFunction('__db',request);await p.exposeFunction('__upload',(path,bytes,type)=>{uploads.set(path,{bytes:Buffer.from(bytes),type});metrics[type?.startsWith('video/')?'videoUploads':'photoUploads']++;});
  await p.goto('https://game.test/'+path);
  if(['play','host'].includes(path))await p.waitForFunction(()=>typeof S!=='undefined'&&S._loaded).catch(e=>{console.error('PAGE ERRORS',errors);throw e;});return p;
 }
 try{
  const host=await open('host',{team:teams[0].id});await host.fill('#pinIn','goblet');await host.locator('[onclick="hostLogin()"]').click();await host.waitForFunction(()=>S.hostMode);
  const board=await open('scoreboard.html'),album=await open('album.html');const players=[];
  for(let i=0;i<teams.length;i++){
   const p=await open('play',{lang:i%2?'ar':'en'});await p.fill('#crewName','TEST Explorer '+(i+1));await p.locator('.teamcard').nth(await p.evaluate(id=>S.teams.findIndex(t=>t.id===id),teams[i].id)).click();await p.waitForFunction(()=>!!S.team);players.push(p);
  }
  await settle();assert.equal((await rows('select count(*)::int n from players'))[0].n,teams.length);assert.equal(await host.evaluate(()=>S.players.length),teams.length);coverage.push('Two named fake players join distinct teams; host roster updates via simulated push without polling.');
  await host.locator('#startHuntButton').click();await settle();
  for(const p of players){await p.waitForSelector('#storyPanel',{state:'visible'});assert.equal(await p.locator('#ansIn').count(),0);}
  await host.waitForFunction(()=>document.getElementById('storyAudio').currentTime>.1);console.log('Full run: host is playing the entire real 39-second story; no skip/clock override.');
  await host.waitForFunction(()=>!!S.settings.hunt_started_at,{},{timeout:60000});await settle();
  for(const p of players)await p.waitForSelector('#ansIn');
  const starts=await Promise.all(players.map(p=>p.evaluate(()=>S.settings.hunt_started_at)));assert.equal(new Set(starts).size,1);coverage.push('Real 39-second story ends naturally; both clients unlock and receive one shared timestamp without another Start tap.');
  const expected=new Map(teams.map(t=>[t.id,0]));const add=(id,pts)=>expected.set(id,expected.get(id)+pts);
  const first=await players[0].evaluate(()=>activeStop());
  await players[0].evaluate(n=>useHint(n),first);await settle();assert.equal(await players[0].evaluate(()=>S.meta.free_hints_left),0);
  const metaBefore=await rows('select * from game_meta where team_id=$1',[teams[0].id]);
  const peer=await open('play');await peer.fill('#crewName','TEST Late Teammate');await peer.locator('.teamcard').nth(await peer.evaluate(id=>S.teams.findIndex(t=>t.id===id),teams[0].id)).click();await peer.waitForFunction(()=>!!S.team);await settle();
  assert.equal(await players[0].evaluate(()=>S.meta.free_hints_left),0,'Late join cannot replenish hints');
  await Promise.all([players[0].evaluate(()=>ensureMeta()),peer.evaluate(()=>ensureMeta())]);
  assert.deepEqual(await rows('select * from game_meta where team_id=$1',[teams[0].id]),metaBefore,'Repeated/concurrent initializers preserve every existing metadata field');
  await peer.context().close();await players[0].evaluate(n=>useHint(n),first);await settle();add(teams[0].id,-2);
  coverage.push('Late teammate and repeated/concurrent metadata initialization preserve the spent hint balance and all existing metadata.');
  // A wrong answer must not award points or consume a dare retry.
  await players[0].fill('#ansIn','not a real venue');await players[0].evaluate(n=>submitAnswer(n),first);await settle();assert.equal((await rows('select attempts from stops_progress where team_id=$1 and stop_number=$2',[teams[0].id,first]))[0].attempts,1);
  const png={name:'test-photo.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jN1sAAAAASUVORK5CYII=','base64')},video={name:'test-performance.webm',mimeType:'video/webm',buffer:fs.readFileSync('tests/fixtures/christmas-video.webm')};
  await host.fill('#bcTitle','TEST Santa check-in');await host.fill('#bcInstructions','Show a festive team pose');await host.fill('#bcPoints','17');await host.fill('#bcMinutes','');await host.locator('#bcVideo').setInputFiles(video);await host.evaluate(()=>saveBroadcastDraft());await settle();
  const broadcast=(await rows('select id from host_broadcasts'))[0].id;
  await host.evaluate(id=>launchBroadcast(id),broadcast);await settle();
  for(const p of players){await p.waitForSelector('#broadcastLayer',{state:'visible'});assert.ok(await p.locator('#gameContent').evaluate(e=>e.inert));}
  for(const p of players){assert.equal(await p.locator('#broadcastFile').count(),0,'No proof submission before video ends');assert.equal(await p.locator('[onclick*=declineBroadcast]').count(),0);await p.locator('#broadcastVideo').evaluate(v=>v.play());await p.waitForFunction(id=>!!broadcastView(id),broadcast);}
  await players[0].locator('#broadcastFile').setInputFiles(png);await players[0].evaluate(id=>submitBroadcastProof(id),broadcast);await settle();
  const responseAt=await host.evaluate(([id,tid])=>S.broadcastResponses.find(r=>r.broadcast_id===id&&r.team_id===tid).submitted_at,[broadcast,teams[0].id]);
  await host.evaluate(([id,tid,at])=>reviewBroadcast(id,tid,true,at),[broadcast,teams[0].id,responseAt]);await settle();add(teams[0].id,17);
  for(const p of players)assert.ok(await p.locator('#broadcastLayer').isVisible(),'Window stays until host resumes');
  await host.evaluate(id=>endBroadcast(id),broadcast);await settle();
  for(const p of players){await p.waitForSelector('#broadcastLayer',{state:'hidden'});assert.ok(!await p.locator('#gameContent').evaluate(e=>e.inert));}
  coverage.push('Actual host video draft/launch pauses both crews by simulated push; each crew finishes the actual video before its task opens, photo approval scores +17, window persists until host resume; no decline control.');
  // Full route through actual riddle/upload/review handlers: 12 stops x 2 crews.
  for(let round=0;round<12;round++){
   if(round===6){
    for(const p of players){await p.waitForSelector('.is-break');assert.equal(await p.locator('[onclick="drawCard()"]').count(),0);assert.equal(await p.evaluate(()=>lettersCount()),6);}
    const phase=await host.evaluate(()=>actTwoPhase());assert.equal(phase.state,'break');
    const protectedPoints=await rows('select * from score_events order by id');
    await players[0].evaluate(()=>drawCard());assert.equal(await players[0].evaluate(()=>S.meta.gauntlet_card),null,'Direct client workshop handler is blocked during break');
    const early=await request({rpc:'complete_act_two',args:{p_phase:phase.id}});assert.ok(early.error,'Client cannot release a held break');
    assert.deepEqual(await rows('select * from score_events order by id'),protectedPoints);
    await host.click('#beginActTwo');await settle();
    for(const p of players)await p.waitForSelector('.is-playing');
    assert.equal(await host.evaluate(()=>actTwoPhase().state),'cinematic');
    console.log('Full run: all crews hold six letters at intermission, then watch the shared 20-second Act II film.');
    await host.waitForFunction(()=>actTwoPhase().state==='active',null,{timeout:45000});await settle();
    for(const p of players)await p.waitForSelector('[onclick="drawCard()"]');
    coverage.push('Both teams wait after six stops; points/letters retained, workshop blocked until host begins and completes the real 20-second shared Act II cinematic; all ready clients resume together.');
   }
   for(let i=0;i<players.length;i++){
    const p=players[i],tid=teams[i].id;
    if(round===6){
     await p.waitForSelector('[onclick="drawCard()"]');await p.evaluate(async pick=>{const random=Math.random;Math.random=()=>((pick-1)+.1)/6;try{await drawCard();}finally{Math.random=random;}},i+1);await settle();
     const type=await p.evaluate(()=>GCARDS[S.meta.gauntlet_card-1].type);await p.evaluate(()=>gStartTimer());
     if(type==='riddle'){
      const answer=await p.evaluate(()=>workshopQuestions('riddle')[+localStorage.getItem(workshopRiddleKey())].a[0]);await p.fill('#sqIn',answer);await p.evaluate(()=>answerSphinx());
     }else if(type==='quiz'){
      await p.evaluate(()=>startWorkshopQuiz());for(let n=0;n<5;n++){const answer=await p.evaluate(()=>workshopQuestions('quiz')[S.quiz.i].a[0]);await p.fill('#quizIn',answer);await p.evaluate(()=>answerQuiz());}await p.evaluate(()=>completeGauntlet());
     }else await p.evaluate(()=>completeGauntlet());
     await settle();assert.ok(await p.evaluate(()=>S.meta.gauntlet_done));add(tid,13);
    }
    const n=await p.evaluate(()=>activeStop()),st=await p.evaluate(n=>({answer:STOPS[n-1].ans[0],tier:STOPS[n-1].tier}),n),level=round%3+1;
    if(i===0&&round===0){await p.evaluate(n=>useDouble(n),n);await settle();}
    await p.fill('#ansIn',st.answer);await p.evaluate(n=>submitAnswer(n),n);await p.waitForSelector('#revealOv');await p.evaluate(()=>closeReveal());
    add(tid,st.tier===2?8:5);await p.waitForSelector(`[onclick="chooseDare(${n},${level})"]`,{state:'attached'});await p.evaluate(([n,l])=>chooseDare(n,l),[n,level]);
    const proof=await p.evaluate(([n,l])=>dareDetails(STOPS[n-1],null,l).proof,[n,level]);
    const failAll=i===1&&round===1,oneRetry=i===0&&round===3,attempts=failAll?3:oneRetry?2:1;
    for(let attempt=0;attempt<attempts;attempt++){
     await p.locator(proof==='image'?'#camera':'#videoCam').setInputFiles(proof==='image'?png:video);await p.waitForSelector('#claimBtn');await p.evaluate(n=>acceptDare(n),n);await settle();
     await host.waitForSelector(`[onclick^="reviewDecision('${tid}',${n},true"]`);
     const approve=!failAll&&attempt===attempts-1,key=tid+'_'+n;
     if(!approve)await host.locator('#rc_'+key).fill('TEST: please show the complete checklist');
     if(approve&&i===0&&[2,8,14].includes(n)){for(let j=0;j<3;j++)await host.locator(`#nice_${key}_${j}`).check();add(tid,3);}
     const at=await host.evaluate(([tid,n])=>S.progress.find(r=>r.team_id===tid&&r.stop_number===n).submitted_at,[tid,n]);
     await host.evaluate(([tid,n,approve,at])=>reviewDecision(tid,n,approve,at),[tid,n,approve,at]);await settle();
     await p.waitForFunction(([n,wanted])=>S.progress.find(r=>r.team_id===S.team&&r.stop_number===n)?.host_status===wanted,[n,approve?'approved':failAll&&attempt===2?'failed':'denied']);
    }
    const darePts=(st.tier===2?8:5)+(level-1)*5;if(!failAll)add(tid,darePts);if(i===0&&round===0)add(tid,darePts);
    await p.evaluate(()=>{S.justDone=null;S.playView='riddle';render();});
   }
   await settle();console.log(`Full run: round ${round+1}/12 complete for both crews.`);
  }
  coverage.push('Both rotated 12-stop routes, actual answers, 27 dare reviews, photo/video uploads, all three difficulties, Double, Nice List, wrong answer, paid/free hints, workshop, single retry and third-rejection closure.');
  for(let i=0;i<players.length;i++){
   const p=players[i],tid=teams[i].id;assert.equal(await p.evaluate(()=>lettersCount()),12);assert.equal(await p.evaluate(()=>activeStop()),0);
   for(let id=1;id<=3;id++){
    await p.evaluate(id=>{go('missions');selectMission(id);},id);await p.locator('#missionFile').setInputFiles(png);await p.evaluate(id=>submitMission(id),id);await settle();
    await host.waitForFunction(([tid,id])=>S.missions.some(r=>r.team_id===tid&&r.mission_id===id),[tid,id]);
    const at=await host.evaluate(([tid,id])=>S.missions.find(r=>r.team_id===tid&&r.mission_id===id).submitted_at,[tid,id]);
    await host.evaluate(([tid,id,at])=>reviewMission(tid,id,true,at),[tid,id,at]);await settle();add(tid,3);
   }
   await p.evaluate(()=>go('play'));await p.waitForSelector('#finIn');
  }
  coverage.push('All six secret missions reach the host by simulated push with polling disabled, and score +3 exactly once.');
  const scoresBefore=await rows('select team_id,sum(points)::int points from score_events group by team_id');for(const row of scoresBefore)assert.equal(row.points,expected.get(row.team_id),'Exact points before finale for '+row.team_id);
  for(let i=0;i<players.length;i++){
   const p=players[i],tid=teams[i].id;await p.fill('#finIn',i%2?'الكاس الذهبي':'Golden Goblet');await p.evaluate(()=>claimFinish());await settle();await p.waitForFunction(()=>S.meta.finished);assert.equal(await p.evaluate(()=>S.finishes.find(f=>f.team_id===S.team).finish_order),i+1);if(i<3)add(tid,[10,6,3][i]);
  }
  const final=await rows('select t.id,t.name,sum(e.points)::int points from teams t join score_events e on e.team_id=t.id group by t.id order by points desc');for(const r of final)assert.equal(r.points,expected.get(r.id),'Exact final score '+r.name);
  await settle();assert.equal(await board.evaluate(()=>Object.values(compute()).reduce((n,r)=>n+r.stops.size,0)),teams.length*12);const boardScores=await board.evaluate(()=>Object.fromEntries(Object.entries(compute()).map(([id,r])=>[id,r.points])));for(const [id,pts] of expected)assert.equal(boardScores[id],pts);
  coverage.push('Both crews finish; English/Arabic finale accepted; +10/+6 finish bonuses; 24 banked letters and exact scores agree across database, players and scoreboard.');
  assert.ok((await rows('select published_at from christmas_albums where is_current'))[0].published_at);
  await album.waitForSelector('.memory-card');assert.equal(await album.locator('.memory-card').count(),Math.min(60,teams.length*15+5),'Already-open album unlocks automatically without refresh/polling');
  while(await album.locator('#loadMore').isVisible())await album.locator('#loadMore').click();
  const memories=(await rows('select count(*)::int n from christmas_album_media'))[0].n;assert.equal(await album.locator('.memory-card').count(),memories);assert.equal(memories,teams.length*15+5);
  coverage.push('Database auto-publishes after both crews finish; the already-open album unlocks by simulated push without refresh/polling. Pagination displays every keepsake, including rejected retries.');
  assert.deepEqual(errors,[]);assert.deepEqual(alerts,[]);assert.ok(await host.evaluate(()=>__pollsDisabled>0));
  const report={status:'passed',scope:'Isolated local PostgreSQL + real Chromium. Simulated table push delivery matching the actual local publication after the additive migration; NOT a live production WebSocket test.',fakePlayers:teams.length+1,crews:teams.length,completedStops:teams.length*12,finishes:teams.length,memories,metrics,coverage,findings,scores:final.map(({name,points})=>({name,points})),pageErrors:errors,unexpectedAlerts:alerts};
  fs.mkdirSync('.cache/full-hunt',{recursive:true});fs.writeFileSync('.cache/full-hunt/results.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
 }finally{closing=true;if(browser)await browser.close();await queue;await db.close();}
})().catch(e=>{console.error(e);process.exit(1)});
