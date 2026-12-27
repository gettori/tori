//! Every socket method as one row: name, description, params schema, who may
//! call it and how it reaches the backend. The dispatcher and `tori mcp`'s
//! `tools/list` both read it, so a row added here is served and published.

use crate::artifacts::Op;
use schemars::{json_schema, schema_for, JsonSchema, Schema};
use serde_json::{json, Value};

use super::approvals::Draft;
use super::auth::{Caller, Principal};
use super::frame::{RpcError, INTERNAL_ERROR, INVALID_PARAMS, REFUSED};
use super::phone::{self, MIN_PHONE_PROTOCOL, PHONE_PROTOCOL};
use super::server::{
    params, AccountsListParams, AgentsListParams, AllowGroupParams, AskAnswerParams, AskParams, AskWaitParams,
    AttachmentWriteParams, Backend, BranchAttachParams, BudgetParams, CallerParams, CheckParams, CheckpointDiffParams,
    CheckpointParams, CheckpointsParams, CloseParams, DigestLookedParams, DigestParams, DraftParams, HandoffParams,
    HistoryParams, HoldResolveParams, InfoParams, InterruptParams, IssueGetParams, IssuesAssignedParams,
    ItemUpdateParams, LinkBranchParams, ListParams, LogParams, LoopParams, MintParams, ModeParams, ModelParams,
    NeedsYouSeenParams, OpenParams, PendingParams, PlanSetParams, PortParams, PrCheckLogParams, PrCreateParams,
    PrGetParams, PrMergeParams, PrPushParams, PrWatchParams, ProjectIconParams, ProjectSetParams, PromptRef,
    ProvenanceParams, PushSetParams, RenameParams, RevealParams, ReviewMarkParams, ReviewSubmitParams,
    ScheduleAddParams, ScheduleIdParams, SessionAnswerParams, SetupParams, SpawnParams, SteerParams, TailParams,
    TopicPromoteParams, UnitsGitParams, UnitsPrParams, UnitsSyncParams, WaitParams, WorktreeParams,
    WorktreeRemoveParams, UNITS_GIT_MAX,
};
use super::server::{
    ArtifactCreateParams, ArtifactDeleteParams, ArtifactEditParams, ArtifactReadParams, ArtifactRenameParams,
    ArtifactUpdateParams, AttemptNewParams, BackstopListParams, BackstopRestoreParams, ChatCallParams,
    ChatDeleteParams, ChatNewParams, ChatRequestAcceptParams, ChatRequestDiscardParams, ChatRequestsParams,
    FolderAttachParams, FolderDetachParams, FolderNewParams, HistoryListParams, HistoryRestoreParams,
    IssueForgetParams, IssueRecordParams, IssueReposParams, IssueReposSetParams, PrCommentParams, PrListParams,
    PrNumberParams, PrThreadReplyParams, PrThreadResolveParams, PrThreadsParams, ProjectIconSetParams,
    ProjectMoveParams, ProjectRemoveParams, RelationsParams, RescueListParams, RescueRestoreParams, RunStartParams,
    RunStopParams, SecondOpinionListParams, SecondOpinionRunParams, SessionUnlinkParams, SharedFileParams,
    SharedListParams, SpaceOrderParams, SpaceParams, TopicIdParams, TopicIssueParams, TopicMemberAddParams,
    TopicMemberDemoteParams, TopicMemberMoveParams, TopicMemberOrderParams, TopicMemberParams,
    TopicMemberRelocateParams, TopicMemberRenameParams, TopicNewParams, TopicRenameParams, TopicSpaceParams,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CallerKind {
    Local,
    Outside,
    Terminal,
    Chat,
    Worker,
    Device,
    Browser,
}

impl CallerKind {
    pub fn of(principal: &Principal) -> Self {
        match principal {
            Principal::Local => Self::Local,
            Principal::Outside(_) => Self::Outside,
            Principal::Session(Caller::Terminal(_)) => Self::Terminal,
            Principal::Session(Caller::Chat(_)) => Self::Chat,
            Principal::Device(_) => Self::Device,
            Principal::Browser(_) => Self::Browser,
        }
    }

    pub fn name(self) -> &'static str {
        match self {
            Self::Local => "local",
            Self::Outside => "outside",
            Self::Terminal => "terminal",
            Self::Chat => "chat",
            Self::Worker => "worker",
            Self::Device => "device",
            Self::Browser => "browser",
        }
    }
}

const ANYONE: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Worker,
];
const NOT_WORKERS: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
];
// Nothing in a Tori tab or chat can start a spend.
const OUTSIDE_AND_DEVICES: &[CallerKind] = &[CallerKind::Local, CallerKind::Outside, CallerKind::Device];
// A paired device never acts outward.
const ANYONE_AND_DEVICES: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Worker,
    CallerKind::Device,
];
const NOT_WORKERS_AND_DEVICES: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Device,
];
const ANYONE_DEVICES_AND_BROWSER: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Worker,
    CallerKind::Device,
    CallerKind::Browser,
];
const ANYONE_AND_BROWSER: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Worker,
    CallerKind::Browser,
];
const NOT_WORKERS_AND_BROWSER: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Browser,
];
const NOT_WORKERS_DEVICES_AND_BROWSER: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Outside,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Device,
    CallerKind::Browser,
];
// What a phone's screens read and switch, kept off every agent's tool list.
const SCREENS: &[CallerKind] = &[CallerKind::Local, CallerKind::Outside, CallerKind::Device];
// An rm -rf with no undo: the Mac, or an agent the confirm gate makes ask first.
// An outside shell and a phone would run it with nobody asked.
const LOCAL_AND_AGENTS: &[CallerKind] = &[CallerKind::Local, CallerKind::Terminal, CallerKind::Chat];
// A person's own say over a session's permissions: a phone is one, but anything
// holding the file token is an outside shell.
const LOCAL_AND_DEVICES: &[CallerKind] = &[CallerKind::Local, CallerKind::Device];
// Answering as the person stays off an outside shell, whose answer nobody vouches for.
const ANSWERERS: &[CallerKind] = &[
    CallerKind::Local,
    CallerKind::Terminal,
    CallerKind::Chat,
    CallerKind::Device,
    CallerKind::Browser,
];
const CHATS: &[CallerKind] = &[CallerKind::Chat];
const DEVICES: &[CallerKind] = &[CallerKind::Device];
const BROWSER: &[CallerKind] = &[CallerKind::Browser];

const DEVICES_AND_BROWSER: &[CallerKind] = &[CallerKind::Device, CallerKind::Browser];
const ARTIFACT_MAKERS: &[CallerKind] = &[CallerKind::Chat, CallerKind::Terminal, CallerKind::Worker];
const ARTIFACT_REFUSAL: &str = "an artifact records the session that made it, so only an agent Tori runs makes one";
const WATCH_REFUSAL: &str =
    "a watch wakes its chat with a new turn, so only a chat you drive can hold one; an autopilot worker's pull request already reaches the autopilot";

pub const ASK_OUTSIDE_A_CHAT: &str =
    "a plain question shows in a chat panel; a terminal tab or a shell outside Tori may ask for an approval only";
/// What a worker is told on every row that leaves it out, in place of the row's own `refusal`.
pub const WORKER_REFUSAL: &str = "a worker never spawns or steers; finish your turn and your spawner reads it";

