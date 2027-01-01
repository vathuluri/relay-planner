import QRCode from 'qrcode';

const endpoint='/api/phone-sign-in';
export async function phoneSignInApi(body){
 const r=await fetch(endpoint,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Phone sign-in unavailable.');return data;
}
let expiryTimer,phoneSession=false;
export const hasPhoneSession=()=>phoneSession;
export async function phoneSessionUser(){
 const user=(await phoneSignInApi()).user;
 phoneSession=user?.authMethod==='qr';
 if(phoneSession&&Number.isFinite(user.remainingSeconds)){
  clearTimeout(expiryTimer);expiryTimer=setTimeout(()=>location.reload(),Math.max(0,user.remainingSeconds*1000));
 }
 return user;
}
export const endPhoneSession=()=>phoneSignInApi({action:'logout'});
export const clearPhoneBrowser=()=>phoneSignInApi({action:'clear'});
export const revokePhoneSessions=()=>phoneSignInApi({action:'revoke'});

export function wirePhoneSignIn({getIdentityUser,api=phoneSignInApi,renderQR=QRCode.toCanvas,createUnlock=null,prepareUnlock=null,onSignedIn=null}){
 const $=id=>document.getElementById(id),panel=$('qr-sign-in-panel'),message=$('qr-sign-in-status');
 let request=null,timer=null,generation=0,inFlight=null,localUnlock=null;
 const fragment=new URLSearchParams(location.hash.slice(1)),candidate=fragment.get('phone-sign-in');
 const approvalId=/^[a-f0-9]{64}$/.test(candidate??'')?candidate:null;
 if(approvalId){history.replaceState(null,'',location.pathname+location.search);$('qr-sign-in-start').hidden=true;}
 const say=text=>{message.textContent=text;};
 const stop=()=>{generation++;clearTimeout(timer);localUnlock=null;};
 const cancel=async()=>{
  const id=request?.id;stop();request=null;$('qr-sign-in-start').disabled=true;
  try{
   if(id){try{await api({action:'cancel',id});}catch{/* A redemption may have won the race. Revoke it below. */}
    await inFlight?.catch(()=>{});await api({action:'logout'});}
   panel.hidden=true;
  }catch{panel.hidden=false;say('Could not confirm cancellation. Sign out or wait for expiry before leaving this browser.');}
  finally{$('qr-sign-in-start').disabled=false;}
 };
 $('qr-sign-in-start').onclick=async()=>{
  stop();const current=generation;$('qr-sign-in-start').disabled=true;panel.hidden=false;$('qr-sign-in-canvas').hidden=false;$('qr-sign-in-confirm').hidden=true;$('qr-computer-confirm').hidden=true;say('Preparing your code…');
  try{
   const local=createUnlock?await createUnlock():null;if(current!==generation)return;localUnlock=local;
   const next=await api({action:'start',...(request?{id:request.id}:{}),...(local?{unlock:local.request}:{})});request=next;
   if(current!==generation){await api({action:'cancel',id:next.id});return;}
   const link=new URL(next.url);if(link.origin!==location.origin||!/^#[\w-]+=([a-f0-9]{64})$/.test(link.hash)||!/^\d{6}$/.test(next.code))throw Error('Invalid sign-in response.');
   await renderQR($('qr-sign-in-canvas'),next.url,{width:224,margin:4,errorCorrectionLevel:'M'});
   $('qr-sign-in-code').textContent=next.code;
   const poll=async()=>{
    if(current!==generation)return;
    const seconds=Math.ceil((next.expiresAt-Date.now())/1000);
    if(seconds<=0){await cancel();say('Code expired. Request a new code.');return;}
    say(`Scan with your signed-in phone. Compare code ${next.code} before approving${local?' sign-in and unlock':''}. Expires in ${Math.ceil(seconds/60)} min. This computer stays signed in for at most one hour.`);
    try{
     inFlight=api({action:'poll',id:next.id});const result=await inFlight;if(current!==generation)return;
     if(result.status==='approved'){
      $('qr-sign-in-canvas').hidden=true;$('qr-computer-confirm').hidden=false;
      const button=$('qr-computer-continue');button.textContent='Continue as '+result.account.label;button.disabled=false;
      say('Your phone approved '+result.account.label+'. Continue only if this is your account; otherwise cancel.'+(local?' Your phone also approved encrypted unlock for this computer.':' Unlocking encrypted data is a separate step.'));
      button.onclick=async()=>{if(button.disabled||current!==generation)return;button.disabled=true;try{inFlight=api({action:'redeem',id:next.id,code:next.code});const redeemed=await inFlight;if(current!==generation)return;if(redeemed.status!=='signed-in')throw Error('Sign-in incomplete.');const retained=localUnlock;stop();request=null;if(retained){if(!redeemed.unlock||!onSignedIn)throw Error('Unlock approval missing. Sign out and start again.');panel.hidden=true;await onSignedIn(retained,redeemed.unlock);}else location.reload();}catch(err){panel.hidden=false;say(err.message+' If sign-in succeeded, refresh to use the existing unlock methods.');$('qr-sign-in-start').disabled=false;}};
      return;
     }
     timer=setTimeout(poll,4000);
    }catch(err){stop();$('qr-sign-in-start').disabled=false;say(err.message);}
   };
   await poll();
  }catch(err){stop();$('qr-sign-in-start').disabled=false;say(err.message||'Could not create a sign-in code.');}
 };
 $('qr-sign-in-cancel').onclick=()=>cancel();
 addEventListener('pagehide',()=>{stop();});
 async function approval(){
  if(!approvalId)return false;
  const user=await getIdentityUser();if(!user)return false;
  panel.hidden=false;$('account-form').hidden=true;$('account-actions').hidden=true;$('qr-sign-in-start').hidden=true;$('qr-sign-in-canvas').hidden=true;
  $('qr-sign-in-confirm').hidden=false;$('qr-sign-in-cancel').hidden=true;
  try{
   const r=await fetch(endpoint+'?request='+approvalId,{credentials:'same-origin',cache:'no-store'}),details=await r.json();if(!r.ok)throw Error(details.error);
   $('qr-sign-in-code').textContent=details.code;
   let unlock=null;
   if(details.unlock){
    if(!prepareUnlock)throw Error('Update Relay on this phone before approving sign-in and unlock.');
    say('Unlock this phone if prompted, then confirm sign-in and unlock for your computer.');
    $('qr-sign-in-confirm').hidden=true;
    unlock=await prepareUnlock(details.unlock);
    $('vault-gate')?.setAttribute('hidden','');$('qr-sign-in-confirm').hidden=false;
   }
   $('qr-sign-in-approve').textContent=unlock?'Sign in and unlock computer':'Approve browser sign-in';
   say(`Signed in as ${user.email??'your Relay account'}. Only approve if you just requested this code on your other computer. ${unlock?'One approval signs in and securely unlocks only that requesting computer for this session.':'This signs in that browser for one hour; unlocking encrypted data is a separate step.'}`);
   const check=$('qr-sign-in-match'),approve=$('qr-sign-in-approve');check.checked=false;approve.disabled=true;check.onchange=()=>{approve.disabled=!check.checked;};
   let working=false;
   const decide=async action=>{if(working||action==='approve'&&!check.checked)return;working=true;approve.disabled=true;$('qr-sign-in-reject').disabled=true;try{const envelope=action==='approve'&&unlock?await unlock():null;await api({action,id:approvalId,code:details.code,...(envelope?{unlock:envelope}:{})});say(action==='approve'?(unlock?'Sign-in and encrypted unlock approved. Continue on your computer.':'Browser sign-in approved. Your encryption keys were not transferred.'):'Sign-in rejected.');$('qr-sign-in-confirm').hidden=true;unlock=null;stop();}catch(err){say(err.message);}finally{working=false;$('qr-sign-in-reject').disabled=false;approve.disabled=!check.checked;}};
   approve.onclick=()=>decide('approve');$('qr-sign-in-reject').onclick=()=>decide('reject');
  }catch(err){say(err.message||'Request expired.');$('qr-sign-in-confirm').hidden=true;}
  return true;
 }
 return {approval,pendingApproval:!!approvalId};
}
