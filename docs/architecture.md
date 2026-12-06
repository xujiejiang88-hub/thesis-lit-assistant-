# Architecture and interface contract

The browser frontend calls TypeScript functions in `src/lib/`. The library layer never imports components or UI hooks. Shared paper, summary, and search types live in `src/types.ts`. The optional Node bridge in `bridge/` runs separately and exposes an HTTP interface to the LLM client.

## Frontend

- `src/main.tsx` mounts the theme and i18n providers. `src/App.tsx` coordinates the review pipeline, results workspace, manual search, and reading list.
- `src/components/` owns forms, validation feedback, stage controls, and downloads. `PipelineView` and `ResultsView` share the active project. `ReferenceImports` adds parsed records to the reading list and active project. `ProjectExports` offers downloads from the library's export builders.
- `src/hooks/` adapts library APIs to React state. `useProjects()` owns project selection, serialized writes, cancellation, and cross-tab job locking where Web Locks are available. `useSettings()` supplies the selected backend's configuration and scoped credential. `useReadingList()` manages the saved literature and JSON import and export.
- `src/styles.css` and `src/theme/` own light and dark presentation. `src/i18n/` supplies the locale and message catalog. `src/demo/` supplies bundled papers and locale-specific sample AI output. Demo actions use this bundle and disable connection testing. Opening a live project workspace or submitting a live search exits demo mode.
- `vite.config.ts` owns the deployment base path and PWA manifest and service worker. The worker precaches the app shell and uses network-only handling for cross-origin requests. `e2e/` exercises the production preview with Playwright, intercepting network requests with `page.route`.

## Browser library

| Boundary | Exports and contract |
| --- | --- |
| Provider configuration and settings | `providers.ts` exports `PROVIDERS`, `Provider`, `Backend`, `LlmConfig`, and `backendUrl(provider, baseUrl)`. The registry covers Grok, DeepSeek, Kimi, a custom OpenAI-compatible endpoint, and the local bridge. `LlmConfig` carries the provider, model, base URL, vision flag, and current credential. `settings.ts` exposes `Settings`, `Credentials`, `loadSettings()`, `loadCredentials(settings)`, `saveSettings(settings, credentials)`, and `credentialScope(settings, provider?)`. Credentials are scoped by provider and normalized URL. |
| LLM and literature operations | `llm.ts` exports `LlmPart`, `LlmMessage`, `complete(config, messages, maxTokens, signal?, json?)`, `askJson(config, instruction, data, maxTokens, signal?)`, and `testConnection(config, signal?)`. `literatureAi.ts` exports `suggestKeywords(options)`, `summarizePaper(options)`, and `draftOutline(options)`. `search.ts` exposes `searchPapers(params, signal?)`, `SearchReport`, and `mergePapers(left, right)`. |
| Pipeline state and runner | `pipelineModel.ts` exports `Project`, `Screening`, `STAGES`, and `SELECT_LIMIT`. `Project.stage` is a zero-based index into `STAGES`, with `STAGES.length` marking completion. `Project.mode` is `auto` or `step`, and `Project.status` is `ready`, `running`, `failed`, `cancelled`, or `done`. The UI uses `newProject(topic, mode, options)`, `invalidateStages(project, from)`, `screenedPapers(project)`, and `projectReferences(project)`. `runPipeline(project, config, email, signal, save)` in `pipeline.ts` checkpoints work through `save(project): Promise<Project>`, which returns the persisted snapshot. Step mode stops after one stage. |
| Results and evidence | `resultFiles.ts` exposes `loadMaterial(file): Promise<ResultMaterial>`. `matchResults(project, config, email, signal, progress)` in `matcher.ts` returns `{ results, resultPapers }` for the UI to persist. `resultsModel.ts` exports `ResultMaterial`, `ResultsDraft`, `ResultClaim`, `EvidenceMatch`, and `claimCitation(claim, references)`. The matcher checks evidence excerpts against source abstracts. The project reference order is shared by the UI and exports. |
| Reference imports | `referenceImport.ts` exposes `decodeReferenceText(bytes)`, `parseTaggedReferences(text)`, `parseEndNoteXml(xml)`, and `ImportReport`, which carries parsed papers and a rejected-record count. `doiList.ts` exposes `parseDoiList(text)` and `resolveDois(dois, email, signal, progress)` for Crossref lookup. `readingList.ts` exposes `ReadingItem`, `ParsedReadingList`, and `parseReadingList(raw)` for reading-list JSON. |
| Exports | `projectExport.ts` provides `reviewMarkdown(project)`, `discussionMarkdown(project)`, `markdownDocx(markdown)`, `projectTextFiles(project)`, and `projectZip(project)`. The text bundle contains GB/T 7714, BibTeX, RIS, and reading-list JSON, plus Markdown drafts when available. The ZIP also includes Word versions of available drafts. The reading list uses `formatGbtList(papers)`, `formatBibTeXList(papers)`, `formatRis(papers)`, and `exportReadingList(items)` directly. |
| Persistence | `projectDb.ts` exposes `listProjects(): Promise<Project[]>` and `putProject(project): Promise<Project>`. IndexedDB writes check the supplied revision in the write transaction and return the new revision and timestamp. `readingList.ts` separately exposes `loadReadingList()` and `saveReadingList(items)` for browser-local reading-list storage. |

