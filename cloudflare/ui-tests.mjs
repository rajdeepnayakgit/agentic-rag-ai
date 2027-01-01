import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createVoiceController} from './public/static/voice.mjs';
import {chooseOCRPages,OCR_MAX_PAGES} from './public/static/local-ocr.mjs';
import {answerLanguage,explicitWeb,lexicalWords,overviewQuestion,representativePassages} from './public/static/language.mjs';
import {rankLocal} from './public/static/retrieval.mjs';
import {boundedRequest} from './public/static/request.mjs';
const source=readFileSync(new URL('./public/static/app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
function harness(voicePlatform,pages=['Nila Exampleton Software Developer'],ocr=async(_,nums)=>({results:[],failed:nums}),network={}){
 const nodes=new Map(),requests=[],monitoring=[];
 function el(){return{value:'',checked:false,disabled:false,files:[],textContent:'',children:[],events:{},addEventListener(name,fn){this.events[name]=fn},append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},scrollIntoView(){},setAttribute(){}}}
 const get=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
 get('#mode').value='auto';get('#language').value='en';
 const pdfjs={GlobalWorkerOptions:{},getDocument:()=>({promise:Promise.resolve({
  numPages:pages.length,async getPage(i){return {async getTextContent(){return {items:[{str:pages[i-1]}]}},cleanup(){}}}
 }),async destroy(){}})};
 const mockFetch=async(url,opt)=>{
   if(url==='/api/status')return {ok:true,json:async()=>({model_configured:true})};
   requests.push(JSON.parse(opt.body));if(network.fetch)return network.fetch(url,opt);
   return {ok:true,json:async()=>({route:['Document header context'],mode:'AI answer',answer:'Nila Exampleton',citations:[]})}
 };
 const ctx=vm.createContext({document:{querySelector:get,querySelectorAll:()=>[],createElement:el},pdfjs,
  createVoiceController:options=>createVoiceController({...options,platform:voicePlatform??{}}),answerLanguage,explicitWeb,lexicalWords,overviewQuestion,representativePassages,rankLocal,chooseOCRPages,OCR_MAX_PAGES,recognizeLocalPages:ocr,TextEncoder,TextDecoder,Uint8Array,Date,setTimeout,clearTimeout,AbortController,
  recordMonitoring:(data,context)=>monitoring.push({data,context}),
  boundedRequest:(url,opt,config)=>boundedRequest(url,opt,{...config,fetchImpl:mockFetch,...(url==='/api/ask'&&network.timeoutMs?{timeoutMs:network.timeoutMs}:{})})});
 vm.runInContext(source,ctx);
 const choose=async(name,content='%PDF-1.4')=>{
   get('#file').files=[{name,size:content.length,async arrayBuffer(){return new TextEncoder().encode(content).buffer}}];
   return get('#file').onchange();
 };
 return{get,choose,requests,monitoring,ask:async q=>vm.runInContext('ask('+JSON.stringify(q)+')',ctx)};
}
test('choosing PDF clears old consent, locks immediately, then automatically activates it without external request',async()=>{
 const h=harness();h.get('#aiConsent').checked=true;h.get('#consent').checked=true;
 const done=h.choose('fictional.pdf');assert.equal(h.get('#send').disabled,true);assert.equal(h.get('#aiConsent').checked,false);assert.equal(h.get('#consent').checked,false);
 await done;assert.equal(h.get('#doc').textContent,'fictional.pdf');assert.match(h.get('#detail').textContent,/extracted locally/);assert.equal(h.get('#send').disabled,false);assert.equal(h.requests.length,0);
 await h.ask('whats his name?');assert.equal(h.requests.length,0);
 h.get('#aiConsent').checked=true;await h.ask('whats his name?');assert.equal(h.requests.length,1);assert.equal(h.requests[0].documents[0].name,'fictional.pdf');assert.match(h.requests[0].documents[0].text,/Nila Exampleton/);
});
test('invalid selected file clears old source and blocks asks until explicit sample restore',async()=>{
 const h=harness();await h.choose('fictional.pdf');h.get('#aiConsent').checked=true;
 await h.choose('invalid.pdf','not a PDF');assert.equal(h.get('#doc').textContent,'invalid.pdf');assert.match(h.get('#detail').textContent,/Not loaded/);assert.equal(h.get('#send').disabled,true);await h.ask('whats his name?');assert.equal(h.requests.length,0);
 h.get('#reset').onclick();assert.equal(h.get('#doc').textContent,'Cedar Lab sample.pdf');assert.equal(h.get('#send').disabled,false);await h.ask('opening hours');assert.equal(h.requests.length,0);h.get('#aiConsent').checked=true;await h.ask('opening hours');assert.equal(h.requests.length,1);assert.equal(h.requests[0].documents,undefined);
});
test('retry available; no old or selected PDF sent for a consented explicit web request',async()=>{
 const h=harness();await h.choose('fictional.pdf');await h.get('#upload').onclick();assert.equal(h.requests.length,0);
 h.get('#consent').checked=true;await h.ask('Search Wikipedia for Pride and Prejudice author');assert.equal(h.requests.length,0);h.get('#aiConsent').checked=true;await h.ask('Search Wikipedia for Pride and Prejudice author');
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].documents,undefined);assert.equal(h.requests[0].ai_consent,true);
});

