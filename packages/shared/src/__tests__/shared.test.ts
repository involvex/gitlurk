import { describe, expect, test } from 'bun:test';
import {
  parseAppUrl,
  buildOpenRepoUrl,
  parseGitHubRemoteUrl,
  parseGitHubPullUrl,
} from '../protocol/parse-app-url.js';
import {
  validateRepoPath,
  PathValidationError,
} from '../security/path-validator.js';
import {
  defaultExternalTools,
  menuItemsForTools,
  resetBuiltinTools,
  substitutePlaceholders,
  toWslPath,
  toolsForTarget,
} from '../external-tools.js';
import {
  diffMergePresets,
  findDiffMergePreset,
} from '../diff-merge-presets.js';
import type { IpcChannel, IpcChannels, IpcResponses } from '../ipc/channels.js';

describe('parseAppUrl', () => {
  test('parses openRepo for github.com', () => {
    const action = parseAppUrl(
      'gitlurk://openRepo/https://github.com/owner/repo',
    );
    expect(action).toEqual({
      type: 'openRepo',
      url: 'https://github.com/owner/repo',
      branch: undefined,
    });
  });

  test('rejects non-github hosts', () => {
    const action = parseAppUrl(
      'gitlurk://openRepo/https://gitlab.com/owner/repo',
    );
    expect(action.type).toBe('unknown');
  });

  test('buildOpenRepoUrl roundtrip', () => {
    const url = buildOpenRepoUrl('https://github.com/a/b', 'main');
    const action = parseAppUrl(url);
    expect(action.type).toBe('openRepo');
    if (action.type === 'openRepo') {
      expect(action.url).toBe('https://github.com/a/b');
      expect(action.branch).toBe('main');
    }
  });

  test('parses percent-encoded payload', () => {
    const action = parseAppUrl(
      'gitlurk://openRepo/https%3A%2F%2Fgithub.com%2Fanomalyco%2Fblood.git',
    );
    expect(action).toEqual({
      type: 'openRepo',
      url: 'https://github.com/anomalyco/blood.git',
      branch: undefined,
    });
  });

  test('parses double-encoded payload', () => {
    const action = parseAppUrl(
      'gitlurk://openRepo/https%253A%252F%252Fgithub.com%252Fowner%252Frepo',
    );
    expect(action).toEqual({
      type: 'openRepo',
      url: 'https://github.com/owner/repo',
      branch: undefined,
    });
  });

  test('parses percent-encoded clone payload', () => {
    const action = parseAppUrl(
      'gitlurk://cloneRepo/https%3A%2F%2Fgithub.com%2Fanomalyco%2Fblood.git',
    );
    expect(action).toEqual({
      type: 'clone',
      url: 'https://github.com/anomalyco/blood.git',
    });
  });

  test('parses percent-encoded local repo path', () => {
    const action = parseAppUrl(
      'gitlurk://openLocalRepo/D%3A%5Crepos%5Cmy%20repo',
    );
    expect(action).toEqual({
      type: 'openLocalRepo',
      path: 'D:\\repos\\my repo',
      branch: undefined,
    });
  });

  test('rejects percent-encoded non-github host', () => {
    const action = parseAppUrl(
      'gitlurk://openRepo/https%3A%2F%2Fevil.example%2Fowner%2Frepo',
    );
    expect(action.type).toBe('unknown');
  });
});

describe('parseGitHubRemoteUrl', () => {
  test('parses https url with .git suffix', () => {
    expect(parseGitHubRemoteUrl('https://github.com/owner/repo.git')).toEqual({
      owner: 'owner',
      repo: 'repo',
    });
  });

  test('parses https url without .git suffix', () => {
    expect(parseGitHubRemoteUrl('https://github.com/owner/repo')).toEqual({
      owner: 'owner',
      repo: 'repo',
    });
  });

  test('parses ssh url', () => {
    expect(parseGitHubRemoteUrl('git@github.com:owner/repo.git')).toEqual({
      owner: 'owner',
      repo: 'repo',
    });
  });

  test('parses owner/repo shorthand', () => {
    expect(parseGitHubRemoteUrl('owner/repo')).toEqual({
      owner: 'owner',
      repo: 'repo',
    });
  });

  test('rejects non-github urls and garbage', () => {
    expect(parseGitHubRemoteUrl('https://gitlab.com/owner/repo')).toBeNull();
    expect(parseGitHubRemoteUrl('not a url')).toBeNull();
    expect(parseGitHubRemoteUrl('')).toBeNull();
  });
});

