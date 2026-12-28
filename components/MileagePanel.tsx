import React,{useEffect,useState} from 'react';
import {Camera,Gauge,ChevronDown,Navigation} from 'lucide-react';
import type {Car,Invoice} from '../types';
import {PhotoPicker} from './PhotoPicker';
import {currentLocale} from './clientLocales';
import {scanMileage} from '../services/geminiService';
import {dayInParis,oilThreshold,prevention} from '../services/prevention.js';
import {mileage,recordMileage,segment,validKm} from '../services/mileage.js';

const t=(fr:string,en:string,es:string)=>currentLocale()==='fr'?fr:currentLocale()==='es'?es:en;
const btn='rounded-xl bg-white/10 px-4 py-3 font-semibold disabled:opacity-50';
const date=(day:string)=>new Date(day+'T12:00Z').toLocaleDateString(currentLocale(),{timeZone:'Europe/Paris'});
function Trip({device,onCheck}:{device:string;onCheck:()=>void}){
  const [choice,choose]=useState(()=>{try{return localStorage.getItem(device)}catch{return null}});
  const [active,start]=useState(false);
  const [distance,measure]=useState(0);
  const [error,fail]=useState(false);
  useEffect(()=>{
    if(!active)return;
    let last:any=null,id:number|undefined,closed=false;
    const stop=()=>{if(!closed){fail(true);start(false)}};
    const hide=()=>{if(document.hidden)start(false)};
    document.addEventListener('visibilitychange',hide);
    try{
      id=navigator.geolocation.watchPosition(({coords,timestamp})=>{
        if(closed||document.hidden||coords.accuracy>35)return;
        const p={latitude:coords.latitude,longitude:coords.longitude,accuracy:coords.accuracy,timestamp};
        const m=segment(last,p);
        if(m!==0)last=p;
        if(m)measure(x=>x+m);
      },stop,{enableHighAccuracy:true,maximumAge:0,timeout:30000});
    }catch{stop()}
    return ()=>{closed=true;document.removeEventListener('visibilitychange',hide);if(id!==undefined)navigator.geolocation.clearWatch(id)};
  },[active]);
  return <div className="space-y-2 border-t border-white/10 pt-4">
    <strong className="flex items-center gap-2"><Navigation size={16}/>{t('Mesurer mes trajets par GPS ?','Measure trips with GPS?','¿Medir trayectos por GPS?')}</strong>
    <p>{t('Uniquement sur cet écran, après démarrage. Aucune position enregistrée.','Only on this screen after starting. No locations saved.','Solo en esta pantalla tras iniciar. Sin guardar ubicaciones.')}</p>
    <div className="flex gap-2">{['yes','no'].map(v=><button key={v} aria-pressed={choice===v} className={btn+' aria-pressed:ring-2 ring-red-400'} onClick={()=>{
      choose(v);fail(false);if(v==='no'){start(false);measure(0)}
      try{localStorage.setItem(device,v)}catch{}
    }}>{v==='yes'?t('Oui','Yes','Sí'):t('Non','No','No')}</button>)}</div>
    {choice==='yes'&&<>
      <button className={btn} onClick={()=>{if(!active){measure(0);fail(false)}start(!active)}}>{active?t('Arrêter','Stop','Detener'):t('Démarrer un trajet','Start trip','Iniciar trayecto')}</button>
      {!active&&distance>0&&<button type="button" className={btn} onClick={onCheck}>{t('Vérifier le compteur après ce trajet','Check odometer after this trip','Verificar el contador tras el trayecto')}</button>}
      <p role="status">{error?t('GPS indisponible. Vérifiez les autorisations.','GPS unavailable. Check permissions.','GPS no disponible. Revisa los permisos.'):t('Trajet séparé du compteur','Trip separate from odometer','Trayecto separado del contador')+' · '+(distance/1000).toLocaleString(currentLocale(),{minimumFractionDigits:2,maximumFractionDigits:2})+' km'}</p>
    </>}
  </div>
}

