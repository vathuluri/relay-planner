// Reads the text in a screenshot on this device. The image never leaves the browser: recognition runs
// in a self-hosted worker (Tesseract.js under /ocr/), which may fetch only Relay's own files.
import {MAX_SOURCE_BYTES,checkImageHeader} from './screenshots.js';
import {paragraphsFromTsv} from './screenshot-tasks.js';

const TYPES=/^image\/(?:png|jpeg|webp|gif)$/;
const MAX_READ_EDGE=3000;
const MAX_READ_PIXELS=8_000_000;
const TIMEOUT_MS=120_000;
const asset=path=>new URL('ocr/'+path,document.baseURI).href;

/** Scales the image for recognition: small text is enlarged, very large images are reduced. */
async function forReading(file){
 const bitmap=await createImageBitmap(file);
 try{
  const edge=Math.max(bitmap.width,bitmap.height);
  let scale=edge<1200?2:1;
  scale=Math.min(scale,MAX_READ_EDGE/edge,Math.sqrt(MAX_READ_PIXELS/(bitmap.width*bitmap.height)));
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  context.drawImage(bitmap,0,0,canvas.width,canvas.height);
  return canvas;
 }finally{bitmap.close?.();}
}

/** Returns {text, paragraphs} recognized in an image file; paragraphs keep line positions for layout. `onProgress` gets values from 0 to 1. */
export async function readScreenshotText(file,{onProgress=()=>{}}={}){
 if(!(file instanceof Blob)||!TYPES.test(file.type))throw Error('Use a PNG, JPEG, WebP or GIF image.');
 if(file.size>MAX_SOURCE_BYTES)throw Error('That image is too large. Use one under 20 MB.');
 checkImageHeader(new Uint8Array(await file.slice(0,Math.min(file.size,1_048_576)).arrayBuffer()));
 let canvas;
 try{canvas=await forReading(file);}catch{throw Error('That image could not be read.');}
 // A variable URL keeps the bundler from inlining the library into the app bundle.
 const library=asset('tesseract.esm.min.js');
 const {default:Tesseract}=await import(/* @vite-ignore */ library);
 const worker=await Tesseract.createWorker('eng',Tesseract.OEM?.LSTM_ONLY??1,{
  workerPath:asset('worker.min.js'),corePath:asset('core/'),langPath:asset('lang'),
  workerBlobURL:false,gzip:true,cacheMethod:'none',
  logger:m=>{if(m.status==='recognizing text'&&Number.isFinite(m.progress))onProgress(m.progress);},
 });
 let timer;
 try{
  const result=await Promise.race([worker.recognize(canvas,{},{text:true,tsv:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Reading the screenshot took too long.')),TIMEOUT_MS);})]);
  const text=typeof result?.data?.text==='string'?result.data.text:'';
  return {text,paragraphs:paragraphsFromTsv(result?.data?.tsv)};
 }finally{
  clearTimeout(timer);
  // The worker is ended after each read so no image data stays in memory.
  await worker.terminate().catch(()=>{});
  canvas.width=canvas.height=0;
 }
}
