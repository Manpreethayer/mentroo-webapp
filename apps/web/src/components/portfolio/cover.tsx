import type { PageDraft } from '@mentroo/shared';
import { useId } from 'react';

// Group the star field into three paths so it only needs three SVG nodes.
const stars = [1, 2, 3].map((size) => ({
  size,
  path: Array.from({ length: 32 }, (_, i) => {
    const n = i * 3 + size;
    return `M${(n * 157) % 900} ${(n * 41) ** 2 % 143}h.01`;
  }).join(''),
}));
const trees = Array.from(
  { length: 28 },
  (_, i) =>
    `translate(${i * 8} ${186 + i * 1.6}) scale(${(1 - i / 33) * (0.42 + ((i * 23) % 17) / 16)}) translate(0 -55)`,
);
export const themes = {
  canvas: [
    '#a4d7d0',
    '#fff2c6',
    '#fff8ca',
    '#9abbbb',
    '#77a19b',
    '#517d72',
    '#305e54',
    '#184537',
    '#102f2c',
    '#cde18a',
  ],
  midnight: [
    '#16183d',
    '#ad86ce',
    '#e8ddff',
    '#766bae',
    '#564f8c',
    '#48457b',
    '#333061',
    '#232244',
    '#151333',
    '#b59bdc',
  ],
  aurora: [
    '#acaff8',
    '#ffe2cd',
    '#fff0cc',
    '#ebaba8',
    '#e67e91',
    '#bb638a',
    '#8f5083',
    '#58376c',
    '#402951',
    '#ffc1a8',
  ],
  blueprint: [
    '#4179d3',
    '#d4ebff',
    '#f1fbff',
    '#7db1ee',
    '#4e8dda',
    '#3a70c5',
    '#2459ad',
    '#163c86',
    '#112d66',
    '#a7ddff',
  ],
} as const;

type Palette = (typeof themes)[keyof typeof themes];
export type Design = NonNullable<PageDraft['cover']>;
export const designs = ['valley', 'coast', 'orbit', 'arches'] as const satisfies readonly Design[];

function Birds({ ink }: { ink: string }) {
  return (
    <path
      data-sky="birds"
      fill="none"
      stroke={ink}
      strokeWidth="2.5"
      strokeLinecap="round"
      d="M338 89q10 -2 15 6q4 -10 15 -12M381 71q7 0 10 5q3 -7 10 -8M392 105q7 -1 11 4q2 -7 11 -8"
    />
  );
}

function Stars({ color }: { color: string }) {
  return (
    <g data-sky="stars" stroke={color} strokeLinecap="round">
      {stars.map(({ size, path }) => (
        <path key={size} d={path} strokeWidth={size} />
      ))}
    </g>
  );
}

