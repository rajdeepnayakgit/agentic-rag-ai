import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {createVoiceController} from './public/static/voice.mjs';
import {answerLanguage,explicitWeb,lexicalWords} from './public/static/language.mjs';
const source=readFileSync(new URL('./public/static/app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
function harness(voicePlatform){
 const nodes=new Map(),requests=[];
 function el(){return{value:'',checked:false,disabled:false,files:[],textContent:'',children:[],append(...c){this.children.push(...c)},replaceChildren(...c){this.children=c},scrollIntoView(){},setAttribute(){}}}
 const get=id=>{if(!nodes.has(id))nodes.set(id,el());return nodes.get(id)};
 get('#mode').value='auto';get('#language').value='en';
 const pdfjs={GlobalWorkerOptions:{},getDocument:()=>({promise:Promise.resolve({
  numPages:1,async getPage(){return {async getTextContent(){return {items:[{str:'Nila Exampleton'},{str:'Software Developer'}]}},cleanup(){}}}
 }),async destroy(){}})};
 const ctx=vm.createContext({document:{querySelector:get,querySelectorAll:()=>[],createElement:el},pdfjs,
  createVoiceController:options=>createVoiceController({...options,platform:voicePlatform??{}}),answerLanguage,explicitWeb,lexicalWords,TextEncoder,TextDecoder,Uint8Array,Date,setTimeout,clearTimeout,fetch:async(url,opt)=>{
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
 h.get('#reset').onclick();assert.equal(h.get('#doc').textContent,'Cedar Lab sample.pdf');assert.equal(h.get('#send').disabled,false);await h.ask('opening hours');assert.equal(h.requests.length,1);assert.equal(h.requests[0].documents,undefined);
});
test('retry available; no old or selected PDF sent for a consented explicit web request',async()=>{
 const h=harness();await h.choose('fictional.pdf');await h.get('#upload').onclick();assert.equal(h.requests.length,0);
 h.get('#consent').checked=true;await h.ask('Search Wikipedia for Pride and Prejudice author');
 assert.equal(h.requests.length,1);assert.equal(h.requests[0].documents,undefined);assert.equal(h.requests[0].ai_consent,false);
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
