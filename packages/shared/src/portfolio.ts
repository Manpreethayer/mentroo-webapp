import { z } from 'zod';
import { PAGE_LIMITS as limits } from './constants';
import { fitsText } from './text';
import { textLimit } from './text-schema';

export const PageHandle = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    new RegExp(`^[a-z0-9][a-z0-9_-]{${limits.usernameMin - 2},${limits.username - 2}}[a-z0-9]$`),
    `Use ${limits.usernameMin}–${limits.username} letters, numbers, underscores or hyphens. Start and end with a letter or number.`,
  )
  .refine(
    (value) =>
      ![
        'mentroo',
        'support',
        'admin',
        'help',
        'official',
        'security',
        'login',
        'settings',
        'dashboard',
        'api',
      ].includes(value),
    'Choose a different username.',
  );

export const PageUrl = z
  .string()
  .trim()
  .max(limits.url, `Use a web address of at most ${limits.url} characters.`)
  .refine((value) => {
    try {
      const u = new URL(value);
      return ['https:', 'http:'].includes(u.protocol) && !!u.hostname && !u.username && !u.password;
    } catch {
      return false;
    }
  }, 'Enter a complete web address starting with https://');

const Work = z.object({ id: z.uuid(), kind: z.enum(['boards', 'collections']) });
export type PageWork = z.infer<typeof Work>;
const Link = z.object({
  id: z.uuid(),
  title: z
    .string()
    .trim()
    .min(1)
    .refine(...textLimit(limits.linkTitle)),
  caption: z
    .string()
    .trim()
    .refine(...textLimit(limits.caption))
    .optional(),
  // Older links render as classic. Store an owner-scoped ID, never an image URL.
  display: z.enum(['compact', 'classic', 'rich']).optional(),
  thumbnail: z.uuid().optional(),
  url: PageUrl,
  icon: z.enum([
    'link',
    'website',
    'resume',
    'video',
    'code',
    'article',
    'calendar',
    'book',
    'music',
    'gift',
  ]),
  pinned: z.boolean(),
  hidden: z.boolean(),
});
export type PageLink = z.infer<typeof Link>;
export type LinkThumbnail = { id: string; url: string };
export type LinkPreview = { title?: string; description?: string; image?: LinkThumbnail };
const Social = z.object({
  network: z.string().trim().min(1),
  url: PageUrl,
});
export type PageSocial = z.infer<typeof Social>;

// Keep plain text for old clients, search and social previews. Formatting is a
// sorted set of non-overlapping UTF-16 ranges, never author-supplied HTML.
export const BIO_LIMIT = limits.bio;
const BioMark = z.strictObject({
  from: z.int().nonnegative(),
  to: z.int().positive(),
  bold: z.literal(true).optional(),
  italic: z.literal(true).optional(),
  underline: z.literal(true).optional(),
  href: PageUrl.refine((url) => /^https?:\/\//i.test(url)).optional(),
});
export type BioMark = z.infer<typeof BioMark>;

const DraftFields = z
  .object({
    handle: PageHandle.or(z.literal('')),
    name: z
      .string()
      .trim()
      .refine(...textLimit(limits.name)),
    title: z
      .string()
      .trim()
      .refine(...textLimit(limits.title)),
    bio: z.string().refine(...textLimit(limits.bio)),
    bioMarks: z.array(BioMark).max(BIO_LIMIT).optional(),
    location: z
      .string()
      .trim()
      .refine(...textLimit(limits.location)),
    theme: z.enum(['canvas', 'midnight', 'aurora', 'blueprint']),
    // Pages published before cover selection retain the original landscape.
    cover: z.enum(['valley', 'coast', 'orbit', 'arches']).optional(),
    layout: z.enum(['classic', 'studio']).optional(),
    motion: z.boolean().optional(),
    photo: z
      .string()
      .max(90000)
      .regex(/^data:image\/jpeg;base64,\/9j\/[A-Za-z0-9+/]+=*$/)
      .nullable(),
    links: z.array(Link).refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
    showSocialCards: z.boolean().optional(),
    socials: z
      .array(Social)
      .refine((rows) => new Set(rows.map((r) => r.network.toLowerCase())).size === rows.length),
    work: z
      .array(Work)
      .max(limits.work)
      .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length),
  })
  .refine(
    ({ bio, bioMarks }) => {
      let end = 0;
      for (const mark of bioMarks ?? []) {
        if (mark.from < end || mark.from >= mark.to || mark.to > bio.length) return false;
        if (!mark.bold && !mark.italic && !mark.underline && !mark.href) return false;
        // A range must not split an emoji's surrogate pair.
        if (
          [mark.from, mark.to].some(
            (i) => bio.charCodeAt(i) >= 0xdc00 && bio.charCodeAt(i) <= 0xdfff,
          )
        )
          return false;
        end = mark.to;
      }
      return true;
    },
    { path: ['bioMarks'], message: 'Check the formatting in your bio.' },
  );
