// Copies every tracked Markdown file (docs and agent instructions, no code) from
// `vercel-preview` and `main`, plus the status issue (#409) as one Markdown file, into
// Cameron's Google Drive as plain, read-only-by-convention mirrors. The repository and
// the issue stay the only places this text is written.
// See docs/connectors.md → "Docs mirror (GitHub → Drive)".
//
// Usage: node scripts/mirror-docs-to-drive.mjs [--dry-run]
// Needs both branch refs fetched (origin/vercel-preview, origin/main) and, unless
// --dry-run, GOOGLE_DOCS_MIRROR_CLIENT_ID / _CLIENT_SECRET / _REFRESH_TOKEN.
// GITHUB_TOKEN is optional (the repo is public) and only raises the API rate limit.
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

const REPO = process.env.GITHUB_REPOSITORY || 'pyralisxc/CardForge';
const STATUS_ISSUE = 409;
const ISSUE_FILE = `GitHub issue ${STATUS_ISSUE} (generated, don't edit).md`;
// Agents read this mirror and anyone can comment on a public issue, so the copy keeps
// comments from people with repository access and from the named apps only, and says how
// many it left out. Any other app could relay a stranger's words, so add apps by name.
const TRUSTED_ASSOCIATIONS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);
const TRUSTED_APPS = new Set(['dev-os-conductor[bot]', 'devin-ai-integration[bot]', 'github-actions[bot]']);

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

const github = async (path) => {
  const token = process.env.GITHUB_TOKEN?.trim();
  for (let attempt = 1; ; attempt += 1) {
    let failure;
    try {
      const response = await fetch(`https://api.github.com/${path}`, {
        headers: {
          accept: 'application/vnd.github+json',
          'x-github-api-version': '2022-11-28',
          'user-agent': 'cardforge-docs-mirror',
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
      });
      if (response.ok) return await response.json();
      failure = `(${response.status}): ${(await response.text()).slice(0, 300)}`;
      const rateLimited = response.status === 429
        || (response.status === 403 && (response.headers.has('retry-after') || response.headers.get('x-ratelimit-remaining') === '0'));
      if (response.status < 500 && !rateLimited) attempt = 4;
    } catch (error) {
      failure = `(network): ${error instanceof Error ? error.message : 'request failed'}`;
    }
    if (attempt >= 4) throw new Error(`GitHub GET ${path.split('?')[0]} failed ${failure}`);
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
  }
};

// The issue body and its kept comments, oldest first, as one plain Markdown file. Nothing
// in it depends on the time of the run, so an unchanged issue leaves the Drive file alone.
const renderIssue = async () => {
  const issue = await github(`repos/${REPO}/issues/${STATUS_ISSUE}`);
  if (!TRUSTED_ASSOCIATIONS.has(issue.author_association)) {
    throw new Error(`Issue #${STATUS_ISSUE} is no longer written by an account with repository access (${issue.author_association}).`);
  }
  const comments = [];
  for (let page = 1; ; page += 1) {
    const batch = await github(`repos/${REPO}/issues/${STATUS_ISSUE}/comments?per_page=100&page=${page}`);
    comments.push(...batch);
    if (batch.length < 100) break;
  }
  const kept = comments.filter((comment) => TRUSTED_ASSOCIATIONS.has(comment.author_association)
    || (comment.user?.type === 'Bot' && TRUSTED_APPS.has(comment.user.login)));
  const plain = (text) => (text ?? '').replaceAll('\r\n', '\n').trim();
  const leftOut = comments.length - kept.length;
  const when = (item) => (item.updated_at === item.created_at ? item.created_at : `${item.created_at}, edited ${item.updated_at}`);
  const text = [
    `# ${issue.title}`,
    '',
    `> Generated copy of GitHub issue #${STATUS_ISSUE} in ${REPO}: ${issue.html_url}`,
    "> Don't edit here: edit the issue on GitHub; every change to it overwrites this file.",
    `> State: ${issue.state}. Opened by ${issue.user?.login ?? 'ghost'} on ${issue.created_at}.`,
    `> Comments: ${kept.length} of ${comments.length} copied${leftOut ? `; ${leftOut} from other accounts left out` : ''}.`,
    '',
    plain(issue.body),
    '',
    ...kept.flatMap((comment) => [
      '---',
      '',
      `## Comment by ${comment.user?.login ?? 'ghost'} on ${when(comment)}`,
      '',
      comment.html_url,
      '',
      plain(comment.body),
      '',
    ]),
  ].join('\n');
  return { comments: comments.length, kept: kept.length, content: Buffer.from(text, 'utf8') };
};

if (DRY_RUN) {
  for (const mirror of MIRRORS) {
    const docs = listDocs(mirror.ref);
    console.log(`${mirror.name} @ ${commitOf(mirror.ref).slice(0, 12)}: ${docs.length} files`);
    for (const path of docs) console.log(`  ${path}`);
  }
  const issue = await renderIssue();
  console.log(`${ISSUE_FILE}: ${issue.content.length} bytes, ${issue.kept} of ${issue.comments} comments`);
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
      if (response.ok) return response.status === 204 ? null : await response.json();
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

// The status issue sits in the root folder beside the two branch folders.
// Docs are already synced by now; a GitHub failure here names itself and fails the run.
try {
  const issue = await renderIssue();
  const [issueFile, ...issueDuplicates] = await byMark(`issue:${STATUS_ISSUE}`);
  for (const duplicate of issueDuplicates) await trash(duplicate.id);
  const issueDescription = `Generated copy of GitHub issue #${STATUS_ISSUE} in ${REPO} (copied ${new Date().toISOString()}). Don't edit here: edit the issue; every change to it overwrites this file.`;
  if (issueFile?.md5Checksum === md5(issue.content)) {
    console.log(`${ISSUE_FILE}: unchanged`);
  } else if (issueFile) {
    const { headers, body } = multipart({ name: ISSUE_FILE, description: issueDescription }, issue.content);
    await drive(`${UPLOAD}/files/${issueFile.id}?uploadType=multipart&fields=id`, { method: 'PATCH', headers, body });
    console.log(`${ISSUE_FILE}: updated (${issue.kept} of ${issue.comments} comments)`);
  } else {
    const { headers, body } = multipart({
      name: ISSUE_FILE, parents: [root.id], mimeType: 'text/markdown', description: issueDescription,
      appProperties: { [MARK]: `issue:${STATUS_ISSUE}` },
    }, issue.content);
    await drive(`${UPLOAD}/files?uploadType=multipart&fields=id`, { method: 'POST', headers, body });
    console.log(`${ISSUE_FILE}: added (${issue.kept} of ${issue.comments} comments)`);
  }
} catch (error) {
  console.log(`::error::Issue #${STATUS_ISSUE} copy failed: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
