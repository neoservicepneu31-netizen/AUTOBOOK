import {createHash} from 'node:crypto';
import {fs,root,call,serverToken} from './backend.js';
import {requireThat} from './identity.js';

// One counter per user, shared by all instances. A concurrent write loses its
// reservation rather than calling the provider beyond the configured budget.
export async function reserveAnalysis(uid,now=Date.now(),request=call,tokenProvider=serverToken){
  const token=await tokenProvider();
  const key=root+'/analysisLimits/'+createHash('sha256').update(uid).digest('hex');
  const [row]=await request(fs+':batchGet',{documents:[key]},token);
  const old=row?.found;
  requireThat((old?.name===key && old.updateTime) || row?.missing===key,502);
  const minute=Math.floor(now/60000);
  const count=old?.fields?.minute?.integerValue===String(minute)
    ? Number(old.fields.count?.integerValue)+1 : 1;
  requireThat(Number.isSafeInteger(count) && count>0 && count<=10,429);
  const fields={minute:{integerValue:String(minute)},count:{integerValue:String(count)}};
  try {
    await request(fs+':commit',{writes:[{update:{name:key,fields},
      currentDocument:old?{updateTime:old.updateTime}:{exists:false}}]},token);
  } catch(e) {
    requireThat(e.status!==409,429);
    throw e;
  }
}
