"use client";

import { Check, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useLayoutEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { GuideOutline, readGuideAnchorLabel, useGuideAnchor, useGuideText, type Frame } from './GuideCoachMark';
import { targetFallbackLabel } from '../model/guideTargets';
import { GUIDES, getGuide, getGuideSteps, hasGuide, type GuideRoute, type GuideStep } from '../model/guideDefinition';
import { backLabel, doneCount, nextStepId } from '../model/guideProgress';
import type { GuideController } from '../hooks/useGuide';
import styles from './GuideSurface.module.css';

function GuideWelcome({ guide }: { guide: GuideController }) {
  return <aside className={styles.card} aria-label="Welcome to your Desk" data-guide="welcome">
    <strong className={styles.title}>Welcome to your Desk</strong>
    <p className={`${styles.text} ${styles.welcomeBody}`}>Make your first Set of cards from a starter deck in about 5 minutes.</p>
    <p className={styles.reassure}>No account needed to begin. You can pause at any time.</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={guide.start}>Start the Guide</Button>
      <Button type="button" size="sm" variant="outline" onClick={guide.declineWelcome}>I&apos;ll explore</Button>
    </div>
  </aside>;
}

/**
 * Where the popover sits while a control is spotlighted: beside the control (below, above, right, then
 * left, the first that fits the screen without covering it). Null means dock it at the Desk corner.
 */
export const placePopover = (frame: Frame, size: { width: number; height: number }, view: { width: number; height: number }): { top: number; left: number } | null => {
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
  ];
  return candidates.find((box) => box.top >= margin && box.left >= margin && box.top + size.height <= view.height - margin && box.left + size.width <= view.width - margin) ?? null;
};

function CoachStep({ step, anchor, onChooseRoute, onGoDeeper, onBack, onSkip }: {
  step: GuideStep; anchor: ReturnType<typeof useGuideAnchor>;
  onChooseRoute: (route: GuideRoute) => void; onGoDeeper?: () => void; onBack?: () => void; onSkip: () => void;
}) {
  const action = useGuideText(step.action);
  const where = useGuideText(step.where);
  const routes = step.routes;
  const last = step.path?.[step.path.length - 1];
  // A narrow screen points at the menu that holds the control: say so in a few words.
  const first = anchor.matchedId && anchor.matchedId !== last ? `Open ${readGuideAnchorLabel(anchor.matchedId) ?? targetFallbackLabel(anchor.matchedId)} first.` : null;
  return <>
    <p className={styles.text}><strong>{step.title}</strong></p>
    {routes
      ? <div className={styles.routes}>
        <Button type="button" className={styles.routeMain} onClick={() => onChooseRoute('deck')}>{routes.deck.label}</Button>
        <button type="button" className={styles.link} onClick={() => onChooseRoute('own')}>{routes.own.label}</button>
      </div>
      : <p className={styles.text}>{action}</p>}
    {step.path?.length ? <p className={styles.note}>{anchor.visible ? first : where}</p> : null}
    {step.href ? <p className={styles.note}><Link className={styles.link} href={step.href}>{step.hrefLabel ?? 'Open'}</Link></p> : null}
    {step.definition || routes ? <details className={styles.more}>
      <summary>What is this?</summary>
      {step.definition ? <p>{step.definition}</p> : null}
      {routes ? <p>{routes.deck.note}</p> : null}
    </details> : null}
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

function GuidePanel({ guide }: { guide: GuideController }) {
  const activeGuide = getGuide(guide.state.current);
  const steps = getGuideSteps(activeGuide.id, guide.state.route);
  const back = backLabel(guide.state, (id) => getGuide(id).short);
  const currentId = nextStepId(guide.state);
  const current = steps.find((step) => step.id === currentId);
  const finished = steps.filter((step) => guide.justDone.includes(step.id));
  // The spotlight follows the open step on its own and never presses anything. Escape hides it.
  // The start has two ways in; the pick applies at once, before the saved route catches up.
  const [pickedRoute, setPickedRoute] = useState<GuideRoute | null>(null);
  const spotlighting = !finished.length && current !== undefined;
  const path = current?.routes ? current.routes[pickedRoute ?? guide.state.route].path : current?.path;
  const anchor = useGuideAnchor(path, spotlighting, current?.prefer);
  const previousSkipped = current ? [...steps.slice(0, steps.findIndex((step) => step.id === current.id))].reverse().find((step) => guide.state.steps[step.id] === 'skipped') : undefined;

  const cardRef = useRef<HTMLElement>(null);
  const [placement, setPlacement] = useState<{ top: number; left: number } | null>(null);
  const frame = anchor.frame;
  const settled = `${currentId}:${finished.length}`;
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!frame || !card) { setPlacement(null); return; }
    const next = placePopover(frame, { width: card.offsetWidth, height: card.offsetHeight }, { width: window.innerWidth, height: window.innerHeight });
    setPlacement((previous) => previous && next && previous.top === next.top && previous.left === next.left ? previous : next);
  }, [frame, settled]);

  return <aside ref={cardRef} className={styles.card} aria-label="CardForge Guide" data-guide="panel" data-anchored={placement ? 'true' : undefined}
    style={placement ? { position: 'fixed', top: placement.top, left: placement.left, bottom: 'auto' } : undefined}>
    {frame ? <GuideOutline frame={frame} /> : null}
    <div className={styles.header}>
      <strong className={styles.title}>Guide · {doneCount(guide.state)} of {steps.length}</strong>
      <Button type="button" size="icon" variant="ghost" aria-label="Minimize the Guide" onClick={guide.closePanel}><Minus aria-hidden="true" /></Button>
    </div>
    {back ? <button type="button" className={styles.link} onClick={guide.backFromDeeper}>{back}</button> : null}
    {finished.length
      ? <CoachDone steps={finished} onNext={guide.next} />
      : current
        ? <CoachStep step={current} anchor={anchor}
          onChooseRoute={(route) => { setPickedRoute(route); guide.chooseRoute(route); }}
          onGoDeeper={current.deeper && hasGuide(current.deeper.guide) ? () => guide.goDeeper(current.deeper!.guide, current.id) : undefined}
          onBack={previousSkipped ? () => guide.reopen(previousSkipped.id) : undefined}
          onSkip={() => guide.skip(current.id)} />
        : <p className={styles.text}>You&apos;ve been through every step. Reopen a skipped step below, or replay any time.</p>}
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
  if (guide.panelOpen) return <GuidePanel guide={guide} />;
  return null;
}
