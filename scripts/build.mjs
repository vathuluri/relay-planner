import {mkdir,copyFile,readFile,writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {ocrAssets,prepareOcrAsset} from './ocr-assets.mjs';
await mkdir('dist',{recursive:true});
for(const file of ['index.html','styles.css','app.js','calendar.js','activity-time.js','hourly.js','task-list.js','todoist-import.js','screenshots.js','screenshot-tasks.js','screenshot-reader.js'])await copyFile(`public/${file}`,`dist/${file}`);
for(const [path,source] of Object.entries(ocrAssets)){await mkdir(dirname('dist/'+path),{recursive:true});await writeFile('dist/'+path,prepareOcrAsset(path,await readFile(source)));}
console.log('Built static prototype in dist/');
