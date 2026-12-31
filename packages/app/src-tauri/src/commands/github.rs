use reqwest::blocking::Client;
use serde::Deserialize;
use tauri::State;

use crate::AppState;

fn github_client() -> Client {
    Client::new()
}

fn auth_headers(
    mut request: reqwest::blocking::RequestBuilder,
    token: Option<&str>,
) -> reqwest::blocking::RequestBuilder {
    request = request
        .header("User-Agent", "GitLurk-Desktop")
        .header("Accept", "application/vnd.github+json");
    if let Some(token) = token {
        request = request.header("Authorization", format!("Bearer {token}"));
    }
    request
}

fn require_token(state: &AppState) -> Result<String, String> {
    state
        .auth_token
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "Sign in to GitHub to use Discover".into())
}

fn github_api_error(prefix: &str, status: reqwest::StatusCode, body: &str) -> String {
    let message = serde_json::from_str::<serde_json::Value>(body)
        .ok()
        .and_then(|v| {
            v.get("message")
                .and_then(|m| m.as_str())
                .map(|s| s.to_string())
        });
    let detail = message.unwrap_or_else(|| {
        let trimmed = body.trim();
        if trimmed.is_empty() {
            status.to_string()
        } else if trimmed.len() > 280 {
            format!("{}…", &trimmed[..280])
        } else {
            trimmed.to_string()
        }
    });
    if status.as_u16() == 403 {
        return format!(
            "{prefix}: {detail}. If this persists, sign out and sign in again to refresh GitHub permissions."
        );
    }
    format!("{prefix}: {detail}")
}

#[derive(Deserialize)]
struct PullRequestItem {
    number: u64,
    title: String,
    html_url: String,
    state: String,
    user: PullRequestUser,
}

#[derive(Deserialize)]
struct PullRequestUser {
    login: String,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_prs(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
) -> Result<serde_json::Value, String> {
    let token = state.auth_token.lock().unwrap().clone();
    let client = github_client();
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/repos/{owner}/{repo}/pulls?state=open"
        )),
        token.as_deref(),
    );

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub API error: {}", response.status()));
    }

    let items: Vec<PullRequestItem> = response.json().map_err(|e| e.to_string())?;
    let pulls: Vec<serde_json::Value> = items
        .into_iter()
        .map(|pr| {
            serde_json::json!({
                "number": pr.number,
                "title": pr.title,
                "url": pr.html_url,
                "state": pr.state,
                "user": pr.user.login,
            })
        })
        .collect();

    Ok(serde_json::json!({ "pulls": pulls }))
}

#[derive(Deserialize)]
struct NotificationSubject {
    title: String,
    url: Option<String>,
    #[serde(rename = "type")]
    subject_type: Option<String>,
}

#[derive(Deserialize)]
struct NotificationOwner {
    avatar_url: Option<String>,
    #[allow(dead_code)]
    login: Option<String>,
}

#[derive(Deserialize)]
struct NotificationRepo {
    full_name: String,
    html_url: String,
    owner: Option<NotificationOwner>,
}

#[derive(Deserialize)]
struct NotificationItem {
    id: String,
    unread: bool,
    reason: String,
    updated_at: String,
    subject: NotificationSubject,
    repository: NotificationRepo,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_notifications(
    state: State<'_, AppState>,
    all: Option<bool>,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let all_flag = if all.unwrap_or(false) { "true" } else { "false" };
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/notifications?all={all_flag}&per_page=50"
        )),
        Some(&token),
    );

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub notifications error: {}", response.status()));
    }

    let items: Vec<NotificationItem> = response.json().map_err(|e| e.to_string())?;
    let unread_count = items.iter().filter(|n| n.unread).count();
    let notifications: Vec<serde_json::Value> = items
        .into_iter()
        .map(|n| {
            let subject_type = n.subject.subject_type.as_deref().unwrap_or("");
            let html_url = notification_html_url(
                subject_type,
                &n.subject.title,
                n.subject.url.as_deref(),
                &n.repository.full_name,
                &n.repository.html_url,
            );
            let avatar_url = n
                .repository
                .owner
                .as_ref()
                .and_then(|o| o.avatar_url.clone())
                .unwrap_or_default();
            serde_json::json!({
                "id": n.id,
                "title": n.subject.title,
                "reason": n.reason,
                "unread": n.unread,
                "updatedAt": n.updated_at,
                "repo": n.repository.full_name,
                "url": html_url,
                "subjectType": subject_type,
                "avatarUrl": avatar_url,
            })
        })
        .collect();

    Ok(serde_json::json!({
        "notifications": notifications,
        "unreadCount": unread_count,
    }))
}

fn notification_html_url(
    subject_type: &str,
    title: &str,
    subject_url: Option<&str>,
    full_name: &str,
    repo_html_url: &str,
) -> String {
    if subject_type.eq_ignore_ascii_case("Release") {
        let tag = urlencoding_lite(title);
        return format!("https://github.com/{full_name}/releases/tag/{tag}");
    }

    if let Some(api_url) = subject_url {
        if let Some(mut html) = api_url_to_html(api_url) {
            if subject_type.eq_ignore_ascii_case("PullRequest") {
                html = html.replacen("/pulls/", "/pull/", 1);
            }
            return html;
        }
    }

    repo_html_url.to_string()
}

