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

### Endpoints

| Endpoint | Model |
|---|---|
| `oi/lite` | `claude-haiku-4-5-20251001` |
| `oi/standard` *(default)* | `claude-sonnet-5` |

The endpoint is stored per agent in its `agent.json`, so it sticks when you switch away and back. Changing it applies to that agent's next message. Agent Factory itself always runs on Sonnet.

## Layout of the code

```
App.tsx                     top bar + three panes, agent library state
config.ts                   model map, limits, sidecar URL
lib/anthropic.ts            SDK client; fetches the key from the sidecar
lib/agentLoop.ts            the model→tools→results loop
lib/factoryPrompt.ts        Factory's system prompt + create_agent schema
lib/tools.ts                tool registry and sidecar dispatch
lib/agents.ts               agent library client (create/load/update/delete)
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

**Agents are unrestricted.** `run_command` and the file tools can reach anywhere on the machine, driven by an LLM. The sidecar binds to `127.0.0.1` only, so nothing off this box can reach it — but do not expose it to a network, and read what the terminal echoes. Agents default to their own `workspace/` but are not confined to it.

Deleting an agent removes its whole folder, workspace included. There is a confirmation prompt and no undo.

## Current limits

One agent is active at a time, though the library holds as many as you like and switching restores full state. Responses arrive whole rather than streaming token-by-token. Renaming an existing agent isn't supported — the folder name is fixed at creation.
