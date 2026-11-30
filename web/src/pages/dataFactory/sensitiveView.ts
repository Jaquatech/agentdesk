/** Pure helpers for how the sensitive-data review looks: kind colours, marked text, names the check may have missed. */

export type Tone = "info" | "live" | "alert" | "violet" | "sodium" | "neutral";

const TONES: Record<string, Tone> = {
  email: "info", phone: "live", personal_id: "alert", secret: "alert", iban: "alert", card: "alert",
  ip: "violet", host: "violet", business_id: "violet", person: "sodium", term: "sodium",
};

/** The colour family of a kind. Own rules (`custom:*`) and unknown kinds are neutral. */
export function toneFor(kind: string): Tone {
  return Object.hasOwn(TONES, kind) ? TONES[kind] : "neutral";
}

export type Segment = { text: string; mark: boolean };

/** Splits `text` at every occurrence of a needle (case-insensitive, longest first, no overlaps). */
export function splitMarks(text: string, needles: string[]): Segment[] {
  const list = [...new Set(needles.filter((n) => n !== ""))].sort((a, b) => b.length - a.length);
  if (text === "" || list.length === 0) return [{ text, mark: false }];
  const lower = text.toLowerCase();
  const lowered = list.map((n) => n.toLowerCase());
  const out: Segment[] = [];
  let plain = "";
  let i = 0;
  while (i < text.length) {
    const hit = lowered.findIndex((n) => lower.startsWith(n, i));
    if (hit < 0) { plain += text[i]; i++; continue; }
    if (plain) { out.push({ text: plain, mark: false }); plain = ""; }
    out.push({ text: text.slice(i, i + list[hit].length), mark: true });
    i += list[hit].length;
  }
  if (plain) out.push({ text: plain, mark: false });
  return out;
}

/** Capitalised words right after a `Person_N` placeholder that are not in `known`: likely surnames the check missed. */
export function likelyMissedNames(afterTexts: string[], known: string[]): string[] {
  const skip = new Set(known.map((k) => k.toLowerCase()));
  const found: string[] = [];
  for (const t of afterTexts) {
    for (const m of t.matchAll(/\bPerson_\d+ (\p{Lu}\p{Ll}{2,})/gu)) {
      const w = m[1];
      if (!skip.has(w.toLowerCase()) && !found.some((f) => f.toLowerCase() === w.toLowerCase())) found.push(w);
    }
  }
  return found.slice(0, 10);
}
