/**
 * Sets of page numbers written as ranges ("1-12,15,20-22"): small even for a 1,000-page book
 * read cover to cover, which is what reading progress needs.
 */
export function parseRanges(s: string): [number, number][] {
  const out: [number, number][] = [];
  for (const part of s.split(',')) {
    const [a, b] = part.split('-').map(Number);
    if (!a || !Number.isInteger(a)) continue;
    const to = b && Number.isInteger(b) && b >= a ? b : a;
    out.push([a, to]);
  }
  return out.sort((x, y) => x[0] - y[0]);
}

const format = (ranges: [number, number][]) =>
  ranges.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(',');

/** The set with `page` in it (merging neighbours). */
export function addPage(s: string, page: number) {
  const merged: [number, number][] = [];
  for (const [a, b] of [...parseRanges(s), [page, page] as [number, number]].sort(
    (x, y) => x[0] - y[0],
  )) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  return format(merged);
}

export const hasPage = (s: string, page: number) =>
  parseRanges(s).some(([a, b]) => page >= a && page <= b);

export const countPages = (s: string) => parseRanges(s).reduce((n, [a, b]) => n + b - a + 1, 0);
