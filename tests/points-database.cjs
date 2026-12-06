// Isolated PostgreSQL-compatible test database only. Never connects to Supabase.
// npm install --prefix .cache @electric-sql/pglite --no-audit --no-fund
// node tests/points-database.cjs
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
 const db=new PGlite();let checks=0;
 const sql=q=>db.exec(q),one=async q=>(await db.query(q)).rows[0];
 const check=async(q,expected,msg)=>{const r=await one(q);assert.deepEqual(r,expected,msg);checks++;};
 const rejects=async(q,msg)=>{await assert.rejects(()=>sql(q),undefined,msg);checks++;};
 const schema=fs.readFileSync('schema.sql','utf8'),migration=fs.readFileSync('migrations/20261124_dare_chances_and_points.sql','utf8');
 await sql('create role anon;create role authenticated;');
 for(const table of ['teams','score_events','settings','stops_progress','game_meta','finishes']){
  const re=new RegExp('create table if not exists public\\.'+table+' \\([\\s\\S]*?\\n\\);');
  await sql(schema.match(re)[0]);
 }
 await sql(`insert into teams(id,name) values('a','A'),('b','B'),('c','C');
 insert into game_meta(team_id) values('a'),('b'),('c');
 insert into settings values('hunt_started_at','2026-11-24T12:00:00Z');
 insert into stops_progress(team_id,stop_number,riddle_solved,host_status,media_url,media_type) values
 ('a',1,true,'approved','old-approved.mov','video'),('a',2,true,'denied','old-denied.jpg','image'),('a',3,true,'pending','old-pending.jpg','image');
 insert into score_events(team_id,stop_number,points,description) values('a',1,5,'Legacy dare approval');`);
 await sql(migration);
 await check("select dare_rejections,host_status,media_url from stops_progress where team_id='a' and stop_number=2",{dare_rejections:1,host_status:'denied',media_url:'old-denied.jpg'},'Legacy denial keeps known rejection');
 await check("select count(*)::int as n,sum(points)::int as pts from score_events",{n:1,pts:5},'Migration preserves scores');
 await sql(migration); // additive migration is repeatable
 await check("select count(*)::int as n from stops_progress",{n:3},'Migration does not reset progress');
 const stop=async(t,n)=>sql(`insert into stops_progress(team_id,stop_number) values('${t}',${n});update stops_progress set riddle_solved=true where team_id='${t}' and stop_number=${n};`);
 const submit=(t,n,url='proof.mov')=>`update stops_progress set host_status='pending',media_url='${url}',media_type='video' where team_id='${t}' and stop_number=${n};`;
 const review=(t,n,ok,extra='')=>`update stops_progress set host_status='${ok?'approved':'denied'}',host_comment='${ok?'Nice work':'Please try the full task'}'${extra} where team_id='${t}' and stop_number=${n};`;
 await stop('b',1);
 for(let i=0;i<3;i++){
  await sql(submit('b',1));
  await check("select dare_rejections from stops_progress where team_id='b' and stop_number=1",{dare_rejections:i},'Submitting does not consume rejection');
  await rejects(submit('b',1),'Pending proof cannot be overwritten');
  await rejects("update stops_progress set host_status='denied',host_comment='' where team_id='b' and stop_number=1",'Feedback required');
  await sql(review('b',1,false));
  await check("select dare_rejections,host_status,dare_done from stops_progress where team_id='b' and stop_number=1",{dare_rejections:i+1,host_status:i===2?'failed':'denied',dare_done:false},'Exactly two retries after first rejection');
 }
 await rejects(submit('b',1),'Fourth submission blocked in database');
 await rejects(review('b',1,true),'Failed dare cannot be approved later');
 await rejects("update stops_progress set dare_rejections=0,host_status=null where team_id='b' and stop_number=1",'Cannot clear failed counter');
 await check("select count(*)::int as n from score_events where team_id='b'",{n:0},'Three rejections earn no points and no negative penalty');
 await stop('b',2);await sql(submit('b',2));await sql(review('b',2,true,',creativity_points=3'));
 await check("select sum(points)::int as pts from score_events where team_id='b'",{pts:8},'Failed dare does not block another dare');
 await sql(review('b',2,true)); // identical approved state is an idempotent no-op
 await check("select count(*)::int as n from score_events where team_id='b'",{n:2},'Base approval and Nice List awarded once');
 await rejects("insert into score_events(team_id,stop_number,points,description) values('b',2,5,'Stop 2 dare approved')",'Old cached client cannot duplicate automatic base dare points');
 // Double must be committed before solving the riddle/revealing the dare.
 await rejects("select reserve_santa_double('b',2)",'Cannot double an already revealed dare');
 await sql("select reserve_santa_double('b',14)");
 await rejects("select reserve_santa_double('b',15)",'Only one double per team');
 await rejects("update game_meta set double_stop=15 where team_id='b'",'No token moving via stale client');
 await stop('b',14);await sql(submit('b',14));await sql(review('b',14,false));
 await sql(submit('b',14));await sql(review('b',14,true,',creativity_points=3'));
 await check("select sum(points)::int as pts from score_events where team_id='b' and stop_number=14",{pts:19},'Act II double survives retry: 8 base + 8 double + 3 creativity (not doubled)');
 await stop('b',15);await sql(submit('b',15));
 await rejects(review('b',15,true,',creativity_points=1'),'Non-designated dares cannot earn Nice List');
 await sql(review('b',15,true));
 await check("select sum(points)::int as pts from score_events where team_id='b' and stop_number=15",{pts:8},'Other dares not doubled');
 await sql("select reserve_santa_double('c',4)");await stop('c',4);
 for(let i=0;i<3;i++){await sql(submit('c',4));await sql(review('c',4,false));}
 await check("select count(*)::int as n from score_events where team_id='c'",{n:0},'Failed doubled dare earns zero');
 await rejects("update game_meta set double_stop=null where team_id='c'",'No refund on failure');
 // Atomicity: force a scoring insert failure, approval must roll back as well.
 await stop('c',5);await sql(submit('c',5));
 await sql("create function reject_test_score() returns trigger language plpgsql as $$ begin raise exception 'test score failure'; end $$;create trigger reject_test_score before insert on score_events for each row execute function reject_test_score();");
 await rejects(review('c',5,true),'Scoring failure rolls back review');
 await check("select host_status,dare_done from stops_progress where team_id='c' and stop_number=5",{host_status:'pending',dare_done:false},'No approved dare without its points');
 await sql('drop trigger reject_test_score on score_events;drop function reject_test_score();');
 await sql(review('c',5,true));
 await check("select sum(points)::int as pts from score_events where team_id='c'",{pts:5},'Retry review after database error scores once');
 // Same mission set, one original attempt plus two retries, +3 only after acceptance.
 const mission=(id)=>`insert into christmas_missions(team_id,mission_id,media_url,media_type) values('b',${id},'mission.mov','video');`;
 await sql(mission(1));
 await check("select count(*)::int as n from score_events where description like 'Secret Christmas%'",{n:0},'Pending mission no points');
 await sql("update christmas_missions set host_status='approved' where team_id='b' and mission_id=1");
 await rejects("update christmas_missions set host_status='approved' where team_id='b' and mission_id=1",'Cannot approve mission twice');
 await rejects(mission(1),'One reward per mission per team');
 await check("select sum(points)::int as pts from score_events where description like 'Secret Christmas%'",{pts:3},'Mission approval adds exactly three');
 await sql(mission(2));
 for(let i=0;i<3;i++){
  await rejects("update christmas_missions set host_status='pending' where team_id='b' and mission_id=2",'Cannot replace pending mission');
  await sql("update christmas_missions set host_status='denied',host_comment='Retry' where team_id='b' and mission_id=2");
  if(i<2)await sql("update christmas_missions set host_status='pending',media_url='retry.mov' where team_id='b' and mission_id=2");
 }
 await check("select host_status,dare_rejections from christmas_missions where team_id='b' and mission_id=2",{host_status:'failed',dare_rejections:3},'Mission closes after three rejected proofs');
 await rejects("update christmas_missions set host_status='pending' where team_id='b' and mission_id=2",'Closed mission cannot resubmit');
 await sql(mission(3));await sql("update christmas_missions set host_status='approved' where team_id='b' and mission_id=3");
 await check("select sum(points)::int as pts from score_events where description like 'Secret Christmas%'",{pts:6},'One failed mission does not affect other missions');
 await sql("insert into finishes(team_id) values('c')");
 await rejects("insert into christmas_missions(team_id,mission_id,media_url,media_type) values('c',1,'late.jpg','image')",'No new missions after finale');
 await rejects("insert into christmas_missions(team_id,mission_id,media_url,media_type,host_status) values('a',1,'fake.jpg','image','approved')",'Cannot submit pre-approved mission');
 await sql("delete from game_meta where team_id='b'");
 await check("select count(*)::int as n from christmas_missions where team_id='b'",{n:0},'Existing full-reset flow clears missions');
 await db.close();console.log(`PASS: ${checks} isolated PostgreSQL migration, retry, double, atomic scoring and mission checks. No live data changed.`);
})().catch(e=>{console.error(e);process.exit(1)});
