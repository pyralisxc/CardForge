import { EnvironmentArrivalSkeleton, WORKSPACE_ARRIVAL_COPY } from '@/features/app-shell/server';

export default function Loading() {
  return (
    <main aria-busy="true" role="status" aria-label="Preparing CardForge Desk" className="relative min-h-screen bg-[var(--cf-canvas)] text-[var(--cf-text)]">
      <EnvironmentArrivalSkeleton {...WORKSPACE_ARRIVAL_COPY} />
    </main>
  );
}
