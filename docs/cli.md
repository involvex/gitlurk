# GitLurk CLI

The `gitlurk` command launches GitLurk Desktop and wraps common GitHub CLI (`gh`) and git config workflows.

## Install

```bash
npm i -g @involvex/gitlurk-desktop
# or from the monorepo:
bun link
```

Download the Windows desktop app:

```bash
gitlurk install-desktop
```

## Desktop launcher

```bash
gitlurk              # open cwd in GitLurk Desktop
gitlurk .            # same
gitlurk open <path>  # open a local repository
gitlurk clone <url>  # clone via desktop app
gitlurk url <repo> [branch]
```

## Global flags

```bash
gitlurk --help
gitlurk --version    # also prints gh version when installed
```

## GitHub CLI pairing

`gitlurk` requires [GitHub CLI](https://cli.github.com) for `gh` commands.

### Full passthrough

```bash
gitlurk gh run list
gitlurk gh repo view
gitlurk gh skill list
```

### Shortcuts

| Command                        | Equivalent          |
| ------------------------------ | ------------------- |
| `gitlurk runs`                 | `gh run list`       |
| `gitlurk watch [run-id]`       | `gh run watch`      |
| `gitlurk fork [repo]`          | `gh repo fork`      |
| `gitlurk repo edit ...`        | `gh repo edit`      |
| `gitlurk release create <tag>` | `gh release create` |
| `gitlurk alias ...`            | `gh alias`          |
| `gitlurk config ...`           | `gh config`         |
| `gitlurk skill ...`            | `gh skill`          |

Examples:

```bash
gitlurk runs --limit 5
gitlurk watch --exit-status
gitlurk fork involvex/gitlurk
gitlurk release create v0.1.2 --title "v0.1.2" --notes "Bug fixes"
gitlurk config set editor "code --wait"
gitlurk alias list
```

## Git config

```bash
gitlurk git config list --global
gitlurk git config get user.name --global
gitlurk git config set user.email "you@example.com" --global
gitlurk git config edit --global
```

Scopes: `--global`, `--local` (default), `--system`.

## Completions (PowerShell)

```powershell
gitlurk completions powershell | Out-String | Invoke-Expression
# persist:
gitlurk completions powershell >> $PROFILE
```

## npm publish

From the monorepo (requires npm login to the `involvex` org):

```bash
./scripts/publish-npm.ps1
```

Package name: `@involvex/gitlurk-desktop` (bin: `gitlurk`).

## Desktop Developer panel

Open **Settings → Developer** in GitLurk Desktop for:

- gh install/auth status
- gh config and aliases
- git config viewer (global/local/system)
- Quick actions: watch CI run, fork repo, create release

## Environment

| Variable                | Purpose                                          |
| ----------------------- | ------------------------------------------------ |
| `GITLURK_DESKTOP_EXE`   | Path to `gitlurk-desktop.exe`                    |
| `CARGO_TARGET_DIR`      | Cargo output directory for dev binary resolution |
| `EDITOR` / `GIT_EDITOR` | Editor for `gitlurk git config edit`             |

## Verified behavior (v0.1.13)

Behavior below was checked against the built CLI (`--help`,
`--version`, and `open` against an installed desktop app):

- **Global flags are stripped anywhere.** `-h`/`--help` and
  `-V`/`--version` are removed from argv before dispatch, so
  `gitlurk --version` prints `gitlurk 0.1.13` plus the `gh` version
  line when `gh` is installed, and `gitlurk --help` / `gitlurk help`
  prints the usage text shown at the top of this page's
  `print-usage` source.
- **Unknown commands** print the usage text and exit with code `1`.
- **`open` resolution order** (first match wins):
  1. `GITLURK_DESKTOP_EXE` (legacy `MYGIT_DESKTOP_EXE` also honored)
  2. `$CARGO_TARGET_DIR/release/gitlurk-desktop.exe`, then `debug/`
  3. `target-dir` parsed from the monorepo `.cargo/config.toml`
  4. `packages/app/src-tauri/target/{release,debug}` in a checkout
  5. Fallback: spawn `bun run --filter @gitlurk/app tauri dev
--release --no-watch -- <arg>` from the monorepo root (detached;
     needs Bun + Rust, errors are not surfaced to the terminal)

  The desktop app receives `--open-local=<absolute-path>` (or
  `--clone=<url>` / a `gitlurk://` URL for `url`), matching
  `registry.rs::parse_cli_args` in the Tauri backend.

- **Completions** (`gitlurk completions powershell`) complete the
  top-level verbs: `open`, `clone`, `url`, `watch`, `fork`, `runs`,
  `gh`, `repo`, `release`, `alias`, `config`, `skill`, `git`,
  `install-desktop`, `completions`, `help`, plus `--help`/`--version`.
- **`gh` passthrough** requires `gh` on `PATH`; shortcuts (`runs`,
  `watch`, `fork`, …) are thin wrappers documented in the table above.
  Run `gitlurk gh --help` for gh's own help text.
- **Git config scopes:** `list` accepts `--global|--local|--system`;
  `get`/`set`/`edit` accept `--global|--local` (local is default).