// Keep the focal points inside the central crop on phones and wide screens.
export function Cover({
  theme,
  design = 'valley',
}: {
  theme: PageDraft['theme'];
  design?: Design;
}) {
  const uid = useId().replaceAll(':', '');
  const palette = themes[theme];
  const [sky, light, sun, , , , , near, ink] = palette;
  const night = theme === 'midnight';
  const orbit = design === 'orbit';
  const x = design === 'coast' ? 560 : 620;
  return (
    <svg
      viewBox="0 0 900 292"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      width="100%"
      height="100%"
    >
      <defs>
        <linearGradient id={`${uid}sky`} x2={orbit ? '.65' : '0'} y2="1">
          <stop stopColor={orbit ? ink : sky} />
          <stop offset=".88" stopColor={orbit ? near : light} />
        </linearGradient>
        <radialGradient id={`${uid}halo`}>
          <stop stopColor={sun} stopOpacity=".72" />
          <stop offset="1" stopColor={sun} stopOpacity="0" />
        </radialGradient>
      </defs>
      <path d="M0 -80H900V292H0Z" fill={`url(#${uid}sky)`} />
      {(orbit || night) && <Stars color={sun} />}
      {!orbit && design !== 'arches' && !night && (
        <g>
          <path
            fill={sun}
            opacity=".42"
            d="M94 108q17-8 31-7 15-21 42-11 24-24 53 1 20-1 29 8l68 9ZM670 125q24-5 49-5 13-14 35-12 29-32 65-5 14-4 24 7l49 15Z"
          />
          <Birds ink={ink} />
        </g>
      )}
      {!orbit && (
        <g data-sky="sun">
          <circle cx={x} cy="111" r="185" fill={`url(#${uid}halo)`} />
          <circle cx={x} cy="111" r="58" fill="none" stroke={sun} opacity=".48" />
          <circle cx={x} cy="111" r="72" fill="none" stroke={sun} opacity=".24" />
          <circle cx={x} cy="111" r="47" fill={sun} />
        </g>
      )}
      {design === 'valley' && <Valley palette={palette} uid={uid} />}
      {design === 'coast' && <Coast palette={palette} uid={uid} />}
      {design === 'orbit' && <Orbit palette={palette} uid={uid} />}
      {design === 'arches' && <Arches palette={palette} uid={uid} />}
      {theme === 'blueprint' && (
        <>
          <defs>
            <pattern id={`${uid}grid`} width="25" height="25" patternUnits="userSpaceOnUse">
              <path d="M0 0H25V25" fill="none" stroke="white" opacity=".32" />
            </pattern>
          </defs>
          <path d="M0 -80H900V292H0Z" fill={`url(#${uid}grid)`} />
        </>
      )}
    </svg>
  );
}
type Scene = { palette: Palette; uid: string };

function Valley({ palette, uid }: Scene) {
  const [, light, , far, peak, ridge, hill, near, ink, water] = palette;
  return (
    <>
      <defs>
        <path
          id={`${uid}tree`}
          d="M0 0 -6 20 -3 19 -10 31 -6 30 -14 44 -9 42 -17 58 -2 56 -2 64 2 64 2 56 17 58 9 42 14 44 6 30 10 31 3 19 6 20Z"
        />
      </defs>
      <path
        fill={far}
        d="M0 168 146 74 211 129 264 101 358 172 485 94 529 132 553 116 623 161 752 97 900 140V292H0Z"
      />
      <path
        fill={peak}
        d="m0 117 79 9 107 -62 104 89 25 -7 69 57 96 -43 59 -24 97 49 70 -64 59 -51 135 90v132H0Z"
      />
      <path
        fill={light}
        opacity=".68"
        d="m111 107 75 -43 48 41 -34 -19 3 13 -15 -13 -17 20 7 -25 -40 28 6 -13ZM681 143 765 70l58 39 -52 -21 10 19 -23 -19 -34 36 7 -18Z"
      />
      <path fill={ridge} d="M0 86Q99 112 192 161T376 208Q468 200 602 179T900 89V292H0Z" />
      <path fill={water} d="M0 207H900V292H0Z" />
      <path
        fill={light}
        opacity=".8"
        d="M591 211h88l-80 4 63 3 -118 4 94 -6 -25 -2ZM322 243h218l-102 4Z"
      />
      <path
        fill={hill}
        d="M0 120Q141 123 238 186Q262 207 421 224Q215 223 110 257L0 289ZM900 116Q843 123 776 177T577 231L900 247Z"
      />
      {([0, 1] as const).map((side) => (
        <g key={side} transform={side ? 'translate(900 0) scale(-1 1)' : undefined}>
          <path fill={near} d="M0 178Q118 182 224 233T451 292H0Z" />
          <g fill={near}>
            {trees.map((transform) => (
              <use key={transform} href={`#${uid}tree`} transform={transform} />
            ))}
          </g>
          <path fill={ink} d="M0 211Q105 226 168 261T331 292H0Z" />
          <g fill={ink}>
            {[2, 2.8, 1.6, 1.3, 1.8, 0.8, 1.2, 0.7, 0.5].map((n, i) => (
              <use
                key={n}
                href={`#${uid}tree`}
                transform={`translate(${i * 23} ${240 + i * 5}) scale(${n * (side ? 0.85 : 1)}) translate(0 -60)`}
              />
            ))}
          </g>
        </g>
      ))}
    </>
  );
}

