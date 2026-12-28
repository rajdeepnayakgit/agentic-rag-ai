// Browser-only OCR. Runtime assets are copied from pinned npm packages into
// same-origin static files; no image or OCR request goes to a third-party API.
export const OCR_MAX_PAGES=5;
export function chooseOCRPages(records,mode='auto',limit=OCR_MAX_PAGES){
 if(mode==='off')return [];
 const candidates=records.filter(r=>mode==='all'||r.text.replace(/https?:\/\/\S+/gi,'').trim().length<120).map(r=>r.page);
 if(candidates.length<=limit)return candidates;
 if(limit<=1)return limit===1?candidates.slice(0,1):[];
 return Array.from({length:limit},(_,i)=>candidates[Math.round(i*(candidates.length-1)/(limit-1))]);
}
function deadline(promise,at){
 let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Local OCR timed out. Try fewer or clearer pages.')),Math.max(1,at-Date.now()))})]).finally(()=>clearTimeout(timer));
}
export async function recognizeLocalPages(pdf,pages,{language='eng+hin',onProgress=()=>{},maxMs=90000}={}){
 if(!pages.length)return {results:[],failed:[]};
 const at=Date.now()+maxMs,results=[],failed=[];
 let worker,pending,abandoned=false;
 try{
  onProgress('Loading local OCR engine and language data…');
  const {default:Tesseract}=await deadline(import('./ocr/tesseract.esm.min.js'),at);
  const root=new URL('./ocr/',import.meta.url);
  pending=Tesseract.createWorker(language==='eng'?['eng']:language==='hin'?['hin']:['eng','hin'],1,{
   workerPath:new URL('worker.min.js',root).href,corePath:new URL('core/',root).href,
   langPath:new URL('lang',root).href,workerBlobURL:false,cacheMethod:'none',gzip:true,
   logger:m=>{if(m.status==='recognizing text')onProgress('Recognizing image text locally… '+Math.round(m.progress*100)+'%')},
   errorHandler:()=>{}
  });
  pending.then(w=>{if(abandoned)w.terminate().catch(()=>{})}).catch(()=>{});
  worker=await deadline(pending,at);
  for(const number of pages){
   let canvas,page,render;
   try{
    onProgress('Reading image text on page '+number+' locally…');
    page=await deadline(pdf.getPage(number),at);
    const size=page.getViewport({scale:1});
    const scale=Math.min(2.5,2000/Math.max(size.width,size.height),Math.sqrt(3000000/(size.width*size.height)));
    if(!Number.isFinite(scale)||scale<=0)throw Error('Invalid OCR page dimensions.');
    const viewport=page.getViewport({scale});
    canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
    render=page.render({canvas,viewport,background:'rgb(255,255,255)',annotationMode:0});
    await deadline(render.promise,at);
    const result=await deadline(worker.recognize(canvas),at);
    const text=String(result?.data?.text||'').replace(/\s+/g,' ').trim();
    if(text)results.push({page:number,text,confidence:Number(result.data.confidence)||0});
    else failed.push(number);
   }catch{failed.push(number);if(Date.now()>=at)break}
   finally{try{render?.cancel()}catch{}try{page?.cleanup()}catch{}if(canvas){canvas.width=0;canvas.height=0}}
  }
 }catch{abandoned=true}
 finally{abandoned=true;if(worker)try{await deadline(worker.terminate(),Date.now()+2000)}catch{}}
 for(const n of pages)if(!results.some(x=>x.page===n)&&!failed.includes(n))failed.push(n);
 return {results,failed};
}
