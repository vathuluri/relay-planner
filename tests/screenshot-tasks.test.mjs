import {test} from 'node:test';import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {draftTasksFromText,readTasks,paragraphsFromTsv,extractDue,MAX_DRAFTS,MAX_TITLE} from '../public/screenshot-tasks.js';
import {ocrAssets,PAGE_CSP,OCR_WORKER_CSP} from '../scripts/ocr-assets.mjs';

const saturday=new Date(2026,11,26);

test('a synthetic checklist becomes draft tasks with due dates',()=>{
 const text=`Launch checklist\n10:42 AM\n• Send launch notes to the design team by Fri\n- [ ] Review pricing page copy tomorrow\n[x] Book the venue\n1. Draft onboarding email, due Jan 5\n2) Update the roadmap deck\n   and share with partners\n☐ Fix login bug 12/30\nReply   Forward\nShip v2 on 2027-02-01\n- Call vendor next Monday\n- Call vendor next Monday`;
 assert.deepEqual(draftTasksFromText(text,saturday).map(({notes,...d})=>d),[
  {title:'Launch checklist',date:'',selected:false},
  {title:'Send launch notes to the design team',date:'2027-01-01',selected:true},
  {title:'Review pricing page copy',date:'2026-12-27',selected:true},
  {title:'Book the venue',date:'',selected:false},
  {title:'Draft onboarding email',date:'2027-01-05',selected:true},
  {title:'Update the roadmap deck and share with partners',date:'',selected:true},
  {title:'Fix login bug',date:'2026-12-30',selected:true},
  {title:'Ship v2',date:'2027-02-01',selected:true},
  {title:'Call vendor',date:'2026-12-28',selected:true},
 ]);
});

test('a social post is not split into tasks; it can be saved as one task with its text',()=>{
 const post=`Pat Example likes this\n\nJordan Sample in · 2nd\nFounder at Example Labs\n1d ·\nIt's hard to overstate how fast small teams are\nchanging. Planning used to be something you did\nonce a quarter and then forgot about.\n\nBy writing things down and sharing them, you could\nextend what a team remembers. That was useful, but\nalso slow, and not nearly as accessible as we would\nlike.\n\n2027 will show us the rise of shared plans.\n\n728 77 13`;
 const {mode,drafts}=readTasks(post,saturday);
 assert.equal(mode,'save');assert.equal(drafts.length,1);
 assert.equal(drafts[0].title,"Read Jordan Sample's post: It's hard to overstate how fast small teams are changing");
 assert.ok(drafts[0].notes.startsWith("It's hard to overstate")&&drafts[0].notes.includes('as we would like.'));
 assert.ok(!/likes this|Founder at|728|2nd/.test(drafts[0].notes));
 assert.deepEqual(readTasks('12:30\n\nOK',saturday),{mode:'empty',drafts:[]});
});

test('a numbered thread of facts and links is saved as one post, with items kept whole',()=>{
 const thread=`Post\n\nExample Data\n@exampledata\n\nDec 26th, 2026: If you sell anything B2B, we\nposted 3 free lists today with 41,200 suppliers.\n\n1. 10,357 regional suppliers worth 2.1 billion\ndollars went to small businesses over\nthe last 90 days\nexample.com/exampledata/sta...\n\n2. 20,539 active permits in\nExample County, with 5,190 permits expiring by Mar 31st,\n2027\nexample.com/exampledata/sta...\n\nPost your reply`;
 const {mode,drafts}=readTasks(thread,saturday);
 assert.equal(mode,'save');assert.equal(drafts.length,1);
 assert.equal(drafts[0].title,"Read Example Data's post: If you sell anything B2B, we posted 3 free lists today with 41,200 suppliers");
 assert.ok(drafts[0].notes.includes('• 20,539 active permits in Example County, with 5,190 permits expiring by Mar 31st, 2027'));
 assert.ok(!/example\.com|Post your reply|@exampledata/.test(drafts[0].notes));
 const sprint=readTasks(`Sprint\n1. Fix the login bug on\nSafari before Friday\n2. Ship the release notes`,saturday);
 assert.deepEqual(sprint.drafts.map(d=>[d.title,d.selected]),[['Sprint',false],['Fix the login bug on Safari',true],['Ship the release notes',true]]);
});

test('in running text only requests become tasks, without greetings or sign-offs',()=>{
 const email=`Hi Sam,\n\nThanks for the call today. Please send the signed contract by Friday.\nCan you also book a room for the kickoff next Monday? We need to\nfinalize the budget before the holidays. The team enjoyed the demo.\n\nThanks,\nAlex`;
 const {mode,drafts}=readTasks(email,saturday);
 assert.equal(mode,'prose');
 assert.deepEqual(drafts.map(d=>[d.title,d.date]),[['Send the signed contract','2027-01-01'],['Book a room for the kickoff','2026-12-28'],['Finalize the budget before the holidays','']]);
});

