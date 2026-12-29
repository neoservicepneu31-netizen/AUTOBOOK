import { createHash, timingSafeEqual } from 'node:crypto';
import {identity} from './identity.js';
import { get, put, list, BlobNotFoundError } from '@vercel/blob';
import { generateVAPIDKeys, sendNotification } from 'web-push';


const digest = value => createHash('sha256').update(value).digest('hex');
const scope = process.env.VERCEL_ENV === 'production' ? 'live' : 'preview';
const prefix = 'autobook/' + scope + '/';
import { pushChecks as checkLabels, validDay, names } from './prevention.js';
const labels = {brakes:'niveau du liquide de frein',tires:'pression des pneus', oil:'niveau d’huile', fluids:'liquide de refroidissement'};
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Paris' });
export function nextDate(day, kind) {
  const d = new Date(day+'T12:00:00Z');
  if (kind === 'odometer') d.setUTCDate(d.getUTCDate()+30);
  else if (kind === 'tires') d.setUTCDate(d.getUTCDate()+15);
  else {
    const n = d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth()+2,0);
    d.setUTCDate(Math.min(n,d.getUTCDate()));
  }
  return d.toISOString().slice(0,10);
}

export function subscription(input) {
  try {
    const {endpoint,keys} = input;
    const url = new URL(endpoint);
    const approved = ['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'];
    if (url.protocol !== 'https:' || url.port || url.username || url.password ||
        url.href !== endpoint || endpoint.length > 2048 || url.hash ||
        !(approved.includes(url.hostname) || url.hostname.endsWith('.notify.windows.com'))) return null;
    if (!/^[\w-]{87}$/.test(keys.p256dh) || !/^[\w-]{22}$/.test(keys.auth)) return null;
    return {endpoint,keys:{auth:keys.auth,p256dh:keys.p256dh}};
  } catch { return null; }
}

const store = {
  async read(path) {
    try {
      const file = await get(path,{access:'private',useCache:false});
      if (!file) return null;
      return {data:await new Response(file.stream).json(),etag:file.blob.etag};
    } catch (e) { if (e instanceof BlobNotFoundError) return null; throw e; }
  },
  async write(path,data,etag) {
    const result = await put(path,JSON.stringify(data),{access:'private',addRandomSuffix:false,
      contentType:'application/json',...(etag ? {allowOverwrite:true,ifMatch:etag} : {})});
    return result.etag;
  }
};

export async function detachReminders(uid,carId,storage=store) {
  const path=prefix+'devices/'+digest(uid)+'.json';
  for(let attempt=0;attempt<3;attempt++){
    const row=await storage.read(path);
    if(!row)return;
    const events=row.data.events||[];
    const remaining=events.filter(e=>e.id!==digest(uid+':'+carId+':'+e.kind+':'+e.due));
    if(remaining.length===events.length)return;
    try{await storage.write(path,{...row.data,events:remaining},row.etag);return;}
    catch(error){if(attempt===2)throw error;}
  }
}

async function signingKeys() {
  const path = prefix+'keys.json';
  const saved = await store.read(path);
  if (saved) return saved.data;
  const keys = generateVAPIDKeys();
  try { await store.write(path,keys); return keys; }
  catch { return (await store.read(path)).data; }
}

export async function deliver(path, day, send, storage=store) {
  const row = await storage.read(path);
  if (!row || row.data.lease > Date.now()) return 0;
  const state = row.data;
  const pending = Object.keys(labels).filter(kind=>state.next[kind]<=day);
  const events=(state.events||[]).filter(e=>e.next && e.next<=day);
  if ((!pending.length && !events.length) || !state.devices.length) return 0;
  state.lease = Date.now()+120000;
  const tag = await storage.write(path,state,row.etag);
  const messages=pending.map(k=>labels[k]);
  for (const e of events) {
    const task=checkLabels[e.kind] || (e.kind==='tires'?'Pression des pneus':e.kind==='inspection'?'Vérifier le contrôle technique':names[e.kind]);
    if (e.kmReached) messages.unshift(task+' · kilométrage atteint');
    else if (Object.hasOwn(checkLabels,e.kind)) messages.push(task);
    else messages.push(task+' · '+(e.due>day?'prévu le ':'échéance du ')+e.due.split('-').reverse().join('/'));
  }
  const unique=[...new Set(messages)];
  const full=unique.join(' · ');
  const body=full.length<=190?full:unique[0]+' · Autres rappels à consulter dans AutoBook ('+(unique.length-1)+')';
  const payload=JSON.stringify({body,tag:'maintenance-'+day});
  const batch=digest(JSON.stringify([pending.map(k=>[k,state.next[k]]),events.map(e=>[e.id,e.next])]));
  const retained = [];
  let count = 0;
  for (const device of state.devices) {
    if (!subscription(device.sub)) continue;
    try {

      if (device.sent !== batch) await send(device.sub,payload);
      device.sent = batch;
      count++;
    } catch (error) {
      if ([404,410].includes(error.statusCode)) continue;
    }
    retained.push(device);
  }
  if (count === retained.length) for (const kind of pending) state.next[kind]=nextDate(day,kind);
  if (count === retained.length) for (const e of events) {
    if (Object.hasOwn(checkLabels,e.kind)) e.next=nextDate(day,e.kind.slice(6));
    else if (e.kind==='tires') e.next=nextDate(day,'tires');
    else e.next=!e.kmReached && e.due>day?e.due:null;
  }
  state.devices=retained;
  state.lease=0;
  await storage.write(path,state,tag);
  return count;
}

