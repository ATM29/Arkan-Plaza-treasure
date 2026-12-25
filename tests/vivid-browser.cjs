// Visual/motion regression with an entirely mocked backend. No live game writes.
// Install playwright-core and @sparticuz/chromium under .cache to run.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {chromium}=require('../.cache/node_modules/playwright-core');
const teams=JSON.parse(fs.readFileSync('data/christmas-teams.json')).map(([id,name,color,mascot,god,chant])=>({id,name,color,mascot,god,chant}));
const mock=`window.supabase={createClient:()=>({from(table){const q={table};const api={select(){return api},order(){return api},limit(){return api},eq(){return api},then(a,b){return window.__read(q).then(a,b)}};return api},rpc(){return Promise.resolve({data:{server_now:new Date().toISOString(),broadcasts:[],responses:[]},error:null})},channel(){const c={on(){return c},subscribe(){return c}};return c}})};`;
(async()=>{
 const chrome=(await import('../.cache/node_modules/@sparticuz/chromium/build/index.js')).default;
 const browser=await chromium.launch({executablePath:await chrome.executablePath(),args:chrome.args,headless:true});
 for(const width of [320,390,1440])for(const lang of ['en','ar']){
  const context=await browser.newContext({viewport:{width,height:960}});
  const errors=[],state={teams,players:[],settings:[{key:'hunt_started_at',value:new Date().toISOString()}],game_meta:teams.map(t=>({team_id:t.id,free_hints_left:1})),stops_progress:[],score_events:[],finishes:[],christmas_missions:[]};
  await context.route('**/*',r=>{
   const url=new URL(r.request().url());
   if(url.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:'application/javascript',body:mock});
   if(url.hostname!=='game.test')return r.abort();
   let f=url.pathname.slice(1)||'index.html';if(['play','host'].includes(f))f='game.html';
   if(!fs.existsSync(f))return r.fulfill({status:404,body:''});
   return r.fulfill({contentType:f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.svg')?'image/svg+xml':'text/html',body:fs.readFileSync(f)});
  });
  const p=await context.newPage();p.on('pageerror',e=>{errors.push(e.message);console.error(p.url(),e.message)});
  await p.exposeFunction('__read',q=>({data:state[q.table]||[],error:null}));
  await p.addInitScript(({lang,team})=>{localStorage.setItem('arkan_language',lang);localStorage.setItem('ght_team',team);sessionStorage.setItem('ght_jumped','1');}, {lang,team:teams[0].id});
  for(const page of ['index.html','join.html','scoreboard.html','play','host','arkan-treasure-hunt.html']){
   await p.goto('https://game.test/'+page);
   await p.waitForFunction(()=>document.documentElement.dataset.motion==='ready'&&document.documentElement.dir&&globalThis.ArkanI18n);
   if(['play','host'].includes(page))await p.waitForFunction(()=>S._loaded);
   // Let finite entrances finish before evaluating final resting positions.
   await p.waitForTimeout(600);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`${page} ${lang} ${width}: no horizontal overflow`);
   assert.equal(await p.locator('html').getAttribute('dir'),lang==='ar'?'rtl':'ltr',page);
   assert.ok(await p.locator('link[href="vivid.css"]').count(),page+' shared style');
   assert.equal(await p.locator('body').evaluate(e=>getComputedStyle(e).getPropertyValue('--berry').trim()),'#c42957');
   assert.equal(await p.locator('.festive-magic').count(),1,page+' has one localized snow interaction');
   assert.ok((await p.locator('.festive-magic').textContent()).includes(lang==='ar'?'التلج':'snow'));
   if(page==='scoreboard.html'){
    const overlaps=await p.locator('.team').evaluateAll(els=>els.some(el=>{
     const rank=el.querySelector('.rank').getBoundingClientRect(),points=el.querySelector('.pts').getBoundingClientRect();
     return rank.left<points.right&&rank.right>points.left&&rank.top<points.bottom&&rank.bottom>points.top;
    }));assert.equal(overlaps,false,'Leaderboard rank never covers points');
   }
   if(page==='play'){
    await p.locator('#ansIn').fill('untouched answer');
    const data=await p.evaluate(()=>({team:S.team,progress:JSON.stringify(S.progress),score:myScore()}));
    await p.evaluate(()=>render());
    await p.waitForTimeout(40);
    assert.equal(await p.locator('#ansIn').inputValue(),'untouched answer','Poll keeps input');
    assert.equal(await p.locator('#screen').evaluate(e=>e.getAnimations({subtree:true}).length),0,'Same-screen polling does not replay entrance');
    assert.deepEqual(await p.evaluate(()=>({team:S.team,progress:JSON.stringify(S.progress),score:myScore()})),data);
    // Sample after the render observer, within one browser task. A delayed
    // automation round-trip can otherwise outlast the finite animation.
    const entered=await p.evaluate(async()=>{go('letters');await Promise.resolve();return document.querySelector('#screen').getAnimations({subtree:true}).length;});
    assert.ok(entered>0,'New view has finite entrance');
    await p.emulateMedia({reducedMotion:'reduce'});
    await p.evaluate(()=>go('board'));
    await p.waitForTimeout(30);
    assert.equal(await p.evaluate(()=>document.getAnimations().filter(a=>a.playState==='running').length),0,'Reduced motion stops CSS and JS motion');
    assert.equal(await p.locator('html').evaluate(e=>getComputedStyle(e).scrollBehavior),'auto');
    await p.emulateMedia({reducedMotion:'no-preference'});
    await p.evaluate(()=>go('play'));
    await p.waitForTimeout(550);
    await p.evaluate(()=>scrollTo(0,350));
    const positions=await p.evaluate(()=>({bar:document.querySelector('.language-switch').getBoundingClientRect().bottom,header:document.querySelector('header.top').getBoundingClientRect().top}));
    assert.ok(positions.header>=positions.bar-1,'Sticky game header stays below language control');
    await p.evaluate(()=>scrollTo(0,0));
   }
   if(process.env.VISUAL_SCREENSHOTS==='1'&&[390,1440].includes(width)){
    fs.mkdirSync('.cache/visual',{recursive:true});
    await p.screenshot({path:`.cache/visual/${page.replace('.html','')}-${lang}-${width}.png`,fullPage:page!=='arkan-treasure-hunt.html'});
   }
  }
  assert.deepEqual(errors,[]);
  await context.close();console.log(`PASS vivid ${width}px ${lang}: six pages, responsive layout, retained inputs/progress, finite transitions, quiet polls, reduced motion and sticky navigation.`);
 }
 // No-JS pages must not rely on reveal classes for readable static content.
 const noJS=await browser.newContext({javaScriptEnabled:false,viewport:{width:390,height:844}});
 await noJS.route('https://game.test/**',r=>{const f=new URL(r.request().url()).pathname.slice(1);return r.fulfill({body:fs.readFileSync(f),contentType:f.endsWith('.css')?'text/css':'text/html'});});
 const p=await noJS.newPage();await p.goto('https://game.test/index.html');assert.ok(await p.locator('h1').isVisible());assert.equal(await p.locator('.card').evaluate(e=>getComputedStyle(e).opacity),'1');await noJS.close();
 await browser.close();console.log('PASS: progressive enhancement keeps static content visible without JavaScript.');
})().catch(e=>{console.error(e);process.exit(1)});
