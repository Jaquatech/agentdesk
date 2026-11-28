/**
 * Finds sensitive data in one string with local rules only. Pure: no database, no network, no model, and nothing is
 * logged. Every pattern avoids nested open-ended repetition (emails are found around each "@" by hand), so a long
 * adversarial text stays fast.
 */
import { isIP } from "node:net";

export type SensitiveKind =
  | "secret"
  | "email"
  | "iban"
  | "card"
  | "personal_id"
  | "business_id"
  | "ip"
  | "host"
  | "phone"
  | "person"
  | "term";

/** Highest priority first: a match that overlaps one of an earlier kind is dropped. */
export const SENSITIVE_KINDS: readonly SensitiveKind[] = [
  "secret",
  "email",
  "iban",
  "card",
  "personal_id",
  "business_id",
  "ip",
  "host",
  "phone",
  "person",
  "term",
];

export type BuiltinRule = {
  id: string;
  group: "Secrets" | "People and contact" | "Network" | "Money and ids";
  name: string;
  kind: SensitiveKind;
  placeholder: string;
  description: string;
  example: string;
};

/** The built-in rules in run order. Examples are made up. `secret_value_check` is an option of `secret_assign`. */
export const BUILTIN_RULES: readonly BuiltinRule[] = [
  {
    id: "private_key",
    group: "Secrets",
    name: "Private keys",
    kind: "secret",
    placeholder: "Secret_n",
    description: "A PEM block from BEGIN to END PRIVATE KEY.",
    example: "-----BEGIN PRIVATE KEY-----\nMIIBVgIBADANBgkqhkiG\n-----END PRIVATE KEY-----",
  },
  {
    id: "jwt",
    group: "Secrets",
    name: "JSON web tokens",
    kind: "secret",
    placeholder: "Secret_n",
    description: "Three dot-separated parts that start with eyJ.",
    example: "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJkZW1vIn0.c2lnbmF0dXJl",
  },
  {
    id: "api_key",
    group: "Secrets",
    name: "API keys and access tokens",
    kind: "secret",
    placeholder: "Secret_n",
    description: "Known key shapes: sk-, GitHub tokens, AWS access keys, Slack tokens, Google keys.",
    example: "sk-demo1234567890abcdef",
  },
  {
    id: "secret_assign",
    group: "Secrets",
    name: "Values after password, token or secret",
    kind: "secret",
    placeholder: "Secret_n",
    description: "The value after a name such as password, token, secret or api_key, also in escaped JSON.",
    example: "password: Hunter2demo",
  },
  {
    id: "secret_value_check",
    group: "Secrets",
    name: "Skip plain words after token or secret",
    kind: "secret",
    placeholder: "Secret_n",
    description:
      "Option of the rule above: after token, secret or api_key a value is replaced only when it has 8 or more characters and a digit or symbol. Turned off, every value is replaced.",
    example: "token: required",
  },
  {
    id: "email",
    group: "People and contact",
    name: "Email addresses",
    kind: "email",
    placeholder: "Email_n",
    description: "Addresses such as name@example.com.",
    example: "anna.example@example.com",
  },
  {
    id: "iban",
    group: "Money and ids",
    name: "IBAN",
    kind: "iban",
    placeholder: "IBAN_n",
    description: "Bank account numbers whose check digits are right.",
    example: "FI21 1234 5600 0007 85",
  },
  {
    id: "card",
    group: "Money and ids",
    name: "Card numbers",
    kind: "card",
    placeholder: "Card_n",
    description: "13 to 19 digits that pass the Luhn check.",
    example: "4111 1111 1111 1111",
  },
  {
    id: "personal_id",
    group: "People and contact",
    name: "Finnish personal IDs",
    kind: "personal_id",
    placeholder: "ID_n",
    description: "Personal identity codes with a right check character.",
    example: "131052-308T",
  },
  {
    id: "business_id",
    group: "Money and ids",
    name: "Finnish business IDs",
    kind: "business_id",
    placeholder: "BusinessID_n",
    description: "Business IDs such as 1234567-1 with a right check digit.",
    example: "1234567-1",
  },
  {
    id: "ip",
    group: "Network",
    name: "IP addresses",
    kind: "ip",
    placeholder: "IP_n",
    description: "IPv4 and IPv6 addresses.",
    example: "192.168.10.25",
  },
  {
    id: "host",
    group: "Network",
    name: "Host names",
    kind: "host",
    placeholder: "Host_n",
    description: "Names that end in a common domain such as .internal, .local or .com.",
    example: "db01.example.internal",
  },
  {
    id: "phone",
    group: "People and contact",
    name: "Phone numbers",
    kind: "phone",
    placeholder: "Phone_n",
    description: "Numbers that start with + or 0, 7 to 15 digits.",
    example: "+358 40 555 0123",
  },
];

