import { PluginSettingTab, Setting, type App } from "obsidian";
import type { ReaderSettings } from "@paper-reader/core";
import type PaperReaderPlugin from "./main";

export interface PaperReaderPluginSettings extends ReaderSettings {
  defaultPaperRoot: string;
  panelSplitRatio: number;
}

export const DEFAULT_SETTINGS: PaperReaderPluginSettings = {
  apiBaseUrl: "",
  apiKey: "",
  model: "gpt-4o-mini",
  chatPath: "/v1/chat/completions",
  customHeadersJson: "{}",
  targetLang: "zh-CN",
  timeoutMs: 60000,
  concurrency: 2,
  enableCache: true,
  cacheTtlDays: 30,
  skipReferencesByDefault: true,
  debugLog: false,
  defaultPaperRoot: "Papers",
  panelSplitRatio: 0.67
};

export class PaperReaderSettingTab extends PluginSettingTab {
  constructor(app: App, private readonly plugin: PaperReaderPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Paper Reader Suite" });

    new Setting(containerEl)
      .setName("API Base URL")
      .addText((input) =>
        input.setValue(this.plugin.settings.apiBaseUrl).onChange(async (value) => {
          this.plugin.settings.apiBaseUrl = value.trim();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("API Key")
      .addText((input) =>
        input.setValue(this.plugin.settings.apiKey).onChange(async (value) => {
          this.plugin.settings.apiKey = value.trim();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Model")
      .addText((input) =>
        input.setValue(this.plugin.settings.model).onChange(async (value) => {
          this.plugin.settings.model = value.trim();
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Chat Path")
      .addText((input) =>
        input.setValue(this.plugin.settings.chatPath).onChange(async (value) => {
          this.plugin.settings.chatPath = value.trim() || "/v1/chat/completions";
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Custom Headers JSON")
      .addTextArea((input) =>
        input.setValue(this.plugin.settings.customHeadersJson).onChange(async (value) => {
          this.plugin.settings.customHeadersJson = value.trim() || "{}";
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Skip references by default")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.skipReferencesByDefault).onChange(async (value) => {
          this.plugin.settings.skipReferencesByDefault = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Debug log")
      .setDesc("Print alignment diagnostics to console")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.debugLog).onChange(async (value) => {
          this.plugin.settings.debugLog = value;
          await this.plugin.saveSettings();
        })
      );

    new Setting(containerEl)
      .setName("Default paper root")
      .setDesc("Path inside vault, default: Papers")
      .addText((input) =>
        input.setValue(this.plugin.settings.defaultPaperRoot).onChange(async (value) => {
          this.plugin.settings.defaultPaperRoot = value.trim() || "Papers";
          await this.plugin.saveSettings();
        })
      );
  }
}
