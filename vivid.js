/* Touch-first, compositor-only motion. No DOM replacement, gameplay writes,
 * delayed actions or navigation interception. Static content is always visible. */
(()=>{
 'use strict';
 const preference=matchMedia('(prefers-reduced-motion: reduce)');
 const active=new Set(),running=new WeakMap(),celebrations=new Set(),seen=new Set();
 const ease='cubic-bezier(.22,1,.36,1)';
 let navigationHint={at:0,direction:0};
 function animate(element,frames,options={}){
  if(preference.matches||!element?.isConnected||typeof element.animate!=='function')return null;
  running.get(element)?.cancel();
  const a=element.animate(frames,{duration:420,easing:ease,...options});
  active.add(a);running.set(element,a);
  const done=()=>{active.delete(a);if(running.get(element)===a)running.delete(element);};
  a.finished.then(done,done);return a;
 }
 function enter(element,delay=0,direction=0){
  const start=direction?`translate3d(${direction*42}px,8px,0)`:'translate3d(0,26px,0)';
  return animate(element,[{opacity:.2,transform:start},{opacity:1,transform:'translate3d(0,0,0)'}],{delay,duration:480});
 }
 function tap(element,event){
  if(preference.matches)return;
  animate(element,[{transform:'scale(1)'},{transform:'scale(.955)',offset:.32},{transform:'scale(1.015)',offset:.76},{transform:'scale(1)'}],{duration:290});
  // A separate visual-only layer never changes the button's children or label.
  const rect=element.getBoundingClientRect();if(!rect.width||!rect.height)return;
  const ring=document.createElement('span');ring.className='touch-ring';ring.setAttribute('aria-hidden','true');
  ring.style.left=((event.detail?event.clientX:rect.left+rect.width/2))+'px';
  ring.style.top=((event.detail?event.clientY:rect.top+rect.height/2))+'px';
  document.body.appendChild(ring);celebrations.add(ring);
  const a=animate(ring,[{opacity:.6,transform:'translate(-50%,-50%) scale(.3)'},{opacity:0,transform:'translate(-50%,-50%) scale(3.3)'}],{duration:430});
  const remove=()=>{ring.remove();celebrations.delete(ring);};if(a)a.finished.then(remove,remove);else remove();
 }
 function celebrate(type){
  if(preference.matches||document.hidden||document.querySelector('#broadcastLayer:not([hidden])'))return;
  const letter=document.querySelector('#revealOv .big');
  const target=type==='letter'?letter:document.querySelector('#screen .stamp,#screen h1');
  if(target)animate(target,[{transform:'scale(.72) rotate(-5deg)'},{transform:'scale(1.13) rotate(3deg)',offset:.65},{transform:'scale(1) rotate(0deg)'}],{duration:650});
  if(!['letter','complete','finish'].includes(type))return;
  const rect=target?.getBoundingClientRect(),x=rect?rect.left+rect.width/2:innerWidth/2;
  const y=rect?Math.min(rect.top+rect.height/2,innerHeight*.6):innerHeight*.35;
  const layer=document.createElement('div');layer.className='celebration';layer.setAttribute('aria-hidden','true');document.body.appendChild(layer);celebrations.add(layer);
  const animations=[];
  for(let i=0;i<(type==='finish'?16:10);i++){
   const star=document.createElement('i'),angle=i*Math.PI*2/(type==='finish'?16:10),distance=55+(i%3)*24;
   star.style.left=x+'px';star.style.top=y+'px';star.style.background=['#ffca54','#50d0aa','#f37d9b'][i%3];layer.appendChild(star);
   const a=animate(star,[{opacity:1,transform:'translate(-50%,-50%) scale(.4)'},{opacity:0,transform:`translate(calc(-50% + ${Math.cos(angle)*distance}px),calc(-50% + ${Math.sin(angle)*distance}px)) rotate(${i*45}deg) scale(1.1)`}],{duration:650+(i%3)*75});
   if(a)animations.push(a.finished.catch(()=>{}));
  }
  Promise.all(animations).then(()=>{layer.remove();celebrations.delete(layer);});
 }
 function boot(){
  document.documentElement.classList.add('motion-enhanced');
  const bar=document.querySelector('.language-switch');
  const measure=()=>{if(bar)document.documentElement.style.setProperty('--language-height',bar.getBoundingClientRect().height+'px');};
  measure();
  if(bar&&typeof ResizeObserver!=='undefined')new ResizeObserver(measure).observe(bar);
  else addEventListener('resize',measure,{passive:true});
  // Finite page entrances are visible on touchscreens, not just on hover.
  const home=document.querySelector('.holiday-home .card');
  if(home){enter(home);[...home.children].slice(0,9).forEach((el,i)=>enter(el,25+i*28));}
  else{
   document.querySelectorAll('.wrap > header,.christmas-banner').forEach(el=>enter(el));
   document.querySelectorAll('.wrap > .card').forEach((el,i)=>enter(el,Math.min(i*65,195)));
  }
  document.addEventListener('click',event=>{
   if(!event.isTrusted)return;
   const target=event.target instanceof Element?event.target.closest('button,a.btn,summary,.teamcard'):null;
   if(!target||target.matches(':disabled,[aria-disabled="true"]'))return;
   if(target.closest('nav.bot')){
    const current=document.querySelector('nav.bot button.on');
    navigationHint={at:performance.now(),direction:current&&target!==current?(target.getBoundingClientRect().left>current.getBoundingClientRect().left?1:-1):0};
   }
   tap(target,event);
  },true);
  const screen=document.getElementById('screen');
  const viewKey=()=>screen?[
   screen.querySelector('.stopnum')?.textContent,
   [...screen.querySelectorAll('h1,h2')].slice(0,2).map(e=>e.textContent).join('/'),
   screen.querySelector('.act-badge')?.textContent,screen.querySelector('input')?.id,
   screen.querySelector('.qlabel')?.textContent,screen.querySelector('.qtext')?.textContent
  ].join('|'):'';
  let previous=viewKey();
  if(screen)new MutationObserver(()=>{
   const next=viewKey();if(next===previous)return;previous=next;
   const direction=performance.now()-navigationHint.at<550?navigationHint.direction:0;
   enter(screen.firstElementChild,0,direction);
   const accent=screen.querySelector('.riddle,.gcard,.qtext');
   if(accent)enter(accent,65,direction);
  }).observe(screen,{childList:true});
  document.addEventListener('arkan:language',()=>{previous=viewKey();measure();});
  // Move the active tab highlight itself, in either LTR or RTL. Buttons retain
  // their original handlers, labels, focus and hit areas.
  const nav=document.querySelector('nav.bot');
  if(nav){
   const marker=document.createElement('span');marker.className='tab-marker';marker.setAttribute('aria-hidden','true');nav.appendChild(marker);nav.classList.add('motion-nav');
   const position=()=>{
    const selected=nav.querySelector('button.on:not([style*="display: none"])');
    if(!selected||!selected.getBoundingClientRect().width){marker.hidden=true;return;}
    // Layout metrics ignore the temporary press scale on the selected button.
    marker.hidden=false;
    marker.style.width=selected.offsetWidth+'px';marker.style.transform=`translateX(${selected.offsetLeft}px)`;
   };
   // Observe buttons only: marker style writes must not trigger this observer.
   const watcher=new MutationObserver(position);
   nav.querySelectorAll('button').forEach(b=>watcher.observe(b,{attributes:true,attributeFilter:['class','style']}));
   if(typeof ResizeObserver!=='undefined')new ResizeObserver(position).observe(nav);
   document.addEventListener('arkan:language',position);position();
  }
  const score=document.getElementById('scoreVal');
  if(score){
   let last=score.textContent;
   new MutationObserver(()=>{
    const next=score.textContent;
    if(next!==last&&Number.isFinite(Number(next))&&Number.isFinite(Number(last)))animate(score,[{transform:'scale(1)',color:'#ffe8a3'},{transform:'scale(1.2)',color:'#fff'},{transform:'scale(1)',color:'#ffe8a3'}],{duration:520});
    last=next;
   }).observe(score,{subtree:true,childList:true,characterData:true});
  }
  // Newly loaded roster/leaderboard rows enter once. Identical polling rebuilds
  // remain still, rather than replaying an animation every few seconds.
  for(const id of ['teams','leaderboard','feed']){
   const list=document.getElementById(id);if(!list)continue;let signature='';
   const reveal=()=>{
    const rows=[...list.querySelectorAll(':scope > .team,:scope > .ev')];
    const next=rows.map(el=>el.querySelector('.name,.tname,.who')?.textContent||'').join('|');
    if(!next||next===signature)return;signature=next;rows.slice(0,6).forEach((el,i)=>enter(el,i*45));
   };
   new MutationObserver(reveal).observe(list,{childList:true});reveal();
   document.addEventListener('arkan:language',()=>{signature=[...list.querySelectorAll(':scope > .team,:scope > .ev')].map(el=>el.querySelector('.name,.tname,.who')?.textContent||'').join('|');});
  }
  document.addEventListener('toggle',event=>{
   const details=event.target;if(details.tagName!=='DETAILS'||!details.open)return;
   [...details.children].filter(el=>el.tagName!=='SUMMARY').slice(0,8).forEach((el,i)=>enter(el,i*16));
  },true);
  if(typeof IntersectionObserver!=='undefined'){
   const observer=new IntersectionObserver(entries=>entries.forEach(entry=>{
    if(!entry.isIntersecting)return;observer.unobserve(entry.target);
    if(entry.boundingClientRect.top>innerHeight*.7)enter(entry.target);
   }),{threshold:.04});
   document.querySelectorAll('.wrap > .card,.grid > .card').forEach(el=>observer.observe(el));
  }
  document.addEventListener('arkan:feedback',event=>{
   const {type,key}=event.detail||{};
   if(key){const id=type+':'+key;if(seen.has(id))return;seen.add(id);if(seen.size>160)seen.delete(seen.values().next().value);}
   if(['letter','complete','finish'].includes(type))celebrate(type);
   if(type==='correct')animate(document.querySelector('#screen .qtext'),[{transform:'scale(1)'},{transform:'scale(1.025)'},{transform:'scale(1)'}],{duration:300});
  });
  // Delight is opt-in and finite. No game writes, synthetic navigation,
  // autoplay, perpetual particles, or touchmove handlers.
  const stage=document.querySelector('.holiday-home .card,.album-cover,.christmas-banner,.wrap > header');
  let magicTimer=0,scrollFrame=0,tiltFrame=0;
  const scene=document.querySelector('.festive-scene');
  const resetTilt=()=>{cancelAnimationFrame(tiltFrame);tiltFrame=0;if(scene){scene.style.removeProperty('--scene-rx');scene.style.removeProperty('--scene-ry');}};
  if(stage){
   const magic=document.createElement('button');magic.type='button';magic.className='festive-magic';magic.textContent='✦ Make it snow';
   const announcement=document.createElement('span');announcement.className='magic-announcement';announcement.setAttribute('role','status');announcement.setAttribute('aria-live','polite');
   const host=stage.querySelector('h1')?.parentElement;
   if(scene&&stage.contains(scene))scene.after(magic);
   else if(host&&host!==stage)host.appendChild(magic);
   else stage.appendChild(magic);
   stage.appendChild(announcement);
   magic.addEventListener('click',()=>{
    if(document.hidden||document.querySelector('#broadcastLayer:not([hidden])'))return;
    clearTimeout(magicTimer);stage.classList.add('magic-lit');announcement.textContent='A little Christmas magic!';
    magicTimer=setTimeout(()=>{stage.classList.remove('magic-lit');announcement.textContent='';},1400);
    if(preference.matches||[...document.querySelectorAll('video,audio')].some(el=>!el.paused))return;
    // Only one snow shower at a time, even on a rapid double tap.
    document.querySelectorAll('.snow-shower').forEach(el=>{(el.getAnimations?.({subtree:true})||[]).forEach(a=>a.cancel());el.remove();celebrations.delete(el);});
    const rect=magic.getBoundingClientRect(),originX=rect.left+rect.width/2,originY=rect.top;
    const layer=document.createElement('div');layer.className='snow-shower';layer.setAttribute('aria-hidden','true');document.body.appendChild(layer);celebrations.add(layer);
    const animations=[];
    for(let i=0;i<22;i++){
     const flake=document.createElement('i');flake.textContent=i%3?'✦':'❄';
     const x=Math.max(8,Math.min(innerWidth-24,originX+(i-10.5)*Math.min(innerWidth/23,25))),y=Math.max(8,originY-110-(i%4)*30);
     flake.style.left=x+'px';flake.style.top=y+'px';layer.appendChild(flake);
     const a=animate(flake,[{opacity:0,transform:'translate3d(0,-12px,0) scale(.5)'},{opacity:1,offset:.15},{opacity:0,transform:`translate3d(${i%2?20:-20}px,${135+(i%4)*20}px,0) rotate(${i%2?110:-110}deg) scale(1)`}],{duration:950+(i%4)*90,delay:(i%5)*32,easing:'cubic-bezier(.2,.5,.45,1)'});
     if(a)animations.push(a.finished.catch(()=>{}));
    }
    Promise.all(animations).then(()=>{layer.remove();celebrations.delete(layer);});
   });
  }
  // Subtle depth only on a precise mouse; scrolling/touch is never captured.
  const finePointer=matchMedia('(hover: hover) and (pointer: fine)');
  if(scene){
   scene.addEventListener('pointermove',event=>{
    if(preference.matches||!finePointer.matches||event.pointerType!=='mouse')return;
    const rect=scene.getBoundingClientRect(),x=(event.clientX-rect.left)/rect.width-.5,y=(event.clientY-rect.top)/rect.height-.5;
    cancelAnimationFrame(tiltFrame);tiltFrame=requestAnimationFrame(()=>{tiltFrame=0;scene.style.setProperty('--scene-rx',(-y*5).toFixed(2)+'deg');scene.style.setProperty('--scene-ry',(x*6).toFixed(2)+'deg');});
   },{passive:true});
   scene.addEventListener('pointerleave',resetTilt,{passive:true});
  }
  // A compositor-only reading indicator, with no scroll hijacking or parallax.
  const meter=document.createElement('div');meter.className='scroll-magic';meter.setAttribute('aria-hidden','true');meter.appendChild(document.createElement('i'));document.body.appendChild(meter);
  const updateScroll=()=>{scrollFrame=0;const max=document.documentElement.scrollHeight-innerHeight;meter.hidden=max<40;meter.firstChild.style.transform=`scaleX(${max>0?Math.max(0,Math.min(1,scrollY/max)):0})`;};
  const queueScroll=()=>{if(!scrollFrame)scrollFrame=requestAnimationFrame(updateScroll);};
  addEventListener('scroll',queueScroll,{passive:true});addEventListener('resize',queueScroll,{passive:true});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(queueScroll).observe(document.body);
  document.addEventListener('arkan:language',queueScroll);queueScroll();
  // The scrapbook and long guide now share the same soft entrance language.
  // IDs, not translated text/indexes, prevent polling/filter toggles replaying it.
  const revealed=new Set();
  if(typeof IntersectionObserver!=='undefined'){
   const observer=new IntersectionObserver(entries=>{
    entries.filter(e=>e.isIntersecting).forEach((entry,i)=>{
     const el=entry.target;observer.unobserve(el);const id=el.dataset.memoryId;
     if(id&&revealed.has(id))return;if(id)revealed.add(id);
     const base=getComputedStyle(el).transform;
     animate(el,[{opacity:.25,transform:`translate3d(0,22px,0) ${base==='none'?'':base}`},{opacity:1,transform:base==='none'?'translate3d(0,0,0)':base}],{duration:480,delay:Math.min(i*45,180)});
    });
   },{threshold:.07});
   document.querySelectorAll('.album-cover,.album-intro,.album-tools,#route > .card').forEach(el=>observer.observe(el));
   const gallery=document.getElementById('albumGrid');
   if(gallery){
    const watch=()=>gallery.querySelectorAll('.memory-card').forEach(el=>{if(!revealed.has(el.dataset.memoryId))observer.observe(el);});
    new MutationObserver(records=>{records.forEach(r=>r.removedNodes.forEach(el=>{if(el.nodeType===1)observer.unobserve(el);}));watch();}).observe(gallery,{childList:true});watch();
   }
  }
  // Native dialogs keep focus, controls and the actual playing media intact.
  const viewer=document.getElementById('memoryViewer');
  if(viewer)new MutationObserver(()=>{if(viewer.open)animate(viewer,[{opacity:.3,transform:'translate3d(0,20px,0) scale(.97)'},{opacity:1,transform:'translate3d(0,0,0) scale(1)'}],{duration:340});}).observe(viewer,{attributes:true,attributeFilter:['open']});
  const stop=()=>{active.forEach(animation=>animation.cancel());celebrations.forEach(el=>el.remove());celebrations.clear();clearTimeout(magicTimer);stage?.classList.remove('magic-lit');const announcement=stage?.querySelector('.magic-announcement');if(announcement)announcement.textContent='';resetTilt();cancelAnimationFrame(scrollFrame);scrollFrame=0;};
  const changed=event=>{if(event.matches)stop();};
  if(preference.addEventListener)preference.addEventListener('change',changed);else preference.addListener?.(changed);
  addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop();});
  document.documentElement.dataset.motion='ready';
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
