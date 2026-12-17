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
  const r=await fetch(url,{method,headers:{'Content-Type':'application/json',...(bearer?{Authorization:'Bearer '+bearer}:{})},
    redirect:'error',signal:AbortSignal.timeout(12000),body:body===undefined?undefined:JSON.stringify(body)});
  if(!r.ok && method==='GET' && url.startsWith(fs+'/') && url.includes('mask.fieldPaths=')){
    // Only allow technical codes. Never log queries, credentials, IDs or customer data.
    const detail=await r.json().catch(()=>null);
    const reason=detail?.error?.details?.find(d=>d?.reason)?.reason;
    const safe=value=>/^[A-Z_]{1,60}$/.test(value||'')?value:'UNKNOWN';
    console.warn('dashboard-read',r.status,safe(detail?.error?.status),safe(reason));
  }
  requireThat(r.ok,[404,409,412].includes(r.status)?409:502);
  return r.json();
}
