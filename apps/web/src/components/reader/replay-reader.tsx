'use client';

import { BookOpen } from 'lucide-react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Spinner } from '@/components/ui/spinner';
import { loadBoardPdf } from '@/lib/pdf';
import { PdfPage, type Size } from './pdf-page';
import type { ReplayReading } from './reading';

/** The page the host had open, with the marks on it at that moment. */
export function ReplayReader({ boardId, reading }: { boardId: string; reading: ReplayReading }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    let cancelled = false;
    setPdf(null);
    setGone(false);
    loadBoardPdf(boardId, reading.doc).then(
      (p) => !cancelled && setPdf(p),
      () => !cancelled && setGone(true),
    );
    return () => {
      cancelled = true;
    };
  }, [boardId, reading.doc]);

  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setView({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const [size, setSize] = useState<Size>({ w: 612, h: 792 });
  const scale = view.w ? Math.min((view.w - 32) / size.w, (view.h - 32) / size.h) : 1;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-10 shrink-0 items-center gap-2 border-b px-3 text-sm">
        <BookOpen className="size-4 text-muted-foreground" />
        <span className="truncate font-medium">{reading.name}</span>
        <span className="ml-auto shrink-0 text-muted-foreground text-xs tabular-nums">
          Page {reading.page}
        </span>
      </div>
      <div
        ref={box}
        className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-muted/60"
      >
        {gone ? (
          <p className="p-6 text-center text-muted-foreground text-sm">
            This PDF has since been removed from the board.
          </p>
        ) : !pdf || !view.w ? (
          <Spinner className="size-6" />
        ) : (
          <PdfPage
            key={`${reading.doc}:${reading.page}`}
            pdf={pdf}
            number={reading.page}
            scale={scale}
            size={size}
            visible
            marks={reading.marks}
            tool="select"
            color=""
            onSize={(_, s) => setSize(s)}
            className="reader-turn-next"
          />
        )}
      </div>
    </div>
  );
}
