import {FORMAT,validateEnvelope} from './envelopes.mjs';
const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'}});
export function createHabitsHandler({getUser,getStore}){return async req=>{
 let user;try{user=await getUser();}catch{}if(typeof user?.id!=='string'||!user.id||user.id.length>200)return reply({error:'Sign in required.'},401);
 if(!['GET','PUT'].includes(req.method))return reply({error:'Method not allowed.'},405);
 if(req.method==='PUT'&&(req.headers.get('origin')!==new URL(req.url).origin||!req.headers.get('content-type')?.startsWith('application/json')))return reply({error:'Same-origin JSON required.'},403);
 try{
  const store=getStore(),prefix='users/'+encodeURIComponent(user.id)+'/',key=prefix+'habits';
  const vault=await store.getWithMetadata(prefix+'schedule',{type:'json',consistency:'strong'});
  if(vault?.data?.format!==FORMAT||!vault.data.keys?.keyId)return reply({error:'Unlock an encrypted workspace first.'},409);
  const saved=await store.getWithMetadata(key,{type:'json',consistency:'strong'});
  if(saved&&saved.data.keyId!==vault.data.keys.keyId)return reply({error:'Habit encryption key changed. Nothing was overwritten.'},409);
  if(req.method==='GET')return reply({accountId:user.id,version:saved?.etag??null,record:saved?.data??null});
  let body;try{
   const reader=req.body?.getReader();if(!reader)throw Error();let size=0;const parts=[];
   try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2100000){await reader.cancel();return reply({error:'Habit history too large.'},413);}parts.push(value);}}finally{reader.releaseLock();}
   body=JSON.parse(Buffer.concat(parts).toString('utf8'));
  }catch{return reply({error:'Invalid habit update.'},400);}
  if(!body||Object.keys(body).some(k=>!['accountId','version','keyId','envelope'].includes(k))||body.accountId!==user.id||body.keyId!==vault.data.keys.keyId)return reply({error:'Account or key changed.'},409);
  if((saved?.etag??null)!==body.version)return reply({error:'Habits changed on another device. Reload before saving.'},409);
  let envelope;try{envelope=validateEnvelope(body.envelope);}catch{return reply({error:'Encrypted habit history required.'},400);}
  const written=await store.setJSON(key,{keyId:body.keyId,envelope},saved?{onlyIfMatch:saved.etag}:{onlyIfNew:true});
  return written.modified?reply({version:written.etag}):reply({error:'Habits changed on another device. Reload before saving.'},409);
 }catch{return reply({error:'Habits unavailable. Try again.'},503);}
};}
