import {relayUser} from '../../server/relay-identity.mjs';import {getStore} from '@netlify/blobs';import {createConnectionHandler} from '../../server/activity.mjs';
export default req=>createConnectionHandler({getUser:()=>relayUser(req),getStore:()=>getStore({name:'relay-schedules',consistency:'strong'})})(req);
