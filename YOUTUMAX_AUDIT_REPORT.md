# YouTuMax Full-Stack & AI Systems Deep Audit

**Audit Date:** 2026-12-08  
**Scope:** Full codebase inspection across frontend (`src/`), backend (`server.ts`, `src/routes/`, `src/db/`), AI routing (`src/services/aiRouter.ts`, `src/utils/aiCostOptimization.ts`), media pipelines, security, and Cloud Run production readiness.

---

## 1. Executive Health Score

| Pillar | Score | Status |
| --- | :---: | --- |
| **1. AI Engine, `services/aiRouter` & Gemini 4 / Vertex AI** | **62 / 100** | Solid core guardrails in `aiRouter.ts`, undermined by legacy `aiCostOptimization.ts` token caps, double-injected system prefixes, a broken Live Voice WS model, and stale non-profile-aware caching in `server.ts`. |
| **2. Mixed-Model Code Drift, TypeScript & State Integrity** | **54 / 100** | Severe architectural split between a 14,650-line `server.ts`, 9,881-line `src/App.tsx`, two competing video compressors, two competing AI routers/caches, and swapped/stale export wiring. |
| **3. Security, Secrets & Billing Protection** | **31 / 100** | **Production blocker.** Unauthenticated open Gemini & Bright Data billing proxies, unauthenticated workspace API key management, spoofable IP rate limiting, and redirect/DNS SSRF vectors. |
| **4. Browser Performance, Storage & Memory Leaks** | **48 / 100** | Blueprint base64 thumbnails blow past the 5 MB `localStorage` limit (no IndexedDB offloading), 1.5x compression corrupts scene timestamps, and unrevoked blob URLs leak memory on Strategy Boards. |
| **5. End-to-End Workflow & UX Coherence** | **68 / 100** | Rich creator workflows, but broken EDL marker download (swapped args), missing Screen Wake Lock / Retake states in Filming Mode, and legacy brand remnants ("Cutline", "MR", "Revenco") still visible in exports and prompts. |
| **6. Google Cloud Run Production Readiness** | **44 / 100** | Multi-instance Cloud Run breaks chunked video uploads (`videoJobs` + `os.tmpdir()`), guest auth tokens (ephemeral secret), provider switches (process-local state), and lacks `SIGTERM` graceful shutdown. |
| **OVERALL COMPOSITE HEALTH SCORE** | **51 / 100** | **Not safe for public Cloud Run launch until Wave 1 P0 blockers are resolved.** |

**Blunt Assessment:** The core `src/services/aiRouter.ts` engine and Pass C1/C2 agent architecture are well-reasoned in isolation, but iterative mixed-model passes left two competing routing/caching/compression stacks stitched inside a 14,650-line `server.ts` and 9,881-line `src/App.tsx`. Exposing this app publicly today would immediately risk uncapped Gemini/Vertex/Bright Data billing abuse, Cloud Run metadata SSRF, `localStorage` quota corruption after two Video Blueprints, and broken horizontal scaling. Fixing the Wave 1 security/AI blockers and consolidating the duplicated media/router stacks will raise production readiness above 85/100 rapidly.

---

## 2. `P0` — Critical Blockers (Fix Before Public Launch)

### `P0-1` Unauthenticated Open Gemini, Vertex AI & Bright Data Billing Proxies
- **Exact File(s) & Symbol(s):**
  - `server.ts:1493` (`POST /api/ai`)
  - `server.ts:1420` (`POST /api/creator-memory/merge`), `server.ts:9180` (`POST /api/copilot/chat`), `server.ts:11154` (`POST /api/agent/api-test`), `server.ts:14477` (`WS /ws/live-director`)
  - `src/routes/instagramEnrichmentRoutes.ts:781` (`POST /api/instagram/videos/ingest`), `:970` (`POST /api/instagram/videos/refresh`), `:1048` (`POST /api/instagram/videos/fetch-single`), `:1119–1120` (`GET /api/instagram/brightdata/test`, `GET /api/instagram/proxy/test`)
  - `src/routes/onboardingRoutes.ts:323, 361`
- **Root Cause & Concrete Impact:** Almost every AI and scraping route lacks authentication (`requireAuth` is only mounted on `/api/studio-sync/*`, and admin auth only on `/api/ai-router/provider*`). `POST /api/ai` accepts arbitrary `prompt`, `systemInstruction`, `parts`, and `responseSchema` from any anonymous internet caller, turning your Cloud Run URL into a free general-purpose Gemini/Vertex AI proxy billed to your GCP project. Similarly, `GET /api/instagram/brightdata/test?url=...` and `POST /api/instagram/videos/fetch-single` (`forceRefresh: true`) allow anonymous callers to drain your paid `BRIGHTDATA_API_KEY` balance.
- **Exact Recommended Fix:**
  1. Add a unified `requireVerifiedUserOrGuest` middleware accepting either a verified Firebase ID token (`adminAuth.verifyIdToken`) or a valid HMAC-signed guest session cookie/token (`guestAuthRoutes.ts`), and mount it on all `/api/*` AI routes and `/ws/live-director` upgrade handshakes.
  2. Delete or admin-lock `POST /api/ai`, `POST /api/agent/api-test`, and `GET /api/instagram/brightdata/test` + `/api/instagram/proxy/test` with `extractVerifiedAdminFromReq`.
  3. Enforce strict per-UID / per-guest-ID daily quota caps on server-paid Gemini and Bright Data calls (persisted in Cloud SQL or Redis, not process RAM).

