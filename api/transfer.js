import {detachReminders} from '../services/pushServer.js';
import {randomUUID} from 'node:crypto';
import {identity,managers,requireThat,AccessError} from '../services/identity.js';
import {serverToken,call,root,fs,accounts} from '../services/backend.js';

const str=stringValue=>({stringValue});
const bool=booleanValue=>({booleanValue});
const version=d=>({updateTime:d.updateTime});
const patch=(d,fields,remove=[])=>({update:{name:d.name,fields},
  updateMask:{fieldPaths:[...Object.keys(fields),...remove]},currentDocument:version(d)});
const text=(d,k)=>d?.fields?.[k]?.stringValue;
const validId=id=>typeof id==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const active=d=>text(d,'role')==='user' && d.fields.deleting?.booleanValue!==true;
const normalized=s=>String(s||'').trim().toLowerCase();

export async function transfer(body,who,token,request=call,now=Date.now(),detach=detachReminders){
  const {action,carId,invitation}=body;
  const uid=who.user.localId;
  requireThat(validId(uid) && !managers().includes(uid) && who.user.emailVerified===true &&
    who.claims.email_verified===true && who.claims.email===who.user.email);
  requireThat(['offer','accept','cancel','decline'].includes(action) && validId(carId),400);
  const get=async path=>{
    const d=await request(fs+'/'+path,undefined,token,'GET');
    requireThat(d.name===root+'/'+path && d.updateTime,409);
    return d;
  };
  const lookup=async filter=>{
    const data=await request(accounts+'lookup',filter,token);
    const account=data.users?.[0];
    requireThat(data.users?.length===1 && validId(account?.localId) && account.emailVerified===true &&
      !account.disabled && !managers().includes(account.localId),409);
    return account;
  };
  const save=writes=>request(fs+':commit',{writes},token);
  const path='transfers/'+carId;
  if(action==='offer'){
    requireThat(body.reviewed===true && typeof body.email==='string' && body.email.length<=254 &&
      /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(body.email.trim()),400);
    const car=await get('cars/'+carId);
    requireThat(text(car,'ownerId')===uid);
    const seller=await get('users/'+uid);
    const last=Date.parse(seller.fields.lastOfferAt?.timestampValue||'');
    requireThat(!Number.isFinite(last)||now-last>=30000,429);
    requireThat(active(seller));
    const email=normalized(body.email);
    const buyer=await lookup({email:[email]});
    requireThat(buyer.localId!==uid && normalized(buyer.email)===email,409);
    const recipient=await get('users/'+buyer.localId);
    requireThat(active(recipient) && normalized(text(recipient,'email'))===email,409);
    const key=root+'/'+path;
    const rows=await request(fs+':batchGet',{documents:[key]},token);
    const old=rows[0]?.found;
    requireThat(old ? Date.parse(old.fields.expiresAt.timestampValue)<=now : rows[0]?.missing===key,409);
    const id=randomUUID(),expiresAt=new Date(now+86400000).toISOString();
    const fields={id:str(id),carId:str(carId),seller:str(uid),buyer:str(buyer.localId),
      name:str((text(car,'name')||'Véhicule').slice(0,100)),plateEnd:str((text(car,'plate')||'').slice(-3)),
      registration:bool(body.registration===true),insurance:bool(body.insurance===true),
      expiresAt:{timestampValue:expiresAt},carVersion:str(car.updateTime)};
    // Touch both profiles with preconditions so concurrent account closure wins or retries.
    await save([{update:{name:key,fields},currentDocument:old?version(old):{exists:false}},
      patch(seller,{offerRevision:str(id),lastOfferAt:{timestampValue:new Date(now).toISOString()}}),patch(recipient,{offerRevision:str(id)})]);
    return {id,expiresAt};
  }
  const offer=await get(path);
  const sellerId=text(offer,'seller'), buyerId=text(offer,'buyer');
  requireThat(validId(sellerId) && validId(buyerId) && sellerId!==buyerId && !managers().includes(sellerId) && !managers().includes(buyerId));
  requireThat(text(offer,'carId')===carId && text(offer,'id')===invitation && validId(invitation),409);
  requireThat(uid===(action==='cancel'?sellerId:buyerId));
  const consume={delete:offer.name,currentDocument:version(offer)};
  if(action!=='accept'){await save([consume]);return {ok:true};}
  requireThat(body.confirm===true && Date.parse(offer.fields.expiresAt.timestampValue)>now,409);
  const [car,seller,buyer,sellerIdentity]=await Promise.all([
    get('cars/'+carId),get('users/'+sellerId),get('users/'+buyerId),lookup({localId:[sellerId]})]);
  requireThat(sellerIdentity.localId===sellerId && active(seller) && active(buyer) &&
    normalized(text(buyer,'email'))===normalized(who.user.email),409);
  requireThat(text(car,'ownerId')===sellerId && car.updateTime===text(offer,'carVersion'),409);
  const remove=[];

  if(!offer.fields.insurance.booleanValue) remove.push('insurance');
  // Change only ownership. Invoice IDs and attachments remain linked by carId.
  const changes={ownerId:str(uid)};
  if(!offer.fields.registration.booleanValue) changes.grayCardUrl={nullValue:null};
  await save([consume,patch(car,changes,remove),
    patch(seller,{garageRevision:str(invitation)}),patch(buyer,{garageRevision:str(invitation)})]);
  // A separate push store must never turn a committed sale into a reported failure.
  try {await detach(sellerId,carId);}
  catch {return {ok:true,remindersPending:true};}
  return {ok:true};
}

export default async function endpoint(req,res){
  res.setHeader('Cache-Control','private, no-store');
  try {
    requireThat(req.method==='POST',405);
    requireThat(req.headers['content-type']?.startsWith('application/json') && req.body && JSON.stringify(req.body).length<=2048,400);
    const who=await identity(req.headers.authorization);
    requireThat(process.env.AUTOBOOK_TRANSFERS==='enabled',503);
    res.status(200).json(await transfer(req.body,who,await serverToken()));
  }catch(e){res.status(e instanceof AccessError?e.status:503).json({ok:false});}
}
