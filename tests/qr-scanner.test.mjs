import {test} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import QRCode from 'qrcode';
import decode from '../public/qr-decoder-jsqr-1.4.0.js';
import {wireQrScanner,relaySignInQr} from '../public/qr-scanner.js';
import {qrScannerDialog} from '../scripts/qr-scanner-shell.mjs';

const origin='https://relay.example',url=origin+'/#phone-sign-in='+'a'.repeat(64);
function fixture(options={}){
 const dom=new JSDOM('<button data-open-relay-scanner>Scan QR</button>'+qrScannerDialog),doc=dom.window.document;
 const dialog=doc.getElementById('qr-scanner-dialog'),video=doc.getElementById('qr-scanner-video');
 dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.dispatchEvent(new dom.window.Event('close'));};
 video.play=async()=>{};video.pause=()=>{};
 for(const [key,value] of Object.entries({videoWidth:1280,videoHeight:720,readyState:2}))Object.defineProperty(video,key,{value,configurable:true});
 const schedule=new Map(),frames=[],canvas={width:0,height:0,getContext:()=>({drawImage(){},getImageData(x,y,width,height){const f={data:new Uint8ClampedArray(width*height*4).fill(17),width,height};frames.push(f);return f;}})};
 let sequence=0,stopped=0,requests=0,constraints,navigated=null;
 const track={stop(){stopped++;}},stream={getTracks:()=>[track]},events=new EventTarget();
 const controller=wireQrScanner({root:doc,origin,secure:()=>true,events,makeCanvas:()=>canvas,navigate:target=>{assert.equal(stopped,1);navigated=target;},
  media:{async getUserMedia(c){requests++;constraints=c;return stream;}},loadDecoder:async()=>()=>null,
  schedule:(fn,ms)=>{const id=++sequence;schedule.set(id,{fn,ms});return id;},cancelSchedule:id=>schedule.delete(id),...options});
 return {controller,doc,dom,dialog,video,events,stream,canvas,frames,schedule,track,get stopped(){return stopped;},get requests(){return requests;},get constraints(){return constraints;},get navigated(){return navigated;}};
}

test('only exact HTTPS sign-in codes for the current Relay origin are accepted',()=>{
 assert.equal(relaySignInQr(url,origin),url);
 for(const value of ['javascript:alert(1)','data:text/html,x','https://evil.example/#phone-sign-in='+'a'.repeat(64),url+'&other=1',url.replace('/#','/redirect#'),url.replace('/#','/?next=evil#'),url.replace('https:','http:'),url.replace('https://','https://user:pass@'),url.replace('phone-sign-in','recovery'),url+'x','x'.repeat(513)])assert.equal(relaySignInQr(value,origin),null,value);
});

test('pinned pure-JavaScript decoder reads a real QR image locally',()=>{
 const qr=QRCode.create(url,{errorCorrectionLevel:'M'}),scale=4,size=(qr.modules.size+8)*scale,pixels=new Uint8ClampedArray(size*size*4).fill(255);
 for(let y=0;y<qr.modules.size;y++)for(let x=0;x<qr.modules.size;x++)if(qr.modules.get(y,x))for(let dy=0;dy<scale;dy++)for(let dx=0;dx<scale;dx++){
  const at=(((y+4)*scale+dy)*size+(x+4)*scale+dx)*4;pixels[at]=pixels[at+1]=pixels[at+2]=0;
 }
 assert.equal(decode(pixels,size,size,{inversionAttempts:'dontInvert'}).data,url);
});

test('camera starts only on request, never asks for audio, bounds frames, and stops and clears on close',async()=>{
 const f=fixture();assert.equal(f.requests,0);await f.controller.start();assert.equal(f.requests,1);assert.equal(f.constraints.audio,false);assert.equal(f.constraints.video.facingMode.ideal,'environment');assert.equal(f.video.playsInline,true);assert.equal(f.video.muted,true);
 assert.ok(f.canvas.width<=720&&f.canvas.height<=720);assert.ok(f.frames[0].data.every(value=>value===0));
 f.controller.close();assert.equal(f.stopped,1);assert.equal(f.video.srcObject,null);assert.equal(f.canvas.width,0);assert.equal(f.canvas.height,0);assert.equal(f.schedule.size,0);f.dom.window.close();
});

test('a valid scan stops the camera before navigation; foreign QR contents never navigate',async()=>{
 const good=fixture({loadDecoder:async()=>()=>({data:url})});await good.controller.start();assert.equal(good.navigated,url);assert.equal(good.dialog.open,false);good.dom.window.close();
 const bad=fixture({loadDecoder:async()=>()=>({data:'https://evil.example'})});await bad.controller.start();assert.equal(bad.navigated,null);assert.match(bad.doc.getElementById('qr-scanner-status').textContent,/not a sign-in QR/);bad.controller.close();bad.dom.window.close();
});

test('closing while camera permission is pending stops a late stream without attaching it',async()=>{
 let grant,requested;const pending=new Promise(r=>{grant=r;}),started=new Promise(r=>{requested=r;});
 const f=fixture({media:{getUserMedia(){requested();return pending;}}});const opening=f.controller.start();await started;f.controller.close();grant(f.stream);await opening;assert.equal(f.stopped,1);assert.equal(f.video.srcObject,null);assert.equal(f.dialog.open,false);f.dom.window.close();
});

test('permission denial, backgrounding, page exit and timeout stop capture without auto-restarting',async()=>{
 const denied=fixture({media:{async getUserMedia(){throw Object.assign(Error(),{name:'NotAllowedError'});}}});await denied.controller.start();assert.match(denied.doc.getElementById('qr-scanner-status').textContent,/not allowed/);assert.equal(denied.doc.getElementById('qr-scanner-retry').hidden,false);denied.controller.close();denied.dom.window.close();
 for(const reason of ['background','pagehide','timeout']){
  const f=fixture();await f.controller.start();
  if(reason==='background'){Object.defineProperty(f.doc,'visibilityState',{value:'hidden'});f.doc.dispatchEvent(new f.dom.window.Event('visibilitychange'));}
  if(reason==='pagehide')f.events.dispatchEvent(new Event('pagehide'));
  if(reason==='timeout')[...f.schedule.values()].find(t=>t.ms===90000).fn();
  assert.equal(f.stopped,1,reason);assert.equal(f.video.srcObject,null);assert.equal(f.requests,1);f.controller.close();f.dom.window.close();
 }
});

test('unsaved tasks prevent scanner navigation and do not open the camera',async()=>{
 const f=fixture();const saving=f.doc.createElement('span');saving.id='sync-state';saving.textContent='Not saved';f.doc.body.append(saving);
 await f.controller.start();assert.equal(f.requests,0);assert.equal(f.navigated,null);assert.match(f.doc.getElementById('qr-scanner-status').textContent,/Finish saving/);f.controller.close();f.dom.window.close();
});
