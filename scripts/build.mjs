import {mkdir,copyFile,readFile,writeFile,cp} from 'node:fs/promises';
import {dirname} from 'node:path';
import {ocrAssets,prepareOcrAsset} from './ocr-assets.mjs';
await mkdir('dist',{recursive:true});
for(const file of ['index.html','styles.css','app.js','calendar.js','activity-time.js','hourly.js','task-list.js','habits.js','habits-ui.js','todoist-import.js','screenshots.js','screenshot-tasks.js','screenshot-reader.js','task-writer.js'])await copyFile(`public/${file}`,`dist/${file}`);
for(const [path,source] of Object.entries(ocrAssets)){await mkdir(dirname('dist/'+path),{recursive:true});await writeFile('dist/'+path,prepareOcrAsset(path,await readFile(source)));}
// The on-device task writer (packaged and checked by scripts/build-task-writer.mjs).
await cp('model','dist/model',{recursive:true});
console.log('Built static prototype in dist/');
