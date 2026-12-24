import { faBehance } from '@fortawesome/free-brands-svg-icons/faBehance';
import { faBluesky } from '@fortawesome/free-brands-svg-icons/faBluesky';
import { faDiscord } from '@fortawesome/free-brands-svg-icons/faDiscord';
import { faDribbble } from '@fortawesome/free-brands-svg-icons/faDribbble';
import { faFacebook } from '@fortawesome/free-brands-svg-icons/faFacebook';
import { faGithub } from '@fortawesome/free-brands-svg-icons/faGithub';
import { faInstagram } from '@fortawesome/free-brands-svg-icons/faInstagram';
import { faLinkedin } from '@fortawesome/free-brands-svg-icons/faLinkedin';
import { faMastodon } from '@fortawesome/free-brands-svg-icons/faMastodon';
import { faMedium } from '@fortawesome/free-brands-svg-icons/faMedium';
import { faPinterest } from '@fortawesome/free-brands-svg-icons/faPinterest';
import { faReddit } from '@fortawesome/free-brands-svg-icons/faReddit';
import { faSpotify } from '@fortawesome/free-brands-svg-icons/faSpotify';
import { faStackOverflow } from '@fortawesome/free-brands-svg-icons/faStackOverflow';
import { faTelegram } from '@fortawesome/free-brands-svg-icons/faTelegram';
import { faThreads } from '@fortawesome/free-brands-svg-icons/faThreads';
import { faTiktok } from '@fortawesome/free-brands-svg-icons/faTiktok';
import { faTwitch } from '@fortawesome/free-brands-svg-icons/faTwitch';
import { faWhatsapp } from '@fortawesome/free-brands-svg-icons/faWhatsapp';
import { faXTwitter } from '@fortawesome/free-brands-svg-icons/faXTwitter';
import { faYoutube } from '@fortawesome/free-brands-svg-icons/faYoutube';
import { Globe } from 'lucide-react';

const platforms: { label: string; icon: typeof faGithub; domains: string[] }[] = [
  { label: 'LinkedIn', icon: faLinkedin, domains: ['linkedin.com'] },
  { label: 'GitHub', icon: faGithub, domains: ['github.com'] },
  { label: 'Instagram', icon: faInstagram, domains: ['instagram.com'] },
  { label: 'YouTube', icon: faYoutube, domains: ['youtube.com', 'youtu.be'] },
  { label: 'X', icon: faXTwitter, domains: ['x.com', 'twitter.com'] },
  { label: 'Facebook', icon: faFacebook, domains: ['facebook.com', 'fb.com'] },
  { label: 'TikTok', icon: faTiktok, domains: ['tiktok.com'] },
  { label: 'Bluesky', icon: faBluesky, domains: ['bsky.app'] },
  { label: 'Discord', icon: faDiscord, domains: ['discord.gg', 'discord.com'] },
  { label: 'WhatsApp', icon: faWhatsapp, domains: ['wa.me', 'whatsapp.com'] },
  { label: 'Telegram', icon: faTelegram, domains: ['telegram.me', 't.me'] },
  { label: 'Spotify', icon: faSpotify, domains: ['spotify.com'] },
  { label: 'Threads', icon: faThreads, domains: ['threads.net', 'threads.com'] },
  { label: 'Pinterest', icon: faPinterest, domains: ['pinterest.com'] },
  { label: 'Twitch', icon: faTwitch, domains: ['twitch.tv'] },
  { label: 'Behance', icon: faBehance, domains: ['behance.net'] },
  { label: 'Dribbble', icon: faDribbble, domains: ['dribbble.com'] },
  { label: 'Mastodon', icon: faMastodon, domains: ['mastodon.social'] },
  { label: 'Medium', icon: faMedium, domains: ['medium.com'] },
  { label: 'Stack Overflow', icon: faStackOverflow, domains: ['stackoverflow.com'] },
  { label: 'Reddit', icon: faReddit, domains: ['reddit.com'] },
];

// Derive previews locally. No third-party requests, query strings or fragments.
export function destination(url: string) {
  const { hostname, pathname } = new URL(url);
  const host = hostname.replace(/^www\./, '');
  const platform = platforms.find((p) =>
    p.domains.some((domain) => host === domain || host.endsWith(`.${domain}`)),
  );
  return {
    icon: platform?.icon,
    label: platform?.label ?? host,
    address: host + pathname.replace(/\/$/, ''),
  };
}

export function DestinationIcon({ icon }: { icon?: typeof faGithub }) {
  if (!icon) return <Globe size={20} />;
  const [width, height, , , path] = icon.icon;
  return (
    <svg aria-hidden="true" width="20" height="20" viewBox={`0 0 ${width} ${height}`}>
      <path fill="currentColor" d={String(path)} />
    </svg>
  );
}
