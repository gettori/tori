//! The process-wide chat session host.
//!
//! Structurally this is [`crate::pty`]'s session map with a different payload:
//! a map keyed by session id, each entry owning a child, a swappable sink and a
//! generation counter, so a remount re-subscribes instead of restarting. Copying
//! that shape rather than inventing one keeps the two hosts' lifecycles legible
//! side by side, and the idempotent-spawn behaviour is already proven there.
//!
//! What is *not* copied is death handling. A PTY tab can leave a dead shell on
//! screen and that is fine, even useful. A chat session that dies has to say so
//! and let go of its session id, or the id stays unclaimable until Tori
//! restarts. So the host wraps every caller's emit closure in one of its own,
//! and a fatal event flowing through that wrapper is what drops the map entry
//! and releases the ownership claim - one path, whether the child died on its
//! own, was killed, or failed to start.

use std::collections::{HashMap, HashSet, VecDeque};
use std::sync::{Arc, Mutex};

use super::approval::{self, CaptureServer};
use super::mirror::Mirror;
use super::model::{
    cap_output, ChatCommand, ChatConfigKind, ChatConfigValue, ChatEvent, ChatModeInfo, ChatModelInfo, ChatQuestion,
    ContentBlock, PermissionDecision, PermissionMode, PermissionScope, PlanItem, QuestionAnswer,
};
use super::ownership::Registry;
use super::pacing::{monotonic_clock, Pacer, HIDDEN_RELEASE_MS};
use super::pulse::{changes_status, Pulses};
use super::side::ModeStep;
use super::snapshot::SnapshotCache;
use super::transport::{emit, new_sink, AgentTransport, Emit, Sink, StartSpec};
use crate::rpc::events::{session_event, EndReason, Place, TurnBy};

/// What a spawn call actually did, so a caller can tell a fresh session from a
/// re-subscribe without inspecting the map itself.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Spawned {
    Started,
    Rewired,
}

struct Entry {
    /// What the *transport* emits into. Fixed for the session's life: its
    /// closure hands every event to the pacer and nothing else, so there is
    /// nothing here for a remount to swap.
    sink: Sink,
    /// What the *UI* is listening on, which is the slot a remount replaces. The
    /// pacer holds the same handle and releases into it.
    listener: Sink,
    pacer: Arc<Pacer>,
    transport: Arc<Mutex<Box<dyn AgentTransport>>>,
    tab_id: String,
    cwd: String,
    /// Bumped on every re-subscribe. Not used for routing (the listener swap
    /// does that); it exists so a late callback from a previous subscription
    /// can be recognised as stale rather than acted on.
    generation: u64,
    /// The session's own event log, for a transport whose conversation Tori
    /// cannot otherwise read back. `None` for one that writes a transcript of
    /// its own, which is the whole of what such a session pays for this.
    ///
    /// Owned here rather than by the `wrap` closure, because a rewire builds a
    /// new closure: a mirror living in the closure would be created a second
    /// time on every remount, and the two handles would double every turn.
    mirror: Option<Arc<Mirror>>,
}

type Sessions = Arc<Mutex<HashMap<String, Entry>>>;

/// Where session events go: the app socket's hub once it is up.
pub type Publish = Arc<dyn Fn(&str, serde_json::Value) + Send + Sync>;

pub type OnBeat = Arc<dyn Fn() + Send + Sync>;
pub type OnTurn = Arc<dyn Fn(&str, &str, u64, Option<f64>) + Send + Sync>;

// A question or permission waits on the user, so its silence is not a stall.
fn is_progress(event: &ChatEvent) -> bool {
    matches!(
        event,
        ChatEvent::TurnStarted { .. }
            | ChatEvent::TurnCompleted { .. }
            | ChatEvent::TextDelta { .. }
            | ChatEvent::ThinkingDelta { .. }
            | ChatEvent::ToolCallStarted { .. }
            | ChatEvent::ToolCallProgress { .. }
            | ChatEvent::ToolCallCompleted { .. }
            | ChatEvent::FileEdit { .. }
            | ChatEvent::SubagentStarted { .. }
            | ChatEvent::SubagentCall { .. }
            | ChatEvent::SubagentUpdate { .. }
            | ChatEvent::PlanUpdate { .. }
    )
}

/// Says `started` and `ended` exactly once each, in that order.
///
/// Gated on a map of its own rather than on the session map, because the map
/// does not order them: `spawn` inserts only after `transport.start`, so a
/// child that dies at once has its fatal event through `wrap` before there is
/// an entry to remove.
#[derive(Default, Clone)]
struct Lifecycle {
    publish: Arc<std::sync::OnceLock<Publish>>,
    announced: Arc<Mutex<HashMap<String, Place>>>,
    // Who sent the turn about to start. A steer into a running turn starts
    // none, so only a send leaves one, and a turn's end clears it.
    origins: Arc<Mutex<HashMap<String, TurnBy>>>,
    // The turn each session is in, for events Tori raises on a session's
    // behalf: one stamped with a turn the panel has not seen opens a phantom.
    open: Arc<Mutex<HashMap<String, String>>>,
    // Until its `SessionStarted`, what a session emits is its conversation
    // handed back (an ACP load or reload), not new work, so it is not announced.
    replaying: Arc<Mutex<HashSet<String>>>,
    pulses: Arc<Mutex<Pulses>>,
    on_beat: Arc<std::sync::OnceLock<OnBeat>>,
    on_waiting: Arc<std::sync::OnceLock<OnBeat>>,
    on_turn: Arc<std::sync::OnceLock<OnTurn>>,
}

impl Lifecycle {
    fn started(&self, id: &str, agent: &str, cwd: &str) {
        match lock(&self.announced).entry(id.to_string()) {
            std::collections::hash_map::Entry::Occupied(_) => return,
            std::collections::hash_map::Entry::Vacant(slot) => slot.insert(Place::default()),
        };
        self.expect_replay(id);
        lock(&self.pulses).get(id);
        let Some(publish) = self.publish.get() else { return };
        let place = Place::of(cwd);
        if let Some(held) = lock(&self.announced).get_mut(id) {
            *held = place.clone();
        }
        publish(
            id,
            session_event("session.started", id, &place, serde_json::json!({ "agent": agent })),
        );
    }

    fn note(&self, id: &str, kind: &str, fields: serde_json::Value) {
        let Some(publish) = self.publish.get() else { return };
        let Some(place) = lock(&self.announced).get(id).cloned() else {
            return;
        };
        publish(id, session_event(kind, id, &place, fields));
    }

    fn expect_replay(&self, id: &str) {
        lock(&self.replaying).insert(id.to_string());
    }

    fn replaying(&self, id: &str) -> bool {
        lock(&self.replaying).contains(id)
    }

    fn beat(&self) {
        if let Some(beat) = self.on_beat.get() {
            beat();
        }
    }

    fn waited(&self) {
        if let Some(waited) = self.on_waiting.get() {
            waited();
        }
    }

    fn observe(&self, id: &str, event: &ChatEvent) {
        if !self.replaying(id) || matches!(event, ChatEvent::SessionReady { .. } | ChatEvent::SessionStarted { .. }) {
            lock(&self.pulses).get(id).fold(event);
        }
        if changes_status(event) {
            self.beat();
        }
        if matches!(event, ChatEvent::SessionStarted { .. }) {
            lock(&self.replaying).remove(id);
            return;
        }
        if lock(&self.replaying).contains(id) {
            return;
        }
        if is_progress(event) {
            crate::rpc::watcher_touch(id);
        }
        match event {
            ChatEvent::RateLimit { .. } => crate::rpc::rate_limit_heard(id, event),
            ChatEvent::TurnStarted {
                turn_id,
                agent_initiated,
                ..
            } => {
                lock(&self.open).insert(id.to_string(), turn_id.clone());
                let pending = lock(&self.origins).remove(id);
                let by = if *agent_initiated {
                    TurnBy::Agent
                } else {
                    pending.unwrap_or(TurnBy::User)
                };
                self.note(
                    id,
                    "session.turn_started",
                    serde_json::json!({ "turn_id": turn_id, "by": by }),
                );
            }
            ChatEvent::TurnCompleted {
                turn_id,
                outcome,
                usage,
                cost_usd,
                ..
            } => {
                lock(&self.origins).remove(id);
                lock(&self.open).remove(id);
                if let Some(folder) = lock(&self.announced).get(id).and_then(|p| p.folder.clone()) {
                    if let Some(on_turn) = self.on_turn.get() {
                        on_turn(&folder, id, usage.total(), *cost_usd);
                    }
                    crate::radar::committed(&folder);
                }
                self.note(
                    id,
                    "session.turn_ended",
                    serde_json::json!({ "turn_id": turn_id, "outcome": outcome }),
                );
            }
            ChatEvent::Compacted { trigger, .. } => {
                self.note(id, "session.compacted", serde_json::json!({ "trigger": trigger }))
            }
            ChatEvent::QuestionRequest {
                tool_use_id,
                request_id,
                questions,
                ..
            } => {
                self.note(
                    id,
                    "session.question",
                    serde_json::json!({ "tool_use_id": tool_use_id, "request_id": request_id, "questions": questions }),
                );
            }
            ChatEvent::PermissionRequest {
                tool_use_id,
                request_id,
                tool_name,
                input,
                ..
            } => {
                let detail = permission_detail(input);
                self.note(
                    id,
                    "session.permission",
                    serde_json::json!({
                        "tool_use_id": tool_use_id,
                        "request_id": request_id,
                        "tool_name": tool_name,
                        "detail": detail,
                    }),
                );
            }
            _ => {}
        }
    }

    fn ended(&self, id: &str, reason: EndReason) {
        crate::rpc::revoke(&crate::rpc::auth::Caller::Chat(id.to_string()));
        super::side::forget(id);
        lock(&self.origins).remove(id);
        lock(&self.open).remove(id);
        lock(&self.replaying).remove(id);
        lock(&self.pulses).forget(id);
        self.beat();
        let Some(place) = lock(&self.announced).remove(id) else {
            return;
        };
        if let Some(publish) = self.publish.get() {
            publish(
                id,
                session_event("session.ended", id, &place, serde_json::json!({ "reason": reason })),
            );
        }
    }
}

// What a permission is about, in a line. Never the whole input: a Write
// carries the file it is about to write.
fn permission_detail(input: &serde_json::Value) -> Option<String> {
    const LONGEST: usize = 200;
    let text = ["command", "file_path", "path", "url", "pattern"]
        .iter()
        .find_map(|key| input[key].as_str())?;
    Some(text.chars().take(LONGEST).collect())
}

/// A native question or permission prompt a session is blocked on, keyed by
/// its `tool_use_id`, so `session.answer` can reach it without the tab.
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Waiting {
    Question {
        id: String,
        #[serde(skip)]
        request_id: String,
        #[serde(skip)]
        agent_id: Option<String>,
        questions: Vec<ChatQuestion>,
    },
    Permission {
        id: String,
        #[serde(skip)]
        request_id: String,
        #[serde(skip)]
        agent_id: Option<String>,
        tool: String,
        detail: Option<String>,
    },
}

impl Waiting {
    pub fn id(&self) -> &str {
        match self {
            Waiting::Question { id, .. } | Waiting::Permission { id, .. } => id,
        }
    }

    fn by_subagent(&self) -> bool {
        match self {
            Waiting::Question { agent_id, .. } | Waiting::Permission { agent_id, .. } => agent_id.is_some(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct WaitingPermission {
    pub session: String,
    pub cwd: String,
    pub agent: String,
    pub event: ChatEvent,
}

// Each prompt with the event that raised it, for a view that attaches after it was asked.
type WaitingMap = Arc<Mutex<HashMap<String, Vec<(Waiting, ChatEvent)>>>>;

// A background subagent outlives its parent's turn, and so can its prompt.
fn permissions_in(list: Option<&Vec<(Waiting, ChatEvent)>>) -> usize {
    list.map_or(0, |list| {
        list.iter()
            .filter(|(w, _)| matches!(w, Waiting::Permission { .. }))
            .count()
    })
}

// Whether the permission prompts this session waits on changed.
fn track_waiting(waiting: &WaitingMap, id: &str, event: &ChatEvent) -> bool {
    let mut waiting = lock(waiting);
    let before = permissions_in(waiting.get(id));
    match event {
        ChatEvent::QuestionRequest {
            tool_use_id,
            request_id,
            agent_id,
            questions,
            ..
        } => {
            let asked = Waiting::Question {
                id: tool_use_id.clone(),
                request_id: request_id.clone(),
                agent_id: agent_id.clone(),
                questions: questions.clone(),
            };
            waiting.entry(id.to_string()).or_default().push((asked, event.clone()));
        }
        ChatEvent::PermissionRequest {
            tool_use_id,
            request_id,
            agent_id,
            tool_name,
            input,
            ..
        } => {
            let asked = Waiting::Permission {
                id: tool_use_id.clone(),
                request_id: request_id.clone(),
                agent_id: agent_id.clone(),
                tool: tool_name.clone(),
                detail: permission_detail(input),
            };
            waiting.entry(id.to_string()).or_default().push((asked, event.clone()));
        }
        ChatEvent::ToolCallCompleted { tool_use_id, .. } => {
            if let Some(list) = waiting.get_mut(id) {
                list.retain(|(w, _)| w.id() != tool_use_id);
            }
        }
        ChatEvent::TurnCompleted { .. } => {
            if let Some(list) = waiting.get_mut(id) {
                list.retain(|(w, _)| w.by_subagent());
            }
        }
        _ => {}
    }
    permissions_in(waiting.get(id)) != before
}

fn answer_to(question: &ChatQuestion, answer: &str) -> QuestionAnswer {
    let pick = question
        .options
        .iter()
        .find(|o| o.label.eq_ignore_ascii_case(answer.trim()));
    QuestionAnswer {
        question: question.question.clone(),
        picks: pick.map(|o| vec![o.label.clone()]).unwrap_or_default(),
        free_text: pick.is_none().then(|| answer.to_string()),
    }
}

/// The frames that say what a session *is*, kept so a re-subscribe can be told.
///
/// A webview reload leaves the child running and the process untouched, so
/// `spawn` rewires rather than starting anything - but the new tab's store is
/// empty and these two frames were delivered once, to a subscriber that no
/// longer exists. Without them the panel has a live session it does not know is
/// open: `connectionHealth` reads neither `started` nor `ready` and reports
/// "Connecting" for as long as the tab is open.
///
/// Only these two. Everything else is conversation, and where a transport has a
/// transcript that is what `chat_history` is for.
#[derive(Default, Clone)]
struct Identity {
    ready: Option<ChatEvent>,
    started: Option<ChatEvent>,
    confirmed_model: Option<String>,
    confirmed_mode: Option<PermissionMode>,
}

/// What a live session runs on and could switch to. An empty catalogue means
/// the handshake carried none, and the adapter's table stands in.
#[derive(Debug, Default, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct Levers {
    pub model: Option<String>,
    pub mode: Option<PermissionMode>,
    pub models: Vec<ChatModelInfo>,
    pub modes: Vec<ChatModeInfo>,
}

impl Identity {
    /// Ready first, matching the order a transport emits them: it reports a
    /// child that answered before it reports a session that opened.
    ///
    /// `started` is withheld when the transport is about to replay the
    /// conversation, because `SessionStarted` is what a consumer reads as the
    /// end of a replay. Sending it up front would close the window before the
    /// conversation arrived, and every replayed turn would read as live work.
    /// The transport emits its own once the replay is done.
    fn frames(&self, replay_coming: bool) -> Vec<ChatEvent> {
        let started = if replay_coming { None } else { self.started.clone() };
        [self.ready.clone(), started].into_iter().flatten().collect()
    }

    /// Whether this frame is one of the two, and keeping it if so. The check is
    /// on the hot path for every event, so it costs a discriminant compare and
    /// takes no lock for the frames it does not want.
    fn keep(&mut self, event: &ChatEvent) -> bool {
        match event {
            ChatEvent::SessionReady { .. } => self.ready = Some(event.clone()),
            ChatEvent::SessionStarted {
                model, permission_mode, ..
            } => {
                (self.confirmed_model, self.confirmed_mode) = (Some(model.clone()), Some(permission_mode.clone()));
                self.started = Some(event.clone());
            }
            ChatEvent::TurnStarted {
                model, permission_mode, ..
            } => {
                (self.confirmed_model, self.confirmed_mode) = (Some(model.clone()), Some(permission_mode.clone()));
            }
            _ => return false,
        }
        true
    }

    fn levers(&self) -> Levers {
        let catalogues = |event: &Option<ChatEvent>| match event {
            Some(ChatEvent::SessionReady { models, modes, .. } | ChatEvent::SessionStarted { models, modes, .. }) => {
                (models.clone(), modes.clone())
            }
            _ => Default::default(),
        };
        let (ready_models, ready_modes) = catalogues(&self.ready);
        let (models, modes) = catalogues(&self.started);
        Levers {
            model: self.confirmed_model.clone(),
            mode: self.confirmed_mode.clone(),
            models: if models.is_empty() { ready_models } else { models },
            modes: if modes.is_empty() { ready_modes } else { modes },
        }
    }
}

/// One session's full tool outputs, keyed by `tool_use_id` and bounded.
///
/// The point of the whole cache is that a card's output is **retained but not
/// resident**: what rides the event and sits in the store is a capped extract,
/// and the rest waits here until a user opens the card and asks for it. Bounded
/// for the same reason [`SnapshotCache`] is, except the entries here are not
/// tiny: an output over the cap is by definition large, so the bound is what
/// keeps a session that catted a hundred files from holding all hundred.
///
/// Oldest-first eviction, since the newest cards are the ones on screen. An
/// evicted id reads back as `None`, which the card renders as the extract it
/// already has.
#[derive(Debug, Default)]
pub struct OutputCache {
    entries: HashMap<String, String>,
    /// Insertion order, so eviction is oldest-first rather than whatever the
    /// map's iteration order happens to be.
    order: VecDeque<String>,
    cap: usize,
    /// Calls whose output must reach the UI whole, so the cut never runs for
    /// them at all.
    ///
    /// Learned from [`ChatEvent::QuestionRequest`] rather than from a tool
    /// name: a question's "output" is the answer record Tori itself produced,
    /// and it lands on a question row that has no card and therefore no way to
    /// ask for the rest. Keying on Tori's own event instead of on
    /// `AskUserQuestion` keeps the host out of one agent's vocabulary and gives
    /// any agent that asks a question through Tori the same treatment.
    whole: HashSet<String>,
}

impl OutputCache {
    pub fn new(cap: usize) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            cap: cap.max(1),
            whole: HashSet::new(),
        }
    }

    /// Mark a call's output as one that must never be cut.
    pub fn keep_whole(&mut self, tool_use_id: &str) {
        self.whole.insert(tool_use_id.to_string());
    }

    /// Cut an output down to what an event should carry, keeping the rest here.
    ///
    /// Returns the text to send and whether it was cut. Nothing is stored for
    /// an output that fits: the cache would then hold a copy of what the store
    /// already has, and evicting it would push out an entry that is actually
    /// needed.
    pub fn take(&mut self, tool_use_id: &str, output: String) -> (String, bool) {
        if self.whole.contains(tool_use_id) {
            return (output, false);
        }
        let Some(cut) = cap_output(&output) else {
            return (output, false);
        };
        if self.entries.insert(tool_use_id.to_string(), output).is_none() {
            self.order.push_back(tool_use_id.to_string());
        }
        while self.order.len() > self.cap {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            }
        }
        (cut, true)
    }

