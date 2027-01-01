import * as pdfjs from './pdf.mjs';
import {createVoiceController} from './voice.mjs';
import {chooseOCRPages,recognizeLocalPages,OCR_MAX_PAGES} from './local-ocr.mjs';
import {answerLanguage,explicitWeb,overviewQuestion,representativePassages} from './language.mjs';
import {rankLocal} from './retrieval.mjs';
import {boundedRequest} from './request.mjs';
import {recordMonitoring} from './monitoring.mjs';
pdfjs.GlobalWorkerOptions.workerSrc='/static/pdf.worker.mjs';
const $=s=>document.querySelector(s);
const status=$('#status'),doc=$('#doc'),detail=$('#detail'),messages=$('#messages');
let busy=false,loading=false,documentState='sample',localDocs,activeAsk;
const MAX_PAGE_CHARS=24000, CHUNK_STRIDE=850;
const selectedLanguage=()=>answerLanguage($('#language').value);
const question=$('#question'),mic=$('#mic'),stop=$('#stopVoice'),voiceStatus=$('#voiceStatus'),voiceNotice=$('#voiceNotice'),panel=$('#voicePanel');
const labels={idle:'Idle · तैयार',starting:'Requesting microphone…',listening:'Listening · सुन रहा है',processing:'Processing · खोज रहा है',speaking:'Speaking · बोल रहा है'};
let voiceState='idle',voiceSupport={input:false,output:false};
function voiceUI(state,supported){
 voiceState=state;voiceSupport=supported;
 panel.setAttribute('data-state',state);voiceStatus.textContent=labels[state]||labels.idle;
 const listening=state==='listening'||state==='starting';
 mic.setAttribute('aria-pressed',String(listening));
 $('#micLabel').textContent=listening?'Stop listening':state==='speaking'?'Interrupt & listen':'Start microphone';
 mic.disabled=!supported.input||(!$('#voiceConsent').checked)||busy||loading||documentState==='error';
 stop.disabled=state==='idle';
 $('#autoSpeak').disabled=!supported.output||!$('#voiceConsent').checked;
 if(!supported.input&&!supported.output)voiceNotice.textContent='Speech is unavailable in this browser. Type your question and read the response.';
}
const voice=createVoiceController({
 language:selectedLanguage,consent:()=>$('#voiceConsent').checked,autoSpeak:()=>$('#autoSpeak').checked,
 canListen:()=>!busy&&!loading&&documentState!=='error',getDraft:()=>question.value,
 onTranscript:text=>{question.value=text},onState:voiceUI,onNotice:text=>{voiceNotice.textContent=text}
});
$('#voiceConsent').checked=false;
$('#voiceConsent').onchange=()=>{voice.consentChanged();if($('#voiceConsent').checked)voiceNotice.textContent='Voice enabled. Select the microphone to start; the browser may ask for permission.'};
$('#language').onchange=()=>{voice.languageChanged();question.lang=selectedLanguage();voiceNotice.textContent=selectedLanguage()==='hi'?'हिन्दी चुनी गई। प्रश्न बोलें या लिखें, फिर Ask दबाएँ।':'English selected. Speak or type, then select Ask.'};
mic.onclick=()=>{voice.startListening()};
stop.onclick=()=>{voice.stopAll();voiceNotice.textContent='Voice stopped. The transcript and answers remain available as text.'};
question.oninput=()=>voice.manualEdit();
// Stop capture/playback when the page is left or hidden, never restart automatically.
globalThis.addEventListener?.('pagehide',()=>{voice.stopAll();activeAsk?.controller.abort()});
document.addEventListener?.('visibilitychange',()=>{if(document.hidden)voice.stopAll()});
// Leaving the knowledge view hides the mic/stop controls; stop voice immediately.
$('#evaluationTab')?.addEventListener?.('click',()=>voice.stopAll());

