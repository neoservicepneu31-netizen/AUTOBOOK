import test from 'node:test';
import assert from 'node:assert/strict';
import {schedulePreviewTest,deliverPreviewTest} from '../services/pushServer.js';
function setup(){
 const sub=n=>({endpoint:'https://fcm.googleapis.com/fcm/send/'+n,keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}});
 const state={devices:[{sub:sub(1)},{sub:sub(2)}],events:[{next:'2027-01-02'}]};
 let version=1, job;
 const store={read:async()=>({data:structuredClone(state),etag:version}),write:async(_,data,etag)=>{assert.equal(etag,version);Object.assign(state,data);return ++version;}};
 const enqueue=async(topic,msg,options)=>{assert.equal(options.delaySeconds,120);assert.deepEqual(Object.keys(msg),['account','id']);job=msg;};
 return {sub,state,store,enqueue,job:()=>job};
}
test('Preview test sends to one registered device after 120 seconds without changing deadlines',async()=>{
 const {sub,state,store,enqueue,job}=setup();
 assert.equal(await schedulePreviewTest('A',sub(2),store,enqueue,1000000),202);
 assert.equal(await schedulePreviewTest('A',sub(2),store,enqueue,1000001),429);
 const out=[],send=async s=>out.push(s.endpoint);
 await assert.rejects(deliverPreviewTest(job(),store,send,1119999));
 await deliverPreviewTest(job(),store,send,1120000);
 await deliverPreviewTest(job(),store,send,1121000);
 assert.deepEqual(out,[sub(2).endpoint]);assert.deepEqual(state.events,[{next:'2027-01-02'}]);
});
test('Unknown, expired or removed preview subscription cannot receive a test',async()=>{
 const {sub,state,store,enqueue,job}=setup();
 assert.equal(await schedulePreviewTest('A',sub(3),store,enqueue,1000000),409);
 await schedulePreviewTest('A',sub(2),store,enqueue,1000000);
 await deliverPreviewTest(job(),store,assert.fail,1700000);
 state.devices.pop();
 await deliverPreviewTest(job(),store,assert.fail,1120000);
});
