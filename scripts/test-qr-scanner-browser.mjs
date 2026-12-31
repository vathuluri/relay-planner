// Local HTTPS and a synthetic canvas video stream. Never opens a physical camera.
import https from 'node:https';
import {readFileSync,mkdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {build} from 'esbuild';
import {chromium} from '@playwright/test';
import assert from 'node:assert/strict';
import {qrScannerDialog} from './qr-scanner-shell.mjs';

mkdirSync('artifacts/qr-scanner',{recursive:true});
const key='artifacts/qr-scanner/key.pem',cert='artifacts/qr-scanner/cert.pem';
if(spawnSync('C:/Program Files/Git/usr/bin/openssl.exe',['req','-x509','-newkey','rsa:2048','-nodes','-keyout',key,'-out',cert,'-days','1','-subj','/CN=localhost'],{stdio:'ignore'}).status!==0)throw Error('Local test certificate unavailable');
const entry=await build({stdin:{resolveDir:process.cwd(),contents:`import QRCode from 'qrcode';import {wireQrScanner} from './public/qr-scanner.js';
const synthetic=document.createElement('canvas');await QRCode.toCanvas(synthetic,location.origin+'/#phone-sign-in='+ 'a'.repeat(64),{width:420,margin:4});
wireQrScanner({media:{async getUserMedia(constraints){if(constraints.audio!==false)throw Error('Audio requested');const feed=document.createElement('canvas');feed.width=synthetic.width;feed.height=synthetic.height;window.testStream=feed.captureStream(5);setTimeout(()=>feed.getContext('2d').drawImage(synthetic,0,0),50);return window.testStream;}},navigate:url=>{document.getElementById('result').textContent=url;}});`},bundle:true,format:'esm',write:false,external:['./qr-decoder-jsqr-1.4.0.js']});
const requests=[];
const server=https.createServer({key:readFileSync(key),cert:readFileSync(cert)},(req,res)=>{
 requests.push({method:req.method,url:req.url});
 res.setHeader('Permissions-Policy','camera=(self), microphone=(), geolocation=()');
 if(req.url==='/entry.js'){res.setHeader('Content-Type','text/javascript');res.end(entry.outputFiles[0].text);return;}
 if(req.url==='/qr-decoder-jsqr-1.4.0.js'){res.setHeader('Content-Type','text/javascript');res.end(readFileSync('dist/qr-decoder-jsqr-1.4.0.js'));return;}
 if(req.url==='/styles.css'){res.setHeader('Content-Type','text/css');res.end(readFileSync('public/styles.css'));return;}
 res.setHeader('Content-Type','text/html');res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self'");
 res.end(`<!doctype html><html><head><link rel="stylesheet" href="/styles.css"></head><body><button data-open-relay-scanner>Scan QR</button>${qrScannerDialog}<p id="result"></p><script type="module" src="/entry.js"></script></body></html>`);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let browser;
try{
 browser=await chromium.launch({channel:'msedge',headless:true});
 const context=await browser.newContext({ignoreHTTPSErrors:true,viewport:{width:390,height:844}}),page=await context.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 const origin=`https://127.0.0.1:${server.address().port}`;await page.goto(origin);await page.waitForLoadState('networkidle');
 assert.equal(requests.some(r=>r.url.includes('qr-decoder')),false);
 await page.getByRole('button',{name:'Scan QR',exact:true}).click();
 try{await page.getByText(origin+'/#phone-sign-in='+'a'.repeat(64),{exact:true}).waitFor({timeout:15000});}
 catch(error){console.log(JSON.stringify({status:await page.locator('#qr-scanner-status').textContent(),errors,requests}));throw error;}
 const stopped=await page.evaluate(()=>({closed:!document.getElementById('qr-scanner-dialog').open,cleared:document.getElementById('qr-scanner-video').srcObject===null,ended:window.testStream.getTracks().every(t=>t.readyState==='ended')}));
 assert.deepEqual(stopped,{closed:true,cleared:true,ended:true});assert.deepEqual(errors,[]);
 assert.equal(requests.filter(r=>r.url==='/qr-decoder-jsqr-1.4.0.js').length,1);assert.ok(requests.every(r=>r.method==='GET'));
 console.log('PASS: local QR decoded from synthetic video in a phone-sized HTTPS browser, decoder loaded only on tap, stream stopped before navigation, no camera-frame uploads. Physical iPhone camera not tested.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
