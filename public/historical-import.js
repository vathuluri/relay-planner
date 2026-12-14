import {b64,unb64} from './crypto.js';
const MAX=256000;
export function validateHistoricalTasks(tasks){
 if(!Array.isArray(tasks)||!tasks.length||tasks.length>100)throw Error('Invalid history batch.');
 const ids=new Set();
 for(const t of tasks){
  if(!t||typeof t.id!=='string'||!/^todoist-(task|completion):[\w:.+-]+$/.test(t.id)||t.id.length>180||ids.has(t.id)||t.todoist?.provider!=='todoist')throw Error('Invalid source identity.');ids.add(t.id);
  if(typeof t.title!=='string'||!t.title.trim()||t.title.length>120||!['planned','done'].includes(t.status)||t.owner!=='human'||t.project!=='content'||t.activity||t.time!=='')throw Error('Invalid historical task.');
  if(typeof t.date!=='string'||t.date&&(!/^\d{4}-\d{2}-\d{2}$/.test(t.date)||new Date(t.date+'T12:00:00Z').toISOString().slice(0,10)!==t.date))throw Error('Invalid historical date.');
  for(const key of ['notes','result','link'])if(typeof t[key]!=='string'||t[key].length>16000)throw Error('Invalid historical details.');
  if(t.link)throw Error('Unexpected imported link.');
 }
 if(new TextEncoder().encode(JSON.stringify(tasks)).length>MAX)throw Error('History batch too large.');
 return tasks;
}
async function readBounded(stream,max){const reader=stream.getReader();let size=0;const parts=[];try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw Error('History expansion limit exceeded.');}parts.push(value);}}finally{reader.releaseLock();}const out=new Uint8Array(size);let offset=0;for(const p of parts){out.set(p,offset);offset+=p.length;}return out;}
export async function packHistoricalTasks(tasks,id,createdAt,revision=1){
 validateHistoricalTasks(tasks);if(!Number.isInteger(revision)||revision<1||revision>100)throw Error('Invalid import revision.');if(!Number.isFinite(Date.parse(createdAt)))throw Error('Invalid import timestamp.');
 const bytes=new TextEncoder().encode(JSON.stringify(tasks));const compressed=await readBounded(new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip')),60000);
 return {id,title:'Imported Todoist history',activity:{kind:'historical-import',createdAt},archive:{encoding:'gzip-base64-v1',revision,count:tasks.length,data:b64(compressed)}};
}
export async function unpackHistoricalTasks(receipt){
 if(receipt.activity?.kind!=='historical-import')return null;
 const a=receipt.archive;if(a?.encoding!=='gzip-base64-v1'||!Number.isInteger(a.count)||a.count<1||a.count>100||typeof a.data!=='string'||a.data.length>80000)throw Error('Invalid history archive.');
 const raw=await readBounded(new Blob([unb64(a.data)]).stream().pipeThrough(new DecompressionStream('gzip')),MAX);
 const revision=a.revision??1;if(!Number.isInteger(revision)||revision<1||revision>100)throw Error('Invalid import revision.');
 const tasks=validateHistoricalTasks(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(raw)));if(tasks.length!==a.count)throw Error('Invalid history count.');
 return tasks.map(t=>({...t,importReceipt:{id:receipt.id,importedAt:receipt.activity.createdAt,revision}}));
}
