import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createVoiceController} from './public/static/voice.mjs';
import {answerLanguage,explicitWeb,lexicalWords,overviewQuestion,representativePassages} from './public/static/language.mjs';
const source=readFileSync(new URL('./public/static/app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
function harness(voicePlatform,pages=['Nila Exampleton Software Developer']){
 const nodes=new Map(),requests=[];
 function el(){return{value:'',checked:false,disabled:false,files:[],textContent:'',children:[],append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},scrollIntoView(){},setAttribute(){}}}
 const get=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
 get('#mode').value='auto';get('#language').value='en';
 const pdfjs={GlobalWorkerOptions:{},getDocument:()=>({promise:Promise.resolve({
  numPages:pages.length,async getPage(i){return {async getTextContent(){return {items:[{str:pages[i-1]}]}},cleanup(){}}}
 }),async destroy(){}})};
 const ctx=vm.createContext({document:{querySelector:get,querySelectorAll:()=>[],createElement:el},pdfjs,
  createVoiceController:options=>createVoiceController({...options,platform:voicePlatform??{}}),answerLanguage,explicitWeb,lexicalWords,overviewQuestion,representativePassages,TextEncoder,TextDecoder,Uint8Array,Date,setTimeout,clearTimeout,fetch:async(url,opt)=>{
   if(url==='/api/status')return {ok:true,json:async()=>({model_configured:true})};
   requests.push(JSON.parse(opt.body));return {ok:true,json:async()=>({route:['Document header context'],mode:'AI answer',answer:'Nila Exampleton',citations:[]})}
  }});
 vm.runInContext(source,ctx);
 const choose=async(name,content='%PDF-1.4')=>{
   get('#file').files=[{name,size:content.length,async arrayBuffer(){return new TextEncoder().encode(content).buffer}}];
   return get('#file').onchange();
 };
 return{get,choose,requests,ask:async q=>vm.runInContext('ask('+JSON.stringify(q)+')',ctx)};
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
