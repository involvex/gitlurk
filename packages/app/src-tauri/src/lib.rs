use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Child;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_deep_link::DeepLinkExt;

mod commands;
mod env_config;
mod gh_service;
mod git_service;
mod gitignore_templates;
mod hotkeys;
mod mcp_server;
mod plugin_host;
mod process_util;
mod protocol;
mod pty_session;
mod registry;
mod repo_watcher;
mod terminal;
mod tray;

pub struct AppState {
    pub data_dir: PathBuf,
    pub git: git_service::GitService,
    pub gh: gh_service::GhService,
    pub gh_watch: Arc<Mutex<Option<Child>>>,
    pub auth_token: Mutex<Option<String>>,
    pub auth_username: Mutex<Option<String>>,
    pub mcp_token: String,
    pub pty_sessions: pty_session::PtySessionManager,
    pub pending_cli_action: Mutex<Option<protocol::UrlAction>>,
    pub repo_watcher: repo_watcher::RepoWatcher,
    cross_repo_searches: Arc<Mutex<HashMap<String, Arc<AtomicBool>>>>,
}

impl AppState {
    pub fn new(data_dir: PathBuf) -> Self {
        let mcp_token = uuid::Uuid::new_v4().to_string();
        Self {
            data_dir,
            git: git_service::GitService::new(),
            gh: gh_service::GhService::new(),
            gh_watch: Arc::new(Mutex::new(None)),
            auth_token: Mutex::new(None),
            auth_username: Mutex::new(None),
            mcp_token,
            pty_sessions: pty_session::PtySessionManager::new(),
            pending_cli_action: Mutex::new(None),
            repo_watcher: repo_watcher::RepoWatcher::new(),
            cross_repo_searches: Arc::new(Mutex::new(HashMap::new())),
        }
    }

    pub fn register_cross_repo_search(&self, search_id: &str) -> Arc<AtomicBool> {
        let token = Arc::new(AtomicBool::new(false));
        self.cross_repo_searches
            .lock()
            .unwrap()
            .insert(search_id.to_string(), token.clone());
        token
    }

    pub fn cancel_cross_repo_search(&self, search_id: &str) -> bool {
        match self.cross_repo_searches.lock().unwrap().get(search_id) {
            Some(token) => {
                token.store(true, Ordering::Relaxed);
                true
            }
            None => false,
        }
    }

    pub fn unregister_cross_repo_search(&self, search_id: &str) {
        self.cross_repo_searches.lock().unwrap().remove(search_id);
    }

    pub fn repos_file(&self) -> PathBuf {
        self.data_dir.join("repos.json")
    }

    pub fn settings_file(&self) -> PathBuf {
        self.data_dir.join("settings.json")
    }

    pub fn queue_cli_action(&self, action: protocol::UrlAction) {
        *self.pending_cli_action.lock().unwrap() = Some(action);
    }

