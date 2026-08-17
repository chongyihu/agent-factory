/**
 * Agent Factory sidecar.
 *
 * Two jobs:
 *  1. Own the agent library on disk. Every agent is a folder under agents/
 *     holding its spec, its saved session, and its own workspace.
 *  2. Execute tools on the app's behalf. The browser cannot touch the
 *     filesystem or run commands; this process does it.
 *
 * It is deliberately unrestricted — agents may read, write and execute
 * anywhere the user can. It binds to 127.0.0.1 only, so nothing off this
 * machine can reach it. Do not expose it to a network.
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs/promises');
const fsSync = require('fs');
const path = require('path');
const os = require('os');
const { exec } = require('child_process');

const PORT = Number(process.env.SIDECAR_PORT || 8787);
const ROOT = path.resolve(__dirname, '..');

// Load a project-root .env if there is one, so the key can live in a file
// instead of being exported in every shell. Real environment variables already
// present are not overwritten.
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  /* no .env, or a Node build without loadEnvFile — env vars still work */
}

const AGENTS_DIR = process.env.AGENT_LIBRARY || path.join(ROOT, 'agents');

/**
 * The Anthropic key, read from the environment and served to the app.
 *
 * This is not an extra exposure: anything that can reach this port can already
 * run shell commands, so it could read the environment anyway. The point is to
 * keep the key out of the source tree and out of the client bundle.
 */
const ANTHROPIC_API_KEY = process.env.ANTHROPIC_API_KEY || '';

// Default shell. cmd.exe on Windows understands `&&` and hosts npm/git/python
// the same way a developer's terminal does.
const SHELL =
  process.env.AGENT_SHELL ||
  (process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : '/bin/bash');

const EXEC_TIMEOUT_MS = 120_000;
const MAX_OUTPUT_CHARS = 30_000;

fsSync.mkdirSync(AGENTS_DIR, { recursive: true });

const app = express();
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// ---------------------------------------------------------------- helpers --

/** Wrap a handler so thrown errors become clean 400s the agent can read. */
const route = (fn) => async (req, res) => {
  try {
    await fn(req, res);
  } catch (err) {
    res.status(400).json({ error: err?.message ?? String(err) });
  }
};

function truncate(text) {
  const s = String(text ?? '');
  if (s.length <= MAX_OUTPUT_CHARS) return s;
  return (
    s.slice(0, MAX_OUTPUT_CHARS) +
    `\n\n...[truncated ${s.length - MAX_OUTPUT_CHARS} more characters]`
  );
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value, null, 2), 'utf8');
}

function slugify(name) {
  const base = String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'agent';
}

const agentDir = (id) => path.join(AGENTS_DIR, id);
const specFile = (id) => path.join(agentDir(id), 'agent.json');
const sessionFile = (id) => path.join(agentDir(id), 'session.json');
const workspaceOf = (id) => path.join(agentDir(id), 'workspace');

async function loadSpec(id) {
  const spec = await readJson(specFile(id), null);
  if (!spec) throw new Error(`No such agent: ${id}`);
  return { ...spec, id, workspace: workspaceOf(id) };
}

async function listAgentIds() {
  const entries = await fs.readdir(AGENTS_DIR, { withFileTypes: true }).catch(() => []);
  const ids = [];
  for (const e of entries) {
    if (e.isDirectory() && fsSync.existsSync(specFile(e.name))) ids.push(e.name);
  }
  return ids;
}

/**
 * Resolve a caller-supplied path. Relative paths resolve inside the given
 * agent's own workspace, which is what keeps agents from colliding.
 */
function resolvePath(p, agentId, { mustExist = false } = {}) {
  const base = agentId ? workspaceOf(agentId) : ROOT;
  if (!p || typeof p !== 'string' || !p.trim()) {
    if (mustExist) throw new Error('`path` is required.');
    return base;
  }
  return path.isAbsolute(p) ? path.normalize(p) : path.resolve(base, p);
}

