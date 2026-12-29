import {getMonitoring,clearMonitoring,onMonitoringChange,summarizeMonitoring} from './monitoring.mjs';
const $=id=>document.getElementById(id);
const create=(type,text,cls)=>{const e=document.createElement(type);if(text!==undefined)e.textContent=String(text);if(cls)e.className=cls;return e};
const finite=v=>typeof v==='number'&&Number.isFinite(v)&&v>=0;
const count=v=>Number.isSafeInteger(v)&&v>=0?v.toLocaleString('en-IN'):'N/A';
const percent=v=>finite(v)&&v<=1?(100*v).toFixed(1)+'%':'N/A';
const decimal=v=>finite(v)&&v<=1?v.toFixed(3):'N/A';
const duration=v=>finite(v)?(v>=1000?(v/1000).toFixed(2)+' s':v.toFixed(1)+' ms'):'N/A';
const cost=v=>finite(v)?(v===0?'$0.000000':v<.000001?'< $0.000001':'$'+v.toFixed(6)):'N/A';
const text=(v,limit=600)=>typeof v==='string'?v.slice(0,limit):'';
function kpi(label,value,note){const tile=create('div',undefined,'eval-kpi');tile.append(create('span',label,'kpi-label'),create('strong',value,'kpi-value'+(String(value).includes('$')?' money-value':'')));if(note)tile.append(create('small',note));return tile}
function metric(v,format=percent){const cell=create('td',format(v));if(finite(v)&&v<=1){const bar=create('meter');bar.min=0;bar.max=1;bar.value=v;bar.setAttribute('aria-label',format(v));cell.append(bar)}return cell}
function renderBenchmark(report){
 if(!report||!Array.isArray(report.modes)||!report.dataset||!report.modes.length)throw Error('Malformed benchmark');
 $('benchBadge').textContent='Published benchmark';
 $('benchmarkMethod').textContent=text(report.methodology,2200)||'Fixed evaluation dataset; model provenance is labeled in every row.';
 const d=report.dataset;
 $('datasetSummary').replaceChildren(kpi('Questions',count(d.total),'Fixed corpus'),kpi('English',count(d.english),'Question language'),kpi('Hindi',count(d.hindi),'Question language'),kpi('Cross-language',count(d.cross_language),'Cross-language retrieval'),kpi('Unanswerable',count(d.unanswerable),'Insufficient-evidence cases'),kpi('Adversarial',count(d.adversarial),'Injection / adversarial cases'));
 const rows=report.modes.slice(0,20).map(mode=>{const row=create('tr'),name=create('th',text(mode.label,100)||'Retrieval method');name.scope='row';name.append(create('small',text(mode.model_kind,240)||'Provenance not reported'));row.append(name,metric(mode.hit_rate_at_5),metric(mode.recall_at_5),metric(mode.mrr,decimal),create('td',duration(mode.p50_latency_ms)),create('td',duration(mode.p95_latency_ms)));return row});
 $('retrievalRows').replaceChildren(...rows);
 $('benchmarkNote').textContent='Retrieval quality is computed on the fixed evaluation set, not on your uploads. Timings refer to the benchmark environment and are not live service estimates. '+text(report.latency_note,600);
 const q=report.quality||{},qFields=[['Faithfulness','answer_faithfulness'],['Relevance','answer_relevance'],['Citation accuracy','citation_accuracy'],['Hallucination rate','hallucination_rate'],['Refusal rate','refusal_rate']];
 const val=k=>finite(q[k])?q[k]:q[k]?.rate;
 $('qualityMetrics').replaceChildren(...qFields.map(([label,key])=>kpi(label,percent(val(key)),text(q[key]?.provenance??q.model_kind??q.provenance,100)||'Benchmark')));
 $('qualityNote').textContent=(text(q.methodology??q.provenance??q.model_kind,1800)||'Quality metrics unavailable unless results have explicit provenance. Passing a mocked judge does not establish live LLM quality.');
 if(report.live&&typeof report.live==='object'){
   const l=report.live,n=l.total??l.n,parts=[];
   if(Number.isSafeInteger(n))parts.push('Completed: '+count(l.available??n)+' / '+count(n));
   for(const [label,key] of qFields)if(finite(l[key]))parts.push(label+': '+percent(l[key]));
   for(const [label,key] of [['P50','p50_latency_ms'],['P95','p95_latency_ms']])if(finite(l[key]))parts.push(label+': '+duration(l[key]));
   if(finite(l.average_total_tokens))parts.push('Avg. full reported tokens: '+l.average_total_tokens.toFixed(1)+' ('+count(l.token_measurement_n)+' requests)');
   else parts.push('Full token usage: N/A');
   if(finite(l.estimated_cost_per_query_usd))parts.push('Avg. full estimated cost: '+cost(l.estimated_cost_per_query_usd)+' ('+count(l.cost_measurement_n)+' requests)');
   else parts.push('Full estimated cost: N/A');
   if(finite(l.avg_known_call_tokens_per_query))parts.push('Avg. reported call subtotal: '+l.avg_known_call_tokens_per_query.toFixed(1)+' tokens ('+count(l.known_token_requests)+' requests; partial)');
   if(finite(l.avg_known_call_cost_per_query_usd))parts.push('Avg. known cost subtotal: '+cost(l.avg_known_call_cost_per_query_usd)+' ('+count(l.known_cost_requests)+' requests; partial, not billed cost)');
   const detail=text(l.methodology??l.provenance,1200);
   $('liveBenchmark').hidden=false;$('liveBenchmark').textContent='Separate live evaluation sample — '+(parts.join(' · ')||'See benchmark methodology.')+(detail?'\n'+detail:'');
 }else{$('liveBenchmark').hidden=true;$('liveBenchmark').textContent=''}
}
let loaded=false,loading=false;
async function loadBenchmark(){
 if(loaded||loading)return;loading=true;$('benchBadge').textContent='Loading report…';
 try{
  // Public same-origin static results, no AI request or user data.
  const res=await fetch('/static/benchmark-results.json',{cache:'no-cache'});
  if(!res.ok)throw Error('Benchmark unavailable');
  renderBenchmark(await res.json());loaded=true;
 }catch{
  $('benchBadge').textContent='Report unavailable';
  const row=create('tr'),cell=create('td','Published results could not be loaded. Reopen this view to retry; unmeasured values are not substituted.');cell.colSpan=6;row.append(cell);$('retrievalRows').replaceChildren(row);
  $('qualityMetrics').replaceChildren(kpi('Answer quality','N/A','Report not loaded'));
 }finally{loading=false}
}
function renderLive(){
 const rows=getMonitoring(),s=summarizeMonitoring(rows);
 $('liveMetrics').replaceChildren(kpi('Requests',count(s.requests),'Last 50 submitted asks'),kpi('P50 end-to-end',duration(s.client_p50_ms),s.client_n+' measured attempts'),
 kpi('P95 end-to-end',duration(s.client_p95_ms),s.client_n+' measured attempts'),
 kpi('P95 server',duration(s.server_p95_ms),s.server_n+' reported responses'),
 kpi('Request failures',s.requests?percent(s.errors/s.requests):'N/A',s.errors+' errors/timeouts · '+s.cancelled+' cancelled'),
 kpi('Reported tokens',count(s.measured_tokens),s.token_n+' / '+s.returned+' complete responses'),
 kpi('Known call tokens',count(s.known_call_tokens),s.known_token_calls+' AI calls; partial subtotal'),
 kpi('Known call cost / query',cost(s.known_call_cost_usd),s.known_cost_requests+' requests; partial subtotal'),
 kpi('Estimated cost / query',cost(s.average_estimated_cost_usd),s.cost_n+' / '+s.returned+' responses measured'));
 if(!rows.length){$('latencyHistory').replaceChildren(create('p','No request timings yet. Ask a question in the knowledge workspace.'));$('toolHistory').replaceChildren(create('p','No tool execution traces yet.'));return}
 const latest=rows.slice(-10).reverse(),max=Math.max(1,...latest.map(r=>r.client_latency_ms??0));
 $('latencyHistory').replaceChildren(...latest.map((r,i)=>{const row=create('div',undefined,'latency-row'),bar=create('meter');bar.min=0;bar.max=max;bar.value=r.client_latency_ms??0;bar.setAttribute('aria-label',r.client_latency_ms===null?'Not measured':duration(r.client_latency_ms));row.append(create('span','#'+(rows.length-i)+' '+r.status),bar,create('strong',duration(r.client_latency_ms)));return row}));
 $('toolHistory').replaceChildren(...latest.map((r,i)=>{const card=create('div',undefined,'trace-card'),head=create('div',undefined,'trace-head');head.append(create('span','Request #'+(rows.length-i)+' · '+r.status),create('span',duration(r.client_latency_ms)));card.append(head);
 if(r.tools.length){const ol=create('ol');for(const t of r.tools)ol.append(create('li',t.name.replaceAll('_',' ')+' · '+t.status.replaceAll('_',' ')+(t.results!==null?' · '+t.results+' result(s)':'')+(t.latency_ms!==null?' · '+duration(t.latency_ms):'')));card.append(ol)}
 else card.append(create('p','No completed tool trace reported.'));
 if(r.stages.length)card.append(create('div','Stages: '+r.stages.map(t=>t.name.replaceAll('_',' ')+(t.latency_ms===null?'':' '+duration(t.latency_ms))).join(' → '),'trace-stages'));
 return card}));
}
function show(view){
 const evalView=view==='evaluation';
 $('knowledgeWorkspace').hidden=evalView;$('evaluationDashboard').hidden=!evalView;
 $('workspaceTab').setAttribute('aria-pressed',String(!evalView));$('evaluationTab').setAttribute('aria-pressed',String(evalView));
 if(evalView){renderLive();loadBenchmark();$('evaluationTitle').focus({preventScroll:true})}
}
$('workspaceTab').addEventListener('click',()=>show('workspace'));
$('evaluationTab').addEventListener('click',()=>show('evaluation'));
$('clearMonitoring').addEventListener('click',clearMonitoring);
onMonitoringChange(()=>{if(!$('evaluationDashboard').hidden)renderLive()});
renderLive();
