// Same public Supabase client as the phone game; never a service-role key.
(()=>{
'use strict';
const U='https://wmpksflzlyamjuiqmgle.supabase.co';
const K='eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndtcGtzZmx6bHlhbWp1aXFtZ2xlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU0NzQyODksImV4cCI6MjExMTA1MDI4OX0.lxkCKG9tdg_zCgGy29LGPAlkTQZCioy2fF3WQG-nosg';
const c=supabase.createClient(U,K);
const $=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const tr=s=>globalThis.ArkanI18n?.translate(s)||s;
// Do not turn database-provided URLs into javascript:/data: links.
function safeURL(value){try{const u=new URL(value);return u.protocol==='https:'?u.href:'';}catch{return '';}}
let albums=[],items=[],visible=[],albumId='',pin='',offset=0,more=false,loading=false,generation=0,viewerIndex=0,opener=null;
const current=()=>albums.find(a=>a.id===albumId);
function status(text){$('albumStatus').textContent=text;}
function custom(el,value){el.textContent=value;el.setAttribute('translate','no');el.dir='auto';}
function dateLabel(a){return new Date(a.created_at).toISOString().slice(0,10);}
async function refreshAlbums(){
 const request=++generation;loading=true;$('refreshAlbum').disabled=true;status('Unwrapping your memories…');
 try{
  const {data,error}=await c.from('christmas_albums').select('*').order('created_at',{ascending:false});
  if(request!==generation)return;if(error)throw error;
  albums=data||[];
  const requested=new URL(location.href).searchParams.get('id');
  albumId=albums.some(a=>a.id===albumId)?albumId:albums.some(a=>a.id===requested)?requested:albums[0]?.id||'';
  fillAlbumOptions();
  if(!albums.length){items=[];render();status('No memories yet. Your submitted photos and videos will be collected here.');return;}
  await selectAlbum();
 }catch(e){status('Could not load the album. Check your connection and tap Refresh album.');}
 finally{loading=false;$('refreshAlbum').disabled=false;}
}
// Background refresh never uses selectAlbum(): that would reset filters/pages and
// close a playing keepsake. The generation fence rejects responses for old selections.
let liveTimer=null,liveRunning=false,liveDirty=false;
function scheduleLiveRefresh(){
 liveDirty=true;
 if(liveTimer!==null||liveRunning)return;
 liveTimer=setTimeout(()=>{liveTimer=null;refreshLive();},150);
}
async function refreshLive(){
 if(document.hidden)return;
 if(loading){scheduleLiveRefresh();return;}
 if(liveRunning)return;
 liveRunning=true;liveDirty=false;
 const request=generation,selected=albumId,previewPin=pin;
 const stale=()=>request!==generation||selected!==albumId||previewPin!==pin;
 try{
  const {data,error}=await c.from('christmas_albums').select('*').order('created_at',{ascending:false});
  if(error)throw error;if(stale())return;
  const nextAlbums=data||[],nextId=nextAlbums.some(a=>a.id===selected)?selected:nextAlbums[0]?.id||'';
  const next=nextAlbums.find(a=>a.id===nextId),nextItems=[];
  let nextMore=false;
  if(next&&(next.published_at||previewPin)){
   // Re-read the pages already unwrapped, not only the first page. New items beyond
   // that window stay behind Load more; later insertions cannot duplicate a page.
   const target=Math.max(60,offset);
   do{
    const result=await c.rpc('read_christmas_album',{p_album:nextId,p_pin:previewPin,p_offset:nextItems.length});
    if(result.error)throw result.error;if(stale())return;
    const page=result.data||[];nextItems.push(...page);nextMore=page.length===60;
   }while(nextMore&&nextItems.length<target);
  }
  if(stale())return;
  const metaChanged=JSON.stringify(albums)!==JSON.stringify(nextAlbums)||albumId!==nextId;
  const mediaChanged=JSON.stringify(items)!==JSON.stringify(nextItems)||more!==nextMore;
  const viewedId=$('memoryViewer').open?visible[viewerIndex]?.id:null;
  albums=nextAlbums;albumId=nextId;
  if(metaChanged){fillAlbumOptions();if(albumId){const u=new URL(location.href);u.searchParams.set('id',albumId);history.replaceState(null,'',u);}}
  if(mediaChanged||metaChanged){
   items=nextItems;offset=items.length;more=nextMore;render();
   if(viewedId){const n=visible.findIndex(i=>i.id===viewedId);if(n>=0)viewerIndex=n;else closeViewer();}
   if(next&&!next.published_at&&!previewPin)status('Still wrapped! The album opens when all five crews finish, or when the host publishes it after the game.');
  }
 }catch(e){
  // Retain already-loaded memories through a transient network outage. The next
  // event, focus/online notification or fallback tick retries without a blank flash.
 }finally{liveRunning=false;if(liveDirty)scheduleLiveRefresh();}
}
function subscribeLive(){
 try{
  c.channel?.('christmas-album-live')
   .on('postgres_changes',{event:'*',schema:'public',table:'christmas_albums'},scheduleLiveRefresh)
   .on('postgres_changes',{event:'*',schema:'public',table:'christmas_album_media'},scheduleLiveRefresh)
   .subscribe(state=>{if(state==='SUBSCRIBED')scheduleLiveRefresh();});
 }catch(e){/* Polling/focus recovery remains available if realtime is unavailable. */}
 window.addEventListener('focus',scheduleLiveRefresh);
 window.addEventListener('online',scheduleLiveRefresh);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)scheduleLiveRefresh();});
 setInterval(scheduleLiveRefresh,5000);
}
function fillAlbumOptions(){
  $('albumSelect').replaceChildren();
  for(const [i,a] of albums.entries()){
   const o=document.createElement('option');o.value=a.id;
   o.textContent=`${dateLabel(a)} · ${tr(a.is_current?'Current hunt':'Saved hunt')} ${albums.length-i} · ${tr(a.published_at?'Open album':'Still wrapped')}`;
   o.setAttribute('translate','no');$('albumSelect').append(o);
  }
  $('albumSelect').value=albumId;
}
async function selectAlbum(){
 generation++;loading=false;$('loadMore').disabled=false;items=[];offset=0;more=false;$('crewFilter').value='';$('typeFilter').value='';
 if(albumId){const u=new URL(location.href);u.searchParams.set('id',albumId);history.replaceState(null,'',u);}
 closeViewer();render();
 if(!current()?.published_at&&!pin){status('Still wrapped! The album opens when all five crews finish, or when the host publishes it after the game.');return;}
 await loadPage();
}
async function loadPage(){
 if(!albumId)return;
 const request=++generation;loading=true;$('loadMore').disabled=true;status('Unwrapping your memories…');
 try{
  const {data,error}=await c.rpc('read_christmas_album',{p_album:albumId,p_pin:pin,p_offset:offset});
  if(request!==generation)return;if(error)throw error;
  const rows=data||[];items.push(...rows);offset+=rows.length;more=rows.length===60;render();
 }catch(e){if(request===generation){more=true;status('Could not load the album. Check your connection and tap Refresh album.');$('loadMore').hidden=false;}}
 finally{if(request===generation){loading=false;$('loadMore').disabled=false;}}
}
function render(){
 const crew=$('crewFilter').value;
 $('crewFilter').replaceChildren(new Option(tr('All crews'),''));
 for(const [id,name] of new Map(items.map(i=>[i.team_id,i.team_name]))){const o=new Option(name,id);o.setAttribute('translate','no');$('crewFilter').append(o);}
 $('crewFilter').value=crew;
 const type=$('typeFilter').value;visible=items.filter(i=>(!crew||i.team_id===crew)&&(!type||i.media_type===type));
 $('albumGrid').innerHTML=visible.map((i,n)=>{
  const url=safeURL(i.media_url),video=i.media_type==='video';
  return `<article class="memory-card" data-memory-id="${esc(i.id)}"><button type="button" class="memory-open" data-memory="${n}" aria-label="${esc(tr(video?'Play Christmas video':'Open Christmas photo'))}">${!url?'<span class="media-unavailable">This memory is unavailable. Try opening the original.</span>':video?'<span class="video-gift"><b aria-hidden="true">▷</b><span>A merry little movie</span></span>':`<img src="${esc(url)}" alt="Christmas hunt memory" loading="lazy" decoding="async" />`}<span class="memory-tag">${video?'🎬 Video':'📷 Photo'}</span></button><h3 translate="no" dir="auto">${esc(i.team_name)}</h3><p>${sourceLabel(i.source)}</p><p ${['host','broadcast'].includes(i.source)?'translate="no" dir="auto"':''}>${esc(i.label)}</p></article>`;
 }).join('');
 $('albumGrid').querySelectorAll('img').forEach(img=>img.onerror=()=>unavailable(img));
 $('loadMore').hidden=!more;
 $('publishAlbum').hidden=!pin||!current()||!!current().published_at;
 if(items.length)status(`${tr('Memories shown:')} ${visible.length} · ${tr('Loaded:')} ${items.length}${more?' · '+tr('More gifts to unwrap below.'):''}`);
 else if(current()?.published_at||pin)status('The album is open, but no photos or videos have been submitted yet.');
}
function sourceLabel(source){return {dare:'🎄 Venue dare',mission:'🎁 Secret mission',broadcast:'📣 Broadcast response',host:'🎅 Santa’s host video'}[source]||'Christmas challenge';}
function unavailable(el){const p=document.createElement('span');p.className='media-unavailable';p.textContent='This memory is unavailable. Try opening the original.';el.replaceWith(p);}
function openViewer(n){
 if(!visible.length)return;viewerIndex=(n+visible.length)%visible.length;
 const i=visible[viewerIndex],url=safeURL(i.media_url);$('viewerMedia').replaceChildren();
 if(url){const media=document.createElement(i.media_type==='video'?'video':'img');media.src=url;
  if(i.media_type==='video'){media.controls=true;media.playsInline=true;media.preload='metadata';}else media.alt=tr('Christmas hunt memory');
  media.onerror=()=>unavailable(media);$('viewerMedia').append(media);
 }else{const p=document.createElement('p');p.textContent='This memory is unavailable. Try opening the original.';$('viewerMedia').append(p);}
 custom($('viewerCaption'),`${i.team_name} · ${tr(sourceLabel(i.source))} · ${['host','broadcast'].includes(i.source)?i.label:tr(i.label)} · ${viewerIndex+1}/${visible.length}`);
 $('openOriginal').href=url||'#';$('openOriginal').hidden=!url;
 $('previousMemory').disabled=$('nextMemory').disabled=visible.length<2;
 if(!$('memoryViewer').open)$('memoryViewer').showModal();
}
function closeViewer(){if($('memoryViewer').open)$('memoryViewer').close();$('viewerMedia').replaceChildren();}
$('albumGrid').onclick=e=>{const b=e.target.closest('[data-memory]');if(b){opener=b;openViewer(+b.dataset.memory);}};
$('closeViewer').onclick=closeViewer;
$('memoryViewer').addEventListener('close',()=>{$('viewerMedia').replaceChildren();opener?.focus();});
$('memoryViewer').addEventListener('keydown',e=>{if(e.key==='ArrowRight'){e.preventDefault();openViewer(viewerIndex+1);}if(e.key==='ArrowLeft'){e.preventDefault();openViewer(viewerIndex-1);}});
$('nextMemory').onclick=()=>openViewer(viewerIndex+1);$('previousMemory').onclick=()=>openViewer(viewerIndex-1);
$('albumSelect').onchange=()=>{albumId=$('albumSelect').value;selectAlbum();};
$('crewFilter').onchange=$('typeFilter').onchange=render;
$('refreshAlbum').onclick=()=>{if(!loading)refreshAlbums();};$('loadMore').onclick=()=>{if(!loading)loadPage();};
$('hostForm').onsubmit=async e=>{e.preventDefault();pin=$('albumPin').value;$('albumPin').value='';$('hostStatus').textContent='';
 if(!albumId){$('hostStatus').textContent='No album yet. Start the hunt and submit your first memory.';pin='';return;}
 const {error}=await c.rpc('read_christmas_album',{p_album:albumId,p_pin:pin,p_offset:0});
 // Published albums are readable without a PIN. Publication RPC still validates it.
 if(error){pin='';$('hostStatus').textContent='Could not preview. Check the host PIN and your connection.';return;}
 await selectAlbum();$('hostStatus').textContent='Host preview only. Publish after the game when everyone is happy to share.';
};
$('publishAlbum').onclick=async()=>{
 if(!confirm('Publish every submitted photo and video in this album, including retries? Anyone with the link can view them. Confirm the game is over and everyone agrees to share.'))return;
 $('publishAlbum').disabled=true;
 try{const {error}=await c.rpc('publish_christmas_album',{p_album:albumId,p_pin:pin});if(error)throw error;await refreshAlbums();$('hostStatus').textContent='Christmas album published! Share the link with your crews.';}
 catch(e){$('hostStatus').textContent='Could not publish. Check the host PIN and your connection.';}
 finally{$('publishAlbum').disabled=false;}
};
$('shareAlbum').onclick=async()=>{
 const url=new URL('album.html',location.href);if(albumId)url.searchParams.set('id',albumId);
 try{if(navigator.share)await navigator.share({title:tr('Christmas memory album'),url:url.href});else if(navigator.clipboard){await navigator.clipboard.writeText(url.href);status('Album link copied!');}else prompt('Copy this album link:',url.href);}
 catch(e){if(e.name!=='AbortError')prompt('Copy this album link:',url.href);}
};
document.addEventListener('arkan:language',()=>{fillAlbumOptions();render();if($('memoryViewer').open){const i=visible[viewerIndex];if(i)custom($('viewerCaption'),`${i.team_name} · ${tr(sourceLabel(i.source))} · ${['host','broadcast'].includes(i.source)?i.label:tr(i.label)} · ${viewerIndex+1}/${visible.length}`);}});
if(new URL(location.href).searchParams.get('host')==='1')$('hostControls').open=true;
subscribeLive();
refreshAlbums();
})();
