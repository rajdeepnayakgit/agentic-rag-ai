/** Fetch and parse under one bounded deadline. Abort the actual fetch on a
 * timeout/cancel and settle even when an implementation ignores AbortSignal.
 * No retries, no parallel calls, no late response can escape this race. */
export function boundedRequest(url,options={}, {timeoutMs=45000,fetchImpl=globalThis.fetch}={}){
 const external=options.signal,controller=new AbortController();
 const errorFor=code=>Object.assign(new Error(code==='timeout'?'The service did not respond in time. Please retry.':'Request cancelled.'),{code});
 if(external?.aborted)return Promise.reject(errorFor('cancelled'));
 let rejectGate,done=false;
 const gate=new Promise((_,reject)=>{rejectGate=reject});
 const stop=code=>{
  if(done)return;
  const error=errorFor(code);rejectGate(error);
  controller.abort(error);
 };
 const cancel=()=>stop('cancelled');
 external?.addEventListener('abort',cancel,{once:true});
 const timer=setTimeout(()=>stop('timeout'),timeoutMs);
 const operation=async()=>{
  const r=await fetchImpl(url,{...options,signal:controller.signal});
  const data=await r.json();
  if(!r.ok)throw Error(typeof data?.detail==='string'?data.detail:'Request failed');
  return data;
 };
 return Promise.race([operation(),gate]).finally(()=>{
  done=true;clearTimeout(timer);external?.removeEventListener('abort',cancel);
 });
}
