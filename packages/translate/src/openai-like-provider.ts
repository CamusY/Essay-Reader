import type { SourceSentence, TargetSentence } from "@paper-reader/core";
import type { OpenAiLikeConfig, TranslateAlignedInput, TranslationProvider } from "./types";

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string } }>;
}

interface ChatMessage {
  role: "system" | "user";
  content: string;
}

const META_MARKER_RE = /(?:^|\s)(来源|背景|之前|之后|source|context|before|after|note|summary|解释|说明)[:：]/i;

function sanitizeTranslation(text: string): string {
  const compact = text
    .replace(/\r/g, "")
    .replace(/```[\s\S]*?```/g, "")
    .replace(/^[-*•]\s*/gm, "")
    .trim();

  if (!compact) {
    return "";
  }

  const lines = compact
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !META_MARKER_RE.test(line));

  const merged = lines.join(" ").replace(/\s+/g, " ").trim();
  return merged.replace(/^['"“”]+|['"“”]+$/g, "").trim();
}

function isBadTranslation(text: string): boolean {
  if (!text) {
    return true;
  }
  if (text.length > 280) {
    return true;
  }
  if (META_MARKER_RE.test(text)) {
    return true;
  }
  return false;
}

function buildTaggedSource(sentences: SourceSentence[]): string {
  return sentences
    .map((sentence) => {
      const cleaned = sentence.sourceText.replace(/\s+/g, " ").trim();
      return `<<<${sentence.sid}>>> ${cleaned}`;
    })
    .join("\n");
}

function makeTaggedPrompt(input: TranslateAlignedInput): string {
  const contextLines = (input.contextBefore ?? []).map((line) => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const contextSection =
    contextLines.length > 0
      ? [
          "Context from previous page (for understanding only):",
          "Do NOT translate the context and do NOT output it.",
          ...contextLines.map((line, index) => `[ctx-${index + 1}] ${line}`),
          ""
        ].join("\n")
      : "";

  return [
    "Translate each tagged segment into Simplified Chinese.",
    "Keep every tag exactly unchanged.",
    "Output ONLY tagged lines in the same order.",
    "Format: <<<sid>>> translated text",
    "Do not add markdown, notes, source/background, or explanations.",
    `There are exactly ${input.sentences.length} tags. Return exactly ${input.sentences.length} lines.`,
    "",
    contextSection,
    buildTaggedSource(input.sentences)
  ].join("\n");
}

function parseTaggedOutput(content: string, expectedSids: string[]): Map<string, string> {
  const map = new Map<string, string>();
  const regex = /<<<([^>]+)>>>([\s\S]*?)(?=(?:\n<<<[^>]+>>>|$))/g;
  const expectedSet = new Set(expectedSids);

  const seenOrder: string[] = [];
  let match: RegExpExecArray | null = regex.exec(content);
  while (match) {
    const sid = (match[1] ?? "").trim();
    const raw = (match[2] ?? "").trim();
    if (!sid || !expectedSet.has(sid) || map.has(sid)) {
      match = regex.exec(content);
      continue;
    }

    const cleaned = sanitizeTranslation(raw);
    if (!cleaned || isBadTranslation(cleaned)) {
      match = regex.exec(content);
      continue;
    }

    seenOrder.push(sid);
    map.set(sid, cleaned);
    match = regex.exec(content);
  }

  if (seenOrder.length === 0) {
    return new Map<string, string>();
  }

  for (let index = 0; index < seenOrder.length; index += 1) {
    if (seenOrder[index] !== expectedSids[index]) {
      return new Map<string, string>();
    }
  }

  return map;
}

function buildResult(sentences: SourceSentence[], translatedMap: Map<string, string>): TargetSentence[] {
  return sentences.map((sentence) => ({
    sid: sentence.sid,
    zhText: translatedMap.get(sentence.sid) ?? ""
  }));
}

function chunkBy<T>(items: T[], size: number): T[][] {
  if (items.length <= size) {
    return [items];
  }
  const chunks: T[][] = [];
  for (let index = 0; index < items.length; index += size) {
    chunks.push(items.slice(index, index + size));
  }
  return chunks;
}

function missingSids(items: TargetSentence[]): string[] {
  return items.filter((item) => !item.zhText.trim()).map((item) => item.sid);
}

function makeSentenceMap(sentences: SourceSentence[]): Map<string, SourceSentence> {
  return new Map(sentences.map((sentence) => [sentence.sid, sentence]));
}

export class OpenAiLikeProvider implements TranslationProvider {
  constructor(private readonly config: OpenAiLikeConfig) {}

  private async callChat(messages: ChatMessage[]): Promise<string> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.config.timeoutMs);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.config.apiKey}`,
      ...(this.config.customHeaders ?? {})
    };

    const body = {
      model: this.config.model,
      messages,
      temperature: 0
    };

    try {
      const response = await fetch(`${this.config.apiBaseUrl}${this.config.chatPath}`, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal
      });

      if (!response.ok) {
        throw new Error(`Translate request failed with ${response.status}`);
      }

      const json = (await response.json()) as ChatCompletionResponse;
      return json.choices?.[0]?.message?.content ?? "";
    } finally {
      clearTimeout(timeout);
    }
  }

  private async translateTagged(input: TranslateAlignedInput): Promise<TargetSentence[]> {
    const content = await this.callChat([
      {
        role: "system",
        content: "You are a strict tagged translation engine."
      },
      {
        role: "user",
        content: makeTaggedPrompt(input)
      }
    ]);

    const map = parseTaggedOutput(
      content,
      input.sentences.map((sentence) => sentence.sid)
    );
    return buildResult(input.sentences, map);
  }

  private async directTranslate(source: SourceSentence): Promise<string> {
    const content = await this.callChat([
      {
        role: "system",
        content: "Translate to Simplified Chinese. Output one sentence only. No explanation."
      },
      {
        role: "user",
        content: source.sourceText
      }
    ]);
    const cleaned = sanitizeTranslation(content);
    return isBadTranslation(cleaned) ? "" : cleaned;
  }

  async translateAligned(input: TranslateAlignedInput): Promise<TargetSentence[]> {
    const chunkSize = 24;
    const sidToSource = makeSentenceMap(input.sentences);
    const chunks = chunkBy(input.sentences, chunkSize);
    const firstChunkSidSet = new Set((chunks[0] ?? []).map((sentence) => sentence.sid));

    let result: TargetSentence[] = [];
    for (let index = 0; index < chunks.length; index += 1) {
      const chunk = chunks[index];
      const translated = await this.translateTagged({
        ...input,
        sentences: chunk,
        contextBefore: index === 0 ? input.contextBefore : undefined
      });
      result.push(...translated);
    }

    let missing = new Set(missingSids(result));

    if (missing.size > 0) {
      let retryRound = 0;
      while (missing.size > 0 && retryRound < 2) {
        const retrySources = [...missing]
          .map((sid) => sidToSource.get(sid))
          .filter((item): item is SourceSentence => item != null);
        const retryChunks = chunkBy(retrySources, Math.max(8, Math.floor(chunkSize / 2)));

        const retryMap = new Map<string, string>();
        for (const chunk of retryChunks) {
          const needsContext = chunk.some((sentence) => firstChunkSidSet.has(sentence.sid));
          const translated = await this.translateTagged({
            ...input,
            sentences: chunk,
            contextBefore: needsContext ? input.contextBefore : undefined
          });
          for (const item of translated) {
            if (item.zhText.trim()) {
              retryMap.set(item.sid, item.zhText);
            }
          }
        }

        result = result.map((item) => ({
          sid: item.sid,
          zhText: item.zhText || retryMap.get(item.sid) || ""
        }));
        missing = new Set(missingSids(result));
        retryRound += 1;
      }
    }

    if (missing.size > 0) {
      const fallback = [...result];
      for (const source of input.sentences) {
        if (!missing.has(source.sid)) {
          continue;
        }
        const translated = await this.directTranslate(source);
        const target = fallback.find((item) => item.sid === source.sid);
        if (target) {
          target.zhText = translated || source.sourceText;
        }
      }
      result = fallback;
    }

    return result;
  }
}
