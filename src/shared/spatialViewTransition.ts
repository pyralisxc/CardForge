import { flushSync } from 'react-dom';
import { readActiveMotionProfile } from './motion';

export const SPATIAL_TRANSITION_ATTRIBUTE = 'data-cf-spatial';
const EXPAND_NAME = 'cf-set-expand';

/**
 * Opens or closes a Set in place with the browser's View Transitions API:
 * the Set's tile and its full surface share one transition name, so the
 * browser grows the tile into the Set (and folds it back) while the rest of
 * the Desk zooms past. React state changes run synchronously inside the
 * transition so the new snapshot is the committed layout. Without support or
 * with reduced motion, the update simply runs.
 */
export function runSpatialTransition(element: HTMLElement | null, direction: 'open' | 'close', update: () => void) {
  const root = typeof document === 'undefined' ? null : document.documentElement;
  if (!root || !element || !('startViewTransition' in document) || readActiveMotionProfile().reduced || root.hasAttribute(SPATIAL_TRANSITION_ATTRIBUTE)) {
    update();
    return;
  }
  const rect = element.getBoundingClientRect();
  root.style.setProperty('--cf-expand-origin', `${Math.round(rect.left + rect.width / 2)}px ${Math.round(rect.top + rect.height / 2)}px`);
  root.setAttribute(SPATIAL_TRANSITION_ATTRIBUTE, direction);
  element.style.viewTransitionName = EXPAND_NAME;
  let transition: ViewTransition | null = null;
  // While a view transition runs the page is not hit-testable (input lands on
  // <html>), so any press, key or wheel finishes the move at once.
  const skip = () => transition?.skipTransition();
  const inputs = ['pointerdown', 'keydown', 'wheel'] as const;
  const cleanUp = () => {
    for (const type of inputs) window.removeEventListener(type, skip, true);
    element.style.viewTransitionName = '';
    root.removeAttribute(SPATIAL_TRANSITION_ATTRIBUTE);
    root.style.removeProperty('--cf-expand-origin');
  };
  try {
    transition = document.startViewTransition(() => { flushSync(update); });
    for (const type of inputs) window.addEventListener(type, skip, { capture: true, passive: true });
    transition.finished.then(cleanUp, cleanUp);
  } catch {
    cleanUp();
    update();
  }
}
