import type { PublicPage } from '@mentroo/shared';
import { characters, truncateText } from '@mentroo/shared/constants';
import { themes } from '@/components/portfolio/cover';

export type CardProfile = Pick<PublicPage, 'name' | 'title' | 'photo' | 'cover' | 'theme'>;

export type InviteCard = { kind: 'board' | 'collection'; title: string };
export type ShareCard = CardProfile | InviteCard;

export function cardDetails(card: ShareCard) {
  if (!('kind' in card)) return { ...card, kind: 'profile', label: 'Profile' } as const;
  const board = card.kind === 'board';
  return {
    kind: card.kind,
    name: card.title,
    label: board ? 'Board' : 'Collection',
    theme: board ? 'canvas' : 'midnight',
    cover: board ? 'coast' : 'orbit',
    photo: null,
    title: '',
  } as const;
}

type Details = ReturnType<typeof cardDetails>;

function image(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Image unavailable'));
    img.src = src;
  });
}

// Serialize only Mentroo's own SVGs. Profile text is drawn as text, never inserted into SVG markup.
function vector(svg: SVGSVGElement, width: number, height = width) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('width', String(width));
  copy.setAttribute('height', String(height));
  const xml = new XMLSerializer().serializeToString(copy);
  return image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`);
}

type Context = CanvasRenderingContext2D;
function tile(ctx: Context, x: number, y: number, w: number, h: number, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

// Fit an integer number of pixels per module, including the four-module quiet zone.
async function drawCode(
  ctx: Context,
  code: SVGSVGElement,
  mark: HTMLImageElement,
  cy: number,
  box: number,
) {
  const cells = code.viewBox.baseVal.width;
  const side = Math.floor(box / cells) * cells;
  const cx = ctx.canvas.width / 2;
  const qr = await vector(code, side);
  ctx.drawImage(qr, Math.round(cx - side / 2), Math.round(cy - side / 2));
  const logo = Math.round(side * 0.07);
  const rim = Math.round(side * 0.088);
  tile(ctx, cx - rim, cy - rim, 2 * rim, 2 * rim, rim * 0.35, 'white');
  ctx.drawImage(mark, cx - logo, cy - logo, 2 * logo, 2 * logo);
}

function line(
  ctx: Context,
  text: string,
  y: number,
  font: string,
  size: number,
  width: number,
  color: string,
) {
  ctx.font = `600 ${size}px ${font}`;
  const measured = ctx.measureText(text).width;
  if (measured > width) {
    ctx.font = `600 ${Math.max(26, Math.floor((size * width) / measured))}px ${font}`;
    if (ctx.measureText(text).width > width) {
      const letters = Array.from(characters(text));
      while (letters.length && ctx.measureText(`${letters.join('')}…`).width > width) letters.pop();
      text = `${letters.join('')}…`;
    }
  }
  ctx.textAlign = 'center';
  ctx.fillStyle = color;
  ctx.fillText(text, 540, y);
}

async function drawCard(
  ctx: Context,
  profile: Details,
  url: URL,
  cover: SVGSVGElement,
  mark: HTMLImageElement,
  badge?: SVGSVGElement,
) {
  const palette = themes[profile.theme];
  const styles = getComputedStyle(document.documentElement);
  const heading = styles.getPropertyValue('--font-fraunces') || 'Georgia';
  const sans = styles.getPropertyValue('--font-geist-sans') || 'sans-serif';
  const [scene, photo, icon] = await Promise.all([
    vector(cover, 1080, 316),
    profile.photo ? image(profile.photo).catch(() => null) : null,
    badge ? vector(badge, 90) : null,
    document.fonts.ready,
  ]);
  const background = ctx.createLinearGradient(0, 316, 0, 1350);
  background.addColorStop(0, palette[0]);
  background.addColorStop(1, palette[1]);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = '#ffffff96';
  ctx.fillRect(0, 0, 1080, 1350);
  ctx.fillStyle = `${palette[7]}22`;
  for (let x = 14; x < 1080; x += 28) for (let y = 14; y < 1350; y += 28) ctx.fillRect(x, y, 3, 3);
  ctx.drawImage(scene, 0, 0);
  // The wordmark needs contrast against bright skies as well as dark ones.
  const shade = ctx.createLinearGradient(0, 0, 0, 140);
  shade.addColorStop(0, '#06111b90');
  shade.addColorStop(1, '#06111b00');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, 1080, 140);
  ctx.drawImage(mark, 34, 34, 48, 48);
  ctx.font = `600 38px ${heading}`;
  ctx.fillStyle = 'white';
  ctx.fillText('Mentroo', 94, 72);

  const paper = '#fffefb';
  tile(ctx, 109, 282, 862, 1010, 56, `${palette[7]}12`);
  tile(ctx, 109, 272, 862, 1010, 56, paper);
  tile(ctx, 455, 189, 170, 170, 85, paper);
  ctx.save();
  ctx.beginPath();
  ctx.arc(540, 274, 76, 0, Math.PI * 2);
  ctx.clip();
  if (icon) {
    ctx.fillStyle = palette[2];
    ctx.fillRect(464, 198, 152, 152);
    ctx.drawImage(icon, 495, 229);
  } else if (photo) ctx.drawImage(photo, 464, 198, 152, 152);
  else {
    const tint = ctx.createLinearGradient(480, 210, 600, 340);
    tint.addColorStop(0, paper);
    tint.addColorStop(1, profile.theme === 'canvas' ? palette[0] : palette[1]);
    ctx.fillStyle = tint;
    ctx.fillRect(464, 198, 152, 152);
    ctx.strokeStyle = `${palette[6]}66`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(540, 274, 67, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(540, 274, 71, 46, -0.66, 0, Math.PI * 2);
    ctx.stroke();
    line(
      ctx,
      truncateText(profile.name.trim(), 1).toUpperCase() || 'M',
      299,
      heading,
      76,
      120,
      palette[7],
    );
  }
  ctx.restore();
  const invite = profile.kind !== 'profile';
  const baseline = invite ? 428 : profile.title ? 437 : 459;
  line(ctx, profile.name, baseline, heading, 84, 778, palette[8]);
  ctx.strokeStyle = profile.theme === 'canvas' ? palette[9] : palette[4];
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(490, baseline + 29);
  ctx.quadraticCurveTo(600, baseline + 15, 690, baseline + 23);
  ctx.quadraticCurveTo(649, baseline + 23, 610, baseline + 29);
  ctx.stroke();
  if (profile.title) line(ctx, profile.title, 506, sans, 34, 770, palette[6]);
  if (invite) tile(ctx, 170, 470, 740, 740, 24, 'white');
  else tile(ctx, 204, 526, 672, 672, 24, 'white');
  ctx.strokeStyle = `${palette[7]}22`;
  ctx.lineWidth = 2;
  ctx.stroke();
  const caption = invite ? `Scan to open ${profile.kind}  ·  ${url.host}` : url.host + url.pathname;
  line(ctx, caption, 1251, sans, 37, 810, palette[7]);
}

// One PNG supplies the on-screen preview, download and native share file.
export async function qrFile(root: HTMLDivElement, url: string, filename: string, card?: Details) {
  const canvas = document.createElement('canvas');
  canvas.width = card ? 1080 : 1312;
  canvas.height = card ? 1350 : 1312;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  const [code, logo, cover, badge] = root.querySelectorAll('svg');
  if (!code || !logo || (card && !cover)) throw new Error('Missing QR artwork');
  const mark = await vector(logo, 192);
  const address = new URL(url);
  ctx.fillStyle = 'white';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  if (card && cover) {
    await drawCard(ctx, card, address, cover, mark, badge);
    if (card.kind === 'profile') await drawCode(ctx, code, mark, 862, 656);
    else await drawCode(ctx, code, mark, 840, 730);
  } else await drawCode(ctx, code, mark, 656, 1312);
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG unavailable'))), 'image/png'),
  );
  return new File([blob], filename, {
    type: 'image/png',
  });
}
