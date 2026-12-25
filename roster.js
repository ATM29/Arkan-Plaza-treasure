/* Shared named-roster registration. Same-name people remain distinct; this phone
   remembers its returned player ID instead of moving another person's name. */
(()=>{
 'use strict';
 const clean=name=>String(name||'').trim().replace(/\s+/g,' ');
 globalThis.ArkanRoster={
  async join(client,name,team){
   name=clean(name);if(name.length<2||name.length>60)throw Error('Enter a name between 2 and 60 characters');
   let id=null;try{id=localStorage.getItem('ght_player_id');}catch{}
   if(!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id||''))id=null;
   const {data,error}=await client.rpc('join_christmas_team',{p_team:team,p_name:name,p_player:id});
   if(error)throw error;const row=Array.isArray(data)?data[0]:data;
   if(!row?.id)throw Error('Could not save your name. Please try again.');
   try{localStorage.setItem('ght_player_id',row.id);localStorage.setItem('ght_player_name',row.name);localStorage.setItem('ght_team',row.team_id);}catch{}
   return row;
  },
  name(){try{return localStorage.getItem('ght_player_name')||'';}catch{return '';}},
  clear(){try{localStorage.removeItem('ght_player_id');localStorage.removeItem('ght_player_name');}catch{}}
 };
})();
