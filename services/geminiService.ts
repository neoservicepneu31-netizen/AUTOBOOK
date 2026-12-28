
import {cloud} from './cloudService';
import { Car, ManufacturerSpecs, TechnicalSpecs } from "../types";

const documentUrls = new Map<string,string>();
export function releaseDocuments(){
  documentUrls.forEach(url=>URL.revokeObjectURL(url));
  documentUrls.clear();
}

export class PhotoError extends Error {}

// Read the JPEG frame header without buffering the whole camera file.
async function jpegResize(blob: Blob): Promise<ImageBitmapOptions & {sourceW?: number;sourceH?:number}> {
  if (blob.type !== 'image/jpeg') return {};
  const data = new DataView(await blob.slice(0, 256 * 1024).arrayBuffer());
  for (let p = 2; p + 9 < data.byteLength && data.getUint8(p) === 255;) {
    const marker = data.getUint8(p+1);
    if (marker === 255) { p++; continue; }
    if (marker === 218 || marker === 217) break;
    const len = data.getUint16(p+2);
    if (len < 2) break;
    if ([192,193,194].includes(marker)) {
      const h = data.getUint16(p+5), w = data.getUint16(p+7);
      if (w && h && Math.max(w,h)>1600) {
        // Specify only one dimension so that EXIF rotation never stretches the image.
        return {sourceW:w,sourceH:h, resizeWidth: Math.min(1200, Math.min(w,h)), resizeQuality:'high'};
      }
      break;
    }
    p += 2 + len;
  }
  return {};
}

async function decodePhoto(blob: Blob, heic: boolean): Promise<HTMLImageElement | ImageBitmap> {
  const {sourceW,sourceH,...resize}=await jpegResize(blob);
  if (sourceW && sourceH) {
    // Ask the browser for a downscaled frame directly instead of drawing a full sensor image.
    const Decoder=(globalThis as any).ImageDecoder;
    if (Decoder) {
      const ratio=1200/Math.max(sourceW,sourceH);
      let decoder,frame;
      try {
        decoder=new Decoder({type:blob.type,data:blob.stream(),
          desiredWidth:Math.max(1,Math.round(sourceW*ratio)),desiredHeight:Math.max(1,Math.round(sourceH*ratio))});
        frame=(await decoder.decode({frameIndex:0})).image;
        return await createImageBitmap(frame);
      } catch { /* Older Android versions use the bitmap decoder below. */ }
      finally {frame?.close();decoder?.close();}
    }
  }
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image', ...resize }); }
    catch { /* Some mobile browsers only decode via an image element. */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new PhotoError(heic
        ? 'Ce téléphone ne lit pas cette photo HEIC. Dans la galerie, enregistrez une copie en JPEG ou choisissez une capture d’écran.'
        : 'Photo illisible. Téléchargez-la sur le téléphone ou choisissez une copie JPEG.'));
      img.src = url;
    });
    return img;
  } catch(error) {
    if (!heic || typeof Worker==='undefined') throw error;
    const worker=new Worker(new URL('./heic.worker.ts',import.meta.url),{type:'module'});
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      return await new Promise<ImageBitmap>((resolve,reject)=>{
        timer=setTimeout(()=>reject(error),25000);
        worker.onmessage=e=>e.data instanceof ImageBitmap ? resolve(e.data) : reject(error);
        worker.onerror=()=>reject(error);
        worker.postMessage(blob);
      });
    } finally {clearTimeout(timer);worker.terminate();}
  } finally { URL.revokeObjectURL(url); }
}

const prepared = new WeakMap<File,string>();
export async function vehiclePreview(file: File) {
  const data=await processFile(file,'vehicle');
  const copy=new File([base64ToBlob(data,'image/jpeg')],'vehicule.jpg',{type:'image/jpeg'});
  prepared.set(copy,data);
  return copy;
}

