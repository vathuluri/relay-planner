import {readFile,writeFile,rename,mkdir} from 'node:fs/promises';import {createHash,randomUUID} from 'node:crypto';import {join,resolve} from 'node:path';import {pathToFileURL} from 'node:url';
import {planTodoistImport} from '../public/todoist-import.js';import {packHistoricalTasks,unpackHistoricalTasks} from '../public/historical-import.js';import {reportEvent} from './report-activity.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
async function atomic(file,value){const tmp=file+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify(value),{mode:0o600});await rename(tmp,file);}
export async function importTodoistHistory(exportFile,directory,{send=false}={}){
 const raw=await readFile(exportFile,'utf8');if(Buffer.byteLength(raw)>15000000)throw Error('Export too large.');
 const data=JSON.parse(raw.replace(/^\uFEFF/,'')),plan=planTodoistImport(data);const batches=[];for(let i=0;i<plan.tasks.length;i+=100)batches.push(plan.tasks.slice(i,i+100));
 // Verify every compressed batch round-trips exactly before any public side effect.
 let compressedBytes=0;for(const tasks of batches){const p=await packHistoricalTasks(tasks,'activity-'+'0'.repeat(40),new Date().toISOString());compressedBytes+=p.archive.data.length;const restored=(await unpackHistoricalTasks(p)).map(({importReceipt,...t})=>t);if(JSON.stringify(restored)!==JSON.stringify(tasks))throw Error('Local history verification failed.');}
 const result={records:plan.added,completed:plan.completed,pending:plan.added-plan.completed,batches:batches.length,compressedBase64Bytes:compressedBytes,delivered:0,duplicateBatches:0};if(!send)return result;
 const configFile=join(directory,'reporting.json'),config=JSON.parse(await readFile(configFile,'utf8'));const sourceHash=hash(raw),identity=hash(config.accountId+'|'+config.keyId).slice(0,16),run='todoist-history:v2:'+sourceHash+':'+identity;
 const folder=join(directory,'imports');await mkdir(folder,{recursive:true});const manifestFile=join(folder,hash(run)+'.json');let manifest;try{manifest=JSON.parse(await readFile(manifestFile,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
 if(!manifest){manifest={version:1,sourceHash,createdAt:new Date().toISOString(),batchDigests:batches.map(x=>hash(JSON.stringify(x))),accepted:[]};await atomic(manifestFile,manifest);}
 if(manifest.sourceHash!==sourceHash||JSON.stringify(manifest.batchDigests)!==JSON.stringify(batches.map(x=>hash(JSON.stringify(x)))))throw Error('Import plan changed; reconcile before retry.');
 for(let i=0;i<batches.length;i++){
  const event={runId:run+':'+i,kind:'task-import',importRevision:2,createdAt:manifest.createdAt,tasks:batches[i]};
  // Reuse the identical encrypted packet on retries; server deduplicates its stable ID.
  const status=await reportEvent(event,{configFile,directory});if(!status.reported){await atomic(manifestFile,manifest);return {...result,delivered:manifest.accepted.length,queued:true};}
  if(status.duplicate)result.duplicateBatches++;
  if(!manifest.accepted.includes(i)){manifest.accepted.push(i);await atomic(manifestFile,manifest);}
  result.delivered=manifest.accepted.length;
 }
 return {...result,queued:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){const [file,directory,mode]=process.argv.slice(2);if(!file||!directory)throw Error('Provide a local export file and existing private connection directory.');try{console.log(JSON.stringify(await importTodoistHistory(file,directory,{send:mode==='--send'})));}catch{console.error('Historical import stopped. No task content or credentials printed; check local validation before retry.');process.exitCode=1;}}