    pub fn take_cli_action(&self) -> Option<protocol::UrlAction> {
        self.pending_cli_action.lock().unwrap().take()
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExternalTool {
    pub id: String,
    pub label: String,
    pub enabled: bool,
    pub targets: Vec<String>,
    pub kind: String,
    pub command: String,
    pub args: Vec<String>,
    pub builtin: bool,
}

fn default_external_tools() -> Vec<ExternalTool> {
    vec![
        ExternalTool {
            id: "vscode".into(),
            label: "Open in VS Code".into(),
            enabled: false,
            targets: vec!["repo".into(), "file".into()],
            kind: "native".into(),
            command: "code".into(),
            args: vec!["{path}".into()],
            builtin: true,
        },
        ExternalTool {
            id: "grok-build".into(),
            label: "Open in Grok Build".into(),
            enabled: false,
            targets: vec!["repo".into(), "file".into()],
            kind: "native".into(),
            command: "grok-build".into(),
            args: vec!["{path}".into()],
            builtin: true,
        },
        ExternalTool {
            id: "antigravity".into(),
            label: "Open in Antigravity".into(),
            enabled: false,
            targets: vec!["repo".into(), "file".into()],
            kind: "native".into(),
            command: "antigravity".into(),
            args: vec!["{path}".into()],
            builtin: true,
        },
        ExternalTool {
            id: "origin-wsl".into(),
            label: "Open in WSL (Origin)".into(),
            enabled: false,
            targets: vec!["repo".into()],
            kind: "wsl".into(),
            command: "wsl".into(),
            args: vec![
                "export PATH=\"$HOME/.local/bin:$PATH\"; cd '{wslPath}' && exec bash -l"
                    .into(),
            ],
            builtin: true,
        },
        ExternalTool {
            id: "wsl".into(),
            label: "Open in WSL".into(),
            enabled: false,
            targets: vec!["repo".into()],
            kind: "wsl".into(),
            command: "wsl".into(),
            args: vec!["cd '{wslPath}' && exec bash -l".into()],
            builtin: true,
        },
    ]
}

#[derive(Debug, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default = "default_theme")]
    pub theme: String,
    #[serde(default = "default_theme_preset")]
    pub theme_preset: String,
    #[serde(default = "default_sidebar_width")]
    pub sidebar_width: u32,
    #[serde(default = "default_file_list_width")]
    pub file_list_width: u32,
    #[serde(default = "default_right_rail_width")]
    pub right_rail_width: u32,
    #[serde(default = "default_terminal_height")]
    pub terminal_height: u32,
    #[serde(default = "default_ai_provider")]
    pub ai_provider: String,
    #[serde(default = "default_ai_model")]
    pub ai_model: String,
    #[serde(default = "default_kilo_base_url")]
    pub kilo_base_url: String,
    #[serde(default)]
    pub minimize_to_tray: bool,
    #[serde(default = "default_terminal_shell")]
    pub terminal_shell: String,
    #[serde(default)]
    pub terminal_shell_path: String,
    #[serde(default)]
    pub terminal_pwsh_path: String,
    #[serde(default = "default_true")]
    pub background_fetch_enabled: bool,
    #[serde(default = "default_fetch_interval")]
    pub background_fetch_interval_min: u32,
    #[serde(default = "default_true")]
    pub desktop_notifications: bool,
    #[serde(default = "default_true")]
    pub notification_sound_enabled: bool,
    #[serde(default = "default_true")]
    pub auto_refresh_on_change: bool,
    #[serde(default)]
    pub onboarding_completed: bool,
    #[serde(default = "hotkeys::default_show_app")]
    pub hotkey_show_app: String,
    #[serde(default = "hotkeys::default_command_palette")]
    pub hotkey_command_palette: String,
    #[serde(default)]
    pub default_clone_dir: String,
    #[serde(default)]
    pub last_seen_whats_new_version: String,
    #[serde(default = "default_external_tools")]
    pub external_tools: Vec<ExternalTool>,
    /// Bumped when external-tool defaults/safety policy changes.
    #[serde(default)]
    pub external_tools_version: u32,
}

fn default_theme() -> String {
    "system".into()
}
fn default_theme_preset() -> String {
    "github-dark".into()
}
fn default_sidebar_width() -> u32 {
    256
}
fn default_file_list_width() -> u32 {
    280
}
fn default_right_rail_width() -> u32 {
    224
}
fn default_terminal_height() -> u32 {
    192
}
fn default_ai_provider() -> String {
    "opencode".into()
}
fn default_ai_model() -> String {
    "deepseek-v4-flash-free".into()
}
fn default_kilo_base_url() -> String {
    "https://api.kilo.ai/v1".into()
}
fn default_terminal_shell() -> String {
    // Windows PowerShell 5.1 is the most reliable ConPTY host on many machines;
    // users can switch to pwsh or a custom path in Settings.
    "powershell".into()
}
fn default_true() -> bool {
    true
}
fn default_fetch_interval() -> u32 {
    15
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: default_theme(),
            theme_preset: default_theme_preset(),
            sidebar_width: default_sidebar_width(),
            file_list_width: default_file_list_width(),
            right_rail_width: default_right_rail_width(),
            terminal_height: default_terminal_height(),
            ai_provider: default_ai_provider(),
            ai_model: default_ai_model(),
            kilo_base_url: default_kilo_base_url(),
            minimize_to_tray: false,
            terminal_shell: default_terminal_shell(),
            terminal_shell_path: String::new(),
            terminal_pwsh_path: String::new(),
            background_fetch_enabled: true,
            background_fetch_interval_min: default_fetch_interval(),
            desktop_notifications: true,
            notification_sound_enabled: true,
            auto_refresh_on_change: true,
            onboarding_completed: false,
            hotkey_show_app: hotkeys::default_show_app(),
            hotkey_command_palette: hotkeys::default_command_palette(),
            default_clone_dir: String::new(),
            last_seen_whats_new_version: String::new(),
            external_tools: default_external_tools(),
            external_tools_version: 1,
        }
    }
}

