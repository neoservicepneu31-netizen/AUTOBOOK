import {currentLocale} from '../components/clientLocales';


import { initializeApp } from 'firebase/app';
import { getFirestore as getLiteDb, getDoc as readRemote, doc as remoteDoc } from 'firebase/firestore/lite';
import { 
  getFirestore, 
  collection, 
  getDocs, 
  query, 
  where,
  onSnapshot, 
  doc, 
  setDoc,
  deleteDoc,
  Timestamp,
  limit,
  updateDoc, getDocsFromServer,
  writeBatch
} from 'firebase/firestore';
import { 
  setPersistence, browserLocalPersistence, browserSessionPersistence,
  getAuth, 
  signInWithEmailAndPassword, 
  createUserWithEmailAndPassword, 
  signOut, 
  onAuthStateChanged, 
  sendPasswordResetEmail, sendEmailVerification,
  GoogleAuthProvider,
  signInWithPopup, signInWithRedirect, getRedirectResult,
  User as FirebaseUser
} from 'firebase/auth';
import { User, Car, Invoice, AppNotification } from '../types';

// Import the Firebase configuration
import type isolatedConfig from '../firebase-test.json';
declare const __AUTOBOOK_WEB__: typeof isolatedConfig;
const config = typeof __AUTOBOOK_WEB__ === 'undefined' ? null : __AUTOBOOK_WEB__;
const API_DISABLED_KEY = 'AUTOBOOK_CLOUD_API_DISABLED';
let db: any = null;
let auth: any = null;
let isRealFirebase = false;
// Only the canonical production site serves the matching Firebase sign-in helpers.
const sameSiteGoogle = typeof location !== 'undefined' &&
  location.origin==='https://autobook-zxwf.vercel.app' &&
  config?.projectId?.startsWith('gen-lang-') && config.authDomain===config.projectId+'.firebaseapp.com';

try {
    if (config?.apiKey && config.apiKey !== "VOTRE_API_KEY") {
        const app = initializeApp(sameSiteGoogle ? {...config,authDomain:location.hostname} : config);
        db = getFirestore(app, config.firestoreDatabaseId);
        auth = getAuth(app);
        auth.languageCode = currentLocale();
        isRealFirebase = true;
        console.log("✅ Firebase Initialisé avec succès");
        
    } else {
        console.warn("⚠️ Firebase non configuré (Clé API manquante ou placeholder)");
    }
} catch (e) {
    console.error("❌ Erreur d'initialisation Firebase:");
}

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
    }[];
  }
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  console.error('Échec Firestore', operationType);
  throw new Error('Synchronisation impossible. Vérifiez votre accès et réessayez.');
}

// Firestore may reorder keys and retain additional fields on merge.
function matchesWrite(saved: unknown, sent: unknown): boolean {
  if (Object.is(saved, sent)) return true;
  if (!sent || !saved || typeof sent !== 'object' || typeof saved !== 'object') return false;
  if (sent instanceof Timestamp) {
    const time = saved as Timestamp;
    return time.seconds === sent.seconds && time.nanoseconds === sent.nanoseconds;
  }
  if (Array.isArray(sent) && (!Array.isArray(saved) || saved.length !== sent.length)) return false;
  return Object.entries(sent).every(([key, value]) =>
    matchesWrite((saved as Record<string, unknown>)[key], value));
}

const cleanData = (obj: any): any => {
  if (obj === null || typeof obj !== 'object' || obj instanceof Timestamp) {
    return obj;
  }
  
  if (Array.isArray(obj)) {
    return obj.map(item => cleanData(item)).filter(item => item !== undefined);
  }
  
  const newObj: any = {};
  for (const key in obj) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      const val = obj[key];
      if (val !== undefined) {
        newObj[key] = cleanData(val);
      }
    }
  }
  return newObj;
};

class CloudConnector {
  private static instance: CloudConnector;
  private constructor() {}

  public static getInstance(): CloudConnector {
    if (!CloudConnector.instance) {
      CloudConnector.instance = new CloudConnector();
    }
    return CloudConnector.instance;
  }

