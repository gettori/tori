use std::collections::HashMap;
use std::path::{Path, PathBuf};

use crate::accounts::DEFAULT_PROFILE_ID;
use crate::agents::{AgentAdapter, ChatTransport};
use crate::auth::SignIn;
use crate::chat::model::ContentBlock;
use crate::health::{AgentHealth, BinaryStatus};
use crate::settings::{AgentRow, Settings};
use crate::topics::{member_root, Topic};

const MAX_ATTACHMENTS: usize = 10;

#[derive(Debug, Clone, PartialEq)]
pub struct Picked {
    pub agent: String,
    pub profile: String,
}

// The one crossing into the tab's spelling, where the default account is
// unset rather than named.
pub fn tab_profile(profile: &str) -> Option<String> {
    (profile != DEFAULT_PROFILE_ID).then(|| profile.to_string())
}

fn health_of<'a>(health: &'a [AgentHealth], id: &str) -> Option<&'a AgentHealth> {
    health.iter().find(|h| h.id == id)
}

fn no_accounts(health: &[AgentHealth], adapter: &AgentAdapter) -> bool {
    health_of(health, &adapter.id).is_some_and(|h| h.profiles.is_empty()) && adapter.accounts.is_some()
}

fn signed_out_everywhere(row: &AgentHealth) -> bool {
    match row.profiles.is_empty() {
        true => row.sign_in == SignIn::SignedOut,
        false => row.profiles.iter().all(|p| p.sign_in == SignIn::SignedOut),
    }
}

fn profile_signed_out(health: &[AgentHealth], id: &str, profile: &str) -> bool {
    let Some(row) = health_of(health, id) else { return false };
    let per = row
        .profiles
        .iter()
        .find(|p| p.id == profile && profile != DEFAULT_PROFILE_ID);
    per.map_or(&row.sign_in, |p| &p.sign_in) == &SignIn::SignedOut
}

fn enabled(settings: &Settings, health: &[AgentHealth], adapter: &AgentAdapter) -> bool {
    let chosen = settings.agent.enabled.get(&adapter.id).copied().unwrap_or(false);
    let ready = match health_of(health, &adapter.id) {
        None => true,
        Some(row) => {
            row.status != BinaryStatus::NotFound && !no_accounts(health, adapter) && !signed_out_everywhere(row)
        }
    };
    chosen && ready
}

fn is_under(folder: &str, path: &str) -> bool {
    let path = path.trim_end_matches('/');
    folder == path || folder.starts_with(&format!("{path}/"))
}

pub struct Places {
    pub chats: PathBuf,
    pub base: Option<PathBuf>,
    pub topics: Vec<Topic>,
}

impl Places {
    pub fn now() -> Self {
        Self {
            chats: crate::chats::root(),
            base: crate::config::discovery_root(),
            topics: crate::topics::recorded(&crate::topics::Store::default_location()),
        }
    }

    fn topic_at(&self, folder: &str) -> Option<&Topic> {
        self.topics.iter().find(|t| t.home.as_deref() == Some(folder))
    }

    // A chat, or a Topic with no member, lives under Tori's own dir, out of
    // every prefix, so it answers to its space's folder.
    fn rule_folder(&self, folder: &str) -> Option<String> {
        let space = |name: &str| self.base.as_ref().map(|b| b.join(name).to_string_lossy().into_owned());
        if let Some((chat_space, _)) = crate::chats::chat_at(&self.chats, folder) {
            return chat_space.as_deref().and_then(space);
        }
        match self.topic_at(folder) {
            Some(topic) if !topic.members.iter().any(|m| member_root(m).is_some()) => {
                topic.space.as_deref().and_then(space)
            }
            Some(_) => None,
            None => Some(folder.to_string()),
        }
    }

    fn space_named(&self, key: &str) -> Option<String> {
        let key = Path::new(key);
        (key.parent() == self.base.as_deref()).then(|| key.file_name()?.to_str().map(str::to_string))?
    }
}

#[derive(Clone, Copy, Default)]
pub struct Firm {
    pub agent: bool,
    pub account: bool,
}

fn allowed_rows<'a>(
    project_agents: &'a HashMap<String, Vec<AgentRow>>,
    folder: &str,
) -> Option<(&'a str, &'a [AgentRow])> {
    project_agents
        .iter()
        .filter(|(path, rows)| !rows.is_empty() && is_under(folder, path))
        .max_by_key(|(path, _)| path.len())
        .map(|(path, rows)| (path.as_str(), rows.as_slice()))
}

