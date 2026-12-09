'use client';

// Replaces the root layout, so it carries its own document and inline styles.
const link = { color: '#1a1a1a', border: '1px solid #888', padding: '12px 20px', fontWeight: 700, textDecoration: 'none', background: 'transparent', font: 'inherit', cursor: 'pointer' } as const;

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, minHeight: '100vh', display: 'grid', placeItems: 'center', fontFamily: 'system-ui, sans-serif', padding: 24, textAlign: 'center' }}>
        <main style={{ maxWidth: 420 }}>
          <h1 style={{ fontFamily: 'Georgia, serif', fontSize: 28 }}>CardForge hit a problem</h1>
          <p style={{ lineHeight: 1.6 }}>Your local work is saved on this device and has not been changed. Reload, or go back to your Desk.</p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button type="button" onClick={reset} style={link}>Try again</button>
            {/* A plain anchor: the app router may be what failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a href="/account" style={link}>Back to your Desk</a>
          </div>
        </main>
      </body>
    </html>
  );
}
