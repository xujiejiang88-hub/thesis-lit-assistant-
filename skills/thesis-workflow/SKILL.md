---
name: thesis-workflow
description: Formalized 6-stage Chinese-first thesis literature & drafting workflow (Ingest & AI normalization, multi-source open search with priority + [AI推荐], GB/T 7714 typesetting, figures/tables/PPT, honest quality review, and Formal + AI Collaboration dual-package export). Portable across Codex, Antigravity, Cursor, Claude, and other agents.
---

# Thesis Workflow Skill（毕业论文六阶段全流程工作流）

A portable, agent-agnostic workflow skill for organizing raw thesis materials, searching open academic databases, drafting Chinese thesis-structured text with GB/T 7714-2015 citations, generating tables/charts/defense slides, running **honest** academic quality review, and exporting two complementary packages (**正式版** + **AI 协作版**).

> **Portability**: This skill is self-contained and generic. It works in Codex, Antigravity, Cursor, Claude Code, or any CLI/IDE agent with file and HTTP/Node access — no vendor-specific UI internals required.

---

## Hard Limits & Ethical Boundaries (NON-NEGOTIABLE)

1. **NEVER fabricate papers, authors, years, venues, DOIs, or experimental data.** Every `[n]` citation must map to a verified real record returned by an open metadata API or imported by the user.
2. **Claim-Evidence Gate**: Every literature-attributed claim in the draft must carry a valid `[n]` citation, and every discussion claim matched to literature must cite a verbatim substring quote from the paper's real abstract (or legal OA text). Unverified claims MUST be flagged `无文献支撑`.
3. **NEVER scrape Google Scholar, CNKI (知网), Wanfang, VIP, or bypass paywalls.** For Google Scholar and CNKI, provide official search deep-link URLs only and ask the user to manually browse/export BibTeX, RIS, EndNote, NoteExpress, or RefWorks files.
4. **NEVER implement or perform 「降AI」 (AI-detector evasion) or 「降重」 as plagiarism-checker evasion** (e.g., bypassing 知网 / 维普 / Turnitin / GPTZero). Stage 5 performs **honest academic quality review only**: flagging unsupported claims, overly similar/repeated passages, and missing citations, and asking the author to revise honestly while preserving meaning and accurate citations.
5. **NEVER report fake Impact Factor (影响因子 / JCR IF).** Report `被引次数` (citation count) from real open metadata only.
6. **NEVER write API keys or bridge tokens into exported files, Markdown, JSON, or Git commits.**

---

## Inputs

Collect from the user before Stage 1 (missing items are allowed and logged honestly as data gaps):

- **Topic (`topic`)**: Research topic / working thesis title (Chinese or bilingual).
- **Raw materials (`materials/`)**:
  - Drafts / notes: `.md`, `.txt`, `.docx`
  - Experimental data tables: `.csv`, `.xlsx`
  - Figures / plots: `.png`, `.jpg`, `.webp`, `.gif` (with captions/units if available)
- **Imported references (`imports/`)** (optional): `.ris`, `.bib`, `.enw`, `.xml`, `.net`, `.txt` (e.g., exported from CNKI / Google Scholar / Zotero), or a plain DOI list.
- **Optional config**:
  - Polite contact email (`mailto`) for OpenAlex, Crossref, and Unpaywall.
  - Execution preference: `step` (pause after every stage for approval — recommended) or `auto`.

---

## Human Intervention Rules (Applies to EVERY Stage)

At the end of every stage (and whenever interrupted), present a concise summary and offer these controls:

- **编辑 (Edit)**: Let the user modify any generated text, query, source order, table, figure, or slide directly.
- **跳过 (Skip)**: Mark the stage `skipped` and move on without blocking downstream stages or exports.
- **重跑本步 (Rerun stage)**: Before overwriting any user-edited artifact (**dirty-edit protection**), ask whether to *keep user edits and fill missing parts* or *confirm overwrite*.
- **通过并继续 (Approve & continue)**: Mark the stage `done` and proceed to the next stage.
- **按这个要求继续 (Mid-run steering)**: Accept ad-hoc instructions (e.g., "focus on the last 5 years", "compare Faradaic efficiency and stability") and apply them to the active/next stage without violating any Hard Limit.
- **暂停 (Pause)**: Save state cleanly so the workflow can resume later from the exact checkpoint.

---

