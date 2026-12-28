import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';
const source=readFileSync('services/cloudService.ts','utf8');
const code=ts.transpile(source.slice(source.indexOf('class CloudConnector'),source.indexOf('export const cloud =')), {target:ts.ScriptTarget.ES2022});
function fixture(statuses, switchUser=false){
 const calls=[];
 const auth={currentUser:{getIdToken:async force=>{calls.push(force);return 'fixture'}}};
 const fetch=async()=>{
   if(switchUser)auth.currentUser={};
   return Response.json({authorized:true},{status:statuses.shift()});
 };
 const app=vm.runInNewContext(code+';CloudConnector.getInstance()', {auth,fetch,AbortSignal});
 return {app,calls};
}
for(const action of ['list','session'])test('Manager renews once for '+action,async()=>{
 const {app,calls}=fixture([401,200]);
 assert.equal((await app.manager(action)).authorized,true);
 assert.deepEqual(calls,[false,true]);
});
for(const [action,status] of [['reset',401],['support',401],['delete',401],['list',403],['list',503],['session',401]]){
 test('Bounded manager requests '+action+' '+status,async()=>{
  const {app,calls}=fixture([status,status]);
  await assert.rejects(app.manager(action));
  assert.deepEqual(calls,action==='session'?[false,true]:[false]);
 });
}
test('An earlier account cannot populate the new console',async()=>{
 const {app,calls}=fixture([200],true);
 await assert.rejects(app.manager('list'),/Session expirée/);
 assert.deepEqual(calls,[false]);
});

for(const codeName of ['unavailable','deadline-exceeded','permission-denied']){
 test('Garage listener handles '+codeName,()=>{
   let paused=0,closed=0,fail;
   const auth={currentUser:{uid:'demo'}};
   const app=vm.runInNewContext(code+';CloudConnector.getInstance()', {auth,db:{},doc:()=>0,onSnapshot:(_d,_o,_cb,err)=>{fail=err}});
   app.logout=()=>closed++;
   app.watchGarage('demo',()=>{},()=>paused++);
   fail({code:codeName});
   assert.deepEqual([paused,closed],codeName==='permission-denied'?[0,1]:[1,0]);
   auth.currentUser={uid:'another'};
   fail({code:codeName});
   assert.equal(paused+closed,1);
 });
}
test('Offline manager cannot open the console and retains a retry option',async()=>{
 const auth={currentUser:{uid:'demo',emailVerified:true,getIdTokenResult:async()=>({signInProvider:'google.com'}),getIdToken:async()=>'fixture'}};
 let listener,latest;
 const app=vm.runInNewContext(code+';CloudConnector.getInstance()', {
   auth,AbortSignal,TypeError,sameSiteGoogle:false,isRealFirebase:true,
   sessionStorage:{getItem:key=>key==='ab-pro'?'1':null},
   onAuthStateChanged:(_,fn)=>{listener=fn},
   fetch:async()=>{throw new TypeError('offline')}
 });
 app.onAuthStateChanged((u,_message,paused)=>{latest=[u,paused]});
 await listener(auth.currentUser);
 assert.deepEqual(latest,[null,true]);
 assert.equal(auth.currentUser.uid,'demo');
});
