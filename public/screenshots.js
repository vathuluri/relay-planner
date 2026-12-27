// Task screenshots. A task keeps only small references; each image is stored separately,
// encrypted in the browser for accounts and in this browser's storage for the demo.
export const MAX_SCREENSHOTS_PER_TASK=6;
export const MAX_SOURCE_BYTES=20_000_000;
export const MAX_IMAGE_CHARS=2_000_000;
const MAX_EDGE=1920;
// Refuse images whose header promises more pixels than this before decoding, so a small file can't exhaust memory.
export const MAX_SOURCE_PIXELS=50_000_000;
const MAX_SOURCE_EDGE=20_000;
// Encrypted screenshots are padded to multiples of this, so stored sizes don't reveal each image's size.
export const PAD_STEP=262_144;
// Images no task refers to are removed after this long; younger ones may belong to an editor still open elsewhere.
export const ORPHAN_AGE_MS=24*60*60*1000;
const TYPES=new Set(['image/webp','image/jpeg','image/png']);
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DATA_URL=/^data:image\/(webp|jpeg|png);base64,[A-Za-z0-9+/]+={0,2}$/;

/** Returns the valid screenshot references of a task, dropping anything malformed. */
export function screenshotRefs(task){
 if(!Array.isArray(task?.screenshots))return [];
 return task.screenshots.filter(s=>s&&typeof s==='object'&&ID.test(s.id)&&typeof s.name==='string'&&s.name.length<=120&&TYPES.has(s.type)
  &&Number.isInteger(s.width)&&s.width>0&&s.width<=MAX_EDGE&&Number.isInteger(s.height)&&s.height>0&&s.height<=MAX_EDGE
  &&Number.isInteger(s.bytes)&&s.bytes>0&&s.bytes<=MAX_IMAGE_CHARS&&typeof s.addedAt==='string'&&Number.isFinite(Date.parse(s.addedAt))).slice(0,MAX_SCREENSHOTS_PER_TASK);
}

/** Screenshot IDs that no longer appear in any of the given task lists. */
export function unreferencedScreenshots(ids,...lists){
 const used=new Set(lists.flatMap(list=>(list??[]).flatMap(t=>screenshotRefs(t).map(s=>s.id))));
 return [...new Set(ids)].filter(id=>!used.has(id));
}

export function screenshotName(file,index=1){
 const base=typeof file?.name==='string'&&file.name.trim()&&file.name!=='image.png'?file.name.trim():`Screenshot ${index}`;
 return base.replace(/[\u0000-\u001f]/g,'').slice(0,120);
}

/** Scales the longest edge to at most `max`, keeping the aspect ratio. */
export function fitWithin(width,height,max=MAX_EDGE){
 const scale=Math.min(1,max/Math.max(width,height));
 return {width:Math.max(1,Math.round(width*scale)),height:Math.max(1,Math.round(height*scale))};
}

/** Width and height from a PNG, GIF, JPEG or WebP header, or null for anything else. */
export function imageDimensions(bytes){
 const b=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes),u16=(i,le)=>le?b[i]|b[i+1]<<8:b[i]<<8|b[i+1],u24=i=>b[i]|b[i+1]<<8|b[i+2]<<16,u32=i=>(b[i]<<24|b[i+1]<<16|b[i+2]<<8|b[i+3])>>>0;
 const ascii=(i,text)=>[...text].every((c,k)=>b[i+k]===c.charCodeAt(0));
 if(b.length>=24&&b[0]===0x89&&ascii(1,'PNG')&&ascii(12,'IHDR'))return {width:u32(16),height:u32(20)};
 if(b.length>=10&&(ascii(0,'GIF87a')||ascii(0,'GIF89a')))return {width:u16(6,true),height:u16(8,true)};
 if(b.length>=30&&ascii(0,'RIFF')&&ascii(8,'WEBP')){
  if(ascii(12,'VP8X'))return {width:u24(24)+1,height:u24(27)+1};
  if(ascii(12,'VP8L')&&b[20]===0x2f){const v=b[21]|b[22]<<8|b[23]<<16|b[24]<<24;return {width:(v&0x3fff)+1,height:(v>>>14&0x3fff)+1};}
  if(ascii(12,'VP8 ')&&b[23]===0x9d&&b[24]===0x01&&b[25]===0x2a)return {width:u16(26,true)&0x3fff,height:u16(28,true)&0x3fff};
  return null;
 }
 if(b.length>=4&&b[0]===0xff&&b[1]===0xd8){
  for(let i=2;i+9<b.length;){
   if(b[i]!==0xff){i++;continue;}
   const marker=b[i+1];if(marker===0xff){i++;continue;}if(marker===0xd8||marker===0x01||marker>=0xd0&&marker<=0xd7){i+=2;continue;}
   const length=u16(i+2);if(length<2)return null;
   if(marker>=0xc0&&marker<=0xcf&&![0xc4,0xc8,0xcc].includes(marker))return {width:u16(i+7),height:u16(i+5)};
   i+=2+length;
  }
 }
 return null;
}

/** Throws unless the header shows a supported image of a size that is safe to decode. */
export function checkImageHeader(bytes){
 const size=imageDimensions(bytes);
 if(!size)throw Error('Use a PNG, JPEG, WebP or GIF image.');
 if(!size.width||!size.height||size.width>MAX_SOURCE_EDGE||size.height>MAX_SOURCE_EDGE||size.width*size.height>MAX_SOURCE_PIXELS)throw Error('That image has too many pixels. Crop or shrink it first.');
 return size;
}

