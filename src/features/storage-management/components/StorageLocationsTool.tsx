"use client";

import type { ComponentProps, MutableRefObject, ReactNode } from 'react';

import { EnvironmentBoundaryNotice, EnvironmentToolLayer } from '@/features/app-shell/client/environment';
import type { CreatorToolPresentation } from '@/features/app-shell/client/environment';

import { StorageLocationProvider } from './StorageLocationContents';

type Projection = ComponentProps<typeof StorageLocationProvider>['projection'];

/**
 * The one "Locations" tool (where each Set is saved). Linking accounts lives in Profile > Connected accounts. Desk and Library each own
 * when it opens and closes; this owns what it looks like, what it is called,
 * and how its location context and fallback behave, so the two zones cannot
 * drift apart.
 */
export function StorageLocationsTool({
  id,
  eyebrow,
  closeLabel,
  onClose,
  closeControlRef,
  manageHistory,
  presentation,
  notice,
  persistenceScope,
  projection,
  isSignedIn,
  canUseProjectFiles,
  onDeviceRemoved,
  storageConnections,
}: {
  id: string;
  eyebrow: string;
  closeLabel: string;
  onClose: () => void;
  closeControlRef?: MutableRefObject<(() => void) | null>;
  manageHistory?: boolean;
  presentation?: CreatorToolPresentation;
  notice?: ReactNode;
  persistenceScope: string;
  projection: Projection;
  isSignedIn: boolean;
  canUseProjectFiles: boolean;
  onDeviceRemoved?: (setId: string) => void;
  storageConnections?: ReactNode;
}) {
  return (
    <EnvironmentToolLayer
      railOwned
      id={id}
      eyebrow={eyebrow}
      title="Locations"
      summary="See where your Sets are saved and manage their locations. Changes affect only the named location."
      closeLabel={closeLabel}
      onClose={onClose}
      closeControlRef={closeControlRef}
      manageHistory={manageHistory}
      presentation={presentation}
    >
      {notice}
      <StorageLocationProvider key={persistenceScope} projection={projection} isSignedIn={isSignedIn} canUseProjectFiles={canUseProjectFiles} onDeviceRemoved={onDeviceRemoved}>
        {storageConnections ?? <EnvironmentBoundaryNotice title="Location tools are unavailable" message="CardForge could not compose the location controls. Existing work remains unchanged." />}
      </StorageLocationProvider>
    </EnvironmentToolLayer>
  );
}
