"use client";

import Link from 'next/link';
import { X } from 'lucide-react';

import { Button } from '@/components/ui/button';

import styles from './Desk.module.css';

const STEPS = [
  ['Create a Set', 'Start a new Set, or open a .cardforge file you already have.'],
  ['Pick a Template', 'Choose a look for your cards, or design your own front and back.'],
  ['Generate and review', 'Add your card content, then check the whole run.'],
  ['Output', 'Download PDF, PNG, JPEG or ZIP files, or save the Set as a .cardforge file.'],
] as const;

export function DeskGuide({ isSignedIn, onClose }: { isSignedIn: boolean; onClose: () => void }) {
  return <aside className={styles.deskGuide} aria-label="Getting started with CardForge" data-desk-guide>
    <div className={styles.deskGuideHeader}>
      <strong>Four steps to a finished Set</strong>
      <Button type="button" size="icon" variant="ghost" aria-label="Close the guide" onClick={onClose}><X aria-hidden="true" /></Button>
    </div>
    <ol className={styles.deskGuideSteps}>
      {STEPS.map(([title, detail]) => <li key={title}><strong>{title}</strong> <span>{detail}</span></li>)}
    </ol>
    <p className={styles.deskGuideNote}>{isSignedIn
      ? 'Your work saves in this browser. Library can also keep copies in Google Drive or a folder.'
      : 'No account needed. Your work saves in this browser.'}</p>
    <div className={styles.deskGuideActions}>
      <Button type="button" size="sm" onClick={onClose}>Got it</Button>
      <Link href="/how-it-works" prefetch={false} className={styles.deskGuideLink}>More on how it works</Link>
    </div>
  </aside>;
}
