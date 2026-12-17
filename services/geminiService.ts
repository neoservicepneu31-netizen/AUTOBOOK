
import {cloud} from './cloudService';
import { Car, ManufacturerSpecs, TechnicalSpecs } from "../types";

const documentUrls = new Map<string,string>();
export function releaseDocuments(){
  documentUrls.forEach(url=>URL.revokeObjectURL(url));
  documentUrls.clear();
}

export const processFile = (file: File): Promise<string> => {
  return new Promise((resolve, reject) => {
    if(file.size>15000000 || !/^(application\/pdf|image\/(jpeg|png|webp|heic|heif))$/.test(file.type)) return reject(new Error('Format non accepté'));
    const reader = new FileReader();
    
    reader.onload = (e) => {
      const result = e.target?.result as string;
      
      // Si c'est un PDF, on renvoie le base64 tel quel
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        if(!result.startsWith('data:application/pdf;base64,JVBERi')) return reject(new Error('PDF non valide'));
        resolve(result);
        return;
      }

      // Si c'est une image, on la redimensionne pour alléger le transfert Cloud/IA
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_SIZE = 1200; // Augmenté pour une meilleure lecture IA sur mobile
        let width = img.width;
        let height = img.height;
        
        if (width > height && width > MAX_SIZE) {
          height *= MAX_SIZE / width;
          width = MAX_SIZE;
        } else if (height > MAX_SIZE) {
          width *= MAX_SIZE / height;
          height = MAX_SIZE;
        }
        
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, width, height);
          // On réduit la qualité JPEG pour optimiser la bande passante sans perdre de lisibilité
          resolve(canvas.toDataURL('image/jpeg', 0.7));
        } else {
          reject(new Error('Image non valide'));
        }
      };
      img.onerror = () => {
        console.error("Image loading failed");
        reject(new Error('Image non valide'));
      };
      img.src = result;
    };
    
    reader.onerror = (err) => {
      console.error("FileReader error:", err);
      reject(err);
    };
    reader.readAsDataURL(file);
  });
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
export const analyzeInsurance=(url:string)=>analysis({action:'insurance',data:url.split(',')[1]||'',mime:url.startsWith('data:application/pdf')?'application/pdf':'image/jpeg'});
export const getPersonalizedMaintenance=(car:Car,_km:number):Promise<ManufacturerSpecs>=>analysis({action:'maintenance',name:car.name});
