"use client";

import { cameraTravel, readActiveMotionProfile } from '@/shared/motion';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
  type UIEvent as ReactUIEvent,
} from 'react';

import { useSpatialGestures, type SpatialPoint as ClientSpatialPoint } from '@/components/ui/spatial-viewport';
import { useLiveCamera, useSettledCamera, type LiveCamera } from '@/shared/liveCamera';
import {
  fitSpatialCameraToRect,
  getSpatialEdgePanScreenVelocity,
  projectSpatialScreenToWorld,
  type SpatialCamera2D,
  type SpatialPoint,
  type SpatialRect,
} from '@/domain/spatial';

import {
  type DeskCameraMode,
  type DeskRect,
  type DeskWorldSize,
} from '../model/deskSpatialGeometry';

const MIN_DESK_ZOOM = 0.04;
const MAX_DESK_ZOOM = 4;
const DESK_FIT_PADDING = 44;
const DESK_WHOLE_PADDING = 24;

const finite = (value: number, fallback = 0) => Number.isFinite(value) ? value : fallback;
const clamp = (value: number, minimum: number, maximum: number) => Math.min(maximum, Math.max(minimum, value));

const toSpatialRect = (bounds: DeskRect): SpatialRect => ({
  x: bounds.left,
  y: bounds.top,
  width: Math.max(1, bounds.right - bounds.left),
  height: Math.max(1, bounds.bottom - bounds.top),
});

const getWholeRect = (bounds: DeskRect | null, worldSize: DeskWorldSize): SpatialRect => {
  const content = bounds ? toSpatialRect(bounds) : { x: 0, y: 0, width: 1, height: 1 };
  const width = Math.max(Math.max(1, worldSize.width), content.width);
  const height = Math.max(Math.max(1, worldSize.height), content.height);
  const centerX = bounds ? (bounds.left + bounds.right) / 2 : 0;
  const centerY = bounds ? (bounds.top + bounds.bottom) / 2 : 0;
  return { x: centerX - width / 2, y: centerY - height / 2, width, height };
};

export interface DeskCameraSnapshot {
  camera: SpatialCamera2D;
  mode: DeskCameraMode;
}

/** What a frame listener needs to paint one camera position without React. */
export interface DeskCameraFrame {
  offsetX: number;
  offsetY: number;
  relativeZoom: number;
  minimapViewport: { left: number; top: number; width: number; height: number };
}

export type DeskCamera = ReturnType<typeof useSpatialGestures> & {
  /** The live camera. Read it for anything that must follow every frame. */
  live: LiveCamera;
  /** Paint values for a camera position, for frame listeners. */
  describeFrame: (camera: SpatialCamera2D) => DeskCameraFrame;
  /** Zooms one step in or out from where the camera is now. */
  stepZoom: (direction: 1 | -1) => void;
  mode: DeskCameraMode;
  x: number;
  y: number;
  zoom: number;
  fitZoom: number;
  relativeZoom: number;
  offsetX: number;
  offsetY: number;
  surfaceWidth: number;
  surfaceHeight: number;
  changeZoom: (nextZoom: number, focalPoint?: ClientSpatialPoint, previousPoint?: ClientSpatialPoint) => void;
  fit: () => void;
  fitSelection: () => void;
  whole: () => void;
  enterCustom: () => void;
  canZoomOut: boolean;
  hasSelectionTarget: boolean;
  showMinimap: boolean;
  minimapViewport: { left: number; top: number; width: number; height: number };
  centerOnMinimapPoint: (point: SpatialPoint) => void;
  revealArrival: (rect: SpatialRect) => void;
  projectClientPoint: (point: ClientSpatialPoint) => SpatialPoint;
  edgePan: (point: ClientSpatialPoint, elapsedMs: number) => boolean;
  capture: () => DeskCameraSnapshot;
  restore: (snapshot: DeskCameraSnapshot) => void;
  onScroll: (event: ReactUIEvent<HTMLDivElement>) => void;
};

