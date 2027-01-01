import {seal,open} from './crypto.js';
import {emptyHabits,validateHabits} from './habits.js';
export function createHabitStore({accountId,keys,privateKey,fetcher}){
 let version,loaded=false;
 async function load(){const r=await fetcher('/.netlify/functions/habits',{cache:'no-store'}),data=await r.json();if(!r.ok)throw Error(data.error||'Could not load habits.');if(data.accountId!==accountId)throw Error('Account changed.');if(data.record&&data.record.keyId!==keys.keyId)throw Error('Habit key changed.');const decoded=data.record?validateHabits(await open(data.record.envelope,privateKey,accountId,'habits')):emptyHabits();version=data.version;loaded=true;return decoded;}
 async function save(data){if(!loaded)throw Error('Load habits before saving.');validateHabits(data);const envelope=await seal(data,keys.publicKey,accountId,'habits');const r=await fetcher('/.netlify/functions/habits',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({accountId,keyId:keys.keyId,version,envelope})});const result=await r.json();if(!r.ok)throw Error(result.error||'Habits were not saved.');version=result.version;return data;}
 return {load,save};
}
