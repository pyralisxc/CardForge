"use client";

import { Check, Minus, X } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { GuideOutline, useGuideAnchor, useGuideText } from './GuideCoachMark';
import { GUIDES, getGuide, getGuideSteps, hasGuide, type GuideRoute, type GuideStep } from '../model/guideDefinition';
import { backLabel, doneCount, nextStepId } from '../model/guideProgress';
import type { GuideController } from '../hooks/useGuide';
import styles from './GuideSurface.module.css';

function GuideWelcome({ guide }: { guide: GuideController }) {
  return <aside className={styles.card} aria-label="Welcome to your Desk" data-guide="welcome">
    <strong className={styles.title}>Welcome to your Desk</strong>
    <p className={`${styles.text} ${styles.welcomeBody}`}>This is your workspace. A Set is a group of cards. We will make one together from a starter deck, in about 5 minutes.</p>
    <p className={styles.reassure}>No account needed to begin. You can pause at any time.</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={guide.start}>Start the Guide</Button>
      <Button type="button" size="sm" variant="outline" onClick={guide.declineWelcome}>I&apos;ll explore</Button>
    </div>
  </aside>;
}


function CoachStep({ step, anchor, defined, showing, onShow, onChooseRoute, onGoDeeper, onSkip }: {
  step: GuideStep; anchor: ReturnType<typeof useGuideAnchor>; defined: boolean; showing: boolean;
  onShow: () => void; onChooseRoute: (route: GuideRoute) => void; onGoDeeper?: () => void; onSkip: () => void;
}) {
  const action = useGuideText(step.action);
  const where = useGuideText(step.where);
  const routes = step.routes;
  return <>
    <p className={styles.chapter}>{step.chapter}</p>
    <p className={styles.text}><strong>{step.title}</strong></p>
    {step.definition && !defined ? <p className={styles.note}>{step.definition}</p> : null}
    {routes
      ? <div className={styles.routes}>
        <Button type="button" className={styles.routeMain} onClick={() => onChooseRoute('deck')}>{routes.deck.label}</Button>
        <p className={styles.note}>{routes.deck.note}</p>
        <button type="button" className={styles.link} onClick={() => onChooseRoute('own')}>{routes.own.label}</button>
        <p className={styles.note}>{routes.own.note}</p>
      </div>
      : <p className={styles.text}>{action}</p>}
    {step.path?.length && showing
      ? anchor.visible
        ? <p className={styles.note}>Look for the highlighted control. <button type="button" className={styles.link} onClick={anchor.hide}>Hide highlight</button></p>
        : where ? <p className={styles.note}>{where}</p> : null
      : null}
    {step.href ? <p className={styles.note}><Link className={styles.link} href={step.href}>{step.hrefLabel ?? 'Show me'}</Link></p> : null}
    <div className={styles.actions}>
      {step.path?.length && !routes ? <Button type="button" size="sm" onClick={onShow}>Show me</Button> : null}
      <Button type="button" size="sm" variant="outline" onClick={onSkip}>Skip this step</Button>
      {onGoDeeper ? <button type="button" className={styles.link} onClick={onGoDeeper}>Go deeper</button> : null}
    </div>
  </>;
}

function CoachDone({ steps, onNext }: { steps: GuideStep[]; onNext: () => void }) {
  return <>
    <p className={styles.chapter}>{steps[0].chapter}</p>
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
  // Show me outlines the real control only when asked (or after Next). It never presses anything.
  const { showFor, show: setShowFor } = guide;
  // The start has two ways in; the pick applies at once, before the saved route catches up.
  const [pickedRoute, setPickedRoute] = useState<GuideRoute | null>(null);
  const showing = !finished.length && current !== undefined && showFor === current.id;
  const path = current?.routes ? current.routes[pickedRoute ?? guide.state.route].path : current?.path;
  const anchor = useGuideAnchor(path, showing, current?.prefer);
  return <aside className={styles.card} aria-label="CardForge Guide" data-guide="panel">
    {anchor.frame ? <GuideOutline frame={anchor.frame} /> : null}
    <div className={styles.header}>
      <strong className={styles.title}>Guide · {doneCount(guide.state)} of {steps.length}</strong>
      <Button type="button" size="icon" variant="ghost" aria-label="Minimize the Guide" onClick={guide.closePanel}><Minus aria-hidden="true" /></Button>
    </div>
    {back ? <button type="button" className={styles.link} onClick={guide.backFromDeeper}>{back}</button> : null}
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
    {finished.length
      ? <CoachDone steps={finished} onNext={() => guide.next(nextStepId(guide.state))} />
      : current
        ? <CoachStep step={current} anchor={anchor} defined={guide.state.defined.includes(current.id)} showing={showing} onShow={() => setShowFor(current.id)}
          onChooseRoute={(route) => { setPickedRoute(route); guide.chooseRoute(route); setShowFor(current.id); }}
          onGoDeeper={current.deeper && hasGuide(current.deeper.guide) ? () => guide.goDeeper(current.deeper!.guide, current.id) : undefined}
          onSkip={() => guide.skip(current.id)} />
        : <p className={styles.text}>You&apos;ve been through every step of this guide. Reopen any skipped step above, or replay one whenever you like.</p>}
  </aside>;
}

/** The Guide's single on-Desk presence: the invitation on an empty Desk, otherwise the panel when open. */
export function GuideSurface({ guide }: { guide: GuideController }) {
  if (guide.welcomeVisible) return <GuideWelcome guide={guide} />;
  if (guide.panelOpen) return <GuidePanel guide={guide} />;
  return null;
}
