import { prevention, kinds, dayInParis, shift, validDay } from './prevention.js';

import type { Invoice, Car, AppNotification } from '../types';

const BASE_RULES = {
  REVISION_KM: 20000,
  REVISION_MONTHS: 12,
  CT_INTERVAL_YEARS: 2,
  TIRE_LIFESPAN_KM: 45000, 
  TIRE_AGE_YEARS: 5,
  TIMING_BELT_KM: 100000,
  TIMING_BELT_YEARS: 6,
  SPARK_PLUGS_KM: 60000,
};

interface MaintenanceStatus {
  status: 'success' | 'warning' | 'critical' | 'neutral';
  message: string;
  nextDeadline: string;
  alerts: string[];
  pendingTasks: {id: string, label: string, severity: 'low' | 'high', basis?: string, notificationId?: string} [];
  upcomingDeadlines: {id: string, label: string, date: string, type: 'CT' | 'REVISION', notificationId?: string} [];
  tireHealth?: {
    mileageSinceChange: number;
    wearPercentage: number;
    lastChangeDate?: string;
    recommendation: string;
  };
  lastCTInvoice?: Invoice;
  allDetectedParts: {name: string, date: string, km: number, ref?: string}[];
  currentKm: number;
  maintenanceCount: number;
  oilStatus: string;
  healthScore: number; // Nouveau: Coefficient de santé (0-100)
  estimatedValue: number; // Nouveau: Estimation de la cote
}

