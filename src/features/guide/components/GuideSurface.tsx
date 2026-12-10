"use client";

import { Check, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { GuideOutline, readGuideAnchorLabel, useGuideAnchor, useGuideText, type Frame } from './GuideCoachMark';
import { targetCue, targetFallbackLabel } from '../model/guideTargets';
import { GUIDES, getGuide, getGuideStep, getGuideSteps, hasGuide, type GuideStep } from '../model/guideDefinition';
import { backLabel, doneCount, nextStepId } from '../model/guideProgress';
import type { GuideController } from '../hooks/useGuide';
import styles from './GuideSurface.module.css';

/** A half-finished Guide found on a fresh page load: pick it up or begin again. Once per page load. */
function GuideResume({ guide }: { guide: GuideController }) {
  const next = getGuideStep(nextStepId(guide.state) ?? 'start-deck');
  return <aside className={styles.card} aria-label="Resume the Guide" data-guide="resume">
    <strong className={styles.title}>Welcome back</strong>
    <p className={styles.text}>Next: {next?.title}.</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={guide.openPanel}>Resume Guide</Button>
      <Button type="button" size="sm" variant="outline" onClick={guide.restart}>Restart Guide</Button>
      <Button type="button" size="sm" variant="ghost" onClick={guide.declineResume}>Not now</Button>
    </div>
  </aside>;
}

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
  const clear = (box: { top: number; left: number }) => frames.every((lit) =>
    box.left + size.width + 8 <= lit.left || box.left >= lit.left + lit.width + 8 || box.top + size.height + 8 <= lit.top || box.top >= lit.top + lit.height + 8);
  return candidates.find((box) => box.top >= margin && box.left >= margin && box.top + size.height <= view.height - margin && box.left + size.width <= view.width - margin && clear(box)) ?? null;
};

function CoachStep({ step, anchor, onGoDeeper, onBack, onSkip }: {
  step: GuideStep; anchor: ReturnType<typeof useGuideAnchor>;
  onGoDeeper?: () => void; onBack?: () => void; onSkip: () => void;
}) {
  const action = useGuideText(step.action);
  const where = useGuideText(step.where);
  const last = step.path?.[step.path.length - 1];
  // A narrow screen points at the menu that holds the control: say so in a few words.
  const first = anchor.matchedId && anchor.matchedId !== last
    ? step.path?.includes(anchor.matchedId) ? targetCue(anchor.matchedId) : `Open ${readGuideAnchorLabel(anchor.matchedId) ?? targetFallbackLabel(anchor.matchedId)} first.`
    : (anchor.matchedId ? targetCue(anchor.matchedId) : null);
  return <>
    <p className={styles.text}><strong>{step.title}</strong></p>
    <p className={styles.text}>{action}</p>
    {step.path?.length ? <p className={styles.note}>{anchor.visible ? first : where}</p> : null}
    {step.href ? <p className={styles.note}><Link className={styles.link} href={step.href}>{step.hrefLabel ?? 'Open'}</Link></p> : null}
    <div className={styles.actions}>
      {onBack ? <Button type="button" size="sm" variant="ghost" onClick={onBack}>Back</Button> : null}
      <Button type="button" size="sm" variant="ghost" onClick={onSkip}>Skip</Button>
      {onGoDeeper ? <button type="button" className={styles.link} onClick={onGoDeeper}>Go deeper</button> : null}
    </div>
  </>;
}