type Call = fn(&dyn Backend, &Principal, &Value) -> Result<Value, RpcError>;
pub type Confirm = fn(&Value) -> Result<(Draft, Option<String>), RpcError>;

pub struct Method {
    pub name: &'static str,
    pub description: &'static str,
    pub params: fn() -> Schema,
    pub callers: &'static [CallerKind],
    /// Appended to the dispatcher's refusal of a caller kind not in `callers`.
    pub refusal: Option<&'static str>,
    /// Its effect is visible outside this machine, so the harness asks before it runs in a foreground session.
    pub outward: bool,
    /// It deletes or ends something, so an agent's call asks first: the harness in a foreground session, an approval in a background one or a terminal tab.
    pub confirm: Option<Confirm>,
    /// Only these are open to a side chat, which may write to no tree, session, autopilot, Inbox or forge.
    pub read_only: bool,
    pub call: Call,
}

fn schema<T: JsonSchema>() -> Schema {
    schema_for!(T)
}

fn no_params() -> Schema {
    json_schema!({ "type": "object", "properties": {} })
}

pub static METHODS: &[Method] = &[
    Method {
        name: "sessions.list",
        description: "List agent sessions, newest first, with whether each is live and its state.",
        params: schema::<ListParams>,
        callers: ANYONE_DEVICES_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.sessions_list(params(v)?),
    },
    Method {
        name: "session.tail",
        description: "The last events of a session's conversation, tool outputs capped.",
        params: schema::<TailParams>,
        callers: ANYONE_DEVICES_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.session_tail(p, params(v)?),
    },
    Method {
        name: "caller",
        description: "Who is calling: the session or terminal tab this connection belongs to, and its agent, account and folder.",
        params: schema::<CallerParams>,
        callers: ANYONE_DEVICES_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| {
            let CallerParams { protocol } = params(v)?;
            let mut me = b.caller(p)?;
            if let Some(me) = me.as_object_mut() {
                me.insert("kind".into(), json!(b.kind(p).name()));
                if matches!(p, Principal::Device(_)) {
                    let update = phone::update(protocol, MIN_PHONE_PROTOCOL..=PHONE_PROTOCOL);
                    me.insert("update".into(), json!(update));
                }
            }
            Ok(me)
        },
    },
    Method {
        name: "session.history",
        description: "A session's conversation a page at a time, newest first: whole turns up to limit, at most 500 events. Pass a reply's next as before for the page before it; next is null at the start.",
        params: schema::<HistoryParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.session_history(p, params(v)?),
    },
    Method {
        name: "session.interrupt",
        description: "Stop a live chat session's current turn. A chat stops only a session it started.",
        params: schema::<InterruptParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_interrupt(p, params(v)?),
    },
    Method {
        name: "session.rename",
        description: "Name a session, or clear its name with null, as the sidebar's Rename does.",
        params: schema::<RenameParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.session_rename(params(v)?),
    },
    Method {
        name: "session.call",
        description: "What the chat panel reads and does on a chat: a tool call's diff or full output, the session's diff, reverting one hunk a tool call wrote, or setting one of the agent's config options.",
        params: schema::<ChatCallParams>,
        callers: LOCAL_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_call(p, params(v)?),
    },
    Method {
        name: "session.close",
        description: "End a live chat session, as closing its tab does. Its transcript stays in the worktree's history and it resumes from there. A chat closes only a session it started. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"session.close\", id}` with the same id.",
        params: schema::<CloseParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: Some(|v| {
            let p: CloseParams = params(v)?;
            Ok((Draft::SessionClose { id: p.id }, p.approval_id))
        }),
        read_only: false,
        call: |b, p, v| b.session_close(p, params(v)?),
    },
    Method {
        name: "worktree.remove",
        description: "Remove a worktree and keep its branch. Refused while it has uncommitted changes or a live session. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"worktree.remove\", folder}` with the same folder.",
        params: schema::<WorktreeRemoveParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: Some(|v| {
            let p: WorktreeRemoveParams = params(v)?;
            Ok((Draft::WorktreeRemove { folder: p.folder }, p.approval_id))
        }),
        read_only: false,
        call: |b, _, v| b.worktree_remove(params(v)?),
    },
    Method {
        name: "branch.attach",
        description: "Show an existing local branch in a project's sidebar, by name.",
        params: schema::<BranchAttachParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.branch_attach(params(v)?),
    },
    Method {
        name: "space.new",
        description: "Make a space: a folder in Tori's base folder, with its icon and colour.",
        params: schema::<SpaceParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.space_new(params(v)?),
    },
    Method {
        name: "space.edit",
        description: "Set a space's icon and colour.",
        params: schema::<SpaceParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.space_edit(params(v)?),
    },
    Method {
        name: "space.order",
        description: "Set the order the spaces show in.",
        params: schema::<SpaceOrderParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.space_order(params(v)?),
    },
    Method {
        name: "topic.new",
        description: "Make a Topic over several repositories, each a worktree on one branch or a reference.",
        params: schema::<TopicNewParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_new(params(v)?),
    },
    Method {
        name: "topic.rename",
        description: "Rename a Topic.",
        params: schema::<TopicRenameParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_rename(params(v)?),
    },
    Method {
        name: "topic.space",
        description: "List a Topic in a space's tree, which must hold every member, or in Topics with a null space.",
        params: schema::<TopicSpaceParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_space(params(v)?),
    },
    Method {
        name: "topic.delete",
        description: "Delete a Topic's record. Its worktrees and branches stay as they are. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"topic.delete\", topic_id}` with the same id.",
        params: schema::<TopicIdParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: Some(|v| {
            let p: TopicIdParams = params(v)?;
            Ok((Draft::TopicDelete { topic_id: p.topic_id }, p.approval_id))
        }),
        read_only: false,
        call: |b, _, v| b.topic_delete(params(v)?),
    },
    Method {
        name: "topic.member.add",
        description: "Add a repository to a Topic, or move a worktree the user already has into it.",
        params: schema::<TopicMemberAddParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_member_add(params(v)?),
    },
    Method {
        name: "topic.member.order",
        description: "Set the order a Topic's members show in.",
        params: schema::<TopicMemberOrderParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_member_order(params(v)?),
    },
    Method {
        name: "topic.promote",
        description: "Give a Topic's reference member its own worktree on the Topic branch, as the sidebar's Promote does.",
        params: schema::<TopicMemberParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_promote(params(v)?),
    },
    Method {
        name: "topic.member.demote",
        description: "Remove a Topic member's worktree and keep the member as a reference, its branch kept, as the sidebar's Remove worktree does. Refused while the worktree has uncommitted changes or a live session. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"topic.member.demote\", topic_id, repo_path}` with the same values.",
        params: schema::<TopicMemberDemoteParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: Some(|v| {
            let p: TopicMemberDemoteParams = params(v)?;
            Ok((
                Draft::TopicDemote {
                    topic_id: p.topic_id,
                    repo_path: p.repo_path,
                },
                p.approval_id,
            ))
        }),
        read_only: false,
        call: |b, _, v| b.topic_member_demote(params(v)?),
    },
    Method {
        name: "topic.member.remove",
        description: "Take a repository out of a Topic's record. Its worktree and branch stay on disk. A Topic keeps at least one member.",
        params: schema::<TopicMemberParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_member_remove(params(v)?),
    },
    Method {
        name: "topic.member.move",
        description: "Move a member's worktree from one Topic to another in one write. Nothing in git changes, and on a refusal it stays in the first Topic.",
        params: schema::<TopicMemberMoveParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_member_move(params(v)?),
    },
    Method {
        name: "topic.member.rename",
        description: "Set the name a Topic member shows under.",
        params: schema::<TopicMemberRenameParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_member_rename(params(v)?),
    },
    Method {
        name: "topic.member.relocate",
        description: "Point a Topic member at its repository's new folder after the repository moved, and repair its worktree. Refused while a live session runs in the member's worktree.",
        params: schema::<TopicMemberRelocateParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_member_relocate(params(v)?),
    },
    Method {
        name: "topic.member.retry",
        description: "Build a Topic member again after it failed: its worktree on the Topic branch, or its reference checkout.",
        params: schema::<TopicMemberParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_member_retry(params(v)?),
    },
    Method {
        name: "topic.issue",
        description: "Record the issue a Topic works on, or forget it with a null issue.",
        params: schema::<TopicIssueParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.topic_issue(params(v)?),
    },
    Method {
        name: "attempt.new",
        description: "Make one attempt in a fan out: a worktree on its own branch, grouped with the others of its goal.",
        params: schema::<AttemptNewParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.attempt_new(params(v)?),
    },
    Method {
        name: "session.steer",
        description: "Send a message to a live chat session, as a steer mid turn or as its next turn.",
        params: schema::<SteerParams>,
        callers: NOT_WORKERS_DEVICES_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_steer(p, params(v)?),
    },
    Method {
        name: "session.wait",
        description: "Wait for a session to stop working: its state, why the wait came back (ended, idle, asking, needs_you, limited with resets_at, or timeout), the question it is waiting on if any, and its last message. A chat waits only on a session it started.",
        params: schema::<WaitParams>,
        callers: NOT_WORKERS,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.session_wait(p, params(v)?),
    },
    Method {
        name: "session.check",
        description: "What a session's work came to: the verification verdict and checks of its latest turn that changed code (null when none did), and a diff stat over all its turns, counting only files it wrote. verification is \"off\" when the user turned verdicts off.",
        params: schema::<CheckParams>,
        callers: ANYONE,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.session_check(params(v)?),
    },
    Method {
        name: "session.handoff",
        description: "Hand a live chat session over to another agent: start it in the same folder with a brief of the old one's work and a reference to read the rest, then close the old one once it is idle. A session can hand itself over and still finish its turn. Refused for a session the autopilot holds.",
        params: schema::<HandoffParams>,
        callers: NOT_WORKERS,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_handoff(p, params(v)?),
    },
    Method {
        name: "session.pending",
        description: "What a session is waiting on: questions it asked with ask.create, and its agent's own questions and permission prompts, each with its id. A chat reads only a session it started.",
        params: schema::<PendingParams>,
        callers: NOT_WORKERS_DEVICES_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.session_pending(p, params(v)?),
    },
    Method {
        name: "session.answer",
        description: "Answer a question or permission prompt a session you spawned is waiting on, by the id session.pending gave it. A background session answers questions only: a permission prompt waits for a person. A paired device answers for any session. An id nothing waits on any more is an error.",
        params: schema::<SessionAnswerParams>,
        callers: &[CallerKind::Chat, CallerKind::Device],
        refusal: Some("only the session that spawned a worker, or a paired device, answers for it"),
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_answer(p, params(v)?),
    },
    Method {
        name: "session.info",
        description: "A live chat session's model and permission mode as of its last turn, and the models and modes it can switch to. A chat reads only a session it may tail.",
        params: schema::<InfoParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.session_info(p, params(v)?),
    },
    Method {
        name: "session.model",
        description: "Switch a live chat session's model, taking effect from its next turn. A chat switches only a session it started.",
        params: schema::<ModelParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_model(p, params(v)?),
    },
    Method {
        name: "session.mode",
        description: "Switch a live chat session's permission mode, taking effect from its next turn.",
        params: schema::<ModeParams>,
        callers: LOCAL_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_mode(p, params(v)?),
    },
    Method {
        name: "review.list",
        description: "Sessions with work nobody has reviewed yet, riskiest first: each with its score, the signals behind it, its last reply and whether it is still running.",
        params: no_params,
        callers: SCREENS,
        refusal: Some("an agent cannot review its own work"),
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.review_list(),
    },
    Method {
        name: "review.mark",
        description: "Mark a session reviewed up to the latest prompt its row showed. Refused while it is still running or once it has a newer prompt.",
        params: schema::<ReviewMarkParams>,
        callers: SCREENS,
        refusal: Some("an agent cannot review its own work"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.review_mark(params(v)?),
    },
    Method {
        name: "permissions.pending",
        description: "Every permission prompt any live session is waiting on, one row each, with the group it shares with the same command asked in the same project by the same kind of agent.",
        params: no_params,
        callers: LOCAL_AND_DEVICES,
        refusal: Some("a permission prompt is answered by a person"),
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.permissions_pending(),
    },
    Method {
        name: "permissions.allow_group",
        description: "Allow each listed permission prompt with its agent's own always-in-this-project, and say how many were allowed, how many were already answered or gone, and why any failed.",
        params: schema::<AllowGroupParams>,
        callers: LOCAL_AND_DEVICES,
        refusal: Some("a permission prompt is answered by a person"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.permissions_allow_group(params(v)?),
    },
    Method {
        name: "permissions.deny",
        description: "Deny one permission prompt. An id nothing waits on any more is an error.",
        params: schema::<PromptRef>,
        callers: LOCAL_AND_DEVICES,
        refusal: Some("a permission prompt is answered by a person"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.permissions_deny(params(v)?),
    },
    Method {
        name: "needs_you.list",
        description: "The last day of what needed you, newest first: blocks, worker questions, finished turns and pull requests needing attention, each with `resolvedAt` once answered.",
        params: no_params,
        callers: SCREENS,
        refusal: Some("an agent cannot read what needs the person"),
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.needs_you_list(),
    },
    Method {
        name: "needs_you.seen",
        description: "Answer a session's finished-turn rows and a folder's pull request rows, once the person has looked.",
        params: schema::<NeedsYouSeenParams>,
        callers: SCREENS,
        refusal: Some("an agent cannot answer for the person"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.needs_you_seen(params(v)?),
    },
    Method {
        name: "digest.list",
        description: "Since you looked: sessions that finished since `since` (default the last look) with turns, lines changed and verification verdict, every unanswered block, `since`, `asOf` to hand back once shown, and `ready` once the first composition after launch has run.",
        params: schema::<DigestParams>,
        callers: SCREENS,
        refusal: Some("an agent cannot read what needs the person"),
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.digest_list(params(v)?),
    },
    Method {
        name: "digest.looked",
        description: "The person saw the digest read at `at` (its `asOf`). Moves the last look there, never back, and is shared by every device.",
        params: schema::<DigestLookedParams>,
        callers: SCREENS,
        refusal: Some("an agent cannot look for the person"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.digest_looked(params(v)?),
    },
    Method {
        name: "push.set",
        description: "Where to reach this phone with the app closed: the relay's `handle` for it and the `key` its alerts are sealed with. Replaces any earlier pair.",
        params: schema::<PushSetParams>,
        callers: DEVICES,
        refusal: Some("only a paired phone sets where its alerts go"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.push_set(p, params(v)?),
    },
    Method {
        name: "push.clear",
        description: "Stop sending this phone alerts while its app is closed.",
        params: no_params,
        callers: DEVICES,
        refusal: Some("only a paired phone sets where its alerts go"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, _| b.push_clear(p),
    },
    Method {
        name: "radar.list",
        description: "Each watched branch unit's base conflicts: the paths a merge of its base would conflict on, empty when it merges clean, null when unknown. `enabled` is false, with no units, while the radar is switched off.",
        params: no_params,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.radar_list(),
    },
    Method {
        name: "units.git",
        description: "For each worktree folder: lines added and deleted since HEAD, and commits ahead and behind the branch it syncs with (null when it has none). A folder that is not a repo is left out.",
        params: schema::<UnitsGitParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| {
            let p: UnitsGitParams = params(v)?;
            if p.folders.len() > UNITS_GIT_MAX {
                return Err(RpcError::new(INVALID_PARAMS, format!("at most {UNITS_GIT_MAX} folders, not {}", p.folders.len())));
            }
            b.units_git(p)
        },
    },
    Method {
        name: "units.sync",
        description: "For each unit, its branch's standing as the sidebar draws it: dirty, the upstream's ahead and behind (or none yet), the base's ahead and the files that would conflict, and HEAD's commit time. Keyed `path\\u0000branch`; a folder that is not a repo is left out.",
        params: schema::<UnitsSyncParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| {
            let p: UnitsSyncParams = params(v)?;
            if p.units.len() > UNITS_GIT_MAX {
                return Err(RpcError::new(INVALID_PARAMS, format!("at most {UNITS_GIT_MAX} units, not {}", p.units.len())));
            }
            b.units_sync(p)
        },
    },
    Method {
        name: "units.pr",
        description: "The forge's word on a project's branches, from the sidebar's poll: each branch's pull request, checks and review decision. An agent gets the poll's last answer and never makes the request itself, so a branch the poll has not reached is left out. Refused when the project's forge has no account.",
        params: schema::<UnitsPrParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.units_pr(p, params(v)?),
    },
    Method {
        name: "worktree.new",
        description: "Create a git worktree on a new branch and return its path. With an issue key, the unit remembers the issue. With pr, the worktree is on that pull request's head commit, forks included, on a branch named like the pull request's own (pr-<number> for a fork or a name already in use), and branch and head_sha are returned. setup says how the project's setup command went in the new worktree: none (no command, or a worktree no setup ran in since Tori started), skipped (a fork's head, which never runs it), running, done or failed, with its output in setup_log. When the project waits on setup this answers once the command exits, or running after 240 s; call again with the same branch or pr to keep waiting.",
        params: schema::<WorktreeParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.worktree_new(p, params(v)?),
    },
    Method {
        name: "issues.assigned",
        description: "Open issues assigned to you in a project's issue repos (its own repo when none are set), then open pull requests waiting on your review, each with its kind.",
        params: schema::<IssuesAssignedParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.issues_assigned(p, params(v)?),
    },
    Method {
        name: "issues.get",
        description: "One issue: its title, body, url, the branch name suggested for it, and the project folder it was read in. Takes the issue's URL, and then finds the project by its origin.",
        params: schema::<IssueGetParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.issue_get(p, params(v)?),
    },
    Method {
        name: "issues.link_branch",
        description: "Make a branch on the host under an issue and fetch it. Safe to retry: a branch already there is reported, not made twice.",
        params: schema::<LinkBranchParams>,
        callers: NOT_WORKERS,
        refusal: Some("making a branch on the host is the spawner's call"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.issue_link_branch(p, params(v)?),
    },
    Method {
        name: "issues.record",
        description: "Show an issue on a local branch's row in the sidebar, the way starting work from an issue does. Reads the issue from the host first.",
        params: schema::<IssueRecordParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.issue_record(p, params(v)?),
    },
    Method {
        name: "issues.forget",
        description: "Stop showing the issue on a branch's row. The issue and the branch stay as they are.",
        params: schema::<IssueForgetParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.issue_forget(p, params(v)?),
    },
    Method {
        name: "issues.repos",
        description: "The repos a project reads issues from: its origin, the list set for it, and the repos actually read (the origin when the list is empty, plus any an autopilot issue source needs).",
        params: schema::<IssueReposParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.issue_repos(p, params(v)?),
    },
    Method {
        name: "issues.repos.set",
        description: "Set the repos a project reads issues from, replacing the list. Refused while an autopilot issue source reads a repo the new list leaves out.",
        params: schema::<IssueReposSetParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.issue_repos_set(p, params(v)?),
    },
    Method {
        name: "checkpoints.list",
        description: "A session's checkpoints, oldest first, each numbered with the turn the other checkpoint methods take.",
        params: schema::<CheckpointsParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.checkpoints_list(params(v)?),
    },
    Method {
        name: "checkpoint.diff",
        description: "The files a session's turn, or run of turns, changed and their unified diff.",
        params: schema::<CheckpointDiffParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| {
            let p: CheckpointDiffParams = params(v)?;
            if let Some(to) = p.to.filter(|to| *to < p.turn) {
                return Err(RpcError::new(INVALID_PARAMS, format!("to {to} is before turn {}", p.turn)));
            }
            b.checkpoint_diff(p)
        },
    },
    Method {
        name: "provenance.hunks",
        description: "Who wrote each hunk of a file in a worktree: the turn, the tool call and the agent's words before it, or why nothing recorded can say.",
        params: schema::<ProvenanceParams>,
        callers: ANYONE,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.provenance_hunks(params(v)?),
    },
    Method {
        name: "checkpoint.revert",
        description: "Revert a session's folder to one of its turn checkpoints.",
        params: schema::<CheckpointParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.checkpoint_revert(p, params(v)?),
    },
    Method {
        name: "session.spawn",
        description: "Start a new agent session in Tori, optionally in a new worktree, with a first message and attached files. A paired device passes a chat agent and the folder, or the project a new worktree goes in, and attaches only files attachment.write stored.",
        params: schema::<SpawnParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.session_spawn(p, params(v)?),
    },
    Method {
        name: "window.open",
        description: "Bring Tori's window forward on one thing: a file in the editor (path, line), a chat session's tab (session), a worktree with its Changes panel open (changes), or a changed file's diff (diff, staged). Pass exactly one of path, session, changes and diff.",
        params: schema::<OpenParams>,
        callers: ANYONE,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.window_open(params(v)?),
    },
    Method {
        name: "window.reveal",
        description: "Bring Tori's window forward on a chat session's tab.",
        params: schema::<RevealParams>,
        callers: BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.window_reveal(params(v)?),
    },
    Method {
        name: "chat.draft",
        description: "Open a new chat draft in Tori, prefilled with text and attachments, for the person to read and send. It sends nothing. It opens in the caller's worktree, or the browser tab's.",
        params: schema::<DraftParams>,
        callers: NOT_WORKERS_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.chat_draft(p, params(v)?),
    },
    Method {
        name: "web.setup",
        description: "The tab's app in its worktree: framework, bundler, and the code-inspector-plugin config line and install command, or null when Tori cannot tell.",
        params: schema::<SetupParams>,
        callers: BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.web_setup(params(v)?),
    },
    Method {
        name: "attachment.write",
        description: "Write a file into Tori's attachments in base64 chunks, for the attach of session.steer, session.spawn and chat.draft.",
        params: schema::<AttachmentWriteParams>,
        callers: DEVICES_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.attachment_write(params(v)?),
    },
    Method {
        name: "budget",
        description: "Spend for a session and its project against the configured budgets, the agent's quota windows, and optionally an autopilot item's or a pull request's spend.",
        params: schema::<BudgetParams>,
        callers: ANYONE,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.budget(p, params(v)?),
    },
    Method {
        name: "ask.create",
        description: "Ask the user a question in the calling chat and wait for the answer, or return its id to poll with ask.wait. A terminal tab or a shell outside Tori may ask for an approval only, which shows in the tab or in a dialog.",
        params: schema::<AskParams>,
        callers: &[CallerKind::Chat, CallerKind::Worker, CallerKind::Terminal, CallerKind::Outside],
        refusal: Some("its card shows in Tori's window, so only a chat, a terminal tab or a shell on this Mac can ask"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| {
            let asked: AskParams = params(v)?;
            match p {
                Principal::Session(Caller::Chat(_)) => {}
                Principal::Session(Caller::Terminal(_)) | Principal::Outside(_) if asked.approval.is_some() => {}
                Principal::Session(Caller::Terminal(_)) | Principal::Outside(_) => {
                    return Err(RpcError::new(REFUSED, ASK_OUTSIDE_A_CHAT));
                }
                _ => {
                    return Err(RpcError::new(INTERNAL_ERROR, "ask.create reached with a caller its row does not admit"));
                }
            }
            b.ask_create(p, asked)
        },
    },
    Method {
        name: "plan.set",
        description: "Show your plan in the calling chat's plan card, above the composer. Send every step each time, in order, each pending, inProgress or completed; the list replaces the last one. An empty list hides the card.",
        params: schema::<PlanSetParams>,
        callers: CHATS,
        refusal: Some("the plan card shows in a chat panel, so only a chat session has one"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| match p {
            Principal::Session(Caller::Chat(session)) => b.plan_set(session, params(v)?),
            _ => Err(RpcError::new(INTERNAL_ERROR, "plan.set reached with a caller its row does not admit")),
        },
    },
    Method {
        name: "artifact.create",
        description: "Make an artifact for the user: one self contained HTML page or Markdown file, kept by Tori outside the project, shown in a sandboxed preview and listed in the Artifacts library. Returns its id. Writes later in the same turn replace this version; a new turn makes a new one.",
        params: schema::<ArtifactCreateParams>,
        callers: ARTIFACT_MAKERS,
        refusal: Some(ARTIFACT_REFUSAL),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| {
            let ArtifactCreateParams { title, kind, content } = params(v)?;
            b.artifact(p, Op::Create { title, kind, content })
        },
    },
    Method {
        name: "artifact.update",
        description: "Replace an artifact's whole content.",
        params: schema::<ArtifactUpdateParams>,
        callers: ARTIFACT_MAKERS,
        refusal: Some(ARTIFACT_REFUSAL),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| {
            let ArtifactUpdateParams { id, content } = params(v)?;
            b.artifact(p, Op::Update { id, content })
        },
    },
    Method {
        name: "artifact.edit",
        description: "Change one part of an artifact: old must occur exactly once in its newest version.",
        params: schema::<ArtifactEditParams>,
        callers: ARTIFACT_MAKERS,
        refusal: Some(ARTIFACT_REFUSAL),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| {
            let ArtifactEditParams { id, old, new } = params(v)?;
            b.artifact(p, Op::Edit { id, old, new })
        },
    },
    Method {
        name: "artifact.read",
        description: "An artifact's newest content, title and version.",
        params: schema::<ArtifactReadParams>,
        callers: ARTIFACT_MAKERS,
        refusal: Some(ARTIFACT_REFUSAL),
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| {
            let ArtifactReadParams { id } = params(v)?;
            b.artifact(p, Op::Read { id })
        },
    },
    Method {
        name: "history.list",
        description: "A file's saved versions in local history, newest first, each with the ts history.restore takes. Empty for a file nothing saved.",
        params: schema::<HistoryListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.history_list(p, params(v)?),
    },
    Method {
        name: "history.restore",
        description: "Write a saved version from local history over the file on disk. Nothing is staged. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"history.restore\", path, ts}` with the same values.",
        params: schema::<HistoryRestoreParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: Some(|v| {
            let p: HistoryRestoreParams = params(v)?;
            Ok((Draft::HistoryRestore { path: p.path, ts: p.ts }, p.approval_id))
        }),
        read_only: false,
        call: |b, p, v| b.history_restore(p, params(v)?),
    },
    Method {
        name: "backstop.list",
        description: "A worktree's backstops, the snapshots Tori takes before a change of many files, oldest first, each with the ts backstop.restore takes.",
        params: schema::<BackstopListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.backstop_list(p, params(v)?),
    },
    Method {
        name: "backstop.restore",
        description: "Put a whole worktree back to a backstop. Refused once the branch has moved since it was taken. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"backstop.restore\", worktree, ts}` with the same values.",
        params: schema::<BackstopRestoreParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: Some(|v| {
            let p: BackstopRestoreParams = params(v)?;
            Ok((Draft::BackstopRestore { worktree: p.worktree, ts: p.ts }, p.approval_id))
        }),
        read_only: false,
        call: |b, p, v| b.backstop_restore(p, params(v)?),
    },
    Method {
        name: "rescue.list",
        description: "The rescue copies kept in a project, newest first: the uncommitted files and commits of a worktree deleted with work in it, each with the id rescue.restore takes.",
        params: schema::<RescueListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.rescue_list(p, params(v)?),
    },
    Method {
        name: "rescue.restore",
        description: "Bring a rescue copy back as a new worktree, on its old branch when that moves nothing, and answer its folder. The copy is used up. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"rescue.restore\", repo, id}` with the same values.",
        params: schema::<RescueRestoreParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: Some(|v| {
            let p: RescueRestoreParams = params(v)?;
            Ok((Draft::RescueRestore { repo: p.repo, id: p.id }, p.approval_id))
        }),
        read_only: false,
        call: |b, p, v| b.rescue_restore(p, params(v)?),
    },
    Method {
        name: "session.relations",
        description: "The sessions a chat is related to: who started it, what it started, its links, and who steered or prompted it.",
        params: schema::<RelationsParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.session_relations(p, params(v)?),
    },
    Method {
        name: "chat.requests",
        description: "The messages waiting for a chat: sent by sessions it is not related to, held until a person delivers or discards them.",
        params: schema::<ChatRequestsParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.chat_requests(p, params(v)?),
    },
    Method {
        name: "chat.request.accept",
        description: "Deliver a waiting message to its chat, and with link the two chats can message and read each other from then on. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"chat.request.accept\", session, id, link}` with the same values.",
        params: schema::<ChatRequestAcceptParams>,
        callers: LOCAL_AND_AGENTS,
        refusal: Some("delivering a message to a chat that did not ask for it is the person's call, from the Mac"),
        outward: false,
        confirm: Some(|v| {
            let p: ChatRequestAcceptParams = params(v)?;
            Ok((Draft::ChatRequestAccept { session: p.session, id: p.id, link: p.link }, p.approval_id))
        }),
        read_only: false,
        call: |b, p, v| b.chat_request_accept(p, params(v)?),
    },
    Method {
        name: "chat.request.discard",
        description: "Drop a waiting message unread. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"chat.request.discard\", session, id}` with the same values.",
        params: schema::<ChatRequestDiscardParams>,
        callers: LOCAL_AND_AGENTS,
        refusal: Some("dropping a message to a chat is the person's call, from the Mac"),
        outward: false,
        confirm: Some(|v| {
            let p: ChatRequestDiscardParams = params(v)?;
            Ok((Draft::ChatRequestDiscard { session: p.session, id: p.id }, p.approval_id))
        }),
        read_only: false,
        call: |b, p, v| b.chat_request_discard(p, params(v)?),
    },
    Method {
        name: "session.unlink",
        description: "Unlink two linked chats, so their agents need a person again to reach each other. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"session.unlink\", a, b}` with the same values.",
        params: schema::<SessionUnlinkParams>,
        callers: LOCAL_AND_AGENTS,
        refusal: Some("breaking a link between chats is the person's call, from the Mac"),
        outward: false,
        confirm: Some(|v| {
            let p: SessionUnlinkParams = params(v)?;
            Ok((Draft::SessionUnlink { a: p.a, b: p.b }, p.approval_id))
        }),
        read_only: false,
        call: |b, p, v| b.session_unlink(p, params(v)?),
    },
    Method {
        name: "shared.list",
        description: "A project's shared files: each entry in its shared folder and, per worktree, whether it is linked there, missing, or shadowed by a file of the worktree's own.",
        params: schema::<SharedListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.shared_list(p, params(v)?),
    },
    Method {
        name: "shared.add",
        description: "Share a file or folder git does not track: it moves into the project's shared folder and every worktree gets a link to it. Answers how many worktrees it reached.",
        params: schema::<SharedFileParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.shared_add(p, params(v)?),
    },
    Method {
        name: "shared.keep",
        description: "Stop sharing an entry and keep it as a real file in the worktree named; every other worktree's link is dropped. Answers how many links went.",
        params: schema::<SharedFileParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.shared_keep(p, params(v)?),
    },
    Method {
        name: "artifact.list",
        description: "Every artifact in the Library, newest first: its id, title, kind, where it lists (a project, a space or Home), the chat or session that made it, its versions, and whether that chat or session is still there.",
        params: no_params,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.artifact_list(),
    },
    Method {
        name: "artifact.rename",
        description: "Give an artifact a new title. Its content and versions stay.",
        params: schema::<ArtifactRenameParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.artifact_rename(params(v)?),
    },
    Method {
        name: "artifact.delete",
        description: "Delete an artifact and every version of it. It cannot be undone. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"artifact.delete\", id}` with the same id.",
        params: schema::<ArtifactDeleteParams>,
        callers: LOCAL_AND_AGENTS,
        refusal: Some("deleting an artifact is the person's call, from the Mac"),
        outward: false,
        confirm: Some(|v| {
            let p: ArtifactDeleteParams = params(v)?;
            Ok((Draft::ArtifactDelete { id: p.id }, p.approval_id))
        }),
        read_only: false,
        call: |b, _, v| b.artifact_delete(params(v)?),
    },
    Method {
        name: "topic.member.promote",
        description: "Give a member of the calling chat's Topic a worktree on the Topic branch, so the chat can change it; a reference member is read only until then. By the user's setting the user is asked first, it happens at once, or it is refused. Returns the worktree's path.",
        params: schema::<TopicPromoteParams>,
        callers: &[CallerKind::Chat, CallerKind::Worker],
        refusal: Some("only a chat runs in a Topic, and the question shows in its panel"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| match p {
            Principal::Session(Caller::Chat(session)) => b.topic_member_promote(session, params(v)?),
            _ => Err(RpcError::new(INTERNAL_ERROR, "topic.member.promote reached with a caller its row does not admit")),
        },
    },
    Method {
        name: "ask.answer",
        description: "Answer a question another session asked, on the user's behalf; the card in that session goes away. A chat answers only for a session it started; a terminal answers none.",
        params: schema::<AskAnswerParams>,
        callers: ANSWERERS,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.ask_answer(p, params(v)?),
    },
    Method {
        name: "ask.wait",
        description: "Wait for the answer to a question ask.create returned unanswered.",
        params: schema::<AskWaitParams>,
        callers: ANYONE,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.ask_wait(params(v)?),
    },
    Method {
        name: "pr.get",
        description: "One pull request to review: its title, body, author, base, head and head_sha, its files with the line ranges a comment may anchor to on each side, whether it is yours, what verdicts the host has, and the project folder it was read in. Takes the pull request's URL, and then finds the project by its origin.",
        params: schema::<PrGetParams>,
        callers: NOT_WORKERS,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.pr_get(p, params(v)?),
    },
    Method {
        name: "pr.create",
        description: "Push head_sha to the head branch on origin, never forced, then open a pull request from it. Refused once the local branch has moved past head_sha. A background session needs the approval_id of an approved ask for exactly this draft.",
        params: schema::<PrCreateParams>,
        callers: ANYONE,
        refusal: None,
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_create(p, params(v)?),
    },
    Method {
        name: "review.submit",
        description: "Submit a review on a pull request: a verdict, a body and line comments. A background session needs the approval_id of an approved ask for exactly this draft.",
        params: schema::<ReviewSubmitParams>,
        callers: ANYONE,
        refusal: None,
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.review_submit(p, params(v)?),
    },
    Method {
        name: "pr.push",
        description: "Push head_sha to an open pull request's head branch on origin, never forced, so it lands only on top of the branch as it is. Refused for a fork's pull request. A background session needs the approval_id of an approved ask for exactly this push.",
        params: schema::<PrPushParams>,
        callers: ANYONE,
        refusal: None,
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_push(p, params(v)?),
    },
    Method {
        name: "pr.merge",
        description: "Merge a pull request at the head commit given. A background session needs the approval_id of an approved ask for exactly this merge.",
        params: schema::<PrMergeParams>,
        callers: ANYONE,
        refusal: None,
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_merge(p, params(v)?),
    },
    Method {
        name: "pr.list",
        description: "The project's open pull requests, each with its number, title, author, head and base branches and whether it is a draft.",
        params: schema::<PrListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.pr_list(p, params(v)?),
    },
    Method {
        name: "pr.threads",
        description: "Every review thread on a pull request: its id, file, line (none once outdated), whether it is resolved, and its comments.",
        params: schema::<PrThreadsParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.pr_threads(p, params(v)?),
    },
    Method {
        name: "pr.thread.reply",
        description: "Reply to a review thread, named by its id with the file and line pr.threads gave; refused when the thread is elsewhere. Returns the comment posted. A background session needs the approval_id of an approved ask for exactly this reply.",
        params: schema::<PrThreadReplyParams>,
        callers: NOT_WORKERS,
        refusal: Some("posting on a pull request is the spawner's call"),
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_thread_reply(p, params(v)?),
    },
    Method {
        name: "pr.thread.resolve",
        description: "Resolve a review thread, or open it again with resolved false. Named the same way as a reply, and refused when the thread is elsewhere. A background session needs the approval_id of an approved ask for exactly this call.",
        params: schema::<PrThreadResolveParams>,
        callers: NOT_WORKERS,
        refusal: Some("resolving a thread on a pull request is the spawner's call"),
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_thread_resolve(p, params(v)?),
    },
    Method {
        name: "pr.comment",
        description: "Post one line comment on a pull request outside a review, anchored to the commit given; the host refuses once the pull request has moved on. A background session needs the approval_id of an approved ask for exactly this comment.",
        params: schema::<PrCommentParams>,
        callers: NOT_WORKERS,
        refusal: Some("posting on a pull request is the spawner's call"),
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_comment(p, params(v)?),
    },
    Method {
        name: "pr.update_branch",
        description: "Merge the base branch into a pull request's head, on the host. A background session needs the approval_id of an approved ask for exactly this update.",
        params: schema::<PrNumberParams>,
        callers: NOT_WORKERS,
        refusal: Some("moving a pull request's branch is the spawner's call"),
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_update_branch(p, params(v)?),
    },
    Method {
        name: "pr.reopen",
        description: "Reopen a pull request closed without merging. A background session needs the approval_id of an approved ask for exactly this reopen.",
        params: schema::<PrNumberParams>,
        callers: NOT_WORKERS,
        refusal: Some("reopening a pull request is the spawner's call"),
        outward: true,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_reopen(p, params(v)?),
    },
    Method {
        name: "pr.check_log",
        description: "What a failed check left to read, by the run id a check_failed wake names: the last 300 lines of a GitHub Actions job's log, or for any other check its summary and details URL, with log_missing saying why there is no log.",
        params: schema::<PrCheckLogParams>,
        callers: ANYONE,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.pr_check_log(p, params(v)?),
    },
    Method {
        name: "pr.watch",
        description: "Watch one of your pull requests and be woken with its news: a check that failed, the checks passing, a comment or review from someone else, the branch starting to conflict, or the watch ending. Call it once, then end your turn; never poll or sleep for it. The news arrives as a new turn once you are idle. A wake is news, not a decision to merge.",
        params: schema::<PrWatchParams>,
        callers: CHATS,
        refusal: Some(WATCH_REFUSAL),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_watch(p, params(v)?),
    },
    Method {
        name: "pr.unwatch",
        description: "Stop watching a pull request this session watches.",
        params: schema::<PrWatchParams>,
        callers: CHATS,
        refusal: Some(WATCH_REFUSAL),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.pr_unwatch(p, params(v)?),
    },
    Method {
        name: "projects.list",
        description: "The tree the sidebar draws, in its order: spaces with their projects and branch units (each with its issue key), then topics by name with their members.",
        params: no_params,
        callers: ANYONE_DEVICES_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.projects_list(),
    },
    Method {
        name: "agents.list",
        description: "The agents that run as a chat, each id and label, as session.spawn takes them, and whether it takes a side chat, and with a folder the agent and account its last chat ran as, or null.",
        params: schema::<AgentsListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.agents_list(params(v)?),
    },
    Method {
        name: "accounts.list",
        description: "An agent's accounts as a picker shows them: id, label and the signed-in email when known.",
        params: schema::<AccountsListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.accounts_list(params(v)?),
    },
    Method {
        name: "project.icon",
        description: "The image a project's row shows, base64 with its mime type and a version that changes with the file; shrunk to 128px when large; null when the row draws a glyph.",
        params: schema::<ProjectIconParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.project_icon(params(v)?),
    },
    Method {
        name: "project.icon.set",
        description: "Set a project's icon to a Lucide icon name or to a copy of an image file, or back to the automatic icon with neither.",
        params: schema::<ProjectIconSetParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.project_icon_set(params(v)?),
    },
    Method {
        name: "run.list",
        description: "The project run commands running now, a dev server usually: each with its worktree, state and log file.",
        params: no_params,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.run_list(),
    },
    Method {
        name: "run.start",
        description: "Start the project's run command in a worktree, as the sidebar's Run does, so Tori tracks it and stops it with the worktree; answers the run already going there. Only a command the person set or accepted for the project runs. Use this rather than starting a dev server from the shell.",
        params: schema::<RunStartParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.run_start(params(v)?),
    },
    Method {
        name: "run.stop",
        description: "Stop the run going in a worktree.",
        params: schema::<RunStopParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.run_stop(params(v)?),
    },
    Method {
        name: "second_opinion.run",
        description: "Have another agent, read only and out of sight, review a session's work since its review mark and leave findings on lines, as the Changes panel's Second opinion does. It runs in the background and spends that agent's usage; second_opinion.list shows the findings when it is done.",
        params: schema::<SecondOpinionRunParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.second_opinion_run(p, params(v)?),
    },
    Method {
        name: "second_opinion.list",
        description: "The second opinions kept for a folder's sessions, each with its reviewer, any error, and its findings marked stale when the file has moved on.",
        params: schema::<SecondOpinionListParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, p, v| b.second_opinion_list(p, params(v)?),
    },
    Method {
        name: "folder.new",
        description: "Make an empty folder in a space. It lists as a plain folder project.",
        params: schema::<FolderNewParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.folder_new(params(v)?),
    },
    Method {
        name: "project.remove",
        description: "Delete a project's folder from disk: a repository with its worktrees, or a plain folder. It cannot be undone. Refused while a session runs anywhere in it. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"project.remove\", path}` with the same path.",
        params: schema::<ProjectRemoveParams>,
        callers: LOCAL_AND_AGENTS,
        refusal: Some("deleting a project is the person's call, from the Mac"),
        outward: false,
        confirm: Some(|v| {
            let p: ProjectRemoveParams = params(v)?;
            Ok((Draft::ProjectRemove { path: p.path }, p.approval_id))
        }),
        read_only: false,
        call: |b, _, v| b.project_remove(params(v)?),
    },
    Method {
        name: "project.move",
        description: "Move a project's folder into another space, as the sidebar's Move to does. Refused while a session runs in it.",
        params: schema::<ProjectMoveParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.project_move(params(v)?),
    },
    Method {
        name: "folder.attach",
        description: "List a folder outside the base folder under Global. Unlike attaching from the app, it does not trust the folder; the person does that.",
        params: schema::<FolderAttachParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.folder_attach(params(v)?),
    },
    Method {
        name: "folder.detach",
        description: "Stop listing an attached folder. Nothing on disk changes, and its transcripts stay.",
        params: schema::<FolderDetachParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.folder_detach(params(v)?),
    },
    Method {
        name: "chat.new",
        description: "Make a folder chat, a folder Tori owns in a space, and answer its id and folder. Start a session in the folder with session_spawn; the chat lists once one has run there.",
        params: schema::<ChatNewParams>,
        callers: NOT_WORKERS_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.chat_new(params(v)?),
    },
    Method {
        name: "chat.delete",
        description: "Delete a folder chat: its folder and the files it made. It cannot be undone, and its artifacts stay in the Library. Refused while a session runs in it. It asks the person first: from a background session or a terminal tab, pass the approval_id of an approval ask (ask_create) whose draft is `{action: \"chat.delete\", folder}` with the same folder.",
        params: schema::<ChatDeleteParams>,
        callers: LOCAL_AND_AGENTS,
        refusal: Some("deleting a chat is the person's call, from the Mac"),
        outward: false,
        confirm: Some(|v| {
            let p: ChatDeleteParams = params(v)?;
            Ok((Draft::ChatDelete { folder: p.folder }, p.approval_id))
        }),
        read_only: false,
        call: |b, _, v| b.chat_delete(params(v)?),
    },
    Method {
        name: "ports.list",
        description: "Dev servers per worktree: every project unit with a server listening or a port block, with its project, folder, branch, block base (TORI_PORT) and listening ports.",
        params: no_params,
        callers: ANYONE_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.ports_list(),
    },
    Method {
        name: "worktree.at",
        description: "The worktree a localhost port belongs to: its project, folder and branch, or null when no Tori worktree serves it.",
        params: schema::<PortParams>,
        callers: ANYONE_AND_BROWSER,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.worktree_at(params(v)?),
    },
    Method {
        name: "autopilot.state",
        description: "The autopilot's queue: each item with its stored state, whether its session is live and whether its worktree is gone.",
        params: no_params,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.autopilot_state(),
    },
    Method {
        name: "autopilot.log",
        description: "The autopilot's latest log entries, oldest first.",
        params: schema::<LogParams>,
        callers: ANYONE_AND_DEVICES,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, v| b.autopilot_log(params(v)?),
    },
    Method {
        name: "autopilot.start",
        description: "Turn the autopilot on: start its session with the brief, and start it again when Tori launches. Answers the runner's status.",
        params: no_params,
        callers: OUTSIDE_AND_DEVICES,
        refusal: Some("turning the autopilot on is the user's call"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, _| b.autopilot_start(),
    },
    Method {
        name: "autopilot.stop",
        description: "Turn the autopilot off: close its session. The queue on disk and every worker session stay as they are.",
        params: no_params,
        callers: OUTSIDE_AND_DEVICES,
        refusal: Some("turning the autopilot off is the user's call"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, _| b.autopilot_stop(),
    },
    Method {
        name: "autopilot.loop",
        description: "Queue one autopilot ship item per entry, each with the prompt as its task: {item} in the prompt is replaced by the entry, else the entry is appended. An entry whose item is already open in the project is skipped. Nothing starts until the autopilot picks the items up.",
        params: schema::<LoopParams>,
        callers: NOT_WORKERS,
        refusal: Some("the queue is the autopilot's to change"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.autopilot_loop(p, params(v)?),
    },
    Method {
        name: "autopilot.item.update",
        description: "Update an autopilot item by id. Without an id, update the open item for a kind, source and project, or make it: safe to retry.",
        params: schema::<ItemUpdateParams>,
        callers: NOT_WORKERS,
        refusal: Some("the queue is the autopilot's to change"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.autopilot_item_update(p, params(v)?),
    },
    Method {
        name: "autopilot.project.set",
        description: "Set how the autopilot works in a project: how work ships, how far it goes before asking, whether it picks up work unasked, and the agent, account and model its workers use. Fields left out keep their value.",
        params: schema::<ProjectSetParams>,
        callers: NOT_WORKERS,
        refusal: Some("a project's contract is the user's and the autopilot's to set"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.autopilot_project_set(p, params(v)?),
    },
    Method {
        name: "autopilot.hold.resolve",
        description: "Withdraw a hold: its card closes and a waiting ask.wait reads Withdrawn. It never approves; only the user does, on the card.",
        params: schema::<HoldResolveParams>,
        callers: NOT_WORKERS,
        refusal: Some("withdrawing a hold is the autopilot's call"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.autopilot_hold_resolve(params(v)?),
    },
    Method {
        name: "autopilot.schedule.list",
        description: "The autopilot's schedules, each with when it fires next.",
        params: no_params,
        callers: ANYONE,
        refusal: None,
        outward: false,
        confirm: None,
        read_only: true,
        call: |b, _, _| b.autopilot_schedule_list(),
    },
    Method {
        name: "autopilot.schedule.add",
        description: "Add a schedule: at each cron time in the Mac's local time, Tori queues a ship item in the project for the autopilot, with the prompt or the issue as its work. A slot missed while asleep fires once on wake, and a firing is skipped while the schedule's last run is still open.",
        params: schema::<ScheduleAddParams>,
        callers: NOT_WORKERS,
        refusal: Some("schedules are the user's and the autopilot's to set"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, p, v| b.autopilot_schedule_add(p, params(v)?),
    },
    Method {
        name: "autopilot.schedule.remove",
        description: "Remove a schedule. Its run is closed if it has not started; a running one keeps going with a note.",
        params: schema::<ScheduleIdParams>,
        callers: NOT_WORKERS,
        refusal: Some("schedules are the user's and the autopilot's to set"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.autopilot_schedule_remove(params(v)?),
    },
    Method {
        name: "autopilot.schedule.resume",
        description: "Resume a schedule paused after three failed runs: only runs from now on count towards the next pause.",
        params: schema::<ScheduleIdParams>,
        callers: &[CallerKind::Local, CallerKind::Outside, CallerKind::Terminal],
        refusal: Some("resuming a paused schedule is the user's call"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.autopilot_schedule_resume(params(v)?),
    },
    Method {
        name: "device.mint",
        description: "Add a device allowed on the remote front and answer its credential, which is shown only this once.",
        params: schema::<MintParams>,
        callers: &[CallerKind::Local],
        refusal: Some("adding a device is the user's call, from outside any Tori session"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, v| b.device_mint(params(v)?),
    },
    Method {
        name: "browser.mint",
        description: "Replace the browser extension's credential with a new one, written to browser.json for the native host; the old one stops working.",
        params: no_params,
        callers: &[CallerKind::Local],
        refusal: Some("installing the browser host is the user's call, from outside any Tori session"),
        outward: false,
        confirm: None,
        read_only: false,
        call: |b, _, _| b.browser_mint(),
    },
];

// A row behind a setting is left off every tool list while the setting is off.
pub fn offered(method: &Method) -> bool {
    offered_with(method, crate::settings::pr_watch())
}

fn offered_with(method: &Method, pr_watch: bool) -> bool {
    match method.name {
        "pr.watch" | "pr.unwatch" => pr_watch,
        _ => true,
    }
}

pub fn find(name: &str) -> Option<&'static Method> {
    METHODS.iter().find(|m| m.name == name)
}

#[cfg(test)]
mod tests {
    use super::*;

    // A link is a person's say-so, so a method that changes one waits for their Approve.
    #[test]
    fn a_session_link_is_made_or_broken_only_after_the_person_says_so() {
        let touches = |n: &str| {
            n.starts_with("session.link")
                || n.starts_with("session.unlink")
                || n.starts_with("links.")
                || n == "chat.request.accept"
        };
        let found: Vec<&Method> = METHODS.iter().filter(|m| touches(m.name)).collect();
        assert_eq!(
            found.iter().map(|m| m.name).collect::<Vec<_>>(),
            ["chat.request.accept", "session.unlink"]
        );
        for m in found {
            assert!(m.confirm.is_some(), "{}", m.name);
            assert!(!m.callers.contains(&CallerKind::Outside), "{}", m.name);
        }
    }

    #[test]
    fn the_watch_tools_are_offered_only_while_the_setting_is_on() {
        for name in ["pr.watch", "pr.unwatch"] {
            let row = find(name).unwrap();
            assert!(!offered_with(row, false), "{name} off");
            assert!(offered_with(row, true), "{name} on");
        }
        assert!(
            offered_with(find("pr.get").unwrap(), false),
            "other rows ignore the setting"
        );
    }
}
