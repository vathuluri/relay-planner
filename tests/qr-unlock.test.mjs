import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVaultKeys,seal,open} from '../public/crypto.js';
import {createQrUnlock,approveQrUnlock,receiveQrUnlock} from '../public/qr-unlock.js';
import {createQrAuthHandler,REQUEST_TTL} from '../server/qr-auth.mjs';
import {prepareVault} from '../public/vault-client.js';
import {JSDOM} from 'jsdom';
import {accountGate} from '../scripts/account-shell.mjs';

const accountId='synthetic-account',vault=await createVaultKeys(accountId);
const transferEnvelope=await seal({recovery:vault.recovery},vault.record.publicKey,accountId,'device-transfer:'+vault.record.keyId);
const data={accountId,vault:{keys:vault.record,transferEnvelope}};
const unlocked={keys:vault.record,privateKey:vault.privateKey};
const envelope=await seal({tasks:[{id:'synthetic-task'}]},vault.record.publicKey,accountId,'schedule');
function fixture(){
 const rows=new Map();let version=0,user=null,time=Date.now(),keyId=vault.record.keyId;
 const native={id:accountId,email:'synthetic@example.invalid',confirmedAt:'confirmed',updatedAt:'v1'};
 const store={async getWithMetadata(k){return structuredClone(rows.get(k)??null);},async setJSON(k,data,opts={}){const old=rows.get(k);if(opts.onlyIfNew&&old||opts.onlyIfMatch&&old?.etag!==opts.onlyIfMatch)return {modified:false};rows.set(k,{data:structuredClone(data),etag:String(++version)});return {modified:true};},async delete(k){rows.delete(k);}};
 const handler=createQrAuthHandler({getStore:()=>store,getNativeUser:async()=>user,getLiveUser:async id=>id===accountId?native:null,getVaultKeyId:async()=>keyId,now:()=>time,clientIp:()=> 'synthetic-ip'});
 const call=(body,cookie='',query='')=>handler(new Request('https://relay.example/api/phone-sign-in'+query,{method:body?'POST':'GET',headers:{origin:'https://relay.example','content-type':'application/json',cookie},...(body?{body:JSON.stringify(body)}:{})}));
 const start=async()=>{const local=await createQrUnlock();const r=await call({action:'start',unlock:local.request});assert.equal(r.status,200);return {local,...await r.json(),cookie:r.headers.getSetCookie()[0].split(';')[0]};};
 const approve=async s=>{user=native;const unlock=await approveQrUnlock(s.local.request,data,unlocked);return call({action:'approve',id:s.id,code:s.code,unlock});};
 return {rows,call,start,approve,user:v=>{user=v;},native,rotate:()=>{keyId='BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB=';},advance:n=>{time+=n;}};
}
test('one phone grant signs in and decrypts only in the initiating page; no plaintext secret stored',async()=>{
 const f=fixture(),s=await f.start();
 const publicView=await (await f.call(null,'','?request='+s.id)).json();assert.equal(publicView.unlock,undefined);
 f.user(f.native);const phoneView=await (await f.call(null,'','?request='+s.id)).json();assert.deepEqual(phoneView.unlock,s.local.request);
 assert.equal((await f.approve(s)).status,200);f.user(null);
 const poll=await (await f.call({action:'poll',id:s.id},s.cookie)).json();assert.equal(poll.unlock,undefined);
 assert.equal((await f.call({action:'redeem',id:s.id,code:s.code})).status,403);
 const r=await f.call({action:'redeem',id:s.id,code:s.code},s.cookie);assert.equal(r.status,200);const grant=(await r.json()).unlock;
 const privateKey=await receiveQrUnlock(s.local,grant,data);assert.deepEqual(await open(envelope,privateKey,accountId,'schedule'),{tasks:[{id:'synthetic-task'}]});
 assert.equal((await f.call({action:'redeem',id:s.id,code:s.code},s.cookie)).status,410);
 const stored=JSON.stringify([...f.rows]);assert.ok(!stored.includes(vault.recovery));assert.ok(!stored.includes(grant.response.ciphertext));
});
test('wrong account, substituted request/key, tampering, lost private key and expired client grants fail closed',async()=>{
 const local=await createQrUnlock(),response=await approveQrUnlock(local.request,data,unlocked);
 const grant={accountId,request:{...local.request,keyId:response.keyId},response:response.response};
 await assert.rejects(receiveQrUnlock(local,{...grant,accountId:'another-account'},data));
 await assert.rejects(receiveQrUnlock(local,{...grant,request:{...grant.request,id:'a'.repeat(64)}},data));
 await assert.rejects(receiveQrUnlock(await createQrUnlock(),grant,data));
 await assert.rejects(receiveQrUnlock(null,grant,data));
 await assert.rejects(receiveQrUnlock(local,{...grant,response:{...grant.response,iv:'AAAAAAAAAAAAAAAA'}},data));
 await assert.rejects(receiveQrUnlock(local,grant,{...data,vault:{...data.vault,keys:{...data.vault.keys,keyId:'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB='}}}));
 await assert.rejects(approveQrUnlock(local.request,data,unlocked,local.request.expiresAt+1));
 await assert.rejects(approveQrUnlock(local.request,{...data,vault:{keys:vault.record}},unlocked));
 const expiredLocal={...local,request:{...local.request,expiresAt:Date.now()-1}};
 await assert.rejects(receiveQrUnlock(expiredLocal,{...grant,request:{...expiredLocal.request,keyId:response.keyId}},data));
});
test('verified QR private key enters the existing vault without another unlock prompt; invalid keys cannot enter',async()=>{
 const dom=new JSDOM(accountGate),old=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{value:dom.window.document,configurable:true});
 try{
  const schedule={...data,vault:{...data.vault,envelope},feed:[]};
  const result=await prepareVault(schedule,{approvedPrivateKey:vault.privateKey});assert.equal(result.privateKey,vault.privateKey);assert.equal(document.getElementById('vault-gate').hidden,true);
  const wrong=await createVaultKeys('another-account');await assert.rejects(prepareVault(schedule,{approvedPrivateKey:wrong.privateKey}));
 }finally{if(old)Object.defineProperty(globalThis,'document',old);else delete globalThis.document;dom.window.close();}
});
test('missing unlock, wrong vault, rotation, cancellation, expiry and redemption races cannot replay unlock',async()=>{
 for(const reason of ['missing','wrong-vault','rotation','cancel','expire','race']){
  const f=fixture(),s=await f.start();f.user(f.native);
  if(reason==='missing'){assert.equal((await f.call({action:'approve',id:s.id,code:s.code})).status,409);continue;}
  if(reason==='wrong-vault'){f.rotate();assert.equal((await f.approve(s)).status,409);continue;}
  assert.equal((await f.approve(s)).status,200);f.user(null);
  if(reason==='rotation')f.rotate();
  if(reason==='cancel')assert.equal((await f.call({action:'cancel',id:s.id},s.cookie)).status,200);
  if(reason==='expire')f.advance(REQUEST_TTL+1);
  const redeem=()=>f.call({action:'redeem',id:s.id,code:s.code},s.cookie);
  if(reason==='race'){const results=await Promise.all([redeem(),redeem()]);assert.equal(results.filter(r=>r.status===200).length,1);}
  else{assert.notEqual((await redeem()).status,200);assert.equal([...f.rows.keys()].filter(k=>k.startsWith('sessions/')).length,0);}
 }
});
