'use client';

import { FileText } from 'lucide-react';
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