/** A kind of finding: a built-in one, or `custom:<label>` for a rule the project wrote. */
export type FindKind = SensitiveKind | `custom:${string}`;

export type Span = { start: number; end: number };

/** One own rule, ready to run. Own rules never come from this file's patterns; they are built in dataRules.ts. */
export type CustomFinder = { label: string; find: (text: string) => Span[] };
export type CustomRules = {
  /** Run before the built-in rules. */
  patterns: CustomFinder[];
  /** Run after the people and terms lists. */
  lists: CustomFinder[];
  /** Every label in use: `<label>_n` is a placeholder and is never found again. */
  labels: string[];
};

export type FindOptions = { off?: ReadonlySet<string>; custom?: CustomRules };

export type SensitiveMatch = { kind: FindKind; start: number; end: number; value: string };
export type SensitiveTerms = { people: string[]; terms: string[] };

export const customKind = (label: string): FindKind => `custom:${label}`;
export const isCustomKind = (kind: string): kind is `custom:${string}` => kind.startsWith("custom:");

/** What the anonymizer writes in place of a value; such text is never reported again. */
export const PLACEHOLDER_SHAPE = /^(?:Person|Term|Email|Phone|ID|BusinessID|Card|IBAN|IP|Host|Secret)_\d+$/;

const WORD = "[\\p{L}\\p{M}\\p{N}_]";

// ---- secrets ----

const TOKEN_RE =
  /(?<![A-Za-z0-9])(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9_]{16,}|github_pat_[A-Za-z0-9_]{16,}|(?:AKIA|ASIA)[A-Z0-9]{16}|AIza[A-Za-z0-9_-]{35}|xox[abprs]-[A-Za-z0-9-]{10,})/g;
const JWT_RE = /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const KEY_BEGIN_RE = /-----BEGIN (?:[A-Z]+ ){0,3}PRIVATE KEY-----/g;
const KEY_VALUE_RE =
  /(?<![A-Za-z])(password|passwd|pwd|salasana|secret|token|api_key|api-key|apikey)(?:\\?["'])?[ \t]*[:=][ \t]*(?:\\"([^"\\\r\n]*)\\"|"([^"\r\n]*)"|'([^'\r\n]*)'|([^\s,;"'&]+))/gid;
const CHECKED_KEYS = new Set(["token", "secret", "api_key", "api-key", "apikey"]);
const STRONG_VALUE = /[0-9!@#$%^&*_\-+/=]/;

type SecretRules = { privateKey: boolean; jwt: boolean; apiKey: boolean; assign: boolean; check: boolean };

function secretSpans(text: string, on: SecretRules): Span[] {
  const out: Span[] = [];
  for (const re of [on.apiKey ? TOKEN_RE : null, on.jwt ? JWT_RE : null]) {
    if (re) for (const m of text.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length });
  }
  if (on.privateKey) for (const m of text.matchAll(KEY_BEGIN_RE)) {
    const from = m.index + m[0].length;
    const endLine = text.indexOf("-----END", from);
    let end = text.length;
    if (endLine !== -1) {
      const close = text.indexOf("-----", endLine + 8);
      if (close !== -1) end = close + 5;
      else {
        const nl = text.indexOf("\n", endLine);
        end = nl === -1 ? text.length : nl;
        if (text[end - 1] === "\r") end--;
      }
    }
    out.push({ start: m.index, end });
  }
  if (on.assign) for (const m of text.matchAll(KEY_VALUE_RE)) {
    const group = m.indices?.slice(2).find((g) => g !== undefined);
    if (!group || group[1] <= group[0]) continue;
    if (on.check && CHECKED_KEYS.has(m[1].toLowerCase())) {
      const value = text.slice(group[0], group[1]);
      if (value.length < 8 || !STRONG_VALUE.test(value)) continue;
    }
    out.push({ start: group[0], end: group[1] });
  }
  return out;
}

// ---- email ----

const LOCAL_CHAR = /[A-Za-z0-9._%+-]/;
const DOMAIN_CHAR = /[A-Za-z0-9.-]/;
const DOMAIN_RE = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

function emailSpans(text: string): Span[] {
  const out: Span[] = [];
  let at = text.indexOf("@");
  while (at !== -1) {
    let start = at;
    while (start > 0 && at - start < 64 && LOCAL_CHAR.test(text[start - 1])) start--;
    while (start < at && text[start] === ".") start++;
    let end = at + 1;
    while (end < text.length && end - at < 256 && DOMAIN_CHAR.test(text[end])) end++;
    while (end > at + 1 && (text[end - 1] === "." || text[end - 1] === "-")) end--;
    const domain = text.slice(at + 1, end);
    if (start < at && DOMAIN_RE.test(domain) && /[A-Za-z]{2,}$/.test(domain)) {
      out.push({ start, end });
      at = text.indexOf("@", end);
    } else {
      at = text.indexOf("@", at + 1);
    }
  }
  return out;
}

// ---- iban ----

const IBAN_RE = /(?<![A-Za-z0-9])[A-Za-z]{2}\d{2}(?: ?[A-Za-z0-9]){11,30}/g;
const ALNUM = /[A-Za-z0-9]/;

function ibanChecks(compact: string): boolean {
  const moved = compact.slice(4) + compact.slice(0, 4);
  let rem = 0;
  for (const ch of moved) {
    const digits = ch >= "0" && ch <= "9" ? ch : String(ch.toUpperCase().charCodeAt(0) - 55);
    for (const d of digits) rem = (rem * 10 + Number(d)) % 97;
  }
  return rem === 1;
}

function ibanSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(IBAN_RE)) {
    const raw = m[0];
    for (let i = raw.length; i > 0; i--) {
      if (raw[i - 1] === " ") continue;
      const next = i < raw.length ? raw[i] : (text[m.index + raw.length] ?? "");
      if (ALNUM.test(next)) continue;
      const compact = raw.slice(0, i).replace(/ /g, "");
      if (compact.length < 15) break;
      if (ibanChecks(compact)) {
        out.push({ start: m.index, end: m.index + i });
        break;
      }
    }
  }
  return out;
}

