"use client";

import { Button } from '@/components/ui/button';
import { PopoverClose } from '@/components/ui/popover';

type DeskQuickActionsDepth = 'desk' | 'set' | 'artifact' | 'tool';

interface DeskQuickActionsProps {
  depth: DeskQuickActionsDepth;
  selectedCount: number;
  multiSelectActive?: boolean;
  onMultiSelectChange?: (active: boolean) => void;
  onFitWork?: () => void;
  onFitSelection?: () => void;
  onSelectShown?: () => void;
  onClearSelection?: () => void;
  /** Opens the Guide's Learn panel, which lists the gestures and keys for this place. */
  onShowControls?: () => void;
}

/** The tools for this place. How to move around (gestures and keys) lives in one place, the Guide's Learn panel. */
export function DeskQuickActions({ selectedCount, multiSelectActive = false, onMultiSelectChange, onFitWork, onFitSelection, onSelectShown, onClearSelection, onShowControls }: DeskQuickActionsProps) {
  return <>
      {onShowControls ? <div className="p-3"><PopoverClose asChild><Button type="button" size="sm" variant="outline" onClick={onShowControls}>How to move around</Button></PopoverClose></div> : null}
      {onMultiSelectChange || onFitWork || onFitSelection || onSelectShown || onClearSelection ? <div className="flex flex-wrap gap-2 border-t border-[var(--cf-border-subtle)] p-3">
        {onMultiSelectChange ? <Button type="button" size="sm" variant={multiSelectActive ? 'default' : 'outline'} aria-pressed={multiSelectActive} onClick={() => onMultiSelectChange(!multiSelectActive)}>{multiSelectActive ? 'Done selecting' : 'Select Multiple'}</Button> : null}
        {onFitWork ? <Button type="button" size="sm" variant="outline" onClick={onFitWork}>Fit Work</Button> : null}
        {onFitSelection ? <Button type="button" size="sm" variant="outline" onClick={onFitSelection} disabled={selectedCount === 0}>Fit Selection</Button> : null}
        {onSelectShown ? <Button type="button" size="sm" variant="outline" onClick={onSelectShown}>Select shown</Button> : null}
        {onClearSelection ? <Button type="button" size="sm" variant="ghost" onClick={onClearSelection} disabled={selectedCount === 0}>Clear selection</Button> : null}
      </div> : null}
  </>;
}