fn api_url_to_html(api_url: &str) -> Option<String> {
    // https://api.github.com/repos/owner/repo/issues/1 -> https://github.com/owner/repo/issues/1
    let stripped = api_url.strip_prefix("https://api.github.com/repos/")?;
    Some(format!("https://github.com/{stripped}"))
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_mark_notification_read(
    state: State<'_, AppState>,
    id: String,
) -> Result<(), String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = auth_headers(
        client.patch(format!("https://api.github.com/notifications/threads/{id}")),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() && response.status().as_u16() != 205 {
        return Err(format!(
            "Mark notification read failed: {}",
            response.status()
        ));
    }
    Ok(())
}

#[derive(Deserialize)]
struct FeedActor {
    login: String,
    avatar_url: Option<String>,
}

#[derive(Deserialize)]
struct FeedRepo {
    name: String,
}

#[derive(Deserialize)]
struct FeedEvent {
    id: String,
    #[serde(rename = "type")]
    event_type: String,
    created_at: String,
    actor: FeedActor,
    repo: FeedRepo,
    payload: serde_json::Value,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_feed(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let username = state
        .auth_username
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "Could not resolve GitHub username".to_string())?;

    let mut feed_url = reqwest::Url::parse("https://api.github.com")
        .map_err(|e| e.to_string())?;
    {
        let mut segments = feed_url
            .path_segments_mut()
            .map_err(|_| "GitHub API base URL cannot be a base".to_string())?;
        segments.push("users");
        segments.push(&username);
        segments.push("received_events");
    }
    feed_url
        .query_pairs_mut()
        .append_pair("per_page", "40");

    let client = github_client();
    let request = auth_headers(client.get(feed_url), Some(&token));

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub feed error: {}", response.status()));
    }

    let items: Vec<FeedEvent> = response.json().map_err(|e| e.to_string())?;
    let events: Vec<serde_json::Value> = items
        .into_iter()
        .map(|e| {
            let summary = feed_summary(&e.event_type, &e.payload);
            serde_json::json!({
                "id": e.id,
                "type": e.event_type,
                "actor": e.actor.login,
                "repo": e.repo.name,
                "createdAt": e.created_at,
                "summary": summary,
                "url": format!("https://github.com/{}", e.repo.name),
                "avatarUrl": e.actor.avatar_url.unwrap_or_default(),
            })
        })
        .collect();

    Ok(serde_json::json!({ "events": events }))
}

fn feed_summary(event_type: &str, payload: &serde_json::Value) -> String {
    match event_type {
        "PushEvent" => {
            let commits = payload
                .get("commits")
                .and_then(|c| c.as_array())
                .map(|a| a.len())
                .unwrap_or(0);
            format!("pushed {commits} commit(s)")
        }
        "WatchEvent" => "starred".into(),
        "ForkEvent" => "forked".into(),
        "IssuesEvent" => {
            let action = payload
                .get("action")
                .and_then(|a| a.as_str())
                .unwrap_or("updated");
            format!("{action} an issue")
        }
        "PullRequestEvent" => {
            let action = payload
                .get("action")
                .and_then(|a| a.as_str())
                .unwrap_or("updated");
            format!("{action} a pull request")
        }
        "CreateEvent" => {
            let ref_type = payload
                .get("ref_type")
                .and_then(|a| a.as_str())
                .unwrap_or("ref");
            format!("created {ref_type}")
        }
        other => other.to_string(),
    }
}

#[derive(Deserialize)]
struct SearchRepoOwner {
    avatar_url: Option<String>,
    #[allow(dead_code)]
    login: Option<String>,
}

#[derive(Deserialize)]
struct SearchRepoItem {
    full_name: String,
    html_url: String,
    description: Option<String>,
    stargazers_count: u64,
    language: Option<String>,
    forks_count: u64,
    owner: Option<SearchRepoOwner>,
    clone_url: Option<String>,
    private: Option<bool>,
    updated_at: Option<String>,
}

#[derive(Deserialize)]
struct SearchReposResponse {
    items: Vec<SearchRepoItem>,
}

fn map_repo_card(r: SearchRepoItem) -> serde_json::Value {
    serde_json::json!({
        "fullName": r.full_name,
        "url": r.html_url,
        "description": r.description.unwrap_or_default(),
        "stars": r.stargazers_count,
        "forks": r.forks_count,
        "language": r.language.unwrap_or_default(),
        "avatarUrl": r.owner.and_then(|o| o.avatar_url).unwrap_or_default(),
        "cloneUrl": r.clone_url.unwrap_or_default(),
        "private": r.private.unwrap_or(false),
        "updatedAt": r.updated_at.unwrap_or_default(),
    })
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_search_repos(
    state: State<'_, AppState>,
    query: String,
) -> Result<serde_json::Value, String> {
    let token = state.auth_token.lock().unwrap().clone();
    let q = query.trim();
    if q.is_empty() {
        return Err("Search query is required".into());
    }

    let client = github_client();
    let encoded = urlencoding_lite(q);
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/search/repositories?q={encoded}&sort=stars&order=desc&per_page=30"
        )),
        token.as_deref(),
    );

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub search error: {}", response.status()));
    }

    let data: SearchReposResponse = response.json().map_err(|e| e.to_string())?;
    let repos: Vec<serde_json::Value> = data.items.into_iter().map(map_repo_card).collect();

    Ok(serde_json::json!({ "repos": repos }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_trending(
    state: State<'_, AppState>,
    language: Option<String>,
) -> Result<serde_json::Value, String> {
    let token = state.auth_token.lock().unwrap().clone();
    let since = chrono_like_days_ago(7);
    let mut q = format!("created:>{since}");
    if let Some(lang) = language {
        let lang = lang.trim();
        if !lang.is_empty() && lang != "all" {
            q.push_str(&format!(" language:{lang}"));
        }
    }

    let client = github_client();
    let encoded = urlencoding_lite(&q);
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/search/repositories?q={encoded}&sort=stars&order=desc&per_page=30"
        )),
        token.as_deref(),
    );

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub trending error: {}", response.status()));
    }

    let data: SearchReposResponse = response.json().map_err(|e| e.to_string())?;
    let repos: Vec<serde_json::Value> = data.items.into_iter().map(map_repo_card).collect();

    Ok(serde_json::json!({ "repos": repos }))
}

