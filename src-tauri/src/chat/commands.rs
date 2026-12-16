//! The Tauri surface of the chat host.
//!
//! Thin by design: every command resolves an adapter, checks ownership, and
//! hands off. The rules all live in `ownership.rs` and `host.rs` where they are
//! testable without a Tauri app, following the same split
//! [[lesson_pure_core_for_global_stores]] describes.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tauri::ipc::Channel;
use tauri::State;

use crate::agents::{self, ChatConfig, ChatEffortExtra, ChatTransport};

use super::acp::AcpOverrides;
use super::acp_sessions;
use super::acp_transport::{AcpTransport, ModePin};
use super::approval;
use super::claude_transport::ClaudeTransport;
use super::host::{ChatHost, ChatState, SessionBridge, Spawned};
use super::mirror::Mirror;
use super::model::{
    ChatConfigValue, ChatEvent, ContentBlock, PermissionDecision, PermissionMode, PermissionScope, QuestionAnswer,
};
use super::ownership::{Claim, ClaimOutcome, Reaped, Surface};
use super::side::ReadOnly;
use super::snapshot::{self, SnapshotCache, CACHE_CAP};
use super::tail::{page_before, HistoryCursor, HistoryPage, HistoryTail, PageCache, Parsed};
use super::transport::{AgentTransport, Emit, StartSpec};
use super::usage;

/// Build a transport for a declared wire protocol.
///
/// **This is the extension point for a second agent.** The `match` is
/// exhaustive over [`ChatTransport`], so adding a variant fails to compile here
/// until a transport exists for it - which is the point: a TOML able to name a
/// transport with no implementation would be a runtime error instead of a build
/// one. `ChatTransport::as_str` is exhaustive for the same reason on the
/// serialization side; between them a new agent has exactly two compiler-named
/// obligations and no silent ones.
#[allow(clippy::too_many_arguments)]
fn make_transport(
    transport: ChatTransport,
    session_id: &str,
    agent_id: &str,
    acp: AcpOverrides,
    effort_extras: Vec<ChatEffortExtra>,
    questions_as_permissions: bool,
    fork_from: Option<String>,
    mode_pin: ModePin,
) -> Box<dyn AgentTransport> {
    match transport {
        // The extras ride along because claude advertises fewer effort levels
        // than it accepts, so the extra levels are assembled from this table and
        // the model the session reports. An ACP agent publishes its own and
        // takes none. Claude's *levers* need no table any more: the handshake
        // publishes `supportsFastMode` per model.
        ChatTransport::ClaudeStreamJson => Box::new(
            ClaudeTransport::new(session_id)
                .with_effort_extras(effort_extras)
                .with_questions_as_permissions(questions_as_permissions),
        ),
        // Every ACP agent reaches Tori through this one arm. Which agent it is
        // comes from the adapter's `[chat]` table, not from here, which is what
        // makes a new ACP agent a TOML file rather than a Rust change. The
        // adapter id travels with it only so the session locators this transport
        // writes can name the agent they came from, and `acp` is that table's
        // `[chat.acp]` quirks rather than this build's defaults.
        ChatTransport::Acp => Box::new(
            AcpTransport::new(session_id, agent_id, acp)
                .with_fork_from(fork_from)
                .with_mode_pin(mode_pin),
        ),
    }
}

/// The argument vector for one chat session.
///
/// Pure, so the composition order is assertable without spawning anything.
/// Order is load-bearing: the base args carry the stream-json protocol flags and
/// everything after them selects behaviour, so a later `--model` cannot be
/// swallowed by a flag that takes a value.
#[allow(clippy::too_many_arguments)]
pub fn build_args(
    chat: &ChatConfig,
    session_id: &str,
    resume: bool,
    fork_from: Option<&str>,
    model: Option<&str>,
    mode: Option<&str>,
    effort: Option<&str>,
    extra_dirs: &[String],
) -> Vec<String> {
    let mut args = chat.base_args.clone();
    // Three ways to name the session, and exactly one applies: `--session-id`
    // creates the id, `--resume` attaches to an existing one, and a fork reads
    // one id while writing another. Passing more than one would be
    // contradictory, so `fork_from` wins outright rather than layering.
    if let Some(from) = fork_from {
        args.extend(agents::apply_chat_template(
            &chat.fork_args,
            &[("from", from), ("id", session_id)],
        ));
    } else {
        let id_template = if resume {
            &chat.resume_args
        } else {
            &chat.session_id_args
        };
        args.extend(agents::apply_chat_template(id_template, &[("id", session_id)]));
    }
    if let Some(model) = model {
        args.extend(chat.model_args_for(model).unwrap_or_default());
    }
    // Resolved rather than looked up, so a mode the adapter no longer declares
    // starts the session on the adapter's default instead of contributing no
    // args at all. The bare `unwrap_or_default()` this replaced meant a stale
    // stored mode silently produced a session running something else, with the
    // picker still showing the mode that had been dropped.
    // Only when a mode was actually asked for: no pick stays no flag, leaving
    // the CLI on its own default rather than Tori asserting one.
    if let Some(resolved) = mode.and_then(|m| chat.resolve_mode(Some(m))) {
        args.extend(chat.mode_args_for(&resolved.id).unwrap_or_default());
    }
    if let Some(effort) = effort {
        args.extend(chat.effort_args_for(effort).unwrap_or_default());
    }
    for dir in extra_dirs {
        args.extend(agents::apply_chat_template(&chat.add_dir_args, &[("dir", dir)]));
    }
    args
}

/// A chat started in a Topic's home folder reaches every member root without
/// a prompt.
fn with_member_roots(mut dirs: Vec<String>, home: Option<&crate::topic_home::HomeLaunch>) -> Vec<String> {
    for root in home.map(|h| h.roots.as_slice()).unwrap_or_default() {
        if !dirs.contains(root) {
            dirs.push(root.clone());
        }
    }
    dirs
}

/// Which account a chat session runs as.
///
/// `asked` is what the caller passed (`None` for "I did not say"), `found` is
/// the profile of the root that actually holds the transcript, which is `None`
/// for a fresh session and for a resume of one killed before its first turn
/// wrote a file.
///
/// **The disk wins.** A transcript lives in exactly one profile home, so that
/// home *is* the account: a caller that forgets to pass the profile still
/// resumes correctly, and one that names a different account is refused rather
/// than pointed at a home its session is not in. Trusting the caller instead
/// turns a single missed hop into a session silently running as somebody else.
///
/// A session with no transcript yet keeps the caller's value, because there is
/// nothing on disk to be authoritative and the tab is the only thing that knows.
pub(crate) fn resolve_profile(asked: Option<&str>, found: Option<&str>) -> Result<String, String> {
    match (asked, found) {
        (_, None) => Ok(asked.unwrap_or(crate::accounts::DEFAULT_PROFILE_ID).to_string()),
        (None, Some(found)) => Ok(found.to_string()),
        (Some(asked), Some(found)) if asked == found => Ok(found.to_string()),
        (Some(asked), Some(found)) => Err(format!(
            "this session's transcript is in the `{found}` account, not `{asked}`; \
             a session cannot be resumed under a different account"
        )),
    }
}

/// The result of asking to open a chat session.
#[derive(serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SpawnResult {
    /// How the claim resolved. A refusal is a normal answer here, not an error:
    /// the frontend focuses the holding tab or offers the fork/read-only path,
    /// which it cannot do from an error string.
    pub ownership: ClaimOutcome,
    /// `None` when ownership was refused, so nothing was started.
    pub spawned: Option<Spawned>,
    /// The account the session is actually running as, which is not always the
    /// one the caller asked for: a resume takes the profile off the transcript
    /// (see [`resolve_profile`]), so a tab that spawned with `profile: null`
    /// would otherwise keep believing it had no account. `None` only when
    /// ownership was refused.
    pub profile_id: Option<String>,
    /// The folder is not a trusted project, so the agent started without the
    /// settings the folder ships.
    pub untrusted: bool,
}

/// Open a chat session: create it, resume it, or fork it.
///
/// `fork_from` is the session being forked *from*, when this is a fork. It is a
/// separate parameter from `session_id` because a fork is the one case where
/// the id being read and the id being claimed differ: `session_id` is the new
/// one, which Tori chooses and claims **before** starting the child. Measured
/// against claude 2.1.220: `--resume <old> --fork-session --session-id <new>`
/// honours the passed id and reports it back, so the claim can precede the
/// process rather than chase it.
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn chat_spawn(
    state: State<'_, ChatState>,
    session_id: String,
    tab_id: String,
    agent_id: String,
    cwd: String,
    resume: bool,
    fork_from: Option<String>,
    // Which account to run as. `None` means the caller did not say, which on a
    // resume or a fork is answered from the transcript and on a fresh session
    // is the default profile.
    profile: Option<String>,
    model: Option<String>,
    mode: Option<String>,
    effort: Option<String>,
    extra_dirs: Vec<String>,
    // Is this tab the one on screen? Carried at spawn rather than left to the
    // panel's own visibility effect, because a session restored into a
    // background tab would otherwise stream at full price until the first time
    // somebody looked at it and then looked away.
    visible: bool,
    // Spawned unattended: marked before the child starts, so its first outward
    // call already meets the approval gate, and its settings pre-allow the
    // outward tools that gate decides.
    background: Option<bool>,
    // The session that spawned this worker, carried by the tab so a resume
    // after a relaunch can link it back.
    spawner: Option<String>,
    // The chat this side chat forked from, carried on every spawn and resume so
    // the read-only lock is back before the child starts.
    side_of: Option<String>,
    restart: Option<bool>,
    on_event: Channel<serde_json::Value>,
) -> Result<SpawnResult, String> {
    let chats = state.inner().0.clone();
    let req = SpawnRequest {
        session_id,
        tab_id,
        agent_id,
        cwd,
        resume,
        fork_from,
        profile,
        model,
        mode,
        effort,
        extra_dirs,
        visible,
        background: background.unwrap_or(false),
        spawner,
        side_of,
        restart: restart.unwrap_or(false),
    };
    crate::exec::blocking("chat_spawn", move || chats.spawn_webview(req, on_event)).await
}

/// What `chat_spawn` takes, for a caller that has no webview to hand a
/// `Channel` from.
#[derive(serde::Serialize, serde::Deserialize)]
pub struct SpawnRequest {
    pub session_id: String,
    pub tab_id: String,
    pub agent_id: String,
    pub cwd: String,
    pub resume: bool,
    pub fork_from: Option<String>,
    pub profile: Option<String>,
    pub model: Option<String>,
    pub mode: Option<String>,
    pub effort: Option<String>,
    pub extra_dirs: Vec<String>,
    pub visible: bool,
    pub background: bool,
    pub spawner: Option<String>,
    #[serde(default)]
    pub side_of: Option<String>,
    #[serde(default)]
    pub restart: bool,
}

// A side chat is a person's question, never an unattended worker.
fn side_mode(agent_id: &str, background: bool) -> Result<ReadOnly, String> {
    if background {
        return Err("a side chat runs in the foreground".into());
    }
    super::side::read_only(agent_id).ok_or_else(|| format!("{agent_id} has no read-only mode for a side chat"))
}

