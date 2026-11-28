export const FIRST_CASES = 20;
export const MORE_CASES = 100;

/** The sentence under the cases table. */
export function casesLine(shown: number, total: number): string {
  return `Showing ${shown} of ${total} cases.`;
}

/** Whether the "Show more cases" button is offered. */
export function hasMoreCases(shown: number, total: number): boolean {
  return shown < total;
}

/** The address of one page of cases; the first page is the first 20, later ones the next 100. */
export function casesUrl(versionId: number, offset: number): string {
  return `/api/dataset-versions/${versionId}/cases?limit=${offset === 0 ? FIRST_CASES : MORE_CASES}&offset=${offset}`;
}

/** Adds a page to the rows already shown, skipping positions that are there (a repeated press cannot double a row). */
export function addCases<T extends { position: number }>(list: T[], page: T[]): T[] {
  const seen = new Set(list.map((c) => c.position));
  return [...list, ...page.filter((c) => !seen.has(c.position))];
}
