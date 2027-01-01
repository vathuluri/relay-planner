import {relayUser} from '../../server/relay-identity.mjs';
import {getStore} from '@netlify/blobs';
import {createHabitsHandler} from '../../server/habits.mjs';
export default req=>createHabitsHandler({getUser:()=>relayUser(req),getStore:()=>getStore({name:'relay-schedules',consistency:'strong'})})(req);
