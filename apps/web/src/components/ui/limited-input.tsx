'use client';

import { characterCount, truncateText } from '@mentroo/shared/constants';
import { type ComponentProps, useId, useRef, useState } from 'react';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { Input } from './input';
import { Textarea } from './textarea';

type Control = HTMLInputElement | HTMLTextAreaElement;
type Options = {
  limit: number;
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  normalize?: (value: string) => string;
  'aria-describedby'?: string;
  wrapperClassName?: string;
  // Addresses use the protocol length limit. Never turn a pasted address
  // into a different, apparently valid destination by cutting off its end.
  address?: boolean;
  counterAbove?: boolean;
};

// Native maxLength counts UTF-16 units and silently clips clipboard input.
// Keep an IME's pre-edit text local until it commits.
function useLimit<T extends Control>({
  limit,
  counterAbove,
  address,
  value,
  defaultValue,
  onValueChange,
  normalize,
  'aria-describedby': description,
}: Options) {
  const id = useId();
  const composing = useRef(false);
  const [pending, setPending] = useState<string>();
  const [local, setLocal] = useState(String(defaultValue ?? ''));
  const text = String(value ?? local);
  const current = address ? text.length : characterCount(text);
  const left = limit - current;
  const show = left <= limit * 0.2;
  const message = left < 0 ? `${-left} over` : `${left} left`;

  function commit(el: T, nativeEvent: Event) {
    const next = normalize ? normalize(el.value) : el.value;
    if (next !== el.value) el.value = next;
    // Existing records and selections imported from a PDF may already exceed
    // the limit. Allow shortening them without silently dropping the rest.
    const ceiling = address ? limit : Math.max(limit, current);
    if ((address ? next.length : characterCount(next, ceiling)) > ceiling) {
      if (left < 0 && !address) {
        el.value = text;
        toast.message(`Shorten this text to ${limit} characters before adding more.`, {
          id: 'field-limit',
          duration: 2500,
        });
        return;
      }
      if (address) {
        el.value = text;
        toast.message(`Address too long. Use up to ${limit} characters.`, {
          id: 'field-limit',
          duration: 2500,
        });
        return;
      }
      // Keep text after the selection when inserting into the middle of a field.
      const suffix = next.slice(el.selectionStart ?? next.length);
      const tail = text.endsWith(suffix) ? suffix : '';
      const head = truncateText(
        next.slice(0, next.length - tail.length),
        Math.max(0, limit - characterCount(tail)),
      );
      el.value = head + tail;
      el.setSelectionRange(head.length, head.length);
      if (
        next.length > text.length + 1 ||
        (nativeEvent as InputEvent).inputType === 'insertFromPaste'
      )
        toast.message(`Only the text that fits was added. Limit of ${limit} characters.`, {
          id: 'field-limit',
          duration: 2500,
        });
    }
    if (value === undefined) setLocal(el.value);
    onValueChange?.(el.value);
  }
  return {
    show,
    counter: (
      <span
        id={id}
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute whitespace-nowrap text-[11px] font-medium tabular-nums',
          counterAbove ? 'bottom-full right-0 mb-2 leading-5' : 'right-2 top-1/2 -translate-y-1/2',
          left <= 0 ? 'text-device' : 'text-muted-foreground',
          !show && 'sr-only',
        )}
      >
        {show ? message : `Up to ${limit} characters`}
      </span>
    ),
    props: {
      'aria-describedby': [description, id].filter(Boolean).join(' '),
      onCompositionStart: () => {
        composing.current = true;
      },
      onCompositionEnd: (e: React.CompositionEvent<T>) => {
        composing.current = false;
        setPending(undefined);
        commit(e.currentTarget, e.nativeEvent);
      },
      ...(value !== undefined && { value: pending ?? text }),
      onChange: (event: React.ChangeEvent<T>) => {
        if (composing.current) setPending(event.currentTarget.value);
        else commit(event.currentTarget, event.nativeEvent);
      },
    },
  };
}

type LimitedProps<Tag extends 'input' | 'textarea'> = (Tag extends 'input'
  ? Options
  : Omit<Options, 'address' | 'normalize'>) &
  Omit<ComponentProps<Tag>, keyof Options | 'maxLength' | 'onChange'>;
export function LimitedInput({
  limit,
  counterAbove,
  wrapperClassName,
  address,
  className,
  onValueChange,
  normalize,
  ...rest
}: LimitedProps<'input'>) {
  const field = useLimit<HTMLInputElement>({
    ...rest,
    limit,
    counterAbove,
    onValueChange,
    normalize,
    address: address || rest.type === 'email' || rest.inputMode === 'url',
  });
  return (
    <span className={cn('relative block min-w-0', wrapperClassName)}>
      <Input
        {...rest}
        {...field.props}
        className={cn(className, field.show && !counterAbove && 'pr-16')}
      />
      {field.counter}
    </span>
  );
}

export function LimitedTextarea({
  limit,
  counterAbove,
  wrapperClassName,
  className,
  onValueChange,
  ...rest
}: LimitedProps<'textarea'>) {
  const field = useLimit<HTMLTextAreaElement>({ ...rest, limit, counterAbove, onValueChange });
  return (
    <span className={cn('relative block min-w-0', wrapperClassName)}>
      <Textarea
        {...rest}
        {...field.props}
        className={cn(className, field.show && !counterAbove && 'pb-7')}
      />
      {counterAbove ? (
        field.counter
      ) : (
        <span className="absolute bottom-3.5 right-2">{field.counter}</span>
      )}
    </span>
  );
}
