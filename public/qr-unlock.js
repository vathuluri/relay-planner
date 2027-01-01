import {createDeviceRequest,approveDevice,receiveDevice} from './pairing-crypto.js';
import {pairingRequest,pairingTranscript} from './pairing-format.js';
import {open,unlockVault} from './crypto.js';

// The account and vault key are unknown until the phone explicitly approves.
export const QR_UNLOCK_KEY='AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
export const createQrUnlock=()=>createDeviceRequest(QR_UNLOCK_KEY);
export async function approveQrUnlock(request,data,vault,now=Date.now()){
 request=pairingRequest(request);
 if(request.keyId!==QR_UNLOCK_KEY||request.expiresAt<=now)throw Error('Unlock request expired or changed. Start again.');
 if(!data.vault?.transferEnvelope)throw Error('Enable device approvals on your phone first, or use password sign-in.');
 if(data.vault.keys.keyId!==vault.keys.keyId)throw Error('Encryption key changed. Start again.');
 const value=await open(data.vault.transferEnvelope,vault.privateKey,data.accountId,'device-transfer:'+vault.keys.keyId);
 const recovery=value.recovery.trim().replaceAll('-','').toLowerCase();
 await unlockVault(vault.keys,recovery,data.accountId);
 return {keyId:vault.keys.keyId,response:await approveDevice({...request,keyId:vault.keys.keyId},recovery,data.accountId,now)};
}
export async function receiveQrUnlock(local,grant,data){
 if(!local||grant?.accountId!==data.accountId||!data.vault||grant.request?.keyId!==data.vault.keys.keyId)throw Error('QR approval belongs to another account or encryption key.');
 const expected={...local.request,keyId:data.vault.keys.keyId};
 if(pairingTranscript(data.accountId,expected)!==pairingTranscript(data.accountId,grant.request))throw Error('QR unlock request changed. Start again.');
 return receiveDevice({...local,request:expected},grant.response,data.vault.keys,data.accountId);
}
