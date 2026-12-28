import {dayInParis,validDay,shift} from './prevention.js';

export const validKm = km => Number.isSafeInteger(km) && km>=0 && km<=9999999;
export function mileage(car,invoices=[],today=dayInParis()){
  const points=new Map();
  for(const i of invoices){
    if(i.carId===car.id && validDay(i.date) && i.date<=today && validKm(i.km) && i.km>0)
      points.set(i.date,Math.max(i.km,points.get(i.date)||0));
  }
  for(const r of car.readings||[]){
    if(validDay(r.day) && r.day<=today && validKm(r.km))
      points.set(r.day,Math.max(r.km,points.get(r.day)||0));
  }
  const dated=[...points].sort(([a],[b])=>a.localeCompare(b));
  const km=Math.max(validKm(car.initialKm)?car.initialKm:0,...points.values());
  const last=dated.at(-1);
  const day=last && last[1]===km ? last[0] : null;
  const days=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;
  const age=day?days(day,today):Infinity;
  // Avoid extrapolating a single short trip. Prefer a baseline of at least a month.
  const older=day?dated.filter(([d])=>days(d,day)>=7):[];
  const base=older.filter(([d])=>days(d,day)>=30).at(-1)||older.at(-1);
  const consistent=dated.every(([,k],i)=>!i || k>=dated[i-1][1]);
  const rate=base && consistent ? (km-base[1])/days(base[0],day):null;
  const estimate=age>0 && age<=90 && rate!==null && rate<=1000 ? Math.round(km+rate*age):null;
  return {km,day,estimate:validKm(estimate)?estimate:null,due:day?shift(day,0,30):today};
}

export function recordMileage(car,invoices,value,source,today=dayInParis()){
  if(!/^\d{1,7}$/.test(value) || Number(value)<mileage(car,invoices,today).km) return null;
  const readings=(car.readings||[]).filter(r=>r.day!==today).slice(-29);
  return {...car,readings:[...readings,{day:today,km:Number(value),source}]};
}

// Return null for a new baseline, zero for jitter, otherwise metres.
export function segment(a,b){
  if(!a || b.timestamp<=a.timestamp || b.timestamp-a.timestamp>60000)return null;
  const rad=Math.PI/180;
  const h=Math.sin((b.latitude-a.latitude)*rad/2)**2+
    Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin((b.longitude-a.longitude)*rad/2)**2;
  const m=12742000*Math.asin(Math.sqrt(Math.min(1,h)));
  if(m<Math.max(12,a.accuracy+b.accuracy))return 0;
  return m/(b.timestamp-a.timestamp)>0.075?null:m;
}
