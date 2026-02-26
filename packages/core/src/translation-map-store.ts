import { safeParseJson, prettyJson } from "./json";
import type { TranslationMapDoc, TranslationMapItem } from "./types";
import type { Clock, WorkspaceAdapter } from "./workspace";

const EMPTY_MAP: TranslationMapDoc = {
  version: 1,
  paperId: "",
  sourcePdf: "",
  pages: {},
  updatedAt: ""
};

export class TranslationMapStore {
  constructor(
    private readonly workspace: WorkspaceAdapter,
    private readonly clock: Clock
  ) {}

  async load(path: string): Promise<TranslationMapDoc> {
    const raw = await this.workspace.read(path);
    if (!raw) {
      return { ...EMPTY_MAP, pages: {} };
    }
    return safeParseJson<TranslationMapDoc>(raw, { ...EMPTY_MAP, pages: {} });
  }

  async upsertPage(
    path: string,
    metadata: { paperId: string; sourcePdf: string },
    page: number,
    items: TranslationMapItem[]
  ): Promise<TranslationMapDoc> {
    const doc = await this.load(path);
    doc.paperId = metadata.paperId;
    doc.sourcePdf = metadata.sourcePdf;
    const normalizedItems = items.map((item) => ({
      ...item,
      textPosition: {
        start: Math.max(0, Math.floor(item.textPosition?.start ?? 0)),
        end: Math.max(0, Math.floor(item.textPosition?.end ?? 0))
      }
    }));
    doc.pages[page] = { items: normalizedItems };
    doc.updatedAt = this.clock.nowIso();
    await this.workspace.write(path, prettyJson(doc));
    return doc;
  }
}
