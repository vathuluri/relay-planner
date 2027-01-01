import {randomBytes, randomInt, createHash,timingSafeEqual} from 'node:crypto';
import {pairingRequest,pairingResponse} from '../public/pairing-format.js';
export const QR_UNLOCK_KEY='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

export const REQUEST_TTL=5*60_000, SESSION_TTL=60*60_000;
export const REQUEST_COOKIE='__Host-relay-qr-request', SESSION_COOKIE='__Host-relay-qr-session';
const ID=/^[a-f0-9]{64}$/;
const token=()=>randomBytes(32).toString('hex');
const hash=value=>createHash('sha256').update(value).digest('hex');
const matchesProof=(secret,digest)=>ID.test(digest??'')&&timingSafeEqual(Buffer.from(hash(secret),'hex'),Buffer.from(digest,'hex'));
const headers={'Cache-Control':'private, no-store','Vary':'Cookie, Authorization','X-Content-Type-Options':'nosniff'};
const reply=(data,status=200,cookies=[])=>{const h=new Headers(headers);for(const c of cookies)h.append('Set-Cookie',c);return Response.json(data,{status,headers:h});};
const cookie=(name,value,seconds)=>`${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=${seconds}`;
export function readCookie(req,name){
 const values=(req.headers.get('cookie')??'').split(';').map(s=>s.trim()).filter(s=>s.startsWith(name+'=')).map(s=>s.slice(name.length+1));
 return values.length===1&&ID.test(values[0])?values[0]:null;
}
const identityUser=user=>typeof user?.id==='string'&&user.id.length>0&&user.id.length<=200;
const nativeAccount=user=>identityUser(user)&&typeof user.confirmedAt==='string'&&user.confirmedAt.length>0&&typeof user.updatedAt==='string'&&user.updatedAt.length>0;
const epochKey=id=>'epochs/'+encodeURIComponent(id);
const read=async(store,key)=>(await store.getWithMetadata(key,{type:'json',consistency:'strong'}));
const epoch=async(store,id)=>(await read(store,epochKey(id)))?.data?.value??null;

// A separate, opaque, one-hour browser session. Never copy the phone's Identity tokens.
// Validate the live account on every QR-authenticated request; account edits invalidate it.
export async function qrSessionUser(req,{store,getLiveUser,now=()=>Date.now()}){
 const secret=readCookie(req,SESSION_COOKIE);if(!secret)return null;
 const saved=(await read(store,'sessions/'+hash(secret)))?.data;
 if(!saved||saved.origin!==new URL(req.url).origin||!Number.isFinite(saved.expiresAt)||saved.expiresAt<=now()||!nativeAccount(saved.account))return null;
 if(saved.epoch!==await epoch(store,saved.account.id))return null;
 let live;try{live=await getLiveUser(saved.account.id);}catch{return null;}
 if(!nativeAccount(live)||live.id!==saved.account.id||live.updatedAt!==saved.account.updatedAt)return null;
 return {id:live.id,authMethod:'qr',expiresAt:saved.expiresAt};
}

async function limitedBody(req){
 const reader=req.body?.getReader();if(!reader)throw Error();let size=0,parts=[];
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024){await reader.cancel();throw Error();}parts.push(value);}}finally{reader.releaseLock();}
 return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

