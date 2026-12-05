/*
 * The dock's drawing tools as objects: a fine pen, a broad marker and an eraser, drawn upright.
 * Barrels use the theme's card and border colours; the nibs take the ink colour they'll draw
 * with. Each is 24×60 and meant to peek out of the dock, rising when chosen.
 */

export function PenArt({ ink }: { ink: string }) {
  return (
    <svg viewBox="0 0 24 60" className="h-full w-full" aria-hidden="true">
      {/* nib */}
      <path d="M12 2 L9 13 H15 Z" fill={ink} />
      {/* cone */}
      <path d="M9 13 L6.5 22 H17.5 L15 13 Z" fill="var(--muted)" stroke="var(--border)" />
      {/* barrel */}
      <rect
        x="6.5"
        y="22"
        width="11"
        height="40"
        rx="2.5"
        fill="var(--card)"
        stroke="var(--border)"
      />
      {/* band in the ink colour */}
      <rect x="6.5" y="27" width="11" height="3" fill={ink} />
    </svg>
  );
}

export function MarkerArt({ ink }: { ink: string }) {
  return (
    <svg viewBox="0 0 24 60" className="h-full w-full" aria-hidden="true">
      {/* chisel tip */}
      <path d="M8 4 L16 1 V12 H8 Z" fill={ink} opacity="0.85" />
      {/* collar */}
      <rect
        x="5.5"
        y="12"
        width="13"
        height="6"
        rx="1"
        fill="var(--muted)"
        stroke="var(--border)"
      />
      {/* barrel */}
      <rect
        x="4"
        y="18"
        width="16"
        height="44"
        rx="3.5"
        fill="var(--card)"
        stroke="var(--border)"
      />
      {/* label in the ink colour */}
      <rect x="4" y="24" width="16" height="9" fill={ink} opacity="0.85" />
    </svg>
  );
}

export function EraserArt() {
  return (
    <svg viewBox="0 0 24 60" className="h-full w-full" aria-hidden="true">
      {/* the rubber block, worn round at the top from use */}
      <path d="M4 26 V11 Q4 4 11 3.5 Q20 3 20 10 V26 Z" fill="oklch(0.8 0.09 12)" />
      {/* its shaded side, so it reads as a block */}
      <path d="M16 26 V4.6 Q20 5.6 20 10 V26 Z" fill="oklch(0.7 0.11 12)" />
      {/* the paper sleeve, with a coloured band */}
      <rect
        x="3.5"
        y="20"
        width="17"
        height="42"
        rx="2"
        fill="var(--card)"
        stroke="var(--border)"
      />
      <rect x="3.5" y="25" width="17" height="5" fill="var(--brand)" opacity="0.85" />
      <rect x="3.5" y="32" width="17" height="1.5" fill="var(--brand)" opacity="0.45" />
    </svg>
  );
}