  // The selected screen is only an intent. Only the server grants access.
  private async managerProfile(account:FirebaseUser):Promise<User> {
    if(!account.emailVerified || (await account.getIdTokenResult()).signInProvider!=='google.com'
      || auth.currentUser?.uid!==account.uid || (await this.manager('session')).authorized!==true)
      throw new Error('Accès gérant refusé.');
    return {id:account.uid,email:account.email||'',name:account.displayName||'Gérant',role:'admin'};
  }

  async verifyEmail(){
    if(!auth.currentUser) throw new Error('Session expirée');
    auth.languageCode=currentLocale();
    await sendEmailVerification(auth.currentUser);
  }

  public isConnected(): boolean {
    // We only check isRealFirebase. The API_DISABLED_KEY was too aggressive.
    return isRealFirebase;
  }

  public getAuth() {
    return auth;
  }

  public async login(email: string, password: string): Promise<User> {
    if (!this.isConnected()) throw new Error("Cloud non connecté");
    try {
      const userCredential = await signInWithEmailAndPassword(auth, email.trim(), password);
      const firebaseUser = userCredential.user;
      
      // Only the auth observer loads the profile and opens the garage.
      return {id:firebaseUser.uid, email:firebaseUser.email || email.trim(),
        name:firebaseUser.displayName || '', role:'user'};
    } catch (e: any) {
      console.error("Login Error:");
      throw e;
    }
  }

  public async register(email: string, password: string, name: string): Promise<User> {
    if (!this.isConnected()) throw new Error("Cloud non connecté");
    try {
      if(!name.trim() || name.trim().length>=100 || Array.from(password).length<15) throw new Error('Inscription invalide');
      const userCredential = await createUserWithEmailAndPassword(auth, email.trim(), password);
      const firebaseUser = userCredential.user;
      
      const newUser: User = {
        id: firebaseUser.uid,
        email: firebaseUser.email || email.trim(),
        name: name.trim(),
        role: 'user',
        createdAt: new Date().toISOString(),
        isValidated: false
      };
      
      await this.syncUser({...newUser,role:'user',isValidated:false});
      return newUser;
    } catch (e: any) {
      console.error("Register Error:");
      throw e;
    }
  }