#[derive(Deserialize)]
struct MyRepoItem {
    full_name: String,
    html_url: String,
    description: Option<String>,
    stargazers_count: u64,
    language: Option<String>,
    forks_count: u64,
    clone_url: Option<String>,
    private: Option<bool>,
    updated_at: Option<String>,
    owner: Option<SearchRepoOwner>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_my_repos(state: State<'_, AppState>) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = auth_headers(
        client.get(
            "https://api.github.com/user/repos?sort=updated&per_page=50&affiliation=owner,collaborator,organization_member",
        ),
        Some(&token),
    );

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub my repos error: {}", response.status()));
    }

    let items: Vec<MyRepoItem> = response.json().map_err(|e| e.to_string())?;
    let repos: Vec<serde_json::Value> = items
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "fullName": r.full_name,
                "url": r.html_url,
                "description": r.description.unwrap_or_default(),
                "stars": r.stargazers_count,
                "forks": r.forks_count,
                "language": r.language.unwrap_or_default(),
                "avatarUrl": r.owner.and_then(|o| o.avatar_url).unwrap_or_default(),
                "cloneUrl": r.clone_url.unwrap_or_default(),
                "private": r.private.unwrap_or(false),
                "updatedAt": r.updated_at.unwrap_or_default(),
            })
        })
        .collect();

    Ok(serde_json::json!({ "repos": repos }))
}

#[derive(Deserialize)]
struct WorkflowRunItem {
    id: u64,
    name: Option<String>,
    status: String,
    conclusion: Option<String>,
    html_url: String,
    created_at: String,
    #[serde(default)]
    display_title: Option<String>,
    #[serde(default)]
    head_sha: Option<String>,
    #[serde(default)]
    head_branch: Option<String>,
}

#[derive(Deserialize)]
struct WorkflowRunsResponse {
    workflow_runs: Vec<WorkflowRunItem>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_runs(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    limit: Option<u32>,
) -> Result<serde_json::Value, String> {
    let token = state.auth_token.lock().unwrap().clone();
    let per_page = limit.unwrap_or(5).clamp(1, 30);
    let client = github_client();
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/repos/{owner}/{repo}/actions/runs?per_page={per_page}"
        )),
        token.as_deref(),
    );

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub Actions API error: {}", response.status()));
    }

    let body: WorkflowRunsResponse = response.json().map_err(|e| e.to_string())?;
    let runs: Vec<serde_json::Value> = body
        .workflow_runs
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id.to_string(),
                "status": r.status,
                "conclusion": r.conclusion,
                "workflow": r.name.unwrap_or_else(|| "workflow".into()),
                "title": r.display_title.unwrap_or_default(),
                "createdAt": r.created_at,
                "url": r.html_url,
                "headSha": r.head_sha.unwrap_or_default(),
                "headBranch": r.head_branch.unwrap_or_default(),
            })
        })
        .collect();

    Ok(serde_json::json!({ "runs": runs }))
}

#[derive(Deserialize)]
struct CreatedPullRequest {
    number: u64,
    title: String,
    html_url: String,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_create_pr(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    title: String,
    body: Option<String>,
    head: String,
    base: String,
    draft: Option<bool>,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let payload = serde_json::json!({
        "title": title,
        "body": body.unwrap_or_default(),
        "head": head,
        "base": base,
        "draft": draft.unwrap_or(false),
    });
    let request = auth_headers(
        client
            .post(format!("https://api.github.com/repos/{owner}/{repo}/pulls"))
            .json(&payload),
        Some(&token),
    );

    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(format!("GitHub create PR error: {status} {detail}"));
    }

    let pr: CreatedPullRequest = response.json().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "number": pr.number,
        "title": pr.title,
        "url": pr.html_url,
    }))
}

#[derive(Deserialize)]
struct PrLabel {
    name: String,
    color: String,
}

#[derive(Deserialize)]
struct PrRepoOwner {
    login: String,
}

#[derive(Deserialize)]
struct PrRepoRef {
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    clone_url: Option<String>,
    #[serde(default)]
    fork: Option<bool>,
    #[serde(default)]
    owner: Option<PrRepoOwner>,
}

#[derive(Deserialize)]
struct PrBranchRef {
    #[serde(rename = "ref")]
    git_ref: String,
    sha: String,
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    repo: Option<PrRepoRef>,
    #[serde(default)]
    user: Option<PullRequestUser>,
}

