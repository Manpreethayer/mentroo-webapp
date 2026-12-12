import {
  BookOpen,
  Brain,
  GraduationCap,
  Layers,
  type LucideIcon,
  Network,
  Play,
  Presentation,
  Users,
  Video,
} from 'lucide-react';

/** The landing page's deep-dive sections, by id (see components/landing/sections.tsx). */
export type FeatureId = 'start' | 'call' | 'present' | 'read' | 'replay' | 'flashcards';

export interface Audience {
  slug: string;
  /** Short name, for links and cards. */
  name: string;
  icon: LucideIcon;
  /** The card on the home page. */
  card: string;
  /** Search result title and description. */
  metaTitle: string;
  metaDescription: string;
  /** The headline, with `highlight` drawn over with the lime marker. */
  headline: string;
  highlight: string;
  intro: string;
  uses: { icon: LucideIcon; title: string; body: string }[];
  features: FeatureId[];
  faq: { q: string; a: string }[];
}

/**
 * Who Mentroo is for, one page each (/for/<slug>). The home page speaks to everyone who explains
 * things; these speak to one group at a time, for links, ads and search.
 */
export const AUDIENCES: Audience[] = [
  {
    slug: 'tutors',
    name: 'Tutors',
    icon: GraduationCap,
    card: 'Work through problems side by side, and send every lesson home as a recording.',
    metaTitle: 'Online tutoring whiteboard with video call and recording',
    metaDescription:
      'Tutor online on one board with the call built in. Work through problems together, read the textbook together, and record every lesson for your student to watch again.',
    headline: 'Tutor online like you’re sitting side by side.',
    highlight: 'side by side',
    intro:
      'Work through problems on one board while you talk. Record the lesson so your student can watch it again the night before the exam.',
    uses: [
      {
        icon: Brain,
        title: 'Work it out together',
        body: 'You both draw on the same board, with a pen, a mouse or a finger, while you talk it through.',
      },
      {
        icon: Play,
        title: 'Lessons they can rewatch',
        body: 'Record the lesson. Your student watches the board fill in again while hearing your explanation.',
      },
      {
        icon: BookOpen,
        title: 'Go through the textbook',
        body: 'Open the PDF together, follow your page, and highlight the parts that will come up.',
      },
    ],
    features: ['call', 'replay', 'read'],
    faq: [
      {
        q: 'Do my students need an account?',
        a: 'No. They open your link and type their name. You need an account to share a board.',
      },
      {
        q: 'Can I use a tablet and a stylus?',
        a: 'Yes. Mentroo runs in the browser, on a computer or a tablet, and draws with a stylus, a mouse or your finger.',
      },
      {
        q: 'Can my student watch the lesson again?',
        a: 'Yes. Record the session, and everyone on the board can watch it again: the board fills in, in order, with your voice in sync.',
      },
    ],
  },
  {
    slug: 'study-groups',
    name: 'Study groups',
    icon: Users,
    card: 'Read the same PDF, explain it to each other, and turn highlights into flashcards.',
    metaTitle: 'Study together online: shared PDFs, whiteboard and flashcards',
    metaDescription:
      'Read the same PDF together on a call, explain it on a shared whiteboard, and turn your highlights into flashcards for review.',
    headline: 'Study together, even when you’re apart.',
    highlight: 'together',
    intro:
      'Read the same PDF on a call, explain the hard parts on the board, and leave with flashcards made from what you highlighted.',
    uses: [
      {
        icon: BookOpen,
        title: 'Read the same page',
        body: 'Open a PDF together and follow whoever is leading, or wander off and catch up with Follow.',
      },
      {
        icon: Presentation,
        title: 'Explain it to each other',
        body: 'Draw it out on the board while you talk. Teaching it is the fastest way to learn it.',
      },
      {
        icon: Layers,
        title: 'Review with flashcards',
        body: 'Turn what you highlight into cards. They come back when it’s time to go over them again.',
      },
    ],
    features: ['read', 'call', 'flashcards'],
    faq: [
      {
        q: 'Does everyone need an account?',
        a: 'Only the person who shares the board or PDF. Everyone else opens the link and types a name.',
      },
      {
        q: 'Are my notes and flashcards shared?',
        a: 'No. Highlights and bookmarks can be shared with the group, but your notes and flashcards are only yours.',
      },
      {
        q: 'Can I study offline?',
        a: 'Yes. PDFs and boards kept on your device open without internet, and your flashcards come with them.',
      },
    ],
  },
  {
    slug: 'interviews',
    name: 'Interviews',
    icon: Network,
    card: 'See how candidates think: sketch systems on the board while you talk.',
    metaTitle: 'Whiteboard interviews with the video call built in',
    metaDescription:
      'Run system design and whiteboard interviews in one tab: the board, the call and an optional recording for the rest of the panel.',
    headline: 'Interviews where you see how people think.',
    highlight: 'how people think',
    intro:
      'Sketch systems and walk through problems on one board, with the call right beside it. Candidates join from a link, with nothing to install.',
    uses: [
      {
        icon: Network,
        title: 'System design, drawn live',
        body: 'Boxes, arrows and notes on a board that both of you can draw on, with everyone’s cursor visible.',
      },
      {
        icon: Video,
        title: 'One tab for everything',
        body: 'The call sits next to the board, so nobody shares a screen or loses the thread switching apps.',
      },
      {
        icon: Play,
        title: 'Share it with the panel',
        body: 'Record the interview, with the candidate’s knowledge, so colleagues on the board can watch the reasoning later.',
      },
    ],
    features: ['call', 'replay', 'present'],
    faq: [
      {
        q: 'Does the candidate need to install anything?',
        a: 'No. They open the link in their browser, type their name and allow the camera and microphone.',
      },
      {
        q: 'Does the candidate know when we record?',
        a: 'Yes. Everyone on the board sees when recording starts, and a recording badge stays visible while it runs.',
      },
      {
        q: 'Can I stop old links from working?',
        a: 'Yes. Reset the invite link after the interview and earlier copies stop working.',
      },
    ],
  },
  {
    slug: 'teams',
    name: 'Teams',
    icon: Presentation,
    card: 'Design reviews and planning on one board, recorded for whoever missed it.',
    metaTitle: 'Whiteboard meetings with the call built in, for teams',
    metaDescription:
      'Run design reviews, planning and retros on one board with the call built in. Present frame by frame, and record it for whoever missed the meeting.',
    headline: 'Work it out on the board, not in a thread.',
    highlight: 'on the board',
    intro:
      'Design reviews, planning and retros on one board with the call built in. Present it frame by frame, and record it for whoever couldn’t make it.',
    uses: [
      {
        icon: Presentation,
        title: 'Present from the board',
        body: 'Frames become slides. Everyone follows along, sized to their own screen.',
      },
      {
        icon: Brain,
        title: 'Think out loud together',
        body: 'Live cursors, the laser pointer and Follow keep everyone on the same part of the board.',
      },
      {
        icon: Play,
        title: 'Catch up later',
        body: 'Missed the meeting? Watch the recording and see the board come together while you hear the discussion.',
      },
    ],
    features: ['present', 'call', 'replay'],
    faq: [
      {
        q: 'Do guests need an account?',
        a: 'No. Anyone with your link can join by typing a name. You choose whether they can draw or only watch.',
      },
      {
        q: 'How many people can join?',
        a: 'You can invite a group. Everyone hears everyone, and each person sees up to six cameras at a time, which keeps the call light.',
      },
      {
        q: 'Can I export the board?',
        a: 'Yes. Save any board as a PNG or SVG to drop into a doc or a ticket.',
      },
    ],
  },
];

export function audience(slug: string) {
  return AUDIENCES.find((a) => a.slug === slug) ?? null;
}
