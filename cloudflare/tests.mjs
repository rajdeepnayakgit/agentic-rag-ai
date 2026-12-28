import {test} from 'node:test';import assert from 'node:assert/strict';import worker,{lexical,normalizeDocs,verify} from './worker.mjs';
const docs=normalizeDocs();test('page retrieval',()=>assert.equal(lexical('Saturday Cedar Lab opening',docs)[0].d.page,1));test('cite quote',()=>assert.equal(verify({answer:'09:30',citations:[{id:'d1',quote:'opens at 09:30'}]},docs).verified,true));test('reject invented citation',()=>assert.throws(()=>verify({answer:'09:30',citations:[{id:'d3',quote:'opens at 09:30'}]},docs)));test('decline missing evidence',()=>assert.equal(verify({answer:'not sure',citations:[]},docs).citations.length,0));test('validate document page',()=>assert.throws(()=>normalizeDocs([{name:'x',page:26,text:'test'}])));test('reject cross-origin request',async()=>assert.equal((await worker.fetch(new Request('https://demo.test/api/ask',{method:'POST',headers:{origin:'https://other.test'},body:'{}'}),{})).status,403));test('no upload data without consent',async()=>{let r=await worker.fetch(new Request('https://demo.test/api/ask',{method:'POST',headers:{origin:'https://demo.test','content-type':'application/json'},body:JSON.stringify({question:'test question',source:'docs',documents:[{name:'x',page:1,text:'secret'}]})}),{RATE_LIMITER:{limit:async()=>({success:true})}});assert.equal(r.status,400)});

const conference=[{name:'synthetic.pdf',page:1,text:'The conference entrance fee is 250 rupees. The entry badge is red.'}];
async function groundedRequest(answer,quote,review,language='en'){
 let reviews=0;
 const request=new Request('https://demo.test/api/ask',{method:'POST',headers:{origin:'https://demo.test','content-type':'application/json'},body:JSON.stringify({question:'What is the conference entrance fee and badge?',source:'docs',documents:conference,ai_consent:true,language})});
 const r=await worker.fetch(request,{RATE_LIMITER:{limit:async()=>({success:true})},AI:{run:async(model,args)=>{
  if(model.includes('bge'))throw Error('offline vectors');
  if(args.messages[0].content.startsWith('You are a strict evidence entailment reviewer')){reviews++;const payload=JSON.parse(args.messages[1].content);assert.deepEqual(payload.quotes,[{id:'d1',quote}]);if(review instanceof Error)throw review;return {response:review}}
  return {response:JSON.stringify({answer,citations:[{id:'d1',quote}]})};
 }}});
 return {data:await r.json(),reviews};
}
test('wrong numeric answer with a real quote is rejected before model review',async()=>{
 const r=await groundedRequest('900 rupees','The conference entrance fee is 250 rupees.','{"supported":true}');
 assert.equal(r.data.verified,false);assert.equal(r.reviews,0);assert.notEqual(r.data.answer,'900 rupees');
});
test('wrong numeric answer in Devanagari is rejected',async()=>{
 const r=await groundedRequest('९०० रुपये','The conference entrance fee is 250 rupees.','{"supported":true}','hi');
 assert.equal(r.data.verified,false);assert.equal(r.reviews,0);
});
test('semantic reviewer rejects contradictory nonnumeric answer with valid quote',async()=>{
 const r=await groundedRequest('The badge is blue.','The entry badge is red.','{"supported":false}');
 assert.equal(r.data.verified,false);assert.equal(r.data.mode,'grounding review declined');assert.equal(r.reviews,1);
 assert.notEqual(r.data.answer,'The badge is blue.');
});
test('grounding review is mandatory and fails closed on malformed response or outage',async()=>{
 for(const response of ['{"supported":"true"}','garbage','{"supported":true,"extra":1}',new Error('offline')]){
  const r=await groundedRequest('250 rupees','The conference entrance fee is 250 rupees.',response);
  assert.equal(r.data.verified,false);assert.equal(r.reviews,1);
 }
});
test('correct answer with exact quote and approved grounding remains verified',async()=>{
 const r=await groundedRequest('250 rupees','The conference entrance fee is 250 rupees.','{"supported":true}');
 assert.equal(r.data.verified,true);assert.match(r.data.mode,/grounding checks passed/);assert.equal(r.reviews,1);
 assert.equal(r.data.citations[0].page,1);
});
test('numeric normalization supports localized digits, number words and leading-zero times',()=>{
 const e=normalizeDocs([{name:'fictional.pdf',page:1,text:'पुस्तकालय सुबह नौ बजे खुलता है। Entry costs 1,250 rupees; Monday opens at 09:30.'}]);
 for(const answer of ['9 AM','१२५० रुपये','9:30'])assert.equal(verify({answer,citations:[{id:'d1',quote:e[0].text}]},e).verified,true);
 assert.throws(()=>verify({answer:'950 rupees',citations:[{id:'d1',quote:e[0].text}]},e));
});