#[derive(Deserialize)]
struct PullRequestDetail {
    number: u64,
    title: String,
    #[serde(default)]
    body: Option<String>,
    html_url: String,
    state: String,
    #[serde(default)]
    draft: Option<bool>,
    user: PullRequestUser,
    base: PrBranchRef,
    head: PrBranchRef,
    created_at: String,
    updated_at: String,
    #[serde(default)]
    mergeable: Option<bool>,
    #[serde(default)]
    labels: Vec<PrLabel>,
    #[serde(default)]
    requested_reviewers: Vec<PullRequestUser>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_get_pr(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/repos/{owner}/{repo}/pulls/{number}"
        )),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub get PR error: {}", response.status()));
    }
    let pr: PullRequestDetail = response.json().map_err(|e| e.to_string())?;
    let head_owner = pr
        .head
        .repo
        .as_ref()
        .and_then(|r| r.owner.as_ref())
        .map(|o| o.login.clone())
        .or_else(|| pr.head.user.as_ref().map(|u| u.login.clone()))
        .unwrap_or_else(|| owner.clone());
    let head_repo_name = pr
        .head
        .repo
        .as_ref()
        .and_then(|r| r.name.clone())
        .unwrap_or_else(|| repo.clone());
    let head_clone_url = pr
        .head
        .repo
        .as_ref()
        .and_then(|r| r.clone_url.clone())
        .unwrap_or_else(|| format!("https://github.com/{head_owner}/{head_repo_name}.git"));
    let head_is_fork = pr
        .head
        .repo
        .as_ref()
        .and_then(|r| r.fork)
        .unwrap_or(false)
        || head_owner != owner
        || head_repo_name != repo;

    Ok(serde_json::json!({
        "number": pr.number,
        "title": pr.title,
        "body": pr.body.unwrap_or_default(),
        "url": pr.html_url,
        "state": pr.state,
        "draft": pr.draft.unwrap_or(false),
        "user": pr.user.login,
        "base": {
            "ref": pr.base.git_ref,
            "sha": pr.base.sha,
            "label": pr.base.label.unwrap_or_default(),
        },
        "head": {
            "ref": pr.head.git_ref,
            "sha": pr.head.sha,
            "label": pr.head.label.unwrap_or_default(),
            "owner": head_owner,
            "repo": head_repo_name,
            "cloneUrl": head_clone_url,
            "isFork": head_is_fork,
        },
        "createdAt": pr.created_at,
        "updatedAt": pr.updated_at,
        "mergeable": pr.mergeable,
        "labels": pr.labels.into_iter().map(|l| serde_json::json!({
            "name": l.name,
            "color": l.color,
        })).collect::<Vec<_>>(),
        "requestedReviewers": pr.requested_reviewers.into_iter().map(|u| u.login).collect::<Vec<_>>(),
    }))
}

