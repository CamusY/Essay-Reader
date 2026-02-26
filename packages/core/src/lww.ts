import type { AnnotationItem } from "./types";

function compareLww(a: AnnotationItem, b: AnnotationItem): number {
  if (a.updatedAt !== b.updatedAt) {
    return a.updatedAt.localeCompare(b.updatedAt);
  }
  return a.deviceId.localeCompare(b.deviceId);
}

export function mergeAnnotationItemsLww(items: AnnotationItem[]): AnnotationItem[] {
  const byId = new Map<string, AnnotationItem>();
  for (const item of items) {
    const current = byId.get(item.id);
    if (!current) {
      byId.set(item.id, item);
      continue;
    }
    if (compareLww(current, item) <= 0) {
      byId.set(item.id, item);
    }
  }
  return Array.from(byId.values());
}
