import {serverToken,serverConfigured,environmentAllowed,call,fs,accounts,root} from '../services/backend.js';
import {createHash,randomUUID} from 'node:crypto';
import {del,get,put,list as listFiles,BlobNotFoundError} from '@vercel/blob';
import cfg from '../services/project.js';
import {identity,authorize,requireThat,managers,AccessError} from '../services/identity.js';

const hash=s=>createHash('sha256').update(s).digest('hex');
const str=stringValue=>({stringValue});
const uidOK=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const basic=['name','email','role','createdAt','passwordResetRequested'];
const decode=d=>Object.fromEntries(Object.entries(d.fields||{}).map(([k,v])=>[k,Object.values(v)[0]]));
const idOf=d=>d.name.split('/').pop();
const enabled=environmentAllowed;
export function clientOnly(uid,member,email,actor){
  requireThat(uidOK(uid) && actor!==uid && !managers().includes(uid) && member.role==='user');
  requireThat(typeof email==='string' && member.email===email && /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(email),409);
}
const production=()=>enabled() && process.env.VERCEL_ENV==='production';
const assist=action=>['reset','support','notify'].includes(action);
// Same private store and OIDC authentication as services/pushServer.js.
const hasStorage=()=>!!(process.env.BLOB_READ_WRITE_TOKEN||process.env.BLOB_STORE_ID);
const removable=()=>process.env.AUTOBOOK_ALLOW_DELETE==='enabled'&&hasStorage();
const allowed=action=>production()?(assist(action)||(action==='delete'&&removable())):process.env.AUTOBOOK_MANAGER_WRITES==='enabled';
const managerEmail=email=>email?.toLowerCase()===process.env.AUTOBOOK_MANAGER_EMAIL?.trim().toLowerCase();

// One private ticket per verified account. Only the server constructs storage paths.
const ticketFolder=()=> 'autobook/'+(production()?'live':'preview')+'/support/';
const ticketPath=uid=>ticketFolder()+hash(uid)+'.json';
const tickets={
  async read(uid){
    try{
      const file=await get(ticketPath(uid),{access:'private',useCache:false});
      if(!file)return null;
      requireThat(file.blob.etag,503);
      return {data:await new Response(file.stream).json(),etag:file.blob.etag};
    }catch(e){if(e instanceof BlobNotFoundError)return null;throw e}
  },
  async write(uid,data,etag){
    await put(ticketPath(uid),JSON.stringify(data),{access:'private',addRandomSuffix:false,
      contentType:'application/json',...(etag?{allowOverwrite:true,ifMatch:etag}:{allowOverwrite:false})});
  },
  async index(users){
    const paths=new Map(users.map(u=>[ticketPath(u.id),u]));
    let cursor;
    do{
      const batch=await listFiles({prefix:ticketFolder(),cursor,limit:100});
      for(const blob of batch.blobs){
        const u=paths.get(blob.pathname);
        if(u)u.ticket=publicTicket((await this.read(u.id))?.data);
      }
      cursor=batch.cursor;
    }while(cursor);
  }
};
const publicTicket=d=>d?{question:d.question,reply:d.reply,pending:d.pending,version:d.version}:null;
export async function ticket(uid,input,storage=tickets){
  requireThat(uidOK(uid)&&!managers().includes(uid));
  const prior=await storage.read(uid);
  const old=prior?.data||{};
  if(input.action==='myTicket')return {ticket:publicTicket(prior?.data)};
  const data={...old};
  const now=Date.now();
  const valid=s=>typeof s==='string'&&s.trim()&&s.length<=800;
  if(input.action==='reset'){
    requireThat(!old.resetAt||now-old.resetAt>60000,429);
    data.resetAt=now;
  }else{
    requireThat((old.version||null)===(input.version||null),409);
    if(input.action==='ask'){
      requireThat(valid(input.message),400);
      requireThat(!old.askedAt||now-old.askedAt>60000,429);
      Object.assign(data,{question:input.message.trim(),askedAt:now,pending:true,reply:''});
    }else if(input.action==='notify'){
      requireThat(valid(input.message)&&typeof input.title==='string'&&input.title.trim()&&input.title.length<150,400);
      data.reply=input.title.trim()+' — '+input.message.trim();
      data.pending=false;
    }else{
      requireThat(input.action==='support'&&typeof input.pending==='boolean',400);
      data.pending=input.pending;
    }
    data.version=randomUUID();
  }
  await storage.write(uid,data,prior?.etag);
  return {ok:true,ticket:publicTicket(data)};
}

