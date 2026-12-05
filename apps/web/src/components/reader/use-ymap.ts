'use client';

import { useMemo, useSyncExternalStore } from 'react';
import type * as Y from 'yjs';

/**
 * A Y.Map's entries as React state: re-renders when anyone (here or elsewhere) changes it.
 * The snapshot is a version number; the entries are read once per change.
 */
export function useYMap<T>(doc: Y.Doc | null, name: string): [string, T][] {
  const map = useMemo(() => doc?.getMap<T>(name) ?? null, [doc, name]);
  const store = useMemo(() => {
    let version = 0;
    return {
      subscribe: (cb: () => void) => {
        if (!map) return () => {};
        const on = () => {
          version++;
          cb();
        };
        map.observe(on);
        return () => map.unobserve(on);
      },
      get: () => version,
    };
  }, [map]);
  const version = useSyncExternalStore(store.subscribe, store.get, store.get);
  // biome-ignore lint/correctness/useExhaustiveDependencies: version marks a change in the map
  return useMemo(() => (map ? [...map.entries()] : []), [map, version]);
}
