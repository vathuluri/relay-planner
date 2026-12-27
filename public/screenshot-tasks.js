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
const CHROME='(?:reply(?: all)?|forward|share|edit|delete|more|cancel|save|done|ok|send|search|menu|home|back|inbox|today|yesterday|like|comment|repost|follow|post|posts|quote|bookmark)';
const NOISE=new RegExp('^(?:\\d{1,2}:\\d{2}(?:\\s?[ap]m)?|[\\d\\s.,:%$€£/-]+|'+CHROME+'(?:\\W+'+CHROME+')*\\W*)$','i');

const clean=s=>s.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]/g,' ').replace(/[|_~`^]{2,}/g,' ').replace(/\s+/g,' ').trim();

// Interface text from feeds, mail and chat apps: reactions, follow buttons, connection degrees, timestamps.
const CHROME_LINE=/\b(?:likes|liked|loves|celebrates|commented on|reposted|shared) this\b|^\+?\s*follow$|^(?:promoted|sponsored|suggested|see more|see translation|visit my website|view profile|message|connect|send|like|comment|repost|share)$|…\s*more$|\bfollowers?\b|^\d+(?:st|nd|rd|th)\+?$|[·•]\s*(?:1st|2nd|3rd\+?)\b|^(?:\d+[smhdwy]|now|edited)(?:\s*[·•]\s*\S*)?$|^(?:post your reply|show more|show this thread|translate post|show translation|read \d+ replies)$|\b[\d,.]+[kKmM]?\s+views$/i;
const HANDLE=/^@\w{1,30}$/;
// Link lines, often cut short by the app ("x.com/name/sta…"), aren't tasks.
const URL_LINE=/^(?:https?:\/\/)?(?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/\S*)?\s*(?:…|\.\.\.)?$/i;
const DATE_PREFIX=/^(?:\p{L}{3,9}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4}|\d{4}-\d{2}-\d{2})\s*[:\-–—]\s*/u;
const AUTHOR=/^(.{2,60}?)\s+(?:\S{1,3}\s+)?[·•\-]\s*(?:1st|2nd|3rd\+?)\b/;
const LEAD_IN=/^(?:please\s+|pls\s+|todo:?\s*|to-do:?\s*|reminder:?\s*|action(?: item)?:?\s*|next(?: step)?:?\s*|(?:i|we|you)\s+(?:really\s+)?(?:need|have|got)\s+to\s+|need\s+to\s+|(?:don'?t|do not)\s+forget\s+to\s+|remember\s+to\s+|let'?s\s+|(?:can|could|would|will)\s+you(?:\s+please)?\s+)/i;
const VERBS=new Set('add ask approve assign book bring buy call cancel change check clean close collect complete confirm contact create decide delete deliver deploy design discuss do download draft drop email file fill finalize find finish fix follow get give go handle hire invite join look make mail meet merge message move notify open order organize pack pay pick plan post prepare present print publish read reach record refactor register release remind remove renew rent reply request research reschedule reserve respond return review revise run schedule send set setup share ship sign sort start submit sync talk test text tell try update upgrade upload verify visit watch write'.split(' '));
const CUE=/\b(?:(?:i|we|you)\s+(?:need|needs|have|has)\s+to|remember\s+to|(?:don'?t|do not)\s+forget|to-?do\b|action item|follow up)\b/i;

const SALUTATION=/^(?:hi|hello|hey|dear|thanks|thank you|many thanks|cheers|best|best regards|kind regards|regards|sincerely|warmly|sent from my \w+)\b[^.!?]{0,30}[,!.]?$/i;
const letters=s=>s.match(/\p{L}/gu)?.length??0;
const strip=raw=>{let body=raw,done=false,marked=false;for(let i=0;i<3;i++){const before=body;if(DONE_BOX.test(body))done=true;body=body.replace(DONE_BOX,'').replace(OPEN_BOX,'').replace(BULLET,'');if(body===before)break;marked=true;}return {text:clean(body),done,marked};};
const capFirst=s=>s.charAt(0).toUpperCase()+s.slice(1);
const fitTitle=t=>t.length>MAX_TITLE?t.slice(0,MAX_TITLE-1).replace(/\s+\S*$/,'')+'…':t;
const joinLines=lines=>lines.map(l=>l.text).join('\n').replace(/(\p{L})-\n(\p{Ll})/gu,'$1$2').replace(/\n/g,' ').replace(/\s+/g,' ').trim();

/** Groups Tesseract TSV output into paragraphs of lines, each with its left edge, right edge and confidence. */
export function paragraphsFromTsv(tsv){
 const paragraphs=new Map();
 for(const row of String(tsv??'').split('\n').slice(1)){
  const c=row.split('\t');if(c.length<12||c[0]!=='5')continue;
  const text=c.slice(11).join('\t').trim(),conf=Number(c[10]);if(!text||!(conf>=0))continue;
  const pk=c[2]+'.'+c[3],lk=c[4],left=+c[6],right=+c[6]+ +c[8];
  if(!paragraphs.has(pk))paragraphs.set(pk,new Map());
  const lines=paragraphs.get(pk);if(!lines.has(lk))lines.set(lk,{words:[],left,right,conf:0,height:0,top:+c[7],bottom:+c[7]+ +c[9]});
  const line=lines.get(lk);line.words.push(text);line.left=Math.min(line.left,left);line.right=Math.max(line.right,right);line.conf+=conf;line.height=Math.max(line.height,+c[9]);line.top=Math.min(line.top,+c[7]);line.bottom=Math.max(line.bottom,+c[7]+ +c[9]);
 }
 // Recognition can merge a whole page into one paragraph; a blank gap between lines starts a new one.
 const out=[];
 for(const group of paragraphs.values()){
  const lines=[...group.values()].map(l=>({text:l.words.join(' '),left:l.left,right:l.right,conf:l.conf/l.words.length,height:l.height,top:l.top,bottom:l.bottom}));
  const heights=lines.map(l=>l.bottom-l.top).sort((a,b)=>a-b),typical=heights[Math.floor(heights.length/2)]||0;
  let current=[];
  for(const line of lines){const prev=current[current.length-1];if(prev&&typical&&line.top-prev.bottom>typical*0.9){out.push({lines:current});current=[];}current.push(line);}
  if(current.length)out.push({lines:current});
 }
 return out.map(p=>({lines:p.lines.map(({top,bottom,...l})=>l)}));
}

const asParagraphs=input=>{
 if(typeof input==='string')return input.slice(0,MAX_TEXT).split(/\n\s*\n/).map(p=>({lines:p.split(/\r?\n/).filter(l=>l.trim()).map(text=>({text}))})).filter(p=>p.lines.length);
 if(Array.isArray(input?.paragraphs))return input.paragraphs;
 return [];
};

/** A paragraph is prose when its lines are wrapped sentences rather than separate items. */
function isProse(lines){
 if(lines.length<2)return false;
 const body=lines.slice(0,-1);
 const widths=lines.map(l=>l.right-l.left).filter(Number.isFinite);
 if(widths.length===lines.length){
  // Wrapped text fills the column on every line but the last; list items are ragged.
  const max=Math.max(...widths);
  if(body.filter((l,i)=>widths[i]>=max*0.8).length/body.length>=0.6&&body.length>=1&&lines.some(l=>l.text.length>30))return true;
 }
 let wraps=0;for(let i=1;i<lines.length;i++){const prev=lines[i-1].text,next=lines[i].text;if(/^[a-z(“"']/.test(next)||!/[.!?:;)]$/.test(prev)&&/\b(?:the|a|an|and|or|of|to|in|on|for|with|by|that|is|are|was|be|as|at|from|but|not|nor)$/i.test(prev))wraps++;}
 return wraps/(lines.length-1)>=0.3;
}

/** Turns one sentence into a task title, or returns '' when it doesn't ask for anything to be done. */
function actionTitle(sentence){
 const s=sentence.trim().replace(/[.!]+$/,'');if(!s||s.length>160)return '';
 const lead=s.match(LEAD_IN);const rest=(lead?s.slice(lead[0].length):s).replace(/^also\s+/i,'');
 const first=rest.split(/\s+/)[0]?.toLowerCase().replace(/[^a-z]/g,'');
 if(lead||VERBS.has(first))return capFirst(rest.replace(/\?$/,''));
 return CUE.test(s)?capFirst(s.replace(/\?$/,'')):'';
}

/**
 * Reads tasks from recognized screenshot text (a string, or {paragraphs} from paragraphsFromTsv).
 * Returns {mode, drafts}: 'list' for checklists, 'prose' for action sentences found in running text,
 * 'save' when the text is a post or article with nothing to do (one draft to keep it, text in notes),
 * and 'empty' when no readable text was found. Drafts are {title, date, selected, notes}.
 */
export function readTasks(input,today=new Date()){
 const base=new Date(today.getFullYear(),today.getMonth(),today.getDate());
 const paragraphs=asParagraphs(input).map(p=>({lines:p.lines.filter(l=>!(l.conf<35)).map(l=>({...l,text:clean(String(l.text??''))})).filter(l=>l.text)})).filter(p=>p.lines.length);
 let author='',headerLeft=0;
 const kept=[];
 for(const p of paragraphs){
  // Timestamps like "1d ·" can open the first line of a post; recognition may read the dot as a dash.
  p.lines=p.lines.map(l=>({...l,text:l.text.replace(/^\d{1,2}[smhdwy]\s*[·•\-–]\s*/,'')})).filter(l=>l.text);
  // The author's headline can sit in its own paragraphs just below the name.
  while(headerLeft>0&&p.lines.length&&p.lines[0].text.length<=50&&!/[.!?]$/.test(p.lines[0].text)&&!/^[a-z]/.test(p.lines[1]?.text??'')){p.lines.shift();headerLeft--;}
  if(!p.lines.length)continue;
  headerLeft=0;
  // An X-style header is a display name above an @handle.
  const handle=p.lines.findIndex(l=>HANDLE.test(l.text));
  if(handle>=0){if(!author&&handle>0)author=p.lines[handle-1].text.replace(/[^\p{L}\p{N}\s.'-]+/gu,'').trim();p.lines.splice(Math.max(0,handle-1),handle>0?2:1);if(!p.lines.length)continue;}
  // A post's header (author, headline, time) is dropped; the author's name is kept for the title.
  const at=p.lines.findIndex(l=>AUTHOR.test(l.text));
  if(at>=0){if(!author)author=p.lines[at].text.match(AUTHOR)[1].replace(/\s+\S{1,3}$/,'').trim();let end=at+1;while(end<p.lines.length&&end<=at+3&&p.lines[end].text.length<=50&&!/[.!?]$/.test(p.lines[end].text)&&!/^[a-z]/.test(p.lines[end+1]?.text??''))end++;p.lines.splice(0,end);headerLeft=Math.max(0,at+3-end+1);}
  // Single words like "Like" or "Share" are interface labels on their own, but ordinary words inside running text.
  const prose=isProse(p.lines);
  const lines=p.lines.filter(l=>!CHROME_LINE.test(l.text)&&!URL_LINE.test(l.text)&&!SALUTATION.test(l.text)&&(prose||!NOISE.test(l.text)&&letters(l.text)>=3));
  if(lines.length)kept.push(lines);
 }
 const items=[],prose=[],order=[];
 for(const lines of kept){
  const stripped=lines.map(l=>({...l,...strip(l.text)}));
  const marked=stripped.filter(l=>l.marked).length;
  if(marked>=1||!isProse(lines)&&lines.length>=3){
   let current=null;
   for(const l of stripped){
    if(marked){
     // A numbered or bulleted item runs until the next marker; lines before the first marker are headings.
     // An unmarked line continues the item when the item's last line wrapped: it was long, ended on a
     // joining word or comma, or the next line starts in lower case or with a number.
     const wrapped=current&&!/[.!?:]$/.test(current.last)&&(current.last.length>=40||/(?:,|\b(?:the|a|an|and|or|of|to|in|on|for|with|by|from|at|as|than|over|across|into|that|is|are|was|were|be|by))$/i.test(current.last)||/^[a-z\d(]/.test(l.text));
     if(l.marked){current={text:l.text,last:l.text,done:l.done,marked:true};items.push(current);order.push(current);}
     else if(wrapped){current.text=(current.text+' '+l.text).replace(/(\p{L})- (\p{Ll})/gu,'$1$2');current.last=l.text;}
     else{const item={text:l.text,heading:!current};items.push(item);order.push(item);current=null;}
     continue;
    }
    // Without markers each line is an item, except a lower-case line continuing the one above.
    const prev=items[items.length-1];
    if(prev&&prev.group===lines&&/^[a-z(]/.test(l.text)&&!/[.!?:]$/.test(prev.text)){prev.text+=' '+l.text;continue;}
    const others=lines.filter(x=>x!==lines[0]&&x.height).map(x=>x.height);
    const item={text:l.text,group:lines,heading:l===stripped[0]&&others.length>=2&&l.height>Math.max(...others)*1.15};
    items.push(item);order.push(item);
   }
  }else{const text=joinLines(stripped);prose.push(text);order.push({prose:text});}
 }
 const seen=new Set(),drafts=[];
 const push=(text,selected)=>{
  const {due,rest}=extractDue(text,base);
  const title=fitTitle(rest.replace(/^[\s,;:.\-–—]+|[\s,;:\-–—]+$/g,''));
  if(letters(title)<3||NOISE.test(title))return;
  const id=title.toLowerCase();if(seen.has(id)||drafts.length>=MAX_DRAFTS)return;seen.add(id);
  drafts.push({title,date:due,selected,notes:''});
 };
 // A to-do list asks for things (verbs, requests) or names short errands. A list of facts or links,
 // like a thread of resources, is something to read, not a set of tasks.
 const entries=items.filter(i=>!i.heading);
 const doable=i=>actionTitle(i.text)||i.text.length<=40&&i.text.split(/\s+/).length<=6&&!/^\d/.test(i.text);
 const todo=entries.length>0&&entries.filter(doable).length/entries.length>=0.5;
 if(todo)for(const item of items)push(item.text,!item.heading&&!item.done);
 const listCount=drafts.length;
 // In running text, only sentences that ask for something become tasks.
 for(const text of prose)for(const sentence of text.split(/(?<=[.!?])\s+(?=[\p{Lu}\d“"'])/u)){const title=actionTitle(sentence);if(title)push(title,true);}
 if(drafts.length)return {mode:listCount?'list':'prose',drafts};
 const all=order.map(o=>o.prose??(o.heading?o.text:'• '+o.text)).join('\n\n');
 if(letters(all)<40)return {mode:'empty',drafts:[]};
 const opening=(prose[0]??entries[0]?.text??all).replace(DATE_PREFIX,'');
 let first=opening.split(/(?<=[.!?])\s+/)[0].replace(/[.!?]+$/,'');
 if(first.length>90)first=first.slice(0,89).replace(/\s+\S*$/,'').replace(/[,;:]$/,'')+'…';
 const lead=author?`Read ${author}'s post: `:'Read: ';
 return {mode:'save',drafts:[{title:fitTitle(lead+first),date:'',selected:true,notes:all.slice(0,4000)}]};
}

/** Draft tasks from recognized text (see readTasks). */
export function draftTasksFromText(text,today=new Date()){return typeof text==='string'?readTasks(text,today).drafts:[];}

// ---- Answers from Relay's on-device task writer (model/writer.js) ----
// The model's answer is untrusted text derived from an untrusted image. It must follow the exact
// format, stay within the limits, and use words that appear in the screenshot: a task the model made
// up, or a date that isn't in the text, is dropped. Dates are worked out here, never by the model.
const STOP=new Set('the a an and or of to in on for with by from at as is are be it this that my our your his her their its up out off me us you we i'.split(' '));
const plain=s=>String(s).toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}' ]+/gu,' ');
const content=s=>plain(s).split(/\s+/).filter(w=>w.length>=2&&!STOP.has(w));
const fuzzyHas=(words,w)=>words.has(w)||words.has(w.replace(/s$/,''))||words.has(w+'s')||[...words].some(x=>x.length>=5&&w.length>=5&&(x.startsWith(w.slice(0,5))&&Math.abs(x.length-w.length)<=2));

