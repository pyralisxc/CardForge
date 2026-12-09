import type { GuideTargetId } from './guideTargets';

/**
 * CardForge Guides: short checklists, each a list of step ids. The first works on the Standard
 * 52-card deck. Step ids are unique across guides, so one progress record and one event bridge
 * serve every guide. Each step names one real action. A step completes only when the product reports that
 * action finished (see GuideStepId consumers), never because someone pressed Next.
 */
export const GUIDE_STEPS = [
  {
    id: 'start-deck', chapter: 'Get comfortable', title: 'Pick your start',
    definition: 'A Set is a group of cards.',
    action: 'Start with our 52 card deck, or begin with your own content.',
    done: 'Your copy is on the Desk. The original is untouched.',
    path: ['set.new', 'set.starter'],
    prefer: { 'set.starter': /52/ },
    routes: {
      deck: { label: 'Start with our 52 card deck', note: 'A ready-made deck you can change freely. Your copy is yours; the original never changes.', path: ['set.new', 'set.starter'] },
      own: { label: 'or start with your own content', note: 'Begin with a blank Set and add your own cards.', path: ['set.new', 'set.fresh'] },
    },
    deeper: { guide: 'studio' },
  },
  {
    id: 'open-set', chapter: 'Get comfortable', title: 'Open your Set',
    definition: 'The Desk is where your Sets live. Back to Desk brings you home.',
    action: 'Double-click your Set, or select it and press Enter.',
    done: 'You are inside your Set.',
    path: ['set.open'],
    deeper: { guide: 'studio' },
  },
  {
    id: 'edit-card', chapter: 'Get comfortable', title: 'Change one card',
    definition: 'Edit changes one card\'s words.',
    action: 'Select a card, press {card.edit}, change its Card Title and save.',
    done: 'Only that card changed. The others are the same.',
    path: ['card.edit'], where: 'Select a card; {card.edit} appears in the bar above.',
    deeper: { guide: 'studio' },
  },
  {
    id: 'template-look', chapter: 'See the leverage', title: 'Change every card\'s look',
    definition: 'A Template is the layout every card shares. Edit changes one card; Design changes the shared layout.',
    action: 'Press {template.design}, change a border color and save.',
    done: 'Every card changed together and kept its title.',
    path: ['template.design'], where: 'Open a Set; {template.design} is in the bar above.',
    deeper: { guide: 'studio' },
  },
  {
    id: 'generate-list', chapter: 'See the leverage', title: 'Make cards from a list',
    definition: 'Generate turns rows of text into new cards.',
    action: 'Press {generate.add}, paste three rows, check the preview and add them.',
    done: 'New cards were added. Your first cards are unchanged.',
    path: ['generate.add'], where: 'Open a Set; {generate.add} is in the bar above.',
    own: { title: 'Add your first cards', action: 'Press {generate.add}, type or paste a few rows, check the preview and add them.', done: 'Your first cards are on the Desk.' },
    deeper: { guide: 'studio' },
  },
  {
    id: 'keep-copy', chapter: 'Keep and use it', title: 'Keep an editable copy',
    definition: 'An editable copy is a file you can reopen anywhere to keep working.',
    action: 'Open {set.more}, then choose {keep.copy}.',
    done: 'Saved. Open it anywhere to keep working.',
    path: ['set.more', 'keep.copy'],
  },
  {
    id: 'output', chapter: 'Keep and use it', title: 'Make a print or share file',
    definition: 'Output makes files to print or send.',
    action: 'Press {output.open} and pick PDF, PNG or ZIP files.',
    done: 'You made your first Set. It stays on your Desk.',
    path: ['output.open'], where: 'Open a Set; {output.open} is in the bar above.',
  },
  {
    id: 'heart', chapter: 'Interact', title: 'Heart what you love',
    action: 'Browse published Sets and assets and heart the ones you like. Hearts show creators what people enjoy.',
    done: 'Creators can see what people enjoy.',
  },
  {
    id: 'roadmap-vote', chapter: 'Interact', title: 'Vote on what comes next',
    action: 'Open the roadmap and vote on an item. You can change or withdraw a vote later.',
    done: 'Your vote is counted.',
    href: '/roadmap', hrefLabel: 'Open the Roadmap',
  },
  {
    id: 'roadmap-suggest', chapter: 'Interact', title: 'Suggest a feature',
    action: 'Add one focused idea to the roadmap so others can vote on it. Keep it small enough for a quick yes or no.',
    done: 'Your idea is on the roadmap.',
    href: '/roadmap', hrefLabel: 'Open the Roadmap',
  },
] as const;

