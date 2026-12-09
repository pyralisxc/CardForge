import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';

import { buildPluginArchive } from '../../../scripts/plugin-package-core.mjs';

describe('CardForge Contributor plugin archive', () => {
  it.each([
    ['production', 'cardforge-contributor', 'https://cardforges.com/mcp/contributor', ''],
    ['preview', 'cardforge-contributor-preview', 'https://card-forge-git-vercel-preview-pyralis-projects.vercel.app/mcp/contributor', 'cardforge-contributor-preview/'],
  ] as const)('builds a skills-only %s package on the Contributor endpoint', async (environment, name, endpoint, prefix) => {
    const built = await buildPluginArchive('contributor', environment);
    expect(built.name).toBe(name);
    expect(built.endpoint).toBe(endpoint);
    const zip = await JSZip.loadAsync(built.bytes);
    expect(Object.keys(zip.files).sort()).toEqual([
      '.claude-plugin/plugin.json', '.codex-plugin/plugin.json', '.mcp.json', 'assets/icon.png', 'assets/logo.png',
      'icon.svg', 'mcp.json', 'plugin.json',
      'skills/draft-marketing-campaigns/SKILL.md', 'skills/submit-to-forge-review/SKILL.md',
    ].map((file) => prefix + file).sort());
    const mcp = JSON.parse(await zip.file(`${prefix}.mcp.json`)!.async('string'));
    expect(mcp).toEqual({ mcpServers: { [name]: { type: 'http', url: endpoint } } });
    const claude = JSON.parse(await zip.file(`${prefix}.claude-plugin/plugin.json`)!.async('string'));
    expect(claude).toMatchObject({ name, version: built.version });
    const again = await buildPluginArchive('contributor', environment);
    expect(again.checksum).toBe(built.checksum);
  });
});
