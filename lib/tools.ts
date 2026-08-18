import { SIDECAR_URL } from '../config';
import { loadCapabilities, runCustomTool, saveSkill, saveTool } from './capabilities';
import { post } from './sidecar';
import type { ToolManifest } from './types';

/**
 * The tool registry.
 *
 * Agent Factory picks a subset of these when it creates an agent, which is what
 * makes generated agents flexible: a design agent gets write_file + preview_html,
 * a devops agent gets run_command, a research agent gets fetch_url.
 *
 * Everything except preview rendering executes in the local sidecar.
 */

export type ToolName =
  | 'read_file'
  | 'write_file'
  | 'list_dir'
  | 'run_command'
  | 'fetch_url'
  | 'preview_html'
  | 'write_skill'
  | 'read_skill'
  | 'write_tool';

export type ToolSpec = {
  name: ToolName;
  description: string;
  input_schema: Record<string, any>;
  /** Short label shown in the Factory UI when listing an agent's abilities. */
  blurb: string;
};

export const TOOL_REGISTRY: Record<ToolName, ToolSpec> = {
  read_file: {
    name: 'read_file',
    blurb: 'read files',
    description:
      'Read a UTF-8 text file from disk. Paths may be relative to the workspace directory or absolute.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, relative to workspace or absolute.' },
      },
      required: ['path'],
    },
  },

  write_file: {
    name: 'write_file',
    blurb: 'write files',
    description:
      'Write a UTF-8 text file to disk, creating parent directories as needed. Overwrites any existing file. Paths may be relative to the workspace directory or absolute.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'File path, relative to workspace or absolute.' },
        content: { type: 'string', description: 'Full file contents to write.' },
      },
      required: ['path', 'content'],
    },
  },

  list_dir: {
    name: 'list_dir',
    blurb: 'browse directories',
    description:
      'List the entries of a directory. Defaults to the workspace directory when no path is given.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Directory path. Defaults to the workspace root.' },
      },
    },
  },

  run_command: {
    name: 'run_command',
    blurb: 'run shell commands',
    description:
      'Run a shell command on the user\'s machine and return its stdout, stderr and exit code. Runs in the workspace directory unless cwd is given. Use this for git, npm, python, builds, file operations — anything a terminal can do.',
    input_schema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The shell command to execute.' },
        cwd: { type: 'string', description: 'Working directory. Defaults to the workspace root.' },
      },
      required: ['command'],
    },
  },

  fetch_url: {
    name: 'fetch_url',
    blurb: 'fetch web pages',
    description:
      'Fetch a URL over HTTP and return the response body as text. Not subject to browser CORS restrictions.',
    input_schema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'The absolute URL to fetch.' },
        method: { type: 'string', description: 'HTTP method. Defaults to GET.' },
        headers: { type: 'object', description: 'Optional request headers.' },
        body: { type: 'string', description: 'Optional request body.' },
      },
      required: ['url'],
    },
  },

  write_skill: {
    name: 'write_skill',
    blurb: 'write its own skills',
    description:
      'Save a skill: durable instructions for your future self, stored in your folder and loaded into your prompt every session. Use this when you learn something worth keeping — a convention the user prefers, a technique that worked, a checklist, a house style. Writing a skill with an existing name replaces it. Skills are how you improve over time; a fact worth remembering next session belongs here, not in the conversation.',
    input_schema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Short title, e.g. "Brand voice" or "Deploy checklist".' },
        description: {
          type: 'string',
          description: 'One line on when this skill applies. Shown in the catalogue.',
        },
        body: {
          type: 'string',
          description:
            'The skill itself, in markdown. Write it as instructions to yourself. Be concrete and include examples over generalities.',
        },
      },
      required: ['name', 'description', 'body'],
    },
  },

  read_skill: {
    name: 'read_skill',
    blurb: 'load its own skills',
    description:
      'Load the full text of one of your skills by slug. Only needed for skills your prompt lists as "not loaded" — everything else is already in front of you.',
    input_schema: {
      type: 'object',
      properties: { slug: { type: 'string', description: 'The skill slug to load.' } },
      required: ['slug'],
    },
  },

  write_tool: {
    name: 'write_tool',
    blurb: 'build its own tools',
    description:
      "Define a new tool for yourself. You give it a name, a JSON Schema for its arguments, and a script that implements it; from your next message onward it appears alongside your built-in tools and you call it the same way. Use this to turn any repeated multi-step task into one reliable call.\n\nThe script contract: your arguments arrive as a single JSON object on stdin, and whatever you print to stdout becomes the tool's result. Exit non-zero to signal failure — stderr is returned to you as the error. The script runs in your workspace directory. Writing a tool with an existing name replaces it, which is how you fix a broken one.",
    input_schema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'lower_snake_case, starts with a letter. This is what you will call it by.',
        },
        description: {
          type: 'string',
          description:
            'What the tool does and when to use it. Write this for your future self, who will only see this line when deciding whether to call it.',
        },
        input_schema: {
          type: 'object',
          description:
            'JSON Schema for the arguments, e.g. {"type":"object","properties":{"path":{"type":"string"}},"required":["path"]}.',
        },
        runtime: {
          type: 'string',
          enum: ['node', 'python'],
          description: 'Which interpreter runs the script. Defaults to node.',
        },
        code: {
          type: 'string',
          description:
            'The full implementation. Read the JSON arguments from stdin, print the result to stdout. Keep it self-contained — only use libraries you know are installed.',
        },
      },
      required: ['name', 'description', 'input_schema', 'code'],
    },
  },

  preview_html: {
    name: 'preview_html',
    blurb: 'render live HTML previews',
    description:
      'Render HTML in the live preview pane next to the terminal, so the user can see it immediately. Pass `path` to preview a file you already wrote (relative CSS/JS/images will resolve correctly), or `html` to preview markup inline. Call this every time you produce or update a visual result.',
    input_schema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Path of an HTML file to preview.' },
        html: { type: 'string', description: 'Raw HTML to preview, if not previewing a file.' },
        title: { type: 'string', description: 'Short label for the preview pane.' },
      },
    },
  },
};