export type GuideStepId = typeof GUIDE_STEPS[number]['id'];
/**
 * One step as the coach card shows it: a title, a definition shown once, one action of 140 characters
 * or fewer, a Done line, and the ordered path of real controls Show me outlines. Text may carry
 * {target} tokens that read the control's own label at runtime.
 */
/** Where a person starts: the published 52-card deck, or their own content in a blank Set. Replay keeps the choice. */
export type GuideRoute = 'deck' | 'own';

export interface GuideStep {
  id: GuideStepId;
  chapter: string;
  title: string;
  definition?: string;
  action: string;
  done: string;
  path?: readonly GuideTargetId[];
  /** When several controls carry a target (every starter tile), the one whose label matches is pointed at. */
  prefer?: Partial<Record<GuideTargetId, RegExp>>;
  /** A step with two ways in (the start): each route has its own button, note and path. */
  routes?: Record<GuideRoute, { label: string; note: string; path: readonly GuideTargetId[] }>;
  /** Copy that replaces the step's own when the person started with their own content. */
  own?: Partial<Pick<GuideStep, 'title' | 'definition' | 'action' | 'done' | 'where'>>;
  /** The bigger walkthrough for this step. The link shows only once that guide exists. */
  deeper?: { guide: string };
  where?: string;
  href?: string;
  hrefLabel?: string;
}
export const GUIDE_STEP_IDS: readonly GuideStepId[] = GUIDE_STEPS.map((step) => step.id);

export const GUIDES = [
  {
    id: 'first-set', title: 'Quick Guide: make your first Set', short: 'Quick Guide',
    stepIds: ['start-deck', 'open-set', 'edit-card', 'template-look', 'generate-list', 'keep-copy', 'output'],
    // Starting from an empty Set there is no card to edit, so cards come first.
    ownStepIds: ['start-deck', 'open-set', 'generate-list', 'edit-card', 'template-look', 'keep-copy', 'output'],
  },
  { id: 'developer', title: 'Talk with the developers', short: 'Developer guide', stepIds: ['heart', 'roadmap-vote', 'roadmap-suggest'] },
] as const satisfies readonly { id: string; title: string; short: string; stepIds: readonly GuideStepId[]; ownStepIds?: readonly GuideStepId[] }[];

export type GuideId = typeof GUIDES[number]['id'];
export const GUIDE_IDS: readonly GuideId[] = GUIDES.map((guide) => guide.id);
export const DEFAULT_GUIDE_ID: GuideId = 'first-set';
export const getGuide = (id: GuideId) => GUIDES.find((guide) => guide.id === id) ?? GUIDES[0];
export const hasGuide = (id: string): id is GuideId => (GUIDE_IDS as readonly string[]).includes(id);

/** The steps of a guide in the order this person follows them. */
export const getGuideStepIds = (id: GuideId, route: GuideRoute = 'deck'): readonly GuideStepId[] => {
  const guide = getGuide(id) as { stepIds: readonly GuideStepId[]; ownStepIds?: readonly GuideStepId[] };
  return route === 'own' && guide.ownStepIds ? guide.ownStepIds : guide.stepIds;
};

/** Steps with the person's route applied: own-content copy replaces the deck copy where a step has it. */
export const getGuideSteps = (id: GuideId, route: GuideRoute = 'deck'): readonly GuideStep[] =>
  getGuideStepIds(id, route)
    .map((stepId) => (GUIDE_STEPS as readonly GuideStep[]).find((step) => step.id === stepId))
    .filter((step): step is GuideStep => Boolean(step))
    .map((step) => route === 'own' && step.own ? { ...step, ...step.own } : step);
