import { safeParseJson, prettyJson } from "./json";
import { mergeAnnotationItemsLww } from "./lww";
import type { AnnotationDoc, AnnotationItem } from "./types";
import type { Clock, WorkspaceAdapter } from "./workspace";

const EMPTY_DOC: AnnotationDoc = {
  version: 1,
  paperId: "",
  pdfPath: "",
  updatedAt: "",
  items: []
};

export class AnnotationStore {
  constructor(
    private readonly workspace: WorkspaceAdapter,
    private readonly clock: Clock,
    private readonly deviceId: string
  ) {}

  async load(path: string): Promise<AnnotationDoc> {
    const raw = await this.workspace.read(path);
    if (!raw) {
      return { ...EMPTY_DOC };
    }
    const parsed = safeParseJson<AnnotationDoc>(raw, { ...EMPTY_DOC });
    parsed.items = mergeAnnotationItemsLww(parsed.items);
    return parsed;
  }

  async upsert(path: string, metadata: { paperId: string; pdfPath: string }, item: Omit<AnnotationItem, "createdAt" | "updatedAt" | "deviceId"> & { createdAt?: string }): Promise<AnnotationDoc> {
    const doc = await this.load(path);
    doc.paperId = metadata.paperId;
    doc.pdfPath = metadata.pdfPath;
    const nowIso = this.clock.nowIso();

    const nextItem: AnnotationItem = {
      ...item,
      createdAt: item.createdAt ?? nowIso,
      updatedAt: nowIso,
      deviceId: this.deviceId
    };

    doc.items = mergeAnnotationItemsLww([...doc.items, nextItem]);
    doc.updatedAt = nowIso;
    await this.workspace.write(path, prettyJson(doc));
    return doc;
  }

  async tombstone(path: string, metadata: { paperId: string; pdfPath: string }, id: string): Promise<AnnotationDoc> {
    const doc = await this.load(path);
    const existing = doc.items.find((item) => item.id === id);
    if (!existing) {
      return doc;
    }
    return this.upsert(path, metadata, {
      ...existing,
      deleted: true,
      comment: existing.comment
    });
  }

  async mergeExternal(path: string, incoming: AnnotationDoc): Promise<AnnotationDoc> {
    const local = await this.load(path);
    const merged: AnnotationDoc = {
      version: 1,
      paperId: incoming.paperId || local.paperId,
      pdfPath: incoming.pdfPath || local.pdfPath,
      updatedAt: this.clock.nowIso(),
      items: mergeAnnotationItemsLww([...local.items, ...incoming.items])
    };
    await this.workspace.write(path, prettyJson(merged));
    return merged;
  }
}
