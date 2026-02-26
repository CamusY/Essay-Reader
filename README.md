# Paper Reader Suite

Obsidian-first paper reading toolkit with a desktop companion scaffold.

The project focuses on reading and annotating PDFs inside Obsidian, with bilingual sentence alignment and translation workflows designed for academic papers.

## Features

- In-place PDF viewing in Obsidian with highlight/annotation editing
- Linked bilingual panel (source/zh) with reverse hover and lock behavior
- Translation modes: selection, current page, full paper
- Strict tagged translation pipeline to keep SID alignment stable
- Full translation output to `paper.translation.zh.md`
- Sidecar-first storage (safe for Vault sync and versioning)
- Reader UX tools: split-pane resize, edge-trigger wheel page turn, fit-width/fit-page zoom

## Monorepo Structure

- `apps/obsidian-plugin`: main host (current production focus)
- `apps/desktop`: desktop shell scaffold
- `packages/core`: shared models, sidecar stores, merge logic
- `packages/translate`: sentence alignment + provider orchestration
- `packages/pdf-viewer`: shared linked-pane UI primitives
- `docs/`: setup and current implementation status

## Sidecar Contract

Each paper is stored under:

```text
Papers/<paper-id>/
  paper.pdf
  paper.annotations.json
  paper.notes.md
  paper.translation.map.json
  paper.translation.zh.md
  paper.translation.cache.json
```

## Requirements

- Node.js `>=20`
- npm `>=10`
- Obsidian (for plugin runtime)

## Local Setup

```bash
npm install
npm run build
```

For detailed local usage, see `docs/LOCAL_SETUP.md`.

## Install Obsidian Plugin Locally

1. Build plugin artifacts:

```bash
npm run build --workspace @paper-reader/obsidian-plugin
```

2. Copy files from `apps/obsidian-plugin/dist/` to:

```text
.obsidian/plugins/paper-reader-suite/
```

Required files:

- `main.js`
- `manifest.json`
- `styles.css`
- `versions.json`
- `pdf.worker.mjs`

3. Enable **Paper Reader Suite** in Obsidian community plugins.

## Configure API

In plugin settings, configure:

- `API Base URL`
- `API Key`
- `Model`
- `Chat Path` (default: `/v1/chat/completions`)
- Optional custom headers JSON

## Usage

- Open any PDF in Obsidian and run command: `Open Paper Reader for current PDF`
- Create highlights from selection
- Translate selection/page/full paper
- Use side panel to inspect aligned EN/ZH sentences
- Hover either side to highlight linked source spans in PDF
- Resize center splitter to tune reading vs alignment space
- Use `Fit Width` or `Fit Page` for zoom presets
- Scroll to page edge and continue wheel to flip pages

## Translation Behavior

- Output language: Simplified Chinese (`zh-CN`)
- Full translation can skip references by default
- If translation is already running, UI shows `正在翻译中`
- For page `N`, first translation chunk receives previous page tail context (last 2 segments)

## Current Status

See `docs/STATUS.md` for implemented and in-progress items.

## License

Internal project. Add a LICENSE file if you plan to open-source publicly.
