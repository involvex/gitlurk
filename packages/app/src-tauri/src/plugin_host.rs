use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct PluginCommandContribution {
    pub id: String,
    pub title: String,
}

#[derive(Debug, Clone, Deserialize, Serialize, Default)]
pub struct PluginContributes {
    #[serde(default)]
    pub commands: Vec<PluginCommandContribution>,
}

#[derive(Debug, Deserialize)]
pub struct PluginManifest {
    pub id: String,
    pub name: String,
    pub version: String,
    pub main: String,
    #[serde(default)]
    pub permissions: Vec<String>,
    #[serde(default)]
    pub contributes: PluginContributes,
}

#[derive(Serialize)]
struct PluginRequest {
    method: String,
    params: serde_json::Value,
}

pub fn load_manifest(plugin_dir: &Path) -> Result<PluginManifest, String> {
    let manifest_path = plugin_dir.join("gitlurk.plugin.json");
    let content = std::fs::read_to_string(manifest_path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

pub fn invoke_plugin_command(
    plugin_dir: &Path,
    method: &str,
    params: serde_json::Value,
) -> Result<String, String> {
    let manifest = load_manifest(plugin_dir)?;
    if manifest.permissions.is_empty() {
        return Err("Plugin declares no permissions".into());
    }

    let method = method.trim();
    if method.is_empty() {
        return Err("Plugin method is empty".into());
    }
    if !manifest
        .contributes
        .commands
        .iter()
        .any(|command| command.id == method)
    {
        return Err(format!(
            "Method '{method}' is not contributed by plugin {}",
            manifest.id
        ));
    }

    let entry = plugin_dir.join(&manifest.main);
    if !entry.exists() {
        return Err(format!("Plugin entry not found: {}", entry.display()));
    }

    let request = PluginRequest {
        method: method.to_string(),
        params,
    };
    let payload = serde_json::to_string(&request).map_err(|e| e.to_string())?;

    let mut child = Command::new("bun")
        .arg(&entry)
        .current_dir(plugin_dir)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("Failed to spawn plugin: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(format!("{payload}\n").as_bytes())
            .map_err(|e| e.to_string())?;
    }

    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if !stderr.is_empty() {
            return Err(stderr);
        }
        return Err(format!("Plugin exited with status {}", output.status));
    }

    let trimmed = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if trimmed.is_empty() {
        return Ok(format!("Ran {method}"));
    }

    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&trimmed) {
        if let Some(message) = value
            .get("message")
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
        {
            return Ok(message.to_string());
        }
        if value.get("ok").and_then(|v| v.as_bool()) == Some(false) {
            let err = value
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("Plugin command failed");
            return Err(err.to_string());
        }
    }

    Ok(trimmed)
}
