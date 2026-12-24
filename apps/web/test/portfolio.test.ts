import { PageDraft } from '@mentroo/shared';
import { describe, expect, it } from 'vitest';
import { bioDocument, readBio } from '../src/components/portfolio/bio';
import { destination } from '../src/components/portfolio/destination';

describe('portfolio destinations', () => {
  it('matches platforms by host and keeps query strings and anchors out of previews', () => {
    const site = destination('https://open.spotify.com/artist/avery/?source=profile#player');
    expect(site.label).toBe('Spotify');
    expect(site.icon).toBeDefined();
    expect(site.address).toBe('open.spotify.com/artist/avery');
    expect(destination('https://notspotify.com/').icon).toBeUndefined();
  });
  it('preserves arbitrary profiles in order beyond the original six', () => {
    const socials = Array.from({ length: 8 }, (_, i) => ({
      network: `Portfolio ${i}`,
      url: `https://creator${i}.example/work`,
    }));
    expect(PageDraft.shape.socials.parse(socials)).toEqual(socials);
    expect(
      PageDraft.shape.socials.safeParse([
        ...socials,
        { network: 'PORTFOLIO 0', url: 'https://example.org' },
      ]).success,
    ).toBe(false);
    expect(
      PageDraft.shape.socials.safeParse([{ network: 'Contact', url: 'javascript:alert(1)' }])
        .success,
    ).toBe(false);
  });
});

describe('profile bio', () => {
  const draft = {
    name: 'Sam',
    handle: 'sam',
    title: '',
    location: '',
    bio: ' 🌱\nLearn',
    theme: 'canvas',
    photo: null,
    links: [],
    socials: [],
    work: [],
  };
  it('round trips plain text and literal markup without HTML parsing', () => {
    const bio = '  Text\n\n<em>Hello</em> & <img src=x>  ';
    expect(readBio(bioDocument({ bio }))).toEqual({ bio });
    expect(PageDraft.parse(draft)).toEqual(draft);
  });
  it('preserves leading spaces, emoji, line breaks and combined marks', () => {
    const value = PageDraft.parse({
      ...draft,
      bioMarks: [
        { from: 1, to: 3, italic: true },
        { from: 4, to: 9, bold: true, underline: true, href: 'https://example.com' },
      ],
    });
    expect(readBio(bioDocument(value))).toEqual({ bio: value.bio, bioMarks: value.bioMarks });
  });
  it('rejects empty, overlapping, out-of-bounds and unsafe marks', () => {
    for (const bioMarks of [
      [{ from: 0, to: 2, bold: true }],
      [
        { from: 0, to: 3, bold: true },
        { from: 1, to: 3, underline: true },
      ],
      [{ from: 4, to: 10, bold: true }],
      [{ from: 4, to: 4, bold: true }],
      [{ from: 4, to: 9 }],
      [{ from: 4, to: 9, href: 'javascript:alert(1)' }],
      [{ from: 4, to: 9, href: 'https://user:pw@example.org' }],
      [{ from: 4, to: 9, bold: true, html: '<script>' }],
    ])
      expect(PageDraft.safeParse({ ...draft, bioMarks }).success).toBe(false);
  });
});
