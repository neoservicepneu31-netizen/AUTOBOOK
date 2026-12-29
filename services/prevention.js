// Calendar days, independent of DST and of the browser's locale.
export const dayInParis=(date=new Date())=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris'}).format(date);
export function validDay(s) {
  return typeof s==='string' && /^\d{4}-\d\d-\d\d$/.test(s) && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10)===s;
}
export function shift(day,months,days=0) {
  const d=new Date(day+'T12:00:00Z');
  const n=d.getUTCDate();
  d.setUTCMonth(d.getUTCMonth()+months+1,0);
  d.setUTCDate(Math.min(n,d.getUTCDate())+days);
  return d.toISOString().slice(0,10);
}
export const names={oilChange:'Vidange moteur',inspection:'Contrôle technique',tires:'Montage de pneus',brakes:'Liquide de frein',coolant:'Liquide de refroidissement',belt:'Distribution',other:'Autre intervention'};
export function kinds(inv) {
  if(inv.type==='fuel')return [];
  if(Array.isArray(inv.operations))return [...new Set(inv.operations.filter(k=>Object.hasOwn(names,k)))];
  const text=[inv.title,...(Array.isArray(inv.detectedSpecs?.mechanicalParts)?inv.detectedSpecs.mechanicalParts:[])].join(' ').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
  if(/devis|prevoir|non effectue|recommande|pre[- ]?controle|contre[- ]?visite/.test(text))return [];
  const found=[];
  if(/\bvidange\b(?!\s+(?:de (?:la )?)?(?:boite|pont|transmission|circuit|liquide|frein))|remplacement (?:de l.)?huile moteur/.test(text))found.push('oilChange');
  if(/\b(?:controle technique|visite technique|ct)\b/.test(text))found.push('inspection');
  if(/\b(?:montage|changement|remplacement|pose)\b.{0,32}\bpneu|\bpneu\w*\b.{0,25}\b(?:montage|poses|remplaces)\b/.test(text))found.push('tires');
  if(/(?:kit|courroie) (?:de )?distribution/.test(text))found.push('belt');
  return found;
}
export function prevention(invoices,day=dayInParis()) {
  const rows=invoices.filter(i=>i.type==='maintenance'&&validDay(i.date)&&i.date<=day).sort((a,b)=>b.date.localeCompare(a.date)||String(b.id).localeCompare(String(a.id)));
  const plan=[];
  const add=(kind,inv,due,lead,label,estimate=false)=>{
    if(!validDay(due))return;
    plan.push({kind,invoice:inv,due,alert:shift(due,0,-lead),label,estimate});
  };
  for (const kind of Object.keys(names)) {
    const inv=rows.find(i=>kinds(i).includes(kind));
    if(!inv)continue;
    const explicit=validDay(inv.nextDates?.[kind]) && inv.nextDates[kind]>inv.date ? inv.nextDates[kind]:null;
    if(kind==='oilChange')add(kind,inv,explicit||shift(inv.date,12),15,'Vidange moteur');
    else if(kind==='tires')add(kind,inv,shift(inv.date,1),0,'Pression des pneus');
    else if(kind==='inspection'){
      if(explicit)add(kind,inv,explicit,30,'Contrôle technique');
      else if(inv.inspectionResult==='unfavorable'||/défavorable|contre[- ]visite/i.test(inv.title))add(kind,inv,inv.date,0,'Vérifier le procès-verbal et la contre-visite',true);
      else add(kind,inv,shift(inv.date,24),30,'Contrôle technique',inv.inspectionResult!=='favorable');
    } else if(explicit)add(kind,inv,explicit,15,names[kind]);
    else if(hasMileageLimit({kind,invoice:inv}))
      plan.push({kind,invoice:inv,label:names[kind],kmOnly:true,estimate:false,alert:null,due:null});
  }
  return plan.sort((a,b)=>(a.alert||'~').localeCompare(b.alert||'~'));
}

