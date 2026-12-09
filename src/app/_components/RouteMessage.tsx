import Link from 'next/link';
import type { ReactNode } from 'react';

const button = 'inline-flex min-h-11 items-center border border-[var(--cf-border-strong)] px-5 font-bold text-[var(--cf-accent-text)] hover:border-[var(--cf-accent)]';

/** Shared shell for not-found and error pages: brand, message, a way back to the Desk. */
export function RouteMessage({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <main className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] px-5 py-12 text-[var(--cf-text)]">
      <div className="grid max-w-md justify-items-center gap-6 text-center">
        <Link href="/" className="font-[var(--font-cardforge-spectral)] text-2xl font-semibold text-[var(--cf-text)]">CardForge</Link>
        <div>
          <h1 className="font-[var(--font-cardforge-spectral)] text-3xl font-semibold text-[var(--cf-text-strong)]">{title}</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--cf-text-muted)]">{children}</p>
        </div>
        <div className="flex flex-wrap justify-center gap-3">
          {action}
          <Link href="/account" prefetch={false} className={button}>Back to your Desk</Link>
        </div>
      </div>
    </main>
  );
}

export const routeMessageButtonClass = button;
