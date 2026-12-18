import {federationReady,federatedClient} from './federation.js';
import {GoogleAuth} from 'google-auth-library';
import cfg from './project.js';
import {requireThat} from './identity.js';

export const root='projects/'+cfg.projectId+'/databases/'+cfg.firestoreDatabaseId+'/documents';
export const fs='https://firestore.googleapis.com/v1/'+root;
export const accounts='https://identitytoolkit.googleapis.com/v1/projects/'+cfg.projectId+'/accounts:';
export function environmentAllowed(env=process.env,project=cfg.projectId){
  // Local and preview must explicitly select an isolated project, never the historic live project.
  if(env.VERCEL_ENV==='production') return project===env.AUTOBOOK_PRODUCTION_PROJECT;
  return project!=='gen-lang-client-0824762157' && env.AUTOBOOK_LOCAL_TEST==='isolated' &&
    project===env.AUTOBOOK_TEST_PROJECT && env.AUTOBOOK_PRODUCTION_PROJECT!==project;
}
export function serverConfigured(env=process.env){
  return environmentAllowed(env) && (env.AUTOBOOK_OIDC ? federationReady(env,cfg) : !!env.AUTOBOOK_SERVICE_ACCOUNT);
}
export async function serverToken(){
  requireThat(serverConfigured(),503);
  if(process.env.AUTOBOOK_OIDC){
    const {token}=await federatedClient(process.env,cfg).getAccessToken();
    requireThat(token,503);
    return token;
  }
  const credentials=JSON.parse(process.env.AUTOBOOK_SERVICE_ACCOUNT);
  requireThat(credentials.project_id===cfg.projectId && credentials.type==='service_account');
  const auth=new GoogleAuth({credentials,scopes:['https://www.googleapis.com/auth/cloud-platform']});
  const token=await auth.getAccessToken();
  requireThat(token,503);
  return token;
}
export async function call(url,body,bearer,method='POST'){
  const database=root.slice(0,-'/documents'.length);
  const firestore=url.startsWith(fs+'/')||url.startsWith(fs+':');
  const routing=firestore?{'google-cloud-resource-prefix':database,
    'x-goog-request-params':'database='+encodeURIComponent(database)}:{};
  const r=await fetch(url,{method,headers:{'Content-Type':'application/json',...routing,...(bearer?{Authorization:'Bearer '+bearer}:{})},
    redirect:'error',signal:AbortSignal.timeout(12000),body:body===undefined?undefined:JSON.stringify(body)});
  if(!r.ok && firestore){
    // Only allow technical codes. Never log queries, credentials, IDs or customer data.
    const detail=await r.json().catch(()=>null);
    const reason=detail?.error?.details?.find(d=>d?.reason)?.reason;
    const safe=value=>/^[A-Z_]{1,60}$/.test(value||'')?value:'UNKNOWN';
    const message=String(detail?.error?.message||'');
    const cause=message.match(/\bdatastore\.(entities|databases)\.(get|list|create|update|delete|getMetadata)\b/)?.[0]
      || (/insufficient permissions/i.test(message)?'INSUFFICIENT':/disabled/i.test(message)?'DISABLED':/app.?check/i.test(message)?'APP_CHECK':/scope/i.test(message)?'SCOPE':'OTHER');
    const op=url.startsWith(fs+':')?url.slice(fs.length+1):method;
    console.warn('firestore-status',/^(GET|batchGet|commit|runQuery)$/.test(op)?op:'OTHER',r.status,safe(detail?.error?.status),safe(reason),cause);
  }
  requireThat(r.ok,[404,409,412].includes(r.status)?409:502);
  return r.json();
}
