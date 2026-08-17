import type { ApiMessage } from './anthropic';
import type { Endpoint } from '../config';
import type { ToolName } from './tools';

/**
 * A terminal agent. Each one lives in its own folder under agents/<id>/,
 * holding this spec, its saved session, and its own workspace.
 */
export type AgentSpec = {
  id: string;
  name: string;
  description: string;
  system_prompt: string;
  greeting: string;
  tools: ToolName[];
  endpoint: Endpoint;
  /** False until Agent Factory has actually filled in the spec. */
  built: boolean;
  createdAt: number;
  /** Bumped on every (re)build, so the terminal resets when the spec changes. */
  builtAt?: number;
  /** Absolute path of this agent's workspace. Derived by the sidecar. */
  workspace: string;
};

/** Environment facts reported by the sidecar. */
export type SidecarHealth = {
  ok: boolean;
  agentsDir: string;
  platform: string;
  shell: string;
  hostname: string;
  /** Whether ANTHROPIC_API_KEY was visible to the sidecar's environment. */
  hasApiKey: boolean;
};

/** One message in the Agent Factory chat panel. */
export type Bubble = {
  key: string;
  role: 'user' | 'assistant' | 'event';
  text: string;
};

/** One rendered line in the terminal pane. */
export type TerminalLine =
  | { key: string; kind: 'system' | 'input' | 'output' | 'error'; text: string }
  | {
      key: string;
      kind: 'tool';
      /** The model's tool_use id, used to match the result back to this line. */
      toolId: string;
      name: string;
      detail: string;
      status: 'running' | 'ok' | 'error';
    };

/** Everything about an agent's two conversations, persisted to its folder. */
export type AgentSession = {
  factory: { history: ApiMessage[]; bubbles: Bubble[] } | null;
  terminal: { history: ApiMessage[]; lines: TerminalLine[] } | null;
};

export const EMPTY_SESSION: AgentSession = { factory: null, terminal: null };

/** Unique enough for React keys that survive a save/reload round trip. */
let keySeq = 0;
export const newKey = () => `k${Date.now().toString(36)}-${keySeq++}`;
