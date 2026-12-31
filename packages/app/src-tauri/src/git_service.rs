use std::path::{Path, PathBuf};
use std::process::Output;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::Serialize;

#[derive(Debug, Clone, Copy)]
pub enum DiffKind {
    Staged,
    Unstaged,
    Untracked,
}

impl DiffKind {
    pub fn from_str(value: &str) -> Result<Self, String> {
        match value {
            "staged" => Ok(Self::Staged),
            "unstaged" => Ok(Self::Unstaged),
            "untracked" => Ok(Self::Untracked),
            _ => Err(format!("Unknown diff kind: {value}")),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub enum ApplyPatchMode {
    Stage,
    Unstage,
    Discard,
}

impl ApplyPatchMode {
    pub fn from_optional(value: Option<&str>) -> Result<Self, String> {
        match value.unwrap_or("stage") {
            "stage" => Ok(Self::Stage),
            "unstage" => Ok(Self::Unstage),
            "discard" => Ok(Self::Discard),
            other => Err(format!("Unknown patch mode: {other}")),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct DiffResult {
    pub patch: String,
    pub is_binary: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlameLine {
    pub sha: String,
    pub author: String,
    pub author_time: i64,
    pub summary: String,
    pub content: String,
    pub line_number: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorktreeEntry {
    pub path: String,
    pub head: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub branch: Option<String>,
    pub bare: bool,
    pub detached: bool,
    pub locked: bool,
    pub prunable: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmoduleEntry {
    pub path: String,
    pub sha: String,
    /// `ok` | `uninitialized` | `modified` | `conflict`
    pub state: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub describe: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LfsFileEntry {
    pub path: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LfsStatus {
    pub installed: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    pub patterns: Vec<String>,
    pub files: Vec<LfsFileEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReflogEntry {
    pub sha: String,
    /// e.g. `HEAD@{0}`
    pub selector: String,
    pub subject: String,
    pub relative_time: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RemoteEntry {
    pub name: String,
    pub fetch_url: String,
    pub push_url: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct GitStatusResult {
    pub staged: Vec<String>,
    pub unstaged: Vec<String>,
    pub untracked: Vec<String>,
    pub branch: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct TagEntry {
    pub name: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
}

#[derive(Debug, Clone)]
pub struct GitService {
    git_path: Arc<Mutex<Option<PathBuf>>>,
    bundled_paths: Arc<Mutex<Vec<PathBuf>>>,
}

/// One stored repository to search (path plus display name from the repo list).
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossRepoRef {
    pub path: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RepoSearchHit {
    pub path: String,
    pub name: String,
    pub score: u32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitSearchHit {
    pub repo_path: String,
    pub repo_name: String,
    pub sha: String,
    pub subject: String,
    pub author: String,
    pub date: String,
    /// `sha` | `subject` | `author`
    pub match_kind: String,
    pub score: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CrossRepoSearchWarning {
    pub path: String,
    pub name: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossRepoSearchResult {
    pub repos: Vec<RepoSearchHit>,
    pub commits: Vec<CommitSearchHit>,
    pub warnings: Vec<CrossRepoSearchWarning>,
    pub truncated: bool,
    pub cancelled: bool,
}

pub const CROSS_REPO_SEARCH_DEFAULT_LIMIT: usize = 50;
pub const CROSS_REPO_SEARCH_MAX_LIMIT: usize = 200;
pub const CROSS_REPO_SEARCH_DEFAULT_CONCURRENCY: usize = 4;
pub const CROSS_REPO_SEARCH_MAX_CONCURRENCY: usize = 8;
const CROSS_REPO_SEARCH_PER_REPO_SCAN: u32 = 500;
const CROSS_REPO_SEARCH_MAX_REPOS: usize = 500;

#[derive(Debug)]
pub struct BlobContent {
    pub base64: Option<String>,
    pub size_bytes: Option<u64>,
}

impl GitService {
    /// Raw bytes of a file from a git object (`HEAD` or `:0`), base64-encoded.
    /// Oversized blobs return `base64: None` with the size intact.
    pub fn blob_content(
        &self,
        dir: &Path,
        file: &str,
        rev: &str,
        max_bytes: u64,
    ) -> Result<BlobContent, String> {
        if !matches!(rev, "HEAD" | ":0") {
            return Err("Unsupported rev".into());
        }
        if file.is_empty() || file.starts_with('/') || file.split('/').any(|part| part == "..") {
            return Err("Invalid file path".into());
        }
        let spec = format!("{rev}:{file}");

        let size = {
            let output = self.exec(&["cat-file", "-s", &spec], dir)?;
            if !output.status.success() {
                None
            } else {
                String::from_utf8_lossy(&output.stdout)
                    .trim()
                    .parse::<u64>()
                    .ok()
            }
        };

        if size.is_some_and(|s| s > max_bytes) {
            return Ok(BlobContent {
                base64: None,
                size_bytes: size,
            });
        }

        let shown = self.exec(&["show", &spec], dir)?;
        if !shown.status.success() {
            return Ok(BlobContent {
                base64: None,
                size_bytes: size,
            });
        }
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        Ok(BlobContent {
            base64: Some(STANDARD.encode(&shown.stdout)),
            size_bytes: size.or(Some(shown.stdout.len() as u64)),
        })
    }

    pub fn new() -> Self {
        Self {
            git_path: Arc::new(Mutex::new(None)),
            bundled_paths: Arc::new(Mutex::new(Vec::new())),
        }
    }

    pub fn resolve_git(&self) -> Result<PathBuf, String> {
        if let Some(path) = self.git_path.lock().unwrap().clone() {
            return Ok(path);
        }

        if let Some(system) = find_system_git() {
            *self.git_path.lock().unwrap() = Some(system.clone());
            return Ok(system);
        }

        if let Some(bundled) = find_bundled_git(&self.bundled_paths.lock().unwrap()) {
            *self.git_path.lock().unwrap() = Some(bundled.clone());
            return Ok(bundled);
        }

        Err("Git not found. Install Git for Windows or bundle Portable Git.".into())
    }

    pub fn exec(&self, args: &[&str], cwd: &Path) -> Result<Output, String> {
        let git = self.resolve_git()?;
        let mut cmd = crate::process_util::command(git);
        cmd.args(args)
            .current_dir(cwd)
            .env("GIT_TERMINAL_PROMPT", "0");
        cmd.output().map_err(|e| format!("Failed to run git: {e}"))
    }

    pub fn is_repo(&self, dir: &Path) -> Result<bool, String> {
        let output = self.exec(&["rev-parse", "--is-inside-work-tree"], dir)?;
        Ok(output.status.success() && String::from_utf8_lossy(&output.stdout).trim() == "true")
    }

    pub fn status(&self, dir: &Path) -> Result<GitStatusResult, String> {
        // Single process: branch header (`## …`) + porcelain paths.
        let status_output = self.exec(&["status", "-b", "--porcelain"], dir)?;

        let mut staged = Vec::new();
        let mut unstaged = Vec::new();
        let mut untracked = Vec::new();
        let mut branch = String::new();

        for line in String::from_utf8_lossy(&status_output.stdout).lines() {
            if line.is_empty() {
                continue;
            }
            if let Some(header) = line.strip_prefix("## ") {
                branch = parse_status_branch_header(header);
                continue;
            }
            let index = line.chars().next().unwrap_or(' ');
            let work_tree = line.chars().nth(1).unwrap_or(' ');
            let file = line.get(3..).unwrap_or("").trim().to_string();

            if index == '?' && work_tree == '?' {
                untracked.push(file);
                continue;
            }
            if index != ' ' && index != '?' {
                staged.push(file.clone());
            }
            if work_tree != ' ' && work_tree != '?' {
                unstaged.push(file);
            }
        }

        Ok(GitStatusResult {
            staged,
            unstaged,
            untracked,
            branch,
        })
    }

    pub fn clone_repo(
        &self,
        url: &str,
        target: &Path,
        recurse_submodules: bool,
        depth: Option<u32>,
    ) -> Result<(), String> {
        if let Some(parent) = target.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        let parent = target
            .parent()
            .ok_or_else(|| "Invalid target directory".to_string())?;
        let folder_name = target
            .file_name()
            .and_then(|n| n.to_str())
            .ok_or_else(|| "Invalid folder name".to_string())?;

        let mut args = vec!["clone".to_string()];
        if recurse_submodules {
            args.push("--recurse-submodules".to_string());
        }
        if let Some(d) = depth {
            if d > 0 {
                args.push("--depth".to_string());
                args.push(d.to_string());
            }
        }
        args.push(url.to_string());
        args.push(folder_name.to_string());

        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let output = self.exec(&arg_refs, parent)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn add_remote(&self, dir: &Path, name: &str, url: &str) -> Result<(), String> {
        let name = validate_remote_name(name)?;
        let url = validate_remote_url(url)?;
        let output = self.exec(&["remote", "add", name, url], dir)?;
        if output.status.success() {
            return Ok(());
        }
        let stderr = String::from_utf8_lossy(&output.stderr);
        // Idempotent: adding an existing remote is not an error.
        if stderr.contains("already exists") {
            return Ok(());
        }
        Err(stderr.trim().to_string())
    }

    pub fn remote_list(&self, dir: &Path) -> Result<Vec<RemoteEntry>, String> {
        let output = self.exec(&["remote", "-v"], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(parse_remote_v(&String::from_utf8_lossy(&output.stdout)))
    }

    pub fn remote_remove(&self, dir: &Path, name: &str) -> Result<(), String> {
        let name = validate_remote_name(name)?;
        let output = self.exec(&["remote", "remove", name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn remote_set_url(&self, dir: &Path, name: &str, url: &str) -> Result<(), String> {
        let name = validate_remote_name(name)?;
        let url = validate_remote_url(url)?;
        let output = self.exec(&["remote", "set-url", name, url], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn commit(
        &self,
        dir: &Path,
        message: &str,
        files: Option<Vec<String>>,
    ) -> Result<String, String> {
        if let Some(list) = files {
            if !list.is_empty() {
                let mut args = vec!["add", "--"];
                for file in &list {
                    args.push(file);
                }
                let add = self.exec(&args, dir)?;
                if !add.status.success() {
                    return Err(String::from_utf8_lossy(&add.stderr).to_string());
                }
            }
        } else {
            let add = self.exec(&["add", "-A"], dir)?;
            if !add.status.success() {
                return Err(String::from_utf8_lossy(&add.stderr).to_string());
            }
        }

        let commit = self.exec(&["commit", "-m", message], dir)?;
        if !commit.status.success() {
            return Err(String::from_utf8_lossy(&commit.stderr).to_string());
        }

        let hash = self.exec(&["rev-parse", "HEAD"], dir)?;
        Ok(String::from_utf8_lossy(&hash.stdout).trim().to_string())
    }

    pub fn commit_amend(&self, dir: &Path, message: Option<&str>) -> Result<String, String> {
        let amend = match message {
            Some(msg) if !msg.trim().is_empty() => {
                self.exec(&["commit", "--amend", "-m", msg], dir)?
            }
            _ => self.exec(&["commit", "--amend", "--no-edit"], dir)?,
        };
        if !amend.status.success() {
            return Err(String::from_utf8_lossy(&amend.stderr).trim().to_string());
        }

        let hash = self.exec(&["rev-parse", "HEAD"], dir)?;
        Ok(String::from_utf8_lossy(&hash.stdout).trim().to_string())
    }

    /// Create a `fixup!` commit targeting `sha` from the index (`git commit --fixup=`).
    pub fn commit_fixup(&self, dir: &Path, sha: &str) -> Result<String, String> {
        if !sha.chars().all(|c| c.is_ascii_hexdigit()) || sha.len() < 4 {
            return Err("Invalid commit SHA".into());
        }
        let fixup_arg = format!("--fixup={sha}");
        let commit = self.exec(&["commit", &fixup_arg], dir)?;
        if !commit.status.success() {
            return Err(String::from_utf8_lossy(&commit.stderr).trim().to_string());
        }

        let hash = self.exec(&["rev-parse", "HEAD"], dir)?;
        Ok(String::from_utf8_lossy(&hash.stdout).trim().to_string())
    }

    pub fn cherry_pick(&self, dir: &Path, sha: &str) -> Result<(), String> {
        if !sha.chars().all(|c| c.is_ascii_hexdigit()) || sha.len() < 4 {
            return Err("Invalid commit SHA".into());
        }
        let output = self.exec(&["cherry-pick", sha], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    /// Merge `branch` into HEAD. Conflicts leave the repo mid-merge; use `abort`.
    pub fn merge_branch(&self, dir: &Path, branch: &str) -> Result<(), String> {
        let branch = validate_branch_name(branch)?;
        let output = self.exec(&["merge", "--no-edit", branch], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    /// Rebase HEAD onto `branch`. Conflicts leave the repo mid-rebase; use `abort`.
    pub fn rebase_onto(&self, dir: &Path, branch: &str) -> Result<(), String> {
        let branch = validate_branch_name(branch)?;
        let output = self.exec(&["rebase", branch], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    /// Returns `"merge"`, `"rebase"`, or `None` for an in-progress integration.
    pub fn in_progress_kind(&self, dir: &Path) -> Result<Option<&'static str>, String> {
        if self.git_path_exists(dir, "MERGE_HEAD")? {
            return Ok(Some("merge"));
        }
        if self.git_path_exists(dir, "rebase-merge")?
            || self.git_path_exists(dir, "rebase-apply")?
        {
            return Ok(Some("rebase"));
        }
        Ok(None)
    }

    pub fn abort_in_progress(&self, dir: &Path) -> Result<(), String> {
        match self.in_progress_kind(dir)? {
            Some("merge") => {
                let output = self.exec(&["merge", "--abort"], dir)?;
                if !output.status.success() {
                    return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
                }
                Ok(())
            }
            Some("rebase") => {
                let output = self.exec(&["rebase", "--abort"], dir)?;
                if !output.status.success() {
                    return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
                }
                Ok(())
            }
            _ => Err("No merge or rebase in progress".into()),
        }
    }

    fn git_path_exists(&self, dir: &Path, name: &str) -> Result<bool, String> {
        let output = self.exec(&["rev-parse", "--git-path", name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        let rel = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if rel.is_empty() {
            return Ok(false);
        }
        let path = if Path::new(&rel).is_absolute() {
            PathBuf::from(rel)
        } else {
            dir.join(rel)
        };
        Ok(path.exists())
    }

    pub fn revert_commit(&self, dir: &Path, sha: &str) -> Result<(), String> {
        if !sha.chars().all(|c| c.is_ascii_hexdigit()) || sha.len() < 4 {
            return Err("Invalid commit SHA".into());
        }
        let output = self.exec(&["revert", "--no-edit", sha], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn pull(&self, dir: &Path) -> Result<String, String> {
        let output = self.exec(&["pull"], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    pub fn push(&self, dir: &Path) -> Result<String, String> {
        let output = self.exec(&["push"], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        Ok(String::from_utf8_lossy(&output.stdout).trim().to_string())
    }

    pub fn branch_list(&self, dir: &Path) -> Result<(Vec<String>, String), String> {
        let branches_output = self.exec(&["branch", "--format=%(refname:short)"], dir)?;
        let current_output = self.exec(&["branch", "--show-current"], dir)?;
        let branches: Vec<String> = String::from_utf8_lossy(&branches_output.stdout)
            .lines()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(String::from)
            .collect();
        let current = String::from_utf8_lossy(&current_output.stdout)
            .trim()
            .to_string();
        Ok((branches, current))
    }

    pub fn branch_create(&self, dir: &Path, name: &str) -> Result<(), String> {
        let output = self.exec(&["branch", name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        Ok(())
    }

    pub fn branch_checkout(
        &self,
        dir: &Path,
        name: &str,
        start_point: Option<&str>,
    ) -> Result<(), String> {
        let output = if let Some(start) = start_point {
            // Create or reset local branch to start_point, then switch to it.
            self.exec(&["checkout", "-B", name, start], dir)?
        } else {
            self.exec(&["checkout", name], dir)?
        };
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).to_string());
        }
        Ok(())
    }

    /// Local branches merged into HEAD, plus branches whose upstream is gone.
    /// Never includes the current branch or protected names (`main` / `master`).
    pub fn branch_cleanup_candidates(
        &self,
        dir: &Path,
    ) -> Result<(String, Vec<String>, Vec<String>), String> {
        let (_, current) = self.branch_list(dir)?;
        let merged_output = self.exec(&["branch", "--format=%(refname:short)", "--merged", "HEAD"], dir)?;
        if !merged_output.status.success() {
            return Err(String::from_utf8_lossy(&merged_output.stderr)
                .trim()
                .to_string());
        }
        let merged: Vec<String> = String::from_utf8_lossy(&merged_output.stdout)
            .lines()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .filter(|s| !is_protected_branch(s, &current))
            .map(String::from)
            .collect();

        let track_output = self.exec(
            &[
                "for-each-ref",
                "--format=%(refname:short)%00%(upstream:track)",
                "refs/heads",
            ],
            dir,
        )?;
        if !track_output.status.success() {
            return Err(String::from_utf8_lossy(&track_output.stderr)
                .trim()
                .to_string());
        }
        let mut stale: Vec<String> = Vec::new();
        for line in String::from_utf8_lossy(&track_output.stdout).lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let mut parts = trimmed.split('\0');
            let name = parts.next().unwrap_or("").trim();
            let track = parts.next().unwrap_or("");
            if name.is_empty() || is_protected_branch(name, &current) {
                continue;
            }
            if track.contains("gone") {
                stale.push(name.to_string());
            }
        }
        stale.sort();
        stale.dedup();
        Ok((current, merged, stale))
    }

    pub fn branch_delete(&self, dir: &Path, name: &str, force: bool) -> Result<(), String> {
        let name = validate_branch_name(name)?;
        let (_, current) = self.branch_list(dir)?;
        if is_protected_branch(name, &current) {
            return Err(format!("Refusing to delete protected branch '{name}'"));
        }
        let flag = if force { "-D" } else { "-d" };
        let output = self.exec(&["branch", flag, name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn branch_rename(
        &self,
        dir: &Path,
        old_name: &str,
        new_name: &str,
    ) -> Result<String, String> {
        let old_name = validate_branch_name(old_name)?;
        let new_name = validate_branch_name(new_name)?;
        if old_name == new_name {
            return Err("New branch name must differ from the current name".into());
        }
        let output = self.exec(&["branch", "-m", old_name, new_name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(new_name.to_string())
    }

    /// Recent HEAD reflog entries (`git reflog`), newest first.
    pub fn reflog(&self, dir: &Path, limit: Option<u32>) -> Result<Vec<ReflogEntry>, String> {
        let n = limit.unwrap_or(40).clamp(1, 200).to_string();
        let output = self.exec(
            &[
                "reflog",
                "show",
                "HEAD",
                "-n",
                &n,
                "--format=%H%x00%gd%x00%gs%x00%cr",
            ],
            dir,
        )?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(parse_reflog(&String::from_utf8_lossy(&output.stdout)))
    }

    /// Hard-reset to a prior reflog SHA. Refuses the current HEAD tip.
    pub fn reflog_undo(&self, dir: &Path, sha: &str) -> Result<(), String> {
        if !sha.chars().all(|c| c.is_ascii_hexdigit()) || sha.len() < 4 || sha.len() > 40 {
            return Err("Invalid commit SHA".into());
        }
        let head_output = self.exec(&["rev-parse", "HEAD"], dir)?;
        if !head_output.status.success() {
            return Err(String::from_utf8_lossy(&head_output.stderr)
                .trim()
                .to_string());
        }
        let head = String::from_utf8_lossy(&head_output.stdout)
            .trim()
            .to_string();
        if head.is_empty() {
            return Err("Could not resolve HEAD".into());
        }
        if head.eq_ignore_ascii_case(sha)
            || (sha.len() < head.len() && head[..sha.len()].eq_ignore_ascii_case(sha))
        {
            return Err("Refusing to undo the current HEAD entry".into());
        }
        let output = self.exec(&["reset", "--hard", sha], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn remote_origin(&self, dir: &Path) -> Result<Option<String>, String> {
        let output = self.exec(&["remote", "get-url", "origin"], dir)?;
        if !output.status.success() {
            return Ok(None);
        }
        Ok(Some(
            String::from_utf8_lossy(&output.stdout).trim().to_string(),
        ))
    }

    pub fn diff_file(
        &self,
        dir: &Path,
        file: &str,
        kind: DiffKind,
        ignore_whitespace: bool,
    ) -> Result<DiffResult, String> {
        let mut base_args: Vec<&str> = vec!["diff"];
        if ignore_whitespace {
            base_args.push("-w");
            base_args.push("--ignore-cr-at-eol");
        }
        let output = match kind {
            DiffKind::Unstaged => {
                let mut args = base_args.clone();
                args.push("--");
                args.push(file);
                self.exec(&args, dir)?
            }
            DiffKind::Staged => {
                let mut args = base_args.clone();
                args.push("--cached");
                args.push("--");
                args.push(file);
                self.exec(&args, dir)?
            }
            DiffKind::Untracked => {
                let file_path = dir.join(file);
                let file_str = file_path
                    .to_str()
                    .ok_or_else(|| "Invalid file path".to_string())?;
                #[cfg(windows)]
                let null_dev = "NUL";
                #[cfg(not(windows))]
                let null_dev = "/dev/null";
                let mut args = base_args.clone();
                args.push("--no-index");
                args.push(null_dev);
                args.push(file_str);
                self.exec(&args, dir)?
            }
        };

        let exit = output.status.code();
        if !output.status.success() && exit != Some(1) {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        let combined = stdout.to_string();
        let is_binary = combined.contains("Binary files");
        Ok(DiffResult {
            patch: combined,
            is_binary,
        })
    }

    pub fn set_bundled_search_paths(&self, paths: Vec<PathBuf>) {
        *self.bundled_paths.lock().unwrap() = paths;
    }

    pub fn config_list(
        &self,
        scope: &str,
        cwd: &Path,
        show_origin: bool,
    ) -> Result<Vec<GitConfigEntry>, String> {
        let scope_flag = format!("--{scope}");
        let mut args = vec!["config", scope_flag.as_str(), "--list"];
        if show_origin {
            args.push("--show-origin");
        }
        let output = self.exec(&args, cwd)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }

        let stdout = String::from_utf8_lossy(&output.stdout);
        Ok(stdout.lines().filter_map(parse_config_line).collect())
    }

    pub fn config_get(&self, key: &str, scope: &str, cwd: &Path) -> Result<Option<String>, String> {
        let scope_flag = format!("--{scope}");
        let output = self.exec(&["config", scope_flag.as_str(), key], cwd)?;
        if !output.status.success() {
            return Ok(None);
        }
        let value = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if value.is_empty() {
            Ok(None)
        } else {
            Ok(Some(value))
        }
    }

    pub fn config_set(
        &self,
        key: &str,
        value: &str,
        scope: &str,
        cwd: &Path,
    ) -> Result<(), String> {
        let scope_flag = format!("--{scope}");
        let output = self.exec(&["config", scope_flag.as_str(), key, value], cwd)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn config_path(&self, scope: &str, cwd: &Path) -> Result<Option<String>, String> {
        let scope_flag = format!("--{scope}");
        let output = self.exec(&["config", scope_flag.as_str(), "--path"], cwd)?;
        if !output.status.success() {
            return Ok(None);
        }
        let path = String::from_utf8_lossy(&output.stdout).trim().to_string();
        if path.is_empty() {
            Ok(None)
        } else {
            Ok(Some(path))
        }
    }

    pub fn restore_paths(&self, dir: &Path, paths: &[String], staged: bool) -> Result<(), String> {
        if paths.is_empty() {
            return Ok(());
        }
        let mut args = vec!["restore"];
        if staged {
            args.push("--staged");
        }
        args.push("--");
        for path in paths {
            args.push(path);
        }
        let output = self.exec(&args, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn restore_all(&self, dir: &Path, staged: bool) -> Result<(), String> {
        let mut args = vec!["restore"];
        if staged {
            args.push("--staged");
        }
        args.push(".");
        let output = self.exec(&args, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn clean_paths(&self, dir: &Path, paths: &[String]) -> Result<(), String> {
        let output = if paths.is_empty() {
            self.exec(&["clean", "-fd"], dir)?
        } else {
            let mut args = vec!["clean", "-fd", "--"];
            for path in paths {
                args.push(path);
            }
            self.exec(&args, dir)?
        };
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn stash_push(&self, dir: &Path, message: Option<&str>) -> Result<(), String> {
        let output = match message {
            Some(msg) if !msg.trim().is_empty() => self.exec(&["stash", "push", "-m", msg], dir)?,
            _ => self.exec(&["stash", "push"], dir)?,
        };
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn stash_list(&self, dir: &Path) -> Result<Vec<StashEntry>, String> {
        let output = self.exec(&["stash", "list", "--format=%gd%x09%s"], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        let mut entries = Vec::new();
        for (index, line) in String::from_utf8_lossy(&output.stdout)
            .lines()
            .filter(|line| !line.trim().is_empty())
            .enumerate()
        {
            let message = line
                .split_once('\t')
                .map(|(_, msg)| msg.to_string())
                .unwrap_or_else(|| line.to_string());
            entries.push(StashEntry { index, message });
        }
        Ok(entries)
    }

    pub fn stash_pop(&self, dir: &Path, index: Option<usize>) -> Result<(), String> {
        let ref_name = index
            .map(|i| format!("stash@{{{i}}}"))
            .unwrap_or_else(|| "stash@{0}".into());
        let output = self.exec(&["stash", "pop", &ref_name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn stash_apply(&self, dir: &Path, index: Option<usize>) -> Result<(), String> {
        let ref_name = index
            .map(|i| format!("stash@{{{i}}}"))
            .unwrap_or_else(|| "stash@{0}".into());
        let output = self.exec(&["stash", "apply", &ref_name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn stash_drop(&self, dir: &Path, index: usize) -> Result<(), String> {
        let ref_name = format!("stash@{{{index}}}");
        let output = self.exec(&["stash", "drop", &ref_name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn fetch(
        &self,
        dir: &Path,
        remote: Option<&str>,
        refspec: Option<&str>,
    ) -> Result<(), String> {
        let mut args = vec!["fetch".to_string()];
        if let Some(remote) = remote {
            args.push(remote.to_string());
            if let Some(refspec) = refspec {
                args.push(refspec.to_string());
            }
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let output = self.exec(&arg_refs, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    /// Returns (ahead, behind) vs upstream tracking branch.
    /// ahead = local commits not on upstream; behind = upstream commits not local.
    /// Both `None` when detached HEAD or no upstream is configured.
    pub fn remote_ahead_behind(
        &self,
        dir: &Path,
    ) -> Result<(Option<u32>, Option<u32>), String> {
        let upstream_check = self.exec(&["rev-parse", "--abbrev-ref", "@{u}"], dir)?;
        if !upstream_check.status.success() {
            return Ok((None, None));
        }
        let output = self.exec(&["rev-list", "--left-right", "--count", "@{u}...HEAD"], dir)?;
        if !output.status.success() {
            return Ok((None, None));
        }
        let text = String::from_utf8_lossy(&output.stdout);
        let mut parts = text.split_whitespace();
        let behind = parts
            .next()
            .and_then(|s| s.parse::<u32>().ok());
        let ahead = parts
            .next()
            .and_then(|s| s.parse::<u32>().ok());
        Ok((ahead, behind))
    }

    pub fn remote_ahead_count(&self, dir: &Path) -> Result<Option<u32>, String> {
        let (ahead, _) = self.remote_ahead_behind(dir)?;
        Ok(ahead)
    }

    pub fn add_paths(&self, dir: &Path, paths: &[String]) -> Result<(), String> {
        if paths.is_empty() {
            return Ok(());
        }
        let mut args = vec!["add", "--"];
        for path in paths {
            args.push(path);
        }
        let output = self.exec(&args, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn add_all(&self, dir: &Path) -> Result<(), String> {
        let output = self.exec(&["add", "-A"], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn reset_paths(&self, dir: &Path, paths: &[String]) -> Result<(), String> {
        if paths.is_empty() {
            return Ok(());
        }
        let mut args = vec!["reset", "HEAD", "--"];
        for path in paths {
            args.push(path);
        }
        let output = self.exec(&args, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn log(
        &self,
        dir: &Path,
        limit: u32,
        range: Option<&str>,
        file: Option<&str>,
        all_branches: bool,
    ) -> Result<Vec<CommitLogEntry>, String> {
        let limit = limit.max(1).min(2000).to_string();
        let mut args = vec![
            "log".to_string(),
            "--graph".to_string(),
            "--decorate=full".to_string(),
            format!("-n{limit}"),
            "--date=short".to_string(),
            "--pretty=format:%m%x1f%H%x1f%an%x1f%ad%x1f%s%x1f%D".to_string(),
        ];
        let range_trimmed = range.map(str::trim).filter(|s| !s.is_empty());
        let file_trimmed = match file {
            Some(f) => Some(validate_repo_relative_file(f)?),
            None => None,
        };
        // Range/file modes ignore all_branches so dashboard ahead/behind and
        // per-file history stay scoped. Avoid `--all` so stash/notes stay out.
        let use_all_branches =
            all_branches && range_trimmed.is_none() && file_trimmed.is_none();
        if use_all_branches {
            args.push("--branches".to_string());
            args.push("--tags".to_string());
            args.push("--remotes".to_string());
            args.push("HEAD".to_string());
        } else if let Some(r) = range_trimmed {
            args.push(r.to_string());
        }
        if let Some(validated) = file_trimmed {
            args.push("--".to_string());
            args.push(validated.to_string());
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let output = self.exec(&arg_refs, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }

        let mut entries = Vec::new();
        let mut pending_extra: Vec<String> = Vec::new();
        for line in String::from_utf8_lossy(&output.stdout).lines() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let parts: Vec<&str> = trimmed.split('\x1f').collect();
            if parts.len() < 5 {
                pending_extra.push(trimmed.trim_end().to_string());
                continue;
            }
            let refs = parts
                .get(5)
                .map(|raw| parse_decorations(raw))
                .unwrap_or_default();
            entries.push(CommitLogEntry {
                graph: parts[0].to_string(),
                sha: parts[1].to_string(),
                author: parts[2].to_string(),
                date: parts[3].to_string(),
                subject: parts[4].to_string(),
                graph_extra: std::mem::take(&mut pending_extra),
                refs,
            });
        }
        Ok(entries)
    }

    /// Read-only cross-repo search over stored repositories: repo names plus
    /// commits (`git log` on HEAD, plus exact SHA resolution via `rev-parse`
    /// for hex queries). Never writes to any repository. A missing or broken
    /// repository becomes a warning; the remaining repositories still deliver
    /// hits. `limit` caps the combined hits (repos first, then commits);
    /// `concurrency` bounds how many repositories are scanned at once.
    pub fn search_repos(
        &self,
        query: &str,
        repos: &[CrossRepoRef],
        limit: usize,
        concurrency: usize,
        cancelled: &AtomicBool,
    ) -> CrossRepoSearchResult {
        let query = query.trim();
        let limit = limit.clamp(1, CROSS_REPO_SEARCH_MAX_LIMIT);
        let concurrency = concurrency.clamp(1, CROSS_REPO_SEARCH_MAX_CONCURRENCY);
        if query.is_empty() || cancelled.load(Ordering::Relaxed) {
            return CrossRepoSearchResult {
                repos: Vec::new(),
                commits: Vec::new(),
                warnings: Vec::new(),
                truncated: false,
                cancelled: cancelled.load(Ordering::Relaxed),
            };
        }

        let query_lower = query.to_lowercase();
        let hex_query = is_hex_commit_query(&query_lower);
        let capped: Vec<&CrossRepoRef> = repos.iter().take(CROSS_REPO_SEARCH_MAX_REPOS).collect();

        let mut repo_hits: Vec<RepoSearchHit> = Vec::new();
        let mut commit_hits: Vec<CommitSearchHit> = Vec::new();
        let mut warnings: Vec<CrossRepoSearchWarning> = Vec::new();

        for chunk in capped.chunks(concurrency) {
            if cancelled.load(Ordering::Relaxed) {
                return finalize_cross_repo_search(repo_hits, commit_hits, warnings, limit, true);
            }
            let results: Vec<PerRepoSearch> = std::thread::scope(|scope| {
                let handles: Vec<_> = chunk
                    .iter()
                    .map(|reference| {
                        let service = self;
                        let query_ref = query_lower.as_str();
                        scope.spawn(move || {
                            service.search_single_repo(reference, query_ref, hex_query)
                        })
                    })
                    .collect();
                handles
                    .into_iter()
                    .map(|handle| {
                        handle.join().unwrap_or_else(|_| PerRepoSearch {
                            repo_hit: None,
                            commits: Vec::new(),
                            warning: Some(CrossRepoSearchWarning {
                                path: String::new(),
                                name: String::new(),
                                message: "Repository search failed".into(),
                            }),
                        })
                    })
                    .collect()
            });
            for result in results {
                if let Some(hit) = result.repo_hit {
                    repo_hits.push(hit);
                }
                commit_hits.extend(result.commits);
                if let Some(warning) = result.warning {
                    warnings.push(warning);
                }
            }
        }

        let was_cancelled = cancelled.load(Ordering::Relaxed);
        finalize_cross_repo_search(repo_hits, commit_hits, warnings, limit, was_cancelled)
    }

    fn search_single_repo(
        &self,
        reference: &CrossRepoRef,
        query_lower: &str,
        hex_query: bool,
    ) -> PerRepoSearch {
        let path_str = reference.path.trim();
        let name = repo_display_name(reference, path_str);
        let make_warning = |message: String| CrossRepoSearchWarning {
            path: path_str.to_string(),
            name: name.clone(),
            message,
        };
        let repo_hit =
            repo_name_match_score(query_lower, &name, path_str).map(|score| RepoSearchHit {
                path: path_str.to_string(),
                name: name.clone(),
                score,
            });

        if path_str.is_empty() {
            return PerRepoSearch {
                repo_hit,
                commits: Vec::new(),
                warning: Some(make_warning("Repository path is empty".into())),
            };
        }
        let dir = Path::new(path_str);
        if !dir.exists() {
            return PerRepoSearch {
                repo_hit,
                commits: Vec::new(),
                warning: Some(make_warning("Repository path does not exist".into())),
            };
        }

        let mut commits: Vec<CommitSearchHit> = Vec::new();

        if hex_query {
            if let Some(hit) = self.resolve_exact_commit(dir, query_lower, &name, path_str) {
                commits.push(hit);
            }
        }

        let scan_arg = format!("-n{CROSS_REPO_SEARCH_PER_REPO_SCAN}");
        let mut warning: Option<CrossRepoSearchWarning> = None;
        match self.exec(
            &[
                "log",
                "--date=short",
                &scan_arg,
                "--pretty=format:%H%x1f%an%x1f%ad%x1f%s",
                "HEAD",
            ],
            dir,
        ) {
            Ok(output) if output.status.success() => {
                for line in String::from_utf8_lossy(&output.stdout).lines() {
                    let parts: Vec<&str> = line.split('\x1f').collect();
                    if parts.len() < 4 {
                        continue;
                    }
                    let sha = parts[0].trim();
                    if sha.is_empty() {
                        continue;
                    }
                    if let Some((match_kind, score)) =
                        commit_match(query_lower, sha, parts[3], parts[1])
                    {
                        commits.push(CommitSearchHit {
                            repo_path: path_str.to_string(),
                            repo_name: name.clone(),
                            sha: sha.to_string(),
                            subject: parts[3].to_string(),
                            author: parts[1].to_string(),
                            date: parts[2].to_string(),
                            match_kind: match_kind.to_string(),
                            score,
                        });
                    }
                }
            }
            Ok(output) => {
                let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
                if commits.is_empty() && !is_empty_repo_message(&stderr) {
                    warning = Some(make_warning(truncate_search_message(&stderr)));
                }
            }
            Err(error) => {
                if commits.is_empty() {
                    warning = Some(make_warning(truncate_search_message(&error)));
                }
            }
        }

        PerRepoSearch {
            repo_hit,
            commits,
            warning,
        }
    }

    fn resolve_exact_commit(
        &self,
        dir: &Path,
        query_lower: &str,
        repo_name: &str,
        repo_path: &str,
    ) -> Option<CommitSearchHit> {
        let rev_arg = format!("{query_lower}^{{commit}}");
        let output = self.exec(&["rev-parse", "--verify", &rev_arg], dir).ok()?;
        if !output.status.success() {
            return None;
        }
        let full_sha = String::from_utf8_lossy(&output.stdout)
            .trim()
            .to_lowercase();
        if full_sha.len() != 40 || !full_sha.chars().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
        let (subject, author, date) = self
            .exec(
                &[
                    "show",
                    "-s",
                    "--format=%s%x1f%an%x1f%ad",
                    "--date=short",
                    &full_sha,
                ],
                dir,
            )
            .ok()
            .filter(|show| show.status.success())
            .map(|show| {
                let text = String::from_utf8_lossy(&show.stdout);
                let first = text.lines().next().unwrap_or("");
                let parts: Vec<&str> = first.split('\x1f').collect();
                (
                    parts.first().unwrap_or(&"").to_string(),
                    parts.get(1).unwrap_or(&"").to_string(),
                    parts.get(2).unwrap_or(&"").to_string(),
                )
            })
            .unwrap_or_default();
        Some(CommitSearchHit {
            repo_path: repo_path.to_string(),
            repo_name: repo_name.to_string(),
            sha: full_sha,
            subject,
            author,
            date,
            match_kind: "sha".to_string(),
            score: 100,
        })
    }

    pub fn show_commit(
        &self,
        dir: &Path,
        sha: &str,
        file: Option<&str>,
    ) -> Result<DiffResult, String> {
        if !sha.chars().all(|c| c.is_ascii_hexdigit()) || sha.len() < 4 {
            return Err("Invalid commit SHA".into());
        }
        let mut args = vec!["show".to_string(), "--format=".to_string(), sha.to_string()];
        if let Some(f) = file {
            let validated = validate_repo_relative_file(f)?;
            args.push("--".to_string());
            args.push(validated.to_string());
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let output = self.exec(&arg_refs, dir)?;
        let exit = output.status.code();
        if !output.status.success() && exit != Some(1) {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        let patch = String::from_utf8_lossy(&output.stdout).to_string();
        let is_binary = patch.contains("Binary files");
        Ok(DiffResult { patch, is_binary })
    }

    /// Three-dot compare: `git diff base...head` plus left/right commit counts.
    pub fn compare_branches(
        &self,
        dir: &Path,
        base: &str,
        head: &str,
    ) -> Result<(DiffResult, u32, u32), String> {
        let base = validate_branch_name(base)?;
        let head = validate_branch_name(head)?;
        if base == head {
            return Err("Choose two different branches to compare".into());
        }

        let count_output = self.exec(
            &["rev-list", "--left-right", "--count", &format!("{base}...{head}")],
            dir,
        )?;
        if !count_output.status.success() {
            return Err(String::from_utf8_lossy(&count_output.stderr)
                .trim()
                .to_string());
        }
        let (behind, ahead) = parse_left_right_count(
            String::from_utf8_lossy(&count_output.stdout).trim(),
        )?;

        let range = format!("{base}...{head}");
        let diff_output = self.exec(&["diff", &range], dir)?;
        let exit = diff_output.status.code();
        if !diff_output.status.success() && exit != Some(1) {
            return Err(String::from_utf8_lossy(&diff_output.stderr)
                .trim()
                .to_string());
        }
        let patch = String::from_utf8_lossy(&diff_output.stdout).to_string();
        let is_binary = patch.contains("Binary files");
        Ok((DiffResult { patch, is_binary }, ahead, behind))
    }

    pub fn worktree_list(&self, dir: &Path) -> Result<Vec<WorktreeEntry>, String> {
        let output = self.exec(&["worktree", "list", "--porcelain"], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(parse_worktree_porcelain(
            &String::from_utf8_lossy(&output.stdout),
        ))
    }

    pub fn worktree_add(
        &self,
        dir: &Path,
        worktree_path: &str,
        branch: &str,
        new_branch: Option<&str>,
    ) -> Result<String, String> {
        let dest = validate_worktree_path(worktree_path)?;
        let branch = validate_branch_name(branch)?;
        let dest_str = dest
            .to_str()
            .ok_or_else(|| "Invalid worktree path encoding".to_string())?;

        let output = if let Some(name) = new_branch {
            let name = validate_branch_name(name)?;
            self.exec(
                &["worktree", "add", "-b", name, dest_str, branch],
                dir,
            )?
        } else {
            self.exec(&["worktree", "add", dest_str, branch], dir)?
        };
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(dest_str.to_string())
    }

    pub fn worktree_remove(
        &self,
        dir: &Path,
        worktree_path: &str,
        force: bool,
    ) -> Result<(), String> {
        let dest = validate_worktree_path(worktree_path)?;
        if paths_equal(dir, &dest) {
            return Err("Cannot remove the worktree of the active repository".into());
        }
        let dest_str = dest
            .to_str()
            .ok_or_else(|| "Invalid worktree path encoding".to_string())?;
        let mut args = vec!["worktree", "remove"];
        if force {
            args.push("--force");
        }
        args.push(dest_str);
        let output = self.exec(&args, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn submodule_status(&self, dir: &Path) -> Result<Vec<SubmoduleEntry>, String> {
        let output = self.exec(&["submodule", "status"], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(parse_submodule_status(
            &String::from_utf8_lossy(&output.stdout),
        ))
    }

    pub fn submodule_init(
        &self,
        dir: &Path,
        submodule_path: Option<&str>,
    ) -> Result<(), String> {
        let mut args = vec![
            "submodule".to_string(),
            "update".to_string(),
            "--init".to_string(),
        ];
        if let Some(path) = submodule_path {
            let validated = validate_repo_relative_file(path)?;
            args.push("--".to_string());
            args.push(validated.to_string());
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let output = self.exec(&arg_refs, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn submodule_update(
        &self,
        dir: &Path,
        submodule_path: Option<&str>,
    ) -> Result<(), String> {
        let mut args = vec!["submodule".to_string(), "update".to_string()];
        if let Some(path) = submodule_path {
            let validated = validate_repo_relative_file(path)?;
            args.push("--".to_string());
            args.push(validated.to_string());
        }
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let output = self.exec(&arg_refs, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    /// Git LFS status: version, tracked patterns, and ls-files.
    /// Missing `git-lfs` returns `installed: false` (not an error).
    pub fn lfs_status(&self, dir: &Path) -> Result<LfsStatus, String> {
        let version_output = self.exec(&["lfs", "version"], dir)?;
        if !version_output.status.success() {
            // Missing git-lfs binary (or broken install) — surface as not installed.
            return Ok(LfsStatus {
                installed: false,
                version: None,
                patterns: Vec::new(),
                files: Vec::new(),
            });
        }
        let version = String::from_utf8_lossy(&version_output.stdout)
            .lines()
            .next()
            .unwrap_or("")
            .trim()
            .to_string();

        let patterns = match self.exec(&["lfs", "track"], dir) {
            Ok(output) if output.status.success() => {
                parse_lfs_track_patterns(&String::from_utf8_lossy(&output.stdout))
            }
            _ => Vec::new(),
        };

        let files = match self.exec(&["lfs", "ls-files"], dir) {
            Ok(output) if output.status.success() => {
                parse_lfs_ls_files(&String::from_utf8_lossy(&output.stdout))
            }
            _ => Vec::new(),
        };

        Ok(LfsStatus {
            installed: true,
            version: if version.is_empty() {
                None
            } else {
                Some(version)
            },
            patterns,
            files,
        })
    }

    /// Repo-local `git lfs install --local`.
    pub fn lfs_install(&self, dir: &Path) -> Result<(), String> {
        let output = self.exec(&["lfs", "install", "--local"], dir)?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "git lfs install failed (is git-lfs installed?)".into()
            } else {
                err
            });
        }
        Ok(())
    }

    /// Track a path pattern with Git LFS.
    pub fn lfs_track(&self, dir: &Path, pattern: &str) -> Result<(), String> {
        let pattern = validate_lfs_pattern(pattern)?;
        let output = self.exec(&["lfs", "track", pattern], dir)?;
        if !output.status.success() {
            let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err.is_empty() {
                "git lfs track failed".into()
            } else {
                err
            });
        }
        Ok(())
    }

    /// Line-level blame via `git blame --line-porcelain`.
    pub fn blame_file(
        &self,
        dir: &Path,
        file: &str,
        rev: Option<&str>,
    ) -> Result<Vec<BlameLine>, String> {
        let validated = validate_repo_relative_file(file)?;
        let mut args = vec!["blame".to_string(), "--line-porcelain".to_string()];
        if let Some(r) = rev {
            let trimmed = r.trim();
            if !trimmed.is_empty() {
                validate_blame_rev(trimmed)?;
                args.push(trimmed.to_string());
            }
        }
        args.push("--".to_string());
        args.push(validated.to_string());
        let arg_refs: Vec<&str> = args.iter().map(|s| s.as_str()).collect();
        let output = self.exec(&arg_refs, dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(parse_blame_porcelain(&String::from_utf8_lossy(&output.stdout)))
    }

    pub fn tag_list(&self, dir: &Path) -> Result<Vec<TagEntry>, String> {
        let output = self.exec(
            &[
                "for-each-ref",
                "--format=%(refname:short)%00%(contents:subject)",
                "refs/tags/",
            ],
            dir,
        )?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }

        let mut entries = Vec::new();
        for line in String::from_utf8_lossy(&output.stdout).lines() {
            if let Some((name, msg)) = line.split_once('\0') {
                entries.push(TagEntry {
                    name: name.to_string(),
                    message: if msg.is_empty() {
                        None
                    } else {
                        Some(msg.to_string())
                    },
                });
            }
        }
        Ok(entries)
    }

    pub fn tag_create(&self, dir: &Path, name: &str, message: Option<&str>) -> Result<(), String> {
        let output = match message {
            Some(msg) if !msg.trim().is_empty() => {
                self.exec(&["tag", "-a", name, "-m", msg], dir)?
            }
            _ => self.exec(&["tag", name], dir)?,
        };
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn tag_delete(&self, dir: &Path, name: &str) -> Result<(), String> {
        let output = self.exec(&["tag", "-d", name], dir)?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }

    pub fn apply_cached_patch(
        &self,
        dir: &Path,
        patch: &str,
        mode: ApplyPatchMode,
    ) -> Result<(), String> {
        use std::io::Write;
        use std::process::Stdio;

        let git = self.resolve_git()?;
        let mut args = match mode {
            ApplyPatchMode::Stage => vec!["apply", "--cached"],
            ApplyPatchMode::Unstage => vec!["apply", "--cached", "--reverse"],
            ApplyPatchMode::Discard => vec!["apply", "--reverse"],
        };
        args.push("--");
        let mut child_cmd = crate::process_util::command(git);
        child_cmd
            .args(&args)
            .current_dir(dir)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .env("GIT_TERMINAL_PROMPT", "0");
        let mut child = child_cmd
            .spawn()
            .map_err(|e| format!("Failed to run git apply: {e}"))?;

        if let Some(mut stdin) = child.stdin.take() {
            stdin
                .write_all(patch.as_bytes())
                .map_err(|e| format!("Failed to write patch: {e}"))?;
        }

        let output = child
            .wait_with_output()
            .map_err(|e| format!("git apply failed: {e}"))?;
        if !output.status.success() {
            return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StashEntry {
    pub index: usize,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CommitLogRef {
    pub name: String,
    pub kind: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CommitLogEntry {
    pub sha: String,
    pub subject: String,
    pub author: String,
    pub date: String,
    pub graph: String,
    #[serde(default)]
    pub graph_extra: Vec<String>,
    #[serde(default)]
    pub refs: Vec<CommitLogRef>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitConfigEntry {
    pub key: String,
    pub value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
}

struct PerRepoSearch {
    repo_hit: Option<RepoSearchHit>,
    commits: Vec<CommitSearchHit>,
    warning: Option<CrossRepoSearchWarning>,
}

fn finalize_cross_repo_search(
    mut repo_hits: Vec<RepoSearchHit>,
    mut commit_hits: Vec<CommitSearchHit>,
    warnings: Vec<CrossRepoSearchWarning>,
    limit: usize,
    cancelled: bool,
) -> CrossRepoSearchResult {
    repo_hits.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase()))
            .then_with(|| a.path.cmp(&b.path))
    });
    commit_hits.sort_by(|a, b| {
        b.score
            .cmp(&a.score)
            .then_with(|| b.date.cmp(&a.date))
            .then_with(|| a.repo_name.to_lowercase().cmp(&b.repo_name.to_lowercase()))
            .then_with(|| a.sha.cmp(&b.sha))
    });

    let mut seen: Vec<(String, String)> = Vec::new();
    commit_hits.retain(|hit| {
        let key = (hit.repo_path.to_lowercase(), hit.sha.to_lowercase());
        if seen.contains(&key) {
            false
        } else {
            seen.push(key);
            true
        }
    });

    let total = repo_hits.len() + commit_hits.len();
    let truncated = total > limit;
    repo_hits.truncate(limit);
    let remaining = limit.saturating_sub(repo_hits.len());
    commit_hits.truncate(remaining);

    CrossRepoSearchResult {
        repos: repo_hits,
        commits: commit_hits,
        warnings,
        truncated,
        cancelled,
    }
}

fn repo_display_name(reference: &CrossRepoRef, path_str: &str) -> String {
    let trimmed = reference.name.trim();
    if !trimmed.is_empty() {
        return trimmed.to_string();
    }
    path_str
        .split(['/', '\\'])
        .rev()
        .find(|segment| !segment.trim().is_empty())
        .unwrap_or(path_str)
        .to_string()
}

/// Exact name beats prefix beats substring beats path-only match.
fn repo_name_match_score(query_lower: &str, name: &str, path: &str) -> Option<u32> {
    if query_lower.is_empty() {
        return None;
    }
    let name_lower = name.to_lowercase();
    if name_lower == query_lower {
        return Some(30);
    }
    if name_lower.starts_with(query_lower) {
        return Some(20);
    }
    if name_lower.contains(query_lower) {
        return Some(10);
    }
    if path.to_lowercase().contains(query_lower) {
        return Some(5);
    }
    None
}

fn is_hex_commit_query(query_lower: &str) -> bool {
    (4..=40).contains(&query_lower.len()) && query_lower.chars().all(|c| c.is_ascii_hexdigit())
}

/// `(match_kind, score)` for one commit against the lowercased query.
fn commit_match(
    query_lower: &str,
    sha: &str,
    subject: &str,
    author: &str,
) -> Option<(&'static str, u32)> {
    let sha_lower = sha.to_lowercase();
    if sha_lower == query_lower {
        return Some(("sha", 100));
    }
    if is_hex_commit_query(query_lower) && sha_lower.starts_with(query_lower) {
        return Some(("sha", 95));
    }
    let subject_lower = subject.to_lowercase();
    if subject_lower.contains(query_lower) {
        return Some(("subject", 50));
    }
    let author_lower = author.to_lowercase();
    if author_lower.contains(query_lower) {
        return Some(("author", 20));
    }
    let tokens: Vec<&str> = query_lower
        .split_whitespace()
        .filter(|t| !t.is_empty())
        .collect();
    if tokens.len() > 1 {
        let haystack = format!("{subject_lower} {author_lower} {sha_lower}");
        if tokens.iter().all(|token| haystack.contains(token)) {
            return Some(("subject", 40));
        }
    }
    None
}

fn is_empty_repo_message(stderr: &str) -> bool {
    stderr.contains("does not have any commits")
        || stderr.contains("unknown revision")
        || stderr.contains("bad revision 'HEAD'")
}

fn truncate_search_message(message: &str) -> String {
    let first = message.lines().next().unwrap_or("").trim();
    let text: String = first.chars().take(240).collect();
    if text.is_empty() {
        "Repository could not be searched".to_string()
    } else {
        text
    }
}

fn display_ref_name(full: &str) -> String {
    full.strip_prefix("refs/heads/")
        .or_else(|| full.strip_prefix("refs/tags/"))
        .or_else(|| full.strip_prefix("refs/remotes/"))
        .unwrap_or(full)
        .to_string()
}

fn classify_decoration(item: &str) -> CommitLogRef {
    if let Some(rest) = item.strip_prefix("HEAD -> ") {
        return CommitLogRef {
            name: display_ref_name(rest.trim()),
            kind: "head".to_string(),
        };
    }
    if item == "HEAD" {
        return CommitLogRef {
            name: "HEAD".to_string(),
            kind: "head".to_string(),
        };
    }
    if let Some(rest) = item.strip_prefix("tag: ") {
        return CommitLogRef {
            name: display_ref_name(rest.trim()),
            kind: "tag".to_string(),
        };
    }
    if item.starts_with("refs/tags/") {
        return CommitLogRef {
            name: display_ref_name(item),
            kind: "tag".to_string(),
        };
    }
    if item.starts_with("refs/heads/") {
        return CommitLogRef {
            name: display_ref_name(item),
            kind: "branch".to_string(),
        };
    }
    if item.starts_with("refs/remotes/") {
        return CommitLogRef {
            name: display_ref_name(item),
            kind: "remote".to_string(),
        };
    }
    if item.starts_with("refs/") {
        return CommitLogRef {
            name: item.strip_prefix("refs/").unwrap_or(item).to_string(),
            kind: "other".to_string(),
        };
    }
    // Short --decorate forms: "tag: v1", "origin/main", "feature".
    if item.contains('/') {
        return CommitLogRef {
            name: item.to_string(),
            kind: "remote".to_string(),
        };
    }
    CommitLogRef {
        name: item.to_string(),
        kind: "branch".to_string(),
    }
}

/// Parse `%D` / `%d` decorations into structured refs.
fn parse_decorations(raw: &str) -> Vec<CommitLogRef> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let inner = trimmed
        .strip_prefix('(')
        .and_then(|s| s.strip_suffix(')'))
        .unwrap_or(trimmed)
        .trim();
    inner
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(classify_decoration)
        .collect()
}

fn parse_config_line(line: &str) -> Option<GitConfigEntry> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return None;
    }

    if let Some((origin, rest)) = trimmed.split_once('\t') {
        if let Some(origin_path) = origin.strip_prefix("file:") {
            if let Some((key, value)) = rest.split_once('=') {
                return Some(GitConfigEntry {
                    key: key.to_string(),
                    value: value.to_string(),
                    origin: Some(origin_path.to_string()),
                });
            }
        }
    }

    let (key, value) = trimmed.split_once('=')?;
    Some(GitConfigEntry {
        key: key.to_string(),
        value: value.to_string(),
        origin: None,
    })
}

fn find_system_git() -> Option<PathBuf> {
    #[cfg(windows)]
    {
        let output = crate::process_util::command("where")
            .arg("git")
            .output()
            .ok()?;
        if !output.status.success() {
            return None;
        }
        let line = String::from_utf8_lossy(&output.stdout)
            .lines()
            .next()?
            .trim()
            .to_string();
        if line.is_empty() {
            None
        } else {
            Some(PathBuf::from(line))
        }
    }
    #[cfg(not(windows))]
    {
        use std::process::Command;
        let output = Command::new("which").arg("git").output().ok()?;
        if !output.status.success() {
            return None;
        }
        let line = String::from_utf8_lossy(&output.stdout)
            .lines()
            .next()?
            .trim()
            .to_string();
        if line.is_empty() {
            None
        } else {
            Some(PathBuf::from(line))
        }
    }
}

fn is_protected_branch(name: &str, current: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    name == current
        || lower == "main"
        || lower == "master"
        || lower == "head"
}

fn validate_branch_name(name: &str) -> Result<&str, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Branch name is empty".into());
    }
    if trimmed.contains('\0')
        || trimmed.contains("..")
        || trimmed.starts_with('-')
        || trimmed.contains([' ', '\\', '\t', '\n', '\r'])
    {
        return Err("Invalid branch name".into());
    }
    Ok(trimmed)
}

fn validate_remote_name(name: &str) -> Result<&str, String> {
    let trimmed = name.trim();
    if trimmed.is_empty() {
        return Err("Remote name is empty".into());
    }
    if trimmed.contains('\0')
        || trimmed.contains("..")
        || trimmed.starts_with('-')
        || trimmed.contains([' ', '\\', '/', '\t', '\n', '\r'])
    {
        return Err("Invalid remote name".into());
    }
    Ok(trimmed)
}

fn validate_remote_url(url: &str) -> Result<&str, String> {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Err("Remote URL is empty".into());
    }
    if trimmed.contains('\0') || trimmed.contains([' ', '\t', '\n', '\r']) {
        return Err("Invalid remote URL".into());
    }
    Ok(trimmed)
}

/// Parse `git reflog --format=%H%x00%gd%x00%gs%x00%cr` lines.
fn parse_reflog(stdout: &str) -> Vec<ReflogEntry> {
    let mut entries = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim_end_matches('\r');
        if trimmed.is_empty() {
            continue;
        }
        let parts: Vec<&str> = trimmed.split('\0').collect();
        if parts.len() < 4 {
            continue;
        }
        let sha = parts[0].trim();
        let selector = parts[1].trim();
        let subject = parts[2].trim();
        let relative_time = parts[3].trim();
        if sha.is_empty() || selector.is_empty() {
            continue;
        }
        if !sha.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        entries.push(ReflogEntry {
            sha: sha.to_string(),
            selector: selector.to_string(),
            subject: subject.to_string(),
            relative_time: relative_time.to_string(),
        });
    }
    entries
}

/// Parse `git remote -v` into unique remotes with fetch/push URLs.
fn parse_remote_v(stdout: &str) -> Vec<RemoteEntry> {
    let mut order: Vec<String> = Vec::new();
    let mut map: std::collections::HashMap<String, (String, String)> =
        std::collections::HashMap::new();

    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let name = match parts.next() {
            Some(n) if !n.is_empty() => n,
            _ => continue,
        };
        let url = match parts.next() {
            Some(u) if !u.is_empty() => u,
            _ => continue,
        };
        let kind = parts.next().unwrap_or("");
        if !map.contains_key(name) {
            order.push(name.to_string());
            map.insert(name.to_string(), (String::new(), String::new()));
        }
        if let Some(entry) = map.get_mut(name) {
            if kind == "(fetch)" {
                entry.0 = url.to_string();
            } else if kind == "(push)" {
                entry.1 = url.to_string();
            } else if entry.0.is_empty() {
                entry.0 = url.to_string();
            }
        }
    }

    order
        .into_iter()
        .filter_map(|name| {
            let (fetch, push) = map.remove(&name)?;
            let push_url = if push.is_empty() {
                fetch.clone()
            } else {
                push
            };
            Some(RemoteEntry {
                name,
                fetch_url: fetch,
                push_url,
            })
        })
        .collect()
}

fn paths_equal(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| {
        p.to_string_lossy()
            .replace('/', "\\")
            .trim_end_matches('\\')
            .to_ascii_lowercase()
    };
    norm(a) == norm(b)
}

/// Absolute worktree destination (same blocked dirs as repo open).
fn validate_worktree_path(input: &str) -> Result<PathBuf, String> {
    let trimmed = input.trim();
    if trimmed.is_empty() {
        return Err("Worktree path is empty".into());
    }
    if trimmed.contains('\0') {
        return Err("Worktree path contains NUL".into());
    }
    let path = PathBuf::from(trimmed);
    let normalized = path
        .components()
        .collect::<PathBuf>()
        .to_string_lossy()
        .to_string();
    if normalized.contains("..") {
        return Err("Worktree path must not contain .. segments".into());
    }
    if !path.is_absolute() {
        return Err("Worktree path must be absolute".into());
    }
    let blocked = ["\\Windows\\", "\\Program Files\\", "\\Program Files (x86)\\"];
    let lower = normalized.to_lowercase();
    for prefix in blocked {
        if lower.contains(&prefix.to_lowercase()) {
            return Err("Worktree path is in a blocked system directory".into());
        }
    }
    Ok(path)
}

/// Parse `git submodule status` lines (`[ -+U]<sha> <path> [(describe)]`).
fn parse_submodule_status(stdout: &str) -> Vec<SubmoduleEntry> {
    let mut entries = Vec::new();
    for line in stdout.lines() {
        if line.is_empty() {
            continue;
        }
        let mut chars = line.chars();
        let prefix = chars.next();
        let state = match prefix {
            Some(' ') => "ok",
            Some('-') => "uninitialized",
            Some('+') => "modified",
            Some('U') => "conflict",
            _ => continue,
        };
        let rest: String = chars.collect();
        let rest = rest.trim_start();
        let (sha, after_sha) = match rest.split_once(char::is_whitespace) {
            Some(parts) => parts,
            None => continue,
        };
        if sha.is_empty() {
            continue;
        }
        let after_sha = after_sha.trim_start();
        let (path, describe) = if let Some(open) = after_sha.rfind(" (") {
            if after_sha.ends_with(')') {
                let path = after_sha[..open].trim_end();
                let describe = &after_sha[open + 2..after_sha.len() - 1];
                (path, Some(describe.to_string()))
            } else {
                (after_sha, None)
            }
        } else {
            (after_sha, None)
        };
        if path.is_empty() {
            continue;
        }
        entries.push(SubmoduleEntry {
            path: path.to_string(),
            sha: sha.to_string(),
            state: state.to_string(),
            describe,
        });
    }
    entries
}

fn parse_worktree_porcelain(stdout: &str) -> Vec<WorktreeEntry> {
    let mut entries = Vec::new();
    let mut current: Option<WorktreeEntry> = None;

    let flush = |current: &mut Option<WorktreeEntry>, entries: &mut Vec<WorktreeEntry>| {
        if let Some(entry) = current.take() {
            entries.push(entry);
        }
    };

    for line in stdout.lines() {
        if line.is_empty() {
            flush(&mut current, &mut entries);
            continue;
        }
        if let Some(path) = line.strip_prefix("worktree ") {
            flush(&mut current, &mut entries);
            current = Some(WorktreeEntry {
                path: path.to_string(),
                head: String::new(),
                branch: None,
                bare: false,
                detached: false,
                locked: false,
                prunable: false,
            });
            continue;
        }
        let Some(entry) = current.as_mut() else {
            continue;
        };
        if let Some(head) = line.strip_prefix("HEAD ") {
            entry.head = head.to_string();
        } else if let Some(branch) = line.strip_prefix("branch ") {
            let short = branch
                .strip_prefix("refs/heads/")
                .unwrap_or(branch)
                .to_string();
            entry.branch = Some(short);
        } else if line == "detached" {
            entry.detached = true;
        } else if line == "bare" {
            entry.bare = true;
        } else if line == "locked" || line.starts_with("locked ") {
            entry.locked = true;
        } else if line == "prunable" || line.starts_with("prunable ") {
            entry.prunable = true;
        }
    }
    flush(&mut current, &mut entries);
    entries
}

/// Parse `git rev-list --left-right --count A...B` stdout (`left\tright`).
fn parse_left_right_count(raw: &str) -> Result<(u32, u32), String> {
    let trimmed = raw.trim();
    let (left, right) = trimmed
        .split_once(|c: char| c == '\t' || c == ' ')
        .ok_or_else(|| format!("Unexpected rev-list count output: {trimmed}"))?;
    let behind = left
        .trim()
        .parse::<u32>()
        .map_err(|_| format!("Invalid behind count: {left}"))?;
    let ahead = right
        .trim()
        .parse::<u32>()
        .map_err(|_| format!("Invalid ahead count: {right}"))?;
    Ok((behind, ahead))
}

/// Allow HEAD / common symbolic revs or a hex SHA prefix for blame.
fn validate_blame_rev(rev: &str) -> Result<(), String> {
    if rev == "HEAD" || rev == "@" {
        return Ok(());
    }
    if rev.chars().all(|c| c.is_ascii_hexdigit()) && (4..=40).contains(&rev.len()) {
        return Ok(());
    }
    Err("Invalid blame revision".into())
}

/// Parse `git blame --line-porcelain` stdout into per-line records.
fn parse_blame_porcelain(stdout: &str) -> Vec<BlameLine> {
    let mut lines = Vec::new();
    let mut sha = String::new();
    let mut author = String::new();
    let mut author_time: i64 = 0;
    let mut summary = String::new();
    let mut line_number: u32 = 0;
    let mut expect_content = false;

    for raw in stdout.split_inclusive('\n') {
        let line = raw.trim_end_matches(['\r', '\n']);
        if expect_content {
            let content = line.strip_prefix('\t').unwrap_or(line).to_string();
            lines.push(BlameLine {
                sha: sha.clone(),
                author: author.clone(),
                author_time,
                summary: summary.clone(),
                content,
                line_number,
            });
            expect_content = false;
            continue;
        }

        if line.starts_with('\t') {
            // Fallback if a content line arrives without prior header close.
            let content = line[1..].to_string();
            lines.push(BlameLine {
                sha: sha.clone(),
                author: author.clone(),
                author_time,
                summary: summary.clone(),
                content,
                line_number,
            });
            continue;
        }

        if line.is_empty() {
            continue;
        }

        if let Some((maybe_sha, rest)) = line.split_once(' ') {
            if maybe_sha.len() == 40
                && maybe_sha.chars().all(|c| c.is_ascii_hexdigit())
            {
                sha = maybe_sha.to_string();
                // header: <sha> <orig> <final> [group]
                let parts: Vec<&str> = rest.split_whitespace().collect();
                if parts.len() >= 2 {
                    if let Ok(n) = parts[1].parse::<u32>() {
                        line_number = n;
                    }
                }
                continue;
            }
        }

        if let Some(value) = line.strip_prefix("author ") {
            author = value.to_string();
        } else if let Some(value) = line.strip_prefix("author-time ") {
            author_time = value.parse().unwrap_or(0);
        } else if let Some(value) = line.strip_prefix("summary ") {
            summary = value.to_string();
        } else if line.starts_with("filename ") {
            expect_content = true;
        }
    }

    lines
}

/// Reject absolute paths and `..` so pathspecs stay inside the repo worktree.
fn validate_repo_relative_file(file: &str) -> Result<&str, String> {
    let trimmed = file.trim();
    if trimmed.is_empty() {
        return Err("File path is empty".into());
    }
    if trimmed.contains('\0') {
        return Err("File path contains NUL".into());
    }
    let path = Path::new(trimmed);
    if path.is_absolute() {
        return Err("File path must be relative to the repository".into());
    }
    if path.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("File path must not contain ..".into());
    }
    Ok(trimmed)
}

/// Validate a `git lfs track` pattern (globs allowed; no absolute/`..`/NUL).
fn validate_lfs_pattern(pattern: &str) -> Result<&str, String> {
    let trimmed = pattern.trim();
    if trimmed.is_empty() {
        return Err("LFS pattern is empty".into());
    }
    if trimmed.contains('\0') {
        return Err("LFS pattern contains NUL".into());
    }
    if trimmed.len() > 260 {
        return Err("LFS pattern is too long".into());
    }
    if trimmed.starts_with('/') || trimmed.starts_with('\\') {
        return Err("LFS pattern must be relative".into());
    }
    // Drive-letter absolute paths on Windows
    let bytes = trimmed.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && bytes[0].is_ascii_alphabetic() {
        return Err("LFS pattern must be relative".into());
    }
    if trimmed.split(['/', '\\']).any(|seg| seg == "..") {
        return Err("LFS pattern must not contain ..".into());
    }
    Ok(trimmed)
}

/// Parse `git lfs track` listing lines like `Listing tracked patterns\n    *.psd (.gitattributes)`.
fn parse_lfs_track_patterns(stdout: &str) -> Vec<String> {
    let mut patterns = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty()
            || trimmed.starts_with("Listing ")
            || trimmed.starts_with("This will ")
        {
            continue;
        }
        let pattern = trimmed
            .split_whitespace()
            .next()
            .unwrap_or("")
            .trim()
            .to_string();
        if !pattern.is_empty() && !patterns.iter().any(|p| p == &pattern) {
            patterns.push(pattern);
        }
    }
    patterns
}

/// Parse `git lfs ls-files` lines: `oid * path` or `oid - path`.
fn parse_lfs_ls_files(stdout: &str) -> Vec<LfsFileEntry> {
    let mut files = Vec::new();
    for line in stdout.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        // Format: `<oid> <flag> <path>` — path may contain spaces after the flag.
        let mut parts = trimmed.split_whitespace();
        let Some(_oid) = parts.next() else {
            continue;
        };
        let Some(_flag) = parts.next() else {
            files.push(LfsFileEntry {
                path: trimmed.to_string(),
            });
            continue;
        };
        let path = parts.collect::<Vec<_>>().join(" ");
        if !path.is_empty() {
            files.push(LfsFileEntry { path });
        }
    }
    files
}

/// Parse `git status -b --porcelain` header after the `## ` prefix.
/// Examples: `main`, `main...origin/main`, `main...origin/main [ahead 1]`,
/// `HEAD (no branch)`.
fn parse_status_branch_header(header: &str) -> String {
    let trimmed = header.trim();
    if trimmed.is_empty() {
        return String::new();
    }
    if trimmed.starts_with("HEAD (no branch)") {
        return String::new();
    }
    let without_tracking = trimmed.split_once("...").map(|(local, _)| local).unwrap_or(trimmed);
    let name = without_tracking.split_whitespace().next().unwrap_or("").trim();
    name.to_string()
}

fn find_bundled_git(extra_paths: &[PathBuf]) -> Option<PathBuf> {
    let mut candidates = vec![
        PathBuf::from("resources/git/cmd/git.exe"),
        PathBuf::from("resources/git/bin/git.exe"),
    ];
    candidates.extend(extra_paths.iter().cloned());

    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        candidates.push(
            PathBuf::from(local)
                .join("GitLurk")
                .join("git")
                .join("cmd")
                .join("git.exe"),
        );
    }

    for path in candidates {
        if path.exists() {
            return Some(path);
        }
    }
    None
}

#[cfg(test)]
mod tests {
    use super::{
        commit_match, is_hex_commit_query, is_protected_branch, parse_blame_porcelain,
        parse_decorations, parse_left_right_count, parse_lfs_ls_files, parse_lfs_track_patterns,
        parse_reflog, parse_remote_v, parse_status_branch_header, parse_submodule_status,
        parse_worktree_porcelain, repo_name_match_score, validate_blame_rev, validate_branch_name,
        validate_lfs_pattern, validate_remote_name, validate_remote_url,
        validate_repo_relative_file, validate_worktree_path, CommitLogRef, CrossRepoRef,
        GitService,
    };
    use std::path::{Path, PathBuf};
    use std::sync::atomic::{AtomicBool, AtomicU32, Ordering as AtomicOrdering};

    #[test]
    fn parses_plain_branch() {
        assert_eq!(parse_status_branch_header("main"), "main");
    }

    #[test]
    fn parses_tracking_branch() {
        assert_eq!(
            parse_status_branch_header("feature/x...origin/feature/x"),
            "feature/x"
        );
    }

    #[test]
    fn parses_ahead_behind() {
        assert_eq!(
            parse_status_branch_header("main...origin/main [ahead 1, behind 2]"),
            "main"
        );
    }

    #[test]
    fn parses_detached_head() {
        assert_eq!(parse_status_branch_header("HEAD (no branch)"), "");
    }

    #[test]
    fn accepts_relative_file() {
        assert_eq!(
            validate_repo_relative_file("src/lib/foo.ts").unwrap(),
            "src/lib/foo.ts"
        );
    }

    #[test]
    fn rejects_parent_dir_file() {
        assert!(validate_repo_relative_file("../secret").is_err());
        assert!(validate_repo_relative_file("a/../../b").is_err());
    }

    #[test]
    fn protects_main_and_current() {
        assert!(is_protected_branch("main", "feature"));
        assert!(is_protected_branch("Master", "feature"));
        assert!(is_protected_branch("feature", "feature"));
        assert!(!is_protected_branch("feature/x", "main"));
    }

    #[test]
    fn validates_branch_names() {
        assert_eq!(validate_branch_name("feature/x").unwrap(), "feature/x");
        assert!(validate_branch_name("-bad").is_err());
        assert!(validate_branch_name("has space").is_err());
    }

    #[test]
    fn validates_blame_revs() {
        assert!(validate_blame_rev("HEAD").is_ok());
        assert!(validate_blame_rev("abcdef12").is_ok());
        assert!(validate_blame_rev("../evil").is_err());
        assert!(validate_blame_rev("main").is_err());
    }

    #[test]
    fn parses_left_right_rev_list_counts() {
        assert_eq!(parse_left_right_count("3\t5").unwrap(), (3, 5));
        assert_eq!(parse_left_right_count("0 12").unwrap(), (0, 12));
        assert!(parse_left_right_count("nope").is_err());
    }

    #[test]
    fn validates_worktree_paths() {
        assert!(validate_worktree_path("D:/repos/feature-wt").is_ok());
        assert!(validate_worktree_path("relative/path").is_err());
        assert!(validate_worktree_path("D:/repos/../Windows").is_err());
    }

    #[test]
    fn parses_worktree_porcelain_list() {
        let sample = "\
worktree /repos/main
HEAD abcdef0123456789abcdef0123456789abcdef01
branch refs/heads/main

worktree /repos/feature
HEAD fedcba9876543210fedcba9876543210fedcba98
branch refs/heads/feature/x

worktree /repos/detached
HEAD 1111111111111111111111111111111111111111
detached
";
        let entries = parse_worktree_porcelain(sample);
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0].path, "/repos/main");
        assert_eq!(entries[0].branch.as_deref(), Some("main"));
        assert!(!entries[0].detached);
        assert_eq!(entries[1].branch.as_deref(), Some("feature/x"));
        assert!(entries[2].detached);
        assert!(entries[2].branch.is_none());
    }

    #[test]
    fn parses_blame_porcelain_lines() {
        let sample = "\
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 1 1 2
author Alice
author-mail <a@example.com>
author-time 1700000000
author-tz +0000
committer Alice
committer-mail <a@example.com>
committer-time 1700000000
committer-tz +0000
summary First line
filename src/demo.ts
\tconst a = 1;
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa 2 2
author Alice
author-mail <a@example.com>
author-time 1700000000
author-tz +0000
committer Alice
committer-mail <a@example.com>
committer-time 1700000000
committer-tz +0000
summary First line
filename src/demo.ts
\tconst b = 2;
bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb 3 3 1
author Bob
author-mail <b@example.com>
author-time 1700001000
author-tz +0000
committer Bob
committer-mail <b@example.com>
committer-time 1700001000
committer-tz +0000
summary Second author
filename src/demo.ts
\tconst c = 3;
";
        let lines = parse_blame_porcelain(sample);
        assert_eq!(lines.len(), 3);
        assert_eq!(lines[0].sha, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
        assert_eq!(lines[0].author, "Alice");
        assert_eq!(lines[0].author_time, 1700000000);
        assert_eq!(lines[0].summary, "First line");
        assert_eq!(lines[0].content, "const a = 1;");
        assert_eq!(lines[0].line_number, 1);
        assert_eq!(lines[2].author, "Bob");
        assert_eq!(lines[2].content, "const c = 3;");
        assert_eq!(lines[2].line_number, 3);
    }

    #[test]
    fn parses_submodule_status_lines() {
        let sample = " abcdef0123456789abcdef0123456789abcdef01 vendor/ok (v1.0.0-1-gabcdef)
-1111111111111111111111111111111111111111 vendor/missing
+2222222222222222222222222222222222222222 libs/changed (heads/main)
U3333333333333333333333333333333333333333 libs/conflict
";
        let entries = parse_submodule_status(sample);
        assert_eq!(entries.len(), 4);
        assert_eq!(entries[0].path, "vendor/ok");
        assert_eq!(entries[0].state, "ok");
        assert_eq!(
            entries[0].sha,
            "abcdef0123456789abcdef0123456789abcdef01"
        );
        assert_eq!(entries[0].describe.as_deref(), Some("v1.0.0-1-gabcdef"));
        assert_eq!(entries[1].path, "vendor/missing");
        assert_eq!(entries[1].state, "uninitialized");
        assert!(entries[1].describe.is_none());
        assert_eq!(entries[2].state, "modified");
        assert_eq!(entries[2].describe.as_deref(), Some("heads/main"));
        assert_eq!(entries[3].state, "conflict");
        assert_eq!(entries[3].sha, "3333333333333333333333333333333333333333");
    }

    #[test]
    fn parses_reflog_null_separated_lines() {
        let sample = "\
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\0HEAD@{0}\0commit: Latest\02 hours ago
bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\0HEAD@{1}\0commit (amend): Previous\01 day ago
not-a-sha\0HEAD@{2}\0junk\03 days ago
";
        let entries = parse_reflog(sample);
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].selector, "HEAD@{0}");
        assert_eq!(entries[0].subject, "commit: Latest");
        assert_eq!(entries[0].relative_time, "2 hours ago");
        assert_eq!(
            entries[1].sha,
            "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
        );
        assert_eq!(entries[1].subject, "commit (amend): Previous");
    }

    #[test]
    fn parses_remote_v_fetch_and_push() {
        let sample = "\
origin\thttps://github.com/acme/demo.git (fetch)
origin\thttps://github.com/acme/demo.git (push)
upstream\tgit@github.com:acme/upstream.git (fetch)
upstream\tgit@github.com:acme/upstream.git (push)
";
        let remotes = parse_remote_v(sample);
        assert_eq!(remotes.len(), 2);
        assert_eq!(remotes[0].name, "origin");
        assert_eq!(
            remotes[0].fetch_url,
            "https://github.com/acme/demo.git"
        );
        assert_eq!(remotes[0].push_url, "https://github.com/acme/demo.git");
        assert_eq!(remotes[1].name, "upstream");
        assert!(remotes[1].fetch_url.starts_with("git@"));
    }

    #[test]
    fn validates_remote_names_and_urls() {
        assert_eq!(validate_remote_name("origin").unwrap(), "origin");
        assert!(validate_remote_name("bad/name").is_err());
        assert!(validate_remote_name("-x").is_err());
        assert_eq!(
            validate_remote_url("https://github.com/a/b.git").unwrap(),
            "https://github.com/a/b.git"
        );
        assert!(validate_remote_url("has space").is_err());
        assert!(validate_remote_url("").is_err());
    }

    #[test]
    fn parses_lfs_track_and_ls_files() {
        let track = "\
Listing tracked patterns
    *.psd (.gitattributes)
    assets/** (.gitattributes)
";
        let patterns = parse_lfs_track_patterns(track);
        assert_eq!(patterns, vec!["*.psd".to_string(), "assets/**".to_string()]);

        let ls = "\
abcdef0123456789abcdef0123456789abcdef01 * assets/hero.psd
1111111111111111111111111111111111111111 - fonts/big.ttf
";
        let files = parse_lfs_ls_files(ls);
        assert_eq!(files.len(), 2);
        assert_eq!(files[0].path, "assets/hero.psd");
        assert_eq!(files[1].path, "fonts/big.ttf");
    }

    #[test]
    fn validates_lfs_patterns() {
        assert_eq!(validate_lfs_pattern("*.psd").unwrap(), "*.psd");
        assert_eq!(validate_lfs_pattern("assets/**").unwrap(), "assets/**");
        assert!(validate_lfs_pattern("").is_err());
        assert!(validate_lfs_pattern("../secret").is_err());
        assert!(validate_lfs_pattern("/abs/*.bin").is_err());
        assert!(validate_lfs_pattern("C:\\abs\\*.bin").is_err());
    }

    fn cref(name: &str, kind: &str) -> CommitLogRef {
        CommitLogRef {
            name: name.to_string(),
            kind: kind.to_string(),
        }
    }

    #[test]
    fn parses_current_branch_decorations() {
        assert_eq!(
            parse_decorations(
                "HEAD -> refs/heads/main, tag: refs/tags/v1.0, refs/remotes/origin/main"
            ),
            vec![
                cref("main", "head"),
                cref("v1.0", "tag"),
                cref("origin/main", "remote"),
            ]
        );
    }

    #[test]
    fn parses_detached_head_decoration() {
        assert_eq!(parse_decorations("HEAD"), vec![cref("HEAD", "head")]);
    }

    #[test]
    fn parses_local_and_remote_branch_decorations() {
        assert_eq!(
            parse_decorations("refs/remotes/origin/feature, refs/heads/feature"),
            vec![cref("origin/feature", "remote"), cref("feature", "branch")]
        );
        assert_eq!(
            parse_decorations("refs/heads/merged-feat"),
            vec![cref("merged-feat", "branch")]
        );
    }

    #[test]
    fn parses_tag_decoration() {
        assert_eq!(
            parse_decorations("tag: refs/tags/v1.0"),
            vec![cref("v1.0", "tag")]
        );
    }

    #[test]
    fn parses_empty_decorations() {
        assert!(parse_decorations("").is_empty());
        assert!(parse_decorations("   ").is_empty());
    }

    #[test]
    fn parses_short_and_wrapped_decorations() {
        assert_eq!(
            parse_decorations("HEAD -> main, tag: v1.0, origin/main"),
            vec![
                cref("main", "head"),
                cref("v1.0", "tag"),
                cref("origin/main", "remote"),
            ]
        );
        assert_eq!(parse_decorations("(HEAD)"), vec![cref("HEAD", "head")]);
        assert_eq!(
            parse_decorations("refs/stash"),
            vec![cref("stash", "other")]
        );
    }

    fn test_temp_dir(label: &str) -> PathBuf {
        static COUNTER: AtomicU32 = AtomicU32::new(0);
        let unique = COUNTER.fetch_add(1, AtomicOrdering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "gitlurk-cross-repo-search-{}-{label}-{unique}",
            std::process::id()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn remove_test_dir(dir: &Path) {
        let _ = std::fs::remove_dir_all(dir);
    }

    fn run_git(dir: &Path, args: &[&str]) -> String {
        let output = std::process::Command::new("git")
            .args(args)
            .current_dir(dir)
            .env("GIT_TERMINAL_PROMPT", "0")
            .output()
            .expect("git must be available for cross-repo search tests");
        assert!(
            output.status.success(),
            "git {args:?} failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
        String::from_utf8_lossy(&output.stdout).trim().to_string()
    }

    fn make_test_repo(label: &str, subjects: &[&str]) -> PathBuf {
        let dir = test_temp_dir(label);
        run_git(&dir, &["init", "-q"]);
        run_git(&dir, &["config", "user.email", "search-test@example.com"]);
        run_git(&dir, &["config", "user.name", "Search Test"]);
        run_git(&dir, &["config", "commit.gpgsign", "false"]);
        for (index, subject) in subjects.iter().enumerate() {
            std::fs::write(
                dir.join(format!("file{index}.txt")),
                format!("content {index}\n"),
            )
            .unwrap();
            run_git(&dir, &["add", "."]);
            run_git(&dir, &["commit", "-q", "-m", subject]);
        }
        dir
    }

    fn cross_ref(dir: &Path, name: &str) -> CrossRepoRef {
        CrossRepoRef {
            path: dir.to_string_lossy().to_string(),
            name: name.to_string(),
        }
    }

    #[test]
    fn cross_repo_search_scores_repo_names() {
        assert_eq!(
            repo_name_match_score("alpha", "Alpha", "/x/Alpha"),
            Some(30)
        );
        assert_eq!(repo_name_match_score("alp", "Alpha", "/x/Alpha"), Some(20));
        assert_eq!(repo_name_match_score("pha", "Alpha", "/x/Alpha"), Some(10));
        assert_eq!(
            repo_name_match_score("repos", "Alpha", "/repos/alpha"),
            Some(5)
        );
        assert_eq!(repo_name_match_score("zzz", "Alpha", "/x/Alpha"), None);
        assert_eq!(repo_name_match_score("", "Alpha", "/x/Alpha"), None);
    }

    #[test]
    fn cross_repo_search_matches_commits() {
        let sha = "abc1234".to_string() + &"0".repeat(33);
        assert_eq!(
            commit_match("abc1234", &sha, "other", "Bob"),
            Some(("sha", 95))
        );
        assert_eq!(commit_match(&sha, &sha, "other", "Bob"), Some(("sha", 100)));
        assert_eq!(
            commit_match("login", &sha, "Fix Login bug", "Bob"),
            Some(("subject", 50))
        );
        assert_eq!(
            commit_match("alice", &sha, "Fix bug", "Alice Liddell"),
            Some(("author", 20))
        );
        assert_eq!(
            commit_match("fix login", &sha, "Login fix", "Bob"),
            Some(("subject", 40))
        );
        assert_eq!(commit_match("nope", &sha, "Fix bug", "Bob"), None);
        assert!(is_hex_commit_query("abc1234"));
        assert!(!is_hex_commit_query("abc"));
        assert!(!is_hex_commit_query("zzzz"));
        assert!(!is_hex_commit_query(&"a".repeat(41)));
    }

    #[test]
    fn cross_repo_search_finds_repo_name_and_commit_subjects() {
        let alpha = make_test_repo("alpha", &["initial commit", "fix login redirect"]);
        let beta = make_test_repo("beta", &["fix login page"]);
        let service = GitService::new();
        let cancelled = AtomicBool::new(false);
        let refs = vec![
            cross_ref(&alpha, "alpha-service"),
            cross_ref(&beta, "beta-service"),
        ];

        let by_commit = service.search_repos("login", &refs, 50, 2, &cancelled);
        assert!(!by_commit.cancelled);
        assert!(by_commit.warnings.is_empty(), "{:?}", by_commit.warnings);
        assert_eq!(by_commit.commits.len(), 2);
        assert!(by_commit
            .commits
            .iter()
            .all(|hit| hit.subject.to_lowercase().contains("login")));

        let by_repo = service.search_repos("alpha", &refs, 50, 2, &cancelled);
        assert_eq!(by_repo.repos.len(), 1);
        assert_eq!(by_repo.repos[0].name, "alpha-service");

        remove_test_dir(&alpha);
        remove_test_dir(&beta);
    }

    #[test]
    fn cross_repo_search_warns_for_missing_and_broken_repos() {
        let good = make_test_repo("good", &["needle in haystack"]);
        let broken = test_temp_dir("broken");
        std::fs::write(broken.join("README.txt"), "not a git repository\n").unwrap();
        let missing = std::env::temp_dir().join(format!(
            "gitlurk-cross-repo-search-missing-{}",
            std::process::id()
        ));
        let service = GitService::new();
        let cancelled = AtomicBool::new(false);
        let refs = vec![
            cross_ref(&good, "good-repo"),
            CrossRepoRef {
                path: missing.to_string_lossy().to_string(),
                name: "ghost-repo".to_string(),
            },
            cross_ref(&broken, "broken-repo"),
        ];

        let result = service.search_repos("needle", &refs, 50, 2, &cancelled);
        assert_eq!(result.commits.len(), 1);
        assert_eq!(result.commits[0].repo_name, "good-repo");
        assert_eq!(result.warnings.len(), 2, "{:?}", result.warnings);
        assert!(result
            .warnings
            .iter()
            .any(|w| w.name == "ghost-repo" && w.message.contains("does not exist")));
        assert!(result.warnings.iter().any(|w| w.name == "broken-repo"));

        remove_test_dir(&good);
        remove_test_dir(&broken);
    }

    #[test]
    fn cross_repo_search_finds_exact_full_and_short_hashes() {
        let repo = make_test_repo("hashrepo", &["first needle", "second change"]);
        let full = run_git(&repo, &["rev-parse", "HEAD~1"]);
        let short = &full[..7];
        let service = GitService::new();
        let cancelled = AtomicBool::new(false);
        let refs = vec![cross_ref(&repo, "hash-repo")];

        for query in [full.as_str(), short, &full.to_uppercase()] {
            let result = service.search_repos(query, &refs, 50, 1, &cancelled);
            assert_eq!(
                result.commits.len(),
                1,
                "query {query}: {:?}",
                result.commits
            );
            assert_eq!(result.commits[0].sha, full);
            assert_eq!(result.commits[0].match_kind, "sha");
            assert_eq!(result.commits[0].subject, "first needle");
        }

        remove_test_dir(&repo);
    }

    #[test]
    fn cross_repo_search_respects_limit_and_reports_truncation() {
        let repo = make_test_repo("limitrepo", &["needle one", "needle two", "needle three"]);
        let service = GitService::new();
        let cancelled = AtomicBool::new(false);
        let refs = vec![cross_ref(&repo, "limit-repo")];

        let result = service.search_repos("needle", &refs, 2, 1, &cancelled);
        assert!(result.repos.len() + result.commits.len() <= 2);
        assert_eq!(result.commits.len(), 2);
        assert!(result.truncated);

        remove_test_dir(&repo);
    }

    #[test]
    fn cross_repo_search_honours_cancellation_and_empty_query() {
        let repo = make_test_repo("cancelrepo", &["needle here"]);
        let service = GitService::new();
        let refs = vec![cross_ref(&repo, "cancel-repo")];

        let cancelled = AtomicBool::new(true);
        let result = service.search_repos("needle", &refs, 50, 1, &cancelled);
        assert!(result.cancelled);
        assert!(result.commits.is_empty());
        assert!(result.repos.is_empty());

        let not_cancelled = AtomicBool::new(false);
        let empty = service.search_repos("   ", &refs, 50, 1, &not_cancelled);
        assert!(!empty.cancelled);
        assert!(empty.commits.is_empty());
        assert!(empty.repos.is_empty());
        assert!(empty.warnings.is_empty());

        remove_test_dir(&repo);
    }
}
