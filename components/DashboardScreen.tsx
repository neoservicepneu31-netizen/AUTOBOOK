import {MileagePanel} from './MileagePanel';
import {tr,displayLabel,currentLocale,selectLocale} from './clientLocales';
import { ConfirmCheck } from './ConfirmCheck';
import { PhotoPicker } from './PhotoPicker';
import {InvoiceReport} from './InvoiceReport';
import { prevention, kinds, validDay, dayInParis, shift } from '../services/prevention.js';
import { InvoicesListScreen } from './InvoicesListScreen';

import React, { useEffect, useState, useMemo } from 'react';
import { User, Car, Invoice, AIStatus, TechnicalSpecs, AppNotification } from '../types';
import { 
  Plus, FileText, ArrowLeft, Sparkles, Gauge, Droplet, PhoneCall, X, Camera,
  Wrench, AlertCircle, Share2, ShieldCheck, ChevronRight, Activity, Info, Eye, Download, Maximize2, Loader2, Trash2, Layers, Search, History, CheckCircle2, AlertTriangle, ListChecks, Calendar, Scale, Image as ImageIcon, BellRing, Clock, ShieldAlert, CircleAlert, Shield, SearchCode, PackageSearch, TrendingUp, TrendingDown, Wallet, Medal, Target
} from 'lucide-react';
import { PhotoError, analyzeInsurance, safeBase64ToBlobUrl, base64ToRealBlobUrl, processFile } from '../services/geminiService';
import { calculateMaintenanceStatus } from '../services/mechanicRules';
import { cloud } from '../services/cloudService';

interface DashboardScreenProps {
  resumePhoto?:string;
  user: User;
  car: Car;
  invoices: Invoice[];
  notifications: AppNotification[];
  aiStatus: AIStatus;
  onBackToGarage: () => void;
  onAddInvoice: () => void;
  onSellCar: () => void;
  onBuyCar: () => void;
  onAssistance: () => void;
  onDeleteCar: () => void;
  onUpdateSpecs: (specs: TechnicalSpecs) => void;
  onUpdateCar: (car: Car) => void;
  onDeleteInvoice: (invoiceId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', title: string, message: string) => void;
}

export const DashboardScreen: React.FC<DashboardScreenProps> = ({
  resumePhoto, user, car, invoices, notifications, onBackToGarage, onAddInvoice, onAssistance, onDeleteInvoice, onSellCar, onUpdateCar, onDeleteCar, onNotify
}) => {
  const [showLibrary, setShowLibrary] = useState(false);
  const [activeReport, setActiveReport] = useState<'health' | 'tires' | 'fluids' | 'ct' | 'insurance' | 'parts' | 'photos' | null>(resumePhoto?'photos':null);
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [viewingDoc, setViewingDoc] = useState<{title: string, url: string} | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isUpdatingPhoto, setIsUpdatingPhoto] = useState<string | null>(null);
  const [isEditingInsurance, setIsEditingInsurance] = useState(false);
  const [insuranceForm, setInsuranceForm] = useState({
    contractNumber: car.insurance?.contractNumber || '',
    assistancePhone: car.insurance?.assistancePhone || ''
  });

  const [readingInsurance,setReadingInsurance]=useState(false);
  const [insuranceNote,setInsuranceNote]=useState('');
  const importInsurance=async(file:File)=>{
    if(!file || readingInsurance)return;
    const extract=window.confirm(tr("Envoyer le justificatif à Google Gemini pour lire le numéro de contrat et le téléphone d’assistance ? Annuler permet de conserver uniquement le fichier sans analyse."));
    setReadingInsurance(true);setInsuranceNote('');
    try{
      const greenCardUrl=await processFile(file, 'registration');
      await onUpdateCar({...car,insurance:{...car.insurance,greenCardUrl}});
      setActiveReport('insurance');
      setInsuranceNote(tr("Justificatif enregistré. Vérifiez le contrat et le numéro d’assistance."));
      if(extract){
        try{
          const values=await analyzeInsurance(greenCardUrl);
          if(!values.contractNumber&&!values.assistancePhone)throw Error();
          setInsuranceForm({contractNumber:values.contractNumber||'',assistancePhone:values.assistancePhone||''});
          setIsEditingInsurance(true);
        }catch{setInsuranceNote(tr("Justificatif enregistré. Lecture impossible, vérifiez les champs manuellement."));}
      }
    }catch{onNotify('error',tr("Assurance"),tr("Enregistrement non confirmé. Vérifiez le format et la taille du fichier."));}
    finally{setReadingInsurance(false);}
  };
  const handleInsuranceUpdate = async () => {
    const updatedCar: Car = {
      ...car,
      insurance: {
        ...car.insurance,
        contractNumber: insuranceForm.contractNumber,
        assistancePhone: insuranceForm.assistancePhone
      }
    };
    try { await onUpdateCar(updatedCar); }
    catch { onNotify('error',tr("Assurance"),tr("Enregistrement non confirmé."));return; }
    setIsEditingInsurance(false);
    onNotify('success', tr("Assurance"), tr("✅ Informations d'assurance mises à jour."));
  };

  const handlePhotoUpdate = async (file: File, angle: string) => {
    if (file) {
      setIsUpdatingPhoto(angle);
      try {
        const result = await processFile(file, 'vehicle');
        
        // Création d'une copie profonde et sécurisée de l'objet photos
        const currentPhotos = { ...car.photos };
        const currentDamages = Array.isArray(currentPhotos.damages) ? [...currentPhotos.damages] : [];
        
        const updatedPhotos = {
          ...currentPhotos,
          ...(angle === 'damage' 
            ? { damages: [...currentDamages, result] } 
            : { [angle]: result }
          )
        };

        const updatedCar: Car = {
          ...car,
          photos: updatedPhotos
        };

        console.log(`[Dashboard] Mise à jour photo ${angle} réussie`);
        await onUpdateCar(updatedCar);
      } catch (err) {
        console.error("[Dashboard] Erreur mise à jour photo:", err);
        onNotify('error', tr("Erreur"), err instanceof PhotoError ? err.message : tr("Enregistrement impossible. Vérifiez la connexion et la taille du dossier."));
      } finally {
        setIsUpdatingPhoto(null);

      }
    }
  };

  const proactiveStatus = calculateMaintenanceStatus(car, invoices, notifications);
  const pressureDue=proactiveStatus.checks.find(c=>c.id==="check_tires")?.due;
  const lastMileage = proactiveStatus.currentKm;
  const firstDate=new Date(car.firstRegistrationDate);
  const today=new Date();
  const birthdayPending=today.getMonth()<firstDate.getMonth() ||
    (today.getMonth()===firstDate.getMonth() && today.getDate()<firstDate.getDate());
  const years=today.getFullYear()-firstDate.getFullYear()-Number(birthdayPending);
  
