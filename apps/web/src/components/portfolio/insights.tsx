'use client';

import type { PageActivity, PageDestination, PageInsights } from '@mentroo/shared';
import {
  ArrowUpRight,
  ChartNoAxesColumn,
  ChevronDown,
  Eye,
  FolderOpen,
  Globe,
  History,
  LockKeyhole,
  MousePointerClick,
  PenLine,
  RefreshCw,
  TextCursor,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { api } from '@/lib/api';
import { cn } from '@/lib/utils';

const metrics = [
  {
    id: 'views',
    label: 'Page views',
    icon: Eye,
    bar: 'bg-chart-1',
    tint: 'bg-chart-1/10',
    ink: 'text-chart-1',
  },
  {
    id: 'clicks',
    label: 'Link clicks',
    icon: MousePointerClick,
    bar: 'bg-chart-5',
    tint: 'bg-chart-5/10',
    ink: 'text-chart-5',
  },
  {
    id: 'opens',
    label: 'Work opens',
    icon: ArrowUpRight,
    bar: 'bg-chart-4',
    tint: 'bg-chart-4/10',
    ink: 'text-chart-4',
  },
] as const;
const types = {
  link: [Globe, 'Link'],
  social: [Users, 'Social profile'],
  bio: [TextCursor, 'Bio link'],
  boards: [PenLine, 'Board'],
  collections: [FolderOpen, 'Collection'],
  pastLinks: [History, 'No longer listed'],
  pastWork: [History, 'No longer listed'],
} as const;
const dates = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const weekday = new Intl.DateTimeFormat('en', { weekday: 'short', timeZone: 'UTC' });
const date = (day: string) => dates.format(new Date(day));
const format = new Intl.NumberFormat('en').format;
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })
  .format;
type Period = 'week' | 'month';

