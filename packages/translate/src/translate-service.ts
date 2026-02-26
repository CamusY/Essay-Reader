import {
  buildTranslationCacheKey,
  startsReferenceSection,
  TranslationCacheStore,
  TranslationMapStore,
  type Clock,
  type PaperPaths,
  type SourceSentence,
  type TranslationMapItem,
  type WorkspaceAdapter,
  upsertTranslatedPage,
  type TranslationMarkdownMeta
} from "@paper-reader/core";
import type {
  PdfTextExtractor,
  TranslationProgress,
  TranslationProvider,
  TranslationTaskOptions
} from "./types";
import { buildSourceSentences } from "./sentence-aligner";

interface TranslateServiceDeps {
  workspace: WorkspaceAdapter;
  clock: Clock;
  provider: TranslationProvider;
  extractor: PdfTextExtractor;
}

export class TranslateService {
  private paused = false;

  private cancelled = false;

  private readonly cacheStore: TranslationCacheStore;

  private readonly mapStore: TranslationMapStore;

  constructor(private readonly deps: TranslateServiceDeps) {
    this.cacheStore = new TranslationCacheStore(deps.workspace, deps.clock);
    this.mapStore = new TranslationMapStore(deps.workspace, deps.clock);
  }

  pause(): void {
    this.paused = true;
  }

  resume(): void {
    this.paused = false;
  }

  cancel(): void {
    this.cancelled = true;
  }

