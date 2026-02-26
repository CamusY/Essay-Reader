import { type PdfTextBlock, type SourceSentence } from "@paper-reader/core";

function compactWhitespace(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function normalizeLine(text: string): string {
  return text
    .replace(/[\u00ad]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function looksSentenceEnd(text: string): boolean {
  return /[.!?]["')\]]?$/.test(text.trim());
}

function joinParts(parts: string[]): string {
  let output = "";
  for (const part of parts) {
    if (!part) {
      continue;
    }

    if (!output) {
      output = part;
      continue;
    }

    if (output.endsWith("-")) {
      output = `${output.slice(0, -1)}${part}`;
    } else {
      output = `${output} ${part}`;
    }
  }
  return compactWhitespace(output);
}

interface MergedLine {
  text: string;
  quads: number[][];
  y: number;
  x: number;
  height: number;
  textStart: number;
  textEnd: number;
}

function fallbackRange(block: PdfTextBlock, cursor: number): { start: number; end: number; nextCursor: number } {
  const normalized = normalizeLine(block.text);
  const start = cursor;
  const end = start + normalized.length;
  return { start, end, nextCursor: end + 1 };
}

function mergeHyphenatedLines(blocks: PdfTextBlock[]): MergedLine[] {
  const merged: MergedLine[] = [];
  let fallbackCursor = 0;

  for (let index = 0; index < blocks.length; index += 1) {
    const block = blocks[index];
    let text = normalizeLine(block.text);
    if (!text) {
      continue;
    }

    const fallback = fallbackRange(block, fallbackCursor);
    fallbackCursor = fallback.nextCursor;
    const start = block.textPosition?.start ?? fallback.start;
    const end = block.textPosition?.end ?? fallback.end;

    const quads = ((block.quads ?? []) as number[][]).filter((quad) => Array.isArray(quad) && quad.length >= 8);
    const line: MergedLine = {
      text,
      quads: [...quads],
      y: block.y,
      x: block.x,
      height: Math.max(1, block.height),
      textStart: start,
      textEnd: end
    };

    while (line.text.endsWith("-") && index + 1 < blocks.length) {
      const next = blocks[index + 1];
      const nextText = normalizeLine(next.text);
      if (!nextText) {
        break;
      }
      line.text = `${line.text.slice(0, -1)}${nextText}`;
      const nextQuads = ((next.quads ?? []) as number[][]).filter((quad) => Array.isArray(quad) && quad.length >= 8);
      line.quads.push(...nextQuads);
      line.height = Math.max(line.height, next.height);
      const nextFallback = fallbackRange(next, fallbackCursor);
      fallbackCursor = nextFallback.nextCursor;
      const nextStart = next.textPosition?.start ?? nextFallback.start;
      const nextEnd = next.textPosition?.end ?? nextFallback.end;
      line.textStart = Math.min(line.textStart, nextStart);
      line.textEnd = Math.max(line.textEnd, nextEnd);
      index += 1;
      if (!line.text.endsWith("-")) {
        break;
      }
    }

    merged.push(line);
  }

  return merged;
}

function hardBoundary(current: MergedLine, next: MergedLine | undefined): boolean {
  if (!next) {
    return true;
  }
  const gap = next.y - (current.y + current.height);
  const gapThreshold = Math.max(current.height, next.height) * 1.2;
  if (gap > gapThreshold) {
    return true;
  }

  const indentShift = Math.abs(next.x - current.x);
  if (indentShift > Math.max(18, current.height * 2.4)) {
    return true;
  }

  return false;
}

export function buildSourceSentences(page: number, blocks: PdfTextBlock[]): SourceSentence[] {
  const lines = mergeHyphenatedLines([...blocks]);

  const units: Array<{ sourceText: string; quads: number[][]; textStart: number; textEnd: number }> = [];
  let parts: string[] = [];
  let quads: number[][] = [];
  let textStart = 0;
  let textEnd = 0;

  function flush(): void {
    const sourceText = joinParts(parts);
    if (!sourceText) {
      parts = [];
      quads = [];
      textStart = 0;
      textEnd = 0;
      return;
    }
    units.push({ sourceText, quads: [...quads], textStart, textEnd });
    parts = [];
    quads = [];
    textStart = 0;
    textEnd = 0;
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    if (parts.length === 0) {
      textStart = line.textStart;
      textEnd = line.textEnd;
    } else {
      textStart = Math.min(textStart, line.textStart);
      textEnd = Math.max(textEnd, line.textEnd);
    }
    parts.push(line.text);
    if (line.quads.length > 0) {
      quads.push(...line.quads);
    }

    const currentText = joinParts(parts);
    const next = lines[index + 1];
    const shouldFlush =
      looksSentenceEnd(line.text) ||
      currentText.length >= 280 ||
      (hardBoundary(line, next) && currentText.length >= 40);

    if (shouldFlush) {
      flush();
    }
  }

  flush();

  return units.map((unit, index) => ({
    sid: `p${page}-s${index + 1}`,
    page,
    sourceText: unit.sourceText,
    textPosition: {
      start: Math.max(0, Math.floor(unit.textStart)),
      end: Math.max(0, Math.floor(unit.textEnd))
    },
    quads: unit.quads
  }));
}
