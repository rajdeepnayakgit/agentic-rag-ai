# Agentic RAG AI by Rajdeep Nayak

Evidence-first bilingual AI voice and PDF knowledge assistant by Rajdeep Nayak.

## Live portfolio demo

[Open Agentic RAG AI](https://agentic-rag-ai.rajdeepnayak201.workers.dev/).

Try the bundled **Cedar Lab** example: choose Document only, allow AI processing, and ask "What time does Cedar Lab open on Saturdays?" (expected: 09:30, page 1). Ask "What is the entry fee?" (expected: insufficient evidence). If AI is unavailable, retrieval fallback is labeled honestly.

To test PDF upload, download [fictional Maple Observatory PDF](examples/maple-observatory.pdf), wait for automatic local loading, permit selected excerpts to be processed by AI, and ask:
- "What time does Maple Observatory open on Mondays?" Expected: 18:15, page 1.
- "Do I need to reserve a ticket?" Expected: yes, page 2.
- "How much does admission cost?" Expected: insufficient evidence.

For general questions such as “What is this PDF about?”, “whats this is about?”, or “इसका सारांश बताओ”, the uploaded-document overview route selects representative page excerpts without requiring topical keywords. The summary is grounded in selected excerpts and is not an exhaustive summary of every page. Consent, evidence quotes and grounding review still apply. If generation fails, a clearly labeled extractive overview can show the exact document purpose statement, without claiming AI-generated verification or inventing a translation. It excludes nearby contact headers and retains the source page. If no explicit purpose can be identified, the normal retrieval fallback remains. For company/project-name questions, an unambiguous explicitly stated name can also be returned as an exact, labeled source quote if AI generation fails; ambiguous names are not guessed.

## Browser-local OCR (scanned and image-heavy PDFs)

Automatic OCR checks pages with sparse machine-readable text, including image-based badges that contain only a verification URL. Choose **Read image text on all pages** before uploading or use Retry to scan mixed content; turn OCR off for text-only parsing. English, Hindi and combined recognition options use pinned Tesseract.js and same-origin language/core files. Only local page canvases enter the OCR worker; no images, full PDFs or audio are uploaded by the OCR function. The AI consent checkbox is still required before selected text excerpts leave the browser. OCR text is explicitly labeled in citations and may contain recognition mistakes. The browser reads up to five image pages per PDF (distributed across the document, max 3 MB / 25 PDF pages); other pages may remain unreadable, and processing is time/pixel bounded. First use downloads the self-hosted language and WebAssembly files, with no paid OCR service. The Content Security Policy allows WebAssembly compilation only, not arbitrary script evaluation.

Broad questions such as “What is this?” or “give me the important poits” route to representative excerpts. Key-points requests can produce a short cited summary, or exact source bullets labeled as extractive if AI generation or review fails. The app never infers a certificate title solely from its filename or claims to verify the badge's authenticity.

## Bilingual voice assistant

- Select **English (India)** or **हिन्दी (Hindi)** for recognition, generated answers, and speech playback.
- Check the separate **browser voice processing consent**, then press the microphone. The browser requests microphone permission when required. Interim and final transcripts appear in the editable question field; nothing is sent automatically. Edit, then press **Ask**.
- Spoken replies are optional. With voice consent and **Speak answers aloud** selected, verified answers and honest refusal/fallback messages can be read in the chosen language. **Stop voice** cancels recognition or speech immediately; pressing the mic during playback interrupts speech and starts a fresh dictated question. The per-answer **Play answer** button retries playback after browser autoplay restrictions.
- PDF parsing and document consent are unchanged. New PDFs automatically clear stale document context and web/AI consent. Questions can cross languages: Hindi input or Hindi evidence uses the existing Workers AI binding with multilingual `@cf/baai/bge-m3`; English-only requests retain BGE small. English and Hindi routing guards use the same language helper on the client and server.
- Citations display the exact PDF source page and highlight a verbatim matching quotation within a short excerpt. Retrieved-but-unverified fallback passages are labeled separately. Highlighting is in the evidence card, not a coordinate overlay on the original PDF. The model must refuse when evidence is insufficient. A deterministic numeric consistency guard (including equivalent 12/24-hour times and explicit lakh/crore quantity scales) and a bounded second-model entailment review of the exact validated quotes reject contradictory or unsupported answers. The review fails closed; neither review nor quote matching is independent fact-checking or a guarantee of truth.
- UI has an animated microphone, visual activity waveform, listening/processing/speaking status, reduced-motion support and mobile layout. The waveform is state-driven, not a real microphone amplitude meter.

### Voice privacy and limitations

No MediaRecorder, audio storage, audio upload API, paid speech provider, or long-term voice history is added. Browser Web Speech recognition and synthesis may process microphone audio or answer text through the browser/OS vendor's remote service; the application does not control that vendor's retention policies. The separate voice checkbox is required for speech input/output. Voice consent never substitutes for AI or Wikipedia consent. AI consent is mandatory for every submitted question, even sample and Web only modes; the distinct web checkbox is still required for Wikipedia. No PDF excerpts are sent for explicit web-only questions. Microphone is allowed only for this same-origin page; camera/geolocation remain denied, and the current CSP, request-size limits and server-side rate limit remain enabled. The microphone stops on navigation/hidden tabs and does not automatically restart.

Browser support and voice quality vary; Chromium-based browsers may support speech recognition while other browsers or devices may not. Microphone denial, unavailable language voices, no speech, network errors, or blocked autoplay have a text fallback (and manual playback when available). Do not use sensitive PDFs or speak confidential information. This public demo has no user authentication, cannot guarantee model accuracy, and uses free-tier capacity; rate limits can temporarily prevent answers. There is no live telephone service or audio recording.

The interaction pattern (language selection, explicit interruption and stop controls) is adapted from the author’s existing [VOICEAI text-rehearsal project](https://github.com/rajdeepnayakgit/VOICEAI); actual speech input/output uses browser Web Speech APIs, not VOICEAI's simulated script data.

### Cloudflare upgrade architecture

- Browser: choosing a PDF automatically starts local parsing and immediately clears the previous document and consent. If loading fails, asking stays disabled until retry or explicit sample restore. PDF.js local parsing visits every allowed page, retains up to 24,000 text characters per page, warns about clipped or non-readable pages, and ranks all retained chunks locally. The candidate budget is still 24 passages (keyword-prioritized and distributed remaining passages).
- Worker: BM25 lexical retrieval and semantic cosine matching independently rank all selected candidates. Multilingual BGE-M3 is selected only for Hindi text; English-only questions retain BGE small. Reciprocal rank fusion combines rankings; an embedding failure falls back to BM25.
- Auto mode prioritizes the uploaded PDF, with first-page context for name questions. Web search with a PDF loaded requires an explicit web request or Web only mode, plus consent. With no upload, the bundled example supports automatic routing. Auto planning (only with explicit web consent): a structured AI planner selects from two read-only tools, document search and Wikipedia. The caller uses server-owned arguments; the planner cannot supply URLs or document text to Wikipedia. Source overrides and strict boolean consent are checked server-side. Tool name, status and result count are shown; deterministic routing is the fallback. This is structured model-driven tool dispatch, not an assertion of native provider function calling.
- Security safeguards: strict JSON and explicit boolean consent, bounded request bytes and passage metadata, same-origin requests, fail-closed rate limiting, strict citations and Wikipedia source URLs, no PDF excerpts sent for explicit web requests, browser-local parsing with file signature, page and time limits, and safe text-only rendering. The public demo has no user authentication and citation matching and grounding review do not establish answer truth or eliminate prompt injection; avoid sensitive files.
- Evaluation: `npm test` (regression suite) and `npm run eval` (deterministic offline retrieval, routing, grounding and privacy suite). Mocked model/embedding/grounding-review/Wikipedia outputs test the actual Worker request handler; they are not live accuracy measurements. The added bilingual suite includes twelve English/Hindi questions (including cross-language PDF evidence and insufficient-evidence refusals) using deterministic vectors and mocked model output, plus source citation and permissions checks. Voice controller tests simulate permission denial, unsupported engines, live transcription, interruption, stale-event cancellation, and privacy consent; actual native speech depends on the user’s browser and device.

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

The same repository also contains a Cloudflare-native implementation. Run `npm install`, `npm run build` and `npm test`. Deploy via Cloudflare Workers Builds (`npm run deploy`) using `wrangler.jsonc`; built-in Workers AI and rate-limit bindings avoid storing an AI token. The browser extracts text with PDF.js locally, and sends only short ranked passages with explicit consent per document. The source PDF is not uploaded or stored. The current demo limits PDFs to 3 MB / 25 pages, extracts every permitted page locally (up to 24,000 text characters per page, at most 725 overlapping passages across 25 pages), warns if a page is clipped or textless, and sends up to 24 selected passages per question under the existing byte budget. Overview questions reduce their representative passage count evenly across the document to fit the UTF-8 byte budget, retaining the beginning and end instead of silently dropping later Hindi pages. Candidate pruning can still miss relevant passages. Scanned PDFs can use browser-local OCR; encrypted PDFs remain unsupported. The web tool searches English Wikipedia only (including explicitly requested Hindi queries; cross-language search results can be limited); it is not a general web engine and cannot guarantee recent facts. It requires checkbox consent. Model citations are checked against verbatim excerpts, followed by numeric consistency and a bounded semantic grounding review. The review adds one AI inference to supported generated answers, which consumes free-tier quota and can add latency or conservative refusals. These checks do not establish external factual truth. The Worker regression and evaluation suites run offline; verify hosted inference separately after deployment. Keep the Cloudflare account on Workers Free; no paid plans or API tokens are needed for the intended Worker binding.

Voice API references: [MDN Web Speech API](https://developer.mozilla.org/en-US/docs/Web/API/Web_Speech_API), [MDN SpeechRecognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition), [Cloudflare BGE-M3](https://developers.cloudflare.com/workers-ai/models/bge-m3/).

### Spatial workspace refresh

The Cloudflare UI includes a lightweight CSS 3D evidence illustration, layered document and retrieval surfaces, and more tactile controls. The illustration is decorative and clearly represents the workflow, not a live verification claim. Existing PDF, local OCR, bilingual speech and consent behavior remain unchanged. Motion respects the operating system's reduced-motion preference, and responsive layout avoids horizontal overflow.

### Bounded bilingual retrieval and request recovery

Long PDFs are searched locally with exact normalized words and a small, deterministic Hindi/English retrieval vocabulary for common concepts. This improves cross-language preselection before the existing multilingual semantic and citation/grounding checks, without sending more than 24 selected excerpts or exceeding the existing request byte limit. When no topical terms match, candidates are sampled across pages. This is not full translation or full-document semantic search; uncommon phrases may still require asking in the document's language or selecting a smaller PDF section. The UI now reports selected-excerpt coverage for long documents.

Network fetch and JSON parsing share a 45-second deadline (10 seconds for service status). The new Cancel request control aborts the active request, restores controls and discards late/stale responses. No automatic retry, no additional model calls, and no change to user consent, privacy, security, or free-tier services.