    /// The full output for a tool call, or `None` if it was never over the cap
    /// or has been evicted.
    ///
    /// `None` is a normal answer, not an error, the same way
    /// [`SnapshotCache::get`]'s is: the card keeps showing the extract it
    /// already has.
    pub fn get(&self, tool_use_id: &str) -> Option<&String> {
        self.entries.get(tool_use_id)
    }

    /// Test-only, like `SnapshotCache::len`: the product asks about one call at
    /// a time.
    #[cfg(test)]
    pub fn len(&self) -> usize {
        self.entries.len()
    }
}

fn is_identity(event: &ChatEvent) -> bool {
    matches!(
        event,
        ChatEvent::SessionReady { .. } | ChatEvent::SessionStarted { .. } | ChatEvent::TurnStarted { .. }
    )
}

/// The approval and snapshot machinery for one session.
///
/// Held beside the session rather than inside the transport: the transport
/// drives the agent's stdin, while this rides the agent's *hook*, and the
/// two only meet at the session id. Keeping them separate is also what lets a
/// second agent reuse the bridge unchanged if its own hook mechanism matches.
pub struct SessionBridge {
    pub server: Arc<CaptureServer>,
    pub snapshots: Arc<Mutex<SnapshotCache>>,
    session_id: String,
}

impl SessionBridge {
    pub fn new(server: Arc<CaptureServer>, snapshots: Arc<Mutex<SnapshotCache>>, session_id: &str) -> Self {
        Self {
            server,
            snapshots,
            session_id: session_id.to_string(),
        }
    }

    /// Stop capturing for this session.
    pub fn teardown(&self) {
        self.server.shutdown();
        // The settings file holds this session's socket path and token, for a
        // socket that no longer exists. Nothing should be able to read it back.
        let _ = std::fs::remove_file(approval::settings_path(&self.session_id));
    }
}

/// How many oversized outputs one session keeps. Small on purpose: every entry
/// is over [`crate::chat::model::TOOL_OUTPUT_CAP`] by definition, so this is a
/// cap on megabytes, not on rows, and the cards a user actually opens are the
/// recent ones.
pub const OUTPUT_CACHE_CAP: usize = 16;

/// The host. One per app, managed as Tauri state by `lib.rs`.
#[derive(Default)]
pub struct ChatHost {
    sessions: Sessions,
    pub registry: Arc<Registry>,
    /// One per live session, installed by `chat_spawn` once its socket exists.
    bridges: Arc<Mutex<HashMap<String, SessionBridge>>>,
    /// Kept beside the sessions rather than inside `Entry`, so recording one
    /// takes the identity lock and never the map's: an event passes through
    /// while `spawn` may be holding the map, and the two must not meet.
    identity: Arc<Mutex<HashMap<String, Identity>>>,
    /// The full text of tool outputs too large to ride their event, one cache
    /// per session. Beside the sessions for the same reason `identity` is, and
    /// written from the same place: the sink wrapper, which every live event
    /// passes through exactly once.
    outputs: Arc<Mutex<HashMap<String, OutputCache>>>,
    waiting: WaitingMap,
    lifecycle: Lifecycle,
    /// What Tori has to tell an idle session, carried on the user's next turn
    /// rather than starting a turn of its own that the agent would answer.
    notes: Arc<Mutex<HashMap<String, Vec<ContentBlock>>>>,
    /// Which files each session has seen, for marking an edit made without
    /// reading. Outlives a rewire, since a reload replays into the same one.
    blind: Arc<Mutex<HashMap<String, crate::blind_edit::Tracker>>>,
    /// Each session's turns in progress, for marking what a turn that changed
    /// code ran to check it. Outlives a rewire for the same reason.
    verify: Arc<Mutex<HashMap<String, crate::verification::Tracker>>>,
    /// Per session behind its own lock, since it runs git and must not hold up
    /// every other session.
    submodules: Arc<Mutex<HashMap<String, Arc<Mutex<crate::submodule::Tracker>>>>>,
    /// Folders handed to a session while it ran. They live in the child's
    /// settings, not its argv, so a restart has to be given them again.
    granted: Arc<Mutex<HashMap<String, Vec<String>>>>,
}

pub use super::client::ChatState;

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> {
    match m.lock() {
        Ok(g) => g,
        // A panicked holder must not wedge every future chat command; the map
        // and the transports behind it stay structurally valid either way.
        Err(e) => e.into_inner(),
    }
}

// The panel draws a note as Tori's row only when it stands alone in a message.
fn split_user_notes(event: ChatEvent) -> Vec<ChatEvent> {
    use super::model::ref_from_note;
    use crate::rpc::events::split_notes;
    let ChatEvent::UserMessage {
        session_id,
        turn_id,
        blocks,
        at,
    } = event
    else {
        return vec![event];
    };
    let message = |blocks| ChatEvent::UserMessage {
        session_id: session_id.clone(),
        turn_id: turn_id.clone(),
        blocks,
        at,
    };
    let mut out = Vec::new();
    let mut refs = Vec::new();
    let mut rest = blocks.into_iter().peekable();
    while let Some(ContentBlock::Text { text }) = rest.peek() {
        let (notes, after) = split_notes(text);
        if notes.is_empty() {
            break;
        }
        for n in notes {
            match ref_from_note(n) {
                Some(r) => refs.push(r),
                None => out.push(message(vec![ContentBlock::Text { text: n.to_string() }])),
            }
        }
        let after = after.to_string();
        rest.next();
        if !after.is_empty() {
            let tail: Vec<ContentBlock> = refs
                .into_iter()
                .chain(std::iter::once(ContentBlock::Text { text: after }))
                .chain(rest)
                .collect();
            out.push(message(tail));
            return out;
        }
    }
    let tail: Vec<ContentBlock> = refs.into_iter().chain(rest).collect();
    if !tail.is_empty() || out.is_empty() {
        out.push(message(tail));
    }
    out
}

// What a side chat's lock does with one of its events.
enum SideHold {
    Pass,
    // An ask, denied before anyone sees it.
    Swallow,
    // A mode other than the read-only one: the session is closed with this.
    End(Box<ChatEvent>),
}

fn hold_side(sessions: &Sessions, id: &str, event: &ChatEvent) -> SideHold {
    let transport = || lock(sessions).get(id).map(|e| e.transport.clone());
    match event {
        ChatEvent::PermissionRequest {
            tool_use_id,
            request_id,
            ..
        } => {
            let Some(transport) = transport() else {
                return SideHold::Pass;
            };
            let (tool_use_id, request_id, session) = (tool_use_id.clone(), request_id.clone(), id.to_string());
            // This runs inside the transport's own event callback, which may
            // hold what an answer needs.
            std::thread::spawn(move || {
                let denied = lock(&transport).respond_permission(
                    &tool_use_id,
                    &request_id,
                    PermissionDecision::Deny,
                    PermissionScope::Once,
                    Some(super::side::REFUSED),
                );
                if let Err(e) = denied {
                    eprintln!("tori: side chat {session} could not deny {tool_use_id}: {e}");
                }
            });
            SideHold::Swallow
        }
        ChatEvent::SessionStarted { permission_mode, .. } | ChatEvent::TurnStarted { permission_mode, .. }
            if super::side::left_lock(id, permission_mode) =>
        {
            close_side(transport(), id, &left(permission_mode.as_str()))
        }
        ChatEvent::ConfigOptions { options, .. } => {
            let mode = options
                .iter()
                .find(|o| o.category == "mode")
                .and_then(|o| match &o.kind {
                    ChatConfigKind::Select { current, .. } => Some((o.id.clone(), current.as_str())),
                    _ => None,
                });
            match super::side::on_mode_option(id, mode.as_ref().map(|(_, current)| *current)) {
                ModeStep::Hold => SideHold::Pass,
                ModeStep::Left(now) => close_side(transport(), id, &left(&now)),
                ModeStep::Unheld => close_side(transport(), id, NO_READ_ONLY),
                ModeStep::Set(held) => {
                    let (Some((option, _)), Some((transport, sink))) = (
                        mode,
                        lock(sessions).get(id).map(|e| (e.transport.clone(), e.sink.clone())),
                    ) else {
                        return SideHold::Pass;
                    };
                    let session = id.to_string();
                    std::thread::spawn(move || {
                        let set = lock(&transport).set_config_option(&option, &ChatConfigValue::Value(held.into()));
                        if let Err(e) = set {
                            if let SideHold::End(ended) =
                                close_side(Some(transport), &session, &format!("{NO_READ_ONLY} ({e})"))
                            {
                                emit(&sink, *ended);
                            }
                        }
                    });
                    SideHold::Pass
                }
            }
        }
        ChatEvent::ModeRefused { mode, .. } => close_side(transport(), id, &left(mode.as_str())),
        _ => SideHold::Pass,
    }
}

const NO_READ_ONLY: &str = "This side chat could not be held to read-only mode, so it was closed.";

fn left(mode: &str) -> String {
    format!("This side chat left read-only mode ({mode}), so it was closed.")
}

fn close_side(transport: Option<Arc<Mutex<Box<dyn AgentTransport>>>>, id: &str, message: &str) -> SideHold {
    if let Some(transport) = transport {
        let session = id.to_string();
        std::thread::spawn(move || {
            if let Err(e) = lock(&transport).close() {
                eprintln!("tori: side chat {session} could not be closed: {e}");
            }
        });
    }
    SideHold::End(Box::new(ChatEvent::SessionError {
        session_id: id.to_string(),
        message: message.to_string(),
        fatal: true,
        needs_sign_in: false,
    }))
}

// A replay hands back turns from before the fork, in the parent's modes; only
// the session's own start and its current options are live.
fn live_event(lifecycle: &Lifecycle, id: &str, event: &ChatEvent) -> bool {
    !lifecycle.replaying(id)
        || matches!(
            event,
            ChatEvent::SessionStarted { .. } | ChatEvent::ConfigOptions { .. }
        )
}

fn refuse_side_allow(session_id: &str, decision: PermissionDecision) -> Result<(), String> {
    if decision != PermissionDecision::Deny && super::side::is_side(session_id) {
        return Err(super::side::REFUSED.to_string());
    }
    Ok(())
}

/// Is this event the end of a session's life?
///
/// A non-fatal `SessionError` is deliberately not: a single unparseable stdout
/// line is worth surfacing but not worth tearing a working session down over.
fn ends_session(event: &ChatEvent) -> bool {
    matches!(
        event,
        ChatEvent::SessionEnded { .. } | ChatEvent::SessionError { fatal: true, .. }
    )
}

impl ChatHost {
    /// Test-only: a host whose registry persists to `path` rather than the real
    /// `chat-claims.json`, so a test run cannot drop a live session's claim out
    /// from under a running Tori.
    #[cfg(test)]
    fn at(path: std::path::PathBuf) -> Self {
        Self {
            sessions: Sessions::default(),
            registry: Arc::new(Registry::at(path)),
            bridges: Arc::default(),
            identity: Arc::default(),
            outputs: Arc::default(),
            waiting: Arc::default(),
            lifecycle: Lifecycle::default(),
            notes: Arc::default(),
            blind: Arc::default(),
            verify: Arc::default(),
            submodules: Arc::default(),
            granted: Arc::default(),
        }
    }

    /// Publish an event about a live session, in its envelope. Nothing for a
    /// session this host never started.
    pub fn publish(&self, session_id: &str, kind: &str, fields: serde_json::Value) {
        self.lifecycle.note(session_id, kind, fields);
    }

    pub fn set_plan(&self, session_id: &str, items: Vec<PlanItem>) -> Result<(), String> {
        let Some(turn_id) = self.open_turn(session_id) else {
            return Err(format!(
                "session {session_id} is not in a turn, so its plan card has no turn to belong to"
            ));
        };
        (self.emitter())(
            session_id,
            ChatEvent::PlanUpdate {
                session_id: session_id.to_string(),
                turn_id,
                items,
            },
        );
        Ok(())
    }

    fn open_turn(&self, session_id: &str) -> Option<String> {
        lock(&self.lifecycle.open).get(session_id).cloned()
    }

    /// Set once, when the app socket comes up. A host with none publishes nothing.
    pub fn set_publisher(&self, publish: Publish) {
        let _ = self.lifecycle.publish.set(publish);
    }

    /// Attach a session's capture bridge, once `chat_spawn` has bound its
    /// socket. Separate from `spawn` because the socket has to exist *before*
    /// the child is launched - its path goes into the `--settings` payload the
    /// child is started with.
    pub fn install_bridge(&self, session_id: &str, bridge: SessionBridge) {
        if let Some(previous) = lock(&self.bridges).insert(session_id.to_string(), bridge) {
            previous.teardown();
        }
    }

