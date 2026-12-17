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
  }
  return plan.sort((a,b)=>a.alert.localeCompare(b.alert));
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

export function pushPlan(cars,invoices,notices) {
  return cars.map(car=>{
    const plan=prevention(invoices.filter(i=>i.carId===car.id));
    const events=plan.map(({kind,alert,due})=>({kind,alert,due}));
    if (!Array.isArray(notices)) return {car:String(car.id),events};
    const checks=checkSchedule(car,plan,notices).filter(c=>c.due).map(({id,due})=>({kind:id,due}));
    return {car:String(car.id),events,checks};
  });
}
