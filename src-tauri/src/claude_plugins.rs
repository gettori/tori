//! Through `claude plugin` rather than its files, since install fetches and
//! caches. On 2.1.336 `enable` accepts an id that names no plugin and writes
//! it to settings, so the UI only offers it on an installed one.

use serde::Deserialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::time::Duration;

const QUICK: Duration = Duration::from_secs(15);
// Install clones a marketplace's repo when it has no cached copy.
const INSTALL: Duration = Duration::from_secs(180);

#[derive(Deserialize, Debug, Clone, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PluginAction {
    Install { plugin: String },
    Enable { plugin: String },
    Disable { plugin: String },
}

impl PluginAction {
    fn args(&self) -> Vec<String> {
        let (verb, plugin) = match self {
            PluginAction::Install { plugin } => ("install", plugin),
            PluginAction::Enable { plugin } => ("enable", plugin),
            PluginAction::Disable { plugin } => ("disable", plugin),
        };
        ["plugin", verb, plugin.as_str(), "--scope", "user", "--json"]
            .map(String::from)
            .to_vec()
    }

    fn timeout(&self) -> Duration {
        match self {
            PluginAction::Install { .. } => INSTALL,
            _ => QUICK,
        }
    }
}

struct Cli {
    path: PathBuf,
    home: Option<(String, String)>,
}

impl Cli {
    fn new(profile: Option<&str>) -> Result<Self, String> {
        let adapter = crate::agents::find("claude").ok_or("no claude adapter")?;
        let path = crate::env::resolve_binary(&adapter.program).ok_or("claude is not installed")?;
        let home = crate::accounts::profile_pair(&adapter, &crate::accounts::load(), profile)?;
        Ok(Self { path, home })
    }

    fn run(&self, args: &[String], timeout: Duration, input: Option<&[u8]>) -> Result<String, String> {
        let mut cmd = crate::auth::probe_command(&self.path, args, self.home.as_ref());
        let out = crate::env::output_within(&mut cmd, timeout, input)
            .ok_or_else(|| format!("claude {} did not finish", args[..2].join(" ")))?;
        let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
        if out.status.success() {
            return Ok(stdout);
        }
        Err(said(&stdout).unwrap_or_else(|| {
            let stderr = String::from_utf8_lossy(&out.stderr).trim().to_string();
            if stderr.is_empty() {
                format!("exit {:?}", out.status.code())
            } else {
                stderr
            }
        }))
    }
}

// On a failure stderr repeats the JSON line's `message` with decoration.
fn said(stdout: &str) -> Option<String> {
    stdout
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .find_map(|v| v["message"].as_str().map(str::to_string))
}

#[tauri::command(async)]
pub fn claude_plugin_run(profile: Option<String>, action: PluginAction) -> Result<Option<String>, String> {
    let cli = Cli::new(profile.as_deref())?;
    Ok(said(&cli.run(&action.args(), action.timeout(), None)?))
}

#[tauri::command(async)]
pub fn claude_plugin_options(profile: Option<String>, plugin: String) -> Result<Value, String> {
    let cli = Cli::new(profile.as_deref())?;
    let out = cli.run(
        &["plugin", "configure", plugin.as_str(), "--json"].map(String::from),
        QUICK,
        None,
    )?;
    serde_json::from_str(&out).map_err(|e| format!("claude printed something other than JSON: {e}"))
}

#[tauri::command(async)]
pub fn claude_plugin_configure(
    profile: Option<String>,
    plugin: String,
    values: BTreeMap<String, String>,
) -> Result<(), String> {
    let cli = Cli::new(profile.as_deref())?;
    let input = serde_json::to_vec(&values).map_err(|e| e.to_string())?;
    cli.run(
        &["plugin", "configure", plugin.as_str(), "--values-stdin"].map(String::from),
        QUICK,
        Some(&input),
    )
    .map(|_| ())
}
