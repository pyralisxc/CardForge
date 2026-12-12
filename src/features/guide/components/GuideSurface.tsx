"use client";

import { Check, ChevronUp, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { GuideOutline, findGuideAnchor, readGuideAnchorLabel, useGuideAnchor, useGuideText, useOpenMenuElsewhere, type Frame } from './GuideCoachMark';
import { targetCue, targetFallbackLabel, targetLead, type GuideTargetId } from '../model/guideTargets';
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

const dockedStyle = (dock: Dock) => ({ left: `clamp(0.75rem, ${dock.center}px, 100vw - 0.75rem)`, bottom: dock.bottom, transform: 'translateX(-50%)' });

/** The few words said beside the lit control: what to press there, or how to get there first. */
const useCueText = (step: GuideStep | undefined, anchor: ReturnType<typeof useGuideAnchor>): string | null => {
  const where = useGuideText(step?.where);
  if (!step) return null;
  const last = step.path?.[step.path.length - 1];
  // A narrow screen points at the menu that holds the control: say so in a few words.
  const first = anchor.matchedId && anchor.matchedId !== last
    ? step.path?.includes(anchor.matchedId)
      ? targetCue(anchor.matchedId)
      : targetLead(anchor.matchedId) ?? targetCue(anchor.matchedId) ?? `Open ${readGuideAnchorLabel(anchor.matchedId) ?? targetFallbackLabel(anchor.matchedId)} first.`
    : (anchor.matchedId ? targetCue(anchor.matchedId) : null);
  return anchor.visible ? first : where || null;
};

function CoachStep({ step, cue, done, onGoDeeper, onSkip, onList, onResume }: {
  step: GuideStep; cue: string | null; done: boolean;
  onGoDeeper?: () => void; onSkip?: () => void; onList: () => void; onResume?: () => void;
}) {
  const action = useGuideText(step.action);
  return <>
    <p className={styles.text}><strong>{step.title}</strong>{done ? <span className={styles.badge}> Done</span> : null}</p>
    {/* On a phone the short note is enough; the full sentence shows on wider screens. */}
    <p className={`${styles.text} ${step.path?.length && cue ? styles.detail : ''}`}>{action}</p>
    {step.why ? <p className={`${styles.why} ${styles.detail}`}>{step.why}</p> : null}
    {step.path?.length ? <p className={styles.note}>{cue}</p> : null}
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

/** Where the person put the Guide: null keeps it docked at the right of the free area. Height null fits the content. */
type PanelBox = { left: number; top: number; width: number; height: number | null };
const PANEL_KEY = 'cardforge-guide-panel:v1';
const PANEL_WIDTH = 336;
const PANEL_MIN = { width: 260, height: 160 };
const STRIP_HEIGHT = 48;
const readPanelBox = (): PanelBox | null => {
  try {
    const raw = JSON.parse(window.localStorage.getItem(PANEL_KEY) ?? 'null') as Partial<PanelBox> | null;
    if (!raw || ![raw.left, raw.top, raw.width].every((value) => typeof value === 'number' && Number.isFinite(value))) return null;
    return { left: raw.left!, top: raw.top!, width: raw.width!, height: typeof raw.height === 'number' && Number.isFinite(raw.height) ? raw.height : null };
  } catch { return null; }
};
const writePanelBox = (box: PanelBox | null) => {
  try { if (box) window.localStorage.setItem(PANEL_KEY, JSON.stringify(box)); else window.localStorage.removeItem(PANEL_KEY); } catch { /* best effort: the panel docks again next time */ }
};

/**
 * Where the panel sits on screen: the person's own place and size, kept inside the free area (so a toolbar, the rail
 * or a drawer never hides it), else docked at the top right of the free area.
 */
export const panelFrame = (box: PanelBox | null, area: { top: number; left: number; width: number; height: number }, contentHeight: number): Frame => {
  const margin = 12;
  const room = { width: Math.max(PANEL_MIN.width, area.width - area.left - margin * 2), height: Math.max(PANEL_MIN.height, area.height - area.top - margin * 2) };
  const width = Math.min(Math.max(box?.width ?? PANEL_WIDTH, PANEL_MIN.width), room.width);
  const height = Math.min(Math.max(box?.height ?? contentHeight, box?.height ? PANEL_MIN.height : 0), room.height);
  const left = box ? Math.min(Math.max(box.left, area.left + margin), area.width - width - margin) : area.width - width - margin;
  const top = box ? Math.min(Math.max(box.top, area.top + margin), area.height - Math.min(height, room.height) - margin) : area.top + margin;
  return { left: Math.round(left), top: Math.round(top), width: Math.round(width), height: Math.round(height) };
};

/**
 * The Guide panel: one place for the current guide, docked at the right of the free area. Drag its header to move it,
 * drag the corner (or use the arrow keys on it) to resize, double-click the header to dock it again, minimize it to the
 * chip in the bottom rail. On a phone it is a sheet along the bottom. While a control is lit, a short cue sits beside
 * the control itself; the panel folds to one line if it would cover the control.
 */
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
  const cue = useCueText(current, anchor);
  const currentDone = current ? guide.state.steps[current.id] === 'done' : false;
  const menuElsewhere = useOpenMenuElsewhere(spotlighting);

  const cardRef = useRef<HTMLElement>(null);
  const cueRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLSpanElement>(null);
  const insets = useOverlayInsetsVersion();
  const [box, setBox] = useState<PanelBox | null>(null);
  useEffect(() => { setBox(readPanelBox()); }, []);
  const [view, setView] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const measure = () => setView({ width: window.innerWidth, height: window.innerHeight });
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  const sheet = coarse && view.width > 0 && view.width < 640;
  const [contentHeight, setContentHeight] = useState(0);
  const [frameNow, setFrameNow] = useState<Frame | null>(null);
  const [cueAt, setCueAt] = useState<{ top: number; left: number } | null>(null);
  // Over the lit control the panel folds to one line: where it stays (its own place), moved to the other end, or out of sight.
  const [overlapping, setOverlapping] = useState<false | 'here' | 'moved' | 'hidden'>(false);
  const [expandedFor, setExpandedFor] = useState<string | null>(null);
  // The panel's own height follows its content (a longer step, the Learn list): measure it as it changes.
  useEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const observer = new ResizeObserver(() => { if (card.dataset.collapsed !== 'true') setContentHeight(card.offsetHeight); });
    observer.observe(card);
    return () => observer.disconnect();
  }, []);
  const frame = spotlighting ? anchor.frame : null;
  const settled = `${guide.stepId}:${listing}`;
  const collapsed = overlapping !== false && expandedFor !== settled;

  useLayoutEffect(() => {
    const card = cardRef.current;
    if (card && !collapsed) setContentHeight((previous) => Math.abs(previous - card.offsetHeight) > 1 ? card.offsetHeight : previous);
    const area = freeArea(hostRef.current?.parentElement);
    const next = sheet
      ? { left: 0, top: Math.max(area.top, area.height - Math.min(contentHeight || 240, Math.round(view.height * 0.45))), width: view.width, height: Math.min(contentHeight || 240, Math.round(view.height * 0.45)) }
      : panelFrame(box, area, contentHeight || 240);
    setFrameNow((previous) => previous && next.left === previous.left && next.top === previous.top && next.width === previous.width && next.height === previous.height ? previous : next);
    if (!frame) { setOverlapping(false); setCueAt(null); return; }
    const lit = [frame, ...anchor.extra];
    // The cue goes beside the control, clear of the lit places and of the panel.
    const cueBox = cueRef.current;
    const cueSize = cueBox ? { width: cueBox.offsetWidth, height: cueBox.offsetHeight } : { width: 240, height: 44 };
    const strip = { ...next, height: STRIP_HEIGHT };
    const covers = (candidate: Frame) => lit.some((place) => overlaps(candidate, place));
    const state = !covers(next) ? false
      : !covers(strip) ? 'here'
        : !covers({ ...strip, top: next.top < area.height / 2 ? area.height - STRIP_HEIGHT - 12 : area.top + 12 }) ? 'moved'
          : 'hidden';
    setOverlapping(state);
    const panelNow = state === false || !collapsed ? next : strip;
    const place = placePopover([...lit, panelNow], cueSize, area);
    setCueAt((previous) => previous && place && previous.top === place.top && previous.left === place.left ? previous : place);
  }, [frame, anchor.extra, settled, box, collapsed, insets, sheet, view, contentHeight, cue]);

  // Moving and resizing: pointer drags on the header and the corner grip, kept inside the free area.
  const drag = useRef<{ kind: 'move' | 'resize'; x: number; y: number; start: Frame } | null>(null);
  const startDrag = (kind: 'move' | 'resize') => (event: ReactPointerEvent<HTMLElement>) => {
    if (sheet || !frameNow || event.button !== 0) return;
    if (kind === 'move' && (event.target as Element).closest('button, a, input')) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { kind, x: event.clientX, y: event.clientY, start: frameNow };
  };
  const moveDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const active = drag.current;
    if (!active) return;
    const dx = event.clientX - active.x;
    const dy = event.clientY - active.y;
    const { start } = active;
    setBox(active.kind === 'move'
      ? { left: start.left + dx, top: start.top + dy, width: start.width, height: box?.height ?? null }
      // The grip sits at the bottom left: the right edge stays put while the left edge and the bottom follow the pointer.
      : { left: start.left + dx, top: start.top, width: start.width - dx, height: Math.max(PANEL_MIN.height, start.height + dy) });
  };
  const endDrag = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    if (frameNow) { const kept = { ...frameNow, height: box?.height ?? null }; setBox(kept); writePanelBox(kept); }
  };
  const resizeByKey = (event: ReactKeyboardEvent<HTMLElement>) => {
    if (!frameNow) return;
    const step = event.shiftKey ? 48 : 16;
    const keys: Record<string, readonly [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] };
    const change = keys[event.key];
    if (!change) return;
    event.preventDefault();
    const next = { left: frameNow.left - change[0], top: frameNow.top, width: frameNow.width + change[0], height: Math.max(PANEL_MIN.height, frameNow.height + change[1]) };
    setBox(next);
    writePanelBox(next);
  };
  const dock = () => { setBox(null); writePanelBox(null); };

  const hide = menuElsewhere || overlapping === 'hidden' && collapsed;
  const area = typeof window === 'undefined' ? null : freeArea(hostRef.current?.parentElement);
  const position = !frameNow ? { visibility: 'hidden' as const }
    : collapsed && overlapping === 'moved' && area
      ? { left: frameNow.left, width: frameNow.width, top: frameNow.top < area.height / 2 ? area.height - STRIP_HEIGHT - 12 : area.top + 12 }
      : { left: frameNow.left, top: frameNow.top, width: frameNow.width, ...(collapsed ? {} : {
        maxHeight: sheet ? Math.round(view.height * 0.45) : area ? Math.max(PANEL_MIN.height, area.height - frameNow.top - 12) : undefined,
        height: box?.height && !sheet ? frameNow.height : undefined,
      }) };
  const stepNumber = found ? steps.indexOf(found) + 1 : 0;
  return <><span ref={hostRef} hidden />{createPortal(<>
    {frame ? <GuideOutline frame={frame} extra={anchor.extra} /> : null}
    {frame && cue ? <div ref={cueRef} className={styles.cue} data-guide="cue" data-anchored={cueAt ? 'true' : undefined} aria-hidden="true"
      style={cueAt && !menuElsewhere ? { top: cueAt.top, left: cueAt.left } : { visibility: 'hidden' }}>{cue}</div> : null}
    <aside ref={cardRef} className={`${styles.card} ${styles.floating} ${styles.panel}`} aria-label="CardForge Guide" data-guide="panel"
      data-sheet={sheet ? 'true' : undefined} data-docked={box || sheet ? undefined : 'true'} data-collapsed={collapsed ? 'true' : undefined}
      style={hide ? { ...position, visibility: 'hidden' } : position}>
      {collapsed && current
        ? <button type="button" className={styles.strip} aria-expanded="false" onClick={() => setExpandedFor(settled)}>
          <span>{activeGuide.short} {stepNumber} of {steps.length}: {current.title}</span><ChevronUp aria-hidden="true" />
        </button>
        : null}
      {/* Folded, the body stays in the page (hidden), so it keeps its place and opens as it was. */}
      <div className={styles.panelBody} hidden={collapsed && Boolean(current)}>
        <div className={`${styles.header} ${sheet ? '' : styles.handle}`} onPointerDown={startDrag('move')} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
          onDoubleClick={(event) => { if (!(event.target as Element).closest('button')) dock(); }} title={sheet ? undefined : 'Drag to move. Double-click to dock it again.'}>
          <strong className={styles.title}>{listing ? 'Learn' : `${activeGuide.short} · ${doneCount(guide.state)} of ${steps.length}`}</strong>
          <Button type="button" size="icon" variant="ghost" aria-label="Minimize the Guide" onClick={guide.closePanel}><Minus aria-hidden="true" /></Button>
        </div>
        {back ? <button type="button" className={styles.link} onClick={guide.backFromDeeper}>{back}</button> : null}
        {finished && !listing ? <p className={styles.text} role="status"><Check aria-hidden="true" className={styles.doneIcon} /> <strong>Done: {finished.title}.</strong> <span className={styles.detail}>{finished.done}</span></p> : null}
        {listing
          ? <LearnPanel guide={guide} coarse={coarse} />
          : current
            ? <CoachStep step={current} cue={cue} done={currentDone}
              onGoDeeper={current.deeper && hasGuide(current.deeper.guide) ? () => guide.goDeeper(current.deeper!.guide, current.id) : undefined}
              onSkip={guide.state.steps[current.id] ? undefined : () => guide.skip(current.id)}
              onList={guide.showList}
              onResume={guide.chosen && nextStepId(guide.state) !== null && nextStepId(guide.state) !== current.id ? guide.resume : undefined} />
            : null}
      </div>
      {sheet || collapsed ? null : <button type="button" className={styles.grip} aria-label="Resize the Guide" title="Drag to resize. Arrow keys work too."
        onPointerDown={startDrag('resize')} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag} onKeyDown={resizeByKey}
        onDoubleClick={dock} />}
    </aside>
  </>, document.body)}</>;
}

