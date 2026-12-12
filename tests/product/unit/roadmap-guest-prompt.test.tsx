import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';

import { RoadmapPanel } from '@/features/roadmap/components/RoadmapPanel';

const render = (props: { isSignedIn: boolean; signInHref?: string | null }) => renderToStaticMarkup(createElement(RoadmapPanel, {
  isContributor: false, isOwner: false, canEditRoadmap: false, ...props,
}));

it('explains sign-in inline for a signed-out visitor instead of a silently disabled request box', () => {
  const html = render({ isSignedIn: false, signInHref: '/sign-in?redirect_url=%2Froadmap' });
  expect(html).toContain('Sign in to suggest or vote.');
  expect(html).toContain('href="/sign-in?redirect_url=%2Froadmap"');
  expect(html).toMatch(/<textarea[^>]*disabled/);
});

it('shows no sign-in prompt to a signed-in visitor or before identity settles', () => {
  expect(render({ isSignedIn: true, signInHref: '/sign-in' })).not.toContain('Sign in to suggest or vote.');
  expect(render({ isSignedIn: false, signInHref: null })).not.toContain('Sign in to suggest or vote.');
});

it('renders a loading state before the roadmap arrives instead of zero counts and unavailable metrics', () => {
  const html = render({ isSignedIn: false });
  expect(html).toContain('Loading funding checkpoints');
  expect(html).toContain('Loading checkpoints');
  expect(html).not.toContain('Unavailable');
  expect(html).not.toContain('0 checkpoints');
  expect(html).not.toContain('Help choose what CardForge improves next');
});
