import {relayUser} from '../../server/relay-identity.mjs';
import {getStore} from '@netlify/blobs';
import {createPairingHandler} from '../../server/pairings.mjs';
export default req=>createPairingHandler({getUser:()=>relayUser(req),getStore:()=>getStore({name:'relay-schedules',consistency:'strong'})})(req);
