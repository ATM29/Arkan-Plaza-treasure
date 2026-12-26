// Read-only regression suite. No network, database writes, timers or test players.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const html=fs.readFileSync('game.html','utf8');
const js=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const STOPS='));
const preboot=js.slice(0,js.indexOf('/* ============ BOOT'));
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json','utf8')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
let checks=0;function ok(v,msg){assert.ok(v,msg);checks++;}
function harness(pathname='/play',search=''){
 const elements=new Map(),storage=new Map();
 const element=()=>({innerHTML:'',textContent:'',value:'',style:{},dataset:{},children:[],classList:{add(){},remove(){},toggle(){}},setAttribute(k,v){this[k]=v;},appendChild(e){this.children.push(e);},addEventListener(){},remove(){}});
 const document={getElementById(id){if(!elements.has(id))elements.set(id,element());return elements.get(id);},createElement:element,body:element()};
 const localStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)};
 const context=vm.createContext({document,localStorage,location:{pathname,search},URLSearchParams,URL,console,Date,setTimeout(){},setInterval(){},clearInterval(){},supabase:{createClient(){return {};}}});
 vm.runInContext(preboot,context);
 const run=s=>vm.runInContext(s,context);context.testTeams=teams;
 run('S.teams=testTeams; S.team=testTeams[0].id; S.meta={free_hints_left:1};S.settings.hunt_started_at="2026-11-24T12:00:00Z";');
 return{context,run,elements,screen:()=>document.getElementById('screen').innerHTML};
}
assert.deepEqual(teams.map(t=>t.name),['Snowflake Sleighs','Sugarplum Stars']);checks++;
ok(teams[1].id==='crimson_cobras'&&teams[1].color==='#7d3c98'&&teams[1].mascot==='⭐ Star','Second crew renamed in place with Sugarplum presentation');
for(const f of ['game.html','storybook.js','audio/README.md','scripts/generate-guide.cjs']){
 const src=fs.readFileSync(f,'utf8');ok(src.includes('Return to the Christmas tree,'),'Tree narration/transcript in '+f);ok(!src.includes('Return to the fountain,'),'No obsolete narrated return in '+f);
}
const h=harness();
const data=JSON.parse(h.run('JSON.stringify({STOPS,GCARDS,SPHINX,QUIZ,LETTERS,ROUTES,TRAIL,ACTIVE_STOPS,FINAL_WORDS,FINISH_PTS})'));
ok(data.STOPS[15].loc==='Granita — Arkan Plaza','Granita replaces Caracas at stable ID 16');
for(const n of data.TRAIL){
 const st=data.STOPS[n-1];ok(!!st.hint&&!/starts with|letters$/i.test(st.hint),'Authored non-spelling hint '+n);
 for(const a of st.ans){h.context.answer=a;h.context.num=n;ok(h.run('matchesVenue(num,answer)'),'Complete English alias accepted '+a);}
}
for(const [n,a] of [[2,'macaron'],[4,'cinema'],[5,'sushi'],[5,'poke'],[8,'crowne'],[14,'lebanese'],[16,'caracas'],[16,'gran'],[17,'asian'],[17,'chinese'],[18,'coffee']]){h.context.num=n;h.context.answer=a;ok(!h.run('matchesVenue(num,answer)'),'Reject generic/partial/retired venue guess '+a);}
const route=data.STOPS.map(({n,loc,letter,tier,ans})=>({n,loc,letter,tier,ans}));
assert.deepEqual(route,JSON.parse(fs.readFileSync('tests/route-contract.json','utf8')));checks++;
ok(data.LETTERS.join('')==='GOLDENGOBLET','Revised 12-letter goblet phrase');
ok(data.FINAL_WORDS==='golden goblet','Revised goblet finale answer');
ok(Object.keys(data.ROUTES).length===2,'Two crew routes');
assert.deepEqual(data.QUIZ.find(q=>q.q==='How many teams are in our Arkan Christmas hunt?').a,['2','two']);checks++;
assert.deepEqual(data.FINISH_PTS,{'1':10,'2':6,'3':3});checks++;
ok(h.run('tierPts(1)===5 && tierPts(2)===8'),'Scoring unchanged');
ok(data.GCARDS.length===6&&data.GCARDS.filter(c=>c.type==='physical').length===2,'Six cards: two riddles, two quizzes, two performances');
ok(data.SPHINX.length===5&&data.QUIZ.length===5,'Christmas riddle and quiz banks');
// Routes are stable permutations, preserve tiers, and differ at every clue position.
const ids=Object.keys(data.ROUTES);
for(let position=0;position<12;position++){
 ok(new Set(ids.map(id=>data.ROUTES[id][position])).size===2,'Distinct venues at clue '+(position+1));
}
for(const id of ids){
 const r=data.ROUTES[id];
 assert.deepEqual([...r].sort((a,b)=>a-b),data.TRAIL);checks++;
 ok(r.slice(0,6).every(n=>n<=12)&&r.slice(6).every(n=>n>=13),'Same Act I/II scoring mix '+id);
 h.context.testId=id;
 h.run("S.team=testId; S.progress=[];S._loaded=true;S.meta={};S.settings.hunt_started_at='2020-01-01T00:00:00Z'");
 ok(h.run('releaseTime()')===Date.parse('2020-01-01T00:00:00Z'),'Shared start time '+id);
 for(let step=0;step<12;step++){
  ok(h.run('activeStop()')===r[step],'Next venue '+id+' clue '+(step+1));
  h.run('renderPlay()');
  if(step===6){
   ok(h.screen().includes('Elf Workshop Challenge'),'Workshop after 6 clues '+id);
   h.run('S.meta.gauntlet_done=true;renderPlay()');
  }
  ok(h.screen().includes('Clue '+(step+1)+'/12'),'Correct displayed clue number '+id+' '+step);
  h.run(`S.progress.push({team_id:S.team,stop_number:${r[step]},riddle_solved:true,dare_done:true})`);
 }
 ok(h.run('activeStop()')===0,'All routes end after 12 clues '+id);
 ok(h.run('lettersCount()')===12,'All original puzzle slots filled '+id);
 h.run('renderPlay()');ok(h.screen().includes('Bring Santa’s goblet home'),'Finale only after route complete '+id);
 h.run(`S.progress=[{team_id:'someone_else',stop_number:${r[0]},riddle_solved:true,dare_done:true}];`);
 ok(h.run('activeStop()')===r[0]&&h.run('lettersCount()')===0,'Other crews cannot complete your venues '+id);
 h.run(`S.progress=[{team_id:S.team,stop_number:${r[0]},riddle_solved:true,dare_done:false,host_status:'pending',media_url:'proof.mov',media_type:'video'}];renderPlay()`);
 ok(h.screen().includes('Proof sent!'),'Pending proof on rotated path '+id);
 h.run(`S.progress[0].host_status='denied';S.progress[0].host_comment='Retry please';renderDare(STOPS[${r[0]-1}]);`);
 ok(h.screen().includes('Retry please'),'Denied proof on rotated path '+id);
 h.run(`S.progress=[{team_id:S.team,stop_number:${r[0]},riddle_solved:true,dare_done:true},{team_id:S.team,stop_number:${r[2]},riddle_solved:true,dare_done:true}];`);
 ok(h.run('activeStop()')===r[1],'Existing out-of-order approved venues preserved '+id);
}
h.run("S.team=S.teams[0].id;S.progress=[];S.meta={free_hints_left:1};S.settings={};");
// Venue audit substitutions must not revive removed or unconfirmed destinations.
const activeContent=JSON.stringify(data.STOPS);
ok(!/play n trade|playntrade|arcade|charwood|\bnav\b/i.test(activeContent),'Removed and unconfirmed venues absent from active stop content');
for(const [n,name] of [[9,'Starbucks'],[10,'Gourmet Egypt'],[15,'Specialty Būn']]){
 ok(data.STOPS[n-1].loc.includes(name),'Audited replacement at venue '+n);
 ok(data.STOPS[n-1].ans.length>0,'Replacement has accepted answers '+n);
}
ok(data.STOPS[14].dare.includes('not the cinema'),'Specialty Būn uses distinct street branch');
const oldTheme=/Cleocatra|Canopic|Pharaoh|Mummy|Nine Lives|Cat Tax|Whisker|meow|Sphinx|Scarab|Wadjet|Anubis|Nekhbet|𓂀|🐱|🐾/i;
for(const stop of data.STOPS){
 ok(/christmas|santa|elf|elves|reindeer|festive/i.test(stop.riddle),'Every riddle is Christmas-themed: '+stop.n);
 ok(!oldTheme.test([stop.riddle,stop.dare,stop.bonus].join(' ')),'No old stop theme: '+stop.n);
 h.run(`renderRiddle(STOPS[${stop.n-1}])`);ok(h.screen().includes('Snowflake hint'),'Riddle render '+stop.n);
 h.run(`S.progress=[];localStorage.setItem(dareChoiceKey(${stop.n}),'1');renderDare(STOPS[${stop.n-1}])`);ok(h.screen().includes(stop.letter?'Photo':'Video'),'Selected proof format '+stop.n);ok(h.screen().includes('data-venue-rule')&&h.screen().includes('at the venue where you found this letter'),'Venue disclaimer on dare '+stop.n);
}
h.run('renderGate()');ok(h.screen().includes('Santa’s Missing Goblet'),'Christmas gate');
ok(h.elements.get('tg').children.length===2,'Both crews selectable');
h.run('renderWait(60000,false)');ok(h.screen().includes('Santa’s signal'),'Christmas waiting room');
h.run('renderWait(60000,true)');ok(h.screen().includes('01:00'),'Release countdown');
h.run('renderLetters()');ok(h.screen().includes('gift sack'),'Christmas letters screen');
h.run('renderBoard()');ok(h.screen().includes('Snowflake Sleighs')&&!oldTheme.test(h.screen()),'Christmas leaderboard metadata');
h.run('renderFinale()');ok(/christmas/i.test(h.screen())&&h.screen().includes('Golden… Goblet.'),'Christmas finale + revised phrase');
h.run('renderFinished()');ok(h.screen().includes('saved Christmas'),'Christmas finish screen');
h.run("renderWaiting(STOPS[0],{media_url:'proof.mov',media_type:'video'})");ok(h.screen().includes('<video')&&h.screen().includes('Waiting for the host'),'Pending video preview');
h.run("S.progress=[{team_id:S.team,stop_number:1,host_status:'denied',host_comment:'Please show the full crew'}];renderDare(STOPS[0]);");ok(h.screen().includes('Please show the full crew'),'Denial feedback survives');
h.run("S.progress=[{team_id:S.team,stop_number:1,host_status:'approved',host_comment:'Merry Christmas!',dare_done:true,riddle_solved:true}];renderDoneCard(STOPS[0],1);");ok(h.screen().includes('Merry Christmas!'),'Approval feedback survives');
h.run('S.meta={};renderGauntlet()');ok(h.screen().includes('Elf Workshop Challenge'),'Workshop draw screen');
for(let i=1;i<=6;i++){
 h.run(`S.meta={gauntlet_card:${i}};S.quiz={};renderGauntlet()`);
 ok(h.screen().includes(data.GCARDS[i-1].title.replace(/&/g,'&amp;').replace(/'/g,'&#39;')),'Workshop card '+i);
}
// Simplified cards use real phone answer flows, not the physical self-confirm button.
for(const [id,type,bankSize] of [[1,'riddle',3],[2,'riddle',5],[3,'quiz',5],[4,'quiz',5]]){
 const m=harness();m.run(`S.meta={gauntlet_card:${id}};S.quiz={};renderGauntlet()`);
 ok(m.run(`workshopQuestions('${type}').length`)===bankSize,'Question bank for card '+id);
 if(type==='riddle'){
  ok(m.elements.get('gArea').innerHTML.includes('id="sqIn"'),'Phone answer input card '+id);
  m.run("globalThis.completed=false;completeGauntlet=()=>{completed=true};");
  m.run("$('sqIn')");m.elements.get('sqIn').value='not the answer';m.run('answerSphinx()');
  ok(!m.run('completed'),'Incorrect riddle cannot pass card '+id);
  m.elements.get('sqIn').value=m.run("workshopQuestions('riddle')[+localStorage.getItem(workshopRiddleKey())].a[0]");
  m.run('answerSphinx()');ok(m.run('completed'),'Correct riddle passes card '+id);
  m.run("localStorage.setItem(workshopRiddleKey(),'999');renderSphinx()");
  ok(m.elements.get('gArea').innerHTML.includes('id="sqIn"'),'Stale stored riddle index recovers card '+id);
 }else{
  ok(m.elements.get('gArea').innerHTML.includes(id===3?'REINDEER READY':'STOCKING'),'Correct quiz heading card '+id);
  m.run("$('quizIn');S.quiz={started:true,i:0,correct:0};render=()=>{};showMsg=()=>{};");
  for(let i=0;i<5;i++){
   m.elements.get('quizIn').value=i===0?'wrong answer':m.run(`workshopQuestions('quiz')[${i}].a[0]`);
   m.run('answerQuiz()');
  }
  ok(m.run('S.quiz.correct')===4,'Own quiz answers scored card '+id);
  m.run('renderQuiz()');ok(m.elements.get('gArea').innerHTML.includes('Claim the workshop pass'),'4/5 passes card '+id);
  m.run('S.quiz.correct=3;renderQuiz()');ok(m.elements.get('gArea').innerHTML.includes('Retry quiz'),'3/5 requires retry card '+id);
 }
}
const mime=harness();mime.run('S.meta={gauntlet_card:5};renderGauntlet()');
ok(mime.screen().includes('Christmas Gift Mime')&&mime.elements.get('gArea').innerHTML.includes('host witnessed'),'Card 5 is a host-witnessed mime');
ok(!/Snowman Wrap|Rudolph Roll|Festive Sweater Parade/.test(JSON.stringify(data.GCARDS)),'Old prop-heavy tasks removed');
const savedCards=JSON.parse(fs.readFileSync('tests/workshop-unchanged.json','utf8'));
for(const id of [2,4,6]){assert.deepEqual(data.GCARDS[id-1],savedCards[id]);checks++;}
h.run('S.quiz={started:false};renderQuiz()');ok(h.elements.get('gArea').innerHTML.includes('STOCKING QUIZ'),'Quiz ready screen');
h.run('S.quiz={started:true,i:0,correct:0};renderQuiz()');ok(h.elements.get('gArea').innerHTML.includes('Rudolph')===false,'Quiz does not reveal answers');
h.run('S.quiz={started:true,i:5,correct:4};renderQuiz()');ok(h.elements.get('gArea').innerHTML.includes('Santa’s stocking'),'Quiz pass screen');
h.run('S.quiz={started:true,i:5,correct:2};renderQuiz()');ok(h.elements.get('gArea').innerHTML.includes('Try again'),'Quiz retry screen');
h.run('S.hostMode=false;renderHost()');ok(h.screen().includes('host PIN'),'Host PIN retained');
h.run('S.hostMode=true;renderHost()');ok(h.screen().includes('Christmas mission control'),'Christmas host panel');
ok(h.screen().includes('Play story, then start hunt')&&h.screen().includes('Christmas dare proof review'),'Start/review controls retained');
h.run("go('host')");ok(h.run("S.tab==='play'"),'Player navigation still excludes Host');
for(const [path,search,mode] of [['/play','','play'],['/host','','host'],['/play.html','','play'],['/host.html','','host'],['/play','?mode=host','play'],['/game.html','?mode=play','play'],['/game.html','?mode=host','host'],['/game.html','','']]){
 const m=harness(path,search);ok(m.run('MODE')===mode,'Mode contract '+path+search);
}
for(const f of ['game.html','join.html','scoreboard.html','index.html','arkan-treasure-hunt.html']){
 const s=fs.readFileSync(f,'utf8');ok(s.includes('href="christmas.css"'),'Shared holiday skin '+f);
 for(const m of s.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g))new vm.Script(m[1],{filename:f});
}
ok(html.includes("if(MODE==='play'){const th=$('tabHost');if(th)th.style.display='none'"),'Player tab omitted at boot');
ok(html.includes("if(MODE==='host'){S.tab='host';}"),'Host default retained');
ok(html.includes("head[4]===0x66")||html.includes('ftyp'),'Video container sniff retained');
ok(html.includes('contentType:mime')&&html.includes('video/quicktime'),'iPhone QuickTime MIME retained');
ok((html.match(/onerror="mediaFallback\(this\)"/g)||[]).length>=4,'Existing media fallback handlers plus broadcast video fallback retained');
ok(html.includes("host_status:'pending'")&&html.includes(".eq('host_status','pending')"),'Review state guards retained');
ok(fs.readFileSync('join.html','utf8').match(/location.href='\/play'/g).length===2,'Both join paths remain stable');
const rewrites=JSON.parse(fs.readFileSync('vercel.json')).rewrites;
ok(rewrites.length===5&&rewrites.filter(r=>r.source!=='/album').length===4&&rewrites.filter(r=>r.source!=='/album').every(r=>r.destination.startsWith('/game.html?mode='))&&rewrites.some(r=>r.source==='/album'&&r.destination==='/album.html'),'Stable entry rewrites unchanged');
for(const t of teams){ok(!oldTheme.test(t.name+t.mascot+t.god+t.chant),'Festive crew metadata '+t.name);ok(fs.readFileSync('schema.sql','utf8').includes(t.name),'Fresh seed '+t.name);}
// Retry failures release only the failed dare, not points or unrelated crews' progress.
for(const id of ids){
 const m=harness();m.context.tid=id;
 m.run("S.team=tid;S.meta={};S._loaded=true;S.settings={hunt_started_at:'2026-01-01T00:00:00Z'};");
 const route=data.ROUTES[id];
 for(let step=0;step<12;step++){
  m.run(`S.progress.push({team_id:S.team,stop_number:${route[step]},riddle_solved:true,dare_done:false,host_status:'failed',dare_rejections:3})`);
  ok(m.run(`fullyDone(${route[step]})&&letterOn(${route[step]})`),'Failed dare unlocks its own route slot '+id+' '+step);
  ok(m.run('activeStop()')===(route[step+1]||0),'Continue other dares after final rejection '+id+' '+step);
 }
 m.run('renderPlay()');ok(m.screen().includes('CHRISTMAS FINALE'),'All failed dares still allow finale '+id);
}
for(const rejected of [0,1,2,3]){
 const m=harness();m.context.row={team_id:teams[0].id,stop_number:2,riddle_solved:true,dare_done:false,host_status:rejected===3?'failed':rejected?'denied':null,dare_rejections:rejected};
 m.run('S.progress=[row];S.meta={double_stop:2};renderDare(STOPS[1])');
 ok(m.run('retriesLeft(row)')===3-rejected,'Exact remaining submissions '+rejected);
 if(rejected<3){ok(m.screen().includes((3-rejected)+' submission'),'Attempt counter on phone '+rejected);ok(m.screen().includes('Nice List')&&m.screen().includes('Double active'),'Player sees bonus criteria and token '+rejected);}
 else ok(!m.screen().includes('id="claimBtn"')&&m.screen().includes('zero dare points'),'Closed dare has no submission UI');
}
const b=harness();b.run("S.progress=[{team_id:S.team,stop_number:1,riddle_solved:true,host_status:'pending'}]");
ok(!b.run('fullyDone(1)||letterOn(1)'),'Pending proof never releases route or letter');
b.run("S.finishes=[{team_id:S.teams[0].id,finish_order:1}];S.events=[{team_id:S.teams[1].id,points:100},{team_id:S.teams[0].id,points:10}];renderBoard()");
ok(b.screen().indexOf(teams[1].name)<b.screen().indexOf(teams[0].name),'Points outrank finish order');
b.run("S.settings={hunt_started_at:'2026-01-01'};S.meta={};S.missions=[];S.missionPick=1;renderMissions()");
ok(b.screen().includes('Christmas Album Cover')&&b.screen().includes('missionFile'),'Mission upload on phone');
b.run("S.missions=[{team_id:S.team,mission_id:1,host_status:'failed',dare_rejections:3}];renderMissions()");
ok(!b.screen().includes('missionFile')&&b.screen().includes('zero mission points'),'Failed mission has no resubmit UI');
b.run("S.missions=[{team_id:S.team,mission_id:1,host_status:'pending'}];renderMissions()");
ok(b.screen().includes('keep playing')&&!b.screen().includes('missionFile'),'Pending mission never blocks playing');
b.run("S.missions=[{team_id:S.team,mission_id:1,host_status:'approved'}];renderMissions()");
ok(b.screen().includes('+3 points awarded')&&!b.screen().includes('missionFile'),'Accepted mission shows earned points');
b.run("S.meta={};S.progress=[{team_id:S.team,stop_number:2,host_status:'pending',dare_rejections:2,submitted_at:'2026-01-01T12:00:00Z'}];renderReview()");
ok(b.elements.get('reviewList').innerHTML.includes('Attempt 3/3')&&b.elements.get('reviewList').innerHTML.includes('Reject — final attempt'),'Host sees final-rejection warning');
ok(b.elements.get('reviewList').innerHTML.includes('nice_')&&b.elements.get('reviewList').innerHTML.includes('2026-01-01T12:00:00Z'),'Review carries criteria and expected proof timestamp');
ok(fs.readFileSync('schema.sql','utf8').includes(fs.readFileSync('migrations/20261124_twelve_stop_mixed_proofs.sql','utf8')),'Fresh schema includes identical migration');
const authored=JSON.parse(fs.readFileSync('data/dare-options.json','utf8'));
assert.deepEqual(JSON.parse(h.run('JSON.stringify(DARE_OPTIONS)')),authored);checks++;
ok(Object.keys(authored).length===12,'All 12 active venues have choices');
const titles=new Set();
for(const st of data.ACTIVE_STOPS){
 const m=harness();
 m.run(`S.progress=[{team_id:S.team,stop_number:${st.n},riddle_solved:true}];renderDare(STOPS[${st.n-1}])`);
 ok(m.screen().includes('Choose a difficulty above')&&!m.screen().includes('id="claimBtn"'),'Must choose before upload '+st.n);
 for(const d of authored[st.n]){
  ok(d.level>=1&&d.level<=3&&d.requirements.length===d.level+2,'Escalating explicit requirements '+st.n+'/'+d.level);
  ok(['image','video'].includes(d.proof)&&d.seconds===(d.proof==='image'?0:d.level*10),'Increasing duration '+st.n+'/'+d.level);
  ok(!titles.has(d.title),'Unique dare title '+d.title);titles.add(d.title);
  ok(m.run(`darePoints(STOPS[${st.n-1}],${d.level})`)===(st.tier===2?8:5)+(d.level-1)*5,'Exact tier scoring '+st.n+'/'+d.level);
  m.run(`localStorage.setItem(dareChoiceKey(${st.n}),'${d.level}');renderDare(STOPS[${st.n-1}])`);
  ok(m.screen().includes(d.title)&&m.screen().includes('SELECTED')&&m.screen().includes(d.proof==='image'?"$('camera').click()":"$('videoCam').click()"),'New performance selection '+st.n+'/'+d.level);
  m.run(`S.progress[0].dare_format_version=2;S.progress[0].dare_choice_locked=true;S.progress[0].dare_level=${d.level};S.progress[0].host_status='denied';S.progress[0].dare_rejections=1;renderDare(STOPS[${st.n-1}])`);
  ok(m.screen().includes('Dare locked')&&!m.screen().includes('onclick="chooseDare('),'Rejected retry keeps locked task '+st.n+'/'+d.level);
  m.run('S.progress[0].dare_choice_locked=false;S.progress[0].host_status=null;S.progress[0].dare_rejections=0');
 }
}
const legacy=harness();legacy.run("S.progress=[{team_id:S.team,stop_number:1,riddle_solved:true,dare_legacy:true,dare_choice_locked:true,dare_level:1,host_status:'denied',dare_rejections:1}];localStorage.setItem(dareChoiceKey(1),'3');renderDare(STOPS[0])");
ok(legacy.screen().includes('Original Christmas dare')&&legacy.screen().includes("$('camera').click()"),'Legacy photo task preserved');
ok(legacy.run('chosenDareLevel(STOPS[0],S.progress[0])')===1&&!legacy.screen().includes('onclick="chooseDare('),'Server locked choice overrides stale local selection');
legacy.run("S.progress[0].host_status='pending';S.progress[0].dare_legacy=false;S.progress[0].dare_level=3;S.progress[0].submitted_at='2026-01-01T12:00:00Z';renderReview()");
ok(legacy.elements.get('reviewList').innerHTML.includes('Sleigh Launch Disaster')&&legacy.elements.get('reviewList').innerHTML.includes('+15 dare points')&&legacy.elements.get('reviewList').innerHTML.includes('30+ seconds'),'Host sees chosen hard checklist and points');
ok(h.run("DARE_SAFETY.includes('consenting')&&DARE_SAFETY.includes('seated')&&DARE_SAFETY.includes('No strangers')"),'Safety/consent/accessibility guidance visible');
// Emergency broadcast interruption, safe resume, optional response states and workshop time accounting.
for(const t of teams){
 const m=harness();m.context.tid=t.id;
 m.run("S.team=tid;S.meta={gauntlet_card:4};S.quiz={started:true,i:2,correct:1};S.gStart=Date.now()-30000;S._loaded=true;S.settings={hunt_started_at:'2026-01-01'};S.photo='blob:normal-dare-proof';S.mediaType='video';S.progress=[];$('ansIn').value='my unfinished answer';S.broadcasts=[{id:'request-1',title:'Santa needs you',instructions:'Perform a safe festive advert',video_url:'https://example.com/host.mov',points:17,state:'active',started_at:new Date(Date.now()-10000).toISOString(),deadline_at:new Date(Date.now()+60000).toISOString()}];S.broadcastResponses=[];render()");
 ok(m.elements.get('broadcastLayer').hidden===false&&m.elements.get('broadcastLayer').innerHTML.includes('Santa needs you'),'Every crew interrupted '+t.id);
 ok(m.elements.get('broadcastLayer').innerHTML.includes('controls playsinline')&&m.elements.get('broadcastLayer').innerHTML.includes('+17 points'),'Host video and fixed bonus displayed '+t.id);
 ok(m.run("S.photo==='blob:normal-dare-proof'&&S.quiz.i===2&&S.quiz.correct===1"),'Normal proof and quiz cursor preserved '+t.id);
 ok(m.elements.get('gameContent').inert&&m.elements.get('tabPlay').disabled,'Normal UI inaccessible during pause '+t.id);
 m.run("c.from=()=>{throw new Error('Paused action reached database')};submitAnswer(1);acceptDare(1);useHint(1);useDouble(1);drawCard();answerQuiz();completeGauntlet();claimFinish();submitMission(1)");
 ok(!m.run('normalPlayAllowed()'),'All normal mutations guarded '+t.id);
 m.run("S.broadcasts[0].state='ended';S.broadcasts[0].ended_at=new Date().toISOString();render()");
 ok(m.elements.get('broadcastLayer').hidden&&!m.elements.get('gameContent').inert,'Resume releases blocking layer '+t.id);
 ok(m.elements.get('ansIn').value==='my unfinished answer','Typed answer restored '+t.id);
 ok(m.run("S.photo==='blob:normal-dare-proof'&&S.quiz.i===2"),'Resume preserves captured main proof and workshop '+t.id);
}
const timer=harness();
timer.run("S.gStart=1000;S.broadcasts=[{state:'ended',started_at:new Date(3000).toISOString(),ended_at:new Date(7000).toISOString()},{state:'ended',started_at:new Date(5000).toISOString(),ended_at:new Date(8000).toISOString()}]");
ok(timer.run('workshopElapsed(1000,11000)')===5000,'Overlapping pause history is subtracted only once');
timer.run("S.broadcasts=[{state:'active',started_at:new Date(3000).toISOString(),deadline_at:new Date(7000).toISOString()}]");
ok(timer.run('workshopElapsed(1000,11000)')===6000,'Expired active row subtracts only until deadline');
ok(timer.run('workshopElapsed(5000,6000)')===0,'Workshop elapsed frozen throughout active interval');
ok(timer.run('workshopElapsed(0,11000)')===0,'Unstarted workshop remains unstarted');
timer.run("S.meta={gauntlet_card:4};S.quiz={started:true,i:3,correct:2};S.gStart=1000;persistWorkshopRuntime();S.gStart=0;S.quiz={};S.workshopRuntimeLoaded=null;restoreWorkshopRuntime()");
ok(timer.run('S.gStart===1000&&S.quiz.i===3&&S.quiz.correct===2'),'Refresh restores workshop start and quiz cursor');
timer.run("S.broadcasts=[{id:'expired',state:'active',started_at:new Date(Date.now()-120000).toISOString(),deadline_at:new Date(Date.now()-60000).toISOString()}]");
ok(!timer.run('currentBroadcast()'),'Expired deadline releases play without a server cron');
for(const status of ['pending','approved','denied','failed','declined']){
 timer.context.status=status;
 timer.run("S.broadcastResponses=[{broadcast_id:'expired',team_id:S.team,host_status:status,dare_rejections:status==='failed'?3:1}];renderBroadcastHistory()");
 ok(timer.screen().includes('Host requests')&&!timer.screen().includes('onclick="submitBroadcastProof'),'Closed request history has no submission control '+status);
}
const hostBroadcast=harness('/host');hostBroadcast.run("S.hostMode=true;S.meta={};S.broadcasts=[{id:'draft',state:'draft',title:'Draft',instructions:'Do a safe festive pose',video_url:'https://example.com/draft.mp4',points:10},{id:'live',state:'active',title:'Live',instructions:'Do a safe festive pose',video_url:'https://example.com/live.mp4',points:15,started_at:new Date(Date.now()-1000).toISOString()}];renderHost()");
ok(hostBroadcast.elements.get('hostBroadcastPanel').innerHTML.includes('Resume hunt')&&hostBroadcast.elements.get('hostBroadcastPanel').innerHTML.includes('Broadcast &amp; Pause Hunt'),'Host launch/end buttons available');
ok(!hostBroadcast.run('syncBroadcastOverlay()'),'Hosts are not blocked by player broadcast overlay');
execFileSync(process.execPath,['scripts/generate-dares.cjs','--check'],{stdio:'inherit'});
execFileSync(process.execPath,['scripts/generate-guide.cjs','--check'],{stdio:'inherit'});
console.log(`PASS: ${checks} Christmas content, render and compatibility checks. No live data changed.`);
