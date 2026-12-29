/** Minimal, bounded tab-memory observability. Never copy question/answer/filenames/references. */
export const MAX_MONITOR_ROWS=50;
const STAGES=new Set(['planner','embedding','reranker','answer','grounding','wiki','wikipedia','wikipedia_search','document_search','retrieval','generation','review','planning','semantic','semantic_rerank','bm25','hybrid','guardrail','response','rank','embedding_query','embedding_documents','tool selection','rank fusion','document search','evidence screening']);
const TOOLS=new Set(['document_search','wikipedia_search','semantic_rerank','rerank','grounding_review','guardrail']);
const STATUSES=new Set(['ok','success','error','failed','fallback','skipped','blocked','blocked_by_consent','blocked_by_policy','no_results','no_evidence','invalid','unavailable','timeout','cancelled','refused','declined','recovered','unverified','rate_limited']);
const number=(v,max=1e9)=>typeof v==='number'&&Number.isFinite(v)&&v>=0&&v<=max?v:null;
const integer=(v,max=1e9)=>Number.isInteger(v)?number(v,max):null;
const known=(set,x,fallback)=>set.has(x)?x:fallback;
function tokenUsage(x){
 const input=integer(x?.input_tokens),output=integer(x?.output_tokens),total=integer(x?.total_tokens);
 return {input_tokens:input,output_tokens:output,total_tokens:total,complete:x?.complete===true&&total!==null};
}
function list(x){return Array.isArray(x)?x:[]}
export function sanitizeMonitoring(data,clientLatencyMs,status='ok'){
 const t=data?.telemetry;
 const stages=list(t?.stages).slice(0,18).map(s=>({name:known(STAGES,s?.name??s?.stage,'other'),latency_ms:number(s?.latency_ms,600000),status:known(STATUSES,s?.status,'not_reported')}));
 const calls=list(t?.calls).slice(0,18).map(c=>({name:known(STAGES,c?.stage,'other'),latency_ms:number(c?.latency_ms,600000),status:known(STATUSES,c?.status,'not_reported')}));
 const tools=list(data?.tool_calls).slice(0,12).map(tool=>({name:known(TOOLS,tool?.name,'other'),status:known(STATUSES,tool?.status,'not_reported'),results:integer(tool?.results??tool?.result_count,1000),latency_ms:number(tool?.latency_ms,600000)}));
 // Extract numbers only; don't retain arbitrary provider cost-basis strings or model output.
 const usage=tokenUsage(t?.usage);
 const completedCalls=list(t?.calls).slice(0,18).filter(c=>c?.status==='ok');
 const reportedTokens=completedCalls.map(c=>integer(c?.total_tokens)).filter(v=>v!==null);
 const reportedCosts=completedCalls.map(c=>number(c?.estimated_cost_usd,100)).filter(v=>v!==null);
 const partial={tokens:reportedTokens.length?reportedTokens.reduce((a,b)=>a+b,0):null,token_calls:reportedTokens.length,
  cost_usd:reportedCosts.length?reportedCosts.reduce((a,b)=>a+b,0):null,cost_calls:reportedCosts.length,calls:completedCalls.length};
 return {client_latency_ms:number(clientLatencyMs,600000),server_latency_ms:number(t?.latency_ms,600000),
   status:['ok','cancelled','timeout','error'].includes(status)?status:'error',usage,partial,
   estimated_cost_usd:number(t?.estimated_cost_usd,100),
   // No citation contents, mode strings, reasoning chain or private text in this object.
   stages:stages.length?stages:calls,tools};
}
export function percentile(values,p){
 const valid=values.filter(x=>number(x)!==null).sort((a,b)=>a-b);
 return valid.length?valid[Math.max(0,Math.ceil(valid.length*p)-1)]:null;
}
export function summarizeMonitoring(rows){
 const client=rows.map(r=>r.client_latency_ms).filter(x=>x!==null),server=rows.map(r=>r.server_latency_ms).filter(x=>x!==null);
 const successful=rows.filter(r=>r.status==='ok');
 const usage=successful.filter(r=>r.usage.complete);
 const costs=successful.filter(r=>r.estimated_cost_usd!==null);
 const partialTokens=successful.filter(r=>r.partial?.tokens!==null&&r.partial?.tokens!==undefined);
 const partialCosts=successful.filter(r=>r.partial?.cost_usd!==null&&r.partial?.cost_usd!==undefined);
 return {requests:rows.length,returned:successful.length,errors:rows.filter(r=>r.status==='error'||r.status==='timeout').length,cancelled:rows.filter(r=>r.status==='cancelled').length,
 client_p50_ms:percentile(client,.5),client_p95_ms:percentile(client,.95),client_n:client.length,
 server_p50_ms:percentile(server,.5),server_p95_ms:percentile(server,.95),server_n:server.length,
 measured_tokens:usage.length?usage.reduce((n,r)=>n+r.usage.total_tokens,0):null,token_n:usage.length,
 known_call_tokens:partialTokens.length?partialTokens.reduce((n,r)=>n+r.partial.tokens,0):null,known_token_calls:partialTokens.reduce((n,r)=>n+r.partial.token_calls,0),
 known_call_cost_usd:partialCosts.length?partialCosts.reduce((n,r)=>n+r.partial.cost_usd,0)/partialCosts.length:null,known_cost_requests:partialCosts.length,
 average_estimated_cost_usd:costs.length?costs.reduce((n,r)=>n+r.estimated_cost_usd,0)/costs.length:null,cost_n:costs.length};
}
const rows=[];
const listeners=new Set();
function notify(){for(const listener of listeners){try{listener()}catch{}}}
export function recordMonitoring(data,{clientLatencyMs=null,status='ok'}={}){
 rows.push(sanitizeMonitoring(data,clientLatencyMs,status));
 if(rows.length>MAX_MONITOR_ROWS)rows.shift();
 notify();
}
export function getMonitoring(){return rows.map(r=>({...r,usage:{...r.usage},partial:{...r.partial},stages:r.stages.map(x=>({...x})),tools:r.tools.map(x=>({...x}))}))}
export function clearMonitoring(){rows.length=0;notify()}
export function onMonitoringChange(listener){listeners.add(listener);return()=>listeners.delete(listener)}
