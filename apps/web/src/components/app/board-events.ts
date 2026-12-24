'use client';

import type { Board } from '@mentroo/shared';
import { useEffect } from 'react';

const CHANGED = 'mentroo:boards-changed';

type BoardChange = Pick<Board, 'id'> & Partial<Pick<Board, 'title' | 'collection'>>;

/** Lists reload, while an open canvas can update its title and home link in place. */
export function boardsChanged(change?: BoardChange) {
  window.dispatchEvent(new CustomEvent(CHANGED, { detail: change }));
}

export function useBoardsChanged(onChange: (change?: BoardChange) => void) {
  useEffect(() => {
    const listener = (event: Event) => onChange((event as CustomEvent<BoardChange>).detail);
    window.addEventListener(CHANGED, listener);
    return () => window.removeEventListener(CHANGED, listener);
  }, [onChange]);
}
