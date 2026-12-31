import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createQrAuthHandler,qrSessionUser,REQUEST_COOKIE,SESSION_COOKIE,REQUEST_TTL,SESSION_TTL} from '../server/qr-auth.mjs';
import {createRelayUserResolver} from '../server/relay-identity.mjs';

function fixture(){
 const rows=new Map();let version=0,time=1_000_000,user=null,live={id:'alice',email:'alice@example.invalid',confirmedAt:'confirmed',updatedAt:'v1'};
 const store={async getWithMetadata(key){return structuredClone(rows.get(key)??null);},async setJSON(key,data,condition={}){
  const current=rows.get(key);if(condition.onlyIfNew&&current||condition.onlyIfMatch&&current?.etag!==condition.onlyIfMatch)return {modified:false};
  rows.set(key,{data:structuredClone(data),etag:String(++version)});return {modified:true};
 },async delete(key){rows.delete(key);}};
 const deps={getNativeUser:async()=>user,getLiveUser:async id=>live?.id===id?live:null,getStore:()=>store,now:()=>time,clientIp:()=> 'synthetic-ip'};
 const handler=createQrAuthHandler(deps);
 const request=(body,cookies='',options={})=>new Request('https://relay.example/api/phone-sign-in'+(options.query??''),{method:body?'POST':'GET',headers:{origin:options.origin??'https://relay.example','content-type':'application/json',cookie:cookies},...(body?{body:JSON.stringify(body)}:{})});
 const call=(body,cookies='',options)=>handler(request(body,cookies,options));
 const cookies=r=>r.headers.getSetCookie().filter(s=>!s.includes('Max-Age=0')).map(s=>s.split(';')[0]).join('; ');
 const start=async()=>{const r=await call({action:'start'});assert.equal(r.status,200);return {...await r.json(),cookie:cookies(r)};};
 return {rows,store,deps,request,call,cookies,start,user:value=>{user=value;},live:value=>{live=value;},advance:ms=>{time+=ms;},native:()=>live};
}

test('QR locator grants no login; explicit native account approval and initiating cookie are required',async()=>{
 const f=fixture(),s=await f.start();
 assert.equal((await f.call({action:'poll',id:s.id})).status,403);
 assert.deepEqual(await (await f.call({action:'poll',id:s.id},s.cookie)).json(),{status:'pending'});
 assert.equal((await f.call({action:'approve',id:s.id,code:s.code})).status,401);
 f.user(f.native());
 assert.equal((await f.call({action:'approve',id:s.id,code:'wrong'})).status,400);
 assert.equal((await f.call({action:'approve',id:s.id,code:s.code})).status,200);
 f.user(null);
 const approval=await f.call({action:'poll',id:s.id},s.cookie);assert.equal((await approval.json()).account.label,'alice@example.invalid');assert.equal(approval.headers.getSetCookie().length,0);
 assert.equal((await f.call({action:'redeem',id:s.id},s.cookie)).status,400);
 const r=await f.call({action:'redeem',id:s.id,code:s.code},s.cookie);assert.equal(r.status,200);assert.equal((await r.json()).status,'signed-in');
 const session=f.cookies(r);assert.ok(session.startsWith(SESSION_COOKIE+'='));
 const verified=await qrSessionUser(f.request(null,session),{store:f.store,getLiveUser:f.deps.getLiveUser,now:f.deps.now});assert.equal(verified.id,'alice');
 assert.equal(await qrSessionUser(new Request('https://another-deploy.example',{headers:{cookie:session}}),{store:f.store,getLiveUser:f.deps.getLiveUser,now:f.deps.now}),null);
 assert.equal((await f.call({action:'poll',id:s.id},s.cookie)).status,410);
 assert.equal((await f.call({action:'approve',id:s.id,code:s.code})).status,401);
 const serialized=JSON.stringify([...f.rows]);assert.ok(!serialized.includes(s.cookie.split('=')[1]));assert.ok(!serialized.includes(session.split('=')[1]));
 for(const c of r.headers.getSetCookie()){assert.match(c,/Secure/);assert.match(c,/HttpOnly/);assert.match(c,/SameSite=Strict/);assert.match(c,/Path=\//);}
 assert.equal(r.headers.get('cache-control'),'private, no-store');
});

test('approval and redemption races are single-use; wrong or duplicate browser cookies fail',async()=>{
 const f=fixture(),s=await f.start();f.user(f.native());
 const approvals=await Promise.all([1,2].map(()=>f.call({action:'approve',id:s.id,code:s.code})));assert.deepEqual(approvals.map(r=>r.status).sort(),[200,409]);
 f.user(null);
 assert.equal((await f.call({action:'poll',id:s.id},s.cookie+'; '+s.cookie)).status,403);
 const results=await Promise.all([1,2].map(()=>f.call({action:'redeem',id:s.id,code:s.code},s.cookie)));assert.equal(results.filter(r=>r.status===200).length,1);
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith('sessions/')).length,1);
});

