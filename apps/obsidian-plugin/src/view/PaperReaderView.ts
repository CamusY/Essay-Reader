import { ItemView, Notice, TFile, type WorkspaceLeaf } from "obsidian";
import {
  type AnnotationDoc,
  type AnnotationItem,
  AnnotationStore,
  makePaperPaths,
  SystemClock,
  type TranslationMapDoc,
  TranslationMapStore,
  type PdfTextBlock,
  type PaperPaths,
  type TranslationMapItem
} from "@paper-reader/core";
import { OpenAiLikeProvider, TranslateService } from "@paper-reader/translate";
import { VaultWorkspaceAdapter } from "../adapters/VaultWorkspaceAdapter";
import { PdfJsTextExtractor } from "../pdf/PdfJsTextExtractor";
import type PaperReaderPlugin from "../main";
import { getDocument, Util } from "pdfjs-dist/legacy/build/pdf.mjs";

export const PAPER_READER_VIEW = "paper-reader-suite-view";

function parseHeaders(raw: string): Record<string, string> {
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

export class PaperReaderView extends ItemView {
  private currentFile: TFile | null = null;

  private currentPage = 1;

  private totalPages = 0;

  private scale = 1.35;

  private rootEl: HTMLElement | null = null;

  private pageInfoEl: HTMLElement | null = null;

  private pdfInfoEl: HTMLElement | null = null;

  private canvasEl: HTMLCanvasElement | null = null;

  private viewerPanelEl: HTMLElement | null = null;

  private contentGridEl: HTMLElement | null = null;

  private pageStageEl: HTMLElement | null = null;

  private textLayerEl: HTMLElement | null = null;

  private annotationLayerEl: HTMLElement | null = null;

  private sourceListEl: HTMLElement | null = null;

  private targetListEl: HTMLElement | null = null;

  private alignmentStatsEl: HTMLElement | null = null;

  private selectionResultEl: HTMLElement | null = null;

  private pdfDoc: any | null = null;

  private readonly workspaceAdapter: VaultWorkspaceAdapter;

  private readonly extractor: PdfJsTextExtractor;

  private readonly clock = new SystemClock();

  private readonly mapStore: TranslationMapStore;

  private readonly annotationStore: AnnotationStore;

  private sourceSpansBySid = new Map<string, HTMLElement[]>();

  private annotationElementsById = new Map<string, HTMLElement>();

  private focusedAnnotationId: string | null = null;

  private lockedSid: string | null = null;

  private hoverSid: string | null = null;

  private hoverSource: "pdf" | "panel" | null = null;

  private lastAutoScrolledSid: string | null = null;

  private renderToken = 0;

  private annotationDocCache: { path: string; doc: AnnotationDoc } | null = null;

  private annotationCacheDirty = true;

  private mapDocCache: { path: string; doc: TranslationMapDoc } | null = null;

  private mapCacheDirty = true;

  private annotationEditorEl: HTMLElement | null = null;

  private annotationLayerClickBound = false;

  private textLayerHoverBound = false;

  private spanOrder: HTMLSpanElement[] = [];

  private viewerScrollRaf: number | null = null;

  private translationInProgress = false;

  private zoomMode: "manual" | "fit-width" | "fit-page" = "manual";

  private lastWheelPageTurnAt = 0;

  private splitRatio = 0.67;

  private windowResizeHandler: (() => void) | null = null;

  constructor(leaf: WorkspaceLeaf, private readonly plugin: PaperReaderPlugin) {
    super(leaf);
    this.workspaceAdapter = new VaultWorkspaceAdapter(this.app);
    this.extractor = new PdfJsTextExtractor(this.app);
    this.mapStore = new TranslationMapStore(this.workspaceAdapter, this.clock);
    this.annotationStore = new AnnotationStore(
      this.workspaceAdapter,
      this.clock,
      `obsidian-${Math.random().toString(16).slice(2, 10)}`
    );
  }

  getViewType(): string {
    return PAPER_READER_VIEW;
  }

  getDisplayText(): string {
    return "Paper Reader";
  }

  async onOpen(): Promise<void> {
    this.renderShell();
  }

  async onClose(): Promise<void> {
    if (this.pdfDoc) {
      await this.pdfDoc.destroy();
      this.pdfDoc = null;
    }
    if (this.viewerScrollRaf != null) {
      cancelAnimationFrame(this.viewerScrollRaf);
      this.viewerScrollRaf = null;
    }
    if (this.windowResizeHandler) {
      window.removeEventListener("resize", this.windowResizeHandler);
      this.windowResizeHandler = null;
    }
  }

  setPdfFile(file: TFile, options?: { page?: number; annotationId?: string }): void {
    this.currentFile = file;
    this.currentPage = options?.page ? Math.max(1, Math.floor(options.page)) : 1;
    this.focusedAnnotationId = options?.annotationId ?? null;
    this.annotationCacheDirty = true;
    this.mapCacheDirty = true;
    void this.loadAndRenderCurrentPdf();
  }

  private makeTranslateService(): TranslateService {
    const workspace = new VaultWorkspaceAdapter(this.app);
    const provider = new OpenAiLikeProvider({
      apiBaseUrl: this.plugin.settings.apiBaseUrl,
      apiKey: this.plugin.settings.apiKey,
      model: this.plugin.settings.model,
      chatPath: this.plugin.settings.chatPath,
      timeoutMs: this.plugin.settings.timeoutMs,
      customHeaders: parseHeaders(this.plugin.settings.customHeadersJson)
    });

    return new TranslateService({
      workspace,
      clock: new SystemClock(),
      provider,
      extractor: new PdfJsTextExtractor(this.app)
    });
  }

  private getCurrentPaperPaths(): PaperPaths | null {
    if (!this.currentFile) {
      return null;
    }
    const folder = this.currentFile.parent?.path;
    if (!folder) {
      return null;
    }
    const paths = makePaperPaths(folder);
    return {
      ...paths,
      pdfPath: this.currentFile.path
    };
  }

  private renderShell(): void {
    const root = this.containerEl.children[1] as HTMLElement;
    root.empty();
    root.addClass("paper-reader-root");

    this.rootEl = root;

    const toolbar = root.createDiv({ cls: "pr-toolbar" });
    this.pageInfoEl = toolbar.createDiv({ cls: "pr-toolbar-row" });

    const btnPrev = toolbar.createEl("button", { text: "Prev" });
    const btnNext = toolbar.createEl("button", { text: "Next" });
    const btnZoomOut = toolbar.createEl("button", { text: "-" });
    const btnZoomIn = toolbar.createEl("button", { text: "+" });
    const btnFitWidth = toolbar.createEl("button", { text: "Fit Width" });
    const btnFitPage = toolbar.createEl("button", { text: "Fit Page" });
    const btnHighlight = toolbar.createEl("button", { text: "Highlight Selection" });
    const btnOpenNotes = toolbar.createEl("button", { text: "Open Notes" });
    const btnTranslateSelection = toolbar.createEl("button", { text: "Translate Selection" });
    const btnTranslatePage = toolbar.createEl("button", { text: "Translate Page" });
    const btnTranslateAll = toolbar.createEl("button", { text: "Translate Full" });
    const btnTranslateAllWithRef = toolbar.createEl("button", { text: "Translate Full (+Refs)" });

    btnPrev.onclick = () => {
      if (!this.pdfDoc || this.currentPage <= 1) {
        return;
      }
      this.currentPage -= 1;
      void this.renderCurrentPage();
    };

    btnNext.onclick = () => {
      if (!this.pdfDoc || this.currentPage >= this.totalPages) {
        return;
      }
      this.currentPage += 1;
      void this.renderCurrentPage();
    };

    btnZoomOut.onclick = () => {
      this.zoomMode = "manual";
      this.scale = Math.max(0.8, this.scale - 0.1);
      void this.renderCurrentPage();
    };

    btnZoomIn.onclick = () => {
      this.zoomMode = "manual";
      this.scale = Math.min(2.8, this.scale + 0.1);
      void this.renderCurrentPage();
    };

    btnFitWidth.onclick = () => {
      this.zoomMode = "fit-width";
      void this.renderCurrentPage();
    };

    btnFitPage.onclick = () => {
      this.zoomMode = "fit-page";
      void this.renderCurrentPage();
    };

    btnHighlight.onclick = async () => {
      await this.createHighlightFromSelection();
    };

    btnOpenNotes.onclick = async () => {
      await this.openNotesFile();
    };

    btnTranslateSelection.onclick = async () => {
      await this.translateSelection();
    };

    btnTranslatePage.onclick = async () => {
      if (!this.currentFile) {
        new Notice("Open a PDF first.");
        return;
      }
      await this.translateCurrentPage();
    };

    btnTranslateAll.onclick = async () => {
      if (!this.currentFile) {
        new Notice("Open a PDF first.");
        return;
      }
      await this.translateAll(true);
    };

    btnTranslateAllWithRef.onclick = async () => {
      if (!this.currentFile) {
        new Notice("Open a PDF first.");
        return;
      }
      await this.translateAll(false);
    };

    this.pdfInfoEl = root.createDiv({ cls: "pr-info" });
    this.pdfInfoEl.createEl("p", { text: "No PDF selected. Use command: Open Paper Reader for current PDF." });

    const contentGrid = root.createDiv({ cls: "pr-content-grid" });
    this.contentGridEl = contentGrid;
    this.splitRatio = this.normalizeSplitRatio(this.plugin.settings.panelSplitRatio);

    const viewerPanel = contentGrid.createDiv({ cls: "pr-viewer-panel" });
    this.viewerPanelEl = viewerPanel;
    viewerPanel.onscroll = () => {
      if (this.viewerScrollRaf != null) {
        cancelAnimationFrame(this.viewerScrollRaf);
      }
      this.viewerScrollRaf = requestAnimationFrame(() => {
        this.viewerScrollRaf = null;
        void this.renderAnnotations();
      });
    };
    viewerPanel.addEventListener("wheel", (event) => {
      void this.handleViewerWheel(event);
    }, { passive: false });

    const pageStage = viewerPanel.createDiv({ cls: "pr-page-stage" });
    this.pageStageEl = pageStage;
    this.canvasEl = pageStage.createEl("canvas", { cls: "pr-page-canvas" });
    this.textLayerEl = pageStage.createDiv({ cls: "pr-text-layer" });
    this.annotationLayerEl = pageStage.createDiv({ cls: "pr-annotation-layer" });
    this.bindAnnotationLayerClick();
    this.bindTextLayerHover();

    const splitter = contentGrid.createDiv({ cls: "pr-grid-splitter" });
    this.bindGridSplitter(splitter);

    const sidePanel = contentGrid.createDiv({ cls: "pr-side-panel" });
    const selectionBox = sidePanel.createDiv({ cls: "pr-card" });
    selectionBox.createEl("h4", { text: "Selection Translation" });
    this.selectionResultEl = selectionBox.createDiv({ cls: "pr-selection-result" });

    const linkedBox = sidePanel.createDiv({ cls: "pr-card" });
    linkedBox.createEl("h4", { text: "Aligned Sentences" });
    this.alignmentStatsEl = linkedBox.createDiv({ cls: "pr-align-stats" });
    const linkedGrid = linkedBox.createDiv({ cls: "pr-linked-grid" });
    this.sourceListEl = linkedGrid.createDiv({ cls: "pr-linked-col" });
    this.targetListEl = linkedGrid.createDiv({ cls: "pr-linked-col" });

    this.applySplitLayout();
    if (this.windowResizeHandler) {
      window.removeEventListener("resize", this.windowResizeHandler);
    }
    this.windowResizeHandler = () => {
      this.applySplitLayout();
      if (this.zoomMode !== "manual") {
        void this.renderCurrentPage();
      }
    };
    window.addEventListener("resize", this.windowResizeHandler);

    this.updateHeaderText();
  }

  private updateHeaderText(): void {
    if (this.pageInfoEl) {
      const total = this.totalPages > 0 ? this.totalPages : "?";
      const zoomLabel = `${Math.round(this.scale * 100)}%`;
      this.pageInfoEl.setText(`Page ${this.currentPage}/${total} · ${zoomLabel}`);
    }
    if (this.pdfInfoEl) {
      this.pdfInfoEl.empty();
      if (this.currentFile) {
        this.pdfInfoEl.createEl("p", { text: `PDF: ${this.currentFile.path}` });
      } else {
        this.pdfInfoEl.createEl("p", { text: "No PDF selected. Use command: Open Paper Reader for current PDF." });
      }
    }
  }

  private normalizeSplitRatio(value: number | undefined): number {
    if (!Number.isFinite(value)) {
      return 0.67;
    }
    return Math.min(0.82, Math.max(0.4, Number(value)));
  }

  private applySplitLayout(): void {
    if (!this.contentGridEl) {
      return;
    }

    if (window.innerWidth <= 920) {
      this.contentGridEl.style.removeProperty("grid-template-columns");
      return;
    }

    const splitterWidth = 10;
    const minLeft = 480;
    const minRight = 320;
    const totalWidth = this.contentGridEl.clientWidth;
    const available = totalWidth - splitterWidth;
    if (available <= minLeft + minRight) {
      this.contentGridEl.style.gridTemplateColumns = `1fr ${splitterWidth}px 1fr`;
      return;
    }

    const clampedRatio = this.normalizeSplitRatio(this.splitRatio);
    const left = Math.min(available - minRight, Math.max(minLeft, Math.round(available * clampedRatio)));
    this.splitRatio = left / available;
    this.contentGridEl.style.gridTemplateColumns = `${left}px ${splitterWidth}px minmax(${minRight}px, 1fr)`;
  }

  private bindGridSplitter(splitter: HTMLElement): void {
    splitter.addEventListener("pointerdown", (event) => {
      if (!this.contentGridEl || window.innerWidth <= 920) {
        return;
      }
      event.preventDefault();
      const grid = this.contentGridEl;
      const splitterWidth = 10;
      const minLeft = 480;
      const minRight = 320;

      const onMove = (moveEvent: PointerEvent) => {
        const rect = grid.getBoundingClientRect();
        const available = rect.width - splitterWidth;
        if (available <= minLeft + minRight) {
          return;
        }
        const rawLeft = moveEvent.clientX - rect.left;
        const left = Math.min(available - minRight, Math.max(minLeft, Math.round(rawLeft)));
        this.splitRatio = left / available;
        grid.style.gridTemplateColumns = `${left}px ${splitterWidth}px minmax(${minRight}px, 1fr)`;
      };

      const onUp = () => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        this.plugin.settings.panelSplitRatio = this.normalizeSplitRatio(this.splitRatio);
        void this.plugin.saveSettings();
      };

      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
    });
  }

  private computeFitScale(page: any, mode: "fit-width" | "fit-page"): number {
    if (!this.viewerPanelEl) {
      return this.scale;
    }
    const baseViewport = page.getViewport({ scale: 1 });
    const styles = window.getComputedStyle(this.viewerPanelEl);
    const padX = parseFloat(styles.paddingLeft || "0") + parseFloat(styles.paddingRight || "0");
    const padY = parseFloat(styles.paddingTop || "0") + parseFloat(styles.paddingBottom || "0");
    const availableWidth = Math.max(280, this.viewerPanelEl.clientWidth - padX);
    const availableHeight = Math.max(280, this.viewerPanelEl.clientHeight - padY);

    const byWidth = availableWidth / Math.max(1, baseViewport.width);
    const byHeight = availableHeight / Math.max(1, baseViewport.height);
    const raw = mode === "fit-width" ? byWidth : Math.min(byWidth, byHeight);
    return Math.min(2.8, Math.max(0.5, raw));
  }

  private async handleViewerWheel(event: WheelEvent): Promise<void> {
    if (!this.viewerPanelEl || !this.pdfDoc || this.totalPages <= 1) {
      return;
    }

    const now = Date.now();
    if (now - this.lastWheelPageTurnAt < 250) {
      return;
    }

    const panel = this.viewerPanelEl;
    const atTop = panel.scrollTop <= 1;
    const atBottom = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1;

    if (event.deltaY > 0 && atBottom && this.currentPage < this.totalPages) {
      event.preventDefault();
      this.lastWheelPageTurnAt = now;
      this.currentPage += 1;
      await this.renderCurrentPage();
      panel.scrollTop = 0;
      return;
    }

    if (event.deltaY < 0 && atTop && this.currentPage > 1) {
      event.preventDefault();
      this.lastWheelPageTurnAt = now;
      this.currentPage -= 1;
      await this.renderCurrentPage();
      panel.scrollTop = Math.max(0, panel.scrollHeight - panel.clientHeight);
    }
  }

  private async loadAndRenderCurrentPdf(): Promise<void> {
    if (!this.currentFile) {
      return;
    }
    try {
      if (this.pdfDoc) {
        await this.pdfDoc.destroy();
      }
      const bytes = await this.workspaceAdapter.readBinary(this.currentFile.path);
      const task = getDocument({ data: bytes, disableWorker: true } as any);
      this.pdfDoc = await task.promise;
      this.totalPages = this.pdfDoc.numPages;
      this.currentPage = Math.max(1, Math.min(this.currentPage, this.totalPages));
      this.updateHeaderText();
      await this.renderCurrentPage();
    } catch (error) {
      console.error(error);
      const message = error instanceof Error ? error.message : String(error);
      new Notice(`Failed to load PDF in Paper Reader: ${message}`);
    }
  }

  private async renderCurrentPage(): Promise<void> {
    if (!this.pdfDoc || !this.canvasEl || !this.textLayerEl || !this.annotationLayerEl || !this.currentFile) {
      return;
    }
    this.closeAnnotationEditor();
    const token = ++this.renderToken;
    this.sourceSpansBySid.clear();

    const page = await this.pdfDoc.getPage(this.currentPage);
    if (this.zoomMode !== "manual") {
      this.scale = this.computeFitScale(page, this.zoomMode);
    }
    const viewport = page.getViewport({ scale: this.scale });

    const canvas = this.canvasEl;
    const context = canvas.getContext("2d");
    if (!context) {
      return;
    }

    canvas.width = viewport.width;
    canvas.height = viewport.height;
    canvas.style.width = `${viewport.width}px`;
    canvas.style.height = `${viewport.height}px`;

    const textLayer = this.textLayerEl;
    textLayer.empty();
    textLayer.style.width = `${viewport.width}px`;
    textLayer.style.height = `${viewport.height}px`;

    const annotationLayer = this.annotationLayerEl;
    annotationLayer.empty();
    annotationLayer.style.width = `${viewport.width}px`;
    annotationLayer.style.height = `${viewport.height}px`;

    await page.render({ canvasContext: context, viewport }).promise;
    if (token !== this.renderToken) {
      return;
    }

    const textContent = await page.getTextContent();
    const textDivs = this.buildAbsoluteTextLayer(textLayer, textContent.items as any[], viewport);

    if (textDivs.length === 0) {
      this.buildFallbackTextLayer(textLayer, textContent.items as any[]);
    }

    this.decorateTextSpans(textLayer);
    await this.renderAnnotations();
    await this.renderTranslationPanel(token);
    this.updateHeaderText();
  }

  private buildFallbackTextLayer(container: HTMLElement, items: any[]): void {
    const fragments = items
      .map((item) => (typeof item?.str === "string" ? item.str : ""))
      .map((part) => part.trim())
      .filter(Boolean);

    const line = container.createDiv({ cls: "pr-fallback-text" });
    line.setText(fragments.join(" "));
  }

  private buildAbsoluteTextLayer(container: HTMLElement, items: any[], viewport: any): HTMLElement[] {
    const spans: HTMLElement[] = [];

    type RenderBlock = PdfTextBlock & {
      angle: number;
      scaleX: number;
      fontHeight: number;
      renderWidth: number;
      renderTop: number;
      fontName?: string;
    };

    const blocks: RenderBlock[] = [];

    for (const item of items) {
      if (!item || typeof item !== "object" || typeof item.str !== "string") {
        continue;
      }
      const transform = Array.isArray(item.transform) ? item.transform : null;
      if (!transform || transform.length < 6) {
        continue;
      }

      const [a, b] = transform as [number, number, number, number, number, number];
      const tx = (Util as any).transform(viewport.transform, transform);
      const angle = Math.atan2(tx[1], tx[0]);
      const fontHeight = Math.max(8, Math.hypot(tx[2], tx[3]));
      const left = tx[4];
      const renderTop = tx[5] - fontHeight;
      const orderTop = viewport.height - tx[5] - fontHeight;
      const estimatedScaleX = Math.max(0.6, Math.hypot(tx[0], tx[1]) / fontHeight);
      const width = Math.max(
        1,
        ((typeof item.width === "number" ? item.width : Math.max(Math.abs(a), Math.abs(b))) * viewport.scale) /
          estimatedScaleX
      );

      blocks.push({
        text: item.str,
        x: left,
        y: orderTop,
        width,
        height: fontHeight,
        angle,
        scaleX: estimatedScaleX,
        fontHeight,
        renderWidth: width,
        renderTop,
        fontName: typeof item.fontName === "string" ? item.fontName : undefined
      });
    }

    for (const block of blocks) {
      const span = container.createSpan({ text: block.text });
      span.style.left = `${block.x}px`;
      span.style.top = `${block.renderTop}px`;
      span.style.fontSize = `${block.fontHeight}px`;
      span.style.width = `${block.renderWidth}px`;
      span.style.transform = `rotate(${block.angle}rad) scaleX(${block.scaleX})`;
      if (block.fontName) {
        span.style.fontFamily = block.fontName;
      }
      span.setAttribute("data-x", String(block.x));
      span.setAttribute("data-y", String(block.y));
      span.setAttribute("data-w", String(block.renderWidth));
      span.setAttribute("data-h", String(block.fontHeight));
      spans.push(span);
    }

    return spans;
  }

  private decorateTextSpans(textLayer: HTMLElement): void {
    const spans = Array.from(textLayer.querySelectorAll<HTMLSpanElement>("span"));
    this.spanOrder = spans;
    let cursor = 0;
    for (const span of spans) {
      const text = (span.textContent ?? "").replace(/\s+/g, " ");
      const length = text.length;
      span.setAttribute("data-char-start", String(cursor));
      cursor += length;
      span.setAttribute("data-char-end", String(cursor));
      span.removeAttribute("data-sid");
      cursor += 1;
    }
  }

  private bindTextLayerHover(): void {
    if (!this.textLayerEl || this.textLayerHoverBound) {
      return;
    }
    this.textLayerHoverBound = true;

    this.textLayerEl.addEventListener("mousemove", (event) => {
      const selection = window.getSelection();
      if (selection && !selection.isCollapsed) {
        return;
      }

      const target = event.target as HTMLElement | null;
      const span = target?.closest("span") as HTMLSpanElement | null;
      if (!span) {
        this.setHoverSid(null, "pdf");
        return;
      }

      const sid = this.resolveSidFromSpan(span);
      this.setHoverSid(sid, "pdf");
    });

    this.textLayerEl.addEventListener("mouseleave", () => {
      this.setHoverSid(null, "pdf");
    });
  }

  private resolveSidFromSpan(span: HTMLSpanElement): string | null {
    const direct = span.getAttribute("data-sid");
    if (direct) {
      return direct;
    }

    const index = this.spanOrder.indexOf(span);
    if (index < 0) {
      return null;
    }

    for (let distance = 1; distance <= 5; distance += 1) {
      const left = this.spanOrder[index - distance];
      const right = this.spanOrder[index + distance];
      const leftSid = left?.getAttribute("data-sid");
      if (leftSid) {
        return leftSid;
      }
      const rightSid = right?.getAttribute("data-sid");
      if (rightSid) {
        return rightSid;
      }
    }

    return null;
  }

  private bindAnnotationLayerClick(): void {
    if (!this.annotationLayerEl || this.annotationLayerClickBound) {
      return;
    }
    this.annotationLayerClickBound = true;
    this.annotationLayerEl.addEventListener("click", async (event) => {
      const target = event.target as HTMLElement | null;
      const box = target?.closest(".pr-highlight-box") as HTMLElement | null;
      if (!box) {
        this.closeAnnotationEditor();
        return;
      }
      const annotationId = box.getAttribute("data-annotation-id");
      if (!annotationId) {
        return;
      }

      const paths = this.getCurrentPaperPaths();
      if (!paths) {
        return;
      }
      const pageItems = await this.getAnnotationsForPage(paths, this.currentPage);
      const item = pageItems.find((candidate) => candidate.id === annotationId);
      if (!item) {
        return;
      }

      const mouseEvent = event as MouseEvent;
      await this.openAnnotationEditor(item, mouseEvent.clientX, mouseEvent.clientY);
    });
  }

  private async renderAnnotations(): Promise<void> {
    if (!this.annotationLayerEl || !this.currentFile) {
      return;
    }
    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }
    const items = await this.getAnnotationsForPage(paths, this.currentPage);

    const width = this.annotationLayerEl.clientWidth || this.annotationLayerEl.offsetWidth;
    const height = this.annotationLayerEl.clientHeight || this.annotationLayerEl.offsetHeight;
    const visible = this.getVisibleStageRect(width, height);

    const fragment = document.createDocumentFragment();
    this.annotationLayerEl.empty();
    this.annotationElementsById.clear();
    for (const item of items) {
      let firstBox: HTMLElement | null = null;
      for (const quad of this.chunkQuadPoints(item.quadPoints)) {
        const left = quad[0] * width;
        const top = quad[1] * height;
        const right = quad[2] * width;
        const bottom = quad[5] * height;
        const mustRender = this.focusedAnnotationId === item.id;
        if (!mustRender && !this.intersectsVisible(visible, left, top, right, bottom, 120)) {
          continue;
        }
        const el = document.createElement("div");
        el.className = "pr-highlight-box";
        el.setAttribute("data-annotation-id", item.id);
        el.style.left = `${left}px`;
        el.style.top = `${top}px`;
        el.style.width = `${Math.max(2, right - left)}px`;
        el.style.height = `${Math.max(2, bottom - top)}px`;
        el.style.background = this.withAlpha(item.color || "#f6d85f", 0.35);
        el.style.borderColor = this.withAlpha(item.color || "#f6d85f", 0.88);
        if (item.comment) {
          el.title = item.comment;
        }
        fragment.appendChild(el);
        if (!firstBox) {
          firstBox = el;
        }
      }
      if (firstBox) {
        this.annotationElementsById.set(item.id, firstBox);
      }
    }
    this.annotationLayerEl.appendChild(fragment);
    this.applyFocusedAnnotation();
  }

  private async getAnnotationsForPage(paths: PaperPaths, page: number): Promise<AnnotationItem[]> {
    if (!this.annotationDocCache || this.annotationDocCache.path !== paths.annotationsPath || this.annotationCacheDirty) {
      const doc = await this.annotationStore.load(paths.annotationsPath);
      this.annotationDocCache = {
        path: paths.annotationsPath,
        doc
      };
      this.annotationCacheDirty = false;
    }

    const items = this.annotationDocCache.doc.items.filter((item) => !item.deleted && item.page === page);
    return items;
  }

  private getVisibleStageRect(width: number, height: number): { left: number; top: number; right: number; bottom: number } {
    if (!this.viewerPanelEl || !this.pageStageEl) {
      return { left: 0, top: 0, right: width, bottom: height };
    }

    const left = this.viewerPanelEl.scrollLeft - this.pageStageEl.offsetLeft;
    const top = this.viewerPanelEl.scrollTop - this.pageStageEl.offsetTop;
    const right = left + this.viewerPanelEl.clientWidth;
    const bottom = top + this.viewerPanelEl.clientHeight;
    return { left, top, right, bottom };
  }

  private intersectsVisible(
    visible: { left: number; top: number; right: number; bottom: number },
    left: number,
    top: number,
    right: number,
    bottom: number,
    margin: number
  ): boolean {
    return !(
      right < visible.left - margin ||
      left > visible.right + margin ||
      bottom < visible.top - margin ||
      top > visible.bottom + margin
    );
  }

  private withAlpha(color: string, alpha: number): string {
    const safe = color.trim();
    if (safe.startsWith("#") && (safe.length === 7 || safe.length === 4)) {
      const full =
        safe.length === 7
          ? safe
          : `#${safe[1]}${safe[1]}${safe[2]}${safe[2]}${safe[3]}${safe[3]}`;
      const r = Number.parseInt(full.slice(1, 3), 16);
      const g = Number.parseInt(full.slice(3, 5), 16);
      const b = Number.parseInt(full.slice(5, 7), 16);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }
    return safe;
  }

  private applyFocusedAnnotation(): void {
    for (const el of this.annotationElementsById.values()) {
      el.classList.remove("is-focused");
    }
    if (!this.focusedAnnotationId) {
      return;
    }
    const el = this.annotationElementsById.get(this.focusedAnnotationId);
    if (!el) {
      return;
    }
    el.classList.add("is-focused");
    el.scrollIntoView({ behavior: "smooth", block: "center", inline: "nearest" });
  }

  private chunkQuadPoints(points: number[]): number[][] {
    const chunks: number[][] = [];
    for (let index = 0; index < points.length; index += 8) {
      chunks.push(points.slice(index, index + 8));
    }
    return chunks;
  }

  private async deleteAnnotation(id: string): Promise<void> {
    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }
    await this.annotationStore.tombstone(
      paths.annotationsPath,
      { paperId: paths.paperId, pdfPath: paths.pdfPath },
      id
    );
    this.annotationCacheDirty = true;
    if (this.focusedAnnotationId === id) {
      this.focusedAnnotationId = null;
    }
    this.closeAnnotationEditor();
    await this.renderCurrentPage();
    new Notice("Annotation removed.");
  }

  private closeAnnotationEditor(): void {
    if (this.annotationEditorEl) {
      this.annotationEditorEl.remove();
      this.annotationEditorEl = null;
    }
  }

  private async openAnnotationEditor(item: AnnotationItem, x: number, y: number): Promise<void> {
    if (!this.rootEl) {
      return;
    }
    this.focusedAnnotationId = item.id;
    this.applyFocusedAnnotation();
    this.closeAnnotationEditor();

    const panel = this.rootEl.createDiv({ cls: "pr-annotation-editor" });
    panel.style.left = `${Math.max(12, x - this.rootEl.getBoundingClientRect().left + 8)}px`;
    panel.style.top = `${Math.max(12, y - this.rootEl.getBoundingClientRect().top + 8)}px`;

    panel.createEl("h4", { text: "Annotation" });

    const colorRow = panel.createDiv({ cls: "pr-editor-row" });
    colorRow.createSpan({ text: "Color" });
    const colorInput = colorRow.createEl("input", { type: "color" });
    colorInput.value = this.normalizeColor(item.color || "#f6d85f");

    const commentRow = panel.createDiv({ cls: "pr-editor-row" });
    commentRow.createSpan({ text: "Comment" });
    const commentInput = commentRow.createEl("textarea", { cls: "pr-editor-comment" });
    commentInput.value = item.comment ?? "";
    commentInput.rows = 3;

    const actionRow = panel.createDiv({ cls: "pr-editor-actions" });
    const saveBtn = actionRow.createEl("button", { text: "Save" });
    const noteBtn = actionRow.createEl("button", { text: item.noteBlockId ? "Open Note" : "Create Note" });
    const removeBtn = actionRow.createEl("button", { text: "Delete" });
    const closeBtn = actionRow.createEl("button", { text: "Close" });

    saveBtn.onclick = async () => {
      await this.updateAnnotation(item, {
        color: colorInput.value,
        comment: commentInput.value.trim()
      });
      new Notice("Annotation updated.");
    };

    noteBtn.onclick = async () => {
      const saved = await this.updateAnnotation(item, {
        color: colorInput.value,
        comment: commentInput.value.trim()
      });
      await this.openOrCreateNoteForAnnotation(saved);
    };

    removeBtn.onclick = async () => {
      await this.deleteAnnotation(item.id);
    };

    closeBtn.onclick = () => {
      this.closeAnnotationEditor();
    };

    this.annotationEditorEl = panel;
  }

  private normalizeColor(color: string): string {
    const input = color.trim();
    if (/^#[0-9a-fA-F]{6}$/.test(input)) {
      return input;
    }
    if (/^#[0-9a-fA-F]{3}$/.test(input)) {
      return `#${input[1]}${input[1]}${input[2]}${input[2]}${input[3]}${input[3]}`;
    }
    return "#f6d85f";
  }

  private async updateAnnotation(
    item: AnnotationItem,
    updates: { color?: string; comment?: string; noteBlockId?: string }
  ): Promise<AnnotationItem> {
    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return item;
    }
    const next: AnnotationItem = {
      ...item,
      color: updates.color ?? item.color,
      comment: updates.comment ?? item.comment,
      noteBlockId: updates.noteBlockId ?? item.noteBlockId
    };
    await this.annotationStore.upsert(
      paths.annotationsPath,
      { paperId: paths.paperId, pdfPath: paths.pdfPath },
      {
        ...next,
        deleted: false,
        createdAt: next.createdAt
      }
    );
    this.annotationCacheDirty = true;
    await this.renderCurrentPage();
    return next;
  }

  private async openNotesFile(): Promise<void> {
    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }
    await this.ensureNotesFile(paths);
    await this.app.workspace.openLinkText(paths.notesPath, "", true);
  }

  private async ensureNotesFile(paths: PaperPaths): Promise<void> {
    const exists = await this.workspaceAdapter.exists(paths.notesPath);
    if (exists) {
      return;
    }
    const initial = [
      `# Notes: ${paths.paperId}`,
      "",
      "## Annotation Links",
      ""
    ].join("\n");
    await this.workspaceAdapter.write(paths.notesPath, `${initial}\n`);
  }

  private buildReaderJumpUrl(paths: PaperPaths, item: AnnotationItem): string {
    const pdf = encodeURIComponent(paths.pdfPath);
    const ann = encodeURIComponent(item.id);
    return `obsidian://paper-reader-open?pdf=${pdf}&page=${item.page}&ann=${ann}`;
  }

  private async openOrCreateNoteForAnnotation(item: AnnotationItem): Promise<void> {
    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }
    await this.ensureNotesFile(paths);

    const blockId = item.noteBlockId ?? item.id;
    let notes = (await this.workspaceAdapter.read(paths.notesPath)) ?? "";

    if (!item.noteBlockId) {
      const quote = item.textQuote.replace(/\n+/g, " ").trim();
      const pageLink = `[[${paths.pdfPath}#page=${item.page}]]`;
      const openReaderLink = this.buildReaderJumpUrl(paths, item);
      const block = [
        `### Annotation ${item.id}`,
        `- Page: ${item.page}`,
        `- PDF: ${pageLink}`,
        `- Reader: [Open in Paper Reader](${openReaderLink})`,
        `- Quote: ${quote}`,
        `- Comment: ${item.comment ?? ""}`,
        `^${blockId}`,
        ""
      ].join("\n");
      notes = `${notes.trimEnd()}\n\n${block}`;
      await this.workspaceAdapter.write(paths.notesPath, `${notes.trimEnd()}\n`);

      await this.updateAnnotation(item, {
        noteBlockId: blockId,
        comment: item.comment,
        color: item.color
      });
      new Notice("Note block created.");
    }

    await this.app.workspace.openLinkText(`${paths.notesPath}#^${blockId}`, "", true);
  }

  private async createHighlightFromSelection(): Promise<void> {
    if (!this.textLayerEl || !this.currentFile) {
      return;
    }
    const selection = window.getSelection();
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
      new Notice("Select text on page first.");
      return;
    }
    const range = selection.getRangeAt(0);
    if (!this.textLayerEl.contains(range.commonAncestorContainer)) {
      new Notice("Selection must be inside the current page.");
      return;
    }

    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }

    const layerRect = this.textLayerEl.getBoundingClientRect();
    const width = layerRect.width || 1;
    const height = layerRect.height || 1;
    const rects = Array.from(range.getClientRects()).filter((rect) => rect.width > 1 && rect.height > 1);
    if (rects.length === 0) {
      new Notice("Could not compute selection rectangles.");
      return;
    }

    const normalizedQuadPoints = rects.flatMap((rect) => {
      const left = (rect.left - layerRect.left) / width;
      const top = (rect.top - layerRect.top) / height;
      const right = (rect.right - layerRect.left) / width;
      const bottom = (rect.bottom - layerRect.top) / height;
      return [left, top, right, top, right, bottom, left, bottom];
    });

    const textQuote = selection.toString().trim();
    const [start, end] = this.findRangeOffsets(range);
    const id = `ann-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    await this.annotationStore.upsert(
      paths.annotationsPath,
      { paperId: paths.paperId, pdfPath: paths.pdfPath },
      {
        id,
        page: this.currentPage,
        quadPoints: normalizedQuadPoints,
        textQuote,
        textPosition: { start, end },
        color: "#f6d85f",
        comment: "",
        deleted: false
      }
    );

    this.annotationCacheDirty = true;
    this.focusedAnnotationId = id;
    selection.removeAllRanges();
    this.closeAnnotationEditor();
    await this.renderCurrentPage();
    new Notice("Highlight saved. Click highlight to edit/comment/link note.");
  }

  private findRangeOffsets(range: Range): [number, number] {
    if (!this.textLayerEl) {
      return [0, 0];
    }
    const spans = Array.from(this.textLayerEl.querySelectorAll<HTMLSpanElement>("span"));
    let start = 0;
    let end = 0;

    for (const span of spans) {
      if (!range.intersectsNode(span)) {
        continue;
      }
      const s = Number(span.getAttribute("data-char-start") ?? "0");
      const e = Number(span.getAttribute("data-char-end") ?? String(s));
      if (start === 0) {
        start = s;
      }
      end = Math.max(end, e);
    }

    return [start, end];
  }

  private tryBeginTranslation(): boolean {
    if (this.translationInProgress) {
      new Notice("正在翻译中");
      return false;
    }
    this.translationInProgress = true;
    return true;
  }

  private endTranslation(): void {
    this.translationInProgress = false;
  }

  private async translateSelection(): Promise<void> {
    if (!this.currentFile || !this.selectionResultEl) {
      return;
    }
    const selection = window.getSelection();
    const text = selection?.toString().trim() ?? "";
    if (!text) {
      new Notice("Select text before translating selection.");
      return;
    }

    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }

    if (!this.tryBeginTranslation()) {
      return;
    }

    this.selectionResultEl.setText("Translating...");
    try {
      const service = this.makeTranslateService();
      const translated = await service.translateSelection({
        text,
        page: this.currentPage,
        paperId: paths.paperId,
        model: this.plugin.settings.model,
        promptVersion: "v1-align",
        cachePath: paths.translationCachePath
      });
      this.selectionResultEl.setText(translated || "(empty translation result)");
    } catch (error) {
      console.error(error);
      this.selectionResultEl.setText("Translation failed. Check API settings.");
    } finally {
      this.endTranslation();
    }
  }

  private async renderTranslationPanel(token: number): Promise<void> {
    if (!this.sourceListEl || !this.targetListEl) {
      return;
    }

    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      this.sourceListEl.empty();
      this.targetListEl.empty();
      return;
    }

    const mapDoc = await this.getTranslationMapDoc(paths);
    if (token !== this.renderToken) {
      return;
    }
    const items = mapDoc.pages[this.currentPage]?.items ?? [];

    this.sourceListEl.empty();
    this.targetListEl.empty();
    if (this.alignmentStatsEl) {
      this.alignmentStatsEl.setText("");
    }
    if (items.length === 0) {
      this.sourceListEl.createEl("p", { text: "No aligned data for this page yet." });
      this.targetListEl.createEl("p", { text: "Run Translate Page or Translate Full." });
      return;
    }

    this.bindSourceSpansToSids(items);
    for (const item of items) {
      const srcLine = this.sourceListEl.createEl("p", { text: item.sourceText, cls: "pr-linked-line" });
      srcLine.setAttribute("data-sid", item.sid);
      srcLine.onmouseenter = () => this.setHoverSid(item.sid, "panel");
      srcLine.onmouseleave = () => this.setHoverSid(null, "panel");
      srcLine.onclick = () => this.toggleLockSid(item.sid);

      const tgtLine = this.targetListEl.createEl("p", { text: item.zhText, cls: "pr-linked-line" });
      tgtLine.setAttribute("data-sid", item.sid);
      tgtLine.onmouseenter = () => this.setHoverSid(item.sid, "panel");
      tgtLine.onmouseleave = () => this.setHoverSid(null, "panel");
      tgtLine.onclick = () => this.toggleLockSid(item.sid);
    }

    if (this.alignmentStatsEl) {
      const mapped = this.sourceSpansBySid.size;
      const total = items.length;
      const pct = Math.round((mapped / Math.max(1, total)) * 100);
      this.alignmentStatsEl.setText(`Link coverage: ${mapped}/${total} (${pct}%)`);
      this.alignmentStatsEl.toggleClass("is-low", pct < 80);
      if (this.plugin.settings.debugLog) {
        console.debug("[PaperReader] sid binding", {
          page: this.currentPage,
          mapped,
          total,
          pct
        });
      }
    }

    this.applySidHighlight();
  }

  private async getTranslationMapDoc(paths: PaperPaths): Promise<TranslationMapDoc> {
    if (!this.mapDocCache || this.mapDocCache.path !== paths.translationMapPath || this.mapCacheDirty) {
      const doc = await this.mapStore.load(paths.translationMapPath);
      this.mapDocCache = {
        path: paths.translationMapPath,
        doc
      };
      this.mapCacheDirty = false;
    }
    return this.mapDocCache.doc;
  }

  private bindSourceSpansToSids(items: TranslationMapItem[]): void {
    this.sourceSpansBySid.clear();
    if (!this.textLayerEl) {
      return;
    }
    const spans = Array.from(this.textLayerEl.querySelectorAll<HTMLSpanElement>("span"));
    if (spans.length === 0) {
      return;
    }

    this.bindSourceSpansByOffsets(spans, items);
    const unmatchedAfterOffset = items.filter((item) => !this.sourceSpansBySid.has(item.sid));
    if (unmatchedAfterOffset.length > 0) {
      this.bindSourceSpansByGeometry(spans, unmatchedAfterOffset);
    }

    const unmatchedForTextFallback = items.filter(
      (item) => !this.sourceSpansBySid.has(item.sid) && !this.hasValidTextPosition(item)
    );
    if (unmatchedForTextFallback.length > 0) {
      this.bindSourceSpansByTextSequence(spans, unmatchedForTextFallback);
    }

    this.assignSidAttributesToSpans();
  }

  private hasValidTextPosition(item: TranslationMapItem): boolean {
    const start = Number(item.textPosition?.start ?? -1);
    const end = Number(item.textPosition?.end ?? -1);
    return Number.isFinite(start) && Number.isFinite(end) && start >= 0 && end > start;
  }

  private bindSourceSpansByOffsets(spans: HTMLSpanElement[], items: TranslationMapItem[]): number {
    const spanRanges = spans.map((span) => {
      const start = Number(span.getAttribute("data-char-start") ?? "-1");
      const end = Number(span.getAttribute("data-char-end") ?? "-1");
      return { span, start, end };
    });

    let mapped = 0;
    for (const item of items) {
      const start = Number(item.textPosition?.start ?? -1);
      const end = Number(item.textPosition?.end ?? -1);
      if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start) {
        continue;
      }

      const matched: HTMLElement[] = [];
      for (const range of spanRanges) {
        if (range.start < 0 || range.end <= range.start) {
          continue;
        }
        const overlaps = range.end > start && range.start < end;
        if (overlaps) {
          matched.push(range.span);
        }
      }

      if (matched.length > 0) {
        this.sourceSpansBySid.set(item.sid, matched);
        mapped += 1;
      }
    }

    return mapped;
  }

  private bindSourceSpansByTextSequence(spans: HTMLSpanElement[], items: TranslationMapItem[]): number {
    const normalizedPieces = spans.map((span) => this.normalizeForMatch(span.textContent ?? ""));
    const spanStarts: number[] = [];
    const spanEnds: number[] = [];
    let cursor = 0;
    for (const piece of normalizedPieces) {
      spanStarts.push(cursor);
      cursor += piece.length;
      spanEnds.push(cursor);
      cursor += 1;
    }

    const pageText = normalizedPieces.join(" ");
    if (!pageText.trim()) {
      return 0;
    }

    let offset = 0;
    let mapped = 0;
    for (const item of items) {
      const needle = this.normalizeForMatch(item.sourceText);
      if (!needle) {
        continue;
      }

      let index = pageText.indexOf(needle, offset);
      if (index < 0) {
        continue;
      }

      const end = index + needle.length;
      const matched: HTMLElement[] = [];
      for (let i = 0; i < spans.length; i += 1) {
        if (spanEnds[i] < index || spanStarts[i] > end) {
          continue;
        }
        matched.push(spans[i]);
      }
      if (matched.length > 0) {
        this.sourceSpansBySid.set(item.sid, matched);
        mapped += 1;
      }
      offset = end;
    }

    return mapped;
  }

  private normalizeForMatch(text: string): string {
    return text
      .replace(/[\u00ad]/g, "")
      .replace(/-\s+/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  private bindSourceSpansByGeometry(spans: HTMLSpanElement[], items: TranslationMapItem[]): number {
    let hasAnyQuad = false;
    for (const item of items) {
      if ((item.quads ?? []).length > 0) {
        hasAnyQuad = true;
        break;
      }
    }
    if (!hasAnyQuad) {
      return 0;
    }

    if (!this.textLayerEl) {
      return 0;
    }

    const layerRect = this.textLayerEl.getBoundingClientRect();

    const spanBoxes = spans.map((span) => {
      const rect = span.getBoundingClientRect();
      const left = rect.left - layerRect.left;
      const top = rect.top - layerRect.top;
      const width = rect.width;
      const height = rect.height;
      return {
        span,
        left,
        top,
        right: left + width,
        bottom: top + height
      };
    });

    const scale = this.scale;
    let mappedCount = 0;
    for (const item of items) {
      const sid = item.sid;
      const matched: HTMLElement[] = [];
      for (const quad of item.quads ?? []) {
        if (!Array.isArray(quad) || quad.length < 8) {
          continue;
        }
        const left = Math.min(quad[0], quad[6]) * scale;
        const top = Math.min(quad[1], quad[3]) * scale;
        const right = Math.max(quad[2], quad[4]) * scale;
        const bottom = Math.max(quad[5], quad[7]) * scale;

        for (const box of spanBoxes) {
          if (
            box.right < left - 1 ||
            box.left > right + 1 ||
            box.bottom < top - 1 ||
            box.top > bottom + 1
          ) {
            continue;
          }
          matched.push(box.span);
        }
      }
      if (matched.length > 0) {
        const deduped = Array.from(new Set(matched));
        if (deduped.length > Math.max(18, spans.length * 0.35)) {
          continue;
        }
        this.sourceSpansBySid.set(sid, deduped);
        mappedCount += 1;
      }
    }

    return mappedCount;
  }


  private assignSidAttributesToSpans(): void {
    if (!this.textLayerEl) {
      return;
    }
    const allSpans = Array.from(this.textLayerEl.querySelectorAll<HTMLSpanElement>("span"));
    for (const span of allSpans) {
      span.removeAttribute("data-sid");
    }

    for (const [sid, spans] of this.sourceSpansBySid.entries()) {
      for (const span of spans) {
        span.setAttribute("data-sid", sid);
      }
    }
  }

  private setHoverSid(sid: string | null, source: "pdf" | "panel"): void {
    this.hoverSid = sid;
    this.hoverSource = sid ? source : null;
    if (!sid) {
      this.lastAutoScrolledSid = null;
    }
    this.applySidHighlight();
  }

  private toggleLockSid(sid: string): void {
    this.lockedSid = this.lockedSid === sid ? null : sid;
    if (this.lockedSid) {
      this.hoverSource = "panel";
    }
    this.applySidHighlight();
  }

  private applySidHighlight(): void {
    if (!this.sourceListEl || !this.targetListEl) {
      return;
    }
    const activeSid = this.lockedSid ?? this.hoverSid;
    const sourceLines = Array.from(this.sourceListEl.querySelectorAll("[data-sid]"));
    const targetLines = Array.from(this.targetListEl.querySelectorAll("[data-sid]"));
    const lines = [...sourceLines, ...targetLines];
    for (const line of lines) {
      const sid = line.getAttribute("data-sid");
      line.classList.toggle("is-active", sid === activeSid);
    }

    if (!this.textLayerEl) {
      return;
    }

    for (const span of Array.from(this.textLayerEl.querySelectorAll("span"))) {
      span.classList.remove("pr-source-active");
    }
    if (!activeSid) {
      return;
    }
    const spanList = this.sourceSpansBySid.get(activeSid) ?? [];
    for (const span of spanList) {
      span.classList.add("pr-source-active");
    }

    if (this.hoverSource === "pdf" && this.lastAutoScrolledSid !== activeSid) {
      this.scrollTranslationPanelsToSid(activeSid);
      this.lastAutoScrolledSid = activeSid;
    }
  }

  private scrollTranslationPanelsToSid(sid: string): void {
    if (!this.sourceListEl || !this.targetListEl) {
      return;
    }
    this.scrollLineIntoView(this.sourceListEl, sid);
    this.scrollLineIntoView(this.targetListEl, sid);
  }

  private scrollLineIntoView(container: HTMLElement, sid: string): void {
    const lines = Array.from(container.querySelectorAll<HTMLElement>("[data-sid]"));
    const line = lines.find((node) => node.getAttribute("data-sid") === sid);
    if (!line) {
      return;
    }

    const containerTop = container.scrollTop;
    const containerBottom = containerTop + container.clientHeight;
    const lineTop = line.offsetTop;
    const lineBottom = lineTop + line.offsetHeight;
    const padding = 24;
    const outside = lineTop < containerTop + padding || lineBottom > containerBottom - padding;
    if (outside) {
      line.scrollIntoView({ block: "center", inline: "nearest", behavior: "auto" });
    }
  }

  async translateCurrentPage(): Promise<void> {
    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }
    if (!this.tryBeginTranslation()) {
      return;
    }
    const service = this.makeTranslateService();
    try {
      await service.translatePage(
        paths,
        this.currentPage,
        {
          skipReferences: this.plugin.settings.skipReferencesByDefault,
          promptVersion: "v1-align"
        },
        (progress) => {
          new Notice(`Translated page ${progress.currentPage}`);
        }
      );
      this.mapCacheDirty = true;
      await this.renderTranslationPanel(this.renderToken);
    } catch (error) {
      console.error(error);
      new Notice("Translate page failed.");
    } finally {
      this.endTranslation();
    }
  }

  async translateAll(skipReferences: boolean): Promise<void> {
    const paths = this.getCurrentPaperPaths();
    if (!paths) {
      return;
    }
    if (!this.tryBeginTranslation()) {
      return;
    }
    const service = this.makeTranslateService();
    try {
      await service.translateAll(
        paths,
        {
          skipReferences,
          promptVersion: "v1-align"
        },
        (progress) => {
          new Notice(`Translate progress ${progress.currentPage}/${progress.totalPages}`);
        }
      );
      this.mapCacheDirty = true;
      await this.renderTranslationPanel(this.renderToken);
    } catch (error) {
      console.error(error);
      new Notice("Translate full failed.");
    } finally {
      this.endTranslation();
    }
  }
}