### `P0-2` Unauthenticated Workspace API Key Creation & Deletion
- **Exact File(s) & Symbol(s):** `server.ts:11104–11152` (`GET /api/agent/mcp-config`, `POST /api/agent/api-keys`, `DELETE /api/agent/api-keys/:id`), `server.ts:10326` (`workspaceAgentKeys`)
- **Root Cause & Concrete Impact:** None of these routes verify user identity or workspace ownership. Any unauthenticated visitor can list key metadata, mint new workspace API keys, or delete existing keys. Keys are also stored in an unpartitioned process-local `Map` (`workspaceAgentKeys`), mixing tenants and disappearing on every Cloud Run restart.
- **Exact Recommended Fix:** Gate all three endpoints with `requireAuth`, scope keys strictly by `req.user.uid` in a Cloud SQL table (`workspace_api_keys` storing only SHA-256 hashes + prefixes), and reject cross-tenant deletion.

### `P0-3` SSRF via Unchecked Redirects, Missing DNS Resolution & Unbounded Proxy Buffering
- **Exact File(s) & Symbol(s):**
  - `server.ts:10331–10393` (`assertSafePublicHttpUrl`, `POST /api/agent/scrape-url`)
  - `server.ts:12265–12363` (`GET /api/board/image-proxy`, `GET /api/board/video-proxy`)
- **Root Cause & Concrete Impact:**
  1. `assertSafePublicHttpUrl` only regex-checks the literal hostname string — it never resolves DNS (`dns.lookup`) and misses `metadata.google.internal`, CGNAT `100.64.0.0/10`, IPv6 `fc00::/7`, and IPv4-mapped IPv6 (`::ffff:169.254.169.254`). Any domain resolving to `169.254.169.254` bypasses the check.
  2. `/api/agent/scrape-url` passes `redirect: 'follow'` (`server.ts:10379`) and only checks `resp.url` *after* the server has already followed the redirect and fetched the internal response; `/api/board/image-proxy` and `/api/board/video-proxy` also follow HTTP redirects without re-validating redirect targets.
  3. `scrape-url` (`await resp.text()`, line 10389) and `image-proxy` (`await imgResp.arrayBuffer()`, line 12299) read unbounded response bodies into Node RAM before slicing, creating a trivial OOM DoS vector on Cloud Run.
- **Exact Recommended Fix:** Extract the hardened `isSafePublicUrl` (`dns.lookup` + IPv4/IPv6 private-range blocklist) from `src/routes/onboardingRoutes.ts:31–92` into a shared `src/utils/ssrfGuard.ts`, use `redirect: 'manual'` with a max-3-hop re-validated redirect loop on all outbound fetches (`scrape-url`, `image-proxy`, `video-proxy`), and stream/abort responses once a strict byte cap (`2 MB` HTML, `10 MB` image) is exceeded.

### `P0-4` Trivially Bypassable Rate Limiter (`X-Forwarded-For` Spoofing)
- **Exact File(s) & Symbol(s):** `server.ts:1021, 1058–1070` (`app`, `aiRateLimiter`), `src/routes/guestAuthRoutes.ts:223–225` (`startLimiter`)
- **Root Cause & Concrete Impact:** `app.set('trust proxy', 1)` is never set, and both limiters key off `(req.header('x-forwarded-for') || req.ip).split(',')[0]`. Because the leftmost `X-Forwarded-For` entry is client-controlled even behind Google Cloud Load Balancing, an attacker can send a random `X-Forwarded-For` header on every request to bypass all rate limits completely.
- **Exact Recommended Fix:** Configure `app.set('trust proxy', 1)` (matching Cloud Run's single external LB hop), key rate limiters off `req.ip` (Express's proxy-aware rightmost trusted hop) combined with authenticated `uid`/`gid` when present, and back production rate limits with PostgreSQL/Redis rather than process-local `Map`s.

