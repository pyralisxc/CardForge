/**
 * Tips: one-sentence pointers to controls people would not find by looking (gestures and keys mostly).
 * A tip shows once, in the place its control lives, one at a time and at most one per visit to that place.
 * Got it retires it, and so does using the control: a tip never explains something the person already does.
 * Each tip has touch and pointer wording because the two ways of working differ.
 */
export type GuidePlace = 'desk' | 'set' | 'card';

export const GUIDE_TIPS = [
  {
    id: 'desk-move', place: 'desk',
    touch: 'Drag empty space to move around the Desk. Pinch to zoom.',
    pointer: 'Drag empty space to move around the Desk. Scroll to zoom.',
  },
  {
    id: 'desk-select', place: 'desk', minItems: 2,
    touch: 'Tap an item to select it. Open a Set to select several cards at once.',
    pointer: 'Ctrl or Cmd-click to pick several items. Shift-drag empty space to box-select.',
  },
  {
    id: 'desk-filter', place: 'desk', minItems: 6,
    touch: 'Filters above the Desk find things fast, and Save view keeps a filter for later.',
    pointer: 'Filters above the Desk find things fast, and Save view keeps a filter for later.',
  },
  {
    id: 'set-move', place: 'set',
    touch: 'Hold a card, then drag it to move it.',
    pointer: 'Click a card, then use WASD or the arrow keys to move it. Hold Shift for bigger moves.',
  },
  {
    id: 'set-arrange', place: 'set',
    touch: 'Press Organize above your cards to arrange, group or sort them.',
    pointer: 'Press Organize above your cards to arrange, group or sort them.',
  },
  {
    id: 'card-browse', place: 'card',
    touch: 'Swipe to go to the next card. Double tap to edit it.',
    pointer: 'Arrow keys go to the next card. Escape goes back to your Set.',
  },
] as const satisfies readonly { id: string; place: GuidePlace; minItems?: number; touch: string; pointer: string }[];

export type GuideTipId = typeof GUIDE_TIPS[number]['id'];
export type GuideTip = typeof GUIDE_TIPS[number];
export const GUIDE_TIP_IDS: readonly GuideTipId[] = GUIDE_TIPS.map((tip) => tip.id);
export const isGuideTipId = (value: unknown): value is GuideTipId => (GUIDE_TIP_IDS as readonly unknown[]).includes(value);
export const getGuideTip = (id: GuideTipId): GuideTip => GUIDE_TIPS.find((tip) => tip.id === id)!;

/** seen: the person pressed Got it. used: they used the control, so the tip is never needed. */
export type GuideTipStatus = 'seen' | 'used';

/** The first tip for this place that the person has not seen or used, or null. */
export const nextTipFor = (tips: Partial<Record<GuideTipId, GuideTipStatus>>, place: GuidePlace | null, itemCount: number): GuideTip | null =>
  place ? GUIDE_TIPS.find((tip) => tip.place === place && !tips[tip.id] && itemCount >= ('minItems' in tip ? tip.minItems : 0)) ?? null : null;

/**
 * The controls for each place, as the Learn panel lists them. A control linked to a tip is ticked once it
 * has been used, so the list shows what is left to try.
 */
export const GUIDE_CONTROLS: Record<GuidePlace, readonly { label: string; /** Left out where touch has no such control. */ touch?: string; pointer: string; tip?: GuideTipId }[]> = {
  desk: [
    { label: 'Move around', touch: 'Drag empty space', pointer: 'Drag empty space', tip: 'desk-move' },
    { label: 'Zoom', touch: 'Pinch', pointer: 'Scroll around the cursor' },
    { label: 'Select', touch: 'Tap an item', pointer: 'Click an item' },
    { label: 'Select several', pointer: 'Ctrl or Cmd-click, or Shift-drag empty space', tip: 'desk-select' },
    { label: 'Find things', touch: 'Filters above the Desk', pointer: 'Filters above the Desk', tip: 'desk-filter' },
  ],
  set: [
    { label: 'Move around', touch: 'Drag empty space', pointer: 'Drag empty space' },
    { label: 'Zoom', touch: 'Pinch', pointer: 'Scroll around the cursor' },
    { label: 'Select several', touch: 'Select Multiple in Actions, then tap cards', pointer: 'Ctrl or Cmd-click, or Shift-drag empty space' },
    { label: 'Move a card', touch: 'Hold a card, then drag', pointer: 'WASD or arrow keys, Shift for bigger moves', tip: 'set-move' },
    { label: 'Open a card', touch: 'Double tap', pointer: 'Enter or double click' },
    { label: 'Undo a move', touch: 'Undo in the bar above', pointer: 'Ctrl or Cmd+Z, add Shift to redo' },
    { label: 'Arrange', touch: 'Organize above your cards', pointer: 'Organize above your cards', tip: 'set-arrange' },
  ],
  card: [
    { label: 'Next card', touch: 'Swipe', pointer: 'Arrow keys', tip: 'card-browse' },
    { label: 'Edit', touch: 'Double tap', pointer: 'Edit in the bar above' },
    { label: 'Back to the Set', touch: 'Back in the bar above', pointer: 'Escape' },
  ],
};
