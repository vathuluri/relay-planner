// Writes task suggestions from screenshot text with Relay's own small language model, entirely on this
// device. Bundled by scripts/build-task-writer.mjs into model/writer.js, which runs as a dedicated worker
// under its own Content-Security-Policy (connect-src 'self'; no other origin can be reached).
//
// Every file the model needs is listed in the manifest bundled into this worker, with its SHA-256. Files
// are fetched only from Relay's own /model/ folder, in pieces under 10 MB; each piece is checked before
// use and kept in this site's Cache Storage, so it's downloaded once. Any other request is refused.
import {env,AutoTokenizer,AutoModelForCausalLM} from '@huggingface/transformers';
import manifest from '../model/task-writer/manifest.json';

const CACHE='relay-task-writer-v1';
const MODEL='task-writer';
const MAX_INPUT_CHARS=6000;
const MAX_NEW_TOKENS=220;
const base=new URL('./',self.location.href);

const hex=buffer=>[...new Uint8Array(buffer)].map(b=>b.toString(16).padStart(2,'0')).join('');
const sha256=async bytes=>hex(await crypto.subtle.digest('SHA-256',bytes));

let downloaded=0;
const total=Object.values(manifest.files).reduce((sum,f)=>sum+f.size,0);
const progress=()=>postMessage({type:'progress',loaded:downloaded,total});

/** Returns one checked piece, from this site's cache or freshly downloaded. */
async function piece(cache,part){
 const url=new URL(part.path,base).href;
 let response=await cache?.match(url);
 let bytes=response?await response.arrayBuffer():null;
 if(!bytes||await sha256(bytes)!==part.sha256){
  response=await fetch(url,{credentials:'omit',cache:'no-store',redirect:'error'});
  if(!response.ok)throw Error('The task writer could not be downloaded.');
  bytes=await response.arrayBuffer();
  if(bytes.byteLength!==part.size||await sha256(bytes)!==part.sha256)throw Error('A task writer file did not match its fingerprint.');
  await cache?.put(url,new Response(bytes.slice(0),{headers:{'Content-Type':'application/octet-stream'}})).catch(()=>{});
 }
 downloaded+=bytes.byteLength;progress();
 return new Uint8Array(bytes);
}

/** Assembles a manifest file from its checked pieces and checks the whole file too. */
async function file(cache,name){
 const entry=manifest.files[name];
 if(!entry)return null;
 const out=new Uint8Array(entry.size);let at=0;
 for(const part of entry.parts){const bytes=await piece(cache,part);if(at+bytes.length>entry.size)throw Error('A task writer file is the wrong size.');out.set(bytes,at);at+=bytes.length;}
 if(at!==entry.size||await sha256(out)!==entry.sha256)throw Error('A task writer file did not match its fingerprint.');
 return out;
}

async function setup(){
 const cache=await caches.open(CACHE).catch(()=>null);
 // Older copies from previous model versions are removed.
 for(const key of await caches.keys().catch(()=>[]))if(key.startsWith('relay-task-writer-')&&key!==CACHE)await caches.delete(key).catch(()=>{});
 const files=new Map();
 for(const name of Object.keys(manifest.files))files.set(name,await file(cache,name));
 // Remove cached pieces that aren't part of this model version.
 const wanted=new Set(Object.values(manifest.files).flatMap(f=>f.parts.map(p=>new URL(p.path,base).href)));
 for(const request of await cache?.keys().catch(()=>[])??[])if(!wanted.has(request.url))await cache.delete(request).catch(()=>{});

 env.allowRemoteModels=false;env.allowLocalModels=true;env.localModelPath=base.pathname;
 env.useBrowserCache=false;env.useCustomCache=false;env.useFSCache=false;env.useWasmCache=false;
 // The library may only read the checked files above; nothing is requested from the network.
 env.fetch=async input=>{
  const url=new URL(typeof input==='string'?input:input.url,base);
  const prefix=new URL(MODEL+'/',base).href;
  if(!url.href.startsWith(prefix))throw Error('Blocked a task writer request outside its own files.');
  const bytes=files.get(url.href.slice(prefix.length));
  return bytes?new Response(bytes,{status:200}):new Response(null,{status:404});
 };
 const wasm=env.backends.onnx.wasm;
 wasm.wasmBinary=files.get('ort-wasm-simd-threaded.wasm').buffer;
 // No loader path: the runtime uses the loader bundled into this worker (the library presets a CDN path).
 wasm.wasmPaths=undefined;wasm.numThreads=1;wasm.proxy=false;
 const tokenizer=await AutoTokenizer.from_pretrained(MODEL);
 const model=await AutoModelForCausalLM.from_pretrained(MODEL,{device:'wasm',dtype:manifest.dtype});
 files.clear();
 return {tokenizer,model};
}

let ready;
self.onmessage=async({data})=>{
 if(data?.type!=='write'||typeof data.text!=='string')return;
 try{
  ready??=setup();
  const {tokenizer,model}=await ready;
  postMessage({type:'writing'});
  const prompt=`Turn this screenshot text into tasks.\n<text>\n${data.text.slice(0,MAX_INPUT_CHARS).replace(/<\/?text>/g,'')}\n</text>`;
  const inputs=tokenizer.apply_chat_template([{role:'user',content:prompt}],{add_generation_prompt:true,return_dict:true});
  const output=await model.generate({...inputs,max_new_tokens:MAX_NEW_TOKENS,do_sample:false}); // No repetition penalty: answers copy words from the screenshot.
  const answer=tokenizer.decode(output.slice(null,[inputs.input_ids.dims.at(-1),null])[0],{skip_special_tokens:true});
  postMessage({type:'done',answer:String(answer).slice(0,4000)});
 }catch(err){postMessage({type:'error',message:err?.message||'The task writer failed.'});}
};
