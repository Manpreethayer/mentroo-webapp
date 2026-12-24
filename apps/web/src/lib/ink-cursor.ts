/** Native cursors keep the tip on the pointer without a per-frame JS follower. */
export function inkCursor(ink: string, marker: boolean) {
  const color = /^#[a-f0-9]{6}$/i.test(ink) ? ink : '#1e1e1e';
  const path = marker
    ? 'M3 26L5 19L19 5L26 12L12 26Z'
    : 'M3 26L6 17L20 3Q21 2 23 4L26 7Q27 8 26 9L12 23Z';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" stroke-linejoin="round">
    <path d="${path}" stroke="white" stroke-width="4"/>
    <path d="${path}" fill="${marker ? color : '#fff'}" stroke="#15181e" stroke-width="1.6"/>
    <path d="${marker ? 'M6 19L12 25M15 9L22 16' : 'M6 17L12 23L3 26ZM16 7L22 13L26 9L20 3Z'}" stroke="#15181e" fill="${color}"/>
  </svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 3 26, crosshair`;
}
