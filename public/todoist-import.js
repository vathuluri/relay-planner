const text=(v,max=4000)=>typeof v==='string'?v.slice(0,max):'';
const id=v=>typeof v==='string'||typeof v==='number'?String(v):'';
const rows=v=>Array.isArray(v)?v.flat(Infinity):v&&typeof v==='object'?[v]:[];
const stamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v))?new Date(v).toISOString():'';
const day=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}/.test(v)?v.slice(0,10):'';
export function planTodoistImport(data,existing=[]){
 if(data?.format!=='relay-todoist-export-v1'||!Array.isArray(data.items)||!Array.isArray(data.completion_history))throw Error('Select the prepared Todoist export.');
 if(data.items.length+data.completion_history.length>20000)throw Error('Export is too large.');
 const timeZone=data.timeZone||'UTC';const formatter=new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'});const completionDay=at=>{const parts=formatter.formatToParts(new Date(at));const get=type=>parts.find(p=>p.type===type).value;return get('year')+'-'+get('month')+'-'+get('day');};
 const projects=new Map(rows(data.projects).filter(p=>p?.id&&p?.name).map(p=>[id(p.id),text(p.name)]));
 const labels=new Map(rows(data.labels).map(p=>[id(p.id),text(p.name)]));
 const items=new Map(data.items.map(t=>[id(t.id),t]));const candidates=new Map();let deleted=0;
 function task(t,key,completedAt='',historical=false){
  if(!id(t.id)||!text(t.content).trim())throw Error('A Todoist task is missing its ID or title.');
  const sourceProject=projects.get(id(t.project_id))||'';
  const source={provider:'todoist',isCompleted:historical||!!t.is_completed,itemId:id(t.id),projectId:id(t.project_id),projectName:sourceProject,parentId:id(t.parent_id),priority:t.priority??null,labels:rows(t.labels).map(x=>labels.get(id(x))||text(x)),due:t.due??null,addedAt:stamp(t.date_added),completedAt,recordedCompletedAt:stamp(t.date_completed),timeZone,deadline:t.deadline??null,recurrence:!!t.due?.is_recurring,projectNotes:rows(data.notes).filter(n=>!n.is_deleted&&!n.item_id&&id(n.project_id)===id(t.project_id)).map(n=>text(n.content)),...(t.content.length>120?{originalTitle:text(t.content,20000)}:{})};
  const notes=[sourceProject?`Todoist project: ${sourceProject}`:'',text(t.description),completedAt?'Completed in Todoist: '+completedAt+' ('+timeZone+')':'',source.addedAt?'Created in Todoist: '+source.addedAt:'',source.originalTitle?'Full original title: '+source.originalTitle:'',source.labels.length?`Labels: ${source.labels.join(', ')}`:'',source.recurrence?'Historical recurrence; no automatic recurrence or agent execution.':'',...rows(data.notes).filter(n=>!n.is_deleted&&id(n.item_id)===id(t.id)).map(n=>text(n.content))].filter(Boolean).join('\n\n');
  return {id:key,title:text(t.content,120),project:'content',owner:'human',status:completedAt||t.is_completed?'done':'planned',date:completedAt?completionDay(completedAt):day(t.due?.date),time:'',notes,link:'',result:historical?'Imported historical Todoist completion. No work was executed by Relay.':'Imported from Todoist; no agent is started.',history:[],todoist:source};
 }
 const completedKeys=new Set();const completedIds=new Set();
 for(const h of data.completion_history){
  const itemId=id(h.v1_item_id)||id(h.item_id),at=stamp(h.completed_at);if(!itemId||!at)throw Error('Invalid completion history.');
  const base=items.get(itemId)||items.get(id(h.item_id));const sourceId=base?id(base.id):itemId;
  const t={...base,id:sourceId,content:h.content||base?.content,labels:h.label_names||base?.labels,project_id:base?.project_id||h.v1_project_id||h.project_id};
  const key=`todoist-completion:${sourceId}:${at}`;
  candidates.set(key,task(t,key,at,true));completedKeys.add(`${sourceId}:${at}`);completedIds.add(sourceId);
 }
 for(const t of data.items){if(t.is_deleted){deleted++;continue;}const at=t.is_completed?stamp(t.date_completed):'';if(t.is_completed&&completedIds.has(id(t.id)))continue;const key=`todoist-task:${id(t.id)}`;candidates.set(key,task(t,key,at));}
 const known=new Set(existing.map(t=>t.id));const additions=[...candidates.values()].filter(t=>!known.has(t.id));
 const merged=[...existing,...additions];
 // The deployed encrypted-envelope limit is unchanged; fail before attempting a write.
 const estimatedBase64=Math.ceil((new TextEncoder().encode(JSON.stringify({tasks:merged,reviews:{}})).length+16)/3)*4;
 if(estimatedBase64>4300000)throw Error('Import exceeds encrypted schedule capacity ('+estimatedBase64+' bytes). Nothing was uploaded.');
 return {tasks:merged,added:additions.length,duplicates:candidates.size-additions.length,deleted,completed:additions.filter(t=>t.status==='done').length,estimatedBase64};
}


