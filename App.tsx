import {tr,currentLocale} from './components/clientLocales';
import {TransferScreen,type Offer} from './components/TransferScreen';
import {releaseDocuments} from './services/geminiService';
import { pushPlan } from './services/prevention.js';

import React, { useState, useEffect, useCallback } from 'react';
import { Screen, User, Car, Invoice, TechnicalSpecs, AppNotification } from './types';
import { AuthScreen } from './components/AuthScreen';
import { OnboardingScreen } from './components/OnboardingScreen';
import { DashboardScreen } from './components/DashboardScreen';
import { GarageScreen } from './components/GarageScreen';
import { AddInvoiceScreen } from './components/AddInvoiceScreen';
import { AssistanceScreen } from './components/AssistanceScreen';
import { AdminDashboardScreen } from './components/AdminDashboardScreen';
import { InvoicesListScreen } from './components/InvoicesListScreen';
import { ConfirmationModal } from './components/ConfirmationModal';
import { NotificationModal, NotificationType } from './components/NotificationModal';
import { db } from './services/storageService'; 
import { archiveInvoice, upsertInvoice, withDeadline } from './services/archiveInvoice';
import { cloud } from './services/cloudService';
import { emailService } from './services/emailService';
import { checkVehicleHealthAndNotify } from './services/notificationService';
import { Cloud, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';

const App: React.FC = () => {
  const [connectionPaused,setConnectionPaused]=useState(false);
  const [loadError,setLoadError]=useState(false);
  const [screen, setScreen] = useState<Screen>(Screen.AUTH);
  const [user, setUser] = useState<User | null>(null);
  const [pushWarningFor,setPushWarningFor]=useState<string|null>(null);

  const [allCars, setAllCars] = useState<Car[]>([]);
  const [allInvoices, setAllInvoices] = useState<Invoice[]>([]);
  const [isDatabaseReady, setIsDatabaseReady] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [fromGarage,setFromGarage]=useState(false);
  const [resumePhoto,setResumePhoto]=useState<string>();
  const [activeCarId, setActiveCarId] = useState<string | null>(null);
  const [deleteConfirmation, setDeleteConfirmation] = useState<{ isOpen: boolean; carId: string | null }>({
    isOpen: false,
    carId: null
  });
  const [noticesFor,setNoticesFor]=useState<string|null>(null);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [notification, setNotification] = useState<{ isOpen: boolean; type: NotificationType; title: string; message: string }>({
    isOpen: false,
    type: 'info',
    title: '',
    message: ''
  });

  const showNotification = (type: NotificationType, title: string, message: string) => {
    setNotification({ isOpen: true, type, title, message });
  };

  useEffect(()=>{
    if (!user || noticesFor!==user.id || !cloud.getAuth()?.currentUser?.emailVerified || loadError || isSyncing || !isDatabaseReady || user.role==='admin' || !cloud.isConnected()) return;
    let cancelled=false;
    const sync=async()=>{
      const plan=pushPlan(allCars.filter(c=>c.ownerId===user.id),allInvoices,notifications);
      try {
        const status=await cloud.pushRequest('status',null);
        if (!cancelled && status.subscribed) await cloud.pushRequest('sync',null,plan);
        if (!cancelled) setPushWarningFor(null);
      }
      catch {
        if (!cancelled) setPushWarningFor(user.id);
      }
    };
    const timer=setTimeout(sync,750);
    return ()=>{cancelled=true;clearTimeout(timer);};
  },[user?.id,isSyncing,isDatabaseReady,allCars,allInvoices,loadError,notifications,noticesFor]);

  useEffect(()=>{
    const open=(event:MessageEvent)=>{
      if(event.data?.type!=='AUTOBOOK_OPEN_REMINDERS' || user?.role==='admin')return;
      if ([Screen.GARAGE,Screen.AUTH,Screen.DASHBOARD].includes(screen)) {
        location.hash='rappels';
        if(screen===Screen.DASHBOARD)setScreen(Screen.GARAGE);
      }
    };
    navigator.serviceWorker?.addEventListener('message',open);
    return ()=>navigator.serviceWorker?.removeEventListener('message',open);
  },[screen,user?.role]);

  const performHealthChecks = useCallback((cars: Car[], invoices: Invoice[], email: string, userId: string, existingNotifications: AppNotification[] = []) => {
    cars.forEach(car => {
      const carInvoices = invoices.filter(i => i.carId === car.id);
      checkVehicleHealthAndNotify(car, carInvoices, email, userId, existingNotifications);
    });
  }, []);

  const loadVersion=React.useRef(0);
  const loadAllData = useCallback(async (targetUser: User) => {
    const version=++loadVersion.current;
    setLoadError(false);
    setIsSyncing(true);
    try {
      if (targetUser.role === 'admin') {
        // La console gère ses propres données, sans les mélanger au garage personnel.
        setAllCars([]); setAllInvoices([]);
      } else {
        const localCars = db.cars.getAll();
        const localInvoices = db.invoices.getAll();
        // Mode Utilisateur : On filtre pour lui
        const myLocalCars = localCars.filter(c => c.ownerId === targetUser.id);
        const myLocalInvoices = localInvoices.filter(inv => myLocalCars.some(c => c.id === inv.carId));
        
        setAllCars(myLocalCars);
        setAllInvoices(myLocalInvoices);
        
        // On permet l'affichage immédiat des données locales
        setIsDatabaseReady(true);

        if (cloud.isConnected()) {
          const remoteCars = await cloud.fetchUserCars(targetUser.id);
          let remoteInvoices: Invoice[] = [];
          for (const car of remoteCars) {
            const invs = await cloud.fetchUserInvoices(car.id);
            remoteInvoices = [...remoteInvoices, ...invs];
          }

          if(version!==loadVersion.current || cloud.getAuth()?.currentUser?.uid !== targetUser.id) return;
          // On remplace le local par le distant pour cet utilisateur précis
          setAllCars(remoteCars);
          db.cars.saveAll([...localCars.filter(c => c.ownerId !== targetUser.id), ...remoteCars]);
          
          setAllInvoices(remoteInvoices);
          db.invoices.saveAll([...localInvoices.filter(inv => !remoteInvoices.some(ri => ri.id === inv.id)), ...remoteInvoices]);
        }
      }
    } catch (e) {
      if(version===loadVersion.current)setLoadError(true);
    } finally {
      if(version===loadVersion.current){setIsSyncing(false);setIsDatabaseReady(true);}
    }
  }, []);

  useEffect(() => {
    let stopMessages: (()=>void) | null = null;
    const unsubscribe = cloud.onAuthStateChanged(async (authenticatedUser, issue, retryable) => {
      setConnectionPaused(!!retryable);
      if(issue && !retryable)showNotification("error",tr("Connexion"),tr(issue));
      ++loadVersion.current;setIsSyncing(false);setLoadError(false);stopMessages?.();releaseDocuments();
      setNoticesFor(null);setNotifications([]);setActiveCarId(null);setScreen(Screen.AUTH);setAllInvoices([]);setAllCars([]);
      if (authenticatedUser) {
        if(cloud.getAuth()?.currentUser?.uid!==authenticatedUser.id) return;
        setUser(authenticatedUser);
        if(!cloud.getAuth().currentUser.emailVerified){setIsDatabaseReady(true);return;}
        setIsDatabaseReady(false);
        db.session.set(authenticatedUser.id);
        db.users.addOne(authenticatedUser);
        
        const rememberMe = localStorage.getItem('AUTOBOOK_REMEMBER_ME') === 'true';
        if (authenticatedUser.role !== 'admin' && rememberMe) {
          db.session.setLastEmail(authenticatedUser.email);
        }
        
        await loadAllData(authenticatedUser);
        
        // Listen to notifications
        if(cloud.getAuth()?.currentUser?.uid !== authenticatedUser.id) return;
        if(authenticatedUser.role!=='admin') stopMessages = cloud.listenToUserNotifications(authenticatedUser.id, (notifs) => {
          if(cloud.getAuth()?.currentUser?.uid===authenticatedUser.id){setNotifications(notifs);setNoticesFor(authenticatedUser.id);}
        });
        
        // Ne change l'écran que si on est sur l'écran d'auth
        setScreen(prev => {
          if (prev === Screen.AUTH) {
            return authenticatedUser.role === 'admin' ? Screen.ADMIN_DASHBOARD : Screen.GARAGE;
          }
          return prev;
        });
      } else {
        setUser(null);
        setAllCars([]);
        setAllInvoices([]);
        db.session.clear();
        setScreen(Screen.AUTH);
      }
      setIsDatabaseReady(true);
    });

    return () => {stopMessages?.(); unsubscribe();};
  }, [loadAllData]);

  const handleLogin = async (loggedInUser: User) => {
    // Le login réel est géré par cloud.login dans AuthScreen
    // onAuthStateChanged s'occupera du reste
    if (loggedInUser.rememberMe) {
      localStorage.setItem('AUTOBOOK_REMEMBER_ME', 'true');
      db.session.setLastEmail(loggedInUser.email);
    } else {
      localStorage.removeItem('AUTOBOOK_REMEMBER_ME');
      localStorage.removeItem('AUTOBOOK_LAST_KNOWN_EMAIL');
    }
    // La session est établie exclusivement par l’observateur Firebase.
  };

  const handleSaveCar = async (car: Car) => {
    const updatedCars = [...allCars.filter(c => c.id !== car.id), car];
    // Ensure uniqueness by ID
    const uniqueCars = Array.from(new Map(updatedCars.map(c => [c.id, c])).values());
    await withDeadline(cloud.syncCar(car));
    if(cloud.getAuth()?.currentUser?.uid!==car.ownerId) return;
    setAllCars(uniqueCars);
    db.cars.saveAll(uniqueCars);
    if (user) performHealthChecks(uniqueCars, allInvoices, user.email, user.id, notifications);
  };

  const handleDeleteCar = async (carId: string) => {
    setDeleteConfirmation({ isOpen: true, carId });
  };

  const confirmDeleteCar = async () => {
    const carId = deleteConfirmation.carId;
    if (!carId) return;
    
    setIsSyncing(true);
    setDeleteConfirmation({ isOpen: false, carId: null });
    try {
      await cloud.removeCarAndInvoices(carId);
      // 3. Mise à jour locale
      const updatedCars = allCars.filter(c => c.id !== carId);
      const updatedInvoices = allInvoices.filter(i => i.carId !== carId);
      
      setAllCars(updatedCars);
      setAllInvoices(updatedInvoices);
      
      db.cars.saveAll(updatedCars);
      db.invoices.saveAll(updatedInvoices);
      
      setActiveCarId(null);
      setScreen(Screen.GARAGE);
    } catch (e) {
      console.error("Delete car error", e);
      showNotification('error','Suppression non confirmée','Actualisez votre garage avant de réessayer.');
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveInvoice = async (inv: Invoice) => {
    if (!cloud.isConnected()) throw new Error("Connexion requise");
    if(!user || cloud.getAuth()?.currentUser?.uid!==user.id ||
      !allCars.some(c=>c.id===inv.carId && c.ownerId===user.id))throw Error('Véhicule indisponible');
    const cached = await archiveInvoice(inv, db.invoices,
      cloud.isConnected() ? item => cloud.syncInvoice(item) : undefined);
    if(cloud.getAuth()?.currentUser?.uid!==user?.id) return;
    setActiveCarId(inv.carId);
    const uniqueInvoices = upsertInvoice(inv, allInvoices);
    setAllInvoices(previous => upsertInvoice(inv, previous));
    setScreen(Screen.INVOICES_LIST);
    if (!cached) showNotification('info', 'Facture enregistrée en ligne',
      'Le stockage de cet appareil est plein. Une connexion sera nécessaire pour revoir la facture.');
    if (user) performHealthChecks(allCars, uniqueInvoices, user.email, user.id, notifications);
  };

  const handleDeleteInvoice = async (invoiceId: string) => {
    try {
      await cloud.deleteInvoice(invoiceId);
      setAllInvoices(prev=>prev.filter(i=>i.id!==invoiceId));
      db.invoices.saveAll(db.invoices.getAll().filter(i=>i.id!==invoiceId));
    } catch {showNotification('error','Facture','Suppression non confirmée.');}
  };

  const [incoming,setIncoming]=useState<Offer[]|null>(null);
  const [outgoing,setOutgoing]=useState<Offer[]|null>(null);
  const [offerError,setOfferError]=useState(false);
  const [clock,setClock]=useState(Date.now);
  useEffect(()=>{
    setIncoming(null);setOutgoing(null);setOfferError(false);
    if(!user || user.role!=='user' || !cloud.getAuth()?.currentUser?.emailVerified)return;
    const failed=()=>{setOfferError(true);setIncoming([]);setOutgoing([]);};
    const stopBuyer=cloud.watchTransfers(user.id,'buyer',setIncoming,failed);
    const stopSeller=cloud.watchTransfers(user.id,'seller',setOutgoing,failed);
    const stopGarage=cloud.watchGarage(user.id,()=>{
      if(cloud.getAuth()?.currentUser?.uid!==user.id)return;
      releaseDocuments();db.cars.saveAll([]);db.invoices.saveAll([]);
      setActiveCarId(null);setAllCars([]);setAllInvoices([]);setScreen(Screen.GARAGE);
      setDeleteConfirmation({isOpen:false,carId:null});
      void loadAllData(user);
    },()=>setConnectionPaused(true));
    const timer=setInterval(()=>setClock(Date.now()),15000);
    return ()=>{clearInterval(timer);stopBuyer();stopSeller();stopGarage();};
  },[user?.id,user?.role,loadAllData]);
  const received=(incoming||[]).filter(o=>o.expiresAt>clock);
  const sent=(outgoing||[]).filter(o=>o.expiresAt>clock && o.carId===activeCarId);
  const transferDone=(message:string)=>{
    if(!user||cloud.getAuth()?.currentUser?.uid!==user.id)return;
    setActiveCarId(null);setScreen(Screen.GARAGE);
    showNotification('info','Cession',message);
  };

  const handleLogout = async () => {
    await cloud.logout();
    setUser(null);
    setAllCars([]);
    setAllInvoices([]);

    db.session.clear();
    setScreen(Screen.AUTH);
  };

  useEffect(()=>{
    if (screen!==Screen.GARAGE || isSyncing || loadError || !user || !isDatabaseReady) return;
    setResumePhoto(undefined);
    try {
      const key='ab-photo-return';
      const pending=JSON.parse(sessionStorage.getItem(key)||'null');
      if(!pending) return;
      sessionStorage.removeItem(key);
      if (pending.uid!==user.id || Date.now()-pending.time>300000 ||
          !['front','back','left','right','engine','damage'].includes(pending.angle) ||
          !allCars.some(c=>c.id===pending.car && c.ownerId===user.id)) return;
      setActiveCarId(pending.car);
      setResumePhoto(pending.angle);
      setScreen(Screen.DASHBOARD);
      showNotification('info','Import interrompu','Vérifiez la photo puis réessayez avec « Fichiers du téléphone » si nécessaire.');
    } catch { /* No persistent document or credentials are stored. */ }
  },[user?.id,screen,allCars,isDatabaseReady,isSyncing,loadError]);
  const [verification,setVerification]=useState('');
  useEffect(()=>{
    if(!connectionPaused)return;
    const retry=()=>window.location.reload();
    window.addEventListener('online',retry,{once:true});
    return ()=>window.removeEventListener('online',retry);
  },[connectionPaused]);
  if(connectionPaused)return <main className="p-8 max-w-md mx-auto text-white">
    <h1 className="text-xl font-bold">{tr("Connexion interrompue")}</h1>
    <p role="status" className="py-5">{tr("Profil indisponible. Réessayez dès que le réseau revient. Votre mot de passe reste inchangé.")}</p>
    <button className="rounded-xl bg-red-600 p-3" onClick={()=>window.location.reload()}>{tr("Réessayer")}</button>
    <button className="p-3" onClick={handleLogout}>{tr("Déconnexion")}</button>
  </main>;
  if(user && loadError) return <main className="p-8 max-w-md mx-auto text-white">
    <h1 className="text-xl font-bold">{tr("Garage indisponible")}</h1>
    <p className="py-5">{tr("Les documents n’ont pas pu être chargés. Vérifiez votre connexion.")}</p>
    <button className="rounded-xl bg-red-600 p-3" onClick={()=>window.location.reload()}>{tr("Réessayer")}</button>
    <button className="p-3" onClick={handleLogout}>{tr("Déconnexion")}</button>
  </main>;
  if(user && cloud.getAuth()?.currentUser && !cloud.getAuth().currentUser.emailVerified) return (
    <main className="mx-auto max-w-md min-h-screen p-8 text-white bg-nsp-bg space-y-6">
      <h1 className="font-bold text-2xl">{tr("Confirmez votre adresse e-mail")}</h1>
      <p>{tr("Pour protéger vos documents, ouvrez le lien reçu dans votre messagerie puis revenez ici.")}</p>
      <button className="w-full rounded-xl p-4 bg-red-600" onClick={async()=>{
        try{await cloud.verifyEmail();setVerification('Lien demandé. Vérifiez aussi vos indésirables.');}
        catch{setVerification('Envoi non confirmé. Patientez avant de réessayer.');}
      }}>{tr("Envoyer le lien de vérification")}</button>
      <p role="status">{tr(verification)}</p>
      <button className="w-full rounded-xl p-4 bg-white/10" onClick={async()=>{
        try{const a=cloud.getAuth().currentUser;await a.reload();await a.getIdToken(true);
        if(a.emailVerified)window.location.reload();else setVerification('Adresse non confirmée pour le moment.');}
        catch{setVerification('Reconnectez-vous pour vérifier votre adresse.');}
      }}>{tr("J’ai confirmé mon adresse")}</button>
      <button className="p-3" onClick={handleLogout}>{tr("Déconnexion")}</button>
    </main>
  );
  return (
    <div className="max-w-md mx-auto bg-nsp-bg shadow-2xl min-h-[100dvh] flex flex-col overflow-x-hidden relative">
      {isSyncing && user?.role !== 'admin' && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[3000] bg-nsp-primary text-white px-3 py-1.5 rounded-full text-[8px] font-black uppercase flex items-center gap-2 shadow-2xl border border-white/10 pointer-events-none animate-fade-in">
           <RefreshCw size={10} className="animate-spin" /> {tr("Synchronisation…")}
        </div>
      )}
      {!isDatabaseReady ? (
        <div className="flex-1 flex flex-col items-center justify-center space-y-4 p-10 bg-nsp-bg">
           <Loader2 className="animate-spin text-nsp-primary" size={40} />
           <p className="text-white font-black text-[10px] uppercase tracking-widest">{tr("Restauration du Garage...")}</p>
        </div>
      ) : (
        <div className="flex-1 flex flex-col w-full h-full min-h-full">
         {screen === Screen.AUTH && <AuthScreen onLogin={handleLogin} onNotify={showNotification} />}
         {(screen===Screen.SELL_CAR||screen===Screen.BUY_CAR) && (offerError?
           <div className="p-6 text-white"><p>{tr("Impossible de vérifier les invitations. Aucune action n’a été lancée depuis cet écran.")}</p><button className="p-4 underline" onClick={()=>setScreen(Screen.GARAGE)}>{tr("Retour au garage")}</button></div>:
           <TransferScreen car={screen===Screen.SELL_CAR?allCars.find(c=>c.id===activeCarId):undefined}
             count={allInvoices.filter(i=>i.carId===activeCarId).length}
             offers={screen===Screen.SELL_CAR?sent:received} ready={incoming!==null&&outgoing!==null}
             back={()=>setScreen(screen===Screen.SELL_CAR?Screen.DASHBOARD:Screen.GARAGE)} done={transferDone}/>)}
         {screen === Screen.GARAGE && <GarageScreen syncWarning={pushWarningFor===user?.id} user={user!} cars={allCars} invoices={allInvoices} onSelectCar={(id) => { setFromGarage(false); setActiveCarId(id); setScreen(Screen.DASHBOARD); }} onViewInvoices={(id) => { setFromGarage(true); setActiveCarId(id); setScreen(Screen.INVOICES_LIST); }} onAddCar={() => setScreen(Screen.ONBOARDING)} onLogout={handleLogout} pendingCount={received.length} onBuyCar={()=>setScreen(Screen.BUY_CAR)} onRefresh={() => loadAllData(user!)} onDeleteCar={handleDeleteCar} onNotify={showNotification} />}
         {screen === Screen.ADMIN_DASHBOARD && user?.role==='admin' && <AdminDashboardScreen key={user.id} currentUser={user} onLogout={handleLogout} onNotify={showNotification} />}
         {screen === Screen.DASHBOARD && activeCarId && <DashboardScreen resumePhoto={resumePhoto} user={user!} car={allCars.find(c => c.id === activeCarId)!} invoices={allInvoices.filter(i => i.carId === activeCarId)} notifications={notifications} aiStatus={{status:'neutral', message:''}} onBackToGarage={() => setScreen(Screen.GARAGE)} onAddInvoice={() => setScreen(Screen.ADD_INVOICE)} onSellCar={()=>setScreen(Screen.SELL_CAR)} onBuyCar={() => {}} onAssistance={() => setScreen(Screen.ASSISTANCE)} onDeleteCar={() => handleDeleteCar(activeCarId)} onUpdateSpecs={() => {}} onUpdateCar={handleSaveCar} onDeleteInvoice={handleDeleteInvoice} onNotify={showNotification} />}
         {screen === Screen.ONBOARDING && <OnboardingScreen onSave={async (c) => { await handleSaveCar({...c, ownerId: user!.id}); if(cloud.getAuth()?.currentUser?.uid===user?.id) setScreen(Screen.GARAGE); }} onCancel={() => setScreen(Screen.GARAGE)} onNotify={showNotification} />}
         {screen === Screen.ADD_INVOICE && <AddInvoiceScreen cars={allCars.filter(c=>c.ownerId===user!.id)} carId={activeCarId!} onSave={handleSaveInvoice} onCancel={() => setScreen(Screen.DASHBOARD)} />}
         {screen === Screen.INVOICES_LIST && activeCarId && <InvoicesListScreen car={allCars.find(c => c.id === activeCarId)!} invoices={allInvoices.filter(i => i.carId === activeCarId)} onBack={() => setScreen(fromGarage?Screen.GARAGE:Screen.DASHBOARD)} onAdd={() => setScreen(Screen.ADD_INVOICE)} onDelete={handleDeleteInvoice} />}
         {screen === Screen.ASSISTANCE && <AssistanceScreen onBack={() => setScreen(Screen.DASHBOARD)} canUseAssistance={true} onRequireAccess={() => {}} onNotify={showNotification} />}
        </div>
      )}
      
      <ConfirmationModal
        isOpen={deleteConfirmation.isOpen}
        title="Supprimer le véhicule ?"
        message="Voulez-vous vraiment supprimer ce véhicule ? Cette action supprimera également toutes les factures associées et est irréversible."
        confirmLabel="Supprimer définitivement"
        cancelLabel="Annuler"
        onConfirm={confirmDeleteCar}
        onCancel={() => setDeleteConfirmation({ isOpen: false, carId: null })}
        isDanger={true}
      />

      <NotificationModal
        isOpen={notification.isOpen}
        type={notification.type}
        title={notification.title}
        message={notification.message}
        onClose={() => setNotification(prev => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
};
export default App;
