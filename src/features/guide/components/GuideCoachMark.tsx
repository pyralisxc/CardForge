"use client";

import { useEffect, useState } from 'react';

import { expandTargetLabels, showMeCandidates, targetTokensIn, type GuideTargetId } from '../model/guideTargets';
import styles from './GuideSurface.module.css';

/** The one anchor convention: a real control carries data-guide-anchor="<id>". */
export const GUIDE_ANCHOR_ATTRIBUTE = 'data-guide-anchor';
const HIGHLIGHTED_ATTRIBUTE = 'data-guide-highlighted';

export interface Frame { top: number; left: number; width: number; height: number }

export const findGuideAnchor = (id: string, prefer?: RegExp): HTMLElement | null => {
  let first: HTMLElement | null = null;
  for (const element of document.querySelectorAll<HTMLElement>(`[${GUIDE_ANCHOR_ATTRIBUTE}="${CSS.escape(id)}"]`)) {
    const box = element.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) continue;
    // Several controls can carry one meaning (every starter tile); the preferred label wins, else the first.
    if (!prefer || prefer.test(element.textContent ?? '')) return element;
    first ??= element;
  }
  return first;
};

/** The spotlight points at the control the person can press now: the furthest step of the path that is on screen. */
const findPathAnchor = (path: readonly GuideTargetId[], prefer?: Partial<Record<GuideTargetId, RegExp>>): { element: HTMLElement; id: GuideTargetId } | null => {
  for (const id of showMeCandidates(path)) {
    const element = findGuideAnchor(id, prefer?.[id]);
    if (element) return { element, id };
  }
  return null;
};

/**
 * Spotlights the real control a Guide step names. It never captures input (the spotlight ignores pointer
 * events), follows scroll, resize and layout changes, and reports whether the anchor is on screen so
 * the panel can say where to go instead when it is not. Escape hides the spotlight for this step.
 */
export function useGuideAnchor(path: readonly GuideTargetId[] | undefined, enabled: boolean, prefer?: Partial<Record<GuideTargetId, RegExp>>): { visible: boolean; frame: Frame | null; matchedId: GuideTargetId | null; hide: () => void } {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [matchedId, setMatchedId] = useState<GuideTargetId | null>(null);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const anchorId = path?.length ? path.join('>') : undefined;
  const hidden = hiddenFor === anchorId;
  const active = Boolean(anchorId) && enabled && !hidden;


  useEffect(() => {
    if (!active || !anchorId) { setFrame(null); setMatchedId(null); return; }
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
      }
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

  return { visible: Boolean(frame), frame, matchedId, hide: () => anchorId && setHiddenFor(anchorId) };
}

/**
 * The spotlight: the page dims everywhere except a cut-out around the real control (a huge shadow around
 * the outline). It ignores pointer events, so the control and the rest of the page stay usable.
 * Decorative: the popover text names the control for everyone.
 */
export function GuideOutline({ frame }: { frame: Frame }) {
  const pad = 6;
  return <div
    className={styles.outline}
    aria-hidden="true"
    data-guide-outline
    style={{ top: frame.top - pad, left: frame.left - pad, width: frame.width + pad * 2, height: frame.height + pad * 2 }}
  />;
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
