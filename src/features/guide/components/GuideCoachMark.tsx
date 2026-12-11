"use client";

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { expandTargetLabels, showMeCandidates, targetLead, targetTokensIn, type GuideTargetId } from '../model/guideTargets';
import styles from './GuideSurface.module.css';

/** The one anchor convention: a real control carries data-guide-anchor="<id>". */
export const GUIDE_ANCHOR_ATTRIBUTE = 'data-guide-anchor';
const HIGHLIGHTED_ATTRIBUTE = 'data-guide-highlighted';

export interface Frame { top: number; left: number; width: number; height: number }

/**
 * A control counts as on screen only when a person could press it: it has a size and some of it is not
 * covered by something else (a tool layer, a dialog). Cards on a board may overlap each other, so the
 * middle and four inset points are tried. The Guide's own card and spotlight never count as cover.
 * A control scrolled out of view still counts, so the spotlight can bring it back.
 */
const isUncovered = (element: HTMLElement, box: DOMRect): boolean => {
  const cx = box.left + box.width / 2;
  const cy = box.top + box.height / 2;
  if (cx < 0 || cy < 0 || cx > window.innerWidth || cy > window.innerHeight) return true;
  const points = [[cx, cy], [box.left + box.width * 0.2, box.top + box.height * 0.2], [box.right - box.width * 0.2, box.top + box.height * 0.2],
    [box.left + box.width * 0.2, box.bottom - box.height * 0.2], [box.right - box.width * 0.2, box.bottom - box.height * 0.2]];
  return points.some(([x, y]) => {
    const hit = document.elementFromPoint(x, y);
    return !hit || element.contains(hit) || hit.contains(element) || Boolean(hit.closest('[data-guide]'));
  });
};

export const findGuideAnchor = (id: string, prefer?: RegExp): HTMLElement | null => {
  let first: HTMLElement | null = null;
  for (const element of document.querySelectorAll<HTMLElement>(`[${GUIDE_ANCHOR_ATTRIBUTE}="${CSS.escape(id)}"]`)) {
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0 || !isUncovered(element, box)) continue;
    // Several controls can carry one meaning (every starter tile); the preferred label wins, else the first.
    if (!prefer || prefer.test(element.textContent ?? '')) return element;
    first ??= element;
  }
  return first;
};

/** Scrolls an element into the middle of the screen when any part of it is out of view. Calm for reduced motion. */
const revealIfHidden = (element: HTMLElement) => {
  const box = element.getBoundingClientRect();
  if (box.top >= 0 && box.bottom <= window.innerHeight && box.left >= 0 && box.right <= window.innerWidth) return;
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ block: 'center', inline: 'nearest', behavior: calm ? 'auto' : 'smooth' });
};

/** The spotlight points at the control the person can press now: the furthest step of the path that is on screen. */
const findPathAnchor = (path: readonly GuideTargetId[], prefer?: Partial<Record<GuideTargetId, RegExp>>, standIns = true): { element: HTMLElement; id: GuideTargetId } | null => {
  for (const id of showMeCandidates(path)) {
    if (!standIns && !path.includes(id) && targetLead(id)) continue;
    const element = findGuideAnchor(id, prefer?.[id]);
    if (element) return { element, id };
  }
  return null;
};

/** Whether any control of the step's path is on screen now, so choosing the step needs no trip elsewhere. A stand-in (the Set's Open button) does not count: choosing the step goes there. */
export const isGuidePathOnScreen = (path: readonly GuideTargetId[] | undefined, prefer?: Partial<Record<GuideTargetId, RegExp>>): boolean =>
  Boolean(path?.length && typeof document !== 'undefined' && findPathAnchor(path, prefer, false));

/**
 * Spotlights the real control a Guide step names. It never captures input (the spotlight ignores pointer
 * events), follows scroll, resize and layout changes, and reports whether the anchor is on screen so
 * the panel can say where to go instead when it is not. Escape hides the spotlight for this step.
 */
