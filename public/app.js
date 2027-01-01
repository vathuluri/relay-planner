import {planTodoistImport} from './todoist-import.js';
import {taskTimeLabel} from './activity-time.js';
import {taskListRows} from './task-list.js';
import {hourlyRows,hourLabel} from './hourly.js';
import {dayKey,parseDay,addDays,weekStart,monthDays,sortTasks,reschedule} from './calendar.js';
import {readTasks,readModelAnswer} from './screenshot-tasks.js';
import {writeTaskAnswer} from './task-writer.js';
import {readScreenshotText} from './screenshot-reader.js';
import {MAX_SCREENSHOTS_PER_TASK,screenshotRefs,unreferencedScreenshots,prepareScreenshot,createLocalScreenshotStore,removeOrphanedScreenshots} from './screenshots.js';
const $=id=>document.getElementById(id);
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const projects=globalThis.relaySession?.projects??{launch:'Product launch',engineering:'Engineering',content:'Content studio'};
const owners={human:'Human',code:'Code agent',research:'Research agent',writing:'Writing agent',automation:'Automation'};
const statuses={planned:'Planned',working:'Working',review:'Needs review',done:'Done',attention:'Needs attention'};
const storageKey='relay-planner-demo-v1';
const now=new Date();now.setHours(12,0,0,0);
let cursor=new Date(now),selected=dayKey(now),view=matchMedia('(max-width:760px)').matches?'day':'week',page='calendar',editing=null,undoState=null,toastTimer;
const dateLabel=(date,options)=>new Intl.DateTimeFormat('en-US',options).format(date);
function seed(){
  const start=weekStart(now),day=n=>dayKey(addDays(start,n));
  const rows=[
    ['Map the launch story','launch','human',0,'09:00','done'],
    ['Audit onboarding flow','engineering','code',0,'11:00','done'],
    ['Explore audience insights','content','research',1,'09:30','done'],
    ['Shape the release notes','launch','writing',1,'14:00','review'],
    ['Review keyboard navigation','engineering','code',2,'10:00','review'],
    ['Plan the next campaign','content','human',2,'14:30','planned'],
    ['Check the API contract','engineering','code',3,'09:00','working'],
    ['Refine the product brief','launch','human',3,'13:00','planned'],
    ['Prepare the weekly roundup','content','writing',4,'09:30','planned'],
    ['Review the week’s progress','launch','human',4,'15:00','planned'],
    ['Explore a smaller prototype','engineering','code',5,'11:00','planned'],
    ['Make space for next week','launch','human',6,'17:00','planned'],
    ['Sketch a customer journey','launch','human',null,'','planned'],
    ['Research reusable patterns','engineering','research',null,'','planned'],
    ['Draft a product walkthrough','content','writing',null,'','planned'],
  ];
  // Keep the selected day useful even when the demo is opened on a different weekday.
  return rows.map(([title,project,owner,offset,time,status],i)=>({id:`demo-${i}`,title,project,owner,date:offset===null?'':day(offset),time,status,notes:'Work on the fictional Studio project. Attach a concise summary and state what was checked.',result:status==='review'?'Draft ready. Review the proposed changes and decide what should move forward.':'',link:'',history:[]}));
}
function load(){try{const saved=JSON.parse(localStorage.getItem(storageKey));if(Array.isArray(saved)&&saved.length<=1000&&saved.every(t=>t&&typeof t.id==='string'&&typeof t.title==='string'&&t.project in projects&&t.owner in owners&&t.status in statuses&&typeof t.date==='string'&&(!t.date||/^\d{4}-\d{2}-\d{2}$/.test(t.date))&&typeof t.time==='string'&&(!t.time||/^\d{2}:\d{2}$/.test(t.time))))return saved;}catch{}return seed();}
let tasks=globalThis.relaySession?.tasks??load();
// Screenshots: the open dialog edits `draftShots`; uploaded or removed images wait in `orphanShots`
// and are deleted once neither the saved tasks nor the undo state refer to them.
const shotStore=globalThis.relaySession?.screenshots??createLocalScreenshotStore();
let draftShots=[],orphanShots=new Set(),shotCache=new Map(),shotBusy=0,dialogToken=0;
let density='compact';try{if(localStorage.getItem('relay-calendar-density')==='expanded')density='expanded';}catch{}
let cloudSaving=false;
let taskFilter='inbox';
function setSidebar(collapsed){document.body.classList.toggle('sidebar-collapsed',collapsed);$('sidebar-toggle').setAttribute('aria-expanded',String(!collapsed));$('sidebar-toggle').setAttribute('aria-label',collapsed?'Expand sidebar':'Collapse sidebar');$('sidebar-toggle').title=collapsed?'Expand sidebar':'Collapse sidebar';}
try{setSidebar(localStorage.getItem('relay-sidebar-collapsed')==='true');}catch{setSidebar(false);}
$('sidebar-toggle').onclick=()=>{const collapsed=!document.body.classList.contains('sidebar-collapsed');setSidebar(collapsed);try{localStorage.setItem('relay-sidebar-collapsed',String(collapsed));}catch{}};
function renderTaskList(){
  const titles={inbox:'Inbox',today:'Today',upcoming:'Upcoming',agents:'Agent queue',completed:'Completed'};
  const query=$('todo-search').value.trim().toLowerCase();
  const rows=taskListRows(tasks,taskFilter,dayKey(now)).filter(t=>!query||t.title.toLowerCase().includes(query));
  $('task-list-heading').textContent=titles[taskFilter];$('task-list-count').textContent=`${rows.length} ${rows.length===1?'task':'tasks'}`;
  $('task-list-description').textContent=taskFilter==='today'?'Today and anything still overdue.':taskFilter==='agents'?'Work you want to hand off to an agent.':taskFilter==='completed'?'Tasks you have marked complete.':'A place for whatever comes next.';
  $('agent-queue-note').hidden=taskFilter!=='agents';
  document.querySelectorAll('[data-task-filter]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.taskFilter===taskFilter)));
  $('todo-count').textContent=taskListRows(tasks,'inbox',dayKey(now)).length;
  $('todo-list').innerHTML=rows.length?rows.map(t=>`<article class="todo-row ${t.status==='done'?'todo-done':''}"><button class="todo-complete" data-todo-complete="${esc(t.id)}" aria-label="${t.status==='done'?'Reopen':'Complete'} ${esc(t.title)}" aria-pressed="${t.status==='done'}">${t.status==='done'?'✓':''}</button><button class="todo-open" data-task="${esc(t.id)}"><strong>${esc(t.title)}</strong><span>${esc(projects[t.project])}${t.owner!=='human'?` · ${esc(owners[t.owner])}`:''}${t.date?` · <time datetime="${esc(t.date)}" class="${t.date<dayKey(now)&&t.status!=='done'?'overdue':''}">${esc(t.date)}</time>`:''}${t.status!=='planned'?` · ${esc(statuses[t.status])}`:''}${screenshotRefs(t).length?` · ${screenshotRefs(t).length} screenshot${screenshotRefs(t).length===1?'':'s'}`:''}</span></button><button class="icon-button" data-task="${esc(t.id)}" aria-label="Edit ${esc(t.title)}">⋯</button></article>`).join(''):`<div class="empty"><strong>${query?'No matching tasks.':'A little room for what’s next.'}</strong>${query?'Try another search.':'Add a task above to get started.'}</div>`;
}
document.addEventListener('relay:schedule',e=>{if(!cloudSaving&&!$('task-dialog').open){tasks=e.detail;undoState=null;render();}});
function persist(){try{localStorage.setItem(storageKey,JSON.stringify(tasks));return true;}catch{return false;}}
function notify(message,allowUndo=true){$('toast-message').textContent=message;$('undo').hidden=!allowUndo;$('toast').hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').hidden=true,6500);}
function change(message,update){if(globalThis.relaySession)return saveCloud(message,update);undoState=structuredClone(tasks);tasks=update(tasks);const saved=persist();render();notify(saved?message:`${message} · Browser saving unavailable`);sweepShots();return true;}
async function saveCloud(message,update){if(cloudSaving)return false;cloudSaving=true;const previous=structuredClone(tasks),next=update(structuredClone(tasks));$('workspace').inert=true;try{await globalThis.relaySession.save(next);undoState=previous;tasks=next;render();notify(message);sweepShots();return true;}catch(err){notify(err.message||'Not saved. Refresh and try again.',false);return false;}finally{cloudSaving=false;$('workspace').inert=false;}}
function sweepShots(){
  const open=$('task-dialog').open?[{screenshots:draftShots}]:[];
  for(const id of unreferencedScreenshots([...orphanShots],tasks,undoState?[...undoState]:[],open)){orphanShots.delete(id);shotCache.delete(id);shotStore.remove(id).catch(()=>orphanShots.add(id));}
}
const shotStatus=text=>{$('task-screenshot-status').textContent=text;};
function loadShot(id){if(!shotCache.has(id))shotCache.set(id,shotStore.get(id).catch(err=>{shotCache.delete(id);throw err;}));return shotCache.get(id);}
function renderShots(){
  const list=$('task-screenshot-list');
  list.innerHTML=draftShots.map(s=>`<li class="screenshot-item"><button type="button" class="screenshot-thumb" data-shot-view="${esc(s.id)}" aria-label="View ${esc(s.name)}"><img data-shot-img="${esc(s.id)}" alt="${esc(s.name)}" width="${s.width}" height="${s.height}"></button><span class="screenshot-name" title="${esc(s.name)}">${esc(s.name)}</span><button type="button" class="icon-button" data-shot-remove="${esc(s.id)}" aria-label="Remove ${esc(s.name)}">×</button></li>`).join('');
  $('add-screenshot').disabled=draftShots.length>=MAX_SCREENSHOTS_PER_TASK;
  for(const s of draftShots)loadShot(s.id).then(url=>{const img=list.querySelector(`[data-shot-img="${s.id}"]`);if(img)img.src=url;},()=>{const img=list.querySelector(`[data-shot-img="${s.id}"]`);if(img)img.closest('li').classList.add('screenshot-missing');});
}
async function addShots(files){
  const images=[...files].filter(f=>f.type?.startsWith('image/'));if(!images.length)return;
  const room=MAX_SCREENSHOTS_PER_TASK-draftShots.length;if(room<=0){shotStatus(`A task holds up to ${MAX_SCREENSHOTS_PER_TASK} screenshots.`);return;}
  const token=dialogToken,batch=images.slice(0,room);shotBusy++;$('save-task').disabled=true;shotStatus(batch.length===1?'Adding screenshot…':`Adding ${batch.length} screenshots…`);
  try{
    for(const file of batch){
      const {dataUrl,ref}=await prepareScreenshot(file,draftShots.length+1);
      await shotStore.put(ref.id,dataUrl);orphanShots.add(ref.id);
      if(token!==dialogToken){sweepShots();return;}
      shotCache.set(ref.id,Promise.resolve(dataUrl));draftShots=[...draftShots,ref];renderShots();
    }
    shotStatus(images.length>room?`Added ${batch.length}. A task holds up to ${MAX_SCREENSHOTS_PER_TASK} screenshots.`:'Save the task to keep new screenshots.');
  }catch(err){if(token===dialogToken)shotStatus(err.message||'Screenshot not added.');}
  finally{shotBusy--;$('save-task').disabled=shotBusy>0;}
}
function event(task,text){return {...task,...(task.importReceipt?{importReceipt:{...task.importReceipt,ownerEdited:true}}:{}),history:[...(task.history||[]).slice(-9),{text,at:new Date().toISOString()}]};}
function card(task,month=false){const agent=task.owner!=='human';return `<button draggable="${!task.activity}" class="${month?'month-task':'task-card'} ${esc(task.project)}" data-task="${esc(task.id)}" aria-label="${esc(task.title)}, ${esc(owners[task.owner])}, ${esc(statuses[task.status])}">${month?`${esc(task.time?taskTimeLabel(task):'')} ${esc(task.title)}`:`<time class="task-time">${esc(taskTimeLabel(task))}</time><span class="task-title">${esc(task.title)}</span><span class="task-owner"><span class="owner-mark ${agent?'agent-mark':''}">${agent?'⌘':'◉'}</span>${esc(task.activity?.agent||owners[task.owner])}</span><span class="task-status ${task.status}">${statuses[task.status]}</span>`}</button>`;}
function dayTasks(date){return sortTasks(tasks.filter(t=>t.date===date));}
function renderCalendar(){
  const start=weekStart(cursor),days=Array.from({length:7},(_,i)=>addDays(start,i));
  $('range-label').textContent=view==='month'?dateLabel(cursor,{month:'long',year:'numeric'}):`${dateLabel(start,{month:'short',day:'numeric'})} – ${dateLabel(addDays(start,6),{month:'short',day:'numeric',year:'numeric'})}`;
  document.querySelectorAll('[data-view]').forEach(b=>{b.classList.toggle('active',b.dataset.view===view);b.setAttribute('aria-pressed',String(b.dataset.view===view));});
  const isToday=date=>dayKey(date)===dayKey(now)?' is-today':'';
  $('calendar').dataset.density=density;
  if(view==='week'||view==='day'){
    const visible=view==='day'?[parseDay(selected)]:days,keys=visible.map(dayKey),{cells,untimed}=hourlyRows(tasks,keys);
    const previous=$('calendar').querySelector('.hourly-scroll'),scroll=previous?.dataset.period===view+keys.join() ? previous.scrollTop:null;
    if(view==='day')$('range-label').textContent=dateLabel(parseDay(selected),{weekday:'short',month:'short',day:'numeric',year:'numeric'});
    const cell=(list,i,hour)=>`<div class="hour-cell" data-drop="${keys[i]}">${list.map(t=>card(t)).join('')}<button class="hour-add" data-add="${keys[i]}" ${hour===null?'':`data-hour="${hour}"`} aria-label="Plan a task ${hour===null?'without a time':`at ${hourLabel(hour)}`} on ${keys[i]}">+</button></div>`;
    $('calendar').innerHTML=`<div class="hourly-display"><span class="hourly-note">Hourly blocks <span title="Cards show planned or recorded finish times. Height does not represent duration.">ⓘ</span></span><div class="segmented density-control" role="group" aria-label="Calendar card detail"><button data-density="compact" aria-pressed="${density==='compact'}" class="${density==='compact'?'active':''}">Compact</button><button data-density="expanded" aria-pressed="${density==='expanded'}" class="${density==='expanded'?'active':''}">Expanded</button></div></div><div class="hourly-scroll ${view==='day'?'single-day':''}" tabindex="0" aria-label="Hourly calendar, scroll for all 24 hours" data-period="${view+keys.join()}"><div class="hourly-grid" style="--days:${visible.length}"><div class="hour-corner">Time</div>${visible.map(date=>`<section class="day-column day-heading${isToday(date)}"><span>${dateLabel(date,{weekday:'short'})}</span><button class="day-number" data-day="${dayKey(date)}" aria-label="Open ${dateLabel(date,{dateStyle:'full'})}">${date.getDate()}</button></section>`).join('')}${untimed.some(list=>list.length)?`<div class="hour-label untimed-label">No time</div>${untimed.map((list,i)=>cell(list,i,null)).join('')}`:''}${cells.map((row,hour)=>`<div class="hour-label" data-hour-row="${hour}">${hourLabel(hour)}</div>${row.map((list,i)=>cell(list,i,hour)).join('')}`).join('')}</div></div>`;
    const area=$('calendar').querySelector('.hourly-scroll');
    const first=cells.findIndex(row=>row.some(list=>list.length));
    area.scrollTop=scroll??Math.max(0,($('calendar').querySelector(`[data-hour-row="${first<0?8:first}"]`)?.offsetTop||0)-80);
  }else if(view==='month'){
    $('calendar').innerHTML=`<div class="month-grid">${['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=>`<div class="month-label">${day}</div>`).join('')}${monthDays(cursor).map(date=>{const key=dayKey(date);return `<section class="month-cell${date.getMonth()!==cursor.getMonth()?' outside':''}${isToday(date)}" data-drop="${key}"><button class="day-number" data-day="${key}" aria-label="Open ${dateLabel(date,{dateStyle:'full'})}">${date.getDate()}</button>${dayTasks(key).map(t=>card(t,true)).join('')}</section>`;}).join('')}</div>`;
  }else{
    const list=dayTasks(selected);
    $('calendar').innerHTML=`<div class="agenda-strip">${days.map(date=>`<button data-day="${dayKey(date)}" class="${dayKey(date)===selected?'selected':''}" aria-label="${dateLabel(date,{dateStyle:'full'})}">${dateLabel(date,{weekday:'short'})}<strong>${date.getDate()}</strong></button>`).join('')}</div><div class="agenda-list" data-drop="${selected}">${list.length?list.map(t=>`<div class="agenda-row"><time>${esc(taskTimeLabel(t))}</time>${card(t)}</div>`).join(''):'<div class="empty"><strong>A little breathing room.</strong>No tasks planned for this day.</div>'}<button class="queue-add" data-add="${selected}">+ Plan a task for this day</button></div>`;
  }
}
function render(){
  const pending=tasks.filter(t=>t.status==='review');
  $('planned-total').textContent=tasks.filter(t=>t.date).length;
  $('agent-total').textContent=tasks.filter(t=>t.owner!=='human').length;
  $('pending-total').textContent=pending.length;$('review-count').textContent=pending.length;$('done-total').textContent=tasks.filter(t=>t.status==='done').length;
  $('calendar-page').hidden=page!=='calendar';$('review-page').hidden=page!=='review';$('tasks-page').hidden=page!=='tasks';
  $('heading').textContent=page==='calendar'?'Keep good work moving.':'Ready for your review.';
  $('subtitle').textContent=page==='calendar'?'One calendar for your team, your agents, and what comes next.':'Review the outcome. Decide the next step.';
  $('page-label').textContent=page==='calendar'?'Calendar':'Needs review';
  if(page==='tasks'){$('heading').textContent='Make room for what’s next.';$('subtitle').textContent='Capture a thought. Make a plan. Choose who takes it forward.';$('page-label').textContent='Tasks';}
  document.querySelectorAll('[data-page]').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  const queued=taskListRows(tasks,'inbox',dayKey(now));$('queue-total').textContent=queued.length;$('unscheduled-count').textContent=queued.length;
  $('queue-list').innerHTML=queued.length?queued.map(t=>`<button class="queue-task" draggable="true" data-task="${esc(t.id)}"><span class="project-label"><i class="dot ${t.project==='engineering'?'violet':t.project==='content'?'green':'blue'}"></i>${projects[t.project]}</span><strong>${esc(t.title)}</strong><span class="task-owner"><span class="owner-mark">${t.owner==='human'?'◉':'⌘'}</span>${owners[t.owner]}</span></button>`).join(''):'<p class="empty">Everything has a place.</p>';
  $('review-list').innerHTML=pending.length?pending.map(t=>`<article class="review-card"><div class="review-content"><span class="eyebrow">${projects[t.project]} · ${owners[t.owner]}</span><h3>${esc(t.title)}</h3><p>${esc(t.result||'Open the task to inspect its instructions and add the result to review.')}</p></div><div class="review-actions"><button class="button" data-task="${esc(t.id)}">Open task</button><button class="button" data-return="${esc(t.id)}">Request changes</button><button class="button primary" data-approve="${esc(t.id)}">Approve</button></div></article>`).join(''):'<div class="empty"><strong>You’re all caught up.</strong>No tasks are waiting for review.</div>';
  renderTaskList();renderCalendar();
}
function syncQuickDates(){const date=$('task-date').value,choices={today:dayKey(now),tomorrow:dayKey(addDays(now,1)),later:''};document.querySelectorAll('[data-quick-date]').forEach(b=>b.setAttribute('aria-pressed',String(date===choices[b.dataset.quickDate])));const custom=date&&!Object.values(choices).includes(date);$('task-custom-date').textContent=custom?dateLabel(parseDay(date),{month:'short',day:'numeric'}):'Choose date';$('task-custom-date').setAttribute('aria-pressed',String(!!custom));}
document.querySelectorAll('[data-quick-date]').forEach(b=>b.onclick=()=>{$('task-date').value={today:dayKey(now),tomorrow:dayKey(addDays(now,1)),later:''}[b.dataset.quickDate];syncQuickDates();});
$('task-custom-date').onclick=()=>{$('task-options').open=true;$('task-date').focus();};
$('task-date').oninput=syncQuickDates;
$('task-form').addEventListener('invalid',e=>{if($('task-options').contains(e.target))$('task-options').open=true;},true);
function openTask(id=null,date=selected){
  editing=id;const t=tasks.find(t=>t.id===id)||{title:'',project:'launch',owner:'human',date,time:'',status:'planned',notes:'',result:'',link:''};
  $('dialog-title').textContent=id?'Edit task':'Add a task';$('dialog-eyebrow').textContent='';$('task-options').open=false;
  for(const field of ['title','project','owner','date','time','status','notes','result','link'])$(`task-${field}`).value=t[field]||'';
  syncQuickDates();$('delete-task').hidden=!id||!!t.activity||!!t.appendRequest||!!t.importReceipt;$('save-task').hidden=false;$('save-task').textContent=t.activity?'Save title':'Save task';$('task-title').readOnly=false;$('task-options').hidden=!!t.activity;document.querySelector('.quick-dates').hidden=!!t.activity;$('activity-receipt').hidden=!t.activity;$('activity-receipt').textContent=t.activity?`${t.activity.agent} · ${t.activity.kind}\nCompleted: ${t.activity.completedAt}\n${t.activity.startedAt?'Started: '+t.activity.startedAt+'\n':''}${t.activity.receiptTitle?'Original title: '+t.activity.receiptTitle+'\n':''}${t.result}\n\nYou can rename this card. Its original result and timestamps stay unchanged.`:'';
  $('task-history').innerHTML=(t.history||[]).map(e=>`<div>${esc(dateLabel(new Date(e.at),{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}))} · ${esc(e.text)}</div>`).join('');
  dialogToken++;draftShots=t.activity?[]:screenshotRefs(t);$('task-screenshots').hidden=!!t.activity;shotStatus('');renderShots();
  $('task-dialog').showModal();$('task-title').focus();
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.taskFilter){taskFilter=b.dataset.taskFilter;render();return;}
  if(b.dataset.todoComplete){const id=b.dataset.todoComplete;change('Task updated',list=>list.map(t=>t.id===id&&!t.activity?event({...t,status:t.status==='done'?'planned':'done'},t.status==='done'?'Reopened by owner':'Completed by owner'):t));return;}
  if(b.dataset.density){density=b.dataset.density;try{localStorage.setItem('relay-calendar-density',density);}catch{}render();return;}
  if(b.dataset.task){openTask(b.dataset.task);return;}
  if(b.hasAttribute('data-add')){openTask(null,b.dataset.add);if(b.dataset.hour!==undefined){$('task-time').value=String(b.dataset.hour).padStart(2,'0')+':00';$('task-options').open=true;}return;}
  if(b.dataset.day){selected=b.dataset.day;cursor=parseDay(selected);view='day';render();return;}
  if(b.dataset.view){view=b.dataset.view;render();return;}
  if(b.dataset.page){page=b.dataset.page;render();return;}
  if(b.dataset.approve||b.dataset.return){const id=b.dataset.approve||b.dataset.return;const approve=!!b.dataset.approve;change(approve?'Task approved and completed':'Changes requested',list=>list.map(t=>t.id===id?event({...t,status:approve?'done':'planned'},approve?(globalThis.relaySession?'Reviewed locally; no external publication':'Approved in demo'):'Changes requested'):t));}
});
$('new-task').onclick=()=>openTask(null,page==='tasks'?'':selected);$('add-idea').onclick=()=>openTask(null,'');
$('todo-search').oninput=renderTaskList;
$('todo-more-options').onclick=()=>{openTask(null,$('quick-task-date').value);$('task-title').value=$('quick-task-title').value;$('task-owner').value=$('quick-task-owner').value;$('task-project').value=$('quick-task-project').value;$('task-options').open=true;};
$('quick-task-form').onsubmit=async e=>{e.preventDefault();if(cloudSaving)return;const title=$('quick-task-title').value.trim();if(!title){$('quick-task-title').setCustomValidity('Enter a task title.');$('quick-task-title').reportValidity();return;}const task={id:crypto.randomUUID(),title,project:$('quick-task-project').value,owner:$('quick-task-owner').value,date:$('quick-task-date').value,time:'',status:'planned',notes:'',result:'',link:'',history:[]};await change('Task added',list=>[...list,event(task,'Created by owner')]);if(tasks.some(t=>t.id===task.id)){$('quick-task-title').value='';$('quick-task-date').value='';taskFilter=task.owner!=='human'?'agents':task.date?(task.date<=dayKey(now)?'today':'upcoming'):'inbox';render();$('quick-task-title').focus();}};
$('quick-task-title').oninput=()=>$('quick-task-title').setCustomValidity('');
for(const id of ['close-dialog','cancel-dialog'])$(id).onclick=()=>$('task-dialog').close();
$('task-dialog').addEventListener('click',e=>{if(e.target===$('task-dialog')){const r=e.target.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)e.target.close();}});
$('task-form').onsubmit=async e=>{
  e.preventDefault();const title=$('task-title').value.trim();if(!title){$('task-title').setCustomValidity('Enter a task title.');$('task-title').reportValidity();return;}
  if(shotBusy){shotStatus('Wait for the screenshot to finish adding.');return;}
  if(tasks.find(t=>t.id===editing)?.activity){change('Activity title updated',list=>list.map(t=>t.id===editing?event({...t,title},'Display title updated; source receipt unchanged'):t));$('task-dialog').close();return;}
  const link=$('task-link').value.trim();if(link&&!/^https?:\/\//i.test(link)){$('task-link').setCustomValidity('Use an http or https link.');$('task-link').reportValidity();return;}
  const old=tasks.find(t=>t.id===editing);const task={...old,id:editing||crypto.randomUUID(),history:old?.history||[]};
  for(const field of ['title','project','owner','date','time','status','notes','result','link'])task[field]=$(`task-${field}`).value.trim();
  if(draftShots.length||old?.screenshots)task.screenshots=draftShots;
  // Keep the dialog open if the save fails, so newly added screenshots aren't lost.
  const saved=change(editing?'Task updated':'Task added',list=>editing?list.map(t=>t.id===editing?event(task,'Updated in demo'):t):[...list,event(task,'Created in demo')]);
  if(saved instanceof Promise?await saved:saved)$('task-dialog').close();
};
$('task-dialog').addEventListener('close',()=>{dialogToken++;draftShots=[];renderShots();shotCache.clear();sweepShots();});
$('screenshot-viewer').addEventListener('close',()=>{$('screenshot-viewer-image').removeAttribute('src');});
// Images left by an editor that closed without saving (a crash or closed tab) are removed a day later.
// In the account app the latest saved schedule is read first, so an image another device just attached is kept.
setTimeout(async()=>{try{const current=globalThis.relaySession?await globalThis.relaySession.latestTasks():tasks;if(Array.isArray(current))await removeOrphanedScreenshots(shotStore,[...current,...tasks,...draftShots.length?[{screenshots:draftShots}]:[]]);}catch{}},5000);
$('add-screenshot').onclick=()=>$('task-screenshot-input').click();
$('task-screenshot-input').onchange=e=>{const files=[...e.target.files];e.target.value='';addShots(files);};
$('task-dialog').addEventListener('paste',e=>{if($('task-screenshots').hidden)return;const files=[...(e.clipboardData?.files??[])].filter(f=>f.type.startsWith('image/'));if(files.length){e.preventDefault();addShots(files);}});
$('task-screenshots').addEventListener('dragover',e=>{if([...(e.dataTransfer?.types??[])].includes('Files')){e.preventDefault();$('task-screenshots').classList.add('drop-target');}});
$('task-screenshots').addEventListener('dragleave',()=>$('task-screenshots').classList.remove('drop-target'));
$('task-screenshots').addEventListener('drop',e=>{e.preventDefault();$('task-screenshots').classList.remove('drop-target');addShots(e.dataTransfer?.files??[]);});
$('task-screenshot-list').addEventListener('click',async e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.shotRemove){const id=b.dataset.shotRemove,name=draftShots.find(s=>s.id===id)?.name;if(!name)return;draftShots=draftShots.filter(s=>s.id!==id);orphanShots.add(id);renderShots();shotStatus(`${name} removed. Save the task to confirm.`);$('add-screenshot').focus();return;}
  if(b.dataset.shotView){const s=draftShots.find(s=>s.id===b.dataset.shotView);if(!s)return;try{$('screenshot-viewer-image').src=await loadShot(s.id);}catch(err){shotStatus(err.message||'Screenshot unavailable.');return;}$('screenshot-viewer-image').alt=s.name;$('screenshot-viewer-name').textContent=s.name;$('screenshot-viewer').showModal();}
});
$('close-screenshot-viewer').onclick=()=>$('screenshot-viewer').close();
$('screenshot-viewer').addEventListener('click',e=>{if(e.target===$('screenshot-viewer'))$('screenshot-viewer').close();});
// Tasks from a screenshot: the text is read on this device, turned into drafts, and nothing is
// created until the owner reviews and confirms them.
let importFile=null,importDrafts=[],importToken=0,importReading=false;
function importStatus(text){$('screenshot-import-status').textContent=text;}
function renderImportDrafts(){
  const list=$('screenshot-import-list');list.replaceChildren();
  importDrafts.forEach((d,i)=>{
    // Built with DOM properties, never HTML, because recognized text is untrusted.
    const li=document.createElement('li');li.className='import-row'+(d.selected?'':' skipped');
    const check=document.createElement('input');check.type='checkbox';check.checked=d.selected;check.dataset.importIndex=i;check.setAttribute('aria-label','Create this task');
    const title=document.createElement('input');title.type='text';title.maxLength=120;title.value=d.title;title.dataset.importTitle=i;title.setAttribute('aria-label','Task title');title.autocomplete='off';
    const date=document.createElement('input');date.type='date';date.value=d.date;date.dataset.importDate=i;date.setAttribute('aria-label','Due date');
    const due=document.createElement('label');due.className='import-due';due.append('Due ',date);
    li.append(check,title,due);
    if(d.notes){const note=document.createElement('p');note.className='import-notes';note.textContent=d.notes.length>220?d.notes.slice(0,220).replace(/\s+\S*$/,'')+'…':d.notes;li.append(note);}
    list.append(li);
  });
  const count=importDrafts.filter(d=>d.selected&&d.title.trim()).length;
  $('create-screenshot-tasks').disabled=importReading||!count;
  $('create-screenshot-tasks').textContent=count===1?'Create 1 task':`Create ${count} tasks`;
  $('screenshot-import-review').hidden=!importDrafts.length;
}
function resetImport(){importToken++;importFile=null;importDrafts=[];importReading=false;$('screenshot-import-input').value='';$('screenshot-import-progress').hidden=true;importStatus('');renderImportDrafts();}
function openImport(file){
  if(!$('screenshot-import').open){
    resetImport();
    const project=$('screenshot-import-project');project.replaceChildren(...[...$('quick-task-project').options].map(o=>new Option(o.text,o.value)));project.value=$('quick-task-project').value;
    $('screenshot-import').showModal();
  }
  if(file)readImport(file);else $('screenshot-import-pick').focus();
}
async function readImport(file){
  const token=++importToken;importFile=file;importDrafts=[];importReading=true;renderImportDrafts();
  $('screenshot-import-progress').hidden=false;$('screenshot-import-progress').value=0;importStatus('Reading the screenshot on this device…');
  try{
    const read=await readScreenshotText(file,{onProgress:p=>{if(token===importToken)$('screenshot-import-progress').value=p;}});
    if(token!==importToken)return;
    const rules=readTasks(read.paragraphs.length?read:read.text,now);
    let found=rules;
    // Relay's on-device task writer rewrites the text as tasks; the rule-based reading is the fallback.
    if(rules.mode!=='empty'&&read.text.trim()){
      importStatus('Writing tasks on this device…');$('screenshot-import-progress').removeAttribute('value');
      try{
        const answer=await writeTaskAnswer(read.text,{onProgress:({loaded,total})=>{if(token!==importToken||!total)return;$('screenshot-import-progress').value=loaded/total;importStatus(`Getting the task writer ready (one-time download, ${Math.round(total/1e6)} MB)…`);},onWriting:()=>{if(token!==importToken)return;$('screenshot-import-progress').removeAttribute('value');importStatus('Writing tasks on this device…');}});
        if(token!==importToken)return;
        const checked=readModelAnswer(answer,read.text,now,rules);
        // A checked "nothing to do" is trusted: on app chrome (Wi-Fi, Battery 82%) the rules would list labels as tasks.
        if(checked)found=checked.mode==='empty'?{mode:'none',drafts:[]}:checked;
      }catch{}
      if(token!==importToken)return;
    }
    importDrafts=found.drafts;
    const n=importDrafts.length,tasksWord=n===1?'task':'tasks';
    importStatus({list:`Found ${n} ${tasksWord} in a list.`,prose:`Found ${n} ${tasksWord} in the text. Other sentences were left out.`,save:'This looks like a post or article, not a to-do list. You can save it as one task, with its text in the notes.',empty:'No readable text found. Try a sharper screenshot, or one with typed text.',none:'No tasks found in this screenshot. You can still add one yourself.'}[found.mode]);
  }catch(err){if(token!==importToken)return;importFile=null;importStatus(err?.message||'That screenshot could not be read.');}
  finally{if(token===importToken){importReading=false;$('screenshot-import-progress').hidden=true;renderImportDrafts();}}
}
$('screenshot-import-open').onclick=()=>openImport();
$('screenshot-import-pick').onclick=()=>$('screenshot-import-input').click();
$('screenshot-import-input').onchange=e=>{const file=e.target.files?.[0];if(file)readImport(file);};
$('close-screenshot-import').onclick=$('cancel-screenshot-import').onclick=()=>$('screenshot-import').close();
$('screenshot-import').addEventListener('close',resetImport);
$('screenshot-import').addEventListener('paste',e=>{const file=[...(e.clipboardData?.files??[])].find(f=>f.type.startsWith('image/'));if(file){e.preventDefault();readImport(file);}});
$('screenshot-import-drop').addEventListener('dragover',e=>{e.preventDefault();$('screenshot-import-drop').classList.add('drop-target');});
$('screenshot-import-drop').addEventListener('dragleave',()=>$('screenshot-import-drop').classList.remove('drop-target'));
$('screenshot-import-drop').addEventListener('drop',e=>{e.preventDefault();$('screenshot-import-drop').classList.remove('drop-target');const file=[...(e.dataTransfer?.files??[])].find(f=>f.type.startsWith('image/'));if(file)readImport(file);});
$('screenshot-import-list').addEventListener('input',e=>{
  const t=e.target,i=Number(t.dataset.importIndex??t.dataset.importTitle??t.dataset.importDate);const d=importDrafts[i];if(!d)return;
  if(t.dataset.importIndex!==undefined){d.selected=t.checked;t.closest('li').classList.toggle('skipped',!t.checked);}
  else if(t.dataset.importTitle!==undefined)d.title=t.value.slice(0,120);
  else d.date=/^\d{4}-\d{2}-\d{2}$/.test(t.value)?t.value:'';
  const count=importDrafts.filter(x=>x.selected&&x.title.trim()).length;
  $('create-screenshot-tasks').disabled=importReading||!count;$('create-screenshot-tasks').textContent=count===1?'Create 1 task':`Create ${count} tasks`;
});
// With no dialog open, pasting an image anywhere outside a text field starts an import.
document.addEventListener('paste',e=>{
  if(document.querySelector('dialog[open]')||e.target.closest?.('input,textarea,[contenteditable]'))return;
  const file=[...(e.clipboardData?.files??[])].find(f=>f.type.startsWith('image/'));if(file){e.preventDefault();openImport(file);}
});
$('screenshot-import-form').onsubmit=async e=>{
  e.preventDefault();if(importReading||cloudSaving)return;
  const chosen=importDrafts.filter(d=>d.selected&&d.title.trim());if(!chosen.length)return;
  if(tasks.length+chosen.length>500){importStatus(`That would pass the 500-task limit. Choose at most ${Math.max(0,500-tasks.length)}.`);return;}
  const token=importToken;$('create-screenshot-tasks').disabled=true;
  let ref=null;
  if($('screenshot-import-attach').checked&&importFile){
    importStatus('Saving the screenshot…');
    try{const prepared=await prepareScreenshot(importFile,1);await shotStore.put(prepared.ref.id,prepared.dataUrl);orphanShots.add(prepared.ref.id);ref=prepared.ref;}
    catch(err){if(token===importToken){importStatus((err?.message||'The screenshot could not be saved.')+' Clear "Attach the screenshot" to create the tasks without it.');renderImportDrafts();}return;}
    if(token!==importToken){sweepShots();return;}
  }
  const project=$('screenshot-import-project').value;
  const created=chosen.map(d=>({id:crypto.randomUUID(),title:d.title.trim().slice(0,120),project,owner:'human',date:d.date,time:'',status:'planned',notes:String(d.notes??'').slice(0,4000),result:'',link:'',history:[],...(ref?{screenshots:[ref]}:{})}));
  const saved=change(created.length===1?'1 task added from a screenshot':`${created.length} tasks added from a screenshot`,list=>[...list,...created.map(t=>event(t,'Created from a screenshot'))]);
  if(saved instanceof Promise?await saved:saved){if(token===importToken)$('screenshot-import').close();}
  else if(token===importToken){importStatus('The tasks were not saved. Try again.');renderImportDrafts();}
};

