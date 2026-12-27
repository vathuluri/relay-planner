import {getUser} from '@netlify/identity';
import {getStore} from '@netlify/blobs';
import {createAttachmentHandler} from '../../server/attachments.mjs';
export default createAttachmentHandler({getUser,getStore:()=>getStore({name:'relay-schedules',consistency:'strong'})});
