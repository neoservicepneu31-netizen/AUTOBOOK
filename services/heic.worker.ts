import {heicTo} from 'heic-to/csp';

// Release the decoder and its working memory when the parent terminates this worker.
self.onmessage=async ({data}:MessageEvent<Blob>)=>{
  try {
    const bitmap=await heicTo({blob:data,type:'bitmap'});
    self.postMessage(bitmap,{transfer:[bitmap]});
  } catch { self.postMessage(null); }
};
