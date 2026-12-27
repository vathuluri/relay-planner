// Packages Relay's on-device task writer into model/ (committed, then copied into dist/model/ by build.mjs).
//
//   node scripts/build-task-writer.mjs --deps DIR [--from EXPORT_DIR [--file model_q4mix.onnx]]
//
// --deps   a folder whose node_modules has the pinned browser packages, installed with scripts turned
//          off: npm install --ignore-scripts -E @huggingface/transformers@4.3.2
//          (They aren't dependencies of Relay, so the Netlify build never installs them.)
// --from   a folder with the exported model (training/export.py). Without it, the committed model
//          files are kept and only the worker is rebuilt.
//
// Every file is split into pieces under 10 MB with a SHA-256 for each piece and each whole file. The
// manifest is bundled into the worker, which refuses anything that doesn't match it.
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,rm,writeFile,copyFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';

const PINNED={'@huggingface/transformers':'4.3.2','onnxruntime-web':'1.31.0-dev.20260914-8d85527a0'};
const PART=8*1024*1024;
const MODEL_FILES=['config.json','generation_config.json','tokenizer.json','tokenizer_config.json'];
const args=Object.fromEntries(process.argv.slice(2).reduce((out,a,i,all)=>a.startsWith('--')?[...out,[a.slice(2),all[i+1]]]:out,[]));
if(!args.deps)throw Error('Pass --deps DIR (see the comment at the top of this file).');
const modules=resolve(args.deps,'node_modules');
for(const [name,version] of Object.entries(PINNED)){
 const found=JSON.parse(await readFile(join(modules,name,'package.json'),'utf8')).version;
 if(found!==version)throw Error(`${name} must be ${version}, found ${found}.`);
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const out='model/task-writer';
const manifestPath=join(out,'manifest.json');

if(args.from){
 // Transformers.js names: q4 → model_q4.onnx, q8 → model_quantized.onnx. --file picks another export file
 // (e.g. model_q4mix.onnx: 4-bit with an 8-bit output layer) and stores it under the dtype's name.
 const dtype=args.dtype??'q4';
 const onnx=`onnx/model_${dtype==='q8'?'quantized':dtype}.onnx`;
 const exported=join(args.from,'onnx',args.file??onnx.slice(5));
 await rm(out,{recursive:true,force:true});
 await mkdir(join(out,'onnx'),{recursive:true});await mkdir(join(out,'runtime'),{recursive:true});
 const sources={...Object.fromEntries(MODEL_FILES.map(f=>[f,join(args.from,f)])),[onnx]:exported,'ort-wasm-simd-threaded.wasm':join(modules,'onnxruntime-web/dist/ort-wasm-simd-threaded.wasm')};
 const files={};
 for(const [name,source] of Object.entries(sources)){
  const bytes=await readFile(source);
  const stored=name.endsWith('.wasm')?'runtime/'+name:name;
  const parts=[];
  for(let at=0,i=0;at<bytes.length||i===0;at+=PART,i++){
   const piece=bytes.subarray(at,at+PART);
   const path=`task-writer/${stored}.part-${String(i).padStart(3,'0')}`;
   await writeFile(join('model',path),piece);
   parts.push({path,size:piece.length,sha256:sha(piece)});
  }
  files[name]={size:bytes.length,sha256:sha(bytes),parts};
 }
 await writeFile(manifestPath,JSON.stringify({version:args.version??'1',dtype,files},null,1)+'\n');
 await copyFile(join(modules,'@huggingface/transformers/LICENSE'),'model/LICENSE-transformers.js');
}

const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
// Check the committed pieces before bundling, so a damaged file can't be shipped.
for(const [name,f] of Object.entries(manifest.files)){
 const pieces=[];
 for(const p of f.parts){const bytes=await readFile(join('model',p.path));if(bytes.length!==p.size||sha(bytes)!==p.sha256)throw Error('Mismatch in '+p.path);pieces.push(bytes);}
 if(sha(Buffer.concat(pieces))!==f.sha256)throw Error('Mismatch in '+name);
}
const listed=new Set(Object.values(manifest.files).flatMap(f=>f.parts.map(p=>p.path)));
for(const dir of ['task-writer','task-writer/onnx','task-writer/runtime'])for(const name of await readdir(join('model',dir)).catch(()=>[]))if(name.includes('.part-')&&!listed.has(`${dir}/${name}`))throw Error('Unlisted file model/'+dir+'/'+name);

await build({
 entryPoints:['public/task-writer-worker.js'],outfile:'model/writer.js',bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof',
 nodePaths:[modules],
 // Only the WebAssembly build of the runtime is used: it's smaller, and its loader is bundled in, so
 // the worker never imports code from a URL.
 alias:{'onnxruntime-web/webgpu':join(modules,'onnxruntime-web/dist/ort.wasm.bundle.min.mjs')},
 banner:{js:`// Relay task writer worker. Built by scripts/build-task-writer.mjs from @huggingface/transformers ${PINNED['@huggingface/transformers']} (Apache-2.0) and onnxruntime-web ${PINNED['onnxruntime-web']} (MIT).`},
 logLevel:'warning',
});
console.log('Packaged the task writer in model/:',Object.keys(manifest.files).length,'files,',(Object.values(manifest.files).reduce((s,f)=>s+f.size,0)/1e6).toFixed(1),'MB');
