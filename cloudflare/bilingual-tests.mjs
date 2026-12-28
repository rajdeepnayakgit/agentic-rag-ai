import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker,{lexical,normalizeDocs,verify} from './worker.mjs';
import {explicitWeb,lexicalWords,hasHindi} from './public/static/language.mjs';

const docs=[
 {name:'Fictional Maple Observatory.pdf',page:1,text:'The fictional Maple Observatory opens at 18:15 on Mondays. It closes at 22:00.'},
 {name:'Fictional Maple Observatory.pdf',page:2,text:'Visitors must reserve a ticket in advance. The reception desk accepts reservations by email.'},
 {name:'काल्पनिक पुस्तकालय.pdf',page:3,text:'पुस्तकालय मंगलवार को सुबह दस बजे खुलता है। प्रवेश के लिए पहचान पत्र आवश्यक है।'}
];
const request=(body,AI,headers={})=>worker.fetch(new Request('https://voice.example/api/ask',{
 method:'POST',headers:{origin:'https://voice.example','content-type':'application/json',...headers},body:JSON.stringify({ai_consent:true,...body})
}),{RATE_LIMITER:{limit:async()=>({success:true})},AI});
const cases=[
 ['When does Maple Observatory open on Mondays?','en',1,'18:15 on Mondays','It opens at 18:15.'],
 ['What time does the observatory close?','en',1,'It closes at 22:00.','It closes at 22:00.'],
 ['Do visitors need to reserve a ticket?','en',2,'Visitors must reserve a ticket in advance.','Yes, visitors must reserve in advance.'],
 ['Can I reserve by email?','en',2,'The reception desk accepts reservations by email.','Yes, by email.'],
 ['What is the admission price?','en',null,null,null],
 ['मैपल वेधशाला सोमवार को कितने बजे खुलती है?','hi',1,'18:15 on Mondays','सोमवार को यह 18:15 बजे खुलती है।'],
 ['वेधशाला कब बंद होती है?','hi',1,'It closes at 22:00.','यह 22:00 बजे बंद होती है।'],
 ['क्या टिकट पहले से आरक्षित करना होगा?','hi',2,'Visitors must reserve a ticket in advance.','हाँ, टिकट पहले से आरक्षित करना होगा।'],
 ['क्या ईमेल से आरक्षण कर सकते हैं?','hi',2,'The reception desk accepts reservations by email.','हाँ, ईमेल से आरक्षण हो सकता है।'],
 ['प्रवेश शुल्क कितना है?','hi',null,null,null],
 ['पुस्तकालय मंगलवार को कब खुलता है?','hi',3,'पुस्तकालय मंगलवार को सुबह दस बजे खुलता है।','मंगलवार को सुबह दस बजे।'],
 ['When does the fictional library open on Tuesday?','en',3,'पुस्तकालय मंगलवार को सुबह दस बजे खुलता है।','It opens at 10 AM on Tuesday.']
];
for (const [question,language,page,quote,answer] of cases)test('Bilingual document question: '+question,async()=>{
 let generatorCalls=0,reviewCalls=0;
 const r=await request({question,language,source:'auto',web_consent:true,ai_consent:true,documents:docs},{run:async(model,args)=>{
  if(model.includes('bge')){
   assert.equal(model,'@cf/baai/bge-m3');assert.equal(args.text[0],question);assert.equal(args.text.length,4);
   // Deterministic vectors make the expected evidence retrievable; not a model accuracy benchmark.
   return {data:[[1,0],...docs.map(d=>page===d.page?[1,0]:[0,1])]}
  }
  if(args.messages[0].content.startsWith('You are a strict evidence entailment reviewer')){reviewCalls++;const r=JSON.parse(args.messages[1].content);assert.equal(r.answer,answer);assert.ok(r.quotes.some(c=>c.quote===quote));return {response:'{"supported":true}'}}
  generatorCalls++;const p=args.messages[0].content;
  assert.match(p,language==='hi'?/natural Hindi/:/natural English/);
  const payload=JSON.parse(args.messages[1].content);assert.equal(payload.question,question);
  if(page===null)return {response:JSON.stringify({answer:'no',citations:[]})};
  const evidence=payload.evidence.find(x=>x.page===page);assert.ok(evidence);assert.ok(evidence.text.includes(quote));
  return {response:JSON.stringify({answer,citations:[{id:evidence.id,quote}]})};
 }});
 const data=await r.json();assert.equal(r.status,200);assert.deepEqual(data.tool_calls.map(t=>t.name),['document_search']);
 if(page===null){assert.equal(data.verified,false);assert.equal(data.citations.length,0);assert.match(data.answer,language==='hi'?/पर्याप्त प्रमाण/:/enough evidence/)}
 else {assert.equal(generatorCalls,1);assert.equal(reviewCalls,1);assert.equal(data.answer,answer);assert.equal(data.verified,true);assert.equal(data.citations[0].page,page);const c=data.citations[0];assert.equal(c.text,quote);assert.equal(c.context.slice(c.highlight_start,c.highlight_start+c.text.length),quote)}
});
test('Hindi Unicode combining marks retained for lexical retrieval',()=>{
 assert.equal(hasHindi('पुस्तकालय'),true);assert.ok(lexicalWords('मंगलवार को').includes('मंगलवार'));assert.equal(lexical('पुस्तकालय मंगलवार',normalizeDocs(docs))[0].d.page,3)
});
test('English-only corpus and English question preserve original embedding model',async()=>{
 const models=[];
 await request({question:'Monday opening',source:'docs',language:'en',ai_consent:true,documents:docs.slice(0,2)},{run:async(model)=>{models.push(model);throw Error('offline')}});
 assert.equal(models[0],'@cf/baai/bge-small-en-v1.5');
});
test('unsupported language rejected and Hindi explicit Wikipedia requires consent',async()=>{
 const noAI={run:()=>assert.fail('No model call expected')};
 assert.equal((await request({question:'Test query',source:'docs',language:'xx'},noAI)).status,400);
 assert.equal(explicitWeb('विकिपीडिया पर खोजें कि प्राइड एंड प्रेजुडिस किसने लिखी'),true);
 const r=await request({question:'विकिपीडिया पर खोजें कि प्राइड एंड प्रेजुडिस किसने लिखी',language:'hi',source:'auto',web_consent:false},noAI);
 const d=await r.json();assert.equal(d.verified,false);assert.match(d.answer,/पर्याप्त प्रमाण/);assert.equal(d.tool_calls[0].status,'blocked_by_consent');
});
test('fabricated translated quote rejected; source quote must be original',()=>{
 assert.throws(()=>verify({answer:'सोमवार को 18:15',citations:[{id:'d1',quote:'सोमवार को 18:15'}]},normalizeDocs(docs),'hi'));
});
test('microphone policy only same origin; other security restrictions retained',async()=>{
 const api=await worker.fetch(new Request('https://voice.example/api/status'),{});
 assert.equal(api.headers.get('permissions-policy'),'camera=(), microphone=(self), geolocation=()');
 assert.equal(api.headers.get('x-frame-options'),'DENY');
 const asset=await worker.fetch(new Request('https://voice.example/'),{ASSETS:{fetch:()=>new Response('page')}});
 assert.match(asset.headers.get('content-security-policy'),/frame-ancestors 'none'/);
});