describe('parseGitHubPullUrl', () => {
  test('parses pull request html url', () => {
    expect(parseGitHubPullUrl('https://github.com/owner/repo/pull/42')).toEqual(
      {
        owner: 'owner',
        repo: 'repo',
        number: 42,
      },
    );
  });

  test('parses pull url with trailing path', () => {
    expect(
      parseGitHubPullUrl('https://github.com/owner/repo/pull/7/files'),
    ).toEqual({
      owner: 'owner',
      repo: 'repo',
      number: 7,
    });
  });

  test('rejects non-pull urls', () => {
    expect(
      parseGitHubPullUrl('https://github.com/owner/repo/issues/1'),
    ).toBeNull();
    expect(
      parseGitHubPullUrl('https://gitlab.com/owner/repo/pull/1'),
    ).toBeNull();
  });
});

describe('validateRepoPath', () => {
  test('accepts normal paths', () => {
    const result = validateRepoPath('C:\\Users\\dev\\projects\\repo');
    expect(result).toContain('repo');
  });

  test('rejects empty path', () => {
    expect(() => validateRepoPath('')).toThrow(PathValidationError);
  });
});

describe('external tools', () => {
  test('toWslPath converts drive paths', () => {
    expect(toWslPath('C:\\Users\\a\\repo')).toBe('/mnt/c/Users/a/repo');
    expect(toWslPath('D:/foo/bar')).toBe('/mnt/d/foo/bar');
  });

  test('substitutePlaceholders replaces all tokens', () => {
    expect(
      substitutePlaceholders('{path}|{dir}|{fileName}|{wslPath}', {
        path: 'D:\\r\\f.txt',
        dir: 'D:\\r',
        fileName: 'f.txt',
        wslPath: '/mnt/d/r/f.txt',
      }),
    ).toBe('D:\\r\\f.txt|D:\\r|f.txt|/mnt/d/r/f.txt');
  });

  test('toolsForTarget filters enabled tools', () => {
    const tools = defaultExternalTools();
    tools.find((t) => t.id === 'vscode')!.enabled = true;
    tools.find((t) => t.id === 'grok-build')!.enabled = true;
    tools.find((t) => t.id === 'origin-wsl')!.enabled = true;
    tools.find((t) => t.id === 'vscode')!.enabled = false;
    const repo = toolsForTarget(tools, 'repo');
    expect(repo.some((t) => t.id === 'vscode')).toBe(false);
    expect(repo.some((t) => t.id === 'grok-build')).toBe(true);
    expect(repo.some((t) => t.id === 'origin-wsl')).toBe(true);
    const file = toolsForTarget(tools, 'file');
    expect(file.some((t) => t.id === 'origin-wsl')).toBe(false);
  });

  test('resetBuiltinTools keeps customs', () => {
    const custom = {
      id: 'custom-1',
      label: 'Open in Foo',
      enabled: true,
      targets: ['repo' as const],
      kind: 'native' as const,
      command: 'foo',
      args: ['{path}'],
      builtin: false,
    };
    const tools = defaultExternalTools();
    tools.find((t) => t.id === 'vscode')!.enabled = true;
    const reset = resetBuiltinTools([...tools, custom]);
    expect(reset.find((t) => t.id === 'vscode')?.enabled).toBe(false);
    expect(reset.some((t) => t.id === 'custom-1')).toBe(true);
  });

  test('menuItemsForTools prefixes ids', () => {
    const tools = defaultExternalTools().map((t) => ({ ...t, enabled: true }));
    const items = menuItemsForTools(tools, 'file');
    expect(items.every((i) => i.id.startsWith('tool:'))).toBe(true);
    expect(items.length).toBeGreaterThan(0);
  });
});

