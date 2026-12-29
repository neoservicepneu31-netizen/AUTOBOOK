import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {pushPlan,checkLabels} from '../services/prevention.js';
import {calculateMaintenanceStatus} from '../services/mechanicRules.ts';

test('Facture → serveur → contrôle confirmé → rappel à 15 jours sans doublon',async t=>{
  const now=day=>Date.parse(day+'T11:00:00Z');
  t.mock.timers.enable({apis:['Date'],now:now('2026-12-19')});
  const result=await build({entryPoints:['services/pushServer.js'],write:false,bundle:true,platform:'node',format:'cjs',
    plugins:[{name:'isolated',setup(b){
      b.onResolve({filter:/identity\.js$|^@vercel\/blob$|^web-push$/},a=>({path:a.path,external:true}));
    }}]});
  const files=new Map(),sent=[],mod={exports:{}};
  const mocks={
    './identity.js':{identity:async()=>({user:{localId:'demo',emailVerified:true,email:'a@example.invalid'},claims:{email_verified:true,email:'a@example.invalid'}})},
    '@vercel/blob':{
      get:async p=>files.get(p)||null,
      put:async(p,stream)=>{const blob={etag:String(Math.random())};files.set(p,{stream,blob});return blob},
      list:async({prefix})=>({blobs:[...files.keys()].filter(k=>k.startsWith(prefix)).map(pathname=>({pathname}))})
    },
    'web-push':{generateVAPIDKeys:()=>({publicKey:'test'}),sendNotification:async(_,s)=>sent.push(JSON.parse(s))}
  };
  const require=createRequire(import.meta.url);
  new Function('module','require','process',result.outputFiles[0].text)(mod,key=>{
    if(key==='node:crypto')return require(key);
    assert.ok(Object.hasOwn(mocks,key),key);return mocks[key];
  },{env:{VERCEL_ENV:'production',CRON_SECRET:'local',BLOB_STORE_ID:'fake'}});
  const sub={endpoint:'https://fcm.googleapis.com/fcm/send/fiction',keys:{auth:'a'.repeat(22),p256dh:'b'.repeat(87)}};
  const car={id:'clio',name:'Renault Clio',fuelType:'essence',initialKm:12000,firstRegistrationDate:'2026-12-19'};
  const bills=[{id:'p',carId:'clio',date:'2026-12-18',type:'maintenance',title:'Montage pneus',operations:['tires'],km:12000}];
  const notices=[];
  const request=async action=>{
    const req={method:action?'POST':'GET',headers:{authorization:'Bearer local'},body:{action,sub,plan:pushPlan([car],bills,notices)}};
    await mod.exports.default(req,{setHeader(){},status(s){assert.equal(s,200);return this},json(x){return x}});
  };
  const pressure=()=>sent.filter(m=>m.body.includes('pression des pneus')).length;
  const day=async d=>{t.mock.timers.setTime(now(d));await request();await request()};
  const pending=()=>calculateMaintenanceStatus(car,bills,notices).pendingTasks.some(x=>x.id==='check_tires');
  await request('enable');
  assert.equal(sent[0].tag,'test-serveur');
  await day('2027-01-17');assert.equal(pressure(),0);assert.equal(pending(),false);
  await day('2027-01-18');assert.equal(pressure(),1);assert.equal(pending(),true);
  await day('2027-01-19');
  notices.push({carId:'clio',title:checkLabels.check_tires,actionDone:true,date:new Date().toISOString()});
  assert.equal(pending(),false);
  await request('sync');
  await day('2027-02-02');assert.equal(pressure(),1);assert.equal(pending(),false);
  await day('2027-02-03');assert.equal(pressure(),2);assert.equal(pending(),true);
  await request('sync');await request();assert.equal(pressure(),2);
  assert.ok(sent.every(m=>!JSON.stringify(m).includes('clio')));
  bills.push({...bills[0],id:'oil',operations:['oilChange'],title:'Vidange'});
  await request('sync');
  car.readings=[{day:'2027-02-03',km:32000,source:'manual'}];
  await request('sync');
  await day('2027-02-04');
  await request('sync');
  await day('2027-02-05');
  await day('2027-12-18');
  assert.equal(sent.filter(m=>m.body.includes('Vidange moteur')).length,1);
  assert.ok(sent.some(m=>m.body.includes('kilométrage atteint')));

  bills.push({id:'fluid',carId:car.id,date:'2027-01-10',type:'maintenance',title:'Liquide',operations:['coolant'],km:18000,nextKm:{coolant:32000}});
  await request('sync');
  await day('2027-12-19');
  await request('sync');
  await day('2027-12-20');
  assert.equal(sent.filter(m=>m.body.includes('Liquide de refroidissement · kilométrage atteint')).length,1);
});
