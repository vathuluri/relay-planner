// Synthetic, isolated browser integration. It does not use a real Identity account.
import https from 'node:https';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {accountGate} from './account-shell.mjs';
import {createVaultKeys,seal} from '../public/crypto.js';
import {qrSessionUser} from '../server/qr-auth.mjs';
import {createQrAuthHandler} from '../server/qr-auth.mjs';

mkdirSync('artifacts/qr-test',{recursive:true});
const cert='artifacts/qr-test/cert.pem',key='artifacts/qr-test/key.pem';
const created=spawnSync('C:/Program Files/Git/usr/bin/openssl.exe',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost'],{stdio:'ignore'});
if(created.status!==0)throw Error('Local HTTPS test certificate could not be generated.');
const syntheticVault=await createVaultKeys('synthetic-account');
const syntheticData={accountId:'synthetic-account',vault:{keys:syntheticVault.record,transferEnvelope:await seal({recovery:syntheticVault.recovery},syntheticVault.record.publicKey,'synthetic-account','device-transfer:'+syntheticVault.record.keyId),envelope:await seal({tasks:[{id:'browser-task'}]},syntheticVault.record.publicKey,'synthetic-account','schedule')}};
const result=await build({stdin:{contents:`import {wirePhoneSignIn,phoneSignInApi} from './public/phone-sign-in.js';
import {createQrUnlock,approveQrUnlock,receiveQrUnlock} from './public/qr-unlock.js';
import {unlockVault,open} from './public/crypto.js';
const controller=wirePhoneSignIn({getIdentityUser:async()=>{const r=await fetch('/test-native');return (await r.json()).user;},createUnlock:createQrUnlock,
 prepareUnlock:async request=>{const r=await fetch('/test-vault');if(!r.ok)throw Error('Native login required');const {data,recovery}=await r.json();const privateKey=await unlockVault(data.vault.keys,recovery,data.accountId);return ()=>approveQrUnlock(request,data,{keys:data.vault.keys,privateKey});},
 onSignedIn:async(local,grant)=>{const r=await fetch('/test-schedule');if(!r.ok)throw Error('Session required');const data=await r.json();const privateKey=await receiveQrUnlock(local,grant,data);const saved=await open(data.vault.envelope,privateKey,data.accountId,'schedule');if(saved.tasks[0].id!=='browser-task')throw Error('Wrong data');document.getElementById('test-result').textContent='Signed in and decrypted';}});
await controller.approval();`,resolveDir:process.cwd()},bundle:true,format:'esm',write:false});
const rows=new Map();let version=0;
const store={async getWithMetadata(k){return structuredClone(rows.get(k)??null);},async setJSON(k,data,opts={}){const old=rows.get(k);if(opts.onlyIfNew&&old||opts.onlyIfMatch&&old?.etag!==opts.onlyIfMatch)return {modified:false};rows.set(k,{data:structuredClone(data),etag:String(++version)});return {modified:true};},async delete(k){rows.delete(k);}};
const native={id:'synthetic-account',email:'synthetic@example.invalid',confirmedAt:'confirmed',updatedAt:'v1'};
const server=https.createServer({key:readFileSync(key),cert:readFileSync(cert)},async(req,res)=>{
 try{
  const origin=`https://127.0.0.1:${server.address().port}`,path=new URL(req.url,origin).pathname;
  if(path==='/entry.js'){res.setHeader('Content-Type','text/javascript');res.end(result.outputFiles[0].text);return;}
  if(path==='/test-native'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({user:req.headers.cookie?.includes('test_identity=alice')?native:null}));return;}
  if(path==='/test-vault'){if(!req.headers.cookie?.includes('test_identity=alice')){res.writeHead(401);res.end();return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:syntheticData,recovery:syntheticVault.recovery}));return;}
  if(path==='/test-schedule'){const request=new Request(origin,{headers:req.headers});const user=await qrSessionUser(request,{store,getLiveUser:async id=>id===native.id?native:null});if(!user){res.writeHead(401);res.end();return;}res.setHeader('Content-Type','application/json');res.end(JSON.stringify(syntheticData));return;}
  if(path==='/api/phone-sign-in'){
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const request=new Request(new URL(req.url,origin),{method:req.method,headers:req.headers,...(req.method!=='GET'?{body:Buffer.concat(chunks)}:{})});
   const handler=createQrAuthHandler({getStore:()=>store,getVaultKeyId:async()=>syntheticVault.record.keyId,getNativeUser:async()=>req.headers.cookie?.includes('test_identity=alice')?native:null,getLiveUser:async id=>id===native.id?native:null,clientIp:()=> 'synthetic-browser'});
   const answer=await handler(request);res.writeHead(answer.status,{...Object.fromEntries(answer.headers),'set-cookie':answer.headers.getSetCookie()});res.end(await answer.text());return;
  }
  res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'");res.end(`<!doctype html><html><body>${accountGate}<p id="test-result"></p><script type="module" src="/entry.js"></script></body></html>`);
 }catch{res.writeHead(500);res.end('Synthetic test error');}
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const origin=`https://127.0.0.1:${server.address().port}`;
 const desktop=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:1100,height:800}}),phone=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844}});
 await phone.addCookies([{name:'test_identity',value:'alice',url:origin,httpOnly:true,secure:true,sameSite:'Strict'}]);
 const page=await desktop.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.getByRole('button',{name:'Sign in with your phone',exact:true}).click();
 await page.waitForFunction(()=>/^\d{6}$/.test(document.getElementById('qr-sign-in-code').textContent));
 const qr=await page.locator('#qr-sign-in-canvas').evaluate(c=>({width:c.width,data:c.toDataURL()}));assert.ok(qr.width>100&&qr.data.length>1000);
 const pending=[...rows].find(([k,v])=>k.startsWith('requests/')&&v.data.status==='pending');assert.ok(pending);
 const approval=await phone.newPage();await approval.goto(origin+'/#phone-sign-in='+pending[0].slice('requests/'.length));
 await approval.getByRole('button',{name:'Sign in and unlock computer'}).waitFor();
 assert.equal(await approval.locator('#qr-sign-in-code').textContent(),await page.locator('#qr-sign-in-code').textContent());
 assert.equal(await approval.getByRole('button',{name:'Sign in and unlock computer'}).isDisabled(),true);
 await approval.getByRole('checkbox',{name:'I requested this sign-in and the code matches my computer'}).check();
 await approval.getByRole('button',{name:'Sign in and unlock computer'}).click();
 await page.getByRole('button',{name:'Continue as synthetic@example.invalid'}).waitFor({timeout:15000});
 assert.equal((await desktop.cookies()).some(c=>c.name==='__Host-relay-qr-session'),false);
 await page.getByRole('button',{name:'Continue as synthetic@example.invalid'}).click();
 await page.getByText('Signed in and decrypted',{exact:true}).waitFor({timeout:15000});
 const session=(await desktop.cookies()).find(c=>c.name==='__Host-relay-qr-session');assert.ok(session?.httpOnly&&session.secure&&session.sameSite==='Strict');
 assert.ok(!(await page.evaluate(()=>document.cookie)).includes('__Host-relay-qr-session'));
 const response=await page.evaluate(async()=>{const r=await fetch('/api/phone-sign-in',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'logout'})});return r.status;});assert.equal(response,200);
 assert.equal((await desktop.cookies()).some(c=>c.name==='__Host-relay-qr-session'),false);assert.deepEqual(errors,[]);
 console.log('PASS: combined single-consent encrypted unlock; two isolated HTTPS browser contexts, locally rendered QR, explicit phone approval, HttpOnly browser session, and logout. Synthetic Identity adapter only.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