export function createQrAuthHandler({getNativeUser,getLiveUser,getStore,getVaultKeyId=async()=>null,now=()=>Date.now(),clientIp=()=>null}){
 return async req=>{
  if(new URL(req.url).protocol!=='https:')return reply({error:'HTTPS required.'},400);
  if(!['GET','POST'].includes(req.method))return reply({error:'Method not allowed.'},405);
  if(req.method==='POST'&&(req.headers.get('origin')!==new URL(req.url).origin||!req.headers.get('content-type')?.startsWith('application/json')))return reply({error:'Same-origin JSON required.'},403);
  try{
   const store=getStore();
   if(req.method==='GET'){
    const id=new URL(req.url).searchParams.get('request');
    if(id!==null){
     if(!ID.test(id))return reply({error:'Request unavailable.'},410);
     const row=(await read(store,'requests/'+id))?.data;
     if(!row||row.origin!==new URL(req.url).origin||row.expiresAt<=now()||row.status!=='pending')return reply({error:'Request unavailable or expired.'},410);
     // Public locator reveals only confirmation context, never an account or redemption proof.
     const native=row.unlock?await getNativeUser():null;
     return reply({code:row.code,expiresAt:row.expiresAt,...(native?.id&&row.unlock?{unlock:row.unlock}:{})});
    }
    let user=await getNativeUser();if(!user)user=await qrSessionUser(req,{store,getLiveUser,now});
    return reply({user:user?{id:user.id,authMethod:user.authMethod??'identity',...(user.authMethod==='qr'?{expiresAt:user.expiresAt,remainingSeconds:Math.max(0,Math.floor((user.expiresAt-now())/1000))}:{})}:null});
   }
   let body;try{body=await limitedBody(req);}catch{return reply({error:'Invalid request.'},400);}
   const allowed=body?.action==='start'?['action','id','unlock']:body?.action==='approve'?['action','id','code','unlock']:['action','id','code'];
   if(!body||typeof body!=='object'||Array.isArray(body)||Object.keys(body).some(k=>!allowed.includes(k)))return reply({error:'Invalid request.'},400);
   if(body.action==='start'){
    let unlock;
    if(body.unlock){try{unlock=pairingRequest(body.unlock);if(unlock.keyId!==QR_UNLOCK_KEY||unlock.expiresAt<=now()||unlock.expiresAt>now()+REQUEST_TTL+30000)throw Error();}catch{return reply({error:'Invalid unlock request.'},400);}}
    if(await getNativeUser()||await qrSessionUser(req,{store,getLiveUser,now}))return reply({error:'Sign out of this browser before requesting another account.'},409);
    // Rate key comes from the platform's connection IP, never a caller-supplied header.
    const ip=clientIp(req);if(typeof ip!=='string'||!ip)return reply({error:'Phone sign-in unavailable.'},503);
    const key='limits/'+hash(ip+':'+Math.floor(now()/60_000));
    let allowed=false;
    for(let n=0;n<3;n++){
     const old=await read(store,key),count=old?.data?.count??0;if(count>=10)return reply({error:'Wait a minute before requesting another code.'},429);
     const result=await store.setJSON(key,{count:count+1,expiresAt:now()+120_000},old?{onlyIfMatch:old.etag}:{onlyIfNew:true});if(result.modified){allowed=true;break;}
    }
    if(!allowed)return reply({error:'Try again shortly.'},409);
    const previous=readCookie(req,REQUEST_COOKIE);
    // Only one pending request per initiating browser. Cancel the previous locator if supplied.
    if(previous&&ID.test(body.id??'')){
     const old=await read(store,'requests/'+body.id);
     if(old&&matchesProof(previous,old.data?.proof)&&old.data.status==='pending')await store.setJSON('requests/'+body.id,{...old.data,status:'cancelled'},{onlyIfMatch:old.etag});
    }
    const id=token(),proof=token(),expiresAt=Math.min(now()+REQUEST_TTL,unlock?.expiresAt??Infinity),code=String(randomInt(1_000_000)).padStart(6,'0');
    const written=await store.setJSON('requests/'+id,{origin:new URL(req.url).origin,proof:hash(proof),expiresAt,code,status:'pending',...(unlock?{unlock}:{})},{onlyIfNew:true});
    if(!written.modified)return reply({error:'Try again.'},409);
    return reply({id,code,expiresAt,url:new URL('/#phone-sign-in='+id,req.url).href},200,[cookie(REQUEST_COOKIE,proof,REQUEST_TTL/1000)]);
   }
   if(body.action==='clear'){
    const secret=readCookie(req,SESSION_COOKIE);
    if(secret)await store.delete('sessions/'+hash(secret));
    return reply({ok:true},200,[cookie(SESSION_COOKIE,'',0),cookie(REQUEST_COOKIE,'',0)]);
   }
   if(body.action==='logout'||body.action==='revoke'){
    const user=await getNativeUser();
    if(body.action==='revoke'&&!user?.id)return reply({error:'Use your existing password sign-in to revoke other QR browsers.'},401);
    const secret=readCookie(req,SESSION_COOKIE);if(secret)await store.delete('sessions/'+hash(secret));
    // Signing out of the approving account also revokes its QR browser sessions.
    if(user?.id)await store.setJSON(epochKey(user.id),{value:token()});
    return reply({ok:true},200,[cookie(SESSION_COOKIE,'',0),cookie(REQUEST_COOKIE,'',0)]);
   }
   if(!['approve','reject','poll','redeem','cancel'].includes(body.action)||!ID.test(body.id??''))return reply({error:'Invalid request.'},400);
   const key='requests/'+body.id,saved=await read(store,key),row=saved?.data;
   if(!row||row.origin!==new URL(req.url).origin||row.expiresAt<=now())return reply({error:'Request expired. Start again.'},410);
   if(body.action==='approve'||body.action==='reject'){
    const user=await getNativeUser();if(!identityUser(user))return reply({error:'Sign in on your phone with your existing account first.'},401);
    if(row.status!=='pending')return reply({error:'Request is no longer pending.'},409);
    if(body.code!==row.code)return reply({error:'Confirmation code does not match.'},400);
    const live=await getLiveUser(user.id);
    if(!nativeAccount(live)||live.id!==user.id||typeof live.email!=='string'||!live.email||live.email.length>320)return reply({error:'Account unavailable.'},403);
    const next={...row,status:body.action==='approve'?'approved':'rejected'};
    if(body.action==='approve'){
     if(row.unlock){
      const keyId=await getVaultKeyId(live.id);let response;
      try{if(!keyId||body.unlock?.keyId!==keyId)throw Error();response=pairingResponse(body.unlock.response);}catch{return reply({error:'Unlock approval does not match the current vault.'},409);}
      next.unlock={...row.unlock,keyId};next.unlockResponse=response;
     }else if(body.unlock)return reply({error:'Unexpected unlock approval.'},400);
     next.account={id:live.id,updatedAt:live.updatedAt,confirmedAt:live.confirmedAt};next.epoch=await epoch(store,live.id);
    }
    if(row.expiresAt<=now())return reply({error:'Request expired. Start again.'},410);
    const changed=await store.setJSON(key,next,{onlyIfMatch:saved.etag});
    return changed.modified?reply({ok:true}):reply({error:'Request changed. Start again.'},409);
   }
   const proof=readCookie(req,REQUEST_COOKIE);
   if(!proof||!matchesProof(proof,row.proof))return reply({error:'Use the browser that requested this code.'},403);
   if(body.action==='cancel'){
    if(row.status==='consumed')return reply({error:'Request already used.'},409);
    const changed=await store.setJSON(key,{...row,status:'cancelled'},{onlyIfMatch:saved.etag});
    return changed.modified?reply({ok:true},200,[cookie(REQUEST_COOKIE,'',0)]):reply({error:'Request changed.'},409);
   }
   if(await getNativeUser())return reply({error:'This browser is already signed in. Cancel this QR request.'},409);
   if(row.status==='pending')return body.action==='poll'?reply({status:'pending'}):reply({error:'Approval required.'},409);
   if(row.status!=='approved')return reply({error:'Request was cancelled, rejected or already used.'},410);
   const live=await getLiveUser(row.account.id);
   if(!nativeAccount(live)||live.id!==row.account.id||live.updatedAt!==row.account.updatedAt||row.epoch!==await epoch(store,live.id))return reply({error:'Account changed. Start again.'},409);
   if(row.unlock&&await getVaultKeyId(live.id)!==row.unlock.keyId)return reply({error:'Encryption key changed. Start again.'},409);
   if(body.action==='poll')return reply({status:'approved',account:{label:live.email??'Your Relay account'}});
   // The requesting browser must also explicitly confirm the approving account.
   // A copied public QR must not silently log a victim into somebody else's account.
   if(body.code!==row.code)return reply({error:'Confirmation required.'},400);
   if(row.expiresAt<=now())return reply({error:'Request expired. Start again.'},410);
   const spent={...row,status:'consumed'};delete spent.unlockResponse;
   const consumed=await store.setJSON(key,spent,{onlyIfMatch:saved.etag});
   if(!consumed.modified)return reply({error:'Request already used.'},409);
   const secret=token(),expiresAt=now()+SESSION_TTL;
   // Consume first. A failed write/response requires starting again, never replaying a grant.
   const created=await store.setJSON('sessions/'+hash(secret),{origin:row.origin,account:row.account,epoch:row.epoch,expiresAt},{onlyIfNew:true});
   if(!created.modified)throw Error();
   return reply({status:'signed-in',expiresAt,...(row.unlock?{unlock:{accountId:live.id,request:row.unlock,response:row.unlockResponse}}:{})},200,[cookie(SESSION_COOKIE,secret,SESSION_TTL/1000),cookie(REQUEST_COOKIE,'',0)]);
  }catch{return reply({error:'Phone sign-in unavailable. Try again or use your password.'},503);}
 };
}