  private buildContextBefore(sentences: SourceSentence[]): string[] {
    return sentences
      .map((item) => item.sourceText.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .slice(-2);
  }

  private async getPreviousPageContext(paths: PaperPaths, page: number): Promise<string[]> {
    if (page <= 1) {
      return [];
    }
    const previousBlocks = await this.deps.extractor.getPageBlocks(paths.pdfPath, page - 1);
    const previousSentences = buildSourceSentences(page - 1, previousBlocks);
    return this.buildContextBefore(previousSentences);
  }

  async translateSelection(input: {
    text: string;
    page: number;
    paperId: string;
    model: string;
    promptVersion: string;
    cachePath: string;
  }): Promise<string> {
    const normalizedText = input.text.replace(/\s+/g, " ").trim();
    const cacheKey = buildTranslationCacheKey({
      paperId: input.paperId,
      page: input.page,
      normalizedText,
      model: input.model,
      targetLang: "zh-CN",
      promptVersion: input.promptVersion
    });

    const hit = await this.cacheStore.get(input.cachePath, cacheKey);
    if (hit) {
      return hit.output;
    }

    const source = [
      {
        sid: `p${input.page}-s1`,
        page: input.page,
        sourceText: normalizedText,
        textPosition: { start: 0, end: normalizedText.length },
        quads: []
      }
    ];
    const translated = await this.deps.provider.translateAligned({
      page: input.page,
      targetLang: "zh-CN",
      sentences: source
    });

    const output = translated[0]?.zhText ?? "";
    await this.cacheStore.put(input.cachePath, {
      cacheKey,
      paperId: input.paperId,
      page: input.page,
      sourceHash: cacheKey,
      model: input.model,
      targetLang: "zh-CN",
      promptVersion: input.promptVersion,
      output,
      createdAt: this.deps.clock.nowIso()
    });
    return output;
  }

  async translatePage(
    paths: PaperPaths,
    page: number,
    options: TranslationTaskOptions,
    onProgress?: (progress: TranslationProgress) => void
  ): Promise<void> {
    const blocks = await this.deps.extractor.getPageBlocks(paths.pdfPath, page);
    const pageText = blocks.map((block) => block.text).join(" ");
    if (options.skipReferences && startsReferenceSection(pageText)) {
      onProgress?.({ kind: "page", currentPage: page, totalPages: page, donePages: 0, skippedPages: 1 });
      return;
    }

    const sourceSentences = buildSourceSentences(page, blocks);
    const contextBefore = await this.getPreviousPageContext(paths, page);
    const translated = await this.deps.provider.translateAligned({
      page,
      targetLang: "zh-CN",
      sentences: sourceSentences,
      contextBefore
    });

    const mapItems: TranslationMapItem[] = sourceSentences.map((source) => {
      const target = translated.find((item) => item.sid === source.sid);
      return {
        ...source,
        zhText: target?.zhText ?? ""
      };
    });

    await this.mapStore.upsertPage(
      paths.translationMapPath,
      { paperId: paths.paperId, sourcePdf: paths.pdfPath },
      page,
      mapItems
    );

    const existingMarkdown = (await this.deps.workspace.read(paths.translationMarkdownPath)) ?? "";
    const meta: TranslationMarkdownMeta = {
      paperId: paths.paperId,
      sourcePdf: paths.pdfPath,
      model: "configured-in-plugin",
      generatedAt: this.deps.clock.nowIso(),
      referencesSkipped: options.skipReferences
    };

    const pageBody = mapItems.map((item) => `- ${item.zhText}`).join("\n");
    const nextMarkdown = upsertTranslatedPage(existingMarkdown, meta, page, pageBody);
    await this.deps.workspace.write(paths.translationMarkdownPath, nextMarkdown);

    onProgress?.({ kind: "page", currentPage: page, totalPages: page, donePages: 1, skippedPages: 0 });
  }

  async translateAll(
    paths: PaperPaths,
    options: TranslationTaskOptions,
    onProgress?: (progress: TranslationProgress) => void
  ): Promise<void> {
    this.cancelled = false;
    const totalPages = await this.deps.extractor.getPageCount(paths.pdfPath);
    let donePages = 0;
    let skippedPages = 0;
    let hitReferences = false;
    let previousPageSentences: SourceSentence[] = [];

    for (let page = 1; page <= totalPages; page += 1) {
      if (this.cancelled) {
        break;
      }

      while (this.paused) {
        await new Promise((resolve) => setTimeout(resolve, 120));
      }

      const blocks = await this.deps.extractor.getPageBlocks(paths.pdfPath, page);
      const pageText = blocks.map((block) => block.text).join(" ");
      if (options.skipReferences && (hitReferences || startsReferenceSection(pageText))) {
        hitReferences = true;
        skippedPages += 1;
        onProgress?.({ kind: "all", currentPage: page, totalPages, donePages, skippedPages });
        continue;
      }

      const sourceSentences = buildSourceSentences(page, blocks);
      const contextBefore = this.buildContextBefore(previousPageSentences);
      const translated = await this.deps.provider.translateAligned({
        page,
        targetLang: "zh-CN",
        sentences: sourceSentences,
        contextBefore
      });

      const mapItems: TranslationMapItem[] = sourceSentences.map((source) => {
        const target = translated.find((item) => item.sid === source.sid);
        return {
          ...source,
          zhText: target?.zhText ?? ""
        };
      });

      await this.mapStore.upsertPage(
        paths.translationMapPath,
        { paperId: paths.paperId, sourcePdf: paths.pdfPath },
        page,
        mapItems
      );

      const existingMarkdown = (await this.deps.workspace.read(paths.translationMarkdownPath)) ?? "";
      const meta: TranslationMarkdownMeta = {
        paperId: paths.paperId,
        sourcePdf: paths.pdfPath,
        model: "configured-in-plugin",
        generatedAt: this.deps.clock.nowIso(),
        referencesSkipped: options.skipReferences
      };
      const pageBody = mapItems.map((item) => `- ${item.zhText}`).join("\n");
      const nextMarkdown = upsertTranslatedPage(existingMarkdown, meta, page, pageBody);
      await this.deps.workspace.write(paths.translationMarkdownPath, nextMarkdown);

      donePages += 1;
      previousPageSentences = sourceSentences;
      onProgress?.({ kind: "all", currentPage: page, totalPages, donePages, skippedPages });
    }
  }
}
