import {copyFile,mkdir} from 'node:fs/promises';
await mkdir('cloudflare/public/static',{recursive:true});
for (const file of ['pdf.mjs','pdf.worker.mjs']) await copyFile(`node_modules/pdfjs-dist/build/${file}`,`cloudflare/public/static/${file}`);
