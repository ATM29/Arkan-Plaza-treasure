/* Shared pre-game phase: the host recording ends before the shared clock starts.
 * Player playback is optional/local; the host is the common release authority. */
(()=>{
 'use strict';
 function boot(){
  const $=id=>document.getElementById(id),root=$('openingStory'),panel=$('storyPanel'),audio=$('storyAudio');
  if(!root||!panel||!audio)return;
  const doneKey='arkan_opening_story_complete';
  let state={},key='',offered=false,request=0,memoryDone='',finishing=false,clockOffset=0;
  const active=()=>state.intro?.state==='narrating'&&!state.startedAt;
  const allowed=()=>state.host?!!state.hostReady:!!state.team;
  const done=()=>{try{return localStorage.getItem(doneKey)===key||memoryDone===key;}catch{return memoryDone===key;}};
  const remember=()=>{memoryDone=key;try{localStorage.setItem(doneKey,key);}catch{}};
  const message=text=>{$('storyStatus').textContent=text;};
  function stop(){request++;audio.pause();$('storyPlay').disabled=false;}
  function collapse(){stop();panel.hidden=true;$('storyReplay').hidden=false;}
  function controls(){
   $('storySkip').hidden=active();
   $('storyHostFallback').hidden=!(active()&&state.host&&state.hostReady);
   $('storyFinish').hidden=!(active()&&state.host&&done());
   $('storyWaiting').hidden=!(active()&&!state.host);
   const remaining=Math.max(0,Math.ceil((Date.parse(state.intro?.started_at||'')+39000-(Date.now()+clockOffset))/1000));
   $('storyReadAloud').disabled=finishing||remaining>0;
   $('storyFinish').disabled=finishing;
  }
  function show(){
   if(!allowed()||state.broadcast||document.hidden)return false;
   root.hidden=false;panel.hidden=false;$('storyReplay').hidden=true;offered=true;
   $('storyPlay').textContent='▶ Play opening story';controls();message('Tap Play opening story to listen.');return true;
  }
  async function play(restart=false){
   if(!allowed()||state.broadcast||document.hidden||panel.hidden)return;
   const ticket=++request;$('storyPlay').disabled=true;
   if(!audio.getAttribute('src'))audio.src='audio/christmas-opening-en.mp3?v=christmas-tree-1';else if(audio.error)audio.load();
   if(restart||audio.ended){try{audio.currentTime=0;}catch{}}
   message('Loading the opening story…');
   try{await audio.play();}
   catch(error){
    if(ticket!==request||panel.hidden||document.hidden)return;
    if(error?.name==='NotAllowedError')message('Your phone needs a tap to play the story. Tap Play opening story. The clues stay locked until the host narration finishes.');
    else if(error?.name!=='AbortError'){message('The voice could not load. Read the story below or tap Play to retry.');$('storyTranscript').open=true;}
   }finally{if(ticket===request)$('storyPlay').disabled=false;}
  }
  async function finish(){
   if(!active()||!state.host||!state.hostReady||finishing)return;
   finishing=true;controls();message('Opening the hunt for all crews…');
   try{await state.complete(state.intro.id);}
   catch(error){message(error.message||'Could not start the hunt. Keep this page open and try again.');$('storyFinish').hidden=false;}
   finally{finishing=false;controls();}
  }
  function sync(next){
   const wasActive=active();state=next||{};if(Number.isFinite(state.now))clockOffset=state.now-Date.now();
   const nextKey=state.intro?.id||state.startedAt||'';
   if(key!==nextKey){stop();key=nextKey;offered=false;finishing=false;audio.removeAttribute('src');audio.load();panel.hidden=true;$('storyReplay').hidden=true;}
   if(!allowed()||!key||(state.finished&&!state.host)){stop();root.hidden=true;return;}
   if(state.broadcast){stop();root.hidden=true;panel.hidden=true;return;}
   root.hidden=false;controls();
   if(wasActive&&!active()){collapse();}
   if(active()){
    if(!offered){
     offered=true;show();
     if(done()){
      message(state.host?'Story finished. Start all crews together.':'Story finished. Waiting for the host to start every crew together.');
      if(state.host)finish();
     }else{let autoplay=state.host;try{autoplay=autoplay||localStorage.getItem('arkan_sound')!=='off';}catch{autoplay=true;}if(autoplay)play();}
    }
    // Restore the panel after an interruption without resuming playback.
    if(panel.hidden)show();
   }else if(state.startedAt){
    if(!offered){offered=true;panel.hidden=true;$('storyReplay').hidden=false;}
   }else{root.hidden=true;stop();}
  }
  $('storyPlay').onclick=()=>{if(!audio.paused&&!audio.ended)audio.pause();else play();};
  $('storySkip').onclick=()=>{if(!active())collapse();};
  $('storyReplay').onclick=()=>{if(show())play(true);};
  $('storyFinish').onclick=finish;
  $('storyReadAloud').onclick=()=>{if(confirm('Have you read the whole opening story aloud to everyone? Start all crews together now?'))finish();};
  audio.addEventListener('play',()=>{if(!allowed()||state.broadcast||panel.hidden||document.hidden)stop();});
  audio.addEventListener('playing',()=>{if(!allowed()||state.broadcast||panel.hidden||document.hidden){stop();return;}$('storyPlay').textContent='Pause narration';message('The opening story is playing.');});
  audio.addEventListener('pause',()=>{if(!panel.hidden&&!audio.ended){$('storyPlay').textContent='Resume narration';message('Narration paused. Tap play to continue.');}});
  audio.addEventListener('ended',()=>{
   remember();controls();
   if(active()){
    if(state.host)finish();else message('Story finished. Waiting for the host to start every crew together.');
   }else collapse();
  });
  audio.addEventListener('error',()=>{if(!audio.getAttribute('src')||panel.hidden)return;message('The voice could not load. Read the story below or tap Play to retry.');$('storyTranscript').open=true;$('storyPlay').disabled=false;});
  document.addEventListener('play',event=>{if(event.target!==audio&&event.target.matches?.('video,audio'))stop();},true);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});addEventListener('pagehide',stop);
  setInterval(()=>{if(active()&&!root.hidden)controls();},1000);
  globalThis.ArkanOpeningStory={sync,focus(){if(!root.hidden){root.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'start'});$('storyPlay').focus({preventScroll:true});}},resume(){if(active()&&allowed()&&show()&&audio.paused&&!done())play();}};document.dispatchEvent(new Event('arkan:story-ready'));
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
