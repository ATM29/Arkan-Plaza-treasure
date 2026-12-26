/* Text-only crew ↔ host conversations. Separate from game rendering/scoring.
 * Scoped RPCs only; no browser table access. Self-selected crews are not secure
 * player identities: use for event coordination, never confidential information.
 */
(()=>{
 'use strict';
 function create({snapshot,rpc,env=globalThis}){
  const doc=env.document,root=doc.createElement('div');root.id='crewChat';
  root.innerHTML=`<button type="button" id="chatLaunch" aria-haspopup="dialog" aria-controls="chatDialog" aria-expanded="false" hidden>💬 <span>Crew chat</span> <span id="chatUnread" hidden>●</span></button>
  <div id="chatOverlay" hidden><section id="chatDialog" role="dialog" aria-modal="true" aria-labelledby="chatTitle" tabindex="-1">
   <header class="chat-head"><div><h2 id="chatTitle">Crew ↔ host chat</h2><p>Visible to this crew and hosts. For game coordination only, not sensitive details.</p></div><button type="button" id="chatClose" aria-label="Close chat">×</button></header>
   <div id="chatRooms" aria-label="Crew conversations"></div><p id="chatRoomName"></p>
   <p id="chatStatus" role="status" aria-live="polite"></p><button type="button" id="chatOlder" hidden>Load older messages</button>
   <div id="chatMessages" role="log" aria-label="Conversation messages" aria-live="polite" aria-relevant="additions" tabindex="0"></div>
   <button type="button" id="chatNew" hidden>New messages below ↓</button>
   <form id="chatForm"><label for="chatText">Message to crew / hosts</label><textarea id="chatText" rows="2" dir="auto" placeholder="Write a message…"></textarea>
   <div class="chat-compose-foot"><small id="chatCount">0 / 1000</small><button type="submit" id="chatSend">Send message</button></div>
   <p class="chat-note">Text only. Updates while this page is open. Failed messages stay as drafts; retry to send.</p></form>
  </section></div>`;
  doc.body.appendChild(root);
  const $=id=>root.querySelector('#'+id),storage=env.localStorage;
  const read=(k,d)=>{try{return JSON.parse(storage.getItem(k))??d;}catch{return d;}};
  const write=(k,v)=>{try{storage.setItem(k,JSON.stringify(v));}catch{}};
  const token=()=>Array.from(env.crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  const uuid=v=>/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(v||'');
  let ctx='',generation=0,session=null,connecting=false,fetching=false,sending=false,opened=false,selected=null,disposed=false,roomStats=[],retryAfter=0,status='',previousFocus;
  const histories=new Map(),drafts=new Map(),pending=new Map(),seen=new Map();
  const key=tid=>`${session?.role||'crew'}:${tid}`;
  const draftKey=tid=>'ght_chat_draft:'+key(tid);
  const messages=()=>histories.get(key(selected))||[];
  const lastSeen=tid=>{const k=key(tid);if(!seen.has(k))seen.set(k,Number(read('ght_chat_seen:'+k,0))||0);return seen.get(k);};
  const hasUnread=tid=>Number(roomStats.find(r=>r.team_id===tid)?.last_other_seq||0)>lastSeen(tid);
  const atEnd=()=>$('chatMessages').scrollTop+$('chatMessages').clientHeight>=$('chatMessages').scrollHeight-48;
  function notice(text){status=text;$('chatStatus').textContent=text;}
  function saveDraft(){if(!selected||!session)return;drafts.set(key(selected),$('chatText').value);if(session.role==='crew')write(draftKey(selected),$('chatText').value);}
  function restoreDraft(){const k=key(selected);$('chatText').value=drafts.has(k)?drafts.get(k):(session?.role==='crew'?read(draftKey(selected),''):'');updateCount();}
  function updateCount(){$('chatCount').textContent=`${[...$('chatText').value].length} / 1000`;}
  function markRead(){
   if(!opened||doc.hidden||!selected||!atEnd())return;
   const rows=messages(),n=rows.length?Number(rows.at(-1).seq):0;
   if(n>lastSeen(selected)){seen.set(key(selected),n);write('ght_chat_seen:'+key(selected),n);}
   badges();
  }
  function badges(){
   $('chatUnread').hidden=!roomStats.some(r=>hasUnread(r.team_id));
   $('chatLaunch').setAttribute('aria-label',$('chatUnread').hidden?'Open crew chat':'Open crew chat — unread messages');
   for(const b of $('chatRooms').querySelectorAll('button')){b.querySelector('.chat-dot').hidden=!hasUnread(b.dataset.team);b.setAttribute('aria-pressed',String(b.dataset.team===selected));}
  }
  function rooms(){
   const s=snapshot(),host=session?.role==='host';$('chatRooms').hidden=!host;
   const sig=JSON.stringify((s.teams||[]).map(t=>[t.id,t.name]));
   if($('chatRooms').dataset.rooms!==sig){
    $('chatRooms').dataset.rooms=sig;$('chatRooms').replaceChildren();
    for(const t of s.teams||[]){const b=doc.createElement('button');b.type='button';b.dataset.team=t.id;
     const label=doc.createElement('span');label.textContent=t.name;b.appendChild(label);
     const dot=doc.createElement('span');dot.className='chat-dot';dot.textContent=' ●';dot.setAttribute('aria-label','Unread messages');b.appendChild(dot);
     b.onclick=()=>switchRoom(t.id);$('chatRooms').appendChild(b);
    }
   }
   $('chatRoomName').textContent=(s.teams||[]).find(t=>t.id===selected)?.name||'';badges();
  }
  function controls(){const ready=!!session&&!sending;
   $('chatText').disabled=!ready;$('chatSend').disabled=!ready;$('chatSend').textContent=sending?'Sending…':'Send message';
   $('chatOlder').disabled=fetching;$('chatRooms').querySelectorAll('button').forEach(b=>b.disabled=sending);
  }
  function renderMessages(scroll=false){
   const list=$('chatMessages'),top=list.scrollTop,height=list.scrollHeight;
   const rows=messages(),sig=JSON.stringify(rows.map(m=>m.id));
   if(list.dataset.messages!==sig){
    list.dataset.messages=sig;
    const wanted=new Set(rows.map(m=>m.id));
    for(const child of [...list.children])if(!wanted.has(child.dataset.messageId))child.remove();
    if(!rows.length){const p=doc.createElement('p');p.className='chat-empty';p.textContent='No messages yet. Say hello to the hosts!';list.appendChild(p);}
    for(const [index,m] of rows.entries()){
     if(list.children[index]?.dataset.messageId===m.id)continue;
     const item=doc.createElement('article');item.className='chat-message '+(m.sender_role==='host'?'chat-from-host':'');item.dataset.messageId=m.id;
     const meta=doc.createElement('div');meta.className='chat-meta';
     const author=doc.createElement('b');author.textContent=m.sender_name;if(m.sender_role!=='host'&&m.sender_name!=='Crew member'){author.setAttribute('translate','no');author.dir='auto';}
     const time=doc.createElement('time');time.dateTime=m.created_at;time.setAttribute('translate','no');
     const d=new Date(m.created_at);time.textContent=Number.isFinite(+d)?d.toLocaleString(doc.documentElement.lang==='ar'?'ar-EG':'en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'';
     meta.append(author,time);const body=doc.createElement('p');body.textContent=m.body;body.dir='auto';body.setAttribute('translate','no');item.append(meta,body);list.insertBefore(item,list.children[index]||null);
    }
   }
   if(scroll)list.scrollTop=list.scrollHeight;else list.scrollTop=top;
   $('chatOlder').hidden=rows.length<100;
   $('chatNew').hidden=atEnd()||!hasUnread(selected);markRead();
   return {top,height};
  }
  async function call(name,args){
   let timer;
   try{const {data,error}=await Promise.race([Promise.resolve(rpc(name,args)),new Promise((_,reject)=>{timer=env.setTimeout(()=>reject(Error('Chat connection timed out')),12000);})]);
    if(error||data?.error||!data)throw Error(error?.message||data?.error||'Chat connection failed');return data;
   }finally{env.clearTimeout(timer);}
  }
  function close(){saveDraft();opened=false;$('chatOverlay').hidden=true;$('chatLaunch').setAttribute('aria-expanded','false');previousFocus?.focus?.({preventScroll:true});}
  function reset(next){
   if(opened)close();generation++;ctx=next;session=null;connecting=false;fetching=false;sending=false;selected=null;roomStats=[];retryAfter=0;histories.clear();drafts.clear();pending.clear();$('chatMessages').replaceChildren();$('chatMessages').dataset.messages='';$('chatText').value='';notice('');controls();
  }
  async function connectCrew(s,g){
   connecting=true;const player=uuid(s.player)?s.player:null,k='ght_chat_session:'+s.team+':'+(player||'guest');
   let secret=read(k,null);if(!/^[0-9a-f]{64}$/.test(secret||'')){secret=token();write(k,secret);}
   try{
    const data=await call('open_crew_chat',{p_token:secret,p_team:s.team,p_player:player});
    if(disposed||g!==generation)return;
    session={...data,token:secret};selected=s.team;retryAfter=0;notice('');rooms();restoreDraft();controls();void poll();
   }catch(e){if(g!==generation)return;notice(e.message==='Chat session expired'?'Chat session expired. Reconnecting…':'Chat is offline or not set up yet. Your draft is kept.');if(e.message==='Chat session expired')write(k,null);retryAfter=Date.now()+6000;}
   finally{if(g===generation){connecting=false;controls();}}
  }
  async function authorizeHost(pin){
   const s=snapshot();if(!s.enabled)return;
   sync();const g=generation,secret=token();connecting=true;
   try{const data=await call('open_crew_chat',{p_token:secret,p_host_pin:pin});if(g!==generation||disposed)return;
    session={...data,token:secret};selected=snapshot().teams?.[0]?.id||null;retryAfter=0;notice('');rooms();restoreDraft();controls();void poll();
   }catch{if(g===generation)notice('Could not connect host chat. Lock and unlock host controls to retry.');}
   finally{if(g===generation){connecting=false;controls();}}
  }
  async function poll(before=null){
   if(disposed||!session||fetching||doc.hidden)return;
   const s=snapshot();if(!s.enabled)return;
   fetching=true;controls();const g=generation,tid=selected,sec=session.token,history=before!==null;
   const bottom=atEnd(),top=$('chatMessages').scrollTop,height=$('chatMessages').scrollHeight;
   try{
    const data=await call('read_crew_chat',{p_token:sec,p_team:opened?tid:(session.role==='crew'?s.team:null),p_before:history?before:(opened?null:0)});
    if(disposed||g!==generation||tid!==selected)return;
    roomStats=data.rooms||[];
    if(opened){let rows=messages();const fresh=data.messages||[];
     // After a long disconnect, discard a disconnected cached window; older
     // history remains reachable from the newest contiguous 100-message page.
     if(!history&&fresh.length===100&&rows.length&&!fresh.some(m=>rows.some(r=>r.id===m.id)))rows=[];
     const merged=new Map(rows.map(m=>[m.id,m]));for(const m of fresh)merged.set(m.id,m);
     histories.set(key(tid),[...merged.values()].sort((a,b)=>Number(a.seq)-Number(b.seq)));
     renderMessages(!history&&bottom);
     if(history)$('chatMessages').scrollTop=top+($('chatMessages').scrollHeight-height);
     if(history&&fresh.length<100)$('chatOlder').hidden=true;
    }
    if(!sending)notice('Connected — updates every few seconds');rooms();badges();
   }catch(e){if(g===generation){notice('Chat is offline or not set up yet. Your draft is kept.');if(e.message==='Chat session expired'){session=null;retryAfter=Date.now()+6000;}}}
   finally{if(g===generation){fetching=false;controls();}}
  }
  function switchRoom(tid){
   if(sending||!session||!(snapshot().teams||[]).some(t=>t.id===tid)||session.role!=='host')return;
   saveDraft();selected=tid;restoreDraft();rooms();renderMessages(true);void poll();
  }
  function open(){
   sync();previousFocus=doc.activeElement;opened=true;$('chatOverlay').hidden=false;$('chatLaunch').setAttribute('aria-expanded','true');rooms();restoreDraft();renderMessages(true);controls();$('chatClose').focus();void poll();
  }
  async function send(event){
   event?.preventDefault();if(sending||!session||!selected)return;
   const body=$('chatText').value.trim();if(!body||[...body].length>1000){notice('Write a message between 1 and 1000 characters');return;}
   saveDraft();const k=key(selected),pk='ght_chat_pending:'+k+':'+session.session_id,prior=pending.get(k)||(session.role==='crew'?read(pk,null):null),p=prior?.body===body&&uuid(prior.id)?prior:{id:env.crypto.randomUUID(),body};pending.set(k,p);if(session.role==='crew')write(pk,p);
   sending=true;controls();notice('Sending…');const g=generation,tid=selected;
   try{
    await call('send_crew_chat',{p_token:session.token,p_id:p.id,p_body:p.body,p_team:tid});
    if(disposed||g!==generation)return;
    pending.delete(k);drafts.set(k,'');if(session.role==='crew'){write(pk,null);write(draftKey(tid),'');}$('chatText').value='';updateCount();notice('Message sent');
    await poll();
   }catch(e){if(g===generation)notice(e.message==='Please wait a minute before sending more messages'?e.message:'Message not confirmed. Your draft is kept. Retry to send safely.');}
   finally{if(g===generation){sending=false;controls();}}
  }
  function sync(){
   if(disposed)return;const s=snapshot(),host=!!s.host,eligible=s.loaded&&s.enabled&&(host||s.team)&&(!s.hostPage||host);
   const next=eligible?`${host?'host':'crew'}:${host?'':s.team+':'+(s.player||'')}`:'';
   if(next!==ctx)reset(next);$('chatLaunch').hidden=!eligible;
   if(!eligible)return;
   if(host&&!session&&!connecting)notice('Unlock host controls again to connect chat.');
   if(!host&&!session&&!connecting&&Date.now()>=retryAfter)void connectCrew(s,generation);
   if(session){if(!selected)selected=host?s.teams?.[0]?.id:s.team;rooms();}
  }
  function keydown(e){
   if(!opened)return;if(e.key==='Escape'){e.preventDefault();close();return;}
   if(e.key==='Tab'){
    const nodes=[...$('chatDialog').querySelectorAll('button:not([disabled]),textarea:not([disabled]),[tabindex="0"]')].filter(n=>!n.hidden&&n.offsetParent!==null);
    if(!nodes.length)return;const first=nodes[0],last=nodes.at(-1);
    if(e.shiftKey&&doc.activeElement===first){e.preventDefault();last.focus();}else if(!e.shiftKey&&doc.activeElement===last){e.preventDefault();first.focus();}
   }
  }
  $('chatLaunch').onclick=open;$('chatClose').onclick=close;$('chatOverlay').onclick=e=>{if(e.target===$('chatOverlay'))close();};
  $('chatForm').onsubmit=send;$('chatText').oninput=()=>{if([...$('chatText').value].length>1000)$('chatText').value=[...$('chatText').value].slice(0,1000).join('');updateCount();saveDraft();};
  $('chatOlder').onclick=()=>{if(messages().length)void poll(messages()[0].seq);};
  $('chatNew').onclick=()=>{renderMessages(true);};$('chatMessages').onscroll=()=>{markRead();$('chatNew').hidden=atEnd()||!hasUnread(selected);};
  const visible=()=>{if(!doc.hidden){sync();void poll();}},language=()=>{if(opened){const bottom=atEnd();$('chatMessages').replaceChildren();$('chatMessages').dataset.messages='';renderMessages(bottom);}};
  const storageChange=e=>{if(e.key?.startsWith('ght_chat_seen:')){seen.clear();badges();}};
  doc.addEventListener('keydown',keydown);doc.addEventListener('visibilitychange',visible);doc.addEventListener('arkan:language',language);env.addEventListener('online',visible);env.addEventListener('storage',storageChange);
  const timer=env.setInterval(()=>{sync();if(!doc.hidden)void poll();},3000);sync();
  return {sync,authorizeHost,dispose(){disposed=true;generation++;env.clearInterval(timer);doc.removeEventListener('keydown',keydown);doc.removeEventListener('visibilitychange',visible);doc.removeEventListener('arkan:language',language);env.removeEventListener('online',visible);env.removeEventListener('storage',storageChange);root.remove();}};
 }
 let controller;
 globalThis.ArkanCrewChat={create,start(options){controller?.dispose();controller=create(options);return controller;},sync(){controller?.sync();},authorizeHost(pin){return controller?.authorizeHost(pin);}};
})();