function CoachDone({ steps, onNext }: { steps: GuideStep[]; onNext: () => void }) {
  return <>
    <div role="status">{steps.map((step) => <p key={step.id} className={styles.text}><strong>Done: {step.title}.</strong> {step.done}</p>)}</div>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={onNext}>Next</Button>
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

function GuidePanel({ guide }: { guide: GuideController }) {
  const activeGuide = getGuide(guide.state.current);
  const steps = getGuideSteps(activeGuide.id);
  const back = backLabel(guide.state, (id) => getGuide(id).short);
  const currentId = nextStepId(guide.state);
  const current = steps.find((step) => step.id === currentId);
  const finished = steps.filter((step) => guide.justDone.includes(step.id));
  // The spotlight follows the open step on its own and never presses anything. Escape hides it.
  const beats = guide.look ? getGuideStep(guide.look.stepId)?.look : undefined;
  const beat = beats && guide.look ? beats[guide.look.index] : undefined;
  const spotlighting = beat !== undefined || (!finished.length && current !== undefined);
  const anchor = useGuideAnchor(beat ? [beat.target] : current?.path, spotlighting, beat ? undefined : current?.prefer, beat ? undefined : current?.also);
  const previousSkipped = current ? [...steps.slice(0, steps.findIndex((step) => step.id === current.id))].reverse().find((step) => guide.state.steps[step.id] === 'skipped') : undefined;

  const cardRef = useRef<HTMLElement>(null);
  const [placement, setPlacement] = useState<{ top: number; left: number } | null>(null);
  const frame = anchor.frame;
  const settled = `${currentId}:${finished.length}`;
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!frame || !card) { setPlacement(null); return; }
    const next = placePopover([frame, ...anchor.extra], { width: card.offsetWidth, height: card.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    setPlacement((previous) => previous && next && previous.top === next.top && previous.left === next.left ? previous : next);
  }, [frame, anchor.extra, settled]);

  return <aside ref={cardRef} className={styles.card} aria-label="CardForge Guide" data-guide="panel" data-anchored={placement ? 'true' : undefined}
    style={placement ? { position: 'fixed', top: placement.top, left: placement.left, bottom: 'auto' } : undefined}>
    {frame ? <GuideOutline frame={frame} extra={anchor.extra} /> : null}
    <div className={styles.header}>
      <strong className={styles.title}>Guide · {doneCount(guide.state)} of {steps.length}</strong>
      <Button type="button" size="icon" variant="ghost" aria-label="Minimize the Guide" onClick={guide.closePanel}><Minus aria-hidden="true" /></Button>
    </div>
    {back ? <button type="button" className={styles.link} onClick={guide.backFromDeeper}>{back}</button> : null}
    {beats && guide.look
      ? <LookBeat beats={beats} index={guide.look.index} onNext={() => guide.lookNext(beats.length)} onBack={guide.lookBack} />
      : finished.length
      ? <CoachDone steps={finished} onNext={guide.next} />
      : current
        ? <CoachStep step={current} anchor={anchor}
          onGoDeeper={current.deeper && hasGuide(current.deeper.guide) ? () => guide.goDeeper(current.deeper!.guide, current.id) : undefined}
          onBack={previousSkipped ? () => guide.reopen(previousSkipped.id) : undefined}
          onSkip={() => guide.skip(current.id)} />
        : <p className={styles.text}>You&apos;ve been through every step.</p>}
    <div className={styles.actions}><Button type="button" size="sm" variant="ghost" onClick={guide.restart}>Restart Guide</Button></div>
    <details className={styles.more}>
      <summary>All steps</summary>
      <div className={styles.picker} role="group" aria-label="Choose a guide">
        {GUIDES.map((entry) => <button key={entry.id} type="button" aria-pressed={entry.id === activeGuide.id} onClick={() => guide.select(entry.id)}>{entry.title}</button>)}
      </div>
      <ol className={styles.steps}>
        {steps.map((step) => {
          const status = guide.state.steps[step.id];
          return <li key={step.id} data-current={step.id === currentId} data-status={status ?? 'open'} aria-current={step.id === currentId ? 'step' : undefined}>
            <span className={styles.mark} aria-hidden="true">{status === 'done' ? <Check /> : status === 'skipped' ? <X /> : null}</span>
            <span>{step.title}{status === 'skipped' ? <span className="sr-only"> (skipped)</span> : null}{status === 'done' ? <span className="sr-only"> (done)</span> : null}</span>
            {status === 'skipped' ? <button type="button" className={styles.link} onClick={() => guide.reopen(step.id)}>Do it now</button> : null}
          </li>;
        })}
      </ol>
    </details>
  </aside>;
}

/** The Guide's single on-Desk presence: the invitation on an empty Desk, otherwise the panel when open. */
export function GuideSurface({ guide }: { guide: GuideController }) {
  if (guide.welcomeVisible) return <GuideWelcome guide={guide} />;
  if (guide.resumeVisible) return <GuideResume guide={guide} />;
  if (guide.panelOpen) return <GuidePanel guide={guide} />;
  return null;
}
