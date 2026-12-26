# Agentic RAG AI

Evidence-first AI knowledge assistant by Rajdeep Nayak.

## Live portfolio demo

[Open Agentic RAG AI](https://agentic-rag-ai.rajdeepnayak201.workers.dev/).

Try the bundled **Cedar Lab** example: choose Document only and ask "What time does Cedar Lab open on Saturdays?" (expected: 09:30, page 1). Ask "What is the entry fee?" (expected: insufficient evidence). If AI is unavailable, retrieval fallback is labeled honestly.

To test PDF upload, download [fictional Maple Observatory PDF](examples/maple-observatory.pdf), wait for automatic local loading, permit selected excerpts to be processed by AI, and ask:
- "What time does Maple Observatory open on Mondays?" Expected: 18:15, page 1.
- "Do I need to reserve a ticket?" Expected: yes, page 2.
- "How much does admission cost?" Expected: insufficient evidence.

### Cloudflare upgrade architecture

- Browser: choosing a PDF automatically starts local parsing and immediately clears the previous document and consent. If loading fails, asking stays disabled until retry or explicit sample restore. PDF.js local parsing, candidate budget of 24 passages; longer PDFs use 16 keyword-prioritized passages plus eight distributed remaining passages.
- Worker: BM25 lexical retrieval and semantic cosine matching independently rank all selected candidates. Reciprocal rank fusion combines rankings; an embedding failure falls back to BM25.
- Auto mode prioritizes the uploaded PDF, with first-page context for name questions. Web search with a PDF loaded requires an explicit web request or Web only mode, plus consent. With no upload, the bundled example supports automatic routing. Auto planning (only with explicit web consent): a structured AI planner selects from two read-only tools, document search and Wikipedia. The caller uses server-owned arguments; the planner cannot supply URLs or document text to Wikipedia. Source overrides and strict boolean consent are checked server-side. Tool name, status and result count are shown; deterministic routing is the fallback. This is structured model-driven tool dispatch, not an assertion of native provider function calling.
- Security safeguards: strict JSON and explicit boolean consent, bounded request bytes and passage metadata, same-origin requests, fail-closed rate limiting, strict citations and Wikipedia source URLs, no PDF excerpts sent for explicit web requests, browser-local parsing with file signature, page and time limits, and safe text-only rendering. The public demo has no user authentication and citation matching does not establish answer truth or eliminate prompt injection; avoid sensitive files.
- Evaluation: `npm test` (regression suite) and `npm run eval` (deterministic offline retrieval, routing, grounding and privacy suite). Mocked model/embedding/Wikipedia outputs test the actual Worker request handler; they are not live accuracy measurements.

## Local FastAPI alternative (older implementation)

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

## Cloudflare deployment (no card alternative)

The same repository also contains a Cloudflare-native implementation. Run `npm install`, `npm run build` and `npm test`. Deploy via Cloudflare Workers Builds (`npm run deploy`) using `wrangler.jsonc`; built-in Workers AI and rate-limit bindings avoid storing an AI token. The browser extracts text with PDF.js locally, and sends only short ranked passages with explicit consent per document. The source PDF is not uploaded or stored. The current demo limits PDFs to 3 MB / 25 pages, processes up to 60 passages in the browser, and sends up to 24 selected passages per question. Scanned/encrypted PDFs are not supported. The web tool searches English Wikipedia only; it is not a general web engine and cannot guarantee recent facts. It requires checkbox consent. Model citations are checked against verbatim excerpts, not independently fact-checked. The Worker regression and evaluation suites run offline; verify hosted inference separately after deployment. Keep the Cloudflare account on Workers Free; no paid plans or API tokens are needed for the intended Worker binding.
