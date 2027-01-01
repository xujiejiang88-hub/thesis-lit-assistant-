# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Fixed

- Deep-read claim text cannot add a number that is missing from its evidence. Text locations must match the page that contains the quote. Methods and limitations fall back to verified excerpts when they introduce unsupported numbers. Image claims stay only when that page was sent and the page text layer contains the quoted numbers; an empty text layer is labeled as a model-only image read and is not treated as a verified note. Thesis typesetting receives those verified claims instead of unchecked method notes. Number checks accept a trailing sentence period, full-width digits, and comma thousand separators. Ordinary spaces between numbers stay separate. Short image quotes can sit next to Chinese characters or a following unit symbol, and still cannot match inside a longer token such as µmol, CO₂, 12th, or 12-15.

- Imported conference papers, books, theses, chapters, and reports keep the year, proceedings title, publisher, and publication place in GB/T 7714-2015, RIS, and BibTeX. Web pages, standards, patents, and newspapers format as [EB/OL], [S], [P], and [N]. RIS export omits an ID that citation-js would cut at a comma.

- Deep-read says full text and figures only when page images or uploaded figures were actually sent. The short label states how many pages were processed, and mentions skipped pages only when the page cap truncates the PDF. If stored OA text has no PDF bytes, a legal OA PDF is fetched again when images are needed. Uploaded PDFs stay in IndexedDB and uploaded figures stay on the project, so a later deep-read can still send them.

### Added

- Deep-read for papers the user chooses to cite. Legal OA PDFs (OpenAlex / Unpaywall / arXiv / PMC) and uploaded PDFs are read in page chunks up to a configurable cap. Scanned pages and figure/table pages are rendered for vision-capable models and labeled `page image (model-read)`; text-only models say those pages were not OCR'd.

### Changed

- After stage 1 of the 6-stage thesis workflow pauses, the next screen is literature search. An unfinished stage’s main button runs that stage instead of marking it done, and an empty query box shows the exact OpenAlex / Crossref fallback before anything is searched.

### Added

- **Key-free demo mode (`src/demo/`)**: Bundled 7 real OpenAlex papers on electrocatalytic CO2 reduction on copper-based catalysts (`CO2 电催化还原 铜基催化剂`) along with clearly labeled sample keywords, summaries, and a literature-review outline. Zero external AI network requests are made in demo mode.
- **Bilingual i18n (`src/i18n/`)**: Typed Simplified Chinese (`zh`, default) and English (`en`) dictionaries persisted in `localStorage`, updating `<html lang>` and document title dynamically.
- **Light (Sand) & Dark theme system (`src/theme/`, `src/styles.css`)**: Quiet surfaces, compact typography, ~18px rounded inputs, accent blue CTAs, automatic `prefers-color-scheme` detection, and a one-click theme toggle.
- **Local-AI-first onboarding copy**: Highlights using local installed AI CLIs (Codex, Antigravity, Grok via local bridge) without extra cloud keys, with API keys as an optional fallback.
- **Installable PWA + offline app shell**: Web manifest, generated PNG/SVG icons, and Workbox service worker respecting `/thesis-lit-assistant-/` while keeping external API calls strictly `NetworkOnly`.
- **Playwright end-to-end test suite (`e2e/`)**: Deterministic Chromium tests mocking external APIs for demo mode, reading list add/remove, GB/T 7714 export download, settings dialog keyboard access, theme toggle, and language switching (`npm run e2e`).
- **Repository documentation & CI**: Rewritten bilingual `README.md` with fresh screenshots, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, GitHub Issue/PR templates, `docs/repo-metadata.md`, and `.github/workflows/ci.yml`.

### Changed

- Improved accessibility and mobile responsiveness across header, filters, paper cards, dialogs, and toast/status announcements (`aria-live`, focus-visible rings, touch target sizing).

## [1.0.0] - 2026-12-06

### Added

- Initial static web application for chemical-engineering undergraduate theses.
- OpenAlex, Crossref, and optional Semantic Scholar search with DOI deduplication and OpenAlex inverted-index abstract reconstruction.
- Keyword suggestions, per-paper summaries, and citation-verified review outlines.
- Local reading list with notes, tags, JSON import/export, and GB/T 7714-2015 / BibTeX export.
- GitHub Pages deployment workflow (`.github/workflows/pages.yml`).
