// Isolated PostgreSQL tests. Requires: npm install --prefix .cache @electric-sql/pglite
// No live database, network, players or media writes.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
(async()=>{
 const db=new PGlite();let checks=0;const sql=s=>db.exec(s);
 const eq=async(q,value,label)=>{assert.deepEqual((await db.query(q)).rows,value,label);checks++;};
 const no=async(q,label)=>{await assert.rejects(()=>sql(q),undefined,label);checks++;};
 const schema=fs.readFileSync('schema.sql','utf8');
 await sql('create role anon; create role authenticated;');
 for(const t of ['teams','score_events','settings','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+t+' \\([\\s\\S]*?\\n\\);'))[0]);
 await sql(fs.readFileSync('migrations/20261124_dare_chances_and_points.sql','utf8'));
 await sql("insert into teams(id,name) values('legacy','Legacy'),('one','One'),('two','Two'),('three','Three'),('fail','Fail'),('double','Double');insert into game_meta(team_id) select id from teams;insert into settings values('hunt_started_at','2026-11-24T12:00:00Z');");
 const create=(t,n)=>sql(`insert into stops_progress(team_id,stop_number) values('${t}',${n});update stops_progress set riddle_solved=true where team_id='${t}' and stop_number=${n}`);
 const submit=(t,n,l=1,media='video')=>sql(`update stops_progress set host_status='pending',dare_level=${l},media_url='proof-${l}.mov',media_type='${media}' where team_id='${t}' and stop_number=${n}`);
 const review=(t,n,ok,bonus=0)=>sql(`update stops_progress set host_status='${ok?'approved':'denied'}',host_comment='${ok?'All requirements shown':'Please include every requirement'}',creativity_points=${bonus} where team_id='${t}' and stop_number=${n}`);
 // Realistic older proofs: photo allowed, denied/approved counters and scores retained.
 for(const n of [1,2,3]){
  await create('legacy',n);
  await sql(`update stops_progress set host_status='pending',media_url='old-${n}.jpg',media_type='image' where team_id='legacy' and stop_number=${n}`);
 }
 await review('legacy',2,false);await review('legacy',3,true);
 const upgrade=fs.readFileSync('migrations/20261124_dare_difficulty_choices.sql','utf8');
 await sql(upgrade);
 await eq("select stop_number,dare_level,dare_choice_locked,dare_legacy,dare_rejections from stops_progress where team_id='legacy' order by stop_number",[
 {stop_number:1,dare_level:1,dare_choice_locked:true,dare_legacy:true,dare_rejections:0},
 {stop_number:2,dare_level:1,dare_choice_locked:true,dare_legacy:true,dare_rejections:1},
 {stop_number:3,dare_level:1,dare_choice_locked:true,dare_legacy:true,dare_rejections:0}], 'Legacy media tasks and retries preserved');
 await eq("select sum(points)::int as pts from score_events where team_id='legacy'",[{pts:5}],'No retroactive difficulty awards');
 await review('legacy',1,true);await submit('legacy',2,1,'image');await review('legacy',2,true);
 await eq("select sum(points)::int as pts from score_events where team_id='legacy'",[{pts:15}],'Legacy original photo dares still score five each');
 // All six point values, not trusted client-supplied amounts.
 for(const [team,level] of [['one',1],['two',2],['three',3]]){
  for(const n of [1,13]){
   await create(team,n);await submit(team,n,level);
   await eq(`select dare_level,dare_choice_locked,dare_legacy from stops_progress where team_id='${team}' and stop_number=${n}`,[{dare_level:level,dare_choice_locked:true,dare_legacy:false}],'First submitted proof locks difficulty');
   await review(team,n,true);
   await eq(`select sum(points)::int as pts from score_events where team_id='${team}' and stop_number=${n}`,[{pts:(n<=12?5:8)+(level-1)*5}],'Correct selected-tier points');
  }
 }
 await create('one',4);
 await no("update stops_progress set host_status='pending',dare_level=3,media_url='photo.jpg',media_type='image' where team_id='one' and stop_number=4",'New acting challenges need video');
 await eq("select dare_choice_locked,dare_rejections from stops_progress where team_id='one' and stop_number=4",[{dare_choice_locked:false,dare_rejections:0}],'Failed submission does not lock difficulty or use a retry');
 await no("update stops_progress set dare_level=4 where team_id='one' and stop_number=4",'Difficulty constrained to 1..3');
 await sql("update stops_progress set dare_level=2 where team_id='one' and stop_number=4;update stops_progress set dare_level=3 where team_id='one' and stop_number=4");
 await submit('one',4,3);await review('one',4,false);
 await no("update stops_progress set dare_level=1 where team_id='one' and stop_number=4",'Cannot switch to easier task for a retry');
 await no("update stops_progress set dare_choice_locked=false,dare_level=2 where team_id='one' and stop_number=4",'Cannot reset lock and switch difficulty');
 await no("update stops_progress set dare_legacy=true where team_id='one' and stop_number=4",'Cannot bypass new checklist using legacy flag');
 await submit('one',4,3);await review('one',4,true);
 await eq("select sum(points)::int as pts from score_events where team_id='one' and stop_number=4",[{pts:15}],'Successful retry keeps selected hard reward');
 await no("update stops_progress set host_status='pending',dare_level=1 where team_id='one' and stop_number=4",'Cannot stack another tier after approval');
 await create('fail',8);
 for(let i=0;i<3;i++){await submit('fail',8,3);await review('fail',8,false);}
 await eq("select host_status,dare_rejections,dare_level,dare_done from stops_progress where team_id='fail' and stop_number=8",[{host_status:'failed',dare_rejections:3,dare_level:3,dare_done:false}],'Hard dare still closes at three rejections');
 await eq("select count(*)::int as n from score_events where team_id='fail'",[{n:0}],'Failed high tier earns zero, no deduction of unrelated points');
 await no("update stops_progress set host_status='pending',dare_level=1 where team_id='fail' and stop_number=8",'No difficulty reset after exhausting attempts');
 await create('fail',9);await submit('fail',9,2);await review('fail',9,true);
 await eq("select sum(points)::int as pts from score_events where team_id='fail'",[{pts:10}],'Other venues remain playable');
 await sql("select reserve_santa_double('double',14)");await create('double',14);await submit('double',14,3);await review('double',14,true,3);
 await eq("select sum(points)::int as pts from score_events where team_id='double'",[{pts:39}],'Hard Act II: 18 base +18 Double +3 Nice List, not 42');
 // Re-running migration must not convert new locked choices into legacy tasks.
 await sql(upgrade);
 await eq("select dare_level,dare_legacy from stops_progress where team_id='three' and stop_number=13",[{dare_level:3,dare_legacy:false}],'Repeated migration preserves new task identity');
 await eq("select sum(points)::int as pts from score_events where team_id='double'",[{pts:39}],'Repeated migration adds no points');
 await db.close();console.log(`PASS: ${checks} isolated PostgreSQL difficulty, scoring, retry-lock and legacy compatibility checks.`);
})().catch(e=>{console.error(e);process.exit(1)});
