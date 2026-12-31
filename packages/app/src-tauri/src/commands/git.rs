use std::sync::atomic::AtomicBool;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::git_service::{
    ApplyPatchMode, CrossRepoRef, DiffKind, GitStatusResult, CROSS_REPO_SEARCH_DEFAULT_CONCURRENCY,
    CROSS_REPO_SEARCH_DEFAULT_LIMIT,
};
use crate::{validate_repo_path, AppState};

#[derive(Serialize)]
pub struct GitStatusResponse {
    pub staged: Vec<String>,
    pub unstaged: Vec<String>,
    pub untracked: Vec<String>,
    pub branch: String,
}

impl From<GitStatusResult> for GitStatusResponse {
    fn from(value: GitStatusResult) -> Self {
        Self {
            staged: value.staged,
            unstaged: value.unstaged,
            untracked: value.untracked,
            branch: value.branch,
        }
    }
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_status(state: State<'_, AppState>, path: String) -> Result<GitStatusResponse, String> {
    let dir = validate_repo_path(&path)?;
    state.git.status(&dir).map(GitStatusResponse::from)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_clone(
    state: State<'_, AppState>,
    url: String,
    dir: String,
    recurse_submodules: Option<bool>,
    depth: Option<u32>,
) -> Result<serde_json::Value, String> {
    let target = validate_repo_path(&dir)?;
    state
        .git
        .clone_repo(&url, &target, recurse_submodules.unwrap_or(false), depth)?;
    Ok(serde_json::json!({ "path": target.to_string_lossy() }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_remote_add(
    state: State<'_, AppState>,
    path: String,
    name: String,
    url: String,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.add_remote(&dir, &name, &url)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_remote_list(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let remotes = state.git.remote_list(&dir)?;
    Ok(serde_json::json!({ "remotes": remotes }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_remote_remove(
    state: State<'_, AppState>,
    path: String,
    name: String,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.remote_remove(&dir, &name)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_remote_set_url(
    state: State<'_, AppState>,
    path: String,
    name: String,
    url: String,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.remote_set_url(&dir, &name, &url)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_commit(
    state: State<'_, AppState>,
    path: String,
    message: String,
    files: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let hash = state.git.commit(&dir, &message, files)?;
    Ok(serde_json::json!({ "hash": hash }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_pull(state: State<'_, AppState>, path: String) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let summary = state.git.pull(&dir)?;
    Ok(serde_json::json!({ "summary": summary }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_push(state: State<'_, AppState>, path: String) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let summary = state.git.push(&dir)?;
    Ok(serde_json::json!({ "summary": summary }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_branch_list(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let (branches, current) = state.git.branch_list(&dir)?;
    Ok(serde_json::json!({ "branches": branches, "current": current }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_branch_create(
    state: State<'_, AppState>,
    path: String,
    name: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    state.git.branch_create(&dir, &name)?;
    Ok(serde_json::json!({ "name": name }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_branch_checkout(
    state: State<'_, AppState>,
    path: String,
    name: String,
    start_point: Option<String>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    state
        .git
        .branch_checkout(&dir, &name, start_point.as_deref())?;
    Ok(serde_json::json!({ "name": name }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_branch_cleanup_candidates(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let (current, merged, stale) = state.git.branch_cleanup_candidates(&dir)?;
    Ok(serde_json::json!({
        "current": current,
        "merged": merged,
        "stale": stale,
    }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_branch_delete(
    state: State<'_, AppState>,
    path: String,
    name: String,
    force: Option<bool>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state
        .git
        .branch_delete(&dir, &name, force.unwrap_or(false))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_branch_rename(
    state: State<'_, AppState>,
    path: String,
    old_name: String,
    new_name: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let name = state.git.branch_rename(&dir, &old_name, &new_name)?;
    Ok(serde_json::json!({ "name": name }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_is_repo(state: State<'_, AppState>, path: String) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let is_repo = state.git.is_repo(&dir)?;
    Ok(serde_json::json!({ "isRepo": is_repo }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_get_remote_origin(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let url = state.git.remote_origin(&dir)?;
    Ok(serde_json::json!({ "url": url }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_diff(
    state: State<'_, AppState>,
    path: String,
    file: String,
    kind: String,
    ignore_whitespace: Option<bool>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let diff_kind = DiffKind::from_str(&kind)?;
    let result = state
        .git
        .diff_file(&dir, &file, diff_kind, ignore_whitespace.unwrap_or(false))?;
    Ok(serde_json::json!({
        "patch": result.patch,
        "isBinary": result.is_binary,
    }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_restore(
    state: State<'_, AppState>,
    path: String,
    files: Vec<String>,
    staged: Option<bool>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state
        .git
        .restore_paths(&dir, &files, staged.unwrap_or(false))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_restore_all(
    state: State<'_, AppState>,
    path: String,
    staged: Option<bool>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.restore_all(&dir, staged.unwrap_or(false))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_clean(
    state: State<'_, AppState>,
    path: String,
    files: Option<Vec<String>>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.clean_paths(&dir, &files.unwrap_or_default())
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_stash_push(
    state: State<'_, AppState>,
    path: String,
    message: Option<String>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.stash_push(&dir, message.as_deref())
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_stash_list(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let entries = state.git.stash_list(&dir)?;
    Ok(serde_json::json!({ "entries": entries }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_stash_pop(
    state: State<'_, AppState>,
    path: String,
    index: Option<usize>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.stash_pop(&dir, index)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_stash_drop(
    state: State<'_, AppState>,
    path: String,
    index: usize,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.stash_drop(&dir, index)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_stash_apply(
    state: State<'_, AppState>,
    path: String,
    index: Option<usize>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.stash_apply(&dir, index)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_fetch(
    state: State<'_, AppState>,
    path: String,
    remote: Option<String>,
    refspec: Option<String>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.fetch(&dir, remote.as_deref(), refspec.as_deref())
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_remote_ahead(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let (ahead, behind) = state.git.remote_ahead_behind(&dir)?;
    Ok(serde_json::json!({ "ahead": ahead, "behind": behind }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_add(
    state: State<'_, AppState>,
    path: String,
    files: Option<Vec<String>>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    match files {
        Some(list) if !list.is_empty() => state.git.add_paths(&dir, &list),
        _ => state.git.add_all(&dir),
    }
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_reset(
    state: State<'_, AppState>,
    path: String,
    files: Vec<String>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.reset_paths(&dir, &files)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_log(
    state: State<'_, AppState>,
    path: String,
    limit: Option<u32>,
    range: Option<String>,
    file: Option<String>,
    all_branches: Option<bool>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let entries = state.git.log(
        &dir,
        limit.unwrap_or(50),
        range.as_deref(),
        file.as_deref(),
        all_branches.unwrap_or(false),
    )?;
    Ok(serde_json::json!({ "entries": entries }))
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrossRepoRefInput {
    path: String,
    name: Option<String>,
}

/// Read-only search across stored repositories by name and commit.
/// Runs off the UI thread; `searchId` lets `git_cancel_search` stop it.
#[tauri::command(rename_all = "camelCase")]
pub async fn git_search_repos(
    state: State<'_, AppState>,
    query: String,
    repos: Vec<CrossRepoRefInput>,
    limit: Option<usize>,
    concurrency: Option<usize>,
    search_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let search_id = search_id.filter(|id| !id.trim().is_empty());
    let token = match &search_id {
        Some(id) => state.register_cross_repo_search(id.trim()),
        None => Arc::new(AtomicBool::new(false)),
    };
    let git = state.git.clone();
    let refs: Vec<CrossRepoRef> = repos
        .into_iter()
        .map(|input| CrossRepoRef {
            path: input.path,
            name: input.name.unwrap_or_default(),
        })
        .collect();
    let limit = limit.unwrap_or(CROSS_REPO_SEARCH_DEFAULT_LIMIT);
    let concurrency = concurrency.unwrap_or(CROSS_REPO_SEARCH_DEFAULT_CONCURRENCY);
    let result = tauri::async_runtime::spawn_blocking(move || {
        git.search_repos(&query, &refs, limit, concurrency, &token)
    })
    .await
    .map_err(|e| format!("Cross-repo search failed: {e}"))?;
    if let Some(id) = &search_id {
        state.unregister_cross_repo_search(id.trim());
    }
    Ok(serde_json::to_value(result).map_err(|e| e.to_string())?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_cancel_search(
    state: State<'_, AppState>,
    search_id: String,
) -> Result<serde_json::Value, String> {
    let cancelled = state.cancel_cross_repo_search(search_id.trim());
    Ok(serde_json::json!({ "cancelled": cancelled }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_show(
    state: State<'_, AppState>,
    path: String,
    sha: String,
    file: Option<String>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let result = state.git.show_commit(&dir, &sha, file.as_deref())?;
    Ok(serde_json::json!({
        "patch": result.patch,
        "isBinary": result.is_binary,
    }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_blame(
    state: State<'_, AppState>,
    path: String,
    file: String,
    rev: Option<String>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let lines = state.git.blame_file(&dir, &file, rev.as_deref())?;
    Ok(serde_json::json!({ "lines": lines }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_compare(
    state: State<'_, AppState>,
    path: String,
    base: String,
    head: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let (diff, ahead, behind) = state.git.compare_branches(&dir, &base, &head)?;
    Ok(serde_json::json!({
        "patch": diff.patch,
        "isBinary": diff.is_binary,
        "ahead": ahead,
        "behind": behind,
    }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_worktree_list(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let worktrees = state.git.worktree_list(&dir)?;
    Ok(serde_json::json!({ "worktrees": worktrees }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_worktree_add(
    state: State<'_, AppState>,
    path: String,
    worktree_path: String,
    branch: String,
    new_branch: Option<String>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let created = state.git.worktree_add(
        &dir,
        &worktree_path,
        &branch,
        new_branch.as_deref(),
    )?;
    Ok(serde_json::json!({ "path": created }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_worktree_remove(
    state: State<'_, AppState>,
    path: String,
    worktree_path: String,
    force: Option<bool>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state
        .git
        .worktree_remove(&dir, &worktree_path, force.unwrap_or(false))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_submodule_status(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let submodules = state.git.submodule_status(&dir)?;
    Ok(serde_json::json!({ "submodules": submodules }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_submodule_init(
    state: State<'_, AppState>,
    path: String,
    submodule_path: Option<String>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state
        .git
        .submodule_init(&dir, submodule_path.as_deref())
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_submodule_update(
    state: State<'_, AppState>,
    path: String,
    submodule_path: Option<String>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state
        .git
        .submodule_update(&dir, submodule_path.as_deref())
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_lfs_status(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let status = state.git.lfs_status(&dir)?;
    Ok(serde_json::to_value(status).map_err(|e| e.to_string())?)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_lfs_install(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.lfs_install(&dir)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_lfs_track(
    state: State<'_, AppState>,
    path: String,
    pattern: String,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.lfs_track(&dir, &pattern)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_tag_list(state: State<'_, AppState>, path: String) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let entries = state.git.tag_list(&dir)?;
    Ok(serde_json::json!({ "entries": entries }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_tag_create(
    state: State<'_, AppState>,
    path: String,
    name: String,
    message: Option<String>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    state.git.tag_create(&dir, &name, message.as_deref())?;
    Ok(serde_json::json!({ "name": name }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_tag_delete(
    state: State<'_, AppState>,
    path: String,
    name: String,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.tag_delete(&dir, &name)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_apply_cached(
    state: State<'_, AppState>,
    path: String,
    patch: String,
    mode: Option<String>,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    let patch_mode = ApplyPatchMode::from_optional(mode.as_deref())?;
    state.git.apply_cached_patch(&dir, &patch, patch_mode)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_commit_amend(
    state: State<'_, AppState>,
    path: String,
    message: Option<String>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let hash = state.git.commit_amend(&dir, message.as_deref())?;
    Ok(serde_json::json!({ "hash": hash }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_commit_fixup(
    state: State<'_, AppState>,
    path: String,
    sha: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let hash = state.git.commit_fixup(&dir, &sha)?;
    Ok(serde_json::json!({ "hash": hash }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_cherry_pick(
    state: State<'_, AppState>,
    path: String,
    sha: String,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.cherry_pick(&dir, &sha)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_revert(state: State<'_, AppState>, path: String, sha: String) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.revert_commit(&dir, &sha)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_reflog(
    state: State<'_, AppState>,
    path: String,
    limit: Option<u32>,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let entries = state.git.reflog(&dir, limit)?;
    Ok(serde_json::json!({ "entries": entries }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_reflog_undo(
    state: State<'_, AppState>,
    path: String,
    sha: String,
) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.reflog_undo(&dir, &sha)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_merge(state: State<'_, AppState>, path: String, branch: String) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.merge_branch(&dir, &branch)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_rebase(state: State<'_, AppState>, path: String, branch: String) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.rebase_onto(&dir, &branch)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_abort(state: State<'_, AppState>, path: String) -> Result<(), String> {
    let dir = validate_repo_path(&path)?;
    state.git.abort_in_progress(&dir)
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_in_progress(
    state: State<'_, AppState>,
    path: String,
) -> Result<serde_json::Value, String> {
    let dir = validate_repo_path(&path)?;
    let kind = state.git.in_progress_kind(&dir)?;
    Ok(serde_json::json!({ "kind": kind }))
}

const MAX_BLOB_BYTES: u64 = 10 * 1024 * 1024;

#[tauri::command(rename_all = "camelCase")]
pub fn git_blob_content(
    state: State<'_, AppState>,
    path: String,
    file: String,
    rev: String,
) -> Result<serde_json::Value, String> {
    if rev == "worktree" {
        let target = crate::commands::fs::resolve_under_repo(&path, Some(&file))?;
        let meta = match std::fs::metadata(&target) {
            Ok(meta) if meta.is_file() => meta,
            _ => {
                return Ok(serde_json::json!({
                    "base64": serde_json::Value::Null,
                    "sizeBytes": serde_json::Value::Null,
                }))
            }
        };
        let size = meta.len();
        if size > MAX_BLOB_BYTES {
            return Ok(serde_json::json!({ "base64": serde_json::Value::Null, "sizeBytes": size }));
        }
        let bytes = std::fs::read(&target).map_err(|e| e.to_string())?;
        use base64::{engine::general_purpose::STANDARD, Engine as _};
        return Ok(serde_json::json!({
            "base64": STANDARD.encode(bytes),
            "sizeBytes": size,
        }));
    }

    let dir = validate_repo_path(&path)?;
    let blob = state.git.blob_content(&dir, &file, &rev, MAX_BLOB_BYTES)?;
    Ok(serde_json::json!({
        "base64": blob.base64,
        "sizeBytes": blob.size_bytes,
    }))
}

use crate::gitignore_templates::{get_all_templates, GitignoreTemplate};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct GitignoreTemplateDto {
    id: String,
    name: String,
    content: String,
}

#[tauri::command(rename_all = "camelCase")]
pub fn git_gitignore_templates() -> Result<serde_json::Value, String> {
    let templates: Vec<GitignoreTemplateDto> = get_all_templates()
        .into_iter()
        .map(|t| GitignoreTemplateDto {
            id: t.id.to_string(),
            name: t.name.to_string(),
            content: t.content.to_string(),
        })
        .collect();
    Ok(serde_json::json!({ "templates": templates }))
}
