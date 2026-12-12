import { flushSync } from 'react-dom';
import { readActiveMotionProfile, type CubicBezier } from './motion';

export const SPATIAL_TRANSITION_ATTRIBUTE = 'data-cf-spatial';

/** How far the Desk appears to travel past the camera as a Set opens. */
export const DESK_ZOOM_PAST_SCALE = 1.12;

const cubicBezier = ([x1, y1, x2, y2]: CubicBezier) => `cubic-bezier(${x1}, ${y1}, ${x2}, ${y2})`;

const COPY_IDENTITY_ATTRIBUTE = /^(id|for|name|aria-(labelledby|describedby|controls)|data-(guide-.+|set-object|desk-set-object-id|desk-world|desk-viewport|scene-.+|artifact-id|artifact-unique-id|card-id))$/u;

let finishRunning: (() => void) | null = null;

/** A still, inert copy of what is on screen, for the part of the view that is leaving. */
function paintedCopy(source: HTMLElement, hide: string[]) {
  const copy = source.cloneNode(true) as HTMLElement;
  for (const selector of hide) copy.querySelectorAll<HTMLElement>(selector).forEach((node) => { node.style.visibility = 'hidden'; });
  // The copy keeps its look but none of the names the app, the Guide or a
  // test find live parts by, so nothing reaches into it while it fades.
  for (const node of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of node.getAttributeNames()) {
      if (COPY_IDENTITY_ATTRIBUTE.test(name)) node.removeAttribute(name);
    }
  }
  // Inert keeps it out of focus and the accessibility tree; aria-hidden is
  // left off because the Desk hides aria-hidden tiles from view.
  copy.setAttribute('inert', '');
  copy.style.visibility = 'visible';
  copy.setAttribute('data-spatial-transition-copy', '');
  copy.style.pointerEvents = 'none';
  return copy;
}

