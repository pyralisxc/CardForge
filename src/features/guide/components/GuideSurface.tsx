"use client";

import { Check, ChevronUp, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type RefObject } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { GuideOutline, readGuideAnchorLabel, useGuideAnchor, useGuideText, useOpenMenuElsewhere, type Frame } from './GuideCoachMark';
import { targetCue, targetFallbackLabel, targetLead } from '../model/guideTargets';
import { GUIDES, getGuide, getGuideStep, getGuideSteps, hasGuide, stepForSet, type GuideStep } from '../model/guideDefinition';
import { backLabel, doneCount, guideFinished, nextStepId } from '../model/guideProgress';
import { GUIDE_CONTROLS, type GuidePlace } from '../model/guideTips';
import type { GuideController } from '../hooks/useGuide';
import { readOverlayInsets, useOverlayInsetsVersion } from '@/shared/overlaySafeZones';
import styles from './GuideSurface.module.css';

/**
 * Touch or pointer: tips and controls are worded for the way the person works. A coarse primary pointer or a
 * screen with no hover (phones, tablets) gets the touch wording, whatever the window width; a narrow desktop
 * window with a mouse keeps its keyboard and mouse tips.
 */
export const COARSE_QUERY = '(pointer: coarse), (hover: none)';
const useCoarsePointer = (): boolean => useSyncExternalStore(
  (change) => { const query = window.matchMedia(COARSE_QUERY); query.addEventListener('change', change); return () => query.removeEventListener('change', change); },
  () => window.matchMedia(COARSE_QUERY).matches,
  () => false,
);

function GuideWelcome({ guide }: { guide: GuideController }) {
  return <aside className={styles.card} aria-label="Welcome to your Desk" data-guide="welcome">
    <strong className={styles.title}>Welcome to your Desk</strong>
    <p className={`${styles.text} ${styles.welcomeBody}`}>Make a Set, change its cards and export it in about 5 minutes. Start blank or from a starter. No account needed.</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={guide.start}>Start Quick Start</Button>
      <Button type="button" size="sm" variant="outline" onClick={guide.declineWelcome}>I&apos;ll explore</Button>
    </div>
  </aside>;
}

/**
 * Where the card sits while a control is lit: beside the first (main) frame, trying below, above, right,
 * then left, then the far screen edge and the corners. The first place that fits the screen and covers none of
 * the lit frames wins. Null means there
 * is no such place, and the card docks at the bottom of the surface instead (as a strip if even that covers one).
 */
export const placePopover = (frames: readonly Frame[], size: { width: number; height: number }, view: { width: number; height: number; top?: number; left?: number }): { top: number; left: number } | null => {
  const [frame] = frames;
  if (!frame) return null;
  const margin = 12;
  const gap = 18;
  // The free area: the screen less the overlay safe zones (toolbars, rails, drawers) when they are given.
  const minTop = (view.top ?? 0) + margin;
  const minLeft = (view.left ?? 0) + margin;
  const maxTop = view.height - size.height - margin;
  const maxLeft = view.width - size.width - margin;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
  const centeredLeft = clamp(frame.left + frame.width / 2 - size.width / 2, minLeft, maxLeft);
  const centeredTop = clamp(frame.top + frame.height / 2 - size.height / 2, minTop, maxTop);
  const middle = ((view.top ?? 0) + view.height) / 2;
  const candidates = [
    { top: frame.top + frame.height + gap, left: centeredLeft },
    { top: frame.top - gap - size.height, left: centeredLeft },
    { top: centeredTop, left: frame.left + frame.width + gap },
    { top: centeredTop, left: frame.left - gap - size.width },
    // Nothing fits right beside it: the screen edge farthest from the control, then the corners, still clear of every lit place.
    { top: frame.top + frame.height / 2 < middle ? maxTop : minTop, left: centeredLeft },
    { top: maxTop, left: minLeft },
    { top: maxTop, left: maxLeft },
    { top: minTop, left: maxLeft },
    { top: minTop, left: minLeft },
  ];
  const fits = (box: { top: number; left: number }) => box.top >= minTop && box.left >= minLeft && box.top <= maxTop && box.left <= maxLeft;
  return candidates.find((box) => fits(box) && frames.every((lit) => !overlaps({ ...box, ...size }, lit))) ?? null;
};

