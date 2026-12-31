import {getUser,admin} from '@netlify/identity';
import {createQrAuthHandler} from '../../server/qr-auth.mjs';
import {authStore} from '../../server/relay-identity.mjs';
export default (req,context)=>createQrAuthHandler({getNativeUser:getUser,getLiveUser:id=>admin.getUser(id),getStore:authStore,clientIp:()=>context.ip})(req);
export const config={path:'/api/phone-sign-in',rateLimit:{windowLimit:60,windowSize:60,aggregateBy:['ip','domain']}};
