'use client';

import * as Sentry from '@sentry/nextjs';
import Link from 'next/link';
import { useEffect } from 'react';
import { MessagePage } from '@/components/message-page';
import { Button } from '@/components/ui/button';

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
    Sentry.captureException(error);
  }, [error]);
  return (
    <MessagePage
      title="Something went wrong"
      message="Boards save as you draw, so your work is safe. Try again, or reload the page."
    >
      <Button onClick={retry}>Try again</Button>
      <Button variant="outline" asChild>
        <Link href="/">Home</Link>
      </Button>
    </MessagePage>
  );
}
