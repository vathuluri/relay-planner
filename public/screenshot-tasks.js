// Turns text recognized from a screenshot into draft tasks for the owner to review.
// Pure functions: no network, no storage. Nothing is created until the owner confirms.

export const MAX_DRAFTS=50;
export const MAX_TITLE=120;
const MAX_TEXT=20_000;

const WEEKDAYS=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
const SHORT_DAYS={sun:0,mon:1,tue:2,tues:2,wed:3,thu:4,thur:4,thurs:4,fri:5,sat:6};
const MONTHS={jan:0,feb:1,mar:2,apr:3,may:4,jun:5,jul:6,aug:7,sep:8,sept:8,oct:9,nov:10,dec:11};
const MONTH=Object.keys(MONTHS).sort((a,b)=>b.length-a.length).join('|')+'|january|february|march|april|june|july|august|september|october|november|december';
const DAY='(?:'+[...WEEKDAYS,...Object.keys(SHORT_DAYS)].sort((a,b)=>b.length-a.length).join('|')+')';

const key=d=>d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
const addDays=(d,n)=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+n);
const valid=(y,m,d)=>{const date=new Date(y,m,d);return date.getFullYear()===y&&date.getMonth()===m&&date.getDate()===d?date:null;};
// A date without a year means its next occurrence: anything more than a month back is taken as next year.
const upcoming=(today,m,d)=>{const date=valid(today.getFullYear(),m,d);if(!date)return null;return date<addDays(today,-31)?valid(today.getFullYear()+1,m,d):date;};
const monthIndex=name=>MONTHS[name.slice(0,name.toLowerCase().startsWith('sept')?4:3).toLowerCase()];

// Each pattern finds a date phrase, optionally led by "due", "by", "on" or "before", and returns the date.
const DATE_PATTERNS=[
 [/\b(\d{4})-(\d{2})-(\d{2})\b/,(m)=>valid(+m[1],+m[2]-1,+m[3])],
 [/\btoday\b|\btonight\b|\beod\b/i,(m,t)=>t],
 [/\btomorrow\b|\btmrw\b/i,(m,t)=>addDays(t,1)],
 [new RegExp('\\b(next\\s+)?'+DAY+'\\b\\.?','i'),(m,t,line)=>{
  // "Fri" is the coming Friday (today if it is Friday); "next Fri" is never today.
  const word=m[0].replace(/^next\s+/i,'').replace(/\.$/,'').toLowerCase();
  // Short forms count only when capitalized, so words like "sat" or "sun" aren't read as dates.
  if(!WEEKDAYS.includes(word)&&(!/^[A-Z]/.test(m[0].replace(/^next\s+/i,''))||!line.slice(0,m.index).trim()))return null;
  const target=WEEKDAYS.includes(word)?WEEKDAYS.indexOf(word):SHORT_DAYS[word];
  const ahead=(target-t.getDay()+7)%7;
  return addDays(t,m[1]&&ahead===0?7:ahead);
 }],
 [new RegExp('\\b('+MONTH+')\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b','i'),(m,t)=>m[3]?valid(+m[3],monthIndex(m[1]),+m[2]):upcoming(t,monthIndex(m[1]),+m[2])],
 [new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+('+MONTH+')\\.?(?:\\s+(\\d{4}))?\\b','i'),(m,t)=>m[3]?valid(+m[3],monthIndex(m[2]),+m[1]):upcoming(t,monthIndex(m[2]),+m[1])],
 [/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/,(m,t)=>{const year=m[3]?(m[3].length===2?2000+ +m[3]:+m[3]):null;return year?valid(year,+m[1]-1,+m[2]):upcoming(t,+m[1]-1,+m[2]);}],
];

/** Finds a due date in a line and returns it with the line minus the date phrase. */
export function extractDue(line,today){
 for(const [pattern,toDate] of DATE_PATTERNS){
  const m=line.match(pattern);if(!m)continue;
  const date=toDate(m,today,line);if(!date)continue;
  const start=m.index,end=start+m[0].length;
  const before=line.slice(0,start).replace(/[\s,;:(\[-]*\b(?:due|by|on|before|until|deadline)?\s*[:\-]?\s*$/i,'');
  const after=line.slice(end).replace(/^[\s,;:)\]]+/,'');
  return {due:key(date),rest:(before+(before&&after?' ':'')+after).trim()};
 }
 return {due:'',rest:line};
}

const BULLET=/^\s*(?:[•·▪◦‣○●■□▫\-–—*+>»]|\d{1,3}[.)]|[a-z][.)](?=\s)|\(\d{1,3}\))\s*/i;
const OPEN_BOX=/^\s*(?:\[\s?\]|☐|□|◯|○)\s*/;
const DONE_BOX=/^\s*(?:\[[xX✓✔]\]|☑|☒|✅|✓|✔)\s*/;
// Lines that are only interface chrome, timestamps or numbers carry no task.
const CHROME='(?:reply(?: all)?|forward|share|edit|delete|more|cancel|save|done|ok|send|search|menu|home|back|inbox|today|yesterday|like|comment|repost|follow)';
const NOISE=new RegExp('^(?:\\d{1,2}:\\d{2}(?:\\s?[ap]m)?|[\\d\\s.,:%$€£/-]+|'+CHROME+'(?:\\W+'+CHROME+')*\\W*)$','i');

const clean=s=>s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g,' ').replace(/[|_~`^]{2,}/g,' ').replace(/\s+/g,' ').trim();

/** Draft tasks from recognized text. Each draft is {title, date, selected}; checked-off items start unselected. */
export function draftTasksFromText(text,today=new Date()){
 if(typeof text!=='string')return [];
 const base=new Date(today.getFullYear(),today.getMonth(),today.getDate());
 const lines=text.slice(0,MAX_TEXT).split(/\r?\n/);
 const items=[];
 for(const raw of lines){
  if(!raw.trim()){items.push(null);continue;}
  // Strip any mix of bullets and checkboxes ("- [ ]", "1. ☐"), noting whether one was checked.
  let body=raw,done=false,marked=false;
  for(let i=0;i<3;i++){const before=body;if(DONE_BOX.test(body))done=true;body=body.replace(DONE_BOX,'').replace(OPEN_BOX,'').replace(BULLET,'');if(body===before)break;marked=true;}
  body=clean(body);
  if(!body)continue;
  const previous=items[items.length-1];
  // A line that starts in lower case and follows an unfinished line continues it (wrapped text).
  if(previous&&!marked&&/^[a-z(]/.test(body)&&!/[.!?:]$/.test(previous.text)&&previous.text.length+body.length<200){previous.text+=' '+body;continue;}
  items.push({text:body,done,marked});
 }
 // In a list, unmarked lines are usually headings or context, so they start unselected.
 const list=items.some(i=>i?.marked);
 const seen=new Set(),drafts=[];
 for(const item of items){
  if(!item)continue;
  const {due,rest}=extractDue(item.text,base);
  let title=rest.replace(/^[\s,;:.\-–—]+|[\s,;:\-–—]+$/g,'');
  if(title.length>MAX_TITLE)title=title.slice(0,MAX_TITLE-1).replace(/\s+\S*$/,'')+'…';
  if((title.match(/\p{L}/gu)?.length??0)<3||NOISE.test(title))continue;
  const id=title.toLowerCase();if(seen.has(id))continue;seen.add(id);
  drafts.push({title,date:due,selected:!item.done&&(!list||item.marked)});
  if(drafts.length>=MAX_DRAFTS)break;
 }
 return drafts;
}
