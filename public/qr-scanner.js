const INTERVAL=180, MAX_EDGE=720, CAMERA_TTL=90_000;

export function relaySignInQr(text,origin){
 if(typeof text!=='string'||text.length>512)return null;
 try{
  const url=new URL(text);
  if(url.protocol!=='https:'||url.origin!==origin||url.username||url.password||url.pathname!=='/'||url.search||!/^#phone-sign-in=[a-f0-9]{64}$/.test(url.hash))return null;
  return url.href;
 }catch{return null;}
}

export function wireQrScanner({root=document,origin=location.origin,navigate=url=>{location.assign(url);location.reload();},media=navigator.mediaDevices,
 loadDecoder=()=>import('./qr-decoder-jsqr-1.4.0.js').then(m=>m.default),makeCanvas=()=>document.createElement('canvas'),
 schedule=setTimeout,cancelSchedule=clearTimeout,secure=()=>globalThis.isSecureContext,events=globalThis}={}){
 const dialog=root.getElementById('qr-scanner-dialog'),video=root.getElementById('qr-scanner-video');
 const status=root.getElementById('qr-scanner-status'),retry=root.getElementById('qr-scanner-retry');
 const editing=()=>root.getElementById('task-dialog')?.open||/Saving|Not saved/.test(root.getElementById('sync-state')?.textContent??'');
 let stream=null,canvas=null,frameTimer=null,expiryTimer=null,generation=0;
 const stop=()=>{
  generation++;cancelSchedule(frameTimer);cancelSchedule(expiryTimer);frameTimer=expiryTimer=null;
  if(stream){for(const track of stream.getTracks())track.stop();stream=null;}
  try{video.pause();}catch{}video.srcObject=null;
  if(canvas){canvas.width=0;canvas.height=0;canvas=null;}
 };
 const close=()=>{stop();if(dialog.open)dialog.close();};
 const fail=message=>{stop();status.textContent=message;retry.hidden=false;};
 async function start(){
  stop();const ticket=generation;retry.hidden=true;
  if(!dialog.open)dialog.showModal();
  if(editing()){fail('Finish saving your changes and close the task editor before scanning.');return;}
  status.textContent='Allow the camera to scan your computer’s Relay sign-in QR. Images stay on this device.';
  if(!secure()||!media?.getUserMedia){fail('Camera scanning needs a supported browser on HTTPS. You can also use your iPhone Camera app.');return;}
  try{
   const decode=await loadDecoder();if(ticket!==generation)return;
   const acquired=await media.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});
   if(ticket!==generation){for(const track of acquired.getTracks())track.stop();return;}
   stream=acquired;
   expiryTimer=schedule(()=>{if(ticket===generation)fail('Camera stopped after 90 seconds. Tap Try again to scan.');},CAMERA_TTL);
   for(const track of stream.getTracks())track.addEventListener?.('ended',()=>{if(ticket===generation)fail('The camera stopped. Tap Try again, or use your iPhone Camera app.');},{once:true});
   video.muted=true;video.playsInline=true;video.srcObject=stream;
   await video.play();if(ticket!==generation)return;
   canvas=makeCanvas();const context=canvas.getContext('2d',{willReadFrequently:true});
   if(!context)throw Error('Canvas unavailable');
   status.textContent='Point at the Relay sign-in QR. Scanning does not approve access.';
   const scan=()=>{
    if(ticket!==generation||!dialog.open)return;
    try{
     if(video.readyState>=2&&video.videoWidth>0&&video.videoHeight>0){
      const scale=Math.min(1,MAX_EDGE/Math.max(video.videoWidth,video.videoHeight));
      canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
      context.drawImage(video,0,0,canvas.width,canvas.height);
      const frame=context.getImageData(0,0,canvas.width,canvas.height);let found;
      try{found=decode(frame.data,frame.width,frame.height,{inversionAttempts:'dontInvert'});}finally{frame.data.fill(0);}
      if(found?.data){
       const url=relaySignInQr(found.data,origin);
       if(url){if(editing()){fail('Finish saving your changes before opening the sign-in request.');return;}close();navigate(url);return;}
       status.textContent='This is not a sign-in QR for this Relay website. Point at your computer’s Relay code.';
      }
     }
     frameTimer=schedule(scan,INTERVAL);
    }catch{fail('Could not read the camera. Tap Try again, or use your iPhone Camera app.');}
   };
   scan();
  }catch(error){
   if(ticket!==generation)return;
   fail(error?.name==='NotAllowedError'?'Camera access was not allowed. You can enable it for Relay in Safari’s website settings, or use your iPhone Camera app.':'Camera unavailable. Close other camera apps and try again, or use your iPhone Camera app.');
  }
 }
 for(const button of root.querySelectorAll('[data-open-relay-scanner]'))button.addEventListener('click',start);
 root.getElementById('qr-scanner-close').addEventListener('click',close);
 retry.addEventListener('click',start);
 dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
 dialog.addEventListener('close',stop);
 root.addEventListener('visibilitychange',()=>{if(root.visibilityState==='hidden')close();});
 events.addEventListener('pagehide',close);
 return {start,close};
}
