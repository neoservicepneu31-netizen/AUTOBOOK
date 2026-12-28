import {currentLocale} from './clientLocales';
import { PhotoPicker } from './PhotoPicker';
import { names, validDay, dayInParis, prevention } from '../services/prevention.js';
import {cleanSpecs,specLabels,readScan,vehicleMatch} from '../services/invoiceEvidence';

import React, { useState, useEffect } from 'react';
import { Invoice, TechnicalSpecs } from '../types';
import { Loader2, X, Camera, AlertTriangle, Fuel, Wrench, FileText, Info, Upload, Gauge, Euro } from 'lucide-react';
import { analyzeInvoiceImage, processFile, PhotoError } from '../services/geminiService';

interface AddInvoiceScreenProps {
  carId: string;
  cars: {id:string;name:string;plate:string}[];
  onSave: (invoice: Invoice) => Promise<void>;
  onCancel: () => void;
}

export const AddInvoiceScreen: React.FC<AddInvoiceScreenProps> = ({ carId:initialCarId,cars, onSave, onCancel }) => {
  const [carId,setCarId]=useState(initialCarId);
  const [plate,setPlate]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const car=cars.find(c=>c.id===carId);
  const match=vehicleMatch(plate,car?.plate);
  const vehicleReady=!!car && (match==='match' || confirmed);
  const [activeTab, setActiveTab] = useState<'maintenance' | 'fuel'>('maintenance');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [persistentImage, setPersistentImage] = useState<string | null>(null);
  const [detectedSpecs, setDetectedSpecs] = useState<TechnicalSpecs | undefined>(undefined);

  const [work,setWork]=useState('');
  const [operations,setOperations]=useState<string[]>([]);
  const [inspectionResult,setResult]=useState('unknown');
  const [limits,setLimits]=useState<Record<string,string>>({});
  const [nextDates,setNextDates]=useState<Record<string,string>>({});
  const [formData, setFormData] = useState({
    title: '',
    date: new Date().toISOString().split('T')[0],
    km: '',
    price: '',
    volume: ''
  });

  const [highlightKm, setHighlightKm] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const draftId = React.useRef<string | null>(null);
  const submitting = React.useRef(false);

  const performAnalysis = async (base64DataUrl: string, mime: string) => {
    setIsAnalyzing(true);
    setPlate('');setConfirmed(false);
    setIsSuccess(false);
    setOperations([]); setWork(''); setNextDates({}); setLimits({}); setResult('unknown'); setDetectedSpecs(undefined);
    setFormData({title:'',date:'',km:'',price:'',volume:''});
    setAnalysisError(null);
    setHighlightKm(false);

    try {
      const pureBase64 = base64DataUrl.split(',')[1];
      const scan=readScan(await analyzeInvoiceImage(pureBase64,mime));
      setPlate(scan.plate);
      setIsSuccess(true);
      setOperations(scan.operations);
      setWork(scan.work);
      setResult(scan.inspectionResult);
      setNextDates(scan.nextDates);
      setActiveTab(scan.type);
      setFormData(scan.form);
      setDetectedSpecs(scan.detectedSpecs);
      setHighlightKm(!scan.form.km);
    } catch (error: any) {
      const message = error?.name==='TimeoutError'||error?.status===504
        ? 'Le délai de lecture est dépassé. Réessayez dans un instant.'
        : error?.status===402 ? 'Limite mensuelle de lecture automatique atteinte. Vous pouvez conserver la photo et saisir les informations à la main.'
        : error?.status===429 ? 'Trop de scans en cours. Réessayez dans une minute.'
        : error?.status===422 ? 'Lecture incomplète. Reprenez la photo ou complétez les champs.'
        : [401,403].includes(error?.status) ? 'Vérifiez votre connexion au compte et votre adresse e-mail.'
        : 'Service de lecture indisponible. Réessayez ou complétez les champs.';
      setAnalysisError(message);
      setHighlightKm(true);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleFileChange = async (file: File) => {
    if (!file || isAnalyzing || isSubmitting) return;

    const mime = file.type || 'image/jpeg';
    setIsAnalyzing(true);
    setAnalysisError(null);

    try {
      const base64DataUrl = await processFile(file);
      draftId.current = null;
      setSaveFailed(false);
      setPersistentImage(base64DataUrl);
      await performAnalysis(base64DataUrl, mime);
    } catch (error: any) {
      setIsAnalyzing(false);
      setAnalysisError(error instanceof PhotoError ? error.message : "Erreur de traitement.");
    }
  };

  const nextKm=Object.fromEntries(operations.filter(k=>limits[k]).map(k=>[k,Number(limits[k])]));
  const invalidLimit=activeTab==='maintenance'&&Object.entries(nextKm).some(([k,v])=>v<=Number(formData.km)||!Number.isSafeInteger(v)||v>9999999||(k!=='oilChange'&&!validDay(nextDates[k])));
  const invalidDate=invalidLimit||!validDay(formData.date)||formData.date>dayInParis()||
    (activeTab==='maintenance'&&operations.some(k=>k!=='tires'&&nextDates[k]&&nextDates[k]<=formData.date));
  const handleSubmit = async () => {
    if (!vehicleReady || invalidDate || submitting.current || isAnalyzing || !persistentImage) return;
    if (!carId || !formData.km) {
      setHighlightKm(true);
      return;
    }
    submitting.current = true;
    setSaveFailed(false);
    setIsSubmitting(true);
    try {
      const newInvoice: Invoice = {
        id: draftId.current ??= crypto.randomUUID(),
        carId,
        type: activeTab,
        title: formData.title || (activeTab === 'fuel' ? 'Plein Carburant' : 'Entretien'),
        date: formData.date,
        km: parseInt(formData.km) || 0,
        price: parseFloat(formData.price) || 0,
        volume: activeTab === 'fuel' ? parseFloat(formData.volume) || 0 : undefined,
        imageUrl: persistentImage || undefined,
        ...(activeTab==='maintenance'?{work,operations,inspectionResult,nextDates,nextKm,detectedSpecs:cleanSpecs(detectedSpecs)}:{})
      };
      await onSave(newInvoice);
    } catch {
      setSaveFailed(true);
    } finally {
      submitting.current = false;
      setIsSubmitting(false);
    }
  };

  const isPDF = persistentImage?.includes('application/pdf');

  return (
    <div className="fixed inset-0 bg-nsp-bg flex flex-col z-[100] overflow-hidden min-h-[100dvh]">
      <div className="p-4 flex items-center justify-between bg-nsp-card border-b border-nsp-border shrink-0 pt-safe-top">
        <button disabled={isSubmitting} onClick={onCancel} className="text-nsp-sub p-2"><X size={24} /></button>
        <h2 className="text-sm font-black text-white uppercase tracking-widest">Scanner un document</h2>
        <div className="w-6"></div>
      </div>

      <div inert={isSubmitting} className="flex-1 overflow-y-auto p-4 space-y-6 pb-56">
        <div className="rounded-2xl bg-nsp-card p-4 text-sm text-white space-y-2">
          <label htmlFor="invoice-car" className="block font-bold">Véhicule de la facture</label>
          <select id="invoice-car" value={carId} disabled={isAnalyzing || isSubmitting || !!draftId.current}
            className="block w-full bg-nsp-input rounded-xl p-3" onChange={e=>{setCarId(e.target.value);setConfirmed(false);}}>
            {cars.map(c=><option key={c.id} value={c.id}>{c.name} · {c.plate}</option>)}
          </select>
        </div>
        <div className="flex bg-nsp-input p-1 rounded-2xl">
          <button onClick={() => setActiveTab('maintenance')} className={`flex-1 py-4 rounded-xl flex items-center justify-center gap-2 font-black text-[10px] uppercase tracking-widest transition-all ${activeTab === 'maintenance' ? 'bg-nsp-primary text-white' : 'text-gray-500'}`}><Wrench size={16} /> Maintenance</button>
          <button onClick={() => setActiveTab('fuel')} className={`flex-1 py-4 rounded-xl flex items-center justify-center gap-2 font-black text-[10px] uppercase tracking-widest transition-all ${activeTab === 'fuel' ? 'bg-nsp-primary text-white' : 'text-gray-500'}`}><Fuel size={16} /> Carburant</button>
        </div>

        <div className="space-y-4">
          {/* ZONE DE SCAN : UTILISATION D'UN INPUT TRANSPARENT ABSOLU POUR FORCER L'OUVERTURE CAMÉRA SUR MOBILE */}
          <div className={`relative aspect-[3/4] max-h-[350px] rounded-[2.5rem] border-2 border-dashed flex flex-col items-center justify-center overflow-hidden transition-all mx-auto w-full max-w-[300px] ${isSuccess ? 'border-nsp-success bg-nsp-success/5' : analysisError ? 'border-red-500/30 bg-red-950/10' : 'border-gray-700 bg-nsp-input'}`}>
            
            {!persistentImage && !isAnalyzing && (
               <PhotoPicker pdf onFile={handleFileChange} />
            )}

            {persistentImage ? (
               isPDF ? (
                 <div className="flex flex-col items-center gap-4 text-center p-10"><FileText size={48} className="text-red-500" /><p className="text-white font-bold text-[10px] uppercase">PDF prêt</p></div>
               ) : (
                 <img src={persistentImage} className="absolute inset-0 w-full h-full object-cover" alt="Scan" referrerPolicy="no-referrer" />
               )
            ) : (
               <div className="flex flex-col items-center gap-3 text-gray-500"><Camera size={48} className="opacity-20" /><p className="text-[10px] font-black uppercase tracking-widest">Appuyez pour scanner</p></div>
            )}
            
            <div className={`z-10 flex flex-col items-center gap-3 ${persistentImage ? 'bg-black/60 p-4 rounded-2xl backdrop-blur-sm' : ''}`}>
              {isAnalyzing && (
                <div className="flex flex-col items-center gap-2">
                  <Loader2 className="animate-spin text-nsp-primary" size={32} />
                  <span className="text-[9px] font-black text-white uppercase tracking-[0.2em]">IA en action...</span>
                </div>
              )}
            </div>
          </div>

          {!persistentImage && !isAnalyzing && <p className="text-sm text-gray-300">La photo ou le PDF sera transmis à Google Gemini pour préremplir votre dossier. Vérifiez les informations avant d’enregistrer. Pour une assurance, utilisez la rubrique Assurance du véhicule.</p>}
          {!persistentImage && !isAnalyzing && (
             <div className="grid grid-cols-2 gap-3 max-w-[300px] mx-auto">
                <div className="relative bg-nsp-primary text-white py-4 rounded-2xl flex flex-col items-center gap-2 shadow-xl overflow-hidden active:scale-95 transition-all">
                   <Camera size={20} />
                   <span className="text-[8px] font-black uppercase tracking-widest">Prendre Photo</span>
                   <PhotoPicker direct label="Prendre une photo" onFile={handleFileChange} />
                </div>
                <div className="relative bg-nsp-input border border-white/5 text-white py-4 rounded-2xl flex flex-col items-center gap-2 shadow-xl overflow-hidden active:scale-95 transition-all">
                   <Upload size={20} />
                   <span className="text-[8px] font-black uppercase tracking-widest">Galerie / PDF</span>
                   <input 
                    type="file" 
                    accept="application/pdf,image/*" 
                    onChange={e => {const file=e.target.files?.[0];e.target.value='';if(file)void handleFileChange(file);}}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10" 
                   />
                </div>
             </div>
          )}
          {persistentImage && !isAnalyzing && (
            <button onClick={() => setPersistentImage(null)} className="block mx-auto text-white font-black text-[9px] uppercase underline decoration-nsp-primary underline-offset-4">Remplacer le scan</button>
          )}
        </div>

        {persistentImage && !isAnalyzing && car && <div role="status" className="rounded-2xl border border-white/10 p-4 text-sm space-y-3">
          {match==='match' ? <p className="text-green-400">Plaque reconnue · {car.name} · {car.plate}</p> : <>
            <p className="text-amber-300">{match==='different' ? 'Plaque lue '+plate+' différente de '+car.plate+'. Vérifiez la facture ou changez de véhicule en haut.' : 'Plaque non vérifiée. Vérifiez le véhicule avant de classer cette facture.'}</p>
            <label className="flex items-center gap-3 text-white"><input className="w-5 h-5 shrink-0" type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Je confirme que cette facture concerne {car.name} · {car.plate}</label>
          </>}
        </div>}
        {analysisError && (
          <div className="p-4 bg-red-900/20 border border-red-500/30 rounded-2xl text-red-500 text-[10px] font-black uppercase flex items-center gap-3 animate-shake max-w-[300px] mx-auto">
            <AlertTriangle size={16} /> {analysisError}
          </div>
        )}

        <div className="bg-nsp-card p-6 rounded-[2.5rem] border border-nsp-border space-y-5 shadow-xl">
          <h3 className="text-white font-black text-[10px] uppercase tracking-widest mb-2 flex items-center gap-2"><Info size={14} className="text-nsp-primary" /> Détails du document</h3>
          
          <div className="space-y-4">
            <div>
              <label className="text-[9px] text-gray-500 font-black uppercase mb-1.5 ml-1 block tracking-widest">Garage / Enseigne</label>
              <input type="text" className="w-full bg-nsp-input border border-white/5 rounded-xl px-4 py-3.5 text-white font-bold text-sm focus:border-nsp-primary outline-none" value={formData.title} onChange={e => setFormData({...formData, title: e.target.value})} placeholder="Garage..." />
            </div>

            {activeTab==='maintenance' && persistentImage && !isAnalyzing && <section className="space-y-3 text-white text-xs">
              <label className="block">Travaux réalisés · à vérifier
                <textarea className="mt-1 p-3 w-full rounded-xl bg-nsp-input" rows={3} value={work} onChange={e=>setWork(e.target.value)}/>
              </label>
              <details open={!!detectedSpecs && Object.keys(detectedSpecs).length>0} className="space-y-3">
                <summary className="font-bold cursor-pointer py-2">Pneus, fluides et pièces · vérifier ou compléter</summary>
                <p>Seules les informations enregistrées seront reprises dans le dossier du véhicule.</p>
                {Object.entries(specLabels).map(([field,label])=><label key={field} className="block">{label}
                  <input className="block mt-1 p-3 w-full rounded-xl bg-nsp-input" maxLength={200}
                    value={detectedSpecs?.[field as keyof typeof specLabels]||''}
                    onChange={e=>setDetectedSpecs({...detectedSpecs,[field]:e.target.value})}/>
                </label>)}
                {(['filterRefs','mechanicalParts'] as const).map(field=><label key={field} className="block">
                  {field==='filterRefs'?'Filtres et références':'Autres pièces montées'} · une ligne par pièce
                  <textarea rows={3} className="block mt-1 p-3 w-full rounded-xl bg-nsp-input"
                    value={detectedSpecs?.[field]?.join('\n')||''}
                    onChange={e=>setDetectedSpecs({...detectedSpecs,[field]:e.target.value.split('\n')})}/>
                </label>)}
              </details>
              <p>Confirmez les opérations réalisées. Décochez les travaux seulement préconisés.</p>
              {Object.entries(names).map(([k,label])=><div key={k}>
                <label className="flex items-center gap-2 py-1"><input type="checkbox" checked={operations.includes(k)} onChange={e=>setOperations(e.target.checked?[...operations,k]:operations.filter(v=>v!==k))}/>{label}</label>
                {operations.includes(k)&&k==='inspection'&&<select aria-label="Résultat du contrôle" className="p-2 bg-nsp-input w-full" value={inspectionResult} onChange={e=>setResult(e.target.value)}>
                  <option value="unknown">Résultat à confirmer</option><option value="favorable">Favorable</option><option value="unfavorable">Défavorable ou contre-visite</option>
                </select>}
                {operations.includes(k)&&k!=='tires'&&<label className="block text-gray-300">Prochaine échéance indiquée, si connue
                  <input type="date" className="w-full rounded-lg bg-nsp-input p-2 [color-scheme:dark]" value={nextDates[k]||''} onChange={e=>setNextDates({...nextDates,[k]:e.target.value})}/>
                </label>}
                {operations.includes(k)&&['oilChange','belt','brakes','coolant'].includes(k)&&<label className="block mt-2 text-gray-300">
                  {currentLocale()==='en'?'Next odometer target (km), optional':currentLocale()==='es'?'Próxima lectura del contador (km), opcional':'Prochaine échéance au compteur (km), facultative'}
                  <input className="w-full rounded-lg bg-nsp-input p-2" inputMode="numeric" maxLength={7} value={limits[k]||''} onChange={e=>setLimits({...limits,[k]:e.target.value.replace(/[^0-9]/g,'')})}/>
                </label>}
              </div>)}
              {invalidLimit&&<p role="alert" className="text-red-300">{currentLocale()==='en'?'Check the due date and enter a higher odometer reading.':currentLocale()==='es'?'Revisa la fecha e indica una lectura superior.':'Vérifiez la date de la prochaine échéance et indiquez un compteur supérieur à celui de la facture.'}</p>}
              {!invalidDate && prevention([{type:'maintenance',date:formData.date,operations,inspectionResult,nextDates}]).map(e=><p className="text-green-300" key={e.kind}>{e.label} · rappel le {e.alert.split('-').reverse().join('/')} · échéance {e.due.split('-').reverse().join('/')}{e.estimate?' à vérifier sur le document':''}</p>)}
            </section>}
            {invalidDate && !isAnalyzing && <p className="text-orange-300 text-xs">Vérifiez la date des travaux et les prochaines échéances avant archivage.</p>}
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <label className={`text-[9px] font-black uppercase mb-1.5 ml-1 block tracking-widest ${highlightKm ? 'text-nsp-primary' : 'text-gray-500'}`}>Kilométrage {highlightKm && "(Saisie requise)"}</label>
                <div className="relative">
                   <Gauge className={`absolute left-4 top-1/2 -translate-y-1/2 ${highlightKm ? 'text-nsp-primary animate-pulse' : 'text-gray-500'}`} size={16} />
                   <input 
                    type="number" 
                    inputMode="numeric"
                    className={`w-full bg-nsp-input border rounded-xl pl-12 pr-4 py-3.5 text-white font-black text-sm outline-none transition-all ${highlightKm ? 'border-nsp-primary bg-red-900/10' : 'border-white/5 focus:border-nsp-primary'}`} 
                    value={formData.km}
                    onChange={e => {setFormData({...formData, km: e.target.value}); if(e.target.value) setHighlightKm(false);}} 
                    placeholder="Entrez le KM actuel"
                   />
                </div>
              </div>

              <div>
                <label className="text-[9px] text-gray-500 font-black uppercase mb-1.5 ml-1 block tracking-widest">Montant (€)</label>
                <div className="relative">
                   <Euro className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" size={16} />
                   <input type="number" inputMode="decimal" className="w-full bg-nsp-input border border-white/5 rounded-xl pl-12 pr-4 py-3.5 text-white font-black text-sm focus:border-nsp-primary outline-none" value={formData.price} onChange={e => setFormData({...formData, price: e.target.value})} placeholder="0.00" />
                </div>
              </div>

              {activeTab === 'fuel' && (
                <div>
                  <label className="text-[9px] text-gray-500 font-black uppercase mb-1.5 ml-1 block tracking-widest">Volume (L)</label>
                  <div className="relative">
                    <Fuel className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" size={16} />
                    <input type="number" inputMode="decimal" className="w-full bg-nsp-input border border-white/5 rounded-xl pl-12 pr-4 py-3.5 text-white font-black text-sm focus:border-nsp-primary outline-none" value={formData.volume} onChange={e => setFormData({...formData, volume: e.target.value})} placeholder="0.00" />
                  </div>
                </div>
              )}
            </div>
            
            <div>
              <label className="text-[9px] text-gray-500 font-black uppercase mb-1.5 ml-1 block tracking-widest">Date</label>
              <input type="date" className="w-full bg-nsp-input border border-white/5 rounded-xl px-4 py-3.5 text-white font-bold text-sm focus:border-nsp-primary outline-none [color-scheme:dark]" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} />
            </div>
          </div>
        </div>
      </div>

      <div className="p-6 bg-nsp-card border-t border-nsp-border fixed bottom-0 w-full pb-safe-bottom z-[110]">
        {saveFailed && persistentImage && (
          <p role="alert" className="mb-3 text-sm text-amber-300">
            Archivage non confirmé. Votre document reste sur cet écran. Vérifiez la connexion
            et l’espace disponible, puis réessayez sans refaire le scan.
          </p>
        )}
        <button 
          onClick={handleSubmit} 
          disabled={!vehicleReady || invalidDate || isAnalyzing || isSubmitting || !persistentImage || !formData.km}
          className="w-full bg-nsp-primary text-white font-black py-5 rounded-[2rem] text-[11px] uppercase tracking-[0.2em] shadow-xl disabled:opacity-50 active:scale-95 transition-all flex items-center justify-center gap-2"
        >
          {isAnalyzing ? (
            <>
              <Loader2 className="animate-spin" size={18} />
              Traitement IA...
            </>
          ) : isSubmitting ? (
            <>
              <Loader2 className="animate-spin" size={18} />
              Archivage...
            </>
          ) : persistentImage && !vehicleReady ? (
            'Confirmer le véhicule'
          ) : !formData.km ? (
            'Kilométrage Requis'
          ) : (
            saveFailed ? 'RÉESSAYER' : 'ARCHIVER LA PIÈCE'
          )}
        </button>
      </div>
    </div>
  );
};