## Available Tools & Open APIs (Matching This Repository)

Agents running inside or alongside this repository can reuse these open endpoints and libraries directly:

| Capability | Endpoint / Tool | Notes |
| --- | --- | --- |
| Primary open search | **OpenAlex** `https://api.openalex.org/works` | Pass `mailto=<email>`; reconstruct `abstract_inverted_index`; read `cited_by_count`, `doi`, `best_oa_location`. |
| Secondary DOI/metadata | **Crossref** `https://api.crossref.org/works` | Pass `mailto=<email>`; authoritative DOI metadata & year/venue. |
| Optional CS/AI search | **Semantic Scholar** `https://api.semanticscholar.org/graph/v1/paper/search` | Off by default due to unauthenticated `429` rate limits; respect `Retry-After`. |
| Legal Open Access lookup | **Unpaywall** `https://api.unpaywall.org/v2/{doi}?email=<email>` | Legal OA landing/PDF URLs only; never paywalled scraping. |
| External manual search | **Official Deep Links Only** | Google Scholar: `https://scholar.google.com/scholar?q=<encoded>`<br>CNKI: `https://kns.cnki.net/kns8s/defaultresult/index?kw=<encoded>` |
| Reference formatting | **citation-js** + `vendor/csl/china-national-standard-gb-t-7714-2015-numeric.csl` | Generates deterministic GB/T 7714-2015 `[1] ... [J].` + BibTeX + RIS. |
| Local AI execution (optional) | **Local Bridge** `npm run bridge -- --engine <codex\|agy\|multi\|custom>` | Loopback `127.0.0.1` OpenAI-compatible bridge with per-start Bearer token. `multi` lets Codex and Antigravity share the same thesis workflow by handling assigned stages. |
| Offline validation helper | `node skills/thesis-workflow/scripts/check-handoff.mjs` | Verifies `[n]` citations against `sources.json`, flags repeated passages, and validates `ai-handoff.json`. |

---

## Six-Stage Workflow Contract

### Stage 1 — Ingest & AI校正 (Normalize & Inventory)

- **Input**: `topic`, uploaded raw drafts/notes/CSV/XLSX/figures, and imported references.
- **Work**:
  1. Parse and inventory every file (type, row/column range, image caption status).
  2. Normalize the working title, 2–3 sentence research objective, and candidate findings **strictly traceable** to the user's files (`[filename] ...`).
  3. List honest **data gaps** (missing units, sample sizes, control conditions, or missing Chinese core references).
  4. For existing drafts, extract the research question, the closest documented prior work, the specific gap, the author's insight, the method, and the main findings. Mark each as supported, unclear, or missing. Use the checkpoint to ask for missing evidence together.
- **Hard check**: Zero invented numbers, zero invented papers.
- **Checkpoint**: Pause for user edits / skip / approve.

### Stage 2 — Search (Multi-Source + `[AI推荐]` + Deep Links)

- **Input**: Normalized topic/findings + user source priority config.
- **Work**:
  1. Present an **`[AI推荐]`** block proposing:
     - Built-in source priority order among `openalex`, `crossref`, `imported`, and optional `semanticscholar`.
     - Bilingual search queries (Chinese + English).
     - Official deep-link URLs for Google Scholar & CNKI so the user can export additional BibTeX/RIS records manually.
  2. Let the user accept `[AI推荐]` or reorder/toggle sources before querying.
  3. Fetch enabled open APIs, merge with imported references respecting source priority, deduplicate by normalized DOI, and allow sorting by **relevance**, **year (new→old / old→new)**, or **citation count (`被引次数`)**.
  4. Screen/rank candidates (up to 20 selected by default), protecting any user-toggled or reordered items (`userOverride`).
  5. Optionally enrich selected DOIs with legal OA links via Unpaywall when `mailto` is set.
  6. **Deep-read (user chooses which included papers)**:
     - Read a legal OA PDF automatically when OpenAlex `best_oa_location`, Unpaywall, arXiv, or PMC provides one.
     - Or read a PDF and figure images the user uploads (they obtained them legally, for example via their library).
     - Extract text in the client (pdf.js, Apache-2.0) for the whole PDF in chunks, up to a configurable page cap (default 40). Scanned pages and figure/table pages are rendered to JPEG and sent only when the model accepts images; label those notes `page image (model-read)` with the page number. Text-only models must be told those pages were not OCR'd. Do not use native PDF file-upload APIs; this stack speaks chat completions, which accepts images rather than PDF files.
     - For each paper record methods, key results with page or figure locations, limitations, and whether it supports or contrasts the user's work. Every model claim must include a verbatim span that occurs in the text actually read. Drop claims that fail that check.
     - If no full text can be fetched (CORS, HTML landing page, or no OA PDF), fall back to the abstract, say so, and point the user to upload a PDF or open the publisher/OA link.
     - Never use Sci-Hub, LibGen, or other pirate hosts. Never log in to CNKI or Google Scholar.