/// `chat_spawn` with the sink passed in, so Rust can start a session too.
pub fn spawn_session(host: &ChatHost, req: SpawnRequest, emit: Emit) -> Result<SpawnResult, String> {
    let SpawnRequest {
        session_id,
        tab_id,
        agent_id,
        cwd,
        resume,
        fork_from,
        profile,
        model,
        mode,
        effort,
        extra_dirs,
        visible,
        background,
        spawner,
        side_of,
        restart,
    } = req;
    let adapter = agents::find(&agent_id).ok_or_else(|| format!("unknown agent {agent_id}"))?;
    super::pick::gate(resume, &cwd, &agent_id, profile.as_deref(), || {
        (
            crate::settings::get_settings(),
            crate::health::now(),
            super::pick::Places::now(),
        )
    })?;
    let side_of = match side_of {
        Some(parent) => Some(parent),
        None if resume => crate::side_chats::parent(&session_id)?,
        None => None,
    };
    let side = match &side_of {
        Some(parent) => {
            let how = side_mode(&agent_id, background)?;
            crate::side_chats::record(&session_id, parent)?;
            super::side::mark(&session_id, parent, how);
            Some(how)
        }
        None => None,
    };
    let mode = match side {
        Some(ReadOnly::Flag(held)) => Some(held.to_string()),
        Some(ReadOnly::Option(_)) => None,
        None => mode,
    };
    let chat = adapter
        .chat
        .as_ref()
        .ok_or_else(|| format!("{} has no chat transport", adapter.label))?;

    // A re-subscribe must not go through the claim at all: the session is
    // already ours, and re-claiming would report `AlreadyMineFocus` and refuse to
    // rewire the tab that is asking.
    let live = host.is_live(&session_id);
    let restarting = live && restart;

    // **A remount rewires and stops.** Everything below builds a *new* capture
    // bridge, and the running child cannot be told about it: the socket path it
    // will call went into its `--settings` at launch and is fixed for the life of
    // the process. Falling through would install a second server, tear the live
    // one down, and leave the child talking to a socket that had just been shut
    // down - every diff silently lost for the rest of the session.
    if live && !restart {
        let spawned = host.spawn(
            &session_id,
            &tab_id,
            emit,
            StartSpec::default(),
            // The live session already owns its mirror; the rewire path reuses
            // that one and ignores this.
            None,
            // Never called: the session is live, so `spawn` takes the rewire
            // path and returns before it would need a transport.
            || unreachable!("a live session rewires rather than spawning"),
        )?;
        host.set_visible(&session_id, visible);
        return Ok(SpawnResult {
            ownership: ClaimOutcome::Granted { contested: false },
            spawned: Some(spawned),
            // A rewire never re-resolves, so the claim taken at the original
            // spawn is the account of record.
            profile_id: host.registry.profile_of(&session_id),
            untrusted: false,
        });
    }

    // Before the claim and the capture bridge, so a refusal leaves nothing
    // behind. Measured 2026-10-02: `opencode acp` runs a folder's plugins and
    // MCP servers at `session/new`, and codex-acp its project MCP servers.
    let trusted = crate::trust::trusted_folder(std::path::Path::new(&cwd));
    let trust_args = chat.trust_args(trusted)?.to_vec();

    // Before the claim, for two reasons: a caller naming the wrong account is
    // refused while the session is still only an idea, and the claim that is
    // taken records the account the session will actually run as, which is what
    // the removal guard reads. The transcript is looked up only when there is
    // one to look up: a fresh session has no file and no opinion to overrule.
    let home = crate::topic_home::launch_for(&crate::topics::Store::default_location(), &cwd);
    let mut extra_dirs = with_member_roots(extra_dirs, home.as_ref());
    for dir in host.granted_dirs(&session_id) {
        if !extra_dirs.contains(&dir) {
            extra_dirs.push(dir);
        }
    }

    let source = fork_from.as_deref().unwrap_or(session_id.as_str());
    let found = (resume || fork_from.is_some())
        .then(|| crate::sessions::transcript_of(source, &agent_id))
        .flatten();
    let profile_id = resolve_profile(profile.as_deref(), found.as_ref().map(|t| t.profile.as_str()))?;
    let profile_env = crate::accounts::profile_env(&adapter, &crate::accounts::load(), Some(&profile_id))?;

    let ownership = if restarting {
        ClaimOutcome::Granted { contested: false }
    } else {
        let want = Claim {
            surface: Surface::Chat,
            tab_id: tab_id.clone(),
            child_pid: None,
            tori_pid: std::process::id(),
            agent: agent_id.clone(),
            profile: profile_id.clone(),
        };
        let outcome = host.registry.claim(&session_id, want);
        if !matches!(outcome, ClaimOutcome::Granted { .. }) {
            super::side::forget(&session_id);
            return Ok(SpawnResult {
                ownership: outcome,
                spawned: None,
                profile_id: None,
                untrusted: false,
            });
        }
        // Carried through rather than rebuilt: a granted-but-**contested** claim
        // means a `claude` we do not control is resuming this same id, and its
        // transcript can end up recording a conversation that never happened.
        // Flattening it back to `contested: false` here would detect that and
        // then say nothing, which is worse than not checking.
        outcome
    };

    // The capture socket has to exist before the child does: its path travels
    // in the `--settings` payload the child is launched with.
    let snapshots = Arc::new(Mutex::new(SnapshotCache::new(CACHE_CAP)));
    let repo = PathBuf::from(&cwd);
    let capture_into = snapshots.clone();
    let guarded_cwd = cwd.clone();
    let denied_session = session_id.clone();
    let server = approval::start_guarded(
        // Runs on every authenticated call, while the file about to be written
        // still holds its prior content.
        Box::new(move |req| {
            let captured = snapshot::capture_all(&repo, &req.tool_name, &req.tool_input);
            if !captured.is_empty() {
                if let Ok(mut cache) = capture_into.lock() {
                    cache.insert(&req.tool_use_id, captured);
                }
            }
        }),
        // Read per call rather than at spawn, so a promotion mid-chat opens
        // the new worktree to the very next write, and walking away denies
        // the very next listed command.
        Box::new(move |req| {
            if super::side::is_side(&denied_session) {
                return Some(super::side::REFUSED.to_string());
            }
            if let Some(reason) = crate::unattended::refuse_and_mark(&denied_session, &req.tool_name, &req.tool_input) {
                return Some(reason);
            }
            let topics = crate::unit_home::topics();
            snapshot::write_targets(&req.tool_name, &req.tool_input)
                .iter()
                .find_map(|target| crate::topic_home::write_refusal(&topics, &guarded_cwd, target))
        }),
    )
    .map_err(|e| format!("could not start the capture bridge: {e}"))?;

    let mut args = build_args(
        chat,
        &session_id,
        resume,
        fork_from.as_deref(),
        model.as_deref(),
        mode.as_deref(),
        effort.as_deref(),
        &extra_dirs,
    );
    // Not for a worker nobody watches or a read-only side chat: the browser
    // holds the user's sign-ins, and either would act there unseen.
    if !background && side.is_none() && crate::settings::chrome_in_chats() {
        args.extend(chat.chrome_args.iter().cloned());
    }
    // Marked before the child starts, so its first question already reaches the
    // autopilot's watcher; `session.spawn` only learns the id after the spawn.
    if background {
        crate::rpc::mark_background(&session_id);
        if let Some(spawner) = &spawner {
            crate::rpc::mark_spawned_worker(&session_id, spawner);
        }
    }
    let boxed = crate::unattended::boxed(crate::unattended::level_for(&cwd), background, crate::rpc::attached());
    let mode_pin = if let Some(how) = side {
        ModePin::forced(how.mode(), super::side::REFUSED)
    } else if agent_id == crate::unattended::codex::AGENT {
        crate::unattended::codex::mode_pin(boxed, background)
    } else {
        ModePin::default()
    };
    let sandbox =
        (boxed && chat.transport == ChatTransport::ClaudeStreamJson).then(|| crate::unattended::claude_sandbox(&cwd));
    args.extend(approval::settings_args(
        &session_id,
        server.sock_path(),
        server.token(),
        chat.transport,
        background,
        home.as_ref(),
        sandbox,
    )?);
    let untrusted = !trusted;
    args.extend(trust_args);
    let mut env: HashMap<String, String> = profile_env.into_iter().collect();
    // Members' CLAUDE.md files, which claude reads from an added directory only
    // when asked to.
    if home.is_some() && chat.transport == ChatTransport::ClaudeStreamJson {
        env.insert("CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD".into(), "1".into());
    }

    let spec = StartSpec {
        session_id: session_id.clone(),
        cwd,
        // The user's agent override wins over the adapter's program name.
        // Read at spawn time rather than cached, so changing it in Settings
        // applies to the next session started without restarting Tori.
        program: crate::settings::agent_override(&agent_id).unwrap_or_else(|| chat.program.clone()),
        args,
        // The account this session runs as, and the only thing that makes it
        // one: the agent resolves its login from this variable, so the whole of
        // "which account" is here rather than in a flag.
        env,
    };

    let transport = chat.transport;
    let acp_overrides = chat.acp.clone();
    let effort_extras = chat.effort_extras.clone();
    let questions_as_permissions = !crate::settings::answer_questions_inline();
    let id_for_factory = session_id.clone();
    let agent_for_factory = agent_id.clone();
    let fork_for_factory = fork_from.clone();
    // **Only a transport whose conversation Tori cannot otherwise read back.**
    // A claude session's transcript is a file `chat_history` already reads, so
    // it gets `None` and pays one `if let Some` per event and nothing else.
    // Keyed on the transport rather than on the agent id, so a fifth ACP adapter
    // inherits this without a line of code.
    let mirror =
        matches!(chat.transport, ChatTransport::Acp).then(|| Arc::new(Mirror::at(acp_sessions::log_path(&session_id))));
    let make = move || {
        make_transport(
            transport,
            &id_for_factory,
            &agent_for_factory,
            acp_overrides.clone(),
            effort_extras.clone(),
            questions_as_permissions,
            fork_for_factory.clone(),
            mode_pin.clone(),
        )
    };
    let spawned = if restarting {
        host.restart(&session_id, &tab_id, emit, spec, make)
    } else {
        host.spawn(&session_id, &tab_id, emit, spec, mirror, make)
    };
    let spawned = match spawned {
        Ok(s) => s,
        Err(e) => {
            // The socket outlives nothing: a child that never started has no
            // hook to serve, and leaving the server up would leak a thread and a
            // $TMPDIR directory per failed spawn.
            server.shutdown();
            return Err(e);
        }
    };
    host.set_visible(&session_id, visible);
    host.install_bridge(&session_id, SessionBridge::new(server, snapshots, &session_id));
    if let Some(home) = home {
        host.note_for_next_turn(&session_id, home.note);
    }

    // Said only once the session is actually up, and only when the mode that
    // was asked for is not the mode it is running. Non-fatal on purpose: the
    // session works, but the user chose something it is not doing, and a
    // control silently showing the wrong mode is the failure this prevents.
    if let Some(asked) = mode.as_deref() {
        if let Some(from) = chat
            .resolve_mode(Some(asked))
            .and_then(|r| r.downgraded_from.map(|f| (f, r.id)))
        {
            let (asked, running) = from;
            host.emitter()(
                &session_id,
                ChatEvent::SessionError {
                    session_id: session_id.clone(),
                    message: format!(
                        "{} no longer offers the `{asked}` permission mode, so this session is running `{running}`.",
                        adapter.label
                    ),
                    fatal: false,
                    needs_sign_in: false,
                },
            );
        }
    }

    Ok(SpawnResult {
        ownership,
        spawned: Some(spawned),
        profile_id: Some(profile_id),
        untrusted,
    })
}

fn issue_urls(blocks: &[ContentBlock]) -> Vec<crate::session_issues::Mention> {
    let mut out = Vec::new();
    for block in blocks {
        if let ContentBlock::Text { text } = block {
            for m in crate::session_issues::mentions_in(text) {
                if !out.contains(&m) {
                    out.push(m);
                }
            }
        }
    }
    out
}

fn deliver_noting_issues(
    app: &tauri::AppHandle,
    session_id: &str,
    blocks: Vec<ContentBlock>,
    deliver: impl FnOnce(Vec<ContentBlock>) -> Result<(), String>,
) -> Result<(), String> {
    let found = issue_urls(&blocks);
    deliver(blocks)?;
    if crate::session_issues::record(session_id, &found) {
        use tauri::Emitter;
        let _ = app.emit("mentions://changed", ());
    }
    Ok(())
}

#[tauri::command]
pub async fn chat_send(
    app: tauri::AppHandle,
    state: State<'_, ChatState>,
    session_id: String,
    blocks: Vec<ContentBlock>,
) -> Result<(), String> {
    crate::rpc::refuse_locked(&session_id)?;
    deliver_noting_issues(&app, &session_id, blocks, |b| state.0.send(&session_id, b))
}

/// The message a tab held until its session could take one: a draft's first
/// send, or the prompt `session.spawn` handed a worker. Not a person typing
/// into a running session, so the autopilot's lock does not apply.
#[tauri::command]
pub async fn chat_send_held(
    app: tauri::AppHandle,
    state: State<'_, ChatState>,
    session_id: String,
    blocks: Vec<ContentBlock>,
) -> Result<(), String> {
    deliver_noting_issues(&app, &session_id, blocks, |b| state.0.send(&session_id, b))
}

/// Deliver a message into the turn already running, rather than opening one.
///
/// A separate command from [`chat_send`] because the transport treats the two
/// differently: `send` also flushes a queued mode or model switch, which a
/// steer must leave for the turn it was promised to.
#[tauri::command]
pub async fn chat_steer(
    app: tauri::AppHandle,
    state: State<'_, ChatState>,
    session_id: String,
    blocks: Vec<ContentBlock>,
) -> Result<(), String> {
    crate::rpc::refuse_locked(&session_id)?;
    deliver_noting_issues(&app, &session_id, blocks, |b| state.0.steer(&session_id, b))
}

#[tauri::command(async)]
pub fn chat_queue_load(session_id: String) -> Vec<serde_json::Value> {
    super::queue_store::load(&session_id)
}

#[tauri::command(async)]
pub fn chat_queue_save(session_id: String, queue: Vec<serde_json::Value>) -> Result<(), String> {
    super::queue_store::save(&session_id, &queue)
}

// Async: a push past the cap and a discard sweep attachments, which reads
// every transcript.
#[tauri::command(async)]
pub fn stash_list() -> Vec<serde_json::Value> {
    super::stash_store::list()
}

#[tauri::command(async)]
pub fn stash_push(entry: serde_json::Value) -> Result<Vec<serde_json::Value>, String> {
    super::stash_store::push(entry)
}

#[tauri::command(async)]
pub fn stash_take(id: String) -> Result<serde_json::Value, String> {
    let (entry, stash) = super::stash_store::take(&id)?;
    Ok(serde_json::json!({ "entry": entry, "stash": stash }))
}

#[tauri::command(async)]
pub fn stash_discard(id: String) -> Result<Vec<serde_json::Value>, String> {
    super::stash_store::discard(&id)
}

#[tauri::command]
pub async fn chat_interrupt(state: State<'_, ChatState>, session_id: String) -> Result<(), String> {
    crate::rpc::refuse_locked(&session_id)?;
    state.0.interrupt(&session_id)
}

