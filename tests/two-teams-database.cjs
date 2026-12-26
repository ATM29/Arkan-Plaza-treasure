// Isolated database migration/compatibility checks. Never connects to Supabase.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
(async()=>{
 const db=new PGlite();let checks=0;
 const sql=q=>db.exec(q),rows=async q=>(await db.query(q)).rows;
 const eq=async(q,expected)=>{assert.deepEqual(await rows(q),expected);checks++;};
 const no=async q=>{await assert.rejects(()=>sql(q),/archived|six Act I/);checks++;};
 try{
  await sql('create role anon;create role authenticated;');
  const schema=fs.readFileSync('schema.sql','utf8');
  for(const table of ['teams','players','settings','score_events','stops_progress','game_meta','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+table+' \\([\\s\\S]*?\\n\\);'))[0]);
  for(const m of ['dare_chances_and_points','dare_difficulty_choices','host_broadcasts','twelve_stop_mixed_proofs','christmas_album','roster_and_prelude','act_two_intermission'])await sql(fs.readFileSync('migrations/20261124_'+m+'.sql','utf8'));
  await sql("insert into teams(id,name) values('sapphire_scarabs','Snowflake Sleighs'),('crimson_cobras','Crimson Reindeer'),('emerald_ibises','Emerald Elves'),('golden_jackals','Golden Gingerbread'),('violet_vultures','Sugarplum Stars');insert into game_meta(team_id) select id from teams;insert into settings values('hunt_started_at','2026-12-25T13:00:00Z'),('roster_locked','false');insert into players(name,team_id) values('Archived explorer','emerald_ibises');");
  for(const n of [1,2,4,5,8,9])await sql(`insert into stops_progress(team_id,stop_number) values('emerald_ibises',${n});update stops_progress set riddle_solved=true where team_id='emerald_ibises' and stop_number=${n};update stops_progress set host_status='pending',media_type='image',media_url='https://example.test/old-${n}.png',dare_level=1 where team_id='emerald_ibises' and stop_number=${n};update stops_progress set host_status='approved' where team_id='emerald_ibises' and stop_number=${n};`);
  const before=await rows('select * from players order by id'),scores=await rows('select * from score_events order by id'),proofs=await rows('select * from stops_progress order by stop_number'),media=await rows('select * from christmas_album_media order by id');
  const migration=fs.readFileSync('migrations/20261124_two_christmas_teams.sql','utf8');await sql(migration);await sql(migration);checks++;
  await eq('select count(*)::int n from teams',[{n:5}]);await eq('select id from teams where active order by id',[{id:'crimson_cobras'},{id:'sapphire_scarabs'}]);
  for(const [query,expected] of [['select * from players order by id',before],['select * from score_events order by id',scores],['select * from stops_progress order by stop_number',proofs],['select * from christmas_album_media order by id',media]])await eq(query,expected);
  await eq("select value from settings where key='hunt_started_at'",[{value:'2026-12-25T13:00:00Z'}]);
  // A ready archived crew must not enable the shared Act II launch.
  await no('select begin_act_two()');
  await no("select * from join_christmas_team('emerald_ibises','New explorer')");
  await no("insert into score_events(team_id,points) values('emerald_ibises',99)");
  await no("update game_meta set free_hints_left=2 where team_id='emerald_ibises'");
  await no("insert into players(name,team_id) values('Stale phone','golden_jackals')");
  // Host can move an archived roster entry to a current crew without recreating it.
  await sql("update players set team_id='sapphire_scarabs' where name='Archived explorer'");
  await eq('select id,name,team_id from players',[{id:before[0].id,name:'Archived explorer',team_id:'sapphire_scarabs'}]);
  await sql("update settings set value=jsonb_set(value::jsonb,'{state}','\"active\"')::text where key='hunt_act_two';insert into finishes(team_id) values('sapphire_scarabs')");
  await eq('select published_at is null wrapped from christmas_albums where is_current',[{wrapped:true}]);
  await sql("insert into finishes(team_id) values('crimson_cobras')");
  await eq('select published_at is not null published from christmas_albums where is_current',[{published:true}]);
  await eq('select count(*)::int n from finishes',[{n:2}]);await eq('select count(*)::int n from teams where not active',[{n:3}]);
  // Re-running cannot unpublish, duplicate media or reactivate retired crews.
  const published=await rows('select published_at from christmas_albums where is_current');await sql(migration);
  await eq('select published_at from christmas_albums where is_current',published);await eq('select * from christmas_album_media order by id',media);
  await sql("update teams set color='#2b6cb0',mascot='❄️ Snowflake',god='The North Star' where id='sapphire_scarabs'");
  const keptPlayers=await rows('select * from players order by id'),keptFinishes=await rows('select * from finishes order by finish_order');
  const rename=fs.readFileSync('migrations/20261124_sugarplum_stars.sql','utf8');await sql(rename);await sql(rename);
  await eq("select id,name,color,mascot,god,active from teams where active order by id",[{id:'crimson_cobras',name:'Sugarplum Stars',color:'#7d3c98',mascot:'⭐ Star',god:'The Sugarplum Fairy',active:true},{id:'sapphire_scarabs',name:'Snowflake Sleighs',color:'#2b6cb0',mascot:'❄️ Snowflake',god:'The North Star',active:true}]);
  await eq('select * from players order by id',keptPlayers);await eq('select * from finishes order by finish_order',keptFinishes);await eq('select * from score_events order by id',scores);await eq('select * from christmas_album_media order by id',media);
  assert.ok(schema.includes(rename));checks++;
  assert.ok(schema.includes(migration));checks++;
  console.log(`PASS ${checks} two-team DB checks: exactly two active crews, idempotency, preserved rows/proofs/scores/media/start, stale-phone guards, roster moves, active-only Act II readiness, album publication after two finishes, Sugarplum rename preserves stable ID and saved history.`);
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exit(1)});