// ------------------------------------------------------------------ health --

app.get('/health', (_req, res) => {
  res.json({
    ok: true,
    agentsDir: AGENTS_DIR,
    platform: process.platform,
    shell: SHELL,
    hostname: os.hostname(),
    // So the app can say "no key" plainly instead of surfacing a raw 401.
    hasApiKey: !!ANTHROPIC_API_KEY,
  });
});

/** Hands the app the API key it needs to talk to Anthropic. */
app.get('/config', (_req, res) => {
  res.json({ apiKey: ANTHROPIC_API_KEY });
});

// ------------------------------------------------------------ agent library --

app.get(
  '/agents',
  route(async (_req, res) => {
    const ids = await listAgentIds();
    const agents = await Promise.all(ids.map((id) => loadSpec(id).catch(() => null)));
    res.json({
      agents: agents.filter(Boolean).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)),
    });
  })
);

app.post(
  '/agents',
  route(async (req, res) => {
    const name = String(req.body.name || '').trim();
    if (!name) throw new Error('`name` is required.');

    // Folder names are derived from the user's name so the library stays
    // legible on disk; a numeric suffix keeps them unique.
    const base = slugify(name);
    let id = base;
    for (let n = 2; fsSync.existsSync(agentDir(id)); n++) id = `${base}-${n}`;

    const spec = {
      id,
      name,
      description: '',
      system_prompt: '',
      greeting: '',
      tools: [],
      endpoint: 'oi/standard',
      built: false,
      createdAt: Date.now(),
    };

    await fs.mkdir(workspaceOf(id), { recursive: true });
    await writeJson(specFile(id), spec);
    await writeJson(sessionFile(id), { factory: null, terminal: null });

    res.json({ agent: { ...spec, workspace: workspaceOf(id) } });
  })
);

app.get(
  '/agents/:id',
  route(async (req, res) => {
    const agent = await loadSpec(req.params.id);
    const session = await readJson(sessionFile(req.params.id), { factory: null, terminal: null });
    res.json({ agent, session });
  })
);

app.patch(
  '/agents/:id',
  route(async (req, res) => {
    const current = await loadSpec(req.params.id);
    const { id: _ignored, workspace: _ws, createdAt: _ca, ...patch } = req.body ?? {};
    const next = { ...current, ...patch, id: current.id, createdAt: current.createdAt };
    delete next.workspace; // derived, never stored
    await writeJson(specFile(current.id), next);
    res.json({ agent: { ...next, workspace: workspaceOf(current.id) } });
  })
);

app.put(
  '/agents/:id/session',
  route(async (req, res) => {
    await loadSpec(req.params.id); // 400 if the agent is gone
    await writeJson(sessionFile(req.params.id), req.body?.session ?? {});
    res.json({ ok: true });
  })
);

app.delete(
  '/agents/:id',
  route(async (req, res) => {
    const dir = agentDir(req.params.id);
    if (!fsSync.existsSync(specFile(req.params.id))) throw new Error('No such agent.');
    await fs.rm(dir, { recursive: true, force: true });
    res.json({ ok: true });
  })
);

// -------------------------------------------------------------------- tools --

app.post(
  '/fs/read',
  route(async (req, res) => {
    const target = resolvePath(req.body.path, req.body.agentId, { mustExist: true });
    const content = await fs.readFile(target, 'utf8');
    res.json({ path: target, content: truncate(content) });
  })
);

app.post(
  '/fs/write',
  route(async (req, res) => {
    const target = resolvePath(req.body.path, req.body.agentId, { mustExist: true });
    if (typeof req.body.content !== 'string') throw new Error('`content` must be a string.');
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, req.body.content, 'utf8');
    res.json({ path: target, bytes: Buffer.byteLength(req.body.content, 'utf8') });
  })
);

app.post(
  '/fs/list',
  route(async (req, res) => {
    const target = resolvePath(req.body.path, req.body.agentId);
    const dirents = await fs.readdir(target, { withFileTypes: true });
    res.json({
      path: target,
      entries: dirents.map((d) => ({ name: d.name, type: d.isDirectory() ? 'dir' : 'file' })),
    });
  })
);

