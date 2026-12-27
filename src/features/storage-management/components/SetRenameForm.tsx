"use client";

import { useEffect, useRef, type RefObject } from 'react';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';

interface SetRenameFormProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onCancel: () => void;
  /** Field id; the Desk keeps `set-name` so its guide and return focus still find it. */
  inputId?: string;
  className?: string;
  inputRef?: RefObject<HTMLInputElement | null>;
  /** Focus and select the name when the form appears. */
  autoFocus?: boolean;
}

/** One way to rename a Set, used inline on the Desk and in the Library's rename dialog. */
export function SetRenameForm({ value, onChange, onSubmit, onCancel, inputId = 'set-name', className, inputRef, autoFocus = true }: SetRenameFormProps) {
  const ownRef = useRef<HTMLInputElement>(null);
  const fieldRef = inputRef ?? ownRef;
  useEffect(() => {
    if (!autoFocus) return;
    const frame = requestAnimationFrame(() => {
      fieldRef.current?.focus();
      fieldRef.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [autoFocus, fieldRef]);

  return (
    <form
      className={className ?? 'flex min-w-0 items-center gap-2'}
      onSubmit={(event) => { event.preventDefault(); onSubmit(); }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onCancel();
      }}
    >
      <Input id={inputId} ref={fieldRef} value={value} onChange={(event) => onChange(event.target.value)} aria-label="Set name" />
      <Button type="submit" size="sm">Save</Button>
      <Button type="button" size="sm" variant="ghost" onClick={onCancel} aria-label="Cancel rename">Cancel</Button>
    </form>
  );
}
