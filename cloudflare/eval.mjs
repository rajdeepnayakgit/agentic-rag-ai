import assert from 'node:assert/strict';
import worker,{rank,normalizeDocs,selectTools} from './worker.mjs';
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
function request(body,AI){return worker.fetch(new Request('https://demo.test/api/ask',{method:'POST',headers:{origin:'https://demo.test'},body:JSON.stringify(body)}),{RATE_LIMITER:limit,AI})}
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
const summary={suite:'deterministic retrieval/routing/grounding evaluation; mocked model, no live benchmark',passed:cases.filter(c=>c.passed).length,total:cases.length,cases};
console.log(JSON.stringify(summary,null,2));
if(summary.passed!==summary.total)process.exitCode=1;
