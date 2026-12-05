import { ImageResponse } from 'next/og';
import { markSvg } from '@/components/logo';

/** The picture shown when a Mentroo link is shared (WhatsApp, Slack, iMessage, X…). */
export const alt = 'Mentroo: the whiteboard with the call built in';
export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

const INK = '#15181e';
const PAPER = '#fcfbf8';

export default function OpenGraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        padding: '0 96px',
        background: PAPER,
        color: INK,
        position: 'relative',
      }}
    >
      {/* The leap, drawn large across the background. */}
      <svg
        width="760"
        height="420"
        viewBox="0 0 760 420"
        aria-hidden="true"
        style={{ position: 'absolute', right: -40, bottom: -130 }}
      >
        <path
          d="M40 380Q150 150 260 380"
          fill="none"
          stroke="#e2f8b9"
          strokeWidth="18"
          strokeLinecap="round"
        />
        <path
          d="M260 380Q470 -40 660 330"
          fill="none"
          stroke="#e2f8b9"
          strokeWidth="18"
          strokeLinecap="round"
        />
        <circle cx="40" cy="380" r="22" fill="#e2f8b9" />
        <circle cx="260" cy="380" r="22" fill="#e2f8b9" />
        <circle cx="660" cy="352" r="38" fill="#baf54e" />
      </svg>
      <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
        {markSvg(112)}
        <div style={{ fontSize: 92, fontWeight: 700, letterSpacing: -2 }}>Mentroo</div>
      </div>
      <div style={{ marginTop: 36, fontSize: 46, lineHeight: 1.2 }}>
        The whiteboard with the call built in.
      </div>
      <div style={{ marginTop: 20, fontSize: 30, color: '#5d636c' }}>
        Draw, talk, and record it to watch later. Free to try, no sign-up.
      </div>
    </div>,
    size,
  );
}
