# Agentic RAG AI

Evidence-first AI knowledge assistant by Rajdeep Nayak. A separate portfolio project, not the previously submitted Langflow assignment.

## Current implementation

- FastAPI and responsive HTML/CSS/JavaScript chat interface.
- PDF text extraction by page, bounded chunks, session-isolated temporary storage. Arbitrary uploads disabled by default; a fictional sample is ready to query.
- Lexical retrieval, optional Cloudflare BGE semantic embeddings, automatic routing based on question freshness or retrieval results, optional Tavily web search with explicit consent.
- Optional Cloudflare Workers AI GPT-OSS 20B generation; exact evidence-quote and citation-ID validation. This is citation consistency checking, not independent fact-checking or guaranteed factual correctness.
- Without model credentials, displays retrieved passages and clearly labels them as a retrieval preview. It does not simulate AI-generated answers.

## Run locally

```sh
python -m venv .venv
# Activate the environment on your operating system.
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```
Open http://127.0.0.1:8000. Set server environment variables from `.env.example` before starting. Never commit live tokens. Configure Workers AI with a verified Free account and scoped API token, and optionally Tavily Free. Enable `ALLOW_UPLOADS=true` only in a controlled environment until upload hardening is complete; do not submit sensitive or confidential PDFs. Search requests send the question to Tavily, not retrieved text; configured AI inference receives retrieved excerpts. Sessions expire after 30 minutes idle; restarts clear them. The app uses a conservative in-process request budget, not durable quota enforcement. Free providers have limits and may be unavailable.

## Test

```sh
pip install reportlab
python -m unittest discover -s tests -v
```
Six local tests cover page retrieval, missing context, session isolation, upload default, citation validation with mocked model responses, and web consent. The external inference and public hosting are not yet verified. Before enabling public uploads, test provider privacy settings, robust parser time/memory isolation, rate limiting under load, and signed-out session separation.

## Deployment candidate

Render Free web service: `pip install -r requirements.txt`; start `uvicorn main:app --host 0.0.0.0 --port $PORT`; health check `/health`. Keep secrets in server environment settings. The free service may sleep and lose in-memory sessions. Check the actual plan and account before deployment. No paid service is required by this source code.

Reference: [Workers AI](https://developers.cloudflare.com/workers-ai/), [Render FastAPI](https://render.com/docs/deploy-fastapi), [Tavily](https://docs.tavily.com/).
