import type { GuideTargetId } from './guideTargets';

/**
 * CardForge Guides: short checklists, each a list of step ids. The first works on the Standard
 * 52-card deck. Step ids are unique across guides, so one progress record and one event bridge
 * serve every guide. Each step names one real action. A step completes only when the product reports that
 * action finished (see GuideStepId consumers), never because someone pressed Next.
 */
export const GUIDE_STEPS = [
  {
    id: 'start-deck', title: 'Create your 52 card Set',
    definition: 'A Set is a group of cards. Your copy is yours to change; the original deck never changes.',
    action: 'Press {set.new}, then pick the 52 card starter deck.',
    done: 'Your Set is on the Desk.',
    path: ['set.new', 'set.starter'],
    prefer: { 'set.starter': /52/ },
    deeper: { guide: 'more' },
  },
  {
    id: 'open-set', title: 'Explore your Set',
    definition: 'The Desk is where your Sets live. Back to Desk brings you home.',
    action: 'Double-click your Set to open it.',
    done: 'You are inside your Set. Each card is one row of the deck.',
    path: ['set.open'],
    look: [
      { target: 'set.cards', title: 'Your 52 cards', line: 'Each card is one row of the deck.' },
      { target: 'set.bar', title: 'Your tools', line: 'Edit, Design, Generate and Output live in this bar.' },
    ],
  },
  {
    id: 'edit-card', title: 'Change a card',
    definition: 'Edit changes one card\'s words. The other cards stay the same.',
    action: 'Select a card, press {card.edit}, change its title and save.',
    done: 'Only that card changed.',
    path: ['card.edit', 'edit.fields', 'edit.save'],
    also: ['card.selected', 'edit.card'], where: 'Select a card; {card.edit} appears in the bar above.',
    deeper: { guide: 'more' },
  },
  {
    id: 'output', title: 'Export your Set',
    definition: 'Output makes files to print or send.',
    action: 'Press {output.open} and pick PDF, PNG or ZIP files.',
    done: 'You made and exported your first Set. It stays on your Desk.',
    path: ['output.open', 'output.export'], where: 'Open a Set; {output.open} is in the bar above.',
    deeper: { guide: 'more' },
  },
  {
    id: 'template-look', title: 'Change every card\'s look',
    definition: 'A Template is the layout every card shares. Edit changes one card; Design changes the shared layout.',
    action: 'Press {template.design}, change a border color and save.',
    done: 'Every card changed together and kept its title.',
    path: ['template.design'], where: 'Open a Set; {template.design} is in the bar above.',
  },
  {
    id: 'generate-list', title: 'Make cards from a list',
    definition: 'Generate turns rows of text into new cards.',
    action: 'Press {generate.add}, paste a few rows, check the preview and add them.',
    done: 'New cards were added. Your first cards are unchanged.',
    path: ['generate.add'], where: 'Open a Set; {generate.add} is in the bar above.',
  },
  {
    id: 'keep-copy', title: 'Keep an editable copy',
    definition: 'An editable copy is a file you can reopen anywhere to keep working.',
    action: 'Open {set.more}, then choose {keep.copy}.',
    done: 'Saved. Open it anywhere to keep working.',
    path: ['set.more', 'keep.copy'],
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
 * One step as the coach card shows it: a title, a definition shown once, one action of 140 characters
 * or fewer, a Done line, and the ordered path of real controls Show me outlines. Text may carry
 * {target} tokens that read the control's own label at runtime.
 */
export interface GuideStep {
  id: GuideStepId;
  title: string;
  definition?: string;
  action: string;
  done: string;
  path?: readonly GuideTargetId[];
  /** When several controls carry a target (every starter tile), the one whose label matches is pointed at. */
  prefer?: Partial<Record<GuideTargetId, RegExp>>;
  /** The bigger walkthrough for this step. The link shows only once that guide exists. */
  deeper?: { guide: string };
  /** Other places lit together with the control (the card being changed). Each shows only while on screen. */
  also?: readonly GuideTargetId[];
  /** Look-only beats shown after the step is done: spotlight a place, one line, Next. They complete nothing. */
  look?: readonly { target: GuideTargetId; title: string; line: string }[];
  where?: string;
  href?: string;
  hrefLabel?: string;
}
export const GUIDE_STEP_IDS: readonly GuideStepId[] = GUIDE_STEPS.map((step) => step.id);

export const GUIDES = [
  {
    id: 'first-set', title: 'Quick Guide: make your first Set', short: 'Quick Guide',
    stepIds: ['start-deck', 'open-set', 'edit-card', 'output'],
  },
  { id: 'more', title: 'Go further with your Set', short: 'More with your Set', stepIds: ['template-look', 'generate-list', 'keep-copy'] },
  { id: 'developer', title: 'Talk with the developers', short: 'Developer guide', stepIds: ['heart', 'roadmap-vote', 'roadmap-suggest'] },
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
