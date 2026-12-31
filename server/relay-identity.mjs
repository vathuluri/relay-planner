import {getUser as getNativeUser,admin} from '@netlify/identity';
import {getStore} from '@netlify/blobs';
import {qrSessionUser} from './qr-auth.mjs';
export const authStore=()=>getStore({name:'relay-qr-auth',consistency:'strong'});
export function createRelayUserResolver({nativeUser,getStore,getLiveUser}){return async req=>{
 const native=await nativeUser();if(native)return native;
 return qrSessionUser(req,{store:getStore(),getLiveUser});
};}
export const relayUser=createRelayUserResolver({nativeUser:getNativeUser,getStore:authStore,getLiveUser:id=>admin.getUser(id)});
