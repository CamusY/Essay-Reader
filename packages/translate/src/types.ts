import type { SourceSentence, TargetSentence, PdfTextBlock } from "@paper-reader/core";

export interface OpenAiLikeConfig {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  chatPath: string;
  timeoutMs: number;
  customHeaders?: Record<string, string>;
}

export interface TranslateAlignedInput {
  page: number;
  targetLang: "zh-CN";
  sentences: SourceSentence[];
  contextBefore?: string[];
}

export interface TranslationProvider {
  translateAligned(input: TranslateAlignedInput): Promise<TargetSentence[]>;
}

export interface PdfTextExtractor {
  getPageCount(pdfPath: string): Promise<number>;
  getPageBlocks(pdfPath: string, page: number): Promise<PdfTextBlock[]>;
}

export interface TranslationTaskOptions {
  skipReferences: boolean;
  promptVersion: string;
}

export interface TranslationProgress {
  kind: "page" | "all";
  currentPage: number;
  totalPages: number;
  donePages: number;
  skippedPages: number;
}
