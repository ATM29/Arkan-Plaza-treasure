/* Motion is a progressive, presentation-only enhancement. Never replace DOM,
 * read/write game state, intercept navigation, or delay an action for animation.
 */
(()=>{
 'use strict';
 const preference=matchMedia('(prefers-reduced-motion: reduce)');
 const active=new Set(),running=new WeakMap();
 const ease='cubic-bezier(.22,1,.36,1)';
 function animate(element,frames,options={}){
  if(preference.matches||!element?.isConnected||typeof element.animate!=='function')return;
  running.get(element)?.cancel();
  const a=element.animate(frames,{duration:420,easing:ease,...options});
  active.add(a);running.set(element,a);
  const done=()=>{active.delete(a);if(running.get(element)===a)running.delete(element);};
  a.finished.then(done,done);
 }
 function enter(element,delay=0){
  animate(element,[{opacity:.35,transform:'translateY(12px)'},{opacity:1,transform:'translateY(0)'}],{delay,duration:480});
 }
 function boot(){
  const bar=document.querySelector('.language-switch');
  const measure=()=>{if(bar)document.documentElement.style.setProperty('--language-height',bar.getBoundingClientRect().height+'px');};
  measure();
  if(bar&&typeof ResizeObserver!=='undefined')new ResizeObserver(measure).observe(bar);
  else addEventListener('resize',measure,{passive:true});
  // Initial entrance is finite and does not make content depend on JS or motion.
  const home=document.querySelector('.holiday-home .card');
  if(home){enter(home);[...home.children].slice(0,9).forEach((el,i)=>enter(el,30+i*24));}
  else document.querySelectorAll('.wrap > header,.christmas-banner').forEach(el=>enter(el));
  const screen=document.getElementById('screen');
  const viewKey=()=>{
   if(!screen)return '';
   return [screen.querySelector('.stopnum')?.textContent,screen.querySelector('h1,h2')?.textContent,
    screen.querySelector('.act-badge')?.textContent,screen.querySelector('input')?.id].join('|');
  };
  let previous=viewKey();
  if(screen)new MutationObserver(()=>{
   const next=viewKey();
   if(next!==previous){previous=next;enter(screen.firstElementChild);}
  }).observe(screen,{childList:true});
  document.addEventListener('arkan:language',()=>{previous=viewKey();measure();});
  // Polling rebuilds the same screen every few seconds. A semantic key ensures
  // those refreshes do not replay entrances or continually distract players.
  const score=document.getElementById('scoreVal');
  if(score){
   let last=score.textContent;
   new MutationObserver(()=>{
    const next=score.textContent;
    if(next!==last&&Number.isFinite(Number(next))&&Number.isFinite(Number(last))){
     animate(score,[{transform:'scale(1)',color:'#ffe8a3'},{transform:'scale(1.17)',color:'#fff'},{transform:'scale(1)',color:'#ffe8a3'}],{duration:520});
    }
    last=next;
   }).observe(score,{subtree:true,childList:true,characterData:true});
  }
  // Native details retain their keyboard/focus behaviour; only the newly opened
  // contents animate. No height measurement, timers, or preventDefault needed.
  document.addEventListener('toggle',event=>{
   const details=event.target;
   if(details.tagName!=='DETAILS'||!details.open)return;
   [...details.children].filter(el=>el.tagName!=='SUMMARY').slice(0,8).forEach((el,i)=>enter(el,i*16));
  },true);
  if(typeof IntersectionObserver!=='undefined'){
   const observer=new IntersectionObserver(entries=>{
    entries.forEach(entry=>{
     if(!entry.isIntersecting)return;
     observer.unobserve(entry.target);
     // Below-the-fold cards reveal once. Existing visible content is never
     // pre-hidden, so reduced motion, find-in-page and no-JS remain usable.
     if(entry.boundingClientRect.top>innerHeight*.75)enter(entry.target);
    });
   },{threshold:.06});
   document.querySelectorAll('.wrap > .card,.grid > .card').forEach(el=>observer.observe(el));
  }
  const stop=()=>active.forEach(animation=>animation.cancel());
  const changed=event=>{if(event.matches)stop();};
  if(preference.addEventListener)preference.addEventListener('change',changed);
  else preference.addListener?.(changed);
  addEventListener('pagehide',stop);
  document.documentElement.dataset.motion='ready';
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
