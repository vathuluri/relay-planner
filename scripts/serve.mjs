import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {ocrAssets,prepareOcrAsset,PAGE_CSP,OCR_WORKER_CSP} from './ocr-assets.mjs';
const files=new Set(['index.html','styles.css','app.js','calendar.js','activity-time.js','hourly.js','task-list.js','todoist-import.js','screenshots.js','screenshot-tasks.js','screenshot-reader.js','task-writer.js']);
const types={html:'text/html; charset=utf-8',css:'text/css; charset=utf-8',js:'text/javascript; charset=utf-8',gz:'application/gzip',md:'text/plain; charset=utf-8'};
const port=Number(process.env.PORT||3210);
// The same security headers as the deployed site (scripts/build-netlify.mjs), so problems show up locally.
const server=http.createServer(async(req,res)=>{
  const file=new URL(req.url,'http://localhost').pathname.slice(1)||'index.html';
  const source=files.has(file)?`public/${file}`:Object.hasOwn(ocrAssets,file)?ocrAssets[file]:/^model\/(?:writer\.js|NOTICE|LICENSE-[\w.-]+|task-writer\/(?:onnx\/|runtime\/)?[\w.-]+\.part-\d{3})$/.test(file)?file:null;
  if(!source){res.writeHead(404);return res.end('Not found');}
  try{
    const type=types[file.split('.').pop()]??'text/plain; charset=utf-8';
    res.setHeader('Content-Type',type);res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Cache-Control',file.startsWith('ocr/')?'public, max-age=86400':'no-store');
    if(file==='index.html')res.setHeader('Content-Security-Policy',PAGE_CSP);
    if(file==='ocr/worker.min.js'||file==='model/writer.js')res.setHeader('Content-Security-Policy',OCR_WORKER_CSP);
    const bytes=await readFile(source);
    // Like the deployed build, drop the hosted font links, which the page policy blocks.
    if(file==='index.html')return res.end(bytes.toString('utf8').replace(/<link rel="preconnect"[^>]+>/g,'').replace(/<link href="https:\/\/fonts.googleapis.com[^>]+>/g,''));
    res.end(file.startsWith('ocr/')?prepareOcrAsset(file,bytes):bytes);
  }catch{res.writeHead(500);res.end('Unable to load page');}
});
server.listen(port,'127.0.0.1',()=>console.log(`Local: http://localhost:${port}`));