export type PageDraft = z.infer<typeof DraftFields>;
type Bio = Pick<PageDraft, 'bio' | 'bioMarks'>;

// Adjacent runs with different emphasis can still be a single clickable link.
function longLabels({ bio, bioMarks }: Bio) {
  const labels: string[] = [];
  let start = 0;
  let last: BioMark | undefined;
  function finish() {
    if (!last?.href) return;
    const text = bio.slice(start, last.to);
    if (!fitsText(text, limits.bioLink)) labels.push(text);
  }
  for (const mark of bioMarks ?? []) {
    if (mark.from !== last?.to || mark.href !== last?.href) {
      finish();
      start = mark.from;
    }
    last = mark;
  }
  finish();
  return labels;
}

export function bioLinksFit(next: Bio, previous?: Bio | null) {
  const labels = longLabels(next);
  if (!labels.length) return true;
  if (!previous) return false;
  const allowed = longLabels(previous);
  return labels.every((label) => {
    const i = allowed.findIndex((old) => old.includes(label));
    if (i < 0) return false;
    allowed.splice(i, 1);
    return true;
  });
}

// Only the saved revision can grandfather old content. Removing an excess
// item reduces the allowance on the next save. Never silently discard links.
export function pageDraftFor(previous?: PageDraft | null) {
  const oldLabels = new Set(previous?.socials?.map((s) => s.network));
  return DraftFields.safeExtend({
    links: DraftFields.shape.links.max(
      Math.max(limits.links, previous?.links?.length ?? 0),
      `You can add up to ${limits.links} links.`,
    ),
    socials: DraftFields.shape.socials
      .max(
        Math.max(limits.socials, previous?.socials?.length ?? 0),
        `You can add up to ${limits.socials} social profiles.`,
      )
      .refine(
        (rows) =>
          rows.every((s) => fitsText(s.network, limits.socialLabel) || oldLabels.has(s.network)),
        `Use up to ${limits.socialLabel} characters for each profile label.`,
      ),
  }).refine((draft) => bioLinksFit(draft, previous), {
    path: ['bioMarks'],
    message: `Use up to ${limits.bioLink} characters per bio link.`,
  });
}

export const PageDraft = pageDraftFor();
// The write route validates the shape first and then applies pageDraftFor
// against the owner's saved draft inside its revision-checked transaction.
export const PageWriteRequest = z.object({
  revision: z.number().int().nonnegative(),
  draft: DraftFields,
  publish: z.boolean(),
});
export const SavePage = PageWriteRequest.extend({ draft: PageDraft });
export type PageEditor = {
  thumbnails?: Record<string, string>;
  cards?: WorkCard[];
  draft: PageDraft | null;
  revision: number;
  published: string | null;
  liveRevision: number | null;
  hasUnpublishedChanges?: boolean;
};
export type WorkCard = PageWork & {
  title: string;
  count: number;
  previewUrl: string | null;
  allowCloning: boolean;
};
export type PublicPage = Omit<PageDraft, 'work' | 'photo'> & {
  thumbnails?: Record<string, string>;
  work: WorkCard[];
  photo: string | null;
  version: number;
};
export type PageScene = {
  elements: unknown[];
  files: { id: string; mimeType: string; url: string }[];
};

export type PageActivity = { day: string; views: number; clicks: number; opens: number };
export type PageDestination = {
  key: string;
  title: string;
  type: 'link' | 'social' | 'bio' | 'boards' | 'collections' | 'pastLinks' | 'pastWork';
  week: number;
  month: number;
};
export type PageInsights = {
  days: PageActivity[];
  destinations: PageDestination[];
};
