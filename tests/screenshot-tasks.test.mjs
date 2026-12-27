import {test} from 'node:test';import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {draftTasksFromText,extractDue,MAX_DRAFTS,MAX_TITLE} from '../public/screenshot-tasks.js';
import {ocrAssets,PAGE_CSP,OCR_WORKER_CSP} from '../scripts/ocr-assets.mjs';

const saturday=new Date(2026,11,26);

test('a synthetic checklist becomes draft tasks with due dates',()=>{
 const text=`Launch checklist\n10:42 AM\n• Send launch notes to the design team by Fri\n- [ ] Review pricing page copy tomorrow\n[x] Book the venue\n1. Draft onboarding email, due Jan 5\n2) Update the roadmap deck\n   and share with partners\n☐ Fix login bug 12/30\nReply   Forward\nShip v2 on 2027-02-01\n- Call vendor next Monday\n- Call vendor next Monday`;
 assert.deepEqual(draftTasksFromText(text,saturday),[
  {title:'Launch checklist',date:'',selected:false},
  {title:'Send launch notes to the design team',date:'2027-01-01',selected:true},
  {title:'Review pricing page copy',date:'2026-12-27',selected:true},
  {title:'Book the venue',date:'',selected:false},
  {title:'Draft onboarding email',date:'2027-01-05',selected:true},
  {title:'Update the roadmap deck and share with partners',date:'',selected:true},
  {title:'Fix login bug',date:'2026-12-30',selected:true},
  {title:'Ship v2',date:'2027-02-01',selected:false},
  {title:'Call vendor',date:'2026-12-28',selected:true},
 ]);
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