test('bilingual voice transcript does not post automatically, edited question observes PDF consent',async()=>{
 let recognition;
 class MockRecognition{constructor(){recognition=this}start(){this.onstart()}abort(){this.aborted=true}}
 const h=harness({SpeechRecognition:MockRecognition,isSecureContext:true});await h.choose('voice-fictional.pdf');
 h.get('#language').value='hi';h.get('#language').onchange();
 h.get('#voiceConsent').checked=true;h.get('#voiceConsent').onchange();
 h.get('#mic').onclick();assert.equal(recognition.lang,'hi-IN');
 recognition.onresult({results:[[{transcript:'उसका नाम क्या है?'}]]});recognition.onend();
 assert.equal(h.get('#question').value,'उसका नाम क्या है?');assert.equal(h.requests.length,0);
 h.get('#question').value='व्यक्ति का नाम क्या है?';h.get('#question').oninput();
 await h.ask(h.get('#question').value);assert.equal(h.requests.length,0);
 h.get('#aiConsent').checked=true;await h.ask(h.get('#question').value);
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].language,'hi');assert.equal(h.requests[0].documents[0].name,'voice-fictional.pdf');
});

test('dense 25-page PDFs include late-page evidence beyond the old global 60-chunk cutoff',async()=>{
 const pages=Array.from({length:25},(_,i)=>('Page '+(i+1)+' ordinary fictional notes. ').repeat(200)+(i===24?' The unique launch code is ORCHID-908.':''));
 const h=harness(undefined,pages);await h.choose('dense.pdf');
 assert.match(h.get('#detail').textContent,/25\/25 readable pages/);
 assert.ok(parseInt(h.get('#detail').textContent)>60);assert.equal(h.requests.length,0);
 h.get('#aiConsent').checked=true;await h.ask('What is the unique launch code on the last page?');
 const body=h.requests[0];assert.ok(body.documents.some(d=>d.page===25&&d.text.includes('ORCHID-908')));
 assert.ok(body.documents.length<=24);assert.ok(new TextEncoder().encode(JSON.stringify(body)).length<=34500);
});
test('partial, overlong and textless pages have explicit coverage warnings, later pages still searchable',async()=>{
 const h=harness(undefined,['A'.repeat(25000),'','The final location is Orion Park.']);await h.choose('partial.pdf');
 assert.match(h.get('#detail').textContent,/2\/3 readable pages/);
 assert.match(h.get('#uploadStatus').textContent,/Text limit reached on pages 1/);
 assert.match(h.get('#uploadStatus').textContent,/Some pages have no readable text/);
 h.get('#aiConsent').checked=true;await h.ask('What is the final location?');
 assert.ok(h.requests[0].documents.some(d=>d.page===3&&d.text.includes('Orion Park')));
});

