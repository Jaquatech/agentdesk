const DB_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/** Milliseconds of a stored UTC time (database form or ISO); 0 when it is empty or not a time. For sorting. */
export function utcMillis(value: string | null | undefined): number {
  if (!value) return 0;
  const iso = DB_TIME.test(value) ? `${value.replace(" ", "T")}Z` : value;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

/** UTC text, either the database form `YYYY-MM-DD HH:MM:SS` or ISO `...T...Z`, in the user's local time. Other text is returned unchanged. */
export function localTime(value: string): string {
  const iso = DB_TIME.test(value) ? `${value.replace(" ", "T")}Z` : ISO_TIME.test(value) ? value : null;
  if (iso === null) return value;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}
