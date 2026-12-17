import {federationReady} from './federation.js';
import {createPrivateKey} from 'node:crypto';

// Configuration only. No network calls, payloads, secrets or customer data in build logs.
export function missingReleaseSettings(env,project,cfg={}){
  if(env.VERCEL_ENV!=='production')return [];
  const missing=[];
  if(!project || env.AUTOBOOK_PRODUCTION_PROJECT!==project)missing.push('AUTOBOOK_PRODUCTION_PROJECT');
  if(!env.AUTOBOOK_GEMINI_SERVER_KEY?.trim() || env.AUTOBOOK_GEMINI_SERVER_KEY.trim()===env.API_KEY?.trim())missing.push('AUTOBOOK_GEMINI_SERVER_KEY');
  if(!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(env.AUTOBOOK_MANAGER_EMAIL?.trim()||''))missing.push('AUTOBOOK_MANAGER_EMAIL');
  if(!/^[a-zA-Z0-9_-]{1,128}$/.test(env.AUTOBOOK_MANAGER_UIDS?.trim()||''))missing.push('AUTOBOOK_MANAGER_UIDS');
  if(env.AUTOBOOK_OIDC){
    if(cfg.projectId!==project || !federationReady(env,cfg))missing.push('AUTOBOOK_OIDC');
  }else try{
    const data=JSON.parse(env.AUTOBOOK_SERVICE_ACCOUNT);
    if(data.type!=='service_account'||data.project_id!==project||
       !data.client_email?.endsWith('@'+project+'.iam.gserviceaccount.com')||
       typeof data.private_key!=='string'||createPrivateKey(data.private_key).asymmetricKeyType!=='rsa'){
      missing.push('AUTOBOOK_SERVICE_ACCOUNT');
    }
  }catch{missing.push('AUTOBOOK_SERVICE_ACCOUNT');}
  if(!['enabled','off'].includes(env.AUTOBOOK_TRANSFERS))missing.push('AUTOBOOK_TRANSFERS');
  return missing;
}