async function profilesFor(ids,request,token){
  const found=new Map();
  for(let i=0;i<ids.length;i+=50){
    const documents=ids.slice(i,i+50).map(id=>root+'/users/'+id);
    const rows=await request(fs+':batchGet',{documents,mask:{fieldPaths:[...basic,'deleting']}},token);
    requireThat(Array.isArray(rows)&&rows.length===documents.length,502);
    for(const name of documents){
      const row=rows.find(r=>r?.found?.name===name||r?.missing===name);
      requireThat(row&&!row.error,502);
      if(row.found)found.set(idOf(row.found),row.found);
    }
  }
  return found;
}

export async function directory(actor,request,token){
  const byId=new Map(),seen=new Set();
  const params=new URLSearchParams({maxResults:'500',fields:'nextPageToken,users(localId,email,displayName,createdAt,disabled)'});
  for(;;){
    const page=await request(accounts+'batchGet?'+params,undefined,token,'GET');
    requireThat(page&&!page.error&&Array.isArray(page.users??[]),502);
    for(const {localId:id,email,displayName,createdAt,disabled} of page.users||[]){
      if(!uidOK(id)||actor===id||managers().includes(id)||!email||managerEmail(email))continue;
      const date=new Date(Number(createdAt));
      byId.set(id,{id,email,name:displayName,createdAt:isNaN(+date)?undefined:date.toISOString(),disabled:!!disabled});
    }
    if(!page.nextPageToken)break;
    requireThat(typeof page.nextPageToken==='string'&&!seen.has(page.nextPageToken),502);
    seen.add(page.nextPageToken);
    params.set('nextPageToken',page.nextPageToken);
  }
  const profiles=await profilesFor([...byId.keys()],request,token).catch(()=>null);
  const users=[];
  for(const u of byId.values()){
    const doc=profiles?.get(u.id),data=doc&&decode(doc);
    if(data?.role && data.role!=='user')continue;
    const matched=data?.role==='user'&&data.email===u.email&&!data.deleting;
    users.push({...u,role:'user',name:String((matched&&data.name)||u.name||'Sans nom'),
      hasProfile:!!matched,disabled:u.disabled||!!(doc&&!matched),
      passwordResetRequested:!!matched&&data.passwordResetRequested===true});
  }
  return {users,profilesAvailable:!!profiles};
}

