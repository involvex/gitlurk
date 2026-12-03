import type { GitLurkPluginApi, PluginContext } from '@gitlurk/plugin-sdk';

type Handler = (ctx: PluginContext) => void | Promise<void>;

function createRuntimeApi(
  handlers: Map<string, Handler>,
  messages: string[],
): GitLurkPluginApi {
  return {
    git: {
      async status(repoPath) {
        void repoPath;
        return {
          branch: 'main',
          staged: [],
          unstaged: [],
          untracked: [],
        };
      },
    },
    ui: {
      toast(message) {
        messages.push(message);
      },
    },
    commands: {
      register(id, handler) {
        handlers.set(id, handler);
      },
    },
  };
}

export default function activate(pluginApi: GitLurkPluginApi) {
  pluginApi.commands.register('hello.say', async (ctx) => {
    const status = await pluginApi.git.status(ctx.repoPath);
    pluginApi.ui.toast(`Hello from example.hello — branch: ${status.branch}`);
  });
}

async function readRequestLine(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    if (Buffer.concat(chunks).includes(0x0a)) break;
  }
  return Buffer.concat(chunks).toString('utf8').trim();
}

// CLI entry for plugin host (JSON line on stdin).
if (import.meta.main) {
  const handlers = new Map<string, Handler>();
  const messages: string[] = [];
  const api = createRuntimeApi(handlers, messages);
  activate(api);

  try {
    const line = await readRequestLine();
    if (!line) {
      console.log(JSON.stringify({ ok: false, error: 'Empty plugin request' }));
      process.exit(1);
    }
    const request = JSON.parse(line) as {
      method?: string;
      params?: { repoPath?: string };
    };
    const method = request.method?.trim() ?? '';
    const handler = handlers.get(method);
    if (!handler) {
      console.log(
        JSON.stringify({ ok: false, error: `Unknown method: ${method}` }),
      );
      process.exit(1);
    }
    await handler({
      repoPath: request.params?.repoPath?.trim() || process.cwd(),
    });
    console.log(
      JSON.stringify({
        ok: true,
        method,
        message: messages.at(-1) ?? `Ran ${method}`,
      }),
    );
  } catch (error) {
    console.log(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    process.exit(1);
  }
}