test('expiry, cancellation and rejection never create a session',async()=>{
 for(const action of ['cancel','reject','expire']){
  const f=fixture(),s=await f.start();
  if(action==='expire')f.advance(REQUEST_TTL+1);
  else {if(action==='reject')f.user(f.native());assert.equal((await f.call({action,id:s.id,code:s.code},s.cookie)).status,200);f.user(null);}
  assert.equal((await f.call({action:'poll',id:s.id},s.cookie)).status,410);
  assert.equal([...f.rows.keys()].filter(k=>k.startsWith('sessions/')).length,0);
 }
});

test('account changes, deletion, sign-out and absolute session expiry revoke QR authorization',async()=>{
 for(const reason of ['change','delete','logout','phone-logout','revoke','expire']){
  const f=fixture(),s=await f.start();f.user(f.native());await f.call({action:'approve',id:s.id,code:s.code});f.user(null);
  const r=await f.call({action:'redeem',id:s.id,code:s.code},s.cookie),cookie=f.cookies(r);
  if(reason==='change')f.live({...f.native(),updatedAt:'v2'});
  if(reason==='delete')f.live(null);
  if(reason==='logout')await f.call({action:'logout'},cookie);
  if(reason==='phone-logout'){f.user(f.native());await f.call({action:'logout'});f.user(null);}
  if(reason==='revoke'){assert.equal((await f.call({action:'revoke'},cookie)).status,401);f.user(f.native());await f.call({action:'revoke'});f.user(null);}
  if(reason==='expire')f.advance(SESSION_TTL+1);
  assert.equal(await qrSessionUser(f.request(null,cookie),{store:f.store,getLiveUser:f.deps.getLiveUser,now:f.deps.now}),null,reason);
 }
});

test('CSRF, foreign proof, unknown actions, oversized bodies and start abuse are refused',async()=>{
 const f=fixture(),s=await f.start();
 assert.equal((await f.call({action:'poll',id:s.id},s.cookie,{origin:'https://attacker.example'})).status,403);
 assert.equal((await f.call({action:'cancel',id:s.id},REQUEST_COOKIE+'='+'a'.repeat(64))).status,403);
 assert.equal((await f.call({action:'unknown'})).status,400);
 assert.equal((await f.call({action:'start',data:'x'.repeat(1100)})).status,400);
 for(let i=1;i<10;i++)await f.start();assert.equal((await f.call({action:'start'})).status,429);
 f.advance(60_000);f.user(f.native());assert.equal((await f.call({action:'start'})).status,409);
});

test('public request view never reveals the approving account, proof or session',async()=>{
 const f=fixture(),s=await f.start();const view=await f.call(null,'',{query:'?request='+s.id});
 assert.deepEqual(await view.json(),{code:s.code,expiresAt:s.expiresAt});
 f.user(f.native());await f.call({action:'approve',id:s.id,code:s.code});
 assert.equal((await f.call(null,'',{query:'?request='+s.id})).status,410);
});

test('existing Identity authorization is unchanged and does not depend on QR storage',async()=>{
 const native={id:'existing',roles:['original'],email:'synthetic@example.invalid'};
 const resolver=createRelayUserResolver({nativeUser:async()=>native,getStore:()=>{throw Error('QR store unavailable');},getLiveUser:()=>{throw Error();}});
 assert.equal(await resolver(new Request('https://relay.example')),native);
});

test('account revalidation and storage failures fail closed without issuing a session',async()=>{
 const f=fixture(),s=await f.start();f.user(f.native());await f.call({action:'approve',id:s.id,code:s.code});f.user(null);f.live(null);
 assert.equal((await f.call({action:'poll',id:s.id},s.cookie)).status,409);
 assert.equal([...f.rows.keys()].filter(k=>k.startsWith('sessions/')).length,0);
 const unavailable=createQrAuthHandler({...f.deps,getStore:()=>{throw Error('private backend details');}});
 const result=await unavailable(f.request({action:'start'}));assert.equal(result.status,503);assert.ok(!(await result.text()).includes('private backend'));
});

test('password sign-in cannot leave an older QR session as a dormant fallback',async()=>{
 const f=fixture(),s=await f.start();f.user(f.native());await f.call({action:'approve',id:s.id,code:s.code});
 assert.equal((await f.call({action:'redeem',id:s.id,code:s.code},s.cookie)).status,409);
 f.user(null);const r=await f.call({action:'redeem',id:s.id,code:s.code},s.cookie),cookie=f.cookies(r);
 f.user(f.native());assert.equal((await f.call({action:'clear'},cookie)).status,200);f.user(null);
 assert.equal(await qrSessionUser(f.request(null,cookie),{store:f.store,getLiveUser:f.deps.getLiveUser,now:f.deps.now}),null);
});

test('verified Identity claims may be minimal; live account confirmation remains mandatory',async()=>{
 const f=fixture(),s=await f.start();f.user({id:'alice'});
 f.live({...f.native(),confirmedAt:''});assert.equal((await f.call({action:'approve',id:s.id,code:s.code})).status,403);
 f.live({...f.native(),confirmedAt:'confirmed'});assert.equal((await f.call({action:'approve',id:s.id,code:s.code})).status,200);
});
