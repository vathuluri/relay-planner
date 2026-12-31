import {relayUser} from '../../server/relay-identity.mjs';
import {getStore} from '@netlify/blobs';
import {createAttachmentHandler} from '../../server/attachments.mjs';
export default req=>createAttachmentHandler({getUser:()=>relayUser(req),getStore:()=>getStore({name:'relay-schedules',consistency:'strong'})})(req);