fn minimize_to_tray_enabled(app: &AppHandle) -> bool {
    let Some(state) = app.try_state::<AppState>() else {
        return false;
    };
    let file = state.settings_file();
    if !file.exists() {
        return false;
    }
    std::fs::read_to_string(file)
        .ok()
        .and_then(|content| serde_json::from_str::<Settings>(&content).ok())
        .map(|s| s.minimize_to_tray)
        .unwrap_or(false)
}

pub fn run() {
    env_config::load_env_files(&[]);

    let mut builder = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == tauri_plugin_global_shortcut::ShortcutState::Pressed {
                        tray::show_main(app);
                    }
                })
                .build(),
        )
        .on_window_event(|window, event| {
            match event {
                tauri::WindowEvent::CloseRequested { api, .. } => {
                    if minimize_to_tray_enabled(window.app_handle()) {
                        api.prevent_close();
                        tray::hide_to_tray(window);
                    }
                }
                tauri::WindowEvent::Resized(_) => {
                    if minimize_to_tray_enabled(window.app_handle())
                        && window.is_minimized().unwrap_or(false)
                    {
                        tray::hide_to_tray(window);
                    }
                }
                _ => {}
            }
        });

    #[cfg(not(feature = "store"))]
    {
        builder = builder.plugin(tauri_plugin_updater::Builder::new().build());
    }

    #[cfg(any(target_os = "windows", target_os = "linux"))]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(
            |app, argv, _cwd| {
                if let Some(window) = app.get_webview_window("main") {
                    tray::restore_from_tray(&window);
                }
                let mut i = 0;
                while i < argv.len() {
                    let arg = &argv[i];
                    if arg.starts_with("gitlurk://") {
                        protocol::handle_deep_link(app, arg);
                    } else if arg.starts_with("--open-local=") {
                        let path = arg.trim_start_matches("--open-local=").to_string();
                        let action = protocol::UrlAction::OpenLocalRepo {
                            path,
                            branch: None,
                        };
                        if let Some(state) = app.try_state::<AppState>() {
                            state.queue_cli_action(action.clone());
                        }
                        emit_to_main(app, "cli-action", action);
                    } else if arg == "--open-local" {
                        if let Some(path) = argv.get(i + 1) {
                            let action = protocol::UrlAction::OpenLocalRepo {
                                path: path.clone(),
                                branch: None,
                            };
                            if let Some(state) = app.try_state::<AppState>() {
                                state.queue_cli_action(action.clone());
                            }
                            emit_to_main(app, "cli-action", action);
                            i += 1;
                        }
                    } else if arg.starts_with("--clone=") {
                        let url = arg.trim_start_matches("--clone=").to_string();
                        let action = protocol::UrlAction::Clone { url };
                        if let Some(state) = app.try_state::<AppState>() {
                            state.queue_cli_action(action.clone());
                        }
                        emit_to_main(app, "cli-action", action);
                    }
                    i += 1;
                }
            },
        ));
    }

    builder
        .setup(|app| {
            let mut env_paths = Vec::new();
            if let Ok(resource_dir) = app.path().resource_dir() {
                env_paths.push(resource_dir.join("oauth.env"));
            }
            if let Ok(app_data) = app.path().app_data_dir() {
                env_paths.push(app_data.join(".env"));
            }
            if let Ok(exe) = std::env::current_exe() {
                if let Some(dir) = exe.parent() {
                    env_paths.push(dir.join(".env"));
                }
            }
            env_config::load_env_files(&env_paths);

            let data_dir = app
                .path()
                .app_data_dir()
                .expect("failed to resolve app data dir");
            std::fs::create_dir_all(&data_dir).ok();

            let state = AppState::new(data_dir.clone());
            app.manage(state);

            let state = app.state::<AppState>();
            commands::auth::init_auth(state);

            let mut bundled_paths = Vec::new();
            if let Ok(resource_dir) = app.path().resource_dir() {
                bundled_paths.push(resource_dir.join("git").join("cmd").join("git.exe"));
                bundled_paths.push(resource_dir.join("git").join("bin").join("git.exe"));
            }
            if let Ok(exe) = std::env::current_exe() {
                if let Some(dir) = exe.parent() {
                    bundled_paths.push(dir.join("resources").join("git").join("cmd").join("git.exe"));
                }
            }
            app.state::<AppState>().git.set_bundled_search_paths(bundled_paths);

            tray::setup_tray(app.handle())?;
            hotkeys::register_show_app_hotkey(app.handle());
            if let Err(err) = registry::register_explorer_menu_if_enabled(app.handle()) {
                eprintln!("Explorer context menu registration failed: {err}");
            }

            let handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                if let Err(err) = mcp_server::start_mcp_server(handle).await {
                    eprintln!("MCP server error: {err}");
                }
            });

            if let Some(action) = registry::parse_cli_args() {
                // Store for the frontend to pick up after listeners are ready —
                // emitting here races the webview boot and drops --open-local.
                app.state::<AppState>().queue_cli_action(action.clone());
                emit_to_main(app.handle(), "cli-action", action);
            }

            #[cfg(desktop)]
            {
                app.deep_link().register("gitlurk")?;
                if let Ok(Some(urls)) = app.deep_link().get_current() {
                    for url in urls {
                        protocol::handle_deep_link(app.handle(), url.as_ref());
                    }
                }
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::git::git_status,
            commands::git::git_clone,
            commands::git::git_remote_add,
            commands::git::git_remote_list,
            commands::git::git_remote_remove,
            commands::git::git_remote_set_url,
            commands::git::git_commit,
            commands::git::git_pull,
            commands::git::git_push,
            commands::git::git_branch_list,
            commands::git::git_branch_cleanup_candidates,
            commands::git::git_branch_delete,
            commands::git::git_branch_rename,
            commands::git::git_branch_create,
            commands::git::git_branch_checkout,
            commands::git::git_is_repo,
            commands::git::git_get_remote_origin,
            commands::git::git_diff,
            commands::git::git_restore,
            commands::git::git_restore_all,
            commands::git::git_clean,
            commands::git::git_stash_push,
            commands::git::git_stash_list,
            commands::git::git_stash_pop,
            commands::git::git_stash_drop,
            commands::git::git_stash_apply,
            commands::git::git_fetch,
            commands::git::git_remote_ahead,
            commands::git::git_add,
            commands::git::git_reset,
            commands::git::git_log,
            commands::git::git_search_repos,
            commands::git::git_cancel_search,
            commands::git::git_show,
            commands::git::git_blame,
            commands::git::git_compare,
            commands::git::git_worktree_list,
            commands::git::git_worktree_add,
            commands::git::git_worktree_remove,
            commands::git::git_submodule_status,
            commands::git::git_submodule_init,
            commands::git::git_submodule_update,
            commands::git::git_lfs_status,
            commands::git::git_lfs_install,
            commands::git::git_lfs_track,
            commands::git::git_tag_list,
            commands::git::git_tag_create,
            commands::git::git_tag_delete,
            commands::git::git_apply_cached,
            commands::git::git_commit_amend,
            commands::git::git_commit_fixup,
            commands::git::git_cherry_pick,
            commands::git::git_revert,
            commands::git::git_reflog,
            commands::git::git_reflog_undo,
            commands::git::git_merge,
            commands::git::git_rebase,
            commands::git::git_abort,
            commands::git::git_in_progress,
            commands::git::git_blob_content,
            commands::git::git_gitignore_templates,
            commands::dialog::dialog_open_directory,
            commands::dialog::dialog_save_directory,
            commands::dialog::dialog_open_file,
            commands::app::app_get_repos,
            commands::app::app_save_repos,
            commands::app::app_get_settings,
            commands::app::app_set_settings,
            commands::app::app_take_pending_action,
            commands::app::app_get_theme,
            commands::app::app_set_theme,
            commands::app::app_get_explorer_menu,
            commands::app::app_set_explorer_menu,
            commands::app::app_watch_repo,
            commands::app::app_export_settings,
            commands::app::app_import_settings,
            commands::auth::auth_github_device_start,
            commands::auth::auth_github_device_poll,
            commands::auth::auth_get_token,
            commands::auth::auth_logout,
            commands::github::github_list_prs,
            commands::github::github_list_notifications,
            commands::github::github_mark_notification_read,
            commands::github::github_list_feed,
            commands::github::github_search_repos,
            commands::github::github_trending,
            commands::github::github_list_my_repos,
            commands::github::github_list_runs,
            commands::github::github_create_pr,
            commands::github::github_get_pr,
            commands::github::github_pr_files,
            commands::github::github_pr_diff,
            commands::github::github_request_reviewers,
            commands::github::github_set_pr_labels,
            commands::github::github_list_reviews,
            commands::github::github_list_review_comments,
            commands::github::github_submit_review,
            commands::github::github_merge_pr,
            commands::github::github_update_pr,
            commands::github::github_list_labels,
            commands::github::github_list_forks,
            commands::github::github_get_repo,
            commands::github::github_list_issues,
            commands::github::github_create_issue,
            commands::github::github_update_issue,
            commands::ai::ai_set_api_key,
            commands::ai::ai_has_api_key,
            commands::ai::ai_list_models,
            commands::ai::ai_generate_commit_message,
            commands::ai::ai_git_help,
            commands::ai::ai_generate_pr_description,
            commands::ai::ai_test_connection,
            commands::shell::shell_open_external,
            commands::shell::shell_open_terminal,
            commands::shell::shell_reveal_in_explorer,
            commands::shell::shell_run_tool,
            commands::fs::fs_list_dir,
            commands::fs::fs_read_file,
            commands::fs::fs_write_file,
            commands::terminal::terminal_spawn,
            commands::terminal::terminal_write,
            commands::terminal::terminal_resize,
            commands::terminal::terminal_kill,
            commands::plugins::plugins_list_marketplace,
            commands::plugins::plugins_list_installed,
            commands::plugins::plugins_install,
            commands::plugins::plugins_invoke,
            commands::developer::dev_gh_version,
            commands::developer::dev_gh_auth_status,
            commands::developer::dev_gh_run_list,
            commands::developer::dev_gh_run_watch,
            commands::developer::dev_gh_run_watch_stop,
            commands::developer::dev_gh_run_view,
            commands::developer::dev_gh_run_rerun,
            commands::developer::dev_gh_repo_sync,
            commands::developer::dev_gh_repo_fork,
            commands::developer::dev_gh_release_create,
            commands::developer::dev_gh_config_list,
            commands::developer::dev_gh_config_get,
            commands::developer::dev_gh_config_set,
            commands::developer::dev_gh_alias_list,
            commands::developer::dev_git_config_list,
            commands::developer::dev_git_config_get,
            commands::developer::dev_git_config_set,
            commands::developer::dev_git_config_edit,
            commands::developer::dev_signing_keys,
            commands::developer::dev_export_diagnostics,
            commands::screenshot::screenshot_capture,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

pub fn validate_repo_path(input: &str) -> Result<PathBuf, String> {
    let path = PathBuf::from(input);
    let normalized = path
        .components()
        .collect::<PathBuf>()
        .to_string_lossy()
        .to_string();

    if normalized.contains("..") {
        return Err("Path must not contain .. segments".into());
    }

    let blocked = ["\\Windows\\", "\\Program Files\\", "\\Program Files (x86)\\"];
    let lower = normalized.to_lowercase();
    for prefix in blocked {
        if lower.contains(&prefix.to_lowercase()) {
            return Err("Path is in a blocked system directory".into());
        }
    }

    Ok(path)
}

pub fn emit_to_main(app: &AppHandle, event: &str, payload: impl Serialize + Clone) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.emit(event, payload);
    }
}
