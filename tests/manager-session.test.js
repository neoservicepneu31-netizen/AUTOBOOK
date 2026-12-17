import {test} from 'node:test';
import assert from 'node:assert/strict';
import {GoogleAuth} from 'google-auth-library';
import manager from '../api/manager.js';
import cfg from '../services/project.js';

const email='manager@example.invalid';
const project='autobook-test-nsp';
delete process.env.VERCEL_ENV;
Object.assign(process.env,{AUTOBOOK_LOCAL_TEST:'isolated',AUTOBOOK_TEST_PROJECT:project,
  AUTOBOOK_MANAGER_UIDS:'boss',AUTOBOOK_MANAGER_EMAIL:email,AUTOBOOK_MANAGER_WRITES:'disabled'});
const credentials=JSON.stringify({type:'service_account',project_id:project});
async function check(t,{offline=false,provider='google.com',service=credentials,failToken=false,action='session'}={}){
  assert.equal(cfg.projectId,project);
  process.env.AUTOBOOK_SERVICE_ACCOUNT=service;
  const now=Math.floor(Date.now()/1000);
  const claims={email,email_verified:true,sub:'boss',auth_time:now,exp:now+600,
    aud:project,iss:'https://securetoken.google.com/'+project,firebase:{sign_in_provider:provider}};
  const lookup=t.mock.method(globalThis,'fetch',async()=>{
    if(offline) throw Error('private');
    return Response.json({users:[{email,emailVerified:true,localId:'boss',providerUserInfo:[{providerId:'google.com',email}]}]});
  });
  const auth=t.mock.method(GoogleAuth.prototype,'getAccessToken',async()=>{
    if(failToken)throw Error('private');
    return 'fixture';
  });
  const res={setHeader(k,v){this.cache=v},status(code){this.code=code;return this},json(value){this.value=value}};
  await manager({method:'POST',headers:{'content-type':'application/json',
    authorization:'Bearer test.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.fixture'},body:{action}},res);
  assert.equal(res.cache,'private, no-store');
  assert.deepEqual(res.value,res.code===200?{authorized:true}:{ok:false});
  return [res.code,lookup.mock.callCount(),auth.mock.callCount()];
}
for(const [label,options,expected] of [
  ['server unconfigured',{service:''},[503,0,0]],
  ['identity provider offline',{offline:true},[503,1,0]],
  ['wrong login provider',{provider:'password'},[403,1,0]],
  ['wrong server project',{service:credentials.replace(project,'elsewhere')},[403,1,0]],
  ['server credentials unavailable',{failToken:true},[503,1,1]],
  ['verified manager with simulated services',{},[200,1,1]],
  ['reset disabled in read-only mode',{action:'reset'},[403,1,0]]
])test('manager API - '+label,async t=>assert.deepEqual(await check(t,options),expected));
