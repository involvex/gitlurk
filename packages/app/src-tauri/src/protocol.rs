use tauri::{AppHandle, Emitter};

#[derive(serde::Serialize, Clone, Debug)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum UrlAction {
    OpenRepo {
        url: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        branch: Option<String>,
    },
    OpenLocalRepo {
        path: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        branch: Option<String>,
    },
    Oauth {
        code: String,
        state: String,
    },
    Clone {
        url: String,
    },
    Unknown {
        raw: String,
    },
}

const ALLOWED_HOSTS: &[&str] = &["github.com", "www.github.com"];

/// `buildOpenRepoUrl` percent-encodes the payload so a repo URL survives the
/// `gitlurk://` authority, and browsers may encode it again. Undo that here —
/// `Url::path()` keeps the escapes, so without this a link parses as
/// `Unknown` and the app opens with no clone prompt.
fn decode_path(raw_path: &str) -> String {
    let mut current = raw_path.trim_start_matches('/').to_string();
    for _ in 0..3 {
        let Ok(decoded) = percent_encoding::percent_decode_str(&current).decode_utf8() else {
            break;
        };
        if decoded == current {
            break;
        }
        current = decoded.into_owned();
    }
    current
}

pub fn parse_app_url(raw: &str) -> UrlAction {
    let parsed = match url::Url::parse(raw) {
        Ok(url) => url,
        Err(_) => {
            return UrlAction::Unknown {
                raw: raw.to_string(),
            }
        }
    };

    if parsed.scheme() != "gitlurk" {
        return UrlAction::Unknown {
            raw: raw.to_string(),
        };
    }

    match parsed.host_str() {
        Some("oauth") => UrlAction::Oauth {
            code: parsed
                .query_pairs()
                .find(|(k, _)| k == "code")
                .map(|(_, v)| v.to_string())
                .unwrap_or_default(),
            state: parsed
                .query_pairs()
                .find(|(k, _)| k == "state")
                .map(|(_, v)| v.to_string())
                .unwrap_or_default(),
        },
        Some("openRepo") => {
            let repo_url = decode_path(parsed.path());
            let branch = parsed
                .query_pairs()
                .find(|(k, _)| k == "branch")
                .map(|(_, v)| v.to_string());

            if !is_allowed_github_url(&repo_url) {
                return UrlAction::Unknown {
                    raw: raw.to_string(),
                };
            }

            UrlAction::OpenRepo {
                url: repo_url.split('?').next().unwrap_or(&repo_url).to_string(),
                branch,
            }
        }
        Some("openLocalRepo") => {
            let path = decode_path(parsed.path());
            let branch = parsed
                .query_pairs()
                .find(|(k, _)| k == "branch")
                .map(|(_, v)| v.to_string());
            UrlAction::OpenLocalRepo { path, branch }
        }
        Some("cloneRepo") => {
            let repo_url = decode_path(parsed.path());
            if !is_allowed_github_url(&repo_url) {
                return UrlAction::Unknown {
                    raw: raw.to_string(),
                };
            }
            UrlAction::Clone { url: repo_url }
        }
        _ => UrlAction::Unknown {
            raw: raw.to_string(),
        },
    }
}

fn is_allowed_github_url(repo_url: &str) -> bool {
    match url::Url::parse(repo_url) {
        Ok(url) => ALLOWED_HOSTS.contains(&url.host_str().unwrap_or("")),
        Err(_) => false,
    }
}

pub fn handle_deep_link(app: &AppHandle, raw: &str) {
    let action = parse_app_url(raw);
    let _ = app.emit("url-action", action);
}

#[cfg(test)]
mod tests {
    use super::{decode_path, parse_app_url, UrlAction};

    #[test]
    fn parses_percent_encoded_open_repo() {
        let action =
            parse_app_url("gitlurk://openRepo/https%3A%2F%2Fgithub.com%2Fanomalyco%2Fblood.git");
        match action {
            UrlAction::OpenRepo { url, branch } => {
                assert_eq!(url, "https://github.com/anomalyco/blood.git");
                assert_eq!(branch, None);
            }
            other => panic!("expected OpenRepo, got {other:?}"),
        }
    }

    #[test]
    fn parses_percent_encoded_clone() {
        let action =
            parse_app_url("gitlurk://cloneRepo/https%3A%2F%2Fgithub.com%2Fanomalyco%2Fblood.git");
        match action {
            UrlAction::Clone { url } => {
                assert_eq!(url, "https://github.com/anomalyco/blood.git");
            }
            other => panic!("expected Clone, got {other:?}"),
        }
    }

    #[test]
    fn parses_plain_open_repo_and_branch() {
        let action = parse_app_url(
            "gitlurk://openRepo/https://github.com/anomalyco/blood?branch=feature%2Fx",
        );
        match action {
            UrlAction::OpenRepo { url, branch } => {
                assert_eq!(url, "https://github.com/anomalyco/blood");
                assert_eq!(branch.as_deref(), Some("feature/x"));
            }
            other => panic!("expected OpenRepo, got {other:?}"),
        }
    }

    #[test]
    fn parses_double_encoded_open_repo() {
        // Browsers may encode the already-encoded payload once more.
        let action =
            parse_app_url("gitlurk://openRepo/https%253A%252F%252Fgithub.com%252Fowner%252Frepo");
        match action {
            UrlAction::OpenRepo { url, .. } => {
                assert_eq!(url, "https://github.com/owner/repo");
            }
            other => panic!("expected OpenRepo, got {other:?}"),
        }
    }

    #[test]
    fn parses_percent_encoded_local_repo() {
        let action = parse_app_url("gitlurk://openLocalRepo/D%3A%5Crepos%5Cmy%20repo");
        match action {
            UrlAction::OpenLocalRepo { path, .. } => {
                assert_eq!(path, "D:\\repos\\my repo");
            }
            other => panic!("expected OpenLocalRepo, got {other:?}"),
        }
    }

    #[test]
    fn rejects_encoded_non_github_host() {
        let action = parse_app_url("gitlurk://openRepo/https%3A%2F%2Fevil.example%2Fowner%2Frepo");
        assert!(matches!(action, UrlAction::Unknown { .. }));
    }

    #[test]
    fn decode_path_leaves_plain_payload_alone() {
        assert_eq!(
            decode_path("/https://github.com/owner/repo"),
            "https://github.com/owner/repo"
        );
    }
}
