"use client";

import { cameraTravel, readActiveMotionProfile } from '@/shared/motion';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';

import {
  useSpatialGestures,
  type SpatialPoint as ClientSpatialPoint,
  type SpatialPointerTargetResolution,
  type SpatialResolvedPointerStart,
} from '@/components/ui/spatial-viewport';
import {
  getSpatialEdgePanScreenVelocity,
  projectSpatialScreenToWorld,
  type SpatialCamera2D,
  type SpatialPoint,
  type SpatialRect,
  type SpatialViewportSize,
} from '@/domain/spatial';
import type { CreatorCamera } from '@/features/app-shell/client/environment';
import { useLiveCamera, useSettledCamera } from '@/shared/liveCamera';

export type SetCameraMode = 'fit-work' | 'fit-selection' | 'whole' | 'custom';

export interface SetCameraSnapshot {
  camera: SpatialCamera2D;
  mode: SetCameraMode;
}

const MIN_ZOOM = 0.04;
const MAX_ZOOM = 4;

const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));
const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;
const CAMERA_EPSILON = 0.0005;
const sameCamera = (left: SpatialCamera2D, right: SpatialCamera2D) => (
  Math.abs(left.x - right.x) <= CAMERA_EPSILON
  && Math.abs(left.y - right.y) <= CAMERA_EPSILON
  && Math.abs(left.zoom - right.zoom) <= CAMERA_EPSILON
);