export const calculateMaintenanceStatus = (car: Car, invoices: Invoice[], notifications: AppNotification[] = []): MaintenanceStatus => {
  const today = new Date();
  const alerts: string[] = [];
  const pendingTasks: {id: string, label: string, severity: 'low' | 'high', basis?: string}[] = [];
  const upcomingDeadlines: MaintenanceStatus['upcomingDeadlines'] = [];

  invoices=invoices.filter(i=>i.carId===car.id && validDay(i.date) && i.date<=dayInParis(today));
  const currentKm = Math.max(0, ...[car.initialKm, ...invoices.map(i=>i.km)].filter(Number.isFinite));
  const maintenance = invoices.filter(i=>i.type==='maintenance');
  const plan=prevention(maintenance);
  const tireEvent=plan.find(e=>e.kind==='tires');
  // Only an explicit completion resets each inspection, independently of invoices.
  for (const [id, label, severity] of [
    ['check_tires', 'Vérifier la pression des pneus', 'low'],
    ['check_fluids', 'Vérifier les niveaux (Lave-glace, Refroidissement)', 'low'],
    ['check_brakes', 'Vérifier le niveau du liquide de frein', 'low'],
    ['check_oil', "Vérifier le niveau d'huile moteur", 'low']
  ] as const) {
    const history = notifications.filter(n => n.carId === car.id && n.title === label && n.actionDone);
    const latest = Math.max(...history.map(n => Date.parse((n as AppNotification & {completedAt?: string}).completedAt || n.date)).filter(Number.isFinite));
    const due = new Date(Number.isFinite(latest) ? latest : car.firstRegistrationDate + 'T00:00:00');
    due.setHours(0,0,0,0);
    if (id === 'check_tires' && tireEvent && (!Number.isFinite(latest) || dayInParis(new Date(latest))<tireEvent.due)) {
      due.setTime(new Date(tireEvent.due+'T00:00:00').getTime());
    } else if (id === 'check_tires') due.setDate(due.getDate()+15);
    else {
      const day = due.getDate();
      due.setMonth(due.getMonth()+2, 0);
      due.setDate(Math.min(day,due.getDate()));
    }
    if (today >= due) pendingTasks.push({ id, label, severity,
      basis: (id === 'check_tires' ? (tireEvent?'Montage du '+tireEvent.invoice.date:'Tous les 15 jours') : 'Chaque mois') + ' · Validez après contrôle.' });
  }

  const make = car.name.split(' ')[0].toUpperCase();
  let maintenanceIntervalKm = BASE_RULES.REVISION_KM;
  
  if (['RENAULT', 'PEUGEOT', 'CITROEN'].includes(make)) maintenanceIntervalKm = 20000;
  if (['BMW', 'AUDI', 'MERCEDES', 'PORSCHE'].includes(make)) maintenanceIntervalKm = 30000;
  if (car.fuelType === 'electrique') maintenanceIntervalKm = 30000;

  // --- 1. CALCUL DU SCORE DE SANTÉ (COEFFICIENT IA) ---
  let healthScore = 100;

  // Impact de l'âge (pénalité de base 2% par an)
  const carAgeYears = validDay(car.firstRegistrationDate) ? Math.max(0, (today.getTime() - new Date(car.firstRegistrationDate).getTime()) / (1000 * 60 * 60 * 24 * 365)) : 0;
  healthScore -= Math.min(20, carAgeYears * 2);

  // Impact du kilométrage élevé
  if (currentKm > 100000) healthScore -= 5;
  if (currentKm > 200000) healthScore -= 10;

  // Impact entretien (Révision)
  const oil=plan.find(e=>e.kind==='oilChange');
  const lastRevision=oil?.invoice as Invoice|undefined;
  for (const e of plan) {
    if (e.kind==='tires'||e.kind==='inspection'||e.alert>dayInParis(today)) continue;
    if (e.due>dayInParis(today)) upcomingDeadlines.push({id:e.kind+'_'+e.due,label:e.label,date:e.due.split('-').reverse().join('/'),type:'REVISION'});
    else if (e.kind!=='oilChange') pendingTasks.push({id:e.kind+'_'+e.due,label:e.label+' · '+e.due,severity:'low',basis:'Échéance indiquée sur la facture'});
  }

  let oilStatus = car.fuelType==='electrique' ? 'Électrique' : 'Vidange non documentée';
  if (lastRevision) {
    const revDate = new Date(lastRevision.date);
    const kmSinceRevision = Number.isFinite(lastRevision.km) ? Math.max(0,currentKm-lastRevision.km) : 0;
    if (oil!.due <= dayInParis(today) || kmSinceRevision >= maintenanceIntervalKm) {
      oilStatus = 'Vidange à prévoir';
      const index = upcomingDeadlines.findIndex(d=>d.id==='oilChange_'+oil!.due);
      if(index>=0) upcomingDeadlines.splice(index,1);
      healthScore -= 15;
      alerts.push("REVISION_DUE");
      pendingTasks.push({
        id: 'rev_due_'+oil!.due, 
        label: 'Vidange '+make+' · '+oil!.due,
        severity: 'high',
        basis: `Dernière faite le ${revDate.toLocaleDateString()} (${kmSinceRevision.toLocaleString()} km parcourus)`
      });
    } else {
      oilStatus = oil!.alert<=dayInParis(today) ? 'Vidange bientôt due' : 'Vidange enregistrée';
      healthScore += 5;
    }
  } else if (car.fuelType!=='electrique') {
    healthScore -= 20; // Historique incomplet
  }

  // Impact Pneus
  const lastTireChange=tireEvent?.invoice;
  let wearPercentage = 0;
  let mileageSinceChange = lastTireChange && Number.isFinite(lastTireChange.km) ? Math.max(0,currentKm-lastTireChange.km) : 0;
  wearPercentage = Math.min(100, Math.round((mileageSinceChange / BASE_RULES.TIRE_LIFESPAN_KM) * 100));

  if (wearPercentage > 80) healthScore -= 10;

  // Impact Contrôle Technique
  const ct=plan.find(e=>e.kind==='inspection');
  const lastCT=ct?.invoice;
  const first=validDay(car.firstRegistrationDate)?shift(car.firstRegistrationDate,48):null;
  const ctDue=ct?.due||first;
  const ctLabel=ct?.label||'Premier contrôle technique';
  const dateCT=ctDue?ctDue.split('-').reverse().join('/'):'À vérifier';
  if (!ct || ct.estimate) {
    if (!ctDue || ctDue<=dayInParis(today) || ct?.estimate)
      pendingTasks.push({id:'ct_verify_'+(ctDue||'unknown'),label:'Contrôle technique · vérifier le procès-verbal',severity:'low',basis:'Validité à confirmer sur le document.'});
  }
  if (ctDue && ctDue<=dayInParis(today) && ct && !ct.estimate) {
    healthScore-=30;
    alerts.push('CT_EXPIRED');
    pendingTasks.push({id:'ct_crit_'+ctDue,label:'Contrôle technique à renouveler · '+dateCT,severity:'high',basis:'Échéance du '+dateCT});
  } else if (ctDue && ctDue>dayInParis(today) && shift(ctDue,0,-30)<=dayInParis(today)) {
    upcomingDeadlines.push({id:'ct_soon_'+ctDue,label:ctLabel,date:dateCT,type:'CT'});
  }

  // Impact Courroie de Distribution
  const lastTimingBelt = maintenance
    .filter(i => kinds(i).includes('belt'))
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())[0];

  const timingBeltIntervalKm = car.specs?.timingBeltIntervalKm || BASE_RULES.TIMING_BELT_KM;
  const timingBeltIntervalYears = car.specs?.timingBeltIntervalYears || BASE_RULES.TIMING_BELT_YEARS;

  if (lastTimingBelt) {
    const kmSinceBelt = currentKm - lastTimingBelt.km;
    const yearsSinceBelt = (today.getTime() - new Date(lastTimingBelt.date).getTime()) / (1000 * 60 * 60 * 24 * 365);
    
    if (kmSinceBelt >= timingBeltIntervalKm || yearsSinceBelt >= timingBeltIntervalYears) {
      healthScore -= 25;
      pendingTasks.push({
        id: 'belt_due',
        label: 'Remplacement Courroie de Distribution',
        severity: 'high',
        basis: `Dernier remplacement : ${kmSinceBelt.toLocaleString()} km / ${Math.round(yearsSinceBelt)} ans`
      });
    }
  } else if (car.fuelType!=='electrique' && (currentKm >= timingBeltIntervalKm || carAgeYears >= timingBeltIntervalYears)) {
    healthScore -= 20;
    pendingTasks.push({
      id: 'belt_missing',
      label: 'Vérifier Courroie de Distribution',
      severity: 'high',
      basis: 'Aucun historique trouvé. Risque de casse moteur.'
    });
  }

  // Plafonnement du score
  healthScore = Math.max(0, Math.min(100, Math.round(healthScore)));

  // --- 2. ESTIMATION DE LA COTE ARGUS (SIMULÉE) ---
  // Algorithme simplifié : Base 25000€ - 15% par an - 0.10€ par km
  let estimatedValue = 25000;
  if (['BMW', 'AUDI', 'MERCEDES', 'PORSCHE'].includes(make)) estimatedValue = 45000;
  if (['RENAULT', 'PEUGEOT', 'CITROEN', 'DACIA'].includes(make)) estimatedValue = 18000;

  // Dépréciation annuelle
  const depreciationFactor = Math.pow(0.85, carAgeYears);
  estimatedValue = estimatedValue * depreciationFactor;

  // Dépréciation kilométrique
  estimatedValue -= currentKm * 0.05;

  // Bonus Santé IA
  const healthBonus = (healthScore - 50) * 100; // Un score de 100 donne +5000€, un score de 0 donne -5000€
  estimatedValue += healthBonus;

  estimatedValue = Math.max(500, Math.round(estimatedValue / 100) * 100);

  // --- 3. AGRÉGATION DES PIÈCES IA ---
  const allDetectedParts: {name: string, date: string, km: number, ref?: string}[] = [];
  maintenance.forEach(inv => {
    if (inv.detectedSpecs) {
      if (Array.isArray(inv.detectedSpecs.mechanicalParts)) {
        inv.detectedSpecs.mechanicalParts.forEach(p => allDetectedParts.push({ name: p, date: inv.date, km: inv.km }));
      }
      if (Array.isArray(inv.detectedSpecs.filterRefs)) {
        inv.detectedSpecs.filterRefs.forEach(f => allDetectedParts.push({ name: 'Filtre', ref: f, date: inv.date, km: inv.km }));
      }
      if (inv.detectedSpecs.oilViscosity) {
        allDetectedParts.push({ name: 'Huile Moteur', ref: inv.detectedSpecs.oilViscosity, date: inv.date, km: inv.km });
      }
      if (inv.detectedSpecs.batteryRef) {
        allDetectedParts.push({ name: 'Batterie', ref: inv.detectedSpecs.batteryRef, date: inv.date, km: inv.km });
      }
    }
  });

  const filteredPendingTasks = pendingTasks.map(task => {
    const relevantNotif = notifications.find(n => n.carId === car.id && n.title === task.label && !n.actionDone);
    return relevantNotif ? { ...task, notificationId: relevantNotif.id } : task;
  }).filter(task => {
    if (task.id.startsWith("check_")) return true;
    const doneNotif = notifications.find(n => n.carId === car.id && n.title === task.label && n.actionDone);
    return !doneNotif;
  });

  const filteredUpcomingDeadlines = upcomingDeadlines.map(deadline => {
    const relevantNotif = notifications.find(n => n.carId === car.id && n.title.includes(deadline.label) && n.message.includes(deadline.date) && !n.actionDone);
    return relevantNotif ? { ...deadline, notificationId: relevantNotif.id } : deadline;
  }).filter(deadline => {
    const doneNotif = notifications.find(n => n.carId === car.id && n.title.includes(deadline.label) && n.message.includes(deadline.date) && n.actionDone);
    return !doneNotif;
  });

  let status: MaintenanceStatus['status'] = 'success';
  let message = 'Aucune échéance connue à ce jour.';

  if (filteredPendingTasks.some(t => t.severity === 'high')) {
    status = 'critical';
    message = 'Une échéance ou un seuil kilométrique demande votre attention.';
  } else if (filteredPendingTasks.length > 0 || filteredUpcomingDeadlines.length > 0) {
    status = 'warning';
    message = filteredPendingTasks.length ? 'Contrôles à effectuer ou à confirmer.' : 'Des échéances approchent.';
  }
  if (!oil && car.fuelType!=='electrique') {
    if(status==='success') status='neutral';
    message += ' Aucune vidange identifiée. Vérifiez votre historique.';
  }

  return { 
    status, 
    message, 
    nextDeadline: (!ct&&ctDue&&ctDue<=dayInParis(today))?'À vérifier':dateCT+(ct?.estimate?' (à confirmer)':''), 
    alerts,
    pendingTasks: filteredPendingTasks,
    upcomingDeadlines: filteredUpcomingDeadlines,
    tireHealth: {
      mileageSinceChange,
      wearPercentage,
      lastChangeDate: lastTireChange?.date,
      recommendation: 'Usure réelle à contrôler sur le véhicule.'
    },
    lastCTInvoice: lastCT,
    allDetectedParts,
    currentKm, maintenanceCount: maintenance.length, oilStatus,
    healthScore,
    estimatedValue
  };
};

