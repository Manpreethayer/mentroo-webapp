'use client';

import { PenLine } from 'lucide-react';
import { type ReactNode, useContext, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { startDeviceBoard } from '@/lib/local/start';
import { cn } from '@/lib/utils';
import { SketchContext } from './sketch-provider';

/**
 * Start a board with no account and no server: it's kept on this device, private and offline.
 * Signing in later shares it.
 */
export function StartButton({
  className,
  size = 'lg',
  children = 'Start a board, free',
}: {
  className?: string;
  size?: 'lg' | 'default' | 'sm';
  children?: ReactNode;
}) {
  const sketch = useContext(SketchContext);
  const [localStarting, setLocalStarting] = useState(false);
  const starting = sketch?.starting ?? localStarting;
  const setStarting = sketch?.setStarting ?? setLocalStarting;
  async function start() {
    setStarting(true);
    try {
      await startDeviceBoard(sketch?.strokes);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Could not start a board.');
      setStarting(false);
    }
  }
  return (
    <Button
      size={size}
      className={cn(size === 'lg' && 'h-11 px-5 text-base', className)}
      onClick={start}
      disabled={starting}
    >
      {starting ? <Spinner /> : <PenLine />}
      {sketch?.strokes.length ? 'Keep drawing' : children}
    </Button>
  );
}
