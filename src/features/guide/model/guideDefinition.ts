/**
 * The one CardForge Guide: a short checklist that works on the Standard 52-card deck.
 * Each step names one real action. A step completes only when the product reports that
 * action finished (see GuideStepId consumers), never because someone pressed Next.
 */
export const GUIDE_STEPS = [
  { id: 'start-deck', title: 'Start from the 52-card deck', goal: 'Make your own copy of the Standard 52-card deck. Changing your copy never changes the published original.' },
  { id: 'open-set', title: 'Open your Set', goal: 'Open the Set to work with the cards inside it. Back to Desk brings you home.' },
  { id: 'edit-card', title: 'Change one card', goal: 'Open a card, choose Edit and change its Card Title. Only that card changes.', deeper: 'Every field on a card is editable. The title is just the easiest place to start.' },
  { id: 'template-look', title: 'Change the look of all 52', goal: 'Open the Template these cards use and change a border color. Every card using it changes together, and their titles stay.', deeper: 'Template Design also lets you add and arrange fields and layers whenever you want more.' },
  { id: 'generate-list', title: 'Make cards from a list', goal: 'Paste three rows and Generate adds them as new cards. Check the preview before you add them.', deeper: 'You can also match columns by hand, or revise cards you already have from a file.' },
  { id: 'keep-copy', title: 'Keep an editable copy', goal: 'Download a .cardforge file. It reopens anywhere and doubles as your backup.' },
  { id: 'output', title: 'Make something to print or share', goal: 'Open Output and pick PNG, PDF or ZIP files. Your Set stays on the Desk.' },
  { id: 'heart', title: 'Heart what you love', goal: 'Browse published Sets and assets and heart the ones you like. Hearts show creators what people enjoy.' },
  { id: 'roadmap', title: 'Shape what comes next', goal: 'Open the roadmap, vote on an item or suggest a feature. An account keeps the board clean.' },
] as const;

export type GuideStepId = typeof GUIDE_STEPS[number]['id'];
export type GuideStep = typeof GUIDE_STEPS[number];
export const GUIDE_STEP_IDS: readonly GuideStepId[] = GUIDE_STEPS.map((step) => step.id);
