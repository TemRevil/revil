import { useState, useEffect, useRef, type ReactNode } from 'react';
import { motion, useAnimationControls, useReducedMotion } from 'motion/react';
import { whenFramesFlow } from '../lib/idle';
import ErrorBoundary from '../ui/ErrorBoundary';

// Fallback for the section-level error boundary. A failed lazy-chunk fetch (e.g.
// a returning user on a stale index.html after a redeploy) would otherwise blank
// the whole SPA; this keeps it recoverable with a one-tap reload.
export const sectionErrorFallback = (
  <div style={{
    position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24, textAlign: 'center',
    color: 'var(--text-primary)', zIndex: 1,
  }}>
    <p style={{ margin: 0, fontWeight: 600 }}>Something went wrong loading this section.</p>
    <button
      onClick={() => window.location.reload()}
      style={{
        padding: '10px 20px', borderRadius: 12, border: '1px solid var(--section-border)',
        background: 'var(--card-bg)', color: 'var(--text-primary)', cursor: 'pointer', fontWeight: 600,
      }}
    >
      Reload
    </button>
  </div>
);

export type Section = 'home' | 'stack' | 'projects' | 'secret' | 'dashboard' | 'view_link';

// Sections that live together in the phone single-scroll page (view_link is a home variant).
export const PUBLIC_SCROLL_SECTIONS: Section[] = ['home', 'stack', 'projects', 'view_link'];

// 'view_link' is where a share link lands, and it draws the identical hero as 'home' -
// one view under two labels. The switcher keys off this instead of the raw section, so
// moving between them doesn't tear the hero down and build it again.
export const viewKey = (s: Section): Section => (s === 'view_link' ? 'home' : s);
export const sameView = (a: Section, b: Section): boolean => viewKey(a) === viewKey(b);

// Each public section has its own address: the page's path (the root, or a share link's)
// with #stack or #projects, or no hash for home. Moving between sections adds a history
// entry, so Back returns to the section before and a section can be linked to.
const SECTION_HASH: Partial<Record<Section, string>> = { stack: '#stack', projects: '#projects' };
export const isPublic = (s: Section) => PUBLIC_SCROLL_SECTIONS.includes(s);
/** The public section an address points at (its hash, else home or the share link). */
export function sectionAt(loc: Location): Section {
  const hash = loc.hash.toLowerCase();
  if (hash === '#stack') return 'stack';
  if (hash === '#projects') return 'projects';
  return loc.pathname.replace(/\/$/, '') !== '' ? 'view_link' : 'home';
}
let started: Section | undefined;
/**
 * Where this visit starts, read once: the dashboard the admin left (remembered on this
 * device; it has no address), else the section in the address, else home - or the share
 * link, which draws the same hero.
 */
export function startSection(): Section {
  if (started) return started;
  started = sectionAt(window.location);
  try {
    if (localStorage.getItem('revil_section') === 'dashboard') started = 'dashboard';
  } catch { /* storage blocked: follow the address */ }
  return started;
}
// Read as the app's code loads, before anything can change the storage or the address.
if (typeof window !== 'undefined') startSection();
export const noSubscribe = () => () => { };
/** The address of a public section, on this page's path. */
const addressOf = (s: Section) => window.location.pathname + window.location.search + (SECTION_HASH[viewKey(s)] ?? '');
/** Adds (or, for a correction, replaces) the history entry for a public section. */
export function showAddress(s: Section, replace = false) {
  const next = addressOf(s);
  if (next === window.location.pathname + window.location.search + window.location.hash) return;
  if (replace) window.history.replaceState(window.history.state, '', next);
  else window.history.pushState(window.history.state, '', next);
}

