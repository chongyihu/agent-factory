import type Anthropic from '@anthropic-ai/sdk';
import { getAnthropic, type ApiMessage } from './anthropic';
import { MAX_AGENT_STEPS, MAX_TOKENS } from '../config';

export type AgentEvent =
  | { type: 'text'; text: string }
  | { type: 'tool_start'; id: string; name: string; input: any }
  | { type: 'tool_end'; id: string; name: string; ok: boolean; summary: string }
  | { type: 'error'; message: string };

export type RunTurnOptions = {
  model: string;
  system: string;
  messages: ApiMessage[];
  tools: any[];
  /** Executes a tool call and returns the tool_result text. May throw. */
  handleTool: (name: string, input: any) => Promise<string>;
  onEvent: (event: AgentEvent) => void;
};

/** A one-line, human-readable rendering of a tool call for the terminal. */
export function describeToolCall(name: string, input: any): string {
  switch (name) {
    case 'run_command':
      return input?.command ?? '';
    case 'read_file':
    case 'write_file':
      return input?.path ?? '';
    case 'list_dir':
      return input?.path ?? '.';
    case 'fetch_url':
      return input?.url ?? '';
    case 'preview_html':
      return input?.path ?? input?.title ?? 'inline HTML';
    case 'create_agent':
      return input?.name ?? '';
    default: {
      const s = JSON.stringify(input ?? {});
      return s.length > 120 ? s.slice(0, 117) + '...' : s;
    }
  }
}

function firstLine(text: string, max = 160): string {
  const line = (text ?? '').trim().split('\n')[0] ?? '';
  return line.length > max ? line.slice(0, max - 3) + '...' : line;
}

/**
 * Run one full agent turn: call the model, execute any tools it asks for, feed
 * the results back, and repeat until it stops asking for tools.
 *
 * Returns every message produced during the turn (assistant turns and the
 * synthetic user turns carrying tool results) so the caller can append them to
 * its conversation history.
 */
export async function runAgentTurn(opts: RunTurnOptions): Promise<ApiMessage[]> {
  const { model, system, tools, handleTool, onEvent } = opts;

  const anthropic = await getAnthropic();

  const history: ApiMessage[] = [...opts.messages];
  const produced: ApiMessage[] = [];

  for (let step = 0; step < MAX_AGENT_STEPS; step++) {
    // Streamed rather than created: with a large max_tokens the SDK rejects
    // non-streaming calls whose worst-case duration could exceed 10 minutes.
    // We still consume it as one whole message.
    const response: Anthropic.Message = await anthropic.messages
      .stream({
        model,
        max_tokens: MAX_TOKENS,
        system,
        messages: history,
        ...(tools.length ? { tools } : {}),
      })
      .finalMessage();

    const assistantMsg: ApiMessage = { role: 'assistant', content: response.content };
    history.push(assistantMsg);
    produced.push(assistantMsg);

    for (const block of response.content) {
      if (block.type === 'text' && block.text.trim()) {
        onEvent({ type: 'text', text: block.text });
      }
    }

    const toolUses = response.content.filter(
      (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use'
    );
    if (!toolUses.length) {
      if (response.stop_reason === 'max_tokens') {
        onEvent({
          type: 'error',
          message: `Response hit the ${MAX_TOKENS}-token limit and was cut off.`,
        });
      }
      return produced;
    }

    // A tool call that ran into the token ceiling has truncated JSON, so its
    // arguments are silently incomplete. Reject it with an explicit reason
    // instead of executing garbage and letting the model guess at the failure.
    const truncated = response.stop_reason === 'max_tokens';

    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of toolUses) {
      onEvent({ type: 'tool_start', id: call.id, name: call.name, input: call.input });

      if (truncated) {
        const message =
          `Your response was cut off at the ${MAX_TOKENS}-token limit, so the arguments to ` +
          `${call.name} arrived incomplete and it was not run. Retry with less content in a ` +
          `single call — write a shorter file, or split the work across several calls.`;
        results.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: `Error: ${message}`,
          is_error: true,
        });
        onEvent({ type: 'tool_end', id: call.id, name: call.name, ok: false, summary: message });
        continue;
      }

      try {
        const output = await handleTool(call.name, call.input);
        results.push({ type: 'tool_result', tool_use_id: call.id, content: output });
        onEvent({
          type: 'tool_end',
          id: call.id,
          name: call.name,
          ok: true,
          summary: firstLine(output),
        });
      } catch (err: any) {
        const message = err?.message ?? String(err);
        // Hand the failure back to the model rather than aborting: agents
        // routinely recover from a bad path or a failed command.
        results.push({
          type: 'tool_result',
          tool_use_id: call.id,
          content: `Error: ${message}`,
          is_error: true,
        });
        onEvent({ type: 'tool_end', id: call.id, name: call.name, ok: false, summary: message });
      }
    }

    const resultMsg: ApiMessage = { role: 'user', content: results };
    history.push(resultMsg);
    produced.push(resultMsg);
  }

  onEvent({
    type: 'error',
    message: `Stopped after ${MAX_AGENT_STEPS} tool steps without finishing.`,
  });
  return produced;
}

/** Pull the plain prose out of an assistant message, for chat bubbles. */
export function textOf(message: ApiMessage): string {
  if (typeof message.content === 'string') return message.content;
  return message.content
    .filter((b: any) => b.type === 'text')
    .map((b: any) => b.text)
    .join('\n')
    .trim();
}
