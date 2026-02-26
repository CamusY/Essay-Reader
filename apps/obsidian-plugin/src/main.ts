import { Notice, Plugin, TFile, normalizePath } from "obsidian";
import { PaperReaderSettingTab, DEFAULT_SETTINGS, type PaperReaderPluginSettings } from "./settings";
import { PAPER_READER_VIEW, PaperReaderView } from "./view/PaperReaderView";
import { GlobalWorkerOptions } from "pdfjs-dist/legacy/build/pdf.mjs";

export default class PaperReaderPlugin extends Plugin {
  settings: PaperReaderPluginSettings = DEFAULT_SETTINGS;

  async onload(): Promise<void> {
    await this.loadSettings();
    this.configurePdfWorker();

    this.registerView(PAPER_READER_VIEW, (leaf) => new PaperReaderView(leaf, this));
    this.addSettingTab(new PaperReaderSettingTab(this.app, this));

    this.registerObsidianProtocolHandler("paper-reader-open", async (params) => {
      const rawPdfPath = typeof params.pdf === "string" ? params.pdf : "";
      const decodedPdfPath = rawPdfPath ? decodeURIComponent(rawPdfPath) : "";
      const pdfPath = decodedPdfPath ? normalizePath(decodedPdfPath) : "";
      if (!pdfPath) {
        new Notice("Missing pdf path in paper-reader-open link.");
        return;
      }

      const file = this.app.vault.getFileByPath(pdfPath);
      if (!file || file.extension !== "pdf") {
        new Notice(`PDF not found: ${pdfPath}`);
        return;
      }

      const page = Number(params.page ?? "1");
      const annotationId = typeof params.ann === "string" ? params.ann : undefined;
      await this.openReader(file, {
        page: Number.isFinite(page) && page > 0 ? page : 1,
        annotationId
      });
    });

    this.addCommand({
      id: "open-paper-reader-current-pdf",
      name: "Open Paper Reader for current PDF",
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (!file || file.extension !== "pdf") {
          return false;
        }
        if (!checking) {
          void this.openReader(file, { page: 1 });
        }
        return true;
      }
    });

    this.addCommand({
      id: "translate-current-page",
      name: "Translate current page",
      callback: async () => {
        const view = this.findReaderView();
        if (!view) {
          new Notice("Paper Reader is not open.");
          return;
        }
        await view.translateCurrentPage();
      }
    });

    this.addCommand({
      id: "translate-full-paper",
      name: "Translate full paper (default ref setting)",
      callback: async () => {
        const view = this.findReaderView();
        if (!view) {
          new Notice("Paper Reader is not open.");
          return;
        }
        await view.translateAll(this.settings.skipReferencesByDefault);
      }
    });
  }

  private configurePdfWorker(): void {
    try {
      const pluginDir = this.manifest.dir ?? `.obsidian/plugins/${this.manifest.id}`;
      const workerFile = normalizePath(`${pluginDir}/pdf.worker.mjs`);
      const workerSrc = this.app.vault.adapter.getResourcePath(workerFile);
      (GlobalWorkerOptions as any).workerSrc = workerSrc;
    } catch (error) {
      console.error("[Paper Reader] Failed to configure pdf.worker.mjs", error);
    }
  }

  onunload(): void {
    this.app.workspace.detachLeavesOfType(PAPER_READER_VIEW);
  }

  async loadSettings(): Promise<void> {
    const loaded = await this.loadData();
    this.settings = Object.assign({}, DEFAULT_SETTINGS, loaded ?? {});
  }

  async saveSettings(): Promise<void> {
    await this.saveData(this.settings);
  }

  async openReader(file: TFile, options?: { page?: number; annotationId?: string }): Promise<void> {
    const leaf = this.app.workspace.getLeaf(true);
    await leaf.setViewState({ type: PAPER_READER_VIEW, active: true });
    const view = leaf.view;
    if (view instanceof PaperReaderView) {
      view.setPdfFile(file, options);
    }
  }

  private findReaderView(): PaperReaderView | null {
    for (const leaf of this.app.workspace.getLeavesOfType(PAPER_READER_VIEW)) {
      if (leaf.view instanceof PaperReaderView) {
        return leaf.view;
      }
    }
    return null;
  }
}
