/* One opening narration per hunt/device. Native audio, lazy same-origin media,
 * non-blocking transcript and replay. Never changes gameplay or database state. */
(()=>{
 'use strict';
 function boot(){
  const $=id=>document.getElementById(id),root=$('openingStory'),panel=$('storyPanel'),audio=$('storyAudio');
  if(!root||!panel||!audio)return;
  const seenKey='arkan_opening_story_seen',pendingKey='arkan_story_start_pending';
  let state={},token='',crew=null,offered=false,sawWaiting=false,autoAllowed=false,request=0,memorySeen='';
  const eligible=()=>!!(state.startedAt&&state.team&&!state.host&&!state.finished);
  const readSeen=()=>{try{return localStorage.getItem(seenKey)||memorySeen;}catch{return memorySeen;}};
  const remember=()=>{memorySeen=token;try{localStorage.setItem(seenKey,token);}catch{}};
  const message=text=>{$('storyStatus').textContent=text;};
  function stop(){request++;audio.pause();$('storyPlay').disabled=false;}
  function hidePanel(markSeen){
   if(markSeen)remember();stop();panel.hidden=true;$('storyReplay').hidden=false;
  }
  function show(){
   if(!eligible()||state.broadcast||document.hidden)return false;
   root.hidden=false;panel.hidden=false;$('storyReplay').hidden=true;offered=true;
   $('storyPlay').textContent='▶ Play opening story';
   message('Tap Play opening story to listen.');return true;
  }
  async function play(restart=false){
   if(!eligible()||state.broadcast||document.hidden||panel.hidden)return;
   const ticket=++request,key=token;$('storyPlay').disabled=true;
   if(!audio.getAttribute('src'))audio.src='audio/christmas-opening-en.mp3';
   else if(audio.error)audio.load();
   if(restart||audio.ended){try{audio.currentTime=0;}catch{}}
   message('Loading the opening story…');
   try{await audio.play();}
   catch(error){
    if(ticket!==request||key!==token||panel.hidden||document.hidden)return;
    if(error?.name==='NotAllowedError')message('Your phone needs a tap to play the story. Tap Play opening story, or continue to the hunt.');
    else if(error?.name!=='AbortError'){
     message('The voice could not load. Read the story below or tap Play to retry.');$('storyTranscript').open=true;
    }
   }finally{if(ticket===request)$('storyPlay').disabled=false;}
  }
  function sync(next){
   state=next||{};
   if(!state.startedAt&&state.team&&!state.host)sawWaiting=true;
   if(token!==(state.startedAt||'')||crew!==state.team){
    stop();token=state.startedAt||'';crew=state.team;offered=false;
    autoAllowed=sawWaiting&&!!token;
    if(token)sawWaiting=false;
    try{if(token&&sessionStorage.getItem(pendingKey)===token){autoAllowed=true;sessionStorage.removeItem(pendingKey);}}catch{}
    audio.removeAttribute('src');audio.load();panel.hidden=true;$('storyReplay').hidden=true;
   }
   if(!eligible()){stop();root.hidden=true;return;}
   if(state.broadcast){stop();root.hidden=true;panel.hidden=true;offered=true;autoAllowed=false;return;}
   root.hidden=false;
   if(!offered){
    offered=true;
    if(readSeen()===token||state.inProgress){panel.hidden=true;$('storyReplay').hidden=false;return;}
    if(show()){
     // Only a live start/join handoff may attempt autoplay. Existing games on
     // first visit show a tap prompt; explicit website mute is respected too.
     let muted=false;try{muted=localStorage.getItem('arkan_sound')==='off';}catch{}
     if(autoAllowed&&!muted)play();
    }
   }else if(panel.hidden)$('storyReplay').hidden=false;
  }
  $('storyPlay').onclick=()=>{if(!audio.paused&&!audio.ended){audio.pause();return;}play();};
  $('storySkip').onclick=()=>hidePanel(true);
  $('storyReplay').onclick=()=>{if(show())play(true);};
  audio.addEventListener('play',()=>{
   if(!eligible()||state.broadcast||panel.hidden||document.hidden){stop();return;}
  });
  audio.addEventListener('playing',()=>{
   if(!eligible()||state.broadcast||panel.hidden||document.hidden){stop();return;}
   remember();$('storyPlay').textContent='Pause narration';message('The opening story is playing.');
  });
  audio.addEventListener('pause',()=>{
   if(!panel.hidden&&!audio.ended){$('storyPlay').textContent='Resume narration';message('Narration paused. Tap play to continue.');}
  });
  audio.addEventListener('ended',()=>{remember();hidePanel(false);});
  audio.addEventListener('error',()=>{
   if(!audio.getAttribute('src')||panel.hidden)return;
   message('The voice could not load. Read the story below or tap Play to retry.');$('storyTranscript').open=true;$('storyPlay').disabled=false;
  });
  document.addEventListener('play',event=>{
   if(event.target!==audio&&event.target.matches?.('video,audio'))stop();
  },true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  addEventListener('pagehide',stop);
  globalThis.ArkanOpeningStory={sync};
  document.dispatchEvent(new Event('arkan:story-ready'));
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
