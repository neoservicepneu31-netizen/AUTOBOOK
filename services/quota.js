import {createHash} from 'node:crypto';
import {fs,root,call,serverToken} from './backend.js';
import {requireThat} from './identity.js';

// One reservation per attempt, even if the provider later fails. This caps
// requests through AutoBook, not tokens or the provider's monetary bill.
const paris=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',month:'2-digit',year:'numeric'});
const maxMonthly=500;
export async function reserveAnalysis(uid,now=Date.now(),request=call,tokenProvider=serverToken){
  const token=await tokenProvider();
  const key=root+'/analysisLimits/'+createHash('sha256').update(uid).digest('hex');
  const monthKey=root+'/analysisLimits/month-'+paris.format(now).replace('/','-');
  const documents=[key,monthKey];
  const rows=await request(fs+':batchGet',{documents},token);
  requireThat(Array.isArray(rows)&&rows.length===2,502);
  // Firestore does not guarantee batchGet response order.
  const [old,monthly]=documents.map(name=>{
    const row=rows.find(r=>r?.found?.name===name||r?.missing===name);
    requireThat(row && (row.found ? row.found.name===name && row.found.updateTime && !row.missing : row.missing===name),502);
    return row.found;
  });
  const used=monthly?Number(monthly.fields?.count?.integerValue):0;
  requireThat(Number.isSafeInteger(used)&&used>=0,502);
  requireThat(used<maxMonthly,402);
  const minute=Math.floor(now/60000);
  const count=old?.fields?.minute?.integerValue===String(minute)
    ? Number(old.fields.count?.integerValue)+1 : 1;
  requireThat(Number.isSafeInteger(count) && count>0 && count<=10,429);
  const fields={minute:{integerValue:String(minute)},count:{integerValue:String(count)}};
  try {
    await request(fs+':commit',{writes:[{update:{name:key,fields},
      currentDocument:old?{updateTime:old.updateTime}:{exists:false}},
      {update:{name:monthKey,fields:{count:{integerValue:String(used+1)}}},
        currentDocument:monthly?{updateTime:monthly.updateTime}:{exists:false}}]},token);
  } catch(e) {
    requireThat(e.status!==409,429);
    throw e;
  }
}
