"use client";

import { Check, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Button } from '@/components/ui/button';
import { GuideOutline, readGuideAnchorLabel, useGuideAnchor, useGuideText, type Frame } from './GuideCoachMark';
import { targetCue, targetFallbackLabel } from '../model/guideTargets';
import { GUIDES, getGuide, getGuideStep, getGuideSteps, hasGuide, type GuideStep } from '../model/guideDefinition';
import { backLabel, doneCount, nextStepId } from '../model/guideProgress';
import type { GuideController } from '../hooks/useGuide';
import styles from './GuideSurface.module.css';

function GuideWelcome({ guide }: { guide: GuideController }) {
  return <aside className={styles.card} aria-label="Welcome to your Desk" data-guide="welcome">
    <strong className={styles.title}>Welcome to your Desk</strong>
    <p className={`${styles.text} ${styles.welcomeBody}`}>Make your first Set from a starter deck in about 5 minutes. No account needed.</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={guide.start}>Start the Guide</Button>
      <Button type="button" size="sm" variant="outline" onClick={guide.declineWelcome}>I&apos;ll explore</Button>
    </div>
  </aside>;
}

/**
 * Where the popover sits while a control is spotlighted: beside the first (main) frame, trying below,
 * above, right, then left, then the free top or bottom edge. The first place that fits the screen and
 * covers none of the lit frames wins. Null means dock it at the Desk corner.
 */
export const placePopover = (frames: readonly Frame[], size: { width: number; height: number }, view: { width: number; height: number }): { top: number; left: number } | null => {
  const [frame] = frames;
  if (!frame) return null;
  const margin = 12;
  const gap = 18;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
  const centeredLeft = clamp(frame.left + frame.width / 2 - size.width / 2, margin, view.width - size.width - margin);
  const centeredTop = clamp(frame.top + frame.height / 2 - size.height / 2, margin, view.height - size.height - margin);
  const candidates = [
    { top: frame.top + frame.height + gap, left: centeredLeft },
    { top: frame.top - gap - size.height, left: centeredLeft },
    { top: centeredTop, left: frame.left + frame.width + gap },
    { top: centeredTop, left: frame.left - gap - size.width },
    // Nothing fits beside it (a phone, a tall control, another lit place in the way): the screen edge farthest from the control, then the corners.
    { top: frame.top + frame.height / 2 < view.height / 2 ? view.height - size.height - margin : margin, left: centeredLeft },
    { top: view.height - size.height - margin, left: margin },
    { top: view.height - size.height - margin, left: view.width - size.width - margin },
    { top: margin, left: view.width - size.width - margin },
    { top: margin, left: margin },
  ];
  const apart = (box: { top: number; left: number }, lit: Frame) =>
    box.left + size.width + 8 <= lit.left || box.left >= lit.left + lit.width + 8 || box.top + size.height + 8 <= lit.top || box.top >= lit.top + lit.height + 8;
  const fits = (box: { top: number; left: number }) => box.top >= margin && box.left >= margin && box.top + size.height <= view.height - margin && box.left + size.width <= view.width - margin;
  // Nowhere clear of every lit place (a phone with a lit sheet and a lit card): keep at least the control to press uncovered.
  return candidates.find((box) => fits(box) && frames.every((lit) => apart(box, lit)))
    ?? candidates.find((box) => fits(box) && apart(box, frame))
    ?? null;
};

