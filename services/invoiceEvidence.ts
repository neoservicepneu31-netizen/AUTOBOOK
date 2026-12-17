import type {Invoice,TechnicalSpecs} from '../types';
import {dayInParis,kinds,names,validDay} from './prevention.js';

const text=(v:unknown)=>typeof v==='string'?v.trim().slice(0,200):'';
const list=(v:unknown):string[]=>Array.isArray(v)?v.map(text).filter(Boolean):[];
export function cleanSpecs(value:unknown):TechnicalSpecs {
  const raw=(value && typeof value==='object'?value:{}) as Record<string,unknown>;
  const out:TechnicalSpecs={};
  for(const key of ['tireDimensions','tireBrand','tireModel','oilBrand','oilViscosity','oilQuantity','brakeFluidType','coolantType','batteryRef'] as const){
    if(text(raw[key]))out[key]=text(raw[key]);
  }
  for(const key of ['mechanicalParts','filterRefs'] as const){
    const items=list(raw[key]);
    if(items.length)out[key]=items;
  }
  return out;
}

// Only retain document fields the user can check. Never accept a car ID or a file URL from the model.
export function invoicePlate(value:unknown){
  if(typeof value!=='string')return '';
  const plate=value.trim().toUpperCase().replace(/[ .‐‑–—-]/g,'');
  return /^[A-Z0-9]{4,12}$/.test(plate) && /[0-9]/.test(plate) ? plate : '';
}
export function vehicleMatch(plate:unknown,expected:unknown) {
  const a=invoicePlate(plate),b=invoicePlate(expected);
  return !a||!b ? 'unknown' : a===b ? 'match' : 'different';
}
export function readScan(raw:Record<string,unknown>){
  if(!raw || !['maintenance','fuel'].includes(String(raw.type)))throw Error('Document non identifié');
  const service=raw.type==='maintenance';
  const operations=service?Object.keys(names).filter(k=>Array.isArray(raw.operations)&&raw.operations.includes(k)):[];
  const dates=(raw.nextDates||{}) as Record<string,string>;
  const number=(v:unknown)=>typeof v==='string'||typeof v==='number'?String(v).trim().replace(',','.'):'';
  const km=number(raw.km);
  const decimal=(v:unknown)=>/^\d+(?:\.\d+)?$/.test(number(v))?number(v):'';
  return {
    plate:invoicePlate(raw.plate),
    form:{title:text(raw.title).slice(0,199),date:typeof raw.date==='string'&&validDay(raw.date)?raw.date:'',
      km:/^\d+$/.test(km)?km:'',price:decimal(raw.price),volume:service?'':decimal(raw.volume)},
    type:service?'maintenance' as const:'fuel' as const,
    operations,work:service && typeof raw.work==='string'?raw.work.slice(0,2000):'',
    nextDates:Object.fromEntries(operations.filter(k=>validDay(dates[k])).map(k=>[k,dates[k]])),
    inspectionResult:operations.includes('inspection')&&(raw.inspectionResult==='favorable'||raw.inspectionResult==='unfavorable')?raw.inspectionResult:'unknown',
    detectedSpecs:service?cleanSpecs(raw.specs):{}
  };
}

export function invoiceEvidence(id:string,items:Invoice[],today=dayInParis()){
  return items.filter(i=>i.carId===id && i.type==='maintenance' && validDay(i.date) && i.date<=today)
    .sort((a,b)=>b.date.localeCompare(a.date)||b.km-a.km)
    .map(invoice=>{
      const specs=cleanSpecs(invoice.detectedSpecs);
      const ops=kinds(invoice);
      const tires=ops.includes('tires');
      const fluids=ops.some((op:string)=>['oilChange','coolant','brakes'].includes(op));
      const tyre=[specs.tireBrand,specs.tireModel,specs.tireDimensions].filter(Boolean).join(' ');
      const oil=[specs.oilBrand,specs.oilViscosity,specs.oilQuantity].filter(Boolean).join(' ');
      // Keep original quantities. Suppress only generated summaries of the same line.
      const lines=specs.mechanicalParts||[];
      const keys=new Set(lines.map(line=>normalize(line.replace(/^\d+\s+(?:x\s+)?/i,''))));
      const parts=[
        ...lines,
        ...(specs.filterRefs||[]).filter(ref=>!keys.has(normalize(ref)))
          .map(ref=>/^filtre\b/i.test(ref)?ref:'Filtre · '+ref),
        ...(specs.batteryRef?['Batterie · '+specs.batteryRef]:[]),
        ...(oil?['Huile moteur · '+oil]:[]),
        ...(specs.brakeFluidType?['Liquide de frein · '+specs.brakeFluidType]:[]),
        ...(specs.coolantType?['Liquide de refroidissement · '+specs.coolantType]:[]),
        ...(tyre&&!keys.has(normalize('pneu '+tyre))?['Pneumatiques · '+tyre]:[])
      ];
      return {invoice,specs,parts,tires,fluids,
        tireInfo:tires||!!(specs.tireDimensions||specs.tireBrand||specs.tireModel),
        fluidInfo:fluids||!!(specs.oilBrand||specs.oilViscosity||specs.oilQuantity||specs.brakeFluidType||specs.coolantType)};
    });
}

const normalize=(s:string)=>s.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/\bpneus?\b/g,'pneu').replace(/[^a-z0-9]/g,'');
export function matchesEvidence(query:string,row:ReturnType<typeof invoiceEvidence>[number]){
  const index=normalize([...row.parts,...(row.tireInfo?['pneus pneumatiques']:[]),text(row.invoice.title),typeof row.invoice.work==='string'?row.invoice.work:''].join(' '));
  const numericSize=normalize(row.specs.tireDimensions||'').replace(/(\d{5})z?r(?=\d{2})/g,'$1');
  return query.split(/\s+/).every(word=>index.includes(normalize(word))||numericSize.includes(normalize(word)));
}

export const specLabels={
  tireDimensions:'Dimensions des pneus',tireBrand:'Marque des pneus',tireModel:'Modèle des pneus',
  oilViscosity:'Viscosité de l’huile moteur',oilBrand:'Huile · marque et gamme',oilQuantity:'Quantité d’huile',
  brakeFluidType:'Liquide de frein',coolantType:'Liquide de refroidissement',batteryRef:'Référence batterie'
};
