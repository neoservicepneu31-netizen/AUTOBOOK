declare const __AUTOBOOK_WEB__: {projectId:string};
import {tr,displayLabel,currentLocale,selectLocale} from './clientLocales';
import { ConfirmCheck } from './ConfirmCheck';
import { pushPlan } from '../services/prevention.js';

import React, { useState, useEffect } from 'react';
import { Car, User, NewsArticle, Invoice, AppNotification } from '../types';
import { FileText, UserRound, Shield, CalendarClock, Gauge, Plus, Car as CarIcon, Bike, ChevronRight, LogOut, Newspaper, X, ArrowRight, FolderOpen, DownloadCloud, ShieldCheck, Zap, Bell, BellRing, ShieldAlert, RefreshCw, Trash2 } from 'lucide-react';
import { reminderCalendar, sendLocalNotification, requestNotificationPermission, checkVehicleHealthAndNotify } from '../services/notificationService';
import { calculateMaintenanceStatus } from '../services/mechanicRules';
import { cloud } from '../services/cloudService';
import { GarageNotificationsModal } from './GarageNotificationsModal';

const NEWS_DATA: NewsArticle[] = [
  {
    id: '1',
    category: 'REGLEMENTATION',
    title: 'Nouveau contrôle technique 2025',
    date: 'Aujourd\'hui',
    summary: 'Les points de contrôle sur les batteries électriques et hybrides se durcissent dès janvier.',
    content: "Dès le 1er janvier 2025, le seuil de déclenchement du malus écologique passe de 118 g/km à 113 g/km. Préparez votre passage au centre agréé pour éviter une contre-visite sur les éléments haute tension.",
    imageUrl: 'https://images.unsplash.com/photo-1486006920555-c77dcf18193c?auto=format&fit=crop&q=80&w=800', 
    readTime: '2 min'
  },
  {
    id: '2',
    category: 'CONSEIL',
    title: 'Hiver : Pensez à vos pneus',
    date: 'Hier',
    summary: 'La Loi Montagne est active. Vérifiez vos équipements pour éviter l\'amende.',
    content: "La Loi Montagne oblige l'équipement de pneus hiver ou de chaînes dans certaines zones de montagne. Vérifiez vos dimensions de pneus dans votre rapport AutoBook pour commander les bons équipements.",
    imageUrl: 'https://images.unsplash.com/photo-1484136524693-231d5836d905?auto=format&fit=crop&q=80&w=800',
    readTime: '3 min'
  },
  {
    id: '3',
    category: 'ELECTRIQUE',
    title: 'Bornes de recharge : Le guide',
    date: 'Il y a 2 jours',
    summary: 'Trouvez les bornes les moins chères sur votre trajet cet été.',
    content: "Avec l'augmentation des tarifs de l'électricité, choisir le bon réseau de recharge est crucial. Nous comparons les tarifs de Tesla Superchargers, Ionity et Fastned pour vos longs trajets.",
    imageUrl: 'https://images.unsplash.com/photo-1593941707882-a5bba14938c7?auto=format&fit=crop&q=80&w=800',
    readTime: '4 min'
  },
  {
    id: '4',
    category: 'ECONOMIE',
    title: 'Bonus Éco 2025 : Ce qui change',
    date: 'Il y a 3 jours',
    summary: 'Le montant du bonus pour les véhicules électriques va être raboté.',
    content: "Le gouvernement prévoit une baisse du bonus écologique pour 2025. C'est peut-être le moment d'anticiper votre achat pour bénéficier des conditions actuelles plus avantageuses.",
    imageUrl: 'https://images.unsplash.com/photo-1563986768609-322da13575f3?auto=format&fit=crop&q=80&w=800',
    readTime: '3 min'
  },
  {
    id: '5',
    category: 'MARCHÉ',
    title: 'Vendre sa voiture au meilleur prix',
    date: 'Il y a 1 semaine',
    summary: 'Nos astuces pour booster la valeur de revente de votre véhicule.',
    content: "Un carnet d'entretien numérique complet comme AutoBook peut augmenter le prix de revente de votre véhicule de 10% à 15%. La transparence rassure les acheteurs et justifie un prix ferme.",
    imageUrl: 'https://images.unsplash.com/photo-1552519507-da3b142c6e3d?auto=format&fit=crop&q=80&w=800',
    readTime: '5 min'
  },
  {
    id: '6',
    category: 'CONSEIL',
    title: 'Niveau d\'huile : Le reflexe vital',
    date: 'Il y a 10 jours',
    summary: 'Comment vérifier son huile correctement sans passer au garage.',
    content: "Une simple vérification mensuelle peut sauver votre moteur. Attendez que le moteur soit froid, sur un terrain plat, et utilisez la jauge manuelle pour un résultat précis.",
    imageUrl: 'https://images.unsplash.com/photo-1487754180451-c456f719c141?auto=format&fit=crop&q=80&w=800',
    readTime: '2 min'
  }
];

