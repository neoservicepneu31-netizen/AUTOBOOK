import cfg from './project.js';
export class AccessError extends Error {
  constructor(status){super('Accès indisponible');this.status=status;}
}
export function requireThat(value,status=403){if(!value)throw new AccessError(status);}

export async function identity(header){
  requireThat(typeof header==='string' && header.startsWith('Bearer '),401);
  const token=header.slice(7);
  requireThat(token && token.length<12000,401);
  // Only inspect claims after Identity Toolkit has validated the exact token.
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(cfg.apiKey),{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:token}),signal:AbortSignal.timeout(8000)});
  requireThat(response.ok,401);
  const user=(await response.json()).users?.[0];
  requireThat(user?.localId && !user.disabled,401);
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url').toString());
  const now=Date.now()/1000;
  requireThat(claims.sub===user.localId && claims.aud===cfg.projectId && claims.iss==='https://securetoken.google.com/'+cfg.projectId &&
    !claims.firebase?.tenant && claims.exp>now && Number.isInteger(claims.auth_time) && claims.auth_time<=now+30 && claims.auth_time>=Number(user.validSince||0),401);
  return {user,claims};
}

export function managers(){
  return (process.env.AUTOBOOK_MANAGER_UIDS||'').split(',').map(s=>s.trim()).filter(Boolean);
}
export function authorize({user,claims},action){
  const ids=managers();
  const expected=process.env.AUTOBOOK_MANAGER_EMAIL?.trim().toLowerCase();
  requireThat(ids.length===1 && ids[0]===user.localId && expected && expected===user.email?.toLowerCase() &&
    user.providerUserInfo?.some(p=>p.providerId==='google.com' && p.email?.toLowerCase()===expected) &&
    user.emailVerified===true && claims.email_verified===true &&
    claims.email===user.email && claims.firebase?.sign_in_provider==='google.com');
  requireThat(Date.now()/1000-claims.auth_time <= (action==='delete'?300:3600),401);
}