// Queue payloads never contain a push subscription or user contact details.
export async function schedulePreviewTest(uid, device, storage, enqueue, now=Date.now()) {
  const account=digest(uid);
  const path=prefix+'devices/'+account+'.json';
  const row=await storage.read(path);
  const target=row?.data.devices.find(d=>d.sub.endpoint===device?.endpoint);
  if (!target || !subscription(target.sub) || !device ||
      target.sub.keys.auth!==device.keys.auth || target.sub.keys.p256dh!==device.keys.p256dh) return 409;
  if (row.data.lease>now || row.data.lastDelayed>now-180000) return 429;
  const id=digest(account+':'+now+':'+device.endpoint);
  target.previewTest={id,due:now+120000};
  row.data.lastDelayed=now;
  await storage.write(path,row.data,row.etag);
  await enqueue('autobook-preview-test',{account,id},{delaySeconds:120,retentionSeconds:600,idempotencyKey:id});
  return 202;
}

async function sendPreview(sub,payload) {
  const keys=await signingKeys();
  await sendNotification(sub,payload,{TTL:300,timeout:6000,
    vapidDetails:{subject:'https://autobook-pro.vercel.app',...keys}});
}

export async function deliverPreviewTest(message,storage=store,send=sendPreview,now=Date.now()) {
  const {account,id}=message||{};
  if (![account,id].every(x=>typeof x==='string' && /^[a-f0-9]{64}$/.test(x))) return;
  const path=prefix+'devices/'+account+'.json';
  const row=await storage.read(path);
  const device=row?.data.devices.find(d=>d.previewTest?.id===id);
  if (!device || !subscription(device.sub) || now>device.previewTest.due+480000) return;
  if (now<device.previewTest.due || row.data.lease>now || device.previewTest.busyUntil>now) throw Error('retry');
  device.previewTest.busyUntil=now+30000;
  const etag=await storage.write(path,row.data,row.etag);
  try {
    await send(device.sub,JSON.stringify({body:'AutoBook Premium · Test différé reçu. Aucun entretien à effectuer.',tag:'preview-'+id}));
  } catch(e) {
    if (![404,410].includes(e.statusCode)) throw e;
    row.data.devices=row.data.devices.filter(d=>d!==device);
  }
  delete device.previewTest;
  await storage.write(path,row.data,etag);
}

