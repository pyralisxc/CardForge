import 'fake-indexeddb/auto';
import { vi } from 'vitest';

const createLocalStorageMock = () => {
  let store: Record<string, string> = {};

  return {
    clear: () => {
      store = {};
    },
    getItem: (key: string) => store[key] ?? null,
    key: (index: number) => Object.keys(store)[index] ?? null,
    removeItem: (key: string) => {
      delete store[key];
    },
    setItem: (key: string, value: string) => {
      store[key] = String(value);
    },
    get length() {
      return Object.keys(store).length;
    },
  };
};

Object.defineProperty(globalThis, 'localStorage', {
  value: createLocalStorageMock(),
  configurable: true,
});

// Agent tool calls pass a durable per-plan hourly budget before every MCP tool.
// Transport tests exercise tools, not that budget, so the durable check always
// allows here; tests/product/unit/agent-tool-limits.test.ts covers the limiter.
vi.mock('@/features/mcp-usage/server/agentToolBudget', () => ({
  consumeAgentToolBudget: async () => ({ allowed: true, retryAfterSeconds: 3600 }),
}));