// A palette pick on a one-account install carries the default whichever
// account that is, so it is read as the account it would actually run on.
fn row_profile(health: &[AgentHealth], agent: &str, profile: &str) -> String {
    let named = health_of(health, agent).is_some_and(|h| h.profiles.len() > 1);
    match profile == DEFAULT_PROFILE_ID && !named {
        true => sole_profile(health, agent),
        false => profile.to_string(),
    }
}

fn row_label(health: &[AgentHealth], agent: &str, profile: &str) -> String {
    let label = crate::agents::find(agent).map_or_else(|| agent.to_string(), |a| a.label.to_string());
    let account = health_of(health, agent)
        .filter(|h| h.profiles.len() > 1)
        .and_then(|h| h.profiles.iter().find(|p| p.id == profile))
        .map(|p| p.label.as_str())
        .filter(|l| !l.is_empty());
    account.map_or(label.clone(), |account| format!("{label} / {account}"))
}

fn refused_at(
    settings: &Settings,
    health: &[AgentHealth],
    places: &Places,
    folder: &str,
    agent: &str,
    profile: &str,
) -> Option<(String, Option<String>)> {
    let (key, rows) = allowed_rows(&settings.project_agents, &places.rule_folder(folder)?)?;
    let id = row_profile(health, agent, profile);
    if rows.iter().any(|r| r.agent == agent && r.profile == id) {
        return None;
    }
    Some((row_label(health, agent, &id), places.space_named(key)))
}

// The same sentences the webview's `agentRefusal` says, so a refusal reads
// alike whichever side caught it. `profile` is in the stored spelling.
pub fn refusal(
    settings: &Settings,
    health: &[AgentHealth],
    places: &Places,
    folder: &str,
    agent: &str,
    profile: &str,
) -> Option<String> {
    let members: Vec<(&str, bool)> = places
        .topic_at(folder)
        .map(|t| t.members.iter())
        .into_iter()
        .flatten()
        .filter_map(|m| {
            let root = member_root(m)?;
            Some((
                m.display_name.as_str(),
                refused_at(settings, health, places, root, agent, profile).is_some(),
            ))
        })
        .collect();
    if !members.is_empty() {
        let names = |refused: bool| {
            members
                .iter()
                .filter(|m| m.1 == refused)
                .map(|m| m.0)
                .collect::<Vec<_>>()
                .join(", ")
        };
        let (refused, allowed) = (names(true), names(false));
        if refused.is_empty() {
            return None;
        }
        let label = row_label(health, agent, &row_profile(health, agent, profile));
        let at = format!("{label} is not allowed in {refused}");
        return Some(if allowed.is_empty() {
            at
        } else {
            format!("{at}, only in {allowed}")
        });
    }
    let (label, space) = refused_at(settings, health, places, folder, agent, profile)?;
    let place = space.map_or_else(|| "this project".to_string(), |name| format!("the {name} space"));
    Some(format!("{label} is not allowed in {place}"))
}

// An account a setting names, while it still exists.
fn known_profile(health: &[AgentHealth], id: &str, profile: Option<&str>) -> Option<String> {
    let profile = profile.filter(|p| !p.is_empty())?;
    match health_of(health, id) {
        Some(row) if !row.profiles.iter().any(|p| p.id == profile) => None,
        _ => Some(profile.to_string()),
    }
}

fn sole_profile(health: &[AgentHealth], id: &str) -> String {
    let listed = health_of(health, id).map(|h| h.profiles.as_slice()).unwrap_or_default();
    match listed.is_empty() || listed.iter().any(|p| p.id == DEFAULT_PROFILE_ID) {
        true => DEFAULT_PROFILE_ID.to_string(),
        false => listed[0].id.clone(),
    }
}

fn layered_profile(settings: &Settings, health: &[AgentHealth], id: &str, remembered: Option<&str>) -> String {
    let chosen = settings.agent.default_profiles.get(id).map(String::as_str);
    if let Some(known) = known_profile(health, id, remembered).or_else(|| known_profile(health, id, chosen)) {
        return known;
    }
    let sole = sole_profile(health, id);
    if !profile_signed_out(health, id, &sole) {
        return sole;
    }
    // Nobody chose this account, so moving off a signed-out one overrides nothing.
    let signed_in = health_of(health, id).and_then(|h| h.profiles.iter().find(|p| p.sign_in == SignIn::SignedIn));
    signed_in.map_or(sole, |p| p.id.clone())
}

