"use client";

import { useToast } from '@/components/ui/use-toast';

/** Plan-card action for a signed-in account that already has paid access: explains instead of doing nothing. */
export function PlanAccessActiveButton({ planName }: { planName: string }) {
  const { toast } = useToast();
  return (
    <button
      type="button"
      onClick={() => toast({
        title: `${planName} is not needed on this account`,
        description: 'This account already has paid access through the owner, a contributor grant, or a complimentary plan, so there is nothing to purchase. Sign in with a free account to start a subscription.',
      })}
      className="inline-flex min-h-11 w-full items-center justify-center border border-[var(--cf-border)] px-4 text-center text-sm font-semibold text-[var(--cf-text-subtle)] hover:bg-[var(--cf-surface-hover)]"
    >
      Already has paid access
    </button>
  );
}
