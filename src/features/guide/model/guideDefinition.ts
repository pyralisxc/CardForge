import type { GuideTargetId } from './guideTargets';

/**
 * CardForge Guides: short checklists, each a list of step ids. The first works on the Standard
 * 52-card deck. Step ids are unique across guides, so one progress record and one event bridge
 * serve every guide. Each step names one real action. A step completes only when the product reports that
 * action finished (see GuideStepId consumers), never because someone pressed Next.
 */
export const GUIDE_STEPS = [
  {
    id: 'start-deck', place: 'desk', title: 'Create your 52 card Set',
    action: 'Press {set.new}, then pick the 52 card starter deck.',
    done: 'Your Set is on the Desk.',
    path: ['set.new', 'set.starter'],
    prefer: { 'set.starter': /52/ },
    deeper: { guide: 'more' },
  },
  {
    id: 'open-set', place: 'desk', title: 'Open your Set',
    action: 'Press Open on your Set.',
    done: 'You are inside your Set.',
    path: ['set.open'],
  },
  {
    id: 'edit-card', place: 'set', title: 'Change a card',
    action: 'Select a card, press {card.edit}, change its title and save.',
    done: 'Only that card changed.',
    path: ['card.pick', 'card.edit', 'edit.fields', 'edit.save'],
    also: ['card.selected', 'edit.card'], where: 'Select a card; {card.edit} appears in the bar above.',
    deeper: { guide: 'more' },
  },
  {
    id: 'output', place: 'set', title: 'Export your Set',
    action: 'Press {output.open} and pick PDF, PNG or JPEG.',
    done: 'You made and exported your first Set. It stays on your Desk.',
    path: ['output.open', 'output.export'], also: ['output.type'], where: 'Open a Set; {output.open} is in the bar above.',
    deeper: { guide: 'more' },
  },
  {
    id: 'template-look', place: 'set', title: 'Change every card\'s look',
    action: 'Press {template.design}, change a border color and save.',
    done: 'Every card changed together and kept its title.',
    path: ['template.design'], where: 'Open a Set; {template.design} is in the bar above.',
  },
  {
    id: 'generate-list', place: 'set', title: 'Make cards from a list',
    action: 'Press {generate.add}, paste a few rows, check the preview and add them.',
    done: 'New cards were added. Your first cards are unchanged.',
    path: ['generate.add'], where: 'Open a Set; {generate.add} is in the bar above.',
  },
  {
    id: 'keep-copy', place: 'set', title: 'Keep an editable copy',
    action: 'Open {set.more}, then choose {keep.copy}.',
    done: 'Saved. Open it anywhere to keep working.',
    path: ['set.more', 'keep.copy'],
  },
  {
    id: 'tag-work', place: 'desk', title: 'Tag your work',
    action: 'Select something on the Desk, press Organize in the bar above the Desk, type a tag and press Add tag.',
    done: 'Your work carries the tag, ready to filter by.',
  },
  {
    id: 'filter-desk', place: 'desk', title: 'Filter the Desk',
    action: 'Pick a type, tag or source in the filters above the Desk.',
    done: 'The Desk shows only what matches.',
  },
  {
    id: 'save-view', place: 'desk', title: 'Save a view',
    action: 'With a filter set, press Save view, name it and save.',
    done: 'Your view is saved. Pick it any time to filter the same way.',
  },
  {
    id: 'heart', title: 'Heart what you love',
    action: 'Browse published Sets and assets and heart the ones you like. Hearts show creators what people enjoy.',
    done: 'Creators can see what people enjoy.',
  },
  {
    id: 'roadmap-vote', title: 'Vote on what comes next',
    action: 'Open the roadmap and vote on an item. You can change or withdraw a vote later.',
    done: 'Your vote is counted.',
    href: '/roadmap', hrefLabel: 'Open the Roadmap',
  },
  {
    id: 'roadmap-suggest', title: 'Suggest a feature',
    action: 'Add one focused idea to the roadmap so others can vote on it. Keep it small enough for a quick yes or no.',
    done: 'Your idea is on the roadmap.',
    href: '/roadmap', hrefLabel: 'Open the Roadmap',
  },
] as const;

export type GuideStepId = typeof GUIDE_STEPS[number]['id'];
/**
 * One step as the coach card shows it: a title, one action of 140 characters
 * or fewer, a Done line, and the ordered path of real controls Show me outlines. Text may carry
 * {target} tokens that read the control's own label at runtime.
 */
export interface GuideStep {
  id: GuideStepId;
  title: string;
  action: string;
  done: string;
  path?: readonly GuideTargetId[];
  /** When several controls carry a target (every starter tile), the one whose label matches is pointed at. */
  prefer?: Partial<Record<GuideTargetId, RegExp>>;
  /** The bigger walkthrough for this step. The link shows only once that guide exists. */
  deeper?: { guide: string };
  /** Other places lit together with the control (the card being changed). Each shows only while on screen. */
  also?: readonly GuideTargetId[];
  where?: string;
  /** Where the step's controls live, so choosing the step can take the person there: the Desk, or inside their Set. */
  place?: 'desk' | 'set';
  href?: string;
  hrefLabel?: string;
}
export const GUIDE_STEP_IDS: readonly GuideStepId[] = GUIDE_STEPS.map((step) => step.id);

/**
 * Quick Start is the one step-by-step flow every new person is offered. The other guides use the same
 * do-it shape but start only when picked from the Learn panel. Ids are stored in saved progress, so they never change.
 */
export const GUIDES = [
  {
    id: 'first-set', title: 'Quick Start', short: 'Quick Start',
    stepIds: ['start-deck', 'open-set', 'edit-card', 'output'],
  },
  { id: 'more', title: 'Go further with your Set', short: 'Go further', stepIds: ['template-look', 'generate-list', 'keep-copy'] },
  { id: 'organize', title: 'Organize your Desk', short: 'Organize', stepIds: ['tag-work', 'filter-desk', 'save-view'] },
  { id: 'developer', title: 'Join the community', short: 'Community', stepIds: ['heart', 'roadmap-vote', 'roadmap-suggest'] },
] as const satisfies readonly { id: string; title: string; short: string; stepIds: readonly GuideStepId[] }[];

export type GuideId = typeof GUIDES[number]['id'];
export const GUIDE_IDS: readonly GuideId[] = GUIDES.map((guide) => guide.id);
export const DEFAULT_GUIDE_ID: GuideId = 'first-set';
export const getGuide = (id: GuideId) => GUIDES.find((guide) => guide.id === id) ?? GUIDES[0];
export const hasGuide = (id: string): id is GuideId => (GUIDE_IDS as readonly string[]).includes(id);

export const getGuideStep = (id: GuideStepId): GuideStep | undefined => (GUIDE_STEPS as readonly GuideStep[]).find((step) => step.id === id);

/** The steps of a guide in order. */
export const getGuideStepIds = (id: GuideId): readonly GuideStepId[] => getGuide(id).stepIds;

export const getGuideSteps = (id: GuideId): readonly GuideStep[] =>
  getGuideStepIds(id)
    .map((stepId) => (GUIDE_STEPS as readonly GuideStep[]).find((step) => step.id === stepId))
    .filter((step): step is GuideStep => Boolean(step));
