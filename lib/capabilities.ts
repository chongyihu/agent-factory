import { request } from './sidecar';
import {
  EMPTY_CAPABILITIES,
  type Capabilities,
  type Skill,
  type ToolManifest,
} from './types';

/**
 * Skills and agent-defined tools. Read fresh at the start of every turn, which
 * is what lets a tool an agent just wrote be callable on its next message.
 */

export async function loadCapabilities(agentId: string): Promise<Capabilities> {
  try {
    const caps = await request<Capabilities>(
      'GET',
      `/agents/${encodeURIComponent(agentId)}/capabilities`
    );
    return { skills: caps.skills ?? [], tools: caps.tools ?? [] };
  } catch {
    // Never block a turn because capabilities could not be read.
    return EMPTY_CAPABILITIES;
  }
}

export function saveSkill(
  agentId: string,
  skill: { name: string; description: string; body: string }
) {
  return request<{ slug: string; chars: number }>(
    'POST',
    `/agents/${encodeURIComponent(agentId)}/skills`,
    skill
  );
}

export function saveTool(
  agentId: string,
  tool: {
    name: string;
    description: string;
    input_schema: Record<string, any>;
    runtime?: string;
    code: string;
  }
) {
  return request<{ name: string; entry: string; runtime: string }>(
    'POST',
    `/agents/${encodeURIComponent(agentId)}/tools`,
    tool
  );
}

export function runCustomTool(agentId: string, name: string, input: unknown) {
  return request<{ code: number; stdout: string; stderr: string }>('POST', '/tools/run', {
    agentId,
    name,
    input,
  });
}

/** Total skill body characters we are willing to spend on the system prompt. */
const SKILL_BUDGET = 12_000;

/**
 * Render an agent's skills into its system prompt.
 *
 * Small libraries are inlined whole, which is the reliable path — the agent
 * cannot forget to read something already in front of it. Past the budget we
 * fall back to a catalogue and let `read_skill` fetch bodies on demand, so a
 * large library degrades instead of crowding out the conversation.
 */
export function renderSkills(skills: Skill[]): string {
  if (!skills.length) return '';

  const inlined: Skill[] = [];
  const listed: Skill[] = [];
  let spent = 0;
  for (const skill of skills) {
    if (spent + skill.chars <= SKILL_BUDGET) {
      inlined.push(skill);
      spent += skill.chars;
    } else {
      listed.push(skill);
    }
  }

  const parts = ['\n\n# Your skills\n'];
  parts.push(
    'These are notes you (or Agent Factory) wrote for yourself. Follow them — they represent decisions already made.\n'
  );

  for (const s of inlined) {
    parts.push(`\n## ${s.name}\n${s.description ? `_${s.description}_\n` : ''}\n${s.body}\n`);
  }

  if (listed.length) {
    parts.push(
      `\n## Further skills (not loaded)\n\nCall \`read_skill\` with the slug to load one before doing work it covers:\n`
    );
    for (const s of listed) {
      parts.push(`- \`${s.slug}\` — **${s.name}**: ${s.description || 'no description'}\n`);
    }
  }

  return parts.join('');
}

/** Describe agent-defined tools in the prompt, so the agent knows they are its own. */
export function renderCustomTools(tools: ToolManifest[]): string {
  if (!tools.length) return '';
  const lines = tools.map((t) => `- \`${t.name}\` (${t.runtime}) — ${t.description}`);
  return `\n\n# Tools you defined yourself\n\nThese are your own tools, stored in your folder. They work exactly like built-in tools. If one is broken or missing a feature, rewrite it with \`write_tool\`.\n\n${lines.join(
    '\n'
  )}\n`;
}
