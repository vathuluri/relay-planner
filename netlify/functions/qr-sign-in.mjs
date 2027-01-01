import {getUser,admin} from '@netlify/identity';
import {createQrAuthHandler} from '../../server/qr-auth.mjs';
import {authStore} from '../../server/relay-identity.mjs';
import {getStore} from '@netlify/blobs';
import {FORMAT} from '../../server/envelopes.mjs';
const getVaultKeyId=async id=>{const row=await getStore({name:'relay-schedules',consistency:'strong'}).getWithMetadata('users/'+encodeURIComponent(id)+'/schedule',{type:'json',consistency:'strong'});return row?.data?.format===FORMAT?row.data.keys?.keyId:null;};
export default (req,context)=>createQrAuthHandler({getNativeUser:getUser,getLiveUser:id=>admin.getUser(id),getStore:authStore,getVaultKeyId,clientIp:()=>context.ip})(req);
export const config={path:'/api/phone-sign-in',rateLimit:{windowLimit:60,windowSize:60,aggregateBy:['ip','domain']}};