#[derive(Deserialize)]
struct PrFileItem {
    filename: String,
    status: String,
    additions: u64,
    deletions: u64,
    changes: u64,
    #[serde(default)]
    patch: Option<String>,
    #[serde(default)]
    previous_filename: Option<String>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_pr_files(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/files?per_page=100"
        )),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub PR files error: {}", response.status()));
    }
    let items: Vec<PrFileItem> = response.json().map_err(|e| e.to_string())?;
    let files: Vec<serde_json::Value> = items
        .into_iter()
        .map(|f| {
            let mut obj = serde_json::json!({
                "filename": f.filename,
                "status": f.status,
                "additions": f.additions,
                "deletions": f.deletions,
                "changes": f.changes,
            });
            if let Some(patch) = f.patch {
                obj.as_object_mut()
                    .unwrap()
                    .insert("patch".into(), serde_json::Value::String(patch));
            }
            if let Some(prev) = f.previous_filename {
                obj.as_object_mut().unwrap().insert(
                    "previousFilename".into(),
                    serde_json::Value::String(prev),
                );
            }
            obj
        })
        .collect();
    Ok(serde_json::json!({ "files": files }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_pr_diff(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = client
        .get(format!(
            "https://api.github.com/repos/{owner}/{repo}/pulls/{number}"
        ))
        .header("User-Agent", "GitLurk-Desktop")
        .header("Accept", "application/vnd.github.v3.diff")
        .header("Authorization", format!("Bearer {token}"));
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub PR diff error: {}", response.status()));
    }
    let diff = response.text().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({ "diff": diff }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_request_reviewers(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
    reviewers: Vec<String>,
) -> Result<(), String> {
    if reviewers.is_empty() {
        return Ok(());
    }
    let token = require_token(&state)?;
    let client = github_client();
    let payload = serde_json::json!({ "reviewers": reviewers });
    let request = auth_headers(
        client
            .post(format!(
                "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/requested_reviewers"
            ))
            .json(&payload),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(format!("Request reviewers failed: {status} {detail}"));
    }
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_set_pr_labels(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
    labels: Vec<String>,
) -> Result<(), String> {
    if labels.is_empty() {
        return Ok(());
    }
    let token = require_token(&state)?;
    let client = github_client();
    let payload = serde_json::json!({ "labels": labels });
    let request = auth_headers(
        client
            .post(format!(
                "https://api.github.com/repos/{owner}/{repo}/issues/{number}/labels"
            ))
            .json(&payload),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(format!("Set PR labels failed: {status} {detail}"));
    }
    Ok(())
}

#[derive(Deserialize)]
struct ReviewItem {
    id: u64,
    user: Option<PullRequestUser>,
    state: String,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    submitted_at: Option<String>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_reviews(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/reviews"
        )),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub list reviews error: {}", response.status()));
    }
    let items: Vec<ReviewItem> = response.json().map_err(|e| e.to_string())?;
    let reviews: Vec<serde_json::Value> = items
        .into_iter()
        .map(|r| {
            serde_json::json!({
                "id": r.id,
                "user": r.user.map(|u| u.login).unwrap_or_else(|| "unknown".into()),
                "state": r.state,
                "body": r.body.unwrap_or_default(),
                "submittedAt": r.submitted_at,
            })
        })
        .collect();
    Ok(serde_json::json!({ "reviews": reviews }))
}

#[derive(Deserialize)]
struct ReviewCommentUser {
    login: String,
}

#[derive(Deserialize)]
struct ReviewCommentItem {
    id: u64,
    user: Option<ReviewCommentUser>,
    #[serde(default)]
    body: String,
    path: String,
    #[serde(default)]
    line: Option<u64>,
    #[serde(default)]
    original_line: Option<u64>,
    #[serde(default)]
    side: Option<String>,
    #[serde(default)]
    start_line: Option<u64>,
    #[serde(default)]
    start_side: Option<String>,
    #[serde(default)]
    created_at: String,
    #[serde(default)]
    html_url: String,
    #[serde(default)]
    in_reply_to_id: Option<u64>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_review_comments(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/comments?per_page=100"
        )),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!(
            "GitHub list review comments error: {}",
            response.status()
        ));
    }
    let items: Vec<ReviewCommentItem> = response.json().map_err(|e| e.to_string())?;
    let comments: Vec<serde_json::Value> = items
        .into_iter()
        .map(|c| {
            let side = normalize_review_side(c.side);
            let start_side = normalize_review_side(c.start_side);
            serde_json::json!({
                "id": c.id,
                "user": c.user.map(|u| u.login).unwrap_or_else(|| "unknown".into()),
                "body": c.body,
                "path": c.path,
                "line": c.line,
                "originalLine": c.original_line,
                "side": side,
                "startLine": c.start_line,
                "startSide": start_side,
                "createdAt": c.created_at,
                "htmlUrl": c.html_url,
                "inReplyToId": c.in_reply_to_id,
            })
        })
        .collect();
    Ok(serde_json::json!({ "comments": comments }))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmitReviewComment {
    path: String,
    body: String,
    line: u64,
    side: String,
    #[serde(default)]
    subject_type: Option<String>,
    #[serde(default)]
    start_line: Option<u64>,
    #[serde(default)]
    start_side: Option<String>,
}

fn normalize_review_side(side: Option<String>) -> Option<String> {
    side.and_then(|s| {
        let upper = s.to_uppercase();
        if upper == "LEFT" || upper == "RIGHT" {
            Some(upper)
        } else {
            None
        }
    })
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_submit_review(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
    body: Option<String>,
    event: String,
    commit_id: Option<String>,
    comments: Option<Vec<SubmitReviewComment>>,
) -> Result<serde_json::Value, String> {
    let event_upper = event.to_uppercase();
    if !matches!(
        event_upper.as_str(),
        "APPROVE" | "REQUEST_CHANGES" | "COMMENT"
    ) {
        return Err("Review event must be APPROVE, REQUEST_CHANGES, or COMMENT".into());
    }

    let line_comments = comments.unwrap_or_default();
    for comment in &line_comments {
        if comment.body.trim().is_empty() {
            return Err("Line comments require a non-empty body".into());
        }
        let side = comment.side.to_uppercase();
        if side != "LEFT" && side != "RIGHT" {
            return Err("Line comment side must be LEFT or RIGHT".into());
        }
        if comment.line == 0 {
            return Err("Line comment line must be a positive number".into());
        }
        if let Some(start_line) = comment.start_line {
            if start_line == 0 {
                return Err("Line comment start line must be a positive number".into());
            }
            if start_line > comment.line {
                return Err("Line comment start line must be <= line".into());
            }
            if let Some(start_side) = comment.start_side.as_deref() {
                let start_upper = start_side.to_uppercase();
                if start_upper != "LEFT" && start_upper != "RIGHT" {
                    return Err("Line comment start side must be LEFT or RIGHT".into());
                }
            }
        }
    }

    let mut body_text = body.unwrap_or_default();
    // REQUEST_CHANGES and COMMENT require a top-level body. When the summary
    // box is empty but line comments exist, reuse the first line comment.
    if body_text.trim().is_empty()
        && matches!(event_upper.as_str(), "REQUEST_CHANGES" | "COMMENT")
        && !line_comments.is_empty()
    {
        body_text = line_comments[0].body.clone();
    }
    if matches!(event_upper.as_str(), "REQUEST_CHANGES" | "COMMENT")
        && body_text.trim().is_empty()
    {
        return Err("A review body is required for Comment and Request changes".into());
    }

    let token = require_token(&state)?;
    let client = github_client();
    let mut payload = serde_json::json!({ "event": event_upper });
    let payload_obj = payload.as_object_mut().unwrap();

    if let Some(commit_id) = commit_id {
        if !commit_id.trim().is_empty() {
            payload_obj.insert(
                "commit_id".into(),
                serde_json::Value::String(commit_id.trim().to_string()),
            );
        }
    }
    if !body_text.trim().is_empty() {
        payload_obj.insert(
            "body".into(),
            serde_json::Value::String(body_text),
        );
    }

    if !line_comments.is_empty() {
        let api_comments: Vec<serde_json::Value> = line_comments
            .into_iter()
            .map(|c| {
                let mut obj = serde_json::json!({
                    "path": c.path,
                    "body": c.body,
                    "line": c.line,
                    "side": c.side.to_uppercase(),
                });
                if let Some(subject_type) = c.subject_type {
                    let st = subject_type.to_lowercase();
                    if st == "line" || st == "file" {
                        obj.as_object_mut().unwrap().insert(
                            "subject_type".into(),
                            serde_json::Value::String(st),
                        );
                    }
                }
                if let Some(start_line) = c.start_line {
                    if start_line < c.line {
                        let obj_mut = obj.as_object_mut().unwrap();
                        obj_mut.insert(
                            "start_line".into(),
                            serde_json::Value::Number(start_line.into()),
                        );
                        let start_side = c
                            .start_side
                            .unwrap_or_else(|| c.side.clone())
                            .to_uppercase();
                        obj_mut.insert(
                            "start_side".into(),
                            serde_json::Value::String(start_side),
                        );
                    }
                }
                obj
            })
            .collect();
        payload_obj.insert("comments".into(), serde_json::Value::Array(api_comments));
    }

    let request = auth_headers(
        client
            .post(format!(
                "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/reviews"
            ))
            .json(&payload),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(format!("Submit review failed: {status} {detail}"));
    }
    let review: ReviewItem = response.json().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "id": review.id,
        "state": review.state,
        "body": review.body.unwrap_or_default(),
    }))
}

