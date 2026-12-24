import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { characterCount, fitsText, LIMITS, PAGE_LIMITS, truncateText } from '../src/constants';
import {
  BoardListQuery,
  BoardTitle,
  DisplayName,
  DocumentName,
  InvitePerson,
  MemberQuery,
  PageDraft,
  PageHandle,
  PageUrl,
  pageDraftFor,
  SavePage,
} from '../src/index';

const cluster = '👩🏽‍💻';
const draft: PageDraft = {
  handle: 'mira',
  name: 'Mira',
  title: '',
  location: '',
  theme: 'canvas',
  photo: null,
  links: [],
  work: [],
  socials: [],
  bio: '',
};
const profile = (i: number) => ({ network: `Portfolio ${i}`, url: 'https://example.org' });
const link = () => ({
  id: randomUUID(),
  title: 'Work',
  url: 'https://example.org',
  pinned: false,
  hidden: true,
  icon: 'link' as const,
});

describe('shared character limits', () => {
  it('keeps emoji, flags and composed letters intact', () => {
    const text = `áe\u0301${cluster}🇮🇳`;
    expect(characterCount(text)).toBe(4);
    expect(truncateText(text, 3)).toBe(`áe\u0301${cluster}`);
    expect(truncateText(text, 0)).toBe('');
    expect(fitsText(text, 3)).toBe(false);
  });
  it('checks human text by grapheme and handles and addresses by their syntax', () => {
    for (const [schema, max] of [
      [DisplayName, LIMITS.displayName],
      [BoardTitle, LIMITS.boardTitle],
      [DocumentName, LIMITS.documentName],
      [BoardListQuery.shape.q, LIMITS.search],
      [MemberQuery.shape.q, LIMITS.search],
    ] as const) {
      expect(schema.safeParse(cluster.repeat(max)).success).toBe(true);
      expect(schema.safeParse(cluster.repeat(max + 1)).success).toBe(false);
    }
    const domain = `${'b'.repeat(62)}.`.repeat(3);
    const email = `${'a'.repeat(60)}@${domain}info`;
    expect(email).toHaveLength(LIMITS.email);
    expect(InvitePerson.shape.email.safeParse(email).success).toBe(true);
    expect(InvitePerson.shape.email.safeParse(`x${email}`).success).toBe(false);
    expect(PageHandle.safeParse('me').success).toBe(false);
    expect(PageHandle.parse('Me_1')).toBe('me_1');
    expect(PageHandle.safeParse('a'.repeat(PAGE_LIMITS.username + 1)).success).toBe(false);
    const url = 'https://example.org/'.padEnd(PAGE_LIMITS.url, 'x');
    expect(PageUrl.parse(url)).toBe(url);
    expect(PageUrl.safeParse(`${url}x`).success).toBe(false);
  });
  it('accepts the boundary and rejects one more for profile fields and formatted bio links', () => {
    for (const key of ['name', 'location', 'title', 'bio'] as const) {
      const max = PAGE_LIMITS[key];
      expect(PageDraft.safeParse({ ...draft, [key]: cluster.repeat(max) }).success).toBe(true);
      expect(PageDraft.safeParse({ ...draft, [key]: cluster.repeat(max + 1) }).success).toBe(false);
    }
    const href = 'https://example.org';
    const bio = cluster.repeat(PAGE_LIMITS.bioLink);
    const marked = { ...draft, bio, bioMarks: [{ from: 0, to: bio.length, href }] };
    expect(PageDraft.safeParse(marked).success).toBe(true);
    expect(
      PageDraft.safeParse({
        ...marked,
        bio: `${bio}x`,
        bioMarks: [...marked.bioMarks, { from: bio.length, to: bio.length + 1, href, bold: true }],
      }).success,
    ).toBe(false);
  });
  it('includes hidden links and lets existing oversized drafts shrink without growing', () => {
    const max = {
      ...draft,
      links: Array.from({ length: PAGE_LIMITS.links }, link),
      socials: Array.from({ length: PAGE_LIMITS.socials }, (_, i) => profile(i)),
    };
    expect(PageDraft.safeParse(max).success).toBe(true);
    const oversized = {
      ...max,
      links: [...max.links, link()],
      socials: [...max.socials, { ...profile(99), network: 'a'.repeat(51) }],
    };
    expect(PageDraft.shape.links.safeParse(oversized.links).success).toBe(false);
    expect(PageDraft.shape.socials.safeParse(oversized.socials.slice(-1)).success).toBe(false);
    for (const patch of [
      { links: oversized.links },
      { socials: [...max.socials, profile(99)] },
      { socials: oversized.socials.slice(-1) },
    ]) {
      expect(
        SavePage.safeParse({ draft: { ...draft, ...patch }, publish: false, revision: 0 }).success,
      ).toBe(false);
    }
    expect(pageDraftFor(oversized).safeParse({ ...oversized, name: 'New' }).success).toBe(true);
    expect(
      pageDraftFor(oversized).safeParse({ ...oversized, links: [...oversized.links, link()] })
        .success,
    ).toBe(false);
    expect(pageDraftFor(oversized).safeParse(max).success).toBe(true);
    expect(pageDraftFor(max).safeParse(oversized).success).toBe(false);
  });
});