/// A chat tab came on screen, or left it.
///
/// `Ok(())` whether or not it landed: a tab switch races its own session's
/// teardown, and failing the call would turn an ordinary close into an error
/// toast. What it controls is pacing only, so being wrong costs a repaint rather
/// than a message.
#[tauri::command]
pub async fn chat_set_visible(state: State<'_, ChatState>, session_id: String, visible: bool) -> Result<(), String> {
    state.0.set_visible(&session_id, visible);
    Ok(())
}

/// Answer a permission question the agent asked.
///
/// **Nothing is persisted here.** The scope rode back to the agent in the same
/// response, as `updatedPermissions`, in the agent's own rule grammar - and
/// that copy is the one its next tool call consults. Tori used to write a rule
/// of its own alongside it, which recorded one decision twice in two formats and
/// left the two free to disagree. There is no second store now.
#[tauri::command]
pub async fn chat_respond_permission(
    state: State<'_, ChatState>,
    session_id: String,
    request_id: String,
    tool_use_id: String,
    decision: PermissionDecision,
    scope: PermissionScope,
    reason: Option<String>,
) -> Result<(), String> {
    state.0.answer_permission(
        &session_id,
        &tool_use_id,
        &request_id,
        decision,
        scope,
        reason.as_deref(),
    )
}

/// Answer a question the agent asked the user.
///
/// **Returns whether anything was still waiting on it.** A form filled in after
/// the question was cancelled has nowhere to land, and the surface has to be
/// able to say so rather than clear itself as though the agent had read it.
/// This is the one place the transport's routing bool is worth carrying all the
/// way out, which is why it is not a `()` like `chat_respond_permission`.
#[tauri::command]
pub async fn chat_answer_question(
    state: State<'_, ChatState>,
    session_id: String,
    request_id: String,
    tool_use_id: String,
    answers: Vec<QuestionAnswer>,
) -> Result<bool, String> {
    state
        .0
        .answer_question(&session_id, &tool_use_id, &request_id, &answers)
}

#[tauri::command(async)]
pub fn chat_waiting(state: State<'_, ChatState>, session_id: String) -> Vec<ChatEvent> {
    state.0.waiting_events(&session_id)
}

// --- spend ceilings --------------------------------------------------------

/// How many human prompts this session's transcript holds.
///
/// The denominator of the honesty rule: compared against the turns this chat saw
/// a `result` frame for, it says whether the session total is the truth or a
/// floor. Resolved from the session id here rather than in the panel, which
/// knows its id but not the file the agent writes it to - and the resolution
/// is `transcript_path`, the same one the replay uses, so the two cannot drift
/// onto different files.
///
/// 0 for a session with no transcript yet, which reads as "not known to be
/// complete" and keeps the caveat. A brand-new chat has nothing to be complete
/// about.
///
/// For an agent that keeps no transcript at all, the resolution is the session's
/// locator and the figure comes off the mirror's sidecar. Handed to
/// `session_prompt_tail` as a path rather than branched on here, so the sidebar
/// and this readout answer through the same function and cannot disagree by one
/// about the same session.
#[tauri::command]
pub async fn chat_prompt_count(session_id: String, agent_id: String) -> Result<u32, String> {
    let Some(path) = prompt_count_path(&session_id, &agent_id) else {
        return Ok(0);
    };
    let tail = crate::sessions::session_prompt_tail(path, agent_id).await?;
    Ok(tail.count)
}

/// Which file the count comes off, or `None` when there is nothing to read yet.
///
/// Split out so the resolution is testable without a Tauri app or an async
/// runtime, exactly as `history_from_log` is. The locator is what an ACP session
/// resolves to, not the sidecar itself: `session_prompt_tail` takes the path a
/// listing row already carries, and one resolution serving both callers is what
/// keeps the sidebar's figure and this one off two different files.
fn prompt_count_path(session_id: &str, agent_id: &str) -> Option<String> {
    if let Some(path) = crate::sessions::transcript_path(session_id, agent_id) {
        return Some(path);
    }
    (!keeps_a_transcript(agent_id)).then(|| acp_sessions::locator_path(session_id).to_string_lossy().into_owned())
}

/// This chat session's figures, resolved from its id rather than from a path.
///
/// The same payload the toolbar shows for a sidebar selection, deliberately: the
/// chat's status strip and the toolbar are usually describing the *same session*
/// at the same moment, and two derivations of "prompts" that disagreed by one
/// would be worse than showing neither. `transcript_path` is the resolution the
/// replay uses, so the figures and the conversation on screen come off one file.
///
/// `None` when the session has no transcript on disk yet (a brand-new chat, or a
/// SQLite-backed agent that keeps no per-session file), which the panel renders
/// as no figures rather than as zeroes it cannot stand behind.
#[tauri::command(async)]
pub fn chat_session_detail(
    touched: tauri::State<crate::sessions::TouchedIndex>,
    session_id: String,
    agent_id: String,
) -> Result<Option<crate::sessions::SessionDetail>, String> {
    let Some(path) = crate::sessions::transcript_path(&session_id, &agent_id) else {
        return Ok(None);
    };
    crate::sessions::session_detail(touched, path, agent_id).map(Some)
}

/// This session's persisted total, for a panel that has just reopened.
#[tauri::command]
pub async fn chat_usage_totals(cwd: String, session_id: String) -> Result<usage::UsageTotals, String> {
    let file = usage::load(&usage::usage_path(&cwd));
    Ok(usage::UsageTotals {
        project: usage::project_total(&file),
        session: usage::folded_session_total(&file, &session_id),
    })
}

#[tauri::command(async)]
pub fn usage_spend(queries: serde_json::Value) -> Result<serde_json::Value, String> {
    crate::rpc::office_call("usage.spend", serde_json::json!({ "queries": queries }))
}

// `chat_set_budget_stop` used to live here, arming a spend stop in the rule file
// so the hook would refuse every subsequent tool call. Tori no longer decides
// tool calls, so the ceiling moved to the one boundary it still owns: whether a
// new turn starts at all. That belongs entirely to the panel, so there is
// nothing left for a command to do.

// `chat_add_restriction`, `chat_list_rules`, `chat_remove_rule` and
// `chat_accept_rule_offer` used to live here, writing and reading Tori's own
// allow/ask/deny store. There is no such store: the agent decides its own tool
// calls and records its own grants, so a Tori-owned rule could only be a second
// opinion nothing consults.

/// Every MCP server configured for `cwd`, across Claude's three scopes.
///
/// Read straight from Claude's own files rather than from `system/init`, so the
/// list is answerable before a session starts and includes servers that failed
/// to connect (which init reports) *and* ones still pending approval (which it
/// does not connect to at all).
#[tauri::command]
pub async fn chat_mcp_list(
    cwd: String,
    agent_id: String,
    profile: Option<String>,
) -> Result<Vec<super::mcp::McpEntry>, String> {
    Ok(super::mcp::list_for(
        &cwd,
        profile_home(&agent_id, profile.as_deref()).as_deref(),
    ))
}

#[tauri::command]
pub async fn chat_mcp_add(
    cwd: String,
    name: String,
    config: serde_json::Value,
    agent_id: String,
    profile: Option<String>,
) -> Result<Vec<super::mcp::McpEntry>, String> {
    super::mcp::add_to_project(
        &cwd,
        &name,
        config,
        profile_home(&agent_id, profile.as_deref()).as_deref(),
    )
}

#[tauri::command]
pub async fn chat_mcp_remove(
    cwd: String,
    name: String,
    agent_id: String,
    profile: Option<String>,
) -> Result<Vec<super::mcp::McpEntry>, String> {
    super::mcp::remove_from_project(&cwd, &name, profile_home(&agent_id, profile.as_deref()).as_deref())
}

/// The isolated home one account runs in, or `None` for the default account.
///
/// `None` rather than an error for a profile that no longer exists: this is a
/// read of somebody's config, not a spawn, so the worst a stale id can do is
/// list the default account's servers. A spawn goes through
/// `accounts::profile_env`, which refuses instead.
fn profile_home(agent_id: &str, profile: Option<&str>) -> Option<String> {
    crate::accounts::profile(&crate::accounts::load(), agent_id, profile?)?.home
}

#[tauri::command]
pub async fn chat_set_mode(
    state: State<'_, ChatState>,
    session_id: String,
    mode: PermissionMode,
) -> Result<(), String> {
    state.0.set_mode(&session_id, mode)
}

#[tauri::command(async)]
pub fn chat_mcp(
    state: State<'_, ChatState>,
    session_id: String,
    action: super::mcp::McpAction,
) -> Result<serde_json::Value, String> {
    state.0.mcp(&session_id, &action)
}

#[tauri::command(async)]
pub fn chat_reload_plugins(state: State<'_, ChatState>) -> Result<(), String> {
    state.0.reload_plugins()
}

#[tauri::command(async)]
pub fn chat_grant_dir(
    state: State<'_, ChatState>,
    session_id: String,
    cwd: String,
    path: Option<String>,
) -> Result<Option<String>, String> {
    let picked = match path {
        Some(p) => p,
        None => match crate::config::pick_folder(Some("Choose a folder to give this chat".into()))? {
            Some(p) => p,
            None => return Ok(None),
        },
    };
    let dir = resolve_dir(&picked, Path::new(&cwd))?;
    state.0.grant_dirs(&session_id, std::slice::from_ref(&dir))?;
    Ok(Some(dir))
}

fn resolve_dir(typed: &str, cwd: &Path) -> Result<String, String> {
    let typed = typed.trim();
    let expanded = match typed.strip_prefix("~") {
        Some(rest) if rest.is_empty() || rest.starts_with('/') => dirs::home_dir()
            .ok_or("no home folder")?
            .join(rest.trim_start_matches('/')),
        _ => cwd.join(typed),
    };
    let dir = expanded.canonicalize().map_err(|e| format!("{typed}: {e}"))?;
    if !dir.is_dir() {
        return Err(format!("{typed} is not a folder"));
    }
    Ok(dir.to_string_lossy().into_owned())
}

#[tauri::command(async)]
pub fn chat_export_markdown(markdown: String, suggested_name: String) -> Result<Option<String>, String> {
    let quoted = suggested_name.replace('\\', "\\\\").replace('"', "\\\"");
    let out = std::process::Command::new("osascript")
        .args([
            "-e",
            &format!("POSIX path of (choose file name with prompt \"Save conversation as\" default name \"{quoted}\")"),
        ])
        .output()
        .map_err(|e| e.to_string())?;
    let path = String::from_utf8_lossy(&out.stdout).trim().to_string();
    if !out.status.success() || path.is_empty() {
        return Ok(None);
    }
    std::fs::write(&path, markdown).map_err(|e| format!("{path}: {e}"))?;
    Ok(Some(path))
}

/// Switch one of the agent's own configuration options, by the id it
/// published. What the mirrored controls call, and nothing else: a model, an
/// effort level or a mode goes through its own command, which has the pending
/// state those need.
#[tauri::command]
pub async fn chat_set_config_option(
    state: State<'_, ChatState>,
    session_id: String,
    config_id: String,
    value: ChatConfigValue,
) -> Result<(), String> {
    state.0.set_config_option(&session_id, &config_id, value)
}

#[tauri::command]
pub async fn chat_set_model(
    state: State<'_, ChatState>,
    session_id: String,
    model: String,
    effort: Option<String>,
) -> Result<(), String> {
    state.0.set_model(&session_id, &model, effort)
}

/// One file a tool call wrote, as a diff the card can render.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolDiff {
    pub path: String,
    /// Unified diff at git's own context width, or `None` when there is nothing
    /// to diff against. `Some("")` is different and means the file is unchanged.
    pub diff: Option<String>,
    /// Whether this call created the file, so a creation renders as one rather
    /// than as a large edit.
    pub created: bool,
}

/// The diffs for one tool call's writes, computed on demand when a card expands.
///
/// Computed in Rust so the object store, the context width and the hunk parser
/// stay in one place instead of reimplementing git's grouping in TypeScript.
#[tauri::command]
pub async fn chat_tool_diff(
    state: State<'_, ChatState>,
    session_id: String,
    tool_use_id: String,
    cwd: String,
) -> Result<serde_json::Value, String> {
    state.0.call(
        "tool_diff",
        serde_json::json!({ "session_id": session_id, "tool_use_id": tool_use_id, "cwd": cwd }),
    )
}

pub(crate) fn tool_diff(
    host: &ChatHost,
    session_id: &str,
    tool_use_id: &str,
    cwd: &str,
) -> Result<Vec<ToolDiff>, String> {
    let Some(cache) = host.snapshots(session_id) else {
        return Ok(Vec::new());
    };
    let captured = {
        let guard = cache.lock().map_err(|e| e.to_string())?;
        guard.get(tool_use_id).cloned()
    };
    let repo = PathBuf::from(cwd);
    Ok(captured
        .unwrap_or_default()
        .into_iter()
        .map(|c| ToolDiff {
            diff: snapshot::diff_against_now(&repo, &c.before, &c.path),
            created: matches!(c.before, snapshot::BeforeState::Absent),
            path: c.path,
        })
        .collect())
}

/// The whole text of one tool call's output, for a card that asked for the rest.
///
/// `None` rather than an error for everything that could go wrong, because from
/// the card's side they are one case: an output that was never over the cap has
/// nothing more to give, an evicted one is gone, and a session that has ended
/// took its cache with it. All three mean "keep showing the extract you have",
/// and an `Err` here would make a card render a failure over a perfectly good
/// answer.
#[tauri::command]
pub async fn chat_tool_output(
    state: State<'_, ChatState>,
    session_id: String,
    tool_use_id: String,
) -> Result<Option<String>, String> {
    Ok(state.0.tool_output(&session_id, &tool_use_id))
}