export function useGuideAnchor(path: readonly GuideTargetId[] | undefined, enabled: boolean, prefer?: Partial<Record<GuideTargetId, RegExp>>, also?: readonly GuideTargetId[]): { visible: boolean; frame: Frame | null; extra: Frame[]; matchedId: GuideTargetId | null; hide: () => void } {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [extra, setExtra] = useState<Frame[]>([]);
  const [matchedId, setMatchedId] = useState<GuideTargetId | null>(null);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const anchorId = path?.length ? path.join('>') : undefined;
  const hidden = hiddenFor === anchorId;
  const active = Boolean(anchorId) && enabled && !hidden;


  useEffect(() => {
    if (!active || !anchorId) { setFrame(null); setExtra([]); setMatchedId(null); return; }
    let raf = 0;
    let marked: HTMLElement | null = null;
    const measure = () => {
      raf = 0;
      const found = findPathAnchor(path ?? [], prefer);
      const element = found?.element ?? null;
      setMatchedId((current) => current === (found?.id ?? null) ? current : found?.id ?? null);
      if (element !== marked) {
        marked?.removeAttribute(HIGHLIGHTED_ATTRIBUTE);
        element?.setAttribute(HIGHLIGHTED_ATTRIBUTE, 'true');
        marked = element;
        // The control may be off screen (the person scrolled, or it sits further down a phone's page): bring it back.
        if (element) revealIfHidden(element);
      }
      const others = (also ?? []).flatMap((id) => { const other = findGuideAnchor(id); return other && other !== element ? [other.getBoundingClientRect()] : []; })
        .map((box): Frame => ({ top: box.top, left: box.left, width: box.width, height: box.height }));
      setExtra((current) => current.length === others.length && current.every((box, index) => box.top === others[index].top && box.left === others[index].left && box.width === others[index].width && box.height === others[index].height) ? current : others);
      if (!element) { setFrame((current) => current ? null : current); return; }
      const box = element.getBoundingClientRect();
      setFrame((current) => current && current.top === box.top && current.left === box.left && current.width === box.width && current.height === box.height
        ? current : { top: box.top, left: box.left, width: box.width, height: box.height });
    };
    const schedule = () => { if (!raf) raf = requestAnimationFrame(measure); };
    // While the outline shows, Escape dismisses it first and does not also clear the person's selection.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !marked) return;
      event.stopPropagation();
      setHiddenFor(anchorId);
    };
    measure();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'style', 'hidden'] });
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    window.addEventListener('keydown', onKey, true);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      window.removeEventListener('keydown', onKey, true);
      marked?.removeAttribute(HIGHLIGHTED_ATTRIBUTE);
    };
    // The path is identified by anchorId; its contents never change without it changing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, anchorId]);

  return { visible: Boolean(frame), frame, extra, matchedId, hide: () => anchorId && setHiddenFor(anchorId) };
}

/**
 * The spotlight: a ring around the real control (and, for a step that names one, the card being changed).
 * The page is never dimmed, so the person keeps seeing their own work around it. It ignores pointer events,
 * so the controls and the rest of the page stay usable. Decorative: the card's text names the control for everyone.
 */
export function GuideOutline({ frame, extra = [] }: { frame: Frame; extra?: Frame[] }) {
  const pad = 6;
  const padded = (box: Frame): Frame => ({ top: box.top - pad, left: box.left - pad, width: box.width + pad * 2, height: box.height + pad * 2 });
  const rings = [frame, ...extra].map(padded);
  // Drawn at the page root, so it sits under the Guide card and over everything else wherever the card is mounted.
  return createPortal(<>
    {rings.map((ring, index) => <div key={index} className={styles.outline} aria-hidden="true" {...(index === 0 ? { 'data-guide-outline': '' } : { 'data-guide-outline-extra': '' })}
      style={{ top: ring.top, left: ring.left, width: ring.width, height: ring.height }} />)}
  </>, document.body);
}

/**
 * True while a menu is open that does not hold the lit control: the Guide card steps aside so it never
 * sits on top of a menu the person is using.
 */
export function useOpenMenuElsewhere(enabled: boolean): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!enabled) { setOpen(false); return; }
    const check = () => {
      const menus = [...document.querySelectorAll('[role="menu"]')];
      setOpen(menus.length > 0 && !menus.some((menu) => menu.querySelector(`[${HIGHLIGHTED_ATTRIBUTE}]`)));
    };
    let raf = 0;
    const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; check(); }); };
    check();
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true });
    return () => { if (raf) cancelAnimationFrame(raf); observer.disconnect(); };
  }, [enabled]);
  return open;
}

/** The name a person sees on the real control (its accessible name, else its text), or null when it is not on screen. */
export const readGuideAnchorLabel = (id: GuideTargetId): string | null => {
  const element = findGuideAnchor(id);
  if (!element) return null;
  const name = element.getAttribute('aria-label')?.trim() || element.textContent?.trim() || element.getAttribute('title')?.trim();
  return name || null;
};



/**
 * Expands {target} tokens in coach text with the label read from each real control, and keeps them
 * current while the layout changes. Controls that are not on screen use their written fallback label.
 */
export function useGuideText(text: string | undefined): string {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!text || !targetTokensIn(text).length) return;
    let raf = 0;
    const schedule = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; setVersion((value) => value + 1); }); };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label', 'class', 'hidden'] });
    return () => { if (raf) cancelAnimationFrame(raf); observer.disconnect(); };
  }, [text]);
  void version;
  return text ? expandTargetLabels(text, readGuideAnchorLabel) : '';
}
