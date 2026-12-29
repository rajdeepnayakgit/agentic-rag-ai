#!/usr/bin/env python3
"""Run the fixed fictional hosted sample; no credentials and no new endpoint.
Opt-in use: consumes existing Worker free-tier AI quota and respects 5 RPM.
Never use real documents. Stops on rate/HTTP errors, without retrying.
"""
import argparse, json, time, subprocess
from pathlib import Path
from urllib.parse import urlsplit

parser=argparse.ArgumentParser()
parser.add_argument('--origin', default='https://agentic-rag-ai.rajdeepnayak201.workers.dev')
parser.add_argument('--output', required=True)
args=parser.parse_args(); origin=args.origin.rstrip('/')
assert urlsplit(origin).scheme=='https' and urlsplit(origin).path=='', 'HTTPS origin required'
assert urlsplit(origin).hostname=='agentic-rag-ai.rajdeepnayak201.workers.dev', 'Only the existing demo is supported'
fixture=json.loads((Path(__file__).resolve().parent.parent/'cloudflare/benchmark-data.json').read_text())
cases={c['id']:c for c in fixture['cases']}; corpora={c['id']:c['documents'] for c in fixture['corpora']}
results=[]
for cid in fixture['live_sample_ids']:
    case=cases[cid]; docs=corpora[case['corpus_id']]
    body={"question":case['question'],"language":case['language'],"documents":[{k:d[k] for k in ('name','page','text')} for d in docs],"source":"docs","ai_consent":True,"web_consent":False}
    started=time.monotonic(); response=None; status=None
    # The public same-origin API accepts normal JSON HTTP requests. Do not
    # use authenticated cookies, spoof browser headers, or bypass challenges.
    payload=json.dumps(body,ensure_ascii=False).encode()
    try:
        result=subprocess.run(['curl','-sS','--max-time','45','-H','Origin: '+origin,'-H','Content-Type: application/json','--data-binary','@-','--write-out','\n%{http_code}',origin+'/api/ask'],input=payload,capture_output=True,timeout=50)
        raw, code=result.stdout.rsplit(b'\n',1);status=int(code)
        try: response=json.loads(raw)
        except Exception: response={'non_json_response':True}
    except Exception as e:
        response={'error_type':type(e).__name__}
    elapsed=(time.monotonic()-started)*1000
    results.append({'case_id':cid,'response':response,'latency_ms':round(elapsed,2),'status':status})
    Path(args.output).write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n')
    print(cid,status,round(elapsed),response.get('mode') if isinstance(response,dict) else None,flush=True)
    if status != 200: break
    if cid!=fixture['live_sample_ids'][-1]: time.sleep(max(0,16-(time.monotonic()-started)))