#[derive(Deserialize)]
struct MergePullResponse {
    sha: String,
    merged: bool,
    #[serde(default)]
    message: Option<String>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_merge_pr(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
    merge_method: String,
    commit_title: Option<String>,
    commit_message: Option<String>,
    sha: Option<String>,
) -> Result<serde_json::Value, String> {
    let method = merge_method.to_lowercase();
    if !matches!(method.as_str(), "merge" | "squash" | "rebase") {
        return Err("mergeMethod must be merge, squash, or rebase".into());
    }

    let token = require_token(&state)?;
    let client = github_client();
    let mut payload = serde_json::json!({ "merge_method": method });
    let payload_obj = payload.as_object_mut().unwrap();
    if let Some(title) = commit_title {
        if !title.trim().is_empty() {
            payload_obj.insert(
                "commit_title".into(),
                serde_json::Value::String(title.trim().to_string()),
            );
        }
    }
    if let Some(message) = commit_message {
        if !message.trim().is_empty() {
            payload_obj.insert(
                "commit_message".into(),
                serde_json::Value::String(message.trim().to_string()),
            );
        }
    }
    if let Some(sha) = sha {
        if !sha.trim().is_empty() {
            payload_obj.insert(
                "sha".into(),
                serde_json::Value::String(sha.trim().to_string()),
            );
        }
    }

    let request = auth_headers(
        client
            .put(format!(
                "https://api.github.com/repos/{owner}/{repo}/pulls/{number}/merge"
            ))
            .json(&payload),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(github_api_error("Merge pull request failed", status, &detail));
    }
    let merged: MergePullResponse = response.json().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "sha": merged.sha,
        "merged": merged.merged,
        "message": merged.message.unwrap_or_else(|| "Pull request merged".into()),
    }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_update_pr(
    app_state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
    state: Option<String>,
    draft: Option<bool>,
) -> Result<serde_json::Value, String> {
    if state.is_none() && draft.is_none() {
        return Err("Provide state and/or draft to update the pull request".into());
    }
    if let Some(ref s) = state {
        let lower = s.to_lowercase();
        if lower != "open" && lower != "closed" {
            return Err("state must be open or closed".into());
        }
    }

    let token = require_token(&app_state)?;
    let client = github_client();
    let mut payload = serde_json::Map::new();
    if let Some(s) = state {
        payload.insert(
            "state".into(),
            serde_json::Value::String(s.to_lowercase()),
        );
    }
    if let Some(draft) = draft {
        payload.insert("draft".into(), serde_json::Value::Bool(draft));
    }

    let request = auth_headers(
        client
            .patch(format!(
                "https://api.github.com/repos/{owner}/{repo}/pulls/{number}"
            ))
            .json(&serde_json::Value::Object(payload)),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(github_api_error("Update pull request failed", status, &detail));
    }
    let pr: PullRequestDetail = response.json().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "number": pr.number,
        "state": pr.state,
        "draft": pr.draft.unwrap_or(false),
        "title": pr.title,
        "url": pr.html_url,
    }))
}

