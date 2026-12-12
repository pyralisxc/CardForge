"use client";

import { createContext, forwardRef, useImperativeHandle, memo, useCallback, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { AnimatePresence, motion, useAnimationControls, useIsPresent, usePresenceData } from 'motion/react';
import { RefreshCcw } from 'lucide-react';
import { getCardFaceCanvas, getCardFaceTemplate, getCardPreviewLayout, hasCardBacking, type DisplayCard } from '@/domain/rendering';
import type { CardFace } from '@/domain/cards';
import { CardPreview } from './CardPreview';
import { CardWatermarkOverlay } from './CardWatermarkOverlay';
import { getTemplateAccent } from '../model/templateAccent';
import { useMotionProfile } from '@/shared/useMotionProfile';
import { onAnyCameraFrame } from '@/shared/liveCamera';
import type { MotionProfile } from '@/shared/motion';

type Depth = 'stack' | 'board' | 'focus' | 'edit';
const priority: Record<Depth, number> = { stack: 0, board: 1, focus: 2, edit: 3 };
const RENDER_WIDTH = 560;
const INLINE_FLIP_MIN_SCREEN_WIDTH = 128;
const CONTEXT_ARTIFACT_OPACITY = 0.28;

interface SceneSlot {
  node: HTMLElement;
  card: DisplayCard;
  face: CardFace;
  depth: Depth;
  setId: string;
  rotation: number;
  order: number;
  watermark: boolean;
  flipLabel?: string;
  interactionOverlay?: ReactNode;
}
interface Projection extends SceneSlot {
  x: number;
  y: number;
  width: number;
  opacity: number;
  clip: string;
  travelClip: string;
}
const sameProjection = (a: Projection, b: Projection) => {
  for (const key of Object.keys(a) as (keyof Projection)[]) if (a[key] !== b[key]) return false;
  return Object.keys(a).length === Object.keys(b).length;
};
const sameProjections = (a: readonly Projection[], b: readonly Projection[]) => (
  a.length === b.length && a.every((item, index) => sameProjection(item, b[index]!))
);
// A rotated inline stack's DOMRect is an axis-aligned bounding box, not
// Motion's unrotated width/top-left. Recover the pre-rotation box in the same
// screen coordinates as scene projections, using the existing Desk zoom.
function stackSceneGeometry(node: HTMLElement, rotation: number) {
  const rect = node.getBoundingClientRect();
  const world = node.closest<HTMLElement>('[data-desk-world]');
  const scale = world && world.offsetWidth > 0
    ? world.getBoundingClientRect().width / world.offsetWidth : 1;
  const width = node.offsetWidth * scale;
  const height = node.offsetHeight * scale;
  const radians = rotation * Math.PI / 180;
  const halfX = (width * Math.cos(radians) - height * Math.sin(radians)) / 2;
  const halfY = (width * Math.sin(radians) + height * Math.cos(radians)) / 2;
  return { x: rect.left + rect.width / 2 - halfX, y: rect.top + rect.height / 2 - halfY, width };
}

interface SceneRegistry {
  register: (id: string, slot: SceneSlot) => () => void;
  refresh: () => void;
  captureStackOrigins: (setId: string, openSet: () => void) => void;
  activeSetId: string | null;
  settledDepths: Record<string, Depth>;
}
const RegistryContext = createContext<SceneRegistry | null>(null);
const FaceContext = createContext<{
  faces: Record<string, CardFace>;
  setFace: (id: string, face: CardFace) => void;
} | null>(null);
const SceneCardContent = memo(function SceneCardContent({ card, face, watermark, interactionOverlay }: Pick<SceneSlot, 'card' | 'face' | 'watermark' | 'interactionOverlay'>) {
  return <><CardPreview card={card} face={face} targetWidthPx={RENDER_WIDTH} interactionOverlay={interactionOverlay} />{watermark ? <CardWatermarkOverlay /> : null}</>;
});

function isSameBox(a: Pick<Projection, 'x' | 'y' | 'width'>, b: Pick<Projection, 'x' | 'y' | 'width'>) {
  return Math.abs(a.x - b.x) < 1 && Math.abs(a.y - b.y) < 1 && Math.abs(a.width - b.width) < 1;
}

/**
 * Cards travel on the same clock as the Set surface and the Desk around it
 * (src/shared/spatialViewTransition.ts): one duration and curve per direction,
 * so everything in a Set open or close lands in the same frame.
 */
const sceneTravel = (profile: MotionProfile, zoomingOut: boolean) => ({
  type: 'tween' as const,
  duration: (zoomingOut ? profile.zoomOutMs : profile.zoomInMs) / 1000,
  ease: [...(zoomingOut ? profile.zoomOutEase : profile.zoomInEase)] as [number, number, number, number],
});

function SceneArtifactFrame({ item, origin, exitTo, immediate, motionProfile, zoomingOut, inlineSettled, travelPending, onFlip, onSettled }: {
  item: Projection;
  origin: Projection;
  /** Where the frame folds to if its slot disappears: the Set's stack. */
  exitTo: Projection;
  immediate: boolean;
  motionProfile: MotionProfile;
  zoomingOut: boolean;
  inlineSettled: boolean;
  onFlip: (id: string, face: CardFace) => void;
  onSettled: (id: string, depth: Depth) => void;
  travelPending: boolean;
}) {
  const [settledDepth, setSettledDepth] = useState<Depth | null>(null);
  const controls = useAnimationControls();
  const wasInline = useRef(false);
  // Focus and edit slots paint their settled pixels inline too, but they have
  // no inline origin record (those exist only for stack/board tiles). Leaving
  // one of them must start from where it was last seen, not from the board.
  const settledAt = useRef<Projection | null>(null);
  const holdSettle = useRef<number | null>(null);
  useLayoutEffect(() => () => {
    if (holdSettle.current !== null) window.clearTimeout(holdSettle.current);
  }, []);
  const heldAt = useRef<Projection | null>(null);
  useLayoutEffect(() => {
    const held = heldAt.current;
    // Re-measures that still report the outgoing geometry keep the hold.
    if (held && !travelPending && held.depth === item.depth && isSameBox(held, item)) return;
    heldAt.current = null;
    if (holdSettle.current !== null) { window.clearTimeout(holdSettle.current); holdSettle.current = null; }
    if ((wasInline.current && !inlineSettled) || travelPending) {
      // Depth promotion: reseed the existing hidden frame from the current
      // tile-owned pixels before the scene becomes the visible travel owner.
      const lastSeen = settledAt.current;
      const from = !travelPending && lastSeen && (lastSeen.depth === 'focus' || lastSeen.depth === 'edit') ? lastSeen : origin;
      controls.set({ x: from.x, y: from.y, scale: from.width / RENDER_WIDTH, rotate: from.rotation, opacity: 1 });
      // A new depth's slot can report the old geometry for a frame while its
      // workspace (such as Edit's side panel) lays out. Settling on that
      // zero-distance "move" would hand pixels to the slot and then jump.
      // Keep the scene as owner until real geometry arrives, or briefly time out.
      if (!travelPending && from !== origin && isSameBox(from, item)) {
        heldAt.current = item;
        holdSettle.current = window.setTimeout(() => {
          holdSettle.current = null;
          heldAt.current = null;
          setSettledDepth(item.depth);
          onSettled(item.card.uniqueId, item.depth);
        }, motionProfile.zoomInMs);
      }
      // The outgoing tile stays painted through the focus/RAF gap. Release
      // it in this layout effect once the existing scene frame is positioned
      // and opaque, before the next browser paint.
      if (travelPending) { wasInline.current = false; return; }
    }
    wasInline.current = inlineSettled;
    settledAt.current = inlineSettled ? item : null;
    void controls.start({
      x: item.x, y: item.y, scale: item.width / RENDER_WIDTH,
      rotate: item.rotation, opacity: inlineSettled ? 0 : item.opacity,
      transition: inlineSettled || immediate ? { duration: 0 } : { ...sceneTravel(motionProfile, zoomingOut), opacity: { duration: motionProfile.fadeMs / 1000 } },
    });
  }, [controls, immediate, inlineSettled, item, motionProfile, onSettled, origin, travelPending, zoomingOut]);
  const present = useIsPresent();
  const activeSetId = usePresenceData();
  const culled = !present && activeSetId === item.setId;
  const travelling = !immediate && (!present || settledDepth !== item.depth);
  const template = getCardFaceTemplate(item.card, item.face);
  const screenScale = RENDER_WIDTH / item.width;
  const previewLayout = getCardPreviewLayout({
    targetWidthPx: RENDER_WIDTH,
    aspectRatio: template.aspectRatio,
    canvas: getCardFaceCanvas(item.card, item.face),
    isPrintMode: false,
  });
  const previewScale = previewLayout.visualScale;
  const canOwnInlineFlip = item.width >= INLINE_FLIP_MIN_SCREEN_WIDTH;
  return <motion.div style={{ position: 'absolute', inset: 0, clipPath: travelling ? item.travelClip : item.clip, zIndex: priority[item.depth] * 100 + item.order }}>
    <motion.div
      data-scene-artifact={item.card.uniqueId}
      data-scene-depth={item.depth}
      data-scene-face={item.face}
      data-scene-template={template.id}
      data-scene-moving={travelling}
      data-scene-painted-inline={inlineSettled ? 'true' : undefined}
      initial={{ x: origin.x, y: origin.y, scale: origin.width / RENDER_WIDTH, rotate: origin.rotation, opacity: 0 }}
      animate={controls}
      // Cards without a stack slot fold into the stack and dissolve on the way
      // instead of holding their board spot and fading in place.
      exit={culled || immediate ? { opacity: 0, transition: { duration: 0 } } : { x: exitTo.x, y: exitTo.y, scale: exitTo.width / RENDER_WIDTH, rotate: exitTo.rotation, opacity: 0, transition: { ...sceneTravel(motionProfile, true), opacity: { delay: motionProfile.zoomOutMs * 0.35 / 1000, duration: motionProfile.zoomOutMs * 0.55 / 1000 } } }}
      onAnimationComplete={() => {
        if (holdSettle.current !== null) return;
        setSettledDepth(item.depth);
        onSettled(item.card.uniqueId, item.depth);
      }}
      style={{ position: 'absolute', left: 0, top: 0, width: RENDER_WIDTH, height: previewLayout.visualHeightPx, visibility: inlineSettled ? 'hidden' : 'visible', transformOrigin: '0 0', filter: item.depth === 'board' ? undefined : 'drop-shadow(0 12px 18px rgb(0 0 0 / 24%))', '--artifact-hit-scale': screenScale / Math.max(previewScale, 0.001) } as React.CSSProperties}
    >
      {/* One copy of a card on screen: once its slot paints the settled card
          inline, this frame keeps only its box (for the next journey) and
          drops its own copy. The art URL is shared, so the copy that takes
          over paints at once. */}
      {inlineSettled ? null : item.interactionOverlay
        ? <SceneCardContent card={item.card} face={item.face} watermark={item.watermark} interactionOverlay={item.interactionOverlay} />
        : <div aria-hidden="true" inert><SceneCardContent card={item.card} face={item.face} watermark={item.watermark} /></div>}
      {/* The Template border travels with the card, so it never blinks off and on around a move. */}
      {item.depth !== 'stack' && !inlineSettled ? <span data-artifact-template-border aria-hidden="true" style={{ position: 'absolute', inset: -3 * screenScale, border: `${2 * screenScale}px dashed ${getTemplateAccent(template.id ?? template.name)}`, borderRadius: 4 * screenScale, pointerEvents: 'none' }} /> : null}
      {!inlineSettled && canOwnInlineFlip && item.flipLabel && item.opacity === 1 && hasCardBacking(item.card) ? <button
        type="button"
        onClick={() => onFlip(item.card.uniqueId, item.face === 'front' ? 'back' : 'front')}
        aria-label={`Show ${item.face === 'front' ? 'back' : 'front'} of ${item.flipLabel}`}
        style={{ position: 'absolute', bottom: 12, right: 12, width: 40, height: 40, display: 'grid', placeItems: 'center', pointerEvents: 'auto', transform: `scale(${RENDER_WIDTH / item.width})`, transformOrigin: 'bottom right', borderRadius: 8, background: 'var(--cf-surface)', color: 'var(--cf-text)', border: '1px solid var(--cf-border-strong)' }}
      ><RefreshCcw size={18} aria-hidden="true" /></button> : null}
    </motion.div>
  </motion.div>;
}

/** The scene owns pixels. Slots own accessible controls and responsive layout only.
 * A card keeps its React/DOM identity while its highest-depth slot moves it.
 * Native scrolling is measured in one viewport coordinate system, not copied
 * into another navigation or persistence store.
 */
export interface ArtifactSceneHandle {
  returnToDesk: (commit: () => void) => void;
}

export const ArtifactScene = forwardRef<ArtifactSceneHandle, { children: ReactNode; activeSetId: string | null }>(function ArtifactScene({ children, activeSetId }, ref) {
  const slots = useRef(new Map<string, SceneSlot>());
  const [departingSetId, setDepartingSetId] = useState<string | null>(null);
  const departingSetRef = useRef<string | null>(null);
  const [departingDepth, setDepartingDepth] = useState<Depth>('stack');
  const departingDepthRef = useRef<Depth>('stack');
  const origins = useRef(new Map<string, Projection>());
  const inlineOrigins = useRef(new Map<string, Projection>());
  const frame = useRef<number | null>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const [projections, setProjections] = useState<Projection[]>([]);
  // Only the currently focused Set may keep its last projected frames while
  // the settled board renders inline. Never retain arbitrary historical Sets.
  const activeSetRef = useRef(activeSetId);
  activeSetRef.current = activeSetId;
  const projectedRef = useRef<Projection[]>([]);
  const [directMotion, setDirectMotion] = useState(false);
  const directMotionRef = useRef(false);
  const [faces, setFaces] = useState<Record<string, CardFace>>({});
  const [settledDepths, setSettledDepths] = useState<Record<string, Depth>>({});
  const settledDepthsRef = useRef(settledDepths);
  settledDepthsRef.current = settledDepths;
  const motionProfile = useMotionProfile();
  const reducedMotion = motionProfile.reduced;
  const directUntil = useRef(0);
  const dragging = useRef(false);
  const previousDepth = useRef(new Map<string, Depth>());
  const pendingSettled = useRef(new Map<string, Depth>());
  const settledFrame = useRef<number | null>(null);

  const measure = useCallback(() => {
    frame.current = null;
    const selected = new Map<string, Projection>();
    const bounds = new Map<Element, DOMRect>();
    const rectOf = (node: Element) => {
      let rect = bounds.get(node);
      if (!rect) { rect = node.getBoundingClientRect(); bounds.set(node, rect); }
      return rect;
    };
    for (const slot of slots.current.values()) {
      if (!slot.node.isConnected || slot.node.closest('[data-scene-hidden="true"]')) continue;
      const rect = rectOf(slot.node);
      if (!rect.width || !rect.height || getComputedStyle(slot.node).visibility === 'hidden') continue;
      const existing = selected.get(slot.card.uniqueId);
      if (existing && priority[existing.depth] > priority[slot.depth]) continue;
      let top = 0, left = 0, right = window.innerWidth, bottom = window.innerHeight;
      let travelClip = 'inset(0px)';
      // Explicit viewport boundaries keep artifacts out of toolbars and panels.
      for (let parent = slot.node.parentElement; parent; parent = parent.parentElement) {
        if (!parent.hasAttribute('data-scene-viewport')) continue;
        const clip = rectOf(parent);
        travelClip = `inset(${clip.top}px ${Math.max(0, window.innerWidth - clip.right)}px ${Math.max(0, window.innerHeight - clip.bottom)}px ${clip.left}px)`;
        top = Math.max(top, clip.top); left = Math.max(left, clip.left);
        right = Math.min(right, clip.right); bottom = Math.min(bottom, clip.bottom);
      }
      const projection: Projection = {
        ...slot, travelClip,
        // An unsettled stack slot has translated-but-unrotated layout.
        // Motion supplies rotation after translation, matching the settled
        // inline wrapper's translate(...) rotate(...) composition.
        ...(slot.depth === 'stack'
          ? stackSceneGeometry(slot.node, 0)
          : { x: rect.left, y: rect.top, width: rect.width }),
        opacity: slot.node.closest('[data-surface-authority="context"]') ? CONTEXT_ARTIFACT_OPACITY : 1,
        clip: `inset(${top}px ${Math.max(0, window.innerWidth - right)}px ${Math.max(0, window.innerHeight - bottom)}px ${left}px)`,
      };
      if (departingSetRef.current !== slot.setId && (slot.depth !== 'board' || settledDepthsRef.current[slot.card.uniqueId] === 'stack')) {
        const inlineNode = Array.from(document.querySelectorAll<HTMLElement>('[data-scene-inline-board="true"], [data-scene-inline-stack="true"]'))
          .find((candidate) => candidate.dataset.sceneSlot === slot.card.uniqueId);
        if (inlineNode?.isConnected) {
          const inlineRect = rectOf(inlineNode);
          if (inlineRect.width && inlineRect.height) {
            inlineOrigins.current.set(slot.card.uniqueId, {
              ...slot,
              node: inlineNode,
              depth: inlineNode.dataset.sceneInlineStack === 'true' ? 'stack' : 'board',
              rotation: slot.rotation,
              ...(inlineNode.dataset.sceneInlineStack === 'true'
                ? stackSceneGeometry(inlineNode, slot.rotation)
                : { x: inlineRect.left, y: inlineRect.top, width: inlineRect.width }),
              opacity: 1,
              clip: 'inset(0px)',
              travelClip: 'inset(0px)',
            });
          }
        }
      }
      selected.set(slot.card.uniqueId, projection);
      if (slot.depth === 'stack') origins.current.set(slot.setId, projection);
    }
    // Board slots unregister after inline settlement. Keeping the last frame
    // mounted for the active Set preserves DOM identity for the return journey
    // without owning visible pixels or keeping previously visited Sets alive.
    const focusedSet = activeSetRef.current;
    if (focusedSet) {
      // Retention is justified only by a connected, intentionally settled
      // inline board owner. A removed/culled card must release its scene frame.
      const settledOwners = new Set(
        Array.from(document.querySelectorAll<HTMLElement>('[data-scene-inline-board="true"][data-scene-slot]'))
          .filter((node) => node.isConnected
            && !node.closest('[data-scene-hidden="true"]')
            && getComputedStyle(node).visibility !== 'hidden'
            && node.getBoundingClientRect().width > 0
            && node.getBoundingClientRect().height > 0)
          .map((node) => node.dataset.sceneSlot),
      );
      for (const prior of projectedRef.current) {
        if (prior.setId === focusedSet && !selected.has(prior.card.uniqueId)
          && settledOwners.has(prior.card.uniqueId)) {
          selected.set(prior.card.uniqueId, prior);
        }
      }
    }
    const next = [...selected.values()];
    // Settled stack pixels are tile-owned. Motion remains mounted for the
    // next real depth transition, but no longer tracks the tile every frame.
    const prior = projectedRef.current;
    if (next.length === prior.length && next.every((item) =>
      item.depth === 'stack' && settledDepthsRef.current[item.card.uniqueId] === 'stack'
      && prior.some((previous) => previous.card.uniqueId === item.card.uniqueId && previous.depth === 'stack')
    )) return;
    const direct = performance.now() < directUntil.current || dragging.current;
    // A camera frame that moves nothing the scene owns (settled cards paint
    // inline; retained frames stay where they were) commits nothing.
    if (direct === directMotionRef.current && sameProjections(prior, next)) return;
    projectedRef.current = next;
    if (departingSetRef.current && next.some((item) => item.setId === departingSetRef.current && item.depth !== departingDepthRef.current)) {
      departingSetRef.current = null;
      setDepartingSetId(null);
    }
    directMotionRef.current = direct;
    setDirectMotion(direct);
    setProjections(next);
  }, []);
  const captureStackOrigins = useCallback((setId: string, openSet: () => void) => {
    // Read origins before focus can hide/reflow the tile. Scene takeover and
    // Set entry share React's event batch; no subsequent DOM read needs a flush.
    const captured = new Map<string, Projection>();
    for (const slot of slots.current.values()) {
      if (slot.depth !== 'stack' || slot.setId !== setId || !slot.node.isConnected) continue;
      const rect = slot.node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const prior = projectedRef.current.find((item) => item.card.uniqueId === slot.card.uniqueId);
      if (!prior) continue;
      const origin = {
        ...prior, node: slot.node, depth: 'stack' as const,
        ...stackSceneGeometry(slot.node, slot.rotation),
        opacity: 1, clip: 'inset(0px)', travelClip: 'inset(0px)',
      };
      inlineOrigins.current.set(slot.card.uniqueId, origin);
      captured.set(slot.card.uniqueId, origin);
    }
    if (!captured.size) { openSet(); return; }
    departingSetRef.current = setId;
    departingDepthRef.current = 'stack';
    setDepartingDepth('stack');
    setDepartingSetId(setId);
    setProjections((current) => current.map((item) => captured.get(item.card.uniqueId) ?? item));
    openSet();
  }, []);
  const captureBoardReturn = useCallback((commit: () => void) => {
    const setId = activeSetRef.current;
    if (!setId) { commit(); return; }
    const captured = new Map<string, Projection>();
    for (const node of document.querySelectorAll<HTMLElement>('[data-scene-inline-board="true"]')) {
      const prior = projectedRef.current.find((item) => item.setId === setId && item.card.uniqueId === node.dataset.sceneSlot);
      if (!prior || !node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const rect = node.getBoundingClientRect();
      if (!rect.width || !rect.height) continue;
      const origin: Projection = { ...prior, node, depth: 'board', rotation: 0,
        x: rect.left, y: rect.top, width: rect.width, opacity: 1,
        clip: 'inset(0px)', travelClip: 'inset(0px)' };
      inlineOrigins.current.set(prior.card.uniqueId, origin);
      captured.set(prior.card.uniqueId, origin);
    }
    if (!captured.size) { commit(); return; }
    departingSetRef.current = setId;
    departingDepthRef.current = 'board';
    // The navigation owner calls this only after its dirty guards resolve.
    // Capture, scene takeover, and outgoing owner removal share one commit.
    flushSync(() => {
      setDepartingDepth('board');
      setDepartingSetId(setId);
      setProjections((current) => current.map((item) => captured.get(item.card.uniqueId) ?? item));
      commit();
    });
  }, []);
  useImperativeHandle(ref, () => ({ returnToDesk: captureBoardReturn }), [captureBoardReturn]);
  // Once the focused Set is left, no departing ownership may be retained.
  // Component unmount also clears this transient transfer state; it is never
  // persisted or shared with history.
  const hadFocusedDeparture = useRef(false);
  useLayoutEffect(() => {
    if (departingDepth === 'stack' && departingSetId && activeSetId === departingSetId) hadFocusedDeparture.current = true;
    if (departingDepth === 'stack' && hadFocusedDeparture.current && departingSetId && activeSetId !== departingSetId) {
      hadFocusedDeparture.current = false;
      departingSetRef.current = null;
      setDepartingSetId(null);
    }
  }, [activeSetId, departingSetId, departingDepth]);
  useLayoutEffect(() => () => {
    departingSetRef.current = null;
  }, []);
  const refresh = useCallback(() => {
    // Once every stack slot owns its local pixels, tile movement and camera
    // transforms need no second screen-space measurement. New/removing slots
    // or a promoted depth still schedule the normal transition measurement.
    const slotsNow = [...slots.current.values()];
    const previous = projectedRef.current;
    const steadyStack = slotsNow.length > 0 && slotsNow.length === previous.length
      && slotsNow.every((slot) => slot.depth === 'stack'
        && settledDepthsRef.current[slot.card.uniqueId] === 'stack'
        && previous.some((item) => item.card.uniqueId === slot.card.uniqueId && item.depth === 'stack'));
    if (steadyStack) return;
    if (frame.current === null) frame.current = requestAnimationFrame(measure);
  }, [measure]);
  // A slot arriving or leaving is a depth hand-off: the outgoing inline owner
  // is already gone from this commit. Measuring on the next animation frame
  // leaves one painted frame with no card, so hand-offs measure before paint.
  const handOffPending = useRef(false);
  const measureHandOff = useCallback(() => {
    refresh();
    if (frame.current === null || handOffPending.current) return;
    handOffPending.current = true;
    queueMicrotask(() => {
      handOffPending.current = false;
      if (frame.current === null) return;
      cancelAnimationFrame(frame.current);
      flushSync(measure);
    });
  }, [measure, refresh]);
  const register = useCallback((id: string, slot: SceneSlot) => {
    slots.current.set(id, slot);
    observer.current?.observe(slot.node);
    measureHandOff();
    return () => {
      observer.current?.unobserve(slot.node);
      slots.current.delete(id);
      measureHandOff();
    };
  }, [measureHandOff]);
  useLayoutEffect(() => {
    observer.current = new ResizeObserver(refresh);
    for (const slot of slots.current.values()) observer.current.observe(slot.node);
    const onScroll = () => { directUntil.current = performance.now() + 180; refresh(); };
    const onWheel = () => { directUntil.current = performance.now() + 180; };
    const onPointerDown = () => { dragging.current = true; };
    const onPointerUp = () => { dragging.current = false; };
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('resize', refresh);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointerup', onPointerUp, true);
    window.addEventListener('pointercancel', onPointerUp, true);
    // Cameras move outside React; travelling frames follow them from here.
    const stopCameraFrames = onAnyCameraFrame(refresh);
    refresh();
    return () => {
      stopCameraFrames();
      observer.current?.disconnect();
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', refresh);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onPointerUp, true);
      window.removeEventListener('pointercancel', onPointerUp, true);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      if (settledFrame.current !== null) cancelAnimationFrame(settledFrame.current);
      frame.current = null;
      settledFrame.current = null;
    };
  }, [refresh]);
  // Every parent commit can change layout without resizing the card itself.
  useLayoutEffect(refresh, [children, refresh]);
  const markSettled = useCallback((id: string, depth: Depth) => {
    pendingSettled.current.set(id, depth);
    if (settledFrame.current !== null) return;
    settledFrame.current = requestAnimationFrame(() => {
      settledFrame.current = null;
      const pending = new Map(pendingSettled.current);
      pendingSettled.current.clear();
      setSettledDepths((current) => {
        let changed = false;
        const next = { ...current };
        for (const [artifactId, settledDepth] of pending) {
          if (next[artifactId] === settledDepth) continue;
          next[artifactId] = settledDepth;
          changed = true;
        }
        return changed ? next : current;
      });
    });
  }, []);
  const registry = useMemo(() => ({ register, refresh, captureStackOrigins, activeSetId, settledDepths }), [activeSetId, refresh, captureStackOrigins, register, settledDepths]);
  const setFace = useCallback((id: string, face: CardFace) => setFaces((current) => ({ ...current, [id]: face })), []);
  const faceState = useMemo(() => ({ faces, setFace }), [faces, setFace]);
  const immediate = Boolean(reducedMotion) || directMotion;
  useLayoutEffect(() => {
    previousDepth.current = new Map(projections.map((item) => [item.card.uniqueId, item.depth]));
  }, [projections]);

  return <RegistryContext.Provider value={registry}>
    <FaceContext.Provider value={faceState}>{children}</FaceContext.Provider>
    <div data-artifact-scene style={{ position: 'fixed', inset: 0, pointerEvents: 'none', zIndex: 21 }}>
      <AnimatePresence custom={activeSetId}>
        {projections.map((item) => {
          const origin = inlineOrigins.current.get(item.card.uniqueId) ?? origins.current.get(item.setId) ?? item;
          const travelPending = departingSetId === item.setId && item.depth === departingDepth;
          const inlineSettled = !travelPending && settledDepths[item.card.uniqueId] === item.depth;
          return <SceneArtifactFrame
            key={item.card.uniqueId}
            item={item}
            origin={origin}
            exitTo={origins.current.get(item.setId) ?? origin}
            // Scroll/drag tracking snaps only frames already settled at this
            // depth; a frame still arriving (its slot laid out in two steps) keeps travelling.
            immediate={Boolean(reducedMotion) || (immediate && previousDepth.current.get(item.card.uniqueId) === item.depth && settledDepths[item.card.uniqueId] === item.depth)}
            motionProfile={motionProfile}
            zoomingOut={priority[item.depth] < priority[previousDepth.current.get(item.card.uniqueId) ?? item.depth]}
            inlineSettled={inlineSettled}
            onFlip={setFace}
            onSettled={markSettled}
            travelPending={travelPending}
          />;
        })}
      </AnimatePresence>
    </div>
  </RegistryContext.Provider>;
});

export function useCaptureArtifactStackOrigins() {
  return useContext(RegistryContext)?.captureStackOrigins;
}

export function useArtifactFace(artifactId: string, initialFace: CardFace = 'front') {
  const scene = useContext(FaceContext);
  const [localFace, setLocalFace] = useState(initialFace);
  const face = scene ? scene.faces[artifactId] ?? initialFace : localFace;
  const updateFace = scene?.setFace;
  const setFace = useCallback((next: CardFace) => updateFace ? updateFace(artifactId, next) : setLocalFace(next), [artifactId, updateFace]);
  return [face, setFace] as const;
}

export function useArtifactFaces() {
  const scene = useContext(FaceContext);
  const [faces, setFaces] = useState<Record<string, CardFace>>({});
  const setFace = useCallback((id: string, face: CardFace) => setFaces((current) => ({ ...current, [id]: face })), []);
  return [scene?.faces ?? faces, scene?.setFace ?? setFace] as const;
}

export function ArtifactSlot({ card, face = 'front', depth, setId = card.setId ?? '', width, rotation = 0, order = 0, watermark = false, flipLabel, interactionOverlay }: {
  card: DisplayCard;
  face?: CardFace;
  depth: Depth;
  setId?: string;
  width: number;
  rotation?: number;
  order?: number;
  watermark?: boolean;
  flipLabel?: string;
  interactionOverlay?: ReactNode;
}) {
  const scene = useContext(RegistryContext);
  const id = useId();
  const node = useRef<HTMLSpanElement>(null);
  const [persistentFace] = useArtifactFace(card.uniqueId, face);
  const resolvedSetId = setId || scene?.activeSetId || '';
  const template = getCardFaceTemplate(card, persistentFace);
  const geometry = getCardPreviewLayout({ targetWidthPx: width, aspectRatio: template.aspectRatio, canvas: getCardFaceCanvas(card, persistentFace), isPrintMode: false });
  const inlineSettled = Boolean(scene && scene.settledDepths[card.uniqueId] === depth);
  const inlineBoard = inlineSettled && depth === 'board';
  const inlineStack = inlineSettled && depth === 'stack';
  const register = scene?.register;
  const refresh = scene?.refresh;
  useLayoutEffect(() => {
    // Board has many nodes, so once settled it unregisters completely. The one
    // active focus/edit destination remains registered for exact reverse travel.
    if (!register || !node.current || inlineBoard) return;
    return register(id, { node: node.current, card, face: persistentFace, depth, setId: resolvedSetId, rotation, order, watermark, flipLabel, interactionOverlay });
  }, [card, depth, flipLabel, id, inlineBoard, interactionOverlay, order, persistentFace, register, resolvedSetId, rotation, watermark]);
  useLayoutEffect(() => {
    if (!inlineSettled) refresh?.();
  });
  if (!scene) return <CardPreview card={card} face={face} targetWidthPx={width} isEditorPreview interactionOverlay={interactionOverlay} />;
  return <span
    ref={node}
    data-scene-slot={card.uniqueId}
    data-scene-slot-depth={depth}
    data-scene-inline-board={inlineBoard ? 'true' : 'false'}
    data-scene-inline-stack={inlineStack ? 'true' : 'false'}
    data-scene-inline-settled={inlineSettled ? depth : undefined}
    style={{
      position: 'relative',
      display: 'block',
      width,
      height: geometry.visualHeightPx,
      ...(inlineSettled && interactionOverlay
        ? { '--artifact-hit-scale': 1 / Math.max(geometry.visualScale, 0.001) }
        : {}),
    } as React.CSSProperties}
  >
    {inlineSettled ? <>
      <CardPreview card={card} face={persistentFace} targetWidthPx={width} isEditorPreview interactionOverlay={interactionOverlay} />
      {watermark ? <CardWatermarkOverlay /> : null}
      {depth !== 'stack' ? <span
        data-artifact-template-border
        aria-hidden="true"
        style={{ position: 'absolute', inset: -3, border: `2px dashed ${getTemplateAccent(template.id ?? template.name)}`, borderRadius: 4, pointerEvents: 'none' }}
      /> : null}
    </> : null}
  </span>;
}
