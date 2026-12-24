'use client';

import type { PageDraft } from '@mentroo/shared';
import { Check } from 'lucide-react';
import { ToggleGroup } from 'radix-ui';
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@/components/ui/field';
import { Switch } from '@/components/ui/switch';
import { Cover, designs, themes } from './cover';

type Props = { draft: PageDraft; update: (patch: Partial<PageDraft>) => void };

export function PageStyle({ draft, update }: Props) {
  return (
    <>
      <FieldSet>
        <FieldLegend>Profile layout</FieldLegend>
        <ToggleGroup.Root
          type="single"
          aria-label="Profile layout"
          value={draft.layout ?? 'classic'}
          onValueChange={(layout) => {
            if (layout === 'classic' || layout === 'studio') update({ layout });
          }}
          className="grid grid-cols-2 gap-3"
        >
          {(['classic', 'studio'] as const).map((layout) => (
            <ToggleGroup.Item
              key={layout}
              value={layout}
              className="flex min-h-14 items-center justify-center gap-2 rounded-xl border text-sm font-medium capitalize data-[state=on]:bg-muted data-[state=on]:ring-2 data-[state=on]:ring-brand"
            >
              <svg
                aria-hidden="true"
                width="30"
                height="26"
                viewBox="0 0 30 26"
                fill="currentColor"
              >
                <rect width="30" height="10" rx="3" opacity=".2" />
                <circle cx={layout === 'classic' ? 15 : 6} cy="10" r="4.5" />
                <path
                  d={
                    layout === 'classic'
                      ? 'M7 17h16v2H7zM10 22h10v1H10z'
                      : 'M13 12h15v2H13zM13 17h10v1H13zM2 22h26v1H2z'
                  }
                />
              </svg>
              {layout}
            </ToggleGroup.Item>
          ))}
        </ToggleGroup.Root>
      </FieldSet>
      <fieldset className="mt-6">
        <legend className="mb-3 font-medium">Color theme</legend>
        <div className="grid grid-cols-2 gap-2">
          {(Object.keys(themes) as PageDraft['theme'][]).map((theme) => (
            <button
              type="button"
              key={theme}
              aria-pressed={draft.theme === theme}
              className="flex min-h-12 items-center gap-2 rounded-xl border px-2 text-sm font-medium capitalize aria-pressed:ring-2 aria-pressed:ring-brand"
              onClick={() => update({ theme })}
            >
              <span
                className="size-5 shrink-0 rounded-full ring-1 ring-black/10"
                style={{
                  background: `linear-gradient(135deg, ${themes[theme][0]} 45%, ${themes[theme][1]} 45% 60%, ${themes[theme][6]} 60%)`,
                }}
              />
              {theme}
              {draft.theme === theme && <Check className="ml-auto shrink-0" size={14} />}
            </button>
          ))}
        </div>
      </fieldset>
      <fieldset className="mt-6">
        <legend className="mb-3 font-medium">Cover illustration</legend>
        <div className="grid grid-cols-2 gap-3">
          {designs.map((design) => {
            const selected = (draft.cover ?? 'valley') === design;
            return (
              <button
                type="button"
                key={design}
                aria-pressed={selected}
                className="overflow-hidden rounded-xl border text-left aria-pressed:ring-2 aria-pressed:ring-brand"
                onClick={() => update({ cover: design })}
              >
                <div className="aspect-[2.6/1]">
                  <Cover theme={draft.theme} design={design} />
                </div>
                <span className="flex items-center justify-between px-2 py-2 text-sm font-medium capitalize">
                  {design}
                  {selected && <Check size={16} />}
                </span>
              </button>
            );
          })}
        </div>
      </fieldset>
      <Field className="mt-6" orientation="horizontal">
        <FieldContent>
          <FieldLabel htmlFor="page-motion">Page animations</FieldLabel>
          <FieldDescription id="motion-help">
            A short animated cover and gentle movement on hover. Visitors who prefer reduced motion
            see a still page.
          </FieldDescription>
        </FieldContent>
        <Switch
          id="page-motion"
          aria-describedby="motion-help"
          checked={draft.motion ?? true}
          onCheckedChange={(motion) => update({ motion })}
        />
      </Field>
    </>
  );
}