#[derive(Deserialize)]
struct LabelItem {
    name: String,
    color: String,
    #[serde(default)]
    description: Option<String>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_labels(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let client = github_client();
    let request = auth_headers(
        client.get(format!(
            "https://api.github.com/repos/{owner}/{repo}/labels?per_page=100"
        )),
        Some(&token),
    );
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        return Err(format!("GitHub list labels error: {}", response.status()));
    }
    let items: Vec<LabelItem> = response.json().map_err(|e| e.to_string())?;
    let labels: Vec<serde_json::Value> = items
        .into_iter()
        .map(|l| {
            serde_json::json!({
                "name": l.name,
                "color": l.color,
                "description": l.description.unwrap_or_default(),
            })
        })
        .collect();
    Ok(serde_json::json!({ "labels": labels }))
}

#[derive(Deserialize)]
struct ForkOwner {
    login: String,
}

#[derive(Deserialize)]
struct ForkItem {
    name: String,
    full_name: String,
    html_url: String,
    clone_url: Option<String>,
    default_branch: Option<String>,
    private: Option<bool>,
    updated_at: Option<String>,
    owner: Option<ForkOwner>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_forks(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    limit: Option<u32>,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let username = state
        .auth_username
        .lock()
        .unwrap()
        .clone()
        .ok_or_else(|| "Could not resolve GitHub username".to_string())?;
    let per_page = limit.unwrap_or(100).clamp(1, 100).to_string();
    let url = github_repos_url(
        &owner,
        &repo,
        &["forks"],
        &[("per_page", per_page.as_str()), ("sort", "newest")],
    )?;
    let client = github_client();
    let request = auth_headers(client.get(url), Some(&token));
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(github_api_error("List forks failed", status, &detail));
    }

    let items: Vec<ForkItem> = response.json().map_err(|e| e.to_string())?;
    let username_lc = username.to_lowercase();
    let forks: Vec<serde_json::Value> = items
        .into_iter()
        .filter(|item| {
            item.owner
                .as_ref()
                .map(|o| o.login.to_lowercase() == username_lc)
                .unwrap_or(false)
        })
        .map(|item| {
            let owner_login = item
                .owner
                .map(|o| o.login)
                .unwrap_or_else(|| username.clone());
            serde_json::json!({
                "fullName": item.full_name,
                "owner": owner_login,
                "name": item.name,
                "url": item.html_url,
                "cloneUrl": item.clone_url.unwrap_or_default(),
                "defaultBranch": item.default_branch.unwrap_or_else(|| "main".into()),
                "private": item.private.unwrap_or(false),
                "updatedAt": item.updated_at.unwrap_or_default(),
            })
        })
        .collect();

    Ok(serde_json::json!({ "forks": forks }))
}

#[derive(Deserialize)]
struct RepoParentRef {
    name: Option<String>,
    full_name: Option<String>,
    owner: Option<ForkOwner>,
}

#[derive(Deserialize)]
struct RepoInfo {
    name: String,
    full_name: String,
    #[serde(default)]
    fork: bool,
    default_branch: Option<String>,
    parent: Option<RepoParentRef>,
    owner: Option<ForkOwner>,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_get_repo(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
) -> Result<serde_json::Value, String> {
    let token = require_token(&state)?;
    let url = github_repos_url(&owner, &repo, &[], &[])?;
    let client = github_client();
    let request = auth_headers(client.get(url), Some(&token));
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(github_api_error("Get repository failed", status, &detail));
    }

    let info: RepoInfo = response.json().map_err(|e| e.to_string())?;
    let parent_owner = info.parent.as_ref().and_then(|p| {
        p.owner
            .as_ref()
            .map(|o| o.login.clone())
            .or_else(|| {
                p.full_name
                    .as_ref()
                    .and_then(|full| full.split('/').next().map(|s| s.to_string()))
            })
    });
    let parent_repo = info.parent.as_ref().and_then(|p| {
        p.name.clone().or_else(|| {
            p.full_name
                .as_ref()
                .and_then(|full| full.split('/').nth(1).map(|s| s.to_string()))
        })
    });

    Ok(serde_json::json!({
        "owner": info.owner.map(|o| o.login).unwrap_or(owner),
        "repo": info.name,
        "fullName": info.full_name,
        "fork": info.fork,
        "parentOwner": parent_owner,
        "parentRepo": parent_repo,
        "defaultBranch": info.default_branch.unwrap_or_else(|| "main".into()),
    }))
}

fn github_repos_url(
    owner: &str,
    repo: &str,
    rest: &[&str],
    query: &[(&str, &str)],
) -> Result<reqwest::Url, String> {
    let mut url =
        reqwest::Url::parse("https://api.github.com").map_err(|e| e.to_string())?;
    {
        let mut segments = url
            .path_segments_mut()
            .map_err(|_| "GitHub API base URL cannot be a base".to_string())?;
        segments.push("repos");
        segments.push(owner);
        segments.push(repo);
        for part in rest {
            segments.push(part);
        }
    }
    if !query.is_empty() {
        let mut pairs = url.query_pairs_mut();
        for (key, value) in query {
            pairs.append_pair(key, value);
        }
    }
    Ok(url)
}

#[derive(Deserialize)]
struct IssueItem {
    number: u64,
    title: String,
    html_url: String,
    state: String,
    user: Option<PullRequestUser>,
    /// Present when the Issues API row is actually a pull request.
    #[serde(default)]
    pull_request: Option<serde_json::Value>,
    #[serde(default)]
    labels: Vec<LabelItem>,
}

