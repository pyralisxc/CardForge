import { registerPersonalLibraryItemTools } from './mcpPersonalLibraryItemTools';
import { createMcpHandler } from 'mcp-handler';

import type { AccountToolAccess } from '@/features/account/server';

type RegistrationCallback = Parameters<typeof createMcpHandler>[0];
type McpRegistrationServer = Parameters<RegistrationCallback>[0];
type ToolErrorResult = {
  isError: boolean;
  content: Array<{ type: 'text'; text: string }>;
  _meta?: Record<string, unknown>;
};

/** Exact-item read and removal. Searching lives in the Studio find_in_library tool. */
export const registerPersonalLibraryTools = ({
  server,
  getAccess,
  toolError,
}: {
  server: McpRegistrationServer;
  getAccess: () => Promise<AccountToolAccess>;
  toolError: (error: unknown) => ToolErrorResult;
}) => {
  registerPersonalLibraryItemTools({ server, getAccess, toolError });
};
