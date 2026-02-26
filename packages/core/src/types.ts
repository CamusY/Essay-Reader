export interface ReaderSettings {
  apiBaseUrl: string;
  apiKey: string;
  model: string;
  chatPath: string;
  customHeadersJson: string;
  targetLang: "zh-CN";
  timeoutMs: number;
  concurrency: number;
  enableCache: boolean;
  cacheTtlDays: number;
  skipReferencesByDefault: boolean;
  debugLog: boolean;
}

export interface AnnotationItem {
  id: string;
  page: number;
  quadPoints: number[];
  textQuote: string;
  textPosition: TextPosition;
  color: string;
  comment?: string;
  noteBlockId?: string;
  deleted: boolean;
  createdAt: string;
  updatedAt: string;
  deviceId: string;
}

export interface TextPosition {
  start: number;
  end: number;
}

export interface AnnotationDoc {
  version: 1;
  paperId: string;
  pdfPath: string;
  updatedAt: string;
  items: AnnotationItem[];
}

export interface SourceSentence {
  sid: string;
  page: number;
  sourceText: string;
  textPosition: TextPosition;
  quads: number[][];
}

export interface TargetSentence {
  sid: string;
  zhText: string;
}

export interface TranslationMapItem extends SourceSentence, TargetSentence {}

export interface TranslationMapPage {
  items: TranslationMapItem[];
}

export interface TranslationMapDoc {
  version: 1;
  paperId: string;
  sourcePdf: string;
  pages: Record<number, TranslationMapPage>;
  updatedAt: string;
}

export interface TranslationCacheEntry {
  cacheKey: string;
  paperId: string;
  page: number;
  sourceHash: string;
  model: string;
  targetLang: string;
  promptVersion: string;
  output: string;
  createdAt: string;
}

export interface TranslationCacheDoc {
  version: 1;
  paperId: string;
  updatedAt: string;
  entries: TranslationCacheEntry[];
}

export interface PaperPaths {
  paperId: string;
  baseDir: string;
  pdfPath: string;
  annotationsPath: string;
  notesPath: string;
  translationMapPath: string;
  translationMarkdownPath: string;
  translationCachePath: string;
}

export interface PdfTextBlock {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  textPosition?: TextPosition;
  quads?: number[][];
}
