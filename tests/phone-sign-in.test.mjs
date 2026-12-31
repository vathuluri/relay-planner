import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {accountGate} from '../scripts/account-shell.mjs';
import {wirePhoneSignIn} from '../public/phone-sign-in.js';

async function page(hash,run){
 const dom=new JSDOM(accountGate,{url:'https://relay.example/'+hash});
 const names=['document','location','history','addEventListener','fetch'];
 const old=Object.fromEntries(names.map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
 for(const name of names.slice(0,4))Object.defineProperty(globalThis,name,{value:name==='addEventListener'?dom.window.addEventListener.bind(dom.window):dom.window[name],configurable:true,writable:true});
 try{await run(dom.window.document);}finally{for(const [k,d] of Object.entries(old)){if(d)Object.defineProperty(globalThis,k,d);else delete globalThis[k];}dom.window.close();}
}

test('scanning only opens an approval view; explicit matching-code consent is required',async()=>{
 const id='a'.repeat(64);await page('#phone-sign-in='+id,async doc=>{
  let approvals=0;
  globalThis.fetch=async()=>Response.json({code:'123456',expiresAt:Date.now()+300000});
  const controller=wirePhoneSignIn({getIdentityUser:async()=>({id:'alice',email:'synthetic@example.invalid'}),api:async body=>{assert.equal(body.code,'123456');approvals++;return {ok:true};}});
  assert.equal(location.hash,'');assert.equal(await controller.approval(),true);assert.equal(approvals,0);
  const button=doc.getElementById('qr-sign-in-approve'),check=doc.getElementById('qr-sign-in-match');assert.equal(button.disabled,true);
  await button.onclick();assert.equal(approvals,0);
  check.checked=true;check.onchange();assert.equal(button.disabled,false);await button.onclick();assert.equal(approvals,1);
  assert.match(doc.getElementById('qr-sign-in-status').textContent,/keys were not transferred/);
 });
});

test('a phone without an existing Identity login cannot approve using only a QR session',async()=>{
 await page('#phone-sign-in='+'b'.repeat(64),async doc=>{
  const controller=wirePhoneSignIn({getIdentityUser:async()=>null,api:async()=>{throw Error('must not call');}});
  assert.equal(await controller.approval(),false);assert.equal(doc.getElementById('account-form').hidden,false);assert.equal(doc.getElementById('qr-sign-in-start').hidden,true);
 });
});

test('cancel waits for an in-flight redemption, then revokes its browser session',async()=>{
 await page('',async doc=>{
  const order=[];let finish,entered;
  const pending=new Promise(resolve=>{finish=resolve;}),started=new Promise(resolve=>{entered=resolve;});
  wirePhoneSignIn({getIdentityUser:async()=>null,renderQR:async()=>{},api:async body=>{
   order.push(body.action);
   if(body.action==='start')return {id:'a'.repeat(64),code:'123456',expiresAt:Date.now()+300000,url:'https://relay.example/#phone-sign-in='+'a'.repeat(64)};
   if(body.action==='poll')return {status:'approved',account:{label:'synthetic@example.invalid'}};
   if(body.action==='redeem'){entered();await pending;return {status:'signed-in'};}
   if(body.action==='cancel')throw Error('redemption won');return {ok:true};
  }});
  await doc.getElementById('qr-sign-in-start').onclick();
  const starting=doc.getElementById('qr-computer-continue').onclick();await started;
  const cancel=doc.getElementById('qr-sign-in-cancel').onclick();await new Promise(r=>setImmediate(r));assert.ok(!order.includes('logout'));
  finish();await Promise.all([starting,cancel]);assert.deepEqual(order,['start','poll','redeem','cancel','logout']);
 });
});
