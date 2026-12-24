import { useId } from 'react';

/** A bevel and a reflection, shared by the tools. No bitmap assets or animation loop. */
function Barrel({ x, y, color }: { x: number; y: number; color: string }) {
  const id = useId();
  const width = 24 - 2 * x;
  return (
    <>
      <defs>
        <linearGradient id={id}>
          <stop stopColor="#15181e" stopOpacity=".18" />
          <stop offset=".24" stopColor="white" stopOpacity=".36" />
          <stop offset=".48" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopColor="#15181e" stopOpacity=".27" />
        </linearGradient>
      </defs>
      <rect
        x={x}
        y={y}
        width={width}
        height={64 - y}
        rx="3"
        fill={color}
        stroke="#15181e"
        strokeOpacity=".16"
      />
      <rect x={x} y={y} width={width} height={64 - y} rx="3" fill={`url(#${id})`} />
    </>
  );
}

export function PenArt({ ink }: { ink: string }) {
  return (
    <svg viewBox="0 0 24 60" className="h-full w-full" aria-hidden="true">
      <path d="M5 21 11 3Q12 0 13 3L19 21Z" fill="#ffdeb2" stroke="#87542d" strokeOpacity=".35" />
      <path d="M12 3 19 21H15Z" fill="#cd874a" opacity=".55" />
      <path d="M9.5 8 11 3Q12 0 13 3L14.5 8Z" fill={ink} />
      <Barrel x={5} y={18} color="#ffb520" />
      <path d="M9 21V61" stroke="#ffe18b" strokeWidth="1.5" />
      <path d="M15.5 21V61" stroke="#c4710b" strokeWidth="1.5" opacity=".55" />
      <rect x="5" y="34" width="14" height="6" fill={ink} />
    </svg>
  );
}

export function MarkerArt({ ink }: { ink: string }) {
  return (
    <svg viewBox="0 0 24 60" className="h-full w-full" aria-hidden="true">
      <path d="M7 6 17 2V16H7Z" fill={ink} />
      <path d="M9 6V13" stroke="white" strokeOpacity=".4" strokeWidth="1.5" />
      <Barrel x={5} y={13} color="#575965" />
      <Barrel x={2.5} y={19} color="#f9f8f5" />
      <rect x="2.5" y="24" width="19" height="11" fill={ink} />
      <path d="M6 24V35" stroke="white" strokeOpacity=".28" strokeWidth="3" />
      <path
        d="M8 42h8m-8 4h8"
        stroke="#15181e"
        strokeOpacity=".34"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function EraserArt() {
  return (
    <svg viewBox="0 0 24 60" className="h-full w-full" aria-hidden="true">
      <path d="M3 26V12Q3 4 10 4H16Q21 4 21 10V26Z" fill="#ff97a5" />
      <path d="M16 26V4Q21 4 21 10V26Z" fill="#d9637d" />
      <path
        d="M6 14V11Q6 7 11 7"
        fill="none"
        stroke="#ffced4"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <Barrel x={2} y={21} color="#f5f2ec" />
      <path d="M2 29H22" stroke="#8665db" strokeWidth="6" />
      <path d="M2 35H22" stroke="#8665db" strokeWidth="2" />
    </svg>
  );
}
