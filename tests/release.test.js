import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync} from 'node:crypto';
import {missingReleaseSettings} from '../services/releaseCheck.js';

test('preview builds remain isolated and do not require production secrets',()=>{
  assert.deepEqual(missingReleaseSettings({VERCEL_ENV:'preview'},'test'),[]);
});
test('production refuses incomplete or mixed credentials without printing them',()=>{
  const env={VERCEL_ENV:'production',AUTOBOOK_PRODUCTION_PROJECT:'live',
    AUTOBOOK_MANAGER_UIDS:'one,two',AUTOBOOK_SERVICE_ACCOUNT:'private fixture value'};
  const errors=missingReleaseSettings(env,'live');
  assert.deepEqual(errors,['AUTOBOOK_GEMINI_SERVER_KEY','AUTOBOOK_MANAGER_EMAIL','AUTOBOOK_MANAGER_UIDS','AUTOBOOK_SERVICE_ACCOUNT','AUTOBOOK_TRANSFERS']);
  assert.ok(!JSON.stringify(errors).includes('fixture'));
});
test('only the matching service account passes, without enabling account deletion',()=>{
  const {privateKey}=generateKeyPairSync('rsa',{modulusLength:2048});
  const data={type:'service_account',project_id:'live',client_email:'app@live.iam.gserviceaccount.com',
    private_key:privateKey.export({type:'pkcs8',format:'pem'})};
  const env={VERCEL_ENV:'production',AUTOBOOK_PRODUCTION_PROJECT:'live',AUTOBOOK_GEMINI_SERVER_KEY:'fixture',
    AUTOBOOK_MANAGER_EMAIL:'owner@example.invalid',AUTOBOOK_MANAGER_UIDS:'owner',
    AUTOBOOK_SERVICE_ACCOUNT:JSON.stringify(data),AUTOBOOK_TRANSFERS:'enabled'};
  assert.deepEqual(missingReleaseSettings(env,'live'),[]);
  assert.deepEqual(missingReleaseSettings({...env,AUTOBOOK_TRANSFERS:'off'},'live'),[]);
  data.project_id='test';
  env.AUTOBOOK_SERVICE_ACCOUNT=JSON.stringify(data);
  assert.deepEqual(missingReleaseSettings(env,'live'),['AUTOBOOK_SERVICE_ACCOUNT']);
});

test('production never falls back to the legacy key or accepts a duplicate',()=>{
  for(const value of [undefined,'',' old ']){
    const errors=missingReleaseSettings({VERCEL_ENV:'production',API_KEY:'old',AUTOBOOK_GEMINI_SERVER_KEY:value},'live');
    assert.ok(errors.includes('AUTOBOOK_GEMINI_SERVER_KEY'));
  }
});