fn draft_profile(
    settings: &Settings,
    health: &[AgentHealth],
    id: &str,
    remembered: Option<&str>,
    rows: Option<&[AgentRow]>,
) -> String {
    let picked = layered_profile(settings, health, id, remembered);
    let allowed: Vec<&AgentRow> = rows.into_iter().flatten().filter(|r| r.agent == id).collect();
    if allowed.is_empty() || allowed.iter().any(|r| r.profile == picked) {
        return picked;
    }
    // Rows whose accounts are all gone still name one, so the spawn refuses
    // with the project's reason instead of starting on a login it does not allow.
    let kept = allowed.iter().find_map(|r| known_profile(health, id, Some(&r.profile)));
    kept.unwrap_or_else(|| allowed[0].profile.clone())
}

// A resume is one the rule let in when it started, and refusing it would
// strand its history, so it skips the check and the reads it needs.
pub fn gate(
    resume: bool,
    cwd: &str,
    agent: &str,
    profile: Option<&str>,
    load: impl FnOnce() -> (Settings, Vec<AgentHealth>, Places),
) -> Result<(), String> {
    if resume {
        return Ok(());
    }
    let (settings, health, places) = load();
    let profile = profile.unwrap_or(DEFAULT_PROFILE_ID);
    refusal(&settings, &health, &places, cwd, agent, profile).map_or(Ok(()), Err)
}

pub fn pick(folder: &str, agent: Option<&str>, account: Option<&str>, firm: Firm) -> Result<Picked, String> {
    let settings = crate::settings::get_settings();
    let health = crate::health::now();
    let places = Places::now();
    pick_from(
        &settings,
        &health,
        &crate::agents::registry(),
        &places,
        folder,
        (agent, account),
        firm,
    )
}

fn pick_from(
    settings: &Settings,
    health: &[AgentHealth],
    registry: &[AgentAdapter],
    places: &Places,
    folder: &str,
    (agent, account): (Option<&str>, Option<&str>),
    firm: Firm,
) -> Result<Picked, String> {
    let prefs = settings.chat.get(folder).cloned().unwrap_or_default();
    let rows = places
        .rule_folder(folder)
        .and_then(|rule| allowed_rows(&settings.project_agents, &rule))
        .map(|(_, rows)| rows);
    // An inherited pick is a preference: one the rule leaves out gives way to
    // the rule's default instead of refusing a spawn nobody asked that of.
    let fits = |agent: &str, account: Option<&str>| {
        rows.is_none_or(|rows| {
            rows.iter()
                .any(|r| r.agent == agent && account.is_none_or(|a| r.profile == row_profile(health, agent, a)))
        })
    };
    let agent = agent.filter(|a| firm.agent || fits(a, None));
    let account = account.filter(|a| firm.account || agent.is_some_and(|agent| fits(agent, Some(a))));
    let agent = match agent {
        Some(agent) => agent.to_string(),
        None => {
            let offered: Vec<&AgentAdapter> = registry
                .iter()
                .filter(|a| a.chat.is_some() && enabled(settings, health, a))
                .collect();
            let fits = |id: &str| {
                offered.iter().any(|a| a.id == id) && rows.is_none_or(|rows| rows.iter().any(|r| r.agent == id))
            };
            let remembered = prefs.agent.as_deref().filter(|id| fits(id));
            remembered
                .map(str::to_string)
                .or_else(|| offered.iter().find(|a| fits(&a.id)).map(|a| a.id.clone()))
                .or_else(|| offered.first().map(|a| a.id.clone()))
                .ok_or("no agent enabled: turn one on in Settings")?
        }
    };
    if !registry.iter().any(|a| a.id == agent && a.chat.is_some()) {
        return Err(format!("{agent} has no chat surface"));
    }
    let profile = match account {
        Some(account) => account.to_string(),
        None => draft_profile(settings, health, &agent, prefs.profile.as_deref(), rows),
    };
    Ok(Picked { agent, profile })
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Image,
    Pdf,
    File,
}

const IMAGE: [&str; 5] = ["png", "jpg", "jpeg", "gif", "webp"];
const OPAQUE: [&str; 23] = [
    "mp4", "mov", "webm", "mkv", "avi", "m4v", "mp3", "wav", "m4a", "ogg", "flac", "aac", "zip", "gz", "tgz", "tar",
    "bz2", "xz", "7z", "rar", "dmg", "iso", "exe",
];

fn kind_of(path: &str) -> Option<Kind> {
    let base = path.rsplit('/').next().unwrap_or(path);
    let ext = match base.rfind('.') {
        Some(dot) if dot > 0 => base[dot + 1..].to_lowercase(),
        _ => String::new(),
    };
    if IMAGE.contains(&ext.as_str()) {
        Some(Kind::Image)
    } else if ext == "pdf" {
        Some(Kind::Pdf)
    } else if OPAQUE.contains(&ext.as_str()) {
        None
    } else {
        Some(Kind::File)
    }
}

