"use client";

import { useCallback, useEffect, useState } from 'react';

import type { PublishedSetCatalogItem } from '@/domain/publishedSets';
import type { DeskWelcomeChoice } from '../components/DeskWelcomeDialog';
import { deskWelcomeAccountIdOf, readDeskWelcome, writeDeskWelcome, type DeskWelcomeAnswers } from '../lib/deskWelcomeStore';

/** The starter a person picks with "With the 52-card Set". */
export const DESK_WELCOME_STARTER_SET_ID = 'standard-playing-card-deck';

interface UseDeskWelcomeOptions {
  scope: string;
  /** The Desk has finished loading. */
  deskLoaded: boolean;
  /** The Desk already holds a Set; a person with work is never asked. */
  deskHasSet: boolean;
  createFromPublishedSet: (set: PublishedSetCatalogItem) => Promise<void>;
}

const loadStarter = async (): Promise<PublishedSetCatalogItem> => {
  const response = await fetch('/api/catalog', { cache: 'no-store' });
  if (!response.ok) throw new Error('The 52-card Set is unavailable right now.');
  const catalog = await response.json() as { sets?: { items?: PublishedSetCatalogItem[] } };
  const starter = catalog.sets?.items?.find((item) => item.id === DESK_WELCOME_STARTER_SET_ID);
  if (!starter) throw new Error('The 52-card Set is unavailable right now.');
  return starter;
};

/**
 * Asks a newly signed-up account, once, what they are excited to make and whether their Desk starts
 * blank or with the 52-card Set. Guests and accounts that already have work are never asked.
 */
export function useDeskWelcome({ scope, deskLoaded, deskHasSet, createFromPublishedSet }: UseDeskWelcomeOptions) {
  const [record, setRecord] = useState<DeskWelcomeAnswers | null | 'unavailable' | 'loading'>('loading');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const isAccount = deskWelcomeAccountIdOf(scope) !== null;

  useEffect(() => {
    let current = true;
    setRecord('loading');
    if (!isAccount) { setRecord('unavailable'); return; }
    void readDeskWelcome(scope).then((value) => { if (current) setRecord(value); });
    return () => { current = false; };
  }, [isAccount, scope]);

  const open = isAccount && record === null && deskLoaded && !deskHasSet;
  // The question stays answered once shown, even if the Desk gains work meanwhile (another tab, a file).
  const pending = open || busy;

  const save = useCallback(async (answers: DeskWelcomeAnswers) => {
    setRecord(answers);
    await writeDeskWelcome(scope, answers);
  }, [scope]);

  const submit = useCallback(async (choice: DeskWelcomeChoice) => {
    setBusy(true);
    setFailure(null);
    try {
      if (choice.start === 'standard-deck') await createFromPublishedSet(await loadStarter());
      await save({ version: 1, interests: choice.interests, note: choice.note, start: choice.start, answeredAt: new Date().toISOString() });
    } catch (error) {
      setFailure(error instanceof Error ? `${error.message} You can start blank, or try again.` : 'Your Desk could not be set up. You can start blank, or try again.');
    } finally {
      setBusy(false);
    }
  }, [createFromPublishedSet, save]);

  const skip = useCallback(() => {
    void save({ version: 1, interests: [], note: '', start: 'skipped', answeredAt: new Date().toISOString() });
  }, [save]);

  /** True while an account's answers are still being read, so the Guide waits before inviting. */
  const deciding = isAccount && record === 'loading';
  return { open: pending, deciding, busy, failure, submit, skip };
}
