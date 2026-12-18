import {test} from 'node:test';
import assert from 'node:assert/strict';
import manager,{handle,clientOnly,ticket} from '../api/manager.js';
import {root} from '../services/backend.js';
import analysis from '../api/analysis.js';
import {authorize,identity} from '../services/identity.js';
import {matchesClient,privateEmail} from '../services/support.ts';
import {db} from '../services/storageService.ts';
import {readFileSync} from 'node:fs';
process.env.AUTOBOOK_MANAGER_UIDS='boss';
process.env.AUTOBOOK_LOCAL_TEST='isolated';
delete process.env.VERCEL_ENV;
process.env.AUTOBOOK_MANAGER_WRITES='enabled';
process.env.AUTOBOOK_ALLOW_DELETE='enabled';
process.env.BLOB_READ_WRITE_TOKEN='mock';
const email='client@example.invalid';
process.env.AUTOBOOK_MANAGER_EMAIL=email;
const account={user:{localId:'boss',email,emailVerified:true,providerUserInfo:[{providerId:'google.com',email}]},claims:{email,email_verified:true,auth_time:Math.floor(Date.now()/1000),firebase:{sign_in_provider:'google.com'}}};
const base={uid:'client',email};
const doc=(name,props)=>({name:'root/'+name,updateTime:'time',fields:Object.fromEntries(Object.entries(props).map(([k,v])=>[k,{stringValue:v}]))});
const records={transfers:[doc('transfers/c',{buyer:'client',seller:'previous'})],users:[doc('users/client',{email,name:'Démo',role:'user',secret:'private'}),doc('users/boss',{email,role:'user'})],
cars:[doc('cars/c',{ownerId:'client',plate:'AA-123-BB',grayCardUrl:'private'}),doc('cars/other',{ownerId:'unknown'})],
invoices:[doc('invoices/f',{carId:'c',imageUrl:'private'}),doc('invoices/o',{carId:'other'})],
notifications:[doc('notifications/n',{userId:'client'})]};
function backend(calls){
  const deleted=new Set();
  return async(url,body)=>{
    calls.push({url,body});
    if(url.endsWith(':commit')){for(const w of body.writes)if(w.delete)deleted.add(w.delete);return {writeResults:[{updateTime:'lock'}]};}
    if(url.includes('mask.fieldPaths=')){
      const u=new URL(url);
      return {documents:records[u.pathname.split('/').pop()].filter(d=>!deleted.has(d.name))};
    }
    if(url.endsWith(':runQuery')){
      const q=body.structuredQuery;
      const f=q.where?.fieldFilter;
      return records[q.from[0].collectionId].filter(d=>!f || d.fields[f.field.fieldPath].stringValue===f.value.stringValue).map(document=>({document}));
    }
    if(url.endsWith('/users/client')) return records.users[0];
    if(url.endsWith(':lookup')) return {users:[{localId:'client',email}]};
    if(url.endsWith(':batchGet')) return body.documents.map(missing=>({missing}));
    return {};
  };
}
test('aucune identité anonyme pour les API gérant et analyse',async()=>{
  for(const endpoint of [manager,analysis]){
    const res={setHeader(){},status(n){this.code=n;return this},json(value){this.value=value}};
    await endpoint({method:'POST',headers:{'content-type':'application/json'},body:{}},res);
    assert.equal(res.code,401);assert.deepEqual(res.value,{ok:false});
  }
  await assert.rejects(identity(''),{status:401});
});
test('gérant vérifié et autorisé, refus des autres sessions',()=>{
  authorize(account,'list');
  for(const change of [{email_verified:false},{firebase:{sign_in_provider:'password'}},{email:'another@example.invalid'},{auth_time:0}]){
    assert.throws(()=>authorize({...account,claims:{...account.claims,...change}},'list'));
  }
  assert.throws(()=>authorize({...account,user:{...account.user,localId:'client'}},'list'));
});
test('réauthentification récente exigée pour la suppression',()=>{
  const older={...account,claims:{...account.claims,auth_time:account.claims.auth_time-360}};
  authorize(older,'list');assert.throws(()=>authorize(older,'delete'));
});
test('refus de suppression du gérant, et d’une adresse différente',()=>{
  for(const uid of ['boss','']) assert.throws(()=>clientOnly(uid,{role:'user',email},email,'boss'));
  assert.throws(()=>clientOnly('client',{role:'admin',email},email,'boss'));
  assert.throws(()=>clientOnly('client',{role:'user',email},'different@example.invalid','boss'));
});
test('recherche accentuée, plaque et adresse masquée',()=>{
  assert.ok(matchesClient('demo',{name:'Démo',email},[]));
  assert.ok(matchesClient('aa123bb',{name:'Démo',email},['AA-123-BB']));
  assert.ok(!privateEmail(email).includes('client'));
});
test('projection sans fichier, autre garage ni gérant',async()=>{
  const calls=[];
  const data=await handle({action:'list'},'boss','mock',backend(calls));
  assert.deepEqual([data.users.length,data.cars.length,data.invoices.length],[1,1,1]);
  assert.ok(!JSON.stringify(data).includes('private'));
  assert.ok(!JSON.stringify(calls).includes('imageUrl'));
  assert.ok(!JSON.stringify(calls).includes('grayCardUrl'));
});
test('réinitialisation par lien exclusivement, aucun effacement',async()=>{
  const calls=[];
  await handle({...base,action:'reset'},'boss','mock',backend(calls));
  assert.deepEqual(calls.at(-1).body,{requestType:'PASSWORD_RESET',email});
  assert.ok(!calls.some(c=>c.url.includes(':delete')));
});
test('refus d’un doublon immédiat',async()=>{
  const f=backend([]);
  await assert.rejects(handle({...base,action:'reset'},'boss','mock',(url,b)=>url.endsWith(':batchGet')?[{found:{updateTime:new Date().toISOString()}}]:f(url,b)),{status:429});
});
test('suivi de demande limité au seul indicateur',async()=>{
  const calls=[];
  await handle({...base,action:'support',pending:true},'boss','mock',backend(calls));
  assert.deepEqual(calls.at(-1).body.writes[0].updateMask.fieldPaths,['passwordResetRequested']);
});
test('aucune suppression sans confirmation explicite ni autorisation de mise en service',async()=>{
  const calls=[];
  await assert.rejects(handle({...base,action:'delete'},'boss','mock',backend(calls)));
  process.env.AUTOBOOK_ALLOW_DELETE='off';
  try{await assert.rejects(handle({...base,action:'delete',confirm:true},'boss','mock',backend(calls)));}
  finally{process.env.AUTOBOOK_ALLOW_DELETE='enabled';}
  assert.ok(!calls.some(c=>c.url.endsWith(':commit')));
});
test('simulation de suppression ciblée, sans toucher à un autre client',async()=>{
  const calls=[],removed=[];
  await handle({...base,action:'delete',confirm:true},'boss','mock',backend(calls),async path=>removed.push(path));
  const deletes=calls.flatMap(c=>c.body?.writes||[]).map(w=>w.delete).filter(Boolean);
  assert.deepEqual(deletes.filter(d=>!d.includes('/analysisLimits/')),['root/transfers/c','root/invoices/f','root/notifications/n','root/cars/c','root/users/client']);
  assert.ok(calls.some(c=>c.url.endsWith('accounts:delete')));
  const batch=calls.find(c=>c.body?.writes?.some(w=>w.delete==='root/cars/c')).body.writes;
  assert.deepEqual(batch.find(w=>w.update?.name===root+'/retiredCars/c')?.update.fields,{retired:{booleanValue:true}});
  assert.equal(removed.length,1);
});
test('échec du retrait des rappels interrompant la suppression définitive',async()=>{
  const calls=[];
  await assert.rejects(handle({...base,action:'delete',confirm:true},'boss','mock',backend(calls),async()=>{throw Error('offline')}));
  assert.ok(!calls.some(c=>c.url.endsWith('accounts:delete')));
});
test('le changement de session vide les documents en mémoire',()=>{
  db.session.set('client');db.invoices.saveAll([{id:'demo'}]);db.session.set('other');
  assert.deepEqual(db.invoices.getAll(),[]);
});
test('aucun privilège transversal dans la règle Firestore locale',()=>{
  const rules=readFileSync('firestore.rules','utf8');
  assert.ok(!rules.includes('isAdmin()')); assert.match(rules,/email_verified == true/);
  assert.match(rules,/request.resource.data.carId == resource.data.carId/);
});

