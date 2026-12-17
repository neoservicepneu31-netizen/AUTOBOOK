import {createHash} from 'node:crypto';
import {detachReminders} from '../services/pushServer.js';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {transfer} from '../api/transfer.js';
import {root,fs,accounts,environmentAllowed} from '../services/backend.js';
import {AccessError} from '../services/identity.js';
import {readFileSync} from 'node:fs';
import {pushPlan} from '../services/prevention.js';

const now=Date.parse('2026-12-16T08:00:00Z');
const actor=id=>({user:{localId:id,email:id+'@example.invalid',emailVerified:true},claims:{email:id+'@example.invalid',email_verified:true}});
const seller=actor('seller'),buyer=actor('buyer'),other=actor('other');
const carId='car-1';
const offer={action:'offer',reviewed:true,email:buyer.user.email,carId};
const accept=id=>({action:'accept',carId,invitation:id,confirm:true});
const str=stringValue=>({stringValue});
const val=(d,k)=>d?.fields[k]?.stringValue;
const plain=d=>Object.fromEntries(Object.entries(d.fields).map(([k,v])=>[k,Object.values(v)[0]]));
function fixture(t){
  const db=new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec('CREATE TABLE docs(name TEXT PRIMARY KEY, payload TEXT NOT NULL)');
  const sql=db.prepare('INSERT OR REPLACE INTO docs VALUES (?,?)');
  const get=name=>JSON.parse(db.prepare('SELECT payload FROM docs WHERE name=?').get(name)?.payload||'null');
  let version=0;
  const put=(name,fields)=>sql.run(name,JSON.stringify({name,fields,updateTime:'v'+(++version)}));
  const read=path=>get(root+'/'+path);
  for(const a of [buyer,seller,other])put(root+'/users/'+a.user.localId,{role:str('user'),email:str(a.user.email)});
  put(root+'/cars/car-1',{ownerId:str('seller'),id:str(carId),name:str('Camille Démo'),plate:str('AA-123-BB'),photos:str('4 photos'),grayCardUrl:str('CG'),insurance:str('assurance')});
  put(root+'/cars/car-2',{ownerId:str('seller'),id:str('car-2')});
  for(let i=0;i<8;i++)put(root+'/invoices/'+i,{carId:str(i===7?'car-2':carId),id:str(String(i)),imageUrl:str('scan-original-'+i),type:str(i<5?'maintenance':'fuel'),date:str('2026-12-11'),operations:{arrayValue:['tires']}});
  const garage=uid=>{
    const rows=db.prepare('SELECT payload FROM docs').all().map(row=>JSON.parse(row.payload));
    const cars=rows.filter(d=>d.name.startsWith(root+'/cars/') && val(d,'ownerId')===uid).map(plain);
    const invoices=rows.filter(d=>d.name.startsWith(root+'/invoices/') && cars.some(c=>c.id===val(d,'carId'))).map(plain);
    return {cars,invoices,reminders:pushPlan(cars,invoices)};
  };
  let failAt=-1;
  const request=async(url,body,token,method)=>{
    assert.equal(token,'offline-only');
    if(url===accounts+'lookup')return {users:[buyer,seller,other].map(a=>a.user).filter(u=>body.email?.includes(u.email)||body.localId?.includes(u.localId))};
    if(method==='GET' && url.startsWith(fs+'/')){const d=read(url.slice(fs.length+1));if(!d)throw new AccessError(409);return d;}
    if(url===fs+':batchGet'){const key=body.documents[0];return [get(key)?{found:get(key)}:{missing:key}];}
    assert.equal(url,fs+':commit');
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const [i,w] of body.writes.entries()){
        if(i===failAt)throw Error('interruption simulée');
        const name=w.delete||w.update.name;
        const prior=get(name);
        if(w.currentDocument.exists===false?!!prior:prior?.updateTime!==w.currentDocument.updateTime)throw new AccessError(409);
        if(w.delete)db.prepare('DELETE FROM docs WHERE name=?').run(name);
        else {
          const fields=w.updateMask?{...prior.fields}: {};
          for(const key of w.updateMask?.fieldPaths||Object.keys(w.update.fields)){
            if(key in w.update.fields)fields[key]=w.update.fields[key];else delete fields[key];
          }
          put(name,fields);
        }
      }
      db.exec('COMMIT');return {};
    } catch(e){db.exec('ROLLBACK');throw e;}
  };
  return {read,garage,change:(path,fields)=>put(root+'/'+path,{...read(path).fields,...fields}),
    interrupt:i=>{failAt=i},run:(body,a=seller,at=now,detach=async()=>{})=>transfer(body,a,'offline-only',request,at,detach)};
}

