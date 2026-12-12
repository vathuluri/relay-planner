export function taskListRows(tasks,filter,today){
  return tasks.filter(task=>{
    if(task.activity)return false;
    if(filter==='completed')return task.status==='done';
    if(task.status==='done')return false;
    if(filter==='today')return !!task.date&&task.date<=today;
    if(filter==='upcoming')return !!task.date&&task.date>today;
    if(filter==='agents')return task.owner!=='human'&&task.status==='planned';
    return !task.date;
  }).sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')||(a.time||'').localeCompare(b.time||''));
}
