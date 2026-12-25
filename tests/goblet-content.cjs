// Content and phrase consistency only. No network or live game data changes.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const files=['index.html','join.html','game.html','scoreboard.html','tiny-app.js','arkan-treasure-hunt.html','locales/ar.json','locales/answers.json','i18n-data.js','data/dare-options.json','START-HERE.md','VENUE-AUDIT.md','schema.sql','scripts/generate-guide.cjs'];
let checks=0;
for(const file of files){
 assert.doesNotMatch(fs.readFileSync(file,'utf8'),/gelato|gelateria|جيلات|جيلاط/iu,file+' must not retain the removed theme');checks++;
}
const game=fs.readFileSync('game.html','utf8');
const content=game.slice(game.indexOf('const ROUTES='),game.indexOf('/* ============ STATE'));
const {LETTERS,STOPS,FINAL_WORDS,ROUTES}=vm.runInNewContext(content+';({LETTERS,STOPS,FINAL_WORDS,ROUTES})');
const phrase='SANTASGOLDENGOBLET';
assert.equal(LETTERS.join(''),phrase);checks++;
assert.equal(LETTERS.length,18);checks++;
assert.equal(STOPS.map(s=>s.letter).join(''),phrase);checks++;
assert.equal(FINAL_WORDS.replaceAll(' ','').toUpperCase(),phrase);checks++;
for(const [file,name] of [['scoreboard.html','LETTERS'],['tiny-app.js','L']]){
 const mapping=fs.readFileSync(file,'utf8').match(new RegExp('const '+name+'\\s*=\\s*(\\{[^}]+\\})'))[1];
 const letters=vm.runInNewContext('('+mapping+')');
 assert.equal(Array.from({length:18},(_,i)=>letters[i+1]).join(''),phrase,file+' slot mapping');checks++;
}
assert.equal(Object.keys(ROUTES).length,5);checks++;
for(const route of Object.values(ROUTES)){
 assert.equal([...route].sort((a,b)=>a-b).join(','),Array.from({length:18},(_,i)=>i+1).join(','));checks++;
}
const ar=JSON.parse(fs.readFileSync('locales/ar.json'));
for(const key of ['Golden Goblet','Snowman Heartbreak','Snowman Opera','Stavolta — Arkan Plaza']){
 assert.match(ar[key],/[\u0600-\u06ff]/);checks++;
}
assert.match(game,/<span class="gapw">SANTAS<\/span><span class="gapw">GOLDEN<\/span>/);checks++;
assert.match(fs.readFileSync('arkan-treasure-hunt.html','utf8'),/SANTAS GOLDEN<\/b>; Act II gives/);checks++;
console.log(`PASS: ${checks} goblet-only content, bilingual copy and 18-slot consistency checks. No live data changed.`);
