// Offline content/integration contract. No backend connections or live writes.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
let checks=0;const ok=(v,label)=>{assert.ok(v,label);checks++;};
const js=fs.readFileSync('crew-chat.js','utf8'),html=fs.readFileSync('game.html','utf8'),css=fs.readFileSync('crew-chat.css','utf8');
const ar=JSON.parse(fs.readFileSync('locales/ar.json','utf8'));
const labels=[
 'Crew chat','Crew ↔ host chat','Visible to this crew and hosts. For game coordination only, not sensitive details.',
 'Close chat','Crew conversations','Load older messages','Conversation messages','New messages below ↓','Message to crew / hosts','Write a message…','Send message',
 'Text only. Updates while this page is open. Failed messages stay as drafts; retry to send.',
 'Open crew chat','Open crew chat — unread messages','Unread messages','No messages yet. Say hello to the hosts!','Crew member','Host','Sending…',
 'Chat session expired. Reconnecting…','Chat is offline or not set up yet. Your draft is kept.',
 'Could not connect host chat. Lock and unlock host controls to retry.','Connected — updates every few seconds','Write a message between 1 and 1000 characters',
 'Message sent','Please wait a minute before sending more messages','Message not confirmed. Your draft is kept. Retry to send safely.','Unlock host controls again to connect chat.'
];
for(const label of labels){ok(js.includes(label),'Authored chat label: '+label);ok(/[\u0600-\u06ff]/.test(ar[label]||''),'Arabic label: '+label);}
for(const asset of ['crew-chat.js','crew-chat.css'])ok(html.includes(asset),'Shared game loads '+asset);
ok(html.includes("enabled:S.settings.crew_chat_enabled==='true'"),'Migration feature gate');
ok(html.includes("host:MODE!=='play'&&S.hostMode"),'Player route cannot request host role');
ok(html.includes('void globalThis.ArkanCrewChat?.authorizeHost(pin)'),'Host chat auth never blocks host gameplay login');
ok(!/\.from\(\s*['"]/.test(js),'No direct browser table access');ok(!js.includes('score_events')&&!js.includes('stops_progress'),'Chat never touches score/proof state');
ok(js.includes('body.textContent=m.body')&&js.includes("body.setAttribute('translate','no')"),'Untrusted body is text, never HTML or translated');
ok(js.includes('session.session_id')&&js.includes('ght_chat_pending:'),'Per-session persistent message retry identity');
ok(css.includes('100dvh')&&css.includes('prefers-reduced-motion'),'Mobile viewport and reduced motion');
ok(fs.readFileSync('schema.sql','utf8').includes(fs.readFileSync('migrations/20261124_crew_chat.sql','utf8')),'Fresh schema includes exact migration');
new vm.Script(js);checks++;
for(const m of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)){new vm.Script(m[1]);checks++;}
const guide=fs.readFileSync('arkan-treasure-hunt.html','utf8');ok(guide.includes('id="chat"')&&guide.includes('crews are self-selected'),'Guide documents use/privacy boundaries');
console.log(`PASS: ${checks} crew-chat bilingual UI, text safety, feature/role integration and generated-schema checks. No live data changed.`);
