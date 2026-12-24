'use client';

import { useEffect, useRef } from 'react';

// Wait for the menu to release focus so it cannot steal it back from a
// newly opened dialog. Some browsers skip autofocus if focus already moved.
export function useMenuAction() {
  const pending = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      pending.current = null;
    },
    [],
  );

  function run(event?: Event) {
    const action = pending.current;
    if (!action) return;
    pending.current = null;
    event?.preventDefault();
    action();
  }

  function select(action: () => void) {
    pending.current = action;
    window.setTimeout(() => {
      if (pending.current === action) run();
    }, 250);
  }

  return { select, onCloseAutoFocus: run };
}
