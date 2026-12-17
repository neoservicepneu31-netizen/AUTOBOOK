import test from 'node:test';
import assert from 'node:assert/strict';
import {projectFor} from '../services/project.js';
import live from '../firebase-applet-config.json' with {type:'json'};
import {reserveAnalysis} from '../services/quota.js';

test('local et aperçu ciblent la même base de recette même si un identifiant public est présent',()=>{
  for (const VERCEL_ENV of [undefined,'development','preview']){
    const cfg=projectFor({VERCEL_ENV,AUTOBOOK_PRODUCTION_PROJECT:live.projectId});
    assert.equal(cfg.projectId,'autobook-test-nsp');
    assert.equal(cfg.firestoreDatabaseId,'(default)');
    assert.notEqual(cfg.apiKey,live.apiKey);
  }
});
test('refus de la production non confirmée et des environnements mélangés',()=>{
  const env={VERCEL_ENV:'production'};
  assert.throws(()=>projectFor(env));
  assert.throws(()=>projectFor({VERCEL:'1'}));
  assert.throws(()=>projectFor({...env,AUTOBOOK_PRODUCTION_PROJECT:'autobook-test-nsp'}));
  env.AUTOBOOK_PRODUCTION_PROJECT=live.projectId;
  assert.throws(()=>projectFor({...env,AUTOBOOK_LOCAL_TEST:'isolated'}));
  assert.throws(()=>projectFor({...env,AUTOBOOK_TEST_PROJECT:live.projectId}));
  assert.equal(projectFor(env).projectId,live.projectId);
});
function quotaFixture(){
  const rows=new Map();
  const request=async(url,body)=>{
    if(body.documents){
      return body.documents.map(key=>rows.has(key)?{found:rows.get(key)}:{missing:key}).reverse();
    }
    assert.equal(body.writes.length,2);
    for(const {update,currentDocument} of body.writes){
      if(rows.get(update.name)?.updateTime!==currentDocument.updateTime)throw {status:409};
    }
    for(const {update} of body.writes){
      rows.set(update.name,{...update,updateTime:String(Number(rows.get(update.name)?.updateTime||0)+1)});
    }
  };
  return (id='test',at=0)=>reserveAnalysis(id,at,request,async()=>'mock');
}
test('500 analyses partagées, dernière place concurrente et nouveau mois à Paris',async()=>{
  const use=quotaFixture();
  const at=Date.parse('2026-12-31T22:59:59Z');
  for(let n=0;n<499;n++)await use('client'+n,at);
  const result=await Promise.allSettled([use('a',at),use('b',at)]);
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1);
  await assert.rejects(use('c',at),{status:402});
  await use('c',at+1000);
});
test('quota partagé entre instances, limite par client, remise à zéro et concurrence',async()=>{
  const use=quotaFixture();
  for(let n=0;n<10;n++)await use();
  await assert.rejects(use(),{status:429});
  await use('autre');
  await use('test',60000);
  const attempts=await Promise.allSettled([use('test',61000),use('test',61000)]);
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1);
  assert.equal(attempts.find(x=>x.status==='rejected').reason.status,429);
});
test('une réponse de quota absente interdit l’analyse',async()=>{
  await assert.rejects(reserveAnalysis('test',0,async()=>[],async()=>'mock'),{status:502});
});