function Coast({ palette, uid }: Scene) {
  const [, light, sun, far, peak, ridge, hill, near, ink, water] = palette;
  return (
    <>
      <defs>
        <linearGradient x2="0" y2="1" id={`${uid}sea`}>
          <stop stopColor={far} />
          <stop offset="1" stopColor={near} />
        </linearGradient>
        <path id={`${uid}ripple`} d="M0 0q35 -4 83 0Q35 2 0 0Z" />
      </defs>
      <path
        fill={far}
        d="M0 150L128 115 161 129 236 118 325 145 430 158H0ZM620 156L738 131 785 139 860 90 900 105V164Z"
      />
      <path fill={peak} d="M900 115 790 130 728 155 674 162H900Z" />
      <path fill={`url(#${uid}sea)`} d="M0 155H900V292H0Z" />
      <path
        fill={sun}
        d="M513 155H609L565 158 592 161 531 163 597 166 543 169 603 172 521 174 562 177 536 182 594 185 545 187 617 192H495L576 185 523 184 538 179 497 177 543 171 517 166 555 161 510 160Z"
      />
      <g data-sky="water" fill={light} opacity=".65">
        <use href={`#${uid}ripple`} x="336" y="174" />
        <use href={`#${uid}ripple`} x="235" y="198" />
        <use href={`#${uid}ripple`} x="607" y="184" />
        <use href={`#${uid}ripple`} x="435" y="164" />
        <use href={`#${uid}ripple`} x="486" y="214" />
        <use href={`#${uid}ripple`} x="624" y="207" />
      </g>
      <path fill={ridge} d="M0 112L155 148 214 143 282 174 377 180H0Z" />
      <path fill={hill} d="M0 113 95 117 158 152 217 157 251 194 314 211H0Z" />
      <g transform="translate(231 68)">
        <path fill={sun} d="M-7 24H7L15 96H-15Z" />
        <path fill={peak} d="M0 24H7L15 96H0Z" />
        <path
          fill={near}
          d="M-12 25H12V30H-12ZM-10 8 0 0 10 8Z M-8 10H8V24H-8Z M-3 45H1V52H-3ZM-3 64H1V71H-3Z"
        />
        <path fill={water} d="M-5 12H5V22H-5Z" />
        <path fill={ink} d="M-11 41H10L11 53H-11ZM-14 69H13L14 82H-14Z" />
      </g>
      <path
        fill={near}
        d="M0 154 123 161 168 154 253 160 274 172 318 184 325 197 272 201 259 215 379 250H0Z"
      />
      <path
        fill={ink}
        d="M0 165 41 161 74 187 120 181 192 215 310 233 365 257 435 292H0ZM900 158 789 177 725 204 641 213 599 242 483 292H900Z"
      />
      <path fill={hill} d="M900 148 788 174 714 203 631 217 728 211 827 181 900 179Z" />
      <g transform="translate(662 143)">
        <g data-sky="sail">
          <path fill={sun} d="M0 0V37H-19ZM3 12 16 37H3Z" />
          <path fill={near} d="M-24 39H21L14 45H-17Z" />
          <path fill={light} opacity=".6" d="M-38 48H39L-25 50 19 54H-19L-6 52Z" />
        </g>
      </g>
    </>
  );
}

