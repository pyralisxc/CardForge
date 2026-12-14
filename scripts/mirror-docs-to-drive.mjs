// Copies every tracked Markdown file (docs and agent instructions, no code) from
// `vercel-preview` and `main` into Cameron's Google Drive as plain, read-only-by-
// convention mirrors. The repository stays the only place docs are written.
// See docs/connectors.md → "Docs mirror (GitHub → Drive)".
//
// Usage: node scripts/mirror-docs-to-drive.mjs [--dry-run]
// Needs both branch refs fetched (origin/vercel-preview, origin/main) and, unless
// --dry-run, GOOGLE_DOCS_MIRROR_CLIENT_ID / _CLIENT_SECRET / _REFRESH_TOKEN.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const DRY_RUN = process.argv.includes('--dry-run');
const MIRRORS = [
  { ref: 'origin/vercel-preview', branch: 'vercel-preview', name: 'Preview (vercel-preview)' },
  { ref: 'origin/main', branch: 'main', name: 'Production (main)' },
];
const ROOT_NAME = "CardForge repo docs (generated, don't edit)";
const MARK = 'cardforgeDocsMirror';
const DOC_FILE = /\.(md|mdx|mdc)$/iu;
const FOLDER = 'application/vnd.google-apps.folder';
const API = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';

const git = (...args) => execFileSync('git', args, { maxBuffer: 64 * 1024 * 1024 });

// Regular files only (mode 100644/100755); symlinks such as .claude/skills/* are skipped.
const listDocs = (ref) => git('ls-tree', '-r', '-z', ref).toString('utf8').split('\0').filter(Boolean)
  .map((line) => {
    const tab = line.indexOf('\t');
    const [mode, type] = line.slice(0, tab).split(' ');
    return { mode, type, path: line.slice(tab + 1) };
  })
  .filter(({ mode, type, path }) => type === 'blob' && (mode === '100644' || mode === '100755') && DOC_FILE.test(path))
  .map(({ path }) => path)
  .sort();

const commitOf = (ref) => git('rev-parse', ref).toString().trim();
const md5 = (buffer) => createHash('md5').update(buffer).digest('hex');

if (DRY_RUN) {
  for (const mirror of MIRRORS) {
    const docs = listDocs(mirror.ref);
    console.log(`${mirror.name} @ ${commitOf(mirror.ref).slice(0, 12)}: ${docs.length} files`);
    for (const path of docs) console.log(`  ${path}`);
  }
  process.exit(0);
}

const clientId = process.env.GOOGLE_DOCS_MIRROR_CLIENT_ID?.trim();
const clientSecret = process.env.GOOGLE_DOCS_MIRROR_CLIENT_SECRET?.trim();
const refreshToken = process.env.GOOGLE_DOCS_MIRROR_REFRESH_TOKEN?.trim();
if (!clientId || !clientSecret || !refreshToken) {
  console.log('::notice::Docs mirror skipped: the three GOOGLE_DOCS_MIRROR_* repository secrets are not set yet.');
  process.exit(0);
}

const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  body: new URLSearchParams({
    client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken, grant_type: 'refresh_token',
  }),
});
if (!tokenResponse.ok) {
  // invalid_grant means the refresh token was revoked or expired: redo the setup step that issues it.
  throw new Error(`Google token refresh failed (${tokenResponse.status}): ${(await tokenResponse.text()).slice(0, 300)}`);
}
const { access_token: accessToken } = await tokenResponse.json();

