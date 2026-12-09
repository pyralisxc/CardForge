import type { GuideTargetId } from './guideTargets';

/**
 * CardForge Guides: short checklists, each a list of step ids. The first works on the Standard
 * 52-card deck. Step ids are unique across guides, so one progress record and one event bridge
 * serve every guide. Each step names one real action. A step completes only when the product reports that
 * action finished (see GuideStepId consumers), never because someone pressed Next.
 */
export const GUIDE_STEPS = [
  { id: 'start-deck', title: 'Start from the 52-card deck', goal: 'Make your own copy of the Standard 52-card deck. Changing your copy never changes the published original.' },
  { id: 'open-set', title: 'Open your Set', goal: 'Open the Set to work with the cards inside it. Back to Desk brings you home.' },
  { id: 'edit-card', title: 'Change one card', goal: 'Open a card, choose Edit and change its Card Title. Only that card changes.', anchor: 'card.edit', where: 'Open a Set, then select a card; Edit appears in the bar above.', deeper: 'Every field on a card is editable. The title is just the easiest place to start.' },
  { id: 'template-look', title: 'Change the look of all 52', goal: 'Open the Template these cards use and change a border color. Every card using it changes together, and their titles stay.', anchor: 'template.design', where: 'Open a Set; Design is in the bar above.', deeper: 'Template Design also lets you add and arrange fields and layers whenever you want more.' },
  { id: 'generate-list', title: 'Make cards from a list', goal: 'Paste three rows and Generate adds them as new cards. Check the preview before you add them.', anchor: 'generate.add', where: 'Open a Set; Generate is in the bar above.', deeper: 'You can also match columns by hand, or revise cards you already have from a file.' },
  { id: 'keep-copy', title: 'Keep an editable copy', goal: 'Download a .cardforge file. It reopens anywhere and doubles as your backup.' },
  { id: 'output', title: 'Make something to print or share', goal: 'Open Output and pick PNG, PDF or ZIP files. Your Set stays on the Desk.', anchor: 'output.open', where: 'Open a Set; Output is in the bar above.' },
  { id: 'heart', title: 'Heart what you love', goal: 'Browse published Sets and assets and heart the ones you like. Hearts show creators what people enjoy.' },
  { id: 'roadmap-vote', title: 'Vote on what comes next', goal: 'Open the roadmap and vote on an item. One account gets one vote per item, which keeps the board honest. You can change or withdraw a vote later.', href: '/roadmap', hrefLabel: 'Open the Roadmap' },
  { id: 'roadmap-suggest', title: 'Suggest a feature', goal: 'Add one focused idea to the roadmap so others can vote on it. Keep it small enough to answer with a quick yes or no.', href: '/roadmap', hrefLabel: 'Open the Roadmap' },
] as const;

export type GuideStepId = typeof GUIDE_STEPS[number]['id'];
export interface GuideStep { id: GuideStepId; title: string; goal: string; deeper?: string; anchor?: GuideTargetId; where?: string; href?: string; hrefLabel?: string }
export const GUIDE_STEP_IDS: readonly GuideStepId[] = GUIDE_STEPS.map((step) => step.id);

export const GUIDES = [
  { id: 'first-set', title: 'Make your first Set', stepIds: ['start-deck', 'open-set', 'edit-card', 'template-look', 'generate-list', 'keep-copy', 'output', 'heart'] },
  { id: 'developer', title: 'Talk with the developers', stepIds: ['roadmap-vote', 'roadmap-suggest'] },
] as const satisfies readonly { id: string; title: string; stepIds: readonly GuideStepId[] }[];

export type GuideId = typeof GUIDES[number]['id'];
export const GUIDE_IDS: readonly GuideId[] = GUIDES.map((guide) => guide.id);
export const DEFAULT_GUIDE_ID: GuideId = 'first-set';
export const getGuide = (id: GuideId) => GUIDES.find((guide) => guide.id === id) ?? GUIDES[0];
export const getGuideSteps = (id: GuideId): readonly GuideStep[] =>
  getGuide(id).stepIds.map((stepId) => (GUIDE_STEPS as readonly GuideStep[]).find((step) => step.id === stepId)).filter((step): step is GuideStep => Boolean(step));
