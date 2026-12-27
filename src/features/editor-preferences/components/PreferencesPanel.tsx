"use client";

import type { ReactNode } from 'react';
import { useEditorPreferences } from '../hooks/useEditorPreferences';
import { STUDIO_AUTOSAVE_DELAYS_SECONDS, type StudioAutosaveDelaySeconds } from '@/features/experience-settings/client';
import { isMotionPreference, type MotionPreference } from '@/shared/motion';

const MOTION_OPTIONS: { value: MotionPreference; label: string; detail: string }[] = [
  { value: 'system', label: 'Match this device', detail: 'Cinematic, or Reduced when this device asks for less motion.' },
  { value: 'cinematic', label: 'Cinematic', detail: 'Unhurried zooms into and out of your work.' },
  { value: 'snappy', label: 'Snappy', detail: 'The same zooms, quicker.' },
  { value: 'reduced', label: 'Reduced', detail: 'Short fades instead of zooms and camera travel.' },
];

import type { ProjectPersistenceScope } from '@/features/project/client/persistence-workspace';

export function PreferencesPanel({
  persistenceScope,
  defaultAutosaveDelaySeconds,
  accountState,
  onOpenLocations,
  updatePreferences,
}: {
  persistenceScope: ProjectPersistenceScope;
  defaultAutosaveDelaySeconds: StudioAutosaveDelaySeconds;
  accountState: 'signed-in' | 'guest' | 'unavailable';
  onOpenLocations: (opener: HTMLElement) => void;
  updatePreferences?: ReactNode;
}) {
  const preferences = useEditorPreferences(persistenceScope);
  return (
    <section id="preferences" aria-labelledby="preferences-heading" className="mt-4 space-y-4 border border-[var(--cf-border)] bg-[var(--cf-surface)] p-4">
      <div>
        <h2 id="preferences-heading" className="font-serif text-xl text-[var(--cf-text-strong)]">Preferences</h2>
        <p className="mt-2 text-sm text-[var(--cf-text-muted)]">Motion, saving and update checks for this account in this browser. Your work is kept in this browser; save a Set to a chosen location to keep another copy. Export settings stay with each Set.</p>
      </div>
      <fieldset disabled={!preferences.preferencesReady} className="grid max-w-sm gap-2 text-sm text-[var(--cf-text-muted)]">
        <label htmlFor="preferences-motion" className="font-semibold text-[var(--cf-text-strong)]">Motion</label>
        <select id="preferences-motion" aria-describedby="preferences-motion-detail" className="border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-[var(--cf-text-strong)]" value={preferences.motionPreference ?? 'system'} onChange={(event) => { if (isMotionPreference(event.target.value)) preferences.setMotionPreference(event.target.value); }}>
          {MOTION_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        <span id="preferences-motion-detail">{MOTION_OPTIONS.find((option) => option.value === (preferences.motionPreference ?? 'system'))?.detail}</span>
      </fieldset>
      <details>
      <summary className="cursor-pointer text-sm font-semibold text-[var(--cf-text-strong)]">Google Drive autosave settings</summary>
      <div className="mt-3 space-y-4">
      <p className="text-sm text-[var(--cf-text-muted)]">{accountState === 'guest' ? 'Sign in and connect Google Drive in Connected accounts to use autosave.' : accountState === 'unavailable' ? 'Account access is being checked or is unavailable. Review Connected accounts when it is available.' : 'Connect or manage Google Drive in Connected accounts, then save a Set there to use autosave.'} <button type="button" className="underline" onClick={(event) => onOpenLocations(event.currentTarget)}>Open Connected accounts</button></p>
      <p className="text-sm text-[var(--cf-text-muted)]">Manual Save is the default. These preferences are remembered for this account or guest workspace in this browser, not other devices or imported Sets. Other open tabs keep their current session choices.</p>
      <fieldset disabled={!preferences.preferencesReady} className="space-y-4">
      <label className="flex items-start gap-3 text-sm text-[var(--cf-text-strong)]">
        <input type="checkbox" checked={preferences.googleDriveAutosaveEnabled} onChange={(event) => preferences.setGoogleDriveAutosaveEnabled(event.target.checked)} />
        <span>Autosave the focused, linked Set to Google Drive</span>
      </label>
      <label className="grid max-w-sm gap-2 text-sm text-[var(--cf-text-muted)]">
        <span>Save after edits stop for</span>
        <select className="border border-[var(--cf-border)] bg-[var(--cf-canvas)] p-3 text-[var(--cf-text-strong)]" value={preferences.googleDriveAutosaveDelaySeconds ?? ''} onChange={(event) => preferences.setGoogleDriveAutosaveDelaySeconds(event.target.value === '' ? null : Number(event.target.value) as StudioAutosaveDelaySeconds)}>
          <option value="">Owner default ({defaultAutosaveDelaySeconds} seconds)</option>
          {STUDIO_AUTOSAVE_DELAYS_SECONDS.map((delay) => <option key={delay} value={delay}>{delay} seconds</option>)}
        </select>
      </label>
      </fieldset>
      {preferences.preferenceReadError ? <div role="alert" className="space-y-2 text-sm text-[var(--cf-warning)]"><p>{preferences.preferenceReadError}</p><button type="button" className="underline" onClick={preferences.retryPreferenceRead}>Retry reading preferences</button></div> : null}
      {preferences.preferenceWriteError ? <p role="alert" className="text-sm text-[var(--cf-warning)]">{preferences.preferenceWriteError}</p> : null}
      <p className="text-sm text-[var(--cf-text-muted)]">Only a Set already linked to Drive can autosave while focused on Desk. Other destinations still require their explicit Save action. Browser recovery is not a confirmed Drive save or a backup. Turning autosave off cancels this tab’s pending saves, not an upload already sent to Drive.</p>
      </div>
      </details>
      {updatePreferences ? <details>
        <summary className="cursor-pointer text-sm font-semibold text-[var(--cf-text-strong)]">Update checks</summary>
        <div className="mt-3">{updatePreferences}</div>
      </details> : null}
    </section>
  );
}
