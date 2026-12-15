import { prevention } from '../services/prevention.js';
import { InvoicesListScreen } from './InvoicesListScreen';

import React, { useEffect, useState, useMemo } from 'react';
import { User, Car, Invoice, AIStatus, ManufacturerSpecs, TechnicalSpecs, AppNotification } from '../types';
import { 
  Plus, FileText, ArrowLeft, Sparkles, Gauge, Droplet, PhoneCall, X, Camera,
  Wrench, AlertCircle, Share2, ShieldCheck, ChevronRight, Activity, Info, Eye, Download, Maximize2, Loader2, Trash2, Layers, Search, History, CheckCircle2, AlertTriangle, ListChecks, Calendar, Scale, Image as ImageIcon, BellRing, Clock, ShieldAlert, CircleAlert, Shield, SearchCode, PackageSearch, TrendingUp, TrendingDown, Wallet, Medal, Target
} from 'lucide-react';
import { getPersonalizedMaintenance, safeBase64ToBlobUrl, base64ToRealBlobUrl, processFile } from '../services/geminiService';
import { calculateMaintenanceStatus } from '../services/mechanicRules';
import { cloud } from '../services/cloudService';

interface DashboardScreenProps {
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
  user, car, invoices, notifications, onBackToGarage, onAddInvoice, onAssistance, onDeleteInvoice, onSellCar, onUpdateCar, onDeleteCar, onNotify
}) => {
  const [showLibrary, setShowLibrary] = useState(false);
  const [specs, setSpecs] = useState<ManufacturerSpecs | null>(null);
  const [isLoadingSpecs, setIsLoadingSpecs] = useState(false);
  const [activeReport, setActiveReport] = useState<'health' | 'tires' | 'fluids' | 'ct' | 'insurance' | 'parts' | 'photos' | null>(null);
  const [viewingInvoice, setViewingInvoice] = useState<Invoice | null>(null);
  const [viewingDoc, setViewingDoc] = useState<{title: string, url: string} | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isUpdatingPhoto, setIsUpdatingPhoto] = useState<string | null>(null);
  const [isEditingInsurance, setIsEditingInsurance] = useState(false);
  const [insuranceForm, setInsuranceForm] = useState({
    contractNumber: car.insurance?.contractNumber || '',
    assistancePhone: car.insurance?.assistancePhone || ''
  });

  const handleInsuranceUpdate = async () => {
    const updatedCar: Car = {
      ...car,
      insurance: {
        ...car.insurance,
        contractNumber: insuranceForm.contractNumber,
        assistancePhone: insuranceForm.assistancePhone
      }
    };
    onUpdateCar(updatedCar);
    setIsEditingInsurance(false);
    onNotify('success', 'Assurance', '✅ Informations d\'assurance mises à jour.');
  };

  const handlePhotoUpdate = async (e: React.ChangeEvent<HTMLInputElement>, angle: string) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0];
      setIsUpdatingPhoto(angle);
      try {
        const result = await processFile(file);
        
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
        onUpdateCar(updatedCar);
      } catch (err) {
        console.error("[Dashboard] Erreur mise à jour photo:", err);
        onNotify('error', 'Erreur', "Erreur lors de la mise à jour de la photo.");
      } finally {
        setIsUpdatingPhoto(null);
        // Reset l'input pour permettre de reprendre la même photo si besoin
        e.target.value = '';
      }
    }
  };

  const proactiveStatus = calculateMaintenanceStatus(car, invoices, notifications);
  const lastMileage = invoices.length > 0 ? Math.max(...invoices.map(i => i.km)) : car.initialKm;
  
  const alertCount = proactiveStatus.pendingTasks.length + proactiveStatus.upcomingDeadlines.length;

  useEffect(() => {
    const loadSpecs = async () => {
      setIsLoadingSpecs(true);
      try {
        const data = await getPersonalizedMaintenance(car, lastMileage);
        setSpecs(data);
      } finally {
        setIsLoadingSpecs(false);
      }
    };
    loadSpecs();
  }, [car.id, lastMileage]);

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

  if (showLibrary) return <InvoicesListScreen car={car} invoices={invoices}
    onBack={() => setShowLibrary(false)} onAdd={onAddInvoice} onDelete={onDeleteInvoice} />;

  return (
    <div className="flex-1 flex flex-col bg-nsp-bg w-full pb-32 overflow-y-auto relative">
      <header className="bg-nsp-card/90 backdrop-blur-md sticky top-0 z-[100] border-b border-nsp-border px-5 py-5 pt-safe-top flex items-center gap-4">
        <button onClick={onBackToGarage} className="p-3 rounded-xl bg-nsp-input text-nsp-sub"><ArrowLeft size={20} /></button>
        <div className="flex-1 overflow-hidden">
           <h2 className="text-lg font-black text-white leading-none truncate uppercase tracking-tight">{car.name}</h2>
           <p className="text-[10px] text-nsp-primary font-black mt-1 tracking-widest">{car.plate}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={onSellCar} className="p-3 rounded-xl bg-nsp-input text-white border border-white/5 shadow-lg">
             <Share2 size={20} />
          </button>
          <button onClick={onDeleteCar} className="p-3 rounded-xl bg-red-600/10 text-red-500 border border-red-500/20 shadow-lg" title="Supprimer le véhicule">
             <Trash2 size={20} />
          </button>
        </div>
      </header>

      <main className="p-6 space-y-8 animate-fade-in flex-1">
        
        {/* COMMAND CENTER OPTIMISÉ VISUELLEMENT */}
        <div className="bg-nsp-card border border-nsp-border rounded-[3.5rem] p-6 shadow-2xl relative overflow-hidden">
           <div className="absolute top-0 right-0 w-48 h-48 bg-nsp-primary/5 blur-[60px] rounded-full"></div>
           
           <div className="flex flex-col gap-8 relative z-10">
              {/* Header du bloc */}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="p-2 bg-nsp-primary/20 rounded-lg">
                    <Sparkles size={14} className="text-nsp-primary animate-pulse" />
                  </div>
                  <span className="text-[10px] text-gray-400 font-black uppercase tracking-[0.2em]">Diagnostic IA Pro</span>
                </div>
                <div className="bg-nsp-success/10 px-3 py-1 rounded-full border border-nsp-success/20 flex items-center gap-2">
                   <ShieldCheck size={12} className="text-nsp-success" />
                   <span className="text-[8px] text-nsp-success font-black uppercase tracking-widest">Certifié Cloud</span>
                </div>
              </div>

              {/* Jauge Centrale & Score */}
              <div className="flex items-center gap-8">
                 <div className="relative w-32 h-32 flex items-center justify-center">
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

                 <div className="flex-1 space-y-4">
                    <div>
                      <h4 className="text-white font-black text-base uppercase tracking-tight leading-none mb-2">Etat du Véhicule</h4>
                      <div className="flex flex-wrap gap-2">
                        <div className="bg-white/5 px-2 py-1 rounded-md flex items-center gap-2 border border-white/5">
                           <TrendingUp size={10} className="text-nsp-success" />
                           <span className="text-[7px] text-white font-black uppercase">Moteur Opti</span>
                        </div>
                        <div className="bg-white/5 px-2 py-1 rounded-md flex items-center gap-2 border border-white/5">
                           <Target size={10} className="text-nsp-primary" />
                           <span className="text-[7px] text-white font-black uppercase">Révision OK</span>
                        </div>
                      </div>
                    </div>
                    <div className="h-px bg-white/5 w-full"></div>
                    <p className="text-[9px] text-gray-500 font-bold uppercase tracking-widest leading-relaxed">
                      Basé sur {invoices.length} factures et {car.initialKm.toLocaleString()} km initiaux.
                    </p>
                 </div>
              </div>

              {/* Stats Grid - Cartes du bas */}
              <div className="grid grid-cols-2 gap-3">
                 <div className="bg-nsp-input/40 backdrop-blur-md p-5 rounded-[2rem] border border-white/10 shadow-lg group hover:border-nsp-primary/30 transition-all">
                    <div className="flex items-center gap-2 mb-2">
                       <Wallet size={14} className="text-nsp-primary" />
                       <span className="text-[9px] text-gray-500 font-black uppercase tracking-widest">Valeur Argus</span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl font-black text-white tracking-tighter">{proactiveStatus.estimatedValue.toLocaleString()}</span>
                      <span className="text-xs font-black text-nsp-primary">€</span>
                    </div>
                 </div>

                 <div className="bg-nsp-input/40 backdrop-blur-md p-5 rounded-[2rem] border border-white/10 shadow-lg group hover:border-nsp-primary/30 transition-all">
                    <div className="flex items-center gap-2 mb-2">
                       <Calendar size={14} className="text-nsp-primary" />
                       <span className="text-[9px] text-gray-500 font-black uppercase tracking-widest">Age du Parc</span>
                    </div>
                    <div className="flex items-baseline gap-1">
                      <span className="text-2xl font-black text-white tracking-tighter">
                        {Math.floor((new Date().getTime() - new Date(car.firstRegistrationDate).getTime()) / (1000 * 60 * 60 * 24 * 365))}
                      </span>
                      <span className="text-xs font-black text-nsp-primary uppercase">Ans</span>
                    </div>
                 </div>
              </div>
           </div>
        </div>

        {/* Grille de Navigation Quick-Access 2x4 */}
        <div className="grid grid-cols-4 gap-2">
            {[
              { id: 'health', icon: <Wrench size={18}/>, label: 'Santé', color: 'text-green-500 bg-green-500/10', badge: alertCount },
              { id: 'tires', icon: <Gauge size={18}/>, label: 'Pneus', color: 'text-blue-400 bg-blue-400/10' },
              { id: 'fluids', icon: <Droplet size={18}/>, label: 'Fluides', color: 'text-yellow-400 bg-yellow-400/10' },
              { id: 'ct', icon: <ShieldCheck size={18}/>, label: 'C.T', color: 'text-orange-400 bg-orange-400/10' },
              { id: 'insurance', icon: <Shield size={18}/>, label: 'Assur.', color: 'text-purple-400 bg-purple-400/10' },
              { id: 'parts', icon: <PackageSearch size={18}/>, label: 'Pièces', color: 'text-gray-200 bg-gray-200/10' },
              { id: 'photos', icon: <ImageIcon size={18}/>, label: 'Photos', color: 'text-pink-400 bg-pink-400/10' },
              { id: 'invoices', icon: <FileText size={18}/>, label: 'Docs', color: 'text-cyan-400 bg-cyan-400/10' },
            ].map(item => (
              <button key={item.id} onClick={() => item.id === 'invoices' ? setShowLibrary(true) : setActiveReport(item.id as any)} className="bg-nsp-card border border-nsp-border rounded-xl p-3 flex flex-col items-center text-center shadow-lg active:scale-95 transition-all relative">
                {item.badge ? (
                   <div className="absolute top-2 right-2 bg-red-600 text-white w-5 h-5 rounded-full flex items-center justify-center text-[8px] font-black border border-nsp-card animate-pulse z-10">
                     {item.badge}
                   </div>
                ) : null}
                <div className={`w-10 h-10 rounded-xl flex items-center justify-center mb-2 ${item.color}`}>{item.icon}</div>
                <span className="text-[8px] text-gray-400 font-black uppercase tracking-widest">{item.label}</span>
              </button>
            ))}
        </div>

        {prevention(invoices).length>0 && <section className="bg-nsp-card p-5 rounded-3xl text-sm space-y-3">
          <h3 className="font-bold text-white">Prévention selon vos factures</h3>
          {prevention(invoices).map(e=><button key={e.kind} onClick={()=>setViewingInvoice(e.invoice)} className="text-left block w-full border-t border-white/10 pt-2">
            <strong className="text-white">{e.label}</strong>
            <span className="block text-gray-300">Facture du {e.invoice.date.split('-').reverse().join('/')} · {e.invoice.title}</span>
            <span className="block text-white">Rappel le {e.alert.split('-').reverse().join('/')} · Échéance le {e.due.split('-').reverse().join('/')}{e.estimate?' à confirmer':''}</span>
          </button>)}
        </section>}
        {/* Diagnostic Banner */}
        <div className={`relative overflow-hidden rounded-[2.5rem] border p-8 shadow-2xl ${proactiveStatus.status === 'critical' ? 'border-red-600 bg-red-900/10' : 'border-nsp-success/30 bg-green-900/10'}`}>
          <div className="flex items-start gap-4">
            <div className={`p-3 rounded-2xl bg-nsp-input ${proactiveStatus.status === 'critical' ? 'text-red-500' : 'text-nsp-primary'}`}><BellRing size={24} /></div>
            <div className="flex-1">
              <h3 className="font-black text-white text-[10px] uppercase tracking-[0.2em] mb-2">Conformité IA</h3>
              <p className="text-gray-200 text-sm font-bold leading-relaxed">{proactiveStatus.message}</p>
            </div>
          </div>
        </div>

        {/* SECTION DOSSIER OFFICIEL */}
        <div className="bg-nsp-card border border-nsp-border rounded-[2.5rem] p-6 space-y-5 shadow-xl">
           <h3 className="text-white font-black text-[10px] uppercase tracking-[0.2em] flex items-center gap-2">
              <ShieldCheck size={14} className="text-green-500" /> Dossier Certifié & Photos
           </h3>

           <div className="grid grid-cols-3 gap-2">
              <div className="relative aspect-square group">
                <button 
                  onClick={() => car.grayCardUrl && setViewingDoc({ title: 'Carte Grise', url: car.grayCardUrl })}
                  className={`w-full h-full rounded-xl border flex flex-col items-center justify-center gap-1 overflow-hidden relative transition-all ${car.grayCardUrl ? 'border-nsp-primary/30 bg-nsp-primary/5' : 'border-dashed border-white/10 bg-white/5'}`}
                >
                  {car.grayCardUrl ? (
                    <img src={safeBase64ToBlobUrl(car.grayCardUrl)} className="absolute inset-0 w-full h-full object-cover opacity-40 group-hover:opacity-60 transition-opacity" referrerPolicy="no-referrer" />
                  ) : (
                    <FileText size={18} className="text-gray-600" />
                  )}
                  <span className="text-[7px] text-white font-black uppercase relative z-10">C. Grise</span>
                </button>
                <label className="absolute bottom-1 right-1 p-1.5 bg-nsp-primary rounded-lg text-white shadow-lg cursor-pointer active:scale-90 transition-transform z-20">
                  <Camera size={12} />
                  <input 
                    type="file" 
                    accept="image/*,application/pdf" 
                    onChange={async (e) => {
                      if (e.target.files?.[0]) {
                        try {
                          const result = await processFile(e.target.files[0]);
                          onUpdateCar({ ...car, grayCardUrl: result });
                          onNotify('success', 'Carte Grise', '✅ Carte grise enregistrée.');
                        } catch (err) {
                          onNotify('error', 'Erreur', 'Impossible de traiter le fichier.');
                        }
                      }
                    }} 
                    className="hidden" 
                  />
                </label>
              </div>

              <div className="relative aspect-square group">
                <button 
                  onClick={() => car.insurance?.greenCardUrl && setViewingDoc({ title: 'Carte Verte', url: car.insurance.greenCardUrl })}
                  className={`w-full h-full rounded-xl border flex flex-col items-center justify-center gap-1 overflow-hidden relative transition-all ${car.insurance?.greenCardUrl ? 'border-nsp-primary/30 bg-nsp-primary/5' : 'border-dashed border-white/10 bg-white/5'}`}
                >
                  {car.insurance?.greenCardUrl ? (
                    <img src={safeBase64ToBlobUrl(car.insurance.greenCardUrl)} className="absolute inset-0 w-full h-full object-cover opacity-40 group-hover:opacity-60 transition-opacity" referrerPolicy="no-referrer" />
                  ) : (
                    <Shield size={18} className="text-gray-600" />
                  )}
                  <span className="text-[7px] text-white font-black uppercase relative z-10">Assurance</span>
                </button>
                <label className="absolute bottom-1 right-1 p-1.5 bg-nsp-primary rounded-lg text-white shadow-lg cursor-pointer active:scale-90 transition-transform z-20">
                  <Camera size={12} />
                  <input 
                    type="file" 
                    accept="image/*,application/pdf" 
                    onChange={async (e) => {
                      if (e.target.files?.[0]) {
                        try {
                          const result = await processFile(e.target.files[0]);
                          onUpdateCar({
                            ...car,
                            insurance: { ...car.insurance, greenCardUrl: result }
                          });
                          onNotify('success', 'Assurance', '✅ Carte verte enregistrée.');
                        } catch (err) {
                          onNotify('error', 'Erreur', 'Impossible de traiter le fichier.');
                        }
                      }
                    }} 
                    className="hidden" 
                  />
                </label>
              </div>

              {['front', 'back', 'left', 'right'].map(angle => (
                <button 
                  key={angle}
                  onClick={() => {
                    const label = angle === 'front' ? 'AVANT' : angle === 'back' ? 'ARRIÈRE' : angle === 'left' ? 'GAUCHE' : 'DROIT';
                    car.photos[angle as keyof typeof car.photos] ? setViewingDoc({ title: label, url: car.photos[angle as keyof typeof car.photos] as string }) : setActiveReport('photos');
                  }}
                  className={`aspect-square rounded-xl border flex flex-col items-center justify-center gap-1 overflow-hidden relative ${car.photos[angle as keyof typeof car.photos] ? 'border-nsp-primary/30' : 'border-dashed border-white/5 opacity-30'}`}
                >
                  {car.photos[angle as keyof typeof car.photos] ? <img src={safeBase64ToBlobUrl(car.photos[angle as keyof typeof car.photos] as string)} className="absolute inset-0 w-full h-full object-cover opacity-50" referrerPolicy="no-referrer" /> : <ImageIcon size={18} className="text-gray-700" />}
                  <span className="text-[7px] text-white font-black uppercase relative z-10">
                    {angle === 'front' ? 'AVANT' : angle === 'back' ? 'ARRIÈRE' : angle === 'left' ? 'GAUCHE' : 'DROIT'}
                  </span>
                </button>
              ))}
           </div>
        </div>

        <button onClick={onAssistance} className="w-full bg-nsp-input border border-white/5 text-white p-6 rounded-[2rem] font-black text-xs uppercase tracking-widest flex items-center justify-center gap-4 shadow-xl active:scale-95">
          <PhoneCall size={20} className="text-nsp-primary" /> Assistance Expert 24/7
        </button>

        <div className="space-y-6">
          <div className="flex justify-between items-center px-2">
             <h3 className="text-white font-black text-xs uppercase tracking-widest">Dossier Numérique</h3>
             <button onClick={onAddInvoice} className="text-[10px] text-nsp-primary font-black uppercase underline underline-offset-4">Ajouter</button>
          </div>
          <div className="space-y-3">
            {invoices.length === 0 ? (
                <div className="p-10 border-2 border-dashed border-nsp-border rounded-[2rem] text-center text-[10px] text-gray-600 font-black uppercase tracking-widest">Historique Vide</div>
            ) : (
                [...invoices].sort((a,b) => b.date.localeCompare(a.date)).slice(0, 5).map(inv => (
                    <div key={inv.id} onClick={() => setViewingInvoice(inv)} className="bg-nsp-card p-5 rounded-3xl border border-nsp-border flex items-center justify-between shadow-md active:scale-95 transition-all group">
                        <div className="flex items-center gap-4">
                            <div className="w-12 h-12 rounded-xl bg-nsp-input flex items-center justify-center text-nsp-primary border border-white/5 group-hover:bg-nsp-primary group-hover:text-white transition-colors">
                               {isPDF(inv.imageUrl) ? <FileText size={20}/> : <Activity size={20}/>}
                            </div>
                            <div>
                                <h4 className="text-white font-bold text-sm uppercase truncate max-w-[150px]">{inv.title}</h4>
                                <p className="text-[9px] text-gray-500 font-bold tracking-widest">{inv.date} • {inv.km.toLocaleString()} KM</p>
                            </div>
                        </div>
                        <div className="text-right">
                          <p className="text-white font-black text-sm">{inv.price}€</p>
                          <ChevronRight size={14} className="text-gray-700 ml-auto mt-1" />
                        </div>
                    </div>
                ))
            )}
          </div>
        </div>
      </main>

      {/* RAPPORT TECHNIQUE ENRICHI AVEC CT & PIÈCES */}
      {activeReport && (
        <div className="fixed inset-0 z-[1000] bg-black/80 backdrop-blur-xl flex items-end animate-fade-in p-4">
          <div className="w-full bg-nsp-card rounded-[3rem] border border-white/10 p-8 pb-12 animate-slide-up max-h-[90vh] overflow-y-auto shadow-2xl no-scrollbar">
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
                        {activeReport === 'ct' ? 'Contrôle Technique' : activeReport === 'insurance' ? 'Assurance' : activeReport === 'parts' ? 'Catalogue Pièces' : activeReport === 'photos' ? 'Photos du Véhicule' : 'Rapport IA'}
                    </h2>
                    <p className="text-nsp-primary text-[8px] font-black uppercase tracking-[0.2em]">Analyses Automatiques {alertCount > 0 && `(${alertCount} ALERTES)`}</p>
                 </div>
               </div>
               <button onClick={() => setActiveReport(null)} className="p-3 bg-white/5 rounded-full text-white"><X size={24}/></button>
            </div>

            <div className="space-y-10">
                {/* SECTION PHOTOS */}
                {activeReport === 'photos' && (
                  <div className="space-y-8">
                    <div className="grid grid-cols-2 gap-4">
                      {(['front', 'back', 'left', 'right', 'engine'] as const).map(angle => (
                        <div key={angle} className="space-y-2">
                          <p className="text-[9px] text-gray-500 font-black uppercase tracking-widest ml-2">
                            {angle === 'front' ? 'AVANT' : angle === 'back' ? 'ARRIÈRE' : angle === 'left' ? 'GAUCHE' : angle === 'right' ? 'DROIT' : 'MOTEUR'}
                          </p>
                          <div 
                            onClick={() => {
                              const label = angle === 'front' ? 'AVANT' : angle === 'back' ? 'ARRIÈRE' : angle === 'left' ? 'GAUCHE' : angle === 'right' ? 'DROIT' : 'MOTEUR';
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
                                <p className="text-[8px] text-gray-600 font-black uppercase">Aucune photo</p>
                              </div>
                            )}
                            
                            {isUpdatingPhoto === angle ? (
                              <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-20">
                                <Loader2 className="animate-spin text-nsp-primary" size={24} />
                              </div>
                            ) : (
                              <label 
                                onClick={(e) => e.stopPropagation()}
                                className="absolute bottom-3 right-3 p-2 bg-nsp-primary rounded-xl text-white shadow-lg cursor-pointer active:scale-90 transition-transform z-10"
                              >
                                <Plus size={16} />
                                <input 
                                  type="file" 
                                  accept="image/*" 
                                  onChange={e => handlePhotoUpdate(e, angle)} 
                                  className="hidden" 
                                />
                              </label>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                    
                    <div className="bg-nsp-input/30 p-6 rounded-[2rem] border border-white/5 flex items-center justify-between gap-4">
                       <p className="text-gray-400 text-[10px] leading-relaxed italic flex-1">
                         Prenez des photos nettes et bien éclairées. Ces photos sont utilisées par notre IA pour certifier l'état de votre véhicule et valoriser votre dossier d'entretien.
                       </p>
                       <label className="p-4 bg-nsp-input border border-white/10 rounded-2xl text-white cursor-pointer active:scale-95 transition-all">
                          <Camera size={20} />
                          <input 
                            type="file" 
                            accept="image/*" 
                            onChange={e => handlePhotoUpdate(e, 'damage')} 
                            className="hidden" 
                          />
                       </label>
                    </div>

                    {car.photos.damages.length > 0 && (
                      <div className="space-y-4">
                        <h4 className="text-[10px] text-gray-500 font-black uppercase tracking-widest ml-2">Dommages & Défauts</h4>
                        <div className="grid grid-cols-3 gap-2">
                          {car.photos.damages.map((dmg, idx) => (
                            <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-white/10">
                              <img src={safeBase64ToBlobUrl(dmg)} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                              <button onClick={() => setViewingDoc({ title: `DOMMAGE ${idx + 1}`, url: dmg })} className="absolute inset-0 bg-black/20 flex items-center justify-center sm:opacity-0 sm:hover:opacity-100 transition-opacity">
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
                         <h4 className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Détail des vérifications IA</h4>
                       </div>
                       {(proactiveStatus.pendingTasks.length > 0 || proactiveStatus.upcomingDeadlines.length > 0) && (
                         <button 
                           onClick={() => {
                             cloud.markAllCarNotificationsAsRead(car.id, user.id);
                             onNotify('success', 'Diagnostic', '✅ Toutes les alertes ont été marquées comme lues.');
                           }}
                           className="text-nsp-primary font-black text-[8px] uppercase tracking-widest bg-nsp-primary/10 px-3 py-1.5 rounded-lg active:scale-95 transition-all"
                         >
                           Tout effacer
                         </button>
                       )}
                    </div>
                    {proactiveStatus.pendingTasks.length === 0 && proactiveStatus.upcomingDeadlines.length === 0 ? (
                      <div className="p-6 bg-nsp-success/10 border border-nsp-success/20 rounded-2xl flex items-center gap-4">
                        <CheckCircle2 className="text-nsp-success" size={24} />
                        <p className="text-white font-bold text-xs">Aucune action immédiate requise. Votre véhicule est en parfaite santé.</p>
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
                                   <p className="text-white font-black text-xs uppercase">{task.label}</p>
                                   {task.notificationId && (
                                     <button 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        cloud.markNotificationAsDone(task.notificationId!);
                                        onNotify('success', 'Diagnostic', '✅ Intervention validée.');
                                      }}
                                      className="p-1.5 bg-nsp-success/20 text-nsp-success rounded-lg hover:bg-nsp-success hover:text-white transition-all"
                                      title="Marquer comme fait"
                                     >
                                       <CheckCircle2 size={12} />
                                     </button>
                                   )}
                                 </div>
                                 <p className="text-[10px] text-gray-500 font-medium mt-1">{task.basis}</p>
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
                                   <p className="text-white font-black text-xs uppercase">{deadline.label}</p>
                                   {deadline.notificationId && (
                                     <button 
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        cloud.deleteNotification(deadline.notificationId!);
                                        onNotify('info', 'Échéance', '🗑️ Alerte supprimée.');
                                      }}
                                      className="p-1.5 bg-red-500/20 text-red-500 rounded-lg hover:bg-red-500 hover:text-white transition-all"
                                      title="Supprimer l'alerte"
                                     >
                                       <Trash2 size={12} />
                                     </button>
                                   )}
                                 </div>
                                 <p className="text-[10px] text-gray-500 font-medium mt-1">Échéance : {deadline.date}</p>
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
                       <p className="text-[9px] text-gray-500 font-black uppercase mb-1">Dernière visite</p>
                       <p className="text-white font-black text-xl">{proactiveStatus.lastCTInvoice?.date || 'Non trouvée'}</p>
                       <div className="mt-4 p-4 bg-nsp-primary/10 rounded-xl border border-nsp-primary/20">
                          <p className="text-nsp-primary font-black text-[9px] uppercase mb-1">Prochaine Échéance</p>
                          <p className="text-white font-black text-lg">{proactiveStatus.nextDeadline}</p>
                       </div>
                    </div>
                    {proactiveStatus.lastCTInvoice && (
                      <button 
                        onClick={() => setViewingInvoice(proactiveStatus.lastCTInvoice!)}
                        className="w-full bg-nsp-primary text-white py-5 rounded-2xl font-black text-xs uppercase flex items-center justify-center gap-3 shadow-xl"
                      >
                        <FileText size={18} /> Voir le dernier rapport
                      </button>
                    )}
                 </div>
               )}

                {/* SECTION ASSURANCE */}
                {activeReport === 'insurance' && (
                  <div className="space-y-6">
                     <div className="bg-nsp-input/50 p-6 rounded-[2rem] border border-white/5 space-y-4">
                        <div className="flex justify-between items-start">
                           <div>
                              <p className="text-[9px] text-gray-500 font-black uppercase mb-1">Contrat N°</p>
                              <p className="text-white font-black text-lg">{car.insurance?.contractNumber || 'Non renseigné'}</p>
                           </div>
                           <button onClick={() => setIsEditingInsurance(true)} className="p-2 bg-white/5 rounded-xl text-nsp-primary">
                              <Wrench size={16} />
                           </button>
                        </div>
                        <div>
                           <p className="text-[9px] text-gray-500 font-black uppercase mb-1">Assistance</p>
                           <p className="text-white font-black text-lg">{car.insurance?.assistancePhone || '0800...'}</p>
                        </div>
                     </div>
                     
                     <div className="grid grid-cols-2 gap-3">
                        <label className="bg-nsp-input border border-white/10 p-5 rounded-2xl flex flex-col items-center justify-center gap-2 cursor-pointer active:scale-95 transition-all">
                           <Camera size={20} className="text-nsp-primary" />
                           <span className="text-[8px] text-white font-black uppercase">Scanner Carte Verte</span>
                           <input 
                             type="file" 
                             accept="image/*,application/pdf" 
                             onChange={async (e) => {
                               if (e.target.files?.[0]) {
                                 const result = await processFile(e.target.files[0]);
                                 onUpdateCar({
                                   ...car,
                                   insurance: { ...car.insurance, greenCardUrl: result }
                                 });
                                 onNotify('success', 'Assurance', '✅ Carte verte enregistrée.');
                               }
                             }} 
                             className="hidden" 
                           />
                        </label>
                        
                        {car.insurance?.greenCardUrl && (
                          <button 
                            onClick={() => setViewingDoc({title: 'Carte Verte', url: car.insurance!.greenCardUrl!})}
                            className="bg-nsp-success/10 border border-nsp-success/20 p-5 rounded-2xl flex flex-col items-center justify-center gap-2 active:scale-95 transition-all"
                          >
                            <Shield size={20} className="text-nsp-success" />
                            <span className="text-[8px] text-nsp-success font-black uppercase">Voir Carte Verte</span>
                          </button>
                        )}
                     </div>
                  </div>
                )}

               {/* SECTION CATALOGUE PIÈCES IA */}
               {activeReport === 'parts' && (
                 <div className="space-y-6">
                    <div className="flex items-center gap-2 px-2">
                       <SearchCode size={16} className="text-nsp-primary" />
                       <h4 className="text-[10px] text-gray-500 font-black uppercase tracking-widest">Composants Identifiés</h4>
                    </div>
                    {proactiveStatus.allDetectedParts.length === 0 ? (
                       <div className="p-10 text-center border-2 border-dashed border-nsp-border rounded-3xl">
                          <p className="text-gray-600 font-black text-[10px] uppercase">Aucune pièce détectée par l'IA dans vos factures.</p>
                       </div>
                    ) : (
                      <div className="space-y-3">
                        {proactiveStatus.allDetectedParts.map((part, idx) => (
                          <div key={idx} className="bg-nsp-input p-5 rounded-2xl border border-white/5 flex items-center justify-between">
                             <div>
                                <p className="text-white font-black text-sm uppercase">{part.name}</p>
                                {part.ref && <p className="text-nsp-primary font-black text-[10px] mt-1">REF: {part.ref}</p>}
                                <p className="text-[8px] text-gray-500 font-bold uppercase mt-1">Dernière pose : {part.date} ({part.km.toLocaleString()} KM)</p>
                             </div>
                             <div className="w-8 h-8 rounded-full bg-nsp-success/10 flex items-center justify-center text-nsp-success">
                                <CheckCircle2 size={16} />
                             </div>
                          </div>
                        ))}
                      </div>
                    )}
                 </div>
               )}

               {/* ANCIENS RAPPORTS (CONSTRUCTEUR) */}
               {['health', 'tires', 'fluids'].includes(activeReport!) && (
                 <section className="space-y-4">
                    <div className="flex items-center justify-between px-2">
                       <h3 className="text-[10px] text-gray-500 font-black uppercase tracking-[0.2em] flex items-center gap-2">
                          <ShieldCheck size={14} className="text-nsp-primary" /> Données Techniques
                       </h3>
                    </div>
                    {isLoadingSpecs ? <Loader2 className="animate-spin text-nsp-primary mx-auto" /> : (
                      <div className="grid grid-cols-2 gap-4">
                          {activeReport === 'fluids' && (
                            <div className="col-span-2 bg-nsp-input p-5 rounded-3xl border border-white/5 flex items-center gap-4">
                               <Droplet size={24} className="text-yellow-500" />
                               <div>
                                  <p className="text-white font-black text-sm uppercase">{specs?.oilType || '5W30'}</p>
                                  <p className="text-[8px] text-gray-500 font-black uppercase tracking-widest">Spécification Recommandée</p>
                               </div>
                            </div>
                          )}
                          {activeReport === 'tires' && (
                             <>
                               <div className="bg-nsp-input p-5 rounded-3xl border border-white/5 text-center">
                                  <p className="text-[8px] text-gray-500 font-black uppercase mb-1">Usure Estimée</p>
                                  <p className="text-white font-black text-xl">{proactiveStatus.tireHealth?.wearPercentage}%</p>
                               </div>
                               <div className="bg-nsp-input p-5 rounded-3xl border border-white/5 text-center">
                                  <p className="text-[8px] text-gray-500 font-black uppercase mb-1">Pression AV/AR</p>
                                  <p className="text-white font-black text-lg">{specs?.tirePressureFront} / {specs?.tirePressureRear}</p>
                               </div>
                             </>
                          )}
                      </div>
                    )}
                 </section>
               )}
            </div>

            <button onClick={() => setActiveReport(null)} className="w-full bg-nsp-primary text-white py-6 rounded-[2rem] font-black text-xs uppercase tracking-widest mt-12">Fermer</button>
          </div>
        </div>
      )}

      {/* VISIONNEUSE DE DOCUMENTS */}
      {(viewingInvoice || viewingDoc) && (
        <div className="fixed inset-0 z-[2000] bg-black/98 flex flex-col pt-safe-top animate-fade-in">
          <header className="p-6 flex justify-between items-center bg-black/50 border-b border-white/10">
             <button onClick={() => {setViewingInvoice(null); setViewingDoc(null);}} className="p-3 bg-nsp-input rounded-xl text-white"><X size={24}/></button>
             <div className="text-center">
                <h3 className="text-white font-black text-xs uppercase tracking-[0.2em]">{viewingInvoice?.title || viewingDoc?.title}</h3>
                <p className="text-[9px] text-nsp-primary font-black uppercase mt-1">Coffre-fort Numérique</p>
             </div>
             <button onClick={() => window.open(base64ToRealBlobUrl((viewingInvoice?.imageUrl || viewingDoc?.url || ''), isPDF(viewingInvoice?.imageUrl || viewingDoc?.url) ? 'application/pdf' : 'image/jpeg'), '_blank')} className="p-3 bg-nsp-input rounded-xl text-white"><Maximize2 size={24}/></button>
          </header>
          
          <div className="flex-1 flex items-center justify-center p-4">
              {isPDF(viewingInvoice?.imageUrl || viewingDoc?.url) ? (
                <div className="w-full h-full flex flex-col gap-6 items-center justify-center">
                  <div className="flex-1 w-full bg-white/5 rounded-2xl border border-white/10 overflow-hidden relative flex flex-col items-center justify-center text-center p-8">
                    <FileText size={64} className="text-nsp-primary mb-4 opacity-50" />
                    <h4 className="text-white font-black text-lg uppercase mb-2">Document PDF</h4>
                    <p className="text-gray-500 text-sm mb-8">Le document est prêt à être visualisé ou téléchargé.</p>
                    
                    <iframe 
                      src={base64ToRealBlobUrl((viewingInvoice?.imageUrl || viewingDoc?.url || ''), 'application/pdf')} 
                      className="absolute inset-0 w-full h-full border-none" 
                      referrerPolicy="no-referrer" 
                      title="PDF Viewer"
                    />
                  </div>
                  
                  <div className="flex flex-col gap-3 w-full max-w-xs">
                    <a 
                      href={base64ToRealBlobUrl((viewingInvoice?.imageUrl || viewingDoc?.url || ''), 'application/pdf')}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-full py-5 bg-nsp-primary text-white rounded-[2rem] font-black text-xs uppercase tracking-widest flex items-center justify-center gap-3 shadow-2xl active:scale-95 transition-all"
                    >
                      <Maximize2 size={18} /> Ouvrir / Télécharger
                    </a>
                    <p className="text-[10px] text-gray-600 text-center font-bold uppercase tracking-widest">
                      Nécessaire si l'aperçu ne s'affiche pas
                    </p>
                  </div>
                </div>
              ) : (
                <img src={safeBase64ToBlobUrl(viewingInvoice?.imageUrl || viewingDoc?.url || '')} className="max-w-full max-h-full object-contain rounded-2xl shadow-2xl" alt="Document" referrerPolicy="no-referrer" />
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
            <h3 className="text-xl font-black text-white uppercase tracking-tight mb-2 text-center">Supprimer le document ?</h3>
            <p className="text-gray-400 text-sm font-medium leading-relaxed mb-8 text-center">
              Voulez-vous vraiment supprimer ce document ? Cette action est irréversible.
            </p>
            <div className="flex flex-col gap-3">
              <button onClick={confirmDelete} className="w-full py-4 bg-red-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg">Supprimer</button>
              <button onClick={() => setShowDeleteConfirm(false)} className="w-full py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest text-gray-500 hover:text-white">Annuler</button>
            </div>
          </div>
        </div>
      )}

      {isEditingInsurance && (
        <div className="fixed inset-0 z-[3000] flex items-center justify-center p-6 bg-black/90 backdrop-blur-xl animate-fade-in">
          <div className="bg-nsp-card border border-nsp-border w-full max-w-md rounded-[2.5rem] p-8 shadow-2xl">
            <div className="flex justify-between items-center mb-8">
              <h3 className="text-white font-black text-xs uppercase tracking-widest">Modifier l'Assurance</h3>
              <button onClick={() => setIsEditingInsurance(false)} className="p-2 bg-white/5 rounded-xl text-white"><X size={20}/></button>
            </div>
            
            <div className="space-y-6">
              <div className="space-y-2">
                <label className="text-[8px] text-gray-500 font-black uppercase tracking-widest ml-2">Numéro de Contrat</label>
                <input 
                  type="text"
                  value={insuranceForm.contractNumber}
                  onChange={e => setInsuranceForm({...insuranceForm, contractNumber: e.target.value})}
                  className="w-full bg-nsp-input border border-white/5 p-5 rounded-2xl text-white font-bold text-sm focus:border-nsp-primary outline-none transition-all"
                  placeholder="Ex: 123456789"
                />
              </div>
              
              <div className="space-y-2">
                <label className="text-[8px] text-gray-500 font-black uppercase tracking-widest ml-2">Téléphone Assistance</label>
                <input 
                  type="tel"
                  value={insuranceForm.assistancePhone}
                  onChange={e => setInsuranceForm({...insuranceForm, assistancePhone: e.target.value})}
                  className="w-full bg-nsp-input border border-white/5 p-5 rounded-2xl text-white font-bold text-sm focus:border-nsp-primary outline-none transition-all"
                  placeholder="Ex: 0800..."
                />
              </div>
              
              <button 
                onClick={handleInsuranceUpdate}
                className="w-full bg-nsp-primary text-white py-5 rounded-2xl font-black text-xs uppercase tracking-widest shadow-xl active:scale-95 transition-all mt-4"
              >
                Enregistrer les modifications
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
