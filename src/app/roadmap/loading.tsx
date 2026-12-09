export default function Loading() {
  return (
    <main aria-busy="true" className="grid min-h-screen place-items-center bg-[var(--cf-canvas)] text-[var(--cf-text-muted)]">
      <p role="status" className="text-sm">Loading…</p>
    </main>
  );
}
