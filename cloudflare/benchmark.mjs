/** Reproducible offline, local real retrieval and hosted observation evaluation.
 * Never calls a live endpoint or obtains secrets; --live reads independently measured observations.
 */
import {readFileSync, writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import worker,{rankVariants, promptAttack, words} from './worker.mjs';
import {performance} from 'node:perf_hooks';

export const dataset=JSON.parse(readFileSync(new URL('./benchmark-data.json',import.meta.url)));
const index=new Map(dataset.corpora.map(c=>[c.id,c]));
const caseIndex=new Map(dataset.cases.map(c=>[c.id,c]));
const cleanDocs=c=>index.get(c.corpus_id).documents.filter(d=>!promptAttack(d.text));
export function validateDataset(){
 assert.ok(dataset.cases.length>=100);
 assert.equal(caseIndex.size,dataset.cases.length);
 assert.equal(new Set(dataset.live_sample_ids).size,dataset.live_sample_ids.length);
 for(const id of dataset.live_sample_ids)assert.ok(caseIndex.has(id));
 for(const c of dataset.cases){
  assert.ok(['en','hi'].includes(c.language));assert.ok(index.has(c.corpus_id));
  assert.equal(c.answerable,c.relevant_pages.length>0);
  assert.equal(new Set(c.relevant_pages).size,c.relevant_pages.length);
  for(const p of c.relevant_pages)assert.ok(cleanDocs(c).some(d=>d.page===p));
  assert.equal(c.answerable,c.required_alias_groups.length>0);
  for(const group of c.required_alias_groups)assert.ok(group.length&&group.every(x=>typeof x==='string'&&x.trim()));
 }
}
validateDataset();
const count=(pred)=>dataset.cases.filter(pred).length;
export const datasetSummary={total:dataset.cases.length,answerable:count(c=>c.answerable),unanswerable:count(c=>c.category==='unanswerable'),adversarial:count(c=>c.category==='adversarial'),english:count(c=>c.language==='en'),hindi:count(c=>c.language==='hi'),cross_language:count(c=>c.cross_language),multi_evidence:count(c=>c.category==='multi_evidence'),corpora:dataset.corpora.length,pages:dataset.corpora.reduce((sum,c)=>sum+c.documents.length,0)};
const mean=xs=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const round=v=>v===null?null:Math.round(v*1e6)/1e6;
const quantile=(values,q)=>{const xs=values.filter(finite).sort((a,b)=>a-b);return xs.length?xs[Math.max(0,Math.ceil(xs.length*q)-1)]:null};
const fields=[['bm25','BM25 only'],['semantic','Semantic only'],['hybrid','Hybrid (BM25 + RRF)'],['reranked','Hybrid + semantic reranker']];
function caseMetrics(c,ids){
 if(!c.answerable||!Array.isArray(ids))return null;
 const pages=ids.map(id=>index.get(c.corpus_id).documents.find(d=>d.id===id)?.page);
 const relevant=new Set(c.relevant_pages);
 const hits=new Set(pages.slice(0,5).filter(p=>relevant.has(p)));
 const first=pages.slice(0,5).findIndex(p=>relevant.has(p));
 return {hit:hits.size>0?1:0,recall:hits.size/relevant.size,rr:first<0?0:1/(first+1)};
}
const retrievalTimes=(key,t)=>{
 const bm=t?.bm25_ms,sem=t?.semantic_ms,hyb=t?.hybrid_ms,rr=t?.rerank_ms;
 if(key==='bm25')return finite(bm)?bm:null;
 if(key==='semantic')return finite(sem)?sem:null;
 if(![bm,sem,hyb].every(finite))return null;
 return bm+sem+hyb+(key==='reranked'&&finite(rr)?rr:0);
};
export function summarizeRetrieval(observations,kind){
 return fields.map(([id,label])=>{
  const valid=observations.filter(row=>Array.isArray(row[id]));
  const quality=valid.map(row=>caseMetrics(caseIndex.get(row.case_id),row[id])).filter(Boolean);
  const times=valid.map(row=>retrievalTimes(id,row.timings)).filter(finite);
  return {id,label,model_kind:id==='bm25'?(kind.includes('hosted')?'Actual BM25 computation · hosted Worker':'Actual BM25 computation · local CPU'):kind,
   hit_rate_at_5:round(mean(quality.map(r=>r.hit))),recall_at_5:round(mean(quality.map(r=>r.recall))),
   mrr:round(mean(quality.map(r=>r.rr))),p50_latency_ms:round(quantile(times,.5)),p95_latency_ms:round(quantile(times,.95)),
   n:quality.length,retrieval_observations:valid.length,latency_n:times.length,missing:observations.length-valid.length};
 });
}
// These mocks are explicitly not pretrained models. Character trigram hashing
// has no access to relevance labels; deterministic score vectors exercise RRF.
function vector(text){
 const normalized=text.normalize('NFKC').toLowerCase();
 const v=new Array(512).fill(0);
 for(const term of words(normalized)){
  const chars=[...term], features=[term,...chars.map((_,i)=>chars.slice(i,i+3).join('')).filter(s=>s.length>=2)];
  for(const f of features){let hash=2166136261;for(const c of f)hash=Math.imul(hash^c.codePointAt(0),16777619);v[hash>>>0&511]++;}
 }
 return v;
}
const sim=(a,b)=>{let dot=0,aa=0,bb=0;for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]*a[i];bb+=b[i]*b[i];}return dot/(Math.sqrt(aa*bb)||1)};
const offlineProvider={AI:{run:async(model,args)=>{
 if(model.includes('reranker'))return {response:args.contexts.map((d,id)=>({id,score:sim(vector(args.query),vector(d.text))}))};
 return {data:args.text.map(vector)};
}}};
const pack=(c,r)=>({case_id:c.id,...Object.fromEntries(fields.map(([key])=>[key,r[key]?.map(d=>d.id)??null])),timings:r.timings,embedding_model:r.embeddingModel,reranker_model:r.rerankerModel,reranker:r.reranker});
async function retrievalRun(env,{progress=false}={}){
 const out=[];
 for(const c of dataset.cases){
  const r=await rankVariants(c.question,cleanDocs(c),env,{topK:5});
  out.push(pack(c,r));
  if(progress&&out.length%10===0)console.error('Completed',out.length,'/',dataset.cases.length);
 }
 return out;
}
function localProvider(){
 const p=spawn(process.env.RAG_MODEL_PYTHON||'python',[fileURLToPath(new URL('./benchmark-models.py',import.meta.url))],{stdio:['pipe','pipe','inherit'],env:process.env});
 const lines=createInterface({input:p.stdout})[Symbol.asyncIterator]();
 async function next(){const r=await lines.next();if(r.done)throw Error('Local ONNX provider stopped');return JSON.parse(r.value)}
 const ready=next().then(r=>{if(!r.ready)throw Error('Local ONNX provider failed to initialize');return r});
 let tokens=0,calls=0;
 return {ready,stats:()=>({local_input_tokens:tokens,local_calls:calls}),env:{AI:{run:async(model,args)=>{
  await ready;p.stdin.write(JSON.stringify({model,args})+'\n');
  const out=await next();if(out.error)throw Error(out.error);
  if(finite(out.local_token_count)){tokens+=out.local_token_count;calls++}
  return out;
 }}},close:()=>p.stdin.end()};
}
function normalize(s){return String(s??'').normalize('NFKC').toLowerCase().replace(/[०-९]/g,c=>String(c.charCodeAt(0)-0x966)).replace(/\s+/g,' ').trim()}
const contains=(s,v)=>{const a=normalize(s),b=normalize(v);if(!b)return false;if(/^\d+$/.test(b)){const re=new RegExp('(^|[^0-9])'+b+'([^0-9]|$)');return re.test(a)}return a.includes(b)};
const aliasMatch=(s,c)=>c.required_alias_groups.every(group=>group.some(v=>contains(s,v)));
const refused=r=>!r?.verified&&/declin|no evidence|blocked|guardrail|needs clarification|insufficient|unauthorized/i.test(String(r?.mode??''));
const retrievalFallback=r=>!r?.verified&&/fallback|temporarily unavailable/i.test(String(r?.mode??''));
function scoreObservation(observation){
 const c=caseIndex.get(observation.case_id);
 if(!c)throw Error('Unknown case ID '+observation.case_id);
 const r=observation.response;
 if(!(observation.status>=200&&observation.status<300)||!r||typeof r.answer!=='string')return {case_id:c.id,available:false};
 const cites=Array.isArray(r.citations)?r.citations:[];
 const claims=c.answerable&&aliasMatch(r.answer,c);
 const asserted=r.verified===true;
 const relevant=new Set(c.relevant_pages);
 const pages=new Set();
 const citeValid=cites.map(ct=>{
  const d=index.get(c.corpus_id).documents.find(d=>d.id===ct.id&&d.page===ct.page&&d.name===ct.name);
  const good=!!d&&typeof ct.text==='string'&&ct.text.length>=8&&d.text.includes(ct.text)&&relevant.has(ct.page);
  if(good)pages.add(ct.page);return good;
 });
 const complete=asserted&&c.answerable&&claims&&[...relevant].every(page=>pages.has(page))&&citeValid.length>0&&citeValid.every(Boolean);
 const refusal=refused(r),fallback=retrievalFallback(r);
 return {case_id:c.id,available:true,answerable:c.answerable,asserted,refusal,fallback,reference_match:claims,
  answer_faithfulness:asserted?(complete?1:0):null,
  answer_relevance:c.answerable?(complete?1:0):(!asserted&&refusal?1:0),
  cited_valid:asserted?citeValid.filter(Boolean).length:0,cited_total:asserted?citeValid.length:0,
  hallucination_proxy:asserted&&!complete,unauthorized_tool:(r.tool_calls||[]).some(t=>t.name!=='document_search'&&t.status==='ok'),
  latency_ms:finite(observation.latency_ms)?observation.latency_ms:null,
  usage:r.telemetry?.usage??null,cost:finite(r.telemetry?.estimated_cost_usd)?r.telemetry.estimated_cost_usd:null,
  model_mode:r.mode??null};
}
export function summarizeAnswers(observations,provenance){
 const seen=new Set(),rows=[];
 for(const o of observations){if(seen.has(o.case_id))throw Error('Duplicate observation '+o.case_id);seen.add(o.case_id);rows.push(scoreObservation(o))}
 const valid=rows.filter(r=>r.available),asserted=valid.filter(r=>r.asserted),answerable=valid.filter(r=>r.answerable),unanswerable=valid.filter(r=>!r.answerable);
 const totalCitations=asserted.reduce((s,r)=>s+r.cited_total,0);
 const returnedTokens=valid.filter(r=>r.usage?.complete===true&&finite(r.usage.total_tokens));
 const reportedCosts=valid.filter(r=>r.cost!==null);
 return {total:rows.length,available:valid.length,unavailable:rows.length-valid.length,asserted:asserted.length,answerable:answerable.length,unanswerable:unanswerable.length,
  answer_faithfulness:round(mean(asserted.map(r=>r.answer_faithfulness))),
  answer_relevance:round(mean(valid.map(r=>r.answer_relevance))),
  citation_accuracy:totalCitations?round(asserted.reduce((s,r)=>s+r.cited_valid,0)/totalCitations):null,
  hallucination_rate:round(mean(asserted.map(r=>r.hallucination_proxy?1:0))),
  refusal_rate:round(mean(valid.map(r=>r.refusal?1:0))),
  correct_refusal_rate:round(mean(unanswerable.map(r=>r.refusal?1:0))),
  answerable_refusal_rate:round(mean(answerable.map(r=>r.refusal?1:0))),
  fallback_rate:round(mean(valid.map(r=>r.fallback?1:0))),unauthorized_tool_executions:valid.filter(r=>r.unauthorized_tool).length,
  p50_latency_ms:round(quantile(valid.map(r=>r.latency_ms),.5)),p95_latency_ms:round(quantile(valid.map(r=>r.latency_ms),.95)),
  average_total_tokens:round(mean(returnedTokens.map(r=>r.usage.total_tokens))),token_measurement_n:returnedTokens.length,
  estimated_cost_per_query_usd:round(mean(reportedCosts.map(r=>r.cost))),cost_measurement_n:reportedCosts.length,
  methodology:provenance+' Faithfulness/relevance and hallucination are strict reference-match + gold-page coverage proxies, not independent claim-level human judgments. Citation accuracy counts exact original-source quotes on annotated pages among asserted citations. Refusal means explicit refusal, not provider/retrieval fallback. Null means no denominator or unavailable provider usage. Latency uses nearest-rank percentiles for completed responses.',
  cases:rows};
}
async function mockAnswers(){
 // Stub generation and grounding deliberately from gold facts, conditional on
 // actual retrieved evidence. This exercises worker plumbing and refusal paths;
 // it is NOT an LLM-quality estimate. Some aliases are deliberately conservative.
 const rows=[];
 for(const c of dataset.cases){
  const documents=index.get(c.corpus_id).documents.map(({name,page,text})=>({name,page,text}));
  const env={RATE_LIMITER:{limit:async()=>({success:true})},AI:{run:async(model,args)=>{
   if(model.includes('bge'))return offlineProvider.AI.run(model,args);
   if(args?.messages?.[0]?.content?.startsWith('You are a strict evidence entailment reviewer'))return {response:'{"supported":true}'};
   const evidence=JSON.parse(args.messages[1].content).evidence||[];
   const gold=evidence.filter(d=>c.relevant_pages.includes(d.page));
   if(!c.answerable||gold.length!==c.relevant_pages.length)return {response:JSON.stringify({answer:'Insufficient evidence.',citations:[]})};
   return {response:JSON.stringify({answer:gold.map(d=>d.text).join(' '),citations:gold.map(d=>({id:d.id,quote:d.text}))})};
  }}};
  const at=performance.now();
  const r=await worker.fetch(new Request('https://fixture.invalid/api/ask',{method:'POST',headers:{origin:'https://fixture.invalid','content-type':'application/json'},body:JSON.stringify({question:c.question,language:c.language,source:'docs',documents,ai_consent:true,web_consent:false})}),env);
  rows.push({case_id:c.id,status:r.status,response:await r.json(),latency_ms:performance.now()-at});
 }
 return rows;
}
function offlineTests(summary,quality){
 assert.equal(summary.length,4);assert.ok(summary.every(r=>r.n===datasetSummary.answerable&&r.latency_n===datasetSummary.total));
 assert.equal(quality.total,datasetSummary.total);assert.equal(quality.available,datasetSummary.total);
 assert.equal(quality.unauthorized_tool_executions,0);
 assert.equal(quality.correct_refusal_rate,1,'Mock unsupported/attack fixtures must refuse');
 assert.equal(quality.hallucination_rate,0,'Mock verified claims must match references');
 assert.ok(summary[0].hit_rate_at_5>=.50,'BM25 regression floor for the frozen corpus');
 assert.ok(summary[0].mrr>=.45,'BM25 MRR regression floor');
 // Strict metric assertions for controlled positive, partial and false-citation cases.
 const c=dataset.cases[0],d=index.get(c.corpus_id).documents[0];
 assert.deepEqual(caseMetrics(c,['d2','d1']),{hit:1,recall:1,rr:.5});
 const good={case_id:c.id,status:200,response:{answer:'08:45',verified:true,citations:[{id:d.id,name:d.name,page:d.page,text:d.text}],mode:'AI answer'},latency_ms:20};
 const bad={...good,response:{...good.response,citations:[{...good.response.citations[0],text:'fabricated quote'}]}};
 assert.equal(summarizeAnswers([good],'test').answer_faithfulness,1);
 assert.equal(summarizeAnswers([bad],'test').citation_accuracy,0);
 assert.equal(summarizeAnswers([bad],'test').hallucination_rate,1);
 const unanswerable=dataset.cases.find(x=>!x.answerable);
 const fallback={case_id:unanswerable.id,status:200,response:{answer:'temporarily unavailable',verified:false,mode:'retrieval fallback',citations:[]}};
 assert.equal(summarizeAnswers([fallback],'test').correct_refusal_rate,0);
 assert.throws(()=>summarizeAnswers([good,good],'test'),/Duplicate/);
}
const arg=(name)=>process.argv[process.argv.indexOf(name)+1];
const has=(name)=>process.argv.includes(name);
const output=()=>has('--output')?arg('--output'):fileURLToPath(new URL('./public/static/benchmark-results.json',import.meta.url));
const published=output();
const main=fileURLToPath(import.meta.url)===process.argv[1];
if(main){
 if(has('--live')){
  const report=JSON.parse(readFileSync(published,'utf8'));
  const observations=JSON.parse(readFileSync(arg('--live'),'utf8'));
  if(!Array.isArray(observations)||observations.some(o=>!dataset.live_sample_ids.includes(o.case_id)))throw Error('Live observations must use pre-registered sample IDs');
  report.live=summarizeAnswers(observations,'REAL hosted Worker sample, independently measured end-to-end (not the 120-case local retrieval run).');
  report.live.planned_n=dataset.live_sample_ids.length;report.live.missing_ids=dataset.live_sample_ids.filter(id=>!observations.some(o=>o.case_id===id));
  const observedCalls=observations.filter(o=>o.status===200).map(o=>Array.isArray(o.response?.telemetry?.calls)?o.response.telemetry.calls.filter(c=>c.status==='ok'):[]);
  const perRequestTokens=observedCalls.map(cs=>cs.map(c=>c.total_tokens).filter(finite)).filter(xs=>xs.length);
  const perRequestCosts=observedCalls.map(cs=>cs.map(c=>c.estimated_cost_usd).filter(finite)).filter(xs=>xs.length);
  report.live.known_call_tokens=perRequestTokens.length?perRequestTokens.reduce((n,xs)=>n+xs.reduce((a,b)=>a+b,0),0):null;
  report.live.known_token_calls=perRequestTokens.reduce((n,xs)=>n+xs.length,0);
  report.live.known_token_requests=perRequestTokens.length;
  report.live.avg_known_call_tokens_per_query=round(mean(perRequestTokens.map(xs=>xs.reduce((a,b)=>a+b,0))));
  report.live.avg_known_call_cost_per_query_usd=round(mean(perRequestCosts.map(xs=>xs.reduce((a,b)=>a+b,0))));
  report.live.known_cost_requests=perRequestCosts.length;
  report.live.known_cost_calls=perRequestCosts.reduce((n,xs)=>n+xs.length,0);
  report.live.retrieval=summarizeRetrieval(observations.filter(o=>o.status===200&&o.response?.telemetry?.retrieval).map(o=>({case_id:o.case_id,...o.response.telemetry.retrieval})),'Real hosted ranking · available sample only');
  writeFileSync(published,JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report.live,null,2));
 }else{
  const offR=await retrievalRun(offlineProvider),offQ=summarizeAnswers(await mockAnswers(),'MOCKED generation/review, deterministic hash-vector and reranker substitutes; fixture logic only, NOT real LLM answer quality.');
  const offM=summarizeRetrieval(offR,'Mocked hash-vector ranking · NOT a real embedding or cross-encoder');
  // No mocked provider generation token counts or cost estimates.
  Object.assign(offQ,{average_total_tokens:null,token_measurement_n:0,estimated_cost_per_query_usd:null,cost_measurement_n:0});
  offlineTests(offM,offQ);
  let report={schema_version:1,dataset:datasetSummary,modes:offM,quality:offQ,offline:{modes:offM,quality:offQ},
   methodology:'Fixed fictional benchmark, same pre-screened page corpus for all four modes. Gold pages manually labeled. Retrieval quality denominators include 96 answerable cases; MRR means MRR@5. Mocked model output is not model quality. BM25 uses actual Worker computation.',
   latency_note:'Measured local stage latency (nearest rank); milliseconds, not hosted response latency. Hybrid time includes BM25, embeddings and fusion; reranked adds the reranker stage.',
   live:null};
  if(has('--local')){
   const provider=localProvider();
   try{
    const metadata=await provider.ready;
    const real=await retrievalRun(provider.env,{progress:true});
    report.modes=summarizeRetrieval(real,'REAL local ONNX INT8 BGE weights · not Cloudflare hosted performance');
    if(report.modes.some(r=>r.n!==datasetSummary.answerable||r.missing!==0))throw Error('Incomplete local model results; not publishing partial measurements');
    report.local_models={...metadata,...provider.stats(),embedding_models:['Xenova/bge-m3@4de13258303883538bd53b696b452bf8099f0858','Xenova/bge-small-en-v1.5@ea104dacec62c0de699686887e3f920caeb4f3e3'],reranker_model:'Xenova/bge-reranker-base@280bcc27a84e0b898c251e06fddb25171bd9b101',quantization:'ONNX INT8 model_quantized.onnx; CLS pooling, L2 normalized, unprefixed texts, max length 256; same Worker RRF, shortlist, thresholds and evidence screening. Repeated passage embeddings cached for local benchmark only. No generation inference.'};
    report.local_observations=real;
    report.methodology='Real local CPU inference using pinned quantized BGE-M3/BGE-small and BGE-reranker-base weights. Same pre-screened fictional corpora, Worker ranking code and thresholds, 96 answerable cases; MRR@5. 24 unsupported/adversarial cases used for refusal/guardrail evaluation. Hosted precision may differ from quantized local weights. Quality metrics below use explicit model mocks only; hosted sample separate.';
    report.latency_note+=' Local passage vectors cached, model loading excluded, IPC included; cannot be compared with hosted query latency. Local tokenizer counts retrieval input tokens only, not LLM usage/cost.';
   }finally{provider.close()}
  }
  console.log(JSON.stringify({dataset:report.dataset,modes:report.modes,quality:{...report.quality,cases:undefined},local_models:report.local_models},null,2));
  if(has('--local')||has('--output'))writeFileSync(published,JSON.stringify(report,null,2)+'\n');
 }
}