for(const id of ['task-title','task-link'])$(id).oninput=()=>$(id).setCustomValidity('');
$('delete-task').onclick=()=>{change('Task deleted',list=>list.filter(t=>t.id!==editing));$('task-dialog').close();};
$('today').onclick=()=>{cursor=new Date(now);selected=dayKey(now);render();};
function move(direction){if(view==='month'){cursor=new Date(cursor.getFullYear(),cursor.getMonth()+direction,1,12);}else cursor=addDays(cursor,(view==='day'?1:7)*direction);selected=dayKey(cursor);render();}
$('previous').onclick=()=>move(-1);$('next').onclick=()=>move(1);
$('queue-toggle').onclick=()=>{const open=$('queue').classList.toggle('open');$('queue-toggle').setAttribute('aria-expanded',String(open));if(open)$('queue').scrollIntoView({behavior:'smooth',block:'nearest'});};
$('undo').onclick=()=>{if(!undoState)return;if(globalThis.relaySession){const previous=structuredClone(undoState);return change('Change undone',()=>previous);}tasks=undoState;undoState=null;persist();render();notify('Change undone',false);};
$('reset').onclick=()=>{if(confirm('Reset this browser’s demo tasks? You can undo this change.'))change('Demo reset',()=>seed());};
let dragged;
document.addEventListener('dragstart',e=>{const t=e.target.closest('[data-task]');if(t&&!tasks.find(row=>row.id===t.dataset.task)?.activity){dragged=t.dataset.task;e.dataTransfer.setData('text/plain',dragged);e.dataTransfer.effectAllowed='move';}});
document.addEventListener('dragover',e=>{const target=e.target.closest('[data-drop]');if(target&&dragged){e.preventDefault();target.classList.add('drop-target');}});
document.addEventListener('dragleave',e=>e.target.closest('[data-drop]')?.classList.remove('drop-target'));
document.addEventListener('drop',e=>{const target=e.target.closest('[data-drop]');if(target&&dragged){e.preventDefault();const id=dragged,date=target.dataset.drop;change('Task rescheduled',list=>reschedule(list,id,date).map(t=>t.id===id?event(t,`Rescheduled to ${date}`):t));}dragged=null;document.querySelectorAll('.drop-target').forEach(t=>t.classList.remove('drop-target'));});
document.addEventListener('dragend',()=>{dragged=null;document.querySelectorAll('.drop-target').forEach(t=>t.classList.remove('drop-target'));});
$('timezone').textContent=globalThis.relaySession?'Dates and times as entered · No automatic reminders':`${Intl.DateTimeFormat().resolvedOptions().timeZone} · Local time`;
render();

