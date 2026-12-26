// Deterministic visibility/focus/picker/offline lifecycle. No network calls.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
let t=100000,checks=0;
class Target{constructor(){this.listeners=new Map();}addEventListener(n,f){const list=this.listeners.get(n)||[];list.push(f);this.listeners.set(n,list);}removeEventListener(n,f){this.listeners.set(n,(this.listeners.get(n)||[]).filter(x=>x!==f));}emit(n,data={}){for(const f of this.listeners.get(n)||[])f(data);}}
const moduleContext=vm.createContext({Date:class extends Date{static now(){return t;}},console});vm.runInContext(fs.readFileSync('tab-away.js','utf8'),moduleContext);
const api=moduleContext.ArkanTabAway,base={loaded:true,enabled:true,eligible:true,team:'a',hunt:'hunt',player:null,context:{act_two:'',broadcasts:[]}};
const tick=()=>new Promise(r=>setImmediate(r));
function setup({store=new Map(),state={...base},fail=false,brokenStorage=false}={}){
 const calls=[],notices=[],document=new Target(),env=new Target();document.hidden=false;document.getElementById=()=>null;
 env.document=document;env.crypto={randomUUID};env.localStorage={getItem(k){if(brokenStorage)throw Error('blocked');return store.get(k)||null;},setItem(k,v){if(brokenStorage)throw Error('blocked');store.set(k,v);},removeItem(k){if(brokenStorage)throw Error('blocked');store.delete(k);}};
 env.setTimeout=f=>f();env.setInterval=()=>1;env.clearInterval=()=>{};
 const seen=new Set();let commits=0;
 const control=api.create({env,snapshot:()=>state,now:()=>t,notify:s=>notices.push(s),rpc:async(name,args)=>{calls.push({name,args});if(fail)throw Error('offline');if(!seen.has(args.p_id)){commits++;seen.add(args.p_id);}const seconds=Math.max(0,Math.floor((Date.parse(args.p_returned)-Date.parse(args.p_departed))/1000-3));return {data:{status:'recorded',seconds,points:-seconds*5}};}});
 const hide=()=>{document.hidden=true;document.emit('visibilitychange');};const back=()=>{document.hidden=false;document.emit('visibilitychange');};
 const picker=(id='camera',trusted=true)=>document.emit('click',{isTrusted:trusted,target:{closest:()=>({id})}});
 return {control,calls,notices,state,store,env,document,hide,back,picker,get commits(){return commits;},online(){fail=false;t+=6001;env.emit('online');}};
}
const ok=(x,m)=>{assert.ok(x,m);checks++;},eq=(a,b,m)=>{assert.deepEqual(a,b,m);checks++;};
(async()=>{
 for(const [ms,points] of [[2999,0],[3000,0],[3999,0],[4000,-5],[5000,-10],[10999,-35]]){const x=setup();x.hide();t+=ms;x.back();await tick();eq(x.calls.length,1);eq(Math.max(0,Math.floor((Date.parse(x.calls[0].args.p_returned)-Date.parse(x.calls[0].args.p_departed))/1000-3))*-5||0,points||0);x.control.dispose();}
 const x=setup();x.env.emit('blur');t+=10000;x.env.emit('focus');await tick();eq(x.calls.length,0,'Blur alone never means away');
 x.hide();t+=2000;x.hide();t+=3000;x.back();await tick();eq(x.calls.length,1);ok(x.notices[0].includes('-10'));x.env.emit('focus');x.control.sync();await tick();eq(x.calls.length,1,'Focus/visibility duplicates do not resubmit');x.control.dispose();
 for(const id of ['camera','videoCam','missionFile','broadcastFile']){const c=setup();c.picker(id);c.hide();t+=60000;c.hide();c.control.sync();c.back();await tick();eq(c.calls.length,0,'Game picker exempt: '+id);c.hide();t+=5000;c.back();await tick();eq(c.calls.length,1,'Next ordinary departure is NOT exempt');c.control.dispose();}
 const cancel=setup();cancel.picker();cancel.document.emit('cancel',{target:{id:'camera'}});cancel.hide();t+=5000;cancel.back();await tick();eq(cancel.calls.length,1);cancel.control.dispose();
 const stale=setup();stale.picker();t+=3000;stale.hide();t+=5000;stale.back();await tick();eq(stale.calls.length,1,'Unused picker exemption cannot leak to a later tab switch');stale.control.dispose();
 for(const patch of [{enabled:false},{eligible:false},{team:null}]){const c=setup({state:{...base,...patch}});c.hide();t+=5000;c.back();await tick();eq(c.calls.length,0,'No monitoring without active participant eligibility');c.control.dispose();}
 const paused=setup();paused.hide();t+=2000;paused.state.eligible=false;paused.control.sync();t+=60000;paused.back();await tick();eq(paused.calls.length,0,'Pause clears a pending absence');paused.control.dispose();
 const changed=setup();changed.hide();changed.state.context={act_two:'changed',broadcasts:[]};changed.control.sync();changed.back();await tick();ok(changed.calls.every(c=>Date.parse(c.args.p_returned)-Date.parse(c.args.p_departed)<3000),'Phase change waives old interval; a new active phase starts a fresh grace period');changed.control.dispose();
 const off=setup({fail:true});off.hide();t+=5000;off.back();await tick();eq(off.commits,0);ok(off.store.get('ght_tab_away_queue'));off.online();await tick();eq(off.commits,1);eq(JSON.parse(off.store.get('ght_tab_away_queue')).length,0);eq(off.calls[0].args.p_id,off.calls[1].args.p_id,'Offline retry preserves event identity');off.control.dispose();
 const reload=setup();reload.hide();t+=5000;reload.control.dispose();const again=setup({store:reload.store});await tick();eq(again.calls.length,1,'Reload/reopen settles persisted absence');again.control.dispose();
 const reset=setup();reset.hide();t+=5000;reset.control.dispose();const fresh=setup({store:reset.store,state:{...base,hunt:'new hunt'}});await tick();eq(fresh.calls.length,0,'Old offline absence cannot leak into a reset hunt');fresh.control.dispose();
 const shared=setup();shared.hide();t+=5000;shared.store.set('ght_tab_away_visible',JSON.stringify({tab:'other-tab',at:t}));shared.env.emit('storage',{key:'ght_tab_away_visible'});shared.back();await tick();eq(shared.calls.length,0,'Another visible game tab waives same-device departure');shared.control.dispose();
 const blocked=setup({brokenStorage:true});blocked.hide();t+=5000;blocked.back();await tick();eq(blocked.calls.length,1,'Storage blocked: current-page report still works');blocked.control.dispose();
 console.log(`PASS ${checks} tab-away client checks: exact boundaries, no blur penalty, picker exemptions/cancel, pause/reset/phase safety, offline retries, persisted reload, duplicate events/tabs and storage fallback.`);
})().catch(e=>{console.error(e);process.exit(1)});
