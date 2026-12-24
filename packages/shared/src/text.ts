// Lengths shown to people count extended grapheme clusters. Offsets stored in
// the editor and text selections remain UTF-16 positions.
let segmenter: Intl.Segmenter | undefined;
export function* characters(text: string) {
  if (typeof Intl.Segmenter !== 'function') {
    yield* text;
    return;
  }
  segmenter ??= new Intl.Segmenter('en', { granularity: 'grapheme' });
  for (const part of segmenter.segment(text)) yield part.segment;
}

const simple = /^[\x20-\x7e\n]*$/;

export function characterCount(text: string, stopAfter = Infinity) {
  if (simple.test(text)) return text.length;
  let count = 0;
  for (const _ of characters(text)) if (++count > stopAfter) break;
  return count;
}

export function truncateText(text: string, limit: number) {
  if (limit <= 0) return '';
  if (text.length <= limit) return text;
  if (simple.test(text)) return text.slice(0, limit);
  let end = 0;
  let count = 0;
  for (const part of characters(text)) {
    end += part.length;
    if (++count === limit) break;
  }
  return text.slice(0, end);
}

export function fitsText(text: string, limit: number) {
  return characterCount(text, limit) <= limit;
}
