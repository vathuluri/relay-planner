import {validateEnvelope} from './envelopes.mjs';
// Task screenshots are encrypted in the browser and stored one per blob, outside the schedule envelope,
// so a few images can't push the schedule past its size limit. The server only sees ciphertext,
// padded by the browser to fixed size steps so it doesn't reveal each image's size.
export const MAX_SCREENSHOT_CIPHERTEXT=3_000_000;
export const MAX_SCREENSHOTS_PER_ACCOUNT=300;
const MAX_BODY=MAX_SCREENSHOT_CIPHERTEXT+2_000;
const ID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const headers={'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'};
const reply=(data,status=200)=>Response.json(data,{status,headers});
export const attachmentPrefix=userId=>'users/'+encodeURIComponent(userId)+'/screenshots/';

/** Reads a request body, refusing it as soon as it passes `max` bytes instead of buffering all of it. */
async function readLimited(req,max){
 const declared=Number(req.headers.get('content-length'));if(Number.isFinite(declared)&&declared>max)return null;
 if(!req.body)return '';
 const reader=req.body.getReader(),chunks=[];let size=0;
 for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>max){await reader.cancel();return null;}chunks.push(value);}
 return Buffer.concat(chunks).toString('utf8');
}

export function createAttachmentHandler({getUser,getStore,now=()=>Date.now()}){return async req=>{
 let user;try{user=await getUser();}catch{}if(typeof user?.id!=='string'||!user.id||user.id.length>200)return reply({error:'Sign in required.'},401);
 if(!['GET','PUT','DELETE'].includes(req.method))return reply({error:'Method not allowed.'},405);
 const params=new URL(req.url).searchParams,prefix=attachmentPrefix(user.id);
 try{
  const store=getStore();
  // The owner's screenshot IDs and upload times, so the app can remove images no task refers to.
  if(req.method==='GET'&&params.get('list')==='1'){
   const {blobs}=await store.list({prefix});
   const items=await Promise.all(blobs.slice(0,MAX_SCREENSHOTS_PER_ACCOUNT*2).map(async b=>{const id=b.key.slice(prefix.length);if(!ID.test(id))return null;const meta=await store.getMetadata(b.key,{consistency:'strong'});return {id,storedAt:Number(meta?.metadata?.storedAt)||0};}));
   return reply({screenshots:items.filter(Boolean)});
  }
  const id=params.get('id')??'';if(!ID.test(id))return reply({error:'Invalid screenshot ID.'},400);
  const key=prefix+id;
  if(req.method==='GET'){const found=await store.get(key,{type:'json',consistency:'strong'});return found?reply({envelope:found}):reply({error:'Screenshot not found.'},404);}
  if(req.headers.get('origin')!==new URL(req.url).origin)return reply({error:'Request origin refused.'},403);
  if(req.method==='DELETE'){await store.delete(key);return reply({deleted:true});}
  if(!req.headers.get('content-type')?.startsWith('application/json'))return reply({error:'JSON required.'},415);
  const raw=await readLimited(req,MAX_BODY);if(raw===null)return reply({error:'Screenshot too large.'},413);
  let envelope;try{envelope=validateEnvelope(JSON.parse(raw).envelope,MAX_SCREENSHOT_CIPHERTEXT);}catch{return reply({error:'Encrypted screenshot required.'},400);}
  const full=async()=>(await store.list({prefix})).blobs.length>MAX_SCREENSHOTS_PER_ACCOUNT;
  if((await store.list({prefix})).blobs.length>=MAX_SCREENSHOTS_PER_ACCOUNT)return reply({error:'Screenshot storage is full. Remove some screenshots first.'},413);
  // IDs are random per upload; never overwrite, so a replayed or stale upload can't replace an image.
  const result=await store.setJSON(key,envelope,{onlyIfNew:true,metadata:{storedAt:now()}});
  if(!result.modified)return reply({error:'Screenshot already exists.'},409);
  // Uploads racing past the check above are undone, so the cap holds.
  if(await full()){await store.delete(key);return reply({error:'Screenshot storage is full. Remove some screenshots first.'},413);}
  return reply({stored:true});
 }catch{return reply({error:'Screenshot storage unavailable. Please try again.'},503);}
};}
