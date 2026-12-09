"use client";

import { Check, Minus, X } from 'lucide-react';
import Link from 'next/link';

import { Button } from '@/components/ui/button';
import { GuideOutline, useGuideAnchor } from './GuideCoachMark';
import { GUIDES, getGuide, getGuideSteps } from '../model/guideDefinition';
import { doneCount, nextStepId } from '../model/guideProgress';
import type { GuideController } from '../hooks/useGuide';
import styles from './GuideSurface.module.css';

function GuideWelcome({ guide }: { guide: GuideController }) {
  return <aside className={styles.card} aria-label="Welcome to your Desk" data-guide="welcome">
    <strong className={styles.title}>Welcome to your Desk</strong>
    <p className={`${styles.text} ${styles.welcomeBody}`}>This is your space to organize Sets, open cards and work on their designs. Let&apos;s make something together using a starter Set you can customize.</p>
    <p className={styles.reassure}>No account needed to begin. You can pause at any time.</p>
    <div className={styles.actions}>
      <Button type="button" size="sm" onClick={guide.start}>Start the Guide</Button>
      <Button type="button" size="sm" variant="outline" onClick={guide.declineWelcome}>I&apos;ll explore</Button>
    </div>
  </aside>;
}

function GuidePanel({ guide }: { guide: GuideController }) {
  const activeGuide = getGuide(guide.state.current);
  const steps = getGuideSteps(activeGuide.id);
  const currentId = nextStepId(guide.state);
  const current = steps.find((step) => step.id === currentId);
  const anchor = useGuideAnchor(current?.anchor, true);
  return <aside className={styles.card} aria-label="CardForge Guide" data-guide="panel">
    {anchor.frame ? <GuideOutline frame={anchor.frame} /> : null}
    <div className={styles.header}>
      <strong className={styles.title}>Guide · {doneCount(guide.state)} of {steps.length}</strong>
      <Button type="button" size="icon" variant="ghost" aria-label="Minimize the Guide" onClick={guide.closePanel}><Minus aria-hidden="true" /></Button>
    </div>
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
    {current
      ? <>
        <p className={styles.text}><strong>{current.title}.</strong> {current.goal}</p>
        {current.anchor
          ? anchor.visible
            ? <p className={styles.note}>Look for the highlighted control. <button type="button" className={styles.link} onClick={anchor.hide}>Hide highlight</button></p>
            : <p className={styles.note}>{current.where}</p>
          : null}
        {current.href ? <p className={styles.note}><Link className={styles.link} href={current.href}>{current.hrefLabel ?? 'Show me'}</Link></p> : null}
        {current.deeper ? <p className={styles.note}>{current.deeper}</p> : null}
        <div className={styles.actions}>
          <Button type="button" size="sm" variant="outline" onClick={() => guide.skip(current.id)}>Skip this step</Button>
        </div>
      </>
      : <p className={styles.text}>You&apos;ve been through every step of this guide. Reopen any skipped step above, or replay one whenever you like.</p>}
  </aside>;
}

/** The Guide's single on-Desk presence: the invitation on an empty Desk, otherwise the panel when open. */
export function GuideSurface({ guide }: { guide: GuideController }) {
  if (guide.welcomeVisible) return <GuideWelcome guide={guide} />;
  if (guide.panelOpen) return <GuidePanel guide={guide} />;
  return null;
}
