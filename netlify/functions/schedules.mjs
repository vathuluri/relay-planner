import {relayUser} from '../../server/relay-identity.mjs';
import {getStore} from '@netlify/blobs';
import {createScheduleHandler} from '../../server/schedules.mjs';
export default req=>createScheduleHandler({getUser:()=>relayUser(req),getStore:()=>getStore({name:'relay-schedules',consistency:'strong'})})(req);