fn issue_labels_json(labels: &[LabelItem]) -> Vec<serde_json::Value> {
    labels
        .iter()
        .map(|l| {
            serde_json::json!({
                "name": l.name,
                "color": l.color,
            })
        })
        .collect()
}

fn normalize_issue_labels(labels: Option<Vec<String>>) -> Vec<String> {
    let mut out = Vec::new();
    for raw in labels.unwrap_or_default() {
        let name = raw.trim();
        if name.is_empty() {
            continue;
        }
        if out
            .iter()
            .any(|existing: &String| existing.eq_ignore_ascii_case(name))
        {
            continue;
        }
        out.push(name.to_string());
    }
    out
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_list_issues(
    app_state: State<'_, AppState>,
    owner: String,
    repo: String,
    state: Option<String>,
) -> Result<serde_json::Value, String> {
    let filter = state
        .as_deref()
        .unwrap_or("open")
        .trim()
        .to_lowercase();
    if !matches!(filter.as_str(), "open" | "closed" | "all") {
        return Err("state must be open, closed, or all".into());
    }

    let token = require_token(&app_state)?;
    let url = github_repos_url(
        &owner,
        &repo,
        &["issues"],
        &[("state", filter.as_str()), ("per_page", "50")],
    )?;
    let client = github_client();
    let request = auth_headers(client.get(url), Some(&token));
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(github_api_error("List issues failed", status, &detail));
    }

    let items: Vec<IssueItem> = response.json().map_err(|e| e.to_string())?;
    let issues: Vec<serde_json::Value> = items
        .into_iter()
        .filter(|item| item.pull_request.is_none())
        .map(|issue| {
            serde_json::json!({
                "number": issue.number,
                "title": issue.title,
                "url": issue.html_url,
                "state": issue.state,
                "user": issue
                    .user
                    .map(|u| u.login)
                    .unwrap_or_else(|| "unknown".into()),
                "labels": issue_labels_json(&issue.labels),
            })
        })
        .collect();

    Ok(serde_json::json!({ "issues": issues }))
}

#[derive(Deserialize)]
struct CreatedIssue {
    number: u64,
    title: String,
    html_url: String,
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_create_issue(
    state: State<'_, AppState>,
    owner: String,
    repo: String,
    title: String,
    body: Option<String>,
    labels: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return Err("Issue title is required".into());
    }

    let token = require_token(&state)?;
    let url = github_repos_url(&owner, &repo, &["issues"], &[])?;
    let client = github_client();
    let mut payload = serde_json::json!({
        "title": trimmed,
        "body": body.unwrap_or_default(),
    });
    let issue_labels = normalize_issue_labels(labels);
    if !issue_labels.is_empty() {
        payload
            .as_object_mut()
            .unwrap()
            .insert("labels".into(), serde_json::json!(issue_labels));
    }
    let request = auth_headers(client.post(url).json(&payload), Some(&token));
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(github_api_error("Create issue failed", status, &detail));
    }

    let issue: CreatedIssue = response.json().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "number": issue.number,
        "title": issue.title,
        "url": issue.html_url,
    }))
}

#[tauri::command(rename_all = "camelCase")]
pub fn github_update_issue(
    app_state: State<'_, AppState>,
    owner: String,
    repo: String,
    number: u64,
    state: Option<String>,
    labels: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    let next_state = state
        .as_deref()
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty());
    if let Some(value) = next_state.as_deref() {
        if value != "open" && value != "closed" {
            return Err("state must be open or closed".into());
        }
    }
    if next_state.is_none() && labels.is_none() {
        return Err("state or labels is required".into());
    }

    let token = require_token(&app_state)?;
    let number_str = number.to_string();
    let url = github_repos_url(&owner, &repo, &["issues", &number_str], &[])?;
    let client = github_client();
    let mut payload = serde_json::Map::new();
    if let Some(value) = next_state {
        payload.insert("state".into(), serde_json::Value::String(value));
    }
    if labels.is_some() {
        payload.insert(
            "labels".into(),
            serde_json::json!(normalize_issue_labels(labels)),
        );
    }
    let payload = serde_json::Value::Object(payload);
    let request = auth_headers(client.patch(url).json(&payload), Some(&token));
    let response = request.send().map_err(|e| e.to_string())?;
    if !response.status().is_success() {
        let status = response.status();
        let detail = response.text().unwrap_or_default();
        return Err(github_api_error("Update issue failed", status, &detail));
    }

    let issue: IssueItem = response.json().map_err(|e| e.to_string())?;
    Ok(serde_json::json!({
        "number": issue.number,
        "state": issue.state,
        "title": issue.title,
        "url": issue.html_url,
        "labels": issue_labels_json(&issue.labels),
    }))
}

fn urlencoding_lite(s: &str) -> String {
    let mut out = String::with_capacity(s.len() * 2);
    for b in s.bytes() {
        match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(b as char);
            }
            b' ' => out.push('+'),
            _ => out.push_str(&format!("%{b:02X}")),
        }
    }
    out
}

fn chrono_like_days_ago(days: i64) -> String {
    use std::time::{SystemTime, UNIX_EPOCH};
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0);
    let secs = now - days * 86_400;
    let days_since_epoch = secs / 86_400;
    // Approximate Y-M-D from Unix day count via civil_from_days algorithm
    let z = days_since_epoch + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}")
}