// How the desktop switcher slides a section in and out: direction ±1 is down/up, ±2 sideways
// (the secret page). Fixes #4: prevents unintended yellow page UI rotation on transitions.
const SECTION_VARIANTS = {
  enter: (direction: number) => {
    if (Math.abs(direction) === 2) {
      return { x: direction === 2 ? '100%' : '-100%', y: 0, opacity: 1, scale: 1 };
    }
    return { y: direction > 0 ? '100vh' : '-100vh', x: 0, opacity: 1, scale: 0.95 };
  },
  center: { x: 0, y: 0, opacity: 1, scale: 1 },
  exit: (direction: number) => {
    if (Math.abs(direction) === 2) {
      return { x: direction === 2 ? '-100%' : '100%', y: 0, opacity: 1, scale: 1 };
    }
    return { y: direction < 0 ? '100vh' : '-100vh', x: 0, opacity: 1, scale: 0.95 };
  },
};
const SECTION_TRANSITION = {
  x: { type: 'spring', stiffness: 300, damping: 30 },
  y: { type: 'spring', stiffness: 300, damping: 30 },
  opacity: { duration: 0.2 },
  scale: { duration: 0.3 },
} as const;
// Reduced motion: the sections don't travel, they cross-fade.
const SECTION_FADE = {
  enter: () => ({ x: 0, y: 0, opacity: 0, scale: 1 }),
  center: { x: 0, y: 0, opacity: 1, scale: 1 },
  exit: () => ({ x: 0, y: 0, opacity: 0, scale: 1 }),
};
const FADE_TRANSITION = { duration: 0.2, ease: 'easeInOut' } as const;
export const useSectionMotion = () => {
  const reduced = useReducedMotion();
  return reduced ? { variants: SECTION_FADE, transition: FADE_TRANSITION } : { variants: SECTION_VARIANTS, transition: SECTION_TRANSITION };
};
// The three that actually stack in the scroll page, in order.
export const MOBILE_STACK: Exclude<Section, 'secret' | 'dashboard' | 'view_link'>[] = ['home', 'stack', 'projects'];

// Desktop keeps these three built once they have been (the hero, Stack and Projects), and
// builds Stack and Projects ahead of time, so moving between them never waits on a build,
// a Firestore read or an image. Secret and Dashboard come and go with the switcher.
export type KeptSection = (typeof MOBILE_STACK)[number];
export const isKept = (s: Section): s is KeptSection => (MOBILE_STACK as Section[]).includes(s);

/**
 * A section slid in and out by hand with the switcher's motion, never torn down: building
 * the hero again replayed the whole brush entrance and rebuilt the boil (~0.3s frozen,
 * then 1-2s at 10-20fps), and building Stack or Projects again read Firestore and loaded
 * every image again. Away, it is parked off screen, inert, and not painted.
 */
export function KeptView({ id, shown, direction, instant, jump, children }: {
  id: string;
  shown: boolean;
  direction: number;
  /** Shown at the page's first draw: no slide in. */
  instant: boolean;
  /** The page is opening on another section than the prerendered one: no slide, it is just there. */
  jump: boolean;
  children: ReactNode;
}) {
  const { variants, transition } = useSectionMotion();
  const controls = useAnimationControls();
  const box = useRef<HTMLDivElement>(null);
  const [parked, setParked] = useState(!shown);
  if (shown && parked) setParked(false);
  if (!shown && jump && !parked) setParked(true);
  const first = useRef(true);
  useEffect(() => {
    const isFirst = first.current;
    first.current = false;
    // The slide starts once frames flow again: the switch is a long task, and a slide
    // started with it ran out its clock while no frame was drawn, so the page jumped.
    if (shown) {
      if (isFirst && instant) return;
      if (jump) { controls.set(variants.center); return; }
      if (!isFirst) controls.set(variants.enter(direction));
      return whenFramesFlow(() => void controls.start(variants.center));
    }
    if (isFirst) return;
    if (jump) {
      controls.set(variants.exit(direction));
      if (box.current) box.current.scrollTop = 0;
      return;
    }
    let live = true;
    // Parked back at the top, as a rebuilt section was: the wheel/swipe paging reads the
    // scroll position, and a section left at its bottom would page straight past.
    const stopWaiting = whenFramesFlow(() => void controls.start(variants.exit(direction)).then(() => {
      if (!live) return;
      setParked(true);
      if (box.current) box.current.scrollTop = 0;
    }));
    return () => { live = false; stopWaiting(); };
    // direction is read as it stands when `shown` changes, like the switcher's custom prop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);
  return (
    <motion.div
      ref={box}
      id={id}
      initial={shown ? (instant ? false : variants.enter(direction)) : variants.exit(1)}
      animate={controls}
      transition={transition}
      aria-hidden={!shown || undefined}
      inert={!shown}
      style={parked ? { visibility: 'hidden' } : undefined}
      className="absolute inset-0 w-full h-full overflow-y-auto custom-scrollbar isolate"
    >
      <ErrorBoundary fallback={sectionErrorFallback}>
        {children}
      </ErrorBoundary>
    </motion.div>
  );
}