/** Two boxes touch or come within 8px of each other. */
export const overlaps = (box: Frame, lit: Frame): boolean =>
  !(box.left + box.width + 8 <= lit.left || box.left >= lit.left + lit.width + 8 || box.top + box.height + 8 <= lit.top || box.top >= lit.top + lit.height + 8);

/**
 * The free area a Guide card may use: the screen less the overlay safe zones (rails, toolbars, the zoom strip,
 * the status row, an open drawer). Zones that contain the card's own surface (a tool drawer it lives in) don't count.
 */
const freeArea = (host: Element | null | undefined) => {
  const insets = readOverlayInsets(host);
  return { top: insets.top, left: insets.left, width: window.innerWidth - insets.right, height: window.innerHeight - insets.bottom };
};

type Dock = { center: number; bottom: number };
/**
 * With no control to sit beside, a Guide card docks at the bottom centre of the surface it belongs to, kept above
 * the status row and a phone's bottom bar. Cards are drawn at the page root so they are never clipped by, or stacked
 * under, the surface they describe; the hidden host marks which surface that is.
 */
function useDock(hostRef: RefObject<HTMLSpanElement | null>): Dock | null {
  const [dock, setDock] = useState<Dock | null>(null);
  const insets = useOverlayInsetsVersion();
  useEffect(() => {
    const measure = () => {
      const surface = hostRef.current?.parentElement;
      const host = surface?.getBoundingClientRect();
      if (!host) return;
      const area = freeArea(surface);
      const floor = Math.min(host.bottom, area.height);
      // Centred on the surface's part of the free area, so a drawer or the rail never pushes it under themselves.
      const left = Math.max(host.left, area.left);
      const right = Math.min(host.right, area.width);
      const center = right > left ? (left + right) / 2 : host.left + host.width / 2;
      const next = { center: Math.round(center), bottom: Math.max(8, window.innerHeight - floor + 12) };
      setDock((previous) => previous && previous.center === next.center && previous.bottom === next.bottom ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, [hostRef, insets]);
  return dock;
}

/** The docked box as it would sit on screen, for checking it against the lit control. */
const dockedFrame = (dock: Dock, size: { width: number; height: number }): Frame => {
  const left = Math.max(12, Math.min(dock.center - size.width / 2, window.innerWidth - size.width - 12));
  return { left, top: window.innerHeight - dock.bottom - size.height, width: size.width, height: size.height };
};
const dockedStyle = (dock: Dock) => ({ left: `clamp(0.75rem, ${dock.center}px, 100vw - 0.75rem)`, bottom: dock.bottom, transform: 'translateX(-50%)' });

function CoachStep({ step, anchor, done, onGoDeeper, onSkip, onList, onResume }: {
  step: GuideStep; anchor: ReturnType<typeof useGuideAnchor>; done: boolean;
  onGoDeeper?: () => void; onSkip?: () => void; onList: () => void; onResume?: () => void;
}) {
  const action = useGuideText(step.action);
  const where = useGuideText(step.where);
  const last = step.path?.[step.path.length - 1];
  // A narrow screen points at the menu that holds the control: say so in a few words.
  const first = anchor.matchedId && anchor.matchedId !== last
    ? step.path?.includes(anchor.matchedId)
      ? targetCue(anchor.matchedId)
      : targetLead(anchor.matchedId) ?? targetCue(anchor.matchedId) ?? `Open ${readGuideAnchorLabel(anchor.matchedId) ?? targetFallbackLabel(anchor.matchedId)} first.`
    : (anchor.matchedId ? targetCue(anchor.matchedId) : null);
  return <>
    <p className={styles.text}><strong>{step.title}</strong>{done ? <span className={styles.badge}> Done</span> : null}</p>
    {/* On a phone the short note beside the lit control is enough; the full sentence shows on wider screens. */}
    <p className={`${styles.text} ${step.path?.length && (anchor.visible ? first : where) ? styles.detail : ''}`}>{action}</p>
    {step.why ? <p className={`${styles.why} ${styles.detail}`}>{step.why}</p> : null}
    {step.path?.length ? <p className={styles.note}>{anchor.visible ? first : where}</p> : null}
    {step.href ? <p className={styles.note}><Link className={styles.link} href={step.href}>{step.hrefLabel ?? 'Open'}</Link></p> : null}
    <div className={styles.actions}>
      {onResume ? <Button type="button" size="sm" onClick={onResume}>Continue</Button> : null}
      <Button type="button" size="sm" variant="ghost" onClick={onList}>Learn</Button>
      {onSkip ? <Button type="button" size="sm" variant="ghost" onClick={onSkip}>Skip</Button> : null}
      {onGoDeeper ? <button type="button" className={styles.link} onClick={onGoDeeper}>Go deeper</button> : null}
    </div>
  </>;
}

const PLACE_HEADING: Record<GuidePlace, string> = {
  desk: 'Controls on the Desk', set: 'Controls in your Set', card: 'Controls on a card',
  design: 'Controls in Design', generate: 'Controls in Generate', export: 'Controls in Export',
};

/**
 * Learn: everything the Guide offers in one place. The current guide's steps (each row goes to that step),
 * the controls for where the person is, the other guides, and Replay tips.
 */
function LearnPanel({ guide, coarse }: { guide: GuideController; coarse: boolean }) {
  const activeGuide = getGuide(guide.state.current);
  const steps = getGuideSteps(activeGuide.id);
  const currentId = nextStepId(guide.state);
  const others = GUIDES.filter((entry) => entry.id !== activeGuide.id);
  // The finish card offers the next guide not yet finished, in the order the guides are listed.
  const nextGuide = [...GUIDES.slice(GUIDES.indexOf(activeGuide) + 1), ...GUIDES.slice(0, GUIDES.indexOf(activeGuide))].find((entry) => !guideFinished(guide.state, entry.id));
  const place = guide.place ?? 'desk';
  return <>
    {currentId === null ? <div className={styles.finish} role="status">
      <p className={styles.text}><strong>You finished {activeGuide.short}.</strong> Pick any step to see it again.</p>
      {nextGuide ? <Button type="button" size="sm" onClick={() => guide.select(nextGuide.id)}>Next: {nextGuide.title}</Button> : null}
    </div> : null}
    <p className={styles.section}>{activeGuide.title}</p>
    <ol className={styles.steps} aria-label={activeGuide.title}>
      {steps.map((step) => {
        const status = guide.state.steps[step.id];
        return <li key={step.id} data-current={step.id === currentId} data-status={status ?? 'open'}>
          <button type="button" className={styles.row} aria-current={step.id === currentId ? 'step' : undefined} onClick={() => guide.goTo(step.id)}>
            <span className={styles.mark} aria-hidden="true">{status === 'done' ? <Check /> : status === 'skipped' ? <X /> : null}</span>
            <span>{step.title}{status === 'skipped' ? <span className="sr-only"> (skipped)</span> : null}{status === 'done' ? <span className="sr-only"> (done)</span> : null}</span>
          </button>
        </li>;
      })}
    </ol>
    <div className={styles.actions}>
      {currentId !== null ? <Button type="button" size="sm" onClick={guide.resume}>Continue</Button> : null}
      <Button type="button" size="sm" variant="ghost" onClick={guide.restart}>Restart Guide</Button>
    </div>
    <section aria-label={PLACE_HEADING[place]}>
      <p className={styles.section}>{PLACE_HEADING[place]}</p>
      <dl className={styles.controls}>
        {GUIDE_CONTROLS[place].filter((control) => !coarse || control.touch).map((control) => {
          const used = control.tip ? guide.state.tips[control.tip] === 'used' : false;
          return <div key={control.label} data-used={used || undefined}>
            <dt><span className={styles.mark} aria-hidden="true">{used ? <Check /> : null}</span>{control.label}{used ? <span className="sr-only"> (used)</span> : null}</dt>
            <dd>{coarse ? control.touch : control.pointer}</dd>
          </div>;
        })}
      </dl>
    </section>
    <div className={styles.picker} role="group" aria-label="More guides">
      {others.map((entry) => <button key={entry.id} type="button" onClick={() => guide.select(entry.id)}>
        {entry.title}{guideFinished(guide.state, entry.id) ? <span className="sr-only"> (finished)</span> : ` · ${doneCount(guide.state, entry.id)} of ${entry.stepIds.length}`}
      </button>)}
    </div>
    <div className={styles.actions}>
      <button type="button" className={styles.quiet} onClick={guide.replayTips}>Replay tips</button>
    </div>
  </>;
}

function GuidePanel({ guide }: { guide: GuideController }) {
  const coarse = useCoarsePointer();
  const activeGuide = getGuide(guide.state.current);
  const steps = getGuideSteps(activeGuide.id);
  const back = backLabel(guide.state, (id) => getGuide(id).short);
  const found = steps.find((step) => step.id === guide.stepId);
  const current = found ? stepForSet(found, guide.setEmpty) : undefined;
  const finished = guide.justDone ? getGuideStep(guide.justDone) : undefined;
  const listing = guide.listOpen || !current;
  // The spotlight follows the step on its own and never presses anything. Escape hides it.
  const spotlighting = !listing && current !== undefined;
  const anchor = useGuideAnchor(current?.path, spotlighting, current?.prefer, current?.also);
  const currentDone = current ? guide.state.steps[current.id] === 'done' : false;
  const menuElsewhere = useOpenMenuElsewhere(spotlighting);

  const cardRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLSpanElement>(null);
  const dock = useDock(hostRef);
  const insets = useOverlayInsetsVersion();
  const [placement, setPlacement] = useState<{ top: number; left: number } | null>(null);
  const [stripTop, setStripTop] = useState(12);
  // Docked over the lit control: the card folds to one line that opens on tap, so the control stays pressable.
  // Where the folded strip goes: the bottom dock, the top of the screen if a lit control sits at the bottom, else out of sight.
  const [overlapping, setOverlapping] = useState<false | 'bottom' | 'top' | 'hidden'>(false);
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  const fullSize = useRef<{ width: number; height: number } | null>(null);
  const frame = spotlighting ? anchor.frame : null;
  const settled = `${guide.stepId}:${listing}`;
  const collapsed = overlapping !== false && expandedFor !== settled;
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!frame || !card) { setPlacement(null); setOverlapping(false); return; }
    // Folded, the card is shorter than it would be open: keep checking with its open size.
    const size = collapsed && fullSize.current ? fullSize.current : { width: card.offsetWidth, height: card.offsetHeight };
    if (!collapsed) fullSize.current = size;
    const lit = [frame, ...anchor.extra];
    const area = freeArea(hostRef.current?.parentElement);
    const next = placePopover(lit, size, area);
    setPlacement((previous) => previous && next && previous.top === next.top && previous.left === next.left ? previous : next);
    if (next || !dock || !lit.some((box) => overlaps(dockedFrame(dock, size), box))) { setOverlapping(false); return; }
    const strip = { width: size.width, height: 48 };
    const bottom = dockedFrame(dock, strip);
    const top = { ...bottom, top: area.top + 12 };
    setStripTop(area.top + 12);
    setOverlapping(!lit.some((box) => overlaps(bottom, box)) ? 'bottom' : !lit.some((box) => overlaps(top, box)) ? 'top' : 'hidden');
  }, [frame, anchor.extra, settled, dock, collapsed, insets]);

  const docked = dock ? dockedStyle(dock) : null;
  const position = placement ? { top: placement.top, left: placement.left, bottom: 'auto' }
    : !docked ? { visibility: 'hidden' as const }
      : collapsed && overlapping === 'top' ? { ...docked, top: stripTop, bottom: 'auto' }
        : collapsed && overlapping === 'hidden' ? { ...docked, visibility: 'hidden' as const }
          : docked;
  const stepNumber = found ? steps.indexOf(found) + 1 : 0;
  return <><span ref={hostRef} hidden />{createPortal(<aside ref={cardRef} className={`${styles.card} ${styles.floating}`} aria-label="CardForge Guide" data-guide="panel"
    data-anchored={placement ? 'true' : undefined} data-collapsed={collapsed ? 'true' : undefined}
    style={menuElsewhere ? { ...position, visibility: 'hidden' } : position}>
    {frame ? <GuideOutline frame={frame} extra={anchor.extra} /> : null}
    {collapsed && current
      ? <button type="button" className={styles.strip} aria-expanded="false" onClick={() => setExpandedFor(settled)}>
        <span>{activeGuide.short} {stepNumber} of {steps.length}: {current.title}</span><ChevronUp aria-hidden="true" />
      </button>
      : null}
    {/* Folded, the body stays in the page (hidden), so it keeps its place and opens as it was. */}
    <div hidden={collapsed && Boolean(current)}>
        <div className={styles.header}>
          <strong className={styles.title}>{listing ? 'Learn' : `${activeGuide.short} · ${doneCount(guide.state)} of ${steps.length}`}</strong>
          <Button type="button" size="icon" variant="ghost" aria-label="Minimize the Guide" onClick={guide.closePanel}><Minus aria-hidden="true" /></Button>
        </div>
        {back ? <button type="button" className={styles.link} onClick={guide.backFromDeeper}>{back}</button> : null}
        {finished && !listing ? <p className={styles.text} role="status"><Check aria-hidden="true" className={styles.doneIcon} /> <strong>Done: {finished.title}.</strong> <span className={styles.detail}>{finished.done}</span></p> : null}
        {listing
          ? <LearnPanel guide={guide} coarse={coarse} />
          : current
            ? <CoachStep step={current} anchor={anchor} done={currentDone}
              onGoDeeper={current.deeper && hasGuide(current.deeper.guide) ? () => guide.goDeeper(current.deeper!.guide, current.id) : undefined}
              onSkip={guide.state.steps[current.id] ? undefined : () => guide.skip(current.id)}
              onList={guide.showList}
              onResume={guide.chosen && nextStepId(guide.state) !== null && nextStepId(guide.state) !== current.id ? guide.resume : undefined} />
            : null}
    </div>
  </aside>, document.body)}</>;
}

