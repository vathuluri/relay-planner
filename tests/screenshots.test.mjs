import {test} from 'node:test';import assert from 'node:assert/strict';
import {createAttachmentHandler,attachmentPrefix,MAX_SCREENSHOTS_PER_ACCOUNT,MAX_SCREENSHOT_CIPHERTEXT} from '../server/attachments.mjs';
import {createVaultKeys,seal,open} from '../public/crypto.js';
import {encryptSchedule} from '../public/vault-client.js';
import {screenshotRefs,unreferencedScreenshots,fitWithin,screenshotName,createLocalScreenshotStore,createVaultScreenshotStore,MAX_SCREENSHOTS_PER_TASK,imageDimensions,checkImageHeader,padded,PAD_STEP,removeOrphanedScreenshots,ORPHAN_AGE_MS} from '../public/screenshots.js';

const alice=await createVaultKeys('alice');
const id='0b7c1f8e-4d2a-4c1b-9e7f-3a5d6c8b9e01',other='5f1d2c3b-4a59-4876-9e10-a2b3c4d5e6f7';
const image='data:image/webp;base64,'+Buffer.from('synthetic screenshot bytes').toString('base64');
const ref=(over={})=>({id,name:'Synthetic screenshot',type:'image/webp',width:1280,height:720,bytes:image.length,addedAt:'2026-12-26T12:00:00.000Z',...over});

