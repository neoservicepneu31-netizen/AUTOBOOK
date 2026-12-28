import {tr,currentLocale} from './clientLocales';
import { matchesClient, privateEmail } from '../services/support';
import {watchIdle} from '../services/idleLock.js';

import React, { useState, useMemo, useEffect } from 'react';
import { User, Car, Invoice, AppNotification } from '../types';
import { cloud } from '../services/cloudService';
import { db } from '../services/storageService';
import { emailService } from '../services/emailService';
import { safeBase64ToBlobUrl, base64ToRealBlobUrl } from '../services/geminiService';
import { 
  BarChart3, Users, QrCode, Globe, AlertCircle, 
  Loader2, Copy, Check, ShieldAlert, ChevronRight, HardDrive, 
  ArrowRight, Search, Info, X, Mail, Eye, LogOut, History,
  ShieldCheck, ShieldX, SearchCode, CloudUpload, Terminal,
  LifeBuoy, Send, BellRing, ExternalLink, UserPlus, MailCheck,
  KeyRound, AlertTriangle, Trash2, Car as CarIcon
} from 'lucide-react';

interface AdminDashboardScreenProps {
  currentUser: User;
  onLogout: () => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
}

export const AdminDashboardScreen: React.FC<AdminDashboardScreenProps> = ({ 
  currentUser, onLogout, onNotify
}) => {
  const [allUsers,setAllUsers]=useState<User[]>([]);
  const [allCars,setAllCars]=useState<Pick<Car,'id'|'name'|'ownerId'|'plate'|'initialKm'>[]>([]);
  const [allInvoices,setAllInvoices]=useState<Pick<Invoice,'carId'>[]>([]);
  const [rights,setRights]=useState<{write:boolean;remove:boolean;assist?:boolean;inbox?:boolean;garageAvailable?:boolean;profilesAvailable?:boolean;documentsAvailable?:boolean}>({write:false,remove:false});
  const help=rights.write||rights.assist;
  const garages=rights.garageAvailable!==false, requests=rights.inbox||rights.profilesAvailable!==false;
  const thread=(u:User)=>(u as User & {ticket?:{question?:string;reply?:string;version?:string};legacy?:boolean}).ticket;
  const context=(u:User)=>({version:thread(u)?.version,legacy:(u as User & {legacy?:boolean}).legacy===true});
  const documents=rights.documentsAvailable!==false;
  const interrupted=(u:User)=>!!(u as User & {deleting?:boolean}).deleting;
  const blocked=(u:User)=>!!(u as User & {disabled?:boolean}).disabled;
  const missing=(u:User)=>(u as User & {hasProfile?:boolean}).hasProfile===false;
  const [lastRead,setLastRead]=useState<Date|null>(null);
  const [refresh,setRefresh]=useState(0);
  const onRefresh=()=>setRefresh(n=>n+1);
  const [reveal,setReveal]=useState(false);
  const [locked,setLocked]=useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'diffusion' | 'users' | 'requests' | 'setup'>('overview');
  const [segment,setSegment]=useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [cloudStatus, setCloudStatus] = useState<'online' | 'syncing' | 'warning' | 'error'>('syncing');

  const [diagnosticResult, setDiagnosticResult] = useState<{success: boolean, message: string, code?: string} | null>(null);
  const [isTestingCloud, setIsTestingCloud] = useState(false);
  const [copySuccess, setCopySuccess] = useState(false);
  const [selectedUser, setSelectedUser] = useState<User | null>(null);
  const [customDomain, setCustomDomain] = useState('autobook-zxwf.vercel.app');
  const [isSendingMails, setIsSendingMails] = useState(false);
  const [messageText, setMessageText] = useState('');
  const [isMessageModalOpen, setIsMessageModalOpen] = useState(false);
  const [isNotificationModalOpen, setIsNotificationModalOpen] = useState(false);
  const [notificationData, setNotificationData] = useState({ title: '', message: '', type: 'info' as any });
  const infoRequests=allUsers.filter(u=>u.role==='user' && u.passwordResetRequested===true);
  useEffect(()=>{
    setReveal(false);setMessageText('');setIsMessageModalOpen(false);setIsNotificationModalOpen(false);
    setNotificationData({title:'',message:'',type:'info'});
  },[selectedUser?.id]);


  const publicUrl = useMemo(() => {
    let domain = customDomain.trim();
    if (!domain.startsWith('http')) domain = `https://${domain}`;
    return domain;
  }, [customDomain]);

  const qrCodeUrl = useMemo(() => {
    return `https://api.qrserver.com/v1/create-qr-code/?size=400x400&data=${encodeURIComponent(publicUrl)}&color=E63946&bgcolor=1E1E1E`;
  }, [publicUrl]);

  useEffect(() => {
    if(locked)return;
    let live=true;
    const recover=()=>{if(!live && navigator.onLine)onRefresh()};
    window.addEventListener('online',recover);
    setCloudStatus('syncing');
    const fail=(reason?:unknown)=>{
      if(!live) return;
      live=false;setCloudStatus('error');setAllUsers([]);setAllCars([]);setAllInvoices([]);setSelectedUser(null);
      setSearchTerm('');setRights({write:false,remove:false});setReveal(false);
      if(reason instanceof Error) onNotify('error',tr('Console indisponible'),tr(reason.message));
    };
    cloud.manager('list').then(({users,cars,invoices,rights})=>{
      if(!live) return;
      if(!rights || !Array.isArray(users) || !Array.isArray(cars) || !Array.isArray(invoices)){fail();return;}
      if(rights.garageAvailable===false||rights.profilesAvailable===false)setSegment('all');
      setRights(rights);setAllUsers(users);setAllCars(cars);setAllInvoices(invoices);
      setSelectedUser(prev=>users.find((u:User)=>u.id===prev?.id)||null);
      setLastRead(new Date());setCloudStatus('online');
    }).catch(fail);
    window.addEventListener('offline',fail);
    const check=()=>{ if(document.hidden){setReveal(false);setSearchTerm('');return;} if(document.visibilityState==='visible' && live) {
      cloud.manager('session').then(result=>{if(result.authorized!==true)fail()}).catch(fail);
    }};
    document.addEventListener('visibilitychange',check);
    const interval=setInterval(check,120000);
    return ()=>{live=false;window.removeEventListener('online',recover);clearInterval(interval);document.removeEventListener('visibilitychange',check);window.removeEventListener('offline',fail);};
  }, [refresh,currentUser.id,locked]);

  useEffect(()=>{
    return watchIdle(window,document,()=>{
      setLocked(true);setAllUsers([]);setAllCars([]);setAllInvoices([]);setSelectedUser(null);
      setSearchTerm('');setCloudStatus('error');onLogout();
    });
  },[]);
  useEffect(()=>{
    if(!reveal)return;
    const timer=setTimeout(()=>setReveal(false),30000);
    return ()=>clearTimeout(timer);
  },[reveal]);

  const removeAccount=async (client:User)=>{
    if(isSendingMails)return;
    const confirmation=window.prompt('Suppression définitive du compte, des véhicules, factures et rappels. Pour confirmer, recopiez exactement '+client.email);
    if(!confirmation||confirmation.trim()!==client.email || !window.confirm('Supprimer définitivement le compte de '+client.name+' ? Cette opération est irréversible.')) return;
    setIsSendingMails(true);
    try {
      await cloud.manager('delete',{uid:client.id,email:client.email,confirm:true,confirmEmail:client.email,confirmUid:client.id});
      setSelectedUser(null); onNotify('success','Compte supprimé','Le client peut se réinscrire avec la même adresse et un garage vide.');
    } catch(e) {onNotify('error','Suppression non confirmée',e instanceof Error?e.message:'Contrôlez la fiche.');}
    finally {setIsSendingMails(false);onRefresh();}
  };

  const handleCopyLink = () => {
    navigator.clipboard.writeText(publicUrl);
    setCopySuccess(true);
    setTimeout(() => setCopySuccess(false), 2000);
  };

  const handleInvitationMail = async (user: User) => {
    setIsSendingMails(true);
    try {
      if(!window.confirm('Envoyer une invitation à '+user.email+' ?')) return;
      await emailService.send(user.id,user.email,'',true);
      onNotify('success', 'Email', `✅ Mail d'invitation envoyé avec succès à ${user.name}.`);
    } catch (error: any) {
      console.error("Email error:", error);
      onNotify('error', 'Envoi non confirmé', 'Vérifiez la configuration du service de messagerie avant de réessayer.');
    } finally {
      setIsSendingMails(false);
    }
  };

  const handleResetPassword = async (user: User) => {
    if(isSendingMails || !window.confirm('Demander un lien pour '+user.name+' ('+user.email+') ? Aucun document ne sera modifié.')) return;
    setIsSendingMails(true);
    try {
      await cloud.resetForClient(user.id,user.email);
      onNotify('info','Lien demandé','Demande acceptée par Firebase. Vérifiez la réception avec le client avant de clôturer.');
    } catch {
      onNotify('error','Envoi non confirmé','Actualisez la fiche et vérifiez la connexion avant de réessayer.');
    } finally {setIsSendingMails(false);}
  };

  const handleSendMessage = async (user: User) => {
    if (!messageText.trim()) return;

    setIsSendingMails(true);
    try {
      if(!window.confirm('Envoyer ce message à '+user.email+' ?')) return;
      await emailService.send(user.id,user.email,messageText);
      onNotify('success', 'Message', `✅ Message envoyé avec succès à ${user.email}.`);
      setMessageText('');
      setIsMessageModalOpen(false);
    } catch (error: any) {
      console.error("Email error:", error);
      onNotify('error', 'Erreur', `❌ Erreur lors de l'envoi du message : ${error.message}`);
    } finally {
      setIsSendingMails(false);
    }
  };
  
  const handleSendAppNotification = async (user: User) => {
    if (isSendingMails || !notificationData.title.trim() || !notificationData.message.trim()) return;

    setIsSendingMails(true);
    try {
      await cloud.manager('notify',{uid:user.id,email:user.email,...context(user), ...notificationData});
      onNotify('success', 'Notification', `✅ Réponse enregistrée dans AutoBook pour ${user.name}.`);
      setNotificationData({ title: '', message: '', type: 'info' });
      setIsNotificationModalOpen(false);onRefresh();
    } catch (error: any) {
      console.error("Notification error:", error);
      onNotify('error', 'Erreur', `❌ Erreur lors de l'envoi de la notification : ${error.message}`);
    } finally {
      setIsSendingMails(false);
    }
  };

  const stats = useMemo(() => {
    const realUsers = allUsers.filter(u => u.role !== 'admin');
    const inactiveCount = realUsers.filter(u => allCars.filter(c => c.ownerId === u.id).length === 0).length;
    const resetRequests = realUsers.filter(u => u.passwordResetRequested).length;
    
    // Détection des nouveaux (inscrits il y a moins de 48h)
    const fortyEightHoursAgo = Date.now() - (48 * 60 * 60 * 1000);
    const newSignups = realUsers.filter(u => u.createdAt && new Date(u.createdAt).getTime() > fortyEightHoursAgo).length;

    return { 
      totalUsers: realUsers.length, 
      totalCars: allCars.length,
      inactiveUsers: inactiveCount,
      newSignups,
      resetRequests
    };
  }, [allUsers, allCars]);

  const filteredUsers = useMemo(() => {
    return allUsers
      .filter(u => u.role !== 'admin')
      .filter(u=>segment==='all'||(segment==='new' && isNew(u))||(segment==='empty' && !allCars.some(c=>c.ownerId===u.id))||(segment==='help'&&u.passwordResetRequested))
      .filter(u => matchesClient(searchTerm,u,allCars.filter(c=>c.ownerId===u.id).map(c=>c.plate)))
      .sort((a, b) => {
        // Trier par date de création (du plus récent au plus ancien)
        const dateA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
        const dateB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
        return dateB - dateA;
      });
  }, [allUsers, allCars, searchTerm,segment]);

  function isNew(user: User) {
    if (!user.createdAt) return false;
    const fortyEightHoursAgo = Date.now() - (48 * 60 * 60 * 1000);
    return new Date(user.createdAt).getTime() > fortyEightHoursAgo;
  };

  const handleRunDiagnostic = async () => {
    setIsTestingCloud(true);
    setDiagnosticResult(null);
    try {
      const result = await cloud.testConnectionDiagnostic();
      setDiagnosticResult(result);
    } catch (e: any) {
      setDiagnosticResult({ success: false, message: e.message || "Erreur critique" });
    } finally {
      setIsTestingCloud(false);
    }
  };

  if(locked)return <main className="p-6 text-white">{tr("Session verrouillée.")} <button onClick={onLogout}>{tr("Se déconnecter")}</button></main>;
  return (
    <div className="min-h-screen bg-[#070707] flex flex-col font-sans">
      {isSendingMails && (
        <div className="fixed inset-0 z-[1000] bg-black/85 backdrop-blur-xl flex flex-col items-center justify-center animate-fade-in">
           <div className="bg-nsp-card p-10 rounded-[3rem] border border-nsp-primary/30 flex flex-col items-center gap-6 shadow-2xl">
              <MailCheck size={48} className="text-nsp-primary animate-bounce" />
              <p className="text-white font-black text-xs uppercase tracking-widest">{tr("Envoi en cours…")}</p>
           </div>
        </div>
      )}

      <div className="bg-red-950/40 border-b border-red-900/30 px-3 py-4 flex justify-between items-center gap-2 pt-safe-top backdrop-blur-md">
        <div className="flex items-center gap-2">
          <div className="bg-red-600 p-2 rounded-xl"><ShieldAlert className="text-white" size={24} /></div>
          <div>
            <h1 className="text-base min-[380px]:text-xl font-black text-white uppercase leading-none">{tr("Console")}<span className="text-red-600">Pro</span></h1>
            <p className="text-green-400 text-[10px] uppercase font-bold mt-1">{tr("Gestion des comptes")}</p>
          </div>
        </div>
        <button onClick={()=>{setLocked(true);onLogout();}} className="text-white bg-red-600 px-3 min-h-11 rounded-xl font-black text-[10px] uppercase shadow-lg">
          {tr("Déconnexion")}
        </button>
      </div>

      <div className="grid grid-cols-6 border-b border-nsp-border bg-nsp-bg sticky top-0 z-40">
        {[
          { id: 'overview', label: 'Suivi', icon: <BarChart3 size={14}/> },
          { id: 'users', label: 'Clients', icon: <Users size={14}/> },
          { id: 'requests', label: (requests?tr('Demandes')+' ('+infoRequests.length+')':tr('Demandes indisponibles')), icon: <Mail size={14}/> },
          { id: 'diffusion', label: 'Diffusion', icon: <QrCode size={14}/> },
          { id: 'setup', label: 'Maintenance', icon: <LifeBuoy size={14}/> }
        ].map(tab => (
          <button key={tab.id} aria-pressed={activeTab===tab.id} onClick={() => setActiveTab(tab.id as any)}
              className={`min-h-12 px-1 py-2 text-[11px] font-bold border-b-2 flex flex-col items-center justify-center gap-1 leading-tight ${['setup','diffusion'].includes(tab.id)?'col-span-3':'col-span-2'} ${activeTab===tab.id?'border-nsp-primary bg-red-950/40 text-white':'border-transparent text-gray-300'}`}>
              {tab.icon}<span>{tr(tab.label)}</span>
            </button>
        ))}
      </div>

      <div className="flex-1 p-6 max-w-4xl mx-auto w-full pb-24">
         <div className="mb-5 flex items-center justify-between gap-2 text-sm text-gray-300">
           <span role="status">{cloudStatus==='online' ? <>
             {garages ? tr('Véhicules')+' · '+allCars.length : tr('Véhicules indisponibles')}
             {lastRead && <small className="block">{tr('Dernier relevé')} · {lastRead.toLocaleTimeString(currentLocale())}</small>}
           </> : cloudStatus==='error' ? tr('Données indisponibles') : tr('Chargement…')}</span>
           <button onClick={onRefresh} className="rounded-xl bg-white/10 p-3 text-white">{tr("Actualiser")}</button>
         </div>
         {cloudStatus==='error' && <p role="alert" className="mb-4 text-amber-300">{tr('Données masquées. Vérifiez le réseau puis actualisez. Si le refus persiste, reconnectez-vous avec le compte du gérant.')}</p>}
         {cloudStatus==='online' && <>
         {rights.inbox&&rights.profilesAvailable===false&&<p className="text-amber-300 text-sm mb-4">{tr("Les nouvelles demandes sont accessibles. Les anciennes demandes et les véhicules sont temporairement indisponibles.")}</p>}
         {!help && <p className="text-amber-300 text-sm mb-4">{tr("Mode consultation. Les envois et modifications sont désactivés.")}</p>}
         {activeTab === 'overview' && (
           <div className="space-y-6 animate-fade-in">
              <div className="grid grid-cols-2 gap-4">
                <button type="button" disabled={false} onClick={()=>{setSearchTerm('');setSegment('all');setActiveTab('users')}} className="text-left disabled:opacity-60 hover:bg-white/10 bg-nsp-card border border-nsp-border p-5 rounded-2xl relative overflow-hidden">
                   <span className="text-gray-300 text-[11px] uppercase font-black mb-1 block">{tr("Total Clients")}</span>
                   <span className="block text-2xl font-black text-white">{rights.profilesAvailable===false?'—':stats.totalUsers}</span>
                </button>
                <button type="button" disabled={false} onClick={()=>{setSearchTerm('');setSegment('new');setActiveTab('users')}} className="text-left disabled:opacity-60 hover:bg-white/10 relative bg-nsp-card border border-nsp-border p-5 rounded-2xl border-nsp-primary/30">
                   <span className="text-nsp-primary text-[11px] uppercase font-black mb-1 block">{tr("Nouveaux (48h)")}</span>
                   <span className="block text-2xl font-black text-white">{rights.profilesAvailable===false?'—':stats.newSignups}</span>
                   <span className="absolute top-2 right-2"><UserPlus size={12} className="text-nsp-primary" /></span>
                </button>
                <button type="button" disabled={!requests} onClick={()=>{setSearchTerm('');setSegment('help');setActiveTab('requests')}} className="text-left disabled:opacity-60 hover:bg-white/10 relative bg-nsp-card border border-nsp-border p-5 rounded-2xl border-orange-500/30">
                   <span className="text-orange-500 text-[11px] uppercase font-black mb-1 block">{tr("Assistance")}</span>
                   <span className="block text-2xl font-black text-white">{requests?stats.resetRequests:'—'}</span>
                   <span className="absolute top-2 right-2"><KeyRound size={12} className="text-orange-500" /></span>
                </button>
                <button type="button" disabled={!garages} onClick={()=>{setSearchTerm('');setSegment('empty');setActiveTab('users')}} className="text-left disabled:opacity-60 hover:bg-white/10 relative bg-nsp-card border border-nsp-border p-5 rounded-2xl border-red-500/20">
                   <span className="text-red-500 text-[11px] uppercase font-black mb-1 block">{tr("Garages Vides")}</span>
                   <span className="block text-2xl font-black text-white">{garages?stats.inactiveUsers:'—'}</span>
                </button>
              </div>

              {stats.resetRequests > 0 && (
                <div className="bg-orange-500/10 border border-orange-500/30 p-4 rounded-2xl animate-pulse">
                  <p className="text-orange-500 text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
                    <AlertCircle size={14} /> {stats.resetRequests} {tr("demande(s) d’assistance en attente")}
                  </p>
                </div>
              )}

              <div className="bg-nsp-card border border-nsp-border rounded-3xl p-6">
                <h3 className="text-white font-black text-[10px] uppercase tracking-widest mb-4 flex items-center gap-2"><UserPlus size={14} className="text-nsp-primary" /> {tr("Dernières Inscriptions")}</h3>
                <div className="space-y-3">
                  {allUsers.filter(u => u.role !== 'admin').sort((a,b) => (new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime())).slice(0, 5).map(u => (
                    <div key={u.id} className="flex items-center gap-4 p-4 bg-nsp-input/30 rounded-xl border border-white/5 group">
                       <div className="w-10 h-10 rounded-lg bg-nsp-input flex items-center justify-center text-sm font-black text-nsp-primary">{u.name.charAt(0)}</div>
                       <div className="flex-1 min-w-0 break-words">
                          <p className="text-[10px] text-white font-bold uppercase flex items-center gap-2">
                            {u.name}
                            {isNew(u) && <span className="text-[10px] bg-nsp-primary text-white px-1.5 py-0.5 rounded-full">{tr("NOUVEAU")}</span>}
                          </p>
                          <p className="text-[11px] text-gray-300 font-bold uppercase mt-0.5">{privateEmail(u.email)}</p>
                       </div>
                       <div className="flex gap-1">
                         {u.passwordResetRequested && (
                           <button disabled={!help||blocked(u)} onClick={() => handleResetPassword(u)} className="p-2 bg-orange-500/10 text-orange-500 rounded-lg" title={tr("Envoyer un lien de réinitialisation")}><KeyRound size={16} /></button>
                         )}
                         <button hidden={!rights.write||!garages} disabled={!rights.write} onClick={() => handleInvitationMail(u)} className="p-2 bg-nsp-primary/10 text-nsp-primary rounded-lg" title="Inviter à remplir le garage"><Mail size={16} /></button>
                         <button aria-label={"Ouvrir la fiche de "+u.name} onClick={() => setSelectedUser(u)} className="p-2 bg-nsp-input text-white rounded-lg"><Eye size={16}/></button>
                       </div>
                    </div>
                  ))}
                </div>
              </div>
           </div>
         )}

         {activeTab === 'users' && (
           <div className="space-y-4 animate-fade-in">
              <div className="bg-nsp-input p-5 rounded-[2rem] flex items-center gap-4 border border-nsp-border">
                <Search size={22} className="text-gray-300" />
                <input type="text" placeholder={tr("Nom, e-mail ou plaque")} className="bg-transparent text-white outline-none text-sm font-bold w-full" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                {[['all','Tous'],['new','Nouveaux (48 h)'],['help','À aider'],['empty','Garage vide']].filter(([v])=>(v!=='empty'||garages)&&(v!=='help'||requests)).map(([value,label])=>
                <button key={value} aria-pressed={segment===value} className={'rounded-xl text-xs px-3 py-2 text-white '+(segment===value?'bg-red-700':'bg-white/10')} onClick={()=>setSegment(value)}>{tr(label)}</button>)}
              </div>
              <div className="grid grid-cols-1 gap-2">
                <p className="text-sm text-gray-300">{filteredUsers.length} {tr("résultat(s) sur")} {allUsers.length}</p>
                {filteredUsers.length===0 && <p role="status" className="py-4 text-gray-300">{tr('Aucun client pour ces critères.')}</p>}
                {filteredUsers.map(u => {
                  const userCars = allCars.filter(c => c.ownerId === u.id);
                  const userInvoices = allInvoices.filter(inv => userCars.some(c => c.id === inv.carId));
                  const hasCar = userCars.length > 0;
                  const newUser = isNew(u);
                  return (
                    <div key={u.id} className={`bg-nsp-card p-4 rounded-2xl border transition-all flex justify-between items-center group ${newUser ? 'border-nsp-primary/40' : 'border-nsp-border'}`}>
                      <div className="flex items-center gap-4 cursor-pointer" aria-label={"Ouvrir la fiche de "+u.name} onClick={() => setSelectedUser(u)}>
                        <div className="w-10 h-10 bg-nsp-input rounded-xl flex items-center justify-center font-black text-nsp-primary">{u.name.charAt(0)}</div>
                        <div>
                          <p className="text-white font-bold text-xs uppercase flex items-center gap-2">
                            {u.name}
                            {newUser && <span className="text-[10px] bg-nsp-primary text-white px-1.5 py-0.5 rounded-full font-black">{tr("NOUVEAU")}</span>}
                            {garages && !hasCar && <span className="text-[10px] bg-red-600/20 text-red-500 border border-red-500/20 px-1.5 py-0.5 rounded-full font-black">{tr("GARAGE VIDE")}</span>}
                          </p>
                          <div className="flex items-center gap-3 mt-1">
                            <p className="text-[11px] text-gray-300 break-all">{privateEmail(u.email)}</p>
                            {hasCar && (
                              <div className="flex items-center gap-2">
                                <span className="text-[11px] bg-white/5 text-gray-400 px-1.5 py-0.5 rounded flex items-center gap-1">
                                  <CarIcon size={8} /> {garages?userCars.length:'—'}
                                </span>
                                <span className="text-[11px] bg-white/5 text-gray-400 px-1.5 py-0.5 rounded flex items-center gap-1">
                                  <History size={8} /> {garages&&documents?userInvoices.length:'—'}
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex gap-2">
                        {garages && !hasCar && (
                           <button hidden={!rights.write||!garages} disabled={!rights.write} onClick={() => handleInvitationMail(u)} className="p-2.5 bg-nsp-primary/10 text-nsp-primary rounded-lg hover:bg-nsp-primary hover:text-white transition-all">
                              <Mail size={16} />
                           </button>
                        )}
                        <button aria-label={"Ouvrir la fiche de "+u.name} onClick={() => setSelectedUser(u)} className="p-2.5 bg-nsp-input rounded-lg text-white">
                           <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
           </div>
         )}

         {activeTab === 'requests' && (
            <div className="space-y-4 animate-fade-in">
              <h3 className="font-bold text-white">{tr("Aide à la connexion")}</h3>
              <p className="text-sm text-gray-300">{tr("Ouvre la fiche pour répondre. Le client retrouve ta réponse dans Mon compte → Assistance AutoBook.")}</p>
              {!requests && <p className="text-amber-300">{tr("Suivi indisponible. Actualisez la console.")}</p>}
              {requests && !infoRequests.length && <p className="text-white">{tr("Aucune demande en attente")}</p>}
              {infoRequests.map(u=><button key={u.id} onClick={()=>setSelectedUser(u)} className="block rounded-xl bg-nsp-card p-4 text-left w-full text-white">{u.name} · {privateEmail(u.email)} →</button>)}
            </div>
         )}

         {activeTab === 'diffusion' && (
           <div className="space-y-8 animate-fade-in text-center max-w-sm mx-auto">
              <div className="bg-nsp-card border border-nsp-border rounded-[3rem] p-10 shadow-2xl flex flex-col items-center">
                 <div className="w-12 h-12 bg-nsp-primary/10 rounded-2xl flex items-center justify-center text-nsp-primary mb-6">
                    <QrCode size={28} />
                 </div>
                 <h3 className="text-white font-black text-xs uppercase tracking-[0.2em] mb-8">{tr("Diffusez AutoBook")}</h3>
                 
                 <div className="bg-white p-6 rounded-[2.5rem] shadow-[0_0_50px_rgba(230,57,70,0.3)] mb-8">
                    <img src={qrCodeUrl} alt="QR Code Diffusion" className="w-48 h-48" referrerPolicy="no-referrer" />
                 </div>

                 <div className="w-full space-y-4">
                    <div className="bg-nsp-input p-4 rounded-2xl flex items-center gap-4 border border-white/5">
                       <Globe className="text-nsp-primary shrink-0" size={20} />
                       <p className="text-white text-[10px] font-bold truncate flex-1 text-left">{publicUrl}</p>
                       <button onClick={handleCopyLink} className="p-2.5 bg-nsp-primary rounded-xl text-white shadow-lg">
                          {copySuccess ? <Check size={16}/> : <Copy size={16}/>}
                       </button>
                    </div>
                 </div>
              </div>
           </div>
         )}

         {activeTab === 'setup' && (
            <div className="space-y-6 animate-fade-in">
              <div className="bg-black border border-white/10 rounded-[2rem] p-6 shadow-2xl relative">
                 <div className="flex items-center justify-between mb-6">
                    <h3 className="text-white font-black text-[10px] uppercase tracking-widest flex items-center gap-2"><Terminal size={16} className="text-green-500" /> {tr("Terminal Cloud")}</h3>
                 </div>
                 <div className="space-y-3">
                   <button onClick={() => onRefresh()} className="w-full bg-nsp-input border border-white/10 text-white py-4 rounded-xl font-black text-[10px] uppercase flex items-center justify-center gap-2"><CloudUpload size={16}/> {tr("Actualiser la base")}</button>
                   <button 
                     onClick={handleRunDiagnostic} 
                     disabled={isTestingCloud}
                     className="w-full bg-nsp-input border border-white/10 text-white py-4 rounded-xl font-black text-[10px] uppercase flex items-center justify-center gap-2 disabled:opacity-50"
                   >
                     {isTestingCloud ? <Loader2 size={16} className="animate-spin" /> : <SearchCode size={16}/>} 
                     {tr("Tester la connexion Cloud")}
                   </button>
                   {diagnosticResult && (
                     <div className={`mt-4 p-4 rounded-xl border text-[10px] font-bold uppercase tracking-wider ${diagnosticResult.success ? 'bg-green-500/10 border-green-500/30 text-green-500' : 'bg-red-500/10 border-red-500/30 text-red-500'}`}>
                       <div className="flex items-center gap-2 mb-2">
                         {diagnosticResult.success ? <ShieldCheck size={14} /> : <ShieldX size={14} />}
                         {diagnosticResult.success ? 'Diagnostic Positif' : 'Diagnostic Négatif'}
                       </div>
                       <p className="opacity-80">{diagnosticResult.message}</p>
                       {diagnosticResult.code && <p className="mt-1 text-[11px] opacity-60">Code d'erreur: {diagnosticResult.code}</p>}
                     </div>
                   )}
                 </div>
              </div>
            </div>
         )}
         </>}
      </div>

      {selectedUser && cloudStatus==='online' && (
        <div className="fixed inset-0 z-[100] bg-black flex flex-col animate-fade-in overflow-y-auto pt-safe-top">
          <header className="flex justify-between items-center p-6 border-b border-white/5">
            <button aria-label="Fermer la fiche" onClick={() => setSelectedUser(null)} className="p-3 bg-nsp-input rounded-xl text-white"><X size={20}/></button>
            <h3 className="text-white font-black text-[10px] uppercase">{tr("Fiche Client")}</h3>
            <div className="w-10"></div>
          </header>
          <div className="max-w-2xl mx-auto w-full p-6 space-y-6">
            <div className="bg-nsp-card border border-nsp-border rounded-[2rem] p-8">
               <div className="text-center mb-6">
                 <div className="w-20 h-20 bg-nsp-input rounded-full mx-auto flex items-center justify-center text-3xl font-black text-nsp-primary mb-4">{selectedUser.name.charAt(0)}</div>
                 <h2 className="text-2xl font-black text-white uppercase">{selectedUser.name}</h2>
                 <p className="text-gray-300 text-xs mb-2">{reveal?selectedUser.email:privateEmail(selectedUser.email)}</p>
                 <button className="text-sm p-2 text-white underline" onClick={()=>setReveal(!reveal)}>{tr(reveal?'Masquer l’adresse':'Afficher l’adresse')}</button>
                 <p className="text-[11px] text-gray-400 uppercase font-black tracking-widest">ID: {selectedUser.id}</p>
               </div>
               
               {/* Garage Details */}
               <div className="mb-8 space-y-4">
                 <h3 className="text-white font-black text-[10px] uppercase tracking-widest border-b border-white/5 pb-2">{tr("Garage du Client")}</h3>
                 {!garages ? <p className="text-amber-300">{tr("Véhicules indisponibles")}</p> : allCars.filter(c => c.ownerId === selectedUser.id).length === 0 ? (
                   <p className="text-center py-4 text-gray-400 text-[10px] font-black uppercase">{tr("Garage Vide")}</p>
                 ) : (
                   <div className="space-y-3">
                     {allCars.filter(c => c.ownerId === selectedUser.id).map(car => {
                       const carInvoices = allInvoices.filter(i => i.carId === car.id);
                       return (
                         <div key={car.id} className="bg-nsp-input/30 border border-white/5 p-4 rounded-2xl">
                           <div className="flex justify-between items-start mb-2">
                             <div>
                               <p className="text-white font-bold text-xs uppercase">{car.name}</p>
                               <p className="text-[11px] text-nsp-primary font-mono font-bold">{car.plate}</p>
                             </div>
                             <div className="text-right">
                               <p className="text-[11px] text-gray-300 font-black uppercase">{documents?carInvoices.length+' documents':'Documents indisponibles'}</p>
                               <p className="text-[11px] text-gray-300 font-black uppercase">{car.initialKm.toLocaleString()} {tr("KM Initial")}</p>
                             </div>
                           </div>
                         </div>
                       );
                     })}
                   </div>
                 )}
               </div>

               <div className="space-y-3">
                  {(!help||blocked(selectedUser)) && <p className="text-sm text-amber-300">{tr("Consultation uniquement")}</p>}
                  {thread(selectedUser)?.question&&<div className="p-4 rounded-xl bg-white/10 break-words whitespace-pre-wrap text-white"><strong>{tr("Demande du client")}</strong><p>{thread(selectedUser)?.question}</p></div>}
                  {thread(selectedUser)?.reply&&<p className="text-green-300 break-words">{tr("Dernière réponse ·")} {thread(selectedUser)?.reply}</p>}
                  {help&&!rights.inbox&&missing(selectedUser)&&!blocked(selectedUser)&&<p className="text-sm text-amber-300">{tr("Inscription sans profil de garage. Seul le lien de réinitialisation est disponible.")}</p>}
                  <fieldset disabled={!help||blocked(selectedUser)} className="space-y-3 disabled:opacity-60">
                  <p className="text-sm text-gray-300">{tr("Pour un compte Google, conseillez « Continuer avec Google ». Le lien concerne uniquement le mot de passe AutoBook. Ne lui demandez ni code, ni lien, ni document par e-mail.")}</p>
                  <button disabled={!rights.inbox&&missing(selectedUser)} className="w-full rounded-xl bg-white/10 p-4 text-sm text-white" onClick={async()=>{
                    try {await cloud.manager('support',{uid:selectedUser.id,email:selectedUser.email,...context(selectedUser),pending:!selectedUser.passwordResetRequested});onRefresh();}
                    catch {onNotify('error','Suivi','Modification non confirmée.');}
                  }}>{selectedUser.passwordResetRequested?'Clôturer la demande':'Ouvrir une demande de support'}</button>
                  <button onClick={() => handleResetPassword(selectedUser)} className="w-full bg-orange-500 text-white p-5 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 shadow-xl active:scale-95 transition-all">
                    <KeyRound size={16} /> {tr("Envoyer un lien de réinitialisation")}
                  </button>
                  {rights.write && <button onClick={() => setIsMessageModalOpen(true)} className="w-full bg-nsp-primary text-white p-5 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 shadow-xl active:scale-95 transition-all">
                    <Send size={16} /> {tr("Envoyer un message / Question")}
                  </button>}
                  <button disabled={!rights.inbox&&missing(selectedUser)} onClick={() => {setNotificationData({type:'info',title:'Assistance AutoBook',message:''});setIsNotificationModalOpen(true)}} className="w-full bg-nsp-success text-white p-5 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 shadow-xl active:scale-95 transition-all">
                    <BellRing size={16} /> {tr("Répondre au client")}
                  </button>
                  {rights.write && <button onClick={() => handleInvitationMail(selectedUser)} className="w-full bg-nsp-input text-white p-5 rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 shadow-xl active:scale-95 transition-all">
                    <Mail size={16} /> {tr("Envoyer mail d'invitation")}
                  </button>}
                  </fieldset>
                  {rights.remove && <details className="mt-8 border-t border-red-900 pt-5">
                    <summary className="cursor-pointer text-red-300">{interrupted(selectedUser)?'Compte désactivé · Reprendre la suppression':'Gestion définitive du compte'}</summary>
                    <p className="py-3 text-sm text-gray-300">{tr("Pour un oubli de mot de passe, utilisez le lien de réinitialisation. La suppression nécessite une connexion Google de moins de cinq minutes.")}</p>
                    <button className="rounded-xl border border-red-600 p-3 text-red-300" disabled={isSendingMails} onClick={()=>removeAccount(selectedUser)}>{interrupted(selectedUser)?'Terminer la suppression définitive':'Supprimer le compte et ses données'}</button>
                  </details>}
               </div>
            </div>
          </div>
        </div>
      )}

      {isMessageModalOpen && cloudStatus==='online' && rights.write && selectedUser && (
        <div className="fixed inset-0 z-[200] bg-black/95 overflow-y-auto flex items-start justify-center p-4 animate-fade-in">
          <div className="bg-nsp-card border border-nsp-border w-full max-w-md rounded-[2.5rem] p-8 shadow-2xl">
            <h3 className="text-white font-black text-xs uppercase tracking-widest mb-6 flex items-center gap-3">
              <Send size={18} className="text-nsp-primary" /> {tr("Message à")} {selectedUser.name}
            </h3>
            <textarea
              className="w-full bg-nsp-input border border-white/10 rounded-2xl p-4 text-white text-xs font-bold min-h-[150px] outline-none focus:border-nsp-primary/50 transition-all mb-6"
              placeholder="Écrivez votre message ici..."
              value={messageText}
              onChange={(e) => setMessageText(e.target.value)}
            />
            <div className="flex gap-4">
              <button
                onClick={() => setIsMessageModalOpen(false)}
                className="flex-1 bg-nsp-input text-white py-4 rounded-xl font-black text-[10px] uppercase"
              >
                {tr("Annuler")}
              </button>
              <button
                onClick={() => handleSendMessage(selectedUser)}
                className="flex-1 bg-nsp-primary text-white py-4 rounded-xl font-black text-[10px] uppercase shadow-lg shadow-nsp-primary/20"
              >
                {tr("Envoyer")}
              </button>
            </div>
          </div>
        </div>
      )}

      {isNotificationModalOpen && cloudStatus==='online' && help && selectedUser && (
        <div className="fixed inset-0 z-[200] bg-black/95 overflow-y-auto flex items-start justify-center p-4 animate-fade-in">
          <div className="bg-nsp-card border border-nsp-border w-full max-w-md rounded-[2.5rem] p-8 shadow-2xl">
            <h3 className="text-white font-black text-xs uppercase tracking-widest mb-6 flex items-center gap-3">
              <BellRing size={18} className="text-nsp-success" /> {tr("Répondre à")} {selectedUser.name}
            </h3>
            
            <div className="space-y-4 mb-6">
              <div>
                <label className="text-gray-300 text-[11px] font-black uppercase mb-1 block">{tr("Objet")}</label>
                <input 
                  type="text" 
                  className="w-full bg-nsp-input border border-white/10 rounded-xl p-3 text-white text-xs font-bold outline-none focus:border-nsp-success/50"
                  placeholder="Ex: Entretien requis"
                  maxLength={149} value={notificationData.title}
                  onChange={(e) => setNotificationData({...notificationData, title: e.target.value})}
                />
              </div>
              
              <div hidden={rights.inbox}>
                <label className="text-gray-300 text-[11px] font-black uppercase mb-1 block">{tr("Type de message")}</label>
                <div className="flex gap-2">
                  {['info', 'warning', 'error', 'success'].map(type => (
                    <button 
                      key={type}
                      onClick={() => setNotificationData({...notificationData, type})}
                      className={`flex-1 py-2 rounded-lg text-[11px] font-black uppercase border transition-all ${notificationData.type === type ? 'bg-white text-black border-white' : 'bg-nsp-input text-gray-300 border-white/5'}`}
                    >
                      {type}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-gray-300 text-[11px] font-black uppercase mb-1 block">Message</label>
                <textarea
                  className="w-full bg-nsp-input border border-white/10 rounded-xl p-3 text-white text-xs font-bold min-h-[100px] outline-none focus:border-nsp-success/50"
                  maxLength={800} placeholder="Écris ta réponse sans demander de code ni de mot de passe."
                  value={notificationData.message}
                  onChange={(e) => setNotificationData({...notificationData, message: e.target.value})}
                />
              </div>
            </div>

            <div className="flex gap-4">
              <button
                onClick={() => setIsNotificationModalOpen(false)}
                className="flex-1 bg-nsp-input text-white py-4 rounded-xl font-black text-[10px] uppercase"
              >
                {tr("Annuler")}
              </button>
              <button
                disabled={isSendingMails||!notificationData.title.trim()||!notificationData.message.trim()} onClick={() => handleSendAppNotification(selectedUser)}
                className="flex-1 bg-nsp-success text-white py-4 rounded-xl font-black text-[10px] uppercase shadow-lg shadow-nsp-success/20"
              >
                {tr("Envoyer la réponse")}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