function request(url,options={},timeoutMs=45000){return boundedRequest(url,options,{timeoutMs})}
function elem(tag,text,cls){const e=document.createElement(tag);e.textContent=text;if(cls)e.className=cls;return e}
function msg(kind,text){const e=elem('div',text,`message ${kind}`);messages.append(e);return e}
function setDemo(){if(busy||loading)return;voice.stopAll();documentState='sample';localDocs=undefined;doc.textContent='Cedar Lab sample.pdf';detail.textContent='2 passages · bundled fictional example';$('#aiConsent').checked=false;$('#consent').checked=false;$('#file').value='';$('#uploadStatus').textContent='';messages.replaceChildren(elem('div','Sample restored. Ask a question.','message ai'));lockControls()}
function lockControls(){for(const id of ['send','upload','reset','file','ocrMode','ocrLanguage','mode','aiConsent','consent','language'])$('#'+id).disabled=busy||loading;$('#send').disabled=busy||loading||documentState==='error';$('#aiConsent').disabled=busy||loading||documentState==='error';$('#cancelAsk').hidden=!busy;$('#cancelAsk').disabled=!busy;voiceUI(voiceState,voiceSupport)}
const bodyBytes=x=>new TextEncoder().encode(JSON.stringify(x)).length;
function renderCitation(c,verified){
 const b=elem('div','','citation');b.append(elem('b',`${c.id.toUpperCase()} · ${c.name}${c.page?' · Page '+c.page:''}`));
 if(c.ocr===true)b.append(elem('small','OCR-derived text · recognition may contain errors'));
 if(verified){
  const quote=String(c.text||''),context=typeof c.context==='string'?c.context:quote;
  const at=Number.isInteger(c.highlight_start)&&context.slice(c.highlight_start,c.highlight_start+quote.length)===quote?c.highlight_start:context.indexOf(quote);
  const excerpt=elem('div','','quote');
  if(at>=0){excerpt.append(elem('span',context.slice(0,at)),elem('mark',quote),elem('span',context.slice(at+quote.length)))}else excerpt.append(elem('mark',quote));
  b.append(elem('small','Matched evidence / सत्यापित उद्धरण'),excerpt);
 }else b.append(elem('small','Retrieved passage (answer not verified)'),elem('div',c.text,'quote'));
 if(c.url&&/^https:\/\/en\.wikipedia\.org\/wiki\//.test(c.url)){const a=elem('a','Open source ↗');a.href=c.url;a.target='_blank';a.rel='noopener noreferrer';b.append(a)}
 return b;
}
async function ask(q,clearDraft=false){
 if(busy||loading||!q.trim())return;
 const language=selectedLanguage();
 if(documentState==='error'){msg('ai','The selected PDF is not loaded. Retry loading it or restore the sample.');return}
 const mode=$('#mode').value,webOnly=mode==='web'||(mode==='auto'&&explicitWeb(q));
 if(!$('#aiConsent').checked){msg('ai',language==='hi'?'पहले अपने प्रश्न और, यदि लागू हो, चुने हुए दस्तावेज़ अंश Cloudflare AI को भेजने की अनुमति दें।':'Please allow Cloudflare AI to process your question and any selected document excerpts first.');return}
 const body={question:q,language,source:mode,web_consent:$('#consent').checked,ai_consent:$('#aiConsent').checked};
 if(localDocs&&!webOnly){
  body.documents=[];
  if(localDocs.length<=24&&bodyBytes({...body,documents:localDocs})<=34500){
   // Keep the original page and chunk order when nothing needs trimming.
   body.documents=localDocs;
  }else if(overviewQuestion(q)){
   // Select evenly at the actual UTF-8 budget; never simply drop the final pages.
   for(let count=Math.min(24,localDocs.length);count>=1;count--){
    const candidates=representativePassages(localDocs,count);
    body.documents=candidates;
    if(bodyBytes(body)<=34500)break;
    body.documents=[];
   }
  }else for(const d of rankLocal(q,localDocs)){body.documents.push(d);if(bodyBytes(body)>34500)body.documents.pop()}
 }
 if(bodyBytes(body)>34500){msg('ai','Your question is too long. Please shorten it.');return}
 if(clearDraft)question.value='';
 const token={controller:new AbortController()};activeAsk=token;
 voice.beginProcessing();busy=true;lockControls();msg('user',q);
 const row=msg('ai',language==='hi'?'प्रमाण खोज रहा है…':'Searching evidence…');let spoken='';
 const started=globalThis.performance?.now?.()??Date.now();let monitorRecorded=false;
 const elapsed=()=>Math.max(0,(globalThis.performance?.now?.()??Date.now())-started);
 try{
  const data=await request('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:token.controller.signal});
  if(activeAsk!==token)return;if(token.controller.signal.aborted)throw Object.assign(Error('Request cancelled.'),{code:'cancelled'});
  recordMonitoring(data,{clientLatencyMs:elapsed(),status:'ok'});monitorRecorded=true;
  row.textContent='';row.append(elem('div',data.route.join(' → ')+' · '+data.mode,'route'));
  const answer=elem('p',data.answer);answer.lang=language;row.append(answer);spoken=data.answer;
  if(data.tool_calls?.length)row.append(elem('small','Plan: '+data.planner+' · '+data.tool_calls.map(t=>t.name+' ('+t.status+', '+t.results+' results)').join(' → '),'route'));
  for(const c of data.citations||[])row.append(renderCitation(c,data.verified===true));
  if(localDocs&&!webOnly&&body.documents?.length<localDocs.length)row.append(elem('small',language==='hi'?'चुने हुए '+body.documents.length+'/'+localDocs.length+' दस्तावेज़ अंशों में खोज की गई। तथ्य न मिले तो स्रोत की भाषा में प्रश्न पूछें या छोटा दस्तावेज़ खंड चुनें।':'Selected '+body.documents.length+' of '+localDocs.length+' extracted passages for this search. For missing facts, try the document’s language or a smaller PDF section.','coverage'))
  if(voice.supported.output){const play=elem('button','▶ Play answer','secondary play-answer');play.type='button';play.onclick=()=>voice.speak(data.answer,language);row.append(play)}
 }catch(e){if(activeAsk===token&&!monitorRecorded)recordMonitoring(null,{clientLatencyMs:elapsed(),status:e.code==='cancelled'?'cancelled':e.code==='timeout'?'timeout':'error'});if(activeAsk===token)row.textContent=e.code==='cancelled'?(language==='hi'?'अनुरोध रद्द किया गया। फिर से पूछ सकते हैं।':'Request cancelled. You can ask again.'):e.code==='timeout'?(language==='hi'?'समय सीमा में उत्तर नहीं मिला। फिर कोशिश करें।':'The service did not respond in time. Please retry.'):(language==='hi'?'उत्तर नहीं दे सका: ':'Unable to answer: ')+e.message}
 finally{if(activeAsk===token){activeAsk=undefined;busy=false;lockControls();voice.finishProcessing($('#knowledgeWorkspace')?.hidden?'':spoken,language);row.scrollIntoView({behavior:globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'nearest'})}}
}
$('#cancelAsk').onclick=()=>activeAsk?.controller.abort();
$('#chat').onsubmit=e=>{e.preventDefault();if(busy||loading||documentState==='error')return;const q=question.value;if(q.trim().length<3){voiceNotice.textContent='Please enter a question of at least three characters.';return}ask(q,true)};
document.querySelectorAll('[data-question]').forEach(b=>b.onclick=()=>{if(busy||loading)return;if(b.dataset.lang){$('#language').value=b.dataset.lang;voice.languageChanged()}ask(b.dataset.question)});
$('#reset').onclick=setDemo;
function until(promise,deadline){let timer;return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('PDF processing timed out. Try a smaller or simpler PDF.')),Math.max(1,deadline-Date.now()))})]).finally(()=>clearTimeout(timer))}
async function loadSelectedPDF(){
 if(busy||loading)return;const f=$('#file').files[0];if(!f)return;voice.stopAll();const out=$('#uploadStatus');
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
 const records=[];
 for(let i=1;i<=pdf.numPages;i++){
  const page=await until(pdf.getPage(i),deadline);
  const c=await until(page.getTextContent(),deadline);
  records.push({page:i,text:c.items.map(x=>x.str||'').join(' ').replace(/\s+/g,' ').trim(),ocr:false});
  page.cleanup();
 }
 const ocrMode=$('#ocrMode').value||'off',ocrLanguage=$('#ocrLanguage').value||'eng+hin';
 const allSparse=records.filter(r=>r.text.replace(/https?:\/\/\S+/gi,'').trim().length<120).map(r=>r.page);
 const candidates=chooseOCRPages(records,ocrMode);let ocrCount=0,ocrFailed=[],lowConfidence=[];
 if(candidates.length){
  out.textContent='Running image text recognition locally…';
  const recognized=await recognizeLocalPages(pdf,candidates,{language:ocrLanguage,onProgress:message=>{out.textContent=message}});
  ocrFailed=recognized.failed;
  for(const result of recognized.results){
   const r=records.find(x=>x.page===result.page);if(!r||!result.text)continue;
   // Keep native text, but place recognized text first for an image-heavy page.
   // Do not duplicate the original verification link if it was recognized too.
   const native=r.text,recognizedText=result.text;
   r.text=recognizedText+(native&&!recognizedText.includes(native)?' '+native:'');r.ocr=true;ocrCount++;
   if(result.confidence<65)lowConfidence.push(r.page);
  }
 }
 let docs=[],clippedPages=[],readablePages=0;
 for(const r of records){
  if(r.text.length>MAX_PAGE_CHARS)clippedPages.push(r.page);
  const txt=r.text.slice(0,MAX_PAGE_CHARS);if(txt)readablePages++;
  for(let offset=0;offset<txt.length;offset+=CHUNK_STRIDE)docs.push({name:f.name.slice(0,100),page:r.page,text:txt.slice(Math.max(0,offset-100),offset+950),...(r.ocr?{ocr:true}:{})});
 }
 if(!docs.length)throw Error('No readable text was recovered. Enable local OCR or try a clearer PDF.');
 localDocs=docs;documentState='ready';$('#aiConsent').checked=false;doc.textContent=f.name;
 detail.textContent=docs.length+' passages · extracted locally · '+readablePages+'/'+pdf.numPages+' readable pages'+(ocrCount?' · OCR: '+ocrCount+' page(s)':'');
 const warnings=[];
 if(clippedPages.length)warnings.push('Text limit reached on pages '+clippedPages.join(', ')+'; text beyond '+MAX_PAGE_CHARS+' characters per page is not searchable.');
 if(readablePages<pdf.numPages)warnings.push('Some pages have no readable text after extraction or OCR.');
 if(ocrMode==='off'&&allSparse.length)warnings.push('Sparse or image-based pages detected. Enable local OCR and retry to read image text.');
 if(ocrFailed.length)warnings.push('Local OCR could not read pages '+ocrFailed.join(', ')+'. Try a clearer PDF or OCR language.');
 if(lowConfidence.length)warnings.push('Low-confidence OCR on pages '+lowConfidence.join(', ')+'. Verify against the original image.');
 const requestedCount=ocrMode==='all'?pdf.numPages:ocrMode==='auto'?allSparse.length:0;
 if(requestedCount>OCR_MAX_PAGES)warnings.push('OCR limit: '+OCR_MAX_PAGES+' image pages per PDF; other image pages may be incomplete.');
 out.textContent='PDF loaded. Consent to AI processing before asking.'+(warnings.length?' Warning: '+warnings.join(' '):'');
 messages.replaceChildren(elem('div',warnings.length?'Document ready with limited coverage. See the upload warning before asking.':'New document ready. Ask a question.','message ai'));
 }catch(e){documentState='error';localDocs=undefined;detail.textContent='Not loaded · retry or restore sample';out.textContent=(e.message||'Could not read PDF.')+' Asking is disabled. Retry or restore the sample.';messages.replaceChildren(elem('div','The selected PDF could not be loaded. Retry or restore the sample to continue.','message ai'))}
 finally{if(task)try{await until(task.destroy(),Date.now()+2000)}catch{}loading=false;lockControls()}
}
$('#file').onchange=loadSelectedPDF;$('#upload').onclick=loadSelectedPDF;
request('/api/status',{},10000).then(s=>{status.textContent=s.model_configured?'Cloudflare Workers AI':'AI not configured';if(documentState==='sample')detail.textContent='2 passages · bundled fictional example'}).catch(()=>status.textContent='Service unavailable');