test('isolation obligatoire des projets de test, sélection explicite en production',()=>{
  const cfg=JSON.parse(readFileSync('firebase-applet-config.json'));
  assert.ok(!environmentAllowed({AUTOBOOK_LOCAL_TEST:'isolated',AUTOBOOK_TEST_PROJECT:cfg.projectId}));
  assert.ok(environmentAllowed({AUTOBOOK_LOCAL_TEST:'isolated',AUTOBOOK_TEST_PROJECT:'test-only'},'test-only'));
  assert.ok(!environmentAllowed({VERCEL_ENV:'production'},'prod'));
  assert.ok(environmentAllowed({VERCEL_ENV:'production',AUTOBOOK_PRODUCTION_PROJECT:'prod'},'prod'));
});
test('cession complète, sept scans identiques, rappels et second garage préservés',async t=>{
  const f=fixture(t), before=f.garage('seller');
  const {id}=await f.run({...offer,registration:true,insurance:true});
  assert.equal(f.garage('buyer').invoices.length,0);
  assert.equal(f.garage('seller').invoices.length,8);
  assert.ok(!/scan-original|@example|AA-123|assurance/.test(JSON.stringify(f.read('transfers/car-1'))));
  await f.run(accept(id),buyer);
  const after=f.garage('buyer');
  assert.equal(after.invoices.length,7);
  assert.deepEqual(after.invoices,before.invoices.filter(i=>i.carId===carId));
  assert.deepEqual(after.cars[0],{...before.cars.find(c=>c.id===carId),ownerId:'buyer'});
  assert.deepEqual(after.reminders,before.reminders.filter(p=>p.car===carId));
  assert.equal(f.garage('seller').invoices.length,1);
  assert.equal(f.garage('other').cars.length,0);
  assert.equal(f.read('transfers/car-1'),null);
  await assert.rejects(f.run(accept(id),buyer));
});
test('exclusion des papiers personnels par défaut, factures et photos conservées',async t=>{
  const f=fixture(t);const {id}=await f.run(offer);
  await f.run(accept(id),buyer);
  const car=f.read('cars/car-1');
  assert.equal(car.fields.grayCardUrl.nullValue,null);assert.equal(car.fields.insurance,undefined);
  assert.equal(val(car,'photos'),'4 photos');assert.equal(f.garage('buyer').invoices.length,7);
});
test('annulation par le vendeur ou refus par le destinataire',async t=>{
  for(const [action,a] of [['cancel',seller],['decline',buyer]]){
    const f=fixture(t);const {id}=await f.run(offer);
    await f.run({action,carId,invitation:id},a);
    await assert.rejects(f.run(accept(id),buyer));assert.equal(f.garage('seller').cars.length,2);
  }
});
test('expiration à 24 heures et remplacement sans réutilisation',async t=>{
  const f=fixture(t),{id}=await f.run(offer);
  await assert.rejects(f.run(accept(id),buyer,now+86400000));
  const next=await f.run(offer,seller,now+86401000);
  await assert.rejects(f.run(accept(id),buyer,now+86402000));
  await f.run(accept(next.id),buyer,now+86403000);
});
test('seuls les deux comptes attendus peuvent engager et accepter',async t=>{
  const f=fixture(t);
  await assert.rejects(f.run(offer,other));
  await assert.rejects(f.run({...offer,email:seller.user.email}));
  await assert.rejects(f.run({...offer,reviewed:false}));
  await assert.rejects(f.run({...offer,email:'inconnu@example.invalid'}));
  const {id}=await f.run(offer);
  await assert.rejects(f.run(accept(id),other));
  await assert.rejects(f.run(accept(id),{...buyer,claims:{email_verified:false}}));
  await assert.rejects(f.run({...accept(id),confirm:false},buyer));
  assert.equal(f.garage('buyer').cars.length,0);
});
test('un échec pendant la transaction ne retire ni le dossier ni l’invitation',async t=>{
  const f=fixture(t);const {id}=await f.run(offer);
  f.interrupt(2);await assert.rejects(f.run(accept(id),buyer),/interruption/);
  assert.equal(f.garage('seller').invoices.length,8);assert.ok(f.read('transfers/car-1'));
  f.interrupt(-1);await f.run(accept(id),buyer);
  assert.equal(f.garage('buyer').invoices.length,7);
});
test('une seule acceptation concurrente réussit',async t=>{
  const f=fixture(t);const {id}=await f.run(offer);
  const results=await Promise.allSettled([f.run(accept(id),buyer),f.run(accept(id),buyer)]);
  assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
});
test('dossier modifié ou compte en suppression, cession interrompue',async t=>{
  for(const path of ['users/buyer','users/seller','cars/car-1']){
    const f=fixture(t); const {id}=await f.run(offer);
    f.change(path,{deleting:{booleanValue:true}});
    await assert.rejects(f.run(accept(id),buyer));
    assert.equal(f.garage('seller').invoices.length,8);
  }
});

test('rappels du seul véhicule cédé retirés du compte vendeur',async t=>{
  const f=fixture(t),{id}=await f.run(offer);
  const event=car=>({id:createHash('sha256').update('seller:'+car+':tires:2027-01-11').digest('hex'),kind:'tires',due:'2027-01-11'});
  let data={events:[event(carId),event('car-2')],devices:['phone']};
  const store={read:async()=>({data,etag:'old'}),write:async(_,next,etag)=>{assert.equal(etag,'old');data=next;}};
  await f.run(accept(id),buyer,now,(uid,car)=>detachReminders(uid,car,store));
  assert.deepEqual(data,{events:[event('car-2')],devices:['phone']});
});
test('un échec Push après cession ne provoque pas de nouvelle cession',async t=>{
  const f=fixture(t),{id}=await f.run(offer);
  const result=await f.run(accept(id),buyer,now,async()=>{throw Error('offline')});
  assert.deepEqual(result,{ok:true,remindersPending:true});
  assert.equal(f.garage('buyer').invoices.length,7);
});
