/** A temporary prompt, separate from the user's strokes. */
export function SketchHint() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 flex items-center justify-center"
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 900 330"
        className="absolute inset-0 size-full"
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path
          d="M30 247C115 267 191 188 135 179C89 171 71 292 224 137"
          stroke="#9273ed"
          strokeDasharray="7 10"
        />
        <g transform="rotate(-10 206 115)">
          <path d="M108 88L284 64L220 173L187 123Z" fill="#e3d9ff" stroke="#33245b" />
          <path d="M188 124L284 64L164 113L155 165L188 139Z" fill="#a88bfa" stroke="#33245b" />
          <path d="M155 165L188 124L197 139Z" fill="#8764ed" stroke="#33245b" />
        </g>
        <g transform="rotate(-23 713 172)" stroke="#432d1a">
          <circle cx="713" cy="168" r="67" fill="#ffd364" />
          <path
            d="M680 121Q720 107 761 140M665 150Q698 142 729 160M680 205Q710 200 751 208"
            stroke="#f3a21a"
            strokeWidth="9"
          />
          <path
            d="M646 152C545 159 583 191 716 188S880 154 780 152L781 162C836 162 802 172 716 173S590 164 646 162Z"
            fill="#ffafca"
          />
        </g>
        <path
          d="M620 65q0 17 17 17q-17 0-17 17q0-17-17-17q17 0 17-17ZM813 220q0 14 14 14q-14 0-14 14q0-14-14-14q14 0 14-14ZM297 211q0 13 14 13q-14 0-14 14q0-14-14-14q14 0 14-13Z"
          stroke="#9981ed"
        />
        <path
          d="M460 187Q490 195 478 225Q472 236 455 238M471 246L453 238L466 224"
          stroke="currentColor"
          className="draw"
          pathLength="1"
        />
        {[
          [248, 162, 'Priya', '#b8f253'],
          [766, 57, 'Sam', '#c5afff'],
        ].map(([x, y, name, color]) => (
          <g
            key={name}
            transform={`translate(${x} ${y})`}
            fill={String(color)}
            stroke="#191a22"
            strokeWidth="1.5"
            className="hidden sm:block"
          >
            <path d="M0 0L5 24L11 15L22 14Z" />
            <rect x="16" y="19" width="56" height="27" rx="9" stroke="none" />
            <text
              x="44"
              y="37"
              textAnchor="middle"
              fontSize="14"
              stroke="none"
              fill="#191a22"
              fontWeight="500"
            >
              {name}
            </text>
          </g>
        ))}
      </svg>
      <span className="-rotate-3 font-hand text-[clamp(1.1rem,3.9vw,2.5rem)] sm:-translate-y-3">
        Draw here!
      </span>
    </div>
  );
}
