# Agent Factory

A meta-agent that builds agents. You describe the agent you want in the chat panel; it manufactures a terminal agent that runs on your machine for real — writing files, running shell commands, fetching the web, and rendering live HTML previews.

```
┌───────────────────────────────────────────────┐
│ AGENT FACTORY  [＋ New] [Agents (3) ▾]        │
├──────────────┬─────────────────────────────── ┤
│              │  TERMINAL — selected agent      │
│  BUILD       │  > make me a pricing page       │
│  chat with   │  ✓ write_file  pricing.html     │
│  the factory │  ✓ preview_html                 │
│              ├──────────────────────────────── │
│              │  LIVE PREVIEW      [pop out ↗]  │
│              ├──────────────────────────────── │
│              │  ( ) oi/lite  (•) oi/standard   │
└──────────────┴─────────────────────────────── ┘
```

**＋ New** asks for a name, creates the agent's folder, and gives you an empty canvas to describe it in. **Agents** lists everything you've built and switches between them — restoring that agent's build conversation, its terminal transcript, and its endpoint.

## Running it

First, your API key. Copy `.env.example` to `.env` and fill it in:

```
ANTHROPIC_API_KEY=sk-ant-...
```

`.env` is gitignored. An exported `ANTHROPIC_API_KEY` in your shell also works and takes precedence over the file.

Then two processes — easiest is both at once:

```bash
npm install
npm run dev
```

