import { useMemo, useState } from "react";
import { makePaperPaths } from "@paper-reader/core";
import { LinkedTranslationPane, type LinkedSentence } from "@paper-reader/pdf-viewer";

const DEMO_ITEMS: LinkedSentence[] = [
  {
    sid: "p1-s1",
    sourceText:
      "Recent large language models have made great strides in performing complex reasoning.",
    targetText: "近期大型语言模型在复杂推理能力上取得了显著进展。"
  },
  {
    sid: "p1-s2",
    sourceText: "However, evaluating these capabilities remains challenging.",
    targetText: "然而，对这些能力进行评估仍然具有挑战性。"
  }
];

export function App() {
  const [paperDir, setPaperDir] = useState("Papers/2025-gamearena");
  const paths = useMemo(() => makePaperPaths(paperDir), [paperDir]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <h1>Paper Reader Desktop</h1>
        <p>Vault-only mode (current): open the same Obsidian Vault path for perfect parity.</p>
      </header>

      <section className="control-row">
        <label htmlFor="paper-dir">Paper directory</label>
        <input
          id="paper-dir"
          value={paperDir}
          onChange={(event) => setPaperDir(event.target.value)}
          spellCheck={false}
        />
      </section>

      <section className="contract-card">
        <h2>Current Contract Paths</h2>
        <ul>
          <li>{paths.pdfPath}</li>
          <li>{paths.annotationsPath}</li>
          <li>{paths.translationMapPath}</li>
          <li>{paths.translationMarkdownPath}</li>
          <li>{paths.notesPath}</li>
        </ul>
      </section>

      <section className="linked-panel">
        <h2>Sentence-level linked highlight (desktop parity preview)</h2>
        <LinkedTranslationPane items={DEMO_ITEMS} />
      </section>
    </div>
  );
}
