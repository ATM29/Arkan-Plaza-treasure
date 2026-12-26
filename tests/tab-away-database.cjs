// Isolated local PostgreSQL. No live backend or participant writes.
const fs=require('node:fs'),assert=require('node:assert/strict'),{randomUUID:uuid}=require('node:crypto');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
(async()=>{const db=new PGlite();let checks=0;
 const sql=q=>db.exec(q),rows=async(q,p=[])=>(await db.query(q,p)).rows;
 const eq=(a,b)=>{assert.deepEqual(a,b);checks++;};
 try{
 await sql('create role anon;create role authenticated;grant usage on schema public to anon,authenticated;');
 const schema=fs.readFileSync('schema.sql','utf8');
 for(const table of ['teams','players','settings','score_events','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+table+' \\([\\s\\S]*?\\n\\);'))[0]);
 for(const m of ['dare_chances_and_points','dare_difficulty_choices','host_broadcasts'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
 await sql("alter table teams add active boolean not null default true;insert into teams(id,name) values('a','A'),('b','B');insert into teams(id,name,active) values('old','Archived',false);insert into game_meta(team_id) select id from teams;insert into settings values('hunt_started_at',(clock_timestamp()-interval '1 day')::text);insert into score_events(team_id,points,description) values('a',17,'Existing bonus')");
 await sql(fs.readFileSync('migrations/20261124_broadcast_video_timer.sql','utf8'));
 const m=fs.readFileSync('migrations/20261124_tab_away_penalties.sql','utf8');await sql(m);await sql(m);
 eq((await rows('select sum(points)::int n from score_events'))[0].n,17);
 const hunt=(await rows("select value from settings where key='hunt_started_at'"))[0].value;
 const context=async()=>({act_two:(await rows("select value from settings where key='hunt_act_two'"))[0]?.value||'',broadcasts:(await rows("select id,state from host_broadcasts where state<>'draft' order by id::text")).map(r=>[r.id,r.state])});
 const make=async(extra={})=>{const end=Date.now()-1000;return {id:uuid(),device:uuid(),team:'a',hunt,start:end-5000,end,context:await context(),player:null,...extra};};
 const report=async e=>(await rows('select report_tab_away($1,$2,$3,$4,$5,$6,$7,$8) result',[e.id,e.device,e.team,e.hunt,new Date(e.start).toISOString(),new Date(e.end).toISOString(),e.context,e.player]))[0].result;
 const totals=async()=>Number((await rows('select coalesce(sum(points),0) n from score_events'))[0].n);
 for(const [ms,points] of [[0,0],[2999,0],[3000,0],[3999,0],[4000,-5],[5000,-10],[10999,-35]]){
  const e=await make();e.start=e.end-ms;eq((await report(e)).points,points);
 }
 const e=await make(),before=await totals();eq((await report(e)).points,-10);eq((await report({...e,start:e.start-60000})).points,-10);eq(await totals(),before-10);
 await assert.rejects(()=>report({...e,team:'b'}),/identity/);checks++;
 // Same phone / overlapping duplicate tabs never multiply the deduction.
 eq((await report({...e,id:uuid()})).reason,'overlapping_tab');
 const end=e.start;eq((await report({...e,id:uuid(),start:end-5000,end})).points,-10);
 // Different teammate devices lose points independently, even at identical times.
 const total=await totals();eq((await report(await make())).points,-10);eq((await report(await make())).points,-10);eq(await totals(),total-20);
 eq((await report(await make({team:'b'}))).points,-10);
 const player=(await rows("insert into players(name,team_id) values('Elf','a') returning id"))[0].id;
 const named=await make({player});await report(named);eq((await rows('select player_id from tab_away_events where id=$1',[named.id]))[0].player_id,player);eq((await rows('select description from score_events where id=(select score_event_id from tab_away_events where id=$1)',[named.id]))[0].description,'Tab away: 2 seconds after 3-second grace');
 eq((await report(await make({team:'old'}))).reason,'inactive_crew');
 eq((await report(await make({hunt:'old hunt'}))).reason,'hunt_changed');
 await sql("update settings set value='false' where key='tab_away_penalty_enabled'");eq((await report(await make())).reason,'disabled');await sql(m);eq((await rows("select value from settings where key='tab_away_penalty_enabled'"))[0].value,'false');
 await sql("update settings set value='true' where key='tab_away_penalty_enabled';update game_meta set finished=true where team_id='a'");eq((await report(await make())).reason,'finished');await sql("update game_meta set finished=false where team_id='a'");
 await sql("insert into settings values('hunt_opening_story','{\"state\":\"narrating\"}')");eq((await report(await make())).reason,'story');await sql("delete from settings where key='hunt_opening_story'");
 const b=(await rows("insert into host_broadcasts(title,instructions,video_url,points,duration_seconds) values('Task','Pose','https://media.test/b.webm',17,60) returning id"))[0].id;
 const preBroadcast=await make();await sql(`select start_host_broadcast('${b}')`);eq((await report(await make())).reason,'paused');await sql(`select end_host_broadcast('${b}')`);eq((await report(preBroadcast)).reason,'phase_changed');
 // Any phase change waives the whole uncertain interval, including offline returns.
 const preBreak=await make();await sql("insert into settings values('hunt_act_two','{\"state\":\"break\"}')");eq((await report(preBreak)).reason,'phase_changed');
 // Build six completed slots without the existing gameplay guards: fixture only.
 await sql("alter table stops_progress disable trigger user;insert into stops_progress(team_id,stop_number,riddle_solved,dare_done) select 'a',unnest(array[1,2,4,5,8,9]),true,true;alter table stops_progress enable trigger user");
 eq((await report(await make())).reason,'break');
 await sql("update settings set value='{\"state\":\"active\"}' where key='hunt_act_two'");eq((await report(await make())).points,-10);
 await assert.rejects(async()=>report(await make({start:Date.now(),end:Date.now()-1000})),/Invalid/);checks++;
 // Future endpoints are clamped to the server, not allowed to bill future time.
 const future=await make();future.start=Date.now()-5100;future.end=Date.now()+600000;eq((await report(future)).points,-10);
 // Force score failure: neither the audit event nor a partial penalty can commit.
 const atomic=await make();await sql("create function fail_tab_score() returns trigger language plpgsql as $$ begin if NEW.description like 'Tab away:%' then raise exception 'test failure'; end if;return NEW;end $$;create trigger fail_tab_score before insert on score_events for each row execute function fail_tab_score()");
 await assert.rejects(()=>report(atomic),/test failure/);checks++;eq((await rows('select count(*)::int n from tab_away_events where id=$1',[atomic.id]))[0].n,0);
 await sql('drop trigger fail_tab_score on score_events;drop function fail_tab_score()');eq((await report(atomic)).points,-10);
 const saved=await rows('select * from tab_away_events order by id');await sql(m);eq(await rows('select * from tab_away_events order by id'),saved);
 await sql('set role anon');await assert.rejects(()=>sql("delete from tab_away_events"),/permission denied/);checks++;await sql('reset role');
 // A fresh start prevents old offline events from touching the next game's scores.
 await sql("update settings set value=(clock_timestamp()-interval '30 minutes')::text where key='hunt_started_at'");eq((await report(await make())).reason,'hunt_changed');
 assert.ok(schema.endsWith(m));checks++;
 console.log(`PASS ${checks} tab-away SQL checks: 3-second grace, full seconds, separate teammates, atomic once-only deductions, overlap guard, permissions, disabled/start/finish/pause/break/reset safety and preserved history.`);
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exit(1)});