/// One file's whole-session diff, for the transcript's diff view.
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionFileDiff {
    pub path: String,
    #[serde(flatten)]
    pub accumulated: snapshot::AccumulatedDiff,
}

/// Every file this session wrote, each as one diff spanning the session rather
/// than one diff per tool call.
///
/// The transcript's diff view is the same session read a different way: instead
/// of "what happened, in order", it answers "what is different now, and which
/// step made it so". Both come off the same captured before-states, so the two
/// views cannot disagree about what changed.
///
/// Files are ordered by when the session first touched them, so the list reads
/// in the order the work happened.
#[tauri::command]
pub async fn chat_session_diff(
    state: State<'_, ChatState>,
    session_id: String,
    cwd: String,
) -> Result<serde_json::Value, String> {
    state.0.call(
        "session_diff",
        serde_json::json!({ "session_id": session_id, "cwd": cwd }),
    )
}

pub(crate) fn session_diff(host: &ChatHost, session_id: &str, cwd: &str) -> Result<Vec<SessionFileDiff>, String> {
    let Some(cache) = host.snapshots(session_id) else {
        return Ok(Vec::new());
    };
    let captures = {
        let guard = cache.lock().map_err(|e| e.to_string())?;
        guard.in_order()
    };

    // Group by path, preserving both first-touch order and per-path call order.
    let mut order: Vec<String> = Vec::new();
    let mut by_path: HashMap<String, Vec<(String, snapshot::BeforeState)>> = HashMap::new();
    for (id, c) in captures {
        if !by_path.contains_key(&c.path) {
            order.push(c.path.clone());
        }
        by_path.entry(c.path).or_default().push((id, c.before));
    }

    let repo = PathBuf::from(cwd);
    Ok(order
        .into_iter()
        .filter_map(|path| {
            let calls = by_path.get(&path)?;
            let accumulated = snapshot::accumulate(&repo, &path, calls)?;
            // A file the session opened and put back unchanged is not a change.
            (!accumulated.diff.is_empty()).then_some(SessionFileDiff { path, accumulated })
        })
        .collect())
}

/// Undo one hunk of a tool call's edit, in the working tree.
///
/// Scoped to the before-state *this call* captured rather than to a checkpoint:
/// a turn can write one file several times, and a checkpoint boundary would take
/// all of those edits back when the user asked for one hunk of one of them.
///
/// The blast-radius guard runs in the frontend, where the chat tier's exact
/// status lives (`revertGuard`); this command is the write itself.
#[tauri::command]
pub async fn chat_revert_tool_hunk(
    state: State<'_, ChatState>,
    session_id: String,
    tool_use_id: String,
    cwd: String,
    path: String,
    hunk_index: usize,
    fingerprint: String,
) -> Result<String, String> {
    state.0.call_as(
        "revert_tool_hunk",
        serde_json::json!({
            "session_id": session_id,
            "tool_use_id": tool_use_id,
            "cwd": cwd,
            "path": path,
            "hunk_index": hunk_index,
            "fingerprint": fingerprint,
        }),
    )
}

pub(crate) fn revert_tool_hunk(
    host: &ChatHost,
    session_id: &str,
    tool_use_id: &str,
    cwd: &str,
    path: &str,
    hunk_index: usize,
    fingerprint: &str,
) -> Result<String, String> {
    let cache = host
        .snapshots(session_id)
        .ok_or_else(|| "This chat is no longer running, so its captured before-states are gone.".to_string())?;
    let captured = {
        let guard = cache.lock().map_err(|e| e.to_string())?;
        guard.get(tool_use_id).cloned()
    };
    let before = captured
        .unwrap_or_default()
        .into_iter()
        .find(|c| c.path == path)
        .map(|c| c.before)
        .ok_or_else(|| "No before-state was captured for this call, so there is nothing to revert to.".to_string())?;
    snapshot::revert_hunk(&PathBuf::from(cwd), &before, path, hunk_index, fingerprint).map(str::to_string)
}

#[tauri::command]
pub async fn chat_detach(state: State<'_, ChatState>, session_id: String, tab_id: String) -> Result<(), String> {
    state.0.detach(&session_id, &tab_id);
    Ok(())
}

#[tauri::command]
pub async fn chat_close(
    state: State<'_, ChatState>,
    session_id: String,
    reason: Option<crate::rpc::events::EndReason>,
) -> Result<(), String> {
    state
        .0
        .close(&session_id, reason.unwrap_or(crate::rpc::events::EndReason::Closed))
}

/// Replay a session's transcript as the events that rebuild it, bounded to
/// the tail [`read_tail`] cuts.
///
/// **Pulled by the panel rather than pushed through the live channel.** Backfill
/// has to land before the first live event or the transcript renders out of
/// order, and a return value is ordered by construction where two producers on
/// one channel are not.
///
/// Works for a session Tori never ran: the file is the agent's own jsonl, and
/// a PTY tab, an outside terminal and a chat tab all write the same one.
///
/// A session with no transcript yet returns no events rather than an error - a
/// brand-new chat is the common case, not a failure.
///
/// `from_session_id` is the transcript to *read*; `session_id` is the session
/// the events are stamped for. They differ for a fork, which shows the history
/// it forked from under its own new id - stamping that history with the
/// original's id would have every event dropped by the panel's own routing
/// guard, and the fork would open blank.
///
/// `up_to_prompt_ts` is a rewind: the replay stops before the prompt that
/// checkpoint was taken for, so the panel shows the conversation as it stood
/// when the files did. It cuts the **panel** only. The child is still spawned
/// `--resume <old> --fork-session`, so the agent's own context is the whole
/// original conversation including the turns being undone - the one thing about
/// a rewind that cannot be hidden, and therefore the thing the rewind banner and
/// the seeded first message both say out loud.
#[tauri::command]
pub async fn chat_history(
    state: State<'_, ChatState>,
    session_id: String,
    from_session_id: Option<String>,
    agent_id: String,
    up_to_prompt_ts: Option<u64>,
    cwd: Option<String>,
) -> Result<serde_json::Value, String> {
    let chats = state.inner().0.clone();
    let args = serde_json::json!({
        "session_id": session_id,
        "from_session_id": from_session_id,
        "agent_id": agent_id,
        "up_to_prompt_ts": up_to_prompt_ts,
        "cwd": cwd,
    });
    crate::exec::blocking("chat_history", move || chats.call("history", args)).await
}

/// What `chat_history` sends back, apart from Tauri state so the perf budgets
/// measure the reply the panel actually gets.
pub(crate) async fn history_reply(
    host: &ChatHost,
    session_id: String,
    from: impl FnOnce() -> HistorySource + Send + 'static,
    agent_id: String,
    up_to_prompt_ts: Option<u64>,
    cwd: Option<String>,
) -> HistoryTail {
    let id = session_id.clone();
    let traced = crate::trace::enabled();
    let enter = if traced { crate::trace::now_ms() } else { 0.0 };
    let mut tail = crate::exec::blocking("chat_history", move || {
        read_tail(&id, &from(), &agent_id, up_to_prompt_ts)
    })
    .await;
    let read_ms = if traced { crate::trace::now_ms() - enter } else { 0.0 };
    // The cut a live event gets on its way through the sink wrapper. Applied
    // here because replay does not pass through it, and applied through the
    // same cache so a backfilled card can fetch its remainder too.
    host.cut_outputs(&session_id, &mut tail.events);
    host.mark_blind_edits(&session_id, cwd.clone(), &mut tail.events);
    host.mark_secrets(&session_id, cwd.clone(), &mut tail.events);
    host.mark_verification(&session_id, cwd, &mut tail.events);
    if traced {
        let start = crate::trace::now_ms();
        let bytes = serde_json::to_vec(&tail).map_or(0, |v| v.len());
        let size_ms = crate::trace::now_ms() - start;
        crate::trace::chat_open(&session_id, enter, tail.events.len(), read_ms, bytes, size_ms);
    }
    tail
}

/// The page of history before `cursor`, for "load earlier". Takes the same
/// source arguments as [`chat_history`], so a fork pages the session it forked
/// from rather than its own file.
#[tauri::command]
pub async fn chat_history_page(
    state: State<'_, ChatState>,
    session_id: String,
    from_session_id: Option<String>,
    agent_id: String,
    cursor: HistoryCursor,
    cwd: Option<String>,
) -> Result<serde_json::Value, String> {
    let chats = state.inner().0.clone();
    let args = serde_json::json!({
        "session_id": session_id,
        "from_session_id": from_session_id,
        "agent_id": agent_id,
        "cursor": cursor,
        "cwd": cwd,
    });
    crate::exec::blocking("chat_history_page", move || chats.call("history_page", args)).await
}

pub(crate) fn history_page(
    host: &ChatHost,
    session_id: String,
    from_session_id: Option<String>,
    agent_id: String,
    cursor: HistoryCursor,
    cwd: Option<String>,
) -> Result<HistoryPage, String> {
    let source = from_session_id.unwrap_or_else(|| session_id.clone());
    let mut page = read_page(
        &session_id,
        &history_source(&source, &agent_id),
        &agent_id,
        &cursor,
        &PAGES,
    )
    .ok_or("this session's earlier history moved; reopen the chat to read it")?;
    host.cut_outputs(&session_id, &mut page.events);
    host.mark_secrets(&session_id, cwd.clone(), &mut page.events);
    let whole = page.whole.take();
    let whole = whole.as_deref().map_or(&[][..], |w| w.events.as_slice());
    host.mark_verification_page(&session_id, cwd, &mut page.events, whole);
    Ok(page)
}

static PAGES: Mutex<PageCache> = Mutex::new(PageCache::new(3));

/// A page off a cached parse of the transcript. Keyed by the session reading it
/// as well as the file, because the events are stamped with the reader's id.
/// `None` for a history with no transcript, or a cursor whose prompt is gone.
pub(crate) fn read_page(
    session_id: &str,
    from: &HistorySource,
    agent_id: &str,
    cursor: &HistoryCursor,
    cache: &Mutex<PageCache>,
) -> Option<HistoryPage> {
    let HistorySource::Transcript(path) = from else {
        return None;
    };
    let meta = std::fs::metadata(path).ok()?;
    let stamp = (meta.modified().ok()?, meta.len());
    let parsed = super::tail::cached(cache, &format!("{session_id}\n{path}"), stamp, || {
        let turns = crate::sessions::transcript_turns(path, agent_id);
        let subagents = crate::sessions::subagent_transcripts(path, agent_id);
        let (events, prompts) = super::history::events_and_prompts(session_id, &turns, &subagents);
        Parsed { events, prompts }
    });
    let mut page = page_before(&parsed, cursor)?;
    page.whole = Some(parsed);
    Some(page)
}

/// Where a session's conversation lives, resolved apart from the read so a test
/// can point the read at a fixture.
pub(crate) enum HistorySource {
    Transcript(String),
    /// The mirror's log, for an agent that keeps no transcript Tori can read.
    Log(PathBuf),
    /// A claude session that has not written its first turn yet.
    Missing,
}

/// Resolves the source for reading a conversation. `source` is the session whose history is read.
pub(crate) fn history_source(source: &str, agent_id: &str) -> HistorySource {
    if !keeps_a_transcript(agent_id) {
        return HistorySource::Log(acp_sessions::log_path(source));
    }
    crate::sessions::transcript_path(source, agent_id).map_or(HistorySource::Missing, HistorySource::Transcript)
}

/// The tail a chat opens with: [`read_history`] cut by [`super::tail::tail_of`].
/// A mirror log has no prompts to page by, so it comes back whole.
pub(crate) fn read_tail(
    session_id: &str,
    from: &HistorySource,
    agent_id: &str,
    up_to_prompt_ts: Option<u64>,
) -> HistoryTail {
    let path = match from {
        HistorySource::Transcript(path) => path,
        HistorySource::Log(path) => return HistoryTail::whole(history_from_log(session_id, path)),
        HistorySource::Missing => return HistoryTail::whole(Vec::new()),
    };
    let turns = crate::sessions::transcript_turns(path, agent_id);
    let shown = match up_to_prompt_ts.and_then(|ts| super::history::prompt_boundary(&turns, ts)) {
        Some(at) => &turns[..at],
        None => &turns[..],
    };
    let subagents = crate::sessions::subagent_transcripts(path, agent_id);
    let (events, prompts) = super::history::events_and_prompts(session_id, shown, &subagents);
    super::tail::tail_of(&events, &prompts, events.len())
}

/// A session's conversation as events stamped with `session_id`, uncut. Read
/// whole by the app socket's methods.
///
/// `up_to_prompt_ts` is honoured for a transcript only. Rewind is out of scope
/// for an ACP session, and the panel gates it on the tier, so honouring a cut
/// nothing sends would be a branch that can only be wrong.
pub(crate) fn read_history(
    session_id: &str,
    from: &HistorySource,
    agent_id: &str,
    up_to_prompt_ts: Option<u64>,
) -> Vec<ChatEvent> {
    let path = match from {
        HistorySource::Transcript(path) => path,
        HistorySource::Log(path) => return history_from_log(session_id, path),
        HistorySource::Missing => return Vec::new(),
    };
    let turns = crate::sessions::transcript_turns(path, agent_id);
    let shown = match up_to_prompt_ts.and_then(|ts| super::history::prompt_boundary(&turns, ts)) {
        Some(at) => &turns[..at],
        None => &turns[..],
    };
    // Read whole rather than cut at the rewind boundary: a subagent is placed at
    // its own `Agent` call, so one launched after the cut simply has no call
    // left to hang on and drops out on its own.
    let subagents = crate::sessions::subagent_transcripts(path, agent_id);
    super::history::events_from_turns(session_id, shown, &subagents)
}

