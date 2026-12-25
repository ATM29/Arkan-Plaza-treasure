// Isolated PostgreSQL only. Never connects to live Supabase.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
(async()=>{
 const db=new PGlite();let checks=0;
 const sql=q=>db.exec(q),rows=async q=>(await db.query(q)).rows;
 const eq=async(q,expected,note)=>{assert.deepEqual(await rows(q),expected,note);checks++;};
 const no=async(q,note)=>{await assert.rejects(()=>sql(q),undefined,note);checks++;};
 const schema=fs.readFileSync('schema.sql','utf8');await sql('create role anon;create role authenticated;');
 for(const t of ['teams','score_events','settings','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+t+' \\([\\s\\S]*?\\n\\);'))[0]);
 for(const m of ['dare_chances_and_points','dare_difficulty_choices','host_broadcasts'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
 await sql("insert into teams(id,name) values('old','Old'),('unlocked','Unlocked'),('retry','Retry'),('double','Double');insert into game_meta(team_id) select id from teams;insert into settings values('hunt_started_at','2026-11-24T12:00:00Z');");
 const create=(t,n)=>sql(`insert into stops_progress(team_id,stop_number) values('${t}',${n});update stops_progress set riddle_solved=true where team_id='${t}' and stop_number=${n}`);
 const submit=(t,n,l,type)=>sql(`update stops_progress set host_status='pending',dare_level=${l},media_url='https://example.test/proof',media_type='${type}' where team_id='${t}' and stop_number=${n}`);
 const review=(t,n,ok,bonus=0)=>sql(`update stops_progress set host_status='${ok?'approved':'denied'}',host_comment='Checklist checked',creativity_points=${bonus} where team_id='${t}' and stop_number=${n}`);
 await create('old',1);await submit('old',1,3,'video');await review('old',1,false);
 await create('old',3);await submit('old',3,2,'video'); // retired pending proof
 await create('old',2);await submit('old',2,1,'video');await review('old',2,true);
 await create('unlocked',4);
 const before=await rows('select * from score_events order by id');
 const migration=fs.readFileSync('migrations/20261124_twelve_stop_mixed_proofs.sql','utf8');
 await sql(migration);
 await sql(fs.readFileSync('migrations/20261124_christmas_album.sql','utf8'));
 assert.deepEqual(await rows('select * from score_events order by id'),before,'Migration never adjusts earned points');checks++;
 await eq("select stop_number,dare_format_version,dare_level,dare_rejections,host_status from stops_progress where team_id='old' order by stop_number",[
  {stop_number:1,dare_format_version:1,dare_level:3,dare_rejections:1,host_status:'denied'},
  {stop_number:2,dare_format_version:1,dare_level:1,dare_rejections:0,host_status:'approved'},
  {stop_number:3,dare_format_version:1,dare_level:2,dare_rejections:0,host_status:'pending'}],'Previously submitted tasks and counters retain identity');
 await no("update stops_progress set dare_format_version=2 where team_id='old' and stop_number=1",'Cannot replace an old task during retries');
 await no("update stops_progress set host_status='pending',media_type='image' where team_id='old' and stop_number=1",'Older timed performance still needs video');
 await submit('old',1,3,'video');await review('old',1,true);await review('old',3,true);
 await eq("select sum(points)::int as pts from score_events where team_id='old'",[{pts:30}],'Old active and retired submissions remain reviewable with original points');
 await submit('unlocked',4,1,'image');
 await eq("select dare_format_version,dare_choice_locked from stops_progress where team_id='unlocked'",[{dare_format_version:2,dare_choice_locked:true}],'Old unsubmitted row upgrades only when choosing a new task');
 const options=JSON.parse(fs.readFileSync('data/dare-options.json','utf8'));
 for(const [n,ds] of Object.entries(options))for(const d of ds){
  const t='task_'+n+'_'+d.level;
  await sql(`insert into teams(id,name) values('${t}','Task');insert into game_meta(team_id) values('${t}')`);await create(t,+n);
  const bad=d.proof==='image'?'video':'image';
  await no(`update stops_progress set host_status='pending',dare_level=${d.level},media_url='https://example.test/wrong',media_type='${bad}' where team_id='${t}'`,'Server rejects mismatched proof '+t);
  await eq(`select dare_choice_locked,dare_rejections from stops_progress where team_id='${t}'`,[{dare_choice_locked:false,dare_rejections:0}],'Wrong proof consumes no attempt');
  await submit(t,+n,d.level,d.proof);await review(t,+n,true);
  await eq(`select sum(points)::int as pts from score_events where team_id='${t}'`,[{pts:(+n<=12?5:8)+(d.level-1)*5}],'Selected photo/video task awards exactly its original tier points');
 }
 await create('retry',8);
 for(let i=0;i<3;i++){
  await submit('retry',8,3,'image');await review('retry',8,false);
  if(i===0){
   await no("update stops_progress set dare_level=1 where team_id='retry'",'Difficulty stays locked on photo retries');
   await no("update stops_progress set dare_format_version=1 where team_id='retry'",'Format stays locked on photo retries');
  }
 }
 await eq("select host_status,dare_rejections from stops_progress where team_id='retry'",[{host_status:'failed',dare_rejections:3}],'Photo dare still gets original plus two retries');
 await eq("select count(*)::int as n from score_events where team_id='retry'",[{n:0}],'Final failure awards zero, not a deduction');
 await sql("select reserve_santa_double('double',13)");await create('double',13);await submit('double',13,3,'image');await review('double',13,true,0);
 await eq("select sum(points)::int as pts from score_events where team_id='double'",[{pts:36}],'Photo Double uses approved base points once');
 const snapshot=await rows('select * from score_events order by id');await sql(migration);
 assert.deepEqual(await rows('select * from score_events order by id'),snapshot,'Repeat migration is non-destructive');checks++;
 await eq("select dare_format_version from stops_progress where team_id='double'",[{dare_format_version:2}],'Repeat keeps new task version');
 await eq("select count(*)::int n from christmas_album_media where media_url='https://example.test/proof'",[{n:42}],'Album captures all 42 submitted tasks without changing tier points');
 await db.close();console.log(`PASS: ${checks} isolated mixed-photo/video, archive, migration, scoring and retry checks.`);
})().catch(e=>{console.error(e);process.exit(1)});
