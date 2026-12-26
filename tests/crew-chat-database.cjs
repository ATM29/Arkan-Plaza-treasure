// Isolated PostgreSQL: never calls production. npm install --prefix .cache @electric-sql/pglite
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const {PGlite}=require('../.cache/node_modules/@electric-sql/pglite');
(async()=>{
 const db=new PGlite();let checks=0;const rows=async(q,p=[])=>(await db.query(q,p)).rows,sql=q=>db.exec(q);
 const eq=(a,b,n)=>{assert.deepEqual(a,b,n);checks++;},ok=(a,n)=>{assert.ok(a,n);checks++;};
 const no=async(q,p=[])=>{await assert.rejects(()=>rows(q,p));checks++;};
 const rpc=async(name,args)=>(await rows(`select ${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) result`,args))[0].result;
 const secret=()=>crypto.randomBytes(32).toString('hex'),id=()=>crypto.randomUUID();
 const a=secret(),b=secret(),host=secret(),guest=secret(),player=id();
 try{
  await sql('create role anon;create role authenticated;grant usage on schema public to anon,authenticated;');
  const schema=fs.readFileSync('schema.sql','utf8');
  for(const t of ['teams','players','settings','score_events','stops_progress','finishes'])await sql(schema.match(new RegExp('create table if not exists public\\.'+t+' \\([\\s\\S]*?\\n\\);'))[0]);
  await sql("alter table teams add active boolean not null default true;insert into teams(id,name) values('a','Snowflakes'),('b','Sugarplums');insert into teams(id,name,active) values('retired','Retired',false);insert into settings values('host_pin_sha256',encode(sha256('goblet'::bytea),'hex')),('hunt_started_at','existing-start');insert into score_events(team_id,points) values('a',42);insert into stops_progress(team_id,stop_number,riddle_solved) values('a',1,true);");
  await db.query('insert into players(id,name,team_id) values($1,$2,$3)',[player,'<b>مريم</b>','a']);
  const migration=fs.readFileSync('migrations/20261124_crew_chat.sql','utf8');await sql(migration);await sql(migration);
  ok(schema.includes(migration),'Fresh schema includes exact additive migration');
  eq((await rows('select count(*)::int n from crew_chat_messages'))[0].n,0,'No seeded chat messages');
  await sql('set role anon');
  for(const table of ['crew_chat_sessions','crew_chat_messages','crew_chat_host_attempts']){
   await no('select * from '+table);await no('delete from '+table);
  }
  await no('select nextval(\'crew_chat_messages_seq_seq\')');await no('select require_crew_chat($1)',[a]);
  await no('select open_crew_chat($1,$2)',[null,'a']);await no('select open_crew_chat($1,$2)',['short','a']);await no('select open_crew_chat($1,$2)',[a,'retired']);
  eq((await rpc('open_crew_chat',[a,'a',player,null])).sender_name,'<b>مريم</b>','Server assigns valid roster label');
  eq((await rpc('open_crew_chat',[b,'b',player,null])).sender_name,'Crew member','Other crew ID cannot attribute this roster member');
  eq((await rpc('open_crew_chat',[guest,'a',null,null])).role,'crew','Anonymous crew chooser supported');
  eq((await rpc('open_crew_chat',[host,null,null,'wrong'])).error,'Wrong host PIN for chat','Server verifies host PIN');
  eq((await rpc('open_crew_chat',[host,null,null,'goblet'])).role,'host','Host grant');
  await no('select open_crew_chat($1,$2)',[a,'b']);await no('select open_crew_chat($1,$2,$3,$4)',[a,null,null,'goblet']);
  await no('select read_crew_chat($1,$2)',[secret(),'a']);await no('select read_crew_chat($1,$2)',[a,'b']);
  await no('select send_crew_chat($1,$2,$3,$4)',[a,id(),'cross crew','b']);
  await no('select send_crew_chat($1,$2,$3,$4)',[host,id(),'no target',null]);
  const message=id();eq((await rpc('send_crew_chat',[a,message,'  Hello\nيا منظّمين ❤️  ','a'])).status,'sent');
  const first=await rpc('read_crew_chat',[a,null,null]);eq(first.messages.length,1);eq(first.messages[0].body,'Hello\nيا منظّمين ❤️');eq(first.messages[0].sender_role,'crew');eq(first.messages[0].sender_name,'<b>مريم</b>');
  ok(!JSON.stringify(first).includes('token_hash')&&!JSON.stringify(first).includes('session_id'),'Only public message fields returned');
  eq(first.rooms.map(r=>r.team_id),['a'],'Crew summary is scoped too');
  eq((await rpc('read_crew_chat',[b,null,null])).messages,[],'Other crew cannot see messages');
  eq((await rpc('send_crew_chat',[a,message,'Hello\nيا منظّمين ❤️','a'])).seq,first.messages[0].seq,'Retry is idempotent');
  await no('select send_crew_chat($1,$2,$3,$4)',[a,message,'changed','a']);await no('select send_crew_chat($1,$2,$3,$4)',[guest,message,'Hello\nيا منظّمين ❤️','a']);
  for(const text of ['', ' \n ', 'a'.repeat(1001)])await no('select send_crew_chat($1,$2,$3,$4)',[a,id(),text,'a']);
  await no('select send_crew_chat($1,$2,$3,$4)',[a,null,'hello','a']);
  eq((await rpc('send_crew_chat',[b,id(),'ح'.repeat(1000),'b'])).status,'sent','1000 Arabic characters accepted');
  const reply=id();await rpc('send_crew_chat',[host,reply,'Hi crew A <script>alert(1)</script>','a']);await rpc('send_crew_chat',[host,id(),'Hi crew B','b']);
  eq((await rpc('read_crew_chat',[a,'a',null])).messages.at(-1).sender_name,'Host','Host label set on server');
  eq((await rpc('read_crew_chat',[b,'b',null])).messages.length,2,'Host replies only in chosen room');
  eq((await rpc('read_crew_chat',[host,null,null])).rooms.length,2,'Host sees both active summaries');
  const summaries=await rpc('read_crew_chat',[a,'a',0]);eq(summaries.messages,[],'Closed panel can read summaries without bodies');ok(summaries.rooms[0].last_other_seq>0,'Unread incoming cursor');
  // Fifteen new sends per session per minute; retries still resolve after the limit.
  for(let i=1;i<15;i++)await rpc('send_crew_chat',[guest,id(),'message '+i,'a']);
  const last=id();await rpc('send_crew_chat',[guest,last,'last','a']);await no('select send_crew_chat($1,$2,$3,$4)',[guest,id(),'over limit','a']);eq((await rpc('send_crew_chat',[guest,last,'last','a'])).status,'sent');
  await sql('reset role');
  await sql("insert into crew_chat_messages(id,team_id,sender_role,sender_name,body) select gen_random_uuid(),'a','host','Host','history '||i from generate_series(1,205)i");
  await sql('set role anon');
  const page1=await rpc('read_crew_chat',[a,'a',null]);eq(page1.messages.length,100);ok(page1.messages.every((m,i,arr)=>i===0||m.seq>arr[i-1].seq),'Ascending display order');
  const page2=await rpc('read_crew_chat',[a,'a',page1.messages[0].seq]);eq(page2.messages.length,100);ok(page2.messages.at(-1).seq<page1.messages[0].seq,'Older pages never overlap');
  const page3=await rpc('read_crew_chat',[a,'a',page2.messages[0].seq]);ok(page3.messages.length>0&&page3.messages.length<100,'Last history page');
  await sql('reset role');await sql("update settings set value='false' where key='crew_chat_enabled'");await sql(migration);
  eq((await rows("select value from settings where key='crew_chat_enabled'"))[0].value,'false','Replay preserves host kill switch');
  await sql('set role anon');await no('select read_crew_chat($1)',[a]);await no('select send_crew_chat($1,$2,$3,$4)',[a,id(),'disabled','a']);await no('select open_crew_chat($1,$2)',[secret(),'a']);
  await sql('reset role');await sql("update settings set value='true' where key='crew_chat_enabled';update teams set active=false where id='a'");
  await sql('set role anon');await no('select read_crew_chat($1)',[a]);eq((await rpc('read_crew_chat',[host,null,null])).rooms.length,1,'Archived crews excluded');
  await sql('reset role');await sql("update teams set active=true where id='a';update crew_chat_sessions set expires_at=clock_timestamp()-interval '1 second' where role='crew'");
  await sql('set role anon');await no('select read_crew_chat($1)',[a]);await no('select open_crew_chat($1,$2)',[a,'a']);
  await sql('reset role');await sql('update crew_chat_host_attempts set attempts=20');await sql('set role anon');
  eq((await rpc('open_crew_chat',[secret(),null,null,'goblet'])).error,'Too many chat unlock attempts. Wait a minute.','Host chat unlock throttled');
  await sql('reset role');
  eq((await rows('select sum(points)::int n from score_events'))[0].n,42,'No points changes');eq((await rows('select count(*)::int n from players'))[0].n,1,'No roster changes');eq((await rows('select riddle_solved from stops_progress'))[0].riddle_solved,true,'No progress changes');eq((await rows("select value from settings where key='hunt_started_at'"))[0].value,'existing-start','No clock reset');
  eq((await rows('select count(*)::int n from crew_chat_messages where id=$1',[message]))[0].n,1,'Retries never duplicate');
  console.log(`PASS: ${checks} isolated crew-chat SQL checks: scoped reads/writes, host PIN, permissions, safe retry, pagination, rate limits, expiry, kill switch and preserved gameplay.`);
 }finally{await db.close();}
})().catch(e=>{console.error(e);process.exit(1)});