export function useSetSpatialCamera({
  resetKey,
  disabled,
  viewportRef,
  viewport,
  camera,
  wholeBounds,
  wholeFrame,
  workFrame,
  selectionFrame,
  hasSelection,
  onCameraChange,
  onCancelDrag,
  resolvePointerTarget,
  onResolvedPointerDown,
  onEmptySpaceHold,
}: {
  resetKey: string;
  disabled: boolean;
  viewportRef: RefObject<HTMLDivElement | null>;
  viewport: SpatialViewportSize;
  camera: CreatorCamera;
  wholeBounds: SpatialRect;
  wholeFrame: SpatialCamera2D;
  workFrame: SpatialCamera2D;
  selectionFrame: SpatialCamera2D;
  hasSelection: boolean;
  onCameraChange: (camera: SpatialCamera2D) => void;
  onCancelDrag?: () => void;
  resolvePointerTarget?: (point: ClientSpatialPoint, event: ReactPointerEvent<HTMLDivElement>) => SpatialPointerTargetResolution;
  onResolvedPointerDown?: (target: HTMLElement, event: SpatialResolvedPointerStart) => void;
  onEmptySpaceHold?: (point: ClientSpatialPoint, pointerId: number, viewport: HTMLDivElement) => void;
}) {
  // The live camera owns every frame of a pan, zoom or fit. The Set's session
  // camera (and the browser history entry written from it) hears only the
  // settled camera, once motion rests.
  const live = useLiveCamera(() => ({ x: camera.x, y: camera.y, zoom: camera.zoom }));
  const settled = useSettledCamera(live);
  const onCameraChangeRef = useRef(onCameraChange);
  onCameraChangeRef.current = onCameraChange;
  const publishedRef = useRef<SpatialCamera2D[]>([]);
  // Subscribed before the fit below runs, so the first settled camera reaches the session.
  useLayoutEffect(() => live.subscribeSettled(() => {
    const next = live.readSettled();
    publishedRef.current = [...publishedRef.current.slice(-3), next];
    onCameraChangeRef.current(next);
  }), [live]);
  // A session camera this hook did not publish (a history restore, a cancelled
  // drag) moves the live camera to it at once.
  useLayoutEffect(() => {
    const incoming = { x: camera.x, y: camera.y, zoom: camera.zoom };
    if (sameCamera(incoming, live.readSettled())) return;
    if (publishedRef.current.some((published) => sameCamera(published, incoming))) return;
    live.move(incoming, { settle: true });
  }, [camera.x, camera.y, camera.zoom, live]);
  const modeRef = useRef<SetCameraMode>('fit-work');
  const animationRef = useRef<number | null>(null);
  const resetRef = useRef<string | null>(null);
  const [mode, setModeState] = useState<SetCameraMode>('fit-work');

  const stopAnimation = useCallback(() => {
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    animationRef.current = null;
  }, []);

  useEffect(() => stopAnimation, [stopAnimation]);

  const commitCamera = useCallback((next: SpatialCamera2D, settle = false) => {
    live.move({
      x: finite(next.x),
      y: finite(next.y),
      zoom: clamp(finite(next.zoom, 1), MIN_ZOOM, MAX_ZOOM),
    }, { settle });
  }, [live]);

  const setMode = useCallback((next: SetCameraMode) => {
    modeRef.current = next;
    setModeState((current) => current === next ? current : next);
  }, []);

  const animateTo = useCallback((target: SpatialCamera2D, nextMode: SetCameraMode, smooth: boolean) => {
    stopAnimation();
    setMode(nextMode);
    const motion = readActiveMotionProfile();
    if (!smooth || motion.reduced) {
      commitCamera(target, true);
      return;
    }
    const start = { ...live.read() };
    const travel = cameraTravel(motion, start.zoom, target.zoom);
    const startedAt = performance.now();
    const frame = (now: number) => {
      const progress = clamp((now - startedAt) / Math.max(travel.durationMs, 1), 0, 1);
      const eased = travel.ease(progress);
      commitCamera({
        x: start.x + (target.x - start.x) * eased,
        y: start.y + (target.y - start.y) * eased,
        zoom: start.zoom + (target.zoom - start.zoom) * eased,
      }, progress >= 1);
      if (progress < 1) animationRef.current = requestAnimationFrame(frame);
      else animationRef.current = null;
    };
    animationRef.current = requestAnimationFrame(frame);
  }, [commitCamera, live, setMode, stopAnimation]);

  const semanticTarget = useCallback((requested: Exclude<SetCameraMode, 'custom'>) => {
    if (requested === 'fit-selection' && hasSelection) return { mode: 'fit-selection' as const, camera: selectionFrame };
    if (requested === 'fit-work') return { mode: 'fit-work' as const, camera: workFrame };
    return {
      mode: 'whole' as const,
      camera: wholeFrame,
    };
  }, [hasSelection, selectionFrame, wholeFrame, workFrame]);

  const applyMode = useCallback((requested: Exclude<SetCameraMode, 'custom'>, smooth = true) => {
    const target = semanticTarget(requested);
    animateTo(target.camera, target.mode, smooth);
  }, [animateTo, semanticTarget]);

  useLayoutEffect(() => {
    if (disabled) return;
    if (resetRef.current !== resetKey) {
      resetRef.current = resetKey;
      const target = semanticTarget('fit-work');
      setMode(target.mode);
      commitCamera(target.camera, true);
      return;
    }
    if (modeRef.current === 'custom') return;
    const target = semanticTarget(modeRef.current);
    setMode(target.mode);
    commitCamera(target.camera, true);
  }, [commitCamera, disabled, resetKey, semanticTarget, setMode, viewport.width, viewport.height]);

  const enterCustom = useCallback(() => {
    stopAnimation();
    setMode('custom');
  }, [setMode, stopAnimation]);

  const projectClientPoint = useCallback((point: ClientSpatialPoint): SpatialPoint => {
    const node = viewportRef.current;
    if (!node) return { x: live.read().x, y: live.read().y };
    const rect = node.getBoundingClientRect();
    return projectSpatialScreenToWorld(
      { x: point.clientX - rect.left, y: point.clientY - rect.top },
      live.read(),
      viewport,
    );
  }, [live, viewport, viewportRef]);

  const changeZoom = useCallback((nextZoom: number, focalPoint?: ClientSpatialPoint, previousPoint = focalPoint) => {
    const node = viewportRef.current;
    if (!node) return;
    stopAnimation();
    const current = live.read();
    const next = clamp(nextZoom, MIN_ZOOM, MAX_ZOOM);
    const rect = node.getBoundingClientRect();
    const center = { x: viewport.width / 2, y: viewport.height / 2 };
    const local = focalPoint
      ? { x: focalPoint.clientX - rect.left, y: focalPoint.clientY - rect.top }
      : center;
    const previousLocal = previousPoint
      ? { x: previousPoint.clientX - rect.left, y: previousPoint.clientY - rect.top }
      : local;
    const anchoredWorld = projectSpatialScreenToWorld(previousLocal, current, viewport);
    commitCamera({
      x: anchoredWorld.x - (local.x - center.x) / next,
      y: anchoredWorld.y - (local.y - center.y) / next,
      zoom: next,
    });
    setMode('custom');
  }, [commitCamera, live, setMode, stopAnimation, viewport, viewportRef]);

  const panByScreen = useCallback((delta: SpatialPoint) => {
    if (delta.x === 0 && delta.y === 0) return;
    stopAnimation();
    const current = live.read();
    commitCamera({
      x: current.x + finite(delta.x) / current.zoom,
      y: current.y + finite(delta.y) / current.zoom,
      zoom: current.zoom,
    });
    setMode('custom');
  }, [commitCamera, live, setMode, stopAnimation]);

  const edgePan = useCallback((point: ClientSpatialPoint, elapsedMs: number) => {
    const node = viewportRef.current;
    if (!node) return false;
    const rect = node.getBoundingClientRect();
    const velocity = getSpatialEdgePanScreenVelocity({
      pointer: { x: point.clientX - rect.left, y: point.clientY - rect.top },
      viewport,
      edgeZone: 72,
      maxScreenSpeed: 760,
    });
    if (velocity.x === 0 && velocity.y === 0) return false;
    const seconds = clamp(elapsedMs, 0, 40) / 1000;
    panByScreen({ x: velocity.x * seconds, y: velocity.y * seconds });
    return true;
  }, [panByScreen, viewport, viewportRef]);

  const capture = useCallback((): SetCameraSnapshot => ({
    camera: { ...live.read() },
    mode: modeRef.current,
  }), [live]);

  const restore = useCallback((snapshot: SetCameraSnapshot) => {
    stopAnimation();
    setMode(snapshot.mode);
    commitCamera(snapshot.camera, true);
  }, [commitCamera, setMode, stopAnimation]);

  const readZoom = useCallback(() => live.read().zoom, [live]);
  const gestures = useSpatialGestures({
    viewportRef,
    zoom: readZoom,
    changeZoom,
    panByScreen,
    cancelDrag: onCancelDrag,
    resolvePointerTarget,
    onResolvedPointerDown,
    onEmptySpaceHold,
    disabled,
  });

  const fitZoom = workFrame.zoom;
  const describeFrame = useCallback((at: SpatialCamera2D) => {
    const visibleWidth = viewport.width / Math.max(Number.EPSILON, at.zoom);
    const visibleHeight = viewport.height / Math.max(Number.EPSILON, at.zoom);
    return {
      offsetX: viewport.width / 2 - at.x * at.zoom,
      offsetY: viewport.height / 2 - at.y * at.zoom,
      relativeZoom: at.zoom / Math.max(Number.EPSILON, fitZoom),
      minimapViewport: {
        left: clamp((at.x - visibleWidth / 2 - wholeBounds.x) / Math.max(1, wholeBounds.width), 0, 1),
        top: clamp((at.y - visibleHeight / 2 - wholeBounds.y) / Math.max(1, wholeBounds.height), 0, 1),
        width: Math.min(1, visibleWidth / Math.max(1, wholeBounds.width)),
        height: Math.min(1, visibleHeight / Math.max(1, wholeBounds.height)),
      },
    };
  }, [fitZoom, viewport, wholeBounds]);
  const { offsetX, offsetY, relativeZoom, minimapViewport } = describeFrame(settled);

  const stepZoom = useCallback((direction: 1 | -1) => {
    changeZoom(live.read().zoom + direction * fitZoom * 0.15);
  }, [changeZoom, fitZoom, live]);

  const centerOnMinimapPoint = useCallback((point: SpatialPoint) => {
    enterCustom();
    commitCamera({
      ...live.read(),
      x: wholeBounds.x + clamp(point.x, 0, 1) * wholeBounds.width,
      y: wholeBounds.y + clamp(point.y, 0, 1) * wholeBounds.height,
    }, true);
  }, [commitCamera, enterCustom, live, wholeBounds]);

  return {
    mode,
    /** The settled camera: React renders with this once motion rests. */
    camera: settled,
    live,
    describeFrame,
    stepZoom,
    fitZoom,
    relativeZoom,
    offsetX,
    offsetY,
    minimapViewport,
    showMinimap: mode === 'custom',
    gestures,
    enterCustom,
    changeZoom,
    edgePan,
    projectClientPoint,
    capture,
    restore,
    centerOnMinimapPoint,
    fit: () => applyMode('fit-work'),
    fitSelection: () => applyMode('fit-selection'),
    whole: () => applyMode('whole'),
    canZoomOut: settled.zoom > MIN_ZOOM * 1.001,
  };
}
