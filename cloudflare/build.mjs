import {copyFile,mkdir} from 'node:fs/promises';
await mkdir('cloudflare/public/static',{recursive:true});
for (const file of ['pdf.mjs','pdf.worker.mjs']) await copyFile(`node_modules/pdfjs-dist/build/${file}`,`cloudflare/public/static/${file}`);

// Bundle OCR assets from pinned dependencies, not a runtime CDN.
const ocr='cloudflare/public/static/ocr';
await mkdir(ocr+'/core',{recursive:true});await mkdir(ocr+'/lang',{recursive:true});
for(const file of ['tesseract.esm.min.js','worker.min.js','tesseract.min.js.LICENSE.txt','worker.min.js.LICENSE.txt'])await copyFile('node_modules/tesseract.js/dist/'+file,ocr+'/'+file);
for(const base of ['tesseract-core','tesseract-core-lstm','tesseract-core-simd','tesseract-core-simd-lstm','tesseract-core-relaxedsimd','tesseract-core-relaxedsimd-lstm']){
 for(const ext of ['.wasm.js','.wasm'])await copyFile('node_modules/tesseract.js-core/'+base+ext,ocr+'/core/'+base+ext);
}
for(const lang of ['eng','hin'])await copyFile('node_modules/@tesseract.js-data/'+lang+'/4.0.0_best_int/'+lang+'.traineddata.gz',ocr+'/lang/'+lang+'.traineddata.gz');
await copyFile('node_modules/tesseract.js/LICENSE.md',ocr+'/LICENSE.txt');
await copyFile('node_modules/tesseract.js-core/LICENSE',ocr+'/core/LICENSE.txt');
