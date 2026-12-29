// Request-local, metadata-only instrumentation. No persistence, no question or PDF text.
// Published token rate equivalents as of 2026-12-29:
// https://developers.cloudflare.com/workers-ai/platform/pricing/
// Model pages: bge-small-en-v1.5, bge-m3, bge-reranker-base, gpt-oss-20b.
// These are theoretical list-value USD estimates, not a bill or Free-plan charge.
export const MODEL_PRICES=Object.freeze({
 '@cf/baai/bge-small-en-v1.5':{input:.0202,output:0},
 '@cf/baai/bge-m3':{input:.0118,output:0},
 '@cf/baai/bge-reranker-base':{input:.00311,output:0},
 '@cf/openai/gpt-oss-20b':{input:.20,output:.30},
});
const ms=(n)=>Math.max(0,Math.round(n*1000)/1000);
const token=n=>Number.isSafeInteger(n)&&n>=0?n:null;
function reportedUsage(result,model){
 const u=result?.usage??result?.result?.usage;
 if(!u||typeof u!=='object')return {input_tokens:null,output_tokens:null,total_tokens:null};
 let input=token(u.prompt_tokens??u.input_tokens);
 let output=token(u.completion_tokens??u.output_tokens);
 let total=token(u.total_tokens);
 // Input-only embedding/rerank calls cannot generate output tokens.
 if(model!=='@cf/openai/gpt-oss-20b'&&input!==null&&output===null)output=0;
 if(total===null&&input!==null&&output!==null)total=input+output;
 if(input!==null&&output!==null&&total!==null&&total!==input+output)
  return {input_tokens:null,output_tokens:null,total_tokens:null};
 return {input_tokens:input,output_tokens:output,total_tokens:total};
}
const stageOf=(model,args)=>{
 if(model.includes('reranker'))return 'reranker';
 if(model.includes('bge-'))return 'embedding';
 const system=args?.messages?.[0]?.content;
 if(typeof system==='string'&&system.startsWith('Choose read-only retrieval tools'))return 'planner';
 if(typeof system==='string'&&system.startsWith('You are a strict evidence entailment reviewer'))return 'grounding';
 return 'answer';
};
export function createTelemetry(env){
 const start=performance.now(),calls=[],stages=[];
 let retrieval=null;
 let guardrail={blocked_query:false,quarantined_passages:0};
 const stage=(name,elapsed,status='ok')=>stages.push({name,latency_ms:ms(elapsed),status});
 const ai=env?.AI&&{
  run:async(model,args)=>{
   const at=performance.now(),name=stageOf(model,args);
   let status='error',usage={input_tokens:null,output_tokens:null,total_tokens:null},cost=null;
   try{
    const out=await env.AI.run(model,args);
    status='ok';usage=reportedUsage(out,model);
    const p=MODEL_PRICES[model];
    if(p&&usage.input_tokens!==null&&usage.output_tokens!==null)cost=(p.input*usage.input_tokens+p.output*usage.output_tokens)/1e6;
    return out;
   }finally{
    const latency=ms(performance.now()-at);
    calls.push({stage:name,model,status,latency_ms:latency,...usage,estimated_cost_usd:cost});
    stage(name,latency,status);
   }
  }
 };
 const result=()=>{
  const inputComplete=calls.every(c=>c.status==='ok'&&c.input_tokens!==null);
  const outputComplete=calls.every(c=>c.status==='ok'&&c.output_tokens!==null);
  const totalComplete=calls.every(c=>c.status==='ok'&&c.total_tokens!==null);
  const costsComplete=calls.every(c=>c.status==='ok'&&c.estimated_cost_usd!==null);
  const sum=k=>calls.reduce((s,c)=>s+c[k],0);
  return {latency_ms:ms(performance.now()-start),stages:[...stages],calls:[...calls],usage:{
   input_tokens:inputComplete?sum('input_tokens'):null,
   output_tokens:outputComplete?sum('output_tokens'):null,
   total_tokens:totalComplete?sum('total_tokens'):null,
   complete:inputComplete&&outputComplete&&totalComplete
  },estimated_cost_usd:costsComplete?sum('estimated_cost_usd'):null,
  cost_basis:'Cloudflare published token-equivalent model rates (2026-12-29), only provider-reported usage; not actual billed cost. Free-tier requests may be free. Missing usage = unavailable.',
  retrieval,guardrail};
 };
 return {env:{AI:ai},stage,result,setRetrieval:r=>{retrieval=r},setGuardrail:g=>{guardrail={...guardrail,...g}}};
}
