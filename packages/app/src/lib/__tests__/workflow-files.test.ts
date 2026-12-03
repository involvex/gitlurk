import { describe, expect, test } from 'bun:test';
import { filterCiRuns, loadWorkflowYaml } from '../workflow-files';

describe('filterCiRuns', () => {
  const runs = [
    {
      workflow: 'CI',
      status: 'completed',
      conclusion: 'success' as string | null,
    },
    {
      workflow: 'Release Windows',
      status: 'completed',
      conclusion: 'failure' as string | null,
    },
    {
      workflow: 'CI',
      status: 'in_progress',
      conclusion: null as string | null,
    },
  ];

  test('filters by workflow substring', () => {
    expect(filterCiRuns(runs, { workflow: 'release' })).toHaveLength(1);
  });

  test('filters failures', () => {
    expect(filterCiRuns(runs, { status: 'failure' })).toEqual([runs[1]]);
  });

  test('filters in-progress', () => {
    expect(filterCiRuns(runs, { status: 'in_progress' })).toEqual([runs[2]]);
  });
});

describe('loadWorkflowYaml', () => {
  test('matches name: field in YAML', async () => {
    const result = await loadWorkflowYaml({
      workflowName: 'Release Windows',
      listDir: async () => [
        {
          name: 'release-windows.yml',
          path: '.github/workflows/release-windows.yml',
          kind: 'file',
        },
        {
          name: 'ci.yml',
          path: '.github/workflows/ci.yml',
          kind: 'file',
        },
      ],
      readFile: async (relativePath) => {
        if (relativePath.endsWith('release-windows.yml')) {
          return {
            content: 'name: Release Windows\non: push\n',
            truncated: false,
            binary: false,
          };
        }
        return {
          content: 'name: CI\non: push\n',
          truncated: false,
          binary: false,
        };
      },
    });
    expect(result?.relativePath).toBe('.github/workflows/release-windows.yml');
    expect(result?.matchedBy).toBe('name');
    expect(result?.content).toContain('Release Windows');
  });

  test('finds name: after other top-level keys', async () => {
    const result = await loadWorkflowYaml({
      workflowName: 'My Pipeline',
      listDir: async () => [
        {
          name: 'build.yml',
          path: '.github/workflows/build.yml',
          kind: 'file',
        },
      ],
      readFile: async () => ({
        content:
          'on: push\nname: My Pipeline\njobs:\n  build:\n    name: Build\n',
        truncated: false,
        binary: false,
      }),
    });
    expect(result?.matchedBy).toBe('name');
    expect(result?.content).toContain('name: My Pipeline');
  });

  test('falls back with matchedBy fallback', async () => {
    const result = await loadWorkflowYaml({
      workflowName: 'missing',
      listDir: async () => [
        {
          name: 'ci.yml',
          path: '.github/workflows/ci.yml',
          kind: 'file',
        },
      ],
      readFile: async () => ({
        content: 'name: CI\non: push\n',
        truncated: false,
        binary: false,
      }),
    });
    expect(result?.matchedBy).toBe('fallback');
  });
});
