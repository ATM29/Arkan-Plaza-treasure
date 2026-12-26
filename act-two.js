/* Shared 20-second Act II film. Presentation is never the release authority:
   only the host's completion RPC changes the shared database phase. */
(()=>{
 'use strict';
 const scenes=[
  ['Six letters. One Christmas still to save.','Your first trail is complete. Let the Christmas lights guide you onward.'],
  ['A golden trail wakes across Arkan.','The mischievous elf has left six final clues beneath the stars.'],
  ['The Head Elf is waiting.','First, face the Elf Workshop Challenge. Then follow your crew’s final six stops.'],
  ['Bring the Golden Goblet home.','Recover the remaining letters and return to the Christmas tree. Christmas is counting on you!']
 ];
 const art=`<div class="act2-sky" aria-hidden="true"><div class="act2-stars">✦ · ✧ · ✦ · ✧ · ✦</div><svg viewBox="0 0 600 310" role="presentation" focusable="false"><circle cx="480" cy="62" r="37" fill="#ffe4a0" opacity=".9"/><circle cx="465" cy="50" r="34" fill="#103e49"/><path d="M0 213L45 213V166H75V143H99V213H143V179H176V152H203V213H246V170H281V128H311V213H354V154H389V178H427V213H469V159H506V183H552V213H600V310H0Z" fill="#072c36"/><path class="act2-trail" d="M-20 283C90 135 160 328 283 215S490 125 625 236" fill="none" stroke="#f8cd76" stroke-width="4" stroke-linecap="round" stroke-dasharray="7 13"/><g class="act2-letters" fill="#ffe7ab" font-family="Georgia,serif" font-size="31" text-anchor="middle"><text x="79" y="100">G</text><text x="160" y="76">O</text><text x="240" y="94">L</text><text x="320" y="65">D</text><text x="399" y="93">E</text><text x="475" y="125">N</text></g><g class="act2-goblet" transform="translate(260 123)"><ellipse cx="40" cy="132" rx="56" ry="10" fill="#ffda8b" opacity=".16"/><path d="M12 8H68L63 52Q60 77 40 80Q20 77 17 52Z" fill="#efbd56" stroke="#fff0b5" stroke-width="3"/><path d="M14 18H0Q-5 58 22 58M66 18H80Q85 58 58 58" fill="none" stroke="#e4a942" stroke-width="7"/><path d="M40 80V112M19 119Q40 106 61 119" stroke="#ffe3a0" stroke-width="8" fill="none"/><path d="M29 22L27 47" stroke="#fff8d5" stroke-width="5" stroke-linecap="round"/></g><g class="act2-sleigh" transform="translate(30 180)"><path d="M0 22H64L55 0H28V12H0Z" fill="#b9364e" stroke="#ffd985" stroke-width="2"/><path d="M-4 32H69Q83 32 80 21M10 22V32M52 22V32" fill="none" stroke="#ffe6ad" stroke-width="4"/><circle cx="41" cy="0" r="10" fill="#fff1d4"/><path d="M30 -8L47 -8L40 -29Z" fill="#dc5262"/></g><path d="M0 302Q145 274 301 299T600 291V310H0Z" fill="#e4f4ed"/></svg><div class="act2-grain"></div></div>`;
 function markup(phase,host){
  const playing=phase?.state==='cinematic';
  return `<section class="act2-film ${playing?'is-playing':'is-break'}" data-act2-film aria-label="Act II Christmas cinematic"><div class="act2-eyebrow">${playing?'ACT II · THE GOLDEN TRAIL':'INTERMISSION · ACT I COMPLETE'}</div>${art}<div class="act2-copy" aria-live="polite"><h1 data-act2-title>${playing?scenes[0][0]:'Act I complete — Christmas break'}</h1><p data-act2-caption>${playing?scenes[0][1]:'Rest, hydrate and meet your hosts. Your points and six collected letters are safe. Act II stays locked until the hosts resume it.'}</p><div class="act2-progress" aria-hidden="true"><i data-act2-progress></i></div><p class="tiny" data-act2-status>${playing?'The next chapter is playing. Clues unlock after the host’s cinematic finishes.':'No countdown. Take your time — only the hosts can end this break.'}</p>${host?'<button class="btn gold" data-act2-finish onclick="completeActTwo()" disabled>Finish cinematic & unlock Act II</button><p class="tiny">Act II unlocks automatically after the film. If the connection drops, keep this tab open or retry the button.</p>':''}</div></section>`;
 }
 let attempted='',retryAt=0;
 function tick({phase,host,now,complete}){
  const elapsed=phase?.state==='cinematic'?Math.max(0,now-Date.parse(phase.started_at)):0;
  document.querySelectorAll('[data-act2-film]').forEach(root=>{
   if(!root.classList.contains('is-playing'))return;
   const chapter=Math.min(3,Math.floor(elapsed/5000));root.dataset.chapter=chapter;
   const title=root.querySelector('[data-act2-title]'),caption=root.querySelector('[data-act2-caption]');
   if(title.dataset.chapter!==String(chapter)){title.dataset.chapter=chapter;title.textContent=scenes[chapter][0];caption.textContent=scenes[chapter][1];}
   root.querySelector('[data-act2-progress]').style.width=Math.min(100,elapsed/200)+'%';
   const button=root.querySelector('[data-act2-finish]');if(button)button.disabled=elapsed<20000;
  });
  if(host&&phase?.state==='cinematic'&&elapsed>=20000&&(attempted!==phase.id||now>=retryAt)){
   attempted=phase.id;retryAt=now+6000;Promise.resolve(complete()).catch(()=>{});
  }
 }
 globalThis.ArkanActTwo={markup,tick};
 document.dispatchEvent(new Event('arkan:act-two-ready'));
})();
