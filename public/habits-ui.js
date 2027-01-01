import {emptyHabits,habitDate,importHabitHistory} from './habits.js';
import {dayKey,addDays,parseDay} from './calendar.js';
export function wireHabits({root=document,getStore=()=>globalThis.relaySession?.habitStore}={}){
 const $=id=>root.getElementById(id);let data=emptyHabits(),loaded=false,busy=false,blocked=true,preview=null;
 const say=text=>$('habit-status').textContent=text;
 const node=(tag,text,cls)=>{const el=root.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
 $('habit-date').value=dayKey(new Date());$('habit-prev').setAttribute('aria-label','Previous day or week');$('habit-next').setAttribute('aria-label','Next day or week');
 function lock(value){busy=value;for(const el of root.querySelectorAll('#habits-page button,#habits-page input,#habits-page select,#habits-page textarea'))el.disabled=value;}
 function render(){
  const selected=$('habit-date').value,list=$('habit-list');list.replaceChildren();
  const date=parseDay(selected),days=Array.from({length:7},(_,i)=>dayKey(addDays(date,i-6))),entries=new Map(data.entries.map(e=>[e.habitId+'\0'+e.date,e]));
  const table=node('table',undefined,'habit-table'),head=node('tr');head.append(node('th','Habit'));
  for(const day of days){const th=node('th');const b=node('button',new Intl.DateTimeFormat(undefined,{weekday:'short',day:'numeric'}).format(parseDay(day)),'text-button');b.type='button';b.title=day;b.onclick=()=>{$('habit-date').value=day;render();};th.append(b);head.append(th);}table.append(head);
  const active=data.habits.filter(h=>!h.archived);
  for(const habit of active){
   const tr=node('tr'),title=node('th'),details=node('details'),summary=node('summary',habit.name),caption=node('small',habit.cadence+(habit.goal?' · '+habit.goal:''));details.append(summary,caption);if(habit.why)details.append(node('p',habit.why));
   const label=node('label','Note for '+selected),note=node('textarea');note.value=entries.get(habit.id+'\0'+selected)?.note??'';note.maxLength=12000;label.append(note);const save=node('button','Save note','button');save.type='button';save.onclick=()=>mutate(next=>{let e=next.entries.find(e=>e.habitId===habit.id&&e.date===selected);if(!e){e={habitId:habit.id,date:selected,done:null,note:''};next.entries.push(e);}e.note=note.value;});
   const archive=node('button','Archive habit','text-button');archive.type='button';archive.onclick=()=>{if(confirm('Archive this habit? Its history will be kept.'))mutate(next=>{next.habits.find(h=>h.id===habit.id).archived=true;});};details.append(label,save,archive);title.append(details);tr.append(title);
   for(const day of days){const td=node('td'),box=node('input');box.type='checkbox';box.checked=entries.get(habit.id+'\0'+day)?.done===true;box.setAttribute('aria-label',habit.name+' — '+day);box.disabled=blocked;box.onchange=()=>mutate(next=>{let e=next.entries.find(e=>e.habitId===habit.id&&e.date===day);if(!e){e={habitId:habit.id,date:day,done:null,note:''};next.entries.push(e);}e.done=box.checked;});td.append(box);tr.append(td);}table.append(tr);
  }
  list.append(table);if(!active.length)list.append(node('p','No active habits yet. Add one below or import your history.','hint'));
  const recorded=data.entries.filter(e=>e.date===selected),completed=recorded.filter(e=>e.done===true).length;$('habit-summary').textContent=completed+' completed · '+data.habits.length+' habits · '+new Set(data.entries.map(e=>e.date)).size+' recorded days';
  const archived=data.habits.filter(h=>h.archived);$('habit-archived-list').replaceChildren();for(const h of archived){const b=node('button','Restore '+h.name,'button');b.type='button';b.onclick=()=>mutate(next=>{next.habits.find(row=>row.id===h.id).archived=false;});$('habit-archived-list').append(b);}
  $('habit-archived').hidden=!archived.length;
 }
 async function load(){if(busy)return;if(!getStore()){say('Sign in to an encrypted workspace to track habits.');return;}lock(true);say('Loading encrypted habits…');try{data=await getStore().load();loaded=true;blocked=false;render();say('Encrypted · Saved');}catch(error){blocked=true;say(error.message+' Nothing was overwritten.');}finally{lock(false);if(blocked)for(const el of root.querySelectorAll('#habit-list input,#habit-list button'))el.disabled=true;}}
 async function mutate(change){if(busy||blocked||!loaded)return;const next=structuredClone(data);change(next);lock(true);say('Saving encrypted habits…');try{await getStore().save(next);const checked=await getStore().load();data=checked;render();say('Encrypted · Saved');}catch(error){blocked=true;say(error.message+' Reload habits before editing again.');}finally{lock(false);if(blocked)for(const el of root.querySelectorAll('#habit-list input,#habit-list button'))el.disabled=true;}}
 $('habit-reload').onclick=load;
 for(const [id,direction]of [['habit-prev',-1],['habit-next',1]])$(id).onclick=()=>{const step=globalThis.matchMedia?.('(max-width:760px)').matches?1:7;$('habit-date').value=dayKey(addDays(parseDay($('habit-date').value),direction*step));render();};
 $('habit-today').onclick=()=>{$('habit-date').value=dayKey(new Date());render();};$('habit-date').onchange=()=>{if(habitDate($('habit-date').value))render();};
 $('habit-create').onsubmit=e=>{e.preventDefault();const name=$('habit-name').value.trim(),goal=$('habit-goal').value.trim(),cadence=$('habit-cadence').value;if(!name)return;mutate(next=>{next.habits.push({id:crypto.randomUUID(),name,goal,cadence,why:'',category:'Personal',archived:false});}).then(()=>{if(!blocked){$('habit-name').value='';$('habit-goal').value='';}});};
 $('habit-import-file').onchange=async()=>{preview=null;$('habit-import-confirm').hidden=true;const file=$('habit-import-file').files[0];if(!file||!loaded||busy)return;try{if(file.size>3000000)throw Error('Habit export too large.');const source=JSON.parse(await file.text());const plan=importHabitHistory(source,data);preview=source;$('habit-import-preview').textContent=`${plan.addedHabits} new habits · ${plan.addedEntries} new entries · ${plan.days} historical days · ${plan.duplicates} duplicates skipped · ${plan.conflicts} conflicts kept unchanged. Dates and notes stay as recorded.`;$('habit-import-confirm').hidden=false;}catch(error){say(error.message);}finally{$('habit-import-file').value='';}};
 $('habit-import-confirm').onclick=()=>{if(!preview)return;const source=preview;mutate(next=>{const plan=importHabitHistory(source,next);Object.assign(next,plan.data);}).then(()=>{if(!blocked){preview=null;$('habit-import-confirm').hidden=true;$('habit-import-preview').textContent='Import saved and read back from encrypted storage.';}});};
 root.addEventListener('relay:habits-open',()=>{if(!loaded)load();else render();});
 return {load};
}