describe('diff/merge presets', () => {
  test('lists known presets with git config keys', () => {
    const presets = diffMergePresets();
    expect(presets.length).toBeGreaterThanOrEqual(4);
    for (const preset of presets) {
      expect(preset.gitConfig.some((e) => e.key === 'diff.tool')).toBe(true);
      expect(preset.gitConfig.some((e) => e.key === 'merge.tool')).toBe(true);
      expect(
        preset.gitConfig.every(
          (e) =>
            !e.value.includes('{path}') &&
            !e.value.includes('{wslPath}') &&
            !e.value.includes('{dir}') &&
            !e.value.includes('{fileName}'),
        ),
      ).toBe(true);
      const cmd = preset.gitConfig.find((e) => e.key.endsWith('.cmd'));
      expect(
        cmd?.value.includes('$LOCAL') || cmd?.value.includes('$REMOTE'),
      ).toBe(true);
    }
  });

  test('findDiffMergePreset returns vscode with external tool link', () => {
    const vscode = findDiffMergePreset('vscode');
    expect(vscode?.externalToolId).toBe('vscode');
    expect(findDiffMergePreset('nope')).toBeUndefined();
  });
});

describe('git fixup channel', () => {
  test('declares commit-fixup request/response shapes', () => {
    const channel: IpcChannel = 'git:commit-fixup';
    expect(channel).toBe('git:commit-fixup');
    const req = {
      path: 'D:/repos/demo',
      sha: 'abcdef1',
    } satisfies IpcChannels['git:commit-fixup'];
    const res = { hash: 'fedcba9' } satisfies IpcResponses['git:commit-fixup'];
    expect(req.sha).toHaveLength(7);
    expect(res.hash).toBeTruthy();
  });
});

describe('git per-file history channels', () => {
  test('declares optional file on log and show', () => {
    const logReq = {
      path: 'D:/repos/demo',
      limit: 80,
      file: 'src/app.ts',
    } satisfies IpcChannels['git:log'];
    const showReq = {
      path: 'D:/repos/demo',
      sha: 'abcdef12',
      file: 'src/app.ts',
    } satisfies IpcChannels['git:show'];
    expect(logReq.file).toBe('src/app.ts');
    expect(showReq.file).toBe('src/app.ts');
  });
});

describe('git all-branches log channels', () => {
  test('declares allBranches request and structured refs', () => {
    const logReq = {
      path: 'D:/repos/demo',
      limit: 80,
      allBranches: true,
    } satisfies IpcChannels['git:log'];
    const logRes = {
      entries: [
        {
          sha: '87b379708f76f052fcc7cefb5db16fba6de8479c',
          subject: 'Merge merged-feat',
          author: 'Graph Tester',
          date: '2026-12-30',
          graph: '*   >',
          refs: [
            { name: 'main', kind: 'head' },
            { name: 'v1.0', kind: 'tag' },
            { name: 'origin/main', kind: 'remote' },
          ],
        },
      ],
    } satisfies IpcResponses['git:log'];
    expect(logReq.allBranches).toBe(true);
    expect(logRes.entries[0]?.refs?.[0]?.kind).toBe('head');
  });
});

describe('git branch cleanup channels', () => {
  test('declares cleanup candidates and delete shapes', () => {
    const candidatesReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:branch-cleanup-candidates'];
    const candidatesRes = {
      current: 'main',
      merged: ['feat/done'],
      stale: ['feat/gone'],
    } satisfies IpcResponses['git:branch-cleanup-candidates'];
    const deleteReq = {
      path: 'D:/repos/demo',
      name: 'feat/done',
      force: false,
    } satisfies IpcChannels['git:branch-delete'];
    expect(candidatesReq.path).toBeTruthy();
    expect(candidatesRes.merged).toContain('feat/done');
    expect(deleteReq.force).toBe(false);
  });
});

describe('git worktree channels', () => {
  test('declares worktree list/add/remove shapes', () => {
    const listReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:worktree-list'];
    const listRes = {
      worktrees: [
        {
          path: 'D:/repos/demo',
          head: 'abcdef0123456789abcdef0123456789abcdef01',
          branch: 'main',
          bare: false,
          detached: false,
          locked: false,
          prunable: false,
        },
      ],
    } satisfies IpcResponses['git:worktree-list'];
    const addReq = {
      path: 'D:/repos/demo',
      worktreePath: 'D:/repos/demo-feature',
      branch: 'main',
      newBranch: 'feature/x',
    } satisfies IpcChannels['git:worktree-add'];
    const removeReq = {
      path: 'D:/repos/demo',
      worktreePath: 'D:/repos/demo-feature',
      force: false,
    } satisfies IpcChannels['git:worktree-remove'];
    expect(listReq.path).toBeTruthy();
    expect(listRes.worktrees[0]?.branch).toBe('main');
    expect(addReq.newBranch).toBe('feature/x');
    expect(removeReq.force).toBe(false);
  });
});

