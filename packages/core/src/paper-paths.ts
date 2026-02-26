import type { PaperPaths } from "./types";

function trimTrailingSlash(path: string): string {
  if (path.endsWith("/")) {
    return path.slice(0, -1);
  }
  return path;
}

export function makePaperPaths(baseDir: string): PaperPaths {
  const normalizedBase = trimTrailingSlash(baseDir);
  const parts = normalizedBase.split("/");
  const paperId = parts[parts.length - 1] ?? "paper";
  return {
    paperId,
    baseDir: normalizedBase,
    pdfPath: `${normalizedBase}/paper.pdf`,
    annotationsPath: `${normalizedBase}/paper.annotations.json`,
    notesPath: `${normalizedBase}/paper.notes.md`,
    translationMapPath: `${normalizedBase}/paper.translation.map.json`,
    translationMarkdownPath: `${normalizedBase}/paper.translation.zh.md`,
    translationCachePath: `${normalizedBase}/paper.translation.cache.json`
  };
}
