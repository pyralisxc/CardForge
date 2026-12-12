"use client";

import { useEffect, useRef, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

export type SpatialPoint = { clientX: number; clientY: number };

export interface SpatialViewportProjection {
  zoom: number;
  scrollLeft: number;
  scrollTop: number;
  offsetX?: number;
  offsetY?: number;
}

export interface SpatialViewportSize {
  width: number;
  height: number;
}

export interface SpatialWorldSize {
  width: number;
  height: number;
}

export interface SpatialScrollPosition {
  left: number;
  top: number;
}

export interface SpatialViewportGeometry {
  zoom: number;
  offsetX: number;
  offsetY: number;
  surfaceWidth: number;
  surfaceHeight: number;
}

export const clampSpatialScroll = (value: number, surface: number, viewport: number) => (
  Math.max(0, Math.min(Math.max(0, surface - viewport), value))
);

export const getSpatialViewportGeometry = ({
  viewport,
  world,
  zoom,
}: {
  viewport: SpatialViewportSize;
  world: SpatialWorldSize;
  zoom: number;
}): SpatialViewportGeometry => {
  const safeZoom = Math.max(Number.EPSILON, zoom);
  const scaledWidth = Math.max(1, world.width) * safeZoom;
  const scaledHeight = Math.max(1, world.height) * safeZoom;
  return {
    zoom: safeZoom,
    offsetX: Math.max(0, (Math.max(1, viewport.width) - scaledWidth) / 2),
    offsetY: Math.max(0, (Math.max(1, viewport.height) - scaledHeight) / 2),
    surfaceWidth: Math.max(Math.max(1, viewport.width), scaledWidth),
    surfaceHeight: Math.max(Math.max(1, viewport.height), scaledHeight),
  };
};

export const projectSpatialScrollToWorldOrigin = (
  scroll: SpatialScrollPosition,
  geometry: SpatialViewportGeometry,
) => ({
  x: Math.max(0, (scroll.left - geometry.offsetX) / Math.max(Number.EPSILON, geometry.zoom)),
  y: Math.max(0, (scroll.top - geometry.offsetY) / Math.max(Number.EPSILON, geometry.zoom)),
});

export const getSpatialCenteredScroll = ({
  point,
  viewport,
  geometry,
}: {
  point: { x: number; y: number };
  viewport: SpatialViewportSize;
  geometry: SpatialViewportGeometry;
}): SpatialScrollPosition => ({
  left: clampSpatialScroll(
    point.x * geometry.zoom + geometry.offsetX - viewport.width / 2,
    geometry.surfaceWidth,
    viewport.width,
  ),
  top: clampSpatialScroll(
    point.y * geometry.zoom + geometry.offsetY - viewport.height / 2,
    geometry.surfaceHeight,
    viewport.height,
  ),
});

export const getSpatialAnchoredZoomTarget = ({
  scroll,
  viewport,
  currentGeometry,
  nextGeometry,
  focalPoint,
  previousFocalPoint = focalPoint,
}: {
  scroll: SpatialScrollPosition;
  viewport: SpatialViewportSize;
  currentGeometry: SpatialViewportGeometry;
  nextGeometry: SpatialViewportGeometry;
  focalPoint?: { x: number; y: number };
  previousFocalPoint?: { x: number; y: number };
}) => {
  const local = focalPoint ?? { x: viewport.width / 2, y: viewport.height / 2 };
  const previous = previousFocalPoint ?? local;
  const worldPoint = {
    x: (scroll.left + previous.x - currentGeometry.offsetX) / Math.max(Number.EPSILON, currentGeometry.zoom),
    y: (scroll.top + previous.y - currentGeometry.offsetY) / Math.max(Number.EPSILON, currentGeometry.zoom),
  };
  const nextScroll = {
    left: clampSpatialScroll(
      worldPoint.x * nextGeometry.zoom + nextGeometry.offsetX - local.x,
      nextGeometry.surfaceWidth,
      viewport.width,
    ),
    top: clampSpatialScroll(
      worldPoint.y * nextGeometry.zoom + nextGeometry.offsetY - local.y,
      nextGeometry.surfaceHeight,
      viewport.height,
    ),
  };
  return {
    worldPoint,
    scroll: nextScroll,
    worldOrigin: projectSpatialScrollToWorldOrigin(nextScroll, nextGeometry),
  };
};

/** Canonical client -> world projection for creator spatial surfaces. */
export const projectClientPointToSpatialWorld = (
  point: SpatialPoint,
  bounds: { left: number; top: number },
  projection: SpatialViewportProjection,
) => ({
  x: (projection.scrollLeft + point.clientX - bounds.left - (projection.offsetX ?? 0)) / Math.max(Number.EPSILON, projection.zoom),
  y: (projection.scrollTop + point.clientY - bounds.top - (projection.offsetY ?? 0)) / Math.max(Number.EPSILON, projection.zoom),
});

export const scrollSpatialViewportProgrammatically = ({
  viewport,
  target,
  behavior = 'auto',
  onRelease,
  smoothSettleMs = 96,
  smoothFallbackMs = 1_600,
}: {
  viewport: HTMLElement;
  target: SpatialScrollPosition;
  behavior?: ScrollBehavior;
  onRelease: () => void;
  smoothSettleMs?: number;
  smoothFallbackMs?: number;
}): (() => void) => {
  let active = true;
  let settleTimer: ReturnType<typeof setTimeout> | null = null;
  let fallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let firstFrame: number | null = null;
  let secondFrame: number | null = null;

  const cleanup = () => {
    viewport.removeEventListener('scroll', onScroll);
    viewport.removeEventListener('scrollend', release);
    viewport.removeEventListener('pointerdown', release);
    viewport.removeEventListener('wheel', release);
    if (settleTimer !== null) clearTimeout(settleTimer);
    if (fallbackTimer !== null) clearTimeout(fallbackTimer);
    if (firstFrame !== null) cancelAnimationFrame(firstFrame);
    if (secondFrame !== null) cancelAnimationFrame(secondFrame);
    settleTimer = null;
    fallbackTimer = null;
    firstFrame = null;
    secondFrame = null;
  };
  const cancel = () => {
    if (!active) return;
    active = false;
    cleanup();
  };
  function release() {
    if (!active) return;
    active = false;
    cleanup();
    onRelease();
  }
  function onScroll() {
    if (!active || behavior !== 'smooth') return;
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(release, smoothSettleMs);
  }

  // Direct manipulation immediately returns camera ownership to the viewport.
  viewport.addEventListener('pointerdown', release, { passive: true });
  viewport.addEventListener('wheel', release, { passive: true });

  const distance = Math.hypot(viewport.scrollLeft - target.left, viewport.scrollTop - target.top);
  if (behavior === 'smooth' && distance > 0.5) {
    viewport.addEventListener('scroll', onScroll, { passive: true });
    viewport.addEventListener('scrollend', release, { once: true });
    fallbackTimer = setTimeout(release, smoothFallbackMs);
    viewport.scrollTo({ ...target, behavior });
  } else {
    viewport.scrollTo({ ...target, behavior });
    firstFrame = requestAnimationFrame(() => {
      firstFrame = null;
      secondFrame = requestAnimationFrame(() => {
        secondFrame = null;
        release();
      });
    });
  }

  return cancel;
};
export interface SpatialResolvedPointerStart {
  button: number;
  pointerId: number;
  clientX: number;
  clientY: number;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
}

export type SpatialPointerTargetResolution = {
  target?: HTMLElement;
  onTap: (at: number) => void;
  allowHold?: boolean;
} | null;
export type SpatialPointerTargetResolver = (
  point: SpatialPoint,
  event: ReactPointerEvent<HTMLDivElement>,
) => SpatialPointerTargetResolution;
export type SpatialResolvedPointerDownHandler = (
  target: HTMLElement,
  event: SpatialResolvedPointerStart,
) => void;

type Gesture = { start: SpatialPoint; last: SpatialPoint; mode: 'pending' | 'drag' | 'pan' | 'pinch'; target: HTMLElement; resolution: SpatialPointerTargetResolution; startEvent?: SpatialResolvedPointerStart };

export const getSpatialDirectionForKey = (key: string): 'up' | 'down' | 'left' | 'right' | null => {
  const normalized = key.length === 1 ? key.toLocaleLowerCase() : key;
  return normalized === 'ArrowUp' || normalized === 'w' ? 'up'
    : normalized === 'ArrowDown' || normalized === 's' ? 'down'
      : normalized === 'ArrowLeft' || normalized === 'a' ? 'left'
        : normalized === 'ArrowRight' || normalized === 'd' ? 'right'
          : null;
};

const isSpatialInteractiveTarget = (target: EventTarget | null) => (
  target instanceof Element
  && Boolean(target.closest('button, a, input, textarea, select, [contenteditable="true"], [role="button"], [role="menuitem"], [role="option"]'))
);

const shouldZoomSpatialWheel = (event: WheelEvent) => (
  event.ctrlKey
  || event.metaKey
  || event.deltaMode !== 0
  || (Math.abs(event.deltaX) < 1 && Math.abs(event.deltaY) >= 24)
);
const pinch = (points: SpatialPoint[]) => ({
  distance: Math.max(1, Math.hypot(points[1].clientX - points[0].clientX, points[1].clientY - points[0].clientY)),
  center: { clientX: (points[0].clientX + points[1].clientX) / 2, clientY: (points[0].clientY + points[1].clientY) / 2 },
});

const originatesInsideViewport = (event: { currentTarget: HTMLElement; target: EventTarget | null }) => (
  event.target instanceof Node && event.currentTarget.contains(event.target)
);

/** Viewports own pan/pinch intent; their existing object handlers own authored moves.
 * Keep touch-action:none on this viewport so the browser cannot cancel a hold or pinch.
 *
 * React portal events still propagate through their component ancestors even though the
 * popup/dialog is not a DOM descendant of the viewport. Spatial ownership is physical:
 * only events whose DOM target is actually inside this viewport may start or suppress a
 * gesture. This keeps menus, dialogs, and tool overlays from being captured as canvas input.
 */
export function useSpatialGestures({ viewportRef, zoom, changeZoom, panByScreen, cancelDrag, resolvePointerTarget, onResolvedPointerDown, onEmptySpaceHold, disabled = false, allowHold = true }: {
  viewportRef: RefObject<HTMLDivElement | null>;
  /** The zoom gestures multiply from. Pass a reader when the camera moves outside React renders. */
  zoom: number | (() => number);
  changeZoom: (zoom: number, point?: SpatialPoint, previousPoint?: SpatialPoint) => void;
  panByScreen?: (delta: { x: number; y: number }) => void;
  cancelDrag?: () => void;
  resolvePointerTarget?: SpatialPointerTargetResolver;
  onResolvedPointerDown?: SpatialResolvedPointerDownHandler;
  onEmptySpaceHold?: (point: SpatialPoint, pointerId: number, viewport: HTMLDivElement) => void;
  disabled?: boolean;
  allowHold?: boolean;
}) {
  const current = useRef({ zoom, changeZoom, panByScreen, cancelDrag, resolvePointerTarget, onResolvedPointerDown, onEmptySpaceHold, disabled });
  current.current = { zoom, changeZoom, panByScreen, cancelDrag, resolvePointerTarget, onResolvedPointerDown, onEmptySpaceHold, disabled };
  const readZoom = () => {
    const value = current.current.zoom;
    return typeof value === 'function' ? value() : value;
  };
  const points = useRef(new Map<number, SpatialPoint>());
  const gesture = useRef<Gesture | null>(null);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);
  const initialPinch = useRef<{ distance: number; zoom: number; previousCenter: SpatialPoint } | null>(null);
  const pinchFrame = useRef<number | null>(null);
  const clearHold = () => {
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    gesture.current?.target.removeAttribute('data-spatial-held');
  };
  const projectPinch = () => {
    if (pinchFrame.current !== null) cancelAnimationFrame(pinchFrame.current);
    pinchFrame.current = null;
    const initial = initialPinch.current;
    if (!initial || points.current.size < 2) return;
    const next = pinch([...points.current.values()]);
    current.current.changeZoom(initial.zoom * next.distance / initial.distance, next.center, initial.previousCenter);
    initial.previousCenter = next.center;
  };

  useEffect(() => {
    const node = viewportRef.current;
    if (!node) return;
    const wheel = (event: WheelEvent) => {
      if (current.current.disabled) return;
      if (shouldZoomSpatialWheel(event)) {
        event.preventDefault();
        current.current.changeZoom(readZoom() * Math.exp(-event.deltaY * 0.006), event);
        return;
      }
      if (!current.current.panByScreen || (event.deltaX === 0 && event.deltaY === 0)) return;
      event.preventDefault();
      current.current.panByScreen({ x: event.deltaX, y: event.deltaY });
    };
    node.addEventListener('wheel', wheel, { passive: false });
    return () => node.removeEventListener('wheel', wheel);
  });
  useEffect(() => () => { clearHold(); if (pinchFrame.current !== null) cancelAnimationFrame(pinchFrame.current); }, []);

  const stop = (event: ReactPointerEvent<HTMLDivElement>) => { event.preventDefault(); event.stopPropagation(); };
  const pointerStart = (event: ReactPointerEvent<HTMLDivElement>): SpatialResolvedPointerStart => ({
    button: event.button,
    pointerId: event.pointerId,
    clientX: event.clientX,
    clientY: event.clientY,
    shiftKey: event.shiftKey,
    metaKey: event.metaKey,
    ctrlKey: event.ctrlKey,
  });
  return {
    onPointerDownCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || !originatesInsideViewport(event)) return;
      const point = { clientX: event.clientX, clientY: event.clientY };
      if (event.pointerType !== 'touch') {
        suppressClick.current = false;
        const middlePan = event.pointerType === 'mouse' && event.button === 1;
        const openFieldPan = event.button === 0 && !event.shiftKey && !isSpatialInteractiveTarget(event.target);
        if (!middlePan && !openFieldPan) return;
        points.current.set(event.pointerId, point);
        gesture.current = { start: point, last: point, mode: middlePan ? 'pan' : 'pending', target: event.currentTarget, resolution: null, startEvent: pointerStart(event) };
        event.currentTarget.setPointerCapture(event.pointerId);
        if (openFieldPan && allowHold) {
          const heldViewport = event.currentTarget;
          const heldPointerId = event.pointerId;
          holdTimer.current = setTimeout(() => {
            if (gesture.current?.mode !== 'pending') return;
            gesture.current.mode = 'drag';
            current.current.onEmptySpaceHold?.(point, heldPointerId, heldViewport);
          }, 350);
        }
        stop(event);
        return;
      }
      points.current.set(event.pointerId, point);
      if (points.current.size > 1) {
        clearHold();
        if (gesture.current) gesture.current.mode = 'pinch';
        current.current.cancelDrag?.();
        const initial = pinch([...points.current.values()]);
        initialPinch.current = { distance: initial.distance, zoom: readZoom(), previousCenter: initial.center };
        suppressClick.current = true;
        stop(event);
        return;
      }

      suppressClick.current = false;
      const resolution = current.current.resolvePointerTarget?.(point, event) ?? null;
      if (resolution) {
        const target = resolution.target ?? event.currentTarget;
        const startEvent = pointerStart(event);
        gesture.current = { start: point, last: point, mode: 'pending', target, resolution, startEvent };
        event.currentTarget.setPointerCapture(event.pointerId);
        if (resolution.target) target.setAttribute('data-spatial-acquired', 'true');
        if (allowHold && resolution.target && resolution.allowHold !== false) holdTimer.current = setTimeout(() => {
          const state = gesture.current;
          if (!state || state.mode !== 'pending' || !state.resolution?.target || !state.startEvent) return;
          state.mode = 'drag';
          state.target.setAttribute('data-spatial-held', 'true');
          current.current.onResolvedPointerDown?.(state.target, state.startEvent);
          state.target.setPointerCapture(state.startEvent.pointerId);
        }, 350);
        // Resolved acquisition owns this pointer until it becomes a pan, hold-drag,
        // pinch, or completed tap. Descendant handlers must not also start a move.
        stop(event);
        return;
      }

      const target = (event.target as HTMLElement).closest<HTMLElement>('button[data-artifact-id], button[id^="set-"]') ?? event.currentTarget;
      const immediate = event.currentTarget.dataset.arrangeMode === 'true';
      gesture.current = { start: point, last: point, mode: immediate ? 'drag' : 'pending', target, resolution: null, startEvent: pointerStart(event) };
      // Descendant object handlers may replace capture to retain their own target.
      target.setPointerCapture(event.pointerId);
      const heldViewport = event.currentTarget;
      const heldTarget = event.target as HTMLElement;
      const heldPointerId = event.pointerId;
      if (allowHold && !immediate) holdTimer.current = setTimeout(() => {
        if (gesture.current?.mode !== 'pending') return;
        gesture.current.mode = 'drag';
        target.setAttribute('data-spatial-held', 'true');
        const heldControl = heldTarget.closest<HTMLElement>('button, input, [data-set-object]');
        if (target === heldViewport && (!heldControl || !heldViewport.contains(heldControl))) {
          current.current.onEmptySpaceHold?.(point, heldPointerId, heldViewport);
        }
      }, 350);
    },
    onPointerMoveCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || !points.current.has(event.pointerId)) return;
      const point = { clientX: event.clientX, clientY: event.clientY };
      points.current.set(event.pointerId, point);
      const state = gesture.current;
      if (!state) return;
      if (points.current.size > 1) {
        // Both fingers can update before React commits. Project their shared
        // center once per frame instead of applying two half-updated cameras.
        if (pinchFrame.current === null) pinchFrame.current = requestAnimationFrame(projectPinch);
        stop(event);
        return;
      }
      if (state.mode === 'pinch') { stop(event); return; }
      if (state.mode === 'pending' && Math.hypot(point.clientX - state.start.clientX, point.clientY - state.start.clientY) > 8) {
        clearHold();
        state.mode = 'pan';
        current.current.cancelDrag?.();
      }
      if (state.mode === 'pan') {
        const delta = { x: state.last.clientX - point.clientX, y: state.last.clientY - point.clientY };
        if (current.current.panByScreen) current.current.panByScreen(delta);
        else event.currentTarget.scrollBy(delta.x, delta.y);
        suppressClick.current = true;
      }
      state.last = point;
      if (state.mode !== 'drag') stop(event);
    },
    onPointerUpCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (disabled || !points.current.has(event.pointerId)) return;
      const state = gesture.current;
      const mode = state?.mode;
      const resolvedTap = mode === 'pending' ? state?.resolution : null;
      if (pinchFrame.current !== null) projectPinch();
      if (resolvedTap) {
        resolvedTap.onTap(event.timeStamp);
        suppressClick.current = true;
      }
      clearHold();
      points.current.delete(event.pointerId);
      const target = state?.target;
      target?.removeAttribute('data-spatial-acquired');
      if (!points.current.size) { gesture.current = null; initialPinch.current = null; }
      if (mode === 'pinch' || mode === 'pan' || resolvedTap) stop(event);
    },
    onPointerCancelCapture: (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!points.current.has(event.pointerId)) return;
      const target = gesture.current?.target;
      clearHold();
      target?.removeAttribute('data-spatial-acquired');
      if (pinchFrame.current !== null) cancelAnimationFrame(pinchFrame.current);
      pinchFrame.current = null;
      initialPinch.current = null;
      points.current.clear();
      gesture.current = null;
      suppressClick.current = true;
      current.current.cancelDrag?.();
      stop(event);
    },
    onClickCapture: (event: ReactMouseEvent<HTMLDivElement>) => {
      if (!originatesInsideViewport(event) || !suppressClick.current || event.detail === 0) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopPropagation();
    },
    onKeyDown: (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (disabled || event.target !== event.currentTarget || !current.current.panByScreen) return;
      const direction = getSpatialDirectionForKey(event.key);
      if (!direction) return;
      event.preventDefault();
      const amount = event.shiftKey ? 120 : 48;
      current.current.panByScreen({
        x: direction === 'left' ? -amount : direction === 'right' ? amount : 0,
        y: direction === 'up' ? -amount : direction === 'down' ? amount : 0,
      });
    },
    onContextMenu: (event: ReactMouseEvent<HTMLDivElement>) => {
      if (originatesInsideViewport(event) && gesture.current) event.preventDefault();
    },
  };
}
