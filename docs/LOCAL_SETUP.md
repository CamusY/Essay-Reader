# Local Setup

## 1) Install

```bash
npm install
```

## 2) Build shared packages and apps

```bash
npm run build
```

## 3) Install Obsidian plugin locally

Copy files from:

`apps/obsidian-plugin/dist/`

to your vault plugin folder:

`.obsidian/plugins/paper-reader-suite/`

Required files:

- `main.js`
- `manifest.json`
- `styles.css`
- `versions.json`
- `pdf.worker.mjs`

Then enable **Paper Reader Suite** in Obsidian community plugins.

## 4) Run desktop shell

Web shell:

```bash
npm run dev --workspace @paper-reader/desktop
```

Tauri shell:

```bash
npm run tauri:dev --workspace @paper-reader/desktop
```
