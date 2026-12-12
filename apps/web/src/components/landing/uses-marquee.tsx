import {
  BookOpen,
  Brain,
  Briefcase,
  Calculator,
  ClipboardList,
  Code2,
  Compass,
  GraduationCap,
  type LucideIcon,
  Map as MapIcon,
  MessagesSquare,
  Network,
  Palette,
  PenTool,
  Presentation,
  Rocket,
  Sigma,
  Sparkles,
  Target,
  Users,
  Workflow,
} from 'lucide-react';

const WHO: [LucideIcon, string][] = [
  [GraduationCap, 'Tutoring'],
  [Target, 'Coaching'],
  [Users, 'Study groups'],
  [Sparkles, 'Team brainstorms'],
  [Palette, 'Design reviews'],
  [Briefcase, 'Interviews'],
  [Presentation, 'Workshops'],
  [Compass, 'Mentoring'],
  [MessagesSquare, 'Office hours'],
  [BookOpen, 'Classes'],
];

const WHAT: [LucideIcon, string][] = [
  [Sigma, 'Maths on the board'],
  [Network, 'System design'],
  [PenTool, 'Wireframes'],
  [Brain, 'Mind maps'],
  [Workflow, 'Flowcharts'],
  [ClipboardList, 'Homework help'],
  [Code2, 'Technical interviews'],
  [Calculator, 'Exam prep'],
  [MapIcon, 'Lesson plans'],
  [Rocket, 'Onboarding'],
];

/** One rolling row. The list is drawn twice so the loop is seamless; the copy is hidden from screen readers. */
function Row({ items, reverse }: { items: [LucideIcon, string][]; reverse?: boolean }) {
  const pills = (copy: boolean) =>
    items.map(([Icon, label]) => (
      <li
        key={`${copy ? 'b' : 'a'}-${label}`}
        aria-hidden={copy || undefined}
        data-copy={copy || undefined}
        className="mr-3 flex shrink-0 items-center gap-2 rounded-full border bg-card py-1.5 pr-4 pl-1.5 text-sm shadow-xs"
      >
        <span className="inline-flex size-7 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
          <Icon className="size-3.5" />
        </span>
        {label}
      </li>
    ));
  return (
    <ul className="marquee" data-reverse={reverse || undefined}>
      {pills(false)}
      {pills(true)}
    </ul>
  );
}

/** "Made for": who uses Mentroo and what for, rolling past in two directions. */
export function UsesMarquee() {
  return (
    <div className="marquee-wrap space-y-3">
      <Row items={WHO} />
      <Row items={WHAT} reverse />
    </div>
  );
}
