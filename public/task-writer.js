// Runs Relay's on-device task writer (model/writer.js) on text read from a screenshot. Everything stays
// on this device: the worker may contact only Relay's own site, to download its checked model files once.
// The answer is checked by readModelAnswer before anything is shown.
const IDLE_MS=90_000;
const WRITE_MS=120_000;

/** Returns the model's raw answer for `text`. `onProgress({loaded,total})` reports the one-time download. */
export function writeTaskAnswer(text,{onProgress=()=>{},onWriting=()=>{}}={}){
 return new Promise((resolve,reject)=>{
  let worker;
  try{worker=new Worker(new URL('model/writer.js',document.baseURI),{type:'module',name:'relay-task-writer'});}
  catch{return reject(Error('The task writer is not available in this browser.'));}
  let timer;
  const finish=(fn,value)=>{clearTimeout(timer);worker.terminate();fn(value);};
  // Downloading can take a while on a slow connection, so the limit restarts whenever a piece arrives.
  const wait=ms=>{clearTimeout(timer);timer=setTimeout(()=>finish(reject,Error('The task writer took too long.')),ms);};
  wait(IDLE_MS);
  worker.onmessage=({data})=>{
   if(data?.type==='progress'){wait(IDLE_MS);onProgress({loaded:Number(data.loaded)||0,total:Number(data.total)||0});}
   else if(data?.type==='writing'){wait(WRITE_MS);onWriting();}
   else if(data?.type==='done'&&typeof data.answer==='string')finish(resolve,data.answer);
   else if(data?.type==='error')finish(reject,Error(String(data.message||'The task writer failed.').slice(0,200)));
  };
  worker.onerror=e=>{e.preventDefault?.();finish(reject,Error('The task writer could not start.'));};
  worker.postMessage({type:'write',text:String(text)});
 });
}
