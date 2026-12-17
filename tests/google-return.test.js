import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import vm from 'node:vm';

// Exercise the real session observer with deterministic substitutes, no network or credentials.
const source=readFileSync('services/cloudService.ts','utf8');
const code=ts.transpile(source.slice(source.indexOf('class CloudConnector'),source.indexOf('export const cloud =')), {target:ts.ScriptTarget.ES2022});
for(const [scenario,pro,existing,allowed,expected] of [
  ['nouveau client',false,false,false,'user'],
  ['client connu avec rôle ancien',false,true,true,'user'],
  ['gérant autorisé',true,true,true,'admin'],
  ['client refusé en mode pro',true,true,false,'denied'],
  ['retour Google annulé',false,false,false,'cancelled']
]){
  test('Retour Google • '+scenario,async()=>{
    const storage=new Map(),events=[];
    let listener,profile,issue;
    const user={uid:'fiction',email:'fiction@example.invalid',emailVerified:true,getIdTokenResult:async()=>({signInProvider:'google.com'})};
    const auth={currentUser:null};
    const mock={auth,isRealFirebase:true,sameSiteGoogle:true,
      browserLocalPersistence:'local',browserSessionPersistence:'session',
      sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
      GoogleAuthProvider:class{setCustomParameters(){}},
      setPersistence:async(_,p)=>events.push(p),
      signInWithRedirect:async()=>events.push('redirect'),
      getRedirectResult:async()=>{events.push('return');return auth.currentUser?{user}:null},
      signOut:async()=>{auth.currentUser=null},
      onAuthStateChanged:(_,fn)=>{listener=fn},
      db:{},doc:()=>0,getDoc:async()=>({exists:()=>existing,data:()=>({role:'admin'})})};
    const load=()=>vm.runInNewContext(code+';CloudConnector.getInstance()', {...mock});
    const login=load();
    await login.prepareSession(true,pro);
    await login.loginWithGoogle();
    const app=load();
    app.syncUser=async data=>{assert.equal(data.role,'user');events.push('created')};
    app.manager=async action=>{assert.equal(action,'session');events.push('manager');return {authorized:allowed}};
    auth.currentUser=expected==='cancelled'?null:user;
    app.onAuthStateChanged((u,error)=>{profile=u;issue=error;events.push('screen')});
    await listener(auth.currentUser);
    assert.deepEqual(events,[pro?'session':'local','redirect','return',...(pro?['manager']:expected==='user'&&!existing?['created']:[]),'screen']);
    if(expected==='denied'||expected==='cancelled'){
      assert.equal(auth.currentUser,null);assert.equal(profile,null);assert.ok(issue);
    }else assert.equal(profile.role,expected);
  });
}