export const ALL_TOOL_NAMES = Object.keys(TOOL_REGISTRY) as ToolName[];

export const isBuiltinTool = (name: string): name is ToolName => name in TOOL_REGISTRY;

/**
 * Build the tools payload for a turn: the built-ins this agent was granted,
 * plus every tool it has defined for itself. Agent-defined tools are handed to
 * the model exactly like built-ins — same schema shape, same call convention.
 */
export function toolsForApi(names: ToolName[], custom: ToolManifest[] = []) {
  const builtins = names
    .filter((n) => TOOL_REGISTRY[n])
    .map((n) => {
      const { name, description, input_schema } = TOOL_REGISTRY[n];
      return { name, description, input_schema };
    });

  const granted = new Set(names);
  const defined = custom
    // A custom tool shadowing a granted built-in would make the payload
    // ambiguous; the built-in wins.
    .filter((t) => !granted.has(t.name as ToolName))
    .map((t) => ({ name: t.name, description: t.description, input_schema: t.input_schema }));

  return [...builtins, ...defined];
}

/** Side effects and identity the tool layer needs from the UI. */
export type ToolContext = {
  /** Whose workspace, skills and tools this call resolves against. */
  agentId: string;
  onPreview: (preview: { url: string; title: string }) => void;
  /** Called when the agent changes its own toolset, so the UI can refresh. */
  onCapabilitiesChanged?: () => void;
};

/**
 * Execute one tool call. Returns the string fed back to the model as the
 * tool_result. Throwing here is fine — the loop converts it into an error
 * result so the agent can recover rather than crashing the turn.
 */