/** Places a copy at the screen rectangle its source had, inside the viewport. */
function placeCopy(copy: HTMLElement, viewport: HTMLElement, rect: DOMRect, zIndex: number) {
  const box = viewport.getBoundingClientRect();
  Object.assign(copy.style, {
    position: 'absolute',
    margin: '0px',
    zIndex: String(zIndex),
    left: `${rect.left - box.left - viewport.clientLeft + viewport.scrollLeft}px`,
    top: `${rect.top - box.top - viewport.clientTop + viewport.scrollTop}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  });
}

function clipTo(outer: DOMRect, inner: DOMRect, radius: number) {
  const top = Math.max(0, inner.top - outer.top);
  const left = Math.max(0, inner.left - outer.left);
  const right = Math.max(0, outer.right - inner.right);
  const bottom = Math.max(0, outer.bottom - inner.bottom);
  return `inset(${top}px ${right}px ${bottom}px ${left}px round ${radius}px)`;
}

const centerIn = (rect: DOMRect, outer: DOMRect) => `${rect.left + rect.width / 2 - outer.left}px ${rect.top + rect.height / 2 - outer.top}px`;

/**
 * Opens a Set out of its Desk tile, or folds it back, on one clock.
 *
 * React commits the new layout synchronously first, so the motion runs on live
 * content rather than a frozen picture. Then the Set surface opens out of the
 * tile's rectangle (or a still copy of it folds back into the tile), the Desk
 * around it zooms past (or back), and the cards travel in the artifact scene,
 * all on the motion profile's one duration and curve, starting in the same
 * frame. The part of the view that is leaving is an inert copy removed when
 * the move ends. Any press, key or wheel lands the move at once. With reduced
 * motion the update simply runs.
 */
export function runSpatialTransition(element: HTMLElement | null, direction: 'open' | 'close', update: () => void) {
  finishRunning?.();
  const root = typeof document === 'undefined' ? null : document.documentElement;
  const motion = readActiveMotionProfile();
  const viewport = element?.closest<HTMLElement>('[data-desk-viewport]') ?? null;
  if (!root || !element || !viewport || motion.reduced || typeof element.animate !== 'function') {
    update();
    return;
  }
  const setObjectId = element.getAttribute('data-desk-set-object-id') ?? '';
  const tileSelector = `[data-desk-set-object-id="${CSS.escape(setObjectId)}"]`;
  const durationMs = direction === 'open' ? motion.zoomInMs : motion.zoomOutMs;
  const easing = cubicBezier(direction === 'open' ? motion.zoomInEase : motion.zoomOutEase);
  const timing: KeyframeAnimationOptions = { duration: durationMs, easing, fill: 'both' };
  const sizerOf = () => viewport.querySelector<HTMLElement>(':scope > * > [data-desk-world]')?.parentElement ?? null;

  // Copy the leaving view before React replaces it.
  const elementRect = element.getBoundingClientRect();
  const sizerBefore = direction === 'open' ? sizerOf() : null;
  const sizerRect = sizerBefore?.getBoundingClientRect() ?? null;
  const leaving = direction === 'open'
    ? (sizerBefore ? paintedCopy(sizerBefore, [tileSelector]) : null)
    : paintedCopy(element, ['[data-artifact-id]', '[data-scene-inline-board]', '[data-scene-inline-stack]']);

  root.setAttribute(SPATIAL_TRANSITION_ATTRIBUTE, direction);
  try {
    flushSync(update);
  } catch (error) {
    root.removeAttribute(SPATIAL_TRANSITION_ATTRIBUTE);
    throw error;
  }

  const animations: Animation[] = [];
  const sizer = sizerOf();
  if (direction === 'open') {
    const surface = viewport.querySelector<HTMLElement>(`${tileSelector}[data-presentation="focused"]`);
    if (surface) {
      animations.push(surface.animate({ clipPath: [clipTo(surface.getBoundingClientRect(), elementRect, 10), 'inset(0px 0px 0px 0px round 0px)'] }, timing));
    }
    if (leaving && sizerRect) {
      placeCopy(leaving, viewport, sizerRect, 0);
      leaving.style.transformOrigin = centerIn(elementRect, sizerRect);
      viewport.prepend(leaving);
      animations.push(leaving.animate({ scale: [1, DESK_ZOOM_PAST_SCALE], opacity: [1, 0] }, timing));
    }
  } else {
    const tileRect = viewport.querySelector<HTMLElement>(tileSelector)?.getBoundingClientRect() ?? null;
    if (sizer) {
      const sizerBox = sizer.getBoundingClientRect();
      sizer.style.transformOrigin = tileRect ? centerIn(tileRect, sizerBox) : '50% 50%';
      animations.push(sizer.animate({ scale: [DESK_ZOOM_PAST_SCALE, 1], opacity: [0, 1] }, timing));
    }
    if (leaving) {
      placeCopy(leaving, viewport, elementRect, 30);
      viewport.append(leaving);
      animations.push(leaving.animate([
        { clipPath: 'inset(0px 0px 0px 0px round 0px)', opacity: 1, offset: 0 },
        { opacity: 1, offset: 0.55 },
        { clipPath: tileRect ? clipTo(elementRect, tileRect, 10) : 'inset(50% 50% 50% 50% round 10px)', opacity: 0, offset: 1 },
      ], timing));
    }
  }

  const inputs = ['pointerdown', 'keydown', 'wheel'] as const;
  let done = false;
  function finish() {
    if (done) return;
    done = true;
    if (finishRunning === finish) finishRunning = null;
    for (const type of inputs) window.removeEventListener(type, finish, true);
    for (const animation of animations) animation.cancel();
    leaving?.remove();
    if (sizer) sizer.style.transformOrigin = '';
    root?.removeAttribute(SPATIAL_TRANSITION_ATTRIBUTE);
  }
  finishRunning = finish;
  if (!animations.length) { finish(); return; }
  for (const type of inputs) window.addEventListener(type, finish, { capture: true, passive: true });
  void Promise.all(animations.map((animation) => animation.finished)).then(finish, finish);
}
