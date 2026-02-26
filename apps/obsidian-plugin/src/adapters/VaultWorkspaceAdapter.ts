import { normalizePath, TFile, type App } from "obsidian";
import type { WorkspaceAdapter } from "@paper-reader/core";

export class VaultWorkspaceAdapter implements WorkspaceAdapter {
  constructor(private readonly app: App) {}

  async read(path: string): Promise<string | null> {
    const normalized = normalizePath(path);
    const file = this.app.vault.getAbstractFileByPath(normalized);
    if (!(file instanceof TFile)) {
      return null;
    }
    return this.app.vault.read(file);
  }

  async write(path: string, contents: string): Promise<void> {
    const normalized = normalizePath(path);
    const existing = this.app.vault.getAbstractFileByPath(normalized);
    if (existing instanceof TFile) {
      await this.app.vault.modify(existing, contents);
      return;
    }

    const parentPath = normalized.split("/").slice(0, -1).join("/");
    if (parentPath.length > 0) {
      await this.mkdir(parentPath);
    }
    await this.app.vault.create(normalized, contents);
  }

  async exists(path: string): Promise<boolean> {
    return this.app.vault.getAbstractFileByPath(normalizePath(path)) != null;
  }

  async mkdir(path: string): Promise<void> {
    const normalized = normalizePath(path);
    if (!normalized) {
      return;
    }

    const parts = normalized.split("/");
    let cursor = "";
    for (const part of parts) {
      cursor = cursor ? `${cursor}/${part}` : part;
      const exists = this.app.vault.getAbstractFileByPath(cursor);
      if (!exists) {
        await this.app.vault.createFolder(cursor);
      }
    }
  }

  async readBinary(path: string): Promise<ArrayBuffer> {
    const file = this.app.vault.getAbstractFileByPath(normalizePath(path));
    if (!(file instanceof TFile)) {
      throw new Error(`File not found: ${path}`);
    }
    return this.app.vault.readBinary(file);
  }
}