- **Output**: Verified `sources.json` (numbered `1..N`), source badges, DOI/OA links, and optional per-paper deep-read notes.

### Stage 3 — Typesetting / Citations / Corrections (Chinese Thesis Structure + GB/T 7714)

- **Input**: Stage 1 normalized materials + Stage 2 verified `sources.json`. When a deep-read exists, prefer its verified text over the abstract and keep its source label: abstract, how many pages were processed, and whether page images were actually sent. Later pages were skipped only when the page cap truncated the file. Papers without a deep-read stay abstract-only.
- **Work**:
  1. Draft or revise a Chinese thesis-structured manuscript:
     - Title, 中文摘要 (Abstract), 关键词 (Keywords)
     - Numbered chapters (e.g., `1 引言与研究背景`, `2 国内外研究进展`, `3 研究材料与方法`, `4 结果与讨论`, `5 结论与展望`)
  2. Bind every literature claim to exact `[n]` indices (`1 <= n <= N`). Do **not** ask the LLM to write the bibliography; generate it deterministically in **GB/T 7714-2015** from `sources.json`.
  3. Record a transparent list of terminology/structure/citation corrections.
  4. Run the **Citation Evidence Gate**: strip out-of-range `[n]` and unknown DOIs, and flag uncited substantive paragraphs as `无文献支撑`.
  5. Before drafting, map each core claim to a verified `[n]` or an original file and its table, row, or passage. Match the structure to the project: method and experimental theses connect a concrete gap to an insight, method and findings, while reviews organize documented approaches, agreements, disagreements and evidence boundaries. In the abstract and introduction, state the main result within the scope of the evidence and credit the closest documented work when discussing a gap. In methods, explain what each step solves and how it works. In results, match each claim to the relevant data and comparison conditions. Keep the author's terms, numbers and units. Use `[TODO: 具体需补的证据]` in place of unsupported facts or missing results. Keep the claim-evidence map and the most consequential edits with their reasons in the author's correction notes.
- **Intervention**: User may edit section-by-section or full Markdown, restyle a single section, or deepen a single paper/section.

### Stage 4 — Figures, Structured Tables & Defense PPT

- **Input**: Stage 1 CSV/XLSX tables & uploaded figures + Stage 3 thesis draft.
- **Work**:
  1. **Three-line academic tables (`三线表`)**: Extract real tables directly from CSV/XLSX without modifying numeric values; add table numbers, titles, and source-file notes.
  2. **Figures**: Keep user-uploaded figures with editable captions/placements, and generate clean bar/line charts strictly from numeric columns of user CSV/XLSX files. Allow the user to replace any figure image.
  3. **Defense / Progress PPT (`.pptx`)**: Have the AI design 6–8 slides with matching speaker notes and export an editable deck (e.g., via MIT `pptxgenjs`). Use an approved style reference URL and its accompanying brief, or the palette, fonts and layout types extracted from the author's local `.pptx` or `.potx`. Give each page a single finding or question. Use comparison layouts for parallel arguments, visuals for recorded data and a focused conclusion page. [Quarto Clean](https://grantmcdermott.com/quarto-revealjs-clean/demo.html) · [Touying University](https://github.com/touying-typ/touying/blob/main/examples/university.typ) · [SeaSlides Midnight](https://github.com/touying-typ/seaslides#theme-gallery)
  4. Tie each figure or table to one main claim. Open the caption with what the supplied data show. If the result or data are missing, record the proposed figure and required material in the author's notes as a `[TODO: …]`.
- **Hard check**: Every table cell and chart point must trace to user-provided data.

### Stage 5 — Honest Quality Review (NOT 降重 / 降AI)

