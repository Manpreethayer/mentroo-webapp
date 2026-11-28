'use client';

import type { Board } from '@mentroo/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import type { BoardCall } from '@/lib/call';
import { SessionRecorder } from '@/lib/recorder';

/**
 * Records audio on the owner's device while a session runs and they're in the call. Joining the
 * call mid-session (or a reload) starts a new segment; the replay places it at the right time.
 */
export function useSessionRecorder({
  enabled,
  session,
  call,
}: {
  enabled: boolean;
  session: Board['activeSession'];
  call: BoardCall | null;
}) {
  const ref = useRef<SessionRecorder | null>(null);
  const [recording, setRecording] = useState(false);

  useEffect(() => {
    if (!enabled || !session || !call) return;
    const sync = () => {
      const s = call.snapshot;
      const local = call.localAudioTrack();
      if (s.status === 'joined' && local) {
        const tracks = [local, ...call.remoteAudioTracks()];
        if (!ref.current) {
          ref.current = new SessionRecorder(
            session.id,
            new Date(session.startedAt).getTime(),
            (m) => toast.error(m),
          );
          ref.current.start(tracks);
          setRecording(true);
        } else ref.current.setTracks(tracks);
      } else if (s.status === 'idle' || s.status === 'failed') {
        const r = ref.current;
        ref.current = null;
        setRecording(false);
        void r?.stop();
      }
    };
    const unsubscribe = call.subscribe(sync);
    return () => {
      unsubscribe();
      const r = ref.current;
      ref.current = null;
      setRecording(false);
      void r?.stop();
    };
  }, [enabled, session, call]);

  const stop = useCallback(async () => {
    const r = ref.current;
    ref.current = null;
    setRecording(false);
    await r?.stop();
  }, []);

  return { recording, stop };
}
