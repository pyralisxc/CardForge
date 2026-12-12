import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { buildPluginArchive } from './plugin-package-core.mjs';

const args = process.argv.slice(2);
const flag = args[0]?.startsWith('--product=') ? args.shift().slice('--product='.length) : null;
const variant = flag ?? (path.basename(process.argv[1] ?? '').includes('owner') ? 'owner' : 'studio');
if (!['studio', 'owner', 'contributor'].includes(variant) || args.length > 1 || args[0]?.startsWith('--')) throw new Error('Usage: node scripts/package-cardforge-plugin.mjs [--product=studio|owner|contributor] [output-directory]');
const result = await buildPluginArchive(variant, 'production');
const dir = path.resolve(process.cwd(), args[0] || 'dist/plugins');
await mkdir(dir, { recursive: true });
const target = path.join(dir, result.filename);
await writeFile(target, result.bytes);
process.stdout.write(target + '\n');
