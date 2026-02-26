# Implementation Status

## Done

- Monorepo with shared packages and dual hosts (Obsidian + desktop)
- Shared core data contracts
- LWW merge model for annotations
- Translation map store and translation markdown writer
- OpenAI-like provider wrapper
- Sentence alignment pipeline with left-column-first ordering
- Translation service with page/full modes and skip-references option
- Obsidian plugin scaffold with settings and translation commands
- Desktop shell scaffold with linked highlight preview
- Obsidian in-view PDF canvas rendering (single-page navigation + zoom)
- In-place highlight creation and persistence to `paper.annotations.json`
- Selection translation action wired to provider + cache flow
- Sentence panel hover/lock linking with source text layer highlighting
- Annotation editor popover (color/comment/save/delete)
- Notes bridge: create/open note block from annotation
- Protocol deep-link from notes back to Paper Reader with page + annotation focus
- Annotation render optimization for dense pages (visible-window filtering + fragment batch)
- Improved text layer geometry using PDF transform utilities
- Offset-anchored sentence map (`textPosition`) for stable PDF <-> panel linking
- SID binding now uses offset-first matching, with geometry/text as fallback only
- Stricter tagged translation parsing with SID order checks and missing-only retries
- Debug log toggle for alignment diagnostics in plugin settings

## In Progress Next

- Richer note sync updates (auto-refresh comment in existing note blocks)
- 2000-annotation stress test and viewport virtualization