function CoachStep({ step, anchor, done, onGoDeeper, onSkip, onList, onResume }: {
  step: GuideStep; anchor: ReturnType<typeof useGuideAnchor>; done: boolean;
  onGoDeeper?: () => void; onSkip?: () => void; onList: () => void; onResume?: () => void;
}) {
  const action = useGuideText(step.action);
  const where = useGuideText(step.where);
  const last = step.path?.[step.path.length - 1];
  // A narrow screen points at the menu that holds the control: say so in a few words.
  const first = anchor.matchedId && anchor.matchedId !== last
    ? targetCue(anchor.matchedId) ?? (step.path?.includes(anchor.matchedId) ? null : `Open ${readGuideAnchorLabel(anchor.matchedId) ?? targetFallbackLabel(anchor.matchedId)} first.`)
    : (anchor.matchedId ? targetCue(anchor.matchedId) : null);
  return <>
    <p className={styles.text}><strong>{step.title}</strong>{done ? <span className={styles.badge}> Done</span> : null}</p>
    {/* On a phone the short note beside the lit control is enough; the full sentence shows on wider screens. */}
    <p className={`${styles.text} ${step.path?.length && (anchor.visible ? first : where) ? styles.detail : ''}`}>{action}</p>
    {step.path?.length ? <p className={styles.note}>{anchor.visible ? first : where}</p> : null}
    {step.href ? <p className={styles.note}><Link className={styles.link} href={step.href}>{step.hrefLabel ?? 'Open'}</Link></p> : null}
    <div className={styles.actions}>
      {onResume ? <Button type="button" size="sm" onClick={onResume}>Continue</Button> : null}
      <Button type="button" size="sm" variant="ghost" onClick={onList}>All steps</Button>
      {onSkip ? <Button type="button" size="sm" variant="ghost" onClick={onSkip}>Skip</Button> : null}
      {onGoDeeper ? <button type="button" className={styles.link} onClick={onGoDeeper}>Go deeper</button> : null}
    </div>
  </>;
}

/** Every step of the guide. Each row takes the person to that step, finished or not. */
function StepList({ guide }: { guide: GuideController }) {
  const activeGuide = getGuide(guide.state.current);
  const steps = getGuideSteps(activeGuide.id);
  const currentId = nextStepId(guide.state);
  const others = GUIDES.filter((entry) => entry.id !== activeGuide.id);
  return <>
    {currentId === null ? <p className={styles.text} role="status">You finished {activeGuide.short}. Pick any step to see it again.</p> : null}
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
    <div className={styles.picker} role="group" aria-label="Other guides">
      {others.map((entry) => <button key={entry.id} type="button" onClick={() => guide.select(entry.id)}>{entry.title}</button>)}
    </div>
  </>;
}

/** A look-only beat: where to look and one line. Nothing here completes a step. */
function LookBeat({ beats, index, onNext, onBack }: { beats: NonNullable<GuideStep['look']>; index: number; onNext: () => void; onBack: () => void }) {
  const beat = beats[index];
  const line = useGuideText(beat.line);
  return <>
    <p className={styles.text}><strong>{beat.title}</strong></p>
    <p className={styles.text}>{line}</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={onNext}>{index + 1 < beats.length ? 'Next' : 'Got it'}</Button>
      {index > 0 ? <Button type="button" size="sm" variant="ghost" onClick={onBack}>Back</Button> : null}
      <span className={styles.note}>{index + 1} of {beats.length}</span>
    </div>
  </>;
}

/** The lowest point the card may reach: the top of the status row (and a phone's bottom bar under it), else the screen. */
const usableBottom = (): number => {
  const status = document.querySelector('[data-environment-status-items]')?.getBoundingClientRect();
  return status && status.height > 0 && status.top > window.innerHeight / 2 ? status.top : window.innerHeight;
};

