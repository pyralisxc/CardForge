"use client";

import { Hand, MousePointer2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { GUIDE_CONTROLS, type GuidePlace } from '@/features/guide/client';

type DeskQuickActionsDepth = 'desk' | 'set' | 'artifact' | 'tool';

interface DeskQuickActionsProps {
  depth: DeskQuickActionsDepth;
  /** Where the person is, so the sheet lists the gestures and keys that work here. None in a tool. */
  place?: GuidePlace | null;
  selectedCount: number;
  multiSelectActive?: boolean;
  onMultiSelectChange?: (active: boolean) => void;
  onFitWork?: () => void;
  onFitSelection?: () => void;
  onSelectShown?: () => void;
  onClearSelection?: () => void;
}

/** One column of controls. The wording comes from the Guide's control list, so Actions and Learn always agree. */
function ControlsColumn({ place, mode }: { place: GuidePlace; mode: 'touch' | 'pointer' }) {
  const touch = mode === 'touch';
  const controls = GUIDE_CONTROLS[place].filter((control) => !touch || control.touch);
  const Icon = touch ? Hand : MousePointer2;
  return <section className={`space-y-2 p-3 ${touch ? '' : 'border-t border-[var(--cf-border-subtle)] sm:border-l sm:border-t-0'}`} aria-label={touch ? 'Touch quick actions' : 'Desktop quick actions'}>
    <h4 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-[var(--cf-text-muted)]"><Icon className="h-4 w-4" aria-hidden="true" />{touch ? 'Touch' : 'Mouse and keys'}</h4>
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-xs">
      {controls.map((control) => <div key={control.label} className="contents"><dt className="font-medium">{control.label}</dt><dd className="text-[var(--cf-text-muted)]">{touch ? control.touch : control.pointer}</dd></div>)}
    </dl>
  </section>;
}

/** The tools for this place first, then the gestures and keys that work here, shown right in the sheet. */
export function DeskQuickActions({ place, selectedCount, multiSelectActive = false, onMultiSelectChange, onFitWork, onFitSelection, onSelectShown, onClearSelection }: DeskQuickActionsProps) {
  const hasActions = Boolean(onMultiSelectChange || onFitWork || onFitSelection || onSelectShown || onClearSelection);
  return <>
      {hasActions ? <div className="flex flex-wrap gap-2 p-3">
        {onMultiSelectChange ? <Button type="button" size="sm" variant={multiSelectActive ? 'default' : 'outline'} aria-pressed={multiSelectActive} onClick={() => onMultiSelectChange(!multiSelectActive)}>{multiSelectActive ? 'Done selecting' : 'Select Multiple'}</Button> : null}
        {onFitWork ? <Button type="button" size="sm" variant="outline" onClick={onFitWork}>Fit Work</Button> : null}
        {onFitSelection ? <Button type="button" size="sm" variant="outline" onClick={onFitSelection} disabled={selectedCount === 0}>Fit Selection</Button> : null}
        {onSelectShown ? <Button type="button" size="sm" variant="outline" onClick={onSelectShown}>Select shown</Button> : null}
        {onClearSelection ? <Button type="button" size="sm" variant="ghost" onClick={onClearSelection} disabled={selectedCount === 0}>Clear selection</Button> : null}
      </div> : null}
      {place ? <div className={`grid sm:grid-cols-2 ${hasActions ? 'border-t border-[var(--cf-border-subtle)]' : ''}`}><ControlsColumn place={place} mode="touch" /><ControlsColumn place={place} mode="pointer" /></div> : null}
  </>;
}