pub fn first_message(agent: &str, prompt: Option<&str>, attach: &[String]) -> Result<Vec<ContentBlock>, String> {
    if attach.len() > MAX_ATTACHMENTS {
        return Err(format!(
            "That is more than {MAX_ATTACHMENTS} attachments. Send some first."
        ));
    }
    let transport = crate::agents::find(agent).and_then(|a| a.chat).map(|c| c.transport);
    let opens: &[Kind] = match transport {
        Some(ChatTransport::ClaudeStreamJson) => &[Kind::Image, Kind::Pdf, Kind::File],
        _ => &[Kind::File],
    };
    let mut counts = [0u32; 3];
    let mut labels = Vec::new();
    let mut refs = Vec::new();
    for path in attach {
        let name = path.rsplit('/').next().unwrap_or(path);
        let kind = kind_of(path)
            .filter(|k| opens.contains(k))
            .ok_or_else(|| format!("{name} is a kind of file {agent} cannot open"))?;
        let (slot, word) = match kind {
            Kind::Image => (0, "Image"),
            Kind::Pdf => (1, "PDF"),
            Kind::File => (2, "File"),
        };
        counts[slot] += 1;
        let label = format!("[{word} {}]", counts[slot]);
        labels.push(label.clone());
        refs.push(ContentBlock::FileRef {
            path: path.clone(),
            start_line: None,
            end_line: None,
            text: None,
            label: Some(label),
        });
    }
    let text: Vec<&str> = prompt
        .into_iter()
        .filter(|p| !p.is_empty())
        .chain(labels.iter().map(String::as_str))
        .collect();
    let mut blocks = Vec::new();
    if !text.is_empty() {
        blocks.push(ContentBlock::Text { text: text.join(" ") });
    }
    blocks.extend(refs);
    Ok(blocks)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::auth::SignIn;
    use crate::health::ProfileHealth;
    use crate::topics::{Member, MemberState};

    fn row(agent: &str, profile: &str) -> AgentRow {
        AgentRow {
            agent: agent.into(),
            profile: profile.into(),
        }
    }

    fn places(topics: Vec<Topic>) -> Places {
        Places {
            chats: "/cfg/chats".into(),
            base: Some("/base".into()),
            topics,
        }
    }

    fn rules(pairs: &[(&str, &[(&str, &str)])]) -> Settings {
        let mut settings = Settings::default();
        for (path, rows) in pairs {
            let rows = rows.iter().map(|(a, p)| row(a, p)).collect();
            settings.project_agents.insert((*path).to_string(), rows);
        }
        settings
    }

    fn health(agent: &str, profiles: &[&str]) -> AgentHealth {
        AgentHealth {
            id: agent.into(),
            label: agent.into(),
            program: agent.into(),
            status: BinaryStatus::VersionMatch,
            sign_in: SignIn::default(),
            account: None,
            api_key_source: None,
            chat_program_missing: None,
            path: None,
            path_probe_failure: None,
            version: None,
            verified_against: None,
            sessions_dir: None,
            sessions_dir_exists: false,
            hooks: false,
            needs_you: false,
            override_path: None,
            profiles: profiles
                .iter()
                .map(|p| ProfileHealth {
                    id: (*p).into(),
                    label: String::new(),
                    sign_in: SignIn::SignedIn,
                    account: None,
                    api_key_source: None,
                })
                .collect(),
        }
    }

    fn topic(id: &str, space: &str, members: &[&str]) -> Topic {
        Topic {
            id: id.into(),
            name: id.into(),
            branch: id.into(),
            members: members
                .iter()
                .map(|repo| Member {
                    repo_path: (*repo).into(),
                    display_name: repo.rsplit('/').next().unwrap().into(),
                    worktree_path: Some(format!("{repo}/wt")),
                    state: MemberState::Present,
                    ..serde_json::from_str(r#"{"repoPath":""}"#).unwrap()
                })
                .collect(),
            created_at: 1,
            space: Some(space.into()),
            home: Some(format!("/cfg/topics/{id}")),
            issue: None,
        }
    }

    const DESIGN: &[(&str, &[(&str, &str)])] = &[
        ("/base/design", &[("claude", "default")]),
        ("/base/design/web", &[("codex", "default")]),
    ];

    fn refused(settings: &Settings, places: &Places, folder: &str, agent: &str) -> Option<String> {
        refusal(settings, &[], places, folder, agent, DEFAULT_PROFILE_ID)
    }

    #[test]
    fn a_project_inherits_its_space_until_it_has_its_own_rule() {
        let (settings, places) = (rules(DESIGN), places(vec![]));
        assert_eq!(refused(&settings, &places, "/base/design/app/src", "claude"), None);
        assert!(refused(&settings, &places, "/base/design/app/src", "codex")
            .unwrap()
            .ends_with("not allowed in the design space"));
        assert!(refused(&settings, &places, "/base/design/web", "claude")
            .unwrap()
            .ends_with("not allowed in this project"));
        assert_eq!(refused(&settings, &places, "/base/other/app", "codex"), None);
    }

    #[test]
    fn a_space_chat_answers_to_its_space_and_a_home_chat_to_none() {
        let (settings, places) = (rules(DESIGN), places(vec![]));
        assert!(refused(&settings, &places, "/cfg/chats/design/abc-1", "codex")
            .unwrap()
            .ends_with("the design space"));
        assert_eq!(refused(&settings, &places, "/cfg/chats/design/abc-1", "claude"), None);
        assert_eq!(refused(&settings, &places, "/cfg/chats/.home/abc-1", "codex"), None);
        let no_base = Places { base: None, ..places };
        assert_eq!(refused(&settings, &no_base, "/cfg/chats/design/abc-1", "codex"), None);
    }

    #[test]
    fn a_topic_checks_every_member_and_a_memberless_one_its_space() {
        let settings = rules(DESIGN);
        let places = places(vec![
            topic("y", "design", &["/base/design/app", "/base/design/web"]),
            topic("z", "design", &[]),
        ]);
        assert!(refused(&settings, &places, "/cfg/topics/y", "codex")
            .unwrap()
            .ends_with("not allowed in app, only in web"));
        assert!(refused(&settings, &places, "/cfg/topics/z", "codex")
            .unwrap()
            .ends_with("the design space"));
    }

    #[test]
    fn a_default_pick_on_a_one_account_install_is_that_account() {
        let settings = rules(&[("/base/design", &[("claude", "work")])]);
        let one = [health("claude", &["work"])];
        assert_eq!(
            refusal(
                &settings,
                &one,
                &places(vec![]),
                "/base/design/app",
                "claude",
                DEFAULT_PROFILE_ID
            ),
            None
        );
        assert!(refusal(
            &settings,
            &[health("claude", &["default", "work"])],
            &places(vec![]),
            "/base/design/app",
            "claude",
            DEFAULT_PROFILE_ID
        )
        .is_some());
    }

    #[test]
    fn the_gate_refuses_a_new_session_and_lets_a_resume_through() {
        let at = "/base/design/app/.tori/worktrees/x";
        let load = || {
            (
                rules(DESIGN),
                vec![health("claude", &["default", "work"])],
                places(vec![]),
            )
        };
        assert!(gate(false, at, "codex", None, load)
            .unwrap_err()
            .ends_with("not allowed in the design space"));
        assert!(
            gate(false, at, "claude", Some("work"), load).is_err(),
            "a given account the rule leaves out"
        );
        assert_eq!(gate(false, at, "claude", None, load), Ok(()));
        assert_eq!(
            gate(true, at, "codex", None, || unreachable!("a resume reads nothing")),
            Ok(())
        );
    }

    fn picked(settings: &Settings, agent: Option<&str>, account: Option<&str>, firm: Firm) -> Result<Picked, String> {
        let rows = [health("claude", &["default"]), health("codex", &["default"])];
        let mut settings = settings.clone();
        settings.agent.enabled.insert("claude".into(), true);
        settings.agent.enabled.insert("codex".into(), true);
        pick_from(
            &settings,
            &rows,
            &crate::agents::registry(),
            &places(vec![]),
            "/base/design/app",
            (agent, account),
            firm,
        )
    }

    #[test]
    fn an_inherited_pick_gives_way_and_a_given_one_stands_for_the_gate() {
        let settings = rules(DESIGN);
        let inherited = picked(&settings, Some("codex"), Some("default"), Firm::default()).unwrap();
        assert_eq!(inherited.agent, "claude");
        let given = Firm {
            agent: true,
            account: true,
        };
        assert_eq!(picked(&settings, Some("codex"), None, given).unwrap().agent, "codex");
        assert_eq!(
            picked(&settings, Some("claude"), None, Firm::default()).unwrap().agent,
            "claude"
        );
        assert_eq!(
            picked(&Settings::default(), Some("codex"), None, Firm::default())
                .unwrap()
                .agent,
            "codex"
        );
    }
}