/// A session's whole conversation, uncut, with each prompt's timestamp and the
/// index of its first event. A mirror log records no prompts, so it has none.
pub(crate) fn read_with_prompts(
    session_id: &str,
    from: &HistorySource,
    agent_id: &str,
) -> (Vec<ChatEvent>, Vec<(u64, usize)>) {
    let path = match from {
        HistorySource::Transcript(path) => path,
        HistorySource::Log(path) => return (history_from_log(session_id, path), Vec::new()),
        HistorySource::Missing => return (Vec::new(), Vec::new()),
    };
    let turns = crate::sessions::transcript_turns(path, agent_id);
    let subagents = crate::sessions::subagent_transcripts(path, agent_id);
    super::history::events_and_prompts(session_id, &turns, &subagents)
}

static MARK_HISTORY: Mutex<PageCache> = Mutex::new(PageCache::new(2));

// The secret and verification marks read the same history on the same refresh,
// and a mid-turn transcript moves between refreshes, so the second reuses the
// first's parse while the files stand still.
fn marked_history(
    session_id: &str,
    source: &HistorySource,
    agent_id: &str,
    path: &std::path::Path,
) -> std::sync::Arc<Parsed> {
    let stamp = (
        crate::secret_watch::history_stamp(path).unwrap_or(std::time::UNIX_EPOCH),
        std::fs::metadata(path).map_or(0, |m| m.len()),
    );
    super::tail::cached(
        &MARK_HISTORY,
        &format!("{session_id}\n{}", path.display()),
        stamp,
        || {
            let (events, prompts) = read_with_prompts(session_id, source, agent_id);
            let prompts = match source {
                HistorySource::Log(log) => log_prompts(&events, log),
                _ => prompts,
            };
            Parsed { events, prompts }
        },
    )
}

// Not in `read_with_prompts`: history paging reads a log as one page, and a
// log's oldest prompts can have no time to page by.
fn log_prompts(events: &[ChatEvent], log: &std::path::Path) -> Vec<(u64, usize)> {
    let times = super::mirror::read_meta(&super::mirror::meta_of(log)).map(|m| m.prompt_times);
    super::mirror::timed_prompts(events, &times.unwrap_or_default())
}

static SECRET_TURNS: std::sync::LazyLock<Mutex<crate::secret_watch::TurnCache>> =
    std::sync::LazyLock::new(Mutex::default);

/// Each turn of a session that read or named a secret file, for the surfaces
/// that show a session without its tool calls: the sidebar row and the
/// Checkpoints timeline.
#[tauri::command]
pub async fn session_secrets(
    session_id: String,
    agent_id: String,
    cwd: Option<String>,
) -> Vec<crate::secret_watch::SecretTurn> {
    crate::exec::blocking("session_secrets", move || {
        secret_turns(&session_id, &agent_id, cwd.as_deref())
    })
    .await
}

pub(crate) fn secret_turns(
    session_id: &str,
    agent_id: &str,
    cwd: Option<&str>,
) -> Vec<crate::secret_watch::SecretTurn> {
    let source = history_source(session_id, agent_id);
    let Some(path) = source_path(&source) else {
        return Vec::new();
    };
    let (rules, settings_at) = crate::secret_watch::current();
    let stamp = (crate::secret_watch::history_stamp(&path), settings_at);
    let cache = || SECRET_TURNS.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    // The cwd is part of the answer: it resolves the relative paths.
    let key = format!("{session_id}\u{0}{}", cwd.unwrap_or_default());
    if let Some(turns) = cache().get(&key, stamp) {
        return turns;
    }
    let parsed = marked_history(session_id, &source, agent_id, &path);
    let turns =
        crate::secret_watch::secret_turns(&parsed.events, &parsed.prompts, cwd.map(std::path::Path::new), &rules);
    cache().put(&key, stamp, turns.clone());
    turns
}

fn source_path(source: &HistorySource) -> Option<std::path::PathBuf> {
    match source {
        HistorySource::Transcript(path) => Some(std::path::PathBuf::from(path)),
        HistorySource::Log(path) => Some(path.clone()),
        HistorySource::Missing => None,
    }
}

static VERIFIED_TURNS: std::sync::LazyLock<Mutex<crate::secret_watch::TurnCache<crate::verification::VerifiedTurn>>> =
    std::sync::LazyLock::new(Mutex::default);

/// Each turn of a session that changed code, with what it ran to check it, for
/// the surfaces that show a session without its tool calls: the tab, the
/// History row and the Checkpoints timeline.
#[tauri::command]
pub async fn session_verification(
    session_id: String,
    agent_id: String,
    cwd: Option<String>,
) -> Vec<crate::verification::VerifiedTurn> {
    crate::exec::blocking("session_verification", move || {
        verified_turns(&session_id, &agent_id, cwd.as_deref())
    })
    .await
}

pub(crate) fn verified_turns(
    session_id: &str,
    agent_id: &str,
    cwd: Option<&str>,
) -> Vec<crate::verification::VerifiedTurn> {
    if !crate::verification::enabled() {
        return Vec::new();
    }
    let source = history_source(session_id, agent_id);
    let Some(path) = source_path(&source) else {
        return Vec::new();
    };
    let stamp = (crate::secret_watch::history_stamp(&path), crate::settings::modified());
    let cache = || VERIFIED_TURNS.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    // The cwd picks the check list.
    let key = format!("{session_id}\u{0}{}", cwd.unwrap_or_default());
    if let Some(turns) = cache().get(&key, stamp) {
        return turns;
    }
    let parsed = marked_history(session_id, &source, agent_id, &path);
    let entries = crate::verification::entries_for(cwd.map(std::path::Path::new));
    let turns =
        crate::verification::session_turns(&parsed.events, &parsed.prompts, &entries, cwd.map(std::path::Path::new));
    cache().put(&key, stamp, turns.clone());
    turns
}

/// The main agent's last reply, for a row that summarises a session.
pub(crate) fn last_reply(session_id: &str, agent_id: &str) -> Option<String> {
    let source = history_source(session_id, agent_id);
    let path = source_path(&source)?;
    let parsed = marked_history(session_id, &source, agent_id, &path);
    crate::rpc::methods::last_assistant_text(&parsed.events)
}

/// The text of the session's first prompt, for what the task named.
pub(crate) fn first_prompt(session_id: &str, agent_id: &str) -> Option<String> {
    let source = history_source(session_id, agent_id);
    let path = source_path(&source)?;
    let parsed = marked_history(session_id, &source, agent_id, &path);
    parsed.events.iter().find_map(|event| match event {
        ChatEvent::UserMessage { blocks, .. } => Some(
            blocks
                .iter()
                .filter_map(|b| match b {
                    ContentBlock::Text { text } => Some(text.as_str()),
                    _ => None,
                })
                .collect::<Vec<_>>()
                .join("\n"),
        ),
        _ => None,
    })
}

static BLIND_TURNS: std::sync::LazyLock<Mutex<crate::secret_watch::TurnCache<crate::blind_edit::BlindTurn>>> =
    std::sync::LazyLock::new(Mutex::default);

/// Each turn of a session that edited a file it never saw, for the review inbox.
pub(crate) fn blind_turns(session_id: &str, agent_id: &str, cwd: Option<&str>) -> Vec<crate::blind_edit::BlindTurn> {
    if !crate::blind_edit::enabled() {
        return Vec::new();
    }
    let source = history_source(session_id, agent_id);
    let Some(path) = source_path(&source) else {
        return Vec::new();
    };
    let stamp = (crate::secret_watch::history_stamp(&path), crate::settings::modified());
    let cache = || BLIND_TURNS.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
    let key = format!("{session_id}\u{0}{}", cwd.unwrap_or_default());
    if let Some(turns) = cache().get(&key, stamp) {
        return turns;
    }
    let parsed = marked_history(session_id, &source, agent_id, &path);
    let turns = crate::blind_edit::blind_turns(&parsed.events, &parsed.prompts, cwd.map(std::path::PathBuf::from));
    cache().put(&key, stamp, turns.clone());
    turns
}

/// Does this agent write a transcript Tori can find on disk?
///
/// **Asked of the adapter, not of `transcript_path`.** Both answers are `None`
/// for an ACP session, but `transcript_path` is also `None` for a claude session
/// that has not written its first turn yet, and reading the ACP store for one of
/// those would be a lookup in a different agent's history. An unknown agent is
/// claude-shaped, matching what `parser_kind_for` assumes about one.
pub(crate) fn keeps_a_transcript(agent_id: &str) -> bool {
    agents::find(agent_id)
        .map(|a| matches!(a.discovery, Some(agents::Discovery::File { .. })))
        .unwrap_or(true)
}

/// The mirror log half of [`read_history`].
fn history_from_log(session_id: &str, path: &std::path::Path) -> Vec<ChatEvent> {
    let (mut events, skipped) = super::mirror::read_log(path);
    // Said out loud rather than counted and dropped. A conversation quietly
    // missing a turn looks exactly like a conversation that never had one, and
    // the panel renders a non-fatal error as a notice under the history.
    if skipped > 0 {
        events.push(ChatEvent::SessionError {
            session_id: session_id.to_string(),
            message: format!("{skipped} line(s) of this session's saved history could not be read and were skipped."),
            fatal: false,
            needs_sign_in: false,
        });
    }
    events
}

// --- mid-turn quit recovery ------------------------------------------------
//
// A turn that was running when Tori went away leaves no trace the transcript can
// be read for: the file simply stops, which is indistinguishable from a turn
// that ended normally and from one still streaming. So Tori records its own
// side - the turn it believes is open - and clears it on completion. Anything
// still marked at the next launch was interrupted.
//
// Deliberately **not** derived from the transcript tail. `classify_tail` answers
// "what was the last thing written", which a killed turn and a finished one can
// share; only the writer knows whether it ever saw the end.

#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct OpenTurn {
    pub session_id: String,
    pub turn_id: String,
}

fn open_turn_path(session_id: &str) -> PathBuf {
    crate::owned_state::config_dir()
        .join("chat-open-turn")
        .join(format!("{session_id}.json"))
}

/// Mark a turn as open, or clear the mark when it completes.
///
/// Called on every `TurnStarted`/`TurnCompleted`, so the file exists for exactly
/// as long as a turn is in flight. A crash leaves it behind, which is the whole
/// signal.
#[tauri::command]
pub async fn chat_mark_turn(session_id: String, turn_id: Option<String>) -> Result<(), String> {
    mark_turn(&session_id, turn_id)
}

/// The file half of `chat_mark_turn`, split out so it is testable without a
/// Tauri app or an async runtime.
pub(crate) fn mark_turn(session_id: &str, turn_id: Option<String>) -> Result<(), String> {
    let path = open_turn_path(session_id);
    let Some(turn_id) = turn_id else {
        // Completion. A missing file is the normal case on a second clear, so
        // absence is not an error.
        if let Err(e) = std::fs::remove_file(&path) {
            if e.kind() != std::io::ErrorKind::NotFound {
                return Err(e.to_string());
            }
        }
        return Ok(());
    };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string(&OpenTurn {
        session_id: session_id.to_string(),
        turn_id,
    })
    .map_err(|e| e.to_string())?;
    std::fs::write(&path, json).map_err(|e| e.to_string())
}

/// The turn this session was running when Tori last went away, if any.
///
/// **Consumed, not merely read**: the mark is cleared as it is reported, so the
/// interruption is announced exactly once. Left in place it would re-announce
/// on every reopen, long after the user had dealt with it.
#[tauri::command]
pub async fn chat_take_interrupted_turn(
    state: State<'_, ChatState>,
    session_id: String,
) -> Result<Option<OpenTurn>, String> {
    // Still running in the daemon, so the mark is a turn in flight, not one cut off.
    if state
        .0
        .call_as::<bool>("is_live", serde_json::json!({ "session_id": session_id }))?
    {
        return Ok(None);
    }
    Ok(take_interrupted_turn(&session_id))
}

/// The file half of `chat_take_interrupted_turn`. See `mark_turn` for why.
fn take_interrupted_turn(session_id: &str) -> Option<OpenTurn> {
    let path = open_turn_path(session_id);
    let text = std::fs::read_to_string(&path).ok()?;
    let _ = std::fs::remove_file(&path);
    serde_json::from_str::<OpenTurn>(&text).ok()
}

/// Every chat session this process still holds, by **session** id.
///
/// A webview reload keeps the backend but loses every tab, so a restore has to
/// ask what survived rather than assume. Chat and terminal answer separately
/// because they are keyed differently: this returns session ids, `pty_live_ids`
/// returns frontend tab ids, and the two sets never overlap.
#[tauri::command]
pub async fn chat_live_sessions(state: State<'_, ChatState>) -> Result<Vec<String>, String> {
    Ok(state.0.live_ids())
}

