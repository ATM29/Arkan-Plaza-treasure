// Read-only content + mocked answer handlers. No network and no live game writes.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('game.html','utf8');
const script=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const STOPS='));
let checks=0;function check(value,note){assert.ok(value,note);checks++;}
const elements=new Map(),storage=new Map(),messages=[];
const ctx=vm.createContext({console,URLSearchParams,Date,location:{pathname:'/play',search:''},
 localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
 document:{getElementById(id){if(!elements.has(id))elements.set(id,{value:'',style:{},classList:{add(){},remove(){}},innerHTML:''});return elements.get(id);}},
 setInterval(){},clearInterval(){},setTimeout(){},supabase:{createClient(){return {}}}});
vm.runInContext(fs.readFileSync('i18n-data.js','utf8'),ctx);
vm.runInContext(script.slice(0,script.indexOf('/* ============ BOOT')),ctx);
const run=s=>vm.runInContext(s,ctx);
const {STOPS,DARE_OPTIONS,GCARDS,SPHINX,QUIZ,MISSIONS,NICE_CRITERIA}=run('({STOPS,DARE_OPTIONS,GCARDS,SPHINX,QUIZ,MISSIONS,NICE_CRITERIA})');
const {ar,answers}=ctx.ArkanLocales;
function translated(en){check(typeof ar[en]==='string'&&/[\u0600-\u06ff]/.test(ar[en]),'Missing Arabic: '+en);}
for(const s of STOPS){for(const k of ['loc','riddle','dare','bonus'])translated(s[k]);check(answers.venues[s.n-1].length>0,'Venue aliases');}
for(const ds of Object.values(DARE_OPTIONS))for(const d of ds){translated(d.title);d.requirements.forEach(translated);}
for(const card of GCARDS){translated(card.title);translated(card.body);}
const questions=[...GCARDS.filter(c=>c.questions).flatMap(c=>c.questions),...SPHINX,...QUIZ];
for(const q of questions){translated(q.q);check(answers.questions[q.q].length>0,'Question aliases');}
for(const m of MISSIONS){translated(m.title);translated(m.body);}NICE_CRITERIA.forEach(translated);
for(const [en,value] of Object.entries(ar))for(const m of value.matchAll(/\{\d+\}/g))check(en.includes(m[0]),'Unknown placeholder '+m[0]+' in '+en);
for(const [raw,expected] of [['Ladurée','laduree'],['The Grand Fountain!','grand fountain'],['الْبَيْرُوتِيّ','البيروتي'],['إِجَابَة','اجابه'],['أركان','اركان'],['كوفى','كوفي'],['٥','5'],['۵','5'],['٠١٢٣٤٥٦٧٨٩','0123456789'],['۰۱۲۳۴۵۶۷۸۹','0123456789'],['ـَُِّْ','']]){
 ctx.raw=raw;check(run('norm(raw)')===expected,'Normalization: '+raw);
}
for(const s of STOPS){
 ctx.n=s.n;
 for(const a of answers.venues[s.n-1]){ctx.a=a;check(run('matchesArabicVenue(n,norm(a))'),'Arabic venue answer '+a);}
 for(const a of s.ans){ctx.a=a;check(run('!!norm(a)'),'English answer retained '+a);}
}
for(const q of questions){
 ctx.q=q.q;
 for(const a of answers.questions[q.q]){ctx.a=a;check(run('matchesArabicQuestion(q,norm(a))'),'Arabic workshop answer '+a);}
}
for(const a of answers.finale.concat('santas golden goblet','SANTAS GOLDEN GOBLET',"Santa's Golden Goblet",'Santa’s Golden Goblet')){ctx.a=a;check(run('matchesFinale(norm(a))'),'Full finale answer '+a);}
for(const a of ['','!!!','golden','santas goblet','golden goblet','كاس','كاس سانتا','الكاس الذهبي','golden gelato goblet','كاس الجيلاتو الذهبي']){ctx.a=a;check(!run('matchesFinale(norm(a))'),'Reject incomplete finale '+a);}
check(!run('matchesArabicVenue(1,"")'),'Blank venue rejected');
check(!run('matchesArabicQuestion(SPHINX[0].q,"")'),'Blank workshop rejected');
ctx.messages=messages;
run("S.team='sapphire_scarabs';S.meta={gauntlet_card:4};S.quiz={i:3,correct:0};normalPlayAllowed=()=>true;render=()=>{};showMsg=m=>messages.push(m);completeGauntlet=()=>{globalThis.passed=true};");
(async()=>{
 elements.set('quizIn',{value:'٥'});await run('answerQuiz()');check(run('S.quiz.correct')===1,'Arabic numeral accepted by real quiz handler');
 run('S.meta.gauntlet_card=2');storage.set('ght_sphinx_sapphire_scarabs','0');elements.set('sqIn',{value:'شُرَّاب'});
 await run('answerSphinx()');check(ctx.passed,'Arabic accepted by real riddle handler');
 for(const file of ['index.html','join.html','scoreboard.html','game.html','arkan-treasure-hunt.html']){
  const source=fs.readFileSync(file,'utf8');for(const asset of ['i18n-data.js','i18n.js','i18n.css'])check(source.includes(asset),file+' includes '+asset);
 }
 require('node:child_process').execFileSync(process.execPath,['scripts/generate-locales.cjs','--check'],{stdio:'inherit'});
 console.log(`PASS: ${checks} Arabic content, template, normalization, answer-handler, bilingual entry-point and generation checks. No live data changed.`);
})().catch(e=>{console.error(e);process.exit(1)});
