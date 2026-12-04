//! Which session each side chat was opened on, kept on disk: the in-memory
//! lock in `chat::side` dies with the daemon, and a side chat resumed without
//! it would run with its agent's full permissions.

use std::collections::HashMap;
use std::path::{Path, PathBuf};

fn store_path() -> PathBuf {
    // Tests mark side chats freely and must not touch the user's config.
    if cfg!(test) {
        return std::env::temp_dir().join(format!("tori-side-chats-{}.json", std::process::id()));
    }
    crate::owned_state::config_dir().join("side_chats.json")
}

fn load(path: &Path) -> Result<HashMap<String, String>, String> {
    match std::fs::read_to_string(path) {
        Ok(text) => serde_json::from_str(&text).map_err(|e| format!("{} does not parse: {e}", path.display())),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(HashMap::new()),
        Err(e) => Err(e.to_string()),
    }
}

// An unreadable store refuses rather than guesses: guessing "not a side chat"
// would resume one with full permissions.
pub fn parent(session: &str) -> Result<Option<String>, String> {
    Ok(load(&store_path())
        .map_err(|e| format!("side chat records unreadable, so nothing resumes until fixed: {e}"))?
        .remove(session))
}

pub fn all() -> HashMap<String, String> {
    load(&store_path()).unwrap_or_else(|e| {
        eprintln!("tori: side chat records unreadable, side chats list as top level: {e}");
        HashMap::new()
    })
}

pub fn record(session: &str, parent: &str) -> Result<(), String> {
    let _held = crate::exec::cross_process_store_lock("side_chats")?;
    let path = store_path();
    let mut sides = load(&path)?;
    if sides.get(session).map(String::as_str) == Some(parent) {
        return Ok(());
    }
    sides.insert(session.to_string(), parent.to_string());
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(&sides).map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())
}
