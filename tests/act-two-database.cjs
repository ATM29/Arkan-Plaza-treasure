// Actual local PostgreSQL-compatible guards/RPCs only. No live writes.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
(async()=>{
 const db=new PGlite();let n=0;
 const sql=q=>db.exec(q),row=async q=>(await db.query(q)).rows[0];
 const no=async(q,re)=>{await assert.rejects(()=>sql(q),re);n++;};
 try{
  await sql('create role anon;create role authenticated;');
  const schema=fs.readFileSync('schema.sql','utf8');
  for(const table of ['teams','players','settings','score_events','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+table+' \\([\\s\\S]*?\\n\\);'))[0]);
  for(const m of ['dare_chances_and_points','dare_difficulty_choices','host_broadcasts','twelve_stop_mixed_proofs','roster_and_prelude'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
  await sql("insert into teams(id,name) values('a','A'),('b','B');insert into game_meta(team_id) select id from teams;update game_meta set gauntlet_card=1 where team_id='b';insert into settings values('hunt_started_at','2026-12-25T12:00:00Z')");
  const migration=fs.readFileSync('migrations/20261124_act_two_intermission.sql','utf8');await sql(migration);await sql(migration);n++;
  assert.equal((await row('select act_two_state() phase')).phase,null);n++;
  await no('select begin_act_two()',/original flow/);
  // Existing running hunts remain unaffected until an intentional reset/new start.
  await sql("update game_meta set gauntlet_card=1 where team_id='b'");n++;
  await sql("update settings set value='' where key='hunt_started_at'");await no('select begin_act_two()',/Start the hunt/);
  await sql("update settings set value='2026-12-25T13:00:00Z' where key='hunt_started_at'");
  const held=(await row('select act_two_state() phase')).phase;assert.equal(held.state,'break');n++;
  await no('select begin_act_two()',/six Act I/);
  await no("insert into stops_progress(team_id,stop_number) values('a',13)",/Act I break/);
  await no("update game_meta set gauntlet_card=2 where team_id='a'",/Act I break/);
  await no("update game_meta set finished=true where team_id='a'",/Act I break/);
  await no("insert into finishes(team_id) values('a')",/Act I break/);
  // Normal Act I play, late joins and host review all remain available.
  for(const stop of [1,2,4,5,8,9]){
   await sql(`insert into stops_progress(team_id,stop_number) values('a',${stop});update stops_progress set riddle_solved=true where team_id='a' and stop_number=${stop};update stops_progress set host_status='pending',media_type='image',media_url='https://test.invalid/proof.png',dare_level=1 where team_id='a' and stop_number=${stop};update stops_progress set host_status='approved' where team_id='a' and stop_number=${stop}`);
  }n++;
  const points=(await row('select sum(points)::int points from score_events')).points;
  await sql("insert into players(name,team_id) values('Late teammate','a');update game_meta set free_hints_left=0 where team_id='a'");n++;
  const begin=(await row('select begin_act_two() phase')).phase;assert.equal(begin.id,held.id);assert.equal(begin.state,'cinematic');n+=2;
  assert.equal((await row('select begin_act_two() phase')).phase.started_at,begin.started_at);n++;
  await no(`select complete_act_two('${begin.id}')`,/20 seconds/);
  await no('select complete_act_two(null)',/reset or replaced/);
  await no("update game_meta set gauntlet_card=2 where team_id='a'",/Act I break/);
  await sql("update settings set value=jsonb_set(value::jsonb,'{started_at}',to_jsonb((clock_timestamp()-interval '21 seconds')::text))::text where key='hunt_act_two'");
  assert.equal((await row(`select complete_act_two('${begin.id}') phase`)).phase.state,'active');n++;
  assert.equal((await row(`select complete_act_two('${begin.id}') phase`)).phase.state,'active');n++;
  await sql("update game_meta set gauntlet_card=2 where team_id='a';insert into stops_progress(team_id,stop_number) values('a',13)");n++;
  assert.equal((await row('select sum(points)::int points from score_events')).points,points);n++;
  // Restarting just the clock cannot re-lock a running second act.
  await sql("update settings set value='2026-12-25T14:00:00Z' where key='hunt_started_at'");assert.equal((await row('select act_two_state() phase')).phase.state,'active');n++;
  await sql("update settings set value='' where key='hunt_started_at'");assert.equal((await row('select act_two_state() phase')).phase,null);n++;
  await sql("update settings set value='2026-12-25T15:00:00Z' where key='hunt_started_at'");assert.notEqual((await row('select act_two_state() phase')).phase.id,begin.id);n++;
  await no(`select complete_act_two('${begin.id}')`,/reset or replaced/);
  // An untouched Act I hunt can adopt the new break without resetting anything.
  await sql("delete from settings where key='hunt_act_two';update game_meta set gauntlet_card=null;delete from stops_progress where stop_number=13");
  const preserved=(await row("select value from settings where key='hunt_started_at'")).value;
  await sql(migration);assert.equal((await row('select act_two_state() phase')).phase.state,'break');n++;
  assert.equal((await row("select value from settings where key='hunt_started_at'")).value,preserved);n++;
  assert.equal((await row('select sum(points)::int points from score_events')).points,points);n++;
  assert.ok(schema.includes(migration));n++;
  console.log(`PASS ${n} Act II DB checks: safe migration/replay, fresh-hunt hold, complete Act I readiness, server gates, idempotent cinematic lifecycle, minimum duration, stale/reset protection, retained points and late joins.`);
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exit(1)});
