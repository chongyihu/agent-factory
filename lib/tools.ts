import { SIDECAR_URL } from '../config';
import { post } from './sidecar';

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
  | 'preview_html';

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

/** Convert selected registry entries into the Anthropic tools payload. */
export function toolsForApi(names: ToolName[]) {
  return names
    .filter((n) => TOOL_REGISTRY[n])
    .map((n) => {
      const { name, description, input_schema } = TOOL_REGISTRY[n];
      return { name, description, input_schema };
    });
}

/** Side effects and identity the tool layer needs from the UI. */
export type ToolContext = {
  /** Whose workspace relative paths resolve against. */
  agentId: string;
  onPreview: (preview: { url: string; title: string }) => void;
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

    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}
