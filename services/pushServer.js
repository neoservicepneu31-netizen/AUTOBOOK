import { createHash, timingSafeEqual } from 'node:crypto';
import firebase from '../firebase-applet-config.json' with { type: 'json' };
import { get, put, list, BlobNotFoundError } from '@vercel/blob';
import { generateVAPIDKeys, sendNotification } from 'web-push';


const digest = value => createHash('sha256').update(value).digest('hex');
const scope = process.env.VERCEL_ENV === 'production' ? 'live' : 'preview';
const prefix = 'autobook/' + scope + '/';
const labels = {tires:'pression des pneus', oil:'niveau d’huile', fluids:'liquide de refroidissement'};
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone:'Europe/Paris' });
export function nextDate(day, kind) {
  const d = new Date(day+'T12:00:00Z');
  if (kind === 'tires') d.setUTCDate(d.getUTCDate()+15);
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
  if (!pending.length || !state.devices.length) return 0;
  state.lease = Date.now()+120000;
  const tag = await storage.write(path,state,row.etag);
  const payload = JSON.stringify({body:'À contrôler : '+pending.map(k=>labels[k]).join(', ')+'.',tag:'maintenance-'+day});
  const retained = [];
  let count = 0;
  for (const device of state.devices) {
    if (!subscription(device.sub)) continue;
    try {
      const batch=pending.map(k=>state.next[k]).join(':');
      if (device.sent !== batch) await send(device.sub,payload);
      device.sent = batch;
      count++;
    } catch (error) {
      if ([404,410].includes(error.statusCode)) continue;
    }
    retained.push(device);
  }
  if (count === retained.length) for (const kind of pending) state.next[kind]=nextDate(day,kind);
  state.devices=retained;
  state.lease=0;
  await storage.write(path,state,tag);
  return count;
}

async function uidFromToken(header) {
  if (!header?.startsWith('Bearer ')) return null;
  const response=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(firebase.apiKey),
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:header.slice(7)}),signal:AbortSignal.timeout(6000)});
  if (!response.ok) return null;
  const user=(await response.json()).users?.[0];
  return user && !user.disabled ? user.localId : null;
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
  try {
    const day=dateFormat.format(new Date());
    const uid=cron ? null : await uidFromToken(auth);
    if (!cron && !uid) return reply(401);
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
    const row=await store.read(path);
    const state=row?.data || {devices:[],next:Object.fromEntries(Object.keys(labels).map(k=>[k,nextDate(day,k)]))};
    const device=subscription(sub);
    const known=device && state.devices.find(d=>d.sub.endpoint===device.endpoint);
    if (action==='status') return reply(200,{key:keys.publicKey,enabled:!!known,scheduled:scope==='live' && !!process.env.CRON_SECRET});
    if (state.lease>Date.now()) return reply(409);
    if (action==='remove' && device) {
      if (!known) return reply(200);
      state.devices=state.devices.filter(d=>d!==known);
    } else if (action==='enable' && device) {
      if (!state.devices.length) state.next=Object.fromEntries(Object.keys(labels).map(k=>[k,nextDate(day,k)]));
      if (!known && state.devices.length>=5) return reply(409);
      if (Date.now()-(state.lastTest||0)<30000) return reply(429);
      state.lastTest=Date.now();
      const etag=await store.write(path,state,row?.etag);
      await send(device,JSON.stringify({body:'Test reçu depuis le serveur AutoBook.',tag:'test-serveur'}));
      if (!known) state.devices.push({sub:device});
      else known.sub=device;
      await store.write(path,state,etag);
      return reply(200,{enabled:true});
    } else return reply(400);
    await store.write(path,state,row?.etag);
    return reply(200);
  } catch { return reply(503,{error:'unavailable'}); }
}
