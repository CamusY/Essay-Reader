import { type App, TFile, normalizePath } from "obsidian";
import type { PdfTextBlock } from "@paper-reader/core";
import type { PdfTextExtractor } from "@paper-reader/translate";
import { getDocument, Util } from "pdfjs-dist/legacy/build/pdf.mjs";

interface PdfTextItem {
  str: string;
  width: number;
  transform: [number, number, number, number, number, number];
  hasEOL?: boolean;
}

interface RawPdfTextBlock extends PdfTextBlock {
  quads: number[][];
}

interface PositionedTextItem {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  quad: number[];
  hasEOL: boolean;
  textStart: number;
  textEnd: number;
}

function asTextItem(item: unknown): PdfTextItem | null {
  if (item && typeof item === "object" && "str" in item) {
    return item as PdfTextItem;
  }
  return null;
}

function normalizeTextPart(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function mergeLineBlocks(items: PositionedTextItem[]): PdfTextBlock[] {
  const lines: RawPdfTextBlock[] = [];
  let current: RawPdfTextBlock | null = null;

  for (const item of items) {
    const text = normalizeTextPart(item.text);
    if (!text) {
      if (item.hasEOL && current) {
        lines.push(current);
        current = null;
      }
      continue;
    }

    if (!current) {
      current = {
        text,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        textPosition: { start: item.textStart, end: item.textEnd },
        quads: [item.quad]
      };
      if (item.hasEOL) {
        lines.push(current);
        current = null;
      }
      continue;
    }

    const sameLine = Math.abs(item.y - current.y) <= Math.max(3, Math.min(current.height, item.height) * 0.8);
    if (!sameLine) {
      lines.push(current);
      current = {
        text,
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        textPosition: { start: item.textStart, end: item.textEnd },
        quads: [item.quad]
      };
      if (item.hasEOL) {
        lines.push(current);
        current = null;
      }
      continue;
    }

    const gap = item.x - (current.x + current.width);
    const noSpaceJoin = /-$/.test(current.text);
    const joiner = noSpaceJoin ? "" : gap > Math.max(2, item.height * 0.08) ? " " : "";
    const leftText = noSpaceJoin ? current.text.replace(/-$/, "") : current.text;
    current.text = `${leftText}${joiner}${text}`;
    current.width = Math.max(current.width, item.x + item.width - current.x);
    current.height = Math.max(current.height, item.height);
    const currentStart = current.textPosition?.start ?? item.textStart;
    const currentEnd = current.textPosition?.end ?? item.textEnd;
    current.textPosition = {
      start: Math.min(currentStart, item.textStart),
      end: Math.max(currentEnd, item.textEnd)
    };
    current.quads.push(item.quad);

    if (item.hasEOL) {
      lines.push(current);
      current = null;
    }
  }

  if (current) {
    lines.push(current);
  }

  return lines;
}

export class PdfJsTextExtractor implements PdfTextExtractor {
  constructor(private readonly app: App) {}

  private async loadDocument(pdfPath: string) {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(pdfPath));
    if (!(file instanceof TFile)) {
      throw new Error(`PDF not found: ${pdfPath}`);
    }
    const bytes = await this.app.vault.readBinary(file);
    const loadingTask = getDocument({ data: bytes, disableWorker: true } as any);
    return loadingTask.promise;
  }

  async getPageCount(pdfPath: string): Promise<number> {
    const doc = await this.loadDocument(pdfPath);
    const count = doc.numPages;
    await doc.destroy();
    return count;
  }

  async getPageBlocks(pdfPath: string, page: number): Promise<PdfTextBlock[]> {
    const doc = await this.loadDocument(pdfPath);
    const pdfPage = await doc.getPage(page);
    const viewport = pdfPage.getViewport({ scale: 1 });
    const textContent = await pdfPage.getTextContent();

    let textCursor = 0;
    const positionedItems: PositionedTextItem[] = textContent.items
      .map(asTextItem)
      .filter((item): item is PdfTextItem => item != null)
      .map((item) => {
        const normalized = item.str.replace(/\s+/g, " ");
        const textStart = textCursor;
        const textEnd = textStart + normalized.length;
        textCursor = textEnd + 1;
        const tx = (Util as any).transform(viewport.transform, item.transform);
        const fontHeight = Math.max(8, Math.hypot(tx[2], tx[3]));
        const width = Math.max(1, Math.abs(item.width || tx[0]));
        const height = fontHeight;
        const x = tx[4];
        const y = viewport.height - tx[5] - fontHeight;
        const quad = [x, y, x + width, y, x + width, y + height, x, y + height];
        return {
          text: item.str,
          x,
          y,
          width,
          height,
          quad,
          hasEOL: Boolean(item.hasEOL),
          textStart,
          textEnd
        };
      });

    const blocks = mergeLineBlocks(positionedItems);

    await doc.destroy();
    return blocks;
  }
}
