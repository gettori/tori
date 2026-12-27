//! Artifacts: files an agent makes for the user through the artifact tools,
//! kept in Tori's config dir as `<id>/meta.json` plus one `v<n>.<ext>` per
//! version. Flat by id with the scope in the meta, so regrouping moves no file,
//! and nothing here belongs to a chat, a worktree or a session that may go.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, OnceLock};

use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const SCHEMA: u32 = 1;
const PROMPT_CAP: usize = 400;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, JsonSchema)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Html,
    Markdown,
}

impl Kind {
    fn ext(self) -> &'static str {
        match self {
            Self::Html => "html",
            Self::Markdown => "md",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum Scope {
    /// A project's root, never one of its worktrees.
    Project {
        path: String,
    },
    Space {
        name: String,
    },
    Home,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Source {
    pub chat: Option<String>,
    pub session: Option<String>,
    pub transcript: Option<String>,
    pub branch: Option<String>,
    pub agent: Option<String>,
    pub model: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Version {
    pub n: u32,
    pub at: u64,
    pub turn: Option<String>,
    pub prompt: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Meta {
    pub schema: u32,
    pub id: String,
    pub title: String,
    pub kind: Kind,
    pub scope: Scope,
    pub source: Source,
    pub created: u64,
    pub versions: Vec<Version>,
}

impl Meta {
    fn newest(&self) -> &Version {
        self.versions
            .last()
            .expect("an artifact is created with its first version")
    }

    pub fn updated(&self) -> u64 {
        self.newest().at
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Turn {
    pub key: Option<String>,
    pub prompt: Option<String>,
}

impl Turn {
    pub fn untracked() -> Self {
        Self {
            key: None,
            prompt: None,
        }
    }

    fn continues(&self, newest: &Version) -> bool {
        self.key.is_some() && self.key == newest.turn
    }
}

pub struct New {
    pub title: String,
    pub kind: Kind,
    pub content: String,
    pub scope: Scope,
    pub source: Source,
}

pub struct Store {
    root: PathBuf,
    locks: Mutex<HashMap<String, Arc<Mutex<()>>>>,
}

fn is_id(id: &str) -> bool {
    !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn now_ms() -> u64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64)
}

fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let tmp = path.with_extension(format!("tmp-{}", uuid::Uuid::new_v4().simple()));
    std::fs::write(&tmp, bytes)
        .and_then(|()| std::fs::rename(&tmp, path))
        .map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("cannot write {}: {e}", path.display())
        })
}

impl Store {
    pub fn at(root: PathBuf) -> Self {
        Self {
            root,
            locks: Mutex::default(),
        }
    }

    pub fn shared() -> &'static Store {
        static STORE: OnceLock<Store> = OnceLock::new();
        STORE.get_or_init(|| Store::at(crate::owned_state::config_dir().join("artifacts")))
    }

    fn dir(&self, id: &str) -> Result<PathBuf, String> {
        if !is_id(id) {
            return Err(format!("not an artifact id: {id}"));
        }
        let dir = self.root.join(id);
        if !dir.join("meta.json").is_file() {
            return Err(format!("no artifact {id}"));
        }
        Ok(dir)
    }

    fn lock(&self, id: &str) -> Arc<Mutex<()>> {
        let mut locks = self.locks.lock().unwrap_or_else(|e| e.into_inner());
        locks.entry(id.to_string()).or_default().clone()
    }

    fn meta_in(dir: &Path) -> Result<Meta, String> {
        let text = std::fs::read_to_string(dir.join("meta.json"))
            .map_err(|e| format!("cannot read {}: {e}", dir.display()))?;
        let meta: Meta = serde_json::from_str(&text).map_err(|e| format!("bad meta in {}: {e}", dir.display()))?;
        if meta.versions.is_empty() {
            return Err(format!("bad meta in {}: no versions", dir.display()));
        }
        Ok(meta)
    }

    fn save_meta(dir: &Path, meta: &Meta) -> Result<(), String> {
        let text = serde_json::to_vec_pretty(meta).map_err(|e| e.to_string())?;
        write_atomic(&dir.join("meta.json"), &text)
    }

    fn file(dir: &Path, meta: &Meta, n: u32) -> PathBuf {
        dir.join(format!("v{n}.{}", meta.kind.ext()))
    }

    pub fn create(&self, new: New, turn: Turn) -> Result<Meta, String> {
        let title = new.title.trim();
        if title.is_empty() {
            return Err("an artifact needs a title".into());
        }
        let id = uuid::Uuid::new_v4().to_string();
        let dir = self.root.join(&id);
        std::fs::create_dir_all(&dir).map_err(|e| format!("cannot create {}: {e}", dir.display()))?;
        let at = now_ms();
        let meta = Meta {
            schema: SCHEMA,
            id,
            title: title.to_string(),
            kind: new.kind,
            scope: new.scope,
            source: new.source,
            created: at,
            versions: vec![Version {
                n: 1,
                at,
                turn: turn.key,
                prompt: turn.prompt,
            }],
        };
        let written = write_atomic(&Self::file(&dir, &meta, 1), new.content.as_bytes())
            .and_then(|()| Self::save_meta(&dir, &meta));
        if written.is_err() {
            let _ = std::fs::remove_dir_all(&dir);
        }
        written.map(|()| meta)
    }

    pub fn update(&self, id: &str, content: &str, turn: Turn) -> Result<Meta, String> {
        self.read_modify_write(id, turn, |_| Ok(content.to_string()))
    }

    pub fn edit(&self, id: &str, old: &str, new: &str, turn: Turn) -> Result<Meta, String> {
        if old.is_empty() {
            return Err("old is empty: pass the exact text to replace".into());
        }
        self.read_modify_write(id, turn, |current| match current.matches(old).count() {
            1 => Ok(current.replacen(old, new, 1)),
            0 => Err(format!(
                "old was not found in artifact {id}; read it and pass its exact text"
            )),
            n => Err(format!(
                "old matches {n} places in artifact {id}; include more of the text around it"
            )),
        })
    }

    fn read_modify_write(
        &self,
        id: &str,
        turn: Turn,
        next: impl FnOnce(&str) -> Result<String, String>,
    ) -> Result<Meta, String> {
        let dir = self.dir(id)?;
        let lock = self.lock(id);
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut meta = Self::meta_in(&dir)?;
        let newest = meta.newest().clone();
        let current = std::fs::read_to_string(Self::file(&dir, &meta, newest.n)).map_err(|e| e.to_string())?;
        let content = next(&current)?;
        let at = now_ms();
        let same_turn = turn.continues(&newest);
        let n = if same_turn { newest.n } else { newest.n + 1 };
        write_atomic(&Self::file(&dir, &meta, n), content.as_bytes())?;
        let version = Version {
            n,
            at,
            turn: turn.key,
            prompt: turn.prompt,
        };
        if same_turn {
            *meta.versions.last_mut().expect("checked above") = version;
        } else {
            meta.versions.push(version);
        }
        Self::save_meta(&dir, &meta)?;
        Ok(meta)
    }

    pub fn read(&self, id: &str, version: Option<u32>) -> Result<(Meta, String), String> {
        let dir = self.dir(id)?;
        let meta = Self::meta_in(&dir)?;
        let n = version.unwrap_or(meta.newest().n);
        if !meta.versions.iter().any(|v| v.n == n) {
            return Err(format!("artifact {id} has no version {n}"));
        }
        let content = std::fs::read_to_string(Self::file(&dir, &meta, n)).map_err(|e| e.to_string())?;
        Ok((meta, content))
    }

    pub fn list(&self, scope: Option<&Scope>) -> Vec<Meta> {
        let Ok(entries) = std::fs::read_dir(&self.root) else {
            return Vec::new();
        };
        let mut all: Vec<Meta> = entries
            .flatten()
            .filter_map(|e| Self::meta_in(&e.path()).ok())
            .filter(|m| scope.is_none_or(|s| &m.scope == s))
            .collect();
        all.sort_by_key(|m| std::cmp::Reverse(m.updated()));
        all
    }

    pub fn rename(&self, id: &str, title: &str) -> Result<Meta, String> {
        let title = title.trim();
        if title.is_empty() {
            return Err("an artifact needs a title".into());
        }
        let dir = self.dir(id)?;
        let lock = self.lock(id);
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        let mut meta = Self::meta_in(&dir)?;
        meta.title = title.to_string();
        Self::save_meta(&dir, &meta)?;
        Ok(meta)
    }

    pub fn delete(&self, id: &str) -> Result<(), String> {
        let dir = self.dir(id)?;
        let lock = self.lock(id);
        let _held = lock.lock().unwrap_or_else(|e| e.into_inner());
        std::fs::remove_dir_all(&dir).map_err(|e| format!("cannot delete {}: {e}", dir.display()))
    }

    pub fn delete_from(&self, origin: &Origin) -> Result<usize, String> {
        let gone: Vec<Meta> = self.list(None).into_iter().filter(|m| origin.made(m)).collect();
        for meta in &gone {
            self.delete(&meta.id)?;
        }
        Ok(gone.len())
    }
}

/// The turn the caller is in: its transcript's last user prompt, by timestamp,
/// the same identity a checkpoint gives a turn.
pub fn turn_of(transcript: Option<&str>, agent: Option<&str>) -> Turn {
    let (Some(path), Some(agent)) = (transcript, agent) else {
        return Turn::untracked();
    };
    let turns = crate::sessions::transcript_turns(path, agent);
    // A tool result is a `user` line too, and the line after a compaction is
    // its summary; neither starts a turn.
    let starts_turn = |at: usize| {
        let t = &turns[at];
        let after_compaction = at
            .checked_sub(1)
            .is_some_and(|before| turns[before].role == "compaction");
        t.role == "user" && !after_compaction && t.blocks.iter().any(|b| b.kind == "text" || b.kind == "image")
    };
    let Some(prompt) = (0..turns.len()).rev().find(|&at| starts_turn(at)).map(|at| &turns[at]) else {
        return Turn::untracked();
    };
    let text: String = prompt
        .blocks
        .iter()
        .filter(|b| b.kind == "text")
        .filter_map(|b| b.text.as_deref())
        .collect::<Vec<_>>()
        .join("\n");
    Turn {
        key: Some(prompt.ts.to_string()),
        prompt: Some(text.chars().take(PROMPT_CAP).collect()).filter(|t: &String| !t.is_empty()),
    }
}

#[derive(Debug, Clone, Default)]
pub struct Caller {
    pub cwd: Option<String>,
    pub session: Option<String>,
    pub transcript: Option<String>,
    pub agent: Option<String>,
    pub model: Option<String>,
}

pub fn scope_of(cwd: Option<&str>, chats_root: &Path, projects: &[PathBuf]) -> (Scope, Option<String>) {
    let Some(cwd) = cwd else {
        return (Scope::Home, None);
    };
    if let Some((space, chat)) = crate::chats::chat_at(chats_root, cwd) {
        let scope = space.map_or(Scope::Home, |name| Scope::Space { name });
        return (scope, Some(chat));
    }
    match crate::rpc::events::project_of(cwd, projects) {
        Some(path) => (Scope::Project { path }, None),
        None => (Scope::Home, None),
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Origin {
    Chat(String),
    Space(String),
}

impl Origin {
    fn made(&self, meta: &Meta) -> bool {
        match self {
            Self::Chat(id) => meta.source.chat.as_deref() == Some(id.as_str()),
            Self::Space(name) => matches!(&meta.scope, Scope::Space { name: n } if n == name),
        }
    }
}

pub enum Op {
    Create { title: String, kind: Kind, content: String },
    Update { id: String, content: String },
    Edit { id: String, old: String, new: String },
    Read { id: String },
}

pub fn written(meta: &Meta) -> Value {
    json!({ "id": meta.id, "title": meta.title, "kind": meta.kind, "version": meta.newest().n })
}

pub fn call(store: &Store, caller: &Caller, chats_root: &Path, projects: &[PathBuf], op: Op) -> Result<Value, String> {
    let turn = || turn_of(caller.transcript.as_deref(), caller.agent.as_deref());
    match op {
        Op::Create { title, kind, content } => {
            let (scope, chat) = scope_of(caller.cwd.as_deref(), chats_root, projects);
            let source = Source {
                chat,
                session: caller.session.clone(),
                transcript: caller.transcript.clone(),
                branch: caller.cwd.as_deref().and_then(crate::git::current_branch),
                agent: caller.agent.clone(),
                model: caller.model.clone(),
            };
            let new = New {
                title,
                kind,
                content,
                scope,
                source,
            };
            store.create(new, turn()).map(|m| written(&m))
        }
        Op::Update { id, content } => store.update(&id, &content, turn()).map(|m| written(&m)),
        Op::Edit { id, old, new } => store.edit(&id, &old, &new, turn()).map(|m| written(&m)),
        Op::Read { id } => store.read(&id, None).map(|(meta, content)| {
            let mut reply = written(&meta);
            reply["content"] = json!(content);
            reply
        }),
    }
}

pub const SCHEME: &str = "tori-artifact";
// Network only: CDNs and fetches work, and nothing local (`asset:`, `ipc:`,
// `tauri:`, `*.localhost`) is reachable. The sandbox alone let an `<img>` load
// a file under $HOME, so this header is required, not belt and braces.
const CSP: &str = "default-src 'none'; script-src 'unsafe-inline' https:; style-src 'unsafe-inline' https:; \
img-src data: blob: https:; font-src data: https:; connect-src https:";
const BASE: &str = "<base target=\"_blank\">";

#[derive(Serialize)]
pub struct Shown {
    id: String,
    title: String,
    kind: Kind,
    version: u32,
    path: String,
}

#[tauri::command(async)]
pub fn artifact_get(id: String, version: Option<u32>) -> Result<Shown, String> {
    Store::shared().shown(&id, version)
}

#[derive(Debug, Serialize)]
pub struct Listed {
    #[serde(flatten)]
    meta: Meta,
    live: Option<bool>,
}

#[tauri::command(async)]
pub fn artifact_list() -> Vec<Listed> {
    listed(Store::shared(), &crate::chats::root())
}

pub fn listed(store: &Store, chats_root: &Path) -> Vec<Listed> {
    store
        .list(None)
        .into_iter()
        .map(|meta| {
            let live = source_live(&meta.source, chats_root);
            Listed { meta, live }
        })
        .collect()
}

fn source_live(source: &Source, chats_root: &Path) -> Option<bool> {
    match (&source.chat, &source.transcript) {
        (Some(chat), _) => Some(
            std::fs::read_dir(chats_root)
                .into_iter()
                .flatten()
                .flatten()
                .any(|space| space.path().join(chat).is_dir()),
        ),
        (None, Some(transcript)) => Some(Path::new(transcript).is_file()),
        (None, None) => None,
    }
}

impl Store {
    fn shown(&self, id: &str, version: Option<u32>) -> Result<Shown, String> {
        let dir = self.dir(id)?;
        let meta = Self::meta_in(&dir)?;
        let version = version.unwrap_or(meta.newest().n);
        if !meta.versions.iter().any(|v| v.n == version) {
            return Err(format!("artifact {id} has no version {version}"));
        }
        Ok(Shown {
            path: Self::file(&dir, &meta, version).to_string_lossy().into_owned(),
            id: meta.id,
            title: meta.title,
            kind: meta.kind,
            version,
        })
    }
}

fn with_base(html: &str) -> String {
    let lower = html.to_ascii_lowercase();
    let after = |tag: &str| {
        let at = lower.match_indices(tag).map(|(at, _)| at).find(|&at| {
            lower
                .as_bytes()
                .get(at + tag.len())
                .is_some_and(|b| *b == b'>' || b.is_ascii_whitespace())
        })?;
        lower[at..].find('>').map(|end| at + end + 1)
    };
    let at = after("<head").or_else(|| after("<!doctype")).unwrap_or(0);
    format!("{}{BASE}{}", &html[..at], &html[at..])
}

pub fn respond(store: &Store, path: &str) -> tauri::http::Response<Vec<u8>> {
    use tauri::http::{header, HeaderValue, StatusCode};
    let reply = |status: StatusCode, kind: &'static str, body: Vec<u8>| {
        let mut response = tauri::http::Response::new(body);
        *response.status_mut() = status;
        let headers = response.headers_mut();
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(kind));
        headers.insert(header::CONTENT_SECURITY_POLICY, HeaderValue::from_static(CSP));
        response
    };
    let parts: Vec<&str> = path.strip_prefix('/').unwrap_or(path).split('/').collect();
    let [id, version] = parts.as_slice() else {
        return reply(StatusCode::NOT_FOUND, "text/plain", b"no such artifact".to_vec());
    };
    let Ok(version) = version.parse::<u32>() else {
        return reply(StatusCode::NOT_FOUND, "text/plain", b"no such artifact".to_vec());
    };
    match store.read(id, Some(version)) {
        Ok((meta, content)) if meta.kind == Kind::Html => reply(
            StatusCode::OK,
            "text/html; charset=utf-8",
            with_base(&content).into_bytes(),
        ),
        Ok((_, content)) => reply(StatusCode::OK, "text/plain; charset=utf-8", content.into_bytes()),
        Err(_) => reply(StatusCode::NOT_FOUND, "text/plain", b"no such artifact".to_vec()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(tag: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("tori_artifacts_{tag}_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn new(title: &str, content: &str, scope: Scope) -> New {
        New {
            title: title.into(),
            kind: Kind::Html,
            content: content.into(),
            scope,
            source: Source::default(),
        }
    }

    fn turn(key: &str) -> Turn {
        Turn {
            key: Some(key.into()),
            prompt: Some(format!("prompt {key}")),
        }
    }

    fn numbers(meta: &Meta) -> Vec<u32> {
        meta.versions.iter().map(|v| v.n).collect()
    }

    #[test]
    fn create_update_and_read_keep_each_version_on_disk() {
        let root = temp_dir("crud");
        let store = Store::at(root.clone());
        let made = store
            .create(new(" Report ", "<p>a</p>", Scope::Home), turn("1"))
            .unwrap();
        assert_eq!(made.title, "Report");
        assert_eq!(made.schema, 1);
        let updated = store.update(&made.id, "<p>b</p>", turn("2")).unwrap();
        assert_eq!(numbers(&updated), [1, 2]);
        assert!(root.join(&made.id).join("v1.html").is_file());
        assert_eq!(store.read(&made.id, None).unwrap().1, "<p>b</p>");
        assert_eq!(store.read(&made.id, Some(1)).unwrap().1, "<p>a</p>");
        assert!(store.read(&made.id, Some(3)).is_err());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn an_edit_needs_exactly_one_match() {
        let root = temp_dir("edit");
        let store = Store::at(root.clone());
        let made = store.create(new("t", "one two two", Scope::Home), turn("1")).unwrap();
        let missing = store.edit(&made.id, "three", "x", turn("2")).unwrap_err();
        assert!(missing.contains("not found"), "{missing}");
        let twice = store.edit(&made.id, "two", "x", turn("2")).unwrap_err();
        assert!(twice.contains("matches 2 places"), "{twice}");
        let edited = store.edit(&made.id, "one", "1", turn("2")).unwrap();
        assert_eq!(numbers(&edited), [1, 2]);
        assert_eq!(store.read(&made.id, None).unwrap().1, "1 two two");
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn a_list_keeps_to_its_scope() {
        let root = temp_dir("list");
        let store = Store::at(root.clone());
        let project = Scope::Project { path: "/p".into() };
        let space = Scope::Space { name: "work".into() };
        store.create(new("a", "a", project.clone()), Turn::untracked()).unwrap();
        store.create(new("b", "b", space.clone()), Turn::untracked()).unwrap();
        store.create(new("c", "c", Scope::Home), Turn::untracked()).unwrap();
        let titles = |scope: Option<&Scope>| {
            let mut t: Vec<String> = store.list(scope).into_iter().map(|m| m.title).collect();
            t.sort();
            t
        };
        assert_eq!(titles(Some(&project)), ["a"]);
        assert_eq!(titles(Some(&space)), ["b"]);
        assert_eq!(titles(Some(&Scope::Home)), ["c"]);
        assert_eq!(titles(None), ["a", "b", "c"]);
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn rename_and_delete_act_on_one_id_and_refuse_a_path() {
        let root = temp_dir("rename");
        let store = Store::at(root.clone());
        let made = store.create(new("t", "x", Scope::Home), Turn::untracked()).unwrap();
        assert_eq!(store.rename(&made.id, "New").unwrap().title, "New");
        assert!(store.read("../x", None).is_err());
        assert!(store.delete("..").is_err());
        store.delete(&made.id).unwrap();
        assert!(store.read(&made.id, None).is_err());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn deleting_one_chats_artifacts_leaves_a_sibling_chats_in_the_same_space() {
        let root = temp_dir("delete_from");
        let store = Store::at(root.clone());
        let space = Scope::Space { name: "work".into() };
        let from = |chat: &str| {
            let mut made = new(chat, "x", space.clone());
            made.source.chat = Some(chat.into());
            made
        };
        store.create(from("c1"), Turn::untracked()).unwrap();
        store.create(from("c1"), Turn::untracked()).unwrap();
        store.create(from("c2"), Turn::untracked()).unwrap();
        store.create(new("home", "x", Scope::Home), Turn::untracked()).unwrap();

        assert_eq!(store.delete_from(&Origin::Chat("c1".into())).unwrap(), 2);
        let mut left: Vec<String> = store.list(None).into_iter().map(|m| m.title).collect();
        left.sort();
        assert_eq!(left, ["c2", "home"]);

        assert_eq!(store.delete_from(&Origin::Space("work".into())).unwrap(), 1);
        assert_eq!(
            store.list(None).into_iter().map(|m| m.title).collect::<Vec<_>>(),
            ["home"]
        );
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn two_threads_updating_one_id_each_get_their_own_version() {
        let root = temp_dir("race");
        let store = Arc::new(Store::at(root.clone()));
        let made = store.create(new("t", "0", Scope::Home), Turn::untracked()).unwrap();
        let writers: Vec<_> = (0..2)
            .map(|w| {
                let (store, id) = (store.clone(), made.id.clone());
                std::thread::spawn(move || {
                    for i in 0..20 {
                        store.update(&id, &format!("{w}-{i}"), Turn::untracked()).unwrap();
                    }
                })
            })
            .collect();
        for w in writers {
            w.join().unwrap();
        }
        let meta = store.read(&made.id, None).unwrap().0;
        assert_eq!(numbers(&meta), (1..=41).collect::<Vec<_>>());
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn writes_in_one_turn_share_a_version_and_no_transcript_means_one_per_call() {
        let root = temp_dir("turns");
        let store = Store::at(root.clone());
        let made = store.create(new("t", "a", Scope::Home), turn("1")).unwrap();
        store.update(&made.id, "b", turn("1")).unwrap();
        let meta = store.update(&made.id, "c", turn("2")).unwrap();
        assert_eq!(numbers(&meta), [1, 2]);
        assert_eq!(store.read(&made.id, Some(1)).unwrap().1, "b");

        let bare = store.create(new("u", "a", Scope::Home), Turn::untracked()).unwrap();
        let meta = store.update(&bare.id, "b", Turn::untracked()).unwrap();
        assert_eq!(numbers(&meta), [1, 2]);
        std::fs::remove_dir_all(root).ok();
    }

    fn transcript(dir: &Path, prompts: &[&str]) -> String {
        let body = prompts
            .iter()
            .enumerate()
            .map(|(i, p)| {
                let user = json!({ "type": "user", "cwd": "/p", "timestamp": format!("2026-07-12T10:00:0{i}.000Z"), "message": { "content": p } });
                let call = json!({ "type": "assistant", "cwd": "/p", "timestamp": format!("2026-07-12T10:00:0{i}.300Z"), "message": { "content": [{ "type": "tool_use", "id": format!("t{i}"), "name": "Read", "input": {} }] } });
                let result = json!({ "type": "user", "cwd": "/p", "timestamp": format!("2026-07-12T10:00:0{i}.400Z"), "message": { "content": [{ "type": "tool_result", "tool_use_id": format!("t{i}"), "content": "x" }] } });
                let reply = json!({ "type": "assistant", "cwd": "/p", "timestamp": format!("2026-07-12T10:00:0{i}.500Z"), "message": { "content": [{ "type": "text", "text": "ok" }] } });
                format!("{user}\n{call}\n{result}\n{reply}")
            })
            .collect::<Vec<_>>()
            .join("\n");
        let path = dir.join("session.jsonl");
        std::fs::write(&path, body).unwrap();
        path.to_string_lossy().into_owned()
    }

    #[test]
    fn a_chat_callers_turn_and_provenance_come_from_its_transcript_and_folder() {
        let dir = temp_dir("chat");
        let chats = dir.join("chats");
        let folder = chats.join("work").join("c1");
        std::fs::create_dir_all(&folder).unwrap();
        let long = "x".repeat(500);
        let caller = Caller {
            cwd: Some(folder.to_string_lossy().into_owned()),
            session: Some("s1".into()),
            transcript: Some(transcript(&dir, &["first", &long])),
            agent: Some("claude".into()),
            model: Some("opus".into()),
        };
        let store = Store::at(dir.join("store"));
        let create = Op::Create {
            title: "Report".into(),
            kind: Kind::Markdown,
            content: "# hi".into(),
        };
        let made = call(&store, &caller, &chats, &[], create).unwrap();
        let id = made["id"].as_str().unwrap();
        assert!(dir.join("store").join(id).join("v1.md").is_file());
        let meta = store.read(id, None).unwrap().0;
        assert_eq!(meta.scope, Scope::Space { name: "work".into() });
        assert_eq!(meta.source.chat.as_deref(), Some("c1"));
        assert_eq!(meta.source.session.as_deref(), Some("s1"));
        assert_eq!(meta.source.model.as_deref(), Some("opus"));
        assert_eq!(meta.source.transcript, caller.transcript);
        assert_eq!(meta.versions[0].prompt.as_deref(), Some("x".repeat(400).as_str()));

        let again = call(
            &store,
            &caller,
            &chats,
            &[],
            Op::Update {
                id: id.into(),
                content: "# again".into(),
            },
        )
        .unwrap();
        assert_eq!(again["version"], json!(1));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn a_terminal_caller_with_no_session_in_a_worktree_is_scoped_to_its_project() {
        let dir = temp_dir("terminal");
        let project = dir.join("proj");
        let worktree = project.join("feature");
        std::fs::create_dir_all(&worktree).unwrap();
        let caller = Caller {
            cwd: Some(worktree.to_string_lossy().into_owned()),
            agent: Some("claude".into()),
            ..Caller::default()
        };
        let store = Store::at(dir.join("store"));
        let create = Op::Create {
            title: "t".into(),
            kind: Kind::Html,
            content: "a".into(),
        };
        let made = call(
            &store,
            &caller,
            &dir.join("chats"),
            std::slice::from_ref(&project),
            create,
        )
        .unwrap();
        let id = made["id"].as_str().unwrap().to_string();
        let meta = store.read(&id, None).unwrap().0;
        assert_eq!(
            meta.scope,
            Scope::Project {
                path: project.to_string_lossy().into_owned()
            }
        );
        assert_eq!(meta.source.chat, None);
        assert_eq!(meta.source.session, None);
        assert_eq!(meta.versions[0].turn, None);
        let again = call(
            &store,
            &caller,
            &dir.join("chats"),
            &[],
            Op::Update {
                id: id.clone(),
                content: "b".into(),
            },
        )
        .unwrap();
        assert_eq!(again["version"], json!(2));
        std::fs::remove_dir_all(dir).ok();
    }

    #[test]
    fn the_scheme_serves_one_stored_version_with_its_policy_and_refuses_the_rest() {
        let root = temp_dir("scheme");
        let store = Store::at(root.clone());
        let made = store
            .create(
                new(
                    "t",
                    "<!doctype html><html><head><title>x</title></head><body>hi</body></html>",
                    Scope::Home,
                ),
                Turn::untracked(),
            )
            .unwrap();
        let ok = respond(&store, &format!("/{}/1", made.id));
        assert_eq!(ok.status(), 200);
        assert_eq!(ok.headers()["Content-Security-Policy"], CSP);
        let body = String::from_utf8(ok.body().clone()).unwrap();
        assert!(
            body.starts_with("<!doctype html><html><head><base target=\"_blank\"><title>"),
            "{body}"
        );

        let outside = root.parent().unwrap().join("outside.html");
        std::fs::write(&outside, "secret").unwrap();
        for path in [
            format!("/{}/2", made.id),
            "/../outside.html".to_string(),
            format!("/{}/../../outside.html", made.id),
            "/not-an-id/1".to_string(),
            format!("/{}", outside.display()),
            format!("//{}/1", made.id),
        ] {
            let refused = respond(&store, &path);
            assert_eq!(refused.status(), 404, "{path}");
            assert_eq!(refused.headers()["Content-Security-Policy"], CSP, "{path}");
            assert!(!String::from_utf8_lossy(refused.body()).contains("secret"), "{path}");
        }
        std::fs::remove_file(outside).ok();
        std::fs::remove_dir_all(root).ok();
    }

    #[test]
    fn the_base_tag_goes_in_the_head_or_after_the_doctype() {
        assert_eq!(
            with_base("<HTML><HEAD></HEAD></HTML>"),
            "<HTML><HEAD><base target=\"_blank\"></HEAD></HTML>"
        );
        assert_eq!(
            with_base("<!DOCTYPE html><p>x"),
            "<!DOCTYPE html><base target=\"_blank\"><p>x"
        );
        assert_eq!(with_base("<p>x"), "<base target=\"_blank\"><p>x");
        assert_eq!(
            with_base("<header>h</header>"),
            "<base target=\"_blank\"><header>h</header>"
        );
    }
}
