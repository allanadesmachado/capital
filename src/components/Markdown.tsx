import React from "react";

/** Markdown mínimo e seguro (sem HTML): parágrafos, listas, **negrito**, *itálico*, `código`. */
function inline(text: string, key: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|_[^_\s][^_]*_|`[^`]+`)/g);
  return parts.map((p, i) => {
    if (/^\*\*[^*]+\*\*$/.test(p)) return <strong key={`${key}-${i}`}>{p.slice(2, -2)}</strong>;
    if (/^(\*|_).+(\*|_)$/.test(p)) return <em key={`${key}-${i}`}>{p.slice(1, -1)}</em>;
    if (/^`.+`$/.test(p)) return <code key={`${key}-${i}`} className="text-[0.9em] bg-paper-2 rounded px-1">{p.slice(1, -1)}</code>;
    return <React.Fragment key={`${key}-${i}`}>{p}</React.Fragment>;
  });
}

export function Markdown({ text }: { text: string }) {
  const blocks = text.replace(/\r/g, "").split(/\n{2,}/);
  return (
    <div className="prose-capital">
      {blocks.map((b, bi) => {
        const lines = b.split("\n").filter((l) => l.trim() !== "");
        if (lines.length && lines.every((l) => /^\s*[-•*]\s+/.test(l)))
          return <ul key={bi}>{lines.map((l, i) => <li key={i}>{inline(l.replace(/^\s*[-•*]\s+/, ""), `${bi}-${i}`)}</li>)}</ul>;
        if (lines.length && lines.every((l) => /^\s*\d+[.)]\s+/.test(l)))
          return <ol key={bi}>{lines.map((l, i) => <li key={i}>{inline(l.replace(/^\s*\d+[.)]\s+/, ""), `${bi}-${i}`)}</li>)}</ol>;
        return (
          <p key={bi}>
            {lines.map((l, i) => (
              <React.Fragment key={i}>
                {i > 0 && <br />}
                {inline(l.replace(/^#{1,6}\s+/, ""), `${bi}-${i}`)}
              </React.Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
