'use client';

import { FEATURES } from '@mentroo/shared/constants';
import { FileText, LayoutGrid } from 'lucide-react';
import Link from 'next/link';
import { useOpenPdf } from '@/components/local/open-pdf';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { StartButton } from './start-button';
import { useSignedIn } from './use-signed-in';

/**
 * The two ways in, with no account: start a board, or open a PDF in the reader (kept on this
 * device). With an account, Open a PDF goes to the library, where PDFs are kept in it.
 */
export function HeroActions() {
  if (!FEATURES.books)
    return (
      <div className="relative mt-7 flex flex-wrap items-center justify-center gap-3 max-sm:gap-2">
        <StartButton className="h-12 min-w-50 cursor-pointer max-sm:min-w-42 max-[355px]:min-w-39 max-[355px]:px-2 max-sm:px-3 max-sm:text-sm rounded-xl px-5 shadow-[inset_0_2px_1px_#ffffff25,0_3px_0_#0003,0_6px_12px_#0002] motion-safe:hover:-translate-y-0.5" />
        <Button
          size="lg"
          variant="outline"
          className="h-12 rounded-xl px-4 max-sm:px-3 max-[355px]:px-2 max-sm:text-sm text-base shadow-[0_2px_0_var(--border)] motion-safe:hover:-translate-y-0.5"
          asChild
        >
          <Link href="/dashboard" prefetch={false}>
            <LayoutGrid className="max-[355px]:hidden" /> My boards
          </Link>
        </Button>
      </div>
    );
  return <BookActions />;
}

function BookActions() {
  const signedIn = useSignedIn();
  const pdf = useOpenPdf();
  const label = (
    <>
      {pdf.busy ? <Spinner /> : <FileText />}
      Open a PDF
    </>
  );
  return (
    <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
      <StartButton />
      {signedIn ? (
        <Button size="lg" variant="outline" className="h-11 px-5 text-base" asChild>
          <Link href="/dashboard/books">{label}</Link>
        </Button>
      ) : (
        <Button
          size="lg"
          variant="outline"
          className="h-11 px-5 text-base"
          onClick={pdf.pick}
          disabled={pdf.busy}
        >
          {label}
        </Button>
      )}
      {pdf.input}
    </div>
  );
}