app.post(
  '/exec',
  route(async (req, res) => {
    const command = req.body.command;
    if (!command || typeof command !== 'string') throw new Error('`command` is required.');
    const cwd = resolvePath(req.body.cwd, req.body.agentId);
    await fs.mkdir(cwd, { recursive: true });

    console.log(`[exec] ${cwd} > ${command}`);

    const result = await new Promise((resolve) => {
      exec(
        command,
        {
          cwd,
          shell: SHELL,
          timeout: EXEC_TIMEOUT_MS,
          maxBuffer: 20 * 1024 * 1024,
          windowsHide: true,
        },
        (err, stdout, stderr) => {
          resolve({
            stdout: truncate(stdout),
            stderr: truncate(stderr),
            code: err ? (typeof err.code === 'number' ? err.code : 1) : 0,
            ...(err?.killed ? { note: `Timed out after ${EXEC_TIMEOUT_MS / 1000}s` } : {}),
          });
        }
      );
    });
    res.json(result);
  })
);

app.post(
  '/fetch',
  route(async (req, res) => {
    const { url, method = 'GET', headers, body } = req.body;
    if (!url) throw new Error('`url` is required.');
    const upstream = await fetch(url, { method, headers, body });
    res.json({ status: upstream.status, body: truncate(await upstream.text()) });
  })
);

let previewCounter = 0;

app.post(
  '/preview',
  route(async (req, res) => {
    const { html, path: filePath, agentId } = req.body;
    previewCounter += 1;

    let target;
    if (filePath) {
      target = resolvePath(filePath, agentId, { mustExist: true });
      await fs.access(target); // fail loudly if the agent previews a missing file
    } else {
      if (typeof html !== 'string') throw new Error('Provide either `path` or `html`.');
      const dir = path.join(resolvePath('', agentId), '.preview');
      await fs.mkdir(dir, { recursive: true });
      target = path.join(dir, `inline-${previewCounter}.html`);
      await fs.writeFile(target, html, 'utf8');
    }

    // Serve through /files when the file lives inside the agent library, so
    // relative CSS, scripts and images resolve; raw-stream anything outside it.
    const rel = path.relative(AGENTS_DIR, target);
    const inLibrary = rel && !rel.startsWith('..') && !path.isAbsolute(rel);
    const url = inLibrary
      ? `/files/${rel.split(path.sep).map(encodeURIComponent).join('/')}?v=${previewCounter}`
      : `/raw?path=${encodeURIComponent(target)}&v=${previewCounter}`;

    res.json({ url, path: target });
  })
);

// Static view of the agent library, so previews can load their own assets.
app.use('/files', express.static(AGENTS_DIR, { dotfiles: 'allow', etag: false, maxAge: 0 }));

// Escape hatch for previewing a file outside the library.
app.get('/raw', (req, res) => {
  const target = req.query.path;
  if (!target || !path.isAbsolute(String(target))) return res.status(400).send('Bad path');
  res.sendFile(String(target), (err) => {
    if (err && !res.headersSent) res.status(404).send('Not found');
  });
});

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Agent Factory sidecar listening on http://127.0.0.1:${PORT}`);
  console.log(`  library: ${AGENTS_DIR}`);
  console.log(`  shell:   ${SHELL}`);
  console.log(`  mode:    unrestricted (local only)`);
  if (ANTHROPIC_API_KEY) {
    console.log(`  api key: found (…${ANTHROPIC_API_KEY.slice(-6)})`);
  } else {
    console.warn(
      '\n  WARNING: ANTHROPIC_API_KEY is not set, so the app cannot call Claude.\n' +
        `  Set it in ${path.join(ROOT, '.env')} as ANTHROPIC_API_KEY=sk-ant-...\n` +
        '  or export it in your shell, then restart this process.\n'
    );
  }
});
