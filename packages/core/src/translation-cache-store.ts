import { safeParseJson, prettyJson } from "./json";
import { djb2 } from "./hash";
import type { TranslationCacheDoc, TranslationCacheEntry } from "./types";
import type { Clock, WorkspaceAdapter } from "./workspace";

const EMPTY_CACHE: TranslationCacheDoc = {
  version: 1,
  paperId: "",
  updatedAt: "",
  entries: []
};

export function buildTranslationCacheKey(input: {
  paperId: string;
  page: number;
  normalizedText: string;
  model: string;
  targetLang: string;
  promptVersion: string;
}): string {
  const body = [
    input.paperId,
    String(input.page),
    input.normalizedText,
    input.model,
    input.targetLang,
    input.promptVersion
  ].join("|");
  return djb2(body);
}

export class TranslationCacheStore {
  constructor(
    private readonly workspace: WorkspaceAdapter,
    private readonly clock: Clock
  ) {}

  async load(path: string): Promise<TranslationCacheDoc> {
    const raw = await this.workspace.read(path);
    if (!raw) {
      return { ...EMPTY_CACHE };
    }
    return safeParseJson<TranslationCacheDoc>(raw, { ...EMPTY_CACHE });
  }

  async get(path: string, cacheKey: string): Promise<TranslationCacheEntry | null> {
    const doc = await this.load(path);
    return doc.entries.find((entry) => entry.cacheKey === cacheKey) ?? null;
  }

  async put(path: string, nextEntry: TranslationCacheEntry): Promise<void> {
    const doc = await this.load(path);
    doc.paperId = nextEntry.paperId;
    const withoutOld = doc.entries.filter((entry) => entry.cacheKey !== nextEntry.cacheKey);
    doc.entries = [...withoutOld, nextEntry];
    doc.updatedAt = this.clock.nowIso();
    await this.workspace.write(path, prettyJson(doc));
  }
}