/** Checks a task writer answer against the source text; returns {mode, drafts} or null when it can't be used. */
export function readModelAnswer(answer,source,today=new Date(),rules=null){
 if(typeof answer!=='string'||typeof source!=='string'||answer.length>4000)return null;
 const base=new Date(today.getFullYear(),today.getMonth(),today.getDate());
 const lines=answer.replace(/\r/g,'').split('\n').map(l=>l.trim()).filter(Boolean);
 const kind=lines.shift()?.match(/^KIND:\s*(list|requests|save|none)$/)?.[1];
 if(!kind)return null;
 const words=new Set(content(source)),flat=' '+plain(source).replace(/\s+/g,' ')+' ';
 const grounded=title=>{const w=content(title.replace(/^Read\b.*?:\s*/,''));return w.length>0&&w.filter(x=>fuzzyHas(words,x)).length/w.length>=0.75;};
 if(kind==='none')return {mode:'empty',drafts:[]};
 if(kind==='save'){
  if(lines.length!==1||!lines[0].startsWith('TITLE:'))return null;
  const title=fitTitle(clean(lines[0].slice(6)));
  if(!/^Read\b/.test(title)||!grounded(title))return null;
  const notes=rules?.mode==='save'?rules.drafts[0]?.notes??'':source.slice(0,4000);
  return {mode:'save',drafts:[{title,date:'',selected:true,notes:String(notes).slice(0,4000)}]};
 }
 const drafts=[],seen=new Set();
 for(const line of lines){
  const m=line.match(/^TASK:\s*(.+?)\s*\|\s*(.+)$/);
  if(!m)return null;
  const title=fitTitle(clean(m[1]).replace(/[.!?]+$/,''));
  if(letters(title)<3||!grounded(title))continue;
  const phrase=m[2].trim();
  // A due phrase counts only if it's in the screenshot; its date comes from Relay's own date reading.
  const date=phrase!=='-'&&phrase.length<=40&&flat.includes(' '+plain(phrase).replace(/\s+/g,' ').trim()+' ')?extractDue(phrase,base).due:'';
  const id=title.toLowerCase();if(seen.has(id))continue;seen.add(id);
  drafts.push({title,date,selected:true,notes:''});
  if(drafts.length>=MAX_DRAFTS)break;
 }
 return drafts.length?{mode:kind==='list'?'list':'prose',drafts}:null;
}
