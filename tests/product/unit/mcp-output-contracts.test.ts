import { describe, expect, it } from 'vitest';

import * as studioOutputSchemas from '@/features/studio-documents/server/mcpToolOutputSchemas';
import * as workingDocumentOutputSchemas from '@/features/studio-documents/server/mcpWorkingDocumentOutputSchemas';

type StandardSchema = {
  '~standard': {
    validate: (value: unknown) => PromiseLike<{ value?: unknown; issues?: Array<{ message: string }> }> | { value?: unknown; issues?: Array<{ message: string }> };
  };
};

const validate = async (schema: unknown, value: unknown) => (
  (schema as StandardSchema)['~standard'].validate(value)
);

describe('MCP structured output contracts', () => {
  it('never requires a property that its JSON schema does not define', () => {
    const schemas = {
      ...studioOutputSchemas,
      ...workingDocumentOutputSchemas,
    } as unknown as Record<string, StandardSchema>;

    for (const [name, schema] of Object.entries(schemas)) {
      const jsonSchema = (schema['~standard'] as unknown as {
        jsonSchema: { required?: string[]; properties?: Record<string, unknown> };
      }).jsonSchema;
      expect(
        jsonSchema.required?.filter((key) => !(key in (jsonSchema.properties ?? {}))) ?? [],
        name,
      ).toEqual([]);
    }
  });

  it('accepts the capabilities payload returned by get_cardforge_capabilities', async () => {
    const result = await validate(studioOutputSchemas.accountCapabilitiesOutputSchema, {
      account: { tier: 'free', userId: 'account_123' },
      studio: { canCreate: true },
      contribution: { scopes: [] },
      guidance: { normalCustomerTools: [], serverIdentity: { environment: 'preview', publicOrigin: 'https://preview.example', databaseHost: 'stage-ref.supabase.co', sourceRevision: 'a'.repeat(40) } },
    });

    expect(result.issues).toBeUndefined();
  });

  it('accepts the full install-state payload returned by get_agent_install_status', async () => {
    const result = await validate(studioOutputSchemas.agentInstallStatusOutputSchema, {
      documentId: 'a7e209ae-ea44-43ae-a2cb-718a972beef4',
      title: 'CardForge Marketing Showcase Template',
      revision: 5,
      lastInstalledRevision: null,
      lastInstalledAt: null,
      lastInstallSummary: null,
      currentRevisionApplied: false,
      installPending: true,
      requiresExplicitStudioApply: true,
      openInStudioUrl: 'https://cardforges.com/studio?document=a7e209ae-ea44-43ae-a2cb-718a972beef4&revision=5',
    });

    expect(result.issues).toBeUndefined();
  });
});