test('broad PDF overview sends diverse page excerpts while preserving limits and consent',async()=>{
 const pages=Array.from({length:25},(_,i)=>('Page '+(i+1)+' synthetic notes. ').repeat(160));
 const h=harness(undefined,pages);await h.choose('overview.pdf');await h.ask('whats this is about?');assert.equal(h.requests.length,0);
 h.get('#aiConsent').checked=true;await h.ask('whats this is about?');
 const body=h.requests[0];assert.ok(body.documents.some(d=>d.page===1));assert.ok(body.documents.some(d=>d.page===25));
 assert.ok(new Set(body.documents.map(d=>d.page)).size>=20);assert.ok(body.documents.length<=24);assert.ok(new TextEncoder().encode(JSON.stringify(body)).length<=34500);
});

test('sample and web-only typed questions do not leave the browser without AI consent',async()=>{
 const h=harness();await h.ask('What is the opening time?');assert.equal(h.requests.length,0);
 h.get('#mode').value='web';h.get('#consent').checked=true;await h.ask('Search Wikipedia for a test');assert.equal(h.requests.length,0);
 h.get('#aiConsent').checked=true;await h.ask('Search Wikipedia for a test');assert.equal(h.requests.length,1);assert.equal(h.requests[0].ai_consent,true);assert.equal(h.requests[0].documents,undefined);
});
test('UTF-8 limited Hindi overview distributes remaining excerpts across all pages, including last page',async()=>{
 const pages=Array.from({length:25},(_,i)=>('यह परीक्षण दस्तावेज़ का पृष्ठ है। इसमें अध्ययन और जानकारी दी गई है। ').repeat(30)+'पृष्ठ '+(i+1)+' का अंत।');
 const h=harness(undefined,pages);await h.choose('dense-hindi.pdf');h.get('#language').value='hi';h.get('#aiConsent').checked=true;await h.ask('यह किस बारे में है?');
 const body=h.requests[0],pg=body.documents.map(d=>d.page);
 assert.ok(pg.includes(1));assert.ok(pg.includes(25));assert.ok(new Set(pg).size>=10);assert.ok(body.documents.length<=24);assert.ok(new TextEncoder().encode(JSON.stringify(body)).length<=34500);
 assert.ok(pg.some(p=>p>=10&&p<=16));assert.ok(pg.some(p=>p>=20));
});

test('image-heavy badge triggers local OCR, retains native verification text and waits for AI consent',async()=>{
 let calls=0;
 const h=harness(undefined,['Verify this badge at https://example.invalid/badge'],async(_,nums,opts)=>{
  calls++;assert.deepEqual(Array.from(nums),[1]);assert.equal(opts.language,'eng+hin');
  return {results:[{page:1,text:'EXAMPLE ACADEMY Certificate of Completion Applied Retrieval Engineering',confidence:94}],failed:[]};
 });
 h.get('#ocrMode').value='auto';h.get('#ocrLanguage').value='eng+hin';
 await h.choose('image-badge.pdf');assert.equal(calls,1);assert.match(h.get('#detail').textContent,/OCR: 1 page/);assert.equal(h.requests.length,0);
 await h.ask('what is this?');assert.equal(h.requests.length,0);
 h.get('#aiConsent').checked=true;await h.ask('what is this?');
 assert.equal(h.requests[0].documents[0].ocr,true);assert.equal(h.requests[0].documents[0].page,1);
 assert.match(h.requests[0].documents[0].text,/Applied Retrieval Engineering/);assert.match(h.requests[0].documents[0].text,/Verify this badge/);
});
test('image-only PDF is usable after OCR; failed OCR is flagged without inventing text',async()=>{
 const h=harness(undefined,[''],async()=>({results:[{page:1,text:'Fictional scanned course certificate',confidence:52}],failed:[]}));
 h.get('#ocrMode').value='auto';await h.choose('scan.pdf');assert.equal(h.get('#send').disabled,false);
 assert.match(h.get('#uploadStatus').textContent,/Low-confidence OCR/);
 const failed=harness(undefined,[''],async(_,nums)=>({results:[],failed:nums}));
 failed.get('#ocrMode').value='auto';await failed.choose('blank.pdf');assert.equal(failed.get('#send').disabled,true);assert.match(failed.get('#uploadStatus').textContent,/No readable text/);
});
test('OCR disabled for normal text PDFs unless explicitly selected; sparse page selection remains bounded',async()=>{
 const pages=Array.from({length:25},(_,i)=>({page:i+1,text:''}));
 assert.deepEqual(chooseOCRPages(pages,'auto'),[1,7,13,19,25]);
 assert.deepEqual(chooseOCRPages(pages,'off'),[]);
 assert.deepEqual(chooseOCRPages([{page:1,text:'normal readable document '.repeat(20)}],'auto'),[]);
 assert.deepEqual(chooseOCRPages([{page:1,text:'normal readable document '.repeat(20)}],'all'),[1]);
});

