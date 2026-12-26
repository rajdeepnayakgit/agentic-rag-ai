import * as pdfjs from './pdf.mjs';pdfjs.GlobalWorkerOptions.workerSrc='/static/pdf.worker.mjs';
const $=s=>document.querySelector(s);const status=$('#status'),doc=$('#doc'),detail=$('#detail'),messages=$('#messages');let busy=false,loading=false,documentState='sample',localDocs;async function request(url,options){const r=await fetch(url,options);const data=await r.json();if(!r.ok)throw Error(typeof data.detail==='string'?data.detail:'Request failed');return data}
function elem(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e}function msg(kind,text){const e=elem('div',text,`message ${kind}`);messages.append(e);return e}function setDemo(){if(busy||loading)return;documentState='sample';localDocs=undefined;doc.textContent='Cedar Lab sample.pdf';detail.textContent='2 passages · bundled fictional example';$('#aiConsent').checked=false;$('#file').value='';$('#uploadStatus').textContent='';messages.replaceChildren(elem('div','Sample restored. Ask a question.','message ai'));lockControls()}
function rankLocal(q,docs){if(docs.length<=24)return docs;const ws=new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]);const ranked=docs.map((d,i)=>({d,i,s:(d.text.toLowerCase().match(/[\p{L}\p{N}]+/gu)||[]).filter(w=>w.length>2&&ws.has(w)).length})).sort((a,b)=>b.s-a.s);const selected=new Set([0,...ranked.slice(0,15).map(x=>x.i)]);const remaining=docs.map((d,i)=>i).filter(i=>!selected.has(i));for(let n=0;n<8;n++)selected.add(remaining[Math.floor(n*(remaining.length-1)/7)]);return [...selected].map(i=>docs[i])}
const explicitWeb=q=>/\b(?:search|check|look up|find|browse)\b.{0,45}\b(?:the web|internet|online|wikipedia)\b|\b(?:on|from|using)\s+(?:the web|wikipedia|the internet)\b/i.test(q);
function lockControls(){for(const id of ['send','upload','reset','file','mode','aiConsent','consent'])$('#'+id).disabled=busy||loading;$('#send').disabled=busy||loading||documentState==='error';$('#aiConsent').disabled=busy||loading||documentState==='error';}
const bodyBytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
async function ask(question){if(busy||loading||!question.trim())return;if(documentState==='error'){msg('ai','The selected PDF is not loaded. Retry loading it or restore the sample.');return}const mode=$('#mode').value,webOnly=mode==='web'||(mode==='auto'&&explicitWeb(question));if(localDocs&&!webOnly&&!$('#aiConsent').checked){msg('ai','Please allow selected excerpts to be processed by Cloudflare AI first.');return}const body={question,source:mode,web_consent:$('#consent').checked,ai_consent:$('#aiConsent').checked};if(localDocs&&!webOnly){body.documents=[];for(const d of rankLocal(question,localDocs)){body.documents.push(d);if(bodyBytes(body)>34500)body.documents.pop()}}busy=true;lockControls();msg('user',question);const row=msg('ai','Searching evidence…');try{const data=await request('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});row.textContent='';row.append(elem('div',data.route.join(' → ')+' · '+data.mode,'route'),elem('p',data.answer));if(data.tool_calls?.length){row.append(elem('small','Plan: '+data.planner+' · '+data.tool_calls.map(t=>t.name+' ('+t.status+', '+t.results+' results)').join(' → '),'route'))}for(const c of data.citations||[]){const b=elem('div','','citation');b.append(elem('b',`${c.id.toUpperCase()} · ${c.name}${c.page?' · Page '+c.page:''}`),elem('small',c.text));if(c.url&&/^https:\/\/en\.wikipedia\.org\/wiki\//.test(c.url)){const a=elem('a','Open source ↗');a.href=c.url;a.target='_blank';a.rel='noopener noreferrer';b.append(a)}row.append(b)}}catch(e){row.textContent='Unable to answer: '+e.message}finally{busy=false;lockControls();row.scrollIntoView({behavior:'smooth',block:'nearest'})}}
$('#chat').onsubmit=e=>{e.preventDefault();if(busy||loading||documentState==='error')return;const q=$('#question').value;$('#question').value='';ask(q)};document.querySelectorAll('[data-question]').forEach(b=>b.onclick=()=>ask(b.dataset.question));$('#reset').onclick=setDemo;
function until(promise,deadline){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PDF processing timed out. Try a smaller or simpler PDF.')),Math.max(1,deadline-Date.now()))})]).finally(()=>clearTimeout(timer))}
async function loadSelectedPDF(){
 if(busy||loading)return;const f=$('#file').files[0];if(!f)return;const out=$('#uploadStatus');
 // Selecting a new file invalidates the previous conversation source immediately.
 // It never transfers excerpts: loading and AI consent remain separate.
 localDocs=undefined;documentState='loading';$('#aiConsent').checked=false;$('#consent').checked=false;
 doc.textContent=f.name;detail.textContent='Loading selected PDF locally…';
 messages.replaceChildren(elem('div','Loading the selected PDF. Asking is paused until it is ready.','message ai'));
 loading=true;lockControls();out.textContent='Extracting text locally…';let task;const deadline=Date.now()+20000;
 try{
 if(f.size>3*1024*1024)throw Error('PDF exceeds 3 MB.');
 const bytes=new Uint8Array(await until(f.arrayBuffer(),deadline));
 if(!new TextDecoder().decode(bytes.slice(0,1024)).includes('%PDF-'))throw Error('Choose a valid PDF file.');
 task=pdfjs.getDocument({data:bytes,isEvalSupported:false,disableFontFace:true,enableXfa:false,stopAtErrors:true,useWasm:false});
 const pdf=await until(task.promise,deadline);
 if(pdf.numPages>25)throw Error('Use a PDF of up to 25 pages.');
 let docs=[];
 for(let i=1;i<=pdf.numPages;i++){
  const page=await until(pdf.getPage(i),deadline);
  const c=await until(page.getTextContent(),deadline);
  const txt=c.items.map(x=>x.str||'').join(' ').replace(/\s+/g,' ').trim().slice(0,24000);
  for(let p=0;p<txt.length&&docs.length<60;p+=850)docs.push({name:f.name.slice(0,100),page:i,text:txt.slice(Math.max(0,p-100),p+950)});
  page.cleanup();if(docs.length>=60)break;
 }
 if(!docs.length)throw Error('No readable text. Scanned PDFs are not supported.');
 localDocs=docs;documentState='ready';$('#aiConsent').checked=false;doc.textContent=f.name;detail.textContent=`${docs.length} passages · extracted locally`;out.textContent='PDF loaded. Consent to AI processing before asking.';messages.replaceChildren(elem('div','New document ready. Ask a question.','message ai'));
 }catch(e){documentState='error';localDocs=undefined;detail.textContent='Not loaded · retry or restore sample';out.textContent=(e.message||'Could not read PDF.')+' Asking is disabled. Retry or restore the sample.';messages.replaceChildren(elem('div','The selected PDF could not be loaded. Retry or restore the sample to continue.','message ai'))}
 finally{if(task)try{await until(task.destroy(),Date.now()+2000)}catch{}loading=false;lockControls()}
}
$('#file').onchange=loadSelectedPDF;$('#upload').onclick=loadSelectedPDF;
request('/api/status').then(s=>{status.textContent=s.model_configured?'Cloudflare Workers AI':'AI not configured';if(documentState==='sample')detail.textContent='2 passages · bundled fictional example'}).catch(()=>status.textContent='Service unavailable');