// ---- card ----

const CARD_RE = /(?<![A-Za-z0-9+])(?<!\d[ -])\d(?:[ -]?\d){12,18}(?![A-Za-z0-9])/g;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = digits.charCodeAt(digits.length - 1 - i) - 48;
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

function cardSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(CARD_RE)) {
    const raw = m[0];
    for (let i = raw.length; i > 0; i--) {
      if (raw[i - 1] < "0" || raw[i - 1] > "9") continue;
      const next = i < raw.length ? raw[i] : "";
      if (next !== "" && next !== " " && next !== "-") continue;
      const digits = raw.slice(0, i).replace(/\D/g, "");
      if (digits.length < 13) break;
      if (!/^0+$/.test(digits) && luhn(digits)) {
        out.push({ start: m.index, end: m.index + i });
        break;
      }
    }
  }
  return out;
}

// ---- Finnish personal id ----

const PERSONAL_ID_RE = /(?<![A-Za-z0-9])(\d{2})(\d{2})\d{2}[+\-YXWVUABCDEF]\d{3}[0-9A-Z](?![A-Za-z0-9])/gi;
const CHECK_CHARS = "0123456789ABCDEFHJKLMNPRSTUVWXY";

function personalIdSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(PERSONAL_ID_RE)) {
    const id = m[0];
    const day = Number(m[1]);
    const month = Number(m[2]);
    if (day < 1 || day > 31 || month < 1 || month > 12) continue;
    const check = CHECK_CHARS[Number(id.slice(0, 6) + id.slice(7, 10)) % 31];
    if (id[10].toUpperCase() === check) out.push({ start: m.index, end: m.index + id.length });
  }
  return out;
}

// ---- Finnish business id ----

const BUSINESS_ID_RE = /(?<![A-Za-z0-9-])\d{7}-\d(?![A-Za-z0-9])/g;
const BUSINESS_WEIGHTS = [7, 9, 10, 5, 8, 4, 2];

function businessIdSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(BUSINESS_ID_RE)) {
    const id = m[0];
    let sum = 0;
    for (let i = 0; i < 7; i++) sum += Number(id[i]) * BUSINESS_WEIGHTS[i];
    const rem = sum % 11;
    if (rem === 1) continue;
    if (Number(id[8]) === (rem === 0 ? 0 : 11 - rem)) out.push({ start: m.index, end: m.index + id.length });
  }
  return out;
}

// ---- ip ----

const IPV4_RE = /(?<![\d.])(?:\d{1,3}\.){3}\d{1,3}(?!\d|\.\d)/g;
const IPV6_RE = /(?<![\w:.])(?:[0-9A-Fa-f]{0,4}:){2,7}[0-9A-Fa-f]{0,4}(?![\w:])(?!\.\d)/g;

function ipSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(IPV4_RE)) {
    if (m[0].split(".").every((p) => Number(p) <= 255)) out.push({ start: m.index, end: m.index + m[0].length });
  }
  for (const m of text.matchAll(IPV6_RE)) {
    if (/[0-9A-Fa-f]/.test(m[0]) && isIP(m[0]) === 6) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

// ---- host ----

const HOST_RE =
  /(?<![\w.-])(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:local|lan|internal|corp|intra|com|net|org|io|eu|fi|se|no|dk|de|uk|cloud|app|dev)(?![\w-])/gi;

function hostSpans(text: string): Span[] {
  return Array.from(text.matchAll(HOST_RE), (m) => ({ start: m.index, end: m.index + m[0].length }));
}

// ---- phone ----

const PHONE_RE = /(?<![\w.+])[+0][\d ()-]{6,24}/g;
const DATE_SHAPES = [/^\d{1,2}[-. ]\d{1,2}[-. ]\d{2,4}$/, /^\d{4}[-. ]\d{1,2}[-. ]\d{1,2}$/];
const WORD_CHAR = new RegExp(WORD, "u");

function phoneSpans(text: string): Span[] {
  const out: Span[] = [];
  for (const m of text.matchAll(PHONE_RE)) {
    let raw = m[0];
    while (raw.length > 0 && !/[\d)]/.test(raw[raw.length - 1])) raw = raw.slice(0, -1);
    const digits = raw.replace(/\D/g, "").length;
    if (digits < 7 || digits > 15) continue;
    if (WORD_CHAR.test(text[m.index + raw.length] ?? "")) continue;
    if (DATE_SHAPES.some((d) => d.test(raw))) continue;
    let open = 0;
    let close = 0;
    let ok = true;
    for (let i = 1; i < raw.length && ok; i++) {
      const ch = raw[i];
      const prev = raw[i - 1];
      if (ch === " " || ch === "-") ok = prev !== " " && prev !== "-" && prev !== "(";
      else if (ch === "(") ok = ++open === 1;
      else if (ch === ")") ok = ++close === 1 && open === 1 && prev >= "0" && prev <= "9";
    }
    if (ok && open === close) out.push({ start: m.index, end: m.index + raw.length });
  }
  return out;
}

// ---- the user's own entries ----

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g;

export function entrySpans(text: string, entries: string[], ignoreCase = true): Span[] {
  const out: Span[] = [];
  const seen = new Set<string>();
  for (const raw of entries) {
    const entry = raw.trim();
    const star = entry.endsWith("*");
    const base = star ? entry.slice(0, -1).trim() : entry;
    if (entry.length < 2 || base.length < 2) continue;
    const key = (star ? "*" : "") + (ignoreCase ? base.toLowerCase() : base);
    if (seen.has(key)) continue;
    seen.add(key);
    const body = base.replace(REGEX_SPECIAL, "\\$&");
    const re = new RegExp(`(?<!${WORD})${body}${star ? `${WORD}*` : `(?!${WORD})`}`, ignoreCase ? "giu" : "gu");
    for (const m of text.matchAll(re)) out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** Non-overlapping matches in text order. */
export function findSensitive(text: string, terms: SensitiveTerms, options: FindOptions = {}): SensitiveMatch[] {
  const off = options.off ?? new Set<string>();
  const run = (id: string, find: () => Span[]): Span[] => (off.has(id) ? [] : find());
  const secrets: SecretRules = {
    privateKey: !off.has("private_key"),
    jwt: !off.has("jwt"),
    apiKey: !off.has("api_key"),
    assign: !off.has("secret_assign"),
    check: !off.has("secret_value_check"),
  };
  const found: Record<SensitiveKind, Span[]> = {
    secret: secretSpans(text, secrets),
    email: run("email", () => emailSpans(text)),
    iban: run("iban", () => ibanSpans(text)),
    card: run("card", () => cardSpans(text)),
    personal_id: run("personal_id", () => personalIdSpans(text)),
    business_id: run("business_id", () => businessIdSpans(text)),
    ip: run("ip", () => ipSpans(text)),
    host: run("host", () => hostSpans(text)),
    phone: run("phone", () => phoneSpans(text)),
    person: run("people", () => entrySpans(text, terms.people)),
    term: run("terms", () => entrySpans(text, terms.terms)),
  };
  const custom = options.custom;
  const groups: { kind: FindKind; spans: Span[] }[] = [];
  for (const p of custom?.patterns ?? []) groups.push({ kind: customKind(p.label), spans: p.find(text) });
  for (const kind of SENSITIVE_KINDS) groups.push({ kind, spans: found[kind] });
  for (const l of custom?.lists ?? []) groups.push({ kind: customKind(l.label), spans: l.find(text) });
  const customShape = custom && custom.labels.length > 0 ? new RegExp(`^(?:${custom.labels.join("|")})_\\d+$`) : null;

  const taken = new Uint8Array(text.length);
  const out: SensitiveMatch[] = [];
  for (const { kind, spans: unsorted } of groups) {
    const spans = unsorted.slice().sort((a, b) => a.start - b.start || b.end - a.end);
    for (const s of spans) {
      const value = text.slice(s.start, s.end);
      if (PLACEHOLDER_SHAPE.test(value) || customShape?.test(value)) continue;
      let free = true;
      for (let i = s.start; i < s.end; i++) {
        if (taken[i]) {
          free = false;
          break;
        }
      }
      if (!free) continue;
      out.push({ kind, start: s.start, end: s.end, value });
      taken.fill(1, s.start, s.end);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}