test('pas de données de test présentées comme des demandes réelles',async()=>{
  const data=await handle({action:'list'},'boss','mock',backend([]));
  assert.equal(data.users.filter(x=>x.passwordResetRequested).length,0);
});
test('désactivation des écritures appliquée avant tout appel distant',async()=>{
  const calls=[];
  process.env.AUTOBOOK_MANAGER_WRITES='off';
  try {
    await assert.rejects(handle({...base,action:'mail',text:'bonjour'},'boss','mock',backend(calls)));
    assert.equal(calls.length,0);
    const status=await handle({action:'list'},'boss','mock',backend(calls));
    assert.deepEqual(status.rights,{write:false,remove:false});
  }finally{process.env.AUTOBOOK_MANAGER_WRITES='enabled'}
});
test('l’adresse de connexion doit correspondre au profil avant un envoi',async()=>{
  const calls=[],f=backend(calls);
  await assert.rejects(handle({...base,action:'reset'},'boss','mock',(url,b)=>url.endsWith(':lookup')?{users:[{localId:'client',email:'changed@example.invalid'}]}:f(url,b)),{status:409});
  assert.ok(!calls.some(c=>c.url.includes('sendOobCode')));
});

test('un seul gérant avec UID et adresse Google concordants',()=>{
  try{
    process.env.AUTOBOOK_MANAGER_UIDS='boss,other';
    assert.throws(()=>authorize(account,'list'));
    process.env.AUTOBOOK_MANAGER_UIDS='boss';
    assert.throws(()=>authorize({...account,user:{...account.user,providerUserInfo:[]}},'list'));
    process.env.AUTOBOOK_MANAGER_EMAIL='other@example.invalid';
    assert.throws(()=>authorize(account,'list'));
    delete process.env.AUTOBOOK_MANAGER_EMAIL;
    assert.throws(()=>authorize(account,'list'));
  } finally {
    process.env.AUTOBOOK_MANAGER_UIDS='boss';
    process.env.AUTOBOOK_MANAGER_EMAIL=email;
  }
});

