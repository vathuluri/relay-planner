// Self-hosted, pinned files for reading screenshots on the device (Tesseract.js, Apache-2.0).
// Nothing is loaded from a CDN: every path below is served from Relay's own origin under /ocr/.
import {createRequire} from 'node:module';
import {dirname,join} from 'node:path';
const require=createRequire(import.meta.url);
const tesseract=dirname(require.resolve('tesseract.js/package.json'));
const core=dirname(createRequire(join(tesseract,'package.json')).resolve('tesseract.js-core/package.json'));
const eng=dirname(require.resolve('@tesseract.js-data/eng/package.json'));

/** Served path under the site root → source file. */
export const ocrAssets={
 'ocr/tesseract.esm.min.js':join(tesseract,'dist/tesseract.esm.min.js'),
 'ocr/worker.min.js':join(tesseract,'dist/worker.min.js'),
 'ocr/core/tesseract-core-lstm.wasm.js':join(core,'tesseract-core-lstm.wasm.js'),
 'ocr/core/tesseract-core-simd-lstm.wasm.js':join(core,'tesseract-core-simd-lstm.wasm.js'),
 'ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js':join(core,'tesseract-core-relaxedsimd-lstm.wasm.js'),
 'ocr/lang/eng.traineddata.gz':join(eng,'4.0.0_best_int/eng.traineddata.gz'),
 'ocr/LICENSE-tesseract.js.md':join(tesseract,'LICENSE.md'),
 'ocr/LICENSE-tesseract.js-core':join(core,'LICENSE'),
};

/** Source maps aren't shipped, so their comments are removed to avoid requests for missing files. */
export const prepareOcrAsset=(path,bytes)=>path.endsWith('.js')?Buffer.from(bytes.toString('utf8').replace(/\n\/\/# sourceMappingURL=\S+\s*$/,'\n')):bytes;

// The app page keeps its strict policy. Only the recognition worker may compile WebAssembly, and a
// dedicated worker runs under the policy of its own script's response, so this doesn't widen the page's.
const base="default-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'";
export const PAGE_CSP=base.replace("default-src 'self';","default-src 'self'; script-src 'self'; worker-src 'self';");
export const OCR_WORKER_CSP="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'";
