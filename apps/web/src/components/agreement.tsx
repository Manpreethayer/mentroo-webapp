'use client';

import { useId } from 'react';
import { LEGAL } from '@/lib/legal';

export function Agreement({
  checked,
  onChange,
  disabled,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex min-h-11 items-start gap-3 py-2 text-left text-sm leading-5">
      <input
        id={id}
        aria-describedby={`${id}-guidance`}
        type="checkbox"
        required
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.currentTarget.checked)}
        className="mt-0.5 size-4 shrink-0 cursor-pointer accent-brand focus-visible:outline-ring"
      />
      <div className="text-muted-foreground [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-2">
        <label htmlFor={id} className="cursor-pointer">
          I agree to the{' '}
          <a href="/terms" target="_blank" rel="noopener noreferrer">
            Terms
          </a>{' '}
          and have read the{' '}
          <a href="/privacy" target="_blank" rel="noopener noreferrer">
            Privacy Notice
          </a>
          .
        </label>
        <span id={`${id}-guidance`} className="mt-1 block text-xs">
          An adult must manage sign-in and guest access.{' '}
          <a href="/privacy#younger-learners" target="_blank" rel="noopener noreferrer">
            For families
          </a>
        </span>
        {LEGAL.draft && (
          <span className="mt-1 block text-xs">QA only · Reviewing draft policies</span>
        )}
      </div>
    </div>
  );
}