Then open the URL Expo prints (usually http://localhost:8081).

Or run them separately:

```bash
npm run sidecar   # tool-execution server on :8787
npm run web       # the app
```

The status light above the endpoint selector shows whether the sidecar is up. The sidecar is now required, not just for tools — it's also what supplies the API key. A banner appears if the key is missing.

## The agent library

Every agent is a folder. That folder is the agent.

```
agents/
  html-design-agent/
    agent.json      spec: name, system prompt, granted tools, endpoint
    session.json    the build conversation + the terminal transcript
    workspace/      this agent's files — its cwd, its previews
    skills/         persistent instructions it wrote for itself
    tools/          tools it defined for itself (schema + script)
  notes-agent/
    ...
```

Folder names come from the name you type into **New** (`HTML Design Agent` → `html-design-agent`, with a numeric suffix if it collides). The sidecar owns this directory; nothing else writes to it.

Because each agent has its own `workspace/`, relative paths and `run_command` resolve inside it — agents can't clobber each other's files. Previews are namespaced too: `/files/<agent-id>/workspace/index.html`.

## How it works

**Agent Factory** (left) runs on Claude Sonnet with one tool: `create_agent`. It interviews you, then calls that tool with a description, a system prompt, a greeting, and — critically — a chosen subset of the tool registry. It does *not* choose the name: you named the agent, and that name owns the folder. Calling `create_agent` again is how you revise an agent; the terminal resets when the spec changes.

**The terminal agent** (top right) runs a normal agentic loop: model → tool calls → results → repeat, until it stops asking for tools. Every tool call is echoed into the terminal so you can see what it did.

**The sidecar** (`sidecar/server.js`) is what makes the tools real. The browser can't touch your disk; this local Node process does it on the app's behalf.

### Tool registry

Agent Factory grants each agent only what its job needs.

| Tool | What it does |
|---|---|
| `read_file` | Read a text file |
| `write_file` | Write a file, creating parent dirs |
| `list_dir` | List a directory |
| `run_command` | Run a shell command, return stdout/stderr/exit code |
| `fetch_url` | HTTP fetch, no CORS restrictions |
| `preview_html` | Render into the live preview pane |
| `write_skill` | Save durable instructions into its own skill library |
| `read_skill` | Load a skill body on demand |
| `write_tool` | Define a brand-new tool for itself |

## Agents that extend themselves

Two of those entries are different in kind: they let an agent change what it *is*, not just what it does. Agent Factory can also use both at build time, so an agent can start out equipped.

### Skills

A skill is markdown in `skills/<slug>.md` with a little frontmatter:

```markdown
---
name: House Style
description: How to format output for this user
---

Always use two-space indentation. Never use tabs.
```

Every skill an agent owns is loaded into its system prompt at the start of each turn, up to a 12,000-character budget. Past that, the overflow becomes a catalogue of names and descriptions and the agent uses `read_skill` to pull a body in when it needs one — so a large library degrades gracefully instead of crowding out the conversation. Writing a skill with an existing name replaces it.

This is how an agent stops starting from zero every session.

### Custom tools

`write_tool` takes a name, a JSON Schema, and a script. The sidecar stores them as `tools/<name>.json` + `tools/<name>.js|.py`:

```js
// tools/reverse_text.js — arguments arrive as JSON on stdin
let s = '';
process.stdin.on('data', (d) => (s += d));
process.stdin.on('end', () => {
  const { text } = JSON.parse(s);
  console.log([...text].reverse().join(''));
});
```

The contract is deliberately small: **JSON object on stdin, result on stdout, non-zero exit means failure** (stderr comes back as the error message, so the agent can debug and rewrite it). Scripts run in the agent's workspace. Available runtimes are detected at boot and reported in `/health` — `node` always, `python` if it's on your PATH.

The important part: these become **real declared tools**. Because the tool list is rebuilt from disk at the start of every turn, a tool an agent writes is in its schema list — indistinguishable from a built-in — on its very next message. Custom tools can't shadow built-in names, and a malformed manifest is skipped rather than offered as a tool that always fails.

That's the difference from just handing an agent `run_command`: a shell one-liner has to be remembered and retyped, while a declared tool is offered to the model with a schema every turn.

### Endpoints

Two tiers: `oi/lite` (fast, low cost) and `oi/standard` (stronger reasoning, the default).

**These names are the only vocabulary the product uses.** The underlying model IDs live in `ENDPOINTS[].model` in `config.ts` and are internal wiring — they must never reach the UI, the Factory's prompt, or a tool result. Both Agent Factory and every generated agent are instructed to describe tiers by capability and to decline naming the model, family, version, or vendor even when asked directly. Agents will still say plainly that they're AI; they just don't name what's underneath, and they never invent a false one.

If you change this, the places to check are `EndpointSelector`'s footnote, `tierCatalog` and the tier section in `factoryPrompt.ts`, the `set_endpoint` tool results in `FactoryChat.tsx`, and the identity block in `lib/agentPrompt.ts`.

The endpoint is stored per agent in its `agent.json`, so it sticks when you switch away and back. Changing it applies to that agent's next message. Agent Factory itself always runs on Sonnet.

You can switch tiers two ways: the radio buttons, or **just asking Agent Factory**. "I want to lower the agent cost" makes it call `set_endpoint` and move the agent to `oi/lite`; complaints about mistakes or quality move it back to `oi/standard`. It explains the tradeoff it just made.

`set_endpoint` is deliberately separate from `create_agent`: rebuilding an agent resets its terminal, and changing a model tier should never cost you your session. The tool touches only the `endpoint` field, so the conversation, workspace, skills and tools all survive — `builtAt` is untouched, which is what keeps the terminal from remounting.

The tier descriptions the Factory reasons about live in `ENDPOINTS[].tradeoff` in `config.ts`. They're written qualitatively rather than with dollar figures; if you want exact per-token pricing quoted in conversation, put it there.

## Layout of the code

```
App.tsx                     top bar + three panes, agent library state
config.ts                   model map, limits, sidecar URL
lib/anthropic.ts            SDK client; fetches the key from the sidecar
lib/agentLoop.ts            the model→tools→results loop
lib/factoryPrompt.ts        Factory's system prompt + create_agent schema
lib/tools.ts                tool registry and sidecar dispatch
lib/agents.ts               agent library client (create/load/update/delete)
lib/capabilities.ts         skills + self-defined tools, and prompt rendering
lib/sidecar.ts              HTTP client for the sidecar
components/TopBar.tsx           New button + agent switcher
components/NameDialog.tsx       names a new agent
components/FactoryChat.tsx      left panel
components/TerminalAgent.tsx    terminal pane
components/PreviewPane.tsx      live HTML preview
components/EndpointSelector.tsx endpoint picker + sidecar status
sidecar/server.js           agent library + tool execution
```

## Configuration

Read from the environment or `.env` by the sidecar:

- `ANTHROPIC_API_KEY` — **required**
- `SIDECAR_PORT` — default `8787`
- `AGENT_LIBRARY` — default `./agents`; where agent folders live
- `AGENT_SHELL` — default `cmd.exe` on Windows, `/bin/bash` elsewhere

### How the key reaches the browser

A browser has no `process.env`, and Metro only inlines `EXPO_PUBLIC_`-prefixed variables — which would compile the key straight into the bundle, the thing we're avoiding. So the sidecar reads `ANTHROPIC_API_KEY` (loading `.env` if present, without overriding real environment variables) and serves it from `GET /config`. The client fetches it once on first use and memoises the SDK client; a failure isn't cached, so fixing the key and sending another message is enough — no reload.

If you'd rather not depend on the sidecar for this, `EXPO_PUBLIC_ANTHROPIC_API_KEY` is honoured as a build-time fallback. It does bake the key into the bundle.

## Two things to know

**The key is out of the source tree, but still reaches the browser.** It's no longer in any committed file, and rotating it means editing `.env` and restarting the sidecar. But the running app does hold it in memory, so it's visible in devtools to anyone at this machine. The version where the key never leaves the sidecar is a proxy: point the SDK's `baseURL` at the sidecar and have it forward to `api.anthropic.com`. Worth doing if this ever stops being local-only.

**Agents are unrestricted, and now they write their own code.** `run_command` and the file tools can reach anywhere on the machine, and `write_tool` means an agent authors scripts that later run unreviewed. Nothing here is sandboxed — a custom tool is as privileged as anything else you'd run. The sidecar binds to `127.0.0.1` only, so nothing off this box can reach it — but do not expose it to a network, and read what the terminal echoes. Agents default to their own `workspace/` but are not confined to it.

Deleting an agent removes its whole folder, workspace included. There is a confirmation prompt and no undo.

## Current limits

One agent is active at a time, though the library holds as many as you like and switching restores full state. Responses arrive whole rather than streaming token-by-token. Renaming an existing agent isn't supported — the folder name is fixed at creation.

Agents can't yet delete their own skills or tools, only overwrite them. Custom tools can't declare dependencies, so they should stick to their runtime's standard library unless you've installed something into the workspace yourself. And there's no UI for browsing or editing skills and tools — they're files, so use an editor.

The one thing an agent genuinely cannot do is restart the sidecar it's being served by, which is why editing `sidecar/server.js` is a poor way to extend an agent and `write_tool` is a good one.
