'use client';

import { createContext, type ReactNode, useState } from 'react';
import type { SketchStroke } from '@/lib/local/start';

/** All start buttons on the same page should keep the drawing. */
export const SketchContext = createContext<{
  starting: boolean;
  setStarting: (value: boolean) => void;
  strokes: SketchStroke[];
  setStrokes: (next: SketchStroke[]) => void;
} | null>(null);

export function SketchProvider({ children }: { children: ReactNode }) {
  const [starting, setStarting] = useState(false);
  const [strokes, setStrokes] = useState<SketchStroke[]>([]);
  return (
    <SketchContext.Provider value={{ strokes, setStrokes, starting, setStarting }}>
      {children}
    </SketchContext.Provider>
  );
}
