'use client';

import { FEATURES } from '@mentroo/shared/constants';
import { Settings2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { BoardCall, CallState } from '@/lib/call';

/**
 * Choose the microphone and camera during a call. Lists what the browser offers (names show once
 * the call has permission), follows devices being plugged in or out, and switches without
 * leaving the call. On phones the cameras are usually "front" and "back".
 */
export function DeviceMenu({ call, state }: { call: BoardCall; state: CallState }) {
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    void navigator.mediaDevices
      ?.enumerateDevices()
      .then(setDevices)
      .catch(() => setDevices([]));
  }, []);
  useEffect(() => {
    load();
    navigator.mediaDevices?.addEventListener('devicechange', load);
    return () => navigator.mediaDevices?.removeEventListener('devicechange', load);
  }, [load]);

  // Chrome also lists a "communications" pseudo-device on Windows; it duplicates a real one.
  const list = (kind: MediaDeviceKind) =>
    devices.filter((d) => d.kind === kind && d.deviceId && d.deviceId !== 'communications');
  const mics = list('audioinput');
  const cams = list('videoinput');

  const pick = async (kind: 'audio' | 'video', id: string) => {
    setBusy(true);
    const ok = await call.chooseDevice(kind, id);
    setBusy(false);
    if (!ok)
      toast.error(
        kind === 'audio'
          ? 'That microphone couldn’t be opened. Your previous one is still on.'
          : 'That camera couldn’t be opened. Check no other app is using it.',
      );
    load();
  };

  const name = (d: MediaDeviceInfo, i: number, what: string) => d.label || `${what} ${i + 1}`;

  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-9"
          aria-label={FEATURES.videoCalls ? 'Microphone and camera' : 'Microphone'}
          title={FEATURES.videoCalls ? 'Microphone and camera' : 'Microphone'}
        >
          <Settings2 />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel>Microphone</DropdownMenuLabel>
        {mics.length ? (
          <DropdownMenuRadioGroup
            value={state.micId ?? ''}
            onValueChange={(id) => void pick('audio', id)}
          >
            {mics.map((d, i) => (
              <DropdownMenuRadioItem key={d.deviceId} value={d.deviceId} disabled={busy}>
                <span className="truncate">{name(d, i, 'Microphone')}</span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        ) : (
          <p className="px-2 py-1.5 text-muted-foreground text-xs">No microphone found</p>
        )}
        {FEATURES.videoCalls && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>Camera</DropdownMenuLabel>
            {!state.camId ? (
              <p className="px-2 py-1.5 text-muted-foreground text-xs">
                {cams.length
                  ? 'You joined without a camera. Leave and join again to use one.'
                  : 'No camera found'}
              </p>
            ) : (
              <DropdownMenuRadioGroup
                value={state.camId}
                onValueChange={(id) => void pick('video', id)}
              >
                {cams.map((d, i) => (
                  <DropdownMenuRadioItem key={d.deviceId} value={d.deviceId} disabled={busy}>
                    <span className="truncate">{name(d, i, 'Camera')}</span>
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            )}
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