export function MileagePanel({car,invoices,onSave}:{car:Car;invoices:Invoice[];onSave:(car:Car)=>void}){
  const [open,toggle]=useState(false),[value,set]=useState(''),[msg,say]=useState('');
  const [busy,wait]=useState(false),[photo,scan]=useState(false);
  const [today,refresh]=useState(()=>dayInParis());
  useEffect(()=>{const timer=setInterval(()=>refresh(dayInParis()),60000);return ()=>clearInterval(timer)},[]);
  const {km,estimate,day,due}=mileage(car,invoices,today);
  const oil=prevention(invoices.filter(i=>i.carId===car.id),today).find(e=>e.kind==='oilChange');
  const {target,reached}=oilThreshold(car,invoices,oil,today);
  const input=React.useRef<HTMLInputElement>(null);
  const fmt=(n:number)=>n.toLocaleString(currentLocale())+' km';
  const label=t('Photographier le compteur','Scan odometer','Fotografiar el contador');
  async function read(file:File){
    wait(true);set('');scan(false);say(t('Lecture…','Reading…','Leyendo…'));
    try{
      const k=await scanMileage(file);
      if(!validKm(k))throw Error();
      scan(true);set(String(k));say(t('Vérifiez le chiffre avant de confirmer.','Check the reading before saving.','Comprueba el valor antes de guardar.'));
    }catch{say(t('Lecture impossible. Saisissez les kilomètres.','Unable to read. Enter kilometres.','No se pudo leer. Introduce los kilómetros.'))}
    finally{wait(false)}
  }
  async function save(){
    const updated=recordMileage(car,invoices,value,photo?'photo':'manual');
    if(!updated){say(t('Minimum','Minimum','Mínimo')+' · '+fmt(km));return}
    wait(true);
    try{await onSave(updated);refresh(dayInParis());set('');scan(false);say(t('Relevé enregistré','Reading saved','Lectura guardada'))}
    catch{say(t('Enregistrement non confirmé. Réessayez.','Save not confirmed. Retry.','Guardado sin confirmar. Reintenta.'))}
    finally{wait(false)}
  }
  return <section className="rounded-3xl bg-[#222326] text-sm text-gray-300 border border-white/10 p-4">
    <button className="w-full text-left space-y-2" aria-expanded={open} onClick={()=>toggle(!open)}>
      <span className="flex items-center gap-2 text-white font-bold"><Gauge className="text-red-400" size={18}/>{t('Kilométrage','Mileage','Kilometraje')}<ChevronDown className="ml-auto" size={16}/></span>
      <span className="block text-white text-2xl font-bold">{estimate!==null?'≈ ':''}{fmt(estimate??km)}</span>
      {estimate!==null&&<span className="block text-xs">{t('Estimation · dernier relevé','Estimate · last reading','Estimación · última lectura')} {fmt(km)}</span>}
      {day&&<span className="block text-xs">{t('Relevé du','Recorded on','Lectura del')} {date(day)}</span>}
      <span className="block font-semibold text-red-300">{due<=today?t('Relevé demandé · photo ou saisie','Reading due · photo or manual','Lectura pendiente · foto o manual'):t('Mettre à jour · GPS','Update · GPS','Actualizar · GPS')}</span>
    </button>
    {oil&&target!==null&&<div className="mt-3 border-t border-white/10 pt-3 space-y-1">
      <strong className="text-white">{t('Vidange moteur','Engine oil change','Cambio de aceite')}</strong>
      <p>{date(oil.due)} {t('ou','or','o')} {fmt(target)}</p>
      <p className="text-xs">{t('Au premier seuil atteint. Intervalle indicatif à vérifier dans le carnet constructeur.','Whichever comes first. Check the interval in your service manual.','Lo que ocurra primero. Verifica el intervalo en el manual.')}</p>
      {(reached||oil.due<=today)?<p className="text-red-300">{t('Vidange à prévoir','Oil change due','Cambio pendiente')}</p>:
       estimate!==null&&estimate>=target?<p className="text-amber-200">{t('Seuil estimé atteint. Confirmez le compteur.','Estimated limit reached. Confirm odometer.','Límite estimado alcanzado. Confirma la lectura.')}</p>:null}
    </div>}
    {open&&<div className="mt-4 space-y-3 text-xs">
      {due>today&&<p>{t('Prochain rappel','Next reminder','Próximo aviso')} · {date(due)}</p>}
      {estimate===null&&<p>{t('Estimation entre deux relevés à partir de 7 jours d’historique cohérent. Actualisez après 90 jours.','Estimates need 7 days of consistent readings. Update after 90 days.','Se necesitan 7 días de datos coherentes. Actualiza tras 90 días.')}</p>}
      <p>{t('La photo choisie sera envoyée à Google Gemini pour lecture. AutoBook conserve uniquement le relevé confirmé.','Selected photos go to Google Gemini for reading. AutoBook saves only confirmed readings.','La foto se envía a Google Gemini. AutoBook solo guarda la lectura confirmada.')}</p>
      <div className={'relative isolate flex gap-2 items-center justify-center '+btn}><Camera size={16}/>{label}<PhotoPicker label={label} disabled={busy} onFile={read}/></div>
      <label className="block">{t('Compteur total du jour (km)','Total odometer today (km)','Kilometraje total de hoy (km)')}
        <input ref={input} className="block w-full bg-black/40 text-white rounded-xl p-3 mt-1 text-base" disabled={busy} inputMode="numeric" value={value} onChange={e=>{set(e.target.value.trim());scan(false);say('')}}/>
      </label>
      <p role="status" className="text-amber-200">{msg}</p>
      <button className="w-full py-3 rounded-xl font-bold bg-nsp-primary text-white disabled:opacity-50" disabled={busy||!/^\d{1,7}$/.test(value)} onClick={save}>{t('Confirmer le relevé','Confirm reading','Confirmar lectura')}</button>
      <div key={car.id}><Trip onCheck={()=>{say(t('Saisissez le kilométrage total affiché au tableau de bord.','Enter the total odometer reading.','Introduce el kilometraje total del vehículo.'));input.current?.focus()}} device={'ab:gps:'+car.ownerId+':'+car.id}/></div>
    </div>}
  </section>
}
