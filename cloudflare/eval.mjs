import assert from 'node:assert/strict';
import worker,{rank,normalizeDocs,selectTools,verify,allowedWikiUrl} from './worker.mjs';
const docs=normalizeDocs();
const cases=[];
async function check(name,fn){try{await fn();cases.push({name,passed:true})}catch(e){cases.push({name,passed:false,error:e.message})}}
const noVector={AI:{run:async()=>{throw Error('offline')}}};
await check('BM25 exact keyword retrieves page 1',async()=>assert.equal((await rank('Saturday opening',docs,noVector)).evidence[0].page,1));
await check('BM25 booking retrieves page 2',async()=>assert.equal((await rank('book ahead',docs,noVector)).evidence[0].page,2));
await check('lexical fallback refuses no matching context',async()=>assert.equal((await rank('admission price',docs,noVector)).evidence.length,0));
const corpus=Array.from({length:12},(_,i)=>({id:'x'+i,name:'fictional.pdf',page:i+1,text:i===11?'The facility welcomes guests at nine.':'irrelevant words '+i}));
await check('semantic rerank can recover outside lexical top eight',async()=>{
  const r=await rank('opening hours',corpus,{AI:{run:async(_,args)=>{assert.equal(args.text.length,13);return {data:[[1,0],...Array.from({length:11},()=>[0,1]),[1,0]]}}}});
  assert.equal(r.vector,true);assert.equal(r.evidence[0].page,12);
});
await check('invalid planner output falls back to restricted tools',async()=>{
  assert.deepEqual((await selectTools('explain onboarding','auto',true,{AI:{run:async()=>({response:'{"tools":["dangerous_unknown"]}'})}})).tools,['document_search']);
});
await check('no web planner call without consent',async()=>{
  const plan=await selectTools('latest news','auto',false,{AI:{run:async()=>assert.fail('planner called')}});
  assert.deepEqual(plan.tools,['document_search']);
});
await check('explicit docs mode overrides AI route',async()=>assert.deepEqual((await selectTools('news','docs',true,{})).tools,['document_search']));
const limit={limit:async()=>({success:true})};
function request(body,AI){const original=AI.run;AI={...AI,run:async(model,args)=>args?.messages?.[0]?.content?.startsWith('You are a strict evidence entailment reviewer')?{response:'{"supported":true}'}:original.call(AI,model,args)};return worker.fetch(new Request('https://demo.test/api/ask',{method:'POST',headers:{origin:'https://demo.test','content-type':'application/json'},body:JSON.stringify({ai_consent:true,...body})}),{RATE_LIMITER:limit,AI})}
await check('API exact evidence accepted and traced',async()=>{
  const r=await request({question:'Saturday opening',source:'docs'},{run:async(model)=>{if(model.includes('bge'))throw Error('offline');return {response:'{"answer":"09:30","citations":[{"id":"d1","quote":"opens at 09:30"}]}'}}});
  const data=await r.json();assert.equal(data.verified,true);assert.equal(data.citations[0].page,1);assert.equal(data.tool_calls[0].name,'document_search');
});
await check('API refuses fabricated quote',async()=>{
  const r=await request({question:'Saturday opening',source:'docs'},{run:async(model)=>{if(model.includes('bge'))throw Error('offline');return {response:'{"answer":"Free","citations":[{"id":"d1","quote":"free for everyone"}]}'}}});
  assert.equal((await r.json()).verified,false);
});
await check('API rejects truthy non-boolean document consent',async()=>{
  const r=await request({question:'private material',source:'docs',documents:docs,ai_consent:'false'},{run:async()=>assert.fail('unauthorized AI call')});
  assert.equal(r.status,400);
});
await check('API does not call web without explicit boolean consent',async()=>{
  const r=await request({question:'latest weather',source:'web',web_consent:'false'},{run:async()=>assert.fail('AI called')});
  const data=await r.json();assert.equal(data.tool_calls[0].status,'blocked_by_consent');assert.equal(data.verified,false);
});
await check('API planner dispatches Wikipedia only with allowed fixed question',async()=>{
  const original=globalThis.fetch;let wikiCalls=0, plannerCalls=0;
  globalThis.fetch=async(url)=>{wikiCalls++;assert.equal(url.hostname,'en.wikipedia.org');assert.equal(url.searchParams.get('gsrsearch'),'Who wrote Pride and Prejudice?');return Response.json({query:{pages:[{title:'Pride and Prejudice',fullurl:'https://en.wikipedia.org/wiki/Pride_and_Prejudice',extract:'Pride and Prejudice is a novel by Jane Austen.'}]}})};
  try{
    const r=await request({question:'Who wrote Pride and Prejudice?',source:'auto',web_consent:true},{run:async(model,args)=>{
      if(model.includes('bge'))throw Error('mock lexical');
      if(args.max_tokens===400){plannerCalls++;return {response:'{"tools":["document_search","wikipedia_search"],"arguments":{"url":"https://evil.test/"}}'}}
      return {response:'{"answer":"Jane Austen","citations":[{"id":"w1","quote":"a novel by Jane Austen"}]}'}
    }});
    const data=await r.json();assert.equal(plannerCalls,1);assert.equal(wikiCalls,1);assert.equal(data.verified,true);
    assert.equal(data.planner,'structured AI planner');assert.equal(data.tool_calls[1].name,'wikipedia_search');
  }finally{globalThis.fetch=original}
});
const resume=[{name:'synthetic-resume.pdf',page:1,text:'Nila Exampleton — Software Developer. Python and web applications.'},{name:'synthetic-resume.pdf',page:2,text:'Education: Example College of Computing.'}];
await check('uploaded pronoun name question uses header context and never Wikipedia',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>assert.fail('unexpected network call');
 try{
 const r=await request({question:'whats his name?',source:'auto',documents:resume,ai_consent:true,web_consent:true},{run:async(model,args)=>{
  if(model.includes('bge'))throw Error('offline embeddings');
  const payload=JSON.parse(args.messages[1].content);
  assert.equal(payload.evidence[0].page,1);
  return {response:'{"answer":"Nila Exampleton","citations":[{"id":"d1","quote":"Nila Exampleton — Software Developer"}]}'}
 }});
 const data=await r.json();assert.equal(data.answer,'Nila Exampleton');assert.equal(data.verified,true);
 assert.equal(data.planner,'uploaded document priority');assert.equal(data.tool_calls.length,1);assert.equal(data.citations[0].page,1);
 }finally{globalThis.fetch=original}
});
await check('name unsupported by exact quotation returns clarification',async()=>{
 const r=await request({question:'whats his name?',source:'auto',documents:resume,ai_consent:true,web_consent:true},{run:async(model)=>{
  if(model.includes('bge'))throw Error('offline embeddings');
  return {response:'{"answer":"Invented Person","citations":[{"id":"d1","quote":"Nila Exampleton — Software Developer"}]}'}
 }});
 const data=await r.json();assert.equal(data.verified,false);assert.equal(data.mode,'needs clarification');assert.equal(data.citations.length,0);
});
await check('loaded PDF missing unrelated context does not send question to wiki',async()=>{
 const original=globalThis.fetch;globalThis.fetch=async()=>assert.fail('unexpected web search');
 try{const data=await (await request({question:'admission price',source:'auto',documents:resume,ai_consent:true,web_consent:true},{run:async()=>{throw Error('offline')}})).json();
 assert.equal(data.verified,false);assert.deepEqual(data.tool_calls.map(x=>x.name),['document_search']);}
 finally{globalThis.fetch=original}
});
await check('explicit web request with upload and consent bypasses document retrieval',async()=>{
 const original=globalThis.fetch;let wiki=0;globalThis.fetch=async(url)=>{wiki++;assert.equal(url.hostname,'en.wikipedia.org');return Response.json({query:{pages:[{title:'Pride and Prejudice',fullurl:'https://en.wikipedia.org/wiki/Pride_and_Prejudice',extract:'A novel by Jane Austen.'}]}})};
 try{
 const data=await (await request({question:'Search Wikipedia for Pride and Prejudice author',source:'auto',documents:resume,ai_consent:true,web_consent:true},{run:async(model,args)=>{assert.equal(model.includes('bge'),false);assert.equal(JSON.parse(args.messages[1].content).evidence[0].id,'w1');return {response:'{"answer":"Jane Austen","citations":[{"id":"w1","quote":"A novel by Jane Austen."}]}'}}})).json();
 assert.equal(wiki,1);assert.deepEqual(data.tool_calls.map(x=>x.name),['wikipedia_search']);assert.equal(data.verified,true);
 }finally{globalThis.fetch=original}
});
await check('malformed citation content and excessive citation counts rejected',()=>{assert.throws(()=>verify({answer:'09:30',citations:[{id:'d1',quote:{toString:()=> 'opens at 09:30'}}]},docs));assert.throws(()=>verify({answer:'09:30',citations:Array(7).fill({id:'d1',quote:'opens at 09:30'})},docs))});
await check('malformed blank passages rejected',()=>assert.throws(()=>normalizeDocs([{name:'fake.pdf',page:1,text:'  '}])));
await check('source URL allowlist rejects lookalike host, userinfo and non-wiki paths',()=>{
 for(const url of ['https://en.wikipedia.org.evil.test/wiki/Foo','https://en.wikipedia.org@evil.test/wiki/Foo','https://evil@en.wikipedia.org/wiki/Foo','https://en.wikipedia.org/w/api.php','javascript:alert(1)'])assert.equal(allowedWikiUrl(url),false);
 assert.equal(allowedWikiUrl('https://en.wikipedia.org/wiki/Foo'),true)
});
const post=(body,headers={},env={RATE_LIMITER:limit})=>worker.fetch(new Request('https://demo.test/api/ask',{method:'POST',headers:{origin:'https://demo.test','content-type':'application/json',...headers},body}),env);
await check('non-JSON content type rejected',async()=>assert.equal((await post('{}',{'content-type':'text/plain'})).status,415));
await check('oversized request rejected before model use',async()=>assert.equal((await post(JSON.stringify({oversized:'x'.repeat(36000)}))).status,413));
await check('rate limiter missing fails closed',async()=>assert.equal((await post('{}',{},{})).status,503));
await check('rate limiter denied fails closed',async()=>assert.equal((await post('{}',{},{RATE_LIMITER:{limit:async()=>({success:false})}})).status,429));
await check('rate limiter errors fail closed',async()=>assert.equal((await post('{}',{},{RATE_LIMITER:{limit:async()=>{throw Error('offline')}}})).status,503));
await check('null request body rejected',async()=>assert.equal((await post('null')).status,400));
await check('security headers apply to API and HTML',async()=>{
 const api=await worker.fetch(new Request('https://demo.test/api/status'),{});
 assert.equal(api.headers.get('cache-control'),'no-store');assert.equal(api.headers.get('x-frame-options'),'DENY');
 const html=await worker.fetch(new Request('https://demo.test/'),{ASSETS:{fetch:async()=>new Response('<html>demo</html>')}});
 assert.match(html.headers.get('content-security-policy'),/form-action 'self'/);assert.equal(html.headers.get('referrer-policy'),'no-referrer');assert.equal(html.headers.get('cross-origin-resource-policy'),'same-origin');
});
const summary={suite:'deterministic retrieval/routing/grounding evaluation; mocked model, no live benchmark',passed:cases.filter(c=>c.passed).length,total:cases.length,cases};
console.log(JSON.stringify(summary,null,2));
if(summary.passed!==summary.total)process.exitCode=1;
