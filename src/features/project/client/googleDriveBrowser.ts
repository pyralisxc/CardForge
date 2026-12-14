"use client";

import { createElement } from 'react';
import { createRoot } from 'react-dom/client';

import { GoogleDriveBrowserDialog } from '../components/GoogleDriveBrowserDialog';
import type { GoogleDrivePickerItem, GoogleDrivePickerRequest } from './googleDrivePicker';

/** Opens CardForge's own Drive browser and resolves with the chosen items, or null on cancel. */
export const browseGoogleDriveWithCardForge = (request: GoogleDrivePickerRequest): Promise<GoogleDrivePickerItem[] | null> => {
  if (typeof document === 'undefined') return Promise.reject(new Error('Browsing Google Drive is available only in the browser.'));
  const host = document.createElement('div');
  host.dataset.cardforgeDriveBrowser = '';
  document.body.appendChild(host);
  const root = createRoot(host);
  return new Promise((resolve) => {
    root.render(createElement(GoogleDriveBrowserDialog, {
      request,
      onDone: (items) => {
        resolve(items);
        // Let the closing animation finish before removing the dialog.
        window.setTimeout(() => { root.unmount(); host.remove(); }, 250);
      },
    }));
  });
};