### `P0-5` Broken Live Voice WebSocket (`gemini-3.8-live` Model + Missing `v1beta` + Router Bypass)
- **Exact File(s) & Symbol(s):** `server.ts:14477–14530` (`liveWss.on('connection')`)
- **Root Cause & Concrete Impact:** The Live Co-Director WebSocket calls `getGenAIClient()` (which omits `apiVersion: 'v1beta'`, required by the Gemini Live API) and hardcodes deprecated/non-existent `model: 'gemini-3.8-live'` instead of `'gemini-4-live'`. It also bypasses `aiRouter` telemetry, BYOK headers, and Vertex AI routing, causing immediate connection errors in production and Vertex mode.
- **Exact Recommended Fix:** Route Live session creation through a dedicated `aiRouter.createLiveSessionClient()` helper that initializes `@google/genai` with `apiVersion: 'v1beta'` and model `'gemini-4-live'` (or gracefully surfaces an unsupported-on-Vertex banner if Vertex Live isn't enabled), validates user auth on the HTTP `upgrade` event, and logs telemetry.

### `P0-6` Video Compression Plays at 1.5x Speed, Corrupting All Scene Timestamps by 33%
- **Exact File(s) & Symbol(s):**
  - `src/utils/videoCompressionUtils.ts:249, 289–382` (`compressVideoFileClientSide`)
  - `src/App.tsx:8253–8267` (`handleStartVideoAnalysis`)
  - `src/components/VideoAnalyzerView.tsx:361, 376–385` (`extractSceneThumbnailsInBrowser`)
- **Root Cause & Concrete Impact:** When any uploaded video exceeds 720p or 16 MB, `compressVideoFileClientSide` sets `videoEl.playbackRate = 1.5` while recording `canvas.captureStream(24)` in real wall-clock time. A 30-second clip is re-encoded into a **20-second** sped-up WebM file and sent to Gemini. Gemini returns scene timestamps (`startSec`, `endSec`, `keyframeSec`) spanning `0–20s`, which the frontend then applies to the **uncompressed 30-second `selectedFile`** for frame extraction, cut playback, voiceover timing, and EDL export—shifting every single cut off by 33%. Worse, `videoEl.muted = true` is only set when `captureStream` is missing (line 304), so Chrome/Firefox play the video's audio **out loud at 1.5x chipmunk speed** during compression, and there is no stall timeout if `play()` or `onended` fails.
- **Exact Recommended Fix:** Keep `videoEl.playbackRate = 1.0` (or scale all returned `startSec`/`endSec`/`keyframeSec` proportionally—never distort audio/video speed if audio cues matter), route audio through a muted `AudioContext` -> `MediaStreamAudioDestinationNode` so it never plays through speakers, enforce a hard transcode timeout, and align the raw size threshold to `<= 12 MB` (see `P0-7`).

### `P0-7` Vertex AI 20 MB Inline Media Guard Ignores 33% Base64 Inflation
- **Exact File(s) & Symbol(s):**
  - `src/services/aiRouter.ts:85, 1653–1668` (`MAX_VERTEX_INLINE_MEDIA_BYTES`, `validateVertexInlineMediaBytes`)
  - `server.ts:4749–4769` (`runVideoAnalysisJob`)
  - `src/utils/videoCompressionUtils.ts:3` (`CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES = 16 * 1024 * 1024`)
- **Root Cause & Concrete Impact:** `MAX_VERTEX_INLINE_MEDIA_BYTES` checks raw binary `stat.size <= 20 MB`, and the client skips compression for `<= 720p` files up to `16 MB`. Once `fileBuffer.toString('base64')` runs on the server, a 16–20 MB binary file inflates by ~33% to **21.3–26.7 MB** plus prompt/schema JSON overhead, exceeding Vertex AI's 20 MB inline request payload cap and failing with HTTP 400/413.
- **Exact Recommended Fix:** Lower `CLIENT_VIDEO_COMPRESSION_SIZE_THRESHOLD_BYTES` to `12 * 1024 * 1024` (12 MB) with dynamic bitrate targeting `<= 11.5 MB` based on `durationSec`, lower `MAX_VERTEX_INLINE_MEDIA_BYTES` to `14 * 1024 * 1024` (checking the actual base64 payload size `< 19.2 MB` before dispatch), and add a GCS `gs://` URI upload path for longer clips on Vertex AI.

### `P0-8` Base64 Blueprint Thumbnails Saved Into `localStorage` & Cloud SQL (5 MB Quota Bomb)
- **Exact File(s) & Symbol(s):**
  - `src/App.tsx:866–876` (`STORAGE_KEYS.videoAnalysis`)
  - `src/App.tsx:3548–3555` (`STORAGE_KEYS.videoAnalysesHistory` — up to 20 saved analyses)
  - `src/App.tsx:1791` (`STORAGE_KEYS.aiBoards` — up to 30 boards including `visualBlueprintData.scenes[].thumbnailDataUrl`)
  - `src/App.tsx:2704, 2719` (Cloud SQL sync of `savedAnalyses`)
- **Root Cause & Concrete Impact:** There is **no IndexedDB store** for Visual Blueprint thumbnails. Each analyzed video extracts 15–30 JPEG frames (`~45–90 KB` each = `1.5–2.7 MB` per blueprint) and stores them as inline `thumbnailDataUrl` / `customImageDataUrl` strings directly inside `localStorage` (`videoAnalysis`, `videoAnalysesHistory`, and `aiBoards`) AND pushes them into Cloud SQL JSONB payloads. Analyzing just 2 videos exhausts the browser's ~5 MB `localStorage` quota, causing silent `QuotaExceededError` failures across scripts, carousels, creator memory, and settings.
- **Exact Recommended Fix:** Create a dedicated `src/utils/blueprintThumbnailDb.ts` (IndexedDB store with LRU eviction capped at ~25 blueprints / 50 MB), strip `thumbnailDataUrl` and `customImageDataUrl` before every `localStorage.setItem` and Cloud SQL sync call (storing lightweight `thumbnailId` keys instead), and re-hydrate thumbnails lazily on view mount.

### `P0-9` Stateful In-Memory / Local-Disk Server Architecture Breaks Multi-Instance Cloud Run
- **Exact File(s) & Symbol(s):**
  - `server.ts:4483, 5078–5296` (`videoJobs` Map + `os.tmpdir()/cutline-video-${jobId}`)
  - `src/routes/guestAuthRoutes.ts:27–28, 31` (`RUNTIME_GUEST_SECRET` ephemeral fallback, in-memory `revokedIds`)
  - `server.ts:14637` (`loadPersistedServerAiProvider` loaded only once at startup)
  - `src/services/aiRouter.ts:736, 1105` (`globalModelCooldownTracker`, `telemetryByScope`), `src/routes/instagramEnrichmentRoutes.ts:34` (unbounded `memoryStore`)
- **Root Cause & Concrete Impact:** Under Cloud Run autoscaling (`max-instances > 1`), chunk 1 of a video upload lands on Instance A's `/tmp` while chunk 2 or polling hits Instance B and returns `404 Job not found`. Without `GUEST_SESSION_SECRET` (missing from `.env.example`), each instance generates a different HMAC key, randomly logging guests out. Switching `ai_studio <-> vertex_ai` in Admin Settings only mutates the instance that handled the `POST`, leaving sibling instances on the old provider indefinitely.
- **Exact Recommended Fix:**
  1. Require `GUEST_SESSION_SECRET` in `.env.example` and production startup validation.
  2. Persist chunked upload state + media blobs in Cloud Storage (signed URL direct upload from browser) or pin Cloud Run to `max-instances=1` only as a temporary stopgap until GCS upload is wired.
  3. Re-read `activeServerAiProvider` + `vertexPowerMode` from Cloud SQL on a 30s TTL cache (or Postgres `LISTEN/NOTIFY`) so admin switches propagate across all instances.
  4. Cap `instagramEnrichmentRoutes.ts` `memoryStore` with an LRU limit (e.g., 500 entries).

---

## 3. `P1` — High-Impact Bugs & Architectural Drift

### `P1-1` Swapped Arguments Break Visual Blueprint EDL Marker Export Completely
- **Exact File(s) & Symbol(s):** `src/components/VisualBlueprintPanel.tsx:601–605` vs `src/utils/nleExportUtils.ts:369` (`triggerTextFileDownload`)
- **Root Cause & Concrete Impact:** `triggerTextFileDownload` expects `(filename, content, mimeType)`, but `VisualBlueprintPanel.tsx:601–605` calls `triggerTextFileDownload(edlText, `${fileName}-markers.edl`, 'text/plain')`. Clicking the "Export Markers + Open Filming Mode" chip downloads a broken file whose *filename* is the entire EDL text and whose *contents* are just `"video-markers.edl"`. Additionally, `buildNleProjectFromVideoAnalysis` (`src/utils/nleExportUtils.ts:151–183`) still reads legacy `report.shotByShot` instead of high-precision `report.scenes` (`startSec`/`endSec`/`setupGroup`), and there is no CSV marker export anywhere in `nleExportUtils.ts` or `VisualBlueprintPanel.tsx`.
- **Exact Recommended Fix:** Swap the two arguments in `VisualBlueprintPanel.tsx:601–605`, upgrade `buildNleProjectFromVideoAnalysis` to prefer `report.scenes` when present, and add a `generateResolveCsvMarkers()` exporter alongside EDL/FCPXML.

### `P1-2` Duplicate Creator Profile & Voice DNA Injection in System Instructions (Token Waste & Cache Busting)
- **Exact File(s) & Symbol(s):** `server.ts:482–490` (`buildSmartGenAIClient`), `server.ts:1088`, `server.ts:9561–9571` (`/api/copilot/chat`), `src/services/aiRouter.ts:646–662` (`buildSanitizedModelConfig`)
- **Root Cause & Concrete Impact:** Both `buildSmartGenAIClient` (for general routes) AND `composePrefixCachedChatPrompt` (for Copilot) prepend `creatorProfile` + `voiceDna` into `systemInstruction`, and then `aiRouter.ts:buildSanitizedModelConfig` prepends `ctx.creatorProfilePrefix` + `ctx.voiceDnaPrefix` + `ctx.creatorMemoryPrefix` **a second time**. Additionally, `/api/copilot/chat` (`server.ts:9528–9535, 9565`) places the rapidly-changing `workspaceSummary` inside `systemInstruction`, which invalidates Gemini implicit prefix caching whenever the user edits any card or script.
- **Exact Recommended Fix:** Make `aiRouter.ts:buildSanitizedModelConfig` the **single** injection point for `[Creator Profile + Voice DNA + Creator Memory]`, remove the duplicate prepend in `server.ts:482–490`, pass `skipCreatorContext: true` when `composePrefixCachedChatPrompt` already composes the prefix (or let `aiRouter` own it completely), and move dynamic `workspaceSummary` into `volatileTurnContext` right before the user message.

### `P1-3` Legacy `globalHydrogenPromptCache` Collides Across `lean` vs `vertex_power` Profiles
- **Exact File(s) & Symbol(s):** `server.ts:303, 392–419, 510–538` (`globalHydrogenPromptCache`, `isCacheableGenerateContentParams`)
- **Root Cause & Concrete Impact:** `isCacheableGenerateContentParams` builds a cache key from `{ model, creator, contents, config }` BEFORE `aiRouter` resolves `routingProfile` (`lean` vs `vertex_power`). Because it omits `routingProfile`, `activeProvider`, `deepReasoning`, and `creatorMemory`, switching to Vertex Max Power serves stale 10-minute `lean` responses from `globalHydrogenPromptCache` instead of running `gemini-4-hydrogen` HIGH. It also duplicates `src/db/aiCacheRepo.ts` L1/L2 caching.
- **Exact Recommended Fix:** Delete `globalHydrogenPromptCache` from `server.ts` entirely and consolidate all prompt caching through `src/db/aiCacheRepo.ts` (whose `buildAiCacheHash` already includes `routingProfile` and creator/memory signatures).

### `P1-4` Legacy `aiCostOptimization.ts` Clamps Vertex Max Power `maxOutputTokens` & Hardcodes Wrong Model Metadata
- **Exact File(s) & Symbol(s):**
  - `server.ts:836–847` (`generateStructuredJson`), `src/utils/aiCostOptimization.ts:145–214` (`resolveEffectiveMaxOutputTokens`)
  - `server.ts:10317, 10444, 10520, 10590, 14376` (`model: PRIMARY_MODEL`)
  - `src/services/aiRouter.ts:2359–2362` (`safeStructuredCall` repair pass cap)
- **Root Cause & Concrete Impact:**
  1. `generateStructuredJson` computes `baseMaxTokens` via legacy `aiCostOptimization.ts` with `'LOW'` (`2880` for general, `3780` for ideas, `4320` for carousel, `5400` for script-generate) and passes it into `safeStructuredCall`, overriding `aiRouter`'s Vertex Max Power budgets (`10240–12288`). Because thinking tokens count toward `maxOutputTokens`, Vertex Max Power `HIGH` thinking frequently truncates with `MAX_TOKENS`.
  2. When a large Video Blueprint (`6144–12288` tokens) or Script truncates, `safeStructuredCall`'s `json-cleanup` repair pass clamps `maxOutputTokens` to `Math.max(resolveMaxOutputTokensForTask('json-cleanup'), 2560)` (`2560–3072`), guaranteeing the repair call truncates too.
  3. Multiple routes still return hardcoded `model: PRIMARY_MODEL` (`gemini-4-hydrogen`) in JSON responses even when routed to `gemini-3.8-flash` or `gemini-3.5-flash-lite`.
- **Exact Recommended Fix:** Stop passing `aiCostOptimization.ts` token caps into `safeStructuredCall` (let `aiRouter.resolveMaxOutputTokensForTask` own budgets by profile/task), scale `safeStructuredCall`'s repair cap to `Math.max(originalMaxTokens, 4096)`, return `safeRes.modelUsed` in route responses, and retire legacy routing functions in `aiCostOptimization.ts`.

### `P1-5` TTS Route Bypasses `aiRouter` Execution Pipeline & Fails on Vertex AI `v1beta`
- **Exact File(s) & Symbol(s):** `server.ts:503–507, 561–563, 8062–8090` (`getTtsGenAIClient`, `POST /api/audio/tts`)
- **Root Cause & Concrete Impact:** `buildSmartGenAIClient('v1beta')` short-circuits directly to `baseClient.models.generateContent`, bypassing `executeRoutedGenerateContent`, retry/cooldown handling, BYOK key resolution, and usage telemetry. When `activeProvider === 'vertex_ai'`, it invokes `gemini-3.8-flash-lite-tts` with `apiVersion: 'v1beta'` directly against Vertex AI, where TTS audio modality support differs from AI Studio and fails without fallback.
- **Exact Recommended Fix:** Route TTS through a dedicated `aiRouter.executeTtsCall()` method that tracks telemetry/rate limits, honors BYOK keys, and explicitly falls back to AI Studio key pool (or clean browser Web Speech fallback signal) when Vertex AI lacks the TTS model.

### `P1-6` `send_shots_to_filming_mode` Ignores `source: "script"` When a Visual Blueprint Is Open
- **Exact File(s) & Symbol(s):** `src/services/copilotCrossAppAgent.ts:1070–1077`
- **Root Cause & Concrete Impact:** The ternary checks `args.source === 'script' && !activeView?.activeVisualBlueprint`, which evaluates to `false` whenever any Visual Blueprint is loaded in `activeViewContext`. Asking Copilot *"send my script to Filming Mode"* while a blueprint exists silently loads the Visual Blueprint instead of the Script. Also, `save_creator_memory_rule` (`copilotCrossAppAgent.ts:1160`) never persists server-side because `server.ts:9599` omits `onPersistCreatorMemory`, and `replacedConflicts` is hardcoded `[]`.
- **Exact Recommended Fix:** Respect explicit `args.source === 'script'` first (falling back to `'blueprint'` only if no script exists), pass `onPersistCreatorMemory` from `server.ts` to update `user_profiles` directly, and compute actual removed rule texts in `mergeCreatorMemory`.

### `P1-7` `FilmingModeModal` Missing Screen Wake Lock API & Retake Status
- **Exact File(s) & Symbol(s):** `src/components/FilmingModeModal.tsx` (lines 1–1177)
- **Root Cause & Concrete Impact:** Despite being designed for hands-free mobile shoot days, `FilmingModeModal` never acquires `navigator.wakeLock.request('screen')` (or re-acquires it on `visibilitychange`), causing phones/tablets to dim and lock mid-take. Shots only support a boolean `checkedMap` (`Done`), with no `"Retake"` status to flag bad takes for reshooting.
- **Exact Recommended Fix:** Add a `useEffect` hook in `FilmingModeModal` that requests a screen Wake Lock while the modal is open, re-acquires on `document.visibilityState === 'visible'`, and releases on unmount; upgrade `checkedMap` values from `boolean` to `'todo' | 'done' | 'retake'`.

### `P1-8` `validateAgainstResponseSchema` Rejects Valid Empty Arrays & `onboardingRoutes` Bypasses `safeStructuredCall`
- **Exact File(s) & Symbol(s):**
  - `server.ts:783–788` (`validateAgainstResponseSchema`)
  - `src/routes/onboardingRoutes.ts:270–309, 522–599` (`analyzeViralWinnersWithAI`, `/synthesize`)
- **Root Cause & Concrete Impact:** `validateAgainstResponseSchema` treats any empty required array (`val.length === 0`) as invalid, triggering wasted self-repair calls or placeholder `'Ready for clean retry.'` fallback objects whenever a valid response legitimately has zero items (e.g., `whatsNotWorking: []` or `avoidList: []`). Meanwhile, `onboardingRoutes.ts` calls raw `ai.models.generateContent` + `JSON.parse(text)` without fence stripping or `safeStructuredCall` repair.
- **Exact Recommended Fix:** Only enforce non-empty arrays where explicitly required via per-route `validate` callbacks, and migrate both `onboardingRoutes.ts` JSON calls to `safeStructuredCall`.

### `P1-9` Missing `SIGTERM`/`SIGINT` Graceful Shutdown & Cloud Run Connection Draining
- **Exact File(s) & Symbol(s):** `server.ts:14637–14650`, `src/db/index.ts:11–26`
- **Root Cause & Concrete Impact:** Cloud Run sends `SIGTERM` with a 10-second grace period on scale-down and deployments. Because `server.ts` has no `SIGTERM`/`SIGINT` handler, active NDJSON Copilot streams and chunked video writes are abruptly severed, `pg` Pool connections aren't cleanly closed, and temp video files in `os.tmpdir()` leak until container kill.
- **Exact Recommended Fix:** Register `process.on('SIGTERM', shutdown)` and `SIGINT` handlers that call `httpServer.close()`, close `liveWss` and `studioSyncWs`, unlink active `videoJobs` temp files, and await `createPool().end()`.

---

## 4. `P2` — Polish, Performance & Mobile UX

### `P2-1` Unrevoked Blob Object URLs Leak Memory in `AiBoardCanvas` & `PhotoCarouselDesigner`
- **Exact File(s) & Symbol(s):** `src/components/AiBoardCanvas.tsx:540–569, 2268` (`localMediaUrls`), `src/components/PhotoCarouselDesigner.tsx:1021–1022` (`handleReplaceSinglePhoto`)
- **Root Cause & Concrete Impact:** `AiBoardCanvas` creates object URLs via `loadCompressedMediaBlobUrl` and `URL.createObjectURL(file)` (`:2268`) and **never calls `URL.revokeObjectURL`** on unmount or when an async hydration resolves after `cancelled = true` (`:557`). In `PhotoCarouselDesigner`, replacing a single slide photo leaves the superseded photo's object URL retained in `photoUrls` until full component unmount.
- **Exact Recommended Fix:** Store active object URLs in a ref inside `AiBoardCanvas`, revoke URLs returned after cancellation, revoke all entries on unmount, and revoke orphaned photo URLs when replacing/deleting carousel slides.

### `P2-2` Browser Frame Extraction Event Listener Leaks & iOS Safari Seek Stalls
- **Exact File(s) & Symbol(s):** `src/utils/visualBlueprintUtils.ts:566–620` (`extractSceneThumbnailsInBrowser`)
- **Root Cause & Concrete Impact:** Inside the per-scene seek loop (`:598–611`), `handleError` is never removed when `handleSeeked` resolves (and neither listener is removed on timeout), leaking listeners across 20–30 scenes. If `seekSec` matches `video.currentTime`, `seeked` never fires and stalls 2.5s per frame. On iOS Safari, hidden `<video>` elements without a brief muted `play()`/`pause()` prime frequently stay at `readyState < 2` or paint blank frames.
- **Exact Recommended Fix:** Remove both `seeked` and `error` listeners inside a shared `cleanup()` callback, skip seeking if `Math.abs(video.currentTime - seekSec) < 0.02`, and add a muted `play()`->`pause()` metadata prime plus `requestVideoFrameCallback` (when supported) before `drawImage`.

### `P2-3` Copilot NDJSON Stream Stalls 3–8 Seconds Before Flushing Headers on Video Queries
- **Exact File(s) & Symbol(s):** `server.ts:9295–9376, 9581–9586` (`/api/copilot/chat`)
- **Root Cause & Concrete Impact:** When `wantsVideos` matches a prompt, `server.ts` executes an extra `generateStructuredJson` call AND `searchRealMultiPlatformVideos` synchronously *before* setting NDJSON headers and calling `res.flushHeaders()` at line 9585, freezing the Copilot drawer with no step indicator for 3–8s. Also, legacy `execute_workspace_actions` (`server.ts:9380`) duplicates Pass C2 tools (`create_or_update_script`, `generate_carousel_draft`, `pin_card_to_agent_board`), increasing schema tokens and causing inconsistent tool choice.
- **Exact Recommended Fix:** Flush NDJSON headers immediately at route entry and emit a streaming step event if live video discovery runs (or move video discovery inside a native tool), and trim overlapping action types out of `execute_workspace_actions`.

### `P2-4` Collision-Prone `buildCreatorMemoryCacheSignature`
- **Exact File(s) & Symbol(s):** `src/utils/creatorMemoryUtils.ts:339–354` (`buildCreatorMemoryCacheSignature`)
- **Root Cause & Concrete Impact:** Returns `cm:v${safe.version}:${count}:${digest.length}` — encoding only the *length* of the first 220 characters instead of a content hash. Editing a rule in place without changing its length or version collides in `ai_cache`.
- **Exact Recommended Fix:** Replace `digest.length` with a fast deterministic FNV-1a or SHA-256 hex digest over the full sorted normalized rules.

### `P2-5` Legacy Branding Remnants & 12 Dependency Advisories
- **Exact File(s) & Symbol(s):**
  - Brand remnants: `server.ts:569, 9382, 10245, 10410, 14502, 14563, 14641` ("Cutline Studio", "MR website", "MR"); `src/utils/nleExportUtils.ts:319` (`CUTLINE_STUDIO`); `src/utils/storyboardExport.ts:513, 522` (`cutline-shoot-sheet.png`); `src/components/ColorDnaLutPanel.tsx:80, 84` (`cutline-look.cube`); `src/components/VideoAnalyzerDockPanels.tsx:592` (`howToApplyToRevencoFilm`); `src/components/FilmingModeModal.tsx:62` (`cutline_filming_checks_v1:`); `src/components/AuthLandingView.tsx:14`.
  - Dependencies (`bun audit`): 12 advisories including critical `cross-spawn@7.0.6` (dev `eslint`), 8 high (`@grpc/grpc-js`, `websocket-driver` via `firebase`/`firebase-admin`), 1 moderate (`esbuild` via `drizzle-kit`/`vite`/`tsx`).
- **Exact Recommended Fix:** Sweep user-facing filenames, EDL titles, and system prompts from `Cutline`/`MR`/`Revenco` to `YouTuMax` (preserving `localStorage` read migration keys so existing users don't lose saved data), and upgrade `firebase`, `firebase-admin`, `eslint`, and `vite`/`esbuild` in a dedicated dependency bump pass.

### `P2-6` Monolith Maintainability & `any` Type Drift
- **Exact File(s) & Symbol(s):** `server.ts` (14,650 lines / 636 KB), `src/App.tsx` (9,881 lines / 377 KB), `src/components/AiBoardCanvas.tsx` (5,352 lines), `src/components/PhotoCarouselDesigner.tsx` (3,738 lines), 124 occurrences of `: any` / `as any` across `src/` and `server.ts`.
- **Root Cause & Concrete Impact:** Putting all Express routes, helper scrapers, schemas, and WebSocket handlers inside a single 14.6K-line `server.ts` caused repeated copy-paste drift (`assertSafePublicHttpUrl` vs `isSafePublicUrl`, two video compressors, two AI caches, two key pools). `App.tsx` re-renders massive subtrees on top-level state changes.
- **Exact Recommended Fix:** Split `server.ts` into domain Express routers (`routes/videoAnalyzerRoutes.ts`, `routes/copilotRoutes.ts`, `routes/scriptStudioRoutes.ts`, `routes/boardRoutes.ts`, `routes/mediaProxyRoutes.ts`) and consolidate `videoCompressionUtils.ts` + `mediaCompressionUtils.ts` into one unified media pipeline.

---

## 5. `P3` — Top 5 Strategic Upgrades (Ranked by Impact-to-Effort Ratio)

1. **Direct-to-GCS Signed-URL Video Pipeline + Vertex AI Native `gs://` Analysis (Impact: 10/10 · Effort: Medium)**
   - Replaces brittle chunked `/tmp` uploads and client-side `MediaRecorder` re-encoding entirely. Browser uploads straight to a short-lived GCS bucket via signed URL; Vertex AI reads `fileData: { fileUri: 'gs://...' }` with **zero 20 MB base64 cap**, zero 1.5x timestamp distortion, and full multi-instance Cloud Run scalability.
2. **True Unified Token & Cost Ledger + Quota Guard in Cloud SQL (Impact: 9/10 · Effort: Low–Medium)**
   - Replace ephemeral in-memory `telemetryByScope` and spoofable rate limits with a lightweight `ai_usage_events` table (UID, task, provider, profile, input/cached/output tokens, estimated cost). Enables hard per-user/guest spend ceilings, real Vertex Max Power vs Lean ROI metrics, and zero surprise GCP bills.
3. **Gemini Explicit Context Caching (`ai.caches.create`) for Heavy Studio Workspaces (Impact: 9/10 · Effort: Low)**
   - Once duplicate prefix injection (`P1-2`) is fixed, cache the static `[System Persona + Creator Profile + Voice DNA + Creator Memory + Active Blueprint/Board Docs]` explicitly on Vertex AI (`cachedContent`) for active studio sessions, cutting Copilot & Script Studio input token costs by ~60–75% and reducing time-to-first-token.
4. **Unified IndexedDB Media Layer + Lazy Blob Hydration for Blueprints, Boards & Carousels (Impact: 8/10 · Effort: Low)**
   - Consolidates all client binary assets (`VisualBlueprint` scene stills, Strategy Board media, Carousel photos) into one versioned IndexedDB repository with LRU eviction and automatic object-URL lifecycle hooks—permanently eliminating `localStorage` quota crashes and Safari memory bloat.
5. **Closed-Loop "Performance -> Creator Brain -> Script/Blueprint" Auto-Calibration (Impact: 8/10 · Effort: Medium)**
   - Automatically diff Bright Data's 7-day Reel performance against the exact `ScriptBlueprint` / `VisualBlueprint` hooks and shot rhythms that produced them, feeding verified win/flop deltas into `creator_memory` and surfacing one-click *"Double Down on This Winning Cut Structure"* cards on the Home Dashboard.

---

## 6. Phased Fix Roadmap

### Wave 1 — Security, Billing Protection & AI Engine Integrity (Do First)
- Gate all `/api/*` AI routes and `/ws/live-director` behind `requireVerifiedUserOrGuest`; admin-lock `/api/ai`, `/api/agent/api-test`, and `/api/instagram/brightdata/test`; enforce `requireAuth` + Cloud SQL persistence on `/api/agent/api-keys*`.
- Enable `app.set('trust proxy', 1)` and harden rate limiting against `X-Forwarded-For` spoofing; enforce `GUEST_SESSION_SECRET` requirement.
- Apply shared DNS-verified + `redirect: 'manual'` SSRF protection and strict byte caps to `/api/agent/scrape-url`, `/api/board/image-proxy`, and `/api/board/video-proxy`.
- Fix Live Voice WS (`gemini-4-live` + `apiVersion: 'v1beta'` via `aiRouter`), route TTS through `aiRouter`, eliminate duplicate Creator Profile/Voice DNA prefix injection, remove `globalHydrogenPromptCache`, fix `generateStructuredJson` & `safeStructuredCall` `maxOutputTokens` clamping on Vertex Max Power, and tighten Vertex inline media cap to `<= 12–14 MB` binary (`< 19.2 MB` base64).

### Wave 2 — State Integrity, Media Performance & Broken Wiring
- Fix `compressVideoFileClientSide` (`playbackRate = 1.0`, muted `AudioContext`, timeout, 12 MB target) so Visual Blueprint timestamps match the original video 1:1.
- Offload Visual Blueprint scene thumbnails to a new LRU-pruned IndexedDB store (`blueprintThumbnailDb.ts`) and strip base64 thumbnails from `localStorage` and Cloud SQL sync payloads.
- Fix swapped `triggerTextFileDownload` args in `VisualBlueprintPanel.tsx:601–605`, update `buildNleProjectFromVideoAnalysis` to read `report.scenes`, and add CSV marker export.
- Fix `send_shots_to_filming_mode` script vs blueprint precedence and wire server-side `onPersistCreatorMemory` in `/api/copilot/chat`; fix `validateAgainstResponseSchema` empty-array rejection and migrate `onboardingRoutes.ts` to `safeStructuredCall`.
- Add Screen Wake Lock API + Done/Retake states to `FilmingModeModal.tsx`, fix `extractSceneThumbnailsInBrowser` listener leaks & Safari seek priming, and revoke `AiBoardCanvas` / `PhotoCarouselDesigner` object URLs.

### Wave 3 — Cloud Run Production Hardening & Cleanup
- Migrate chunked video uploads from local `os.tmpdir()` + `videoJobs` Map to GCS signed URLs (with `gs://` Vertex AI support) and add multi-instance TTL sync for `activeServerAiProvider` / `vertexPowerMode`.
- Add `SIGTERM`/`SIGINT` graceful shutdown draining HTTP, WebSockets, temp files, and `pg` Pool.
- Flush Copilot NDJSON headers before `wantsVideos` discovery, deduplicate overlapping legacy `execute_workspace_actions` schemas, fix `buildCreatorMemoryCacheSignature` hashing, sweep remaining `Cutline`/`MR`/`Revenco` strings, upgrade vulnerable dependencies (`firebase`, `firebase-admin`, `eslint`, `vite`), and decompose `server.ts` into modular route files.