async function uidFromToken(header) {
  try {
    const {user,claims}=await identity(header);
    return user.emailVerified===true && claims.email_verified===true && claims.email===user.email ? user.localId : null;
  } catch { return null; }

}

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  const reply=(status,data={})=>res.status(status).json(data);
  const auth=req.headers.authorization;
  const cron=req.method==='GET';
  if (cron) {
    const secret=process.env.CRON_SECRET;
    const expected=Buffer.from('Bearer '+secret);
    const actual=Buffer.from(auth||'');
    if (!secret || actual.length!==expected.length || !timingSafeEqual(expected,actual)) return reply(401);
  } else if (req.method!=='POST') return reply(405);
  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) return reply(503,{error:'storage'});
  let stage='identity';
  try {
    const day=dateFormat.format(new Date());
    const uid=cron ? null : await uidFromToken(auth);
    if (!cron && !uid) return reply(401);
    stage='keys';
    const keys=await signingKeys();
    const send=(sub,payload)=>sendNotification(sub,payload,{TTL:86400,timeout:6000,
      vapidDetails:{subject:'https://autobook-pro.vercel.app',...keys}});
    if (cron) {
      let cursor, sent=0, failed=0;
      do {
        const batch=await list({prefix:prefix+'devices/',cursor,limit:25});
        for (const file of batch.blobs) {
          try { sent+=await deliver(file.pathname,day,send); } catch { failed++; }
        }
        cursor=batch.hasMore ? batch.cursor : undefined;
      } while (cursor);
      return reply(failed?503:200,{sent,failed});
    }
    const {action,sub}=req.body||{};
    const path=prefix+'devices/'+digest(uid)+'.json';
    stage='read';
    const row=await store.read(path);
    const state=row?.data || {devices:[],next:Object.fromEntries(Object.keys(labels).map(k=>[k,nextDate(day,k)]))};
    const device=subscription(sub);
    const known=device && state.devices.find(d=>d.sub.endpoint===device.endpoint);
    if (action==='delayed') {
      if (process.env.VERCEL_ENV!=='preview' || !known) return reply(409);
      stage='queue';
      const {send:enqueue}=await import('@vercel/queue');
      const code=await schedulePreviewTest(uid,device,store,enqueue);
      return reply(code,{queued:code===202});
    }
    if (action==='status') return reply(200,{subscribed:state.devices.length>0,key:keys.publicKey,enabled:!!known,scheduled:scope==='live' && !!process.env.CRON_SECRET});
    if (state.lease>Date.now()) return reply(409);
    const previous=JSON.stringify(state);
    if (action==='sync' || action==='enable') {
      if (action==='sync' && !state.devices.length) return reply(200,{enabled:false});
      if (Array.isArray(req.body.plan)) {
        const events=[];
        const perCar=req.body.plan.every(item=>Array.isArray(item?.checks));
        for (const item of req.body.plan.slice(0,100)) {
          if (!Array.isArray(item.events) || typeof item.car!=='string') return reply(400);
          if (perCar) for (const {kind,due} of item.checks.slice(0,5)) {
            if (!Object.hasOwn(checkLabels,kind) || !validDay(due)) return reply(400);
            const id=digest(uid+':'+item.car+':'+kind+':'+due);
            const old=state.events?.find(e=>e.id===id);
            events.push(old || {id,kind,due,next:due});
          }
          for (const event of item.events.slice(0,7)) {
            if (perCar && event.kind==='tires') continue;
            const {kind,due,alert}=event;
            if(event.kmOnly===true){
              if(!['belt','brakes','coolant'].includes(kind)||event.kmReached!==true||
                 !validDay(event.anchor)||event.anchor>day)return reply(400);
              // Stable across repeated syncs. Never use the invoice day as a calendar deadline.
              const id=digest(uid+':'+item.car+':'+kind+':km:'+event.anchor);
              events.push(state.events?.find(e=>e.id===id)||{id,kind,next:day,kmReached:true});
              continue;
            }
            if (!Object.hasOwn(names,kind)||!validDay(due)||!validDay(alert)||alert>due) return reply(400);
            const id=digest(uid+':'+item.car+':'+kind+':'+due);
            const old=state.events?.find(e=>e.id===id);
            // Keep the calendar due date as a stable key even after an early mileage alert.
            if(['oilChange','belt','brakes','coolant'].includes(kind) && event.kmReached===true && due>day && !old?.kmReached)
              events.push({id,kind,due,next:day,kmReached:true});
            else events.push(old || {id,kind,due,next:alert});
          }
        }
        state.events=events;
        if (perCar) state.next={};
        else {
          for (const kind of Object.keys(labels)) state.next[kind]??=nextDate(day,kind);
          if (events.some(e=>e.kind==='tires')) delete state.next.tires;
        }
      }
    }
    if (action==='sync') {
      if (previous===JSON.stringify(state)) return reply(200,{enabled:true});
      stage='sync';
      await store.write(path,state,row.etag);
      return reply(200,{enabled:true});
    }
    if (action==='remove' && device) {
      if (!known) return reply(200);
      state.devices=state.devices.filter(d=>d!==known);
      if(!state.devices.length) state.events=[];
    } else if (action==='enable' && device) {
      if (!state.devices.length) for (const k of Object.keys(state.next)) state.next[k]=nextDate(day,k);
      if (!known && state.devices.length>=5) return reply(409);
      if (Date.now()-(state.lastTest||0)<30000) return reply(429);
      state.lastTest=Date.now();
      stage='reserve';
      const etag=await store.write(path,state,row?.etag);
      stage='send';
      try {
        await send(device,JSON.stringify({body:'Test reçu depuis le serveur AutoBook.',tag:'test-serveur'}));
      } catch (error) {
        if (![404,410].includes(error.statusCode)) throw error;
        state.devices=state.devices.filter(d=>d!==known);
        if (!state.recoveredAt || Date.now()-state.recoveredAt>60000) {
          state.recoveredAt=Date.now();
          state.lastTest=0;
        }
        await store.write(path,state,etag);
        return reply(410,{error:'expired',code:error.statusCode});
      }
      if (!known) state.devices.push({sub:device});
      else known.sub=device;
      stage='confirm';
      await store.write(path,state,etag);
      return reply(200,{enabled:true});
    } else return reply(400);
    await store.write(path,state,row?.etag);
    return reply(200);
  } catch (error) {
    const code=Number(error?.statusCode)||0;
    console.error('autobook-push',stage,code,error?.name);
    return reply(503,{error:stage,code});
  }
}