test('spatial illustration is non-interactive, hidden from assistive technology, and self-hosted',()=>{
 const html=readFileSync(new URL('./public/index.html',import.meta.url),'utf8');
 const css=readFileSync(new URL('./public/static/spatial.css',import.meta.url),'utf8');
 assert.match(html,/<link rel="stylesheet" href="\/static\/spatial\.css">/);
 assert.match(html,/<div class="rag-art" aria-hidden="true">/);
 const art=html.slice(html.indexOf('<div class="rag-art"'),html.indexOf('<section class="voice-panel"'));
 assert.doesNotMatch(art,/<(?:button|input|a|textarea|select|iframe)\b|\btabindex\s*=/i);
 assert.doesNotMatch(css,/@import\b|url\s*\(/i);
 assert.match(css,/\.rag-scene\{[^}]*transform-style:preserve-3d/);
 assert.match(css,/\.rag-art\{[^}]*pointer-events:none/);
});
test('spatial CSS supplies reduced-motion and narrow-screen layouts without hiding controls',()=>{
 const css=readFileSync(new URL('./public/static/spatial.css',import.meta.url),'utf8');
 assert.match(css,/@media\(prefers-reduced-motion:reduce\)\{\.rag-evidence\{animation:none\}/);
 assert.match(css,/@media\(max-width:560px\)\{\.intro\{grid-template-columns:1fr/);
 assert.doesNotMatch(css,/#(?:mic|send|file|aiConsent|consent|question|voiceConsent)\b[^{}]*\{[^}]*display\s*:\s*none/i);
});

test('dense cross-language English PDF retains actual Hindi-question evidence on an unsampled interior page and chunk',async()=>{
 const docs=Array.from({length:25},(_,p)=>Array.from({length:10},(_,i)=>({
  name:'dense-fictional.pdf',page:p+1,text:((p===10&&i===5)?'The closing time for the laboratory is 17:30. ':'')+'Ordinary synthetic reference notes for this fictional study. '.repeat(14)
 }))).flat();
 const q='प्रयोगशाला कब बंद होती है?',selected=rankLocal(q,docs);
 assert.ok(selected.some(d=>d.page===11&&d.text.includes('17:30')),'actual page 11 evidence must survive candidate preselection');
 assert.ok(selected.length<=24);assert.ok(selected.every(d=>docs.includes(d)));assert.ok(selected.some(d=>d.page===1));
 const pages=Array.from({length:25},(_,i)=>'Ordinary synthetic reference notes for this fictional study. '.repeat(90)+(i===10?' The closing time for the laboratory is 17:30. ':'')+' Synthetic background text. '.repeat(100));
 const h=harness(undefined,pages);h.get('#language').value='hi';await h.choose('dense-fictional.pdf');
 await h.ask(q);assert.equal(h.requests.length,0);h.get('#aiConsent').checked=true;await h.ask(q);
 const body=h.requests[0];assert.equal(body.language,'hi');assert.ok(body.documents.some(d=>d.page===11&&d.text.includes('17:30')));
 assert.ok(body.documents.length<=24);assert.ok(new TextEncoder().encode(JSON.stringify(body)).length<=34500);
});
test('dense Hindi PDF retains English-question evidence with source text and UTF-8 limits unchanged',async()=>{
 const filler='यह काल्पनिक अध्ययन की सामान्य जानकारी है। '.repeat(115);
 const pages=Array.from({length:25},(_,i)=>filler+(i===10?' प्रयोगशाला शाम 17:30 बजे बंद होती है। ':'')+filler);
 const h=harness(undefined,pages);await h.choose('hindi-fictional.pdf');h.get('#aiConsent').checked=true;
 await h.ask('When does the laboratory close?');const body=h.requests[0];
 assert.ok(body.documents.some(d=>d.page===11&&d.text.includes('17:30')&&d.text.includes('प्रयोगशाला')));
 assert.ok(body.documents.length<=24);assert.ok(new TextEncoder().encode(JSON.stringify(body)).length<=34500);
});
test('no lexical or bilingual match uses page diversity, preserving limits and exact source objects',()=>{
 const docs=Array.from({length:25},(_,i)=>Array.from({length:10},()=>({name:'fixture.pdf',page:i+1,text:'Synthetic background.'}))).flat();
 const selected=rankLocal('quuxxyz',docs);
 assert.equal(selected.length,24);assert.ok(new Set(selected.map(d=>d.page)).size>=23);
 assert.ok(selected.some(d=>d.page===1));assert.ok(selected.some(d=>d.page===25));
 assert.ok(selected.every(d=>docs.includes(d)));
});
test('boundedRequest rejects hanging fetch, aborts signal and sends only one request',async()=>{
 let signal,calls=0;
 await assert.rejects(boundedRequest('/api/ask',{}, {timeoutMs:20,fetchImpl:(_url,options)=>{calls++;signal=options.signal;return new Promise(()=>{})}}),e=>e.code==='timeout');
 assert.equal(calls,1);assert.equal(signal.aborted,true);
});
test('boundedRequest bounds stalled JSON parsing and respects pre-cancel without transfer',async()=>{
 let signal,calls=0;
 await assert.rejects(boundedRequest('/api/ask',{}, {timeoutMs:20,fetchImpl:(_url,options)=>{calls++;signal=options.signal;return Promise.resolve({ok:true,json:()=>new Promise(()=>{})})}}),e=>e.code==='timeout');
 assert.equal(signal.aborted,true);assert.equal(calls,1);
 const controller=new AbortController();controller.abort();
 await assert.rejects(boundedRequest('/api/ask',{signal:controller.signal},{fetchImpl:()=>{calls++;throw Error('must not fetch')}}),e=>e.code==='cancelled');assert.equal(calls,1);
});
test('Cancel request releases controls, aborts pending answer, and stale completion cannot overwrite retry',async()=>{
 let resolveOld,oldSignal,newCalls=0;
 const response=answer=>({ok:true,json:async()=>({route:['Document header context'],mode:'AI answer',answer,citations:[]})});
 const h=harness(undefined,undefined,undefined,{timeoutMs:200,fetch:(_url,opt)=>{
   if(++newCalls===1){oldSignal=opt.signal;return new Promise(r=>{resolveOld=r})}
   return Promise.resolve(response('NEW VERIFIED ANSWER'))
 }});
 h.get('#aiConsent').checked=true;const pending=h.ask('First question');
 assert.equal(h.get('#send').disabled,true);assert.equal(h.get('#cancelAsk').hidden,false);assert.equal(h.get('#cancelAsk').disabled,false);
 h.get('#cancelAsk').onclick();await pending;
 assert.equal(oldSignal.aborted,true);assert.equal(h.get('#send').disabled,false);assert.equal(h.get('#cancelAsk').hidden,true);
 assert.match(h.get('#messages').children.at(-1).textContent,/Request cancelled/);
 await h.ask('Second question');assert.equal(h.get('#send').disabled,false);
 resolveOld(response('STALE FIRST ANSWER'));await new Promise(r=>setTimeout(r,0));
 const tree=JSON.stringify(h.get('#messages'));assert.match(tree,/NEW VERIFIED ANSWER/);assert.doesNotMatch(tree,/STALE FIRST ANSWER/);assert.equal(h.requests.length,2);
});
test('slow network UI returns from busy state automatically after deadline without auto-retry',async()=>{
 let signal;
 const h=harness(undefined,undefined,undefined,{timeoutMs:20,fetch:(_url,opt)=>{signal=opt.signal;return new Promise(()=>{})}});
 h.get('#aiConsent').checked=true;await h.ask('Question awaiting stalled network');
 assert.equal(signal.aborted,true);assert.equal(h.get('#send').disabled,false);assert.equal(h.get('#file').disabled,false);assert.equal(h.get('#cancelAsk').hidden,true);
 assert.match(h.get('#messages').children.at(-1).textContent,/did not respond in time/);assert.equal(h.requests.length,1);
});

test('monitor records only submitted request outcomes, not consent-blocked questions',async()=>{
 const h=harness();
 await h.ask('private unsent words');assert.equal(h.requests.length,0);assert.equal(h.monitoring.length,0);
 h.get('#aiConsent').checked=true;await h.ask('ordinary question');
 assert.equal(h.requests.length,1);assert.equal(h.monitoring.length,1);
 assert.equal(h.monitoring[0].context.status,'ok');assert.ok(h.monitoring[0].context.clientLatencyMs>=0);
});
test('monitor records timeout and does not silently report an AI result',async()=>{
 const h=harness(undefined,['sample'],undefined,{fetch:()=>new Promise(()=>{}),timeoutMs:10});
 h.get('#aiConsent').checked=true;await h.ask('consented question');
 assert.equal(h.monitoring.length,1);assert.equal(h.monitoring[0].context.status,'timeout');assert.equal(h.monitoring[0].data,null);
});
test('entering evaluation view immediately stops active speech recognition',()=>{
 let recognition;
 class MockRecognition{constructor(){recognition=this}start(){this.onstart()}abort(){this.aborted=true}}
 const h=harness({SpeechRecognition:MockRecognition,isSecureContext:true});h.get('#voiceConsent').checked=true;h.get('#voiceConsent').onchange();
 h.get('#mic').onclick();assert.ok(recognition);h.get('#evaluationTab').events.click();assert.equal(recognition.aborted,true);
 assert.equal(h.requests.length,0);
});

test('UTF-8 budget ranks topical evidence even when the PDF has fewer than 24 passages',async()=>{
 const filler='काल्पनिक अध्ययन की सामान्य जानकारी '.repeat(25).slice(0,820);
 const pages=Array.from({length:20},(_,i)=>i===19?'प्रयोगशाला 17:30 बजे बंद होती है। '+filler.slice(0,760):filler);
 const h=harness(undefined,pages);
 await h.choose('small-hindi.pdf');
 h.get('#aiConsent').checked=true;
 await h.ask('When does the laboratory close?');
 const body=h.requests[0];
 assert.ok(body.documents.length<pages.length);
 assert.equal(body.documents[0].page,1);
 assert.ok(body.documents.some(d=>d.page===20&&d.text===pages[19].trim()));
 assert.ok(new TextEncoder().encode(JSON.stringify(body)).length<=34500);
});

test('a PDF that fits both limits keeps all passages in source order',async()=>{
 const h=harness(undefined,['Introductory notes','Contents','Laboratory closing time is 17:30.']);
 await h.choose('short.pdf');
 h.get('#aiConsent').checked=true;
 await h.ask('When does the laboratory close?');
 assert.deepEqual(h.requests[0].documents.map(d=>d.page),[1,2,3]);
});
