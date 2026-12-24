import {
  ArrowRight,
  ArrowUpRight,
  ContactRound,
  FolderOpen,
  Globe,
  Link2,
  QrCode,
} from 'lucide-react';
import Link from 'next/link';
import { LogoMark } from '@/components/logo';
import { Cover } from '@/components/portfolio/cover';
import { Button } from '@/components/ui/button';
import { env } from '@/lib/env';
import { Marker } from './sections';

export function PageShowcase() {
  return (
    <section
      id="my-page"
      aria-labelledby="page-heading"
      className="mx-auto grid max-w-5xl scroll-mt-16 items-center gap-10 border-b px-6 py-14 sm:px-8 md:grid-cols-2 md:gap-12 md:py-20"
    >
      <div>
        <span className="inline-flex items-center gap-2 text-sm font-medium text-brand">
          <ContactRound size={18} /> My Page
        </span>
        <h2
          id="page-heading"
          className="mt-3 text-balance font-heading text-4xl font-medium tracking-tight sm:text-5xl"
        >
          Your work and links, <Marker>in one place.</Marker>
        </h2>
        <p className="mt-5 max-w-md text-pretty leading-relaxed text-muted-foreground">
          Give people one link to put a face to your work. Add your bio, choose a cover and publish
          when you’re ready.
        </p>
        <ul className="my-6 flex flex-col gap-3 text-sm sm:text-base">
          <li className="flex items-center gap-3">
            <Link2 className="size-5 shrink-0 text-brand" />
            Pin your best links and add any social profile.
          </li>
          <li className="flex items-center gap-3">
            <FolderOpen className="size-5 shrink-0 text-brand" />
            Feature boards and collections for anyone to view.
          </li>
          <li className="flex items-center gap-3">
            <QrCode className="size-5 shrink-0 text-brand" />
            Share your page with a link or QR code.
          </li>
        </ul>
        <Button size="lg" className="h-12 rounded-xl px-5 text-base" asChild>
          <Link href="/dashboard/page" prefetch={false}>
            Create your page <ArrowRight data-icon="inline-end" />
          </Link>
        </Button>
      </div>
      <figure
        aria-label="Example Mentroo page for a designer"
        className="relative isolate grid place-items-center overflow-hidden rounded-[2rem] bg-[#e8e7fc] px-4 py-8 text-[#352138] sm:px-7 sm:py-10"
      >
        <div
          aria-hidden
          className="absolute inset-0 -z-10 bg-[radial-gradient(#ac99d472_1px,transparent_1.25px)] bg-size-[18px_18px]"
        />
        <div
          aria-hidden
          className="w-full max-w-[325px] rotate-2 rounded-[1.6rem] border-4 border-white bg-[#fff9f7] pb-5 text-center shadow-[0_16px_32px_#39235024,0_3px_5px_#39235018]"
        >
          <div className="relative aspect-[3/1] overflow-hidden rounded-t-[1.35rem]">
            <Cover theme="aurora" design="coast" />
            <LogoMark className="absolute top-3 left-3 size-6" />
          </div>
          <div className="relative mx-auto -mt-8 grid size-16 place-items-center rounded-full border-4 border-[#fff9f7] bg-[#f9d7e0] font-heading text-3xl text-[#843c62]">
            M
          </div>
          <p className="mt-1 font-heading text-2xl font-medium tracking-tight">Maya Chen</p>
          <p className="text-sm">Product designer &amp; illustrator</p>
          <p className="mt-1 px-3 text-xs text-[#815d79] [overflow-wrap:anywhere]">
            {new URL(env.appUrl).host}/@maya
          </p>
          <div className="mx-3 mt-5 flex items-center gap-2 rounded-xl bg-[#843c62] px-3 py-3 text-sm font-medium text-white">
            <Globe size={16} /> Design portfolio <ArrowUpRight className="ml-auto size-4" />
          </div>
          <div className="mx-3 mt-2 flex items-center gap-2 rounded-xl border border-[#efdde6] bg-white px-3 py-3 text-sm font-medium">
            <FolderOpen size={16} /> Sketch collection <ArrowUpRight className="ml-auto size-4" />
          </div>
        </div>
      </figure>
    </section>
  );
}
