import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

type Props = {
  onFile: (file: File) => void;
  pdf?: boolean;
  disabled?: boolean;
  direct?: boolean;
  label?: string;
};

// Keep the full camera sensor image out of memory. Only the chosen frame is encoded.
export function PhotoPicker({ onFile, pdf, disabled, direct, label = 'Ajouter une photo' }: Props) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" aria-label={label} disabled={disabled}
      className="absolute inset-0 w-full h-full cursor-pointer z-50"
      onClick={e => { e.stopPropagation(); setOpen(true); }} />
    {open && createPortal(<Capture onFile={onFile} pdf={pdf} direct={direct}
      dismiss={() => setOpen(false)} />, document.body)}
  </>;
}

function Capture({ onFile, pdf, direct, dismiss }: Props & { dismiss: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const track = useRef<MediaStream | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const generation = useRef(0);
  const [phase, setPhase] = useState<'choose'|'opening'|'live'|'encoding'|'fallback'>('choose');
  const [preview, setPreview] = useState<Blob | null>(null);
  const [url, setUrl] = useState('');
  const stop = () => {
    generation.current++;
    track.current?.getTracks().forEach(t => t.stop());
    track.current = null;
    if (video.current) video.current.srcObject = null;
  };
  const close = () => { stop(); dismiss(); };
  const start = async () => {
    stop();
    setPreview(null);
    setPhase('opening');
    const id = generation.current;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: {ideal: 'environment'}, width: {ideal: 1920}, height: {ideal: 1440} }
      });
      if (id !== generation.current || !video.current) {
        stream.getTracks().forEach(t => t.stop());
        return;
      }
      track.current = stream;
      video.current.srcObject = stream;
      await video.current.play();
      if (id === generation.current) setPhase('live');
    } catch {
      if (id === generation.current) { stop(); setPhase('fallback'); }
    }
  };
  useEffect(() => {
    dialog.current?.showModal();
    const hide = () => { if (document.hidden && track.current) { stop(); setPhase('choose'); } };
    document.addEventListener('visibilitychange', hide);
    if (direct) void start();
    return () => { document.removeEventListener('visibilitychange', hide); stop(); };
  }, []);
  useEffect(() => {
    if (!preview) return;
    const src = URL.createObjectURL(preview);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [preview]);
  const shoot = () => {
    const v = video.current;
    if (!v || !v.videoWidth || !v.videoHeight || v.readyState < 2) {
      stop(); setPhase('fallback'); return;
    }
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = Math.max(1, Math.round(v.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(v.videoHeight * scale));
    try {
      canvas.getContext('2d')!.drawImage(v, 0, 0, canvas.width, canvas.height);
      stop();
      setPhase('encoding');
      const id = generation.current;
      canvas.toBlob(blob => {
        canvas.width = canvas.height = 0;
        if (id !== generation.current) return;
        setPreview(blob);
        setPhase(blob ? 'choose' : 'fallback');
      }, 'image/jpeg', 0.9);
    } catch { stop(); setPhase('fallback'); }
  };
  const select = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) { close(); onFile(file); }
  };
  const primary = 'block w-full text-center rounded-xl bg-nsp-primary p-4 font-bold cursor-pointer';
  const secondary = 'block w-full text-center rounded-xl bg-white/10 p-4 font-bold cursor-pointer';
  return <dialog ref={dialog} onCancel={close} onClick={e => e.stopPropagation()}
    aria-label="Ajouter une photo" className="m-auto w-[94vw] max-w-md rounded-3xl bg-nsp-card text-white p-5 backdrop:bg-black/90">
    <div className="space-y-3">
      <video ref={video} muted playsInline autoPlay className={phase==='live'||phase==='opening' ? 'w-full max-h-[52dvh] object-contain rounded-xl' : 'hidden'} />
      {preview ? <>
        {url && <img src={url} alt="Aperçu de la photo" className="w-full max-h-[50dvh] object-contain rounded-xl" />}
        <button className={primary} onClick={() => { close(); onFile(new File([preview], 'photo.jpg', {type:'image/jpeg'})); }}>Utiliser cette photo</button>
        <button className={secondary} onClick={start}>Reprendre</button>
      </> : phase==='live' ? <button className={primary} onClick={shoot}>Prendre la photo</button>
        : phase==='opening' || phase==='encoding' ? <p role="status">{phase==='opening' ? 'Ouverture de l’appareil photo…' : 'Préparation de la photo…'}</p>
        : <>
          {phase==='fallback' ? <>
            <p>Caméra intégrée indisponible. Utilisez l’appareil du téléphone ou la galerie.</p>
            <label className={primary}>Appareil du téléphone<input hidden type="file" accept="image/*" capture="environment" onChange={select}/></label>
          </> : <button className={primary} onClick={start}>Prendre une photo</button>}
          <label className={secondary}>{pdf ? 'Galerie ou PDF' : 'Choisir dans la galerie'}<input hidden type="file" accept={pdf?'image/*,application/pdf':'image/*'} onChange={select}/></label>
        </>}
      <button className="w-full p-3 text-gray-300" onClick={close}>Annuler</button>
    </div>
  </dialog>;
}
