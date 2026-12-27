export type TradeNotePart =
  | { kind: "text"; text: string }
  | { kind: "amount"; text: string }
  | { kind: "yes"; text: string }
  | { kind: "no"; text: string };

const OUTCOME = /\b(YES|NO|Higher|Lower)\b/g;
const AMOUNT = /\b(\d+(?:\.\d+)?)\b/g;

/** Split a comment trade/position phrase so amounts and sides can take theme ink. */
export function splitTradeNote(note: string): TradeNotePart[] {
  const marks: { start: number; end: number; part: TradeNotePart }[] = [];
  for (const match of note.matchAll(AMOUNT)) {
    if (match.index === undefined) continue;
    marks.push({ start: match.index, end: match.index + match[0].length, part: { kind: "amount", text: match[0] } });
  }
  for (const match of note.matchAll(OUTCOME)) {
    if (match.index === undefined) continue;
    const text = match[0];
    marks.push({
      start: match.index,
      end: match.index + text.length,
      part: { kind: text === "NO" || text === "Lower" ? "no" : "yes", text },
    });
  }
  marks.sort((a, b) => a.start - b.start);
  const parts: TradeNotePart[] = [];
  let cursor = 0;
  for (const mark of marks) {
    if (mark.start < cursor) continue;
    if (mark.start > cursor) parts.push({ kind: "text", text: note.slice(cursor, mark.start) });
    parts.push(mark.part);
    cursor = mark.end;
  }
  if (cursor < note.length) parts.push({ kind: "text", text: note.slice(cursor) });
  return parts.filter((part) => part.text.length > 0);
}

export function holdingNote(badge: string | null | undefined): string | null {
  return badge ? `holding ${badge}` : null;
}
