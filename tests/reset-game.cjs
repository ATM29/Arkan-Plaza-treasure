// Mocked client regression tests only: no network calls or live player deletion.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('game.html','utf8');
const js=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(m=>m[1]).find(s=>s.includes('const STOPS='));
let checks=0;
async function scenario({remove=false,answer='RESET',host=true,failTable=null,delay=false}={}){
 const writes=[],alerts=[],prompts=[],messages=[],elements=new Map(),storage=new Map();let release;
 const pause=new Promise(r=>release=r);
 const context=vm.createContext({console,Date,URL,URLSearchParams,location:{pathname:'/host',search:''},
  document:{getElementById(id){if(!elements.has(id))elements.set(id,{disabled:false,innerHTML:'',style:{}});return elements.get(id);}},
  localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  setInterval(){},clearInterval(){},setTimeout(){},
  prompt:q=>{prompts.push(q);return answer},alert:q=>alerts.push(q),
  supabase:{createClient(){return {from(table){let op;return {delete(){op='delete';return this},neq(){return this.execute()},not(column,operator,value){assert.equal(operator,'is');assert.equal(value,null);return this.execute()},upsert(value){op='upsert';return this.execute(value)},async execute(value){writes.push({table,op,value});if(delay)await pause;return {error:table===failTable?{message:'Simulated failure'}:null}}}}}}}
 });
 vm.runInContext(js.slice(0,js.indexOf('/* ============ BOOT')),context);
 context.isHost=host;context.remove=remove;
 context.messages=messages;
 vm.runInContext("S.hostMode=isHost;S.resetRemovePlayers=remove;S.teams=[{id:'crew'}];loadAll=async()=>true;go=()=>{};showMsg=(m)=>messages.push(m);",context);
 const pending=vm.runInContext('resetAll()',context);
 if(delay){await vm.runInContext('resetAll()',context);assert.equal(prompts.length,1);checks++;release();}
 await pending;
 assert.equal(vm.runInContext('!!S.resetting',context),false);checks++;
 assert.ok(!writes.some(w=>w.table==='teams'));checks++;
 return {writes,alerts,prompts,messages,context};
}
(async()=>{
 assert.ok(html.includes('id="resetRemovePlayers"')&&html.includes('Also remove all joined players'));checks++;
 const keep=await scenario();
 assert.ok(!keep.writes.some(w=>w.table==='players'||w.value?.key==='roster_locked'));checks++;
 assert.ok(keep.prompts[0].includes('Joined players will be kept'));checks++;
 assert.ok(keep.messages[0].includes('Joined players kept'));checks++;
 for(const table of ['christmas_missions','host_broadcasts','score_events','stops_progress','finishes','game_meta']){assert.ok(keep.writes.some(w=>w.table===table&&w.op==='delete'));checks++;}
 const clear=await scenario({remove:true});
 assert.equal(clear.writes.filter(w=>w.table==='players'&&w.op==='delete').length,1);checks++;
 assert.ok(clear.writes.some(w=>w.table==='settings'&&w.value?.key==='roster_locked'&&w.value.value==='false'));checks++;
 assert.ok(clear.prompts[0].includes('ALSO REMOVE ALL JOINED PLAYERS'));checks++;
 assert.ok(clear.messages[0].includes('five crews are kept'));checks++;
 assert.equal(vm.runInContext('S.resetRemovePlayers',clear.context),false);checks++;
 const cancel=await scenario({remove:true,answer:'cancel'});assert.equal(cancel.writes.length,0);checks++;
 const locked=await scenario({remove:true,host:false});assert.equal(locked.writes.length,0);checks++;
 const failed=await scenario({remove:true,failTable:'score_events'});assert.ok(!failed.writes.some(w=>w.table==='players'));checks++;
 assert.equal(failed.messages.length,0);assert.ok(failed.alerts[0].includes('Joined players were not removed'));checks++;
 const removeFailed=await scenario({remove:true,failTable:'players'});assert.ok(!removeFailed.writes.some(w=>w.value?.key==='roster_locked'));checks++;
 assert.ok(removeFailed.alerts[0].includes('could not be removed'));checks++;
 const unlockFailed=await scenario({remove:true,failTable:'settings'});assert.equal(unlockFailed.messages.length,0);checks++;
 await scenario({remove:true,delay:true});
 console.log(`PASS: ${checks} reset roster opt-in, confirmation, cleanup, cancellation, failure and duplicate-click checks. No live data changed.`);
})().catch(e=>{console.error(e);process.exit(1)});
