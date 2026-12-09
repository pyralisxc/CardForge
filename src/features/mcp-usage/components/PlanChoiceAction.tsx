"use client";

import { useUser } from '@clerk/nextjs';
import Link from 'next/link';

import { useToast } from '@/components/ui/use-toast';
import { useCheckoutActions } from '@/features/billing/client';
import { isClerkPublicConfigPresent } from '@/infrastructure/auth/clerk';

const BILLING_RETURN_PATH = '/account?section=profile&utility=billing';

interface PlanChoiceActionProps {
  className: string;
  fallbackHref: string;
  label: string;
  offering: 'creator_pass' | 'designer_pass';
}

/**
 * One-click plan choice. A signed-in account goes straight to secure checkout and
 * returns to Plan & billing; a signed-out visitor keeps the existing sign-up path,
 * which resumes checkout after sign-in.
 */
export function PlanChoiceAction(props: PlanChoiceActionProps) {
  if (!isClerkPublicConfigPresent()) return <Link href={props.fallbackHref} prefetch={false} className={props.className}>{props.label}</Link>;
  return <SignedInAwarePlanChoice {...props} />;
}

function SignedInAwarePlanChoice({ className, fallbackHref, label, offering }: PlanChoiceActionProps) {
  const { isLoaded, isSignedIn } = useUser();
  const { toast } = useToast();
  const { handleStartCheckout, isCheckoutStarting } = useCheckoutActions({
    authConfigured: true,
    isSignedIn: Boolean(isSignedIn),
    returnTo: BILLING_RETURN_PATH,
    toast,
  });

  if (!isLoaded || !isSignedIn) {
    return <Link href={fallbackHref} prefetch={false} className={className}>{label}</Link>;
  }
  return (
    <button type="button" className={className} disabled={isCheckoutStarting} onClick={() => void handleStartCheckout(offering)}>
      {isCheckoutStarting ? 'Opening secure checkout...' : label}
    </button>
  );
}
