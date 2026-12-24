import type { PageLink, PublicPage } from '@mentroo/shared';
import { truncateText } from '@mentroo/shared/constants';
import {
  ArrowUpRight,
  BookOpen,
  CalendarDays,
  Code2,
  FileText,
  FolderOpen,
  Gift,
  Globe,
  Link2,
  MapPin,
  Music2,
  Newspaper,
  PenLine,
  Video,
} from 'lucide-react';
import { LogoMark, Wordmark } from '@/components/logo';
import { bioRuns } from './bio';
import { Cover } from './cover';
import { DestinationIcon, destination } from './destination';
import { LinkImage } from './link-image';
import styles from './portfolio.module.css';
import { ProfileFooter } from './profile-footer';

// A change of emphasis within a link shouldn't create another keyboard stop.
function BioText({ page }: { page: PublicPage }) {
  const groups: { from: number; href?: string; content: React.ReactNode[] }[] = [];
  for (const { from, text, mark } of bioRuns(page)) {
    let content: React.ReactNode = text;
    if (mark?.bold) content = <strong>{content}</strong>;
    if (mark?.italic) content = <em>{content}</em>;
    if (mark?.underline) content = <u>{content}</u>;
    const last = groups.at(-1);
    const span = <span key={from}>{content}</span>;
    if (last && last.href === mark?.href) last.content.push(span);
    else groups.push({ from, href: mark?.href, content: [span] });
  }
  return groups.map(({ from, href, content }) =>
    href && /^https?:\/\//i.test(href) ? (
      <a
        key={from}
        data-page-target={`bio:${from}`}
        href={href}
        target="_blank"
        rel="noopener noreferrer ugc"
      >
        {content}
      </a>
    ) : (
      content
    ),
  );
}

function Portrait({ name, photo }: Pick<PublicPage, 'name' | 'photo'>) {
  return (
    <div className={styles.face} aria-hidden="true">
      {photo ? (
        // biome-ignore lint/performance/noImgElement: already cropped and compressed
        <img alt="" width={112} height={112} fetchPriority="high" src={photo} />
      ) : (
        <>
          <svg
            aria-hidden="true"
            viewBox="0 0 100 100"
            fill="none"
            stroke="currentColor"
            strokeWidth=".65"
          >
            <circle cx="50" cy="50" r="44" opacity=".36" />
            <ellipse cx="50" cy="50" rx="47" ry="30" transform="rotate(-38 50 50)" opacity=".18" />
            <path
              fill="currentColor"
              d="M74 15q0 5 5 5-5 0-5 5 0-5-5-5 5 0 5-5ZM24 72q0 4 4 4-4 0-4 4 0-4-4-4 4 0 4-4Z"
            />
          </svg>
          {truncateText(name.trim(), 1).toUpperCase() || 'M'}
        </>
      )}
    </div>
  );
}

export const icons = {
  link: Link2,
  website: Globe,
  resume: FileText,
  video: Video,
  code: Code2,
  article: Newspaper,
  calendar: CalendarDays,
  book: BookOpen,
  music: Music2,
  gift: Gift,
};
function LinkCard({ link, image }: { link: PageLink; image?: string }) {
  const Icon = icons[link.icon];
  const brand = link.icon === 'link' ? destination(link.url).icon : undefined;
  const display = link.display ?? 'classic';
  return (
    <a
      className={styles.linkCard}
      data-display={display}
      data-page-target={`link:${link.id}`}
      href={link.url}
      data-pinned={link.pinned || undefined}
      target="_blank"
      rel="noopener noreferrer ugc"
    >
      {display === 'rich' && image && <LinkImage key={image} src={image} />}
      <span className={styles.linkBody}>
        <span className={styles.linkIcon}>
          {brand ? <DestinationIcon icon={brand} /> : <Icon size={20} />}
        </span>
        <span className={styles.linkTitle}>
          {display === 'rich' && (
            <span className={styles.domain}>
              {new URL(link.url).hostname.replace(/^www\./, '')}
            </span>
          )}
          <strong>{link.title}</strong>
          {display !== 'compact' && link.caption && <small>{link.caption}</small>}
        </span>
        <ArrowUpRight size={18} />
      </span>
    </a>
  );
}

export function LinkExample({
  link,
  theme,
  image,
}: {
  link: PageLink;
  theme: PublicPage['theme'];
  image?: string;
}) {
  return (
    <div className={styles.canvas} data-example data-theme={theme} inert>
      <div className={styles.profile}>
        <LinkCard link={link} image={image} />
      </div>
    </div>
  );
}

function LinkList({
  items,
  thumbnails,
}: {
  items: PageLink[];
  thumbnails: PublicPage['thumbnails'];
}) {
  if (!items.length) return null;
  return (
    <div className={styles.links}>
      {items.map((link) => (
        <LinkCard
          key={link.id}
          link={link}
          image={link.thumbnail && thumbnails?.[link.thumbnail]}
        />
      ))}
    </div>
  );
}