interface GarageScreenProps {
  user: User;
  cars: Car[];
  invoices: Invoice[];
  onSelectCar: (id: string) => void;
  onViewInvoices: (id: string) => void;
  onAddCar: () => void;
  onLogout: () => void;
  pendingCount:number;
  syncWarning?:boolean;
  onBuyCar: () => void;
  onRefresh: () => void;
  onDeleteCar: (id: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
}

export const GarageScreen: React.FC<GarageScreenProps> = ({ syncWarning, pendingCount, user, cars, invoices, onSelectCar, onViewInvoices, onAddCar, onLogout, onBuyCar, onRefresh, onDeleteCar, onNotify }) => {
  const [selectedArticle, setSelectedArticle] = useState<NewsArticle | null>(null);
  const [showNotifyPrompt, setShowNotifyPrompt] = useState(false);
  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [isNotificationsModalOpen, setIsNotificationsModalOpen] = useState(false);

  useEffect(() => {
    if ("Notification" in window && Notification.permission === "default") {
      setShowNotifyPrompt(true);
    }
    
    let current: AppNotification[] | null = null;
    const run = () => {
      if (!current) return;
      for (const car of cars) void checkVehicleHealthAndNotify(car, invoices.filter(i=>i.carId===car.id), user.email, user.id, current);
    };
    const unsubscribe = cloud.listenToUserNotifications(user.id, notifs => {
      setNotifications(notifs);
      current = notifs;
      run();
    });
    const timer = window.setInterval(run, 60000);
    window.addEventListener('focus', run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', run);
      unsubscribe?.();
    };
  }, [cars, invoices, user.email, user.id]);

  const handleEnableNotifications = async () => {
    const granted = await requestNotificationPermission().catch(()=>false);
    setShowNotifyPrompt(false);
    const sent = granted && await sendLocalNotification('AutoBook', tr("Test des rappels sur cet appareil"));
    onNotify(sent ? 'success' : 'info', tr("Notifications"), sent ?
      tr("Test transmis au système. Vérifiez son affichage sur cet appareil.") :
      tr("Notifications indisponibles. Vérifiez les autorisations ou utilisez votre agenda."));
  };

  const [pushState, setPushState] = useState<'loading'|'off'|'on'|'unsupported'|'offline'>('loading');
  const [pushBusy, setPushBusy] = useState(false);
  const [scheduled, setScheduled] = useState(false);
  const pushSupported = typeof Notification !== 'undefined' && 'PushManager' in window && 'serviceWorker' in navigator;
  const getWorker = () => Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_,reject)=>setTimeout(()=>reject(new Error('worker')),8000))
  ]);

  useEffect(() => {
    let disposed = false;
    if (!pushSupported) { setPushState('unsupported'); return; }
    (async()=>{
      const reg = await getWorker();
      const sub = await reg.pushManager.getSubscription();
      if (!sub) { if (!disposed) setPushState('off'); return; }
      const result = await cloud.pushRequest('status',sub);
      if (!disposed) {setScheduled(result.scheduled);setPushState(result.enabled?'on':'off');}
    })().catch(()=>{if (!disposed) setPushState('offline');});
    return ()=>{disposed=true;};
  }, [user.id]);

  const received = React.useRef(false);
  useEffect(()=>{
    if (!pushSupported) return;
    const listener=(e:MessageEvent)=>{
      if(e.data?.type==='AUTOBOOK_PUSH_RECEIVED') {
        received.current=true;
        onNotify('success',tr("Test reçu"),tr("Cet appareil a reçu le message du serveur et demandé son affichage au système."));
      }
    };
    navigator.serviceWorker.addEventListener('message',listener);
    return ()=>navigator.serviceWorker.removeEventListener('message',listener);
  },[pushSupported,onNotify]);

  const [delayedInfo,setDelayedInfo]=useState('');
  const delayedTest=async()=>{
    if(pushBusy)return;
    setPushBusy(true);
    setDelayedInfo('');
    try {
      const sub=await (await getWorker()).pushManager.getSubscription();
      if(!sub || Notification.permission!=='granted') {setPushState('off');return;}
      const result=await cloud.pushRequest('delayed',sub);
      if(!result.queued)throw Error('queue');
      setDelayedInfo(tr("Test programmé. Fermez AutoBook sans vous déconnecter. Envoi prévu dans deux minutes."));
    }catch(error){
      setDelayedInfo(error instanceof Error && error.message==='429'?
        tr("Attendez trois minutes entre deux essais différés."):
        tr("Programmation non confirmée. Vérifiez le test immédiat avant de réessayer."));
    }finally{setPushBusy(false);}
  };
  const managePush = async (remove=false) => {
    if (pushBusy) return;
    setPushBusy(true);
    let created: PushSubscription|null=null;
    try {
      if (!remove && !(await requestNotificationPermission())) {
        onNotify('info',tr("Autorisation nécessaire"),tr("Autorisez les notifications dans les réglages de cet appareil."));
        return;
      }
      const reg=await getWorker();
      let sub=await reg.pushManager.getSubscription();
      if (remove) {
        if (sub) {
          await cloud.pushRequest('remove',sub);
          await sub.unsubscribe().catch(()=>false);
        }
        setPushState('off');
        setDelayedInfo('');
        onNotify('success',tr("Rappels désactivés"),tr("Cet appareil est retiré des envois du serveur."));
        return;
      }
      const status=await cloud.pushRequest('status',sub);
      setScheduled(status.scheduled);
      const plan=pushPlan(cars.filter(c=>c.ownerId===user.id),invoices,notifications);
      received.current=false;
      for(let attempt=0;attempt<2;attempt++){
        if (!status.enabled || attempt===1) {
          if (sub) await sub.unsubscribe();
          const key=Uint8Array.from(atob(status.key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
          sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
          created=sub;
        }
        try {
          await cloud.pushRequest('enable',sub,plan);
          break;
        } catch(error) {
          if (!(error instanceof Error) || !error.message.startsWith('410-expired-')) throw error;
          setPushState('off');
          if (attempt===1) throw error;
        }
      }
      created=null;
      setPushState('on');
      if(!received.current) onNotify('success',tr("Test envoyé"),tr("Le service de notification a accepté le test. Vérifiez son affichage sur cet appareil."));
    } catch (e) {
      if (created) await created.unsubscribe().catch(()=>false);
      onNotify('error',tr("Rappels"),e instanceof Error && e.message.startsWith('410-expired-')?tr("Le service a refusé cet abonnement. Fermez puis rouvrez le navigateur et réessayez."):e instanceof Error && e.message==='429'?tr("Patientez 30 secondes entre deux tests."):
        (tr("Activation non confirmée. Vérifiez la connexion et les autorisations.")+" ")+(e instanceof Error && /^[0-9]{3}-[a-z]+-\d*$/.test(e.message)?e.message:''));
    } finally {setPushBusy(false);}
  };

  const downloadCalendar = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([reminderCalendar()], {type:'text/calendar;charset=utf-8'}));
    link.download = 'AutoBook.ics';
    link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  };

  const visibleNotices = React.useMemo(()=>{
    const active=new Map<string,ReturnType<typeof calculateMaintenanceStatus>>(cars.map(car=>[car.id,calculateMaintenanceStatus(car,invoices.filter(i=>i.carId===car.id),notifications)] as const));
    return notifications.filter(n=>{
      if(n.actionDone) return false;
      if(!n.carId || !/^(task|deadline)_/.test(n.id)) return true;
      const health=active.get(n.carId);
      if(!health) return false;
      if(n.id.startsWith('deadline_')) return health.upcomingDeadlines.some(d=>n.title.includes(d.label)&&n.message.includes(d.date));
      return health.pendingTasks.some(t=>t.label===n.title);
    });
  },[cars,invoices,notifications]);
  const unreadCount = visibleNotices.filter(n => !n.read).length;


  const [ticket,setTicket]=useState<{version?:string;question?:string;reply?:string;pending?:boolean}|null>(null);
  const [question,setQuestion]=useState('');
  const [ticketStatus,setTicketStatus]=useState('loading');
  const [reloadTicket,setReloadTicket]=useState(0);
  const [language,setLanguage]=useState(currentLocale);
  const [tab,setTab]=useState(location.hash==='#rappels'?'reminders':'garage');
  useEffect(()=>{
    setTicket(null);setQuestion('');
  },[user.id]);
  useEffect(()=>{
    if(tab!=='account')return;
    let active=true;
    const load=()=>{
      setTicketStatus('loading');
      cloud.manager('myTicket').then(r=>{if(active){setTicket(r.ticket);setTicketStatus('ready')}})
        .catch(()=>{if(active)setTicketStatus('error')});
    };
    load();window.addEventListener('focus',load);
    return ()=>{active=false;window.removeEventListener('focus',load)};
  },[user.id,tab,reloadTicket]);
  useEffect(()=>{
    const open=()=>{if(location.hash==='#rappels') {
      setTab('reminders');
      history.replaceState(null,'',location.pathname+location.search);
    }};
    open();
    window.addEventListener('hashchange',open);
    return ()=>window.removeEventListener('hashchange',open);
  },[]);
  const vehicles=React.useMemo(()=>cars.map(car=>{
    const docs=invoices.filter(i=>i.carId===car.id);
    const health=calculateMaintenanceStatus(car,docs,notifications);
    return {car,docs,health,alerts:health.pendingTasks.length+health.upcomingDeadlines.length};
  }),[cars,invoices,notifications]);
  const totalAlerts=vehicles.reduce((sum,v)=>sum+v.alerts,0);
  const notices=()=>setIsNotificationsModalOpen(true);
  return (
    <div lang={currentLocale()} className="ab-client pb-16">
      <header className="ab-head">
        <span className="ab-logo"><Shield size={39} strokeWidth={1.6}/><CarIcon size={20}/></span>
        <div className="min-w-0 flex-1"><h1>{tr("Mon garage")}</h1><p className="truncate">{user.name || 'AutoBook'}</p></div>
        <button className="ab-outline" onClick={onLogout}>{tr("Déconnexion")}</button>
      </header>
      <main className="ab-body">
        {typeof __AUTOBOOK_WEB__!=='undefined' && __AUTOBOOK_WEB__.projectId==='autobook-test-nsp' && (
          <details className="rounded-2xl border border-amber-300/30 bg-amber-300/5 p-4 text-sm text-white">
            <summary className="cursor-pointer font-semibold">
              <span className="text-amber-200">Premium · </span>
              {{fr:'Budget par véhicule',en:'Budget by vehicle',es:'Gastos por vehículo'}[language]}
            </summary>
            <p className="mt-2 text-xs text-gray-300">{{fr:'Total des montants enregistrés, toutes dates confondues.',en:'Recorded amounts across all dates.',es:'Importes registrados de todas las fechas.'}[language]}</p>
            {!vehicles.length&&<p className="mt-3">{{fr:'Ajoutez un véhicule pour commencer.',en:'Add a vehicle to start.',es:'Añade un vehículo para empezar.'}[language]}</p>}
            {vehicles.map(({car,docs})=>{
              const total=(type:string)=>docs.filter(d=>d.type===type&&Number.isFinite(d.price)).reduce((sum,d)=>sum+Math.round(d.price*100),0);
              const money=(cents:number)=>new Intl.NumberFormat(language,{style:'currency',currency:'EUR'}).format(cents/100);
              const fuel=total('fuel'), service=total('maintenance');
              return <button key={car.id} type="button" className="mt-3 w-full border-t border-white/10 pt-3 text-left" onClick={()=>onSelectCar(car.id)}>
                <span className="flex justify-between gap-2"><strong className="truncate">{car.name}</strong><strong>{money(service+fuel)}</strong></span>
                <span className="block mt-1 text-xs text-gray-300">{{fr:'Entretien',en:'Service',es:'Mantenimiento'}[language]} {money(service)} · {{fr:'Carburant',en:'Fuel',es:'Combustible'}[language]} {money(fuel)}</span>
              </button>
            })}
          </details>
        )}
        <div className="ab-languages" role="group" aria-label={{fr:'Langue',en:'Language',es:'Idioma'}[language]}>
          {(['fr','en','es'] as const).map(code=><button type="button" lang={code} key={code} aria-pressed={language===code} onClick={()=>{selectLocale(code);setLanguage(code)}}>{{fr:'Français',en:'English',es:'Español'}[code]}</button>)}
        </div>
        <nav className="ab-tabs" aria-label={tr("Mon espace")}>
          <button aria-pressed={tab==='garage'} onClick={()=>setTab('garage')}><CarIcon/>{tr("Garage")}</button>
          <button aria-pressed={tab==='reminders'} onClick={()=>setTab('reminders')}><BellRing/>{tr("Rappels")}{syncWarning?' !':''}</button>
          <button aria-pressed={tab==='account'} onClick={()=>setTab('account')}><UserRound/>{tr("Compte")}</button>
          <button onClick={onAddCar}><Plus/>{tr("Ajouter un véhicule")}</button>
          <button onClick={onBuyCar}><DownloadCloud/>{tr("Recevoir")} {pendingCount>0 && '('+pendingCount+')'}</button>
        </nav>
        {syncWarning && <button className="mt-3 text-sm text-amber-300" onClick={()=>setTab('reminders')}>{tr("Rappels à vérifier sur cet appareil →")}</button>}
        {tab==='garage' && <>
          <div className="ab-section"><h2>{tr("Vue d’ensemble")}</h2><button className="ab-small" onClick={onRefresh}><RefreshCw size={14}/>{tr("Actualiser")}</button></div>
          <div className="ab-stats">
            <div><CarIcon/><span>{tr("Véhicules")}<b>{vehicles.length}</b></span></div>
            <div><FileText/><span>{tr("Factures")}<b>{vehicles.reduce((sum,v)=>sum+v.docs.length,0)}</b></span></div>
            <button onClick={()=>setTab('reminders')}><CalendarClock/><span>{tr("Rappels")}<b>{totalAlerts}</b></span></button>
            <button onClick={notices}><Bell/><span>{tr("Non lus")}<b>{unreadCount}</b></span></button>
          </div>
          <div className="ab-section"><h2>{tr("Mes véhicules")}</h2><button className="ab-link" onClick={notices}><Bell size={15}/> {tr("Notifications")}</button></div>
          {!vehicles.length && <div className="ab-empty"><CarIcon size={40}/><strong>{tr("Votre garage est vide")}</strong><p>{tr("Ajoutez votre premier véhicule ou acceptez une invitation de cession.")}</p><button className="ab-small" onClick={onAddCar}>{tr("Ajouter un véhicule")}</button></div>}
          {vehicles.map(({car,docs,health,alerts})=>
            <article key={car.id} className="ab-car">
              <button className="ab-car-main" onClick={()=>onSelectCar(car.id)}>
                <span className="ab-thumb">{(car.photos?.front || car.photos?.left || car.photos?.right || car.photos?.back) ? <img src={car.photos.front || car.photos.left || car.photos.right || car.photos.back || undefined} alt="" referrerPolicy="no-referrer"/> : car.type==='motorcycle'?<Bike size={35}/>:<CarIcon size={35}/>}</span>
                <span className="min-w-0"><strong>{car.name}</strong><span className="ab-plate">{car.plate}</span>
                  <span className="ab-mile"><Gauge size={14}/>{health.currentKm.toLocaleString(tr("fr-FR"))} km {car.fuelType && ' · '+tr(car.fuelType)}</span></span>
                <ChevronRight className="text-gray-300" size={18}/>
              </button>
              <div className="ab-tools">
                <button onClick={()=>onViewInvoices(car.id)}><FolderOpen size={16}/>{tr("Factures (")}{docs.length})</button>
                <button onClick={()=>setTab('reminders')} className={alerts?'text-amber-300':'text-gray-300'}><Bell size={15}/>{alerts} {tr(alerts===1?'rappel':'rappels')}</button>
                <button aria-label={(tr("Supprimer")+" ")+car.name} onClick={()=>onDeleteCar(car.id)}><Trash2 size={16}/></button>
              </div>
            </article>)}
          <details className="ab-news"><summary>{tr("Le journal AutoBook")}</summary>
        {/* News Feed */}
        <div className="space-y-6">
           <div className="flex gap-5 overflow-x-auto no-scrollbar pb-6 -mx-2 px-2 scroll-smooth">
              {NEWS_DATA.map(article => (
                <div 
                  key={article.id} 
                  onClick={() => setSelectedArticle(article)}
                  className="flex-none w-[90%] bg-nsp-card rounded-2xl border border-nsp-border overflow-hidden shadow-2xl active:scale-[0.98] transition-all relative group"
                >
                  <div className="h-36 w-full relative overflow-hidden">
                    <img loading="lazy" src={article.imageUrl} className="w-full h-full object-cover opacity-60 group-hover:scale-110 transition-transform duration-700" alt={article.title} referrerPolicy="no-referrer" />
                    <div className="absolute inset-0 bg-gradient-to-t from-nsp-card via-transparent to-transparent"></div>
                    <div className="absolute top-4 left-4 bg-nsp-primary text-white text-[8px] font-black px-2.5 py-1 rounded-full uppercase tracking-widest shadow-lg">
                       {article.category}
                    </div>
                  </div>
                  <div className="p-6">
                    <h3 className="text-white font-black text-sm leading-tight mb-3 line-clamp-2 uppercase tracking-tight">{article.title}</h3>
                    <p className="text-gray-300 text-[10px] leading-relaxed line-clamp-2 font-medium">{article.summary}</p>
                    <div className="mt-5 flex items-center justify-between border-t border-white/5 pt-4">
                       <span className="text-[8px] text-gray-600 font-black uppercase tracking-widest">{article.date}</span>
                       <span className="text-[9px] text-nsp-primary font-black uppercase flex items-center gap-1 group-hover:translate-x-1 transition-transform">{tr("Consulter")} <ArrowRight size={12}/></span>
                    </div>
                  </div>
                </div>
              ))}
           </div>
        </div>


          </details>
        </>}
        {tab==='reminders' && <div className="space-y-4">
          <div className="ab-section"><h2>{tr("Mes rappels")}</h2><button className="ab-small" onClick={notices}><Bell size={15}/> {tr("Non lus (")}{unreadCount})</button></div>
          {vehicles.map(({car,alerts,health})=><section key={car.id} className="rounded-3xl bg-nsp-card p-4 space-y-3">
            <div className="ab-row">
            <button onClick={()=>onSelectCar(car.id)}><strong>{car.name} · {car.plate}</strong><span>{alerts} {tr(alerts===1?'rappel':'rappels')} {tr("· Ouvrir le suivi")}</span></button>
            {visibleNotices.some(n=>n.carId===car.id&&!n.read)&&<button className="ab-link" onClick={()=>cloud.markAllCarNotificationsAsRead(car.id,user.id)}>{tr("Marquer comme lu")}</button>}
            </div>
            {health.pendingTasks.filter(t=>t.id.startsWith('check_')).map(t=>
              <div key={t.id} className="border-t border-white/10 pt-3 space-y-2">
                <p className="text-white font-semibold text-sm">{displayLabel(t.label)}</p>
                <ConfirmCheck carId={car.id} userId={user.id} title={t.label} notificationId={t.notificationId}/>
              </div>)}
            {health.checks.some(c=>c.due&&!health.pendingTasks.some(t=>t.id===c.id)) &&
              <div aria-live="polite" className="border-t border-white/10 pt-3 space-y-3">
                <h3 className="text-sm font-bold text-white">{tr("Prochains contrôles")}</h3>
                {health.checks.filter(c=>c.due&&!health.pendingTasks.some(t=>t.id===c.id)).map(c=>
                  <div key={c.id} className="text-xs text-gray-300">
                    <p>{displayLabel(c.label)}</p>
                    {c.last && <span className="text-emerald-400">{tr("Contrôlé le")} {c.last.split('-').reverse().join('/')} · </span>}
                    <span>{tr("Rappel le")} {c.due!.split('-').reverse().join('/')}</span>
                  </div>)}
              </div>}
          </section>)}
        <section className="bg-nsp-card p-5 rounded-3xl space-y-3 text-white">
          <h4 className="font-bold">{tr("Rappels d’entretien")}</h4>
          <p className="text-sm">{tr("Pression un mois après montage puis tous les 15 jours. Huile, liquide de frein et refroidissement chaque mois.")}</p>
          <p className="text-xs text-gray-300">{tr("Vidange à J−15 et contrôle technique à J−30 selon les factures. Vérifiez les dates du constructeur et du procès-verbal. L’agenda exporte seulement les contrôles réguliers.")}</p>
          {pushState==='unsupported' ? <p className="text-sm">{tr("Sur iPhone, ajoutez AutoBook à l’écran d’accueil depuis Safari puis ouvrez son icône. Sinon, utilisez un navigateur compatible ou votre agenda.")}</p> :
          <div className="space-y-2">
            <p className="text-sm" role="status">{pushState==='loading'?tr("Vérification de cet appareil…"):pushState==='on'?
              (scheduled?tr("Rappels activés, même application fermée."):tr("Abonnement de test · envoi automatique inactif.")):
              pushState==='offline'?tr("État de l’abonnement indisponible."):tr("Rappels à distance désactivés sur cet appareil.")}</p>
            {syncWarning && <p className="text-sm text-amber-300" role="status">{tr("Synchronisation des rappels à distance non confirmée. Vérifiez les dates dans votre garage et actualisez pour réessayer.")}</p>}
            <p className="text-xs text-gray-300">{tr("En activant, vous acceptez un test immédiat et le stockage privé de votre abonnement, des types de contrôle et des dates. Les factures restent dans le dossier. La déconnexion retire cet appareil.")}</p>
            <button disabled={pushBusy || pushState==='loading'} onClick={()=>managePush()} className="bg-nsp-primary rounded-xl px-3 py-3 text-xs font-bold disabled:opacity-50">
              {pushBusy?tr("En cours…"):pushState==='on'?tr("Tester l’envoi du serveur"):tr("Activer les rappels sur cet appareil")}
            </button>
            {pushState==='on' && typeof __AUTOBOOK_WEB__!=='undefined' && __AUTOBOOK_WEB__.projectId==='autobook-test-nsp' && <div className="space-y-2">
              <button type="button" disabled={pushBusy} onClick={delayedTest} className="rounded-xl border border-red-400 px-3 py-3 text-sm font-bold disabled:opacity-50">{tr("Tester dans 2 minutes")}</button>
              <p role="status" className="text-sm">{delayedInfo || tr("Un seul envoi sur cet appareil. Les échéances du véhicule restent inchangées.")}</p>
            </div>}
            {(pushState==='on'||pushState==='offline') && <button disabled={pushBusy} onClick={()=>managePush(true)} className="ml-2 underline text-sm">{tr("Désactiver")}</button>}
          </div>}
          <div className="flex flex-wrap gap-2">
            <button onClick={handleEnableNotifications} className="border rounded-xl px-3 py-3 text-xs">{showNotifyPrompt ? tr("Autoriser le test local") : tr("Test local")}</button>
            <button onClick={downloadCalendar} className="border rounded-xl px-3 py-3 text-xs">{tr("Exporter vers l’agenda")}</button>
          </div>
        </section>



        </div>}
        {tab==='account' && <div className="space-y-4">
          <div className="ab-section"><h2>{tr("Mon compte")}</h2></div>
          <div className="ab-row"><div className="break-all"><strong>{user.name}</strong><span>{user.email}</span></div></div>
          <button className="ab-small" onClick={notices}><Bell size={16}/>{tr("Mes notifications (")}{unreadCount})</button>
        <section className="rounded-2xl bg-nsp-card p-4 text-sm text-white space-y-3">
          <h3 className="font-bold">{tr("Assistance AutoBook")}</h3>
          <p>{tr("Pour un mot de passe oublié, utilise « Mot de passe oublié » à la connexion. Ne transmets jamais de code ni de mot de passe.")}</p>
          {ticket?.question && <p className="break-words">{tr("Ta demande ·")} {ticket.question}</p>}
          {ticket?.reply && <p className="break-words whitespace-pre-wrap text-green-300">{tr("Réponse du garage ·")} {ticket.reply}</p>}
          <p role="status">{ticketStatus==='error'?tr("Assistance indisponible. Actualise pour réessayer."):ticketStatus==='loading'?tr("Chargement…"):ticket?.pending?tr("Demande en attente de réponse"):ticket?.version?tr("Demande traitée"):''}</p>
          <button className="ab-small" disabled={ticketStatus==='loading'||ticketStatus==='sending'} onClick={()=>setReloadTicket(v=>v+1)}>{tr("Actualiser les réponses")}</button>
          <label className="block">{tr("Ton message")} <textarea className="block w-full mt-2 p-3 rounded-xl bg-black text-base text-white" rows={4} maxLength={800} value={question} onChange={e=>setQuestion(e.target.value)} placeholder={tr("Explique ce qui ne fonctionne pas…")}/>
          </label>
          {ticket?.version&&<p>{tr("Un nouveau message remplace l’échange précédent.")}</p>}
          <button className="rounded-xl bg-red-600 px-4 py-3 font-bold disabled:opacity-50" disabled={ticketStatus!=='ready'||!question.trim()} onClick={async ()=>{
            setTicketStatus('sending');
            try {const r=await cloud.manager('ask',{message:question,version:ticket?.version});setTicket(r.ticket);setQuestion('');setTicketStatus('ready');}
            catch {setTicketStatus('error');onNotify('error',tr("Demande non confirmée"),tr("Actualise les réponses et attends une minute avant de réessayer."));}
          }}>{tr("Envoyer au gérant")}</button>
        </section>

        </div>}
      </main>
      {/* Article Modal */}
      <GarageNotificationsModal 
        isOpen={isNotificationsModalOpen}
        cars={cars}
        notifications={visibleNotices}
        onClose={() => setIsNotificationsModalOpen(false)}
        onMarkAsRead={(id) => cloud.markNotificationAsRead(id)}
        onMarkAllAsRead={() => cloud.markAllUserNotificationsAsRead(user.id)}
        onMarkAsDone={(id) => cloud.markNotificationAsDone(id)}
        onDelete={(id) => cloud.deleteNotification(id)}
      />

      {selectedArticle && (
        <div className="fixed inset-0 z-[300] bg-black flex flex-col pt-safe-top animate-fade-in overflow-hidden">
           <header className="p-6 flex justify-between items-center border-b border-white/10 bg-black/50 backdrop-blur-md">
              <button onClick={() => setSelectedArticle(null)} className="p-3 bg-nsp-input rounded-xl text-white"><X size={24}/></button>
              <h3 className="text-white font-black text-xs uppercase tracking-[0.2em]">{selectedArticle.category}</h3>
              <div className="w-12"></div>
           </header>
           <div className="flex-1 overflow-y-auto">
              <img src={selectedArticle.imageUrl} className="w-full aspect-video object-cover" alt={selectedArticle.title} referrerPolicy="no-referrer" />
              <div className="p-8 space-y-6">
                 <h2 className="text-4xl font-black text-white tracking-tighter leading-tight uppercase">{selectedArticle.title}</h2>
                 <div className="flex items-center gap-4 text-gray-500 text-[10px] font-black uppercase tracking-widest">
                    <span className="bg-nsp-input px-3 py-1 rounded-full text-nsp-primary">{selectedArticle.date}</span>
                    <span className="w-1.5 h-1.5 rounded-full bg-gray-800"></span>
                    <span>{selectedArticle.readTime} {tr("de lecture")}</span>
                 </div>
                 <p className="text-gray-300 text-lg font-medium leading-relaxed">{selectedArticle.summary}</p>
                 <div className="h-px bg-white/5 w-full"></div>
                 <p className="text-gray-400 leading-relaxed font-medium">{selectedArticle.content}</p>
                 <div className="bg-nsp-input p-6 rounded-[2rem] border border-white/5 mt-10">
                   <p className="text-gray-400 leading-relaxed italic text-sm">{tr("Article du journal AutoBook. Vérifiez les informations à jour avant toute démarche.")}</p>
                 </div>
              </div>
           </div>
           <div className="p-6 pb-safe-bottom bg-black/80 backdrop-blur-md border-t border-white/10">
              <button onClick={() => setSelectedArticle(null)} className="w-full bg-nsp-primary text-white py-5 rounded-[2rem] font-black text-xs uppercase tracking-widest shadow-2xl active:scale-95 transition-all">
                {tr("J'ai compris")} </button>
           </div>
        </div>
      )}
    </div>
  );
};
