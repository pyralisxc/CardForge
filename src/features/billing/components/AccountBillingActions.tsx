"use client";

import { CreditCard, ReceiptText } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { useSafeCurrentReturnPath } from '@/infrastructure/auth/useSafeCurrentReturnPath';
import { useBillingPortalActions } from '@/features/billing/hooks/useBillingPortalActions';
import { useCheckoutActions } from '@/features/billing/hooks/useCheckoutActions';

export function AccountBillingActions({
  authConfigured,
  canManageBilling,
  effectiveSignedIn,
  checkoutLabel,
  portalLabel = 'Change plan or cancel',
  showDesignerCheckout = false,
  showCheckout,
}: {
  authConfigured: boolean;
  canManageBilling: boolean;
  effectiveSignedIn: boolean;
  checkoutLabel: string;
  portalLabel?: string;
  showDesignerCheckout?: boolean;
  showCheckout: boolean;
}) {
  const { toast } = useToast();
  const returnTo = useSafeCurrentReturnPath('/account?section=profile&utility=billing');
  const { checkoutOffering, handleStartCheckout, isCheckoutStarting } = useCheckoutActions({
    authConfigured,
    isSignedIn: effectiveSignedIn,
    returnTo,
    toast,
  });
  const { extraBillingOptions, handleOpenBillingPortal, isBillingPortalOpening } = useBillingPortalActions({
    isSignedIn: effectiveSignedIn,
    returnTo,
    toast,
    loadExtraOptions: canManageBilling,
  });

  return (
    <>
      {canManageBilling ? (
        <Button
          size="lg"
          variant="outline"
          className="min-w-[11rem] border-[var(--cf-accent)]/70 bg-[var(--cf-surface-inset)] font-semibold text-[var(--cf-accent-text)] hover:bg-[var(--cf-surface-hover)] hover:text-[var(--cf-text-strong)]"
          onClick={() => void handleOpenBillingPortal()}
          disabled={isBillingPortalOpening}
        >
          <ReceiptText className="mr-2 h-5 w-5" />
          {isBillingPortalOpening ? 'Opening billing...' : portalLabel}
        </Button>
      ) : null}
      {canManageBilling ? extraBillingOptions.map((option) => (
        <Button
          key={option.customerId}
          size="lg"
          variant="outline"
          className="border-[var(--cf-accent)]/70 bg-transparent text-[var(--cf-accent-text)] hover:bg-[var(--cf-surface-hover)] hover:text-[var(--cf-text-strong)]"
          onClick={() => void handleOpenBillingPortal(option.customerId)}
          disabled={isBillingPortalOpening}
        >
          <ReceiptText className="mr-2 h-5 w-5" />
          Manage another subscription: {option.label}
        </Button>
      )) : null}
      {showCheckout ? (
        <Button
          size="lg"
          variant="outline"
          className="border-[var(--cf-accent)]/70 bg-transparent text-[var(--cf-accent-text)] hover:bg-[var(--cf-surface-hover)] hover:text-[var(--cf-text-strong)]"
          onClick={() => handleStartCheckout('creator_pass')}
          disabled={isCheckoutStarting}
        >
          <CreditCard className="mr-2 h-5 w-5" />
          {checkoutOffering === 'creator_pass' ? 'Checking access...' : checkoutLabel}
        </Button>
      ) : null}
      {showDesignerCheckout ? (
        <Button
          size="lg"
          variant="outline"
          className="border-[var(--cf-accent)] bg-transparent text-[var(--cf-accent-text)] hover:border-[var(--cf-accent)] hover:bg-[var(--cf-surface-hover)] hover:text-[var(--cf-text-strong)]"
          onClick={() => handleStartCheckout('designer_pass')}
          disabled={isCheckoutStarting}
        >
          <CreditCard className="mr-2 h-5 w-5" />
          {checkoutOffering === 'designer_pass' ? 'Checking access...' : 'Choose Designer'}
        </Button>
      ) : null}
    </>
  );
}
