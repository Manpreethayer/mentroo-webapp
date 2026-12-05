/**
 * Sites people can embed live on a board (Web embed). Excalidraw's own list, minus X, GitHub
 * Gist and Reddit: those embed by running the site's script inside the board page, which our
 * security policy rightly blocks. Each site here is a plain iframe, so the board only needs to
 * allow framing it (`EMBED_FRAME_SRC`, used by next.config.ts).
 *
 * Every participant's browser checks links against this list, so one person can't make
 * everyone else load a page from somewhere else.
 */
export const EMBED_SITES = [
  'youtube.com',
  'youtu.be',
  'vimeo.com',
  'player.vimeo.com',
  'figma.com',
  'stackblitz.com',
  'val.town',
  'giphy.com',
  '*.simplepdf.eu',
  'link.excalidraw.com',
];

/** Where those embeds actually load from (Excalidraw rewrites links to each site's player). */
export const EMBED_FRAME_SRC = [
  'https://www.youtube.com',
  'https://player.vimeo.com',
  'https://www.figma.com',
  'https://embed.figma.com',
  'https://stackblitz.com',
  'https://www.val.town',
  'https://*.val.run',
  'https://giphy.com',
  'https://*.simplepdf.eu',
  'https://link.excalidraw.com',
];