  public async loginWithGoogle(): Promise<void> {
    if (!this.isConnected()) throw new Error("Cloud non connecté");
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });
    if (sameSiteGoogle) {
      sessionStorage.setItem('ab-google-return','pending');
      try { await signInWithRedirect(auth, provider); }
      catch(error){ sessionStorage.removeItem('ab-google-return'); throw error; }
      return;
    }
    await signInWithPopup(auth, provider);
  }

  private googleResult?: Promise<string|undefined>;
  private finishGoogleReturn(){
    if(!this.googleResult && sameSiteGoogle && sessionStorage.getItem('ab-google-return')){
      sessionStorage.removeItem('ab-google-return');
      const issue='Connexion Google interrompue. Rouvrez AutoBook dans Chrome ou Safari et réessayez.';
      this.googleResult=getRedirectResult(auth).then(result=>result?.user ? undefined : issue,()=>issue);
    }
    return this.googleResult;
  }

  public async pushRequest(action:'status'|'enable'|'remove'|'sync'|'delayed',sub: PushSubscription|null,plan?:unknown) {
    const token=await auth?.currentUser?.getIdToken();
    if (!token) throw new Error('auth');
    const result=await fetch('/api/push',{method:'POST',redirect:'error',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify({action,sub:sub?.toJSON(),plan}),signal:AbortSignal.timeout(20000)});
    if (!result.ok) {
      const info=await result.json().catch(()=>({}));
      throw new Error(result.status===429?'429':[result.status,info.error,info.code].join('-'));
    }
    return await result.json() as {key:string,enabled:boolean,scheduled:boolean,subscribed:boolean,queued?:boolean};
  }

  public async logout(): Promise<void> {
    try {
      const reg=await navigator.serviceWorker?.getRegistration();
      const sub=await reg?.pushManager?.getSubscription();
      if (sub) {
        try { await this.pushRequest('remove',sub); }
        finally { await sub.unsubscribe(); }
      }
    } catch { console.warn('Désabonnement non confirmé'); }
    if (!this.isConnected()) return;
    await signOut(auth);
    sessionStorage.removeItem('ab-pro');
  }

  public onAuthStateChanged(callback: (user: User | null, error?:string, retryable?:boolean) => void) {
    if (!this.isConnected()) {
      callback(null);
      return () => {};
    }
    let pending=this.finishGoogleReturn();
    return onAuthStateChanged(auth, async (firebaseUser: FirebaseUser | null) => {
      const issue=await pending;
      pending=undefined;
      if(auth.currentUser!==firebaseUser)return;
      if(issue && !firebaseUser){
        sessionStorage.removeItem('ab-pro');
        callback(null,issue);
        return;
      }
      if (firebaseUser) {
        try {
          if(sessionStorage.getItem('ab-pro')==='1'){
            try {
              const manager=await this.managerProfile(firebaseUser);
              if(auth.currentUser?.uid===firebaseUser.uid)callback(manager);
            } catch (error) {
              if(auth.currentUser!==firebaseUser)return;
              if((error as {code?:string})?.code==='auth/network-request-failed'){
                callback(null,'Connexion interrompue',true);
                return;
              }
              await signOut(auth);
              sessionStorage.removeItem('ab-pro');
              callback(null,'Accès professionnel non confirmé. Ouvrez Accès professionnel avec le compte Google du gérant.');
            }
            return;
          }
          if(!firebaseUser.emailVerified){
            callback({id:firebaseUser.uid,role:'user',name:'',email:firebaseUser.email||''});
            return;
          }
          // Lite reads once from the server and preserves quota errors without stream retries.
          const server = getLiteDb(db.app, config.firestoreDatabaseId);
          const userDoc = await readRemote(remoteDoc(server, "users", firebaseUser.uid));
          if (auth.currentUser?.uid!==firebaseUser.uid) return;
          if (userDoc.exists()) {
            const userData = userDoc.data() as User & {deleting?:boolean};
            if(userData.deleting) throw Object.assign(new Error(),{code:'permission-denied'});
            const role = 'user';
            if(auth.currentUser?.uid===firebaseUser.uid)callback({ ...userData, id: firebaseUser.uid, role } as User);
          } else {
            const profile:User={
              id:firebaseUser.uid, email:firebaseUser.email||'',
              name:(firebaseUser.displayName?.trim()||firebaseUser.email?.split('@')[0]||'Utilisateur').slice(0,99),
              role:'user',createdAt:new Date().toISOString(),isValidated:false
            };
            // A verified password account may also have an interrupted registration.
            if(['google.com','password'].includes((await firebaseUser.getIdTokenResult()).signInProvider)){
              if(auth.currentUser!==firebaseUser)return;
              await this.syncUser(profile);
            }
            if(auth.currentUser===firebaseUser)callback(profile);
          }
        } catch (e) {
          console.error("Auth State Change Error:");
          if(auth.currentUser!==firebaseUser)return;
          const code=(e as {code?:string})?.code;
          const message=code==='resource-exhausted'
            ? 'Connexion réussie. La limite de lecture du service est atteinte. Réessayez plus tard, sans changer de mot de passe.'
            : code==='permission-denied'
            ? 'Accès au profil refusé. Contactez l’assistance AutoBook.'
            : 'Connexion réussie. Profil temporairement indisponible. Réessayez plus tard.';
          if(['unavailable','deadline-exceeded','auth/network-request-failed'].includes(code||'')){
            callback(null,message,true);
            return;
          }
          await signOut(auth).catch(()=>{});
          if(!auth.currentUser || auth.currentUser===firebaseUser)callback(null,message);
        }
      } else {
        callback(null);
      }
    });
  }

  async transfer(input:Record<string,unknown>){
    const token=await auth.currentUser?.getIdToken();
    if(!token || !navigator.onLine) throw new Error('Connexion requise');
    const res=await fetch('/api/transfer',{method:'POST',redirect:'error',cache:'no-store',
      signal:AbortSignal.timeout(35000),headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify(input)});
    if(!res.ok) throw new Error(res.status===429?'Patientez 30 secondes entre deux invitations.':res.status===409?'Invitation indisponible. Vérifiez le compte de l’acheteur, la date et le dossier.':
      res.status===503?'Service de cession indisponible. Vérifiez votre garage avant de réessayer.':
      'Action refusée. Vérifiez votre connexion et votre adresse e-mail.');
    const data=await res.json();
    if(!data.ok && !data.id) throw new Error('Action non confirmée.');
    return data;
  }

  watchTransfers(uid:string,field:'buyer'|'seller',update:(rows:any[])=>void,failed:()=>void){
    const q=query(collection(db,'transfers'),where(field,'==',uid));
    return onSnapshot(q,{includeMetadataChanges:true},snap=>{
      if(!snap.metadata.fromCache) update(snap.docs.map(d=>({...d.data(),expiresAt:d.data().expiresAt.toMillis()})));
    },failed);
  }

  watchGarage(uid:string,changed:()=>void,unavailable:()=>void){
    let previous:string|undefined;
    return onSnapshot(doc(db,'users',uid),{includeMetadataChanges:true},snapshot=>{
      if(snapshot.metadata.fromCache)return;
      if(!snapshot.exists())return;
      if(snapshot.data().deleting && auth.currentUser?.uid===uid){void this.logout();return;}
      const next=snapshot.data().garageRevision||'initial';
      if(previous!==undefined && previous!==next) changed();
      previous=next;
    },error=>{
      if(auth.currentUser?.uid!==uid)return;
      if(['unavailable','deadline-exceeded'].includes(error.code)) unavailable();
      else void this.logout();
    });
  }

  async manager(action:string, payload:Record<string,unknown>={}) {
    const account=auth.currentUser;
    if(!account) throw new Error('Session expirée');
    const request=async(force:boolean)=>{
      const token=await account.getIdToken(force);
      if(!token || auth.currentUser!==account)throw new Error('Session expirée');
      const response=await fetch('/api/manager',{method:'POST',redirect:'error',cache:'no-store',
        signal:AbortSignal.timeout(45000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({...payload,action})}).catch(error=>{
          if(action==='session' && (error instanceof TypeError || error?.name==='TimeoutError'))
            throw Object.assign(new Error('Connexion interrompue'),{code:'auth/network-request-failed'});
          throw error;
        });
      if(auth.currentUser!==account)throw new Error('Session expirée');
      return response;
    };
    let res=await request(false);
    // Never replay mutations, even when the response is ambiguous.
    if(res.status===401 && ['session','list'].includes(action))res=await request(true);
    if(!res.ok && action==='delete' && res.status!==401 && res.status!==403){
      const detail=await res.json().catch(()=>({}));
      const steps:Record<string,string>={inventory:'inventaire du garage',storage:'rappels et assistance',lock:'verrouillage du profil',disable:'désactivation de la connexion',documents:'nettoyage des documents',verify:'vérification du garage',profile:'retrait du profil',identity:'suppression de la connexion Firebase'};
      const step=Object.hasOwn(steps,detail.stage)?steps[detail.stage]:'vérification du compte';
      throw new Error('Arrêt pendant l’étape « '+step+' ». Actualisez la fiche avant de reprendre la suppression.');
    }
    if(!res.ok) throw new Error(res.status===429?'Attendez une minute avant de demander un autre envoi.':res.status===401?'Reconnectez-vous avec Google pour confirmer votre identité.':res.status===403?'Accès gérant refusé.':'Opération non confirmée. Actualisez la console.');
    const result=await res.json();
    if(auth.currentUser!==account)throw new Error('Session expirée');
    return result;
  }

  async prepareSession(remember: boolean, pro=false) {
    await setPersistence(auth, remember && !pro ? browserLocalPersistence : browserSessionPersistence);
    if(pro)sessionStorage.setItem('ab-pro','1');
    else sessionStorage.removeItem('ab-pro');
  }

  async resetPassword(email: string) {
    if (!this.isConnected() || !navigator.onLine) throw new Error('Connexion indisponible');
    auth.languageCode = currentLocale();
    await sendPasswordResetEmail(auth, email.trim());
  }

  async setSupport(uid: string, pending: boolean) {
    if (!auth.currentUser || !navigator.onLine) throw new Error('Connexion indisponible');
    await updateDoc(doc(db,'users',uid),{passwordResetRequested:pending});
  }

  async resetForClient(uid:string, expectedEmail:string) {
    await this.manager('reset',{uid,email:expectedEmail});
  }

  public isApiDisabled(): boolean {
    return localStorage.getItem(API_DISABLED_KEY) === 'true';
  }

  public resetActivationFlag(): void {
    localStorage.removeItem(API_DISABLED_KEY);
  }

  /**
   * TEST DE CONNEXION : Tente de lire un document pour voir l'erreur exacte
   */
  async testConnectionDiagnostic(): Promise<{success: boolean, message: string, code?: string}> {
    if (!isRealFirebase) return { success: false, message: "Firebase n'est pas configuré (Clé API manquante)." };
    try {
      await this.manager('session');
      return { success: true, message: "Connexion établie avec succès. Le Cloud est accessible." };
    } catch (e: any) {
      console.error("Diagnostic Error:");
      return { 
        success: false, 
        message: e.message || "Erreur inconnue", 
        code: e.code || "unknown" 
      };
    }
  }

  async syncUser(user: User): Promise<void> {
    if (!this.isConnected()) return;
    const path = `users/${user.id}`;
    try {
        const cleaned = cleanData(user);
        await setDoc(doc(db, "users", user.id), { 
          ...cleaned, 
          lastSync: Timestamp.now(),
          platform: 'web-mobile'
        }, { merge: true });
    } catch (e: any) { 
        if(e.code === 'permission-denied') {
          localStorage.setItem(API_DISABLED_KEY, 'true');
        }
        handleFirestoreError(e, OperationType.WRITE, path);
    }
  }

  async syncCar(car: Car): Promise<void> {
    if (!this.isConnected()) throw new Error('Connexion requise');
    const path = `cars/${car.id}`;
    try {
      const cleaned = cleanData(car);
      await setDoc(doc(db, "cars", car.id), { ...cleaned, lastSync: Timestamp.now() }, { merge: true });
    } catch (e) { 
      handleFirestoreError(e, OperationType.WRITE, path);
    }
  }

  async removeCarAndInvoices(carId:string) {
    const rows=await getDocsFromServer(query(collection(db,'invoices'),where('carId','==',carId)));
    if(rows.size>490)throw new Error('Dossier volumineux');
    const batch=writeBatch(db);
    rows.docs.forEach(d=>batch.delete(d.ref));
    batch.set(doc(db,'retiredCars',carId),{retired:true});
    batch.delete(doc(db,'cars',carId));
    await batch.commit();
  }

  async syncInvoice(invoice: Invoice): Promise<void> {
    if (!this.isConnected()) throw new Error('Cloud non connecté');
    const path = `invoices/${invoice.id}`;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const cleaned = cleanData(invoice);
      const write = setDoc(doc(db, "invoices", invoice.id), { ...cleaned, lastSync: Timestamp.now() }, { merge: true });
      // A delayed acknowledgement can outlive a successful write. Firestore Lite
      // reads the server independently, without the pending local mutation.
      const verified = new Promise<void>(resolve => {
        timer = setTimeout(async () => {
          try {
            const server = getLiteDb(db.app, config.firestoreDatabaseId);
            const snapshot = await readRemote(remoteDoc(server, "invoices", invoice.id));
            const saved = snapshot.data();
            if (saved && matchesWrite(saved, cleaned)) resolve();
          } catch {
            // A failed read is not proof of success. Keep waiting for the write.
          }
        }, 7000);
      });
      await Promise.race([write, verified]);
    } catch (e) {
      handleFirestoreError(e, OperationType.WRITE, path);
    } finally {
      clearTimeout(timer);
    }
  }

  async deleteInvoice(invoiceId: string): Promise<void> {
    if (!this.isConnected()) throw new Error('Connexion requise');
    const path = `invoices/${invoiceId}`;
    try {
      await deleteDoc(doc(db, "invoices", invoiceId));
    } catch (e) { 
      handleFirestoreError(e, OperationType.DELETE, path);
    }
  }

  async fetchUserCars(userId: string): Promise<Car[]> {
    if (!this.isConnected()) return [];
    const path = "cars";
    try {
      const q = query(collection(db, "cars"), where("ownerId", "==", userId));
      const snap = await getDocsFromServer(q);
      return snap.docs.map(d => ({ ...d.data(), id: d.id } as Car));
    } catch (e) { 
      handleFirestoreError(e, OperationType.LIST, path);
      return []; 
    }
  }

  async fetchUserInvoices(carId: string): Promise<Invoice[]> {
    if (!this.isConnected()) return [];
    const path = "invoices";
    try {
      const q = query(collection(db, "invoices"), where("carId", "==", carId));
      const snap = await getDocsFromServer(q);
      return snap.docs.map(d => ({ ...d.data(), id: d.id } as Invoice));
    } catch (e) { 
      handleFirestoreError(e, OperationType.LIST, path);
      return []; 
    }
  }

  async sendNotification(notification: AppNotification): Promise<void> {
    if (!this.isConnected()) return;
    const path = `notifications/${notification.id}`;
    try {
      const cleaned = cleanData(notification);
      await setDoc(doc(db, "notifications", notification.id), { ...cleaned, lastSync: Timestamp.now() }, { merge: true });
    } catch (e) { 
      handleFirestoreError(e, OperationType.WRITE, path);
    }
  }

  async deleteNotification(notificationId: string): Promise<void> {
    if (!this.isConnected()) return;
    const path = `notifications/${notificationId}`;
    try {
      await deleteDoc(doc(db, "notifications", notificationId));
    } catch (e) { 
      handleFirestoreError(e, OperationType.DELETE, path);
    }
  }

  listenToUserNotifications(userId: string, callback: (notifications: AppNotification[]) => void) {
    if (!this.isConnected()) return null;
    const path = "notifications";
    const q = query(collection(db, "notifications"), where("userId", "==", userId));
    return onSnapshot(q, {includeMetadataChanges:true}, (snapshot) => {
      if (snapshot.metadata.hasPendingWrites || snapshot.metadata.fromCache) return;
      const rows = snapshot.docs.map(doc => ({ ...doc.data(), id: doc.id } as AppNotification & {completedAt?: string}));
      rows.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
      // Legacy clients could issue the same check repeatedly before a write was acknowledged.
      const completed = new Map<string, number>();
      const key = (n: AppNotification) => n.carId + ':' + n.title;
      const periodic = (n: AppNotification) => /^(task|done)_/.test(n.id) && /_check_(oil|fluids|tires|brakes)_/.test(n.id);
      for (const n of rows) {
        if (periodic(n) && n.actionDone) {
          completed.set(key(n), Math.max(completed.get(key(n)) || 0, Date.parse(n.completedAt || n.date)));
        }
      }
      const seen = new Set<string>();
      callback(rows.filter(n => {
        if (!periodic(n) || n.actionDone) return true;
        const k = key(n);
        if (seen.has(k) || Date.parse(n.date) <= (completed.get(k) || 0)) return false;
        seen.add(k);
        return true;
      }));
    }, (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    });
  }

  async markNotificationAsRead(notificationId: string): Promise<void> {
    if (!this.isConnected()) return;
    const path = `notifications/${notificationId}`;
    try {
      await setDoc(doc(db, "notifications", notificationId), { read: true }, { merge: true });
    } catch (e) { 
      handleFirestoreError(e, OperationType.WRITE, path);
    }
  }

  async markNotificationAsDone(notificationId: string): Promise<void> {
    if (!this.isConnected()) throw new Error('Connexion requise');
    const path = `notifications/${notificationId}`;
    try {
      await setDoc(doc(db, "notifications", notificationId), { actionDone: true, read: true, completedAt: new Date().toISOString() }, { merge: true });
    } catch (e) { 
      handleFirestoreError(e, OperationType.WRITE, path);
    }
  }

  async markAllCarNotificationsAsRead(carId: string, userId: string): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const q = query(collection(db, "notifications"), where("carId", "==", carId), where("userId", "==", userId), where("read", "==", false));
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      snapshot.docs.forEach(d => {
        batch.update(d.ref, { read: true });
      });
      await batch.commit();
    } catch (e) {
      console.error("Error marking all as read:");
    }
  }

  async markAllUserNotificationsAsRead(userId: string): Promise<void> {
    if (!this.isConnected()) return;
    try {
      const q = query(collection(db, "notifications"), where("userId", "==", userId), where("read", "==", false));
      const snapshot = await getDocs(q);
      const batch = writeBatch(db);
      snapshot.docs.forEach(d => {
        batch.update(d.ref, { read: true });
      });
      await batch.commit();
    } catch (e) {
      console.error("Error marking all user notifications as read:");
    }
  }
}

export const cloud = CloudConnector.getInstance();