export function useDeskCamera({
  focused,
  hasItems,
  worldSize,
  workBounds,
  selectionBounds,
  viewportRef,
  onPinchStart,
  onEmptySpaceHold,
}: {
  focused: boolean;
  hasItems: boolean;
  worldSize: DeskWorldSize;
  workBounds: DeskRect | null;
  selectionBounds: DeskRect | null;
  viewportRef: RefObject<HTMLDivElement | null>;
  onPinchStart?: () => void;
  onEmptySpaceHold?: (point: ClientSpatialPoint, pointerId: number, viewport: HTMLDivElement) => void;
}): DeskCamera {
  const viewportStateRef = useRef({ width: 1200, height: 720 });
  const live = useLiveCamera(() => ({ x: 0, y: 0, zoom: 1 }));
  const cameraModeRef = useRef<DeskCameraMode>('fit-work');
  const animationFrameRef = useRef<number | null>(null);
  const [viewport, setViewport] = useState({ width: 1200, height: 720 });
  // React re-renders with the camera only once it rests; frames go straight to the DOM.
  const cameraState = useSettledCamera(live);
  const [mode, setMode] = useState<DeskCameraMode>('fit-work');

  const cancelCameraAnimation = useCallback(() => {
    if (animationFrameRef.current !== null) cancelAnimationFrame(animationFrameRef.current);
    animationFrameRef.current = null;
  }, []);

  useEffect(() => cancelCameraAnimation, [cancelCameraAnimation]);

  const commitCamera = useCallback((next: SpatialCamera2D, settle = false) => {
    live.move({
      x: finite(next.x),
      y: finite(next.y),
      zoom: clamp(finite(next.zoom, 1), MIN_DESK_ZOOM, MAX_DESK_ZOOM),
    }, { settle });
  }, [live]);

  const setCameraMode = useCallback((next: DeskCameraMode) => {
    cameraModeRef.current = next;
    setMode((current) => current === next ? current : next);
  }, []);

  const getSemanticTarget = useCallback((
    requestedMode: Exclude<DeskCameraMode, 'custom'>,
    nextViewport = viewportStateRef.current,
  ) => {
    const wholeRect = getWholeRect(workBounds, worldSize);
    if (requestedMode === 'fit-selection' && selectionBounds) {
      return {
        mode: 'fit-selection' as const,
        camera: fitSpatialCameraToRect({
          bounds: toSpatialRect(selectionBounds),
          viewport: nextViewport,
          padding: DESK_FIT_PADDING,
          minZoom: MIN_DESK_ZOOM,
          maxZoom: MAX_DESK_ZOOM,
        }),
      };
    }
    if (requestedMode === 'fit-work' && hasItems) {
      return {
        mode: 'fit-work' as const,
        camera: fitSpatialCameraToRect({
          bounds: workBounds ? toSpatialRect(workBounds) : wholeRect,
          viewport: nextViewport,
          padding: DESK_FIT_PADDING,
          minZoom: MIN_DESK_ZOOM,
          maxZoom: MAX_DESK_ZOOM,
        }),
      };
    }
    return {
      mode: 'whole' as const,
      camera: fitSpatialCameraToRect({
        bounds: wholeRect,
        viewport: nextViewport,
        padding: DESK_WHOLE_PADDING,
        minZoom: MIN_DESK_ZOOM,
        maxZoom: MAX_DESK_ZOOM,
      }),
    };
  }, [hasItems, selectionBounds, workBounds, worldSize]);

  const animateCameraTo = useCallback((target: SpatialCamera2D, nextMode: DeskCameraMode, smooth: boolean) => {
    cancelCameraAnimation();
    setCameraMode(nextMode);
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
      if (progress < 1) animationFrameRef.current = requestAnimationFrame(frame);
      else animationFrameRef.current = null;
    };
    animationFrameRef.current = requestAnimationFrame(frame);
  }, [cancelCameraAnimation, commitCamera, live, setCameraMode]);

  const applySemanticMode = useCallback((
    requestedMode: Exclude<DeskCameraMode, 'custom'>,
    smooth = false,
  ) => {
    const target = getSemanticTarget(requestedMode);
    animateCameraTo(target.camera, target.mode, smooth);
  }, [animateCameraTo, getSemanticTarget]);

  useEffect(() => {
    const viewportNode = viewportRef.current;
    if (!viewportNode) return;
    const update = () => {
      const width = viewportNode.clientWidth;
      const height = viewportNode.clientHeight;
      if (width < 2 || height < 2) return;
      const next = { width, height };
      viewportStateRef.current = next;
      setViewport(next);
      if (!focused && cameraModeRef.current !== 'custom') {
        const semantic = getSemanticTarget(cameraModeRef.current, next);
        setCameraMode(semantic.mode);
        commitCamera(semantic.camera, true);
      }
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(viewportNode);
    return () => observer.disconnect();
  }, [commitCamera, focused, getSemanticTarget, setCameraMode, viewportRef]);

  useLayoutEffect(() => {
    if (focused) return;
    if (cameraModeRef.current === 'custom') return;
    const semantic = getSemanticTarget(cameraModeRef.current);
    setCameraMode(semantic.mode);
    commitCamera(semantic.camera, true);
  }, [animateCameraTo, commitCamera, focused, getSemanticTarget, selectionBounds, setCameraMode, workBounds]);

  const enterCustom = useCallback(() => {
    cancelCameraAnimation();
    setCameraMode('custom');
  }, [cancelCameraAnimation, setCameraMode]);

  const projectClientPoint = useCallback((point: ClientSpatialPoint): SpatialPoint => {
    const node = viewportRef.current;
    const currentViewport = viewportStateRef.current;
    if (!node) return { x: live.read().x, y: live.read().y };
    const bounds = node.getBoundingClientRect();
    return projectSpatialScreenToWorld({
      x: point.clientX - bounds.left,
      y: point.clientY - bounds.top,
    }, live.read(), currentViewport);
  }, [live, viewportRef]);

  const changeZoom = useCallback((
    nextZoom: number,
    focalPoint?: ClientSpatialPoint,
    previousPoint = focalPoint,
  ) => {
    const node = viewportRef.current;
    if (!node) return;
    cancelCameraAnimation();
    const current = live.read();
    const next = clamp(nextZoom, MIN_DESK_ZOOM, MAX_DESK_ZOOM);
    const currentViewport = viewportStateRef.current;
    const bounds = node.getBoundingClientRect();
    const center = { x: currentViewport.width / 2, y: currentViewport.height / 2 };
    const local = focalPoint
      ? { x: focalPoint.clientX - bounds.left, y: focalPoint.clientY - bounds.top }
      : center;
    const previousLocal = previousPoint
      ? { x: previousPoint.clientX - bounds.left, y: previousPoint.clientY - bounds.top }
      : local;
    const anchoredWorld = projectSpatialScreenToWorld(previousLocal, current, currentViewport);
    commitCamera({
      x: anchoredWorld.x - (local.x - center.x) / next,
      y: anchoredWorld.y - (local.y - center.y) / next,
      zoom: next,
    });
    setCameraMode('custom');
  }, [cancelCameraAnimation, commitCamera, live, setCameraMode, viewportRef]);

  const panByScreen = useCallback((delta: SpatialPoint) => {
    if (delta.x === 0 && delta.y === 0) return;
    cancelCameraAnimation();
    const current = live.read();
    commitCamera({
      x: current.x + finite(delta.x) / current.zoom,
      y: current.y + finite(delta.y) / current.zoom,
      zoom: current.zoom,
    });
    setCameraMode('custom');
  }, [cancelCameraAnimation, commitCamera, live, setCameraMode]);

  // The camera owns where the Desk looks. The viewport clips overflow, but the
  // browser still scrolls it to show a focused element (keyboard focus, find
  // in page), which would shift the world under the camera. Fold any such
  // scroll into the camera instead and keep the viewport at its origin.
  const onScroll = useCallback((event: ReactUIEvent<HTMLDivElement>) => {
    const node = event.currentTarget;
    const delta = { x: node.scrollLeft, y: node.scrollTop };
    if (delta.x === 0 && delta.y === 0) return;
    node.scrollLeft = 0;
    node.scrollTop = 0;
    panByScreen(delta);
  }, [panByScreen]);

  const edgePan = useCallback((point: ClientSpatialPoint, elapsedMs: number) => {
    const node = viewportRef.current;
    if (!node) return false;
    const bounds = node.getBoundingClientRect();
    const velocity = getSpatialEdgePanScreenVelocity({
      pointer: { x: point.clientX - bounds.left, y: point.clientY - bounds.top },
      viewport: viewportStateRef.current,
      edgeZone: 72,
      maxScreenSpeed: 760,
    });
    if (velocity.x === 0 && velocity.y === 0) return false;
    const seconds = clamp(elapsedMs, 0, 40) / 1000;
    panByScreen({ x: velocity.x * seconds, y: velocity.y * seconds });
    return true;
  }, [panByScreen, viewportRef]);

  const capture = useCallback((): DeskCameraSnapshot => ({
    camera: { ...live.read() },
    mode: cameraModeRef.current,
  }), [live]);

  const restore = useCallback((snapshot: DeskCameraSnapshot) => {
    cancelCameraAnimation();
    setCameraMode(snapshot.mode);
    commitCamera(snapshot.camera, true);
  }, [cancelCameraAnimation, commitCamera, setCameraMode]);

  const readZoom = useCallback(() => live.read().zoom, [live]);
  const gestures = useSpatialGestures({
    viewportRef,
    zoom: readZoom,
    changeZoom,
    panByScreen,
    cancelDrag: onPinchStart,
    onEmptySpaceHold,
    disabled: focused,
  });

  const wholeRect = useMemo(() => getWholeRect(workBounds, worldSize), [workBounds, worldSize]);
  const wholeCamera = useMemo(() => fitSpatialCameraToRect({
    bounds: wholeRect,
    viewport,
    padding: DESK_WHOLE_PADDING,
    minZoom: MIN_DESK_ZOOM,
    maxZoom: MAX_DESK_ZOOM,
  }), [viewport, wholeRect]);
  const fitZoom = wholeCamera.zoom;

  const describeFrame = useCallback((camera: SpatialCamera2D): DeskCameraFrame => {
    const visibleWidth = viewport.width / camera.zoom;
    const visibleHeight = viewport.height / camera.zoom;
    return {
      offsetX: viewport.width / 2 - camera.x * camera.zoom,
      offsetY: viewport.height / 2 - camera.y * camera.zoom,
      relativeZoom: camera.zoom / Math.max(Number.EPSILON, fitZoom),
      minimapViewport: {
        left: clamp((camera.x - visibleWidth / 2 - wholeRect.x) / wholeRect.width, 0, 1),
        top: clamp((camera.y - visibleHeight / 2 - wholeRect.y) / wholeRect.height, 0, 1),
        width: Math.min(1, visibleWidth / wholeRect.width),
        height: Math.min(1, visibleHeight / wholeRect.height),
      },
    };
  }, [fitZoom, viewport, wholeRect]);
  const { offsetX, offsetY, relativeZoom, minimapViewport } = describeFrame(cameraState);

  const stepZoom = useCallback((direction: 1 | -1) => {
    changeZoom(live.read().zoom + direction * fitZoom * 0.15);
  }, [changeZoom, fitZoom, live]);

  const centerOnMinimapPoint = useCallback((point: SpatialPoint) => {
    enterCustom();
    commitCamera({
      ...live.read(),
      x: wholeRect.x + clamp(point.x, 0, 1) * wholeRect.width,
      y: wholeRect.y + clamp(point.y, 0, 1) * wholeRect.height,
    }, true);
  }, [commitCamera, enterCustom, live, wholeRect]);

  const revealArrival = useCallback((rect: SpatialRect) => {
    const target = fitSpatialCameraToRect({ bounds: rect, viewport: viewportStateRef.current, padding: DESK_FIT_PADDING, minZoom: MIN_DESK_ZOOM, maxZoom: MAX_DESK_ZOOM });
    animateCameraTo({ ...target, zoom: Math.min(target.zoom, live.read().zoom) }, 'custom', false);
  }, [animateCameraTo, live]);

  return {
    ...gestures,
    live,
    describeFrame,
    stepZoom,
    mode,
    x: cameraState.x,
    y: cameraState.y,
    zoom: cameraState.zoom,
    fitZoom,
    relativeZoom,
    offsetX,
    offsetY,
    surfaceWidth: viewport.width,
    surfaceHeight: viewport.height,
    changeZoom,
    fit: () => applySemanticMode('fit-work', true),
    fitSelection: () => applySemanticMode('fit-selection', true),
    whole: () => applySemanticMode('whole', true),
    enterCustom,
    canZoomOut: cameraState.zoom > MIN_DESK_ZOOM * 1.001,
    hasSelectionTarget: Boolean(selectionBounds),
    showMinimap: mode === 'custom' && hasItems,
    minimapViewport,
    centerOnMinimapPoint,
    revealArrival,
    projectClientPoint,
    edgePan,
    capture,
    restore,
    onScroll,
  };
}
