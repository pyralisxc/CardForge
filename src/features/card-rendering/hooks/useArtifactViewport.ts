"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { getSpatialAnchoredZoomTarget, useSpatialGestures, type SpatialPoint } from '@/components/ui/spatial-viewport';
import { useLiveCamera, useLiveCameraFrame, useSettledCamera, type CameraPose } from '@/shared/liveCamera';

interface ArtifactViewportOptions {
  aspectRatio: string | undefined;
  maxWidth?: number;
  horizontalPadding?: number;
  verticalPadding?: number;
}

const MIN_ZOOM = 0.2;
const MAX_ZOOM = 3;

const readAspectRatio = (value: string | undefined) => {
  const [width, height] = (value ?? '63:88').split(':').map(Number);
  return width > 0 && height > 0 ? { width, height } : { width: 63, height: 88 };
};

/**
 * The single-card viewport, on the same live camera as the Desk and Sets.
 *
 * The camera owns zoom and scroll. While a pinch, wheel or button zoom moves,
 * the world follows with one transform per frame and the card is not redrawn.
 * Once the camera rests, React draws the card at the new size and the
 * camera's scroll is written back to the viewport, in that order, so the card
 * never jumps between the two.
 */
export function useArtifactViewport({
  aspectRatio,
  maxWidth = 560,
  horizontalPadding = 96,
  verticalPadding = 96,
}: ArtifactViewportOptions) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  // Set when the camera's scroll should reach the viewport once React has drawn its zoom.
  const syncScrollRef = useRef(false);
  const camera = useLiveCamera(() => ({ x: 0, y: 0, zoom: 1 }));
  const zoom = useSettledCamera(camera).zoom;
  const [viewport, setViewport] = useState({ width: 900, height: 620 });
  const [isAutoFit, setIsAutoFit] = useState(true);
  const aspect = useMemo(() => readAspectRatio(aspectRatio), [aspectRatio]);
  const fitWidth = useMemo(() => {
    const horizontalRoom = Math.max(140, viewport.width - horizontalPadding);
    const verticalRoom = Math.max(180, viewport.height - verticalPadding);
    return Math.max(120, Math.min(maxWidth, horizontalRoom, verticalRoom * aspect.width / aspect.height));
  }, [aspect.height, aspect.width, horizontalPadding, maxWidth, verticalPadding, viewport.height, viewport.width]);
  const geometryAt = useCallback((value: number) => {
    const width = fitWidth * value;
    const height = width * aspect.height / aspect.width;
    const surfaceWidth = Math.max(viewport.width, width + horizontalPadding);
    const surfaceHeight = Math.max(viewport.height, height + verticalPadding);
    return {
      zoom: value,
      width,
      height,
      surfaceWidth,
      surfaceHeight,
      offsetX: (surfaceWidth - width) / 2,
      offsetY: (surfaceHeight - height) / 2,
    };
  }, [aspect.height, aspect.width, fitWidth, horizontalPadding, verticalPadding, viewport.height, viewport.width]);
  const rendered = geometryAt(zoom);

  useLayoutEffect(() => {
    const viewportNode = viewportRef.current;
    if (!viewportNode) return;
    let measurementFrame = 0;
    const measureNow = () => {
      const bounds = viewportNode.getBoundingClientRect();
      setViewport({ width: Math.max(1, bounds.width), height: Math.max(1, bounds.height) });
    };
    const measure = () => {
      cancelAnimationFrame(measurementFrame);
      measurementFrame = requestAnimationFrame(measureNow);
    };
    measureNow();
    if (typeof ResizeObserver === 'undefined') return () => cancelAnimationFrame(measurementFrame);
    const observer = new ResizeObserver(measure);
    observer.observe(viewportNode);
    return () => {
      cancelAnimationFrame(measurementFrame);
      observer.disconnect();
    };
  }, []);

  // React's last render is at the settled zoom. A moving camera is shown as a
  // transform of that render; a resting one by the render plus its scroll.
  useLiveCameraFrame(camera, (live: CameraPose) => {
    const node = viewportRef.current;
    const world = worldRef.current;
    if (!node || !world) return;
    const resting = !camera.isMoving() && Math.abs(live.zoom - rendered.zoom) < 0.0001;
    if (resting) {
      if (syncScrollRef.current) {
        syncScrollRef.current = false;
        node.scrollTo({ left: live.x, top: live.y, behavior: 'auto' });
      }
      world.style.transform = '';
      world.style.transformOrigin = '';
      return;
    }
    const next = geometryAt(live.zoom);
    const scale = live.zoom / Math.max(Number.EPSILON, rendered.zoom);
    const x = next.offsetX - rendered.offsetX * scale - live.x + node.scrollLeft;
    const y = next.offsetY - rendered.offsetY * scale - live.y + node.scrollTop;
    world.style.transformOrigin = '0 0';
    world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  });

  // A new card shape, a resized viewport or a return to Fit centers the card,
  // unless the camera is handing over a scroll of its own.
  useEffect(() => {
    const viewportNode = viewportRef.current;
    if (!viewportNode || syncScrollRef.current || camera.isMoving()) return;
    viewportNode.scrollTo({
      left: Math.max(0, (rendered.surfaceWidth - viewport.width) / 2),
      top: Math.max(0, (rendered.surfaceHeight - viewport.height) / 2),
      behavior: 'auto',
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- recenters on shape, size and fit changes, not on every zoom
  }, [aspectRatio, isAutoFit, viewport.height, viewport.width]);

  /** Where the camera is: the live pose while it moves, the viewport's own scroll at rest. */
  const readPose = useCallback((): CameraPose => {
    const node = viewportRef.current;
    if (camera.isMoving() || syncScrollRef.current || !node) return camera.read();
    return { x: node.scrollLeft, y: node.scrollTop, zoom: camera.read().zoom };
  }, [camera]);

  const changeZoom = useCallback((nextZoom: number, point?: SpatialPoint, previousPoint = point) => {
    const node = viewportRef.current;
    const next = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, nextZoom));
    const pose = readPose();
    let target = { left: pose.x, top: pose.y };
    if (node) {
      const rect = node.getBoundingClientRect();
      const local = point ? { x: point.clientX - rect.left, y: point.clientY - rect.top } : { x: node.clientWidth / 2, y: node.clientHeight / 2 };
      const previous = previousPoint ? { x: previousPoint.clientX - rect.left, y: previousPoint.clientY - rect.top } : local;
      target = getSpatialAnchoredZoomTarget({
        scroll: { left: pose.x, top: pose.y },
        viewport,
        currentGeometry: geometryAt(pose.zoom),
        nextGeometry: geometryAt(next),
        focalPoint: local,
        previousFocalPoint: previous,
      }).scroll;
    }
    syncScrollRef.current = true;
    setIsAutoFit(false);
    camera.move({ x: target.left, y: target.top, zoom: next });
  }, [camera, geometryAt, readPose, viewport]);

  /** Zooms by a step from where the camera is now, so quick presses add up. */
  const stepZoom = useCallback((delta: number) => {
    changeZoom(camera.read().zoom + delta);
  }, [camera, changeZoom]);

  const panByScreen = useCallback((delta: { x: number; y: number }) => {
    const node = viewportRef.current;
    if (!node) return;
    if (!camera.isMoving() && !syncScrollRef.current) {
      node.scrollBy(delta.x, delta.y);
      return;
    }
    const pose = camera.read();
    const geometry = geometryAt(pose.zoom);
    const clamp = (value: number, surface: number, room: number) => Math.max(0, Math.min(Math.max(0, surface - room), value));
    camera.move({
      x: clamp(pose.x + delta.x, geometry.surfaceWidth, viewport.width),
      y: clamp(pose.y + delta.y, geometry.surfaceHeight, viewport.height),
      zoom: pose.zoom,
    });
  }, [camera, geometryAt, viewport.height, viewport.width]);

  const fit = useCallback(() => {
    syncScrollRef.current = false;
    camera.move({ x: 0, y: 0, zoom: 1 }, { settle: true });
    setIsAutoFit(true);
  }, [camera]);

  const readZoom = useCallback(() => camera.read().zoom, [camera]);
  const gestures = useSpatialGestures({ viewportRef, zoom: readZoom, changeZoom, panByScreen, allowHold: false });

  return {
    changeZoom,
    fit,
    fitWidth,
    isAutoFit,
    gestures,
    stepZoom,
    viewportRef,
    visualHeight: rendered.height,
    visualWidth: rendered.width,
    worldHeight: rendered.surfaceHeight,
    worldRef,
    worldWidth: rendered.surfaceWidth,
    zoom,
  };
}
