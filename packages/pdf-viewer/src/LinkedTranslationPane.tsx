import { useMemo, useState } from "react";

export interface LinkedSentence {
  sid: string;
  sourceText: string;
  targetText: string;
}

export interface LinkedTranslationPaneProps {
  items: LinkedSentence[];
  onLockSid?: (sid: string | null) => void;
}

export function LinkedTranslationPane(props: LinkedTranslationPaneProps) {
  const [hoverSid, setHoverSid] = useState<string | null>(null);
  const [lockedSid, setLockedSid] = useState<string | null>(null);

  const activeSid = useMemo(() => lockedSid ?? hoverSid, [hoverSid, lockedSid]);

  function toggleLock(nextSid: string) {
    const value = lockedSid === nextSid ? null : nextSid;
    setLockedSid(value);
    props.onLockSid?.(value);
  }

  return (
    <div className="pr-linked-pane">
      <div className="pr-col pr-col-source">
        {props.items.map((item) => (
          <p
            key={`src-${item.sid}`}
            className={item.sid === activeSid ? "pr-line active" : "pr-line"}
            onMouseEnter={() => setHoverSid(item.sid)}
            onMouseLeave={() => setHoverSid(null)}
            onClick={() => toggleLock(item.sid)}
          >
            {item.sourceText}
          </p>
        ))}
      </div>
      <div className="pr-col pr-col-target">
        {props.items.map((item) => (
          <p
            key={`tgt-${item.sid}`}
            className={item.sid === activeSid ? "pr-line active" : "pr-line"}
            onMouseEnter={() => setHoverSid(item.sid)}
            onMouseLeave={() => setHoverSid(null)}
            onClick={() => toggleLock(item.sid)}
          >
            {item.targetText}
          </p>
        ))}
      </div>
    </div>
  );
}
