/* Presentation only. The media clock drives every chapter/caption; no timers,
 * animation events or local visual completion can start or modify the hunt. */
(()=>{
 'use strict';
 function boot(){
  const $=id=>document.getElementById(id),audio=$('storyAudio'),stage=$('storyStage');
  if(!audio||!stage)return;
  const scenes=[
   [0,'arrival','A Christmas visit','Santa stopped at Arkan Plaza for a Christmas visit.'],
   [4.709,'elf','A mischievous little elf','While he was checking his list, a mischievous elf hid his Golden Goblet'],
   [10.168,'letters','Twelve letters, scattered','and scattered twelve letters around the plaza!'],
   [13.624,'crews','One very merry mission','All Christmas teams must follow the festive clues, complete the performance dares, and recover the letters.'],
   [22.264,'workshop','The Head Elf is waiting','After the first six stops, the Head Elf will test you at the Elf Workshop Challenge.'],
   [28.428,'trail','Six more stops. One last word.','Six final stops lead to the last word.'],
   [32.252,'finale','Bring the magic back','Return to the Christmas tree, name Santa’s missing goblet, and save the Christmas celebration!']
  ];
  const art=[...stage.querySelectorAll('[data-story-scene]')],motion=matchMedia('(prefers-reduced-motion: reduce)');
  let frame=0,chapter=-1,percent=-1,buffering=false;
  const visible=()=>!document.hidden&&!$('openingStory').hidden&&!$('storyPanel').hidden;
  const playing=()=>visible()&&!buffering&&!audio.paused&&!audio.ended&&!audio.seeking&&audio.readyState>=3;
  function draw(){
   const time=Number.isFinite(audio.currentTime)?audio.currentTime:0;
   let index=0;for(let i=1;i<scenes.length;i++)if(time>=scenes[i][0])index=i;
   if(index!==chapter){
    chapter=index;const [,id,title,caption]=scenes[index];stage.dataset.scene=id;
    art.forEach(g=>g.classList.toggle('is-current',g.dataset.storyScene===id));
    $('storySceneTitle').textContent=title;$('storyCaption').textContent=caption;
    $('storyChapter').textContent=`Chapter ${index+1} of ${scenes.length}`;
   }
   const duration=Number.isFinite(audio.duration)&&audio.duration>0?audio.duration:39.52;
   const next=Math.min(100,Math.max(0,Math.floor(time/duration*100)));
   if(next!==percent){percent=next;$('storyProgressFill').style.width=next+'%';$('storyProgress').setAttribute('aria-valuenow',String(next));}
   stage.classList.toggle('is-playing',playing()&&!motion.matches);
  }
  function cancel(){if(frame)cancelAnimationFrame(frame);frame=0;}
  function loop(){frame=0;draw();if(playing()&&!motion.matches)frame=requestAnimationFrame(loop);}
  function update(){cancel();draw();if(playing()&&!motion.matches)frame=requestAnimationFrame(loop);}
  function sound(){
   $('storySound').setAttribute('aria-pressed',String(audio.muted));
   $('storySound').textContent=audio.muted?'Unmute story voice':'Mute story voice';
  }
  $('storySound').onclick=()=>{audio.muted=!audio.muted;};
  audio.addEventListener('volumechange',sound);
  audio.addEventListener('waiting',()=>{buffering=true;update();});
  audio.addEventListener('playing',()=>{buffering=false;update();});
  audio.addEventListener('emptied',()=>{buffering=false;});
  for(const name of ['pause','seeking','seeked','ended','emptied','loadedmetadata','error','timeupdate'])audio.addEventListener(name,update);
  document.addEventListener('visibilitychange',update);addEventListener('pagehide',()=>{cancel();stage.classList.remove('is-playing');});
  // CSS preference changes never reset the scene or media position.
  if(motion.addEventListener)motion.addEventListener('change',update);else motion.addListener?.(update);
  // Polls/language switches may hide or reveal the existing panel, never replace it.
  new MutationObserver(update).observe($('openingStory'),{attributes:true,attributeFilter:['hidden']});
  new MutationObserver(update).observe($('storyPanel'),{attributes:true,attributeFilter:['hidden']});
  draw();sound();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