describe('git reflog channels', () => {
  test('declares reflog list and undo shapes', () => {
    const listReq = {
      path: 'D:/repos/demo',
      limit: 40,
    } satisfies IpcChannels['git:reflog'];
    const listRes = {
      entries: [
        {
          sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
          selector: 'HEAD@{0}',
          subject: 'commit: Latest',
          relativeTime: '2 hours ago',
        },
        {
          sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
          selector: 'HEAD@{1}',
          subject: 'commit (amend): Previous',
          relativeTime: '1 day ago',
        },
      ],
    } satisfies IpcResponses['git:reflog'];
    const undoReq = {
      path: 'D:/repos/demo',
      sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    } satisfies IpcChannels['git:reflog-undo'];
    expect(listReq.limit).toBe(40);
    expect(listRes.entries[0]?.selector).toBe('HEAD@{0}');
    expect(undoReq.sha.startsWith('bbbb')).toBe(true);
  });
});

describe('git branch rename and remote management channels', () => {
  test('declares rename and remote list/remove/set-url shapes', () => {
    const renameReq = {
      path: 'D:/repos/demo',
      oldName: 'feature/old',
      newName: 'feature/new',
    } satisfies IpcChannels['git:branch-rename'];
    const renameRes = {
      name: 'feature/new',
    } satisfies IpcResponses['git:branch-rename'];
    const listReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:remote-list'];
    const listRes = {
      remotes: [
        {
          name: 'origin',
          fetchUrl: 'https://github.com/acme/demo.git',
          pushUrl: 'https://github.com/acme/demo.git',
        },
      ],
    } satisfies IpcResponses['git:remote-list'];
    const removeReq = {
      path: 'D:/repos/demo',
      name: 'upstream',
    } satisfies IpcChannels['git:remote-remove'];
    const setUrlReq = {
      path: 'D:/repos/demo',
      name: 'origin',
      url: 'https://github.com/acme/demo.git',
    } satisfies IpcChannels['git:remote-set-url'];
    expect(renameReq.oldName).toBe('feature/old');
    expect(renameRes.name).toBe('feature/new');
    expect(listReq.path).toBeTruthy();
    expect(listRes.remotes[0]?.name).toBe('origin');
    expect(removeReq.name).toBe('upstream');
    expect(setUrlReq.url).toContain('github.com');
  });
});

describe('git submodule channels', () => {
  test('declares submodule status/init/update shapes', () => {
    const statusReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:submodule-status'];
    const statusRes = {
      submodules: [
        {
          path: 'vendor/lib',
          sha: 'abcdef0123456789abcdef0123456789abcdef01',
          state: 'uninitialized',
          describe: null,
        },
        {
          path: 'vendor/ok',
          sha: '1234567890abcdef1234567890abcdef12345678',
          state: 'ok',
          describe: 'v1.0.0',
        },
      ],
    } satisfies IpcResponses['git:submodule-status'];
    const initReq = {
      path: 'D:/repos/demo',
      submodulePath: 'vendor/lib',
    } satisfies IpcChannels['git:submodule-init'];
    const updateReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:submodule-update'];
    expect(statusReq.path).toBeTruthy();
    expect(statusRes.submodules[0]?.state).toBe('uninitialized');
    expect(initReq.submodulePath).toBe('vendor/lib');
    expect(updateReq.path).toBeTruthy();
  });
});

