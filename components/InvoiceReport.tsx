import React from 'react';
import type {Invoice} from '../types';
import {invoiceEvidence,specLabels,matchesEvidence} from '../services/invoiceEvidence';
import {safeBase64ToBlobUrl} from '../services/geminiService';
import {FileText} from 'lucide-react';

type Props={carId:string;invoices:Invoice[];section:'tires'|'fluids'|'parts'|'health';open:(i:Invoice)=>void};
export function InvoiceReport({carId,invoices,section,open}:Props){
  const [query,setQuery]=React.useState('');
  const history=React.useMemo(()=>invoiceEvidence(carId,invoices),[carId,invoices]);
  const rows=history.filter(r=>section==='tires'?r.tireInfo:
    section==='fluids'?r.fluidInfo:section==='parts'?matchesEvidence(query,r):true);
  const fields: (keyof typeof specLabels)[]=section==='tires'?['tireBrand','tireModel','tireDimensions']:
    section==='fluids'?['oilViscosity','oilBrand','oilQuantity','brakeFluidType','coolantType']:[];
  return <section className="space-y-3 text-white text-sm">
    <h3 className="font-bold">{section==='health'?'Historique d’entretien':'D’après vos justificatifs'}</h3>
    {section==='parts' && <label className="block text-xs text-gray-300">Nom, marque, dimension ou référence
      <input type="search" value={query} onChange={e=>setQuery(e.target.value)}
        className="mt-2 block w-full rounded-xl bg-black/40 text-white text-base px-3 py-3"
        placeholder="Ex. Michelin, 5W30, filtre…"/>
    </label>}
    {section==='tires' && <p className="text-xs text-gray-300">Du plus récent au plus ancien. Les factures décrivent les pneus facturés. Vérifiez l’essieu et la date du montage.</p>}
    {!rows.length && <p className="text-gray-300">{query?'Aucun justificatif correspondant.':'Aucune information enregistrée pour cette rubrique.'}</p>}
    {rows.map(({invoice,specs,parts,tires,fluids})=>{
      const thumb=invoice.imageUrl && !/application\/pdf|^JVBER/.test(invoice.imageUrl)?safeBase64ToBlobUrl(invoice.imageUrl):'';
      return <article key={invoice.id} className="rounded-2xl bg-nsp-input p-4 space-y-3 break-words">
        <p className="text-xs text-gray-300">{invoice.date.split('-').reverse().join('/')} · {invoice.km.toLocaleString('fr-FR')} km</p>
        <strong className="block">{invoice.title}</strong>
        {section==='tires' && <p className="text-xs text-gray-300">{tires?'Montage enregistré':'Montage non confirmé'}</p>}
        {fields.map(key=>{
          const value=specs[key];
          if(!value && !(section==='tires' && key!=='tireModel') &&
            !(section==='fluids' && key==='oilViscosity' && invoice.operations?.includes('oilChange')))return null;
          return <div key={key}><p className="text-gray-300 text-xs">{specLabels[key]}</p>
            <p className="font-semibold">{value||'Non renseigné'}</p></div>;
        })}
        {section==='fluids' && fluids && !fields.some(key=>specs[key]) && <p>Fluide non précisé sur la fiche.</p>}
        {section==='parts' && (parts.length?<ul className="list-disc pl-4 space-y-2">{parts.map((p,i)=><li key={i}>{p}</li>)}</ul>:<p className="text-gray-300">Aucune référence extraite. Consultez le justificatif.</p>)}
        {(section==='health'||section==='parts') && typeof invoice.work==='string' && <p className="whitespace-pre-line">{invoice.work}</p>}
        <button className="flex items-center gap-3 text-sm text-red-300 font-bold min-h-11" onClick={()=>open(invoice)}>
          {thumb?<img src={thumb} className="w-10 h-12 rounded object-cover" alt=""/>:<FileText size={18}/>}
          {invoice.imageUrl?'Voir le justificatif':'Voir les détails · sans scan'}
        </button>
      </article>;
    })}
  </section>;
}
