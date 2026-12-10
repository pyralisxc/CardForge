import type { registerAccountWorkflowTools } from './mcpAccountWorkflowTools';

/** Registration options shared by Owner-only tools; Owner access needs no public origin. */
export type OwnerToolRegistration = Pick<Parameters<typeof registerAccountWorkflowTools>[0], 'server' | 'toolError'> & {
  getAccess: () => Promise<{ user: { id: string; email?: string | null } }>;
  publicOrigin?: string;
};
