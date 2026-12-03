export interface WorkflowFileEntry {
  name: string;
  relativePath: string;
}

export interface WorkflowYamlResult {
  relativePath: string;
  content: string;
  truncated: boolean;
  matchedBy: 'name' | 'stem' | 'picked' | 'fallback';
}

const WORKFLOWS_DIR = '.github/workflows';

function yamlWorkflowName(content: string): string | null {
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    // Top-level keys only — skip indented lines (job/step `name:`).
    if (/^\s/.test(line)) continue;
    const match = /^name:\s*(.+)$/i.exec(trimmed);
    if (!match) continue;
    let value = match[1].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value || null;
  }
  return null;
}

function stem(fileName: string): string {
  return fileName.replace(/\.(ya?ml)$/i, '');
}

export async function listWorkflowFiles(
  listDir: (
    relativePath?: string,
  ) => Promise<Array<{ name: string; path: string; kind: 'file' | 'dir' }>>,
): Promise<WorkflowFileEntry[]> {
  const entries = await listDir(WORKFLOWS_DIR);
  return entries
    .filter((entry) => entry.kind === 'file' && /\.ya?ml$/i.test(entry.name))
    .map((entry) => ({
      name: entry.name,
      relativePath: entry.path.replace(/\\/g, '/'),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function loadWorkflowYaml(options: {
  workflowName: string | null | undefined;
  preferredPath?: string | null;
  listDir: (
    relativePath?: string,
  ) => Promise<Array<{ name: string; path: string; kind: 'file' | 'dir' }>>;
  readFile: (
    relativePath: string,
  ) => Promise<{ content: string; truncated: boolean; binary: boolean } | null>;
}): Promise<WorkflowYamlResult | null> {
  const files = await listWorkflowFiles(options.listDir);
  if (files.length === 0) return null;

  const preferred = options.preferredPath?.replace(/\\/g, '/');
  if (preferred) {
    const hit = files.find((file) => file.relativePath === preferred);
    if (hit) {
      const read = await options.readFile(hit.relativePath);
      if (read && !read.binary) {
        return {
          relativePath: hit.relativePath,
          content: read.content,
          truncated: read.truncated,
          matchedBy: 'picked',
        };
      }
    }
  }

  const target = options.workflowName?.trim().toLowerCase() ?? '';
  if (target) {
    const byStem = files.find(
      (file) => stem(file.name).toLowerCase() === target,
    );
    if (byStem) {
      const read = await options.readFile(byStem.relativePath);
      if (read && !read.binary) {
        return {
          relativePath: byStem.relativePath,
          content: read.content,
          truncated: read.truncated,
          matchedBy: 'stem',
        };
      }
    }

    for (const file of files) {
      const read = await options.readFile(file.relativePath);
      if (!read || read.binary) continue;
      const declared = yamlWorkflowName(read.content);
      if (declared && declared.toLowerCase() === target) {
        return {
          relativePath: file.relativePath,
          content: read.content,
          truncated: read.truncated,
          matchedBy: 'name',
        };
      }
    }
  }

  const fallback = files[0];
  const read = await options.readFile(fallback.relativePath);
  if (!read || read.binary) return null;
  return {
    relativePath: fallback.relativePath,
    content: read.content,
    truncated: read.truncated,
    matchedBy: 'fallback',
  };
}

export function filterCiRuns<
  T extends {
    workflow: string;
    status: string;
    conclusion?: string | null;
  },
>(runs: T[], filters: { workflow?: string; status?: string }): T[] {
  const workflow = filters.workflow?.trim().toLowerCase() ?? '';
  const status = filters.status?.trim().toLowerCase() ?? '';
  return runs.filter((run) => {
    if (workflow && !run.workflow.toLowerCase().includes(workflow)) {
      return false;
    }
    if (!status) return true;
    if (status === 'failure') {
      return run.conclusion === 'failure' || run.conclusion === 'timed_out';
    }
    if (status === 'success') {
      return run.conclusion === 'success';
    }
    if (status === 'in_progress') {
      return (
        run.status === 'in_progress' ||
        run.status === 'queued' ||
        run.status === 'pending' ||
        run.status === 'waiting'
      );
    }
    if (status === 'completed') {
      return run.status === 'completed';
    }
    return (
      run.status.toLowerCase() === status ||
      (run.conclusion ?? '').toLowerCase() === status
    );
  });
}
