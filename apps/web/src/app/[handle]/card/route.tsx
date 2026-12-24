import { characterCount } from '@mentroo/shared/constants';
import { ImageResponse } from 'next/og';
import { markSvg } from '@/components/logo';
import { themes } from '@/components/portfolio/cover';
import { loadProfile, type ProfileParams } from '../load';

export async function GET(_: Request, { params }: ProfileParams) {
  const p = await loadProfile((await params).handle);
  const palette = themes[p.theme];
  const singleLine = {
    display: 'flex',
    width: '100%',
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  } as const;
  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        background: `linear-gradient(135deg,${palette[8]},${palette[6]})`,
        color: 'white',
        padding: 80,
      }}
    >
      <div
        style={{ display: 'flex', alignItems: 'center', fontSize: 34, gap: 18, marginBottom: 48 }}
      >
        {markSvg(54)} Mentroo
      </div>
      <div
        style={{
          position: 'absolute',
          width: 600,
          height: 600,
          borderRadius: 600,
          border: `80px solid ${palette[2]}`,
          opacity: 0.12,
          right: -155,
          top: -210,
        }}
      />
      <div
        style={{
          ...singleLine,
          fontSize: characterCount(p.name) > 24 ? 54 : 86,
          fontWeight: 700,
          letterSpacing: -2,
        }}
      >
        {p.name}
      </div>
      <div style={{ ...singleLine, fontSize: 38, marginTop: 14 }}>{p.title}</div>
      <div style={{ display: 'flex', fontSize: 34, marginTop: 46, color: palette[2] }}>
        @{p.handle}
      </div>
    </div>,
    { width: 1200, height: 630, headers: { 'Cache-Control': 'no-store' } },
  );
}
