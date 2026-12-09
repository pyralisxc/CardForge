"use client";

import { useEffect, useState } from 'react';

import { type GuideTargetId } from '../model/guideTargets';
import styles from './GuideSurface.module.css';

/** The one anchor convention: a real control carries data-guide-anchor="<id>". */
export const GUIDE_ANCHOR_ATTRIBUTE = 'data-guide-anchor';
const HIGHLIGHTED_ATTRIBUTE = 'data-guide-highlighted';

interface Frame { top: number; left: number; width: number; height: number }

export const findGuideAnchor = (id: string): HTMLElement | null => {
  for (const element of document.querySelectorAll<HTMLElement>(`[${GUIDE_ANCHOR_ATTRIBUTE}="${CSS.escape(id)}"]`)) {
    const box = element.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) return element;
  }
  return null;
};

/**
 * Outlines the real control a Guide step names. It never captures input (the outline ignores pointer
 * events), follows scroll, resize and layout changes, and reports whether the anchor is on screen so
 * the panel can say where to go instead when it is not. Escape hides the outline for this step.
 */
export function useGuideAnchor(anchorId: GuideTargetId | undefined, enabled: boolean): { visible: boolean; frame: Frame | null; hide: () => void } {
  const [frame, setFrame] = useState<Frame | null>(null);
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  const hidden = hiddenFor === anchorId;
  const active = Boolean(anchorId) && enabled && !hidden;

  useEffect(() => {
    if (!active || !anchorId) { setFrame(null); return; }
    let raf = 0;
    let marked: HTMLElement | null = null;
    const measure = () => {
      raf = 0;
      const element = findGuideAnchor(anchorId);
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
  }, [active, anchorId]);

  return { visible: Boolean(frame), frame, hide: () => anchorId && setHiddenFor(anchorId) };
}

/** A soft outline around the anchor. Decorative: the panel text names the control for everyone. */
export function GuideOutline({ frame }: { frame: Frame }) {
  const pad = 4;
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