export const checkLabels = {
  check_tires:'Vérifier la pression des pneus',
  check_fluids:'Vérifier les niveaux (Lave-glace, Refroidissement)',
  check_brakes:'Vérifier le niveau du liquide de frein',
  check_oil:"Vérifier le niveau d'huile moteur"
};

export function checkSchedule(car, events, notices) {
  const tires=events.find(e=>e.kind==='tires');
  return Object.entries(checkLabels).map(([id,label])=>{
    const latest=notices.filter(n=>n.carId===car.id && n.title===label && n.actionDone)
      .map(n=>Date.parse(n.completedAt || n.date)).filter(Number.isFinite)
      .reduce((a,b)=>Math.max(a,b),-Infinity);
    const last=Number.isFinite(latest)?dayInParis(new Date(latest)):null;
    const base=last || (validDay(car.firstRegistrationDate)?car.firstRegistrationDate:null);
    const pressure=id==='check_tires';
    const afterMount=pressure && tires && (!last || last<tires.invoice.date);
    const due=afterMount ? tires.due : !base ? null : pressure ? shift(base,0,15) : shift(base,1);
    return {id,label,last,due,basis:afterMount?'Montage du '+tires.invoice.date:pressure?'Tous les 15 jours':'Chaque mois'};
  });
}

export const pushChecks={...checkLabels,check_odometer:'Relever le kilométrage du véhicule'};
// Share the same confirmed mileage and service interval across UI and push.
export function oilThreshold(car,invoices,oil,day=dayInParis()){
  const valid=k=>Number.isSafeInteger(k)&&k>=0&&k<=9999999;
  const values=[car.initialKm];
  for(const r of car.readings||[]) if(validDay(r.day)&&r.day<=day) values.push(r.km);
  for(const i of invoices) if(i.carId===car.id&&validDay(i.date)&&i.date<=day) values.push(i.km);
  const km=Math.max(0,...values.filter(valid));
  const make=(car.name||'').trim().split(/\s+/)[0].toUpperCase();
  const interval=car.specs?.maintenanceIntervalKm;
  const fallback=['BMW','AUDI','MERCEDES','PORSCHE'].includes(make)?30000:20000;
  const base=oil?.invoice.km;
  const stated=oil?.invoice.nextKm?.oilChange;
  const target=valid(stated)&&stated>base?stated:valid(base)&&base>0&&car.fuelType!=='electrique'
    ?base+(valid(interval)&&interval>0?interval:fallback):null;
  return {km,target,reached:target!==null&&km>=target};
}

function hasMileageLimit(event){
  const limit=event.invoice.nextKm?.[event.kind];
  return ['belt','brakes','coolant'].includes(event.kind) && Number.isSafeInteger(limit)
    && limit>event.invoice.km && limit<=9999999;
}
export function reachedKm(event,km){
  return hasMileageLimit(event) && km>=event.invoice.nextKm[event.kind];
}
export function pushPlan(cars,invoices,notices) {
  return cars.map(car=>{
    const plan=prevention(invoices.filter(i=>i.carId===car.id));
    const today=dayInParis();
    const meter=oilThreshold(car,invoices,plan.find(e=>e.kind==='oilChange'),today);
    const events=plan.filter(e=>!e.kmOnly||reachedKm(e,meter.km)).map(e=>{
      if(e.kmOnly)return {kind:e.kind,kmReached:true,kmOnly:true,anchor:e.invoice.date};
      const {kind,alert,due}=e;
      if(due>today && (kind==='oilChange'?meter.reached:reachedKm(e,meter.km)))
        return {kind,alert:today,due,kmReached:true};
      return {kind,alert,due};
    });
    if (!Array.isArray(notices)) return {car:String(car.id),events};
    const checks=checkSchedule(car,plan,notices).filter(c=>c.due).map(({id,due})=>({kind:id,due}));
    const reading=car.readings?.at(-1);
    if(validDay(reading?.day)) checks.unshift({kind:'check_odometer',due:shift(reading.day,0,30)});
    return {car:String(car.id),events,checks};
  });
}
