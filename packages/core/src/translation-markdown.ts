export interface TranslationMarkdownMeta {
  paperId: string;
  sourcePdf: string;
  model: string;
  generatedAt: string;
  referencesSkipped: boolean;
}

function ensureFrontmatter(text: string, meta: TranslationMarkdownMeta): string {
  const frontmatter = [
    "---",
    `paperId: ${meta.paperId}`,
    `sourcePdf: ${meta.sourcePdf}`,
    `model: ${meta.model}`,
    `generatedAt: ${meta.generatedAt}`,
    `referencesSkipped: ${meta.referencesSkipped}`,
    "---",
    "",
    "# Full Translation",
    ""
  ].join("\n");

  if (text.startsWith("---\n")) {
    const end = text.indexOf("\n---\n", 4);
    if (end >= 0) {
      return `${frontmatter}${text.slice(end + 5)}`;
    }
  }
  return `${frontmatter}${text}`;
}

function pageMarkers(page: number): { start: string; end: string } {
  return {
    start: `<!-- PAGE:${page}:START -->`,
    end: `<!-- PAGE:${page}:END -->`
  };
}

export function upsertTranslatedPage(
  existing: string,
  meta: TranslationMarkdownMeta,
  page: number,
  body: string
): string {
  const withFrontmatter = ensureFrontmatter(existing, meta);
  const markers = pageMarkers(page);
  const section = [
    markers.start,
    `## Page ${page}`,
    "",
    body.trim(),
    "",
    markers.end,
    ""
  ].join("\n");

  const startIndex = withFrontmatter.indexOf(markers.start);
  const endIndex = withFrontmatter.indexOf(markers.end);

  if (startIndex >= 0 && endIndex > startIndex) {
    return `${withFrontmatter.slice(0, startIndex)}${section}${withFrontmatter.slice(endIndex + markers.end.length + 1)}`;
  }

  return `${withFrontmatter.trimEnd()}\n\n${section}`;
}
