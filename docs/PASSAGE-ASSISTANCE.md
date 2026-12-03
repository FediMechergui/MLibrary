# Passage translation and explanation

Select text in TXT, PDF or EPUB, or review an OCR extraction. After the last selection change and after the finger lifts, the passage editor waits three seconds before opening. Changing or clearing the selection resets the delay. Leaving the reader disposes its selection listeners and pending timer.

The editor offers **Translate** and **Explain meaning**, with English, French and Arabic answer languages. These actions send only the selected passage and book attribution. They do not run automatically after highlighting. The source quote stays intact; a generated answer can be copied or explicitly appended to the note. Long multi-page quotes remain supported, but AI requests accept at most 4,000 characters. Answers are plain text and can be imperfect.

## Service

`netlify/functions/passage-assist.mjs` is a modern Netlify Function at `/api/passage-assist`. The ordinary local API routes to the same request handler for development. Credentials belong in Netlify environment variables, never Git, the web bundle or the APK.

- **Gemini:** set `GEMINI_API_KEY` from a Google AI Studio project with free-tier access. The adapter calls Google's official API, with no search grounding or tools. Its default is `gemini-3.5-flash-lite`.
- **OpenAI:** set `OPENAI_API_KEY`, optionally `OPENAI_BASE_URL`. The official OpenAI SDK runs only on the server. Its default is `gpt-4.1-mini`.

Gemini is selected when its key is present; `READING_AI_PROVIDER=gemini` or `openai` can select explicitly. `READING_AI_MODEL` overrides the selected provider's default. Keep a Gemini project without billing enabled if free-only operation is required; a key alone does not establish the project's billing tier. Provider quotas and regional availability still apply.

The MLibrary production site is explicitly configured with `READING_AI_PROVIDER=gemini`, `READING_AI_MODEL=gemini-3.5-flash-lite` and `GEMINI_API_KEY`, as requested. A dedicated MLibrary project was created in Google AI Studio; its dashboard confirmed the free tier with billing not configured. No payment method or paid plan was enabled. The key is stored only in the production Netlify environment, outside Git, the web bundle and the APK.

Eligible Netlify credit-based accounts can inject OpenAI credentials through AI Gateway. The existing MLibrary account is legacy Free and reports `ai_gateway_available_on_plan=false`. No Netlify plan migration was performed; production uses the separately configured Gemini key. OCR.space continues to handle text recognition and is not used for translation or explanation.

Production uses Gemini 3.5 Flash-Lite, whose [official model page](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite#pricing) confirms free-tier input and output. Live verification on 2 December 2026 covered all six combinations of translation/explanation and English/French/Arabic. French translation, explanation and explicit Add to note passed inside the installed Android app while retaining the original quote. The four English/Arabic production checks took 1.1–2.2 seconds; these are observations, not latency guarantees. The deployed readiness check reports `available=true`.

No retries automatically repeat an inference. Provider calls have a 22-second timeout and are cancelled when the request disconnects where the hosting runtime supports it. Closing the editor or changing its passage/language cancels the client request and ignores any late response.

To bound provider usage, the service reserves at most **30 requests per UTC day** and **200 per UTC month** across the app. `READING_AI_DAILY_LIMIT` and `READING_AI_MONTHLY_LIMIT` can adjust these caps; `READING_AI_ENABLED=false` disables the service. Failed provider calls also consume a reservation. A six-per-minute, per-instance IP burst limit adds short-term throttling.

Daily/monthly counters use Netlify Blobs with strong reads and conditional writes, so concurrent instances cannot each allocate a separate full allowance. Only aggregate counts and date keys are stored. Storage failure blocks provider calls. The service does not log or cache passages or generated answers. A bounded six-answer cache lasts only while the editor is open.

`GET /api/passage-assist` reports whether credentials are configured; a successful POST is required to verify actual inference and storage. Errors are mapped to safe codes without including provider messages or credentials. The model has no tools and receives passage text and attribution as quoted JSON data, separate from its translation/explanation instructions.

References: [Netlify AI Gateway](https://docs.netlify.com/build/ai-gateway/overview/), [Netlify Blobs](https://docs.netlify.com/build/data-and-storage/netlify-blobs/), [OpenAI API quickstart](https://developers.openai.com/api/docs/quickstart), [Gemini text generation](https://ai.google.dev/api/generate-content), [Gemini free-tier availability and data use](https://ai.google.dev/gemini-api/docs/pricing).

## Word definitions (1.11.1)

Explain meaning detects single words, including French apostrophes, hyphenated forms and Arabic diacritics, and requests a concise dictionary definition with an original usage example. It does not require a surrounding sentence or infer a sense from the book title. Longer selections continue to use passage explanation guidance. Translation behavior and request limits are unchanged.