export function Profile({
  page,
  preview = false,
  tools,
}: {
  page: PublicPage;
  preview?: boolean;
  tools?: React.ReactNode;
}) {
  const { theme, photo, name, handle, title, bio, location, work } = page;
  const pinned = page.links.filter((l) => l.pinned && !l.hidden);
  const regular = page.links.filter((l) => !l.pinned && !l.hidden);
  return (
    <div
      className={styles.canvas}
      data-theme={theme}
      data-cover={page.cover ?? 'valley'}
      data-layout={page.layout ?? 'classic'}
      data-motion={page.motion ?? true}
      data-preview={preview || undefined}
    >
      <article className={styles.profile}>
        <div className={styles.cover}>
          <Cover key={page.cover} theme={theme} design={page.cover} />
          <a
            href="/#my-page"
            className={styles.brand}
            target={preview ? '_blank' : undefined}
            rel="noopener"
            aria-label="Mentroo home"
          >
            <LogoMark className="size-6" />
            <Wordmark className="text-base" />
          </a>
          {tools && <div className={styles.actions}>{tools}</div>}
        </div>
        <div className={styles.sheet}>
          <header className={styles.details}>
            <div className={styles.identity}>
              <Portrait name={name} photo={photo} />
              <div className={styles.intro}>
                <h1>
                  {name || 'Your name'}
                  <svg
                    className={styles.underline}
                    aria-hidden="true"
                    viewBox="0 0 160 12"
                    preserveAspectRatio="none"
                  >
                    <path
                      d="M3 9Q62 -1 157 5Q121 4 85 10"
                      pathLength="1"
                      stroke="currentColor"
                      strokeWidth="3"
                      fill="none"
                      strokeLinecap="round"
                    />
                  </svg>
                </h1>
                {title && <p className={styles.title}>{title}</p>}
                <div className={styles.byline}>
                  <span>@{handle || 'username'}</span>
                  {location && (
                    <span>
                      <MapPin size={14} />
                      {location}
                    </span>
                  )}
                </div>
              </div>
            </div>
            {bio.trim() && (
              <p className={styles.bio} data-bio="">
                <BioText page={page} />
              </p>
            )}
            {page.socials.length > 0 && (
              <nav
                className={page.showSocialCards ? styles.socialCards : styles.social}
                aria-label="Social profiles"
              >
                {page.socials.map(({ network, url }, index) => {
                  const { icon, address } = destination(url);
                  return (
                    <a
                      key={network}
                      data-page-target={`social:${index}`}
                      className={page.showSocialCards ? styles.socialCard : styles.socialLink}
                      title={address}
                      aria-label={page.showSocialCards ? undefined : network}
                      href={url}
                      rel="noopener noreferrer me ugc"
                      target="_blank"
                    >
                      <DestinationIcon icon={icon} />
                      {page.showSocialCards ? (
                        <>
                          <span className={styles.destination}>
                            <strong>{network}</strong>
                            <small>{address}</small>
                          </span>
                          <ArrowUpRight size={16} />
                        </>
                      ) : (
                        !icon && <span className={styles.customLabel}>{network}</span>
                      )}
                    </a>
                  );
                })}
              </nav>
            )}
          </header>
          <LinkList items={pinned} thumbnails={page.thumbnails} />
          {work.length > 0 && (
            <section className={styles.work}>
              <h2>Featured work</h2>
              <div className={styles.grid}>
                {work.map((w) => (
                  <a
                    key={w.id}
                    data-page-target={`work:${w.id}`}
                    className={styles.workCard}
                    href={preview ? undefined : `/@${handle}/work/${w.id}`}
                  >
                    <div className={styles.preview}>
                      {w.previewUrl ? (
                        // biome-ignore lint/performance/noImgElement: private storage uses expiring signed thumbnails
                        <img alt="" src={w.previewUrl} loading="lazy" decoding="async" />
                      ) : (
                        <span className={styles.paper} data-kind={w.kind} aria-hidden="true">
                          {w.kind === 'boards' ? <PenLine size={26} /> : <FolderOpen size={29} />}
                        </span>
                      )}
                    </div>
                    <div className={styles.caption}>
                      <div>
                        <strong>{w.title}</strong>
                        <span className={styles.workLabel}>
                          {w.kind === 'boards' ? <PenLine size={14} /> : <FolderOpen size={15} />}
                          {w.kind === 'boards'
                            ? 'Board'
                            : `Collection · ${w.count} ${w.count === 1 ? 'board' : 'boards'}`}
                        </span>
                      </div>
                      <span className={styles.arrow}>
                        <ArrowUpRight size={17} />
                      </span>
                    </div>
                  </a>
                ))}
              </div>
            </section>
          )}
          <LinkList items={regular} thumbnails={page.thumbnails} />
        </div>
        {!preview && <ProfileFooter key={handle} handle={handle} />}
      </article>
    </div>
  );
}
