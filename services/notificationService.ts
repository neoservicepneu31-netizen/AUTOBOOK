
import { Car, Invoice, AppNotification } from '../types';
import { calculateMaintenanceStatus } from './mechanicRules';
import { cloud } from './cloudService';

/**
 * Demande la permission d'envoyer des notifications
 */
export const requestNotificationPermission = async (): Promise<boolean> => {
  if (!("Notification" in window)) {
    console.warn("Les notifications ne sont pas supportées.");
    return false;
  }

  let permission = Notification.permission;
  if (permission === "default") {
    permission = await Notification.requestPermission();
  }

  return permission === "granted";
};

/**
 * Envoie une notification système native
 */
export async function sendLocalNotification(title: string, body: string, tag = 'autobook-test') {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return false;
  try {
    if (navigator.serviceWorker) {
      const reg = await Promise.race([navigator.serviceWorker.ready,
        new Promise<null>(resolve => setTimeout(() => resolve(null), 3000))]);
      if (reg) {
        await reg.showNotification(title, {body, tag});
        return true;
      }
    }
    new Notification(title, {body, tag});
    return true;
  } catch { return false; }
}

export function reminderCalendar(now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//AutoBook//Entretien//FR'];
  for (const [id, label, rule] of [
    ['pneus','Pression des pneus','DAILY;INTERVAL=15'],
    ['huile','Niveau d’huile','MONTHLY'],
    ['frein','Liquide de frein','MONTHLY'],
    ['liquide','Liquide de refroidissement','MONTHLY']
  ]) {
    const start = new Date(now);
    if (id === 'pneus') start.setDate(start.getDate()+15);
    else start.setMonth(start.getMonth()+1, Math.min(28,start.getDate()));
    const day = [start.getFullYear(),start.getMonth()+1,start.getDate()].map(x=>String(x).padStart(2,'0')).join('');
    lines.push('BEGIN:VEVENT','UID:'+id+'@autobook.local','DTSTAMP:'+stamp,
      'DTSTART:'+day+'T090000','DURATION:PT10M','RRULE:FREQ='+rule,
      'SUMMARY:AutoBook - '+label,'BEGIN:VALARM','ACTION:DISPLAY','TRIGGER:PT0S',
      'DESCRIPTION:AutoBook - '+label,'END:VALARM','END:VEVENT');
  }
  return [...lines,'END:VCALENDAR',''].join('\r\n');
}

const busy = new Set<string>();
export async function checkVehicleHealthAndNotify(car: Car, invoices: Invoice[], _email: string, userId: string, notices: AppNotification[] = []) {
  const lock = userId + ':' + car.id;
  if (busy.has(lock)) return;
  busy.add(lock);
  try {
    const health = calculateMaintenanceStatus(car, invoices, notices);
    const jobs = [
      ...health.pendingTasks.map(t => ({id:'task_'+t.id, title:t.label, message:t.basis || 'Entretien à prévoir',
        type:t.severity === 'high' ? 'error' as const : 'warning' as const})),
      ...health.upcomingDeadlines.map(d => ({id:'deadline_'+d.id, title:'Échéance : '+d.label,
        message:'Date limite prévue le '+d.date, type:'info' as const}))
    ];
    const now = new Date().toISOString();
    const missing = jobs.filter(j => !notices.some(n=>n.carId===car.id && n.title===j.title && (!j.id.startsWith('deadline_') || n.message===j.message) && !n.actionDone));
    if (!missing.length) return;
    // The device lock screen is public. Keep vehicle identifiers in the signed-in view.
    void sendLocalNotification('AutoBook', 'Un rappel est disponible dans votre carnet.', 'autobook-reminders');
    await Promise.all(missing.map(j=>cloud.sendNotification({...j,
      id:j.id+'_'+userId+'_'+car.id+'_'+now.slice(0,10), userId, carId:car.id,
      date:now, read:false, actionRequired:true, actionDone:false
    })));
  } catch (error) {
    console.warn('Rappels indisponibles',error);
  } finally { busy.delete(lock); }
}