export async function executeTool(
  name: string,
  input: any,
  ctx: ToolContext
): Promise<string> {
  const sidecar = (route: string, payload: Record<string, unknown>) =>
    post(route, { ...payload, agentId: ctx.agentId });

  switch (name) {
    case 'read_file': {
      const { content, path } = await sidecar('/fs/read', { path: input.path });
      return `# ${path}\n${content}`;
    }

    case 'write_file': {
      const { path, bytes } = await sidecar('/fs/write', {
        path: input.path,
        content: input.content,
      });
      return `Wrote ${bytes} bytes to ${path}`;
    }

    case 'list_dir': {
      const { path, entries } = await sidecar('/fs/list', { path: input.path });
      if (!entries.length) return `${path} is empty`;
      const lines = entries.map(
        (e: any) => `${e.type === 'dir' ? 'd' : '-'} ${e.name}${e.type === 'dir' ? '/' : ''}`
      );
      return `# ${path}\n${lines.join('\n')}`;
    }

    case 'run_command': {
      const { stdout, stderr, code } = await sidecar('/exec', {
        command: input.command,
        cwd: input.cwd,
      });
      const parts = [`exit code: ${code}`];
      if (stdout?.trim()) parts.push(`stdout:\n${stdout.trim()}`);
      if (stderr?.trim()) parts.push(`stderr:\n${stderr.trim()}`);
      if (!stdout?.trim() && !stderr?.trim()) parts.push('(no output)');
      return parts.join('\n');
    }

    case 'fetch_url': {
      const { status, body } = await sidecar('/fetch', {
        url: input.url,
        method: input.method,
        headers: input.headers,
        body: input.body,
      });
      return `HTTP ${status}\n${body}`;
    }

    case 'preview_html': {
      if (!input.path && !input.html) throw new Error('preview_html needs either `path` or `html`.');
      const { url, path } = await sidecar('/preview', {
        path: input.path,
        html: input.html,
      });
      const absolute = url.startsWith('http') ? url : `${SIDECAR_URL}${url}`;
      ctx.onPreview({ url: absolute, title: input.title || path || 'Preview' });
      return `Preview is now live in the preview pane (${absolute}). The user can see it.`;
    }

    case 'write_skill': {
      const { slug, chars } = await saveSkill(ctx.agentId, {
        name: input.name,
        description: input.description,
        body: input.body,
      });
      return `Saved skill "${input.name}" (${chars} chars) as ${slug}.md. It will be loaded into your prompt from now on.`;
    }

    case 'read_skill': {
      const { skills } = await loadCapabilities(ctx.agentId);
      const found = skills.find((s) => s.slug === input.slug || s.name === input.slug);
      if (!found) {
        const available = skills.map((s) => s.slug).join(', ') || 'none';
        throw new Error(`No skill "${input.slug}". Available: ${available}.`);
      }
      return `# ${found.name}\n${found.description}\n\n${found.body}`;
    }

    case 'write_tool': {
      const saved = await saveTool(ctx.agentId, {
        name: input.name,
        description: input.description,
        input_schema: input.input_schema,
        runtime: input.runtime,
        code: input.code,
      });
      ctx.onCapabilitiesChanged?.();
      return `Defined tool "${saved.name}" (${saved.runtime}, ${saved.entry}). It is now one of your tools — you can call it from your next message onward.`;
    }

    default: {
      // Not a built-in, so it must be one this agent defined for itself.
      const { code, stdout, stderr } = await runCustomTool(ctx.agentId, name, input);
      if (code !== 0) {
        throw new Error(
          `Tool "${name}" exited with code ${code}.${stderr.trim() ? `\n${stderr.trim()}` : ''}` +
            `\nFix it by calling write_tool with the same name.`
        );
      }
      const out = stdout.trim();
      // stderr on success is normal for scripts that log progress; surface it
      // so the agent can see warnings without treating them as failure.
      return (out || '(tool produced no output)') + (stderr.trim() ? `\n\n[stderr]\n${stderr.trim()}` : '');
    }
  }
}