  const alertCount = proactiveStatus.pendingTasks.length + proactiveStatus.upcomingDeadlines.length;

  const isPDF = (url?: string) => {
    if (!url) return false;
    return url.includes('application/pdf') || url.substring(0, 30).includes('JVBER');
  };

  const handleDelete = async () => {
    if (!viewingInvoice) return;
    setShowDeleteConfirm(true);
  };

  const confirmDelete = () => {
    if (!viewingInvoice) return;
    const idToDelete = viewingInvoice.id;
    setViewingInvoice(null);
    setShowDeleteConfirm(false);
    onDeleteInvoice(idToDelete);
  };

  const source=viewingInvoice?.imageUrl||viewingDoc?.url||'';
  const attachment=source?safeBase64ToBlobUrl(source):'';
  if (showLibrary) return <InvoicesListScreen car={car} invoices={invoices}
    onBack={() => setShowLibrary(false)} onAdd={onAddInvoice} onDelete={onDeleteInvoice} />;

  return (
    <div lang={currentLocale()} className="ab-client flex-1 flex flex-col w-full pb-32 overflow-y-auto relative">
      <header className="ab-head sticky top-0 z-[100]">
        <button aria-label={tr("Retour au garage")} onClick={onBackToGarage} className="p-3 rounded-xl bg-nsp-input text-nsp-sub"><ArrowLeft size={20} /></button>
        <div className="flex-1 overflow-hidden">
           <h2 className="text-lg font-black text-white leading-none truncate uppercase tracking-tight">{car.name}</h2>
           <p className="text-white">{car.plate}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={onSellCar} title={tr("Céder le véhicule")} className="flex items-center gap-1 text-xs font-bold p-3 rounded-xl bg-nsp-input text-white border border-white/5 shadow-lg">
             <Share2 size={16} /> {tr("Céder")} </button>
          <button onClick={onDeleteCar} className="p-3 rounded-xl bg-red-600/10 text-red-500 border border-red-500/20 shadow-lg" title={tr("Supprimer le véhicule")}>
             <Trash2 size={20} />
          </button>
        </div>
      </header>

      <main className="p-3 space-y-4 animate-fade-in flex-1">
        
        {/* COMMAND CENTER OPTIMISÉ VISUELLEMENT */}
        <div className="ab-panel relative">
           <div className="absolute top-0 right-0 w-48 h-48 bg-nsp-primary/5 blur-[60px] rounded-full"></div>
           
           <div className="flex flex-col gap-4 relative z-10">
              {/* Header du bloc */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-nsp-primary/20 rounded-lg">
                    <Sparkles size={14} className="text-nsp-primary animate-pulse" />
                  </div>
                  <span className="text-[10px] text-gray-400 font-black uppercase tracking-[0.2em]">{tr("Suivi d’entretien")}</span>
                </div>
                <div className="bg-nsp-success/10 px-3 py-1 rounded-full border border-nsp-success/20 flex items-center gap-2">
                   <ShieldCheck size={12} className="text-nsp-success" />
                   <span className="text-[8px] text-nsp-success font-black uppercase tracking-widest">{tr("Estimation")}</span>
                </div>
              </div>

              {/* Jauge Centrale & Score */}
              <div className="flex items-center gap-3 flex-wrap">
                 <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
                    <svg className="w-full h-full transform -rotate-90">
                       <circle
                          cx="64"
                          cy="64"
                          r="54"
                          stroke="currentColor"
                          strokeWidth="10"
                          fill="transparent"
                          className="text-white/5"
                       />
                       <circle
                          cx="64"
                          cy="64"
                          r="54"
                          stroke="currentColor"
                          strokeWidth="10"
                          fill="transparent"
                          strokeDasharray={2 * Math.PI * 54}
                          strokeDashoffset={2 * Math.PI * 54 * (1 - proactiveStatus.healthScore / 100)}
                          strokeLinecap="round"
                          className={`transition-all duration-1000 ${proactiveStatus.healthScore > 80 ? 'text-nsp-success' : proactiveStatus.healthScore > 50 ? 'text-orange-500' : 'text-nsp-primary'}`}
                       />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                       <span className={`text-4xl font-black tracking-tighter leading-none ${proactiveStatus.healthScore > 80 ? 'text-nsp-success' : proactiveStatus.healthScore > 50 ? 'text-orange-500' : 'text-nsp-primary'}`}>
                          {proactiveStatus.healthScore}
                       </span>
                       <span className="text-[10px] font-black text-gray-500 uppercase tracking-widest mt-1">%</span>
                    </div>
                 </div>

                 <div className="flex-1 min-w-[105px] space-y-2">
                    <div>
                      <h4 className="text-white font-black text-base uppercase tracking-tight leading-none mb-2">{tr("Indice de suivi")}</h4>
                      <div className="flex flex-wrap gap-2">
                        <div className="bg-white/5 px-2 py-1 rounded-md flex items-center gap-2 border border-white/5">
                           <TrendingUp size={10} className="text-nsp-success" />
                           <span className="text-xs text-white font-medium">{alertCount ? alertCount + (' '+tr(alertCount===1?'rappel':'rappels')) : tr("Aucun rappel actif")}</span>
                        </div>
                        <div className="bg-white/5 px-2 py-1 rounded-md flex items-center gap-2 border border-white/5">
                           <Target size={10} className="text-nsp-primary" />
                           <span className="text-xs text-white font-medium">{displayLabel(proactiveStatus.oilStatus)}</span>
                        </div>
                      </div>
                    </div>
                    <div className="h-px bg-white/5 w-full"></div>
                    <p className="text-xs text-gray-300 leading-relaxed">
                      {tr("Historique et ancienneté ·")} {proactiveStatus.maintenanceCount} {tr(proactiveStatus.maintenanceCount===1?'facture':'factures')} {tr("d’entretien ·")} {lastMileage.toLocaleString(tr("fr-FR"))} {tr("km. État mécanique à confirmer en atelier.")} </p>
                 </div>
              </div>

              {/* Stats Grid - Cartes du bas */}
              <div className="grid grid-cols-2 gap-3">
                 {car.type==="car" && <div className="col-span-2" key={JSON.stringify([car.ownerId,car.id,lastMileage,car.fuelType,car.firstRegistrationDate])}><MarketPanel car={car} km={lastMileage} invoices={invoices}/></div>}
                 <div className="col-span-2 bg-black/20 p-3 rounded-xl border border-white/10 shadow-lg group hover:border-nsp-primary/30 transition-all">
                    <div className="flex items-center gap-2 mb-2">
                       <Calendar size={14} className="text-nsp-primary" />
                       <span className="text-xs text-gray-300 font-semibold">{tr("Âge du véhicule")}</span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl font-black text-white tracking-tighter">
                        {years>=0?years:'—'}
                      </span>
                      <span className="text-xs font-black text-nsp-primary uppercase">{years>=0?(tr(years===1?'an':'ans')):''}</span>
                    </div>
                 </div>
              </div>
           </div>
        </div>

        <div key={car.ownerId+':'+car.id}>
          <MileagePanel car={car} invoices={invoices} onSave={onUpdateCar}/>
        </div>
        {/* Grille de Navigation Quick-Access 2x4 */}
        <div className="grid grid-cols-4 gap-2">
            {[
              { id: 'health', icon: <Wrench size={18}/>, label: tr("Santé"), color: 'text-green-500 bg-green-500/10', badge: alertCount },
              { id: 'tires', icon: <Gauge size={18}/>, label: tr("Pneus"), color: 'text-blue-400 bg-blue-400/10' },
              { id: 'fluids', icon: <Droplet size={18}/>, label: tr("Fluides"), color: 'text-yellow-400 bg-yellow-400/10' },
              { id: 'ct', icon: <ShieldCheck size={18}/>, label: tr("C.T"), color: 'text-orange-400 bg-orange-400/10' },
              { id: 'insurance', icon: <Shield size={18}/>, label: tr("Assur."), color: 'text-purple-400 bg-purple-400/10' },
              { id: 'parts', icon: <PackageSearch size={18}/>, label: tr("Pièces"), color: 'text-gray-200 bg-gray-200/10' },
              { id: 'photos', icon: <ImageIcon size={18}/>, label: tr("Photos"), color: 'text-pink-400 bg-pink-400/10' },
              { id: 'invoices', icon: <FileText size={18}/>, label: tr("Factures"), color: 'text-cyan-400 bg-cyan-400/10' },
            ].map(item => (
              <button key={item.id} onClick={() => item.id === 'invoices' ? setShowLibrary(true) : setActiveReport(item.id as any)} className="bg-[#222326] border border-white/5 rounded-xl py-3 px-0 flex flex-col items-center text-center shadow-lg active:scale-95 transition-all relative">
                {item.badge ? (
                   <div className="absolute top-2 right-2 bg-red-600 text-white w-5 h-5 rounded-full flex items-center justify-center text-[8px] font-black border border-nsp-card animate-pulse z-10">
                     {item.badge}
                   </div>
                ) : null}
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-1 text-[#ff515e] bg-red-500/10`}>{item.icon}</div>
                <span className="text-[11px] font-semibold text-white">{item.label}</span>
              </button>
            ))}
        </div>

        {prevention(invoices).length>0 && <section className="bg-nsp-card p-5 rounded-3xl text-sm space-y-3">
          <h3 className="font-bold text-white">{tr("Prévention selon vos factures")}</h3>
          {prevention(invoices).map(e=><button key={e.kind} onClick={()=>setViewingInvoice(e.invoice)} className="text-left block w-full border-t border-white/10 pt-2">
            <strong className="text-white">{displayLabel(e.label)}</strong>
            {e.invoice.nextKm?.[e.kind]>0&&<span className="block text-amber-200">{currentLocale()==='en'?'Odometer target':currentLocale()==='es'?'Objetivo del contador':'Seuil au compteur'} · {e.invoice.nextKm[e.kind].toLocaleString(currentLocale())} km</span>}
            <span className="block text-gray-300">{tr("Facture du")} {e.invoice.date.split('-').reverse().join('/')} · {e.invoice.title}</span>
            {e.kmOnly ? null : e.kind==='tires' && pressureDue ?
              <span className="block text-white">{tr("Prochain contrôle de pression le")} {pressureDue.split('-').reverse().join('/')}</span> :
            <span className="block text-white">{tr("Rappel le")} {e.alert.split('-').reverse().join('/')} {tr("· Échéance le")} {e.due.split('-').reverse().join('/')}{e.estimate?(" "+tr("à confirmer")):''}</span>}
          </button>)}
        </section>}
        {/* Diagnostic Banner */}
        <div className={`relative overflow-hidden rounded-[2.5rem] border p-8 shadow-2xl ${proactiveStatus.status === 'critical' ? 'border-red-600 bg-red-900/10' : 'border-nsp-success/30 bg-green-900/10'}`}>
          <div className="flex items-start gap-4">
            <div className={`p-3 rounded-2xl bg-nsp-input ${proactiveStatus.status === 'critical' ? 'text-red-500' : 'text-nsp-primary'}`}><BellRing size={24} /></div>
            <div className="flex-1">
              <h3 className="font-black text-white text-[10px] uppercase tracking-[0.2em] mb-2">{tr("Suivi des échéances")}</h3>
              <p className="text-gray-200 text-sm font-bold leading-relaxed">{displayLabel(proactiveStatus.message)}</p>
            </div>
          </div>
        </div>

        {/* SECTION DOSSIER OFFICIEL */}
        <div className="bg-nsp-card border border-nsp-border rounded-[2.5rem] p-6 space-y-5 shadow-xl">
           <h3 className="text-white font-black text-[10px] uppercase tracking-[0.2em] flex items-center gap-2">
              <ShieldCheck size={14} className="text-green-500" /> {tr("Dossier et photos")} </h3>

           <div className="grid grid-cols-3 gap-2">
              <div className="relative aspect-square group">
                <button 
                  onClick={() => car.grayCardUrl && setViewingDoc({ title: tr("Carte Grise"), url: car.grayCardUrl })}
                  className={`w-full h-full rounded-xl border flex flex-col items-center justify-center gap-1 overflow-hidden relative transition-all ${car.grayCardUrl ? 'border-nsp-primary/30 bg-nsp-primary/5' : 'border-dashed border-white/10 bg-white/5'}`}
                >
                  {isPDF(car.grayCardUrl||undefined)?<FileText size={22}/>:car.grayCardUrl ? (
                    <img src={safeBase64ToBlobUrl(car.grayCardUrl)} className="absolute inset-0 w-full h-full object-cover opacity-40 group-hover:opacity-60 transition-opacity" referrerPolicy="no-referrer" />
                  ) : (
                    <FileText size={18} className="text-gray-600" />
                  )}
                  <span className="text-xs text-white font-medium relative z-10">{tr("C. Grise")}</span>
                </button>
                <div className="absolute bottom-1 right-1 p-1.5 bg-nsp-primary rounded-lg text-white shadow-lg cursor-pointer active:scale-90 transition-transform z-20">
                  <Camera size={12} />
                  <PhotoPicker pdf onFile={async file => {
                        try {
                          const result = await processFile(file, 'registration');
                          await onUpdateCar({ ...car, grayCardUrl: result });
                          onNotify('success', tr("Carte Grise"), tr("✅ Carte grise enregistrée."));
                        } catch (err) {
                          onNotify('error', tr("Erreur"), tr("Impossible de traiter le fichier."));
                        }
                  }} />
                </div>
              </div>

              <div className="relative aspect-square group">
                <button 
                  onClick={() => !car.insurance?.greenCardUrl ? setActiveReport('insurance') : setViewingDoc({ title: tr("Assurance"), url: car.insurance.greenCardUrl })}
                  className={`w-full h-full rounded-xl border flex flex-col items-center justify-center gap-1 overflow-hidden relative transition-all ${car.insurance?.greenCardUrl ? 'border-nsp-primary/30 bg-nsp-primary/5' : 'border-dashed border-white/10 bg-white/5'}`}
                >
                  {isPDF(car.insurance?.greenCardUrl)?<FileText size={22}/>:car.insurance?.greenCardUrl ? (
                    <img src={safeBase64ToBlobUrl(car.insurance.greenCardUrl)} className="absolute inset-0 w-full h-full object-cover opacity-40 group-hover:opacity-60 transition-opacity" referrerPolicy="no-referrer" />
                  ) : (
                    <Shield size={18} className="text-gray-600" />
                  )}
                  <span className="text-xs text-white font-medium relative z-10">{tr("Assurance")}</span>
                </button>
                <div className="absolute bottom-1 right-1 p-1.5 bg-nsp-primary rounded-lg text-white shadow-lg cursor-pointer active:scale-90 transition-transform z-20">
                  <Camera size={12} />
                  <PhotoPicker pdf disabled={readingInsurance} onFile={importInsurance} />
                </div>
              </div>

              {['front', 'back', 'left', 'right'].map(angle => (
                <button 
                  key={angle}
                  onClick={() => {
                    const label = angle === 'front' ? tr("AVANT") : angle === 'back' ? tr("ARRIÈRE") : angle === 'left' ? tr("GAUCHE") : tr("DROIT");
                    car.photos[angle as keyof typeof car.photos] ? setViewingDoc({ title: label, url: car.photos[angle as keyof typeof car.photos] as string }) : setActiveReport('photos');
                  }}
                  className={`aspect-square rounded-xl border flex flex-col items-center justify-center gap-1 overflow-hidden relative ${car.photos[angle as keyof typeof car.photos] ? 'border-nsp-primary/30' : 'border-dashed border-white/5 opacity-30'}`}
                >
                  {car.photos[angle as keyof typeof car.photos] ? <img src={safeBase64ToBlobUrl(car.photos[angle as keyof typeof car.photos] as string)} className="absolute inset-0 w-full h-full object-cover opacity-50" referrerPolicy="no-referrer" /> : <ImageIcon size={18} className="text-gray-700" />}
                  <span className="text-xs text-white font-medium relative z-10">
                    {angle === 'front' ? tr("AVANT") : angle === 'back' ? tr("ARRIÈRE") : angle === 'left' ? tr("GAUCHE") : tr("DROIT")}
                  </span>
                </button>
              ))}
           </div>
        </div>

        <button onClick={onAssistance} className="w-full bg-nsp-input border border-white/5 text-white p-6 rounded-[2rem] font-black text-xs uppercase tracking-widest flex items-center justify-center gap-4 shadow-xl active:scale-95">
          <PhoneCall size={20} className="text-nsp-primary" /> {tr("Assistance")} </button>

        <div className="space-y-6">
          <div className="flex justify-between items-center px-2">
             <h3 className="text-white font-black text-xs uppercase tracking-widest">{tr("Dossier Numérique")}</h3>
             <button onClick={onAddInvoice} className="text-[10px] text-nsp-primary font-black uppercase underline underline-offset-4">{tr("Ajouter")}</button>
          </div>
          <div className="space-y-3">
            {invoices.length === 0 ? (
                <div className="p-10 border-2 border-dashed border-nsp-border rounded-[2rem] text-center text-[10px] text-gray-600 font-black uppercase tracking-widest">{tr("Historique Vide")}</div>
            ) : (
                [...invoices].sort((a,b) => b.date.localeCompare(a.date)).slice(0, 5).map(inv => (
                    <button type="button" key={inv.id} onClick={() => setViewingInvoice(inv)} className="w-full text-left bg-nsp-card p-3 rounded-3xl border border-nsp-border flex items-center justify-between shadow-md active:scale-95 transition-all group">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-xl bg-nsp-input flex items-center justify-center text-nsp-primary border border-white/5 group-hover:bg-nsp-primary group-hover:text-white transition-colors">
                               {isPDF(inv.imageUrl) ? <FileText size={20}/> : inv.imageUrl && safeBase64ToBlobUrl(inv.imageUrl)?<img src={safeBase64ToBlobUrl(inv.imageUrl)} alt="" className="w-full h-full rounded-xl object-cover"/>:<Activity size={20}/>}
                            </div>
                            <div>
                                <h4 className="text-white font-bold text-sm uppercase truncate max-w-[150px]">{inv.title}</h4>
                                <p className="text-[9px] text-gray-500 font-bold tracking-widest">{inv.date} • {inv.km.toLocaleString(tr('fr-FR'))} KM</p>
                            </div>
                        </div>
                        <div className="text-right">
                          <p className="text-white font-black text-sm">{inv.price}€</p>
                          <ChevronRight size={14} className="text-gray-300 ml-auto mt-1" />
                        </div>
                    </button>
                ))
            )}
          </div>
        </div>
      </main>

      {/* RAPPORT TECHNIQUE ENRICHI AVEC CT & PIÈCES */}
      {activeReport && (
        <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-xl flex items-end animate-fade-in p-4">
          <div className="w-full max-w-lg mx-auto bg-nsp-card rounded-3xl border border-white/10 p-4 pb-8 animate-slide-up max-h-[90vh] overflow-y-auto shadow-2xl no-scrollbar">
            <div className="flex justify-between items-center mb-8 sticky top-0 bg-nsp-card/95 backdrop-blur-md z-10 py-2">
               <div className="flex items-center gap-4">
                 <div className="p-4 bg-nsp-input rounded-[1.5rem] text-nsp-primary shadow-inner">
                    {activeReport === 'health' && <Wrench size={28}/>}
                    {activeReport === 'tires' && <Gauge size={28}/>}
                    {activeReport === 'fluids' && <Droplet size={28}/>}
                    {activeReport === 'ct' && <ShieldCheck size={28}/>}
                    {activeReport === 'insurance' && <Shield size={28}/>}
                    {activeReport === 'parts' && <PackageSearch size={28}/>}
                    {activeReport === 'photos' && <ImageIcon size={28}/>}
                 </div>
                 <div>
                    <h2 className="text-white font-black text-xl uppercase tracking-tighter">
                        {activeReport === 'ct' ? tr("Contrôle Technique") : activeReport === 'insurance' ? tr("Assurance") : activeReport === 'parts' ? tr("Catalogue Pièces") : activeReport === 'photos' ? tr("Photos du Véhicule") : activeReport==='health'?tr("Santé"):activeReport==='tires'?tr("Pneus"):tr("Fluides")}
                    </h2>
                    <p className="text-nsp-primary text-[8px] font-black uppercase tracking-[0.2em]">{car.name}</p>
                 </div>
               </div>
               <button aria-label={tr("Fermer la rubrique")} onClick={() => setActiveReport(null)} className="p-3 bg-white/5 rounded-full text-white"><X size={24}/></button>
            </div>

            <div className="space-y-10">
                {/* SECTION PHOTOS */}
                {activeReport === 'photos' && (
                  <div className="space-y-8">
                    <div className="grid grid-cols-2 gap-4">
                      {(['front', 'back', 'left', 'right', 'engine'] as const).map(angle => (
                        <div key={angle} className="space-y-2">
                          <p className="text-xs text-gray-300 font-semibold ml-2">
                            {angle === 'front' ? tr("AVANT") : angle === 'back' ? tr("ARRIÈRE") : angle === 'left' ? tr("GAUCHE") : angle === 'right' ? tr("DROIT") : tr("MOTEUR")}
                          </p>
                          <div 
                            onClick={() => {
                              const label = angle === 'front' ? tr("AVANT") : angle === 'back' ? tr("ARRIÈRE") : angle === 'left' ? tr("GAUCHE") : angle === 'right' ? tr("DROIT") : tr("MOTEUR");
                              car.photos[angle as keyof typeof car.photos] && setViewingDoc({ title: label, url: car.photos[angle as keyof typeof car.photos] as string });
                            }}
                            className={`relative aspect-video rounded-3xl border-2 border-dashed flex flex-col items-center justify-center overflow-hidden bg-nsp-input transition-all cursor-pointer ${car.photos[angle as keyof typeof car.photos] ? 'border-nsp-primary/30' : 'border-white/5'}`}
                          >
                            {car.photos[angle as keyof typeof car.photos] ? (
                              <>
                                <img src={safeBase64ToBlobUrl(car.photos[angle as keyof typeof car.photos] as string)} className="absolute inset-0 w-full h-full object-cover" referrerPolicy="no-referrer" />
                                <div className="absolute inset-0 bg-black/20 flex items-center justify-center opacity-0 hover:opacity-100 transition-opacity">
                                  <div className="p-3 bg-white/20 backdrop-blur-md rounded-full text-white"><Maximize2 size={20}/></div>
                                </div>
                              </>
                            ) : (
                              <div className="text-center p-4">
                                <Camera size={24} className="text-gray-700 mx-auto mb-2" />
                                <p className="text-[8px] text-gray-600 font-black uppercase">{tr("Aucune photo")}</p>
                              </div>
                            )}
                            
                            {resumePhoto===angle && <span className="absolute top-2 left-2 bg-black/80 p-2 text-xs text-white">{tr("Réessayer via Fichiers")}</span>}
                            {isUpdatingPhoto === angle ? (
                              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-20">
                                <Loader2 className="animate-spin text-nsp-primary" size={24} />
                              </div>
                            ) : (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute bottom-3 right-3 p-2 bg-nsp-primary rounded-xl text-white shadow-lg cursor-pointer active:scale-90 transition-transform z-10"
                              >
                                <Plus size={16} />
                                <PhotoPicker vehicle={{uid:user.id,car:car.id,angle}} disabled={!!isUpdatingPhoto} onFile={file => handlePhotoUpdate(file, angle)} />
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    
                    <div className="bg-nsp-input/30 p-6 rounded-[2rem] border border-white/5 flex items-center justify-between gap-4">
                       <p className="text-gray-400 text-[10px] leading-relaxed italic flex-1">
                         {tr("Prenez des photos nettes et bien éclairées. Elles complètent le dossier de votre véhicule.")} </p>
                       <div className="relative p-4 bg-nsp-input border border-white/10 rounded-2xl text-white cursor-pointer active:scale-95 transition-all">
                          <Camera size={20} />
                          <PhotoPicker vehicle={{uid:user.id,car:car.id,angle:'damage'}} disabled={!!isUpdatingPhoto} onFile={file => handlePhotoUpdate(file, 'damage')} />
                       </div>
                    </div>

                    {car.photos.damages.length > 0 && (
                      <div className="space-y-4">
                        <h4 className="text-[10px] text-gray-500 font-black uppercase tracking-widest ml-2">{tr("Dommages & Défauts")}</h4>
                        <div className="grid grid-cols-3 gap-2">
                          {car.photos.damages.map((dmg, idx) => (
                            <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-white/10">
                              <img src={safeBase64ToBlobUrl(dmg)} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                              <button onClick={() => setViewingDoc({ title: `${tr("DOMMAGE")} ${idx + 1}`, url: dmg })} className="absolute inset-0 bg-black/20 flex items-center justify-center sm:opacity-0 sm:hover:opacity-100 transition-opacity">
                                <Maximize2 size={16} className="text-white" />
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

               {/* SECTION SANTE DETAILLEE */}
               {activeReport === 'health' && (
                 <div className="space-y-6">
                    <div className="flex items-center justify-between px-2">
                       <div className="flex items-center gap-2">
                         <AlertCircle size={16} className="text-nsp-primary" />
                         <h4 className="text-[10px] text-gray-500 font-black uppercase tracking-widest">{tr("Contrôles et rappels")}</h4>
                       </div>
                       {(proactiveStatus.pendingTasks.length > 0 || proactiveStatus.upcomingDeadlines.length > 0) && (
                         <button 
                           onClick={() => {
                             cloud.markAllCarNotificationsAsRead(car.id, user.id);
                             onNotify('success', tr("Diagnostic"), tr("✅ Toutes les alertes ont été marquées comme lues."));
                           }}
                           className="text-nsp-primary font-black text-[8px] uppercase tracking-widest bg-nsp-primary/10 px-3 py-1.5 rounded-lg active:scale-95 transition-all"
                         >
                           {tr("Tout marquer comme lu")} </button>
                       )}
                    </div>
                    {proactiveStatus.pendingTasks.length === 0 && proactiveStatus.upcomingDeadlines.length === 0 ? (
                      <div className="p-6 bg-nsp-success/10 border border-nsp-success/20 rounded-2xl flex items-center gap-4">
                        <CheckCircle2 className="text-nsp-success" size={24} />
                        <p className="text-white font-bold text-xs">{displayLabel(proactiveStatus.message)}</p>
                      </div>
                    ) : (
                      <div className="space-y-4">
                        {proactiveStatus.pendingTasks.map(task => (
                           <div 
                            key={task.id} 
                            onClick={() => {
                              if (task.notificationId) {
                                const notif = notifications.find(n => n.id === task.notificationId);
                                if (notif) {
                                  // Marquer comme lu au clic
                                  cloud.markNotificationAsRead(task.notificationId);
                                  // Afficher le message complet
                                  onNotify('info', notif.title, notif.message);
                                }
                              }
                            }}
                            className={`p-5 rounded-2xl border flex items-start gap-4 cursor-pointer active:scale-95 transition-all ${task.severity === 'high' ? 'bg-red-900/10 border-red-500/20 hover:bg-red-900/20' : 'bg-nsp-input border-white/5 hover:bg-white/5'}`}
                           >
                              <div className={`p-2 rounded-xl ${task.severity === 'high' ? 'bg-red-500 text-white' : 'bg-nsp-primary text-white'}`}>
                                 <AlertTriangle size={16} />
                              </div>
                              <div className="flex-1">
                                 <div className="flex justify-between items-start">
                                   <p className="text-white font-black text-xs uppercase">{displayLabel(task.label)}</p>
                                 </div>
                                 <p className="text-[10px] text-gray-500 font-medium mt-1">{task.basis}</p>
                                 {(task.id.startsWith('check_') || task.notificationId) && <div className="mt-3">
                                   <ConfirmCheck userId={user.id} carId={car.id} title={task.label} notificationId={task.notificationId}/>
                                 </div>}
                              </div>
                           </div>
                        ))}
                        {proactiveStatus.upcomingDeadlines.map(deadline => (
                           <div 
                            key={deadline.id} 
                            onClick={() => {
                              if (deadline.notificationId) {
                                const notif = notifications.find(n => n.id === deadline.notificationId);
                                if (notif) {
                                  cloud.markNotificationAsRead(deadline.notificationId);
                                  onNotify('info', notif.title, notif.message);
                                }
                              }
                            }}
                            className="p-5 rounded-2xl border border-white/5 bg-nsp-input flex items-start gap-4 cursor-pointer hover:bg-white/5 active:scale-95 transition-all"
                           >
                              <div className="p-2 rounded-xl bg-nsp-primary text-white">
                                 <Clock size={16} />
                              </div>
                              <div className="flex-1">
                                 <div className="flex justify-between items-start">
                                   <p className="text-white font-black text-xs uppercase">{displayLabel(deadline.label)}</p>
                                   {deadline.notificationId && (
                                     <button 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        cloud.deleteNotification(deadline.notificationId!);
                                        onNotify('info', tr("Échéance"), tr("🗑️ Alerte supprimée."));
                                      }}
                                      className="p-1.5 bg-red-500/20 text-red-500 rounded-lg hover:bg-red-500 hover:text-white transition-all"
                                      title={tr("Supprimer l'alerte")}
                                     >
                                       <Trash2 size={12} />
                                     </button>
                                   )}
                                 </div>
                                 <p className="text-[10px] text-gray-500 font-medium mt-1">{tr("Échéance :")} {deadline.date}</p>
                              </div>
                           </div>
                        ))}
                      </div>
                    )}
                 </div>
               )}

               {/* SECTION CONTROLE TECHNIQUE */}
               {activeReport === 'ct' && (
                 <div className="space-y-6">
                    <div className="bg-nsp-input/50 p-6 rounded-[2rem] border border-white/5">
                       <p className="text-[9px] text-gray-500 font-black uppercase mb-1">{tr("Dernière visite")}</p>
                       <p className="text-white font-black text-xl">{proactiveStatus.lastCTInvoice?.date.split('-').reverse().join('/') || tr("Non trouvée")}</p>
                       <div className="mt-4 p-4 bg-nsp-primary/10 rounded-xl border border-nsp-primary/20">
                          <p className="text-nsp-primary font-black text-[9px] uppercase mb-1">{proactiveStatus.lastCTInvoice?.nextDates?.inspection?tr("Échéance du rapport"):tr("Échéance estimée · vérifier le rapport")}</p>
                          <p className="text-white font-black text-lg">{proactiveStatus.nextDeadline}</p>
                       </div>
                    </div>
                    {proactiveStatus.lastCTInvoice && <p className="text-sm text-white">{tr("Résultat ·")} {proactiveStatus.lastCTInvoice.inspectionResult==='favorable'?tr("Favorable"):proactiveStatus.lastCTInvoice.inspectionResult==='unfavorable'?tr("Défavorable · vérifier la contre-visite"):tr("À vérifier")}</p>}
                    {proactiveStatus.lastCTInvoice && (
                      <button 
                        onClick={() => setViewingInvoice(proactiveStatus.lastCTInvoice!)}
                        className="w-full bg-nsp-primary text-white py-5 rounded-2xl font-black text-xs uppercase flex items-center justify-center gap-3 shadow-xl"
                      >
                        <FileText size={18} /> {tr("Voir le dernier rapport")} </button>
                    )}
                 </div>
               )}

                {/* SECTION ASSURANCE */}
                {activeReport === 'insurance' && (
                  <div className="space-y-6">
                     <p role="status" className="text-sm text-gray-200">{readingInsurance?tr("Traitement du justificatif…"):insuranceNote}</p>
                     <div className="bg-nsp-input/50 p-6 rounded-[2rem] border border-white/5 space-y-4">
                        <div className="flex justify-between items-start">
                           <div>
                              <p className="text-[9px] text-gray-500 font-black uppercase mb-1">{tr("Contrat N°")}</p>
                              <p className="text-white font-black text-lg">{car.insurance?.contractNumber || tr("Non renseigné")}</p>
                           </div>
                           <button aria-label={tr("Modifier le contrat")} onClick={() => {setInsuranceForm({contractNumber:car.insurance?.contractNumber||'',assistancePhone:car.insurance?.assistancePhone||''});setIsEditingInsurance(true)}} className="p-2 bg-white/5 rounded-xl text-nsp-primary">
                              <Wrench size={16} />
                           </button>
                        </div>
                        <div>
                           <p className="text-[9px] text-gray-500 font-black uppercase mb-1">{tr("Assistance")}</p>
                           <p className="text-white font-black text-lg">{car.insurance?.assistancePhone || tr("Non renseignée")}</p>
                        </div>
                     </div>
                     
                     <div className="grid grid-cols-2 gap-3">
                        <div className="relative bg-nsp-input border border-white/10 p-5 rounded-2xl flex flex-col items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all">
                           <Camera size={20} className="text-nsp-primary" />
                           <span className="text-[8px] text-white font-black uppercase">{tr("Ajouter le justificatif")}</span>
                           <PhotoPicker pdf disabled={readingInsurance} onFile={importInsurance} />
                        </div>
                        
                        {car.insurance?.greenCardUrl && (
                          <button 
                            onClick={() => setViewingDoc({title: tr("Assurance"), url: car.insurance!.greenCardUrl!})}
                            className="bg-nsp-success/10 border border-nsp-success/20 p-5 rounded-2xl flex flex-col items-center justify-center gap-2 active:scale-95 transition-all"
                          >
                            <Shield size={20} className="text-nsp-success" />
                            <span className="text-[8px] text-nsp-success font-black uppercase">{tr("Voir le justificatif")}</span>
                          </button>
                        )}
                     </div>
                  </div>
                )}

               {activeReport==='tires' && <p className="text-sm text-gray-200">
                 {proactiveStatus.tireHealth?.lastChangeDate?proactiveStatus.tireHealth.mileageSinceChange.toLocaleString(tr("fr-FR"))+(" "+tr("km depuis le dernier montage enregistré")):tr("Montage non documenté")}
               </p>}
               {activeReport==='fluids' && <p className="text-sm text-gray-200">{displayLabel(proactiveStatus.oilStatus)}</p>}
               {activeReport==='health' && <p className="text-sm text-gray-200">{tr("Indice de suivi")} {proactiveStatus.healthScore} {tr("%. Calcul à partir des opérations, du kilométrage et des échéances enregistrés. L’état mécanique reste à confirmer en atelier.")}</p>}
               {(activeReport==='parts'||activeReport==='tires'||activeReport==='fluids'||activeReport==='health') &&
                 <InvoiceReport section={activeReport} carId={car.id} invoices={invoices} open={setViewingInvoice}/>}
            </div>

            <button onClick={() => setActiveReport(null)} className="w-full bg-nsp-primary text-white py-6 rounded-[2rem] font-black text-xs uppercase tracking-widest mt-12">{tr("Fermer")}</button>
          </div>
        </div>
      )}

      {/* VISIONNEUSE DE DOCUMENTS */}
      {(viewingInvoice || viewingDoc) && (
        <div className="fixed inset-0 z-[2000] bg-black flex flex-col pt-safe-top animate-fade-in">
          <header className="p-6 flex justify-between items-center bg-black/50 border-b border-white/10">
             <button aria-label={tr("Fermer le document")} onClick={() => {setViewingInvoice(null); setViewingDoc(null);}} className="p-3 bg-nsp-input rounded-xl text-white"><X size={24}/></button>
             <div className="text-center">
                <h3 className="text-white font-black text-xs uppercase tracking-[0.2em]">{viewingInvoice?.title || viewingDoc?.title}</h3>
                <p className="text-[9px] text-nsp-primary font-black uppercase mt-1">{tr("Coffre-fort Numérique")}</p>
             </div>
             {attachment && <a aria-label={tr("Ouvrir en plein écran")} href={attachment} target="_blank" rel="noopener noreferrer" className="p-3 bg-nsp-input rounded-xl text-white"><Maximize2 size={24}/></a>}
          </header>
          
          <div className="flex-1 min-h-0 flex items-center justify-center p-4">
              {!attachment ? <div className="text-white space-y-3">
                <p>{source?tr("Aperçu indisponible."):tr("Aucune photo ni PDF joint à cette fiche.")}</p>
                {viewingInvoice && <><p>{viewingInvoice.date} · {viewingInvoice.km} km · {viewingInvoice.price} €</p><p>{viewingInvoice.work}</p></>}
              </div> : isPDF(source) ? (
                <div className="w-full h-full flex flex-col gap-6 items-center justify-center">
                  <div className="flex-1 w-full bg-white/5 rounded-2xl border border-white/10 overflow-hidden relative flex flex-col items-center justify-center text-center p-8">
                    <FileText size={64} className="text-nsp-primary mb-4 opacity-50" />
                    <h4 className="text-white font-black text-lg uppercase mb-2">{tr("Document PDF")}</h4>
                    <p className="text-gray-500 text-sm mb-8">{tr("Le document est prêt à être visualisé ou téléchargé.")}</p>
                    
                    <iframe 
                      src={base64ToRealBlobUrl((viewingInvoice?.imageUrl || viewingDoc?.url || ''), 'application/pdf')} 
                      className="absolute inset-0 w-full h-full border-none" 
                      referrerPolicy="no-referrer" 
                      title={tr("PDF Viewer")}
                    />
                  </div>
                  
                  <div className="flex flex-col gap-3 w-full max-w-xs">
                    <a 
                      href={base64ToRealBlobUrl((viewingInvoice?.imageUrl || viewingDoc?.url || ''), 'application/pdf')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-5 bg-nsp-primary text-white rounded-[2rem] font-black text-xs uppercase tracking-widest flex items-center justify-center gap-3 shadow-2xl active:scale-95 transition-all"
                    >
                      <Maximize2 size={18} /> {tr("Ouvrir / Télécharger")} </a>
                    <p className="text-[10px] text-gray-600 text-center font-bold uppercase tracking-widest">
                      {tr("Nécessaire si l'aperçu ne s'affiche pas")} </p>
                  </div>
                </div>
              ) : (
                <img src={attachment} className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl" alt={viewingInvoice?.title||viewingDoc?.title} referrerPolicy="no-referrer" />
              )}
          </div>
        </div>
      )}

      {showDeleteConfirm && (
        <div className="fixed inset-0 z-[3000] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
          <div className="bg-nsp-card w-full max-w-sm rounded-[2.5rem] border border-white/10 p-8 shadow-2xl">
            <div className="flex justify-center mb-6">
              <div className="p-3 rounded-2xl bg-red-500/10 text-red-500">
                <Trash2 size={32} />
              </div>
            </div>
            <h3 className="text-xl font-black text-white uppercase tracking-tight mb-2 text-center">{tr("Supprimer le document ?")}</h3>
            <p className="text-gray-400 text-sm font-medium leading-relaxed mb-8 text-center">
              {tr("Voulez-vous vraiment supprimer ce document ? Cette action est irréversible.")} </p>
            <div className="flex flex-col gap-3">
              <button onClick={confirmDelete} className="w-full py-4 bg-red-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg">{tr("Supprimer")}</button>
              <button onClick={() => setShowDeleteConfirm(false)} className="w-full py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest text-gray-500 hover:text-white">{tr("Annuler")}</button>
            </div>
          </div>
        </div>
      )}

      {isEditingInsurance && (
        <div className="fixed inset-0 z-[3000] flex items-center justify-center p-6 bg-black/90 backdrop-blur-xl animate-fade-in">
          <div className="bg-nsp-card border border-nsp-border w-full max-w-md rounded-[2.5rem] p-8 shadow-2xl">
            <div className="flex justify-between items-center mb-8">
              <h3 className="text-white font-black text-xs uppercase tracking-widest">{tr("Vérifier puis enregistrer")}</h3>
              <button onClick={() => setIsEditingInsurance(false)} className="p-2 bg-white/5 rounded-xl text-white"><X size={20}/></button>
            </div>
            
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[8px] text-gray-500 font-black uppercase tracking-widest ml-2">{tr("Numéro de Contrat")}</label>
                <input 
                  type="text"
                  value={insuranceForm.contractNumber}
                  onChange={e => setInsuranceForm({...insuranceForm, contractNumber: e.target.value})}
                  className="w-full bg-nsp-input border border-white/5 p-5 rounded-2xl text-white font-bold text-sm focus:border-nsp-primary outline-none transition-all"
                  placeholder={tr("Ex: 123456789")}
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-[8px] text-gray-500 font-black uppercase tracking-widest ml-2">{tr("Téléphone Assistance")}</label>
                <input 
                  type="tel"
                  value={insuranceForm.assistancePhone}
                  onChange={e => setInsuranceForm({...insuranceForm, assistancePhone: e.target.value})}
                  className="w-full bg-nsp-input border border-white/5 p-5 rounded-2xl text-white font-bold text-sm focus:border-nsp-primary outline-none transition-all"
                  placeholder={tr("Ex: 0800...")}
                />
              </div>
              
              <button 
                onClick={handleInsuranceUpdate}
                className="w-full bg-nsp-primary text-white py-5 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl active:scale-95 transition-all mt-4"
              >
                {tr("Enregistrer les modifications")} </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// No persistence. A different vehicle or mileage resets the comparison.
function MarketPanel({car,km,invoices}:{car:Car,km:number,invoices:Invoice[]}){
  const lang=currentLocale();
  const t=(fr:string,en:string,es:string)=>lang==='en'?en:lang==='es'?es:fr;
  const [model,setModel]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [report,setReport]=useState<{text:string,suggestions:string,links:{url:string,title:string}[]}|null>(null);
  const year=Number(car.firstRegistrationDate?.slice(0,4));
  const rounded=km>0?Math.max(1000,Math.round(km/1000)*1000):0;
  const end=dayInParis(),start=shift(end,-24);


  const ops=new Set(invoices.filter(i=>i.carId===car.id&&i.type==='maintenance'&&validDay(i.date)&&i.date>=start&&i.date<=end).flatMap(i=>kinds(i)));
  const history=Object.entries({oilChange:'vidange',belt:'distribution',tires:'pneus',inspection:'contrôle technique',brakes:'liquide de frein'}).filter(([k])=>ops.has(k)).map(([,v])=>v);
  const ready=validDay(car.firstRegistrationDate)&&car.firstRegistrationDate<=end&&rounded>0&&!!car.fuelType;
  async function search(){
    if(busy||!ready)return;
    setBusy(true);setError('');setReport(null);
    try{
      const token=await cloud.getAuth()?.currentUser?.getIdToken();
      if(!token) throw Error();
      const response=await fetch('/api/analysis',{method:'POST',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(55000),
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
        body:JSON.stringify({action:'market',model:model.trim(),year,km:rounded,fuel:car.fuelType,history,lang})});
      if(response.status===400){setError(t('Vérifie la marque, le modèle et les données du véhicule.','Check make, model and vehicle data.','Revisa marca, modelo y datos.'));return;}
      if(!response.ok)throw Error();
      const result=await response.json();
      if(result.available)setReport(result);
      else setError(t('Pas assez de sources pour établir une fourchette fiable.','Insufficient sources for a price range.','Faltan fuentes para estimar el precio.'));
    }catch{setError(t('Recherche indisponible. Réessaie plus tard.','Search unavailable. Try later.','Búsqueda no disponible. Inténtalo más tarde.'));}
    finally{setBusy(false);}
  }
  return <details className="col-span-2 rounded-xl border border-white/10 bg-black/20 text-sm text-gray-200">
    <summary className="cursor-pointer p-4 font-bold text-white"><Wallet size={16} className="inline mr-2 text-nsp-primary"/>{t('Prix de revente · France','Resale prices · France','Precios de venta · Francia')}</summary>
    <div className="px-4 pb-4 space-y-3">
      <p>{t('Prix affichés dans les annonces, hors négociation.','Asking prices before negotiation.','Precios anunciados antes de negociar.')}</p>
      {!ready?<p>{t('Complète la date, le carburant et le kilométrage.','Complete the date, fuel and mileage.','Completa fecha, combustible y kilometraje.')}</p>:<>
      <label className="block font-bold">{t('Marque, modèle et motorisation','Make, model and engine','Marca, modelo y motor')}
        <input disabled={busy} value={model} autoComplete="off" maxLength={65} onChange={e=>{setModel(e.target.value);setError('');setReport(null)}} placeholder="Renault Clio III 1.5 dCi 90" className="block w-full mt-2 bg-black/40 p-3 rounded-xl text-base text-white border border-white/20"/>
      </label>
      <p className="text-xs">{t('Sans plaque, nom personnel ou VIN. Envoi à Google Gemini avec recherche Web','No plate, personal name or VIN. Sent to Google Gemini with web search','Sin matrícula, nombre personal ni VIN. Envío a Google Gemini con búsqueda web')} · {year} · {rounded.toLocaleString(lang)} km · {car.fuelType} · {t('Entretien sur 24 mois','Service in 24 months','Mantenimiento en 24 meses')} · {history.join(', ')||'—'}</p>
      <button type="button" className="w-full rounded-xl bg-nsp-primary p-3 font-bold text-white disabled:opacity-50" onClick={search} disabled={busy||!model.trim().includes(' ')}>{busy?t('Recherche…','Searching…','Buscando…'):t('Comparer les annonces','Compare listings','Comparar anuncios')}</button>
      </>}
      <div role="status">{error}</div>
      {report&&<div className="space-y-3 break-words">
        <p className="whitespace-pre-wrap">{report.text}</p>
        {report.links.map(({url,title},i)=><a key={url} className="block underline py-1" target="_blank" rel="noopener noreferrer" href={url}>{i+1} · {title}</a>)}
        <iframe title="Google Search" sandbox="allow-popups allow-popups-to-escape-sandbox" referrerPolicy="no-referrer" className="w-full h-36 bg-white rounded-xl" srcDoc={report.suggestions}/>
      </div>}
    </div>
  </details>;
}
