import { EnvironmentArrivalSkeleton } from '@/features/app-shell/server';

export default function Loading() {
  return (
    <main aria-busy="true" role="status" aria-label="Opening CardForge" className="relative min-h-screen bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      <EnvironmentArrivalSkeleton label="Opening CardForge" />
    </main>
  );
}