export async function handle(input,actor,token,request=call,remove=del,storage=tickets){
  const {action,uid,email}=input;
  const query=async (collectionId,keys,field,value)=>{
    const structuredQuery={from:[{collectionId}],select:{fields:keys.map(fieldPath=>({fieldPath}))}};
    if(field) structuredQuery.where={fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:str(value)}};
    const rows=await request(fs+':runQuery',{structuredQuery},token);
    requireThat(Array.isArray(rows) && rows.every(r=>!r.error),502);
    return rows.filter(r=>r.document).map(r=>r.document);
  };
  if(action==='list'){
    // Read only the dashboard columns. Do not fetch attachment bytes, even temporarily.
    const list=async (collection,columns)=>{
      const params=new URLSearchParams({pageSize:'200'});
      for(const field of columns)params.append('mask.fieldPaths',field);
      const docs=[],seen=new Set();
      for(;;){
        const page=await request(fs+'/'+collection+'?'+params,undefined,token,'GET');
        requireThat(page && !page.error && (page.documents===undefined || Array.isArray(page.documents)),502);
        docs.push(...(page.documents||[]));
        if(!page.nextPageToken)return docs;
        requireThat(typeof page.nextPageToken==='string' && !seen.has(page.nextPageToken),502);
        seen.add(page.nextPageToken);
        params.set('pageToken',page.nextPageToken);
      }
    };
    const live=production();
    const [directoryData,vehicles,documents]=await Promise.all([
      live?directory(actor,request,token):list('users',basic),
      list('cars',['ownerId','name','plate','initialKm']).catch(e=>{if(!live)throw e;return null}),
      list('invoices',['carId']).catch(e=>{if(!live)throw e;return null})
    ]);
    const users=live?directoryData.users:directoryData.map(d=>({...decode(d),id:idOf(d)})).filter(u=>u.role==='user' && !managers().includes(u.id))
      .map(u=>({id:u.id,name:String(u.name||'Sans nom'),email:String(u.email||''),createdAt:u.createdAt,passwordResetRequested:u.passwordResetRequested===true,role:'user'}));
    const ids=new Set(users.map(u=>u.id));
    const cars=(vehicles||[]).map(d=>{const f=decode(d);return {id:idOf(d),ownerId:f.ownerId,name:String(f.name||'Véhicule'),plate:String(f.plate||''),initialKm:Number(f.initialKm)||0}}).filter(c=>ids.has(c.ownerId));
    const owned=new Set(cars.map(c=>c.id));
    const invoices=(documents||[]).map(d=>({carId:decode(d).carId})).filter(i=>owned.has(i.carId));
    if(live){
      const inbox=hasStorage() && await storage.index(users).then(()=>true).catch(()=>false);
      for(const u of users){
        if(!inbox)delete u.ticket;
        u.legacy=u.passwordResetRequested;
        u.passwordResetRequested=!!(u.passwordResetRequested||u.ticket?.pending);
      }
      return {users,cars,invoices,rights:{write:false,remove:!!(removable()&&inbox&&vehicles&&documents&&directoryData.profilesAvailable),assist:hasStorage()?inbox:directoryData.profilesAvailable,inbox,
      profilesAvailable:directoryData.profilesAvailable,garageAvailable:!!vehicles,documentsAvailable:!!documents}};
    }
    const write=enabled() && process.env.AUTOBOOK_MANAGER_WRITES==='enabled';
    return {users,cars,invoices,rights:{write,remove:!!(write && process.env.AUTOBOOK_ALLOW_DELETE==='enabled' && hasStorage())}};
  }
  requireThat(['mail','reset','notify','support','delete'].includes(action) && uidOK(uid),400);
  requireThat(allowed(action));
  const live=production();
  if(live)requireThat(!managerEmail(email)&&uid!==actor&&!managers().includes(uid));
  if(live&&assist(action)&&hasStorage()){
    const target=(await request(accounts+'lookup',{localId:[uid]},token)).users?.[0];
    requireThat(target?.localId===uid&&!target.disabled&&target.email===email&&!!target.email,409);
    clientOnly(uid,{role:'user',email:target.email},email,actor);
    if(input.legacy===true&&action!=='reset'){
      const d=(await profilesFor([uid],request,token)).get(uid);
      requireThat(d&&decode(d).role==='user'&&decode(d).email===email&&!decode(d).deleting,409);
    }
    const result=await ticket(uid,input,storage);
    if(action==='reset'){
      await request('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='+encodeURIComponent(cfg.apiKey),{requestType:'PASSWORD_RESET',email});
    }else if(input.legacy===true&&(action==='notify'||input.pending===false)){
      const doc=(await profilesFor([uid],request,token)).get(uid);
      requireThat(doc&&decode(doc).email===email&&decode(doc).role==='user',409);
      if(decode(doc).passwordResetRequested)await request(fs+':commit',{writes:[{update:{name:doc.name,fields:{passwordResetRequested:{booleanValue:false}}},updateMask:{fieldPaths:['passwordResetRequested']},currentDocument:{updateTime:doc.updateTime}}]},token);
    }
    return result;
  }
  const profile=live?(await profilesFor([uid],request,token)).get(uid):await request(fs+'/users/'+uid,undefined,token,'GET');
  requireThat(profile || (live&&action==='reset'),409);
  clientOnly(uid,profile?decode(profile):{email,role:'user'},email,actor);
  const authUser=(await request(accounts+'lookup',{localId:[uid]},token)).users?.[0];
  const retry=action==='delete' && decode(profile).deleting===true && !authUser;
  requireThat(retry || (authUser?.localId===uid && authUser.email===email),409);
  if(live&&action!=='delete')requireThat(!authUser.disabled&&(!profile||!decode(profile).deleting),409);
  const commit=writes=>request(fs+':commit',{writes},token);
  const record=()=>({update:{name:root+'/managerEvents/'+randomUUID(),fields:{
    manager:str(hash(actor)),target:str(hash(uid)),action:str(action),date:str(new Date().toISOString())}},currentDocument:{exists:false}});
  const profileWrite=(key,val)=>({update:{name:profile.name,fields:{[key]:{booleanValue:val}}},updateMask:{fieldPaths:[key]},currentDocument:{updateTime:profile.updateTime}});
  if(action==='support'){
    requireThat(typeof input.pending==='boolean',400);
    await commit([profileWrite('passwordResetRequested',input.pending),record()]);
  }else if(action==='notify'){
    requireThat(typeof input.title==='string' && input.title.trim() && input.title.length<200 && typeof input.message==='string' && input.message.trim() && input.message.length<1000 && ['success','info','warning','error'].includes(input.type),400);
    const id=randomUUID();
    await commit([{update:{name:root+'/notifications/'+id,fields:{id:str(id),userId:str(uid),title:str(input.title),message:str(input.message),type:str(input.type),date:str(new Date().toISOString()),read:{booleanValue:false}}},currentDocument:{exists:false}},record()]);
  }else if(action==='delete'){
    requireThat(input.confirm===true && process.env.AUTOBOOK_ALLOW_DELETE==='enabled' && hasStorage());
    if(live){
      requireThat(input.confirmEmail===email && input.confirmUid===uid);
      // Verify private storage is reachable before locking a real customer out.
      await storage.read(uid);
    }
    // Freeze first. A failed operation leaves a locked, retryable profile.
    const lock=await commit([profileWrite('deleting',true),record()]);
    const lockedAt=lock.writeResults?.[0]?.updateTime;
    requireThat(lockedAt,502);
    if(!retry) await request(accounts+'update',{localId:uid,disableUser:true},token);
    const cars=await query('cars',['ownerId'],'ownerId',uid);
    const notes=await query('notifications',['userId'],'userId',uid);
    const pending=[...await query('transfers',['buyer'],'buyer',uid),...await query('transfers',['seller'],'seller',uid)];
    const docs=[];
    for(const car of cars) docs.push(...await query('invoices',['carId'],'carId',idOf(car)));
    const writes=[...pending,...docs,...notes,...cars].map(d=>({delete:d.name,currentDocument:{updateTime:d.updateTime}}));
    for(const car of cars) writes.push({update:{name:root+'/retiredCars/'+idOf(car),fields:{retired:{booleanValue:true}}},currentDocument:{exists:false}});
    writes.push({delete:root+'/analysisLimits/'+hash(uid)});
    requireThat(writes.length<=490,409);
    await remove('autobook/'+(process.env.VERCEL_ENV==='production'?'live':'preview')+'/devices/'+hash(uid)+'.json');
    if(live)await remove(ticketPath(uid));
    if(writes.length) await commit(writes);
    if(!retry) await request(accounts+'delete',{localId:uid},token);
    await commit([{delete:profile.name,currentDocument:{updateTime:lockedAt}},record()]);
  }else{
    requireThat(!authUser.disabled && (!profile||!decode(profile).deleting),409);
    const when=Date.now();
    const key=root+'/managerLimits/'+hash(uid+':'+action);
    const lock=await request(fs+':batchGet',{documents:[key]},token);
    const prior=lock[0]?.found;
    requireThat(prior || lock[0]?.missing===key,502);
    requireThat(!prior || when-Date.parse(prior.updateTime)>60000,429);
    await commit([{update:{name:key,fields:{date:str(new Date().toISOString())}},currentDocument:prior?{updateTime:prior.updateTime}:{exists:false}},record()]);
    if(action==='reset'){
      await request('https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key='+encodeURIComponent(cfg.apiKey),{requestType:'PASSWORD_RESET',email});
    }else{
      requireThat(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL,503);
      const text=input.invite===true?'Bienvenue sur AutoBook. Ouvrez votre garage sur https://autobook-zxwf.vercel.app/':input.text;
      requireThat(typeof text==='string' && text.trim() && text.length<=3000,400);
      await request('https://api.resend.com/emails',{from:process.env.RESEND_FROM_EMAIL,to:[email],subject:input.invite?'Bienvenue sur AutoBook':'Assistance AutoBook',text},process.env.RESEND_API_KEY);
    }
  }
  return {ok:true};
}
export default async function manager(req,res){
  res.setHeader('Cache-Control','private, no-store');
  try {
    requireThat(req.method==='POST',405);
    requireThat(req.headers['content-type']?.startsWith('application/json'),415);
    requireThat(req.headers.authorization?.startsWith('Bearer '),401);
    requireThat(enabled() && serverConfigured(),503);
    const who=await identity(req.headers.authorization);
    if(['ask','myTicket'].includes(req.body?.action)){
      requireThat(production()&&hasStorage(),503);
      requireThat(who.user.emailVerified===true&&who.claims.email_verified===true&&!managerEmail(who.user.email));
      requireThat(!('uid' in req.body)&&!('email' in req.body),400);
      return res.status(200).json(await ticket(who.user.localId,req.body));
    }
    authorize(who,req.body?.action);
    if(req.body.action==='session'){
      await serverToken();
      return res.status(200).json({authorized:true});
    }

    requireThat(req.body.action==='list' || allowed(req.body.action));
    const token=await serverToken();
    res.status(200).json(await handle(req.body,who.user.localId,token));
  }catch(e){res.status(e instanceof AccessError?e.status:503).json({ok:false});}
}
