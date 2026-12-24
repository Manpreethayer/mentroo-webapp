'use client';

import { DefaultSidebar } from '@excalidraw/excalidraw';
import { Shapes } from 'lucide-react';

/**
 * Excalidraw's own button for its shape library, renamed: in Mentroo, "Library" is where your
 * PDFs are. Rendered inside <Excalidraw>, it takes the place of the default "Library" button.
 */
export function ShapesTrigger() {
  return (
    <DefaultSidebar.Trigger
      title="Shapes"
      tab="library"
      icon={<Shapes className="size-4" strokeWidth={1.75} />}
    >
      Shapes
    </DefaultSidebar.Trigger>
  );
}
