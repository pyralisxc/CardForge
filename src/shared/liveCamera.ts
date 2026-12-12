"use client";

import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';

/** Where a camera looks: the world point at the viewport's origin and its zoom.
 * Shared code stays below the product layers, so this matches the spatial
 * domain's camera by shape rather than importing it. */
export interface CameraPose {
  x: number;
  y: number;
  zoom: number;
}

/**
 * One owner for a spatial camera that moves every frame.
 *
 * Gestures and camera animations write the live camera here. Frame listeners
 * apply it straight to the DOM (a world transform, grid variables, the zoom
 * label), so nothing re-renders while the camera moves. React reads only the
 * settled camera, which is published once motion rests, or at once when a
 * caller asks for it (a fit, a restore, the end of an animation). Anything
 * expensive that depends on the camera, such as culling, measuring tiles or
 * writing browser history, reads the settled camera.
 */
export interface LiveCamera {
  /** The camera as it is on screen right now. */
  read: () => CameraPose;
  /** The camera React last rendered with. */
  readSettled: () => CameraPose;
  /** True between a move and the moment it settles. */
  isMoving: () => boolean;
  /** Moves the live camera. With settle, React hears about it straight away. */
  move: (next: CameraPose, options?: { settle?: boolean }) => void;
  /** Publishes the live camera as settled now. */
  settle: () => void;
  /** Runs on every live move, and must only write to the DOM. */
  onFrame: (listener: (camera: CameraPose) => void) => () => void;
  subscribeSettled: (listener: () => void) => () => void;
  dispose: () => void;
}

const anyFrameListeners = new Set<() => void>();

/**
 * Runs after any live camera moves. Screen-space owners that follow world
 * content, such as the artifact scene while a card travels, listen here
 * instead of waiting for a React commit that no longer happens per frame.
 */
export const onAnyCameraFrame = (listener: () => void) => {
  anyFrameListeners.add(listener);
  return () => { anyFrameListeners.delete(listener); };
};

/** How long the camera must rest before React re-renders with it. */
export const LIVE_CAMERA_SETTLE_MS = 140;

const same = (a: CameraPose, b: CameraPose) => (
  Math.abs(a.x - b.x) < 0.0001 && Math.abs(a.y - b.y) < 0.0001 && Math.abs(a.zoom - b.zoom) < 0.0001
);

export const createLiveCamera = (initial: CameraPose, settleMs = LIVE_CAMERA_SETTLE_MS): LiveCamera => {
  let live: CameraPose = { ...initial };
  let settled: CameraPose = live;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const frameListeners = new Set<(camera: CameraPose) => void>();
  const settledListeners = new Set<() => void>();

  const clearTimer = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const settle = () => {
    clearTimer();
    if (same(settled, live)) return;
    settled = live;
    settledListeners.forEach((listener) => listener());
  };

  return {
    read: () => live,
    readSettled: () => settled,
    isMoving: () => timer !== null,
    move: (next, options) => {
      if (!same(live, next)) {
        live = { x: next.x, y: next.y, zoom: next.zoom };
        frameListeners.forEach((listener) => listener(live));
        anyFrameListeners.forEach((listener) => listener());
      }
      if (options?.settle) {
        settle();
        return;
      }
      if (same(settled, live)) {
        clearTimer();
        return;
      }
      clearTimer();
      timer = setTimeout(settle, settleMs);
    },
    settle,
    onFrame: (listener) => {
      frameListeners.add(listener);
      return () => { frameListeners.delete(listener); };
    },
    subscribeSettled: (listener) => {
      settledListeners.add(listener);
      return () => { settledListeners.delete(listener); };
    },
    // Listeners unsubscribe themselves; disposing only stops a pending settle.
    dispose: clearTimer,
  };
};

/** Creates a live camera that lives as long as the component. */
export const useLiveCamera = (initial: () => CameraPose): LiveCamera => {
  const [camera] = useState(() => createLiveCamera(initial()));
  useLayoutEffect(() => () => camera.dispose(), [camera]);
  return camera;
};

/** The settled camera, for anything that should re-render only when motion rests. */
export const useSettledCamera = (camera: LiveCamera): CameraPose => (
  useSyncExternalStore(camera.subscribeSettled, camera.readSettled, camera.readSettled)
);

/**
 * Applies the live camera to the DOM on every move, and again after each
 * render, so a React commit can never leave a stale camera on screen.
 */
export const useLiveCameraFrame = (camera: LiveCamera, apply: (camera: CameraPose) => void) => {
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useLayoutEffect(() => {
    applyRef.current(camera.read());
  });
  useLayoutEffect(() => camera.onFrame((next) => applyRef.current(next)), [camera]);
};
