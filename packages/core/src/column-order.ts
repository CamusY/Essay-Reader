import type { PdfTextBlock } from "./types";

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid] ?? 0;
}

function sortByReadingLine(a: PdfTextBlock, b: PdfTextBlock): number {
  const lineTolerance = Math.max(2, Math.min(a.height, b.height) * 0.55);
  if (Math.abs(a.y - b.y) > lineTolerance) {
    return a.y - b.y;
  }
  return a.x - b.x;
}

function pageBounds(blocks: PdfTextBlock[]): { minX: number; maxX: number; width: number } {
  const minX = Math.min(...blocks.map((block) => block.x));
  const maxX = Math.max(...blocks.map((block) => block.x + block.width));
  return {
    minX,
    maxX,
    width: Math.max(1, maxX - minX)
  };
}

function detectTwoColumns(blocks: PdfTextBlock[]): {
  enabled: boolean;
  splitX: number;
  gutter: number;
} {
  if (blocks.length < 14) {
    return { enabled: false, splitX: 0, gutter: 0 };
  }

  const bounds = pageBounds(blocks);
  const centers = blocks.map((block) => block.x + block.width / 2);
  const splitX = median(centers);

  const left = blocks.filter((block) => block.x + block.width / 2 < splitX);
  const right = blocks.filter((block) => block.x + block.width / 2 >= splitX);
  const enoughEachSide = left.length >= Math.max(6, blocks.length * 0.22) && right.length >= Math.max(6, blocks.length * 0.22);
  if (!enoughEachSide) {
    return { enabled: false, splitX, gutter: 0 };
  }

  const leftRightEdge = Math.max(...left.map((block) => block.x + block.width));
  const rightLeftEdge = Math.min(...right.map((block) => block.x));
  const gutter = rightLeftEdge - leftRightEdge;
  const gutterWideEnough = gutter > bounds.width * 0.07;
  return {
    enabled: gutterWideEnough,
    splitX,
    gutter: Math.max(0, gutter)
  };
}

function isSpanningBlock(block: PdfTextBlock, splitX: number, pageWidth: number, gutter: number): boolean {
  const left = block.x;
  const right = block.x + block.width;
  const wide = block.width >= pageWidth * 0.72;
  const crossSplit = left < splitX - gutter * 0.2 && right > splitX + gutter * 0.2;
  return wide || crossSplit;
}

export function sortBlocksLeftThenRight(blocks: PdfTextBlock[]): PdfTextBlock[] {
  if (blocks.length <= 1) {
    return blocks;
  }

  const normalized = [...blocks].sort(sortByReadingLine);
  const bounds = pageBounds(normalized);
  const layout = detectTwoColumns(normalized);
  if (!layout.enabled) {
    return normalized;
  }

  const bodyBlocks = normalized.filter((block) => !isSpanningBlock(block, layout.splitX, bounds.width, layout.gutter));
  if (bodyBlocks.length === 0) {
    return normalized;
  }

  const bodyTop = Math.min(...bodyBlocks.map((block) => block.y));
  const bodyBottom = Math.max(...bodyBlocks.map((block) => block.y + block.height));

  const spanTop = normalized
    .filter((block) => isSpanningBlock(block, layout.splitX, bounds.width, layout.gutter))
    .filter((block) => block.y + block.height <= bodyTop + Math.max(block.height, 10))
    .sort(sortByReadingLine);

  const spanBottom = normalized
    .filter((block) => isSpanningBlock(block, layout.splitX, bounds.width, layout.gutter))
    .filter((block) => block.y >= bodyBottom - Math.max(block.height, 10))
    .sort(sortByReadingLine);

  const left = bodyBlocks
    .filter((block) => block.x + block.width / 2 < layout.splitX)
    .sort(sortByReadingLine);
  const right = bodyBlocks
    .filter((block) => block.x + block.width / 2 >= layout.splitX)
    .sort(sortByReadingLine);

  if (left.length === 0 || right.length === 0) {
    return normalized;
  }

  const middleSpan = normalized
    .filter((block) => isSpanningBlock(block, layout.splitX, bounds.width, layout.gutter))
    .filter((block) => !spanTop.includes(block) && !spanBottom.includes(block))
    .sort(sortByReadingLine);

  return [...spanTop, ...left, ...middleSpan, ...right, ...spanBottom];
}