if(globalThis.relaySession&&document.getElementById('settings-import-actions')){
 const button=document.createElement('button');button.className='button';button.textContent='Import Todoist';button.type='button';
 const input=document.createElement('input');input.type='file';input.accept='.json,application/json';input.hidden=true;
 document.getElementById('settings-import-actions').append(button,input);button.onclick=()=>input.click();
 input.onchange=async()=>{const file=input.files[0];input.value='';if(!file||cloudSaving)return;
 button.disabled=true;try{if(file.size>15000000)throw Error('Export is too large.');
 const data=JSON.parse((await file.text()).replace(/^\uFEFF/,''));const preview=planTodoistImport(data,tasks);
 if(!preview.added){notify('Todoist records already imported; nothing changed.');return;}
 if(!confirm('Import '+preview.added+' Todoist records ('+preview.completed+' completed)? '+preview.duplicates+' existing records will be skipped. No agents will run.'))return;
 let imported=[];await saveCloud('Todoist import saved encrypted',list=>{const plan=planTodoistImport(data,list);imported=plan.tasks.filter(t=>!list.some(old=>old.id===t.id)).map(t=>t.id);return plan.tasks;});
 if(imported.length&&tasks.some(t=>t.id===imported[0])){await globalThis.relaySession.verifyImport(imported);notify('Verified '+imported.length+' Todoist records in encrypted cloud storage.');}
 }catch{notify('Todoist import could not be verified. Refresh before retrying; existing source IDs prevent duplicates.',false);}finally{button.disabled=false;}
 };
}