test('console paginée en lecture seule, champs limités, sans requête de projection',async()=>{
  let pages=0;
  const data=await handle({action:'list'},'boss','mock',async(url,body,token,method)=>{
    const u=new URL(url),collection=u.pathname.split('/').pop();
    assert.equal(method,'GET');assert.equal(body,undefined);assert.equal(token,'mock');
    assert.deepEqual(u.searchParams.getAll('mask.fieldPaths'),{
      users:['name','email','role','createdAt','passwordResetRequested'],
      cars:['ownerId','name','plate','initialKm'],invoices:['carId']
    }[collection]);
    if(collection!=='users')return {};
    pages++;
    if(pages===1)return {nextPageToken:'a+b/='};
    assert.equal(u.searchParams.get('pageToken'),'a+b/=');
    return {documents:records.users};
  });
  assert.equal(pages,2);assert.equal(data.users.length,1);assert.deepEqual(data.cars,[]);
});
test('refuser les résultats partiels si pagination invalide ou accès refusé',async()=>{
  for(const page of [{nextPageToken:'loop'},{error:{code:403}},{documents:'invalid'}]){
    await assert.rejects(handle({action:'list'},'boss','mock',async()=>page),{status:502});
  }
});

async function productionFixture(fn){
  const before={...process.env};
  try{
    Object.assign(process.env,{VERCEL_ENV:'production',AUTOBOOK_PRODUCTION_PROJECT:root.split('/')[1],
      AUTOBOOK_MANAGER_EMAIL:'boss@example.invalid',AUTOBOOK_MANAGER_WRITES:'off',BLOB_READ_WRITE_TOKEN:'',BLOB_STORE_ID:'',AUTOBOOK_ALLOW_DELETE:'off'});
    const calls=[],fallback=backend(calls);
    const mock=async(url,body,token,method)=>{
      if(url.includes('accounts:batchGet?')){
        assert.equal(method,'GET');
        const params=new URL(url).searchParams;
        if(!params.has('nextPageToken'))return {users:[{localId:'boss',email:'boss@example.invalid'},
          {localId:'client',email,createdAt:'1700000000000',passwordHash:'private'}],nextPageToken:'a+b'};
        assert.equal(params.get('nextPageToken'),'a+b');
        return {users:[{localId:'new',email:'new@example.invalid'}]};
      }
      if(url.endsWith(':batchGet')&&body.mask)return body.documents.map(name=>name.endsWith('/client')?
        {found:{...records.users[0],name}}:{missing:name}).reverse();
      if(url.includes('/cars?'))throw Error('offline');
      return fallback(url,body);
    };
    await fn(mock,calls);
  }finally{process.env=before}
}
test('annuaire paginé, inscription sans profil, gérant exclu et véhicules indisponibles',()=>productionFixture(async mock=>{
  const data=await handle({action:'list'},'boss','mock',mock);
  assert.deepEqual(data.users.map(u=>[u.id,u.hasProfile]),[['client',true],['new',false]]);
  assert.equal(data.rights.garageAvailable,false);
  assert.equal(data.rights.assist,true);
  assert.equal(data.rights.remove,false);
  assert.ok(!JSON.stringify(data).includes('private'));
}));
test('assistance limitée au suivi, notification et lien contrôlé',()=>productionFixture(async(mock,calls)=>{
  for(const action of ['delete','mail'])await assert.rejects(handle({...base,action},'boss','mock',mock),{status:403});
  for(const input of [{uid:'boss'},{email:'wrong@example.invalid'},{uid:'new',email:'new@example.invalid'}])
    await assert.rejects(handle({...base,action:'reset',...input},'boss','mock',mock));
  assert.ok(!calls.some(c=>c.url.includes('sendOobCode')));
  for(const pending of [true,false])await handle({...base,action:'support',pending},'boss','mock',mock);
  await handle({...base,action:'notify',type:'info',title:'Test',message:'Test'},'boss','mock',mock);
  await handle({...base,action:'reset'},'boss','mock',mock);
  assert.equal(calls.filter(c=>c.url.endsWith(':commit')).length,4);
  assert.deepEqual(calls.at(-1).body,{requestType:'PASSWORD_RESET',email});
}));
test('profils indisponibles ou annuaire en boucle',()=>productionFixture(async mock=>{
  const data=await handle({action:'list'},'boss','mock',async(url,...args)=>{
    if(url.endsWith(':batchGet'))throw Error('offline');
    return mock(url,...args);
  });
  assert.equal(data.users.length,2);
  assert.equal(data.rights.assist,false);
  await assert.rejects(handle({action:'list'},'boss','mock',async()=>({nextPageToken:'loop'})),{status:502});
}));

