// Offline venue replacement regression. Never connects to production or changes data.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('game.html','utf8');
const script=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const STOPS='));
const elements=new Map();
const ctx=vm.createContext({console,Date,URLSearchParams,location:{pathname:'/play',search:''},supabase:{createClient:()=>({})},localStorage:{getItem:()=>null,setItem(){},removeItem(){}},setTimeout(){},setInterval(){},clearInterval(){},document:{getElementById(id){if(!elements.has(id))elements.set(id,{innerHTML:'',textContent:'',style:{},classList:{add(){},remove(){}}});return elements.get(id);}}});
vm.runInContext(fs.readFileSync('i18n-data.js','utf8'),ctx);
vm.runInContext(script.slice(0,script.indexOf('/* ============ BOOT')),ctx);
const run=s=>vm.runInContext(s,ctx);let checks=0;
function ok(value,label){assert.ok(value,label);checks++;}
function eq(actual,expected,label){assert.deepEqual(actual,expected,label);checks++;}
const data=JSON.parse(run('JSON.stringify({STOPS,ROUTES,TRAIL,LETTERS,DARE_OPTIONS,ARCHIVE_DARE_OPTIONS,LEGACY_STOP_DARES,PETSOFFICE_SAFETY})'));
eq(data.STOPS[0].loc,'PetsOffice — Arkan Plaza','New venue name');
eq([data.STOPS[0].n,data.STOPS[0].letter,data.STOPS[0].tier],[1,'G',1],'Stable identity, letter and points tier');
eq(data.TRAIL,[1,2,4,5,8,9,13,14,15,16,17,18],'Same twelve required stops');
eq(data.LETTERS.join(''),'GOLDENGOBLET','Puzzle unchanged');
eq(data.ROUTES,{sapphire_scarabs:[1,2,4,5,8,9,14,15,16,17,18,13],crimson_cobras:[2,4,5,8,9,1,15,16,17,18,13,14]},'Both routes unchanged');
for(const alias of ['PetsOffice','PETSOFFICE','Pets Office','PetsOffice Arkan','بيتس أوفيس','بيتس اوفيس','بتس أوفيس','بيتسوفيس','بيتس أوفيس أركان']){
 ctx.answer=alias;ok(run('matchesVenue(1,answer)'),`Accept complete name ${alias}`);
}
for(const alias of ['fountain','grand fountain','main courtyard','النافورة','النافوره','الساحة الرئيسية','pet','pets','office','pet shop','حيوانات','']){
 ctx.answer=alias;ok(!run('matchesVenue(1,answer)'),`Reject retired/generic answer ${alias}`);
}
for(const text of [data.STOPS[0].riddle,data.STOPS[0].hint]){
 ok(!/fountain|courtyard|petsoffice|pets office/i.test(text),'Current clue/hint neither retired nor gives away full answer');
 ok(/[\u0600-\u06ff]/.test(ctx.ArkanLocales.ar[text]),'Arabic clue/hint exists');
}
ok(data.STOPS[0].riddle.includes('Santa'),'Christmas riddle');
eq(data.DARE_OPTIONS[1][0].title,'Christmas Celebrity Freeze','No fountain title for new photo task');
eq(data.DARE_OPTIONS[1].map(d=>[d.level,d.proof,d.seconds]),[[1,'image',0],[2,'video',20],[3,'image',0]],'Same proof formats/durations/difficulties');
eq(data.ARCHIVE_DARE_OPTIONS,JSON.parse(fs.readFileSync('data/dare-options-archive.json')),'Historical task archive unchanged');
run("S.team='sapphire_scarabs';S.progress=[];S.meta={};renderDare(STOPS[0])");
ok(elements.get('screen').innerHTML.includes('data-pet-safety'),'Visible animal-welfare guidance');
ok(ctx.ArkanLocales.ar[data.PETSOFFICE_SAFETY]?.includes('الحيوانات'),'Arabic safety guidance');
const legacy=JSON.parse(run('JSON.stringify(dareDetails(STOPS[0],{dare_legacy:true},1))'));
eq(legacy.requirements,[data.LEGACY_STOP_DARES[1]],'Original legacy proof still uses original task');
ok(legacy.requirements[0].includes('at the fountain'),'Do not retroactively relocate old proof');
run("S.progress=[{team_id:S.team,stop_number:1,riddle_solved:true,dare_done:true,host_status:'approved'}]");
ok(run('fullyDone(1)&&letterOn(1)&&activeStop()===2'),'Saved completion remains complete; next clue unchanged');
const guide=fs.readFileSync('arkan-treasure-hunt.html','utf8');
ok(guide.includes('1. PetsOffice — Arkan Plaza'),'Generated guide updated');
ok(guide.includes(data.PETSOFFICE_SAFETY),'Generated guide includes safety guidance');
ok(guide.includes('return to the Christmas tree'),'Finale stays at Christmas tree');
console.log(`PASS: ${checks} PetsOffice clue, English/Arabic aliases, saved-progress, legacy-proof, safety and route checks. No live data changed.`);
