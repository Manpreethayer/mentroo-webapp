/**
 * The local board's and reader's code, loaded from one place. The pages and the offline
 * warm-up must import from the same spot: the build splits code per import site, so a different
 * spot would fetch (and keep) different files.
 */
export const loadLocalBoard = () => import('./local-board');
export const loadLocalBook = () => import('./local-book');
