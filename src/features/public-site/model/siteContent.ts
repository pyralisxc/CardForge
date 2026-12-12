export type SiteContentGroup = 'shell' | 'landing' | 'plans' | 'how-it-works' | 'auth' | 'account' | 'about' | 'founder' | 'contributor' | 'roadmap' | 'sharing';
export type SiteContentKind = 'short' | 'long';

type SiteContentDefinition = {
  slug: string;
  group: SiteContentGroup;
  section: string;
  label: string;
  body: string;
  kind: SiteContentKind;
  maxLength: number;
};

export const SITE_CONTENT_DEFINITIONS = [
  { slug: 'shell.mobile.description', group: 'shell', section: 'Mobile menu', label: 'Menu introduction', body: 'Explore CardForge, open your Desk, and browse public resources.', kind: 'short', maxLength: 180 },
  { slug: 'shell.mobile.developer.heading', group: 'shell', section: 'Mobile menu', label: 'Founder link heading', body: 'Meet the founder', kind: 'short', maxLength: 80 },
  { slug: 'shell.mobile.developer.body', group: 'shell', section: 'Mobile menu', label: 'Founder link description', body: 'Meet Cameron Locke, the independent developer building CardForge.', kind: 'long', maxLength: 300 },
  { slug: 'shell.footer.independent', group: 'shell', section: 'Footer', label: 'Copyright closing line', body: 'CardForge is an independent product built with care.', kind: 'short', maxLength: 180 },

  { slug: 'landing.hero.headline', group: 'landing', section: 'Hero', label: 'Headline', body: 'Shape the system. Build the Set. Keep the work yours.', kind: 'short', maxLength: 160 },
  { slug: 'landing.hero.body', group: 'landing', section: 'Hero', label: 'Introduction', body: 'Design reusable front and back layouts, generate a complete Set from structured content, arrange it on your Desk, and carry the same work through review and export without giving up control of the source.', kind: 'long', maxLength: 500 },
  { slug: 'landing.hero.support', group: 'landing', section: 'Hero', label: 'Eyebrow', body: 'One focused Desk. A broad Library. The same work from idea to export.', kind: 'short', maxLength: 120 },
  { slug: 'landing.hero.secondary-action', group: 'landing', section: 'Hero', label: 'Secondary action', body: 'See what it makes', kind: 'short', maxLength: 80 },
  { slug: 'landing.showcase.eyebrow', group: 'landing', section: 'Product showcase', label: 'Eyebrow', body: 'Look inside CardForge', kind: 'short', maxLength: 100 },
  { slug: 'landing.showcase.headline', group: 'landing', section: 'Product showcase', label: 'Headline', body: 'Design precisely, build the whole Set, and keep every stage connected.', kind: 'short', maxLength: 180 },
  { slug: 'landing.showcase.body', group: 'landing', section: 'Product showcase', label: 'Introduction', body: "This walkthrough uses CardForge's real Templates, sample rows, and card renderer. The Desk holds the work in focus, Studio handles detailed creation, and Library keeps the wider collection within reach.", kind: 'long', maxLength: 500 },
  { slug: 'landing.showcase.stage.templates', group: 'landing', section: 'Product showcase controls', label: 'Templates stage label', body: 'Templates', kind: 'short', maxLength: 60 },
  { slug: 'landing.showcase.stage.make', group: 'landing', section: 'Product showcase controls', label: 'Make cards stage label', body: 'Make cards', kind: 'short', maxLength: 60 },
  { slug: 'landing.showcase.stage.review', group: 'landing', section: 'Product showcase controls', label: 'Review stage label', body: 'Review the set', kind: 'short', maxLength: 60 },
  { slug: 'landing.showcase.generator.single', group: 'landing', section: 'Product showcase controls', label: 'Single-card view label', body: 'Make one card', kind: 'short', maxLength: 80 },
  { slug: 'landing.showcase.generator.bulk', group: 'landing', section: 'Product showcase controls', label: 'Bulk view label', body: 'Use a list', kind: 'short', maxLength: 80 },
  { slug: 'landing.showcase.finished.eyebrow', group: 'landing', section: 'Finished-set showcase', label: 'Finished-set eyebrow', body: 'The finished set', kind: 'short', maxLength: 100 },
  { slug: 'landing.showcase.finished.summary', group: 'landing', section: 'Finished-set showcase', label: 'Finished-set count line', body: '{count} cards, one reusable template', kind: 'short', maxLength: 140 },
  { slug: 'landing.showcase.footer.rendering', group: 'landing', section: 'Product showcase footer', label: 'Rendered-set proof line', body: 'Real {brand} templates and rendering', kind: 'short', maxLength: 160 },
  { slug: 'landing.showcase.footer.screenshot', group: 'landing', section: 'Product showcase footer', label: 'Screenshot proof line', body: 'Actual {brand} screenshot', kind: 'short', maxLength: 140 },
  { slug: 'landing.showcase.footer.auto', group: 'landing', section: 'Product showcase footer', label: 'Automatic movement note', body: 'Moves every 12 seconds · interaction pauses for one minute', kind: 'short', maxLength: 180 },
  { slug: 'landing.showcase.footer.reduced', group: 'landing', section: 'Product showcase footer', label: 'Reduced-motion note', body: 'Click to move between views', kind: 'short', maxLength: 120 },
  { slug: 'landing.workflow.eyebrow', group: 'landing', section: 'Workflow', label: 'Eyebrow', body: 'How it works', kind: 'short', maxLength: 100 },
  { slug: 'landing.workflow.headline', group: 'landing', section: 'Workflow', label: 'Headline', body: 'One connected path from focused work to a finished Set.', kind: 'short', maxLength: 180 },
  { slug: 'landing.workflow.step1.title', group: 'landing', section: 'Workflow steps', label: 'Step 1 title', body: 'Focus on the Desk', kind: 'short', maxLength: 100 },
  { slug: 'landing.workflow.step1.body', group: 'landing', section: 'Workflow steps', label: 'Step 1 description', body: 'Bring the Sets and materials you need now into one spatial working surface.', kind: 'long', maxLength: 300 },
  { slug: 'landing.workflow.step2.title', group: 'landing', section: 'Workflow steps', label: 'Step 2 title', body: 'Design in Studio', kind: 'short', maxLength: 100 },
  { slug: 'landing.workflow.step2.body', group: 'landing', section: 'Workflow steps', label: 'Step 2 description', body: 'Build reusable front and back layouts, then fine-tune any single card without losing the rest of the Set.', kind: 'long', maxLength: 300 },
  { slug: 'landing.workflow.step3.title', group: 'landing', section: 'Workflow steps', label: 'Step 3 title', body: 'Build and review the Set', kind: 'short', maxLength: 100 },
  { slug: 'landing.workflow.step3.body', group: 'landing', section: 'Workflow steps', label: 'Step 3 description', body: 'Generate from structured content, inspect the complete run, and revise the exact pieces that need attention.', kind: 'long', maxLength: 300 },
  { slug: 'landing.workflow.step4.title', group: 'landing', section: 'Workflow steps', label: 'Step 4 title', body: 'Share or export', kind: 'short', maxLength: 100 },
  { slug: 'landing.workflow.step4.body', group: 'landing', section: 'Workflow steps', label: 'Step 4 description', body: 'Export your cards as PDF, PNG or JPEG, or share a Template in the public Pipeline. Your own copy stays yours.', kind: 'long', maxLength: 300 },
  { slug: 'landing.access.eyebrow', group: 'landing', section: 'Access', label: 'Eyebrow', body: 'CardForge for ChatGPT', kind: 'short', maxLength: 100 },
  { slug: 'landing.access.headline', group: 'landing', section: 'Access', label: 'Headline', body: 'Start with your work on the Desk. Bring ChatGPT into the workflow when it helps.', kind: 'short', maxLength: 180 },
  { slug: 'landing.access.developer-note', group: 'landing', section: 'Access', label: 'Development beta note', body: 'CardForge for ChatGPT is in development beta through ChatGPT Developer Mode. Availability depends on your ChatGPT access while review is in progress.', kind: 'long', maxLength: 300 },
  { slug: 'landing.founder.eyebrow', group: 'landing', section: 'Founder introduction', label: 'Eyebrow', body: 'A real person is building this', kind: 'short', maxLength: 100 },
  { slug: 'landing.founder.headline', group: 'landing', section: 'Founder introduction', label: 'Headline', body: 'Built independently by Cameron Locke', kind: 'short', maxLength: 160 },
  { slug: 'landing.founder.body', group: 'landing', section: 'Founder introduction', label: 'Introduction', body: "I'm building CardForge in Oregon with a lot of curiosity, modern tools, and the belief that making a whole deck should feel just as creative as making the first card.", kind: 'long', maxLength: 500 },
  { slug: 'landing.founder.action', group: 'landing', section: 'Founder introduction', label: 'Link text', body: 'Come say hello', kind: 'short', maxLength: 80 },
  { slug: 'landing.final.headline', group: 'landing', section: 'Final action', label: 'Headline', body: 'Put your next Set on the Desk.', kind: 'short', maxLength: 140 },
  { slug: 'landing.final.body', group: 'landing', section: 'Final action', label: 'Introduction', body: 'Start in your browser, pick a ready-made Template or design your own, and take your cards from the first layout to finished files.', kind: 'long', maxLength: 350 },

  { slug: 'plans.meta.title', group: 'plans', section: 'Search & sharing', label: 'Page title', body: 'CardForge Plans', kind: 'short', maxLength: 100 },
  { slug: 'plans.meta.description', group: 'plans', section: 'Search & sharing', label: 'Page description', body: 'Compare CardForge plans: where your work is kept, watermark-free exports, using CardForge from ChatGPT or Claude, and subscription options.', kind: 'long', maxLength: 200 },
  { slug: 'plans.hero.eyebrow', group: 'plans', section: 'Hero', label: 'Eyebrow', body: 'CardForge plans', kind: 'short', maxLength: 100 },
  { slug: 'plans.hero.headline', group: 'plans', section: 'Hero', label: 'Headline', body: 'Choose the plan that fits how you create.', kind: 'short', maxLength: 180 },
  { slug: 'plans.hero.body', group: 'plans', section: 'Hero', label: 'Introduction', body: 'Start free and keep your Sets wherever you choose. Upgrade when you want watermark-free exports and more room to work with CardForge from ChatGPT or Claude.', kind: 'long', maxLength: 500 },
  { slug: 'plans.compare.heading', group: 'plans', section: 'Plan comparison', label: 'Heading', body: 'See what every plan includes', kind: 'short', maxLength: 160 },
  { slug: 'plans.compare.body', group: 'plans', section: 'Plan comparison', label: 'Introduction', body: 'Compare creation tools, connected storage, and sharing options to find the plan that fits your work.', kind: 'long', maxLength: 400 },
  { slug: 'plans.process.heading', group: 'plans', section: 'Subscription process', label: 'Heading', body: 'A straightforward subscription journey', kind: 'short', maxLength: 160 },
  { slug: 'plans.process.account.title', group: 'plans', section: 'Subscription process', label: 'Account step title', body: 'Create your account', kind: 'short', maxLength: 100 },
  { slug: 'plans.process.account.body', group: 'plans', section: 'Subscription process', label: 'Account step description', body: 'Your CardForge account keeps your plan, drafts made from ChatGPT or Claude, connected storage and billing in one place.', kind: 'long', maxLength: 320 },
  { slug: 'plans.process.subscribe.title', group: 'plans', section: 'Subscription process', label: 'Subscribe step title', body: 'Subscribe securely', kind: 'short', maxLength: 100 },
  { slug: 'plans.process.subscribe.body', group: 'plans', section: 'Subscription process', label: 'Subscribe step description', body: 'Choose Creator or Designer in Account, then complete payment through Stripe Checkout.', kind: 'long', maxLength: 320 },
  { slug: 'plans.process.manage.title', group: 'plans', section: 'Subscription process', label: 'Manage step title', body: 'Change it when you need to', kind: 'short', maxLength: 100 },
  { slug: 'plans.process.manage.body', group: 'plans', section: 'Subscription process', label: 'Manage step description', body: 'Return to Account to open Stripe billing, switch plans, update payment details, view invoices, or cancel.', kind: 'long', maxLength: 320 },
  { slug: 'plans.hero.primary-action', group: 'plans', section: 'Hero', label: 'Primary action', body: 'Open Desk free', kind: 'short', maxLength: 80 },
  { slug: 'plans.hero.secondary-action', group: 'plans', section: 'Hero', label: 'Secondary action', body: 'View your plan', kind: 'short', maxLength: 80 },
  { slug: 'plans.beta.limits-note', group: 'plans', section: 'Development beta', label: 'Plan figures note under the plan cards', body: "During the beta, the ChatGPT and Claude action and online storage figures in each plan's details are guides, not hard limits. You are never charged extra for going over them.", kind: 'long', maxLength: 320 },
  { slug: 'plans.beta.note', group: 'plans', section: 'Development beta', label: 'ChatGPT availability note', body: 'CardForge for ChatGPT is in development beta through ChatGPT Developer Mode. Availability depends on your ChatGPT access while review is in progress.', kind: 'long', maxLength: 320 },

  { slug: 'how-it-works.meta.title', group: 'how-it-works', section: 'Search & sharing', label: 'Page title', body: 'How CardForge works', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.meta.description', group: 'how-it-works', section: 'Search & sharing', label: 'Page description', body: 'Make a card Set in four steps, see where your work is kept, and learn how plans, plugins and help fit in. No account needed to start.', kind: 'long', maxLength: 200 },
  { slug: 'how-it-works.hero.eyebrow', group: 'how-it-works', section: 'Hero', label: 'Eyebrow', body: 'How it works', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.hero.headline', group: 'how-it-works', section: 'Hero', label: 'Headline', body: 'Make a finished card Set in four steps', kind: 'short', maxLength: 180 },
  { slug: 'how-it-works.hero.body', group: 'how-it-works', section: 'Hero', label: 'Introduction', body: 'CardForge is a card production studio. Design once, generate the whole Set, and export it. You can try all of it without an account.', kind: 'long', maxLength: 500 },
  { slug: 'how-it-works.hero.action', group: 'how-it-works', section: 'Hero', label: 'Desk action', body: 'Open your Desk', kind: 'short', maxLength: 80 },
  { slug: 'how-it-works.steps.heading', group: 'how-it-works', section: 'Steps', label: 'Heading', body: 'The four steps', kind: 'short', maxLength: 160 },
  { slug: 'how-it-works.step1.title', group: 'how-it-works', section: 'Steps', label: 'Step 1 title', body: 'Open the Desk', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.step1.body', group: 'how-it-works', section: 'Steps', label: 'Step 1 description', body: 'The Desk is your workspace. Create a Set or open one you already have. You can start without signing in.', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.step2.title', group: 'how-it-works', section: 'Steps', label: 'Step 2 title', body: 'Design a Template', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.step2.body', group: 'how-it-works', section: 'Steps', label: 'Step 2 description', body: 'Choose a Template or build your own front and back layout. A Template is reused for every card in the Set.', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.step3.title', group: 'how-it-works', section: 'Steps', label: 'Step 3 title', body: 'Generate and review', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.step3.body', group: 'how-it-works', section: 'Steps', label: 'Step 3 description', body: 'Add your card content, generate the Set, look through the whole run, and fix the cards that need attention.', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.step4.title', group: 'how-it-works', section: 'Steps', label: 'Step 4 title', body: 'Export', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.step4.body', group: 'how-it-works', section: 'Steps', label: 'Step 4 description', body: 'Export your cards as PDF, PNG or JPEG. Tabletop Simulator sheets are a PNG layout. You can also save the Set as a .cardforge file to back it up or share it.', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.storage.heading', group: 'how-it-works', section: 'Where work is kept', label: 'Heading', body: 'Where your work is kept', kind: 'short', maxLength: 160 },
  { slug: 'how-it-works.storage.body', group: 'how-it-works', section: 'Where work is kept', label: 'Introduction', body: 'CardForge does not keep a backup of your cards for you. Choose where each Set lives.', kind: 'long', maxLength: 400 },
  { slug: 'how-it-works.storage.location1.title', group: 'how-it-works', section: 'Where work is kept', label: 'Location 1 title', body: 'This browser', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.storage.location1.body', group: 'how-it-works', section: 'Where work is kept', label: 'Location 1 description', body: 'The default. Work saves automatically in this browser. Clearing site data or switching browsers removes it, so keep a copy elsewhere.', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.storage.location2.title', group: 'how-it-works', section: 'Where work is kept', label: 'Location 2 title', body: 'A folder on your computer', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.storage.location2.body', group: 'how-it-works', section: 'Where work is kept', label: 'Location 2 description', body: 'Link a folder so each Set is kept as a file you control (supported browsers).', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.storage.location3.title', group: 'how-it-works', section: 'Where work is kept', label: 'Location 3 title', body: 'Google Drive', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.storage.location3.body', group: 'how-it-works', section: 'Where work is kept', label: 'Location 3 description', body: 'Connect one Google account to keep Sets in Drive and open them on other devices.', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.storage.location4.title', group: 'how-it-works', section: 'Where work is kept', label: 'Location 4 title', body: 'A .cardforge file', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.storage.location4.body', group: 'how-it-works', section: 'Where work is kept', label: 'Location 4 description', body: 'Download a Set as a single file to back it up, move it, or send it to someone.', kind: 'long', maxLength: 320 },
  { slug: 'how-it-works.plans.title', group: 'how-it-works', section: 'Next steps', label: 'Plans card title', body: 'Plans', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.plans.body', group: 'how-it-works', section: 'Next steps', label: 'Plans card description', body: 'Compare the free and paid plans before you decide.', kind: 'long', maxLength: 300 },
  { slug: 'how-it-works.plans.action', group: 'how-it-works', section: 'Next steps', label: 'Plans card link', body: 'See plans', kind: 'short', maxLength: 80 },
  { slug: 'how-it-works.assistant.title', group: 'how-it-works', section: 'Next steps', label: 'Assistant card title', body: 'Use it with an assistant', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.assistant.body', group: 'how-it-works', section: 'Next steps', label: 'Assistant card description', body: 'Download the CardForge plugin to create and revise Sets from ChatGPT or Claude.', kind: 'long', maxLength: 300 },
  { slug: 'how-it-works.assistant.action', group: 'how-it-works', section: 'Next steps', label: 'Assistant card link', body: 'Plugin downloads', kind: 'short', maxLength: 80 },
  { slug: 'how-it-works.help.title', group: 'how-it-works', section: 'Next steps', label: 'Help card title', body: 'Help and contributing', kind: 'short', maxLength: 100 },
  { slug: 'how-it-works.help.body', group: 'how-it-works', section: 'Next steps', label: 'Help card description', body: 'Ask a question, follow what is changing, or contribute Templates.', kind: 'long', maxLength: 300 },
  { slug: 'how-it-works.help.contact-action', group: 'how-it-works', section: 'Next steps', label: 'Help card contact link', body: 'Contact', kind: 'short', maxLength: 80 },
  { slug: 'how-it-works.help.updates-action', group: 'how-it-works', section: 'Next steps', label: 'Help card updates link', body: 'Updates', kind: 'short', maxLength: 80 },
  { slug: 'how-it-works.help.contribute-action', group: 'how-it-works', section: 'Next steps', label: 'Help card contribute link', body: 'Contribute', kind: 'short', maxLength: 80 },
  { slug: 'how-it-works.faq.heading', group: 'how-it-works', section: 'Common questions', label: 'Heading', body: 'Common questions', kind: 'short', maxLength: 160 },
  { slug: 'how-it-works.faq1.question', group: 'how-it-works', section: 'Common questions', label: 'Question 1', body: 'Do I need an account?', kind: 'short', maxLength: 180 },
  { slug: 'how-it-works.faq1.answer', group: 'how-it-works', section: 'Common questions', label: 'Answer 1', body: 'No. The Desk, Template design, generation and export work signed out. An account adds your plan and billing, and lets you use CardForge from ChatGPT or Claude.', kind: 'long', maxLength: 500 },
  { slug: 'how-it-works.faq2.question', group: 'how-it-works', section: 'Common questions', label: 'Question 2', body: 'What happens to work I made before signing in?', kind: 'short', maxLength: 180 },
  { slug: 'how-it-works.faq2.answer', group: 'how-it-works', section: 'Common questions', label: 'Answer 2', body: 'It is brought into your account in this browser when you sign in. Work already in the account is never replaced.', kind: 'long', maxLength: 500 },
  { slug: 'how-it-works.faq3.question', group: 'how-it-works', section: 'Common questions', label: 'Question 3', body: 'What if I forget my password?', kind: 'short', maxLength: 180 },
  { slug: 'how-it-works.faq3.answer', group: 'how-it-works', section: 'Common questions', label: 'Answer 3', body: 'If you sign in with a password, choose "Forgot password?" on the sign-in screen and we email you a code to set a new one. If you sign in with Apple or Google, recover access through that provider.', kind: 'long', maxLength: 500 },
  { slug: 'how-it-works.faq4.question', group: 'how-it-works', section: 'Common questions', label: 'Question 4', body: 'Can I cancel a plan?', kind: 'short', maxLength: 180 },
  { slug: 'how-it-works.faq4.answer', group: 'how-it-works', section: 'Common questions', label: 'Answer 4', body: 'Yes. Open Profile on your Desk and choose Manage or change plan to update payment, switch plans or cancel.', kind: 'long', maxLength: 500 },
  { slug: 'how-it-works.faq5.question', group: 'how-it-works', section: 'Common questions', label: 'Question 5', body: 'Does deleting my account delete my cards?', kind: 'short', maxLength: 180 },
  { slug: 'how-it-works.faq5.answer', group: 'how-it-works', section: 'Common questions', label: 'Answer 5', body: 'No. Your browser work and downloaded files stay under your control. Contact us for an account or data deletion request.', kind: 'long', maxLength: 500 },

  { slug: 'auth.sign-in.heading', group: 'auth', section: 'Sign-in page', label: 'Heading', body: 'Return to your account', kind: 'short', maxLength: 140 },
  { slug: 'auth.sign-in.body', group: 'auth', section: 'Sign-in page', label: 'Introduction', body: 'Sign in to view your plan, billing, assistant access, and online usage. Your local Desk remains available without signing in.', kind: 'long', maxLength: 400 },
  { slug: 'auth.sign-in.guest-action', group: 'auth', section: 'Sign-in page', label: 'Continue without signing in link', body: 'Open Desk without signing in', kind: 'short', maxLength: 80 },
  { slug: 'auth.sign-up.eyebrow', group: 'auth', section: 'Sign-up page', label: 'Eyebrow', body: 'Account setup', kind: 'short', maxLength: 100 },
  { slug: 'auth.sign-up.heading', group: 'auth', section: 'Sign-up page', label: 'Headline', body: 'Create in seconds. Add the plan that fits how you make.', kind: 'short', maxLength: 180 },
  { slug: 'auth.sign-up.body', group: 'auth', section: 'Sign-up page', label: 'Introduction', body: 'Your account keeps your plan, billing, agent access from ChatGPT or Claude, and private agent workspace together. The Studio still opens instantly, and your everyday projects remain on this device unless you choose to export or share them.', kind: 'long', maxLength: 500 },
  { slug: 'auth.sign-up.guest-action', group: 'auth', section: 'Sign-up page', label: 'Continue without an account link', body: 'Open Desk without an account', kind: 'short', maxLength: 80 },
  { slug: 'auth.sign-up.selected-plan-note', group: 'auth', section: 'Sign-up page', label: 'Selected plan note', body: 'Create the account first. You will return directly to Plan & billing to confirm the choice before Stripe Checkout opens.', kind: 'long', maxLength: 320 },
  { slug: 'auth.sign-up.plans.eyebrow', group: 'auth', section: 'Sign-up plans', label: 'Eyebrow', body: 'Plans', kind: 'short', maxLength: 100 },
  { slug: 'auth.sign-up.plans.heading', group: 'auth', section: 'Sign-up plans', label: 'Heading', body: 'See exactly what each plan gives you', kind: 'short', maxLength: 180 },
  { slug: 'auth.sign-up.plans.body', group: 'auth', section: 'Sign-up plans', label: 'Introduction', body: 'Compare clean finished exports and portable CardForge project files with monthly agent actions and private working space.', kind: 'long', maxLength: 400 },

  { slug: 'account.storage.working-drafts.retention', group: 'account', section: 'Storage & Library', label: 'Working-draft retention explanation', body: 'These are temporary private collaboration documents. Opening or updating one restarts its {retention} active window; visiting this page does not. Expired drafts remain recoverable for 24 hours.', kind: 'long', maxLength: 420 },

  { slug: 'about.hero.eyebrow', group: 'about', section: 'Hero', label: 'Eyebrow', body: 'About CardForge', kind: 'short', maxLength: 100 },
  { slug: 'about.meta.title', group: 'about', section: 'Search & sharing', label: 'Page title', body: 'About CardForge', kind: 'short', maxLength: 100 },
  { slug: 'about.meta.description', group: 'about', section: 'Search & sharing', label: 'Page description', body: 'See how CardForge helps creators build customized card Sets and how contributors support its shared Library.', kind: 'long', maxLength: 200 },
  { slug: 'about.hero.headline', group: 'about', section: 'Hero', label: 'Headline', body: 'Give everyday creators room to make it their own.', kind: 'short', maxLength: 180 },
  { slug: 'about.hero.body', group: 'about', section: 'Hero', label: 'Introduction', body: 'CardForge turns a reusable design and structured content into a consistent Set without taking the creative decisions away from you. Your work stays together on one Desk that saves where you choose, instead of being scattered across separate apps.', kind: 'long', maxLength: 600 },
  { slug: 'about.hero.secondary-action', group: 'about', section: 'Hero', label: 'Founder action', body: 'Meet the founder', kind: 'short', maxLength: 80 },
  { slug: 'about.principles.headline', group: 'about', section: 'Principles', label: 'Headline', body: 'Customization without repetitive work', kind: 'short', maxLength: 180 },
  { slug: 'about.principles.body', group: 'about', section: 'Principles', label: 'Introduction', body: 'The goal is a practical middle ground: enough structure to keep a large set coherent, and enough control for the finished work to belong unmistakably to its creator.', kind: 'long', maxLength: 500 },
  { slug: 'about.principle1.title', group: 'about', section: 'Principle cards', label: 'Principle 1 title', body: 'Design the system once', kind: 'short', maxLength: 100 },
  { slug: 'about.principle1.body', group: 'about', section: 'Principle cards', label: 'Principle 1 description', body: 'Build a reusable layout, then carry the visual rules across every item in the set.', kind: 'long', maxLength: 300 },
  { slug: 'about.principle2.title', group: 'about', section: 'Principle cards', label: 'Principle 2 title', body: 'Your work stays with you', kind: 'short', maxLength: 100 },
  { slug: 'about.principle2.body', group: 'about', section: 'Principle cards', label: 'Principle 2 description', body: 'Your projects and artwork stay in your browser or downloaded files unless you choose to share them.', kind: 'long', maxLength: 300 },
  { slug: 'about.principle3.title', group: 'about', section: 'Principle cards', label: 'Principle 3 title', body: 'Tune every detail', kind: 'short', maxLength: 100 },
  { slug: 'about.principle3.body', group: 'about', section: 'Principle cards', label: 'Principle 3 description', body: 'Mix shared structure with card-specific text, art, colors, and positioning so the result still feels personal.', kind: 'long', maxLength: 300 },
  { slug: 'about.principle4.title', group: 'about', section: 'Principle cards', label: 'Principle 4 title', body: 'Review the whole run', kind: 'short', maxLength: 100 },
  { slug: 'about.principle4.body', group: 'about', section: 'Principle cards', label: 'Principle 4 description', body: 'Look over the whole Set together, catch anything inconsistent, then export it as PDF, PNG or JPEG when it is ready.', kind: 'long', maxLength: 300 },
  { slug: 'about.direction.headline', group: 'about', section: 'Direction', label: 'Headline', body: 'Cards are the starting point', kind: 'short', maxLength: 180 },
  { slug: 'about.direction.body', group: 'about', section: 'Direction', label: 'Introduction', body: 'Card sets are the product today. The wider ambition is a creation system that can serve many kinds of repeatable, printable design work while keeping the same data-driven workflow.', kind: 'long', maxLength: 500 },
  { slug: 'about.direction.current.label', group: 'about', section: 'Direction cards', label: 'Current label', body: 'Available now', kind: 'short', maxLength: 80 },
  { slug: 'about.direction.current.title', group: 'about', section: 'Direction cards', label: 'Current title', body: 'Complete custom card sets', kind: 'short', maxLength: 120 },
  { slug: 'about.direction.current.body', group: 'about', section: 'Direction cards', label: 'Current description', body: 'Reusable card layouts, structured data, whole-set review, browser-based project control, and downloadable production files.', kind: 'long', maxLength: 400 },
  { slug: 'about.direction.future.label', group: 'about', section: 'Direction cards', label: 'Future label', body: 'Long-term direction', kind: 'short', maxLength: 80 },
  { slug: 'about.direction.future.title', group: 'about', section: 'Direction cards', label: 'Future title', body: 'More kinds of printable creation', kind: 'short', maxLength: 120 },
  { slug: 'about.direction.future.body', group: 'about', section: 'Direction cards', label: 'Future description', body: 'Our future printable formats may include game aids, reference sheets, labels, badges, tokens, and other reusable layouts. These formats are a direction, not currently available features.', kind: 'long', maxLength: 500 },
  { slug: 'about.contributors.headline', group: 'about', section: 'Contributors', label: 'Headline', body: 'Growing with creators and contributors', kind: 'short', maxLength: 180 },
  { slug: 'about.contributors.body', group: 'about', section: 'Contributors', label: 'Introduction', body: 'Public roadmap voting helps creators influence priorities. Qualified contributors can submit shared assets and prepare reviewable marketing drafts.', kind: 'long', maxLength: 500 },
  { slug: 'about.contributors.ownership', group: 'about', section: 'Contributors', label: 'Ownership note', body: 'CardForge approves every public change. Contributions follow the current Contributor Terms and do not create guaranteed payment, ownership of CardForge, or revenue-sharing rights.', kind: 'long', maxLength: 500 },
  { slug: 'about.contributors.contributor-action', group: 'about', section: 'Contributor actions', label: 'Contributor program action', body: 'Contributor program', kind: 'short', maxLength: 80 },
  { slug: 'about.contributors.roadmap-action', group: 'about', section: 'Contributor actions', label: 'Roadmap action', body: 'Public roadmap', kind: 'short', maxLength: 80 },
  { slug: 'about.contributors.founder-action', group: 'about', section: 'Contributor actions', label: 'Founder action', body: 'About Cameron', kind: 'short', maxLength: 80 },
  { slug: 'about.beta.headline', group: 'about', section: 'Public beta', label: 'Headline', body: 'An honest public beta', kind: 'short', maxLength: 160 },
  { slug: 'about.beta.body', group: 'about', section: 'Public beta', label: 'Introduction', body: 'CardForge is independently built and actively improving. The public roadmap separates what works now from what is still planned.', kind: 'long', maxLength: 400 },
  { slug: 'about.beta.showcase-action', group: 'about', section: 'Public beta', label: 'Showcase action', body: 'See CardForge in action', kind: 'short', maxLength: 80 },
  { slug: 'about.beta.roadmap-action', group: 'about', section: 'Public beta', label: 'Roadmap action', body: 'View roadmap', kind: 'short', maxLength: 80 },

  { slug: 'founder.meta.title', group: 'founder', section: 'Search & sharing', label: 'Page title', body: 'Cameron Locke — Founder of CardForge Studio', kind: 'short', maxLength: 120 },
  { slug: 'founder.meta.description', group: 'founder', section: 'Search & sharing', label: 'Page description', body: 'Meet Cameron Locke, the Oregon sole proprietor building CardForge Studio, and support his independent work.', kind: 'long', maxLength: 200 },
  { slug: 'founder.hero.road-action', group: 'founder', section: 'Page actions', label: 'Roadmap action', body: "See what I'm building", kind: 'short', maxLength: 80 },
  { slug: 'founder.hero.contact-action', group: 'founder', section: 'Page actions', label: 'Contact action', body: 'Contact me', kind: 'short', maxLength: 80 },
  { slug: 'founder.hero.support-action', group: 'founder', section: 'Page actions', label: 'Support action', body: 'Support the work', kind: 'short', maxLength: 80 },
  { slug: 'founder.current.priorities-heading', group: 'founder', section: 'Current work', label: 'Priorities heading', body: "What I'm focused on now", kind: 'short', maxLength: 120 },
  { slug: 'founder.support.eyebrow', group: 'founder', section: 'Support', label: 'Eyebrow', body: 'Support the journey', kind: 'short', maxLength: 100 },
  { slug: 'founder.creator-pass.heading', group: 'founder', section: 'Creator Pass', label: 'Heading', body: 'Want CardForge too?', kind: 'short', maxLength: 120 },
  { slug: 'founder.creator-pass.body', group: 'founder', section: 'Creator Pass', label: 'Description', body: 'Creator Pass is the best way to support CardForge as a business. It is a product subscription that includes CardForge access and gives the business dependable support to keep growing.', kind: 'long', maxLength: 500 },
  { slug: 'founder.creator-pass.action', group: 'founder', section: 'Creator Pass', label: 'Action', body: 'See Creator Pass', kind: 'short', maxLength: 80 },
  { slug: 'founder.support-uses.heading', group: 'founder', section: 'Support uses', label: 'Heading', body: 'What personal support can help with', kind: 'short', maxLength: 160 },
  { slug: 'founder.support-uses.body', group: 'founder', section: 'Support uses', label: 'Introduction', body: 'In plain terms: food, housing, transportation, development time, and the business expenses behind the work.', kind: 'long', maxLength: 400 },
  { slug: 'founder.support-use1.title', group: 'founder', section: 'Support use cards', label: 'Use 1 title', body: 'Food and daily life', kind: 'short', maxLength: 100 },
  { slug: 'founder.support-use1.body', group: 'founder', section: 'Support use cards', label: 'Use 1 description', body: 'The ordinary things that make it possible to sit down and keep building.', kind: 'long', maxLength: 300 },
  { slug: 'founder.support-use2.title', group: 'founder', section: 'Support use cards', label: 'Use 2 title', body: 'Housing and stability', kind: 'short', maxLength: 100 },
  { slug: 'founder.support-use2.body', group: 'founder', section: 'Support use cards', label: 'Use 2 description', body: 'A steady place to live, work, rest, and keep moving forward.', kind: 'long', maxLength: 300 },
  { slug: 'founder.support-use3.title', group: 'founder', section: 'Support use cards', label: 'Use 3 title', body: 'Transportation', kind: 'short', maxLength: 100 },
  { slug: 'founder.support-use3.body', group: 'founder', section: 'Support use cards', label: 'Use 3 description', body: 'Getting where I need to go while I build a more stable independent life.', kind: 'long', maxLength: 300 },
  { slug: 'founder.support-use4.title', group: 'founder', section: 'Support use cards', label: 'Use 4 title', body: 'Business expenses', kind: 'short', maxLength: 100 },
  { slug: 'founder.support-use4.body', group: 'founder', section: 'Support use cards', label: 'Use 4 description', body: 'Hosting, software, testing, design resources, and the services that keep CardForge running.', kind: 'long', maxLength: 300 },

  { slug: 'contributor.meta.title', group: 'contributor', section: 'Search & sharing', label: 'Page title', body: 'CardForge Contributor Program', kind: 'short', maxLength: 100 },
  { slug: 'contributor.meta.description', group: 'contributor', section: 'Search & sharing', label: 'Page description', body: 'Learn how approved CardForge contributors submit shared assets and prepare reviewable campaign drafts.', kind: 'long', maxLength: 200 },
  { slug: 'contributor.hero.eyebrow', group: 'contributor', section: 'Hero', label: 'Eyebrow', body: 'Contributor Program', kind: 'short', maxLength: 100 },
  { slug: 'contributor.hero.headline', group: 'contributor', section: 'Hero', label: 'Headline', body: 'Help improve CardForge with reviewable contributions.', kind: 'short', maxLength: 180 },
  { slug: 'contributor.hero.body', group: 'contributor', section: 'Hero', label: 'Introduction', body: 'Approved contributors add shared assets and prepare marketing drafts from secure, reviewable workflows. Every contribution keeps its source and review history, and CardForge approves what goes public.', kind: 'long', maxLength: 600 },
  { slug: 'contributor.lane.assets.title', group: 'contributor', section: 'Contribution lanes', label: 'Assets title', body: 'Shared library assets', kind: 'short', maxLength: 100 },
  { slug: 'contributor.lane.assets.body', group: 'contributor', section: 'Contribution lanes', label: 'Assets description', body: 'Submit templates, overlays, icons, textures, fonts, and reusable design presets for CardForge to review.', kind: 'long', maxLength: 350 },
  { slug: 'contributor.lane.campaigns.title', group: 'contributor', section: 'Contribution lanes', label: 'Campaigns title', body: 'Campaign packages', kind: 'short', maxLength: 100 },
  { slug: 'contributor.lane.campaigns.body', group: 'contributor', section: 'Contribution lanes', label: 'Campaigns description', body: 'Combine post copy, media, rights details, and release context into reusable marketing drafts.', kind: 'long', maxLength: 350 },
  { slug: 'contributor.rules.heading', group: 'contributor', section: 'Contribution rules', label: 'Heading', body: 'Contribution rules', kind: 'short', maxLength: 120 },

  { slug: 'roadmap.meta.title', group: 'roadmap', section: 'Search & sharing', label: 'Page title', body: 'CardForge Roadmap', kind: 'short', maxLength: 100 },
  { slug: 'roadmap.meta.description', group: 'roadmap', section: 'Search & sharing', label: 'Page description', body: 'Vote on CardForge feature priorities and follow planned service upgrades for the shared card-creation workspace.', kind: 'long', maxLength: 200 },
  { slug: 'roadmap.hero.eyebrow', group: 'roadmap', section: 'Hero', label: 'Eyebrow', body: 'Product roadmap', kind: 'short', maxLength: 100 },
  { slug: 'roadmap.hero.headline', group: 'roadmap', section: 'Hero', label: 'Headline', body: 'Vote for the CardForge tools you want next.', kind: 'short', maxLength: 180 },
  { slug: 'roadmap.hero.body', group: 'roadmap', section: 'Hero', label: 'Introduction', body: 'Add compact ideas, vote on what matters, and follow the next milestones without digging through your account page. Suggestions and votes are public, so keep private project details out of them.', kind: 'long', maxLength: 500 },

  { slug: 'sharing.message', group: 'sharing', section: 'Social sharing', label: 'Default share message', body: 'Check out CardForge, a creative workspace for designing, building, reviewing and exporting complete card Sets from one focused Desk.', kind: 'long', maxLength: 500 },
] as const satisfies readonly SiteContentDefinition[];

export type SiteContentBlockSlug = typeof SITE_CONTENT_DEFINITIONS[number]['slug'];

export interface SiteContentBlock {
  slug: SiteContentBlockSlug;
  group: SiteContentGroup;
  section: string;
  label: string;
  body: string;
  kind: SiteContentKind;
  maxLength: number;
  updatedAt: string | null;
}

export const DEFAULT_SITE_CONTENT_BLOCKS: SiteContentBlock[] = SITE_CONTENT_DEFINITIONS.map((definition) => ({
  ...definition,
  updatedAt: null,
}));

const siteContentSlugs = new Set<SiteContentBlockSlug>(
  DEFAULT_SITE_CONTENT_BLOCKS.map((block) => block.slug),
);

const REQUIRED_SITE_CONTENT_TOKENS: Partial<Record<SiteContentBlockSlug, readonly string[]>> = {
  'landing.showcase.finished.summary': ['{count}'],
  'landing.showcase.footer.rendering': ['{brand}'],
  'landing.showcase.footer.screenshot': ['{brand}'],
  'account.storage.working-drafts.retention': ['{retention}'],
};

export type SiteContentBlockInputResult =
  | { ok: true; value: { slug: SiteContentBlockSlug; body: string } }
  | { ok: false; message: string };

export const normalizeSiteContentBlockInput = (value: {
  slug?: unknown;
  body?: unknown;
}): SiteContentBlockInputResult => {
  const slug = typeof value.slug === 'string' ? value.slug : '';
  if (!siteContentSlugs.has(slug as SiteContentBlockSlug)) {
    return { ok: false, message: 'Unknown site copy block.' };
  }

  const definition = getDefaultSiteContentBlock(slug as SiteContentBlockSlug);
  const body = typeof value.body === 'string' ? value.body.trim() : '';
  if (!body) return { ok: false, message: 'Site copy is required.' };
  if (body.length > definition.maxLength) {
    return { ok: false, message: `Site copy must be ${definition.maxLength} characters or fewer.` };
  }
  const requiredTokens = REQUIRED_SITE_CONTENT_TOKENS[slug as SiteContentBlockSlug] ?? [];
  const missingToken = requiredTokens.find((token) => !body.includes(token));
  if (missingToken) {
    return { ok: false, message: `This site copy must include the ${missingToken} dynamic token.` };
  }

  return { ok: true, value: { slug: slug as SiteContentBlockSlug, body } };
};

export const getDefaultSiteContentBlock = (slug: SiteContentBlockSlug): SiteContentBlock =>
  DEFAULT_SITE_CONTENT_BLOCKS.find((block) => block.slug === slug) ?? DEFAULT_SITE_CONTENT_BLOCKS[0];

export type SiteContentMap = Record<SiteContentBlockSlug, string>;

export const createSiteContentMap = (
  blocks: SiteContentBlock[],
): SiteContentMap => Object.fromEntries(
  DEFAULT_SITE_CONTENT_BLOCKS.map((defaultBlock) => {
    const block = blocks.find((candidate) => candidate.slug === defaultBlock.slug);
    return [defaultBlock.slug, block?.body || defaultBlock.body];
  }),
) as SiteContentMap;

/**
 * Project saved copy onto the full registry. A slug added to the registry after a
 * revision was saved renders (and is editable from) its compiled default until a
 * later revision saves a body for it.
 */
export const completeSiteContentBlocks = (
  saved: readonly Pick<SiteContentBlock, 'slug' | 'body'>[],
): SiteContentBlock[] => {
  const bodies = new Map(saved.map((block) => [block.slug, block.body]));
  return DEFAULT_SITE_CONTENT_BLOCKS.map((block) => {
    const body = bodies.get(block.slug);
    return body === undefined ? block : { ...block, body };
  });
};

/** Registry copy a saved revision does not set yet, so editors can discover and add it. */
export const listUnsetSiteContentBlocks = (
  saved: readonly Pick<SiteContentBlock, 'slug'>[],
): Omit<SiteContentBlock, 'updatedAt'>[] => {
  const present = new Set<string>(saved.map((block) => block.slug));
  return SITE_CONTENT_DEFINITIONS.filter((definition) => !present.has(definition.slug));
};
