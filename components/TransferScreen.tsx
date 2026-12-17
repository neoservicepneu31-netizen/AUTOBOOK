import React,{useState} from 'react';
import {ArrowLeft,ArrowRight,FileCheck2,LockKeyhole} from 'lucide-react';
import type {Car} from '../types';
import {cloud} from '../services/cloudService';

export type Offer={id:string;carId:string;name:string;plateEnd:string;registration:boolean;insurance:boolean;expiresAt:number};
type Props={car?:Car;count:number;offers:Offer[];ready:boolean;back:()=>void;done:(message:string)=>void};
const primary='w-full rounded-2xl bg-red-600 px-4 py-4 font-bold text-white disabled:opacity-40';
const secondary='w-full rounded-2xl border border-white/20 p-3 text-white disabled:opacity-40';
const box='rounded-2xl border border-white/10 bg-[#1e1e1e] p-5 space-y-4';
const date=(v:number)=>new Date(v).toLocaleString('fr-FR',{dateStyle:'short',timeStyle:'short'});
export function TransferScreen({car,count,offers,ready,back,done}:Props){
  const [email,setEmail]=useState('');
  const [registration,setRegistration]=useState(false);
  const [insurance,setInsurance]=useState(false);
  const [reviewed,setReviewed]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const send=async(input:Record<string,unknown>,question:string,success:string)=>{
    if(busy||!window.confirm(question))return;
    setBusy(true);setError('');
    try{
      const response=await cloud.transfer(input);
      done(response.remindersPending?success+' Le vendeur doit rouvrir AutoBook pour actualiser ses rappels.':success);
    }
    catch(e){setError(e instanceof Error && e.name==='Error'?e.message:'Résultat non confirmé. Vérifiez le garage avant de réessayer.');}
    finally{setBusy(false);}
  };
  return <main className="p-5 text-white space-y-5 pb-24">
    <button className="flex items-center gap-2 text-sm text-gray-300 py-3" disabled={busy} onClick={back}><ArrowLeft size={18}/> Retour</button>
    <h1 className="text-2xl font-black">{car?'Céder mon véhicule':'Recevoir un véhicule'}</h1>
    <p className="text-sm text-gray-300">Cette opération transfère le carnet AutoBook. Les démarches administratives de vente restent à effectuer séparément.</p>
    {error && <p role="alert" className="rounded-xl bg-red-950 p-4 text-red-100">{error}</p>}
    {!ready?<p role="status">Vérification des invitations…</p>:offers.length?offers.map(o=>
      <section key={o.id} className={box}>
        <h2 className="text-xl font-bold">{o.name} · …{o.plateEnd}</h2>
        <p className="text-sm text-amber-300">En attente jusqu’au {date(o.expiresAt)}</p>
        <p>Factures, photos et historique complet{o.registration?', carte grise':''}{o.insurance?', assurance':''}.</p>
        {car?<><p>Le dossier reste dans votre garage. Les modifications sont suspendues jusqu’à la réponse, l’annulation ou l’expiration.</p>
          <button disabled={busy} className={secondary} onClick={()=>send({action:'cancel',carId:o.carId,invitation:o.id},'Annuler cette cession ?','Invitation annulée. Le dossier reste dans votre garage.')}>Annuler la cession</button></>:
          <><p className="text-sm text-gray-300">Vérifiez le véhicule avec le vendeur. En acceptant, vous devenez la seule personne à avoir accès à ce dossier dans AutoBook.</p>
          <button disabled={busy} className={primary} onClick={()=>send({action:'accept',carId:o.carId,invitation:o.id,confirm:true},'Recevoir le dossier de '+o.name+' dans votre garage ?','Cession acceptée. Le dossier est rattaché à votre compte.')}>Accepter le dossier</button>
          <button disabled={busy} className={secondary} onClick={()=>send({action:'decline',carId:o.carId,invitation:o.id},'Refuser cette invitation ?','Invitation refusée.')}>Refuser</button></>}
      </section>):
      car?<form className="space-y-5" onSubmit={e=>{e.preventDefault();if(!reviewed)return;
        void send({action:'offer',email:email.trim(),registration,insurance,reviewed,carId:car.id},
          'Inviter '+email.trim()+' à recevoir le dossier de '+car.plate+' ? Après acceptation, vous perdrez l’accès à ce dossier. Les pièces non cochées seront retirées.','Invitation envoyée dans AutoBook. L’acheteur a 24 h pour accepter.');}}>
        <section className={box}>
          <div className="flex items-center justify-between gap-2"><strong>{car.name}</strong><span className="font-mono">{car.plate}</span></div>
          <p className="flex gap-2 text-sm"><FileCheck2 size={20}/>{count} document(s), photos et historique d’entretien</p>
          <label className="block text-sm">E-mail du compte AutoBook vérifié de l’acheteur
            <input type="email" required autoComplete="off" maxLength={254} value={email} onChange={e=>{setEmail(e.target.value);setReviewed(false)}} placeholder="acheteur@exemple.fr" className="block w-full rounded-xl bg-black/40 p-3 mt-2 text-base"/>
          </label>
          {car.grayCardUrl && <label className="flex gap-3"><input type="checkbox" checked={registration} onChange={e=>{setRegistration(e.target.checked);setReviewed(false)}}/>Joindre la carte grise</label>}
          {car.insurance && <label className="flex gap-3"><input type="checkbox" checked={insurance} onChange={e=>{setInsurance(e.target.checked);setReviewed(false)}}/>Joindre le contrat et les justificatifs d’assurance</label>}
        </section>
        <div className="rounded-xl bg-amber-950/50 text-amber-100 p-4 text-sm space-y-2">
          <p>Les factures sont transmises telles quelles. Elles peuvent afficher votre nom et votre adresse. Conservez vos copies avant la cession.</p>
          <p>Après acceptation, vous perdrez l’accès au dossier. Les pièces personnelles non cochées seront retirées du dossier et ne seront pas conservées dans votre garage.</p>
        </div>
        <label className="flex items-start gap-3 text-sm"><input className="mt-1" type="checkbox" checked={reviewed} onChange={e=>setReviewed(e.target.checked)}/>J’ai vérifié le destinataire et les documents à transmettre. Je confirme la vente et mon choix de pièces.</label>
        <button disabled={!reviewed||busy} className={primary}>Inviter l’acheteur <ArrowRight className="inline" size={18}/></button>
        <p className="text-sm text-gray-300"><LockKeyhole size={16} className="inline"/> L’invitation expire dans 24 h. Vous pouvez l’annuler tant qu’elle n’a pas été acceptée.</p>
      </form>:<div className={box}><strong>Aucune invitation en attente</strong><p>Communiquez votre adresse de connexion AutoBook au vendeur. Son invitation apparaîtra ici.</p></div>}
  </main>;
}
