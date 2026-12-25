// Embed the authored source in the standalone phone game, without a runtime fetch.
const fs=require('node:fs'),assert=require('node:assert/strict');
const options=JSON.parse(fs.readFileSync('data/dare-options.json','utf8'));
const active=[1,2,4,5,8,9,13,14,15,16,17,18];
assert.deepEqual(Object.keys(options).map(Number),active);
for(const n of active){
 assert.equal(options[n].length,3);
 options[n].forEach((d,i)=>{assert.equal(d.level,i+1);assert.ok(['image','video'].includes(d.proof));assert.equal(d.seconds,d.proof==='image'?0:[10,20,30][i]);assert.ok(d.title&&d.requirements.length===i+3);});
 assert.ok(options[n].some(d=>d.proof==='image')&&options[n].some(d=>d.proof==='video'));
}
const archive=JSON.parse(fs.readFileSync('data/dare-options-archive.json','utf8'));
const path='game.html',html=fs.readFileSync(path,'utf8');
const generated='/* DARE OPTIONS START */\nconst DARE_OPTIONS='+JSON.stringify(options,null,2)+';\nconst ARCHIVE_DARE_OPTIONS='+JSON.stringify(archive,null,2)+';\n/* DARE OPTIONS END */';
if(process.argv.includes('--check')){
 assert.ok(html.includes(generated),'Dare options out of sync. Run node scripts/generate-dares.cjs');
 console.log('36 mixed-proof dare options and archived submissions match the phone game.');
}else{
 const next=html.includes('/* DARE OPTIONS START */')?html.replace(/\/\* DARE OPTIONS START \*\/[\s\S]*?\/\* DARE OPTIONS END \*\//,generated):html.replace('const GCARDS=',generated+'\n\nconst GCARDS=');
 fs.writeFileSync(path,next);console.log('36 mixed-proof options and archived options embedded.');
}
