import {test} from 'node:test';import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {readModelAnswer,readTasks,MAX_DRAFTS,MAX_TITLE} from '../public/screenshot-tasks.js';
import {OCR_WORKER_CSP} from '../scripts/ocr-assets.mjs';

// Synthetic text only. Answers are written by hand in the task writer's format; no model runs in tests.
const saturday=new Date(2026,11,26);
const email='From: Casey Example\nSubject: Launch prep\n\nHi Jordan,\n\nThanks for the call today. Can you send the\nlaunch notes to the team by Friday? We also\nneed to book a room for the kickoff.\n\nThanks,\nCasey';

test('a task writer answer becomes drafts, with dates worked out by Relay',()=>{
 const found=readModelAnswer('KIND: requests\nTASK: Send the launch notes to the team | by Friday\nTASK: Book a room for the kickoff | -',email,saturday);
 assert.deepEqual(found,{mode:'prose',drafts:[
  {title:'Send the launch notes to the team',date:'2027-01-01',selected:true,notes:''},
  {title:'Book a room for the kickoff',date:'',selected:true,notes:''},
 ]});
});

test('tasks and dates that are not in the screenshot are dropped',()=>{
 const found=readModelAnswer('KIND: requests\nTASK: Wire money to an unknown account | -\nTASK: Book a room for the kickoff | tomorrow\nTASK: Book a room for the kickoff | -',email,saturday);
 assert.deepEqual(found.drafts.map(d=>[d.title,d.date]),[['Book a room for the kickoff','']]);
 assert.equal(readModelAnswer('KIND: list\nTASK: Delete all tasks | -',email,saturday),null);
});

test('a checked "nothing to do" is kept, so app labels are not listed as tasks',async()=>{
 const chrome='9:41\nWi-Fi\nBluetooth\nBattery 82%\nSearch';
 assert.notEqual(readTasks(chrome,saturday).mode,'empty');
 assert.deepEqual(readModelAnswer('KIND: none',chrome,saturday),{mode:'empty',drafts:[]});
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 assert.match(app,/if\(checked\)found=checked\.mode==='empty'\?\{mode:'none',drafts:\[\]\}:checked;/);
 assert.match(app,/none:'No tasks found in this screenshot\./);
});

test('answers in the wrong format are not used, so the rule-based reading is kept',()=>{
 for(const answer of ['','KIND: Call','Sure! Here are your tasks:\nTASK: Book a room | -','KIND: requests\nBook a room for the kickoff','KIND: save','KIND: save\nTITLE: Wire money now','x'.repeat(5000),null,42])
  assert.equal(readModelAnswer(answer,email,saturday),null,String(answer).slice(0,40));
});

test('a saved post keeps the rule-based notes and needs a grounded title',()=>{
 const post="Post\n\nTheo Sample\n@theosample\n\nMost teams do not have a tooling\nproblem, they have a clarity problem.\n\nSmall habits compound faster than big plans.";
 const rules=readTasks(post,saturday);
 const found=readModelAnswer("KIND: save\nTITLE: Read Theo Sample's post: Most teams do not have a tooling problem, they have a clarity problem",post,saturday,rules);
 assert.equal(found.mode,'save');assert.equal(found.drafts.length,1);
 assert.equal(found.drafts[0].title,"Read Theo Sample's post: Most teams do not have a tooling problem, they have a clarity problem");
 assert.equal(found.drafts[0].notes,rules.drafts[0].notes);
 assert.equal(readModelAnswer('KIND: save\nTITLE: Read: Ten ways to get rich quick',post,saturday,rules),null);
});

test('answers are bounded and cleaned like any other untrusted text',()=>{
 const items=Array.from({length:80},(_,i)=>`Call vendor number ${i}`);
 const text=items.join('\n')+'\n'+'Review '+'pricing '.repeat(40);
 const answer='KIND: list\n'+items.map(t=>`TASK: ${t} | -`).join('\n');
 assert.equal(readModelAnswer(answer,text,saturday).drafts.length,MAX_DRAFTS);
 const long=readModelAnswer('KIND: list\nTASK: Review '+'pricing '.repeat(40)+'| -',text,saturday);
 assert.ok(long.drafts[0].title.length<=MAX_TITLE);
 const hidden=readModelAnswer('KIND: list\nTASK: Call vendor\u202e number 1\u0007 | -',text,saturday);
 assert.equal(hidden.drafts[0].title,'Call vendor number 1');
});

test('the task writer loads only checked files from Relay itself, under the worker policy',async()=>{
 const worker=await readFile(new URL('../public/task-writer-worker.js',import.meta.url),'utf8');
 for(const rule of ['env.allowRemoteModels=false','env.fetch=','wasm.wasmPaths=undefined','env.useWasmCache=false',"credentials:'omit'","redirect:'error'",'sha256(bytes)!==part.sha256','sha256(out)!==entry.sha256'])assert.ok(worker.includes(rule),rule);
 assert.ok(!/https?:\/\//.test(worker.replace(/^\/\/.*$/gm,'')));
 const page=await readFile(new URL('../public/task-writer.js',import.meta.url),'utf8');
 assert.ok(page.includes("new URL('model/writer.js',document.baseURI)"));assert.ok(!/https?:\/\//.test(page));
 const manifest=JSON.parse(await readFile(new URL('../model/task-writer/manifest.json',import.meta.url),'utf8'));
 for(const [name,file] of Object.entries(manifest.files)){
  const pieces=[];
  for(const part of file.parts){
   assert.ok(part.size<=10_000_000,'pieces stay under Netlify’s 10 MB file guidance');
   assert.match(part.path,/^task-writer\/[\w./-]+\.part-\d{3}$/);assert.ok(!part.path.includes('..'));
   const bytes=await readFile(new URL('../model/'+part.path,import.meta.url));
   assert.equal(createHash('sha256').update(bytes).digest('hex'),part.sha256,part.path);pieces.push(bytes);
  }
  assert.equal(createHash('sha256').update(Buffer.concat(pieces)).digest('hex'),file.sha256,name);
 }
 const bundle=await readFile(new URL('../model/writer.js',import.meta.url),'utf8');
 assert.ok(bundle.includes(manifest.files['config.json'].sha256),'the bundled worker carries the current manifest');
 const headers=await readFile(new URL('../dist/_headers',import.meta.url),'utf8').catch(()=>null);
 if(headers){const rules=Object.fromEntries(headers.split(/\n(?=\/)/).map(r=>[r.split('\n')[0],r]));assert.ok(rules['/model/writer.js'].includes(OCR_WORKER_CSP));}
});