function Trend({ days, metric }: { days: PageActivity[]; metric: (typeof metrics)[number] }) {
  const [index, setIndex] = useState(days.length - 1);
  const current = days[index];
  const peak = Math.max(...days.map((d) => d[metric.id]));
  if (!current || !peak)
    return (
      <p className="grid h-40 place-content-center text-center text-muted-foreground">
        No {metric.label.toLowerCase()} in this period.
      </p>
    );
  const label = `${date(current.day)} · ${format(current[metric.id])} ${metric.label.toLowerCase()}`;
  return (
    <div className="p-4 sm:p-6">
      <div className="mb-4 flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          Daily activity · UTC<span className="ml-3 hidden sm:inline">Peak {format(peak)}</span>
        </span>
        <span className="rounded-md bg-muted px-2 py-1 font-medium text-foreground tabular-nums">
          {date(current.day)} · {format(current[metric.id])}
        </span>
      </div>
      <div className="relative">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex flex-col justify-between"
        >
          {[0, 1, 2, 3].map((n) => (
            <div key={n} className="border-t border-dashed" />
          ))}
        </div>
        <div aria-hidden className="relative flex h-32 items-end gap-0.5 sm:h-40 sm:gap-1">
          {days.map((d, i) => (
            <div key={d.day} className="flex h-full flex-1 items-end justify-center">
              <div
                style={{ height: `${(100 * d[metric.id]) / peak}%` }}
                className={cn(
                  'w-full max-w-12 rounded-t-sm motion-safe:transition-[height,opacity] sm:rounded-t-md',
                  metric.bar,
                  days.length === 7 && 'w-3/4',
                  d[metric.id] ? 'min-h-1' : 'h-px',
                  i !== index && 'opacity-50',
                  i === index && !d[metric.id] && 'min-h-0.5',
                )}
              />
            </div>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={days.length - 1}
          value={index}
          aria-label={`Daily ${metric.label.toLowerCase()}`}
          aria-valuetext={label}
          className="peer absolute inset-0 m-0 h-full w-full cursor-crosshair opacity-0"
          onChange={(e) => setIndex(e.currentTarget.valueAsNumber)}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse' || e.buttons) return;
            const rect = e.currentTarget.getBoundingClientRect();
            setIndex(
              Math.max(
                0,
                Math.min(
                  days.length - 1,
                  Math.floor(((e.clientX - rect.left) * days.length) / rect.width),
                ),
              ),
            );
          }}
        />
        <div className="pointer-events-none absolute inset-0 rounded-md peer-focus-visible:ring-2 peer-focus-visible:ring-ring peer-focus-visible:ring-offset-4" />
      </div>
      <div aria-hidden className="mt-2 flex justify-between text-xs text-muted-foreground">
        {days.map((d, i) =>
          days.length === 7 ? (
            <span key={d.day} className="flex-1 text-center">
              {weekday.format(new Date(d.day))}
            </span>
          ) : i === 0 || i === days.length - 1 || i === Math.floor(days.length / 2) ? (
            <span key={d.day}>{date(d.day)}</span>
          ) : null,
        )}
      </div>
    </div>
  );
}

function Rankings({
  items,
  period,
  work = false,
}: {
  items: PageDestination[];
  period: Period;
  work?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const ranked = items
    .filter(
      (d) =>
        ['boards', 'collections', 'pastWork'].includes(d.type) === work &&
        (!d.type.startsWith('past') || d[period] > 0),
    )
    .sort((a, b) => b[period] - a[period]);
  const best = ranked[0]?.[period] || 1;
  return (
    <section className="min-w-0 rounded-2xl border bg-card px-4 shadow-xs sm:px-5">
      <div className="flex items-center justify-between border-b py-4">
        <h3 className="font-heading text-xl font-medium">{work ? 'Featured work' : 'Links'}</h3>
        <span className="text-xs text-muted-foreground">{work ? 'Opens' : 'Clicks'}</span>
      </div>
      {ranked.length === 0 && (
        <p className="py-6 text-muted-foreground">
          {work
            ? 'Feature a board or collection to see opens here.'
            : 'Publish a link to see clicks here.'}
        </p>
      )}
      <ol className="divide-y">
        {ranked.slice(0, expanded ? undefined : 5).map((item) => {
          const [Icon, kind] = types[item.type];
          return (
            <li key={item.key} className="flex items-center gap-3 py-3.5">
              <span
                className={cn(
                  'grid size-10 shrink-0 place-items-center rounded-xl',
                  work ? 'bg-chart-4/10 text-chart-4' : 'bg-chart-5/10 text-chart-5',
                )}
              >
                <Icon aria-hidden className="size-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2 font-medium">
                  <span className="break-words [overflow-wrap:anywhere]">{item.title}</span>
                  <span className="tabular-nums">{format(item[period])}</span>
                </div>
                <div className="mt-1 flex items-center gap-3">
                  <span className="text-xs text-muted-foreground">{kind}</span>
                  <span className="h-1 flex-1 rounded-full bg-muted">
                    <span
                      className={cn(
                        'block h-full rounded-full',
                        work ? 'bg-chart-4' : 'bg-chart-5',
                      )}
                      style={{ width: `${(item[period] / best) * 100}%` }}
                    />
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
      {ranked.length > 5 && (
        <Button
          variant="ghost"
          className="mb-2 h-11 w-full"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? 'Show fewer' : `Show all ${ranked.length}`}{' '}
          <ChevronDown className={expanded ? 'rotate-180' : ''} />
        </Button>
      )}
    </section>
  );
}

export default function Insights({ live, edit }: { live: boolean; edit: () => void }) {
  const [data, setData] = useState<PageInsights>();
  const [error, setError] = useState(false);
  const [period, setPeriod] = useState<Period>('week');
  const [metric, setMetric] = useState<(typeof metrics)[number]>(metrics[0]);
  useEffect(() => {
    if (error) return;
    const controller = new AbortController();
    void api.pageInsights(AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])).then(
      (result) => {
        if (!controller.signal.aborted) setData(result);
      },
      () => {
        if (!controller.signal.aborted) setError(true);
      },
    );
    return () => controller.abort();
  }, [error]);

  if (error)
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-12">
        Couldn’t load your insights.
        <Button variant="outline" className="h-11" onClick={() => setError(false)}>
          <RefreshCw />
          Try again
        </Button>
      </div>
    );
  if (!data) return <Spinner aria-label="Loading insights" className="mx-auto my-16" />;
  const days = data.days.slice(period === 'week' ? -7 : -30);
  const empty = !data.days.some((d) => d.views || d.clicks || d.opens);
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-heading text-2xl font-medium tracking-tight sm:text-3xl">Insights</h2>
          <p className="flex items-center gap-1 text-xs text-muted-foreground">
            <LockKeyhole className="size-3" />
            Only visible to you
          </p>
        </div>
        {(live || !empty) && (
          <div className="flex rounded-xl border bg-card p-0.5">
            {(['week', 'month'] as const).map((p) => (
              <Button
                key={p}
                className="h-10 text-xs sm:px-4 sm:text-sm"
                variant={p === period ? 'default' : 'ghost'}
                aria-pressed={period === p}
                onClick={() => setPeriod(p)}
              >
                {p === 'week' ? '7 days' : '30 days'}
              </Button>
            ))}
          </div>
        )}
      </div>
      {!live && !empty && (
        <p className="text-muted-foreground">
          Your page is private. New activity will appear when you publish again.
        </p>
      )}
      {!live && empty ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border bg-card px-6 py-12 text-center">
          <ChartNoAxesColumn className="size-12 rounded-xl bg-brand/10 p-2 text-brand" />
          <h3 className="font-heading text-2xl">Your insights start here</h3>
          <p className="max-w-sm text-muted-foreground">
            Publish your page to see daily views, link clicks and featured work opens.
          </p>
          <Button className="mt-2 h-11" onClick={edit}>
            Back to profile
          </Button>
        </div>
      ) : (
        <>
          <section
            aria-label="Activity"
            className="overflow-hidden rounded-2xl border bg-card shadow-xs"
          >
            <div className="grid grid-cols-3 divide-x border-b">
              {metrics.map((m) => {
                const total = days.reduce((sum, d) => sum + d[m.id], 0);
                const active = metric.id === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    aria-pressed={active}
                    aria-label={`${m.label}, ${format(total)}`}
                    className={cn(
                      'relative flex min-w-0 flex-col items-center gap-1.5 px-0.5 py-4 transition-colors focus-visible:outline-2 -outline-offset-4 focus-visible:outline-ring sm:items-start sm:px-6',
                      active ? m.tint : 'hover:bg-muted/60',
                    )}
                    onClick={() => setMetric(m)}
                  >
                    <span className="flex flex-col items-center gap-1 text-xs font-medium sm:flex-row sm:gap-2 sm:text-sm">
                      <m.icon className={cn('size-4', m.ink)} />
                      {m.label}
                    </span>
                    <strong
                      className="text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl"
                      title={format(total)}
                    >
                      {total > 9999 ? compact(total) : format(total)}
                    </strong>
                    {active && <span className={cn('absolute inset-x-0 bottom-0 h-0.5', m.bar)} />}
                  </button>
                );
              })}
            </div>
            {empty ? (
              <p className="px-4 py-10 text-center text-muted-foreground">
                Share your page to start seeing activity here.
              </p>
            ) : (
              <Trend key={period} days={days} metric={metric} />
            )}
          </section>
          <div className="grid grid-cols-1 items-start gap-4 min-[1050px]:grid-cols-2">
            <Rankings items={data.destinations} period={period} />
            <Rankings items={data.destinations} period={period} work />
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Counts include repeat visits and your own visits to the public page. Editor previews are
            excluded. Link clicks include social profiles and bio links. Work opens count clicks on
            featured boards and collections.
          </p>
        </>
      )}
    </div>
  );
}
