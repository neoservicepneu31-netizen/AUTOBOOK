import {IdentityPoolClient} from 'google-auth-library';
import {getVercelOidcToken} from '@vercel/oidc';

export function federationReady(env,cfg){
  return env.AUTOBOOK_OIDC==='enabled' && !env.AUTOBOOK_SERVICE_ACCOUNT &&
    env.VERCEL==='1' && ['preview','production'].includes(env.VERCEL_ENV) &&
    /^[1-9][0-9]{5,15}$/.test(cfg.messagingSenderId) &&
    cfg.appId?.split(':')[1]===cfg.messagingSenderId &&
    /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(cfg.projectId);
}

export function federatedClient(env,cfg,supply=()=>getVercelOidcToken()){
  if(!federationReady(env,cfg))throw Error('Configuration OIDC invalide');
  const account='autobook-server@'+cfg.projectId+'.iam.gserviceaccount.com';
  return new IdentityPoolClient({
    type:'external_account',
    audience:'//iam.googleapis.com/projects/'+cfg.messagingSenderId+
      '/locations/global/workloadIdentityPools/autobook-pool/providers/vercel-'+env.VERCEL_ENV,
    subject_token_type:'urn:ietf:params:oauth:token-type:jwt',
    token_url:'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+account+':generateAccessToken',
    subject_token_supplier:{getSubjectToken:async()=>supply()},
    scopes:['https://www.googleapis.com/auth/cloud-platform']
  });
}
