/** Clerk theme that follows CardForge's own tokens, so Clerk screens match the site. */
export const cardforgeClerkAppearance = {
  variables: {
    colorPrimary: 'var(--cf-accent-strong)',
    colorPrimaryForeground: 'var(--cf-accent-contrast)',
    colorBackground: 'var(--cf-surface)',
    colorBorder: 'var(--cf-border)',
    colorForeground: 'var(--cf-text)',
    colorInput: 'var(--cf-surface-inset)',
    colorInputForeground: 'var(--cf-text-strong)',
    colorMuted: 'var(--cf-surface-inset)',
    colorMutedForeground: 'var(--cf-text-muted)',
    colorNeutral: 'var(--cf-text)',
    colorSuccess: 'var(--cf-success)',
    borderRadius: '0px',
    fontFamily: 'var(--font-cardforge-lato), sans-serif',
  },
};

/** Sign-in and sign-up pages carry their own heading, so Clerk's card header is hidden to keep one h1. */
export const cardforgeClerkAuthPageAppearance = {
  ...cardforgeClerkAppearance,
  elements: { header: 'hidden' },
};