describe('git lfs channels', () => {
  test('declares lfs status/install/track shapes', () => {
    const statusReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:lfs-status'];
    const statusRes = {
      installed: true,
      version: 'git-lfs/3.4.0',
      patterns: ['*.psd', '*.zip'],
      files: [{ path: 'assets/hero.psd' }],
    } satisfies IpcResponses['git:lfs-status'];
    const installReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:lfs-install'];
    const trackReq = {
      path: 'D:/repos/demo',
      pattern: '*.psd',
    } satisfies IpcChannels['git:lfs-track'];
    expect(statusReq.path).toBeTruthy();
    expect(statusRes.installed).toBe(true);
    expect(statusRes.patterns).toContain('*.psd');
    expect(installReq.path).toBeTruthy();
    expect(trackReq.pattern).toBe('*.psd');
  });
});

describe('ai help and pr description channels', () => {
  test('declares git-help and generate-pr-description shapes', () => {
    const helpReq = {
      question: 'What does git rebase --onto do?',
    } satisfies IpcChannels['ai:git-help'];
    const helpRes = {
      answer: 'It replays commits onto a new base.',
    } satisfies IpcResponses['ai:git-help'];
    const prReq = {
      path: 'D:/repos/demo',
      base: 'main',
      head: 'feature/x',
    } satisfies IpcChannels['ai:generate-pr-description'];
    const prRes = {
      description: '## Summary\n- Add feature x',
    } satisfies IpcResponses['ai:generate-pr-description'];
    expect(helpReq.question.length).toBeGreaterThan(0);
    expect(helpRes.answer.length).toBeGreaterThan(0);
    expect(prReq.base).toBe('main');
    expect(prRes.description).toContain('Summary');
  });
});

describe('git compare channel', () => {
  test('declares compare request and ahead/behind response shapes', () => {
    const req = {
      path: 'D:/repos/demo',
      base: 'main',
      head: 'feature/x',
    } satisfies IpcChannels['git:compare'];
    const res = {
      patch: 'diff --git a/a b/a\n',
      isBinary: false,
      ahead: 2,
      behind: 1,
    } satisfies IpcResponses['git:compare'];
    expect(req.base).toBe('main');
    expect(res.ahead).toBe(2);
  });
});

describe('git blame channel', () => {
  test('declares blame request and line response shapes', () => {
    const req = {
      path: 'D:/repos/demo',
      file: 'src/app.ts',
      rev: 'HEAD',
    } satisfies IpcChannels['git:blame'];
    const res = {
      lines: [
        {
          sha: 'abcdef0123456789abcdef0123456789abcdef01',
          author: 'Ada',
          authorTime: 1700000000,
          summary: 'Init',
          content: 'export {};',
          lineNumber: 1,
        },
      ],
    } satisfies IpcResponses['git:blame'];
    expect(req.file).toBe('src/app.ts');
    expect(res.lines[0]?.lineNumber).toBe(1);
  });
});

describe('git merge/rebase channels', () => {
  test('declares merge, rebase, abort, and in-progress shapes', () => {
    const mergeReq = {
      path: 'D:/repos/demo',
      branch: 'feature/x',
    } satisfies IpcChannels['git:merge'];
    const rebaseReq = {
      path: 'D:/repos/demo',
      branch: 'main',
    } satisfies IpcChannels['git:rebase'];
    const abortReq = {
      path: 'D:/repos/demo',
    } satisfies IpcChannels['git:abort'];
    const inProgressRes = {
      kind: 'merge',
    } satisfies IpcResponses['git:in-progress'];
    expect(mergeReq.branch).toBe('feature/x');
    expect(rebaseReq.branch).toBe('main');
    expect(abortReq.path).toBeTruthy();
    expect(inProgressRes.kind).toBe('merge');
  });
});

describe('github PR lifecycle channels', () => {
  test('declares merge-pr and update-pr request/response shapes', () => {
    const mergeChannel: IpcChannel = 'github:merge-pr';
    const updateChannel: IpcChannel = 'github:update-pr';
    expect(mergeChannel).toBe('github:merge-pr');
    expect(updateChannel).toBe('github:update-pr');

    const mergeReq = {
      owner: 'o',
      repo: 'r',
      number: 1,
      mergeMethod: 'squash',
      commitTitle: 'title',
      commitMessage: 'body',
      sha: 'abc',
    } satisfies IpcChannels['github:merge-pr'];
    const mergeRes = {
      sha: 'def',
      merged: true,
      message: 'ok',
    } satisfies IpcResponses['github:merge-pr'];
    const updateReq = {
      owner: 'o',
      repo: 'r',
      number: 1,
      state: 'closed',
      draft: false,
    } satisfies IpcChannels['github:update-pr'];
    const updateRes = {
      number: 1,
      state: 'closed',
      draft: false,
      title: 't',
      url: 'https://github.com/o/r/pull/1',
    } satisfies IpcResponses['github:update-pr'];

    expect(mergeReq.mergeMethod).toBe('squash');
    expect(mergeRes.merged).toBe(true);
    expect(updateReq.state).toBe('closed');
    expect(updateRes.number).toBe(1);
  });
});

