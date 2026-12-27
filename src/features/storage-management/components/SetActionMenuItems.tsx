"use client";

import { Fragment, type ComponentType, type ReactNode } from 'react';
import {
  Copy,
  Download,
  ExternalLink,
  HardDrive,
  Pencil,
  Printer,
  RefreshCcw,
  Save,
  ShieldCheck,
  Trash2,
  UploadCloud,
  WandSparkles,
  type LucideIcon,
} from 'lucide-react';

import { isActionAvailable, type ActionDescriptor } from '@/features/app-shell/client/environment';

const icons: Partial<Record<ActionDescriptor['id'], LucideIcon>> = {
  'library.open': Pencil,
  'library.continue': Pencil,
  'library.generate': WandSparkles,
  'library.export': Printer,
  'library.save-move': Save,
  'library.send-pipeline': UploadCloud,
  'library.review-updates': RefreshCcw,
  'library.download': Download,
  'library.rename': Pencil,
  'library.duplicate': Copy,
  'library.view-source': ExternalLink,
  'library.manage-location': HardDrive,
  'library.delete-copy': Trash2,
  'desk.review-manage': ShieldCheck,
};

interface MenuItemProps {
  className?: string;
  disabled?: boolean;
  title?: string;
  onSelect?: (event: Event) => void;
  children?: ReactNode;
  'data-guide-anchor'?: string;
}

interface SetActionMenuItemsProps {
  actions: readonly ActionDescriptor[];
  /** The menu's item component, so Desk context menus and Library dropdowns share one rendering. */
  Item: ComponentType<MenuItemProps>;
  Separator: ComponentType<{ className?: string }>;
  onSelect: (action: ActionDescriptor) => void;
  itemClassName?: string;
  /** Extra classes for one action, such as hiding an action the place also shows as a button. */
  itemClassNameFor?: (action: ActionDescriptor) => string | undefined;
  /** Guide anchor for one action, so the Guide can point at it inside the menu. */
  guideAnchorFor?: (action: ActionDescriptor) => string | undefined;
  /** Place-only entries (like Details) shown just before the destructive actions. */
  beforeDestructive?: ReactNode;
}

/** Renders the shared list of Set actions the same way on the Desk and in the Library. */
export function SetActionMenuItems({ actions, Item, Separator, onSelect, itemClassName, itemClassNameFor, guideAnchorFor, beforeDestructive }: SetActionMenuItemsProps) {
  const visible = actions.filter((action) => action.availability.kind !== 'hidden');
  const firstDestructive = visible.findIndex((action) => action.commitment === 'destructive');
  const renderAction = (action: ActionDescriptor) => {
    const Icon = icons[action.id];
    const destructive = action.commitment === 'destructive';
    const className = [itemClassName, itemClassNameFor?.(action), destructive ? 'text-destructive focus:text-destructive' : undefined].filter(Boolean).join(' ') || undefined;
    return (
      <Item
        className={className}
        data-guide-anchor={guideAnchorFor?.(action)}
        disabled={!isActionAvailable(action)}
        title={action.availability.kind === 'disabled' ? action.availability.reason : undefined}
        onSelect={() => onSelect(action)}
      >
        {Icon ? <Icon aria-hidden="true" /> : null}{action.label}
      </Item>
    );
  };
  const safe = firstDestructive < 0 ? visible : visible.slice(0, firstDestructive);
  const destructive = firstDestructive < 0 ? [] : visible.slice(firstDestructive);
  return <>
    {safe.map((action) => <Fragment key={action.id}>{renderAction(action)}</Fragment>)}
    {beforeDestructive}
    {destructive.length ? <Separator /> : null}
    {destructive.map((action) => <Fragment key={action.id}>{renderAction(action)}</Fragment>)}
  </>;
}