/** One tip: a sentence about a control in this place, worded for touch or pointer. Got it retires it. */
function GuideTipCard({ guide }: { guide: GuideController }) {
  const coarse = useCoarsePointer();
  const hostRef = useRef<HTMLSpanElement>(null);
  const dock = useDock(hostRef);
  const tip = guide.tip;
  if (!tip) return null;
  return <><span ref={hostRef} hidden />{createPortal(<aside className={`${styles.card} ${styles.floating} ${styles.tip}`} aria-label="Tip" data-guide="tip" data-tip={tip.id} role="status"
    style={dock ? dockedStyle(dock) : { visibility: 'hidden' }}>
    <p className={styles.tipText}>{coarse ? tip.touch : tip.pointer}</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={guide.dismissTip}>Got it</Button>
      <Button type="button" size="sm" variant="ghost" onClick={guide.openLearn}>More controls</Button>
    </div>
  </aside>, document.body)}</>;
}

/** The Guide's single on-Desk presence: the invitation on an empty Desk, else the panel when open, else at most one tip. */
export function GuideSurface({ guide }: { guide: GuideController }) {
  if (guide.welcomeVisible) return <GuideWelcome guide={guide} />;
  if (guide.panelOpen) return <GuidePanel guide={guide} />;
  if (guide.tip) return <GuideTipCard guide={guide} />;
  return null;
}