function Orbit({ palette, uid }: Scene) {
  const [sky, light, sun, far, peak, ridge, hill, near, ink, water] = palette;
  return (
    <>
      <defs>
        <radialGradient id={`${uid}world`} cx=".31" cy=".19" r=".83">
          <stop stopColor={sun} />
          <stop offset=".46" stopColor={water} />
          <stop offset=".8" stopColor={ridge} />
          <stop offset="1" stopColor={ink} />
        </radialGradient>
        <path id={`${uid}spark`} d="M0 -9Q1 -1 7 0Q1 1 0 9Q-1 1 -7 0Q-1 -1 0 -9" />
      </defs>
      <circle cx="565" cy="135" r="249" fill={`url(#${uid}halo)`} opacity=".32" />
      <path data-sky="comet" d="M344 109 447 60 346 112Z" fill={sun} opacity="0" />
      <g transform="rotate(-16 565 133)">
        <g fill="none" stroke={sky} opacity=".56">
          <ellipse cx="565" cy="133" rx="463" ry="115" />
          <ellipse cx="565" cy="133" rx="352" ry="85" />
          <ellipse cx="565" cy="133" rx="240" ry="55" />
        </g>
        <circle cx="565" cy="133" r="80" fill={`url(#${uid}world)`} />
        <path
          d="M485 133a80 80 0 0 1 128-64"
          fill="none"
          stroke={sun}
          strokeWidth="1.6"
          opacity=".7"
        />
        <path
          d="M485 130C338 98 334 151 562 162S781 125 644 121"
          stroke={sun}
          fill="none"
          strokeWidth="6"
        />
        <path
          d="M485 120C286 86 301 156 565 172S826 110 640 111"
          stroke={light}
          fill="none"
          strokeWidth="1.5"
        />
      </g>
      <circle data-sky="moon" cx="261" cy="108" r="24" fill={`url(#${uid}world)`} />
      <circle cx="738" cy="168" r="9" fill={far} />
      <g data-sky="glints" fill={sun}>
        <use href={`#${uid}spark`} x="373" y="133" />
        <use href={`#${uid}spark`} x="115" y="93" />
        <use href={`#${uid}spark`} x="699" y="69" />
        <use href={`#${uid}spark`} x="780" y="196" />
      </g>
      <path fill={peak} d="M0 215Q160 165 410 292H0Z" />
      <path fill={hill} d="M0 225Q174 168 430 292H0Z" />
      <path fill={near} d="M900 193Q752 169 533 292H900Z" />
      <path fill={ink} d="M0 246Q147 181 349 292H0ZM900 205Q750 195 599 292H900Z" />
    </>
  );
}

function Arches({ palette, uid }: Scene) {
  const [, light, sun, far, peak, ridge, hill, near, ink] = palette;
  return (
    <>
      <defs>
        <linearGradient id={`${uid}wall`}>
          <stop stopColor={peak} />
          <stop offset="1" stopColor={far} />
        </linearGradient>
        <path
          id={`${uid}arch`}
          fillRule="evenodd"
          d="M0 0H325V292H0Z M54 292V154a99 99 0 1 1 198 0V292Z"
        />
      </defs>
      <path fill={far} d="M0 186Q236 120 466 193T900 149V292H0Z" />
      <path fill={peak} d="M0 166Q335 249 900 164V292H0Z" />
      <path fill={sun} d="M0 206H900V292H0Z" />
      <path
        fill={ridge}
        d="M900 153H721V165H696V177H671V189H646V201H621V213H596V225H571V237H546V292H900Z"
      />
      <path fill={light} d="M316 123H378V139H400V155H422V171H444V187H466V203H488V292H316Z" />
      <path fill={hill} d="M300 123H378V139H354V155H330V171H306V187H282V203H258V292H0Z" />
      <use href={`#${uid}arch`} x="74" fill={hill} />
      <use href={`#${uid}arch`} x="47" fill={`url(#${uid}wall)`} />
      <path
        fill={near}
        d="M0 0H126V292H0ZM720 292V158a130 130 0 1 1 260 0V292H948V158a95 95 0 1 0 -190 0V292Z"
      />
      <path fill={peak} d="M698 292V158a130 130 0 1 1 260 0V292H926V158a95 95 0 1 0 -190 0V292Z" />
      <path
        fill={ink}
        d="M0 171L184 233H259V247H285V261H311V292H0ZM900 126 798 191V213H768V235H738V257H708V292H900Z"
      />
      <circle cx="214" cy="206" r="27" fill={sun} />
      <ellipse cx="253" cy="235" rx="42" ry="3" fill={ink} opacity=".45" />
    </>
  );
}
