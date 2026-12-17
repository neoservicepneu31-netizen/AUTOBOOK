import test from 'node:test';
import assert from 'node:assert/strict';
import {federatedClient,federationReady} from '../services/federation.js';
import {missingReleaseSettings} from '../services/releaseCheck.js';
const env={AUTOBOOK_OIDC:'enabled',VERCEL:'1',VERCEL_ENV:'preview'};
const cfg={projectId:'demo-auto',messagingSenderId:'123456789',appId:'1:123456789:web:demo'};
test('OIDC rejects mixed keys, unknown environments and mismatched project numbers',()=>{
  for(const override of [{VERCEL:''},{VERCEL_ENV:'development'},{AUTOBOOK_SERVICE_ACCOUNT:'fixture'},{AUTOBOOK_OIDC:'yes'}])
    assert.throws(()=>federatedClient({...env,...override},cfg));
  assert.equal(federationReady(env,{...cfg,messagingSenderId:'987654321'}),false);
});
test('OIDC uses the isolated provider and a fresh subject token without network',async()=>{
  let i=0;
  const client=federatedClient(env,cfg,async()=>'fixture'+(++i));
  assert.equal(await client.retrieveSubjectToken(),'fixture1');
  assert.equal(await client.retrieveSubjectToken(),'fixture2');
  assert.ok(client.audience.endsWith('/providers/vercel-preview'));
  assert.equal(client.getServiceAccountEmail(),'autobook-server@demo-auto.iam.gserviceaccount.com');
});
test('production OIDC requires matching Firebase configuration',()=>{
  const prod={...env,VERCEL_ENV:'production',AUTOBOOK_PRODUCTION_PROJECT:cfg.projectId,AUTOBOOK_GEMINI_SERVER_KEY:'fixture',
    AUTOBOOK_MANAGER_EMAIL:'demo@example.invalid',AUTOBOOK_MANAGER_UIDS:'demo',AUTOBOOK_TRANSFERS:'off'};
  assert.deepEqual(missingReleaseSettings(prod,cfg.projectId,cfg),[]);
  assert.deepEqual(missingReleaseSettings(prod,cfg.projectId,{...cfg,projectId:'demo-other'}),['AUTOBOOK_OIDC']);
});
