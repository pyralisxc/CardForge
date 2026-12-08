"use client";

import { useEffect, useState } from 'react';

import type { useToast } from '@/components/ui/use-toast';
import { extractErrorMessage, withNextStep } from '@/shared/userFacingErrors';
import { readApiError } from '@/infrastructure/http/clientResponses';

type ToastFn = ReturnType<typeof useToast>['toast'];

interface UseBillingPortalActionsInput {
  isSignedIn: boolean;
  returnTo: string;
  toast: ToastFn;
  /** Look for additional billing relationships to offer next to the primary action. */
  loadExtraOptions?: boolean;
}

export function useBillingPortalActions({
  isSignedIn,
  returnTo,
  toast,
  loadExtraOptions = false,
}: UseBillingPortalActionsInput) {
  const [isBillingPortalOpening, setIsBillingPortalOpening] = useState(false);
  const [extraBillingOptions, setExtraBillingOptions] = useState<{ customerId: string; label: string; status: string }[]>([]);

  useEffect(() => {
    if (!isSignedIn || !loadExtraOptions) return;
    let active = true;
    void fetch('/api/billing/portal')
      .then(async (response) => (response.ok ? await response.json() as { options?: { customerId: string; label: string; status: string }[] } : null))
      .then((payload) => { if (active && payload?.options) setExtraBillingOptions(payload.options); })
      .catch(() => { /* The primary Manage action does not depend on this list. */ });
    return () => { active = false; };
  }, [isSignedIn, loadExtraOptions]);

  const handleOpenBillingPortal = async (customerId?: string) => {
    if (!isSignedIn) {
      toast({
        title: 'Sign in required',
        description: withNextStep(
          'Billing management is tied to your Stripe customer record.',
          'Sign in with the account that started Creator Pass, then try again.'
        ),
      });
      return;
    }

    setIsBillingPortalOpening(true);
    try {
      const response = await fetch('/api/billing/portal', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ returnTo, ...(customerId ? { customerId } : {}) }),
      });
      if (!response.ok) throw await readApiError(response, 'Unable to open billing management.');
      const payload = await response.json() as { url?: string };
      if (!payload.url) throw new Error('Billing management did not return a destination.');

      window.location.assign(payload.url);
    } catch (error) {
      toast({
        title: 'Billing unavailable',
        description: withNextStep(
          extractErrorMessage(error),
          'Retry once. If it still fails, contact CardForge support from the signed-in account.'
        ),
        variant: 'destructive',
      });
    } finally {
      setIsBillingPortalOpening(false);
    }
  };

  return {
    extraBillingOptions,
    handleOpenBillingPortal,
    isBillingPortalOpening,
  };
}
