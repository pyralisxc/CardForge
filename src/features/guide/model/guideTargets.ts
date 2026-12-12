/**
 * Guide targets are named by meaning, never by screen. A real control carries
 * data-guide-anchor="<target id>"; the id stays put when the control is moved, restyled or relabeled.
 * Every id below must be carried by at least one real control (guide-targets.test.ts fails CI otherwise).
 */
export const GUIDE_TARGETS = {
  /** Opens the new-Set chooser. */
  'set.new': { label: 'New Set' },
  /** A published starter listed in the chooser (the environment's own catalog). */
  'set.starter': { label: 'Starter Set' },
  /** The chooser's blank-Set choice. */
  'set.fresh': { label: 'Fresh Set' },
  /** The Set itself on the Desk. */
  'set.open': { label: 'Open', lead: 'Open a Set first.' },
  /** Opens a card's content for editing. */
  'card.edit': { label: 'Edit', cue: 'Your tools live in this bar. Press Edit.' },
  /** Opens the shared card layout. */
  'template.design': { label: 'Design', fallback: 'actions.more' },
  /** Opens card creation from rows of text. */
  'generate.add': { label: 'Generate', fallback: 'set.more' },
  /** Menu that holds the less common Set actions. Shown once the Set (not a card) is in focus. */
  'set.more': { label: 'More Set actions', fallback: 'set.back' },
  /** Leaves the selected card for the Set's own actions. */
  'set.back': { label: 'Back to Set', cue: 'Go back to your Set first.', fallback: 'set.open' },
  /** Menu that holds the less common card actions. */
  'actions.more': { label: 'More Artifact actions', fallback: 'set.back' },
  /** Downloads an editable copy of the Set. */
  'keep.copy': { label: 'Download Set', via: 'set.more' },
  /** Opens print and share files. */
  'output.open': { label: 'Export', fallback: 'set.more' },
  /** The first card shown in the open Set: where to start when no card is selected yet. */
  'card.pick': { label: 'a card', cue: 'Each card is one row of the deck. Select this one, or any card.', fallback: 'set.open' },
  /** The card that is selected on the Set. */
  'card.selected': { label: 'Selected card' },
  /** The card itself while it is being edited. */
  'edit.card': { label: 'Card' },
  /** The field panel while a card is being edited. */
  'edit.fields': { label: 'Fields', cue: 'Type your change, then save.' },
  /** Saves the card edit; carried only once something has changed. */
  'edit.save': { label: 'Save & Done' },
  /** The file type choice in Export, lit together with the button that makes the file. */
  'output.type': { label: 'File type' },
  /** The button that makes the file, whichever file type is chosen. */
  'output.export': { label: 'Export', cue: 'Pick a file type, then press Export.' },
  /** The Desk's filters: the row above the Desk, or the Filters button that opens them on a phone. */
  'desk.filters': { label: 'Filters', cue: 'Pick a type, tag or source.' },
  /** Saves the Desk's current filter as a view. Inside the Filters menu on a phone. */
  'desk.save-view': { label: 'Save view', fallback: 'desk.filters' },
  /** Tags and groups what is selected on the Desk; shown only while something is selected. */
  'desk.organize': { label: 'Organize' },
} as const satisfies Record<string, { label: string; fallback?: string; via?: string; cue?: string; lead?: string }>;

export type GuideTargetId = keyof typeof GUIDE_TARGETS;
export const GUIDE_TARGET_IDS = Object.keys(GUIDE_TARGETS) as GuideTargetId[];
export const isGuideTargetId = (value: unknown): value is GuideTargetId =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(GUIDE_TARGETS, value);

type TargetEntry = { label: string; fallback?: GuideTargetId; via?: GuideTargetId; cue?: string; lead?: string };
const entry = (id: GuideTargetId): TargetEntry => GUIDE_TARGETS[id] as TargetEntry;

/** The written fallback for a target's label, used when the real control is not on screen. */
export const targetFallbackLabel = (id: GuideTargetId): string => entry(id).label;
/** A few words shown beside the spotlight while this control (not the step's last one) is the one pointed at. */
export const targetCue = (id: GuideTargetId): string | null => entry(id).cue ?? null;
/** What to say while this control stands in for a step that happens somewhere else (the Set's Open button for a step inside it). */
export const targetLead = (id: GuideTargetId): string | null => entry(id).lead ?? null;
/** Where to point when the target itself is not on screen (a narrow layout, a closed menu). */
export const targetFallback = (id: GuideTargetId): GuideTargetId | null => entry(id).fallback ?? entry(id).via ?? null;

const TOKEN = /\{([a-z]+\.[a-z-]+)\}/g;

/**
 * Coach text says "Press {card.edit}". The label is read from the real control's own name so a rename
 * in the product reaches every guide without a copy edit. `readLabel` returns null when the control is
 * not on screen, which falls back to the written label.
 */
export const expandTargetLabels = (text: string, readLabel: (id: GuideTargetId) => string | null): string =>
  text.replace(TOKEN, (match, id: string) => isGuideTargetId(id) ? readLabel(id) ?? targetFallbackLabel(id) : match);

/** Every target id a piece of copy refers to (used by tests to catch typos). */
export const targetTokensIn = (text: string): string[] => [...text.matchAll(TOKEN)].map((match) => match[1]);

/**
 * Where Show me points, best first. A path lists the controls to press in order (a menu, then its item);
 * the furthest one on screen wins, and each target offers its fallback (a menu that holds it) after itself.
 */
export const showMeCandidates = (path: readonly GuideTargetId[]): GuideTargetId[] => {
  const ordered: GuideTargetId[] = [];
  for (const id of [...path].reverse()) {
    for (let next: GuideTargetId | null = id; next && !ordered.includes(next); next = targetFallback(next)) ordered.push(next);
  }
  return ordered;
};
