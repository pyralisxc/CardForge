"use client";

import { Boxes, Loader2, Sparkles } from 'lucide-react';
import { useId, useState } from 'react';

import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DESK_WELCOME_INTERESTS,
  DESK_WELCOME_NOTE_MAX,
  type DeskWelcomeInterestId,
  type DeskWelcomeStart,
} from '../lib/deskWelcomeStore';

export interface DeskWelcomeChoice {
  interests: DeskWelcomeInterestId[];
  note: string;
  start: DeskWelcomeStart;
}

interface DeskWelcomeDialogProps {
  open: boolean;
  busy: boolean;
  failure: string | null;
  onSubmit: (choice: DeskWelcomeChoice) => void;
  onSkip: () => void;
}

const chipClass = (selected: boolean) => `inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold transition-colors ${selected
  ? 'border-[var(--cf-accent)] bg-[var(--cf-accent)] text-[var(--cf-accent-contrast)]'
  : 'border-[var(--cf-border-strong)] text-[var(--cf-text)] hover:border-[var(--cf-accent)]'}`;

const startClass = (selected: boolean) => `flex w-full items-start gap-3 rounded-md border p-4 text-left transition-colors ${selected
  ? 'border-[var(--cf-accent)] bg-[var(--cf-surface-raised)]'
  : 'border-[var(--cf-border)] hover:border-[var(--cf-border-strong)]'}`;

export function DeskWelcomeDialog({ open, busy, failure, onSubmit, onSkip }: DeskWelcomeDialogProps) {
  const [interests, setInterests] = useState<DeskWelcomeInterestId[]>([]);
  const [note, setNote] = useState('');
  const [start, setStart] = useState<DeskWelcomeStart>('standard-deck');
  const interestsLabelId = useId();
  const startLabelId = useId();
  const noteId = useId();
  const toggle = (id: DeskWelcomeInterestId) => setInterests((current) => (
    current.includes(id) ? current.filter((value) => value !== id) : [...current, id]
  ));

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next && !busy) onSkip(); }}>
      <DialogContent className="max-h-[min(90dvh,44rem)] max-w-xl overflow-y-auto border-[var(--cf-border-strong)] bg-[var(--cf-surface)] text-[var(--cf-text)]">
        <DialogHeader>
          <DialogTitle>Welcome to CardForge</DialogTitle>
          <DialogDescription>Two quick questions so your Desk opens the way you want. You can change everything later.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-6"
          onSubmit={(event) => { event.preventDefault(); if (!busy) onSubmit({ interests, note: note.trim().slice(0, DESK_WELCOME_NOTE_MAX), start }); }}
        >
          <section className="grid gap-3" role="group" aria-labelledby={interestsLabelId}>
            <h3 id={interestsLabelId} className="text-base font-semibold text-[var(--cf-text-strong)]">What are you excited to create?</h3>
            <div className="flex flex-wrap gap-2">
              {DESK_WELCOME_INTERESTS.map((interest) => (
                <button key={interest.id} type="button" aria-pressed={interests.includes(interest.id)} className={chipClass(interests.includes(interest.id))} onClick={() => toggle(interest.id)}>
                  {interest.label}
                </button>
              ))}
            </div>
            <label htmlFor={noteId} className="text-sm text-[var(--cf-text-muted)]">Tell us more (optional)</label>
            <textarea
              id={noteId}
              value={note}
              maxLength={DESK_WELCOME_NOTE_MAX}
              rows={2}
              onChange={(event) => setNote(event.target.value)}
              placeholder="A game for my friends, a deck for my class…"
              className="w-full rounded-md border border-[var(--cf-border)] bg-[var(--cf-canvas)] px-3 py-2 text-base text-[var(--cf-text)]"
            />
          </section>
          <section className="grid gap-3" role="radiogroup" aria-labelledby={startLabelId}>
            <h3 id={startLabelId} className="text-base font-semibold text-[var(--cf-text-strong)]">How should your Desk start?</h3>
            <button type="button" role="radio" aria-checked={start === 'standard-deck'} className={startClass(start === 'standard-deck')} onClick={() => setStart('standard-deck')}>
              <Boxes className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cf-accent)]" aria-hidden="true" />
              <span><strong className="block">With the 52-card Set</strong><small className="text-sm text-[var(--cf-text-muted)]">A complete standard deck to explore and customize.</small></span>
            </button>
            <button type="button" role="radio" aria-checked={start === 'blank'} className={startClass(start === 'blank')} onClick={() => setStart('blank')}>
              <Sparkles className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cf-accent)]" aria-hidden="true" />
              <span><strong className="block">Blank</strong><small className="text-sm text-[var(--cf-text-muted)]">An empty Desk. Start your own Set when you are ready.</small></span>
            </button>
          </section>
          {failure ? <p role="alert" className="text-sm text-destructive">{failure}</p> : null}
          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="ghost" disabled={busy} onClick={onSkip}>Skip for now</Button>
            <Button type="submit" disabled={busy}>{busy ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />Setting up</> : 'Open my Desk'}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
