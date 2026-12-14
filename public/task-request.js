// Append-only requests become owner-managed tasks only in the unlocked client.
export function taskFromRequest(receipt){
 if(receipt.activity?.kind!=='task-request')return null;
 if(typeof receipt.title!=='string'||!receipt.title.trim()||receipt.title.length>120||typeof receipt.notes!=='string'||receipt.notes.length>4000)throw Error('Invalid task request.');
 const date=receipt.date??'';
 if(date&&(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date+'T12:00:00Z').toISOString().slice(0,10)!==date))throw Error('Invalid task date.');
 return {id:'request-'+receipt.id,title:receipt.title,project:['launch','engineering','content'].includes(receipt.project)?receipt.project:'content',owner:'human',date,time:'',status:'planned',notes:receipt.notes,result:'',link:'',history:[],appendRequest:{id:receipt.id,createdAt:receipt.activity.createdAt}};
}
