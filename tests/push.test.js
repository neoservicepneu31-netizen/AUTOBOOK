import test from 'node:test';
import assert from 'node:assert/strict';
import {generateVAPIDKeys, generateRequestDetails} from 'web-push';
import { randomBytes } from 'node:crypto';
import handler,{deliver,subscription,nextDate} from '../services/pushServer.js';
const make = () => ({endpoint:'https://fcm.googleapis.com/fcm/send/'+randomBytes(18).toString('hex'),keys:{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey}});
const device=make();
function memory(devices=[device]){
  let rev=1,data={devices:devices.map(sub=>({sub})),next:{tires:'2026-12-30',oil:'2027-01-15',fluids:'2027-01-15'}};
  return {read:async()=>({data:structuredClone(data),etag:rev}),write:async(_,s,t)=>{if(t!==rev)throw Error('conflict');data=structuredClone(s);return ++rev}};
}
test('Paris calendar, short month and year rollover',()=>{
 assert.equal(nextDate('2026-12-17','tires'),'2027-01-01');
 assert.equal(nextDate('2028-01-31','oil'),'2028-02-29');
 assert.equal(nextDate('2027-01-31','fluids'),'2027-02-28');
});
test('only approved push hosts and valid subscription keys',()=>{
 assert.ok(subscription(device));assert.equal(subscription({...device,endpoint:'https://example.com/'}),null);
 assert.ok(subscription({...device,endpoint:'https://web.push.apple.com/Q'}));
 assert.equal(subscription({...device,keys:{}}),null);
 const req=generateRequestDetails(device,'test',{vapidDetails:{subject:'https://autobook-pro.vercel.app',...generateVAPIDKeys()}});
 assert.ok(req.body.length>4);assert.ok(req.headers.Authorization);
});
test('no early send, single alert, independent periods, no duplicate',async()=>{
 const store=memory(),messages=[],run=day=>deliver('demo',day,async(_,payload)=>messages.push(JSON.parse(payload).body),store);
 await run('2026-12-29');assert.equal(messages.length,0);
 await run('2026-12-30');await run('2026-12-30');assert.equal(messages.length,1);assert.match(messages[0],/pneus/);
 await run('2027-01-14');await run('2027-01-15');assert.equal(messages.length,3);assert.match(messages[2],/huile.*refroidissement/);
});
test('expired subscriptions removed and temporary failure retried only once per recipient',async()=>{
 const store=memory([device,make(),make()]);let attempts=0;
 const send=async()=>{attempts++;if(attempts===2)throw {statusCode:410};if(attempts===3)throw {statusCode:503}};
 await deliver('d','2026-12-30',send,store);
 await deliver('d','2026-12-31',send,store);
 assert.equal(attempts,4);assert.equal((await store.read()).data.devices.length,2);
});
test('cron blocked without a valid secret',async()=>{
 const reply={setHeader(){},status(s){this.s=s;return this},json(){}};
 await handler({method:'GET',headers:{}},reply);assert.equal(reply.s,401);
});
test('worker displays server payload while no page is open',async()=>{
 const {readFileSync}=await import('node:fs');const events={};let body;
 new Function('self',readFileSync('sw.js','utf8'))({addEventListener:(k,fn)=>events[k]=fn,registration:{showNotification:async(_,p)=>{body=p.body}}});
 events.push({data:{json:()=>({body:'Test AutoBook'})},waitUntil(){}});
 assert.equal(body,'Test AutoBook');
 let ack,done;
 const worker={addEventListener:(k,fn)=>events[k]=fn,registration:{showNotification:async()=>{}},clients:{matchAll:async()=>[{postMessage:m=>ack=m}]}};
 new Function('self',readFileSync('sw.js','utf8'))(worker);
 events.push({data:{json:()=>({tag:'test-serveur'})},waitUntil(v){done=v}});
 await done;
 assert.equal(ack.type,'AUTOBOOK_PUSH_RECEIVED');
});test('envoi facture à J-15 puis au jour J, une seule fois',async()=>{
 const store=memory(),row=await store.read();
 row.data.next={};row.data.events=[{kind:'oilChange',id:'a',next:'2026-12-15',due:'2026-12-30'}];
 await store.write('d',row.data,row.etag);
 const messages=[];
 for(const d of ['14','15','15','16','30','31'])await deliver('d','2026-12-'+d,async(_,v)=>messages.push(v),store);
 assert.equal(messages.length,2);
 assert.ok(messages.every(m=>m.includes('Vidange moteur')&&m.includes('30/12/2026')));
});
test('Push après validation de pression, aucun envoi avant J+15, aucun doublon',async()=>{
 const store=memory(),row=await store.read(),messages=[];
 row.data.next={};
 row.data.events=[{kind:'check_tires',id:'a',next:'2027-01-01',due:'2027-01-01'},{kind:'check_oil',id:'b',next:'2027-01-17',due:'2027-01-17'}];
 await store.write('demo',row.data,row.etag);
 const run=day=>deliver('demo',day,async(_,payload)=>messages.push(JSON.parse(payload).body),store);
 await run('2026-12-31');assert.equal(messages.length,0);
 await run('2027-01-01');await run('2027-01-01');
 assert.equal(messages.length,1);assert.match(messages[0],/pression des pneus/);
 assert.equal((await store.read()).data.events[0].next,'2027-01-16');
 assert.equal((await store.read()).data.events[1].next,'2027-01-17');
});

test('Rappels du 2 et du 18 janvier : heures simulées, rattrapage et absence de doublons', async()=>{
 const store=memory(),row=await store.read(),messages=[];
 row.data.next={};
 row.data.events=['check_tires','check_fluids','check_oil','check_brakes'].map((kind,i)=>{
   const due=i?'2027-01-18':'2027-01-02';
   return {id:kind,kind,due,next:due};
 });
 await store.write('demo',row.data,row.etag);
 const run=day=>deliver('demo',day,async(_,payload)=>messages.push(JSON.parse(payload).body),store);
 await run('2027-01-01');assert.equal(messages.length,0);
 await run('2027-01-02');await run('2027-01-02');
 assert.equal(messages.length,1);assert.match(messages[0],/pression des pneus/);
 await run('2027-01-16');assert.equal(messages.length,1);
 await run('2027-01-18');await run('2027-01-18');
 assert.equal(messages.length,2);
 for(const label of ['huile','liquide de frein','Refroidissement'])assert.ok(messages[1].includes(label));
});
test('Une longue série de rappels signale les autres échéances sans couper une phrase',async()=>{
 const store=memory(),row=await store.read(),messages=[];
 const day='2027-01-02';
 row.data.next={};
 row.data.events=['oilChange','belt','coolant','inspection','brakes','tires','other'].map(kind=>({kind,id:kind,next:day,due:day}));
 await store.write('demo',row.data,row.etag);
 await deliver('demo',day,async(_,payload)=>messages.push(JSON.parse(payload).body),store);
 assert.equal(messages.length,1);assert.ok(messages[0].length<=190);
 assert.match(messages[0],/Autres rappels.*\(6\)/);
});
