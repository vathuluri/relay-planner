import {test} from 'node:test';
import assert from 'node:assert/strict';
import {emptyHabits,validateHabits,importHabitHistory} from '../public/habits.js';
import {createHabitStore} from '../public/habit-store.js';
import {createHabitsHandler} from '../server/habits.mjs';
import {createVaultKeys,open} from '../public/crypto.js';
const source=()=>({format:'relay-habit-import-v1',source:'quantum-x',habits:[{id:'read',name:'Read a chapter',goal:'One chapter',cadence:'weekly'}],days:{'2020-02-29':{read:true},'2020-03-01':{read:false}},notes:{'2020-02-29':{read:'Synthetic historical note'},'2019-04-01':{retired:'Note without a check-in'}}});
test('habit import preserves historical dates, false values, notes and retired IDs; repeat imports are idempotent',()=>{
 const first=importHabitHistory(source());assert.equal(first.addedHabits,2);assert.equal(first.addedEntries,3);assert.equal(first.data.habits[0].cadence,'weekly');assert.equal(first.data.entries.find(e=>e.date==='2020-03-01').done,false);assert.equal(first.data.entries.find(e=>e.date==='2019-04-01').done,null);
 const repeated=importHabitHistory(source(),first.data);assert.equal(repeated.addedEntries,0);assert.equal(repeated.duplicates,3);assert.deepEqual(repeated.data,first.data);
 first.data.entries[0].note='Edited in Relay';first.data.entries[0].done=false;const conflict=importHabitHistory(source(),first.data);assert.equal(conflict.conflicts,1);assert.equal(conflict.data.entries[0].note,'Edited in Relay');assert.equal(conflict.data.entries[0].done,false);
});
test('malformed historical values and impossible dates fail before saving',()=>{
 for(const date of ['2021-02-29','2020-13-01','yesterday']){const s=source();s.days={[date]:{read:true}};assert.throws(()=>importHabitHistory(s));}
 const s=source();s.days['2020-03-01'].read='true';assert.throws(()=>importHabitHistory(s));
 const data=importHabitHistory(source()).data;data.entries.push(data.entries[0]);assert.throws(()=>validateHabits(data));
});
function fixture(keys){
 const rows=new Map([['users/alice/schedule',{data:{format:'relay-e2ee-v1',keys},etag:'vault'}],['users/bob/schedule',{data:{format:'relay-e2ee-v1',keys},etag:'vault'}]]);let user={id:'alice'},counter=0;
 const store={async getWithMetadata(k){return structuredClone(rows.get(k)??null);},async setJSON(k,data,options){const old=rows.get(k);if(options.onlyIfNew&&old||options.onlyIfMatch&&old?.etag!==options.onlyIfMatch)return {modified:false};const etag=String(++counter);rows.set(k,{data:structuredClone(data),etag});return {modified:true,etag};}};
 const handler=createHabitsHandler({getUser:async()=>user,getStore:()=>store});
 const fetcher=(path,opts={})=>handler(new Request('https://relay.example'+path,{...opts,headers:{origin:'https://relay.example',...opts.headers}}));
 return {rows,fetcher,user:value=>{user=value;},handler};
}
test('habit history round-trips encrypted and independently of the schedule; old task writers cannot erase it',async()=>{
 const keys=await createVaultKeys('alice'),f=fixture(keys.record),store=createHabitStore({accountId:'alice',keys:keys.record,privateKey:keys.privateKey,fetcher:f.fetcher});
 assert.deepEqual(await store.load(),emptyHabits());const data=importHabitHistory(source()).data;await store.save(data);assert.deepEqual(await store.load(),data);
 const record=f.rows.get('users/alice/habits').data;assert.ok(!JSON.stringify(record).includes('historical note'));assert.ok(!JSON.stringify(record).includes('Read a chapter'));
 await assert.rejects(open(record.envelope,keys.privateKey,'bob','habits'));await assert.rejects(open(record.envelope,keys.privateKey,'alice','schedule'));
 f.rows.set('users/alice/schedule',{data:{format:'relay-e2ee-v1',keys:keys.record},etag:'new-task-version'});assert.deepEqual(await store.load(),data);
 f.user({id:'bob'});assert.equal((await (await f.fetcher('/.netlify/functions/habits')).json()).record,null);await assert.rejects(store.load(),/Account changed/);
});
test('concurrent habit updates fail rather than silently overwrite another device',async()=>{
 const keys=await createVaultKeys('alice'),f=fixture(keys.record),make=()=>createHabitStore({accountId:'alice',keys:keys.record,privateKey:keys.privateKey,fetcher:f.fetcher});const a=make(),b=make();await a.load();await b.load();const data=importHabitHistory(source()).data;await a.save(data);await assert.rejects(b.save(emptyHabits()),/another device/);assert.deepEqual(await b.load(),data);
});
test('unauthenticated, cross-origin, plaintext, wrong-account and rotated-key habit requests are rejected',async()=>{
 const keys=await createVaultKeys('alice'),f=fixture(keys.record);
 f.user(null);assert.equal((await f.fetcher('/.netlify/functions/habits')).status,401);f.user({id:'alice'});
 const request=(body,origin='https://relay.example')=>f.handler(new Request('https://relay.example/.netlify/functions/habits',{method:'PUT',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)}));
 assert.equal((await request({},'https://other.example')).status,403);
 assert.equal((await request({accountId:'bob',keyId:keys.record.keyId,version:null,envelope:{}})).status,409);
 assert.equal((await request({accountId:'alice',keyId:keys.record.keyId,version:null,envelope:{habits:'plaintext'}})).status,400);
 const store=createHabitStore({accountId:'alice',keys:keys.record,privateKey:keys.privateKey,fetcher:f.fetcher});await store.load();await store.save(emptyHabits());f.rows.get('users/alice/schedule').data.keys={keyId:'rotated'};assert.equal((await f.fetcher('/.netlify/functions/habits')).status,409);
 assert.equal((await f.fetcher('/.netlify/functions/habits')).headers.get('cache-control'),'private, no-store');
});
