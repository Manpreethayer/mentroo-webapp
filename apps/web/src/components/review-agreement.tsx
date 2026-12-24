'use client';

import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Agreement } from '@/components/agreement';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LEGAL } from '@/lib/legal';

function Review({ finish }: { finish: (accepted: boolean) => void }) {
  const [checked, setChecked] = useState(false);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) finish(false);
      }}
    >
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Review our updated terms</DialogTitle>
          <DialogDescription>
            Review these changes before continuing with your account or guest session.
          </DialogDescription>
        </DialogHeader>
        <Agreement checked={checked} onChange={setChecked} />
        <Button disabled={!checked} onClick={() => finish(true)}>
          Agree and continue
        </Button>
        <Button variant="outline" onClick={() => finish(false)}>
          Decline
        </Button>
        <p className="text-sm text-muted-foreground">
          You can{' '}
          <a className="underline" href={`mailto:${LEGAL.privacy}?subject=Account%20deletion`}>
            request deletion
          </a>{' '}
          without agreeing.
        </p>
      </DialogContent>
    </Dialog>
  );
}

// Load only for an existing session on a previous version. Share one prompt
// across simultaneous dashboard requests, never across different accounts.
const pending = new Map<string, Promise<boolean>>();
export function reviewAgreement(userId: string, accept: () => Promise<unknown>) {
  const current = pending.get(userId);
  if (current) return current;
  const prompt = new Promise<boolean>((resolve) => {
    const node = document.createElement('div');
    document.body.append(node);
    const root = createRoot(node);
    root.render(
      <Review
        finish={(approved) => {
          root.unmount();
          node.remove();
          resolve(approved);
        }}
      />,
    );
  })
    .then(async (approved) => {
      if (approved) await accept();
      return approved;
    })
    .finally(() => pending.delete(userId));
  pending.set(userId, prompt);
  return prompt;
}
