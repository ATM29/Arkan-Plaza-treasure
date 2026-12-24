/* Presentation-only bilingual layer. English DOM text is the stable source key.
 * Keeps nodes/handlers, form values, file inputs, media and game state intact.
 * New realtime/polling DOM is localized by the same observer, without rerendering.
 */
(()=>{
 'use strict';
 const dictionary=globalThis.ArkanLocales?.ar||{};
 const key=s=>String(s).replace(/\s+/g,' ').trim();
 const decode=s=>{const e=document.createElement('textarea');e.innerHTML=s;return e.value;};
 const entries=Object.entries(dictionary).map(([en,ar])=>[key(decode(en)),ar]);
 const exact=new Map(entries);
 const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
 const patterns=entries.filter(([en])=>/\{\d+\}/.test(en)).map(([en,ar])=>{
  const ids=[];let start=0,source='';
  for(const m of en.matchAll(/\{(\d+)\}/g)){
   source+=escape(en.slice(start,m.index))+'(.*?)';ids.push(m[1]);start=m.index+m[0].length;
  }
  return {re:new RegExp('^'+source+escape(en.slice(start))+'$'),ar,ids,weight:en.replace(/\{\d+\}/g,'').length};
 }).filter(p=>p.weight>=5).sort((a,b)=>b.weight-a.weight);
 const literals=entries.filter(([en])=>!en.includes('{')&&en.length>=6).sort((a,b)=>b[0].length-a[0].length);
 const literalRE=new RegExp(literals.map(([en])=>escape(en)).join('|'),'g');
 const textState=new WeakMap(),attrState=new WeakMap();
 let language='en';
 try{const saved=localStorage.getItem('arkan_language');language=['ar','en'].includes(saved)?saved:(navigator.language?.startsWith('ar')?'ar':'en');}catch{}
 function translate(source,depth=0){
  const s=key(source);if(!s)return source;
  if(exact.has(s))return exact.get(s);
  if(/^\d+[smh]$/.test(s))return s.slice(0,-1)+' '+({s:'ثانية',m:'دقيقة',h:'ساعة'}[s.at(-1)]);
  if(depth<4)for(const p of patterns){
   const m=s.match(p.re);if(!m)continue;
   const values={};p.ids.forEach((id,i)=>values[id]=translate(m[i+1],depth+1));
   return p.ar.replace(/\{(\d+)\}/g,(_,id)=>values[id]??'');
  }
  // Literal fragments handle adjacent labels, numeric counters and translated
  // checklist levels without treating arbitrary host/player text as markup.
  return s.replace(literalRE,(match,offset,whole)=>{
   const before=whole[offset-1]||'',after=whole[offset+match.length]||'';
   if((/[A-Za-z0-9]/.test(match[0])&&/[A-Za-z0-9]/.test(before))||
      (/[A-Za-z0-9]/.test(match.at(-1))&&/[A-Za-z0-9]/.test(after)))return match;
   return exact.get(match);
  }).replace(/(\d{1,2}:\d{2}(?::\d{2})?) (AM|PM)\b/g,(_,time,period)=>time+' '+(period==='AM'?'ص':'م'));
 }
 function display(s){
  if(language!=='ar')return s;
  const translated=translate(s);
  return (s.match(/^\s*/)?.[0]||'')+translated+(s.match(/\s*$/)?.[0]||'');
 }
 function skipped(node){return !!node.parentElement?.closest('script,style,textarea,[translate="no"],[data-i18n-skip]');}
 function text(node){
  if(skipped(node)||!node.data.trim())return;
  let state=textState.get(node);
  if(!state||node.data!==state.last)state={source:node.data,last:node.data};
  let next=display(state.source);
  const hint=node.parentElement?.closest('[data-hint-stop]');
  if(language==='ar'&&hint&&state.source.trim().startsWith('❄️ Clue:')){
   const name=globalThis.ArkanLocales?.answers?.venues?.[Number(hint.dataset.hintStop)-1]?.[0]?.replace(/^ال/,'').replace(/\s/g,'');
   if(name){const tail=key(state.source).replace(/^❄️ Clue: starts with "[^"]+" · \d+ letters/,'');next=`❄️ تلميح: الاسم بالعربي بيبدأ بـ«${name[0]}» · ${name.length} حرف${tail?' '+translate(tail):''}`;}
  }
  state.last=next;textState.set(node,state);
  if(node.data!==next)node.data=next;
 }
 const attrs=['placeholder','title','alt','aria-label'];
 function attributes(el){
  if(el.matches('input[type="text"],textarea')&&!el.hasAttribute('dir'))el.setAttribute('dir','auto');
  if(el.closest('script,style,[translate="no"],[data-i18n-skip]'))return;
  const states=attrState.get(el)||{};
  for(const name of attrs){
   if(!el.hasAttribute(name))continue;
   const value=el.getAttribute(name);let state=states[name];
   if(!state||value!==state.last)state={source:value,last:value};
   const next=display(state.source);state.last=next;states[name]=state;
   if(value!==next)el.setAttribute(name,next);
  }
  attrState.set(el,states);
 }
 function tree(root){
  if(root.nodeType===Node.TEXT_NODE){text(root);return;}
  if(root.nodeType!==Node.ELEMENT_NODE&&root.nodeType!==Node.DOCUMENT_NODE)return;
  if(root.nodeType===Node.ELEMENT_NODE)attributes(root);
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_ELEMENT|NodeFilter.SHOW_TEXT);
  while(walker.nextNode()){
   const n=walker.currentNode;
   if(n.nodeType===Node.TEXT_NODE)text(n);else attributes(n);
  }
 }
 function setLanguage(next){
  if(!['ar','en'].includes(next))return;
  language=next;try{localStorage.setItem('arkan_language',language);}catch{}
  document.documentElement.lang=language;document.documentElement.dir=language==='ar'?'rtl':'ltr';
  tree(document);
  document.querySelectorAll('[data-language]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.language===language)));
  document.dispatchEvent(new CustomEvent('arkan:language',{detail:language}));
 }
 globalThis.ArkanI18n={get language(){return language;},setLanguage,translate:s=>language==='ar'?translate(String(s)):String(s)};
 // Native dialogs aren't DOM nodes; localize their messages, not the returned
 // values. PIN/RESET tokens, names, custom feedback and DB writes stay unchanged.
 for(const name of ['alert','confirm','prompt']){
  const native=globalThis[name].bind(globalThis);
  globalThis[name]=(message,...rest)=>native(globalThis.ArkanI18n.translate(message),...rest);
 }
 function boot(){
  const bar=document.createElement('nav');bar.className='language-switch';bar.setAttribute('aria-label','Language / اللغة');bar.setAttribute('translate','no');
  for(const [lang,label] of [['ar','العربية'],['en','English']]){
   const b=document.createElement('button');b.type='button';b.textContent=label;b.lang=lang;b.dir=lang==='ar'?'rtl':'ltr';b.dataset.language=lang;b.onclick=()=>setLanguage(lang);bar.appendChild(b);
  }
  document.body.prepend(bar);setLanguage(language);
  const observer=new MutationObserver(records=>{
   const roots=new Set();
   for(const r of records){
    if(r.type==='characterData')text(r.target);
    else if(r.type==='attributes')attributes(r.target);
    else for(const n of r.addedNodes)roots.add(n);
   }
   for(const n of roots)if(n.isConnected)tree(n);
  });
  observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:attrs});
  addEventListener('storage',e=>{if(e.key==='arkan_language'&&['ar','en'].includes(e.newValue))setLanguage(e.newValue);});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
})();
