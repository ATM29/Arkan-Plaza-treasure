/* Trusted-event visibility rule. No background timer, tracking of other apps,
 * camera contents, or claim that a browser can prove attention. Scores settle
 * once on return/reconnect; only completed departure intervals reach the RPC. */
(()=>{
 'use strict';
 const OPEN='ght_tab_away_open',QUEUE='ght_tab_away_queue',DEVICE='ght_tab_away_device',VISIBLE='ght_tab_away_visible';
 const RULE='Stay in the game: 3 seconds free, then −5 team points per full second away, per teammate. Game camera/upload buttons are exempt. App switches or screen locks may count; deductions sync on return.';
 let controller;
 function create({snapshot,rpc,refresh=async()=>{},notify=()=>{},now=()=>Date.now(),env=globalThis}){
  const doc=env.document,store=env.localStorage,memory=new Map();let storageOK=true;
  const validUUID=value=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value||'');
  const read=(key,fallback)=>{try{const value=storageOK?store.getItem(key):memory.get(key);return JSON.parse(value??'null')??fallback;}catch{storageOK=false;return fallback;}};
  const write=(key,value)=>{const text=JSON.stringify(value);if(value===null)memory.delete(key);else memory.set(key,text);try{if(value===null)store.removeItem(key);else store.setItem(key,text);return true;}catch{storageOK=false;return false;}};
  const uuid=()=>env.crypto.randomUUID();
  let device=read(DEVICE,null);if(!validUUID(device)){device=uuid();write(DEVICE,device);}
  const tab=uuid();let pending=read(OPEN,null),picker=null,busy=false,retryAt=0,disposed=false;
  // Never attach a camera exemption to a persisted absence after reload.
  const queueEvent=event=>{const queue=read(QUEUE,[]);if(!queue.some(e=>e.id===event.id)){queue.push(event);write(QUEUE,queue);}};
  const removeOpen=id=>{if(read(OPEN,null)?.id===id)write(OPEN,null);if(pending?.id===id)pending=null;};
  function markVisible(){
   if(doc.hidden)return;
   write(VISIBLE,{tab,at:Date.now()});
  }
  function eligible(){const s=snapshot();return s.enabled&&s.eligible&&s.team&&s.hunt;}
  function hide(){
   if(disposed||pending||!eligible())return;
   const visible=read(VISIBLE,null);
   if(visible?.tab!==tab&&Date.now()-(visible?.at||0)<2500)return; // another game tab is visible
   if(visible?.tab===tab)write(VISIBLE,null);
   if(picker&&(picker.hidden||Date.now()-picker.armedAt<2000)){picker.hidden=true;return;}
   picker=null;
   const s=snapshot();
   pending={id:uuid(),device,team:s.team,hunt:s.hunt,player:validUUID(s.player)?s.player:null,context:s.context,departed:now()};
   write(OPEN,pending); // synchronous: survives reload, navigation, and a suspended tab
  }
  function returnToGame(){
   if(disposed||doc.hidden)return;
   picker=null;
   const event=read(OPEN,null)||pending;
   if(event){queueEvent({...event,returned:now()});removeOpen(event.id);}
   markVisible();void flush();
  }
  async function flush(){
   if(disposed||busy||doc.hidden||Date.now()<retryAt)return;
   const s=snapshot();if(!s.loaded)return; // never send a report before the initial state is known
   busy=true;
   try{
    for(const event of read(QUEUE,[])){
     // Dropped/changed hunts must never put old penalties into a fresh game.
     if(event.hunt!==snapshot().hunt){write(QUEUE,read(QUEUE,[]).filter(e=>e.id!==event.id));continue;}
     const {data,error}=await rpc('report_tab_away',{
      p_id:event.id,p_device:event.device,p_team:event.team,p_hunt:event.hunt,
      p_departed:new Date(event.departed).toISOString(),p_returned:new Date(Math.max(event.departed,event.returned)).toISOString(),
      p_context:event.context,p_player:event.player
     });
     if(error||!data)throw error||Error('Missing departure result');
     // Remove only this event, not new events another tab may have queued.
     write(QUEUE,read(QUEUE,[]).filter(e=>e.id!==event.id));retryAt=0;
     if(data.points<0)notify(`Tab-away penalty: ${data.points} team points (${data.seconds} seconds after the 3-second grace period).`);
     await refresh();
    }
   }catch{
    retryAt=Date.now()+6000;
    notify('Tab-away report pending. It will sync after you reconnect.');
   }finally{busy=false;}
  }
  function sync(){
   if(disposed)return;
   const s=snapshot(),banner=doc.getElementById?.('tabAwayRule');
   if(banner){banner.hidden=!(s.enabled&&s.eligible);const text=doc.getElementById('tabAwayRuleText');if(text&&!text.textContent)text.textContent=RULE;}
   if(!s.loaded)return;
   if(pending&&(pending.hunt!==s.hunt||!s.enabled||!s.eligible||pending.team!==s.team||JSON.stringify(pending.context)!==JSON.stringify(s.context))){removeOpen(pending.id);}
   if(!doc.hidden){markVisible();if(!busy)void flush();}
   else if(!pending&&!picker&&eligible())hide();
  }
  function visibility(){if(doc.hidden)hide();else returnToGame();}
  function fileClick(event){
   const input=event.target?.closest?.('input[type="file"],[data-away-picker]');
   if(!input||!['camera','videoCam','missionFile','broadcastFile'].includes(input.getAttribute?.('data-away-picker')||input.id)||!event.isTrusted)return;
   picker={armedAt:Date.now(),hidden:false};
  }
  function fileClosed(event){
   if(['camera','videoCam','missionFile','broadcastFile'].includes(event.target?.id))picker=null;
  }
  function focus(){
   if(doc.hidden)return;
   if(picker){
    // Picker cancellation fires focus in browsers without an input cancel event.
    // Keep it through the immediate native-picker visibility transition only.
    env.setTimeout(()=>{if(!doc.hidden)picker=null;},0);
   }
   if(pending)returnToGame();else{markVisible();void flush();}
  }
  function storage(event){
   if(event.key===VISIBLE&&doc.hidden){
    const visible=read(VISIBLE,null);
    if(visible&&visible.tab!==tab&&Date.now()-visible.at<2500&&pending)removeOpen(pending.id);
   }
   if(event.key===OPEN&&pending&&!read(OPEN,null))pending=null;
  }
  const events=[[doc,'visibilitychange',visibility],[doc,'click',fileClick,true],[doc,'change',fileClosed,true],[doc,'cancel',fileClosed,true],
   [env,'focus',focus],[env,'online',()=>{retryAt=0;void flush();}],[env,'pageshow',returnToGame],[env,'pagehide',hide],[env,'storage',storage]];
  for(const [target,name,fn,capture] of events)target.addEventListener(name,fn,capture);
  // This visible-only heartbeat prevents duplicate game tabs charging one person
  // while they are still looking at another game tab. It is NOT the scoring clock.
  const heartbeat=env.setInterval(()=>{if(!doc.hidden){markVisible();sync();}},1000);
  if(!doc.hidden)returnToGame();sync();
  return {sync,flush,dispose(){disposed=true;env.clearInterval(heartbeat);for(const [target,name,fn,capture] of events)target.removeEventListener(name,fn,capture);if(read(VISIBLE,null)?.tab===tab)write(VISIBLE,null);}};
 }
 globalThis.ArkanTabAway={create,start(options){controller?.dispose();controller=create(options);return controller;},sync(){controller?.sync();}};
})();
