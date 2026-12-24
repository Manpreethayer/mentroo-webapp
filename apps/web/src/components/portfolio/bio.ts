import type { BioMark, PageDraft } from '@mentroo/shared';
import type { JSONContent } from '@tiptap/core';

export type Bio = Pick<PageDraft, 'bio' | 'bioMarks'>;

// One source of truth for editor hydration, preview and the public server render.
export function bioRuns({ bio, bioMarks }: Bio) {
  const runs: { from: number; text: string; mark?: BioMark }[] = [];
  let from = 0;
  for (const mark of bioMarks ?? []) {
    if (mark.from > from) runs.push({ from, text: bio.slice(from, mark.from) });
    runs.push({ from: mark.from, text: bio.slice(mark.from, mark.to), mark });
    from = mark.to;
  }
  if (from < bio.length) runs.push({ from, text: bio.slice(from) });
  return runs;
}

export function bioDocument(value: Bio): JSONContent {
  const content: JSONContent[] = [];
  for (const { text, mark } of bioRuns(value)) {
    const marks = [];
    if (mark?.bold) marks.push({ type: 'bold' });
    if (mark?.italic) marks.push({ type: 'italic' });
    if (mark?.underline) marks.push({ type: 'underline' });
    if (mark?.href) marks.push({ type: 'link', attrs: { href: mark.href } });
    for (const [index, line] of text.split('\n').entries()) {
      if (index) content.push({ type: 'hardBreak' });
      if (line) content.push({ type: 'text', text: line, marks });
    }
  }
  return { type: 'doc', content: [{ type: 'paragraph', content }] };
}

export function readBio(doc: JSONContent): Bio {
  let bio = '';
  const bioMarks: BioMark[] = [];
  for (const node of doc.content?.[0]?.content ?? []) {
    const from = bio.length;
    bio += node.type === 'hardBreak' ? '\n' : (node.text ?? '');
    const range: BioMark = { from, to: bio.length };
    for (const { type, attrs } of node.marks ?? []) {
      if (type === 'bold' || type === 'italic' || type === 'underline') range[type] = true;
      if (type === 'link' && attrs?.href) range.href = attrs.href;
    }
    if (range.bold || range.italic || range.underline || range.href) bioMarks.push(range);
  }
  return { bio, bioMarks: bioMarks.length ? bioMarks : undefined };
}
