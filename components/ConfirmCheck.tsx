import {tr,displayLabel,currentLocale,selectLocale} from './clientLocales';
import React, { useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { cloud } from '../services/cloudService';
import { checkLabels, dayInParis } from '../services/prevention.js';

type Props = {
  userId: string;
  carId: string;
  title: string;
  notificationId?: string;
};

export function ConfirmCheck({userId,carId,title,notificationId}:Props) {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  async function confirm(e:React.MouseEvent) {
    e.stopPropagation();
    if (busy) return;
    setBusy(true);
    setError('');
    let timer:ReturnType<typeof setTimeout> | undefined;
    try {
      if (!navigator.onLine || !cloud.isConnected() || cloud.getAuth()?.currentUser?.uid!==userId) throw Error();
      const kind=Object.keys(checkLabels).find(k=>checkLabels[k]===title);
      const now=new Date();
      // Keep a separate receipt so a delayed reminder creation cannot undo a check.
      const write=kind ? cloud.sendNotification({
        id:'done_'+kind+'_'+userId+'_'+carId+'_'+dayInParis(now),
        userId,carId,title,message:'Contrôle confirmé',type:'success',
        date:now.toISOString(),read:true,actionRequired:false,actionDone:true
      }) : notificationId ? cloud.markNotificationAsDone(notificationId) : Promise.reject(Error());
      await Promise.race([write,new Promise((_,reject)=>{timer=setTimeout(reject,12000);})]);
    } catch {
      setError(tr("Validation non confirmée. Vérifiez la connexion puis réessayez."));
    } finally {clearTimeout(timer);setBusy(false);}
  }
  return <div className="flex-1 min-w-0">
    <button type="button" disabled={busy} onClick={confirm} aria-label={(tr("Confirmer ·")+" ")+title}
      className="w-full min-h-[44px] px-3 py-3 bg-emerald-700 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-2 disabled:opacity-60">
      <CheckCircle2 size={17}/>{busy?tr("Enregistrement…"):Object.values(checkLabels).includes(title)?tr("J’ai contrôlé"):tr("Marquer comme effectué")}
    </button>
    {error && <p role="alert" className="text-xs text-red-300 mt-2">{error}</p>}
  </div>;
}
