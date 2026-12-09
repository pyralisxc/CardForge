'use client';

import { RouteMessage, routeMessageButtonClass } from '@/app/_components/RouteMessage';

export default function RouteError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <RouteMessage
      title="Something went wrong"
      action={<button type="button" onClick={reset} className={routeMessageButtonClass}>Try again</button>}
    >
      This page hit a problem. Your local work is saved on this device and has not been changed. Try again, or head back to the Desk.
    </RouteMessage>
  );
}