test('layout from recognition separates wrapped prose from ragged lists and finds headings',()=>{
 const row=(par,line,word,left,width,height,text,conf=90)=>['5','1','1',par,line,word,left,10*line,width,height,conf,text].join('\t');
 const tsv=['level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext',
  row(1,1,1,10,200,40,'Groceries'),row(1,2,1,10,60,24,'Milk'),row(1,3,1,10,60,24,'Eggs'),row(1,4,1,10,180,24,'Call'),row(1,4,2,200,100,24,'plumber'),row(1,5,1,10,50,24,'smudge',12),
  row(2,1,1,10,900,24,'This sentence runs across the whole column and keeps going'),row(2,2,1,10,880,24,'Because it wraps it fills the width nearly every time'),row(2,3,1,10,300,24,'and stops here.')].join('\n');
 const paragraphs=paragraphsFromTsv(tsv);
 assert.equal(paragraphs.length,2);assert.deepEqual(paragraphs[0].lines[3],{text:'Call plumber',left:10,right:300,conf:90,height:24});
 const {mode,drafts}=readTasks({paragraphs},saturday);
 assert.equal(mode,'list');
 assert.deepEqual(drafts.map(d=>[d.title,d.selected]),[['Groceries',false],['Milk',true],['Eggs',true],['Call plumber',true]]);
});

test('dates are read conservatively',()=>{
 assert.deepEqual(extractDue('Sat with the team',saturday),{due:'',rest:'Sat with the team'});
 assert.equal(extractDue('Plan the offsite on Saturday',saturday).due,'2026-12-26');
 assert.equal(extractDue('Plan the offsite next Saturday',saturday).due,'2027-01-02');
 assert.equal(extractDue('the sun is out',saturday).due,'');
 assert.equal(extractDue('Renew lease 2/30',saturday).due,'');
 assert.equal(extractDue('Retro Dec 1',saturday).due,'2026-12-01');
 assert.equal(extractDue('Retro Nov 1',saturday).due,'2027-11-01');
 assert.equal(extractDue('Retro Dec 20',saturday).due,'2026-12-20');
 assert.deepEqual(extractDue('Deadline: 3 March 2027 report',saturday),{due:'2027-03-03',rest:'report'});
});

test('recognized text is treated as untrusted and bounded',()=>{
 const drafts=draftTasksFromText('- <img src=x onerror=alert(1)> fix it\n- \u202eevil\u202c name\n- '+'a'.repeat(400),saturday);
 assert.equal(drafts[0].title,'<img src=x onerror=alert(1)> fix it');
 assert.ok(!/[\u202a-\u202e]/.test(drafts[1].title));
 assert.ok(drafts[2].title.length<=MAX_TITLE);
 assert.equal(draftTasksFromText(Array.from({length:200},(_,i)=>'- Task number '+i).join('\n'),saturday).length,MAX_DRAFTS);
 assert.deepEqual(draftTasksFromText(null),[]);assert.deepEqual(draftTasksFromText('12:30\n$4.99\n---'),[]);
});

test('the review list is built without HTML, so recognized text cannot inject markup',async()=>{
 const app=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const block=app.slice(app.indexOf('function renderImportDrafts'),app.indexOf('function resetImport'));
 assert.ok(block.includes('.value=d.title')&&!/innerHTML|insertAdjacentHTML/.test(block));
});

test('screenshot reading uses only self-hosted files under a worker-only WebAssembly policy',async()=>{
 const reader=await readFile(new URL('../public/screenshot-reader.js',import.meta.url),'utf8');
 for(const option of ['workerPath:asset(','corePath:asset(','langPath:asset(','workerBlobURL:false',"cacheMethod:'none'"])assert.ok(reader.includes(option),option);
 assert.ok(!/https?:\/\//.test(reader));
 assert.ok(!PAGE_CSP.includes('wasm-unsafe-eval')&&!PAGE_CSP.includes('unsafe-eval'));
 assert.match(PAGE_CSP,/script-src 'self';/);assert.match(PAGE_CSP,/connect-src 'self';/);
 assert.match(OCR_WORKER_CSP,/default-src 'none'/);assert.match(OCR_WORKER_CSP,/connect-src 'self'/);
 for(const source of Object.values(ocrAssets))await readFile(source);
 const headers=await readFile(new URL('../dist/_headers',import.meta.url),'utf8').catch(()=>null);
 if(headers){
  const rules=Object.fromEntries(headers.split(/\n(?=\/)/).map(r=>[r.split('\n')[0],r]));
  assert.ok(!rules['/*'].includes('Content-Security-Policy'),'a policy on /* would also apply to the worker');
  for(const page of (await readdir(new URL('../dist/',import.meta.url))).filter(f=>f.endsWith('.html')))assert.ok(rules['/'+page]?.includes(PAGE_CSP),page+' needs the page policy');
  assert.ok(rules['/'].includes(PAGE_CSP));assert.ok(rules['/ocr/worker.min.js'].includes(OCR_WORKER_CSP));
 }
 const toml=await readFile(new URL('../netlify.toml',import.meta.url),'utf8');assert.ok(!/^\s*Content-Security-Policy\s*=/m.test(toml));
});
