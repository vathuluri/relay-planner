import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {JSDOM} from 'jsdom';
import {taskListRows} from '../public/task-list.js';
import {createVaultKeys,open} from '../public/crypto.js';
import {encryptSchedule} from '../public/vault-client.js';

test('personal and agent to-dos use the existing encrypted schedule envelope',async()=>{
 const accountId='synthetic-todo-account',keys=await createVaultKeys(accountId);
 const tasks=[{id:'todo',title:'Synthetic confidential task',notes:'Synthetic private instructions',owner:'code',status:'planned',date:''}];
 const envelope=await encryptSchedule(tasks,{keys:keys.record,accountId});
 assert.ok(!JSON.stringify(envelope).includes(tasks[0].title));assert.ok(!JSON.stringify(envelope).includes(tasks[0].notes));
 assert.deepEqual((await open(envelope,keys.privateKey,accountId,'schedule')).tasks,tasks);
 await assert.rejects(()=>open(envelope,keys.privateKey,'different-account','schedule'));
});

test('task views separate receipts, overdue work, future tasks and the agent queue',()=>{
 const rows=[{id:'inbox',owner:'human',status:'planned',date:''},{id:'late',owner:'human',status:'planned',date:'2026-12-11'},{id:'future',owner:'code',status:'planned',date:'2026-12-13'},{id:'done',owner:'human',status:'done',date:''},{id:'receipt',owner:'code',status:'planned',date:'',activity:{}}];
 const ids=filter=>taskListRows(rows,filter,'2026-12-12').map(t=>t.id);
 assert.deepEqual(ids('inbox'),['inbox']);assert.deepEqual(ids('today'),['late']);assert.deepEqual(ids('upcoming'),['future']);assert.deepEqual(ids('agents'),['future']);assert.deepEqual(ids('completed'),['done']);
});

test('cloud inbox saves via session, completes tasks, preserves failed input and collapses navigation',async()=>{
 const dom=new JSDOM(await readFile(new URL('../public/index.html',import.meta.url),'utf8'),{url:'https://synthetic.example/'});
 const {window}=dom,document=window.document;const wrapper=document.createElement('div');wrapper.id='workspace';while(document.body.firstChild)wrapper.append(document.body.firstChild);document.body.append(wrapper);
 Object.assign(globalThis,{document,localStorage:window.localStorage,matchMedia:()=>({matches:false}),confirm:()=>true});
 window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};window.HTMLDialogElement.prototype.close=function(){this.open=false;};window.HTMLElement.prototype.scrollIntoView=function(){};
 const timeout=globalThis.setTimeout;globalThis.setTimeout=(fn,ms,...args)=>{const timer=timeout(fn,ms,...args);timer.unref?.();return timer;};
 let saved=[];globalThis.relaySession={tasks:[],save:async rows=>{saved=structuredClone(rows);}};
 const click=s=>document.querySelector(s).click(),submit=async()=>{document.querySelector('#quick-task-form').dispatchEvent(new window.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setImmediate(r));};
 try{
  await import('../public/app.js?task-list-test');click('[data-page="tasks"]');
  document.querySelector('#quick-task-title').value='Synthetic private task';document.querySelector('#quick-task-owner').value='code';await submit();
  assert.equal(saved.length,1);assert.equal(saved[0].title,'Synthetic private task');assert.equal(saved[0].date,'');assert.equal(saved[0].status,'planned');assert.equal(document.querySelector('[data-task-filter="agents"]').getAttribute('aria-pressed'),'true');
  assert.equal(document.querySelectorAll('#queue-list .queue-task').length,1);
  click('[data-todo-complete]');await new Promise(r=>setImmediate(r));assert.equal(saved[0].status,'done');click('[data-task-filter="completed"]');assert.equal(document.querySelectorAll('.todo-row').length,1);
  assert.equal(document.querySelectorAll('#queue-list .queue-task').length,0);assert.equal(document.getElementById('queue-total').textContent,'0');assert.equal(document.getElementById('unscheduled-count').textContent,'0');
  click('[data-todo-complete]');await new Promise(r=>setImmediate(r));assert.equal(saved[0].status,'planned');
  assert.equal(document.querySelectorAll('#queue-list .queue-task').length,1);assert.equal(document.getElementById('queue-total').textContent,'1');
  globalThis.relaySession.save=async()=>{throw Error('Synthetic save failure');};document.querySelector('#quick-task-title').value='Unsaved synthetic task';await submit();assert.equal(document.querySelector('#quick-task-title').value,'Unsaved synthetic task');assert.equal(saved.length,1);
  click('#sidebar-toggle');assert.equal(document.querySelector('#sidebar-toggle').getAttribute('aria-expanded'),'false');assert.ok(document.body.classList.contains('sidebar-collapsed'));click('#sidebar-toggle');assert.equal(document.querySelector('#sidebar-toggle').getAttribute('aria-expanded'),'true');
  assert.equal(localStorage.getItem('relay-planner-demo-v1'),null);assert.ok(!JSON.stringify({...localStorage}).includes('Synthetic private task'));
 }finally{globalThis.setTimeout=timeout;delete globalThis.relaySession;dom.window.close();}
});