function fixture({now=()=>Date.now(),beforeSet}={}){
 const data=new Map(),meta=new Map();let user={id:'alice'};
 const store={async get(k){return data.get(k)??null;},async delete(k){data.delete(k);meta.delete(k);},async list({prefix}){return {blobs:[...data.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key}))};},
  async getMetadata(k){return data.has(k)?{metadata:meta.get(k)??{}}:null;},
  async setJSON(k,v,o={}){await beforeSet?.(data);if(o.onlyIfNew&&data.has(k))return {modified:false};data.set(k,structuredClone(v));meta.set(k,o.metadata??{});return {modified:true};}};
 const handler=createAttachmentHandler({getUser:async()=>user,getStore:()=>store,now});
 const fetcher=async(url,options={})=>handler(new Request(new URL(url,'https://relay.example'),{...options,headers:{origin:'https://relay.example',...options.headers}}));
 return {data,handler,fetcher,user:u=>{user=u;}};
}
const req=(method,query,body,origin='https://relay.example')=>new Request('https://relay.example/.netlify/functions/attachments'+query,{method,headers:{origin,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
const vaultStore=f=>createVaultScreenshotStore({keys:alice.record,privateKey:alice.privateKey,accountId:'alice',seal,open,fetcher:f.fetcher});

test('screenshots round-trip encrypted; the server stores ciphertext only',async()=>{
 const f=fixture(),store=vaultStore(f);
 await store.put(id,image);
 assert.equal(await store.get(id),image);
 const stored=JSON.stringify([...f.data.entries()]);
 assert.ok(stored.includes(attachmentPrefix('alice')+id));
 assert.ok(!stored.includes(image.slice(30))&&!stored.includes('synthetic'));
 await store.remove(id);assert.equal(f.data.size,0);
 await assert.rejects(()=>store.get(id),/not found/);
});

test('an envelope only opens under its own screenshot ID and account',async()=>{
 const f=fixture(),store=vaultStore(f);await store.put(id,image);
 f.data.set(attachmentPrefix('alice')+other,f.data.get(attachmentPrefix('alice')+id));
 await assert.rejects(()=>store.get(other));
 f.user({id:'bob'});assert.equal((await f.handler(req('GET','?id='+id))).status,404);
});

test('the endpoint refuses anonymous, cross-origin, plaintext, replaced and malformed uploads',async()=>{
 const f=fixture(),envelope=await seal({image},alice.record.publicKey,'alice','screenshot:'+id);
 f.user(null);assert.equal((await f.handler(req('GET','?id='+id))).status,401);f.user({id:'alice'});
 assert.equal((await f.handler(req('PUT','?id=../schedule',{envelope}))).status,400);
 assert.equal((await f.handler(req('PUT','?id='+id,{envelope},'https://evil.example'))).status,403);
 assert.equal((await f.handler(req('DELETE','?id='+id,undefined,'https://evil.example'))).status,403);
 assert.equal((await f.handler(req('PUT','?id='+id,{image}))).status,400);
 assert.equal((await f.handler(req('PUT','?id='+id,{envelope}))).status,200);
 assert.equal((await f.handler(req('PUT','?id='+id,{envelope}))).status,409);
 assert.equal((await f.handler(req('POST','?id='+id,{envelope}))).status,405);
 const huge={...envelope,ciphertext:'A'.repeat(3_100_000)};
 assert.equal((await f.handler(req('PUT','?id='+other,{envelope:huge}))).status,413);
});

test('each account has a screenshot storage cap',async()=>{
 const f=fixture(),envelope=await seal({image},alice.record.publicKey,'alice','screenshot:'+id);
 for(let i=0;i<MAX_SCREENSHOTS_PER_ACCOUNT;i++)f.data.set(attachmentPrefix('alice')+'filler-'+i,envelope);
 const r=await f.handler(req('PUT','?id='+id,{envelope}));assert.equal(r.status,413);assert.match((await r.json()).error,/full/);
 f.user({id:'bob'});assert.equal((await f.handler(req('PUT','?id='+id,{envelope}))).status,200);
});

test('task references keep only well-formed screenshots, up to the per-task limit',()=>{
 assert.deepEqual(screenshotRefs({}),[]);
 assert.deepEqual(screenshotRefs({screenshots:[ref()]}),[ref()]);
 for(const bad of [{id:'not-a-uuid'},{type:'image/svg+xml'},{width:0},{height:5000},{bytes:3_000_000},{name:'x'.repeat(121)},{addedAt:'yesterday'}])
  assert.deepEqual(screenshotRefs({screenshots:[ref(bad)]}),[],JSON.stringify(bad));
 const many=Array.from({length:9},(_,i)=>ref({id:id.slice(0,-2)+String(i).padStart(2,'0')}));
 assert.equal(screenshotRefs({screenshots:many}).length,MAX_SCREENSHOTS_PER_TASK);
});

test('a removed screenshot is only deleted once no saved task or undo state refers to it',()=>{
 const withShot=[{id:'t',screenshots:[ref()]}],without=[{id:'t',screenshots:[]}];
 assert.deepEqual(unreferencedScreenshots([id],without,withShot),[]);
 assert.deepEqual(unreferencedScreenshots([id,id],without,[]),[id]);
});

test('image sizing and names',()=>{
 assert.deepEqual(fitWithin(3840,2160),{width:1920,height:1080});
 assert.deepEqual(fitWithin(800,600),{width:800,height:600});
 assert.deepEqual(fitWithin(1000,40000),{width:48,height:1920});
 assert.equal(screenshotName({name:'image.png'},3),'Screenshot 3');
 assert.equal(screenshotName({name:'bug\nreport.png'}),'bugreport.png');
});

test('demo screenshots stay in this browser and reject non-image data',async()=>{
 const map=new Map(),storage={setItem:(k,v)=>map.set(k,v),getItem:k=>map.get(k)??null,removeItem:k=>map.delete(k)};
 const store=createLocalScreenshotStore(storage);
 await store.put(id,image);assert.equal(await store.get(id),image);
 await assert.rejects(()=>store.put(other,'data:text/html;base64,PHNjcmlwdD4='),/invalid/);
 await store.remove(id);await assert.rejects(()=>store.get(id),/invalid/);
 const full=createLocalScreenshotStore({setItem(){throw Error('QuotaExceededError');}});
 await assert.rejects(()=>full.put(id,image),/no room/);
});

test('the encrypted schedule keeps screenshot references with the task',async()=>{
 const task={id:'synthetic',title:'Synthetic task',project:'launch',owner:'human',status:'planned',date:'',time:'',notes:'',result:'',link:'',history:[],screenshots:[ref()]};
 const envelope=await encryptSchedule([task],{keys:alice.record,accountId:'alice'});
 assert.deepEqual((await open(envelope,alice.privateKey,'alice','schedule')).tasks[0].screenshots,[ref()]);
});

const png=(w,h)=>{const b=new Uint8Array(24);b.set([0x89,0x50,0x4e,0x47,13,10,26,10,0,0,0,13,0x49,0x48,0x44,0x52]);new DataView(b.buffer).setUint32(16,w);new DataView(b.buffer).setUint32(20,h);return b;};

test('image headers are read before decoding, and oversized images are refused',()=>{
 assert.deepEqual(imageDimensions(png(2400,1350)),{width:2400,height:1350});
 const gif=new Uint8Array([...Buffer.from('GIF89a'),0x80,0x07,0x38,0x04]);assert.deepEqual(imageDimensions(gif),{width:1920,height:1080});
 const jpeg=new Uint8Array([0xff,0xd8,0xff,0xe0,0,4,0,0,0xff,0xc0,0,17,8,0x04,0x38,0x07,0x80,3,0,0,0,0,0,0,0,0,0,0]);assert.deepEqual(imageDimensions(jpeg),{width:1920,height:1080});
 const webp=new Uint8Array(30);webp.set(Buffer.from('RIFF'),0);webp.set(Buffer.from('WEBPVP8X'),8);webp.set([0x7f,0x07,0,0x37,0x04,0],24);assert.deepEqual(imageDimensions(webp),{width:1920,height:1080});
 assert.deepEqual(checkImageHeader(png(1920,1080)),{width:1920,height:1080});
 assert.throws(()=>checkImageHeader(png(20000,20000)),/too many pixels/);
 assert.throws(()=>checkImageHeader(png(30000,10)),/too many pixels/);
 assert.throws(()=>checkImageHeader(png(0,10)),/too many pixels/);
 assert.throws(()=>checkImageHeader(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')),/PNG, JPEG, WebP or GIF/);
});

test('encrypted screenshots are padded so stored sizes reveal little',async()=>{
 const small=padded(image),large=padded('data:image/webp;base64,'+'A'.repeat(200_000));
 assert.equal(JSON.stringify(small).length,PAD_STEP);assert.equal(JSON.stringify(large).length,PAD_STEP);
 assert.equal(JSON.stringify(padded('data:image/webp;base64,'+'A'.repeat(PAD_STEP))).length,2*PAD_STEP);
 const f=fixture(),store=vaultStore(f);await store.put(id,image);await store.put(other,'data:image/webp;base64,'+'A'.repeat(150_000));
 const sizes=[...f.data.values()].map(e=>e.ciphertext.length);assert.equal(sizes[0],sizes[1]);
 assert.equal(await store.get(other),'data:image/webp;base64,'+'A'.repeat(150_000));
 assert.ok(JSON.stringify(padded('data:image/webp;base64,'+'A'.repeat(2_000_000))).length*1.4<MAX_SCREENSHOT_CIPHERTEXT);
});

test('oversize bodies are refused while streaming, without a content length',async()=>{
 const f=fixture();let pulled=0;
 const body=new ReadableStream({pull(c){pulled++;c.enqueue(new Uint8Array(1_000_000));if(pulled>20)c.close();}});
 const res=await f.handler(new Request('https://relay.example/.netlify/functions/attachments?id='+id,{method:'PUT',headers:{origin:'https://relay.example','Content-Type':'application/json'},body,duplex:'half'}));
 assert.equal(res.status,413);assert.ok(pulled<=5);assert.equal(f.data.size,0);
});

test('uploads that race past the cap are rolled back',async()=>{
 const prefix=attachmentPrefix('alice');
 const f=fixture({beforeSet:async data=>{for(let i=data.size;i<MAX_SCREENSHOTS_PER_ACCOUNT;i++)data.set(prefix+'00000000-0000-4000-8000-'+String(i).padStart(12,'0'),{});}});
 const store=vaultStore(f);await assert.rejects(()=>store.put(id,image),/full/);
 assert.equal(f.data.has(prefix+id),false);
});

test('only the owner can list screenshots, and only unreferenced old ones are removed',async()=>{
 let clock=Date.parse('2026-12-20T00:00:00Z');const f=fixture({now:()=>clock}),store=vaultStore(f);
 await store.put(id,image);clock+=ORPHAN_AGE_MS;await store.put(other,image);
 assert.equal((await store.list()).length,2);
 f.user({id:'bob'});assert.deepEqual(await vaultStore(f).list(),[]);f.user({id:'alice'});
 assert.equal((await f.handler(new Request('https://relay.example/.netlify/functions/attachments?list=1'))).status,200);
 f.user(null);assert.equal((await f.handler(new Request('https://relay.example/.netlify/functions/attachments?list=1'))).status,401);f.user({id:'alice'});
 const third='9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d';await store.put(third,image);
 const removed=await removeOrphanedScreenshots(store,[{screenshots:[ref({id:third})]}],clock);
 assert.deepEqual(removed,[id]);assert.deepEqual((await store.list()).map(s=>s.id).sort(),[other,third].sort());
 const local=createLocalScreenshotStore(new Map2Storage(),undefined,()=>0);await local.put(id,image);
 assert.deepEqual(await removeOrphanedScreenshots(local,[],ORPHAN_AGE_MS),[id]);
});

class Map2Storage{#m=new Map();get length(){return this.#m.size;}key(i){return [...this.#m.keys()][i]??null;}getItem(k){return this.#m.get(k)??null;}setItem(k,v){this.#m.set(k,String(v));}removeItem(k){this.#m.delete(k);}}
