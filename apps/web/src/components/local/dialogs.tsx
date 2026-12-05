'use client';

import { Cloud, Mic, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  message,
  action,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: string;
  action: string;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{message}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm}>
            {action}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function NameDialog({
  open,
  onOpenChange,
  title,
  value,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  value: string;
  onSave: (name: string) => Promise<void> | void;
}) {
  const [name, setName] = useState(value);
  useEffect(() => {
    if (open) setName(value);
  }, [open, value]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form
          className="grid gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const v = name.trim();
            if (!v) return;
            await onSave(v);
            onOpenChange(false);
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
          </DialogHeader>
          <Input
            aria-label="Name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Sharing, calls and use on other devices need an account. What's on this device stays here
 * until you choose otherwise.
 */
export function SignInToShare({
  open,
  onOpenChange,
  what,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  what: 'board' | 'book';
}) {
  const next = typeof location === 'undefined' ? '/local' : location.pathname + location.search;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share with an account</DialogTitle>
          <DialogDescription>
            This {what} is private, on this device. A free account lets you:
          </DialogDescription>
        </DialogHeader>
        <ul className="grid gap-2.5 text-sm">
          <li className="flex gap-2.5">
            <Users className="mt-0.5 size-4 shrink-0 text-brand" />
            {what === 'board'
              ? 'Invite people to draw with you, live'
              : 'Read it with others, page by page'}
          </li>
          <li className="flex gap-2.5">
            <Mic className="mt-0.5 size-4 shrink-0 text-brand" />
            Talk on a call and record it to watch later
          </li>
          <li className="flex gap-2.5">
            <Cloud className="mt-0.5 size-4 shrink-0 text-brand" />
            Use it from any browser or device
          </li>
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Not now
          </Button>
          <Button asChild>
            <a href={`/login?next=${encodeURIComponent(next)}`}>Sign in</a>
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