function GuidePanel({ guide }: { guide: GuideController }) {
  const activeGuide = getGuide(guide.state.current);
  const steps = getGuideSteps(activeGuide.id);
  const back = backLabel(guide.state, (id) => getGuide(id).short);
  const current = steps.find((step) => step.id === guide.stepId);
  const finished = guide.justDone ? getGuideStep(guide.justDone) : undefined;
  const beats = guide.look ? getGuideStep(guide.look.stepId)?.look : undefined;
  const beat = beats && guide.look ? beats[guide.look.index] : undefined;
  const listing = guide.listOpen || (!beat && !current);
  // The spotlight follows the step on its own and never presses anything. Escape hides it.
  const spotlighting = !listing && (beat !== undefined || current !== undefined);
  const anchor = useGuideAnchor(beat ? [beat.target] : current?.path, spotlighting, beat ? undefined : current?.prefer, beat ? undefined : current?.also);
  const currentDone = current ? guide.state.steps[current.id] === 'done' : false;

  const cardRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLSpanElement>(null);
  const [placement, setPlacement] = useState<{ top: number; left: number } | null>(null);
  const [dock, setDock] = useState<{ left: number; bottom: number } | null>(null);
  // With no control to sit beside, the card docks at the bottom corner of the surface it belongs to, kept above
  // the status row and a phone's bottom bar. It is drawn at the page root (with its spotlight) so it is never
  // clipped by, or stacked under, the surface it describes.
  useEffect(() => {
    const measure = () => {
      const host = hostRef.current?.parentElement?.getBoundingClientRect();
      if (!host) return;
      const floor = Math.min(host.bottom, usableBottom());
      const next = { left: Math.max(8, host.left + 12), bottom: Math.max(8, window.innerHeight - floor + 12) };
      setDock((previous) => previous && previous.left === next.left && previous.bottom === next.bottom ? previous : next);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    window.addEventListener('resize', measure);
    return () => { observer.disconnect(); window.removeEventListener('resize', measure); };
  }, []);
  const frame = spotlighting ? anchor.frame : null;
  const settled = `${guide.stepId}:${guide.look?.index}:${listing}`;
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!frame || !card) { setPlacement(null); return; }
    const next = placePopover([frame, ...anchor.extra], { width: card.offsetWidth, height: card.offsetHeight }, { width: window.innerWidth, height: usableBottom() });
    setPlacement((previous) => previous && next && previous.top === next.top && previous.left === next.left ? previous : next);
  }, [frame, anchor.extra, settled]);

  const position = placement ? { top: placement.top, left: placement.left, bottom: 'auto' } : dock ? { left: dock.left, bottom: dock.bottom } : { visibility: 'hidden' as const };
  return <><span ref={hostRef} hidden />{createPortal(<aside ref={cardRef} className={`${styles.card} ${styles.floating}`} aria-label="CardForge Guide" data-guide="panel" data-anchored={placement ? 'true' : undefined}
    style={position}>
    {frame ? <GuideOutline frame={frame} extra={anchor.extra} /> : null}
    <div className={styles.header}>
      <strong className={styles.title}>Guide · {doneCount(guide.state)} of {steps.length}</strong>
      <Button type="button" size="icon" variant="ghost" aria-label="Minimize the Guide" onClick={guide.closePanel}><Minus aria-hidden="true" /></Button>
    </div>
    {back ? <button type="button" className={styles.link} onClick={guide.backFromDeeper}>{back}</button> : null}
    {finished && !listing ? <p className={styles.text} role="status"><Check aria-hidden="true" className={styles.doneIcon} /> <strong>Done: {finished.title}.</strong> <span className={styles.detail}>{finished.done}</span></p> : null}
    {listing
      ? <StepList guide={guide} />
      : beats && guide.look
      ? <LookBeat beats={beats} index={guide.look.index} onNext={() => guide.lookNext(beats.length)} onBack={guide.lookBack} />
      : current
        ? <CoachStep step={current} anchor={anchor} done={currentDone}
          onGoDeeper={current.deeper && hasGuide(current.deeper.guide) ? () => guide.goDeeper(current.deeper!.guide, current.id) : undefined}
          onSkip={guide.state.steps[current.id] ? undefined : () => guide.skip(current.id)}
          onList={guide.showList}
          onResume={guide.chosen && nextStepId(guide.state) !== null && nextStepId(guide.state) !== current.id ? guide.resume : undefined} />
        : null}
  </aside>, document.body)}</>;
}

/** The Guide's single on-Desk presence: the invitation on an empty Desk, otherwise the panel when open. */
export function GuideSurface({ guide }: { guide: GuideController }) {
  if (guide.welcomeVisible) return <GuideWelcome guide={guide} />;
  if (guide.panelOpen) return <GuidePanel guide={guide} />;
  return null;
}