- **Input**: Stage 3 manuscript, Stage 2 `sources.json`, and any Stage 1/Results claims.
- **Work** (run deterministic checks first, then optional AI academic review):
  1. **Unsupported claims (`unsupported-claim`)**: List paragraphs lacking `[n]` citations and discussion claims without verified verbatim abstract quotes.
  2. **Overly similar / repeated passages (`similar-passage`)**: Detect high n-gram/shingle overlap between paragraphs in the manuscript (≥ 42%) or near-verbatim copying from source abstracts (≥ 48%). Ask the author to synthesize in their own scholarly words while **preserving meaning and exact `[n]` citations**.
  3. **Missing or invalid citations (`missing-citation`, `citation-error`)**: Flag sentences containing attribution cues ("研究表明 / 文献报道 / prior studies") without `[n]`, plus out-of-range `[n]` or unknown DOIs.
  4. **Structure & clarity (`structure-clarity`)**: Honest academic critique (missing boundary conditions, unclear comparison, section transitions).
  5. **Missing evidence (`evidence-gap`)**: Find `[TODO]` and `[TODO: …]` in the abstract and body. Check that claims remain within their evidence, the abstract and body agree, and conclusions disclose any material limitation. Preserve outstanding placeholders in the AI handoff so the author can provide the missing material.
- **Output**: `quality-report.json` with `resolved` flags and author notes. Unresolved items feed directly into Stage 6's `leftoverIssues`.

### Stage 6 — Export TWO Packages

Always produce **two clearly separated packages**:

#### Package 1: 正式版 (`formal/`)
Clean thesis-ready deliverables:
- `thesis-formal.docx` — formatted Chinese thesis document (title, abstract, keywords, numbered headings, superscript `[n]`, academic three-line tables, embedded figures, GB/T 7714 references).
- `thesis-formal.md` — clean Markdown mirror with tables, figure captions, and GB/T 7714 references.
- `defense-slides.pptx` — editable defense presentation (when Stage 4 was not skipped).
- `references-gbt7714.txt`, `references.bib`, `references.ris`.

#### Package 2: AI 协作版 (`ai-collab/`)
Transparent collaboration handoff for Gemini / Grok / ChatGPT / Codex / Claude / other agents (**NOT** detector evasion):
- `ai-handoff.json` — structured schema:
  ```json
  {
    "schemaVersion": "1.0.0",
    "purpose": "transparent-ai-collaboration-handoff",
    "exportedAt": "ISO-8601",
    "ethicalBoundary": {
      "noFabricatedReferences": true,
      "noDetectorOrPlagiarismEvasion": true,
      "note": "..."
    },
    "topic": "...",
    "steering": "...",
    "workflowStageStatuses": {},
    "ingestedMaterials": [],
    "sources": [],
    "evidenceLinkedClaims": [],
    "outline": [],
    "tables": [],
    "figures": [],
    "slides": [],
    "leftoverIssues": [],
    "continuationPrompt": "..."
  }
  ```
- `ai-handoff.md` — readable summary of sources, evidence-linked claims, outline, leftover issues, and continuation prompt.
- `continuation-prompt.txt` — ready-to-paste prompt carrying all constraints into the next agent session.
- `references-gbt7714.txt`, `references.bib`.

---

## Quick Offline Validation Command

Before delivering Stage 6 exports in a CLI agent session, run:

```bash
node skills/thesis-workflow/scripts/check-handoff.mjs \
  --draft formal/thesis-formal.md \
  --handoff ai-collab/ai-handoff.json
```

The checker verifies:
- Every `[n]` in the draft maps to `1..sources.length` (flags any out-of-range citation).
- Paragraphs lacking `[n]` or showing high internal repetition are reported honestly.
- Draft `[TODO]` markers are reported as author follow-up warnings.
- `ai-handoff.json` contains required schema fields, ethical boundary flags, and zero leaked credential patterns.

## Writing method attribution

The intake, claim-to-evidence map, sectional drafting guidance and placeholder convention are adapted from v1.2 of **Best-Paper-Writing-Skill** by the project contributors (2026), licensed under CC BY 4.0. The adaptation uses Chinese thesis structure, verified `[n]` citations, the author's evidence checkpoints and discipline-appropriate limitations. The upstream paper excerpts and English style thresholds are outside this adaptation. [Source revision](https://github.com/gulucaptain/Best-Paper-Writing-Skill/tree/f10ba78efb1f9b6c79799acd884e73ef4d4e1145) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
