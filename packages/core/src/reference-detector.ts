const REFERENCE_HEADERS = [
  "references",
  "bibliography",
  "reference",
  "参考文献"
];

export function startsReferenceSection(pageText: string): boolean {
  const normalized = pageText.trim().toLowerCase();
  return REFERENCE_HEADERS.some((header) => normalized.startsWith(header));
}