function inboxMock(){
  const rows=new Map();
  return {
    read:async uid=>rows.get(uid),
    async write(uid,data,etag){
      assert.equal(etag,rows.get(uid)?.etag);
      rows.set(uid,{data,etag:String(Number(etag||0)+1)});
    },
    async index(users){for(const u of users)u.ticket=(await ticket(u.id,{action:'myTicket'},this)).ticket}
  };
}
test('assistance privée avec Firestore hors ligne, réponse et clôture sans fuite',()=>productionFixture(async(mock,calls)=>{
  process.env.BLOB_READ_WRITE_TOKEN='mock';
  const store=inboxMock();
  const api=input=>handle(input,'boss','mock',async(url,...args)=>{
    if(url.includes('firestore.googleapis.com'))throw Error('offline');
    return mock(url,...args);
  },async()=>assert.fail(),store);
  const {ticket:t}=await ticket('client',{action:'ask',message:'Question test'},store);
  assert.equal((await ticket('new',{action:'myTicket'},store)).ticket,null);
  await assert.rejects(ticket('boss',{action:'ask',message:'test'},store));
  const result=await api({action:'list'});
  assert.equal(result.rights.assist,true);assert.equal(result.rights.remove,false);
  assert.equal(result.users[0].ticket.question,'Question test');
  assert.equal(result.users[0].passwordResetRequested,true);
  const reply={...base,action:'notify',title:'Assistance',message:'Réponse test',version:t.version};
  await assert.rejects(api({...reply,email:'wrong@example.invalid'}));
  await api(reply);
  await assert.rejects(api(reply),{status:409});
  const read=(await ticket('client',{action:'myTicket'},store)).ticket;
  assert.equal(read.pending,false);
  assert.ok(read.reply.includes('Réponse test'));
  await api({...base,action:'reset'});
  await assert.rejects(api({...base,action:'reset'}),{status:429});
  assert.equal(calls.filter(c=>c.url.includes('sendOobCode')).length,1);
  assert.deepEqual((await ticket('client',{action:'myTicket'},store)).ticket,read);
}));
test('suppression Pro interdite sans les deux confirmations et sur le compte gérant',()=>productionFixture(async(mock,calls)=>{
  process.env.BLOB_READ_WRITE_TOKEN='mock';
  process.env.AUTOBOOK_ALLOW_DELETE='enabled';
  for(const change of [{},{confirmEmail:email},{confirmUid:'client',confirmEmail:'wrong'},{uid:'boss',confirmUid:'boss',confirmEmail:email}]){
    await assert.rejects(handle({...base,action:'delete',confirm:true,...change},'boss','mock',mock,async()=>assert.fail()));
  }
  assert.ok(!calls.some(c=>c.url.endsWith(':commit')||c.url.endsWith(':delete')));
}));