    /// A sender that can reach any live session's sink later.
    ///
    /// Closures built before a session exists cannot capture its sink; they
    /// capture this instead and resolve the sink at emit time. An event for a
    /// session that has since gone is dropped, which is correct: there is no
    /// longer a transcript for it to belong to.
    pub fn emitter(&self) -> impl Fn(&str, ChatEvent) + Send + Sync + 'static {
        let sessions = self.sessions.clone();
        move |session_id, event| {
            let sink = lock(&sessions).get(session_id).map(|e| e.sink.clone());
            if let Some(sink) = sink {
                emit(&sink, event);
            }
        }
    }

    /// Mark a replayed conversation's secret reads the way a live one's are
    /// marked in `wrap`, against the settings as they are now. A live session's
    /// own folder wins over the caller's, which may be a fork's.
    pub fn mark_secrets(&self, session_id: &str, cwd: Option<String>, events: &mut [ChatEvent]) {
        let cwd = lock(&self.sessions)
            .get(session_id)
            .map(|e| e.cwd.clone())
            .or(cwd)
            .map(std::path::PathBuf::from);
        let rules = crate::secret_watch::current().0;
        for event in events {
            crate::secret_watch::annotate(event, cwd.as_deref(), &rules);
        }
    }

    /// Mark a replayed conversation's blind edits the way `wrap` marks a live
    /// one's, from the whole history in order and against the setting as it is
    /// now, so a mark the log carries is dropped when it is switched off.
    pub fn mark_blind_edits(&self, session_id: &str, cwd: Option<String>, events: &mut [ChatEvent]) {
        let cwd = lock(&self.sessions)
            .get(session_id)
            .map(|e| e.cwd.clone())
            .or(cwd)
            .map(std::path::PathBuf::from);
        let mut tracker = crate::blind_edit::Tracker::new(cwd);
        let on = crate::blind_edit::enabled();
        for event in events {
            let marks = tracker.observe(event);
            if let ChatEvent::ToolCallCompleted { blind_edits, .. } = event {
                *blind_edits = if on { marks } else { Vec::new() };
            }
        }
    }

    /// Mark a replayed conversation's turns with what each ran to check the
    /// code it changed, the way `wrap` marks a live one's, against the check
    /// list and the setting as they are now.
    pub fn mark_verification(&self, session_id: &str, cwd: Option<String>, events: &mut Vec<ChatEvent>) {
        let live = lock(&self.sessions).get(session_id).map(|e| e.cwd.clone());
        let resumed = live.is_some();
        let cwd = live.or(cwd).map(std::path::PathBuf::from);
        let open = crate::verification::mark_history(events, cwd.as_deref(), crate::verification::enabled());
        // A resumed claude session does not replay through `wrap`, so its
        // tracker would not know the turns a later check can settle.
        if resumed {
            lock(&self.verify)
                .entry(session_id.to_string())
                .or_insert_with(|| crate::verification::Tracker::new(cwd.as_deref()))
                .seed(open);
        }
    }

    /// Mark one page of a history read whole, so its turns carry what a check
    /// on a later page settled them to.
    pub fn mark_verification_page(
        &self,
        session_id: &str,
        cwd: Option<String>,
        page: &mut Vec<ChatEvent>,
        whole: &[ChatEvent],
    ) {
        let cwd = lock(&self.sessions)
            .get(session_id)
            .map(|e| e.cwd.clone())
            .or(cwd)
            .map(std::path::PathBuf::from);
        crate::verification::mark_page(page, whole, cwd.as_deref(), crate::verification::enabled());
    }

    /// This session's snapshot cache, for a card the user expanded.
    pub fn snapshots(&self, session_id: &str) -> Option<Arc<Mutex<SnapshotCache>>> {
        lock(&self.bridges).get(session_id).map(|b| b.snapshots.clone())
    }

    /// Cut a replayed conversation's outputs the way a live one's are cut.
    ///
    /// Replay does not pass through the sink wrapper: `chat_history` returns its
    /// events straight to the caller. So the cut happens here instead, through
    /// the same cache, and a backfilled card can fetch its remainder exactly
    /// like a live one. Without this the replayed card would offer a button
    /// that could only ever fail.
    ///
    /// **Only for a session the host knows.** History can be read for a session
    /// that is never spawned, and storing for one of those would leave a cache
    /// per browsed conversation with nothing to ever drop it. Those still get
    /// their outputs cut, and their cards say the rest is not held, which is
    /// true.
    pub fn cut_outputs(&self, session_id: &str, events: &mut [ChatEvent]) {
        let live = lock(&self.sessions).contains_key(session_id);
        let mut outputs = lock(&self.outputs);
        for event in events {
            let ChatEvent::ToolCallCompleted {
                tool_use_id,
                output,
                output_truncated,
                ..
            } = event
            else {
                continue;
            };
            let Some(text) = output.take() else { continue };
            if live {
                let (cut, truncated) = outputs
                    .entry(session_id.to_string())
                    .or_insert_with(|| OutputCache::new(OUTPUT_CACHE_CAP))
                    .take(tool_use_id, text);
                *output = Some(cut);
                *output_truncated = truncated;
            } else {
                match cap_output(&text) {
                    Some(cut) => {
                        *output = Some(cut);
                        *output_truncated = true;
                    }
                    None => *output = Some(text),
                }
            }
        }
    }

    /// The full output of one tool call, for a card that asked for the rest.
    ///
    /// `None` for a session with no cache, an output that was never cut, and
    /// one that has been evicted. The caller cannot tell those apart and does
    /// not need to: all three mean "show what you already have".
    pub fn tool_output(&self, session_id: &str, tool_use_id: &str) -> Option<String> {
        lock(&self.outputs).get(session_id)?.get(tool_use_id).cloned()
    }

    /// Answer a tool call the agent is asking about.
    ///
    /// **Only the transport can take this.** There used to be a second waiter -
    /// Tori's own `PreToolUse` gate, blocking on a socket with its own request-id
    /// space - and this routed between them. That gate is gone: the agent is
    /// the only thing that asks, so an id the transport disclaims belongs to
    /// nobody, and saying so is better than resolving it somewhere that would
    /// swallow it.
    pub fn answer_permission(
        &self,
        session_id: &str,
        tool_use_id: &str,
        request_id: &str,
        decision: PermissionDecision,
        scope: PermissionScope,
        reason: Option<&str>,
    ) -> Result<(), String> {
        refuse_side_allow(session_id, decision)?;
        let transport = lock(&self.sessions).get(session_id).map(|e| e.transport.clone());
        let Some(transport) = transport else {
            return Err(format!("no live session {session_id}"));
        };
        // A `false` here means nothing is waiting on that id: the question timed
        // out, or its turn ended, and the click arrived after. Deliberately not
        // an error - the race is routine, and an error toast for it would report
        // a fault where there is only a stale button.
        let _ = lock(&transport).respond_permission(tool_use_id, request_id, decision, scope, reason)?;
        self.forget_waiting(session_id, tool_use_id);
        Ok(())
    }

    /// Deliver a question's answers to whichever transport is blocked on it.
    ///
    /// **Returns the routing answer rather than swallowing it**, unlike
    /// [`Self::answer_permission`]. A permission that nobody owns is a stale
    /// button and routine; a question that nobody owns means a form was filled
    /// in and went nowhere, which the caller has to be able to see.
    pub fn answer_question(
        &self,
        session_id: &str,
        tool_use_id: &str,
        request_id: &str,
        answers: &[QuestionAnswer],
    ) -> Result<bool, String> {
        let transport = lock(&self.sessions).get(session_id).map(|e| e.transport.clone());
        let Some(transport) = transport else {
            return Err(format!("no live session {session_id}"));
        };
        let landed = lock(&transport).respond_question(tool_use_id, request_id, answers)?;
        self.forget_waiting(session_id, tool_use_id);
        Ok(landed)
    }

    /// The native questions and permission prompts a session is blocked on.
    pub fn waiting(&self, session_id: &str) -> Vec<Waiting> {
        lock(&self.waiting)
            .get(session_id)
            .into_iter()
            .flatten()
            .map(|(w, _)| w.clone())
            .collect()
    }

    /// The events that raised what a session is still waiting on. A view that
    /// attached after they went out has them only from history, without the
    /// request id that makes them answerable.
    pub fn waiting_events(&self, session_id: &str) -> Vec<ChatEvent> {
        lock(&self.waiting)
            .get(session_id)
            .into_iter()
            .flatten()
            .map(|(_, e)| e.clone())
            .collect()
    }

    fn forget_waiting(&self, session_id: &str, id: &str) {
        let forgot = lock(&self.waiting).get_mut(session_id).is_some_and(|list| {
            let before = permissions_in(Some(list));
            list.retain(|(w, _)| w.id() != id);
            permissions_in(Some(list)) != before
        });
        if forgot {
            self.lifecycle.waited();
        }
        self.lifecycle.beat();
    }

    pub fn set_on_beat(&self, beat: OnBeat) {
        let _ = self.lifecycle.on_beat.set(beat);
    }

    pub fn set_on_waiting(&self, waited: OnBeat) {
        let _ = self.lifecycle.on_waiting.set(waited);
    }

    pub fn set_on_turn(&self, turn: OnTurn) {
        let _ = self.lifecycle.on_turn.set(turn);
    }

    pub fn waiting_permissions(&self) -> Vec<WaitingPermission> {
        let places: HashMap<String, String> = lock(&self.sessions)
            .iter()
            .map(|(id, entry)| (id.clone(), entry.cwd.clone()))
            .collect();
        let asked: Vec<(String, ChatEvent)> = lock(&self.waiting)
            .iter()
            .flat_map(|(session, list)| {
                list.iter()
                    .filter(|(w, _)| matches!(w, Waiting::Permission { .. }))
                    .map(move |(_, event)| (session.clone(), event.clone()))
            })
            .collect();
        asked
            .into_iter()
            .filter_map(|(session, event)| {
                Some(WaitingPermission {
                    cwd: places.get(&session)?.clone(),
                    agent: self.registry.agent_of(&session).unwrap_or_default(),
                    session,
                    event,
                })
            })
            .collect()
    }

    /// Every live chat as the daemon composes its dot.
    pub fn beats(&self) -> Vec<super::pulse::Beat> {
        let live = self.live_sessions();
        let waiting = lock(&self.waiting);
        let pulses = lock(&self.lifecycle.pulses);
        live.into_iter()
            .map(|(session, cwd)| {
                let asked = waiting.get(&session).map(Vec::as_slice).unwrap_or_default();
                let pulse = pulses.peek(&session);
                super::pulse::Beat {
                    approval: asked.iter().any(|(w, _)| matches!(w, Waiting::Permission { .. })),
                    question: asked.iter().any(|(w, _)| matches!(w, Waiting::Question { .. })),
                    running: pulse.is_some_and(|p| p.running()),
                    background: pulse.is_some_and(|p| p.background()),
                    connected: pulse.is_some_and(|p| p.is_connected()),
                    done_at: pulse.map_or(0, |p| p.done_at()),
                    session,
                    cwd,
                }
            })
            .collect()
    }

    /// Answer what a session is waiting on from outside its tab: `allow` or
    /// `deny` for a permission, one answer per question for a question.
    ///
    /// An id nothing waits on is an error, unlike a stale click in the tab: the
    /// caller answered on someone's behalf and has to know it went nowhere.
    pub fn settle(&self, session_id: &str, id: &str, answers: &[String]) -> Result<(), String> {
        let gone = || format!("{id} is already answered or gone");
        let waiting = self
            .waiting(session_id)
            .into_iter()
            .find(|w| w.id() == id)
            .ok_or_else(gone)?;
        let landed = match waiting {
            Waiting::Permission { .. } => {
                let decision = match answers {
                    [one] if one.eq_ignore_ascii_case("allow") => PermissionDecision::Allow,
                    [one] if one.eq_ignore_ascii_case("deny") => PermissionDecision::Deny,
                    _ => return Err(format!("{id} is a permission: answer allow or deny")),
                };
                self.settle_permission(session_id, id, decision, PermissionScope::Once)?
            }
            Waiting::Question {
                request_id, questions, ..
            } => {
                if answers.len() != questions.len() {
                    return Err(format!(
                        "{id} asks {} questions: answer each, in order",
                        questions.len()
                    ));
                }
                let answers: Vec<QuestionAnswer> =
                    questions.iter().zip(answers).map(|(q, a)| answer_to(q, a)).collect();
                self.answer_question(session_id, id, &request_id, &answers)?
            }
        };
        if landed {
            Ok(())
        } else {
            Err(gone())
        }
    }

    /// `Ok(false)` when nothing waits on `id` any more; `Err` only when the
    /// answer could not be delivered.
    pub fn settle_permission(
        &self,
        session_id: &str,
        id: &str,
        decision: PermissionDecision,
        scope: PermissionScope,
    ) -> Result<bool, String> {
        refuse_side_allow(session_id, decision)?;
        let request_id = self.waiting(session_id).into_iter().find_map(|w| match w {
            Waiting::Permission {
                id: asked, request_id, ..
            } if asked == id => Some(request_id),
            _ => None,
        });
        let transport = lock(&self.sessions).get(session_id).map(|e| e.transport.clone());
        let (Some(request_id), Some(transport)) = (request_id, transport) else {
            return Ok(false);
        };
        let landed = lock(&transport).respond_permission(id, &request_id, decision, scope, None)?;
        self.forget_waiting(session_id, id);
        Ok(landed)
    }

    /// Tear a session's bridge down.
    fn drop_bridge(&self, session_id: &str) {
        if let Some(bridge) = lock(&self.bridges).remove(session_id) {
            bridge.teardown();
        }
    }

    /// Start a session, or re-subscribe an existing one.
    ///
    /// A second call for a live id **rewires the sink and returns without
    /// touching the child**, which is what makes a tab remount free. `make` is
    /// consumed only on the spawning path, so a caller can observe that no
    /// second process was created.
    ///
    /// `mirror` is the caller's decision about whether this session keeps a log
    /// of its own, and it is read **only on the spawning path**: a rewire keeps
    /// the mirror the entry already owns and drops whatever it was handed, so a
    /// remount cannot open a second handle on one file.
    pub fn spawn(
        &self,
        session_id: &str,
        tab_id: &str,
        emit: Emit,
        spec: StartSpec,
        mirror: Option<Arc<Mirror>>,
        make: impl FnOnce() -> Box<dyn AgentTransport>,
    ) -> Result<Spawned, String> {
        // Taken under the map's lock, used outside it: a listener is a caller's
        // closure, and what it does on the way out is not this host's business
        // to hold a lock across.
        let rewired = {
            let mut guard = lock(&self.sessions);
            guard.get_mut(session_id).map(|entry| {
                let transport = entry.transport.clone();
                entry.generation += 1;
                // The tab driving this session is whichever one just
                // subscribed. Same id on a remount, a brand-new one after a
                // webview reload - and the claim has to follow, or it names a
                // tab that no longer exists and `close` releases nothing.
                entry.tab_id = tab_id.to_string();
                (
                    entry.listener.clone(),
                    transport,
                    entry.mirror.clone(),
                    entry.cwd.clone(),
                )
            })
        };
        if let Some((listener, transport, mirror, cwd)) = rewired {
            // Shadows the caller's on purpose: this session already has one, and
            // adopting a second would write every turn from here on twice.
            *lock(&listener) = Some(self.wrap(session_id, &cwd, emit, mirror.clone()));
            self.registry.retag(session_id, tab_id);
            // **Opened before the transport is asked, never after.** `replay`
            // returns as soon as the command is queued and the frames it causes
            // arrive on the connection thread, so a window opened on the answer
            // could miss the first of them. A rewire that turns out to bring no
            // replay closes the window again on the identity frame below,
            // having accumulated nothing, and the log is left as it was.
            if let Some(mirror) = &mirror {
                mirror.expect_replay();
            }
            self.lifecycle.expect_replay(session_id);
            // Asked **after** the listener is in place, so a replay that starts
            // immediately has somewhere to land, and before the identity is
            // sent, because the answer decides what the identity may include.
            // A transport that errors here is answering "no", not failing the
            // rewire: the tab is attached either way.
            let replay_coming = lock(&transport).replay().unwrap_or(false);
            // The rewired tab's store is empty, so it has to be told what it is
            // attached to.
            //
            // **Bound first, so the guard is dropped before the loop.** These
            // frames go back out through `wrap`, which takes this very lock to
            // record them, and a `std::sync::Mutex` is not reentrant: holding
            // the guard across the emit deadlocks the thread and leaves the lock
            // held forever, which wedges the handshake of every session after
            // it. Qualified because `emit` is this function's own parameter,
            // already moved above.
            let identity = lock(&self.identity).get(session_id).cloned().unwrap_or_default();
            for event in identity.frames(replay_coming) {
                super::transport::emit(&listener, event);
            }
            return Ok(Spawned::Rewired);
        }

        // A fresh session starts **visible**. The tab that spawned it is
        // normally the one on screen, and a session wrongly paced is a
        // transcript that looks stalled, where a session wrongly unpaced only
        // costs what it cost before this existed. `chat_spawn` corrects it
        // immediately for a tab that is not on screen.
        let listener = new_sink(self.wrap(session_id, &spec.cwd, emit, mirror.clone()));
        let pacer = Arc::new(Pacer::new(listener.clone(), true, HIDDEN_RELEASE_MS, monotonic_clock()));
        let into_pacer = pacer.clone();
        let sink = new_sink(Box::new(move |event| into_pacer.deliver(event)));
        let mut transport = make();
        let cwd = spec.cwd.clone();
        // Before the start, so a child that dies immediately still ends after it began.
        self.lifecycle.started(
            session_id,
            &self.registry.agent_of(session_id).unwrap_or_default(),
            &cwd,
        );
        if let Err(e) = transport.start(spec, sink.clone()) {
            // The claim was taken before the spawn so a refusal never starts a
            // process; a spawn that then fails has to give it back, or the id
            // stays held by a session that does not exist.
            self.registry.release(session_id, tab_id);
            self.lifecycle.ended(session_id, EndReason::Died);
            return Err(e);
        }
        if let Some(pid) = transport.child_pid() {
            self.registry.note_child_pid(session_id, pid);
        }

        lock(&self.sessions).insert(
            session_id.to_string(),
            Entry {
                sink,
                listener,
                pacer,
                transport: Arc::new(Mutex::new(transport)),
                tab_id: tab_id.to_string(),
                cwd,
                generation: 0,
                mirror,
            },
        );
        Ok(Spawned::Started)
    }

    /// The common shape in the host's own tests: a session that keeps no log.
    /// The mirror is the caller's decision everywhere else, and threading `None`
    /// through twenty call sites would say nothing twenty times.
    #[cfg(test)]
    fn spawn_plain(
        &self,
        session_id: &str,
        tab_id: &str,
        emit: Emit,
        spec: StartSpec,
        make: impl FnOnce() -> Box<dyn AgentTransport>,
    ) -> Result<Spawned, String> {
        self.spawn(session_id, tab_id, emit, spec, None, make)
    }

    /// Wrap a caller's emit closure so a fatal event tears the session down on
    /// its way past. Every event still reaches the caller: the UI needs to see
    /// the error that killed the session, not just its absence.
    fn wrap(&self, session_id: &str, cwd: &str, emit: Emit, mirror: Option<Arc<Mirror>>) -> Emit {
        let sessions = self.sessions.clone();
        let registry = self.registry.clone();
        let bridges = self.bridges.clone();
        let identity = self.identity.clone();
        let outputs = self.outputs.clone();
        let waiting = self.waiting.clone();
        let lifecycle = self.lifecycle.clone();
        let notes = self.notes.clone();
        let blind = self.blind.clone();
        let verify = self.verify.clone();
        let submodules = self.submodules.clone();
        let id = session_id.to_string();
        let cwd = std::path::PathBuf::from(cwd);
        Box::new(move |event| {
            let mut events = split_user_notes(event);
            if super::side::is_side(&id) {
                let mut held = Vec::with_capacity(events.len());
                for event in events {
                    if !live_event(&lifecycle, &id, &event) {
                        held.push(event);
                        continue;
                    }
                    match hold_side(&sessions, &id, &event) {
                        SideHold::Pass => held.push(event),
                        SideHold::Swallow => {}
                        SideHold::End(ended) => {
                            held.push(event);
                            held.push(*ended);
                        }
                    }
                }
                events = held;
            }
            if let Some(
                last @ (ChatEvent::ToolCallStarted { .. }
                | ChatEvent::FileEdit { .. }
                | ChatEvent::ToolCallCompleted { .. }
                | ChatEvent::TurnCompleted { .. }),
            ) = events.last()
            {
                // A replay has no timing to measure, so durations are live only.
                let now = (!lifecycle.replaying(&id)).then(std::time::Instant::now);
                let marks = lock(&verify)
                    .entry(id.clone())
                    .or_insert_with(|| crate::verification::Tracker::new(Some(&cwd)))
                    .observe(last, now);
                if crate::verification::enabled() {
                    if let (Some(verdict), Some(_)) = (marks.session_verdict(), now) {
                        crate::needs_you_log::note_verdict(&id, verdict);
                    }
                    let at = events.len() - 1;
                    events.splice(at..at, marks.into_events());
                }
            }
            let tracker = lock(&submodules)
                .entry(id.clone())
                .or_insert_with(|| Arc::new(Mutex::new(crate::submodule::Tracker::new(cwd.clone()))))
                .clone();
            let source = if lifecycle.replaying(&id) {
                crate::submodule::Source::Replay
            } else {
                crate::submodule::Source::Live
            };
            let events = lock(&tracker).pass(events, source);
            for mut event in events {
                if let ChatEvent::RateLimit {
                    status,
                    resets_at: Some(resets_at),
                    ..
                } = &event
                {
                    if status == "rejected" && !lifecycle.replaying(&id) {
                        let folder = cwd.to_string_lossy();
                        crate::digest::note_limit(
                            &*registry,
                            crate::needs_you_log::Kind::LimitHit,
                            &id,
                            &folder,
                            *resets_at,
                        );
                    }
                }
                if matches!(event, ChatEvent::ToolCallStarted { .. }) {
                    crate::secret_watch::annotate(&mut event, Some(&cwd), &crate::secret_watch::current().0);
                }
                let fatal = ends_session(&event);
                // Two frames per session and one per turn, so the lock is taken
                // that often rather than once per event.
                if is_identity(&event) {
                    lock(&identity).entry(id.clone()).or_default().keep(&event);
                }
                // The one place both transports' events meet before the UI, which
                // is what makes it the place to cut. An adapter that cut instead
                // would have to reach a cache it cannot see, and there are two of
                // them; this is one choke point serving both.
                match &mut event {
                    ChatEvent::QuestionRequest { tool_use_id, .. } => {
                        lock(&outputs)
                            .entry(id.clone())
                            .or_insert_with(|| OutputCache::new(OUTPUT_CACHE_CAP))
                            .keep_whole(tool_use_id);
                    }
                    ChatEvent::ToolCallCompleted {
                        tool_use_id,
                        output,
                        output_truncated,
                        ..
                    } => {
                        if let Some(text) = output.take() {
                            let (cut, truncated) = lock(&outputs)
                                .entry(id.clone())
                                .or_insert_with(|| OutputCache::new(OUTPUT_CACHE_CAP))
                                .take(tool_use_id, text);
                            *output = Some(cut);
                            *output_truncated = truncated;
                        }
                    }
                    ChatEvent::RateLimit { profile, .. } => *profile = registry.profile_of(&id),
                    _ => {}
                }
                // After the cut, so a replay of the log sees the same output
                // this did and reaches the same answer.
                if matches!(
                    event,
                    ChatEvent::ToolCallStarted { .. }
                        | ChatEvent::FileEdit { .. }
                        | ChatEvent::ToolCallCompleted { .. }
                ) {
                    let marks = lock(&blind)
                        .entry(id.clone())
                        .or_insert_with(|| crate::blind_edit::Tracker::new(Some(cwd.clone())))
                        .observe(&event);
                    if !marks.is_empty() && crate::blind_edit::enabled() {
                        if let ChatEvent::ToolCallCompleted { blind_edits, .. } = &mut event {
                            *blind_edits = marks;
                        }
                    }
                }
                // **After the cut, before the UI.** The log holds what the panel
                // holds - a card's capped extract, not the megabytes behind it -
                // and one `if let Some` is the whole of what a session without a
                // log pays on the delta path.
                if let Some(mirror) = &mirror {
                    mirror.note(&event);
                }
                if track_waiting(&waiting, &id, &event) {
                    lifecycle.waited();
                }
                lifecycle.observe(&id, &event);
                crate::rpc::publish_chat(&id, &event);
                emit(event);
                if fatal {
                    let tab = lock(&sessions).remove(&id).map(|e| e.tab_id);
                    // Goes with the entry: a session that ended has no identity to
                    // hand anyone, and keeping it would be a leak per dead session.
                    lock(&identity).remove(&id);
                    // Same, and it matters more here: these entries are the large
                    // ones.
                    lock(&outputs).remove(&id);
                    let dropped = lock(&waiting).remove(&id);
                    if permissions_in(dropped.as_ref()) > 0 {
                        lifecycle.waited();
                    }
                    lock(&notes).remove(&id);
                    lock(&blind).remove(&id);
                    lock(&verify).remove(&id);
                    lock(&submodules).remove(&id);
                    if let Some(bridge) = lock(&bridges).remove(&id) {
                        bridge.teardown();
                    }
                    if let Some(tab) = tab {
                        registry.release(&id, &tab);
                    }
                    lifecycle.ended(&id, EndReason::Died);
                }
            }
        })
    }

    /// Apply a command to a live session.
    ///
    /// One entry point rather than a method per command: the commands are
    /// already an enum, and a `match` here means a new [`ChatCommand`] variant
    /// fails to compile until it is routed, where seven parallel methods would
    /// silently leave it unhandled.
    pub fn dispatch(&self, command: &ChatCommand) -> Result<(), String> {
        let session_id = match command {
            ChatCommand::SendTurn { session_id, .. }
            | ChatCommand::Steer { session_id, .. }
            | ChatCommand::Interrupt { session_id }
            | ChatCommand::RespondPermission { session_id, .. }
            | ChatCommand::RespondQuestion { session_id, .. }
            | ChatCommand::SetMode { session_id, .. }
            | ChatCommand::SetModel { session_id, .. }
            | ChatCommand::SetConfigOption { session_id, .. }
            | ChatCommand::Close { session_id } => session_id.clone(),
        };
        match command {
            ChatCommand::SetMode { .. } if super::side::is_side(&session_id) => {
                return Err(super::side::REFUSED.to_string())
            }
            ChatCommand::SendTurn { .. } | ChatCommand::Steer { .. } if !super::side::may_send(&session_id) => {
                return Err("This side chat is still switching to read-only mode.".to_string())
            }
            ChatCommand::RespondPermission { decision, .. } => refuse_side_allow(&session_id, *decision)?,
            _ => {}
        }
        let Some(transport) = lock(&self.sessions).get(&session_id).map(|e| e.transport.clone()) else {
            return Err(format!("no live chat session {session_id}"));
        };
        if let ChatCommand::SendTurn { blocks, .. } | ChatCommand::Steer { blocks, .. } = command {
            if let Err(e) = crate::read_grants::grant_referenced(&session_id, blocks) {
                eprintln!("tori: {session_id} was handed a session reference it may not be able to read: {e}");
            }
        }
        let mut t = lock(&transport);
        match command {
            ChatCommand::SendTurn { blocks, .. } => t.send(blocks),
            ChatCommand::Steer { blocks, .. } => t.steer(blocks),
            ChatCommand::Interrupt { .. } => t.interrupt(),
            ChatCommand::RespondPermission {
                tool_use_id,
                request_id,
                decision,
                scope,
                reason,
                ..
            } => {
                // Whether the transport owned the request is routing information
                // for `answer_permission`, which is the caller that acts on it;
                // a bare dispatch has no second route to fall back to.
                t.respond_permission(tool_use_id, request_id, *decision, *scope, reason.as_deref())
                    .map(|_| ())
            }
            ChatCommand::RespondQuestion {
                tool_use_id,
                request_id,
                answers,
                ..
            } => {
                // Same reason the arm above drops its bool: which route owned
                // the request is `answer_question`'s business, not a bare
                // dispatch's.
                t.respond_question(tool_use_id, request_id, answers).map(|_| ())
            }
            ChatCommand::SetMode { mode, .. } => t.set_mode(mode.clone()),
            ChatCommand::SetModel { model, effort, .. } => t.set_model(model, effort.clone()),
            ChatCommand::SetConfigOption { config_id, value, .. } => t.set_config_option(config_id, value),
            ChatCommand::Close { .. } => {
                drop(t);
                self.close(&session_id, EndReason::Closed)
            }
        }
    }

    /// Convenience wrappers over [`Self::dispatch`], so command handlers read as
    /// what they do rather than as enum construction.
    pub fn send(&self, session_id: &str, blocks: Vec<ContentBlock>) -> Result<(), String> {
        let notes = lock(&self.notes).remove(session_id).unwrap_or_default();
        let blocks = if notes.is_empty() {
            blocks
        } else {
            notes.iter().cloned().chain(blocks).collect()
        };
        if let Some(pulse) = lock(&self.lifecycle.pulses).existing(session_id) {
            pulse.sending(true);
        }
        let sent = self.dispatch(&ChatCommand::SendTurn {
            session_id: session_id.to_string(),
            blocks,
        });
        if sent.is_err() {
            if let Some(pulse) = lock(&self.lifecycle.pulses).existing(session_id) {
                pulse.sending(false);
            }
        }
        self.lifecycle.beat();
        if sent.is_err() && !notes.is_empty() {
            lock(&self.notes)
                .entry(session_id.to_string())
                .or_default()
                .splice(0..0, notes);
        } else if !notes.is_empty() {
            self.draw_notes(session_id, notes);
        }
        sent
    }

    // The panel drew only what the user typed. A transport that echoes sent
    // turns hands the notes back itself, and `wrap` splits them off there.
    fn draw_notes(&self, session_id: &str, notes: Vec<ContentBlock>) {
        let entry = lock(&self.sessions)
            .get(session_id)
            .map(|e| (e.sink.clone(), e.transport.clone()));
        let Some((sink, transport)) = entry else { return };
        if lock(&transport).echoes_sent_turns() {
            return;
        }
        for note in notes {
            emit(
                &sink,
                ChatEvent::UserMessage {
                    session_id: session_id.to_string(),
                    turn_id: String::new(),
                    blocks: vec![note],
                    at: None,
                },
            );
        }
    }

    pub fn note_for_next_turn(&self, session_id: &str, text: String) {
        let mut notes = lock(&self.notes);
        let waiting = notes.entry(session_id.to_string()).or_default();
        if crate::rpc::events::is_topic_note(&text) {
            waiting.retain(|b| !matches!(b, ContentBlock::Text { text } if crate::rpc::events::is_topic_note(text)));
        }
        waiting.push(ContentBlock::Text { text });
    }

    pub fn steer(&self, session_id: &str, blocks: Vec<ContentBlock>) -> Result<(), String> {
        self.dispatch(&ChatCommand::Steer {
            session_id: session_id.to_string(),
            blocks,
        })
    }

    // The wait happens with the transport unlocked, so a slow server never
    // holds up a send.
    pub fn mcp(&self, session_id: &str, action: &super::mcp::McpAction) -> Result<serde_json::Value, String> {
        let transport = lock(&self.sessions)
            .get(session_id)
            .map(|e| e.transport.clone())
            .ok_or_else(|| format!("no live chat session {session_id}"))?;
        let reply = lock(&transport).mcp(action)?;
        let response = reply
            .recv_timeout(std::time::Duration::from_secs(30))
            .map_err(|e| match e {
                std::sync::mpsc::RecvTimeoutError::Timeout => "the agent did not answer within 30 seconds".to_string(),
                std::sync::mpsc::RecvTimeoutError::Disconnected => "the session ended before answering".to_string(),
            })?;
        match response["subtype"].as_str() {
            Some("error") => Err(response["error"].as_str().unwrap_or("the agent refused").to_string()),
            _ => Ok(response
                .get("response")
                .cloned()
                .unwrap_or_else(|| serde_json::json!({}))),
        }
    }

    // Every live session, since a plugin change is account-wide.
    pub fn reload_plugins(&self) -> Result<(), String> {
        let transports: Vec<_> = lock(&self.sessions).values().map(|e| e.transport.clone()).collect();
        let failed: Vec<String> = transports
            .into_iter()
            .filter_map(|t| {
                let mut t = lock(&t);
                t.reloads_plugins().then(|| t.reload_plugins().err()).flatten()
            })
            .collect();
        match failed.first() {
            None => Ok(()),
            Some(e) => Err(format!(
                "{} open chat(s) did not reload their plugins: {e}",
                failed.len()
            )),
        }
    }

    pub fn grant_dirs(&self, session_id: &str, dirs: &[String]) -> Result<(), String> {
        let transport = lock(&self.sessions)
            .get(session_id)
            .map(|e| e.transport.clone())
            .ok_or_else(|| format!("no live chat session {session_id}"))?;
        lock(&transport).grant_dirs(dirs)?;
        let mut all = lock(&self.granted);
        let held = all.entry(session_id.to_string()).or_default();
        for dir in dirs {
            if !held.contains(dir) {
                held.push(dir.clone());
            }
        }
        Ok(())
    }

    pub fn granted_dirs(&self, session_id: &str) -> Vec<String> {
        lock(&self.granted).get(session_id).cloned().unwrap_or_default()
    }

    pub fn restart(
        &self,
        session_id: &str,
        tab_id: &str,
        emit: Emit,
        spec: StartSpec,
        make: impl FnOnce() -> Box<dyn AgentTransport>,
    ) -> Result<Spawned, String> {
        let (transport, sink, listener, cwd, mirror) = {
            let mut guard = lock(&self.sessions);
            let entry = guard
                .get_mut(session_id)
                .ok_or_else(|| format!("no live chat session {session_id}"))?;
            entry.generation += 1;
            entry.tab_id = tab_id.to_string();
            (
                entry.transport.clone(),
                entry.sink.clone(),
                entry.listener.clone(),
                entry.cwd.clone(),
                entry.mirror.clone(),
            )
        };
        self.registry.retag(session_id, tab_id);
        self.drop_bridge(session_id);
        if permissions_in(lock(&self.waiting).remove(session_id).as_ref()) > 0 {
            self.lifecycle.waited();
        }
        // Closed before the new child starts: two children resuming one id
        // would both append to its transcript.
        lock(&transport).close()?;
        *lock(&listener) = Some(self.wrap(session_id, &cwd, emit, mirror));
        let mut fresh = make();
        if let Err(e) = fresh.start(spec, sink) {
            let _ = self.close(session_id, EndReason::Died);
            return Err(e);
        }
        if let Some(pid) = fresh.child_pid() {
            self.registry.note_child_pid(session_id, pid);
        }
        *lock(&transport) = fresh;
        Ok(Spawned::Started)
    }

    // A message from outside the panel (the app socket). The panel did not draw
    // it, so the host does, unless the transport already puts sent turns in the
    // stream.
    pub fn deliver(
        &self,
        session_id: &str,
        blocks: Vec<ContentBlock>,
        mid_turn: bool,
        by: TurnBy,
    ) -> Result<(), String> {
        let entry = lock(&self.sessions)
            .get(session_id)
            .map(|e| (e.sink.clone(), e.transport.clone()));
        let Some((sink, transport)) = entry else {
            return Err(format!("no live chat session {session_id}"));
        };
        if mid_turn {
            self.steer(session_id, blocks.clone())?;
        } else {
            // Before the send, so the turn it starts cannot begin ahead of it.
            lock(&self.lifecycle.origins).insert(session_id.to_string(), by);
            if let Err(e) = self.send(session_id, blocks.clone()) {
                lock(&self.lifecycle.origins).remove(session_id);
                return Err(e);
            }
        }
        if !lock(&transport).echoes_sent_turns() {
            emit(
                &sink,
                ChatEvent::UserMessage {
                    session_id: session_id.to_string(),
                    turn_id: String::new(),
                    blocks,
                    at: None,
                },
            );
        }
        Ok(())
    }

    pub fn interrupt(&self, session_id: &str) -> Result<(), String> {
        self.dispatch(&ChatCommand::Interrupt {
            session_id: session_id.to_string(),
        })
    }

    /// `None` for a session not live here.
    pub fn levers(&self, session_id: &str) -> Option<Levers> {
        lock(&self.identity).get(session_id).map(Identity::levers)
    }

    pub fn set_mode(&self, session_id: &str, mode: PermissionMode) -> Result<(), String> {
        self.dispatch(&ChatCommand::SetMode {
            session_id: session_id.to_string(),
            mode,
        })
    }

    pub fn set_model(&self, session_id: &str, model: &str, effort: Option<String>) -> Result<(), String> {
        self.dispatch(&ChatCommand::SetModel {
            session_id: session_id.to_string(),
            model: model.to_string(),
            effort,
        })
    }

    pub fn set_config_option(&self, session_id: &str, config_id: &str, value: ChatConfigValue) -> Result<(), String> {
        self.dispatch(&ChatCommand::SetConfigOption {
            session_id: session_id.to_string(),
            config_id: config_id.to_string(),
            value,
        })
    }

    /// End a session: kill the child, drop the entry, release the claim.
    ///
    /// Idempotent, because both the tab-close path and app exit call it.
    pub fn close(&self, session_id: &str, reason: EndReason) -> Result<(), String> {
        // The bridge goes first: its blocked tool calls must be denied while the
        // child is still there to receive the denial, not after it is killed.
        self.drop_bridge(session_id);
        let entry = lock(&self.sessions).remove(session_id);
        let dropped = lock(&self.waiting).remove(session_id);
        if permissions_in(dropped.as_ref()) > 0 {
            self.lifecycle.waited();
        }
        lock(&self.notes).remove(session_id);
        lock(&self.blind).remove(session_id);
        lock(&self.verify).remove(session_id);
        lock(&self.submodules).remove(session_id);
        lock(&self.granted).remove(session_id);
        let Some(entry) = entry else { return Ok(()) };
        let result = lock(&entry.transport).close();
        self.registry.release(session_id, &entry.tab_id);
        self.lifecycle.ended(session_id, reason);
        result
    }

    /// Kill every live child and release every claim.
    ///
    /// Called on app exit. A `claude` child holds its own stdin and would
    /// otherwise outlive the window that started it, keeping its session id
    /// unclaimable on the next launch and continuing to write to the transcript.
    pub fn shutdown(&self) {
        let ids: Vec<String> = lock(&self.sessions).keys().cloned().collect();
        for id in ids {
            let _ = self.close(&id, EndReason::Closed);
        }
    }

    /// Stop sending this session's events to `tab_id`, and leave it running.
    ///
    /// Only while that tab still drives it: a view that remounted has already
    /// rewired the session to its new tab, and detaching then would blind it.
    /// The listener stays wrapped, so a death still ends the session.
    pub fn detach(&self, session_id: &str, tab_id: &str) {
        let found = lock(&self.sessions)
            .get(session_id)
            .filter(|e| e.tab_id == tab_id)
            .map(|e| (e.listener.clone(), e.mirror.clone(), e.cwd.clone()));
        if let Some((listener, mirror, cwd)) = found {
            *lock(&listener) = Some(self.wrap(session_id, &cwd, Box::new(|_| {}), mirror));
            self.set_visible(session_id, false);
        }
    }

    pub fn is_live(&self, session_id: &str) -> bool {
        lock(&self.sessions).contains_key(session_id)
    }

    /// This session's tab came on screen, or left it.
    ///
    /// Returns whether it reached a live session. `false` is not an error: a tab
    /// unmounting races its own session's teardown, and a visibility change for
    /// a session that has gone is exactly as meaningful as it sounds.
    ///
    /// The pacer is cloned out and the map guard dropped **before** the call,
    /// because releasing a held fragment emits, and emitting can end a session,
    /// which takes this same lock.
    pub fn set_visible(&self, session_id: &str, visible: bool) -> bool {
        let pacer = lock(&self.sessions).get(session_id).map(|e| e.pacer.clone());
        let Some(pacer) = pacer else { return false };
        pacer.set_visible(visible);
        true
    }

    /// Every live session id, sorted. Keyed by **session** id, unlike
    /// `PtyState`, which is keyed by frontend tab id: a restore matches chat
    /// tabs against this list and terminal tabs against `pty_live_ids`.
    pub fn live_ids(&self) -> Vec<String> {
        let mut ids: Vec<String> = lock(&self.sessions).keys().cloned().collect();
        ids.sort();
        ids
    }

    /// Every live session with the cwd it was started in.
    pub fn live_sessions(&self) -> Vec<(String, String)> {
        lock(&self.sessions)
            .iter()
            .map(|(id, e)| (id.clone(), e.cwd.clone()))
            .collect()
    }

    #[cfg(test)]
    fn generation(&self, session_id: &str) -> Option<u64> {
        lock(&self.sessions).get(session_id).map(|e| e.generation)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::chat::model::{PermissionDecision, PermissionScope};
    use crate::chat::ownership::{Claim, ClaimOutcome, Surface};
    use crate::chat::transport::mock::MockTransport;
    use std::sync::atomic::{AtomicU32, Ordering};

    /// Collects everything a session emitted, so a test can assert on the
    /// stream the UI would have seen.
    #[derive(Clone, Default)]
    struct Collector(Arc<Mutex<Vec<ChatEvent>>>);

    impl Collector {
        fn emit(&self) -> Emit {
            let inner = self.0.clone();
            Box::new(move |ev| lock(&inner).push(ev))
        }
        fn events(&self) -> Vec<ChatEvent> {
            lock(&self.0).clone()
        }
    }

    /// A transport that hands its sink back so a test can drive events through
    /// it the way a reader thread would.
    #[derive(Default)]
    struct Puppet {
        /// Where `start` publishes the sink the host gave it.
        sink_out: Option<Arc<Mutex<Option<Sink>>>>,
        closed: Arc<AtomicU32>,
        /// What this transport answers when asked to hand the conversation
        /// back, and how often it was asked.
        can_replay: bool,
        replays: Arc<AtomicU32>,
        /// A child that dies before `start` returns, or never starts at all.
        dies_on_start: bool,
        refuses_start: bool,
        /// Whether a question or permission answered here was one it asked.
        owns_answers: bool,
        decisions: Arc<Mutex<Vec<(String, PermissionDecision)>>>,
        options_set: Arc<Mutex<Vec<(String, ChatConfigValue)>>>,
    }

    impl AgentTransport for Puppet {
        fn start(&mut self, spec: StartSpec, sink: Sink) -> Result<(), String> {
            if self.refuses_start {
                return Err("no such binary".into());
            }
            if self.dies_on_start {
                emit(
                    &sink,
                    ChatEvent::SessionEnded {
                        session_id: spec.session_id,
                        reason: None,
                    },
                );
            }
            if let Some(out) = &self.sink_out {
                *lock(out) = Some(sink);
            }
            Ok(())
        }
        fn send(&mut self, _blocks: &[ContentBlock]) -> Result<(), String> {
            Ok(())
        }
        fn steer(&mut self, _blocks: &[ContentBlock]) -> Result<(), String> {
            Ok(())
        }
        fn interrupt(&mut self) -> Result<(), String> {
            Ok(())
        }
        fn respond_permission(
            &mut self,
            t: &str,
            _r: &str,
            d: PermissionDecision,
            _s: PermissionScope,
            _reason: Option<&str>,
        ) -> Result<bool, String> {
            lock(&self.decisions).push((t.to_string(), d));
            Ok(self.owns_answers)
        }
        fn respond_question(&mut self, _t: &str, _r: &str, _a: &[QuestionAnswer]) -> Result<bool, String> {
            Ok(self.owns_answers)
        }
        fn set_mode(&mut self, _mode: PermissionMode) -> Result<(), String> {
            Ok(())
        }
        fn set_model(&mut self, _model: &str, _effort: Option<String>) -> Result<(), String> {
            Ok(())
        }
        fn set_config_option(&mut self, id: &str, v: &ChatConfigValue) -> Result<(), String> {
            lock(&self.options_set).push((id.to_string(), v.clone()));
            Ok(())
        }
        fn replay(&mut self) -> Result<bool, String> {
            self.replays.fetch_add(1, Ordering::SeqCst);
            Ok(self.can_replay)
        }
        fn close(&mut self) -> Result<(), String> {
            self.closed.fetch_add(1, Ordering::SeqCst);
            Ok(())
        }
        fn child_pid(&self) -> Option<u32> {
            None
        }
    }

    /// A per-test claims store, never the real one.
    fn temp_store() -> std::path::PathBuf {
        std::env::temp_dir()
            .join(format!("tori-host-claims-{}", std::process::id()))
            .join(format!("{:?}.json", std::thread::current().id()))
    }

    fn spec(id: &str) -> StartSpec {
        StartSpec {
            session_id: id.to_string(),
            ..Default::default()
        }
    }

    /// One turn's worth of conversation, at its emptiest.
    fn turn_text(id: &str, turn: &str) -> ChatEvent {
        ChatEvent::TextDelta {
            session_id: id.to_string(),
            turn_id: turn.to_string(),
            text: "said".into(),
            agent_id: None,
            at: None,
        }
    }

    fn turn_done(id: &str, turn: &str) -> ChatEvent {
        ChatEvent::TurnCompleted {
            session_id: id.to_string(),
            turn_id: turn.to_string(),
            outcome: crate::chat::model::TurnOutcome::Completed,
            stop_reason: Some("end_turn".into()),
            usage: Default::default(),
            cost_usd: None,
            permission_denials: Vec::new(),
            extra: Default::default(),
        }
    }

    /// The two frames that report a session's identity, at their emptiest: what
    /// they carry is not what these tests are about, only that they come back.
    fn ready(id: &str) -> ChatEvent {
        ChatEvent::SessionReady {
            session_id: id.to_string(),
            slash_commands: Vec::new(),
            models: Vec::new(),
            modes: Vec::new(),
            account: None,
            capabilities: None,
        }
    }

    fn started(id: &str) -> ChatEvent {
        ChatEvent::SessionStarted {
            session_id: id.to_string(),
            cwd: "/repo".into(),
            model: "m".into(),
            permission_mode: PermissionMode::new("default"),
            tools: Vec::new(),
            slash_commands: Vec::new(),
            mcp_servers: Vec::new(),
            models: Vec::new(),
            modes: Vec::new(),
            fast_mode_state: None,
            fast_mode_disabled_reason: None,
            account: None,
            extra: Default::default(),
        }
    }

    /// **The mirror belongs to the session, not to the subscriber.**
    ///
    /// A rewire rebuilds the `wrap` closure, so a mirror created there would be
    /// created again on every remount: two handles on one file, and every turn
    /// from then on written twice. Owned by the entry and cloned into each new
    /// closure, two rewires and three turns are three turns and one handle.
    #[test]
    fn a_leading_note_is_split_off_into_its_own_message_however_it_arrives() {
        let note = crate::rpc::events::from_tori("topic", None, "# Auth");
        let text = |t: &str| ContentBlock::Text { text: t.to_string() };
        let message = |blocks| ChatEvent::UserMessage {
            session_id: "s".into(),
            turn_id: "t".into(),
            blocks,
            at: None,
        };
        let bodies = |events: Vec<ChatEvent>| -> Vec<Vec<ContentBlock>> {
            events
                .into_iter()
                .map(|e| match e {
                    ChatEvent::UserMessage { blocks, .. } => blocks,
                    other => panic!("{other:?}"),
                })
                .collect()
        };

        let as_blocks = split_user_notes(message(vec![text(&note), text("fix the login")]));
        assert_eq!(bodies(as_blocks), vec![vec![text(&note)], vec![text("fix the login")]]);
        let joined = split_user_notes(message(vec![text(&format!("{note}\n\nfix the login"))]));
        assert_eq!(bodies(joined), vec![vec![text(&note)], vec![text("fix the login")]]);
        assert_eq!(
            bodies(split_user_notes(message(vec![text(&note)]))),
            vec![vec![text(&note)]]
        );
        let typed = split_user_notes(message(vec![text("about <tori kind=\"x\">")]));
        assert_eq!(bodies(typed), vec![vec![text("about <tori kind=\"x\">")]]);
    }

    #[test]
    fn a_turns_ref_notes_stay_in_its_message_as_refs() {
        use super::super::claude_transport::turn_frame;
        use super::super::model::RefTarget;
        let r = |n: u64| ContentBlock::Ref {
            label: format!("[PR {n}]"),
            target: RefTarget::Pr {
                number: n,
                title: "t".into(),
                url: format!("https://h/o/r/pull/{n}"),
                state: "open".into(),
                draft: false,
                head: "h".into(),
                base: "main".into(),
            },
        };
        let text = |t: &str| ContentBlock::Text { text: t.to_string() };
        let frame = turn_frame(&[text("compare [PR 1] and [PR 2]"), r(1), r(2)]);
        let sent: Vec<ContentBlock> = frame["message"]["content"]
            .as_array()
            .unwrap()
            .iter()
            .map(|b| text(b["text"].as_str().unwrap()))
            .collect();
        assert_eq!(sent.len(), 3);
        let topic = crate::rpc::events::from_tori("topic", None, "# Auth");
        let echoed = split_user_notes(ChatEvent::UserMessage {
            session_id: "s".into(),
            turn_id: "t".into(),
            blocks: std::iter::once(text(&topic)).chain(sent).collect(),
            at: None,
        });
        let bodies: Vec<Vec<ContentBlock>> = echoed
            .into_iter()
            .map(|e| match e {
                ChatEvent::UserMessage { blocks, .. } => blocks,
                other => panic!("{other:?}"),
            })
            .collect();
        assert_eq!(
            bodies,
            vec![vec![text(&topic)], vec![r(1), r(2), text("compare [PR 1] and [PR 2]")]]
        );
    }

    #[test]
    fn a_rewired_session_keeps_writing_to_the_one_log_it_started_with() {
        use crate::chat::mirror::recorder::Handle;

        let host = ChatHost::at(temp_store());
        let log = Handle::default();
        let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
        let out = holder.clone();

        host.spawn(
            "s-log",
            "tab-a",
            Collector::default().emit(),
            spec("s-log"),
            Some(Arc::new(Mirror::with_writer(Box::new(log.clone())))),
            move || {
                Box::new(Puppet {
                    sink_out: Some(out),
                    ..Default::default()
                })
            },
        )
        .unwrap();
        let sink = lock(&holder).clone().expect("the puppet published its sink");
        // Opens the session, which closes the window the mirror starts in.
        emit(&sink, started("s-log"));

        for turn in ["t1", "t2", "t3"] {
            emit(&sink, turn_text("s-log", turn));
            emit(&sink, turn_done("s-log", turn));
            // A webview reload between turns: same child, new subscriber.
            if turn != "t3" {
                host.spawn(
                    "s-log",
                    "tab-a",
                    Collector::default().emit(),
                    spec("s-log"),
                    None,
                    || unreachable!("a live session rewires"),
                )
                .unwrap();
                emit(&sink, started("s-log"));
            }
        }

        assert_eq!(log.count("turnCompleted"), 3, "three turns, written once each");
        assert_eq!(log.count("textDelta"), 3);
        let guard = lock(&log.0);
        assert_eq!(guard.opens, 1, "one session, one handle, however often it rewires");
        assert_eq!(guard.replaces, 0, "a rewire that replayed nothing rewrites nothing");
    }

    /// **A session whose agent writes its own transcript pays nothing.**
    ///
    /// The decision is the caller's - `chat_spawn` passes a mirror only for a
    /// transport whose conversation Tori cannot read back - and this pins what
    /// that buys: a claude-shaped session leaves no file behind at all, not an
    /// empty one.
    #[test]
    fn a_session_with_no_mirror_writes_no_file() {
        let host = ChatHost::at(temp_store());
        let dir = std::env::temp_dir().join(format!("tori-host-logs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);

        let mut sinks = Vec::new();
        for (id, mirror) in [
            ("s-claude", None),
            ("s-acp", Some(Arc::new(Mirror::at(dir.join("s-acp.jsonl"))))),
        ] {
            let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
            let out = holder.clone();
            host.spawn(id, "tab-a", Collector::default().emit(), spec(id), mirror, move || {
                Box::new(Puppet {
                    sink_out: Some(out),
                    ..Default::default()
                })
            })
            .unwrap();
            sinks.push((id, lock(&holder).clone().expect("the puppet published its sink")));
        }

        for (id, sink) in &sinks {
            emit(sink, started(id));
            emit(sink, turn_text(id, "t1"));
            emit(sink, turn_done(id, "t1"));
        }

        assert!(
            !dir.join("s-claude.jsonl").exists(),
            "a claude-shaped session writes no log"
        );
        assert!(
            dir.join("s-acp.jsonl").exists(),
            "and the ACP-shaped one beside it does"
        );
    }

    /// The idempotent-spawn contract this host inherits from `pty.rs`: a tab
    /// remount must re-subscribe, never start a second `claude`. Two of them on
    /// one session id is precisely the transcript-corrupting case the whole
    /// ownership layer exists to prevent, so this is the load-bearing test of
    /// the map.
    #[test]
    fn a_second_spawn_for_a_live_id_rewires_the_sink_without_a_second_process() {
        let host = ChatHost::at(temp_store());
        let spawns = Arc::new(AtomicU32::new(0));

        let first = Collector::default();
        let counter = spawns.clone();
        let outcome = host
            .spawn_plain("s1", "tab-a", first.emit(), spec("s1"), move || {
                counter.fetch_add(1, Ordering::SeqCst);
                Box::<Puppet>::default()
            })
            .unwrap();
        assert_eq!(outcome, Spawned::Started);
        assert_eq!(spawns.load(Ordering::SeqCst), 1);
        assert_eq!(host.generation("s1"), Some(0));

        let second = Collector::default();
        let counter = spawns.clone();
        let outcome = host
            .spawn_plain("s1", "tab-a", second.emit(), spec("s1"), move || {
                counter.fetch_add(1, Ordering::SeqCst);
                Box::<Puppet>::default()
            })
            .unwrap();
        assert_eq!(outcome, Spawned::Rewired);
        assert_eq!(
            spawns.load(Ordering::SeqCst),
            1,
            "a re-subscribe must not spawn a second process"
        );
        assert_eq!(host.generation("s1"), Some(1), "a re-subscribe bumps the generation");

        // The rewire is real: events now reach the new subscriber only.
        host.close("s1", EndReason::Closed).unwrap();
        assert!(first.events().is_empty());
    }

    /// A completion, with whatever output the test wants to push through.
    fn completed(id: &str, tool_use_id: &str, output: &str) -> ChatEvent {
        ChatEvent::ToolCallCompleted {
            session_id: id.to_string(),
            turn_id: "t1".into(),
            tool_use_id: tool_use_id.to_string(),
            status: crate::chat::model::ToolStatus::Ok,
            output: Some(output.to_string()),
            files: Vec::new(),
            duration_ms: None,
            summary: None,
            output_truncated: false,
            patch: Vec::new(),
            blind_edits: Vec::new(),
            submodules: Vec::new(),
        }
    }

    /// The cache is bounded and evicts oldest-first, so a session that produced
    /// more oversized outputs than the cap keeps the recent ones. Asserted on
    /// the cache directly, because driving `OUTPUT_CACHE_CAP + 1` megabyte
    /// outputs through a host would be a slow way to test a `VecDeque`.
    #[test]
    fn the_output_cache_evicts_oldest_first_at_its_cap() {
        let mut cache = OutputCache::new(2);
        let big = "x".repeat(crate::chat::model::TOOL_OUTPUT_CAP + 1);
        for id in ["a", "b", "c"] {
            let (cut, truncated) = cache.take(id, big.clone());
            assert!(truncated, "{id} was over the cap");
            assert_eq!(cut.len(), crate::chat::model::TOOL_OUTPUT_CAP);
        }
        assert_eq!(cache.len(), 2);
        assert_eq!(cache.get("a"), None, "the oldest went first");
        assert_eq!(cache.get("b").map(String::len), Some(big.len()));
        assert_eq!(cache.get("c").map(String::len), Some(big.len()));
    }

    /// An output that fits is not stored at all. Storing it would put a second
    /// copy of what the store already has into a bounded cache, evicting an
    /// entry that is actually needed to hold one that never will be.
    #[test]
    fn an_output_that_fits_is_not_cached() {
        let mut cache = OutputCache::new(4);
        assert_eq!(cache.take("a", "short".into()), ("short".to_string(), false));
        assert_eq!(cache.len(), 0);
        assert_eq!(cache.get("a"), None);
    }

    /// Every live event passes the sink wrapper exactly once, which is what
    /// makes it the place to cut: both transports get this without knowing the
    /// cache exists. An oversized output arrives cut and flagged, and the rest
    /// is waiting where the card will ask for it.
    #[test]
    fn a_huge_output_is_cut_on_its_way_past_and_the_rest_is_kept() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        host.spawn_plain("s1", "tab-a", seen.emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");

        let big = "x".repeat(crate::chat::model::TOOL_OUTPUT_CAP + 500);
        crate::chat::transport::emit(&sink, completed("s1", "toolu_1", &big));

        match seen.events().as_slice() {
            [ChatEvent::ToolCallCompleted {
                output,
                output_truncated,
                ..
            }] => {
                assert!(*output_truncated);
                assert_eq!(
                    output.as_deref().unwrap_or_default().len(),
                    crate::chat::model::TOOL_OUTPUT_CAP,
                    "the UI gets an extract, not the whole thing"
                );
            }
            other => panic!("expected one completion, got {other:?}"),
        }
        assert_eq!(host.tool_output("s1", "toolu_1").map(|s| s.len()), Some(big.len()));
    }

    /// A question's output is never cut. It lands on a question row rather than
    /// a tool card, so there is nothing there to ask for the rest with, and the
    /// exemption is keyed on Tori's own `QuestionRequest` rather than on one
    /// agent's tool name.
    #[test]
    fn a_questions_answer_is_never_cut() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        host.spawn_plain("s1", "tab-a", seen.emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");

        crate::chat::transport::emit(
            &sink,
            ChatEvent::QuestionRequest {
                session_id: "s1".into(),
                tool_use_id: "toolu_q".into(),
                request_id: "r1".into(),
                agent_id: None,
                questions: Vec::new(),
            },
        );
        let big = "x".repeat(crate::chat::model::TOOL_OUTPUT_CAP + 500);
        crate::chat::transport::emit(&sink, completed("s1", "toolu_q", &big));

        let last = seen.events().pop().expect("a completion");
        match last {
            ChatEvent::ToolCallCompleted {
                output,
                output_truncated,
                ..
            } => {
                assert!(!output_truncated);
                assert_eq!(output.map(|s| s.len()), Some(big.len()), "an answer record was cut");
            }
            other => panic!("expected a completion, got {other:?}"),
        }
    }

    /// A replayed conversation is cut the same way a live one is, and through
    /// the same cache, so a backfilled card can fetch its remainder instead of
    /// offering a button that could only ever fail.
    #[test]
    fn a_replayed_conversation_is_cut_through_the_same_cache() {
        let host = ChatHost::at(temp_store());
        host.spawn_plain("s1", "tab-a", Collector::default().emit(), spec("s1"), || {
            Box::new(Puppet::default())
        })
        .unwrap();

        let big = "x".repeat(crate::chat::model::TOOL_OUTPUT_CAP + 500);
        let mut events = vec![completed("s1", "toolu_1", &big), completed("s1", "toolu_2", "short")];
        host.cut_outputs("s1", &mut events);

        match events.as_slice() {
            [ChatEvent::ToolCallCompleted {
                output: cut,
                output_truncated: true,
                ..
            }, ChatEvent::ToolCallCompleted {
                output: whole,
                output_truncated: false,
                ..
            }] => {
                assert_eq!(
                    cut.as_deref().unwrap_or_default().len(),
                    crate::chat::model::TOOL_OUTPUT_CAP
                );
                assert_eq!(whole.as_deref(), Some("short"));
            }
            other => panic!("expected two completions, got {other:?}"),
        }
        assert_eq!(host.tool_output("s1", "toolu_1").map(|s| s.len()), Some(big.len()));
        assert_eq!(host.tool_output("s1", "toolu_2"), None, "a short output is not cached");
    }

    fn read_call(session_id: &str, path: &str) -> ChatEvent {
        ChatEvent::ToolCallStarted {
            session_id: session_id.into(),
            turn_id: "t1".into(),
            tool_use_id: "toolu_r".into(),
            name: "Read".into(),
            input: serde_json::json!({ "file_path": path }),
            kind: crate::chat::model::ToolKind::Read,
            locations: Vec::new(),
            title: None,
            secret: None,
        }
    }

    fn secret_of(event: &ChatEvent) -> Option<Vec<String>> {
        match event {
            ChatEvent::ToolCallStarted { secret, .. } => secret.as_ref().map(|s| s.paths.clone()),
            other => panic!("expected a tool call, got {other:?}"),
        }
    }

    #[test]
    fn a_live_secret_read_is_marked_on_its_way_past() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        host.spawn_plain("s1", "tab-a", seen.emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");

        crate::chat::transport::emit(&sink, read_call("s1", ".env"));
        crate::chat::transport::emit(&sink, read_call("s1", "src/main.rs"));

        let seen = seen.events();
        assert_eq!(secret_of(&seen[0]), Some(vec![".env".to_string()]));
        assert_eq!(secret_of(&seen[1]), None);
    }

    #[test]
    fn a_replayed_secret_read_is_marked_for_a_dead_session_too() {
        let host = ChatHost::at(temp_store());
        let mut events = vec![
            read_call("gone", "/repo/.env.local"),
            read_call("gone", "/repo/.env.example"),
        ];
        host.mark_secrets("gone", Some("/repo".into()), &mut events);
        assert_eq!(secret_of(&events[0]), Some(vec!["/repo/.env.local".to_string()]));
        assert_eq!(secret_of(&events[1]), None);
    }

    fn blind_conversation(session_id: &str) -> Vec<ChatEvent> {
        let call = |id: &str, kind: crate::chat::model::ToolKind, path: &str| ChatEvent::ToolCallStarted {
            session_id: session_id.into(),
            turn_id: "t1".into(),
            tool_use_id: id.into(),
            name: String::new(),
            input: serde_json::Value::Null,
            kind,
            locations: vec![crate::chat::model::ToolLocation {
                path: path.into(),
                line: None,
            }],
            title: None,
            secret: None,
        };
        let edit = |id: &str, path: &str| ChatEvent::FileEdit {
            session_id: session_id.into(),
            turn_id: "t1".into(),
            tool_use_id: id.into(),
            path: path.into(),
            kind: crate::chat::model::FileEditKind::Modified,
            before_blob: None,
            submodule: None,
        };
        use crate::chat::model::ToolKind::{Edit, Read};
        vec![
            call("r1", Read, "/repo/a.rs"),
            completed(session_id, "r1", ""),
            call("e1", Edit, "/repo/a.rs"),
            edit("e1", "/repo/a.rs"),
            completed(session_id, "e1", ""),
            call("e2", Edit, "/repo/b.rs"),
            edit("e2", "/repo/b.rs"),
            completed(session_id, "e2", ""),
            call("r2", Read, "/repo/b.rs"),
            completed(session_id, "r2", ""),
        ]
    }

    fn blind_marks(events: &[ChatEvent]) -> Vec<(String, Vec<String>)> {
        events
            .iter()
            .filter_map(|e| match e {
                ChatEvent::ToolCallCompleted {
                    tool_use_id,
                    blind_edits,
                    ..
                } => Some((tool_use_id.clone(), blind_edits.clone())),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn a_blind_edit_is_marked_the_same_live_replayed_and_reloaded() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        host.spawn_plain("s1", "tab-a", seen.emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");

        let conversation = blind_conversation("s1");
        // Twice, the way a `Reload` sends the whole conversation again.
        for event in conversation.iter().chain(conversation.iter()) {
            crate::chat::transport::emit(&sink, event.clone());
        }
        let live = blind_marks(&seen.events());
        let expected: Vec<(String, Vec<String>)> = ["r1", "e1", "e2", "r2"]
            .into_iter()
            .map(|id| {
                let marks = if id == "e2" {
                    vec!["/repo/b.rs".to_string()]
                } else {
                    Vec::new()
                };
                (id.to_string(), marks)
            })
            .collect();
        assert_eq!(live[..4], expected[..], "live");
        assert_eq!(live[4..], expected[..], "reloaded");

        let mut replayed = blind_conversation("gone");
        host.mark_blind_edits("gone", Some("/repo".into()), &mut replayed);
        assert_eq!(blind_marks(&replayed), expected, "replayed from the log");

        let mut after = blind_conversation("s1")[5..8].to_vec();
        for event in &mut after {
            if let ChatEvent::ToolCallStarted { tool_use_id, .. }
            | ChatEvent::FileEdit { tool_use_id, .. }
            | ChatEvent::ToolCallCompleted { tool_use_id, .. } = event
            {
                *tool_use_id = "e3".into();
            }
        }
        for event in after {
            crate::chat::transport::emit(&sink, event);
        }
        assert_eq!(
            blind_marks(&seen.events()).last(),
            Some(&("e3".to_string(), Vec::new())),
            "a live edit after the reload, to a file read before it"
        );
    }

    fn checked_turn(session_id: &str) -> Vec<ChatEvent> {
        let call = |id: &str, kind: crate::chat::model::ToolKind, name: &str, input: serde_json::Value| {
            ChatEvent::ToolCallStarted {
                session_id: session_id.into(),
                turn_id: "t1".into(),
                tool_use_id: id.into(),
                name: name.into(),
                input,
                kind,
                locations: Vec::new(),
                title: None,
                secret: None,
            }
        };
        use crate::chat::model::ToolKind::{Edit, Execute};
        vec![
            call("e1", Edit, "Edit", serde_json::json!({ "file_path": "/repo/a.rs" })),
            completed(session_id, "e1", ""),
            call("c1", Execute, "Bash", serde_json::json!({ "command": "cargo test" })),
            completed(session_id, "c1", "ok"),
            ChatEvent::TurnCompleted {
                session_id: session_id.into(),
                turn_id: "t1".into(),
                outcome: crate::chat::model::TurnOutcome::Completed,
                stop_reason: None,
                usage: crate::chat::model::Usage::default(),
                cost_usd: None,
                permission_denials: Vec::new(),
                extra: crate::chat::model::Extra::new(),
            },
        ]
    }

    fn verdicts(events: &[ChatEvent]) -> Vec<(usize, crate::chat::model::Verdict)> {
        events
            .iter()
            .enumerate()
            .filter_map(|(at, e)| match e {
                ChatEvent::TurnVerification { verdict, .. } => Some((at, *verdict)),
                _ => None,
            })
            .collect()
    }

    #[test]
    fn a_turns_verification_is_the_same_live_reloaded_and_replayed() {
        use crate::chat::model::Verdict::Verified;
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        host.spawn_plain("s1", "tab-a", seen.emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");

        // Twice, the way a `Reload` sends the whole conversation again.
        let turn = checked_turn("s1");
        for event in turn.iter().chain(turn.iter()) {
            crate::chat::transport::emit(&sink, event.clone());
        }
        let live: Vec<ChatEvent> = seen
            .events()
            .into_iter()
            .filter(|e| !matches!(e, ChatEvent::SessionStarted { .. } | ChatEvent::SessionReady { .. }))
            .collect();
        let marks = verdicts(&live);
        assert_eq!(marks.len(), 2, "one per pass");
        for (at, verdict) in &marks {
            assert_eq!(*verdict, Verified);
            assert!(
                matches!(live[at + 1], ChatEvent::TurnCompleted { .. }),
                "sent ahead of its turn's end"
            );
        }

        let mut replayed = live[..marks[0].0 + 2].to_vec();
        host.mark_verification("gone", Some("/repo".into()), &mut replayed);
        assert_eq!(verdicts(&replayed), vec![marks[0]], "replayed from the log, once");
    }

    #[test]
    fn a_later_turns_check_settles_the_earlier_turn_live_once() {
        use crate::chat::model::Verdict::{Unverified, Verified};
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        host.spawn_plain("s-settle", "tab-a", seen.emit(), spec("s-settle"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");

        let full = checked_turn("s-settle");
        let as_turn = |event: &ChatEvent, to: &str| {
            let mut event = event.clone();
            if let ChatEvent::ToolCallStarted { turn_id, .. }
            | ChatEvent::ToolCallCompleted { turn_id, .. }
            | ChatEvent::TurnCompleted { turn_id, .. } = &mut event
            {
                *turn_id = to.into();
            }
            event
        };
        let edit_only: Vec<ChatEvent> = [&full[0], &full[1], &full[4]]
            .iter()
            .map(|e| as_turn(e, "t1"))
            .collect();
        let check_only: Vec<ChatEvent> = full[2..].iter().map(|e| as_turn(e, "t2")).collect();
        for event in edit_only.iter().chain(&check_only) {
            crate::chat::transport::emit(&sink, event.clone());
        }
        let live = seen.events();
        let marks: Vec<(String, crate::chat::model::Verdict)> = live
            .iter()
            .filter_map(|e| match e {
                ChatEvent::TurnVerification { turn_id, verdict, .. } => Some((turn_id.clone(), *verdict)),
                _ => None,
            })
            .collect();
        assert_eq!(
            marks,
            vec![("t1".to_string(), Unverified), ("t1".to_string(), Verified)]
        );
        let settle = live
            .iter()
            .position(|e| {
                matches!(
                    e,
                    ChatEvent::TurnVerification {
                        settled_later: true,
                        ..
                    }
                )
            })
            .unwrap();
        assert!(
            matches!(&live[settle + 1], ChatEvent::TurnCompleted { turn_id, .. } if turn_id == "t2"),
            "sent ahead of the checking turn's end"
        );

        for event in edit_only.iter().chain(&check_only) {
            crate::chat::transport::emit(&sink, event.clone());
        }
        let settles = seen
            .events()
            .iter()
            .filter(|e| {
                matches!(
                    e,
                    ChatEvent::TurnVerification {
                        settled_later: true,
                        ..
                    }
                )
            })
            .count();
        assert_eq!(
            settles, 2,
            "a reload's pass resends the settled answer at t1's end, and no second settle"
        );
    }

    /// History can be read for a session that is never spawned. Those outputs
    /// are still cut, and still nothing is stored: a cache per browsed
    /// conversation would have nothing to ever drop it.
    #[test]
    fn browsing_a_dead_sessions_history_cuts_without_caching() {
        let host = ChatHost::at(temp_store());
        let big = "x".repeat(crate::chat::model::TOOL_OUTPUT_CAP + 500);
        let mut events = vec![completed("gone", "toolu_1", &big)];
        host.cut_outputs("gone", &mut events);

        match events.as_slice() {
            [ChatEvent::ToolCallCompleted {
                output,
                output_truncated,
                ..
            }] => {
                assert!(*output_truncated, "the user is still told it was cut");
                assert_eq!(
                    output.as_deref().unwrap_or_default().len(),
                    crate::chat::model::TOOL_OUTPUT_CAP
                );
            }
            other => panic!("expected one completion, got {other:?}"),
        }
        assert_eq!(host.tool_output("gone", "toolu_1"), None);
    }

    /// An id nothing cached reads back as `None` rather than as an error: a
    /// short output, an evicted one and a session that never existed are all
    /// "show what you already have".
    #[test]
    fn an_uncached_output_reads_back_as_nothing() {
        let host = ChatHost::at(temp_store());
        assert_eq!(host.tool_output("never-existed", "toolu_1"), None);
    }

    /// **A webview reload leaves the child running and the store empty.**
    ///
    /// The two frames that say a session is open are sent once, to a subscriber
    /// that the reload destroyed. Without replaying them the tab that picks the
    /// session back up has a live session it cannot tell is live: it reads
    /// neither `started` nor `ready`, so it says "Connecting" for as long as it
    /// is open. An ACP session never recovers, because its handshake happens
    /// once; a Claude one limps until `system/init` re-fires on the next turn.
    #[test]
    fn a_rewired_tab_is_told_what_session_it_just_attached_to() {
        let host = ChatHost::at(temp_store());
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));

        let before = Collector::default();
        let out = sink_out.clone();
        host.spawn_plain("s1", "tab-a", before.emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();

        // The handshake, as a reader thread would deliver it.
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");
        crate::chat::transport::emit(&sink, ready("s1"));
        crate::chat::transport::emit(&sink, started("s1"));
        assert_eq!(before.events().len(), 2);

        let after = Collector::default();
        let outcome = host
            .spawn_plain("s1", "tab-b", after.emit(), spec("s1"), || {
                unreachable!("a live session rewires")
            })
            .unwrap();
        assert_eq!(outcome, Spawned::Rewired);

        let replayed = after.events();
        assert!(
            matches!(replayed.first(), Some(ChatEvent::SessionReady { .. })),
            "ready first, the order a transport sends them in: {replayed:?}"
        );
        assert!(
            matches!(replayed.get(1), Some(ChatEvent::SessionStarted { .. })),
            "and the session it opened: {replayed:?}"
        );
        assert_eq!(replayed.len(), 2, "the identity, not the conversation: {replayed:?}");
    }

    #[test]
    fn a_live_sessions_levers_are_its_catalogue_and_the_last_turns_choice() {
        let host = ChatHost::at(temp_store());
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        host.spawn_plain("s1", "tab-a", Collector::default().emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");
        let opus = ChatModelInfo {
            value: "opus".into(),
            resolved_model: "claude-opus".into(),
            ..Default::default()
        };
        let plan = ChatModeInfo {
            id: "plan".into(),
            label: "Plan".into(),
            hint: String::new(),
        };
        crate::chat::transport::emit(
            &sink,
            ChatEvent::SessionReady {
                session_id: "s1".into(),
                slash_commands: Vec::new(),
                models: vec![opus.clone()],
                modes: vec![plan.clone()],
                account: None,
                capabilities: None,
            },
        );
        crate::chat::transport::emit(&sink, started("s1"));
        crate::chat::transport::emit(
            &sink,
            ChatEvent::TurnStarted {
                session_id: "s1".into(),
                turn_id: "t1".into(),
                agent_initiated: false,
                model: "claude-opus".into(),
                permission_mode: PermissionMode::new("plan"),
                extra: Default::default(),
            },
        );
        let levers = host.levers("s1").expect("a live session has levers");
        assert_eq!(
            (levers.models, levers.modes),
            (vec![opus], vec![plan]),
            "an empty SessionStarted keeps the handshake's"
        );
        assert_eq!(
            (levers.model.as_deref(), levers.mode),
            (Some("claude-opus"), Some(PermissionMode::new("plan")))
        );
        assert_eq!(host.levers("gone"), None);
    }

    /// **The other half of the reload story.** A transport that is about to
    /// replay the conversation must not have `SessionStarted` sent ahead of it:
    /// a consumer reads that event as "the session is open, everything before it
    /// was history", so sending it first closes the window before the history
    /// arrives and every replayed turn reads as work happening now. The
    /// transport emits its own once the replay is done.
    #[test]
    fn a_rewire_withholds_the_open_frame_when_the_agent_will_replay() {
        let host = ChatHost::at(temp_store());
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let replays = Arc::new(AtomicU32::new(0));

        let out = sink_out.clone();
        let asked = replays.clone();
        host.spawn_plain("s3", "tab-a", Collector::default().emit(), spec("s3"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                can_replay: true,
                replays: asked,
                ..Default::default()
            })
        })
        .unwrap();

        let sink = lock(&sink_out).clone().expect("the puppet published its sink");
        crate::chat::transport::emit(&sink, ready("s3"));
        crate::chat::transport::emit(&sink, started("s3"));

        let after = Collector::default();
        host.spawn_plain("s3", "tab-b", after.emit(), spec("s3"), || {
            unreachable!("a live session rewires")
        })
        .unwrap();

        assert_eq!(
            replays.load(Ordering::SeqCst),
            1,
            "the transport is asked exactly once per rewire"
        );
        let replayed = after.events();
        assert!(
            matches!(replayed.as_slice(), [ChatEvent::SessionReady { .. }]),
            "ready clears \"Connecting\"; started is the replay's job: {replayed:?}"
        );
    }

    // An ACP load hands its history back before `SessionStarted`.
    #[test]
    fn a_live_turn_is_recorded_once_and_a_replayed_one_not_at_all() {
        let host = ChatHost::at(temp_store());
        let heard: Arc<Mutex<Vec<(String, String, u64)>>> = Arc::default();
        let tap = heard.clone();
        host.set_publisher(Arc::new(|_, _| {}));
        host.set_on_turn(Arc::new(move |folder, id, tokens, _| {
            lock(&tap).push((folder.to_string(), id.to_string(), tokens))
        }));
        let sink_out: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let out = sink_out.clone();
        let at_repo = StartSpec {
            cwd: "/repo".into(),
            ..spec("s1")
        };
        host.spawn_plain("s1", "tab-a", Collector::default().emit(), at_repo, move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&sink_out).clone().expect("the puppet published its sink");
        let costing = |turn: &str, tokens: u64| {
            let mut event = turn_done("s1", turn);
            if let ChatEvent::TurnCompleted { usage, .. } = &mut event {
                usage.input_tokens = tokens;
            }
            event
        };

        emit(&sink, costing("t0", 5));
        emit(&sink, started("s1"));
        emit(&sink, costing("t1", 7));

        assert_eq!(*lock(&heard), vec![("/repo".to_string(), "s1".to_string(), 7)]);
    }

    /// A rewire before the handshake has nothing to say, and must not invent
    /// a session that is not open yet.
    #[test]
    fn a_rewire_replays_nothing_when_the_session_never_reported_itself() {
        let host = ChatHost::at(temp_store());
        host.spawn_plain("s2", "tab-a", Collector::default().emit(), spec("s2"), || {
            Box::<Puppet>::default()
        })
        .unwrap();

        let after = Collector::default();
        host.spawn_plain("s2", "tab-b", after.emit(), spec("s2"), || {
            unreachable!("a live session rewires")
        })
        .unwrap();

        assert!(
            after.events().is_empty(),
            "nothing handshook, so there is nothing to replay"
        );
    }

    /// A mock child that dies mid-turn. All three consequences are asserted
    /// together because any one of them alone leaves the session id stuck: an
    /// error nobody sees, a map entry nothing will ever drive, or a claim held
    /// by a process that no longer exists.
    #[test]
    fn a_child_dying_mid_turn_reaches_the_sink_drops_the_entry_and_releases_the_claim() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();

        host.registry.claim(
            "s-dies",
            Claim {
                surface: Surface::Chat,
                tab_id: "tab-a".into(),
                child_pid: None,
                tori_pid: std::process::id(),
                agent: "claude".into(),
                profile: "default".into(),
            },
        );
        assert!(host.registry.snapshot().contains_key("s-dies"));

        let sink_holder: Arc<Mutex<Option<Sink>>> = Arc::new(Mutex::new(None));
        let holder = sink_holder.clone();
        host.spawn_plain("s-dies", "tab-a", seen.emit(), spec("s-dies"), move || {
            Box::new(Puppet {
                sink_out: Some(holder),
                ..Default::default()
            })
        })
        .unwrap();

        let sink = lock(&sink_holder)
            .clone()
            .expect("the transport should have received a sink");
        crate::chat::transport::emit(
            &sink,
            ChatEvent::SessionError {
                session_id: "s-dies".to_string(),
                message: "child exited with status 1".to_string(),
                fatal: true,
                needs_sign_in: false,
            },
        );

        assert!(matches!(
            seen.events().first(),
            Some(ChatEvent::SessionError { fatal: true, .. })
        ));
        assert!(!host.is_live("s-dies"), "a dead session must not stay in the map");
        assert!(
            !host.registry.snapshot().contains_key("s-dies"),
            "a dead session must release its claim"
        );
    }

    /// The pacer is wired into the sink the transport writes to, not bolted on
    /// somewhere a second agent could miss.
    ///
    /// Deterministic without a clock injection because the bound is enormous: a
    /// synthetic burst of in-memory pushes finishes several orders of magnitude
    /// inside one 250ms interval, so a hidden session cannot release more than a
    /// handful however loaded the machine is - while the visible one is required
    /// to be exact.
    #[test]
    fn a_hidden_session_is_paced_at_the_sink_and_a_visible_one_is_not() {
        let host = ChatHost::at(temp_store());
        let (seen, holder) = (Collector::default(), Arc::new(Mutex::new(None)));
        let out = holder.clone();
        host.spawn_plain("s1", "tab-a", seen.emit(), spec("s1"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&holder)
            .clone()
            .expect("the transport should have received a sink");

        let fragments: Vec<String> = (0..300).map(|i| format!("{i} ")).collect();
        let burst = |sink: &Sink, id: &str| {
            for text in &fragments {
                crate::chat::transport::emit(
                    &sink.clone(),
                    ChatEvent::TextDelta {
                        session_id: id.into(),
                        turn_id: "t1".into(),
                        text: text.clone(),
                        agent_id: None,
                        at: None,
                    },
                );
            }
        };

        burst(&sink, "s1");
        assert_eq!(seen.events().len(), 300, "a session on screen streams unchanged");

        host.close("s1", EndReason::Closed).unwrap();
        let (seen, holder) = (Collector::default(), Arc::new(Mutex::new(None)));
        let out = holder.clone();
        host.spawn_plain("s2", "tab-b", seen.emit(), spec("s2"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        assert!(host.set_visible("s2", false));
        let sink = lock(&holder)
            .clone()
            .expect("the transport should have received a sink");
        burst(&sink, "s2");
        assert!(seen.events().len() < 10, "a hidden session must not pay per token");

        // And the collapse is a delay rather than a loss, which is the half a
        // count alone would not catch.
        assert!(host.set_visible("s2", true));
        let joined: String = seen
            .events()
            .iter()
            .filter_map(|ev| match ev {
                ChatEvent::TextDelta { text, .. } => Some(text.clone()),
                _ => None,
            })
            .collect();
        assert_eq!(joined, fragments.concat());
    }

    /// A visibility change for a session that has gone is ordinary, not an
    /// error: closing a tab races the effect that reports it left the screen.
    #[test]
    fn a_visibility_change_for_a_dead_session_is_a_no_op() {
        let host = ChatHost::at(temp_store());
        assert!(!host.set_visible("never-existed", false));
    }

    /// A quota frame leaves carrying the account its session is claimed by, so
    /// whatever shows it files it under the login that reported it rather than
    /// under its own idea of which login that was.
    #[test]
    fn a_rate_limit_frame_leaves_stamped_with_the_claimed_account() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        host.registry.claim(
            "s-acct",
            Claim {
                surface: Surface::Chat,
                tab_id: "tab-a".into(),
                child_pid: None,
                tori_pid: std::process::id(),
                agent: "claude".into(),
                profile: "work".into(),
            },
        );
        let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
        let out = holder.clone();
        host.spawn_plain("s-acct", "tab-a", seen.emit(), spec("s-acct"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&holder).clone().expect("the puppet published its sink");
        emit(&sink, started("s-acct"));
        emit(
            &sink,
            ChatEvent::RateLimit {
                session_id: "s-acct".into(),
                status: "allowed".into(),
                resets_at: None,
                limit_type: Some("five_hour".into()),
                utilization: Some(0.2),
                windows: vec![],
                overage_status: None,
                profile: None,
            },
        );

        let stamped = seen.events().into_iter().find_map(|e| match e {
            ChatEvent::RateLimit { profile, .. } => Some(profile),
            _ => None,
        });
        assert_eq!(stamped, Some(Some("work".to_string())));
    }

    /// A non-fatal error is information, not a death sentence: one unparseable
    /// line must not take a working session down.
    #[test]
    fn a_non_fatal_error_leaves_the_session_live() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        host.spawn_plain("s1", "tab-a", seen.emit(), spec("s1"), || Box::<Puppet>::default())
            .unwrap();

        // Emitting through the host's own wrapper is what the transport does.
        assert!(!ends_session(&ChatEvent::SessionError {
            session_id: "s1".into(),
            message: "one bad line".into(),
            fatal: false,
            needs_sign_in: false,
        }));
        assert!(host.is_live("s1"));
    }

    #[test]
    fn dispatch_on_a_dead_session_errors_rather_than_silently_doing_nothing() {
        let host = ChatHost::at(temp_store());
        let err = host.interrupt("nope").unwrap_err();
        assert!(err.contains("nope"), "the error should name the session: {err}");
    }

    /// The listing a restore matches chat tabs against answers in **session
    /// ids**, never the tab that hosts them. `PtyState::live_ids` answers the
    /// other half in tab ids, so the two sets stay disjoint.
    #[test]
    fn live_ids_are_session_ids_not_the_tabs_hosting_them() {
        let host = ChatHost::at(temp_store());
        for (id, tab) in [("s1", "tab-a"), ("s2", "tab-b")] {
            host.spawn_plain(id, tab, Box::new(|_| {}), spec(id), || Box::new(Puppet::default()))
                .unwrap();
        }

        let ids = host.live_ids();

        assert_eq!(ids, vec!["s1", "s2"], "sorted session ids");
        assert!(
            !ids.iter().any(|id| id.starts_with("tab-")),
            "a hosting tab id must not appear in the session listing"
        );
    }

    /// App exit: every child killed, every claim released. A surviving `claude`
    /// would keep its id unclaimable on the next launch and keep appending to
    /// the transcript with nobody reading it.
    #[test]
    fn shutdown_closes_every_child_and_releases_every_claim() {
        let host = ChatHost::at(temp_store());
        let closes = Arc::new(AtomicU32::new(0));

        for (id, tab) in [("s1", "tab-a"), ("s2", "tab-b")] {
            host.registry.claim(
                id,
                Claim {
                    surface: Surface::Chat,
                    tab_id: tab.into(),
                    child_pid: None,
                    tori_pid: std::process::id(),
                    agent: "claude".into(),
                    profile: "default".into(),
                },
            );
            let closed = closes.clone();
            host.spawn_plain(id, tab, Box::new(|_| {}), spec(id), move || {
                Box::new(Puppet {
                    sink_out: None,
                    closed,
                    ..Default::default()
                })
            })
            .unwrap();
        }
        assert_eq!(host.live_ids(), vec!["s1", "s2"]);

        host.shutdown();

        assert_eq!(closes.load(Ordering::SeqCst), 2, "every child must be closed");
        assert!(host.live_ids().is_empty());
        for id in ["s1", "s2"] {
            assert!(
                !host.registry.snapshot().contains_key(id),
                "{id} must have released its claim"
            );
        }
    }

    /// A transport that fails to start must give the session id back, or it
    /// stays held by a session that never existed.
    #[test]
    fn a_failed_start_releases_the_claim_it_was_given() {
        let host = ChatHost::at(temp_store());
        host.registry.claim(
            "s-bad",
            Claim {
                surface: Surface::Chat,
                tab_id: "tab-a".into(),
                child_pid: None,
                tori_pid: std::process::id(),
                agent: "claude".into(),
                profile: "default".into(),
            },
        );

        struct Broken;
        impl AgentTransport for Broken {
            fn start(&mut self, _spec: StartSpec, _sink: Sink) -> Result<(), String> {
                Err("no such file or directory".to_string())
            }
            fn send(&mut self, _b: &[ContentBlock]) -> Result<(), String> {
                Ok(())
            }
            fn steer(&mut self, _b: &[ContentBlock]) -> Result<(), String> {
                Ok(())
            }
            fn interrupt(&mut self) -> Result<(), String> {
                Ok(())
            }
            fn respond_permission(
                &mut self,
                _t: &str,
                _r: &str,
                _d: PermissionDecision,
                _s: PermissionScope,
                _reason: Option<&str>,
            ) -> Result<bool, String> {
                Ok(false)
            }
            fn respond_question(&mut self, _t: &str, _r: &str, _a: &[QuestionAnswer]) -> Result<bool, String> {
                Ok(false)
            }
            fn set_mode(&mut self, _m: PermissionMode) -> Result<(), String> {
                Ok(())
            }
            fn set_model(&mut self, _m: &str, _e: Option<String>) -> Result<(), String> {
                Ok(())
            }
            fn set_config_option(&mut self, _i: &str, _v: &ChatConfigValue) -> Result<(), String> {
                Ok(())
            }
            fn replay(&mut self) -> Result<bool, String> {
                Ok(false)
            }
            fn close(&mut self) -> Result<(), String> {
                Ok(())
            }
            fn child_pid(&self) -> Option<u32> {
                None
            }
        }

        let err = host
            .spawn_plain("s-bad", "tab-a", Box::new(|_| {}), spec("s-bad"), || Box::new(Broken))
            .unwrap_err();
        assert!(err.contains("no such file"));
        assert!(!host.is_live("s-bad"));
        assert!(!host.registry.snapshot().contains_key("s-bad"));
    }

    /// The cross-surface refusal, end to end: one session id opened as a PTY
    /// agent tab and then as chat.
    ///
    /// The transcript assertion is the point. Two live drivers of one id both
    /// append to a single transcript file, producing a record of a conversation
    /// that never happened - measured, not feared. So the test does not just
    /// check the refusal, it checks that nothing was started: the factory is
    /// never called and a stand-in transcript is byte-for-byte unchanged.
    #[test]
    fn one_session_id_cannot_be_opened_as_chat_and_as_a_pty_agent_tab() {
        let host = ChatHost::at(temp_store());
        let id = format!("s-two-surfaces-{}", std::process::id());

        let transcript = std::env::temp_dir().join(format!("{id}.jsonl"));
        std::fs::write(&transcript, "{\"type\":\"user\"}\n{\"type\":\"assistant\"}\n").unwrap();
        let before = std::fs::read(&transcript).unwrap();

        let first = host.registry.claim(
            &id,
            Claim {
                surface: Surface::PtyAgent,
                tab_id: "pty-tab".into(),
                child_pid: None,
                tori_pid: std::process::id(),
                agent: "claude".into(),
                profile: "default".into(),
            },
        );
        assert_eq!(first, ClaimOutcome::Granted { contested: false });

        let second = host.registry.claim(
            &id,
            Claim {
                surface: Surface::Chat,
                tab_id: "chat-tab".into(),
                child_pid: None,
                tori_pid: std::process::id(),
                agent: "claude".into(),
                profile: "default".into(),
            },
        );
        assert_eq!(
            second,
            ClaimOutcome::HeldByOther {
                surface: Surface::PtyAgent,
                tab_id: "pty-tab".to_string()
            }
        );

        // The refused claim is what stops the spawn, so nothing was started.
        let spawns = Arc::new(AtomicU32::new(0));
        let counter = spawns.clone();
        if matches!(second, ClaimOutcome::Granted { .. }) {
            host.spawn_plain(&id, "chat-tab", Box::new(|_| {}), spec(&id), move || {
                counter.fetch_add(1, Ordering::SeqCst);
                Box::<Puppet>::default()
            })
            .unwrap();
        }
        assert_eq!(
            spawns.load(Ordering::SeqCst),
            0,
            "a refused claim must not start a second driver"
        );
        assert_eq!(
            std::fs::read(&transcript).unwrap(),
            before,
            "the refused attempt must not touch the transcript"
        );

        host.registry.forget(&id);
        let _ = std::fs::remove_file(&transcript);
    }

    /// The reverse direction, and the one that decides *where* the guard lives:
    /// a session held by chat must be refused a PTY agent tab.
    ///
    /// `pty_spawn` takes the claim itself rather than trusting the frontend to
    /// call a separate command first, so this asserts the shape that spawn site
    /// depends on. A fresh agent tab passes no session id at all - its id does
    /// not exist until the agent writes a transcript - so nothing is claimed and
    /// nothing can conflict.
    #[test]
    fn a_session_held_by_chat_is_refused_a_pty_agent_tab() {
        let host = ChatHost::at(temp_store());
        let id = format!("s-chat-first-{}", std::process::id());

        host.spawn_plain(&id, "chat-tab", Box::new(|_| {}), spec(&id), || {
            Box::<Puppet>::default()
        })
        .unwrap();
        host.registry.claim(
            &id,
            Claim {
                surface: Surface::Chat,
                tab_id: "chat-tab".into(),
                child_pid: None,
                tori_pid: std::process::id(),
                agent: "claude".into(),
                profile: "default".into(),
            },
        );

        let outcome = host.registry.claim(
            &id,
            Claim {
                surface: Surface::PtyAgent,
                tab_id: "pty-tab".into(),
                child_pid: None,
                tori_pid: std::process::id(),
                agent: "claude".into(),
                profile: "default".into(),
            },
        );
        assert_eq!(
            outcome,
            ClaimOutcome::HeldByOther {
                surface: Surface::Chat,
                tab_id: "chat-tab".to_string()
            }
        );

        // Closing the chat tab hands the session back to the terminal.
        host.close(&id, EndReason::Closed).unwrap();
        assert_eq!(
            host.registry.claim(
                &id,
                Claim {
                    surface: Surface::PtyAgent,
                    tab_id: "pty-tab".into(),
                    child_pid: None,
                    tori_pid: std::process::id(),
                    agent: "claude".into(),
                    profile: "default".into()
                },
            ),
            ClaimOutcome::Granted { contested: false }
        );
        host.registry.forget(&id);
    }

    /// App exit against real processes, not mocks: the children must actually be
    /// dead afterwards. A surviving `claude` keeps its session id unclaimable on
    /// the next launch and keeps appending to a transcript nobody is reading.
    #[test]
    fn shutdown_actually_kills_the_child_processes() {
        use crate::chat::claude_transport::ClaudeTransport;

        let host = ChatHost::at(temp_store());
        let mut ids = Vec::new();
        for n in 0..2 {
            let id = format!("s-exit-{}-{n}", std::process::id());
            host.registry.claim(
                &id,
                Claim {
                    surface: Surface::Chat,
                    tab_id: id.clone(),
                    child_pid: None,
                    tori_pid: std::process::id(),
                    agent: "claude".into(),
                    profile: "default".into(),
                },
            );
            let start = StartSpec {
                session_id: id.clone(),
                program: "/bin/sh".into(),
                // Holds stdin open forever, the way a real chat child does.
                args: vec!["-c".into(), "cat > /dev/null".into()],
                ..Default::default()
            };
            let factory_id = id.clone();
            host.spawn_plain(&id, &id, Box::new(|_| {}), start, move || {
                Box::new(ClaudeTransport::new(factory_id))
            })
            .unwrap();
            ids.push(id);
        }

        let pids: Vec<u32> = ids
            .iter()
            .map(|id| {
                host.registry
                    .snapshot()
                    .get(id)
                    .and_then(|c| c.child_pid)
                    .expect("a claim should record its child pid")
            })
            .collect();
        assert_eq!(pids.len(), 2);

        host.shutdown();

        for pid in pids {
            let mut alive = true;
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
            while std::time::Instant::now() < deadline {
                alive = std::process::Command::new("kill")
                    .args(["-0", &pid.to_string()])
                    .status()
                    .map(|s| s.success())
                    .unwrap_or(false);
                if !alive {
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
            assert!(!alive, "pid {pid} survived shutdown");
        }
        for id in &ids {
            assert!(
                !host.registry.snapshot().contains_key(id),
                "{id} left a stale claim behind"
            );
        }
    }

    /// Installing a second bridge for one session **tears the first one down**.
    ///
    /// Pinned because it is why `chat_spawn` returns early on a remount rather
    /// than falling through. A running child's capture socket path went into its
    /// `--settings` at launch and cannot be changed, so replacing the bridge
    /// would leave the child calling a socket that had just been shut down, and
    /// every later write would lose its diff. This test states the hazard; the
    /// early return in `chat_spawn` is what avoids it.
    #[test]
    fn installing_a_second_bridge_tears_the_first_one_down() {
        let host = ChatHost::at(temp_store());
        let session = format!("rebridge-{}", std::process::id());

        let first = crate::chat::approval::start(Box::new(|_| {})).unwrap();
        let first_dir = first.sock_path().parent().unwrap().to_path_buf();
        host.install_bridge(
            &session,
            SessionBridge::new(first, Arc::new(Mutex::new(SnapshotCache::new(8))), &session),
        );
        assert!(first_dir.exists());

        let second = crate::chat::approval::start(Box::new(|_| {})).unwrap();
        host.install_bridge(
            &session,
            SessionBridge::new(second, Arc::new(Mutex::new(SnapshotCache::new(8))), &session),
        );

        // The first server really stopped serving: its directory is gone once the
        // accept loop released its handle.
        let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
        while first_dir.exists() && std::time::Instant::now() < deadline {
            std::thread::sleep(std::time::Duration::from_millis(20));
        }
        assert!(
            !first_dir.exists(),
            "the replaced bridge must be torn down, which is why a remount must not replace one"
        );

        host.drop_bridge(&session);
    }

    /// **Tearing a bridge down must not leave its settings file behind.**
    ///
    /// That file names a socket path and carries the token that authenticates to
    /// it. Once the server is down the socket is gone, and a readable file
    /// describing how to talk to it is a credential for nothing that should
    /// still be lying about.
    #[test]
    fn a_torn_down_bridge_leaves_no_settings_file_behind() {
        let session = format!("teardown-{}", std::process::id());
        let server = crate::chat::approval::start(Box::new(|_| {})).unwrap();
        let transport = crate::agents::ChatTransport::ClaudeStreamJson;
        let settings = crate::chat::approval::settings_args(
            &session,
            server.sock_path(),
            server.token(),
            transport,
            false,
            None,
            None,
        )
        .unwrap();
        let settings_path = std::path::PathBuf::from(settings.last().unwrap());
        assert!(settings_path.exists(), "the session was launched with a settings file");

        let bridge = SessionBridge::new(server, Arc::new(Mutex::new(SnapshotCache::new(8))), &session);
        bridge.teardown();

        assert!(
            !settings_path.exists(),
            "the settings file holds a token for a socket that no longer exists"
        );
    }

    /// The mock from `transport.rs` records what reached it, which is how the
    /// dispatch routing is checked rather than assumed.
    #[test]
    fn dispatch_routes_each_command_to_the_transport() {
        let host = ChatHost::at(temp_store());
        host.spawn_plain("s1", "tab-a", Box::new(|_| {}), spec("s1"), || {
            Box::<MockTransport>::default()
        })
        .unwrap();

        host.send("s1", vec![ContentBlock::Text { text: "hello".into() }])
            .unwrap();
        host.interrupt("s1").unwrap();
        host.set_mode("s1", PermissionMode::new("plan")).unwrap();
        host.set_model("s1", "claude-opus-5", Some("high".to_string())).unwrap();
        host.set_config_option("s1", "web_search", ChatConfigValue::Flag(true))
            .unwrap();

        // Close goes through the host's own teardown, not straight to the
        // transport, so the map entry and the claim go with it.
        host.dispatch(&ChatCommand::Close {
            session_id: "s1".into(),
        })
        .unwrap();
        assert!(!host.is_live("s1"));
    }

    /// A filled-in form has to reach the transport that is blocked on it, and
    /// the caller has to learn whether it did.
    ///
    /// The bool is the assertion that matters. A question nobody owns means an
    /// answer went nowhere, which is why `answer_question` returns it where
    /// `answer_permission` drops its own: a stale Allow click is routine, a
    /// stale form is a hole in the conversation.
    #[test]
    fn a_question_is_answered_at_the_transport_that_asked_it() {
        let host = ChatHost::at(temp_store());
        host.spawn_plain("s-q", "tab-a", Box::new(|_| {}), spec("s-q"), || {
            Box::<MockTransport>::default()
        })
        .unwrap();

        let answers = vec![QuestionAnswer {
            question: "Which answer channel?".into(),
            picks: vec!["In protocol".into()],
            free_text: None,
        }];
        assert!(
            host.answer_question("s-q", "toolu_4", "op-10", &answers).unwrap(),
            "the mock owns the request, so the answer landed"
        );
        host.dispatch(&ChatCommand::RespondQuestion {
            session_id: "s-q".into(),
            tool_use_id: "toolu_4".into(),
            request_id: "op-10".into(),
            answers,
        })
        .unwrap();

        let err = host.answer_question("s-gone", "toolu_4", "op-10", &[]).unwrap_err();
        assert!(err.contains("no live session"), "{err}");

        host.dispatch(&ChatCommand::Close {
            session_id: "s-q".into(),
        })
        .unwrap();
    }

    fn asked(id: &str, tool_use_id: &str, labels: &[&str]) -> ChatEvent {
        ChatEvent::QuestionRequest {
            session_id: id.into(),
            tool_use_id: tool_use_id.into(),
            request_id: format!("r-{tool_use_id}"),
            agent_id: None,
            questions: vec![ChatQuestion {
                question: "Which one?".into(),
                header: "Pick".into(),
                multi_select: false,
                options: labels
                    .iter()
                    .map(|l| crate::chat::model::ChatQuestionOption {
                        label: l.to_string(),
                        description: String::new(),
                        preview: None,
                    })
                    .collect(),
            }],
        }
    }

    fn permission(id: &str, tool_use_id: &str) -> ChatEvent {
        ChatEvent::PermissionRequest {
            session_id: id.into(),
            tool_use_id: tool_use_id.into(),
            tool_name: "Bash".into(),
            input: serde_json::json!({ "command": "ls" }),
            request_id: format!("r-{tool_use_id}"),
            auto_deny_at_ms: None,
            agent_id: None,
            suggestions: Vec::new(),
        }
    }

    fn wait_for(what: impl Fn() -> bool) -> bool {
        for _ in 0..200 {
            if what() {
                return true;
            }
            std::thread::sleep(std::time::Duration::from_millis(5));
        }
        false
    }

    #[test]
    fn a_side_chat_denies_every_ask_unseen_keeps_questions_and_refuses_a_mode_switch_and_an_allow() {
        let host = ChatHost::at(temp_store());
        let decisions = Arc::new(Mutex::new(Vec::new()));
        let seen = Collector::default();
        crate::chat::side::mark("s-side", "s-parent", crate::chat::side::ReadOnly::Flag("plan"));
        let transport = Puppet {
            owns_answers: true,
            decisions: decisions.clone(),
            ..Default::default()
        };
        host.spawn_plain("s-side", "tab-side", seen.emit(), spec("s-side"), || {
            Box::new(transport)
        })
        .unwrap();
        let emit = host.emitter();
        let mut plan = started("s-side");
        if let ChatEvent::SessionStarted { permission_mode, .. } = &mut plan {
            *permission_mode = PermissionMode::new("plan");
        }
        emit("s-side", plan);

        emit("s-side", permission("s-side", "p-bash"));
        let mut exit = permission("s-side", "p-exit");
        if let ChatEvent::PermissionRequest { tool_name, .. } = &mut exit {
            *tool_name = "ExitPlanMode".into();
        }
        emit("s-side", exit);

        assert!(wait_for(|| lock(&decisions).len() == 2), "{:?}", lock(&decisions));
        assert!(lock(&decisions).iter().all(|(_, d)| *d == PermissionDecision::Deny));
        assert!(!seen
            .events()
            .iter()
            .any(|e| matches!(e, ChatEvent::PermissionRequest { .. })));
        assert!(host.waiting("s-side").is_empty());
        emit("s-side", asked("s-side", "q-side", &["Yes"]));
        assert_eq!(
            waiting_ids(&host, "s-side"),
            ["q-side"],
            "a question still reaches the user"
        );

        let refused = host.set_mode("s-side", PermissionMode::new("default")).unwrap_err();
        assert_eq!(refused, crate::chat::side::REFUSED);
        let allow = host.answer_permission(
            "s-side",
            "p-bash",
            "r-p-bash",
            PermissionDecision::Allow,
            PermissionScope::Once,
            None,
        );
        assert!(allow.is_err());
        let _ = host.close("s-side", EndReason::Closed);
        assert!(!crate::chat::side::is_side("s-side"), "the mark goes with the session");
    }

    #[test]
    fn a_side_chat_that_reports_any_mode_but_plan_is_closed() {
        let host = ChatHost::at(temp_store());
        let closed = Arc::new(AtomicU32::new(0));
        let seen = Collector::default();
        crate::chat::side::mark("s-loose", "s-parent", crate::chat::side::ReadOnly::Flag("plan"));
        let transport = Puppet {
            closed: closed.clone(),
            ..Default::default()
        };
        host.spawn_plain("s-loose", "tab-loose", seen.emit(), spec("s-loose"), || {
            Box::new(transport)
        })
        .unwrap();
        host.emitter()("s-loose", started("s-loose"));

        assert!(wait_for(|| closed.load(Ordering::SeqCst) == 1));
        assert!(!host.is_live("s-loose"));
        assert!(seen.events().iter().any(
            |e| matches!(e, ChatEvent::SessionError { fatal: true, message, .. } if message.contains("read-only"))
        ));
        assert!(!crate::chat::side::is_side("s-loose"));
    }

    fn mode_option(id: &str, current: &str) -> ChatEvent {
        let choice = |value: &str| super::super::model::ChatConfigChoice {
            value: value.into(),
            label: value.into(),
            description: String::new(),
        };
        ChatEvent::ConfigOptions {
            session_id: id.to_string(),
            options: vec![super::super::model::ChatConfigOption {
                id: "mode".into(),
                name: "Mode".into(),
                description: String::new(),
                category: "mode".into(),
                disabled: false,
                note: String::new(),
                kind: ChatConfigKind::Select {
                    current: current.into(),
                    choices: vec![choice("agent"), choice("read-only")],
                },
            }],
        }
    }

    #[test]
    fn an_acp_side_chat_sends_nothing_until_read_only_is_confirmed_and_closes_when_it_leaves() {
        let host = ChatHost::at(temp_store());
        let closed = Arc::new(AtomicU32::new(0));
        let options_set = Arc::new(Mutex::new(Vec::new()));
        let seen = Collector::default();
        crate::chat::side::mark("s-acp", "s-parent", crate::chat::side::ReadOnly::Option("read-only"));
        let transport = Puppet {
            closed: closed.clone(),
            options_set: options_set.clone(),
            ..Default::default()
        };
        host.spawn_plain("s-acp", "tab-acp", seen.emit(), spec("s-acp"), || Box::new(transport))
            .unwrap();
        let emit = host.emitter();
        let text = || vec![ContentBlock::Text { text: "why?".into() }];

        emit("s-acp", started("s-acp"));
        emit("s-acp", mode_option("s-acp", "agent"));
        assert!(host.is_live("s-acp"), "its opening mode is not a departure");
        assert!(host.send("s-acp", text()).is_err());
        assert!(wait_for(|| lock(&options_set).len() == 1));
        assert_eq!(
            lock(&options_set)[0],
            ("mode".to_string(), ChatConfigValue::Value("read-only".into()))
        );

        emit("s-acp", mode_option("s-acp", "read-only"));
        host.send("s-acp", text()).unwrap();

        emit("s-acp", mode_option("s-acp", "agent"));
        assert!(wait_for(|| closed.load(Ordering::SeqCst) == 1));
        assert!(seen.events().iter().any(
            |e| matches!(e, ChatEvent::SessionError { fatal: true, message, .. } if message.contains("read-only"))
        ));
        assert!(!crate::chat::side::is_side("s-acp"));
    }

    #[test]
    fn an_acp_side_chat_whose_agent_offers_no_mode_is_closed() {
        let host = ChatHost::at(temp_store());
        let closed = Arc::new(AtomicU32::new(0));
        crate::chat::side::mark("s-nomode", "s-parent", crate::chat::side::ReadOnly::Option("read-only"));
        let transport = Puppet {
            closed: closed.clone(),
            ..Default::default()
        };
        host.spawn_plain("s-nomode", "tab-nomode", Box::new(|_| {}), spec("s-nomode"), || {
            Box::new(transport)
        })
        .unwrap();
        host.emitter()(
            "s-nomode",
            ChatEvent::ConfigOptions {
                session_id: "s-nomode".into(),
                options: Vec::new(),
            },
        );
        assert!(wait_for(|| closed.load(Ordering::SeqCst) == 1));
    }

    fn waiting_ids(host: &ChatHost, id: &str) -> Vec<String> {
        host.waiting(id).iter().map(|w| w.id().to_string()).collect()
    }

    #[test]
    fn a_waiting_prompt_goes_with_a_tab_answer_a_completed_call_a_turn_end_and_a_session_end() {
        let host = ChatHost::at(temp_store());
        host.spawn_plain("s-w", "tab-a", Box::new(|_| {}), spec("s-w"), || {
            Box::<MockTransport>::default()
        })
        .unwrap();
        let emit = host.emitter();

        emit("s-w", asked("s-w", "q1", &["Yes"]));
        emit("s-w", permission("s-w", "p1"));
        emit("s-w", permission("s-w", "p2"));
        assert_eq!(waiting_ids(&host, "s-w"), ["q1", "p1", "p2"]);

        host.answer_question("s-w", "q1", "r-q1", &[]).unwrap();
        emit("s-w", completed("s-w", "p2", "denied: nobody answered"));
        assert_eq!(waiting_ids(&host, "s-w"), ["p1"]);

        emit("s-w", turn_done("s-w", "t1"));
        assert!(host.waiting("s-w").is_empty());

        emit("s-w", permission("s-w", "p3"));
        emit(
            "s-w",
            ChatEvent::SessionEnded {
                session_id: "s-w".into(),
                reason: None,
            },
        );
        assert!(host.waiting("s-w").is_empty());
        assert!(lock(&host.waiting).is_empty(), "nothing kept for a dead session");
    }

    #[test]
    fn settle_answers_a_question_and_a_permission_and_errors_when_nothing_waits() {
        let host = ChatHost::at(temp_store());
        let owner = || {
            Box::new(Puppet {
                owns_answers: true,
                ..Default::default()
            }) as Box<dyn AgentTransport>
        };
        host.spawn_plain("s-a", "tab-a", Box::new(|_| {}), spec("s-a"), owner)
            .unwrap();
        let emit = host.emitter();

        emit("s-a", asked("s-a", "q1", &["Yes", "No"]));
        emit("s-a", permission("s-a", "p1"));
        host.settle("s-a", "q1", &["yes".into()]).unwrap();
        let err = host.settle("s-a", "q1", &["yes".into()]).unwrap_err();
        assert!(err.contains("already answered or gone"), "{err}");

        let err = host.settle("s-a", "p1", &["maybe".into()]).unwrap_err();
        assert!(err.contains("allow or deny"), "{err}");
        host.settle("s-a", "p1", &["Allow".into()]).unwrap();
        assert!(host.waiting("s-a").is_empty());

        emit("s-a", asked("s-a", "q2", &["Yes"]));
        let err = host.settle("s-a", "q2", &["a".into(), "b".into()]).unwrap_err();
        assert!(err.contains("answer each"), "{err}");
        host.answer_question("s-a", "q2", "r-q2", &[]).unwrap();
        let err = host.settle("s-a", "q2", &["yes".into()]).unwrap_err();
        assert!(
            err.contains("already answered or gone"),
            "answered in the tab first: {err}"
        );

        let ChatEvent::QuestionRequest { questions, .. } = asked("s-a", "q3", &["Yes", "No"]) else {
            unreachable!()
        };
        assert_eq!(answer_to(&questions[0], "no").picks, ["No"]);
        assert_eq!(answer_to(&questions[0], "later").free_text.as_deref(), Some("later"));
    }

    #[test]
    fn waiting_permissions_span_sessions_and_say_when_they_change() {
        let host = ChatHost::at(temp_store());
        let changes = Arc::new(AtomicU32::new(0));
        let counted = changes.clone();
        host.set_on_waiting(Arc::new(move || {
            counted.fetch_add(1, Ordering::SeqCst);
        }));
        let owner = || {
            Box::new(Puppet {
                owns_answers: true,
                ..Default::default()
            }) as Box<dyn AgentTransport>
        };
        for id in ["s-1", "s-2"] {
            host.spawn_plain(id, "tab", Box::new(|_| {}), spec(id), owner).unwrap();
        }
        let emit = host.emitter();
        emit("s-1", permission("s-1", "p1"));
        emit("s-1", asked("s-1", "q1", &["Yes"]));
        emit("s-2", permission("s-2", "p2"));
        emit("s-2", permission("s-2", "p3"));
        let mut ids: Vec<String> = host.waiting_permissions().into_iter().map(|w| w.session).collect();
        ids.sort();
        assert_eq!(ids, ["s-1", "s-2", "s-2"], "questions are not permissions");
        assert_eq!(changes.load(Ordering::SeqCst), 3, "a question is not a permission");

        host.settle_permission("s-1", "p1", PermissionDecision::Allow, PermissionScope::Project)
            .unwrap();
        emit("s-2", completed("s-2", "p2", "denied: nobody answered"));
        emit(
            "s-2",
            ChatEvent::TextDelta {
                session_id: "s-2".into(),
                turn_id: "t1".into(),
                agent_id: None,
                text: "x".into(),
                at: None,
            },
        );
        assert_eq!(host.waiting_permissions().len(), 1);
        assert_eq!(changes.load(Ordering::SeqCst), 5, "an unrelated frame changes nothing");
    }

    #[test]
    fn a_group_allow_answers_only_what_was_listed() {
        let host = ChatHost::at(temp_store());
        let owner = || {
            Box::new(Puppet {
                owns_answers: true,
                ..Default::default()
            }) as Box<dyn AgentTransport>
        };
        host.spawn_plain("s-g", "tab", Box::new(|_| {}), spec("s-g"), owner)
            .unwrap();
        let emit = host.emitter();
        emit("s-g", permission("s-g", "p1"));
        emit("s-g", permission("s-g", "p2"));
        let listed = ["p1", "p2"];
        emit("s-g", completed("s-g", "p2", "denied: nobody answered"));
        emit("s-g", permission("s-g", "p3"));

        let allowed = listed
            .iter()
            .filter(|id| {
                host.settle_permission("s-g", id, PermissionDecision::Allow, PermissionScope::Project) == Ok(true)
            })
            .count();
        assert_eq!((allowed, listed.len() - allowed), (1, 1));
        assert_eq!(waiting_ids(&host, "s-g"), ["p3"]);
    }

    fn published(host: &ChatHost) -> Arc<Mutex<Vec<(String, String)>>> {
        let seen: Arc<Mutex<Vec<(String, String)>>> = Arc::default();
        let into = seen.clone();
        host.set_publisher(Arc::new(move |id, data| {
            assert_eq!(data["id"], id);
            let kind = match data["reason"].as_str() {
                Some(reason) => format!("{} {reason}", data["kind"].as_str().unwrap()),
                None => data["kind"].as_str().unwrap().to_string(),
            };
            lock(&into).push((kind, id.to_string()));
        }));
        seen
    }

    fn began_then_ended(id: &str, reason: &str) -> Vec<(String, String)> {
        vec![
            ("session.started".into(), id.into()),
            (format!("session.ended {reason}"), id.into()),
        ]
    }

    #[test]
    fn a_closed_session_is_announced_once_each_way_and_a_rewire_says_nothing() {
        let host = ChatHost::at(temp_store());
        let seen = published(&host);
        host.spawn_plain("s-life", "tab", Collector::default().emit(), spec("s-life"), || {
            Box::new(Puppet::default())
        })
        .unwrap();
        host.spawn_plain(
            "s-life",
            "tab",
            Collector::default().emit(),
            spec("s-life"),
            || unreachable!(),
        )
        .unwrap();
        host.close("s-life", EndReason::Closed).unwrap();
        host.close("s-life", EndReason::Closed).unwrap();
        assert_eq!(*lock(&seen), began_then_ended("s-life", "closed"));
    }

    #[test]
    fn a_session_closed_as_killed_says_so() {
        let host = ChatHost::at(temp_store());
        let seen = published(&host);
        host.spawn_plain("s-kill", "tab", Collector::default().emit(), spec("s-kill"), || {
            Box::new(Puppet::default())
        })
        .unwrap();
        host.close("s-kill", EndReason::Killed).unwrap();
        host.close("s-kill", EndReason::Closed).unwrap();
        assert_eq!(*lock(&seen), began_then_ended("s-kill", "killed"));
    }

    #[test]
    fn a_fatal_event_ends_it_and_a_later_close_does_not_end_it_again() {
        let host = ChatHost::at(temp_store());
        let seen = published(&host);
        let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
        let out = holder.clone();
        host.spawn_plain(
            "s-fatal",
            "tab",
            Collector::default().emit(),
            spec("s-fatal"),
            move || {
                Box::new(Puppet {
                    sink_out: Some(out),
                    ..Default::default()
                })
            },
        )
        .unwrap();
        let sink = lock(&holder).clone().unwrap();
        emit(
            &sink,
            ChatEvent::SessionEnded {
                session_id: "s-fatal".into(),
                reason: None,
            },
        );
        host.close("s-fatal", EndReason::Closed).unwrap();
        assert_eq!(*lock(&seen), began_then_ended("s-fatal", "died"));
    }

    #[test]
    fn a_child_that_dies_at_once_still_ends_after_it_began() {
        let host = ChatHost::at(temp_store());
        let seen = published(&host);
        host.spawn_plain("s-quick", "tab", Collector::default().emit(), spec("s-quick"), || {
            Box::new(Puppet {
                dies_on_start: true,
                ..Default::default()
            })
        })
        .unwrap();
        host.close("s-quick", EndReason::Closed).unwrap();
        assert_eq!(*lock(&seen), began_then_ended("s-quick", "died"));
    }

    #[test]
    fn a_start_that_fails_is_announced_as_ended() {
        let host = ChatHost::at(temp_store());
        let seen = published(&host);
        let result = host.spawn_plain("s-never", "tab", Collector::default().emit(), spec("s-never"), || {
            Box::new(Puppet {
                refuses_start: true,
                ..Default::default()
            })
        });
        assert!(result.is_err());
        assert_eq!(*lock(&seen), began_then_ended("s-never", "died"));
    }

    fn turn_started(id: &str, turn: &str, agent_initiated: bool) -> ChatEvent {
        ChatEvent::TurnStarted {
            session_id: id.into(),
            turn_id: turn.into(),
            agent_initiated,
            model: "m".into(),
            permission_mode: super::super::model::PermissionMode::new("default"),
            extra: Default::default(),
        }
    }

    fn turn_completed(id: &str, turn: &str) -> ChatEvent {
        ChatEvent::TurnCompleted {
            session_id: id.into(),
            turn_id: turn.into(),
            outcome: super::super::model::TurnOutcome::Cancelled,
            stop_reason: None,
            usage: Default::default(),
            cost_usd: None,
            permission_denials: vec![],
            extra: Default::default(),
        }
    }

    #[test]
    fn a_session_is_in_a_turn_from_its_start_to_its_end() {
        let host = ChatHost::at(temp_store());
        let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
        let out = holder.clone();
        host.spawn_plain(
            "s-open",
            "tab",
            Collector::default().emit(),
            spec("s-open"),
            move || {
                Box::new(Puppet {
                    sink_out: Some(out),
                    ..Default::default()
                })
            },
        )
        .unwrap();
        let sink = lock(&holder).clone().unwrap();

        emit(&sink, started("s-open"));
        assert_eq!(host.open_turn("s-open"), None);
        emit(&sink, turn_started("s-open", "turn-3", false));
        assert_eq!(host.open_turn("s-open").as_deref(), Some("turn-3"));
        emit(&sink, turn_completed("s-open", "turn-3"));
        assert_eq!(host.open_turn("s-open"), None);
    }

    #[test]
    fn a_plan_is_shown_under_the_turn_it_was_set_in_and_refused_outside_one() {
        let host = ChatHost::at(temp_store());
        let seen = Collector::default();
        let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
        let out = holder.clone();
        host.spawn_plain("s-plan", "tab", seen.emit(), spec("s-plan"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&holder).clone().unwrap();
        let items = vec![PlanItem {
            text: "write it".into(),
            status: super::super::model::PlanItemStatus::InProgress,
        }];
        let plans = || {
            seen.events()
                .into_iter()
                .filter(|e| matches!(e, ChatEvent::PlanUpdate { .. }))
                .collect::<Vec<_>>()
        };

        emit(&sink, started("s-plan"));
        assert!(host.set_plan("s-plan", items.clone()).is_err());
        assert!(plans().is_empty());

        emit(&sink, turn_started("s-plan", "turn-1", false));
        host.set_plan("s-plan", items.clone()).unwrap();
        assert_eq!(
            plans(),
            [ChatEvent::PlanUpdate {
                session_id: "s-plan".into(),
                turn_id: "turn-1".into(),
                items,
            }]
        );
    }

    #[test]
    fn a_turn_names_who_started_it_and_a_steer_into_a_running_turn_names_nobody() {
        let host = ChatHost::at(temp_store());
        let seen: Arc<Mutex<Vec<serde_json::Value>>> = Arc::default();
        let into = seen.clone();
        host.set_publisher(Arc::new(move |_, data| {
            if data["kind"] == "session.turn_started" {
                lock(&into).push(data["by"].clone());
            }
        }));
        let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
        let out = holder.clone();
        host.spawn_plain("s-by", "tab", Collector::default().emit(), spec("s-by"), move || {
            Box::new(Puppet {
                sink_out: Some(out),
                ..Default::default()
            })
        })
        .unwrap();
        let sink = lock(&holder).clone().unwrap();
        let text = || vec![ContentBlock::Text { text: "hi".into() }];

        emit(&sink, started("s-by"));
        emit(&sink, turn_started("s-by", "t1", false));
        host.deliver("s-by", text(), true, TurnBy::Session("other".into()))
            .unwrap();
        emit(&sink, turn_completed("s-by", "t1"));
        host.send("s-by", text()).unwrap();
        emit(&sink, turn_started("s-by", "t2", false));
        emit(&sink, turn_completed("s-by", "t2"));

        host.deliver("s-by", text(), false, TurnBy::Session("other".into()))
            .unwrap();
        emit(&sink, turn_started("s-by", "t3", false));
        emit(&sink, turn_completed("s-by", "t3"));
        emit(&sink, turn_started("s-by", "t4", true));

        assert_eq!(
            *lock(&seen),
            [
                serde_json::json!("user"),
                serde_json::json!("user"),
                serde_json::json!({ "session": "other" }),
                serde_json::json!("agent"),
            ]
        );
    }

    #[test]
    fn a_conversation_handed_back_before_its_session_started_is_not_announced() {
        let host = ChatHost::at(temp_store());
        let seen = published(&host);
        let holder: Arc<Mutex<Option<Sink>>> = Arc::default();
        let out = holder.clone();
        host.spawn_plain(
            "s-load",
            "tab",
            Collector::default().emit(),
            spec("s-load"),
            move || {
                Box::new(Puppet {
                    sink_out: Some(out),
                    ..Default::default()
                })
            },
        )
        .unwrap();
        let sink = lock(&holder).clone().unwrap();
        emit(&sink, turn_started("s-load", "old", false));
        emit(&sink, turn_completed("s-load", "old"));
        emit(&sink, started("s-load"));
        emit(&sink, turn_started("s-load", "new", false));
        assert_eq!(
            *lock(&seen),
            [
                ("session.started".to_string(), "s-load".to_string()),
                ("session.turn_started".into(), "s-load".into())
            ]
        );
    }
}