/** Where a tip's control is on screen, while it is visible and uncovered; null otherwise. The control is not lit. */
function useControlFrame(id: GuideTargetId | undefined): Frame | null {
  const [frame, setFrame] = useState<Frame | null>(null);
  useEffect(() => {
    if (!id) { setFrame(null); return; }
    let raf = 0;
    const measure = () => {
      raf = 0;
      const box = findGuideAnchor(id)?.getBoundingClientRect();
      setFrame((current) => !box ? null
        : current && current.top === box.top && current.left === box.left && current.width === box.width && current.height === box.height
          ? current : { top: box.top, left: box.left, width: box.width, height: box.height });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
    measure();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
    };
  }, [id]);
  return frame;
}

/**
 * One tip: a sentence about a control in this place, worded for touch or pointer. It sits beside its control when
 * the control is on screen, else docks at the bottom of the surface. Got it retires it.
 */
function GuideTipCard({ guide }: { guide: GuideController }) {
  const coarse = useCoarsePointer();
  const hostRef = useRef<HTMLSpanElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const dock = useDock(hostRef);
  const tip = guide.tip;
  const control = useControlFrame(tip && 'anchor' in tip ? tip.anchor : undefined);
  const [beside, setBeside] = useState<{ top: number; left: number } | null>(null);
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!control || !card) { setBeside(null); return; }
    const place = placePopover([control], { width: card.offsetWidth, height: card.offsetHeight }, freeArea(hostRef.current?.parentElement));
    setBeside((previous) => previous && place && previous.top === place.top && previous.left === place.left ? previous : place);
  }, [control, tip?.id]);
  if (!tip) return null;
  return <><span ref={hostRef} hidden />{createPortal(<aside ref={cardRef} className={`${styles.card} ${styles.floating} ${styles.tip}`} aria-label="Tip" data-guide="tip" data-tip={tip.id} role="status"
    data-anchored={beside ? 'true' : undefined}
    style={beside ? { top: beside.top, left: beside.left } : dock ? dockedStyle(dock) : { visibility: 'hidden' }}>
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
