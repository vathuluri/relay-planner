export const emptyHabits=()=>({version:1,habits:[],entries:[]});
const text=(v,max)=>typeof v==='string'&&v.length<=max;
const id=v=>text(v,180)&&/^[\w:.-]+$/.test(v);
export function habitDate(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T12:00:00Z'))&&new Date(value+'T12:00:00Z').toISOString().slice(0,10)===value;}
export function validateHabits(value){
 if(value?.version!==1||!Array.isArray(value.habits)||value.habits.length>300||!Array.isArray(value.entries)||value.entries.length>100000)throw Error('Invalid habit history.');
 const ids=new Set();for(const h of value.habits){if(!id(h.id)||ids.has(h.id)||!text(h.name,160)||!h.name.trim()||!['daily','weekly','monthly'].includes(h.cadence)||!text(h.goal,2000)||!text(h.why,2000)||!text(h.category,120)||typeof h.archived!=='boolean')throw Error('Invalid habit definition.');ids.add(h.id);}
 const seen=new Set();for(const e of value.entries){const key=e.habitId+'\0'+e.date;if(!ids.has(e.habitId)||!habitDate(e.date)||!(e.done===null||typeof e.done==='boolean')||!text(e.note,12000)||seen.has(key))throw Error('Invalid habit entry.');seen.add(key);}
 if(new TextEncoder().encode(JSON.stringify(value)).length>1300000)throw Error('Habit history exceeds encrypted storage capacity. Nothing was saved.');
 return value;
}
export function importHabitHistory(source,current=emptyHabits()){
 validateHabits(current);if(source?.format!=='relay-habit-import-v1'||source.source!=='quantum-x'||!Array.isArray(source.habits)||source.habits.length>300||!source.days||typeof source.days!=='object'||Array.isArray(source.days)||!source.notes||typeof source.notes!=='object'||Array.isArray(source.notes))throw Error('Select a prepared habit history JSON export.');
 const next=structuredClone(current),known=new Set(next.habits.map(h=>h.id));let addedHabits=0,addedEntries=0,duplicates=0,conflicts=0;
 const add=(raw,name=raw)=>{if(!id(raw))throw Error('Invalid source habit ID.');const key='quantum-x:'+raw;if(!known.has(key)){next.habits.push({id:key,name,goal:'',why:'',category:'Imported',cadence:'daily',archived:false});known.add(key);addedHabits++;}return key;};
 const sourceIds=new Set();for(const h of source.habits){if(!id(h.id)||sourceIds.has(h.id)||!text(h.name,160))throw Error('Invalid imported habit.');sourceIds.add(h.id);const key='quantum-x:'+h.id;if(!known.has(key)){add(h.id,h.name);Object.assign(next.habits.at(-1),{goal:h.goal??'',why:h.why??'',category:h.category??'',cadence:h.cadence??'daily'});}}
 const entries=new Map(next.entries.map(e=>[e.habitId+'\0'+e.date,e]));const dates=new Set([...Object.keys(source.days),...Object.keys(source.notes)]);
 for(const date of dates){if(!habitDate(date))throw Error('Invalid historical date.');const day=source.days[date]??{},notes=source.notes[date]??{};if(!day||typeof day!=='object'||Array.isArray(day)||!notes||typeof notes!=='object'||Array.isArray(notes))throw Error('Invalid historical day.');for(const raw of new Set([...Object.keys(day),...Object.keys(notes)])){
  const habitId=add(raw,'Imported: '+raw),done=Object.hasOwn(day,raw)?day[raw]:null,note=Object.hasOwn(notes,raw)?notes[raw]:'';if(!(done===null||typeof done==='boolean')||!text(note,12000))throw Error('Invalid historical value or note.');
  const entry={habitId,date,done,note},key=habitId+'\0'+date,old=entries.get(key);
  if(old){if(old.done===done&&old.note===note)duplicates++;else conflicts++;}else{next.entries.push(entry);entries.set(key,entry);addedEntries++;}
 }}
 validateHabits(next);return {data:next,addedHabits,addedEntries,duplicates,conflicts,days:dates.size};
}