/** Decodes an image file and re-encodes it small enough to store. Browser only. */
export async function prepareScreenshot(file,index=1){
 if(!(file instanceof Blob)||!file.type.startsWith('image/'))throw Error('Choose an image file.');
 if(file.size>MAX_SOURCE_BYTES)throw Error('That image is too large. Use one under 20 MB.');
 // JPEG frame headers can follow large metadata blocks, so read enough of the file to find them.
 checkImageHeader(new Uint8Array(await file.slice(0,Math.min(file.size,1_048_576)).arrayBuffer()));
 let bitmap;try{bitmap=await createImageBitmap(file);}catch{throw Error('That image could not be read.');}
 try{
  for(const edge of [MAX_EDGE,1440,1080])for(const quality of [0.85,0.7,0.55]){
   const size=fitWithin(bitmap.width,bitmap.height,edge),canvas=document.createElement('canvas');
   canvas.width=size.width;canvas.height=size.height;canvas.getContext('2d').drawImage(bitmap,0,0,size.width,size.height);
   let dataUrl=canvas.toDataURL('image/webp',quality);
   if(!dataUrl.startsWith('data:image/webp'))dataUrl=canvas.toDataURL('image/jpeg',quality);
   if(dataUrl.length<=MAX_IMAGE_CHARS)return {dataUrl,ref:{id:crypto.randomUUID(),name:screenshotName(file,index),type:dataUrl.slice(5,dataUrl.indexOf(';')),width:size.width,height:size.height,bytes:dataUrl.length,addedAt:new Date().toISOString()}};
  }
 }finally{bitmap.close?.();}
 throw Error('That image is too detailed to store. Crop it and try again.');
}

const checkImage=dataUrl=>{if(typeof dataUrl!=='string'||dataUrl.length>MAX_IMAGE_CHARS||!DATA_URL.test(dataUrl))throw Error('Screenshot data is invalid.');return dataUrl;};

/** Pads the sealed value to the next multiple of PAD_STEP characters. */
export function padded(image){
 const length=JSON.stringify({image,pad:''}).length;
 return {image,pad:' '.repeat(Math.ceil(length/PAD_STEP)*PAD_STEP-length)};
}

/** Removes stored screenshots that no task refers to and that are older than ORPHAN_AGE_MS. */
export async function removeOrphanedScreenshots(store,tasks,now=Date.now()){
 const used=new Set(tasks.flatMap(t=>screenshotRefs(t).map(s=>s.id))),removed=[];
 for(const {id,storedAt} of await store.list()){
  if(used.has(id)||!(now-storedAt>=ORPHAN_AGE_MS))continue;
  try{await store.remove(id);removed.push(id);}catch{}
 }
 return removed;
}

/** Demo storage: this browser's localStorage. */
export function createLocalScreenshotStore(storage=globalThis.localStorage,prefix='relay-planner-demo-screenshot-',now=()=>Date.now()){
 const read=id=>{let value;try{value=JSON.parse(storage.getItem(prefix+id));}catch{}return value;};
 return {
  async put(id,dataUrl){try{storage.setItem(prefix+id,JSON.stringify({storedAt:now(),image:checkImage(dataUrl)}));}catch(err){throw Error(err?.message==='Screenshot data is invalid.'?err.message:'This browser has no room for more screenshots.');}},
  async get(id){return checkImage(read(id)?.image);},
  async remove(id){storage.removeItem(prefix+id);},
  async list(){const ids=[];for(let i=0;i<storage.length;i++){const key=storage.key(i);if(key?.startsWith(prefix)&&ID.test(key.slice(prefix.length)))ids.push(key.slice(prefix.length));}return ids.map(id=>({id,storedAt:Number(read(id)?.storedAt)||0}));},
 };
}

/** Account storage: each image is sealed to the vault key, bound to its own ID, and uploaded separately. */
export function createVaultScreenshotStore({keys,privateKey,accountId,seal,open,fetcher,endpoint='/.netlify/functions/attachments'}){
 const url=id=>{if(!ID.test(id))throw Error('Invalid screenshot ID.');return endpoint+'?id='+id;};
 const failure=async(r,fallback)=>{let message=fallback;try{message=(await r.json()).error||fallback;}catch{}return Error(message);};
 return {
  async put(id,dataUrl){
   const envelope=await seal(padded(checkImage(dataUrl)),keys.publicKey,accountId,'screenshot:'+id);
   const r=await fetcher(url(id),{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({envelope})});
   if(!r.ok)throw await failure(r,'Screenshot not saved. Try again.');
  },
  async get(id){
   const r=await fetcher(url(id),{method:'GET'});if(!r.ok)throw await failure(r,'Screenshot unavailable.');
   const {envelope}=await r.json();return checkImage((await open(envelope,privateKey,accountId,'screenshot:'+id)).image);
  },
  async remove(id){const r=await fetcher(url(id),{method:'DELETE'});if(!r.ok&&r.status!==404)throw await failure(r,'Screenshot not removed.');},
  async list(){
   const r=await fetcher(endpoint+'?list=1',{method:'GET'});if(!r.ok)throw await failure(r,'Screenshots unavailable.');
   const {screenshots}=await r.json();return Array.isArray(screenshots)?screenshots.filter(s=>ID.test(s?.id)&&Number.isFinite(s.storedAt)):[];
  },
 };
}