/// What the startup reap found, delivered once, when the frontend is ready to
/// show it.
///
/// A pull rather than an event: the reap runs inside Tauri's `setup`, before the
/// webview exists, so anything emitted there is emitted to nobody and the orphan
/// blocks its session id silently.
#[tauri::command]
pub async fn chat_orphans(state: State<'_, ChatState>) -> Result<Vec<Reaped>, String> {
    state.0.call_as("orphans", serde_json::json!({}))
}

/// End a `claude` child left behind by a crashed Tori, so its session id becomes
/// claimable again. Separate from `chat_close`, which only ever touches sessions
/// this process owns.
#[tauri::command]
pub async fn chat_terminate_orphan(
    state: State<'_, ChatState>,
    session_id: String,
    child_pid: u32,
    agent_id: String,
) -> Result<(), String> {
    state.0.call_as(
        "terminate_orphan",
        serde_json::json!({ "session_id": session_id, "child_pid": child_pid, "agent_id": agent_id }),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn claude_chat() -> ChatConfig {
        agents::find("claude").unwrap().chat.unwrap()
    }

    /// **Which store a session's history comes out of is the adapter's answer,
    /// not the filesystem's.** Both a codex session and a claude session that
    /// has not written its first turn resolve to no transcript path, and reading
    /// the ACP store for the second would answer one agent's history with
    /// another's.
    #[test]
    fn only_an_agent_that_keeps_no_transcript_reads_the_log() {
        assert!(keeps_a_transcript("claude"), "claude writes a transcript Tori reads");
        assert!(
            !keeps_a_transcript("codex"),
            "an ACP agent keeps its conversation itself"
        );
        assert!(!keeps_a_transcript("opencode"));
        assert!(keeps_a_transcript("not-an-agent"), "an unknown agent is claude-shaped");
    }

    /// **Only an ACP session falls back to its locator.** A claude session with
    /// no transcript on disk yet has to answer nothing rather than go looking in
    /// the ACP store, where the only thing it could find is another agent's.
    #[test]
    fn only_an_acp_session_falls_back_to_its_locator() {
        assert_eq!(prompt_count_path("no-such-session", "claude"), None);
        let acp = prompt_count_path("s-codex", "codex").expect("an ACP session has a locator");
        assert!(
            acp.ends_with("s-codex.json"),
            "resolves to the locator, not the sidecar: {acp}"
        );
    }

    /// The read path end to end: what the mirror wrote comes back as events, a
    /// torn line costs that line and says so, and an output over the cap is cut
    /// on the way out however it got into the file.
    #[test]
    fn a_log_reads_back_as_its_events_with_a_torn_line_reported() {
        use crate::chat::host::ChatHost;
        use crate::chat::model::TOOL_OUTPUT_CAP;

        let dir = std::env::temp_dir().join(format!("tori-log-read-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("s1.jsonl");

        let huge = "x".repeat(100 * 1024);
        let lines = [
            serde_json::to_string(&ChatEvent::UserMessage {
                session_id: "s1".into(),
                turn_id: "t1".into(),
                blocks: vec![ContentBlock::Text { text: "ask".into() }],
                at: None,
            })
            .unwrap(),
            "{ this line is torn".to_string(),
            serde_json::to_string(&ChatEvent::ToolCallCompleted {
                session_id: "s1".into(),
                turn_id: "t1".into(),
                tool_use_id: "c1".into(),
                status: crate::chat::model::ToolStatus::Ok,
                output: Some(huge),
                files: Vec::new(),
                duration_ms: None,
                summary: None,
                output_truncated: false,
                patch: Vec::new(),
                blind_edits: Vec::new(),
                submodules: Vec::new(),
            })
            .unwrap(),
        ];
        std::fs::write(&path, format!("{}\n", lines.join("\n"))).unwrap();

        let mut events = history_from_log("s1", &path);
        ChatHost::default().cut_outputs("s1", &mut events);

        assert!(
            matches!(events.first(), Some(ChatEvent::UserMessage { .. })),
            "the lines before the torn one survive it: {events:?}"
        );
        let cut = events.iter().find_map(|e| match e {
            ChatEvent::ToolCallCompleted {
                output,
                output_truncated,
                ..
            } => Some((output.clone(), *output_truncated)),
            _ => None,
        });
        let (output, truncated) = cut.expect("and the lines after it too");
        assert!(
            output.unwrap_or_default().len() <= TOOL_OUTPUT_CAP,
            "an over-cap output is cut on read"
        );
        assert!(truncated, "and says it was");
        assert!(
            events.iter().any(|e| matches!(
                e,
                ChatEvent::SessionError { fatal: false, message, .. } if message.contains("1 line")
            )),
            "the torn line is reported rather than silently dropped: {events:?}"
        );
    }

    /// A session that has never spoken reads as an empty conversation, not as an
    /// error. There is nothing wrong with a chat nobody has used yet.
    #[test]
    fn a_session_with_no_log_reads_as_empty() {
        let missing = std::env::temp_dir().join("tori-log-read-nothing-here.jsonl");
        let _ = std::fs::remove_file(&missing);
        assert!(history_from_log("s1", &missing).is_empty());
    }

    #[test]
    fn a_fresh_session_selects_its_own_id_and_a_resume_attaches_to_one() {
        let chat = claude_chat();
        let fresh = build_args(&chat, "abc-123", false, None, None, None, None, &[]);
        assert!(fresh.windows(2).any(|w| w == ["--session-id", "abc-123"]));
        assert!(!fresh.iter().any(|a| a == "--resume"));

        let resumed = build_args(&chat, "abc-123", true, None, None, None, None, &[]);
        assert!(resumed.windows(2).any(|w| w == ["--resume", "abc-123"]));
        assert!(!resumed.iter().any(|a| a == "--session-id"));
    }

    /// The protocol flags must lead. A selection flag ahead of them could be
    /// parsed as the value of a preceding option, and the stream would never
    /// start.
    #[test]
    fn the_stream_json_protocol_flags_come_first() {
        let args = build_args(
            &claude_chat(),
            "s1",
            false,
            None,
            Some("claude-opus-5"),
            None,
            None,
            &[],
        );
        let base = &claude_chat().base_args;
        assert_eq!(&args[..base.len()], base.as_slice());
    }

    #[test]
    fn model_mode_and_effort_all_reach_the_argv() {
        let args = build_args(
            &claude_chat(),
            "s1",
            false,
            None,
            Some("claude-opus-5"),
            Some("plan"),
            Some("high"),
            &[],
        );
        assert!(args.windows(2).any(|w| w == ["--model", "claude-opus-5"]));
        assert!(args.windows(2).any(|w| w == ["--permission-mode", "plan"]));
        assert!(args.windows(2).any(|w| w == ["--effort", "high"]));
    }

    /// Pins the exact argv measured against claude 2.1.220: forking reads the
    /// old id and *writes* the new one, and the CLI honours the id we pass.
    /// Verified live - the fork answered from the original's context, reported
    /// the id Tori chose, and the original transcript never saw the fork's turn.
    #[test]
    fn a_fork_reads_the_old_session_and_claims_the_new_one() {
        let args = build_args(&claude_chat(), "new-id", false, Some("old-id"), None, None, None, &[]);
        assert!(args.windows(2).any(|w| w == ["--resume", "old-id"]));
        assert!(args.windows(2).any(|w| w == ["--session-id", "new-id"]));
        assert!(args.iter().any(|a| a == "--fork-session"));
    }

    /// The three ways to name a session are mutually exclusive. A fork that also
    /// emitted a bare `--session-id`/`--resume` pair would be contradictory, and
    /// a resume flag left in would reuse the id the fork exists to avoid.
    #[test]
    fn naming_a_session_picks_exactly_one_form() {
        let fork = build_args(&claude_chat(), "new-id", true, Some("old-id"), None, None, None, &[]);
        // `resume: true` is ignored outright rather than layered on: a fork that
        // also resumed in place would write into the session it forked from.
        assert_eq!(fork.iter().filter(|a| *a == "--resume").count(), 1);
        assert!(fork.windows(2).all(|w| w != ["--resume", "new-id"]));

        let resumed = build_args(&claude_chat(), "s1", true, None, None, None, None, &[]);
        assert!(resumed.windows(2).any(|w| w == ["--resume", "s1"]));
        assert!(!resumed.iter().any(|a| a == "--fork-session"));
        assert!(!resumed.iter().any(|a| a == "--session-id"));

        let fresh = build_args(&claude_chat(), "s1", false, None, None, None, None, &[]);
        assert!(fresh.windows(2).any(|w| w == ["--session-id", "s1"]));
        assert!(!fresh.iter().any(|a| a == "--resume"));
    }

    /// Mid-turn quit recovery. The transcript cannot answer this: a killed turn
    /// and a finished one both just stop, so Tori records its own side.
    #[test]
    fn an_open_turn_survives_a_quit_and_is_announced_exactly_once() {
        let sid = format!("open-turn-test-{}", std::process::id());

        // Nothing recorded yet: a session that never ran reports no interruption.
        assert_eq!(take_interrupted_turn(&sid), None);

        // A turn opens, and Tori goes away before it completes.
        mark_turn(&sid, Some("turn-3".into())).unwrap();
        let found = take_interrupted_turn(&sid);
        assert_eq!(found.map(|o| o.turn_id), Some("turn-3".to_string()));

        // Consumed on read, so reopening the tab again does not re-announce a
        // turn the user has already dealt with.
        assert_eq!(take_interrupted_turn(&sid), None);

        let _ = std::fs::remove_file(open_turn_path(&sid));
    }

    #[test]
    fn a_completed_turn_leaves_nothing_to_recover() {
        let sid = format!("closed-turn-test-{}", std::process::id());

        mark_turn(&sid, Some("turn-1".into())).unwrap();
        mark_turn(&sid, None).unwrap();
        assert_eq!(take_interrupted_turn(&sid), None);

        // Clearing twice is normal (a completion after an interrupt) and is not
        // an error.
        mark_turn(&sid, None).unwrap();

        let _ = std::fs::remove_file(open_turn_path(&sid));
    }

    /// Only the newest open turn matters: a second `turnStarted` replaces the
    /// mark rather than accumulating, so recovery names the turn that was
    /// actually running.
    #[test]
    fn a_later_turn_replaces_the_recorded_one() {
        let sid = format!("replace-turn-test-{}", std::process::id());

        mark_turn(&sid, Some("turn-1".into())).unwrap();
        mark_turn(&sid, Some("turn-2".into())).unwrap();
        let found = take_interrupted_turn(&sid);
        assert_eq!(found.map(|o| o.turn_id), Some("turn-2".to_string()));

        let _ = std::fs::remove_file(open_turn_path(&sid));
    }

    #[test]
    fn a_topic_home_chat_adds_every_member_and_carries_their_rules_but_not_their_hooks() {
        use crate::topics::{create_topic_with, MemberMode, NewMember, Store};
        let tmp = std::fs::canonicalize(std::env::temp_dir()).unwrap().join(format!(
            "tori-home-spawn-{}-{}",
            std::process::id(),
            crate::owned_state::now_ms()
        ));
        let root = tmp.join("api");
        std::fs::create_dir_all(root.join(".claude")).unwrap();
        let git = |args: &[&str]| {
            assert!(std::process::Command::new("git")
                .arg("-C")
                .arg(&root)
                .args(args)
                .output()
                .unwrap()
                .status
                .success())
        };
        git(&["init", "-q"]);
        std::fs::write(
            root.join(".claude/settings.json"),
            r#"{"permissions":{"allow":["Bash(npm test)"],"deny":["Read(./.env)"]},
                "hooks":{"PreToolUse":[{"matcher":"Bash","hooks":[{"type":"command","command":"member-hook"}]}]}}"#,
        )
        .unwrap();
        let root_s = root.to_string_lossy().into_owned();
        let store = Store::at(tmp.join("topics.json"), crate::topics::no_space);
        let members = [NewMember {
            repo_path: root_s.clone(),
            mode: MemberMode::Reference,
            worktree_path: None,
        }];
        let topic = create_topic_with(&store, "X", "feat/x", None, &members, &|_| {}).unwrap();
        let home = topic.home.clone().unwrap();

        let launch = crate::topic_home::launch_for(&store, &home).expect("a home chat");
        let dirs = with_member_roots(vec!["/attachments".into()], Some(&launch));
        let args = build_args(&claude_chat(), "s1", false, None, None, None, None, &dirs);
        assert!(args.windows(2).any(|w| w == ["--add-dir", root_s.as_str()]));
        assert!(args.windows(2).any(|w| w == ["--add-dir", "/attachments"]));

        let settings = approval::settings_json_with(
            std::path::Path::new("/bin/tori"),
            std::path::Path::new("/tmp/s"),
            "tok",
            crate::rpc::mcp_allow(false),
            Some(&launch),
            None,
        );
        assert!(settings.contains("Bash(npm test)"), "{settings}");
        assert!(settings.contains(&format!("Read(/{root_s}/.env)")), "{settings}");
        assert!(!settings.contains("member-hook"), "{settings}");

        // A Topic chat started in a member's own folder before homes existed
        // resumes there as a plain chat.
        assert_eq!(crate::topic_home::launch_for(&store, &root_s), None);
        std::fs::remove_dir_all(&tmp).ok();
    }

    #[test]
    fn each_extra_directory_gets_its_own_flag() {
        let args = build_args(
            &claude_chat(),
            "s1",
            false,
            None,
            None,
            None,
            None,
            &["/a".to_string(), "/b".to_string()],
        );
        assert!(args.windows(2).any(|w| w == ["--add-dir", "/a"]));
        assert!(args.windows(2).any(|w| w == ["--add-dir", "/b"]));
        assert_eq!(args.iter().filter(|a| *a == "--add-dir").count(), 2);
    }

    /// **No pick, no flag**, which is the rule that actually matters here: a
    /// session nobody chose a model for starts on the CLI's own default rather
    /// than on one Tori asserted.
    ///
    /// What this test used to say was that an *undeclared* model was dropped,
    /// back when `[[chat.models]]` was a list and `model_args_for` gated on it.
    /// That gate is gone with the list: a hand-maintained table deciding what
    /// the user may run meant a model the CLI offered but the TOML had not
    /// caught up with produced no `--model` and silently ran something else.
    /// Which models exist is the catalogue's answer now, and the frontend drops
    /// a stored pick the catalogue does not offer (`restoredPicks`) before it
    /// can reach here.
    #[test]
    fn no_model_asked_for_means_no_model_flag() {
        let args = build_args(&claude_chat(), "s1", false, None, None, None, None, &[]);
        assert!(!args.iter().any(|a| a == "--model"));

        // And an id that no TOML mentions now reaches the argv, because the
        // catalogue it came from is what vouched for it.
        let args = build_args(
            &claude_chat(),
            "s1",
            false,
            None,
            Some("some-new-model"),
            None,
            None,
            &[],
        );
        assert!(args.windows(2).any(|w| w == ["--model", "some-new-model"]));
    }

    /// **A mode is not treated like a model, on purpose.**
    ///
    /// Both would be safe to omit, in that the CLI would fall back to its own
    /// default either way. The difference is that a mode is a claim about what
    /// the agent may do *without asking*, and the picker shows one: omitting it
    /// silently leaves the session on a default while the control still
    /// displays the mode that was dropped, which is the one disagreement here
    /// that could matter. So an unresolvable mode resolves to the adapter's
    /// declared default and is asserted explicitly, and `chat_spawn` says so.
    #[test]
    fn an_undeclared_mode_downgrades_to_the_adapters_default_rather_than_vanishing() {
        let args = build_args(&claude_chat(), "s1", false, None, None, Some("no-such-mode"), None, &[]);
        assert!(
            args.windows(2).any(|w| w == ["--permission-mode", "default"]),
            "expected the adapter's declared default in {args:?}"
        );
        assert!(
            !args.iter().any(|a| a == "no-such-mode"),
            "the unresolvable mode must not reach the child"
        );
    }

    /// No pick stays no flag: Tori asserting a mode nobody chose would be a
    /// different session from the one the CLI would have started.
    #[test]
    fn no_mode_at_all_passes_no_mode_flag() {
        let args = build_args(&claude_chat(), "s1", false, None, None, None, None, &[]);
        assert!(!args.iter().any(|a| a == "--permission-mode"));
    }

    /// A fresh session is whatever the caller said, and "nothing" is the
    /// default account rather than a refusal.
    #[test]
    fn a_session_with_no_transcript_keeps_the_callers_profile() {
        assert_eq!(resolve_profile(None, None).unwrap(), "default");
        assert_eq!(resolve_profile(Some("default"), None).unwrap(), "default");
        // A chat killed before its first turn wrote a file: nothing on disk to
        // ask, so the tab is the only thing that knows which account it is on.
        assert_eq!(resolve_profile(Some("globex"), None).unwrap(), "globex");
    }

    /// The root that holds the transcript is the account, so a caller that
    /// forgot to pass one still resumes into the right home.
    #[test]
    fn a_resume_takes_its_profile_from_the_matched_root() {
        assert_eq!(resolve_profile(None, Some("globex")).unwrap(), "globex");
        assert_eq!(resolve_profile(Some("globex"), Some("globex")).unwrap(), "globex");
    }

    /// The failure this rule exists for: a caller naming a different account is
    /// refused, rather than resuming somebody else's session in the wrong home.
    #[test]
    fn a_resume_naming_a_different_account_is_refused() {
        let err = resolve_profile(Some("default"), Some("globex")).unwrap_err();
        assert!(
            err.contains("globex"),
            "the error names the account the session is actually in: {err}"
        );
        assert!(resolve_profile(Some("globex"), Some("default")).is_err());
    }

    /// `chat_spawn` needs a Tauri `State` to run, so the flag's survival is
    /// asserted on the value it returns instead.
    ///
    /// A contested grant is the whole output of the external-session check: the
    /// session is also being resumed by a `claude` we do not control, so its
    /// transcript can end up recording a conversation that never happened. The
    /// first draft of `chat_spawn` computed that correctly and then returned a
    /// freshly built `Granted { contested: false }`, detecting the hazard and
    /// saying nothing. This pins that the flag is carried, not rebuilt.
    #[test]
    fn a_contested_grant_survives_into_the_spawn_result() {
        let result = SpawnResult {
            ownership: ClaimOutcome::Granted { contested: true },
            spawned: Some(Spawned::Started),
            profile_id: Some("globex".into()),
            untrusted: false,
        };
        let json = serde_json::to_value(&result).unwrap();
        assert_eq!(json["ownership"]["type"], "granted");
        assert_eq!(
            json["ownership"]["contested"], true,
            "the warning must reach the frontend"
        );
    }

    /// The resolved profile is what the tab has to store: a resume passing
    /// `None` runs under the transcript's account, and a tab that kept its own
    /// `null` would file that session's quota readings under no account at all.
    #[test]
    fn the_resolved_profile_reaches_the_frontend() {
        let resolved = resolve_profile(None, Some("globex")).unwrap();
        let result = SpawnResult {
            ownership: ClaimOutcome::Granted { contested: false },
            spawned: Some(Spawned::Started),
            profile_id: Some(resolved),
            untrusted: false,
        };
        assert_eq!(serde_json::to_value(&result).unwrap()["profileId"], "globex");
    }

    /// A refusal is a normal answer, not an error, so the frontend can focus the
    /// holding tab rather than parse a string.
    #[test]
    fn a_refusal_is_reported_as_a_value_with_nothing_spawned() {
        let result = SpawnResult {
            ownership: ClaimOutcome::HeldByOther {
                surface: Surface::PtyAgent,
                tab_id: "pty-1".into(),
            },
            spawned: None,
            profile_id: None,
            untrusted: false,
        };
        let json = serde_json::to_value(&result).unwrap();
        assert_eq!(json["ownership"]["type"], "heldByOther");
        assert_eq!(json["ownership"]["tabId"], "pty-1");
        assert!(json["spawned"].is_null());
        // Nothing was started, so there is no account of record to report.
        assert!(json["profileId"].is_null());
    }

    /// **The whole of what shipping an ACP agent costs**: a TOML naming the
    /// transport, and the launch it composes.
    ///
    /// Pinned end to end from the bundled adapter rather than from a fixture,
    /// because the claim [[adr_agent_breadth]] rests on is that this file is
    /// all there was. Every arg template an ACP adapter leaves empty is asserted
    /// empty here: a stray `--session-id` would be sent to an agent that mints
    /// its own ids in-protocol and would fail at spawn, on a path no unit test
    /// of the transport would reach.
    #[test]
    fn the_bundled_opencode_adapter_composes_its_whole_launch_and_gets_an_acp_transport() {
        let adapter = agents::find("opencode").expect("opencode ships bundled");
        let chat = adapter.chat.as_ref().expect("with a chat transport");
        assert_eq!(chat.transport, ChatTransport::Acp);
        // Defaulted from `[launch] program`, not restated in `[chat]`.
        assert_eq!(chat.program, "opencode");

        let args = build_args(chat, "tori-minted-id", false, None, None, None, None, &[]);
        assert_eq!(args, vec!["acp"], "the launch is `opencode acp` and nothing else");

        // A resume composes the same command: reopening is `session/load` inside
        // the protocol, so there is no second command line for it.
        let resumed = build_args(chat, "tori-minted-id", true, None, None, None, None, &[]);
        assert_eq!(resumed, vec!["acp"]);

        // And a model choice does not become a flag, because the switch is a
        // request. A `model_args` template here would silently win over it.
        let with_model = build_args(
            chat,
            "s",
            false,
            None,
            Some("github-copilot/claude-sonnet-4.6"),
            None,
            None,
            &[],
        );
        assert_eq!(with_model, vec!["acp"]);

        let t = make_transport(
            chat.transport,
            "s1",
            "opencode",
            chat.acp.clone(),
            Vec::new(),
            false,
            None,
            ModePin::default(),
        );
        assert!(t.child_pid().is_none(), "a transport is inert until started");
    }

    #[test]
    fn the_claude_transport_is_what_the_factory_builds_for_the_bundled_adapter() {
        let chat = claude_chat();
        assert_eq!(chat.transport, ChatTransport::ClaudeStreamJson);
        let t = make_transport(
            chat.transport,
            "s1",
            "claude",
            Default::default(),
            chat.effort_extras.clone(),
            false,
            None,
            ModePin::default(),
        );
        assert!(t.child_pid().is_none(), "a transport is inert until started");
    }

    #[test]
    fn a_side_chat_is_held_in_plan_and_never_runs_in_the_background() {
        assert_eq!(side_mode("claude", false), Ok(ReadOnly::Flag("plan")));
        assert!(side_mode("claude", true).is_err());
        assert!(side_mode("opencode", false).is_err());
    }
}

#[cfg(test)]
mod tail_tests {
    use super::*;

    fn transcript(name: &str, turns: usize) -> PathBuf {
        let path = std::env::temp_dir().join(format!("tori-tail-{}-{name}.jsonl", std::process::id()));
        let mut out = String::new();
        for i in 0..turns {
            for (role, text, at) in [
                ("user", format!("p {i}"), 2 * i),
                ("assistant", format!("r {i}"), 2 * i + 1),
            ] {
                out += &serde_json::json!({
                    "type": role,
                    "uuid": format!("00000000-0000-4000-8000-{:012}", 2 * i + usize::from(role == "assistant")),
                    "timestamp": format!("2026-01-01T{:02}:{:02}:{:02}.000Z", at / 3600, at / 60 % 60, at % 60),
                    "message": { "role": role, "content": [{ "type": "text", "text": text }] },
                })
                .to_string();
                out.push('\n');
            }
        }
        std::fs::write(&path, out).unwrap();
        path
    }

    fn last_text(events: &[ChatEvent]) -> Option<&str> {
        events.iter().rev().find_map(|e| match e {
            ChatEvent::TextDelta { text, .. } => Some(text.as_str()),
            _ => None,
        })
    }

    #[test]
    fn a_rewound_tail_ends_at_the_rewind_point() {
        let path = transcript("rewound", 100);
        let from = HistorySource::Transcript(path.to_str().unwrap().to_string());
        let whole = read_tail("s", &from, "claude", None);
        assert_eq!(last_text(&whole.events), Some("r 99"));

        let turns = crate::sessions::transcript_turns(path.to_str().unwrap(), "claude");
        let turn_80 = turns[160].ts;
        let rewound = read_tail("s", &from, "claude", Some(turn_80));
        assert_eq!(last_text(&rewound.events), Some("r 79"));
        assert!(
            rewound.cursor.is_some(),
            "the rewound history is still long enough to cut"
        );
        assert!(rewound.events.len() <= super::super::tail::TAIL_ROWS);
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn a_fork_pages_the_transcript_it_forked_from() {
        let path = transcript("fork", 100);
        let from = HistorySource::Transcript(path.to_str().unwrap().to_string());
        let cache = Mutex::new(PageCache::new(3));
        let open = read_tail("fork", &from, "claude", None);
        let page = read_page("fork", &from, "claude", &open.cursor.unwrap(), &cache).expect("a page");
        assert!(page
            .events
            .iter()
            .all(|e| serde_json::to_value(e).unwrap()["sessionId"] == "fork"));
        assert_eq!(
            last_text(&page.events).map(|t| t.to_string()),
            Some(format!("r {}", 100 - 1 - open.events.len() / 2))
        );
        std::fs::remove_file(path).ok();
    }

    fn edited_then_checked(name: &str, between: usize) -> PathBuf {
        let path = std::env::temp_dir().join(format!("tori-tail-{}-{name}.jsonl", std::process::id()));
        let mut at = 0;
        let mut line = |out: &mut String, value: serde_json::Value| {
            let mut value = value;
            value["timestamp"] = format!("2026-01-01T{:02}:{:02}:{:02}.000Z", at / 3600, at / 60 % 60, at % 60).into();
            at += 1;
            *out += &value.to_string();
            out.push('\n');
        };
        let tool = |out: &mut String,
                    line: &mut dyn FnMut(&mut String, serde_json::Value),
                    id: &str,
                    name: &str,
                    input: serde_json::Value| {
            line(
                out,
                serde_json::json!({ "type": "assistant", "message": { "content": [{ "type": "tool_use", "id": id, "name": name, "input": input }] } }),
            );
            line(
                out,
                serde_json::json!({ "type": "user", "message": { "role": "user", "content": [{ "type": "tool_result", "tool_use_id": id, "content": "ok" }] } }),
            );
        };
        let mut out = String::new();
        line(
            &mut out,
            serde_json::json!({ "type": "user", "message": { "role": "user", "content": "write it" } }),
        );
        tool(
            &mut out,
            &mut line,
            "toolu_w",
            "Write",
            serde_json::json!({ "file_path": "/w/a.rs", "content": "x" }),
        );
        for i in 0..between {
            line(
                &mut out,
                serde_json::json!({ "type": "user", "message": { "role": "user", "content": format!("p {i}") } }),
            );
            line(
                &mut out,
                serde_json::json!({ "type": "assistant", "message": { "content": [{ "type": "text", "text": format!("r {i}") }] } }),
            );
        }
        line(
            &mut out,
            serde_json::json!({ "type": "user", "message": { "role": "user", "content": "test it" } }),
        );
        tool(
            &mut out,
            &mut line,
            "toolu_t",
            "Bash",
            serde_json::json!({ "command": "cargo test" }),
        );
        std::fs::write(&path, out).unwrap();
        path
    }

    fn first_verdict(events: &[ChatEvent]) -> Option<(crate::chat::model::Verdict, bool)> {
        events.iter().find_map(|e| match e {
            ChatEvent::TurnVerification {
                verdict, settled_later, ..
            } => Some((*verdict, *settled_later)),
            _ => None,
        })
    }

    #[test]
    fn a_forks_earliest_page_carries_the_settle_from_its_tail() {
        let path = edited_then_checked("fork-settle", 100);
        let from = HistorySource::Transcript(path.to_str().unwrap().to_string());
        let cache = Mutex::new(PageCache::new(3));
        let mut cursor = read_tail("fork", &from, "claude", None).cursor;
        let mut earliest = None;
        while let Some(c) = cursor {
            let mut page = read_page("fork", &from, "claude", &c, &cache).expect("a page");
            let whole = page.whole.take().expect("the parse it was cut from");
            crate::verification::mark_page(&mut page.events, &whole.events, None, true);
            cursor = page.cursor;
            earliest = Some(page.events);
        }
        let earliest = earliest.expect("the history pages");
        assert!(earliest
            .iter()
            .all(|e| serde_json::to_value(e).unwrap()["sessionId"] == "fork"));
        assert_eq!(
            first_verdict(&earliest),
            Some((crate::chat::model::Verdict::Verified, true))
        );
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn a_rewound_tail_ignores_a_check_after_the_cut() {
        let path = edited_then_checked("rewound-settle", 2);
        let from = HistorySource::Transcript(path.to_str().unwrap().to_string());
        let turns = crate::sessions::transcript_turns(path.to_str().unwrap(), "claude");
        let last_prompt = turns.iter().rev().find(|t| t.role == "user").map(|t| t.ts);
        let mut tail = read_tail("s", &from, "claude", last_prompt);
        crate::verification::mark_history(&mut tail.events, None, true);
        assert_eq!(
            first_verdict(&tail.events),
            Some((crate::chat::model::Verdict::Unverified, false))
        );

        let mut whole = read_tail("s", &from, "claude", None);
        crate::verification::mark_history(&mut whole.events, None, true);
        assert_eq!(
            first_verdict(&whole.events),
            Some((crate::chat::model::Verdict::Verified, true))
        );
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn opening_a_chat_caches_nothing() {
        let path = transcript("open", 100);
        let from = HistorySource::Transcript(path.to_str().unwrap().to_string());
        read_tail("s", &from, "claude", None);
        assert_eq!(PAGES.lock().unwrap().len(), 0);
        std::fs::remove_file(path).ok();
    }

    #[test]
    fn a_session_with_no_transcript_yet_opens_empty() {
        let tail = read_tail("s", &HistorySource::Missing, "claude", None);
        assert!(tail.events.is_empty());
        assert_eq!(tail.cursor, None);
    }
}

#[cfg(test)]
mod secret_tests {
    use super::*;
    use crate::secret_watch::{secret_turns, Rules, SecretStrength};

    /// The foreground-subagent session, copied so its calls can be rewritten:
    /// `main` swaps the `Agent` call's tool and input, `sub` does the same to
    /// the subagent's own `Write`.
    fn session(name: &str, main: Option<(&str, serde_json::Value)>, sub: Option<(&str, serde_json::Value)>) -> String {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../dev/fixtures/sessions");
        let dir = std::env::temp_dir().join(format!("tori-secret-{}-{name}", std::process::id()));
        let subagents = dir.join("s1/subagents");
        std::fs::create_dir_all(&subagents).unwrap();
        let rewrite = |text: String, swap: &Option<(&str, serde_json::Value)>| -> String {
            let Some((tool, input)) = swap else { return text };
            text.lines()
                .map(|line| {
                    let Ok(mut v) = serde_json::from_str::<serde_json::Value>(line) else {
                        return line.to_string();
                    };
                    if let Some(blocks) = v["message"]["content"].as_array_mut() {
                        for b in blocks.iter_mut().filter(|b| b["type"] == "tool_use") {
                            b["name"] = serde_json::json!(tool);
                            b["input"] = input.clone();
                        }
                    }
                    v.to_string()
                })
                .collect::<Vec<_>>()
                .join("\n")
        };
        let main_text = std::fs::read_to_string(fixtures.join("subagent-foreground.jsonl")).unwrap();
        std::fs::write(dir.join("s1.jsonl"), rewrite(main_text, &main)).unwrap();
        let src = fixtures.join("subagent-foreground/subagents");
        for entry in std::fs::read_dir(&src).unwrap().flatten() {
            let text = std::fs::read_to_string(entry.path()).unwrap();
            let is_transcript = entry.path().extension().is_some_and(|e| e == "jsonl");
            let text = if is_transcript { rewrite(text, &sub) } else { text };
            std::fs::write(subagents.join(entry.file_name()), text).unwrap();
        }
        dir.join("s1.jsonl").to_string_lossy().into_owned()
    }

    fn turns_of(path: &str) -> Vec<crate::secret_watch::SecretTurn> {
        let (events, prompts) = read_with_prompts("s1", &HistorySource::Transcript(path.into()), "claude");
        let rules = Rules::new(PathBuf::from("/Users/dev"), &[]);
        secret_turns(&events, &prompts, Some(std::path::Path::new("/Users/dev/proj")), &rules)
    }

    #[test]
    fn a_terminal_sessions_cat_of_a_secret_is_its_turns() {
        let dir = std::env::temp_dir().join(format!("tori-secret-cat-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let env = dir.join(".env").to_string_lossy().into_owned();
        std::fs::write(&env, "x").unwrap();
        let path = session(
            "main",
            Some(("Bash", serde_json::json!({ "command": format!("cat {env}") }))),
            None,
        );
        let turns = turns_of(&path);
        assert_eq!(turns.len(), 1, "{turns:?}");
        assert!(turns[0].prompt_ts.is_some(), "anchored on its prompt");
        assert_eq!(turns[0].paths, vec![env]);
        assert_eq!(turns[0].strength, SecretStrength::Named);
    }

    #[test]
    fn a_subagents_secret_read_belongs_to_the_turn_that_launched_it() {
        let read = serde_json::json!({ "file_path": "/Users/dev/proj/.env" });
        let path = session("sub", None, Some(("Read", read)));
        let turns = turns_of(&path);
        assert_eq!(turns.len(), 1, "{turns:?}");
        assert_eq!(
            turns[0].prompt_ts,
            crate::sessions::parse_rfc3339_secs("2026-08-13T22:12:26.301Z")
        );
        assert_eq!(turns[0].paths, vec!["/Users/dev/proj/.env".to_string()]);
        assert_eq!(turns[0].strength, SecretStrength::Read);
    }

    #[test]
    fn a_session_that_touched_no_secret_has_no_turns() {
        assert!(turns_of(&session("none", None, None)).is_empty());
    }
}

#[cfg(test)]
mod verification_tests {
    use super::*;
    use crate::chat::model::Verdict;

    fn session(name: &str, extra: &[serde_json::Value]) -> String {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../dev/fixtures/sessions");
        let dir = std::env::temp_dir().join(format!("tori-verification-{}-{name}", std::process::id()));
        let subagents = dir.join("s1/subagents");
        std::fs::create_dir_all(&subagents).unwrap();
        std::fs::copy(fixtures.join("subagent-foreground.jsonl"), dir.join("s1.jsonl")).unwrap();
        for entry in std::fs::read_dir(fixtures.join("subagent-foreground/subagents"))
            .unwrap()
            .flatten()
        {
            // The fixture's `.txt` write is a doc, and a doc edit is not code.
            let mut text = std::fs::read_to_string(entry.path())
                .unwrap()
                .replace("sub-made.txt", "sub-made.rs");
            if entry.path().extension().is_some_and(|e| e == "jsonl") {
                for line in extra {
                    text = format!("{}\n{line}\n", text.trim_end());
                }
            }
            std::fs::write(subagents.join(entry.file_name()), text).unwrap();
        }
        dir.join("s1.jsonl").to_string_lossy().into_owned()
    }

    fn bash(command: &str, error: bool, output: &str) -> [serde_json::Value; 2] {
        [
            serde_json::json!({
                "type": "assistant",
                "timestamp": "2026-08-13T22:12:33.000Z",
                "message": { "content": [{ "type": "tool_use", "id": "toolu_check", "name": "Bash", "input": { "command": command } }] },
            }),
            serde_json::json!({
                "type": "user",
                "timestamp": "2026-08-13T22:12:33.500Z",
                "message": { "role": "user", "content": [{ "type": "tool_result", "tool_use_id": "toolu_check", "content": output, "is_error": error }] },
            }),
        ]
    }

    fn turns_of(path: &str) -> Vec<crate::verification::VerifiedTurn> {
        let (events, prompts) = read_with_prompts("s1", &HistorySource::Transcript(path.into()), "claude");
        crate::verification::session_turns(&events, &prompts, &crate::verification::entries_for(None), None)
    }

    #[test]
    fn a_subagents_edit_and_check_belong_to_the_turn_that_launched_it() {
        let launched = crate::sessions::parse_rfc3339_secs("2026-08-13T22:12:26.301Z");

        let turns = turns_of(&session("edit", &[]));
        assert_eq!(turns.len(), 1, "{turns:?}");
        assert_eq!(turns[0].prompt_ts, launched);
        assert_eq!(turns[0].verdict, Verdict::Unverified, "its write was never checked");

        let turns = turns_of(&session("pass", &bash("cargo test", false, "ok")));
        assert_eq!(turns[0].verdict, Verdict::Verified);
        assert_eq!(turns[0].checks[0].exit_code, Some(0));

        let turns = turns_of(&session("fail", &bash("cargo test", true, "Exit code 101\nfailed")));
        assert_eq!(turns[0].verdict, Verdict::Failed);
        assert_eq!(turns[0].checks[0].exit_code, Some(101));
    }

    #[test]
    fn a_log_without_prompts_groups_by_turn_id() {
        use crate::chat::model::{ToolKind, ToolStatus};
        let started = |id: &str, turn: &str, kind: ToolKind, input: serde_json::Value| ChatEvent::ToolCallStarted {
            session_id: "s1".into(),
            turn_id: turn.into(),
            tool_use_id: id.into(),
            name: "Bash".into(),
            input,
            kind,
            locations: Vec::new(),
            title: None,
            secret: None,
        };
        let done = |id: &str, turn: &str| ChatEvent::ToolCallCompleted {
            session_id: "s1".into(),
            turn_id: turn.into(),
            tool_use_id: id.into(),
            status: ToolStatus::Ok,
            output: Some(String::new()),
            files: Vec::new(),
            duration_ms: None,
            summary: None,
            output_truncated: false,
            patch: Vec::new(),
            blind_edits: Vec::new(),
            submodules: Vec::new(),
        };
        let events = vec![
            started("e1", "t1", ToolKind::Edit, serde_json::Value::Null),
            done("e1", "t1"),
            started("e2", "t2", ToolKind::Edit, serde_json::Value::Null),
            done("e2", "t2"),
            started(
                "c2",
                "t2",
                ToolKind::Execute,
                serde_json::json!({ "command": "cargo test" }),
            ),
            done("c2", "t2"),
        ];
        let turns = crate::verification::session_turns(&events, &[], &crate::verification::entries_for(None), None);
        let verdicts: Vec<_> = turns
            .iter()
            .map(|t| (t.prompt_ts, t.verdict, t.settled_later))
            .collect();
        assert_eq!(
            verdicts,
            vec![(None, Verdict::Verified, true), (None, Verdict::Verified, false)],
            "t2's check settles t1"
        );
    }

    #[test]
    fn a_worktree_session_is_checked_against_its_projects_list() {
        let (events, prompts) = read_with_prompts(
            "s1",
            &HistorySource::Transcript(session("project", &bash("just ci", false, "ok"))),
            "claude",
        );
        let verdict =
            |entries: &[Vec<String>]| crate::verification::session_turns(&events, &prompts, entries, None)[0].verdict;
        assert_eq!(verdict(&crate::verification::entries_for(None)), Verdict::Unverified);

        let commands = std::collections::HashMap::from([("/work/app".to_string(), vec!["just ci".to_string()])]);
        let worktree = crate::verification::entries_in(&commands, std::path::Path::new("/work/app/.tori/worktrees/x"));
        assert_eq!(verdict(&worktree), Verdict::Verified);
    }
}