export const processFile = async (file: File, kind: 'document'|'vehicle'|'registration' = 'document'): Promise<string> => {
  if (kind==='vehicle' && prepared.has(file)) return prepared.get(file)!;
  if (!file.size) throw new PhotoError('Photo vide. Téléchargez-la sur le téléphone puis réessayez.');
  if (file.size > 80000000) throw new PhotoError('Fichier de plus de 80 Mo. Utilisez « Prendre une photo » dans AutoBook.');
  try {
    // Identify camera files by bytes, even when the gallery sends a missing or inaccurate MIME type.
    const bytes = new Uint8Array(await file.slice(0, 40).arrayBuffer());
    const header = String.fromCharCode(...bytes);
    if (header.startsWith('%PDF-')) {
      if (kind === 'vehicle') throw new PhotoError('Choisissez une photo du véhicule en JPEG ou PNG.');
      if (file.size > 15000000) throw new PhotoError('PDF trop volumineux (15 Mo maximum).');
      return await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reader.onabort = () => reject(new PhotoError('PDF illisible.'));
        reader.readAsDataURL(file.slice(0, file.size, 'application/pdf'));
      });
    }
    const brand = header.slice(4,12);
    const mime = header.startsWith('\xff\xd8\xff') ? 'image/jpeg'
      : header.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png'
      : header.startsWith('RIFF') && header.slice(8,12)==='WEBP' ? 'image/webp'
      : /^ftyp(avi[fs])/.test(brand) ? 'image/avif'
      : /^ftyp(heic|heix|hevc|hevx|mif1|msf1)/.test(brand) ? 'image/heic' : '';
    if (!mime) throw new PhotoError('Format non reconnu. Choisissez une photo JPEG, PNG ou WebP.');
    const img = await decodePhoto(file.slice(0,file.size,mime), mime==='image/heic');
    const canvas = document.createElement('canvas');
    try {
      const w = 'naturalWidth' in img ? img.naturalWidth : img.width;
      const h = 'naturalHeight' in img ? img.naturalHeight : img.height;
      if (!w || !h) throw new PhotoError('Dimensions de photo invalides.');
      // The five vehicle views and registration share one Firestore record.
      const limit = kind === 'vehicle' ? 85000 : kind === 'registration' ? 215000 : 850000;
      let scale = Math.min(1, 1200 / Math.max(w,h));
      for (let i=0; i<7; i++) {
        canvas.width = Math.max(1, Math.round(w*scale));
        canvas.height = Math.max(1, Math.round(h*scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) break;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const data = canvas.toDataURL('image/jpeg', i===0 ? 0.78 : 0.7);
        if (!data.startsWith('data:image/jpeg;base64,/9j/')) break;
        if (data.length <= limit) return data;
        scale *= Math.min(0.9, Math.sqrt(limit/data.length));
      }
      throw new PhotoError('Photo trop complexe. Essayez une copie de résolution inférieure.');
    } finally {
      if ('close' in img) img.close();
      else img.removeAttribute('src');
      canvas.width = canvas.height = 0;
    }
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError('Lecture impossible. Enregistrez la photo sur le téléphone puis sélectionnez-la à nouveau.');
  }
};

export const base64ToBlob = (base64Data: string, contentType: string = ''): Blob => {
  const sliceSize = 512;
  const base64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const byteCharacters = atob(base64.trim());
  const byteArrays = [];

  for (let offset = 0; offset < byteCharacters.length; offset += sliceSize) {
    const slice = byteCharacters.slice(offset, offset + sliceSize);
    const byteNumbers = new Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      byteNumbers[i] = slice.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    byteArrays.push(byteArray);
  }

  return new Blob(byteArrays, { type: contentType });
};

export const safeBase64ToBlobUrl = (base64Data: string): string => {
  if (!base64Data) return "";
  const existing=documentUrls.get(base64Data);
  if(existing) return existing;
  if (/^(https?:|blob:)/i.test(base64Data)) return '';
  
  try {
    const isPDF = base64Data.includes('application/pdf') || (base64Data.length > 20 && base64Data.substring(0, 30).includes('JVBER'));
    const mimeType = isPDF ? 'application/pdf' : 'image/jpeg';
    const blob = base64ToBlob(base64Data, mimeType);
    const url=URL.createObjectURL(blob);
    documentUrls.set(base64Data,url);
    return url;
  } catch (e) {
    console.error("Blob conversion error", e);
    return '';
  }
};

export const base64ToRealBlobUrl = (base64: string, mimeType: string = 'application/pdf'): string => {
  return safeBase64ToBlobUrl(base64); // Unify implementation
};

async function analysis(payload:Record<string,string>){
  const token=await cloud.getAuth()?.currentUser?.getIdToken();
  if(!token) throw new Error('Connexion requise');
  const res=await fetch('/api/analysis',{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(45000),
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(payload)});
  if(!res.ok) throw Object.assign(new Error('Analyse non disponible'),{status:res.status});
  return res.json();
}
export const analyzeInvoiceImage=(data:string,mime:string)=>analysis({action:'invoice',data,mime:mime.includes('pdf')?'application/pdf':'image/jpeg'});
export async function scanMileage(file:File){
  const url=await processFile(file,'registration');
  if(!url.startsWith('data:image/jpeg;base64,')) throw Error('JPEG');
  return (await analysis({action:'odometer',data:url.split(',')[1],mime:'image/jpeg'})).km;
}
export const analyzeInsurance=(url:string)=>analysis({action:'insurance',data:url.split(',')[1]||'',mime:url.startsWith('data:application/pdf')?'application/pdf':'image/jpeg'});
export const getPersonalizedMaintenance=(car:Car,_km:number):Promise<ManufacturerSpecs>=>analysis({action:'maintenance',name:car.name});
