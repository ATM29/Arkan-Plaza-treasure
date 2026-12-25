// Isolated PostgreSQL-compatible DB only. No network or live Supabase writes.
// npm install --prefix .cache @electric-sql/pglite --no-audit --no-fund
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
(async()=>{
 const db=new PGlite();let checks=0;const sql=q=>db.exec(q),rows=async q=>(await db.query(q)).rows;
 const eq=async(q,v,label)=>{assert.deepEqual(await rows(q),v,label);checks++;};
 const no=async(q,label)=>{await assert.rejects(()=>sql(q),undefined,label);checks++;};
 const schema=fs.readFileSync('schema.sql','utf8');
 await sql('create role anon;create role authenticated;');
 for(const t of ['teams','players','score_events','settings','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+t+' \\([\\s\\S]*?\\n\\);'))[0]);
 for(const m of ['dare_chances_and_points','dare_difficulty_choices','host_broadcasts','roster_and_prelude'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
 await sql("insert into teams(id,name) values('a','A'),('b','B'),('c','C');insert into game_meta(team_id) select id from teams;");
 const draft=async(title='Request',points=10,duration='null')=>(await rows(`insert into host_broadcasts(title,instructions,video_url,points,duration_seconds) values('${title}','Act out a safe festive request','https://example.com/host.mov',${points},${duration}) returning id`))[0].id;
 const id=await draft('Emergency',17);
 await no(`select start_host_broadcast('${id}')`,'Cannot broadcast before hunt starts');
 await sql("insert into settings values('hunt_started_at','2026-11-24T12:00:00Z');insert into stops_progress(team_id,stop_number) values('a',1),('a',2),('b',3);update stops_progress set riddle_solved=true where stop_number in (2,3);update stops_progress set host_status='pending',media_url='https://example.com/old.mp4',media_type='video' where stop_number=2;update game_meta set gauntlet_card=4 where team_id='b';insert into christmas_missions(team_id,mission_id,media_url,media_type) values('a',1,'https://example.com/mission.mp4','video');");
 await eq('select count(*)::int as n from score_events',[{n:0}],'Draft does not pause or award points');
 await sql(`select start_host_broadcast('${id}')`);
 await eq('select count(*)::int as n from host_broadcasts b where broadcast_is_open(b)',[{n:1}],'Launch activates global pause');
 const other=await draft('Second',5);
 await no(`select start_host_broadcast('${other}')`,'Only one active broadcast');
 await no(`select start_host_broadcast('${id}')`,'Cannot launch same request twice');
 await no(`update host_broadcasts set points=99 where id='${id}'`,'Points fixed after launch');
 await no(`update host_broadcasts set instructions='Different request' where id='${id}'`,'Instructions fixed after launch');
 for(const [q,label] of [
 ["insert into stops_progress(team_id,stop_number) values('a',4)",'new riddle attempt'],
 ["update stops_progress set riddle_solved=true where team_id='a' and stop_number=1",'riddle answer'],
 ["update stops_progress set attempts=attempts+1 where team_id='a' and stop_number=1",'wrong riddle attempt'],
 ["update stops_progress set host_status='pending',media_url='https://example.com/proof.mp4',media_type='video' where team_id='b' and stop_number=3",'dare submission'],
 ["update game_meta set free_hints_left=0 where team_id='a'",'free hint'],
 ["insert into score_events(team_id,points,description) values('a',-2,'Hint at stop 1')",'paid hint'],
 ["update game_meta set gauntlet_done=true,gauntlet_ms=1000 where team_id='b'",'workshop completion'],
 ["update game_meta set gauntlet_card=1 where team_id='a'",'workshop draw'],
 ["select reserve_santa_double('a',1)",'Double token'],
 ["update game_meta set finished=true where team_id='a'",'finish claim'],
 ["insert into finishes(team_id) values('a')",'finish insertion'],
 ["insert into christmas_missions(team_id,mission_id,media_url,media_type) values('b',1,'https://example.com/m.jpg','image')",'optional mission submission']
 ])await no(q,'Paused: '+label);
 await eq("select riddle_solved,attempts,dare_rejections from stops_progress where team_id='a' and stop_number=1",[{riddle_solved:false,attempts:0,dare_rejections:0}],'Pause preserves progress and chances');
 await sql("update stops_progress set host_status='approved' where team_id='a' and stop_number=2;update christmas_missions set host_status='approved' where team_id='a' and mission_id=1");
 await eq("select sum(points)::int as pts from score_events where team_id='a'",[{pts:8}],'Host normal proof review works while paused');
 const submit=(t,b=id)=>`insert into broadcast_responses(broadcast_id,team_id,media_url,media_type) values('${b}','${t}','https://example.com/response.mov','video')`;
 const reject=t=>`update broadcast_responses set host_status='denied',host_comment='Show every requested item' where broadcast_id='${id}' and team_id='${t}'`;
 const retry=t=>`update broadcast_responses set host_status='pending',media_url='https://example.com/retry.mp4' where broadcast_id='${id}' and team_id='${t}'`;
 const approve=t=>`update broadcast_responses set host_status='approved' where broadcast_id='${id}' and team_id='${t}'`;
 await no(`insert into broadcast_responses(broadcast_id,team_id,host_status,media_url,media_type) values('${id}','a','approved','https://example.com/fake.mp4','video')`,'Cannot self-insert approved response');
 await sql(submit('a'));await sql(submit('b'));
 await no(submit('a'),'One response per crew/request');
 await no(retry('a'),'Cannot overwrite pending proof');
 await no(`update broadcast_responses set host_status='denied',host_comment='' where team_id='a'`,'Rejection needs feedback');
 for(let i=1;i<=2;i++){
  await sql(reject('a'));
  await eq(`select dare_rejections,host_status from broadcast_responses where broadcast_id='${id}' and team_id='a'`,[{dare_rejections:i,host_status:'denied'}],'Exact retry count');
  await sql(retry('a'));
 }
 await sql(approve('a'));
 await eq(`select points from score_events where broadcast_id='${id}' and team_id='a'`,[{points:17}],'Configured bonus awarded once; not doubled');
 await no(approve('a'),'Duplicate approval prevented');
 await no(`insert into score_events(team_id,broadcast_id,points,description) values('a','${id}',17,'Duplicate')`,'Unique award per request/team');
 await sql(`insert into broadcast_responses(broadcast_id,team_id,host_status) values('${id}','c','declined')`);
 await eq(`select count(*)::int as n from score_events where broadcast_id='${id}' and team_id='c'`,[{n:0}],'Decline has zero penalty/reward');
 await sql(`select end_host_broadcast('${id}')`);
 await eq('select count(*)::int as n from host_broadcasts b where broadcast_is_open(b)',[{n:0}],'Manual end resumes everyone');
 await sql("update stops_progress set riddle_solved=true where team_id='a' and stop_number=1");
 // Approval scoring and response transition must roll back together if a points write fails.
 await sql("create function fail_broadcast_score_test() returns trigger language plpgsql as $$begin if NEW.broadcast_id is not null then raise exception 'isolated test failure';end if;return NEW;end$$;create trigger fail_broadcast_score_test before insert on score_events for each row execute function fail_broadcast_score_test();");
 await no(approve('b'),'Failed score insert rolls back approval');
 await eq(`select host_status from broadcast_responses where broadcast_id='${id}' and team_id='b'`,[{host_status:'pending'}],'Pending proof preserved after score failure');
 await sql('drop trigger fail_broadcast_score_test on score_events;drop function fail_broadcast_score_test();');
 await sql(approve('b'));
 await eq(`select count(*)::int as n,sum(points)::int as pts from score_events where broadcast_id='${id}'`,[{n:2,pts:34}],'All successful crews earn full bonus, even reviewed after resume');
 await sql(`select start_host_broadcast('${other}')`);
 const submitOther=t=>submit(t,other);
 await sql(submitOther('a'));
 for(let i=1;i<=3;i++){
  await sql(`update broadcast_responses set host_status='denied',host_comment='Retry' where broadcast_id='${other}' and team_id='a'`);
  if(i<3)await sql(`update broadcast_responses set host_status='pending' where broadcast_id='${other}' and team_id='a'`);
 }
 await eq(`select host_status,dare_rejections from broadcast_responses where broadcast_id='${other}' and team_id='a'`,[{host_status:'failed',dare_rejections:3}],'Third rejection closes request for one crew');
 await no(`update broadcast_responses set host_status='pending',dare_rejections=0 where broadcast_id='${other}' and team_id='a'`,'Cannot reset three chances');
 await sql(submitOther('b'));await sql(`update broadcast_responses set host_status='denied',host_comment='Retry' where broadcast_id='${other}' and team_id='b'`);
 await sql(`select end_host_broadcast('${other}')`);
 await no(`update broadcast_responses set host_status='pending' where broadcast_id='${other}' and team_id='b'`,'No retries after resume');
 await no(submit('c',other),'No new response after resume');
 await eq(`select count(*)::int as n from score_events where broadcast_id='${other}'`,[{n:0}],'Failure does not deduct unrelated points');
 // Simulate the passage of time only inside this isolated fixture, not on the live database.
 const timed=await draft('Timed',11,'60');await sql(`select start_host_broadcast('${timed}')`);
 await sql(`alter table host_broadcasts disable trigger host_broadcast_guard;update host_broadcasts set started_at=clock_timestamp()-interval '120 seconds',deadline_at=clock_timestamp()-interval '60 seconds' where id='${timed}';alter table host_broadcasts enable trigger host_broadcast_guard;`);
 await eq('select count(*)::int as n from host_broadcasts b where broadcast_is_open(b)',[{n:0}],'Deadline automatically releases pause without cron');
 await sql("insert into stops_progress(team_id,stop_number) values('c',18)");
 await no(submit('c',timed),'Deadline enforced server-side for late uploads');
 const final=await draft('Next',9);await sql(`select start_host_broadcast('${final}')`);
 await eq(`select state,ended_at=deadline_at as clipped from host_broadcasts where id='${timed}'`,[{state:'ended',clipped:true}],'Starting next request closes expired row at exact deadline');
 await sql(`select end_host_broadcast('${final}')`);
 await eq("select jsonb_array_length(read_broadcast_state()->'broadcasts') as n",[{n:4}],'State API returns history for offline workshop pause accounting');
 await sql(fs.readFileSync('migrations/20261124_host_broadcasts.sql','utf8'));
 await eq('select count(*)::int as n from host_broadcasts',[{n:4}],'Migration rerun preserves broadcast history');
 await sql('delete from host_broadcasts');
 await eq('select count(*)::int as n from broadcast_responses',[{n:0}],'Whole-game reset can cascade broadcast responses');
 await db.close();console.log(`PASS: ${checks} isolated broadcast lifecycle, pause, retry, deadline, scoring and rollback checks.`);
})().catch(e=>{console.error(e);process.exit(1)});
