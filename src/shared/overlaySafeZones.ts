"use client";

import { useEffect, useSyncExternalStore, type RefObject } from 'react';

/**
 * Overlay safe zones: one small layout contract shared by every floating overlay (Guide popovers and tips,
 * action toasts). Persistent chrome registers itself as an obstacle on the screen edge it occupies (the zone
 * rail on the left, the toolbars along the top, the view/zoom strip and status row along the bottom, an open
 * tool drawer on the right). The registry turns those boxes into four insets and publishes them as
 * `--cf-overlay-safe-{top,right,bottom,left}` on the root element, so CSS-positioned overlays (toasts) and
 * script-positioned ones (the Guide) keep to the same free area and never sit on a toolbar or drawer.
 */
export type OverlayEdge = 'top' | 'right' | 'bottom' | 'left';
/** `auto`: a panel whose edge depends on the layout (a desktop drawer on the right, a phone sheet at the bottom). */
export type OverlayObstacleEdge = OverlayEdge | 'auto';
export interface OverlayInsets { top: number; right: number; bottom: number; left: number }
export interface OverlayObstacle { edge: OverlayObstacleEdge; rect: { top: number; left: number; width: number; height: number } }

export const NO_INSETS: OverlayInsets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * The insets a set of obstacles leaves free. Each edge is capped so a tall drawer or a phone sheet can never
 * push overlays off screen: top and left keep at most half the screen, bottom and right leave at least 120px.
 */
export const computeOverlayInsets = (obstacles: readonly OverlayObstacle[], view: { width: number; height: number }): OverlayInsets => {
  const insets = { ...NO_INSETS };
  for (const { edge: declared, rect } of obstacles) {
    if (rect.width <= 0 || rect.height <= 0) continue;
    const edge = declared === 'auto' ? autoEdge(rect, view) : declared;
    if (!edge) continue;
    if (edge === 'top') insets.top = Math.max(insets.top, rect.top + rect.height);
    else if (edge === 'bottom') insets.bottom = Math.max(insets.bottom, view.height - rect.top);
    else if (edge === 'left') insets.left = Math.max(insets.left, rect.left + rect.width);
    else insets.right = Math.max(insets.right, view.width - rect.left);
  }
  const clamp = (value: number, max: number) => Math.round(Math.max(0, Math.min(value, Math.max(0, max))));
  return {
    top: clamp(insets.top, view.height / 2),
    bottom: clamp(insets.bottom, view.height - 120),
    left: clamp(insets.left, view.width / 2),
    right: clamp(insets.right, view.width - 120),
  };
};

/** A tall panel in the right part of the screen is a drawer; a wide one in the lower part is a sheet. */
const autoEdge = (rect: OverlayObstacle['rect'], view: { width: number; height: number }): OverlayEdge | null =>
  rect.left > view.width * 0.35 && rect.height > view.height * 0.4 ? 'right'
    : rect.top > view.height * 0.3 && rect.width > view.width * 0.6 ? 'bottom'
      : null;

const registry = new Map<Element, OverlayObstacleEdge>();
const listeners = new Set<() => void>();
let published: OverlayInsets = NO_INSETS;
let frame = 0;
let observer: ResizeObserver | null = null;

const readObstacles = (exclude?: Element | null): OverlayObstacle[] => [...registry]
  // An overlay that lives inside an obstacle (a tip inside a tool drawer) keeps to that obstacle, not outside it.
  .filter(([element]) => element.isConnected && !(exclude && element.contains(exclude)))
  .map(([element, edge]) => ({ edge, rect: element.getBoundingClientRect() }));

/** The free area right now, optionally ignoring obstacles that contain `exclude`. */
export const readOverlayInsets = (exclude?: Element | null): OverlayInsets =>
  typeof window === 'undefined' ? NO_INSETS : computeOverlayInsets(readObstacles(exclude), { width: window.innerWidth, height: window.innerHeight });

const publish = () => {
  frame = 0;
  const next = readOverlayInsets();
  if (next.top === published.top && next.right === published.right && next.bottom === published.bottom && next.left === published.left) return;
  published = next;
  const root = document.documentElement.style;
  for (const edge of ['top', 'right', 'bottom', 'left'] as const) root.setProperty(`--cf-overlay-safe-${edge}`, `${next[edge]}px`);
  for (const listener of listeners) listener();
};

const schedule = () => {
  if (frame || typeof window === 'undefined') return;
  frame = window.requestAnimationFrame(publish);
};

const ensureObserver = () => {
  if (observer || typeof window === 'undefined' || typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(schedule);
  // Body size changes catch most layout shifts that move an obstacle without resizing it.
  observer.observe(document.body);
  window.addEventListener('resize', schedule);
};

const releaseObserver = () => {
  if (registry.size || !observer) return;
  observer.disconnect();
  observer = null;
  window.removeEventListener('resize', schedule);
};

/** Register an element as persistent chrome on one screen edge while `active`. */
export function useOverlayObstacle(ref: RefObject<Element | null>, edge: OverlayObstacleEdge, active = true): void {
  useEffect(() => {
    const element = ref.current;
    if (!active || !element) return;
    ensureObserver();
    registry.set(element, edge);
    observer?.observe(element);
    schedule();
    return () => {
      registry.delete(element);
      observer?.unobserve(element);
      releaseObserver();
      schedule();
    };
  }, [ref, edge, active]);
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** Re-renders when the published insets change, for overlays positioned in script. */
export const useOverlayInsetsVersion = (): OverlayInsets => useSyncExternalStore(subscribe, () => published, () => NO_INSETS);
