import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {sanitizeMonitoring,summarizeMonitoring,percentile,recordMonitoring,getMonitoring,clearMonitoring,MAX_MONITOR_ROWS,onMonitoringChange} from './public/static/monitoring.mjs';
test('session telemetry strips private content and arbitrary model/tool strings',()=>{
 const secret='SENSITIVE STRING';
 const row=sanitizeMonitoring({answer:secret,question:secret,documents:[secret],citations:[{text:secret}],mode:secret,planner:secret,
 tool_calls:[{name:'document_search',status:'ok',results:3,query:secret},{name:secret,status:secret,result_count:2}],
 telemetry:{latency_ms:15,usage:{input_tokens:12,output_tokens:3,total_tokens:15,complete:true,question:secret},estimated_cost_usd:.0001,cost_basis:secret,stages:[{name:'embedding',latency_ms:4,trace:secret,status:'ok'},{stage:secret,latency_ms:5}],calls:[{model:secret}]}},20);
 assert.equal(JSON.stringify(row).includes(secret),false);assert.equal(row.tools[0].name,'document_search');assert.equal(row.tools[1].name,'other');
 assert.equal(row.usage.total_tokens,15);assert.equal(row.server_latency_ms,15);assert.equal(row.estimated_cost_usd,.0001);
});
test('unavailable usage and cost remain null and are not treated as zero',()=>{
 const row=sanitizeMonitoring({telemetry:{latency_ms:8,usage:{total_tokens:55,complete:false},estimated_cost_usd:null}},11);
 const missing=sanitizeMonitoring(null,20,'timeout');
 const s=summarizeMonitoring([row,missing]);
 assert.equal(s.measured_tokens,null);assert.equal(s.average_estimated_cost_usd,null);assert.equal(s.token_n,0);assert.equal(s.cost_n,0);assert.equal(s.errors,1);assert.equal(s.client_p95_ms,20);
});
test('real measured zero cost is distinguished from missing estimates',()=>{
 const a=sanitizeMonitoring({telemetry:{usage:{total_tokens:12,complete:true},estimated_cost_usd:0}},5),b=sanitizeMonitoring({telemetry:{usage:{total_tokens:18,complete:true},estimated_cost_usd:null}},10);
 const s=summarizeMonitoring([a,b]);assert.equal(s.measured_tokens,30);assert.equal(s.token_n,2);assert.equal(s.average_estimated_cost_usd,0);assert.equal(s.cost_n,1);assert.equal(s.server_p95_ms,null);
});
test('invalid numeric values and unbounded traces are rejected or capped',()=>{
 const row=sanitizeMonitoring({telemetry:{latency_ms:NaN,usage:{total_tokens:-1,complete:true},estimated_cost_usd:Infinity,stages:Array(40).fill({name:'grounding',latency_ms:20})},tool_calls:Array(32).fill({name:'wikipedia_search',results:1})},-4);
 assert.equal(row.client_latency_ms,null);assert.equal(row.server_latency_ms,null);assert.equal(row.usage.complete,false);assert.equal(row.estimated_cost_usd,null);assert.equal(row.stages.length,18);assert.equal(row.tools.length,12);
});
test('bounded ring memory, snapshots are detached, clear emits change',()=>{
 clearMonitoring();let changes=0;const unsubscribe=onMonitoringChange(()=>changes++);
 for(let i=0;i<MAX_MONITOR_ROWS+6;i++)recordMonitoring(null,{clientLatencyMs:i,status:'cancelled'});
 const r=getMonitoring();assert.equal(r.length,MAX_MONITOR_ROWS);assert.equal(r[0].client_latency_ms,6);
 r[0].usage.total_tokens=11;r[0].stages.push({name:'bad'});assert.equal(getMonitoring()[0].usage.total_tokens,null);assert.deepEqual(getMonitoring()[0].stages,[]);
 clearMonitoring();assert.equal(getMonitoring().length,0);assert.equal(changes,MAX_MONITOR_ROWS+7);unsubscribe();
});
test('nearest-rank percentiles keep null samples unavailable',()=>{
 assert.equal(percentile([],0.95),null);assert.equal(percentile([null,10,20,30,40],0.5),20);assert.equal(percentile([10,20,30,40],0.95),40);
});
test('evaluation dashboard uses same-origin public benchmark, no storage or sensitive requests, and CSS-native charts',()=>{
 const html=readFileSync(new URL('./public/index.html',import.meta.url),'utf8'),js=readFileSync(new URL('./public/static/evaluation.mjs',import.meta.url),'utf8'),css=readFileSync(new URL('./public/static/evaluation.css',import.meta.url),'utf8');
 assert.match(html,/id="evaluationDashboard"[^>]* hidden/);assert.match(html,/id="clearMonitoring"/);assert.match(html,/Retrieval comparison/);assert.match(js,/fetch\('\/static\/benchmark-results.json'/);assert.doesNotMatch(js,/localStorage|sessionStorage|\/api\/ask|innerHTML|style\./);assert.match(js,/create\('meter'\)/);assert.match(css,/prefers-reduced-motion/);
});

test('evaluation UI switches views, loads report once, and shows N/A for missing measurements',async()=>{
 const oldDocument=globalThis.document,oldFetch=globalThis.fetch,ids=new Map();
 class Element{constructor(tag='div'){this.tag=tag;this.hidden=false;this.children=[];this.attrs={};this.events={};this.textContent=''}
 append(...nodes){this.children.push(...nodes)}replaceChildren(...nodes){this.children=nodes}setAttribute(k,v){this.attrs[k]=v}addEventListener(k,fn){this.events[k]=fn}focus(){this.focused=true}}
 const node=id=>{if(!ids.has(id))ids.set(id,new Element());return ids.get(id)};
 let loads=0;
 globalThis.document={getElementById:node,createElement:tag=>new Element(tag)};
 globalThis.fetch=async(path,options)=>{assert.equal(path,'/static/benchmark-results.json');assert.equal(options.cache,'no-cache');loads++;return {ok:true,json:async()=>({dataset:{total:100,english:50,hindi:50,unanswerable:20,cross_language:10,adversarial:10},modes:[{label:'Test fixture',model_kind:'Mocked fixture, not live',hit_rate_at_5:.8,recall_at_5:.7,mrr:.6,p50_latency_ms:null,p95_latency_ms:null}],quality:{answer_faithfulness:null,model_kind:'Mocked fixture'},methodology:'Synthetic unit test fixture only',live:null})}};
 try{
  await import('./public/static/evaluation.mjs?render-test');
  node('evaluationTab').events.click();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(node('knowledgeWorkspace').hidden,true);assert.equal(node('evaluationDashboard').hidden,false);assert.equal(node('evaluationTab').attrs['aria-pressed'],'true');assert.equal(node('evaluationTitle').focused,true);assert.equal(loads,1);
  const row=node('retrievalRows').children[0];assert.equal(row.children[0].children[0].textContent,'Mocked fixture, not live');assert.equal(row.children[1].textContent,'80.0%');assert.equal(row.children[4].textContent,'N/A');
  assert.equal(node('qualityMetrics').children[0].children[1].textContent,'N/A');assert.equal(node('qualityMetrics').children[0].children[2].textContent,'Mocked fixture');
  recordMonitoring({telemetry:{latency_ms:20,usage:{total_tokens:null,complete:false}},tool_calls:[{name:'document_search',status:'ok',results:2}]},{clientLatencyMs:50});
  assert.equal(node('liveMetrics').children[0].children[1].textContent,'1');assert.equal(node('liveMetrics').children[2].children[1].textContent,'50.0 ms');assert.equal(node('liveMetrics').children.at(-1).children[1].textContent,'N/A');
  node('clearMonitoring').events.click();assert.equal(node('liveMetrics').children[0].children[1].textContent,'0');
  node('workspaceTab').events.click();assert.equal(node('knowledgeWorkspace').hidden,false);assert.equal(node('evaluationDashboard').hidden,true);node('evaluationTab').events.click();assert.equal(loads,1);
 }finally{globalThis.document=oldDocument;globalThis.fetch=oldFetch}
});
test('partial provider usage is labeled and does not masquerade as complete cost',()=>{
 const r=sanitizeMonitoring({telemetry:{usage:{complete:false},calls:[{stage:'embedding',status:'ok',total_tokens:null},{stage:'answer',status:'ok',total_tokens:150,estimated_cost_usd:.00004}]}},90);
 const s=summarizeMonitoring([r]);assert.equal(s.measured_tokens,null);assert.equal(s.known_call_tokens,150);assert.equal(s.known_token_calls,1);assert.equal(s.known_call_cost_usd,.00004);assert.equal(s.average_estimated_cost_usd,null);
});