const drive = async (url, init = {}) => {
  for (let attempt = 1; ; attempt += 1) {
    let failure;
    try {
      const response = await fetch(url, { ...init, headers: { authorization: `Bearer ${accessToken}`, ...init.headers } });
      if (response.ok) return response.status === 204 ? null : response.json();
      const text = await response.text();
      failure = `(${response.status}): ${text.slice(0, 300)}`;
      // Drive reports rate limits as 429 or as 403 with a rateLimitExceeded reason.
      const retryable = response.status === 429 || response.status >= 500 || /rateLimitExceeded/iu.test(text);
      if (!retryable) attempt = 4;
    } catch (error) {
      failure = `(network): ${error instanceof Error ? error.message : 'request failed'}`;
    }
    if (attempt >= 4) throw new Error(`Drive ${init.method ?? 'GET'} ${url.split('?')[0]} failed ${failure}`);
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
};

const trash = (id) => drive(`${API}/files/${id}?fields=id`, {
  method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ trashed: true }),
});
const quote = (value) => `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
const find = async (q) => {
  const files = [];
  let pageToken;
  do {
    // Oldest first, so a duplicate left by a retried create never displaces the original.
    const params = new URLSearchParams({
      q, fields: 'nextPageToken,files(id,name,mimeType,md5Checksum)', pageSize: '1000', orderBy: 'createdTime',
    });
    if (pageToken) params.set('pageToken', pageToken);
    const page = await drive(`${API}/files?${params}`);
    files.push(...page.files);
    pageToken = page.nextPageToken;
  } while (pageToken);
  return files;
};
const createFolder = (name, parent, extra = {}) => drive(`${API}/files?fields=id`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name, mimeType: FOLDER, ...(parent ? { parents: [parent] } : {}), ...extra }),
});
const multipart = (metadata, content) => {
  const boundary = `cardforge-${createHash('md5').update(String(Math.random())).digest('hex')}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`),
    Buffer.from(`--${boundary}\r\ncontent-type: text/markdown; charset=UTF-8\r\n\r\n`),
    content,
    Buffer.from(`\r\n--${boundary}--`),
  ]);
  return { headers: { 'content-type': `multipart/related; boundary=${boundary}` }, body };
};

// The app (drive.file scope) only sees what it created, so it finds its own folders by an app property.
// Cameron may move the root folder anywhere in Drive after the first run; access follows the files.
const byMark = (value) => find(`appProperties has { key='${MARK}' and value=${quote(value)} } and trashed=false`);
let [root] = await byMark('root');
root ??= await createFolder(ROOT_NAME, null, {
  appProperties: { [MARK]: 'root' },
  description: 'Generated copies of the CardForge repository docs and agent instructions. Edit them in the repo; every merge overwrites this folder.',
});

for (const mirror of MIRRORS) {
  const commit = commitOf(mirror.ref);
  let [branchFolder] = await byMark(`branch:${mirror.branch}`);
  branchFolder ??= await createFolder(mirror.name, root.id, { appProperties: { [MARK]: `branch:${mirror.branch}` } });

  // Walk what is in Drive now: path -> file, plus every folder by path.
  const existingFiles = new Map();
  const folders = new Map([['', branchFolder.id]]);
  const walk = async (folderId, prefix) => {
    for (const item of await find(`${quote(folderId)} in parents and trashed=false`)) {
      const path = prefix ? `${prefix}/${item.name}` : item.name;
      if (existingFiles.has(path) || folders.has(path)) {
        await trash(item.id); // a duplicate from a retried create; the older copy keeps its link
      } else if (item.mimeType === FOLDER) {
        folders.set(path, item.id);
        await walk(item.id, path);
      } else {
        existingFiles.set(path, item);
      }
    }
  };
  await walk(branchFolder.id, '');

  const ensureFolder = async (path) => {
    if (folders.has(path)) return folders.get(path);
    const slash = path.lastIndexOf('/');
    const parent = await ensureFolder(slash === -1 ? '' : path.slice(0, slash));
    const { id } = await createFolder(path.slice(slash + 1), parent);
    folders.set(path, id);
    return id;
  };

  const counts = { added: 0, updated: 0, unchanged: 0, removed: 0 };
  const docs = listDocs(mirror.ref);
  for (const path of docs) {
    const content = git('show', `${mirror.ref}:${path}`);
    const existing = existingFiles.get(path);
    existingFiles.delete(path);
    if (existing?.md5Checksum === md5(content)) {
      counts.unchanged += 1;
      continue;
    }
    const description = `Generated copy of ${path} from pyralisxc/CardForge (${mirror.branch}). Don't edit here: edit the repo; the next merge overwrites this file.`;
    if (existing) {
      const { headers, body } = multipart({ description }, content);
      await drive(`${UPLOAD}/files/${existing.id}?uploadType=multipart&fields=id`, { method: 'PATCH', headers, body });
      counts.updated += 1;
    } else {
      const slash = path.lastIndexOf('/');
      const parent = await ensureFolder(slash === -1 ? '' : path.slice(0, slash));
      const name = path.slice(slash + 1);
      const { headers, body } = multipart({ name, parents: [parent], mimeType: 'text/markdown', description }, content);
      await drive(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers, body });
      counts.added += 1;
    }
  }

  // Anything left is a mirror file whose repo file is gone: move it to Drive's trash.
  // Files added by hand are invisible to this app's drive.file scope, but Drive trashes
  // them too if their folder goes; the folders are marked "don't edit" for that reason.
  for (const file of existingFiles.values()) {
    await trash(file.id);
    counts.removed += 1;
  }
  const keptFolders = new Set(docs.flatMap((path) => path.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))));
  const emptyFolders = [...folders.keys()].filter((path) => path && !keptFolders.has(path));
  // Trash only the topmost empty folder of each removed branch; its children go with it.
  for (const path of emptyFolders.filter((path) => !emptyFolders.some((other) => path.startsWith(`${other}/`)))) {
    await trash(folders.get(path));
  }

  await drive(`${API}/files/${branchFolder.id}?fields=id`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      description: `Generated from pyralisxc/CardForge ${mirror.branch} at commit ${commit} (synced ${new Date().toISOString()}). Don't edit: edit the repo; every merge overwrites this folder.`,
    }),
  });
  console.log(`${mirror.name} @ ${commit.slice(0, 12)}: ${docs.length} files (${counts.added} added, ${counts.updated} updated, ${counts.unchanged} unchanged, ${counts.removed} removed)`);
}