`providers.ts` also exposes `backendModel(config)` and `supportsVision(config)`. Use `supportsVision` when deciding whether an image requires a written description. The bridge is text-only, and DeepSeek image input depends on the selected model. Custom endpoints use the configured vision flag. `LlmOutputError` from `llm.ts` identifies incomplete or invalid model output that can be retried independently of transport errors.

`searchPapers(params, signal?, { matchByTitle: false })` lets evidence matching combine records across databases only when their DOI agrees. A discussion citation requires a contiguous quote in the referenced abstract. Claims without verified supporting quotes retain the unsupported label even when a contrasting paper is available.

## Bridge HTTP API

`bridge/bin.mjs` binds the server to `127.0.0.1` and prints a per-start token. `bridge/server.mjs` exports `createHandler({ token, run, engine, origins, ...limits })`. `bridge/runner.mjs` exports `createRunner(engine, command, customArgs?, reportError?)`, which returns a runner that accepts a prompt and an abort signal.

| Endpoint | Contract |
| --- | --- |
| `GET /health` | Checks the Bearer token and returns `{ ok: true, engine, vision: false }`. The connection test uses this endpoint. |
| `POST /v1/chat/completions` | Accepts a Bearer token and OpenAI-compatible JSON messages with text content. Returns a non-streaming `choices[0].message.content` response. Errors use `{ error: { message } }`. |
| `OPTIONS` on either route | Handles credential-free CORS preflight from allowlisted browser origins for the route's method and supported headers. |

The bridge checks the request Host and browser Origin, rejects oversized requests, limits concurrent CLI calls, and passes cancellation through to the runner on disconnect or timeout. See the [bridge setup guide](bridge.md) and the [pipeline and results guide](pipeline.md).

## File ownership (avoid merge conflicts)

After this unified baseline, Codex and Antigravity work in **separate worktrees** from eat/v1-unified. Do not cross ownership. Do not both force-push or rewrite the same history.

| Owner | Branch | May edit | Must not edit |
| --- | --- | --- | --- |
| **Codex** | eat/backend | src/lib/**, ridge/**, and unit tests for those modules. May add exported types/functions and update this contract. | src/components/**, src/styles.css, src/i18n/**, src/theme/**, src/demo/**, PWA/icons, Playwright 2e/**, screenshots, user-facing README visuals. |
| **Antigravity** | eat/frontend | src/components/**, src/styles.css, src/i18n/**, src/theme/**, src/demo/**, PWA, 2e/**, screenshots, user-facing docs. | Pipeline / matcher / LLM / providers / bridge / import / export / projectDb logic under src/lib/** and ridge/**. |
| **Shared wiring** | owned by Antigravity after unify | src/App.tsx, src/hooks/** (except pure data hooks that are thin wrappers), index.html, public/** when needed for UI. | — |

**If Codex needs a new UI hook-up:** export a typed API from src/lib, document it in this file, and stop. Do **not** edit App.tsx / components / hooks yourself — Antigravity wires the UI.

**Merge order into eat/v1-unified:** merge eat/backend first → verify (
pm ci, lint, test, build) → merge eat/frontend → verify again (including e2e). If a shared type must change, update this contract first, then the code.

**Rule of thumb:** components call src/lib functions; src/lib never imports components.
