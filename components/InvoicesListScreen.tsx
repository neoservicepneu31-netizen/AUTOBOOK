import {tr,displayLabel,currentLocale,selectLocale} from './clientLocales';

import React, { useState, useMemo } from 'react';
import { Car, Invoice } from '../types';
import { 
  ArrowLeft, Plus, Fuel, Wrench, ChevronRight, X, Trash2, Database, 
  Sparkles, FileText, Download, ShieldCheck, Maximize2, Minimize2, Loader2, Eye
} from 'lucide-react';
import { safeBase64ToBlobUrl, base64ToRealBlobUrl } from '../services/geminiService';

interface InvoicesListScreenProps {
  car: Car;
  invoices: Invoice[];
  onBack: () => void;
  onAdd: () => void;
  onDelete: (id: string) => void;
}

export const InvoicesListScreen: React.FC<InvoicesListScreenProps> = ({ car, invoices, onBack, onAdd, onDelete }) => {
  const [filter, setFilter] = useState<'all' | 'maintenance' | 'fuel' | 'dossier'>('all');
  const [viewingItem, setViewingItem] = useState<{title: string, url: string, type?: string, price?: number, km?: number, date?: string, id?: string} | null>(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);

  const filteredInvoices = useMemo(() => {
    const filtered = invoices.filter(inv => filter === 'all' || inv.type === filter);
    // Ensure uniqueness by ID just in case
    const unique = Array.from(new Map(filtered.map(i => [i.id, i])).values());
    return unique;
  }, [invoices, filter]);
  const totalSpend = filteredInvoices.reduce((acc, inv) => acc + inv.price, 0);

  const isPDF = (url?: string) => {
    if (!url) return false;
    return url.includes('application/pdf') || url.substring(0, 30).includes('JVBER');
  };

  const attachment=viewingItem?.url?safeBase64ToBlobUrl(viewingItem.url):'';
  const isMobile = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent);

  const initialDocs = useMemo(() => {
    const docs = [];
    if (car.insurance?.greenCardUrl) docs.push({ title: tr("Assurance"), url: car.insurance.greenCardUrl, type: tr("ASSURANCE") });
    if (car.grayCardUrl) docs.push({ title: tr("Carte Grise"), url: car.grayCardUrl, type: tr("OFFICIEL") });
    if (car.photos.front) docs.push({ title: tr("Angle Avant"), url: car.photos.front, type: tr("IDENTITÉ") });
    if (car.photos.back) docs.push({ title: tr("Angle Arrière"), url: car.photos.back, type: tr("IDENTITÉ") });
    if (car.photos.left) docs.push({ title: tr("Angle Gauche"), url: car.photos.left, type: tr("IDENTITÉ") });
    if (car.photos.right) docs.push({ title: tr("Angle Droit"), url: car.photos.right, type: tr("IDENTITÉ") });
    if (car.photos.engine) docs.push({ title: tr("Compartiment Moteur"), url: car.photos.engine, type: tr("MÉCANIQUE") });
    car.photos.damages?.forEach((dmg, idx) => {
      docs.push({ title: `${tr("Dommage #")}${idx + 1}`, url: dmg, type: tr("ÉTAT") });
    });
    return docs;
  }, [car]);

  const handleDelete = async () => {
    if (!viewingItem?.id) return;
    setShowDeleteConfirm(true);
  };

  const confirmDelete = async () => {
    if (!viewingItem?.id) return;
    setIsDeleting(true);
    setShowDeleteConfirm(false);
    try {
      await onDelete(viewingItem.id);
      setViewingItem(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div lang={currentLocale()} className="ab-client h-[100dvh] flex flex-col w-full relative overflow-hidden">
      <header className="sticky top-0 z-40">
        <div className="ab-head justify-between">
          <button aria-label={tr("Retour")} onClick={onBack} className="p-3 bg-nsp-input rounded-2xl text-nsp-sub"><ArrowLeft size={20}/></button>
          <div className="text-center min-w-0">
            <h2 className="text-lg font-black text-white uppercase tracking-widest leading-none">{tr("Mes factures")}</h2>
            <p className="truncate">{car.name}</p>
          </div>
          <button aria-label={tr("Ajouter une facture")} onClick={onAdd} className="p-3 bg-nsp-primary rounded-2xl text-white shadow-lg"><Plus size={20}/></button>
        </div>

        <div className="ab-filters">
          {(['all', 'maintenance', 'fuel', 'dossier'] as const).map(type => (
            <button 
              key={type}
              onClick={() => setFilter(type)}
              aria-pressed={filter===type}
            >
              {type === 'all' ? tr("Tout") : type === 'maintenance' ? tr("Entretien") : type === 'fuel' ? tr("Carburant") : tr("Dossier")}
            </button>
          ))}
        </div>
      </header>

      <div className="flex-1 overflow-y-auto p-3 pt-0 pb-32 space-y-4">
        {filter !== 'dossier' && (
          <div className="ab-panel relative">
            <div className="relative z-10">
              <p className="text-[10px] text-gray-400 font-black uppercase tracking-widest mb-1">{tr("Dépenses enregistrées")}</p>
              <h3 className="text-4xl font-black text-white tracking-tighter">{totalSpend.toLocaleString(tr("fr-FR"),{style:'currency',currency:'EUR'})}</h3>
              <div className="mt-4 flex items-center gap-2">
                <Sparkles size={14} className="text-nsp-primary" />
                <span className="text-[9px] text-nsp-sub font-bold uppercase tracking-widest">{filteredInvoices.length} justificatif{filteredInvoices.length>1 ? 's' : ''} · {car.plate}</span>
              </div>
            </div>
            <div className="absolute top-[-20%] right-[-10%] w-40 h-40 bg-nsp-primary/20 blur-[50px] rounded-full"></div>
          </div>
        )}

        <div className="space-y-3">
          {filter === 'dossier' ? (
            <div className="grid grid-cols-1 gap-4">
              {initialDocs.map((doc, idx) => (
                <div 
                  key={idx} 
                  onClick={() => setViewingItem({ title: doc.title, url: doc.url, type: doc.type })}
                  className="bg-[#222326] p-3 rounded-xl border border-nsp-border flex items-center justify-between group hover:border-nsp-primary transition-all active:scale-[0.98] shadow-lg cursor-pointer"
                >
                  <div className="flex items-center gap-4">
                    <div className="w-14 h-14 rounded-2xl overflow-hidden bg-nsp-input relative shrink-0 flex items-center justify-center border border-white/5">
                      {isPDF(doc.url)?<FileText size={22}/>:<img src={safeBase64ToBlobUrl(doc.url)} className="w-full h-full object-cover opacity-60 group-hover:opacity-100 transition-opacity" alt={doc.title} referrerPolicy="no-referrer" />}
                    </div>
                    <div>
                      <h4 className="text-white font-bold text-sm uppercase tracking-tight">{doc.title}</h4>
                      <p className="text-[9px] text-nsp-primary font-black uppercase mt-1 tracking-widest">{doc.type}</p>
                    </div>
                  </div>
                  <ChevronRight size={18} className="text-gray-700 group-hover:text-white transition-colors" />
                </div>
              ))}
            </div>
          ) : filteredInvoices.length === 0 ? (
            <div className="py-20 text-center border-2 border-dashed border-nsp-border rounded-[2.5rem] bg-nsp-card/30">
              <Database size={40} className="mx-auto text-gray-800 mb-4" />
              <p className="text-gray-600 text-[10px] font-black uppercase tracking-widest">{tr("Aucune pièce archivée")}</p>
            </div>
          ) : (
            filteredInvoices.map(inv => (
              <div 
                key={inv.id} 
                onClick={() => setViewingItem({ 
                  id: inv.id,
                  title: inv.title, 
                  url: inv.imageUrl || '', 
                  price: inv.price, 
                  km: inv.km, 
                  date: inv.date 
                })}
                className="bg-[#222326] p-3 rounded-xl border border-nsp-border flex items-center justify-between group hover:border-nsp-primary transition-all active:scale-[0.98] shadow-lg cursor-pointer"
              >
                <div className="flex items-center gap-4 overflow-hidden">
                  <div className="w-14 h-14 rounded-2xl overflow-hidden bg-nsp-input relative shrink-0 flex items-center justify-center border border-white/5">
                    {inv.imageUrl ? (
                      isPDF(inv.imageUrl) ? (
                        <FileText size={24} className="text-red-500" />
                      ) : (
                        <img src={safeBase64ToBlobUrl(inv.imageUrl)} className="w-full h-full object-cover opacity-60 group-hover:opacity-100 transition-opacity" alt={tr("Scan")} referrerPolicy="no-referrer" />
                      )
                    ) : (
                      <div className={`w-full h-full flex items-center justify-center ${inv.type === 'fuel' ? 'text-blue-400' : 'text-nsp-primary'}`}>
                        {inv.type === 'fuel' ? <Fuel size={20}/> : <Wrench size={20}/>}
                      </div>
                    )}
                  </div>
                  <div className="overflow-hidden">
                    <h4 className="text-white font-bold text-sm uppercase truncate tracking-tight">{inv.title}</h4>
                    <p className="text-xs text-gray-300 mt-1">{inv.work && <span className="block text-gray-300 whitespace-pre-line">{inv.work}</span>}{inv.date} • {inv.km.toLocaleString(tr('fr-FR'))} KM{inv.type === 'fuel' && !!inv.volume && ' · ' + inv.volume + ' L'}</p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-white font-black text-sm">{inv.price}€</p>
                  <ChevronRight size={16} className="text-gray-700 ml-auto mt-1" />
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* --- UNIFIED VIEWER (PDF RENDERING ENABLED) --- */}
      {viewingItem && (
        <div className="fixed inset-0 z-[1000] bg-black flex flex-col animate-fade-in overflow-hidden pt-safe-top">
          <header className="flex justify-between items-center p-6 bg-black/80 border-b border-white/10 z-[1001]">
            <button 
              aria-label={tr("Fermer le document")} onClick={() => { setViewingItem(null); setIsZoomed(false); }}
              className="p-3 bg-nsp-input rounded-2xl text-white hover:bg-nsp-primary transition-colors shadow-lg"
            >
              <X size={24}/>
            </button>
            <div className="text-center">
               <h3 className="text-white font-black text-xs uppercase tracking-[0.2em] truncate max-w-[150px]">{viewingItem.title}</h3>
               <p className="text-[9px] text-nsp-primary font-black uppercase mt-1 tracking-widest">{tr("Document archivé")}</p>
            </div>
            <div className="flex gap-2">
              {attachment && !isPDF(viewingItem.url) && (
                <button 
                  onClick={() => setIsZoomed(!isZoomed)} 
                  className={`p-3 rounded-2xl transition-all shadow-lg ${isZoomed ? 'bg-nsp-primary text-white' : 'bg-nsp-input text-white'}`}
                >
                  {isZoomed ? <Minimize2 size={24}/> : <Maximize2 size={24}/>}
                </button>
              )}
              {attachment && <a aria-label={tr("Ouvrir le document")} href={attachment} target="_blank" rel="noopener noreferrer" className="p-3 bg-nsp-input rounded-2xl text-white"><Eye size={24}/></a>}
            </div>
          </header>

          <div className="flex-1 overflow-hidden flex flex-col items-center justify-center bg-[#050505] p-4">
            <div className={`w-full h-full max-w-4xl bg-nsp-card rounded-[3rem] border border-white/10 shadow-2xl relative overflow-hidden transition-all duration-300 ${isZoomed ? 'scale-150 cursor-zoom-out' : 'cursor-zoom-in'}`}
                 onClick={() => attachment && !isPDF(viewingItem.url) && setIsZoomed(!isZoomed)}>
              {!attachment ? <p className="p-8 text-white">{viewingItem.url?tr("Aperçu indisponible."):tr("Aucune photo ni PDF joint à cette fiche.")}</p> : isPDF(viewingItem.url) ? (
                 <div className="w-full h-full bg-black relative flex flex-col items-center justify-center">
                    {isMobile ? (
                      <div className="flex flex-col items-center gap-6 p-10 text-center">
                        <div className="w-24 h-24 bg-red-500/10 rounded-full flex items-center justify-center text-red-500">
                          <FileText size={48} />
                        </div>
                        <div className="space-y-2">
                          <h4 className="text-white font-black text-sm uppercase tracking-widest">{tr("Document PDF")}</h4>
                          <p className="text-gray-500 text-[10px] font-medium leading-relaxed">{tr("Le visionnage direct des PDF peut être limité sur mobile.")}</p>
                        </div>
                        <button 
                          onClick={() => window.open(safeBase64ToBlobUrl(viewingItem.url), '_blank')}
                          className="bg-nsp-primary text-white px-10 py-4 rounded-full text-[11px] font-black uppercase flex items-center gap-3 shadow-2xl active:scale-95 transition-all"
                        >
                          <Eye size={18} /> {tr("Ouvrir le PDF")} </button>
                      </div>
                    ) : (
                      <iframe 
                        src={safeBase64ToBlobUrl(viewingItem.url) + '#toolbar=0&navpanes=0'} 
                        className="w-full h-full border-0"
                        title={tr("PDF Doc")}
                        referrerPolicy="no-referrer"
                      />
                    )}
                    
                    {!isMobile && (
                      <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10">
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            window.open(safeBase64ToBlobUrl(viewingItem.url), '_blank');
                          }}
                          className="bg-nsp-primary text-white px-8 py-3 rounded-full text-[10px] font-black uppercase flex items-center gap-2 shadow-2xl active:scale-95 transition-all"
                        >
                          <Eye size={16} /> {tr("Plein Écran PDF")} </button>
                      </div>
                    )}
                 </div>
              ) : (
                <img 
                  src={safeBase64ToBlobUrl(viewingItem.url)} 
                  className={`w-full h-full ${isZoomed ? 'object-cover' : 'object-contain'}`} 
                  alt={viewingItem.title}
                  referrerPolicy="no-referrer"
                />
              )}
              

            </div>
          </div>

          <div className="p-8 bg-nsp-card/90 backdrop-blur-xl border-t border-white/10 space-y-6 pb-safe-bottom">
               <div className="grid grid-cols-2 gap-4">
                  {viewingItem.price !== undefined && (
                    <div className="bg-nsp-input p-5 rounded-[1.5rem] border border-white/5">
                       <p className="text-[9px] text-gray-500 font-black uppercase mb-1 tracking-widest">{tr("Coût Entretien")}</p>
                       <p className="text-white font-black text-2xl tracking-tighter">{viewingItem.price.toLocaleString(tr('fr-FR'))} €</p>
                    </div>
                  )}
                  {viewingItem.km !== undefined && (
                    <div className="bg-nsp-input p-5 rounded-[1.5rem] border border-white/5">
                       <p className="text-[9px] text-gray-500 font-black uppercase mb-1 tracking-widest">{tr("Relevé KM")}</p>
                       <p className="text-white font-black text-2xl tracking-tighter">{viewingItem.km.toLocaleString(tr('fr-FR'))} KM</p>
                    </div>
                  )}
               </div>
               <div className="flex gap-4">
                  {viewingItem.id ? (
                    <button 
                      onClick={handleDelete}
                      disabled={isDeleting}
                      className="flex-1 bg-red-600/10 text-red-500 p-5 rounded-[2rem] font-black text-[10px] uppercase tracking-widest border border-red-500/20 active:scale-95 transition-all flex items-center justify-center gap-2"
                    >
                      {isDeleting ? <Loader2 size={18} className="animate-spin" /> : <Trash2 size={18} />}
                      {tr("Supprimer")} </button>
                  ) : null}
                  <button onClick={() => setViewingItem(null)} className="flex-1 bg-white/10 text-white p-5 rounded-[2rem] font-black text-[10px] uppercase tracking-widest border border-white/10 active:scale-95 transition-all">
                    {tr("Fermer")} </button>
               </div>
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
            <h3 className="text-xl font-black text-white uppercase tracking-tight mb-2 text-center">{tr("Supprimer l'archivage ?")}</h3>
            <p className="text-gray-400 text-sm font-medium leading-relaxed mb-8 text-center">
              {tr("Voulez-vous vraiment supprimer cet archivage ? Cette action est irréversible.")} </p>
            <div className="flex flex-col gap-3">
              <button onClick={confirmDelete} className="w-full py-4 bg-red-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg">{tr("Supprimer")}</button>
              <button onClick={() => setShowDeleteConfirm(false)} className="w-full py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest text-gray-500 hover:text-white">{tr("Annuler")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