describe('github issue channels', () => {
  test('declares list/create/update issue request/response shapes', () => {
    const listChannel: IpcChannel = 'github:list-issues';
    const createChannel: IpcChannel = 'github:create-issue';
    const updateChannel: IpcChannel = 'github:update-issue';
    expect(listChannel).toBe('github:list-issues');
    expect(createChannel).toBe('github:create-issue');
    expect(updateChannel).toBe('github:update-issue');

    const listReq = {
      owner: 'o',
      repo: 'r',
      state: 'closed',
    } satisfies IpcChannels['github:list-issues'];
    const listRes = {
      issues: [
        {
          number: 7,
          title: 'Bug',
          url: 'https://github.com/o/r/issues/7',
          state: 'open',
          user: 'alice',
          labels: [{ name: 'bug', color: 'd73a4a' }],
        },
      ],
    } satisfies IpcResponses['github:list-issues'];
    const createReq = {
      owner: 'o',
      repo: 'r',
      title: 'New issue',
      body: 'Details',
      labels: ['bug'],
    } satisfies IpcChannels['github:create-issue'];
    const createRes = {
      number: 8,
      title: 'New issue',
      url: 'https://github.com/o/r/issues/8',
    } satisfies IpcResponses['github:create-issue'];
    const updateReq = {
      owner: 'o',
      repo: 'r',
      number: 8,
      state: 'closed',
      labels: ['bug'],
    } satisfies IpcChannels['github:update-issue'];
    const updateRes = {
      number: 8,
      state: 'closed',
      title: 'New issue',
      url: 'https://github.com/o/r/issues/8',
      labels: [{ name: 'bug', color: 'd73a4a' }],
    } satisfies IpcResponses['github:update-issue'];

    expect(listReq.state).toBe('closed');
    expect(listRes.issues[0]?.number).toBe(7);
    expect(createReq.title).toBe('New issue');
    expect(createRes.number).toBe(8);
    expect(updateReq.state).toBe('closed');
    expect(updateRes.state).toBe('closed');
  });
});

describe('github fork channels', () => {
  test('declares list-forks and get-repo request/response shapes', () => {
    const listChannel: IpcChannel = 'github:list-forks';
    const repoChannel: IpcChannel = 'github:get-repo';
    expect(listChannel).toBe('github:list-forks');
    expect(repoChannel).toBe('github:get-repo');

    const listReq = {
      owner: 'upstream-owner',
      repo: 'app',
      limit: 50,
    } satisfies IpcChannels['github:list-forks'];
    const listRes = {
      forks: [
        {
          fullName: 'alice/app',
          owner: 'alice',
          name: 'app',
          url: 'https://github.com/alice/app',
          cloneUrl: 'https://github.com/alice/app.git',
          defaultBranch: 'main',
          private: false,
          updatedAt: '2026-12-01T00:00:00Z',
        },
      ],
    } satisfies IpcResponses['github:list-forks'];
    const repoReq = {
      owner: 'alice',
      repo: 'app',
    } satisfies IpcChannels['github:get-repo'];
    const repoRes = {
      owner: 'alice',
      repo: 'app',
      fullName: 'alice/app',
      fork: true,
      parentOwner: 'upstream-owner',
      parentRepo: 'app',
      defaultBranch: 'main',
    } satisfies IpcResponses['github:get-repo'];

    expect(listReq.limit).toBe(50);
    expect(listRes.forks[0]?.fullName).toBe('alice/app');
    expect(repoReq.owner).toBe('alice');
    expect(repoRes.parentOwner).toBe('upstream-owner');
  });
});