test('stockage privé par OIDC, suppression simulée du seul client sélectionné',()=>productionFixture(async(mock,calls)=>{
  process.env.BLOB_STORE_ID='fixture';
  process.env.AUTOBOOK_ALLOW_DELETE='enabled';
  const store=inboxMock(),removed=[];
  const baseRequest=backend(calls);
  const request=async(url,...args)=>url.includes('accounts:batchGet?')||url.endsWith(':batchGet')?mock(url,...args):baseRequest(url,...args);
  const api=input=>handle(input,'boss','mock',request,async path=>removed.push(path),store);
  const data=await api({action:'list'});
  assert.equal(data.rights.remove,true);
  assert.equal(data.rights.inbox,true);
  assert.equal(data.rights.write,false);
  const deletion={...base,action:'delete',confirm:true,confirmEmail:email,confirmUid:base.uid};
  await assert.rejects(handle(deletion,'boss','mock',request,async()=>assert.fail(),{read:async()=>{throw Error('offline')}}));
  assert.ok(!calls.some(c=>c.url.endsWith(':commit')));
  await api(deletion);
  assert.equal(removed.length,2);
  assert.deepEqual(calls.find(c=>c.url.endsWith('accounts:update')).body,{localId:'client',disableUser:true});
  assert.deepEqual(calls.find(c=>c.url.endsWith('accounts:delete')).body,{localId:'client'});
}));

test('reprise après désactivation, fichiers déjà absents et aucun autre compte touché',()=>productionFixture(async(mock,calls)=>{
  process.env.BLOB_STORE_ID='fixture';
  process.env.AUTOBOOK_ALLOW_DELETE='enabled';
  const baseRequest=backend(calls);
  const request=async(url,b,...args)=>{
    if(url.endsWith(':lookup'))return {users:[{localId:base.uid,email,disabled:true}]};
    if(url.endsWith(':batchGet')&&b.documents[0].includes('/users/'))return [{found:{...doc('users/client',{email,role:'user',deleting:true}),name:b.documents[0]}}];
    return baseRequest(url,b,...args);
  };
  const store={...inboxMock(),existing:async()=>[]};
  const input={...base,action:'delete',confirm:true,confirmEmail:email,confirmUid:base.uid};
  await handle(input,'boss','mock',request,async()=>assert.fail(),store);
  assert.ok(!calls.some(c=>c.url.endsWith('accounts:update')));
  assert.equal(calls.at(-1).url.endsWith('accounts:delete'),true);
  assert.deepEqual(calls.at(-1).body,{localId:'client'});
  assert.ok(!calls.some(c=>c.body?.writes?.some(w=>w.delete==='root/cars/other'||w.delete==='root/invoices/o')));
}));
test('aucune désactivation si inventaire inaccessible',async()=>{
  const calls=[],api=backend(calls);
  await assert.rejects(handle({...base,action:'delete',confirm:true},'boss','mock',async(url,...args)=>{
    if(url.includes('/transfers?'))throw Error('offline');
    return api(url,...args);
  }),{stage:'inventory'});
  assert.ok(!calls.some(c=>c.url.endsWith(':commit')||c.url.endsWith('accounts:update')));
});
test('refus de terminer si le contrôle final retrouve encore des véhicules',async()=>{
  const calls=[],api=backend(calls);
  await assert.rejects(handle({...base,action:'delete',confirm:true},'boss','mock',async(url,...args)=>{
    if(url.includes('/cars?'))return {documents:records.cars};
    return api(url,...args);
  },async()=>{}),{stage:'verify'});
  assert.ok(!calls.some(c=>c.url.endsWith('accounts:delete')));
});
