// Scores task answers against the synthetic test set, for a model's predictions or for Relay's rule-based reader.
// Usage: node score.mjs predictions.jsonl        (from predict.py)
//        node score.mjs --rules data/test.jsonl   (the current rule-based reader, on the same examples)
import {readFileSync} from 'node:fs';
import {readTasks,extractDue,readModelAnswer} from '../public/screenshot-tasks.js';

const today=new Date(2026,11,27);
const words=s=>String(s).toLowerCase().replace(/[^a-z0-9' ]+/g,' ').split(/\s+/).filter(Boolean);
const similar=(a,b)=>{const x=new Set(words(a)),y=new Set(words(b));if(!x.size||!y.size)return 0;let n=0;for(const w of x)if(y.has(w))n++;return n/new Set([...x,...y]).size;};
const dueDate=phrase=>!phrase||phrase==='-'?'':extractDue(phrase,today).due;

/** Parses "KIND: … / TASK: title | due / TITLE: …" answers. Unparseable output counts as kind "invalid". */
export function parseAnswer(text){
 const lines=String(text).split('\n').map(l=>l.trim()).filter(Boolean);
 const kind=lines[0]?.match(/^KIND:\s*(list|requests|save|none)\s*$/)?.[1]??'invalid';
 const tasks=lines.filter(l=>l.startsWith('TASK:')).map(l=>{const [title,due='-']=l.slice(5).split('|').map(s=>s.trim());return {title,date:dueDate(due)};}).filter(t=>t.title);
 const title=lines.find(l=>l.startsWith('TITLE:'))?.slice(6).trim()??'';
 return {kind,tasks,title};
}

function fromDrafts({mode,drafts}){
 const kind={list:'list',prose:'requests',save:'save',empty:'none'}[mode];
 const chosen=drafts.filter(d=>d.selected);
 return kind==='save'?{kind,tasks:[],title:chosen[0]?.title??''}:{kind,tasks:chosen.map(d=>({title:d.title,date:d.date})),title:''};
}

const fromRules=source=>fromDrafts(readTasks(source,today));
let fellBack=0;
// Like app.js: a checked "none" is trusted (no tasks); a rejected answer falls back to the rules.
const fromModel=(answer,source)=>{const rules=readTasks(source,today);const checked=readModelAnswer(answer,source,today,rules);if(!checked){fellBack++;return fromDrafts(rules);}return fromDrafts(checked.mode==='empty'?{mode:'empty',drafts:[]}:checked);};
const args=process.argv.slice(2),rules=args[0]==='--rules',raw=args[0]==='--raw';if(raw)args.shift();
const rows=readFileSync(rules?args[1]:args[0],'utf8').trim().split('\n').map(l=>JSON.parse(l)).slice(0,Number(args[2]??(rules?200:1e9)));
let kindOk=0,invalid=0,tp=0,fp=0,fn=0,dueOk=0,dueSeen=0,saveOk=0,saveSeen=0,perfect=0;
const misses=[];
for(const row of rows){
 const gold=parseAnswer(row.gold??row.answer),pred=rules?fromRules(row.source):raw?parseAnswer(row.pred):fromModel(row.pred,row.source);
 if(pred.kind==='invalid')invalid++;
 if(pred.kind===gold.kind||(gold.kind!=='save'&&gold.kind!=='none'&&['list','requests'].includes(pred.kind)))kindOk++;
 let ok=true;
 if(gold.kind==='save'){saveSeen++;const good=pred.kind==='save'&&similar(pred.title,gold.title)>=0.75;if(good)saveOk++;else ok=false;}
 const left=[...pred.tasks];
 for(const g of gold.tasks){
  const i=left.findIndex(p=>similar(p.title,g.title)>=0.75);
  if(i<0){fn++;ok=false;continue;}
  tp++;dueSeen++;if(left[i].date===g.date)dueOk++;else ok=false;left.splice(i,1);
 }
 fp+=left.length;if(left.length)ok=false;
 if(gold.kind!=='save'&&pred.kind==='save')ok=false;
 if(ok)perfect++;else if(misses.length<6)misses.push({source:row.source.slice(0,300),gold:row.gold??row.answer,pred:rules?JSON.stringify(pred):row.pred});
}
const p=tp/Math.max(1,tp+fp),r=tp/Math.max(1,tp+fn);
const pct=x=>(100*x).toFixed(1)+'%';
console.log(JSON.stringify({examples:rows.length,fullyCorrect:pct(perfect/rows.length),kind:pct(kindOk/rows.length),taskPrecision:pct(p),taskRecall:pct(r),taskF1:pct(2*p*r/Math.max(1e-9,p+r)),dueDates:pct(dueOk/Math.max(1,dueSeen)),saveTitles:pct(saveOk/Math.max(1,saveSeen)),unparseable:invalid,usedRules:fellBack},null,1));
if(process.env.SHOW_MISSES)for(const m of misses)console.log('\n---\n'+m.source+'\nGOLD '+m.gold+'\nPRED '+m.pred);
