import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createVoiceController} from './public/static/voice.mjs';

function harness({supportsInput=true,supportsOutput=true,allow=false,lang='en',auto=true,voices}={}){
 let draft='',state='',notice='',consented=allow,chosen=lang,read=auto,ready=true;
 const recognitions=[],spoken=[],counts={cancel:0};
 class Recognition{
  constructor(){recognitions.push(this);this.aborted=false}
  start(){this.started=true;this.onstart?.()}
  abort(){this.aborted=true}
  result(...phrases){this.onresult?.({results:phrases.map(transcript=>[{transcript}])})}
 }
 class Utterance{constructor(text){this.text=text}}
 const platform={isSecureContext:true,
  ...(supportsInput?{webkitSpeechRecognition:Recognition}:{}),
  ...(supportsOutput?{SpeechSynthesisUtterance:Utterance,speechSynthesis:{
   getVoices:()=>voices??[{lang:'en-IN',localService:true},{lang:'hi-IN',localService:true}],
   speak:u=>spoken.push(u),cancel:()=>counts.cancel++
  }}:{})};
 const v=createVoiceController({platform,language:()=>chosen,consent:()=>consented,autoSpeak:()=>read,
  canListen:()=>ready,getDraft:()=>draft,onTranscript:t=>draft=t,onState:s=>state=s,onNotice:t=>notice=t});
 return {v,recognitions,spoken,counts,get state(){return state},get draft(){return draft},get notice(){return notice},
  allow:b=>{consented=b;v.consentChanged()},lang:l=>{chosen=l;v.languageChanged()},ready:b=>ready=b,edit:t=>{draft=t;v.manualEdit()},read:b=>read=b}
}
test('mic requires affirmative voice consent and a deliberate start',()=>{
 const h=harness();assert.equal(h.recognitions.length,0);assert.equal(h.v.startListening(),false);assert.match(h.notice,/Allow browser/);
 h.allow(true);assert.equal(h.recognitions.length,0);assert.equal(h.v.startListening(),true);assert.equal(h.recognitions[0].lang,'en-IN');assert.equal(h.state,'listening');h.v.stopAll();
});
test('Hindi interim and final transcription stay editable, never auto-submit',()=>{
 const h=harness({allow:true,lang:'hi'});h.edit('प्रश्न:');h.v.startListening();
 const r=h.recognitions[0];assert.equal(r.lang,'hi-IN');assert.equal(r.interimResults,true);assert.equal(r.continuous,false);
 r.result('सीडर लैब');assert.equal(h.draft,'प्रश्न: सीडर लैब');
 r.result('सीडर लैब शनिवार को कब खुलती है?');r.onend();assert.match(h.draft,/शनिवार/);assert.equal(h.state,'idle');assert.match(h.notice,/Nothing was submitted/);
 h.edit('कब खुलती है?');assert.equal(h.draft,'कब खुलती है?');
});
test('manual edits stop mic and late events cannot overwrite the edit',()=>{
 const h=harness({allow:true});h.v.startListening();const r=h.recognitions[0];r.result('Interim');h.edit('Edited question');
 assert.equal(r.aborted,true);r.result('Stale');r.onend();assert.equal(h.draft,'Edited question');assert.equal(h.state,'idle');
});
test('permission denial falls back to text, no microphone restart',()=>{
 const h=harness({allow:true});h.v.startListening();h.recognitions[0].onerror({error:'not-allowed'});assert.match(h.notice,/permission denied/);assert.equal(h.state,'idle');assert.equal(h.recognitions.length,1);h.v.stopAll();
});
test('unsupported speech APIs leave text fallback',()=>{
 const h=harness({supportsInput:false,supportsOutput:false,allow:true});assert.equal(h.v.supported.input,false);assert.equal(h.v.supported.output,false);
 assert.equal(h.v.startListening(),false);assert.match(h.notice,/Type your question/);assert.equal(h.v.speak('Hello'),false);assert.match(h.notice,/Read the answer/);
});
test('voice output requires consent and chooses actual Hindi or English voice',()=>{
 const h=harness({lang:'hi'});assert.equal(h.v.speak('नमस्ते'),false);h.allow(true);
 assert.equal(h.v.speak('नमस्ते'),true);assert.equal(h.spoken[0].lang,'hi-IN');assert.equal(h.spoken[0].voice.lang,'hi-IN');
 h.spoken[0].onend();assert.equal(h.state,'idle');h.lang('en');assert.equal(h.v.speak('Hello'),true);assert.equal(h.spoken[1].lang,'en-IN');h.v.stopAll();
});
test('stop speaking cancels current speech and guards stale events',()=>{
 const h=harness({allow:true});h.v.speak('first');const first=h.spoken[0];assert.equal(h.state,'speaking');h.v.stopAll();assert.equal(h.counts.cancel,1);assert.equal(h.state,'idle');
 h.v.speak('second');first.onend();assert.equal(h.state,'speaking');h.v.stopAll();
});
test('microphone interrupts speech but does not start if busy',()=>{
 const h=harness({allow:true});h.v.speak('first');h.v.startListening();assert.equal(h.counts.cancel,1);assert.equal(h.state,'listening');h.v.beginProcessing();
 assert.equal(h.recognitions[0].aborted,true);assert.equal(h.state,'processing');assert.equal(h.v.startListening(),false);h.v.finishProcessing(undefined,'en');
});
test('revoking consent cancels pending auto speech and recognition',()=>{
 const h=harness({allow:true});h.v.startListening();h.v.beginProcessing();h.allow(false);h.v.finishProcessing('secret','en');assert.equal(h.spoken.length,0);assert.equal(h.state,'idle');
 h.allow(true);h.v.startListening();const r=h.recognitions[1];h.allow(false);assert.equal(r.aborted,true);r.result('late');assert.equal(h.draft,'');
});
test('voice stop while processing suppresses auto speech; later request can play',()=>{
 const h=harness({allow:true});h.v.beginProcessing();h.v.stopAll();h.v.finishProcessing('first','en');assert.equal(h.spoken.length,0);
 h.v.beginProcessing();h.v.finishProcessing('second','en');assert.equal(h.spoken.length,1);h.v.stopAll();
});
test('when no matching-language voice exists, no wrong-language playback',()=>{
 const h=harness({allow:true,lang:'hi',voices:[{lang:'en-US',localService:true}]});assert.equal(h.v.speak('नमस्ते'),false);assert.equal(h.spoken.length,0);assert.match(h.notice,/No matching Hindi/);
});
test('voice input is bounded at 500 characters',()=>{
 const h=harness({allow:true});h.v.startListening();h.recognitions[0].result('x'.repeat(520));assert.equal(h.draft.length,500);assert.equal(h.state,'idle');assert.equal(h.recognitions[0].aborted,true);
});
