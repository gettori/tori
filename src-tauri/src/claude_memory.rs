use serde::Serialize;
use std::path::{Path, PathBuf};

#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MemoryFile {
    pub label: &'static str,
    pub path: String,
}

#[tauri::command(async)]
pub fn claude_memory_files(
    profile: Option<String>,
    cwd: Option<String>,
    auto: Option<String>,
) -> Result<Vec<MemoryFile>, String> {
    let home = crate::claude_permissions::home_for(profile.as_deref())?;
    let mut candidates: Vec<(&'static str, PathBuf)> = vec![("User", home.join("CLAUDE.md"))];
    if let Some(cwd) = cwd.as_deref().map(Path::new) {
        candidates.push(("Project", cwd.join("CLAUDE.md")));
        candidates.push(("Project", cwd.join(".claude").join("CLAUDE.md")));
        candidates.push(("Local", cwd.join("CLAUDE.local.md")));
    }
    if let Some(auto) = auto {
        candidates.push(("Auto memory", Path::new(&auto).join("MEMORY.md")));
    }
    Ok(candidates
        .into_iter()
        .filter(|(_, p)| p.is_file())
        .map(|(label, p)| MemoryFile {
            label,
            path: p.to_string_lossy().into_owned(),
        })
        .collect())
}
