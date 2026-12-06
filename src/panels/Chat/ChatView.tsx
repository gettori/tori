import {
  For,
  Show,
  createDeferred,
  createEffect,
  createMemo,
  createSignal,
  createStore,
  deep,
  flush,
  onCleanup,
  onSettled,
  snapshot,
  untrack,
} from "solid-js";
import { nextFrame } from "../../utils/nextFrame";
import { Channel, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { createRelatedSessions } from "./relatedSessions";
import PendingRequests from "./PendingRequests";
import MessageList from "./MessageList";
import SelectionToolbar, {
  quoteAction,
  quoteBlock,
  readAction,
} from "../../components/SelectionToolbar/SelectionToolbar";
import { followScratch, openDraftInEditor, takeScratch, unlinkScratch } from "./composerScratch";
import SessionDiffView from "./SessionDiffView";
import SessionInfo from "./SessionInfo";
import Composer, { type ComposerHandle } from "./Composer";
import LaneStrip, { laneLabel } from "./LaneStrip";
import PlanCard from "./PlanCard";
import UsageReadout from "./UsageReadout";
import ChromeSwitch, { CHROME_SERVER, type ChromeAsked } from "./ChromeSwitch";
import { openPermissions } from "../Settings/panes/AgentsPane/AgentPermissions";
import { openPlugins } from "../Settings/panes/AgentsPane/AgentPlugins";
import { openHooks } from "../Settings/panes/AgentsPane/AgentHooks";
import StatusStrip from "./StatusStrip";
import ModeSelector from "./ModeSelector";
import { lastReplies, planAsReply } from "./sideChats";
import SendReply from "./SendReply";
import ConfigMirror from "./ConfigMirror";
import FollowToggle from "./FollowToggle";
import SessionMenu from "./SessionMenu";
import { nthReply, toriSlashMenu, transcriptMarkdown, type ToriAction } from "./toriSlash";
import { copyText } from "../../utils/clipboard";
import ModelPicker from "./ModelPicker";
import { lockedProvider } from "./agentPaletteData";
import { pendingCard, setPendingCard } from "../../utils/pendingCard";
import { isLocked, items as autopilotItems, refreshLocked, setView, stopAutopilot } from "../../utils/autopilotStore";
import LockedBar from "../../components/Autopilot/LockedBar";
import { draftPick, hasPick, pickRidesArgv, setDraftPick } from "../../utils/chatDraftPick";
import { usageSummary } from "../../utils/chatUsage";
import { quotaState, rateLimitFrom, readingsOf, windowSentence } from "../../utils/chatRateLimit";
import { accountKey, recordReadings, transitionKey, windowsFor } from "../../utils/usageStore";
import { toriText } from "../../utils/toriNote";
import { traceChatOpen } from "../../utils/perfTrace";
import {
  RESUME_ARMED,
  RESUME_BUSY,
  RESUME_STOPPED,
  RESUME_TEXT,
  arm,
  armedFor,
  cancel as cancelResume,
  register as registerResume,
} from "./resumeAtReset";
import { askToTrustUnlessFork, noteRefused, UNTRUSTED } from "../../utils/projectTrust";
import { accountWindows, chipFor, usageWarnAt } from "../../utils/usageSettings";
import {
  approaching,
  breach,
  heldNotice,
  stopNotice,
  warnNotice,
  type BudgetBreach,
  type Spend,
} from "../../utils/chatBudget";
import type { Answer } from "./PermissionPrompt";
import type { HunkRef } from "./ToolCallCard";
import Button from "../../components/Button/Button";
import AskCard from "./AskCard";
import { asksFor } from "../../utils/socketAsks";
import { type SessionDetail } from "./SessionStats";
import ConfirmDialog, { type ConfirmOpts, type ConfirmReq } from "../../components/Dialogs/ConfirmDialog";
import {
  draftFor,
  linkedScratchFor,
  dropPending,
  handBackHeldSend,
  hasAutoSend,
  hasSomethingToSend,
  historyFor,
  labelsSeeded,
  markAutoSend,
  pendingFor,
  restoreDraft,
  seedForSend,
  seedLabels,
  raiseLabels,
  pushHistory,
  setDraft,
  takeAutoSend,
  takePending,
  clearPending,
  offerToComposer,
  stashComposer,
  unstashComposer,
  type ComposerStash,
} from "../../utils/chatCompose";
import { attachmentsDir, composerAttachmentsOf } from "./composerAttachments";
import { discardEntry, loadStash, restoreEntry, stashDraft, stashEntries } from "./promptStash";
import { folderActors } from "../../utils/folderActors";
import { hunkRevertPermission } from "../../utils/hunkRevert";
import {
  isConversationEvent,
  parseChatEvent,
  type ChatConfigValue,
  currentOf,
  type ChatConfigOption,
  type ChatEvent,
  type ContentBlock,
  type HistoryCursor,
  type HistoryPage,
  type HistoryTail,
  type PermissionMode,
  type QuestionAnswer,
} from "../../utils/chatTypes";
import { dropLiveChat, chatsInFolder, liveChats, setLiveChat } from "../../utils/chatSessions";
import { checkpointChatTurn, skippedNote } from "../../utils/checkpoints";
import type { RevertOutcome } from "../Editor/CheckpointTimeline";
import { USAGE_CHANGED, type UsageChanged, type UsageTotals } from "../../utils/chatUsageStore";
import {
  capabilitiesFor,
  contextPercent,
  contextWindowFor,
  defaultMode,
  modeAfterModelSwitch,
  pickableModels,
  pickableModes,
  selectedModel,
  type PickableModel,
} from "../../utils/chatModels";
import { rememberWindows } from "../../utils/contextWindowMemory";
import {
  cachedCommands,
  cachedModels,
  catalogFor,
  refreshCatalogIfDue,
  recordLiveCommands,
  type CatalogModel,
} from "../../utils/modelCatalog";
import { findAdapter } from "../../utils/agents";
import { agentVersion, asProfileId, asTabProfile, namedProfiles, profileLabel } from "../../utils/agentHealth";
import { revealTarget } from "../../utils/agentLines";
import { attachmentSources, chatTier, publishedCapabilities, steerCostLabel } from "../../utils/chatCapabilities";
import { providerMarkKey } from "../../components/Icon/ProviderIcon";
import { rememberChatPrefs, saveSettings, settings } from "../Settings/settingsStore";
import { agentRefusal } from "../../utils/projectAgents";
import { loginJob, loginNote } from "../../utils/signIn";
import type { AccountsView } from "../Settings/panes/AgentsPane/AgentAccounts";
import { capNotice, markNoticed, noticed, pastCap, shouldNotice, MULTI_CHAT_NOTICE } from "../../utils/chatConcurrency";
import { isChatKey } from "../../utils/topics";
import { linkOffer } from "../../utils/mentionLink";
import { dismissMention } from "../../utils/sessionIssues";
import { errorText } from "../../utils/issues";
import {
  emit,
  emitWith,
  SESSION_HISTORY,
  NAVIGATE,
  type NavTarget,
  onWith,
  AGENT_FILES_WRITTEN,
  FOCUS_SESSION_TAB,
  REVEAL_TURN,
  REWIND_CHAT,
  CHAT_SUBMIT,
  OPEN_JOB,
  SEND_TO_SESSION_RESULT,
  TOAST,
  type ChatSubmit,
  type SendToSessionResult,
  type AgentFilesWritten,
  type FocusSessionTab,
  type OpenJob,
  type RevealTurn,
  type RewindChat,
  type ToastEvent,
} from "../../utils/events";
import {
  applyEvent,
  beginReconnect,
  chatStatus,
  connectionHealth,
  clearAwaitingTurn,
  beginSteer,
  discardQueue,
  endSteer,
  enqueue,
  effortPending,
  filesWritten,
  foldHistory,
  initialChat,
  labelsOf,
  isRunning,
  modePending,
  modelPending,
  pendingApprovals,
  pendingQuestions,
  pendingSwitchNotice,
  oldestQueued,
  pendingFlush,
  prependHistory,
  promptsSent,
  pushSteer,
  pushUserTurn,
  releaseQueue,
  queuedText,
  removeQueued,
  reorderQueue,
  replaceQueued,
  restoreQueue,
  resolveApproval,
  revertEffortPick,
  revertModelPick,
  seedEffort,
  seedMode,
  seedModel,
  selectEffort,
  selectMode,
  replayFold,
  resetTranscript,
  selectModel,
  sendCapable,
  settleBackfill,
  steerable,
  steerProbe,
  shownEffort,
  turnModel,
  shownMode,
  shownModelValue,
  pushNotice,
  pushQuestionAnswers,
  takeForSend,
  laneStrip,
  backgroundTasks,
  outstandingBackground,
  selectLane,
  blockedLanes,
  laneOf,
  toolCallsSeen,
  visibleIndexes,
  planStale,
  type ChatItem,
  type ChatState,
  type QueuedInput,
  type QuestionItem,
  type TextItem,
  type ToolItem,
} from "./chatStore";
import { loadQueue, saveQueue } from "./queuePersist";
import { refusalMessage, refusalOf, CONTESTED_NOTICE, type ClaimOutcome } from "../../utils/chatOwnership";
import { UNATTRIBUTED_NOTICE } from "../../utils/attribution";
import { BLOCKED_REASON, sendWithProbeGate, type SendResult } from "../../utils/safeSend";
import { REWIND_BANNER, REWIND_CAVEAT, rewindSeed } from "./rewind";
import { CaptainsCall, ReplyMark } from "../../components/Autopilot/ShellParts";
import { LOCAL_SPEECH } from "../../utils/localSpeech";
import { offerLastReply, read, readSelection, readingIn, warm } from "../../utils/speech";
import { lastReply, speakableChunks } from "./speakable";
import styles from "./Chat.module.css";

/** `SpawnResult` from `chat/commands.rs`. A refusal is a normal answer, not an
 *  error: it names the tab that holds the session, or the orphaned child. */
type SpawnResult = {
  ownership: ClaimOutcome;
  spawned: "started" | "rewired" | null;
  /** The account the session actually runs as, in the backend's spelling. Not
   *  always what was asked: a resume takes it off the transcript. */
  profileId: string | null;
  /** The folder is not a trusted project, so its own agent settings were left out. */
  untrusted: boolean;
};

/** One changed file as `checkpoint_turn_files` reports it. */
type CheckpointFile = { path: string; shared_with?: string[]; unattributed?: boolean };

/**
 * How long a first message may be held for a session that has not opened.
 *
 * A ceiling, not an expectation, and armed only while a message is actually
 * waiting. Every measured path answers far inside it (a claude handshake in
 * ~1.6s, an ACP agent inside its own 30s handshake deadline) and a spawn that
 * cannot start rejects at once, so what this catches is a child that started and
 * then went silent - which the claude transport, declaring no deadline of its
 * own, would otherwise wait on forever with the user's message inside it.
 */
const FIRST_SEND_DEADLINE_MS = 60_000;

type Launch = "start" | "reconnect" | "restart";

/** Events that only change what the transcript draws. Their side effects read
 *  the event and never the state, so a hidden chat can apply them late. */
const RENDER_ONLY = new Set<ChatEvent["type"]>([
  "textDelta",
  "thinkingDelta",
  "toolCallStarted",
  "toolCallProgress",
  "toolCallCompleted",
  "fileEdit",
  "subagentUpdate",
  "usage",
]);

/**
 * One chat session: the transport's events folded into `chatStore`, rendered,
 * and the composer's input sent back.
 *
 * The only reactive wrapper around the store's pure core. Everything that
 * decides anything - ordering, the tool-card race, what the queue does on a
 * cancelled turn, what status this session reports - lives in `chatStore.ts`
 * and is tested without a DOM. This file wires that to Tauri and to the screen.
 */
export default function ChatView(props: {
  sessionId: string;
  tabId: string;
  agentId: string;
  /** Which account of `agentId` this session runs as; `null` is the default
   *  profile. Sent at spawn, where the backend resolves it against the home the
   *  transcript is actually in and refuses a tab naming a different one. */
  profile: string | null;
  cwd: string;
  /** The branch-unit folder this tab groups under, which is what "another chat
   *  in this worktree" is measured against. */
  workspace: string;
  title: string;
  /** A tab restored from a previous run, whose session already has a transcript. */
  resume: boolean;
  /** Whether this tab's child has been started.
   *
   *  False only for a restored chat that has been opened to read: the transcript
   *  is replayed from disk, nothing is spawned, nothing claims the session and
   *  nothing reports it as live. The first send is what starts it. */
  started: boolean;
  /** Start this tab's child. Called by a first send on a chat that was opened to
   *  read; the message rides along in the auto-send store, the way a draft's
   *  does. */
  onStart: () => void;
  /** The session this one was forked from, when it is a fork. Its history is
   *  replayed here and the two diverge from that point; new turns never reach
   *  the original. */
  forkFrom?: string;
  /** Set when this tab is a rewind of `forkFrom`: the checkpoint the tree was
   *  put back to, which is also where the replayed history is cut. */
  rewindTo?: number;
  /** Spawned unattended. Passed on every spawn, resumes included, so the
   *  backend gates this session's outward tools. */
  background?: boolean;
  /** The session that spawned this one, for a resume to link it back to. */
  spawner?: string;
  /** The chat this one is a side chat of. Carried on every spawn, resumes
   *  included, so the backend holds it read-only. */
  sideOf?: string;
  onSideChat?: () => { tabId: string };
  /** A session this view watches but does not own, such as the autopilot's:
   *  unmounting leaves it running instead of closing it. */
  detach?: boolean;
  /** Drawn for the autopilot's cockpit: its marks, no status strip, and no
   *  pickers, since the autopilot's picks live in Settings. */
  cockpit?: boolean;
  active: boolean;
  /** Open a fresh chat beside this one, the way out of every refusal: a new
   *  session id can never collide with the one that is already held. Returns
   *  the new session's id, so this one can seed it. */
  onForkSession?: () => string;
  /** Fork *this* session: a new id that replays this one's history. Distinct
   *  from `onForkSession`, which starts empty - that one is the escape hatch
   *  from a refused claim, where touching the contested session is the thing to
   *  avoid. */
  onForkFrom?: () => string;
  /** Carry this conversation into a new chat whose files, and whose replayed
   *  history, stop at `promptTs`. Closes this tab: the rewind supersedes it, and
   *  leaving both open would leave two tabs claiming to be the same work. */
  onRewindFrom: (promptTs: number) => void;
  /** This session never got far enough to take the first message being held for
   *  it. Puts the tab back to a draft, holding `reason`, so the harness can be
   *  re-picked and the message sent again. Called only when there was a held
   *  message; an ordinary session's failures stay on this surface. */
  onFirstSendFailed: (reason: string) => void;
  /** The backend resolved this session's account to something other than what
   *  the tab asked for, which on a resume is the transcript's own account. Only
   *  called on a difference, so the tab record is written once and never on the
   *  common path. */
  onProfileResolved: (profile: string | null) => void;
}) {
  // What this tab opens on, read once. All-null for a fork or a rewind, which
  // start from the conversation rather than from a pick.
  const opening = untrack(() => draftPick(props.tabId));
  // Read once: a live chat swapping its question cards for permission prompts
  // mid-turn would be worse than waiting for the next session.
  const initial = untrack(() => initialChat(props.sessionId, settings.chatDefaults.answerQuestionsInline));
  // The opening level rode the child's argv, and nothing on the wire will mention
  // it again. Seeded here because a store write in the body is refused.
  if (opening.effort !== null) {
    seedEffort(initial, opening.effort);
    initial.rev++;
  }
  // Mode and model only where the pick *is* argv: an ACP pick is a request sent
  // after the session opens and may be refused, so it is not yet in force.
  // Safe in the body: replay emits no `sessionStarted` and no `turnStarted`.
  if (untrack(() => pickRidesArgv(findAdapter(props.agentId).chat?.transport))) {
    // Read out first: narrowing a property does not survive into the closure.
    const { mode: openedMode, model: openedModel } = opening;
    if (openedMode !== null) {
      seedMode(initial, openedMode);
      initial.rev++;
    }
    if (openedModel !== null) {
      seedModel(initial, openedModel);
      initial.rev++;
    }
  }
  const [state, setState] = createStore<ChatState>(initial);
  const [ownership, setOwnership] = createSignal<ClaimOutcome | null>(null);
  const [confirmReq, setConfirmReq] = createSignal<ConfirmReq | null>(null);
  /** The account this session runs as, which everything account-scoped in here
   *  reads instead of `props.profile`: the tab's value is what was *asked* for,
   *  and a resume can land on a different one. */
  const [resolvedProfile, setResolvedProfile] = createSignal<string | null>(untrack(() => props.profile));
  /** Take the backend's claim as this session's account. Compared against the
   *  signal and the tab separately: the tab record is not reactive, so the two
   *  can disagree, and a view that only checked the tab kept a stale account. */
  const adoptClaim = (claimed: string) => {
    const resolved = asTabProfile(claimed);
    if (resolved !== resolvedProfile()) {
      setResolvedProfile(resolved);
      // The rate limit path reads the account straight after this.
      flush();
    }
    if (resolved !== props.profile) props.onProfileResolved(resolved);
  };
  // What the composer's contents are filed under. The **tab**, not the session:
  // this tab may have held what the user typed before it had a session id at
  // all, and a first send that never reaches one hands it straight back. See
  // [[ComposerKey]] in `chatCompose.ts`.
  const composerKey = () => props.tabId;

  /** Whether this session can take a turn yet. The rule, and why it differs by
   *  transport, lives with the rest of the store's decisions. */
  const canSend = () => sendCapable(state, findAdapter(props.agentId).chat?.transport);

  /** Whether the opening pick is in force, so the held first message may go.
   *
   *  True from the start for claude, whose pick rides the argv: the session that
   *  answers the handshake is already running it. An ACP adapter declares no
   *  `model_args` at all and refuses a model before its session exists, so there
   *  the pick is a request made after the session opens and awaited before the
   *  first message is sent on it. */
  const [pickApplied, setPickApplied] = createSignal(
    untrack(() => pickRidesArgv(findAdapter(props.agentId).chat?.transport) || !hasPick(opening)),
  );
  let pickTried = false;
  /** Whether this session has already been written down as the project's
   *  last-used one. Once per session, at the moment it can take a turn. */
  let remembered = false;

  /**
   * Hand a held first message back, and tell the tab its session never happened.
   *
   * Answers false when nothing was being held, which is the ordinary case: a
   * resumed tab that is refused keeps its refusal banner and its two ways out.
   * Only a tab whose *first* message is still waiting turns back into a draft,
   * because only there is there something to hand back and a harness worth
   * re-picking. The child, if one started, is ended by this surface's own
   * unmount.
   */
  function failFirstSend(reason: string): boolean {
    const held = untrack(() => takeAutoSend(composerKey()));
    if (held === null) return false;
    handBackHeldSend(composerKey(), held);
    props.onFirstSendFailed(reason);
    return true;
  }
  // The transcript and the diff are two readings of one session, so they are a
  // toggle rather than two places to be. The turn the reader was on is kept
  // across the switch: coming back to the bottom of a long session would lose
  // the place they left, which is the whole reason to look at the diff.
  const [showDiff, setShowDiff] = createSignal(false);
  // Where the history not yet loaded ends, or null once it is all here.
  const [earlier, setEarlier] = createSignal<HistoryCursor | null>(null);
  let paging = false;
  function fetchEarlier() {
    const cursor = earlier();
    if (paging || !cursor) return;
    paging = true;
    void invoke<HistoryPage>("chat_history_page", {
      sessionId: props.sessionId,
      fromSessionId: props.forkFrom ?? null,
      agentId: props.agentId,
      cursor,
      cwd: props.cwd,
    })
      .then((page) => {
        // Stale if the cursor moved while this was in flight.
        if (earlier() !== cursor) return;
        edit((s) => prependHistory(s, page.events));
        setEarlier(page.cursor);
      })
      .catch((err) => {
        setEarlier(null);
        emitWith<ToastEvent>(TOAST, { message: `Could not load earlier turns: ${String(err)}`, kind: "error" });
      })
      .finally(() => {
        paging = false;
      });
  }
  const [anchorTurn, setAnchorTurn] = createSignal<string | null>(null);
  // The transcript's scrolling root and the composer's insert handle, for the
  // Quote button that carries a selection from the one into the other.
  let transcriptEl: HTMLDivElement | undefined;
  let pinTranscript: (() => void) | undefined;
  let composer: ComposerHandle | undefined;
  // The draft's scratch tab, while it has one: the editor reports each save
  // and the close, and this composer answers only for its own linked path.
  const linkedName = () => linkedScratchFor(composerKey())?.split("/").pop() ?? null;
  onSettled(() => {
    void loadStash();
    return followScratch(composerKey(), props.tabId);
  });
  // This run's first turn boundary. The diff view's attribution spans from
  // here, which is exactly the span the in-memory before-states cover: a
  // resumed session's earlier turns left no capture behind.
  const [firstTurnTs, setFirstTurnTs] = createSignal<number | null>(null);
  // The checkpoint behind each turn this tab ran, which is what makes that turn
  // rewindable. Replayed turns are absent on purpose: their snapshot, if one was
  // ever taken, belongs to whichever run took it, and offering to rewind to a
  // tree state nothing recorded would fail at the revert with nothing on screen
  // having warned it might.
  const [turnStamps, setTurnStamps] = createSignal<Record<string, number>>({});
  const [doneAt, setDoneAt] = createSignal(0);
  // What this session and its project have spent, read back from disk on open so
  // a reopened tab resumes its budget rather than restarting it.
  const [spent, setSpent] = createSignal<UsageTotals | null>(null);
  const chargedSession = () => props.sideOf ?? props.sessionId;
  // The ceiling that stopped this chat, if one did. Sticky: the stop is
  // terminal for the session, so this is cleared only by raising the limit.
  const [stopped, setStopped] = createSignal<BudgetBreach | null>(null);
  // Which ceiling the user has already been warned about, or null. Keyed on the
  // limit rather than a bare flag: once per ceiling, not once per turn (a
  // warning that repeats every turn is one people learn to scroll past) and not
  // once per session either (raising a limit has to be able to warn again).
  const [warned, setWarned] = createSignal<string | null>(null);
  // Whether the user has already been told, this stop, that their message is
  // parked rather than sent. Once per stop: pressing send five times into a
  // stopped chat is five reasonable attempts and one piece of news, and five
  // identical rows would push the queue itself off the screen. Reset when the
  // ceiling is raised, so the next stop says it again.
  const [heldSaid, setHeldSaid] = createSignal(false);
  // Human prompts the transcript holds, which is what says whether this chat
  // observed the whole session or only part of it.
  const [promptCount, setPromptCount] = createSignal(0);

  function askConfirm(opts: ConfirmOpts): Promise<boolean> {
    return new Promise((resolve) => setConfirmReq({ ...opts, resolve }));
  }
  function resolveConfirm(v: boolean) {
    const req = confirmReq();
    setConfirmReq(null);
    req?.resolve(v);
  }

  const edit = (fn: (s: ChatState) => void) =>
    setState((s) => {
      fn(s);
      s.rev++;
    });

  // The transcript read whole: a snapshot of the store, keyed on `rev` alone.
  // Walking `state.items` through the proxy subscribes the reader to
  // every row it touches, and re-subscribing thousands of rows on each write
  // cost more than the walk itself (profiled at 4,000 rows: 40% of a write in
  // Solid's bookkeeping). Every write bumps `rev`, so a reader keyed on it is
  // as current as one tracking each row, at one subscription.
  const raw = createMemo(
    () => {
      void state.rev;
      return snapshot(state);
    },
    { equals: false },
  );

  // A hidden chat's render-only events, folded in when it is shown or when an event
  // that reads the state arrives, never on a timer: each write re-runs the status
  // scans over the whole transcript. Side effects never wait here.
  let held: ChatEvent[] = [];
  function drainHeld(s: ChatState) {
    const events = held;
    held = [];
    for (const ev of events) applyEvent(s, ev);
  }
  function applyHeld() {
    if (held.length) edit(drainHeld);
  }
  // Folds the frames still waiting for the next animation frame, for a decision
  // (queue or send) that must see everything the wire has said. Set once the
  // live channel is wired.
  let settleLive = () => {};
  createEffect(
    () => props.active,
    (active) => {
      if (active) applyHeld();
    },
  );

  const running = () => isRunning(state);
  // One walk of the transcript per write, shared by the header and the Inbox
  // scroll, rather than one per reader.
  const approvals = createMemo(() => pendingApprovals(raw()));

  // Memoized, not a plain accessor. Solid props are getters and MessageList
  // reads `items` in three places (its window memo, its stick-to-bottom tail
  // probe, and the load-earlier check), so an accessor would re-filter the
  // whole transcript three times for every streaming delta.
  //
  // The rows handed out are the store's own proxies, so a card keeps updating
  // in place; the walk that picks them is over the raw array (see `raw`). A
  // write that moves no row in or out (a streaming delta) hands back the same
  // array, so nothing downstream re-runs for it, and a write that appends
  // re-reads only the rows past the ones already in hand: rows are appended
  // far more often than anything else, and reading a row back through the
  // store is what the whole-transcript walk used to pay per row.
  let shownRaw: ChatItem[] = [];
  let shownWrapped: ChatItem[] = [];
  let shownRows: ChatItem[] = [];
  const shownItems = createMemo(() => {
    const s = raw();
    const at = visibleIndexes(s.items, settings.chatDefaults.showToriHooks, s.selectedLane);
    const rows = at.map((i) => s.items[i]);
    let kept = 0;
    while (kept < rows.length && kept < shownRaw.length && rows[kept] === shownRaw[kept]) kept++;
    if (kept !== rows.length || kept !== shownRaw.length) {
      const before = shownWrapped.slice(kept);
      shownRaw = rows;
      const tail = untrack(() => at.slice(kept).map((i) => state.items[i]));
      // A snapshot copies a row that was written to, so a streaming delta reads as
      // a moved row here. The proxies tell whether any row really changed.
      if (tail.length !== before.length || tail.some((row, i) => row !== before[i])) {
        shownWrapped = kept ? shownWrapped.slice(0, kept).concat(tail) : tail;
        shownRows = props.sideOf ? planAsReply(shownWrapped) : shownWrapped;
      }
    }
    return shownRows;
  });

  // The palette's Read Last Reply reads the chat in front. The row's rendered
  // text is what is read, so a reply the window has not drawn has nothing to
  // offer.
  createEffect(
    () => LOCAL_SPEECH && props.active && shownItems().some((it) => it.kind === "text"),
    (warmable) => {
      if (warmable) warm();
    },
  );
  createEffect(
    () => LOCAL_SPEECH && !!props.active,
    (offered) => {
      if (!offered) return;
      let stop: (() => void) | undefined;
      untrack(() => {
        stop = offerLastReply(() => {
          const last = lastReply(shownItems(), transcriptEl);
          if (!last) {
            emitWith<ToastEvent>(TOAST, { message: "There is no reply on screen to read.", kind: "info" });
            return;
          }
          void read(speakableChunks(last.body), `${props.sessionId}:${last.id}`);
        });
      });
      return () => stop?.();
    },
  );

  const sendable = createMemo(() => {
    if (!props.sideOf) return new Set<string>();
    shownItems();
    return lastReplies(shownRaw, raw().turns);
  });
  const sendableReply = (item: TextItem) =>
    props.sideOf && sendable().has(item.id) ? (
      <SendReply
        target={{ sessionId: props.sideOf, agent: props.agentId, profile: props.profile, folderPath: props.workspace }}
        text={item.text}
      />
    ) : undefined;

  /** The lane being read, by name, for the composer's placeholder. */
  const watchedLane = () => {
    const lane = state.selectedLane === null ? null : state.lanes[state.selectedLane];
    return lane ? laneLabel(lane) : null;
  };

  /** The lane an `Agent` call opened, so its card can offer a way in from where
   *  the launch actually happened rather than from a strip of equal chips. */
  const laneOpenedBy = (toolUseId: string) => laneStrip(state).find((l) => l.toolUseId === toolUseId)?.agentId ?? null;

  /** The lane a row on screen actually belongs to, which only differs from what
   *  the reader picked for a blocked row: those show in main too. */
  const blockedIn = (it: ChatItem) => (state.selectedLane === null ? laneOf(it) : null);

  // The strip's three numbers. Derived from the transcript rather than kept as
  // counters, so a replayed history and a live session count the same way.
  const touchedFiles = createMemo(() => {
    const s = raw();
    const paths = new Set<string>(s.unloaded.touched);
    for (const it of s.items) {
      if (it.kind !== "tool") continue;
      for (const f of it.files) paths.add(f);
      for (const e of it.edits) paths.add(e.path);
    }
    return paths.size;
  });
  // The session's figures, from the same backend read the toolbar shows for a
  // sidebar selection, so the two never disagree about this session. Refreshed
  // when a turn completes rather than polled: a turn is exactly what moves these
  // numbers, and the transcript is only written as one lands.
  // A failed scan keeps the last figures: they feed the model picker and the
  // spend ceiling, and a boundary there would take the composer down with it.
  const detail = createDeferred<SessionDetail | null>(
    (was) => {
      void state.turnsCompleted;
      return invoke<SessionDetail | null>("chat_session_detail", {
        sessionId: props.sessionId,
        agentId: props.agentId,
      }).catch(() => was ?? null);
    },
    { loadingValue: null },
  );
  // A refused claim means no child was started, so nothing may be typed at it.
  // Narrowed so the banners below read their own fields without casting.
  const refusal = () => refusalOf(ownership());
  const refused = () => refusal() !== null;
  const heldElsewhere = () => {
    const r = refusal();
    return r && r.type !== "orphaned" ? r : null;
  };
  const orphaned = () => {
    const r = refusal();
    return r && r.type === "orphaned" ? r : null;
  };

  // Assigned by `onMount`'s `connect`, which owns the channel and the spawn
  // arguments. Held out here so the connection control can reach it without
  // lifting the whole event pipeline out of the closure it belongs in.
  let reconnect: (() => void) | undefined;
  let restartChild: (() => void) | undefined;
  const [chromeAsked, setChromeAsked] = createSignal<ChromeAsked>("unknown");
  let connectFirst: (() => void) | undefined;
  const [wired, setWired] = createSignal(false);

  onSettled(() => {
    // What this agent last said it can run, so the picker has something true
    // before the handshake lands, and an ask when that answer is missing or
    // describes a binary that has since changed. Scoped to this agent: opening
    // a chat is already launching it, so asking costs nothing new, where a sweep
    // would spawn every other agent on the machine over a chat nobody opened.
    void refreshCatalogIfDue(props.agentId, props.profile);

    // A rewound chat opens with the announcement already in the composer, so
    // the turn the user actually wanted is that plus their instruction rather
    // than a turn spent on the announcement alone. Only into an empty composer:
    // a remount must not overwrite what they have since typed.
    untrack(() => {
      if (props.rewindTo && !draftFor(composerKey()).trim()) {
        setDraft(composerKey(), rewindSeed());
      }
    });

    // The budget this tab is resuming, and how much of the session it can
    // actually vouch for. Both are reads of what happened before this tab
    // existed, so both happen on open rather than being accumulated.
    void invoke<UsageTotals>("chat_usage_totals", { cwd: props.cwd, sessionId: chargedSession() })
      .then((totals) => {
        setSpent(totals);
        // `applyBudget` reads the spend straight back.
        flush();
        return applyBudget();
      })
      .catch(() => {});
    const unlistenSpend = listen<UsageChanged>(USAGE_CHANGED, ({ payload }) => {
      if (payload.sessionId !== chargedSession()) return;
      setSpent(payload.totals);
      // `applyBudget` reads the spend straight back.
      flush();
      void applyBudget();
    });
    // Where this agent's earlier turns come from. `session-replay` means the
    // agent hands them back on the live channel and Tori's log is only a cache
    // of that, which is what the reset, the notice and the prompt-count re-read
    // all key on. Declared here rather than beside `tier` far below, because a
    // `const` does not hoist and everything above reads it from a callback.
    const historySource = () => chatTier(findAdapter(props.agentId).chat?.transport).historySource;

    // Re-read as well as read: for an agent Tori counts from its own sidecar,
    // the figure taken here predates the session/load that is about to rewrite
    // it. One definition, called at open and again once the replay has landed.
    function refreshPromptCount() {
      void invoke<number>("chat_prompt_count", { sessionId: props.sessionId, agentId: props.agentId })
        .then(setPromptCount)
        .catch(() => {});
    }
    refreshPromptCount();

    // Live events arriving before the backfill has been folded in would render
    // this session's history *after* its newest turn. They are parked here
    // until the replay lands, then drained in arrival order.
    let backfilled = false;
    // Whether the agent is still handing over the conversation it already had.
    // Only ever true for a transport whose history rides the live channel; see
    // `replayFold`. Set per connect, since a reconnect replays again.
    let replaying = false;
    // Whether this connect's replay has already replaced what the backfill drew.
    // Per connect for the same reason `replaying` is: a reconnect replays the
    // conversation again, and that one supersedes the panel just as the first
    // did.
    let replacedBackfill = false;
    // Whether the "this agent keeps the conversation itself" notice is the only
    // thing on screen. Not per connect: it is pushed once, by the backfill, and
    // cleared the first time this session says anything at all.
    let emptyNoticeShown = false;
    const parked: ChatEvent[] = [];
    // The checkpoint timestamp of the turn currently running, so this session's
    // reported writes are filed against the same turn its snapshot is named
    // after. Null before the first turn, when there is no boundary to file
    // against - a write then belongs to no turn rather than to turn zero.
    let turnTs: number | null = null;
    // Tool names by `toolUseId`. The name arrives on `toolCallStarted` and the
    // write targets on `toolCallCompleted`, so the two have to be rejoined here
    // to report which tool wrote what. Which tool ran is what tells attribution
    // whether its file list is exhaustive: a `Bash` call names no path, so a
    // turn containing one can only ever be a lower bound on what it wrote.
    const toolNames = new Map<string, string>();

    const openTrace = traceChatOpen(props.sessionId);
    // Backfill from the transcript the agent itself wrote, which is the same
    // file whether the earlier turns happened in this panel, in a PTY agent tab
    // or in an outside terminal. A session with none yet replays nothing.
    //
    // A fork reads the session it forked *from*: its own file does not exist
    // until the CLI writes it, and what the user expects to see is the history
    // up to the fork point.
    void invoke<HistoryTail>("chat_history", {
      sessionId: props.sessionId,
      fromSessionId: props.forkFrom ?? null,
      agentId: props.agentId,
      // A rewind cuts the replay where the tree was put back to, so the
      // conversation on screen and the files on disk agree. What the *agent*
      // remembers is not cut, which is what the banner below exists to say.
      //
      // Only while this tab is still reading the session it rewound *from*.
      // `--fork-session` copies the original conversation into the fork's own
      // transcript, so once the tab is restored and resuming its own id, the
      // same cut would fall in the middle of that copy and hide the turns run
      // since the rewind. The banner survives the restart (`rewindTo` is
      // persisted); the cut deliberately does not.
      upToPromptTs: props.forkFrom ? (props.rewindTo ?? null) : null,
      cwd: props.cwd,
    })
      .then((tail) => {
        openTrace?.replied();
        // Replayed history is folded straight in rather than through
        // `handleLive`: it is finished work, so it must not re-snapshot
        // checkpoints or re-record attribution for turns that already ran.
        let labels: string[] = [];
        edit((s) => {
          labels = foldHistory(s, tail);
          setEarlier(tail.cursor);
          // A restored tab for an agent that keeps its own conversation, with
          // nothing saved yet. Blank is the one thing this must not be: an
          // inert tab does not spawn ([[adr_lazy_tab_attachment]]), so there is
          // no way to tell "no turns" from "not loaded yet" without saying it.
          if (historySource() === "session-replay" && s.items.length === 0 && !s.started) {
            emptyNoticeShown = true;
            pushNotice(s, "This agent keeps the conversation itself; it loads when the chat starts", "info");
          }
        });
        // Right behind the edit, so no send can slip between the history landing
        // and the numbering being raised above it.
        seedLabels(composerKey(), labels);
        openTrace?.folded();
      })
      // History is an enhancement, not a precondition: a transcript that cannot
      // be read must not stop the live session from running. It must not fail
      // *silently* either, which is what this used to do: a session with turns
      // on disk opened blank and looked like a session with no turns, and the
      // one fact that tells those apart went to a swallowed rejection.
      .catch((err) => {
        edit((s) =>
          applyEvent(s, {
            type: "sessionError",
            sessionId: props.sessionId,
            message: `Could not read this session's earlier turns: ${String(err)}`,
            fatal: false,
          }),
        );
        // Nothing to seed from, but a send held for the seed must still go.
        seedLabels(composerKey(), []);
      })
      .finally(() => {
        // Draining and flipping the flag happen in **one synchronous block**.
        // Split across two microtasks, a channel message delivered between them
        // would be parked and then thrown away by the clear - and because the
        // drain went through `applyEvent` directly, a parked `turnStarted` would
        // also have skipped its checkpoint and its attribution entirely.
        const pending = parked.splice(0, parked.length);
        backfilled = true;
        for (const ev of pending) handleLive(ev);
        // A question or permission asked while no view was attached reached
        // nobody live, and history has it without the id that answers it.
        void invoke<unknown[]>("chat_waiting", { sessionId: props.sessionId })
          .then((raw) => {
            for (const item of raw) {
              const ev = parseChatEvent(item);
              if (ev) handleLive(ev);
            }
          })
          .catch(() => {});
        // A turn Tori still believed was open when it last went away. Read
        // *after* the backfill so the notice lands at the end of the replayed
        // history, where that turn actually is. Consumed as it is read, so it
        // is announced once rather than on every reopen.
        void invoke<{ turnId: string } | null>("chat_take_interrupted_turn", {
          sessionId: props.sessionId,
        })
          .then((open) => {
            if (!open) return;
            edit((s) =>
              applyEvent(s, {
                type: "sessionError",
                sessionId: props.sessionId,
                message:
                  "This turn was interrupted when Tori last closed. Its partial output is above; send again to continue.",
                fatal: false,
              }),
            );
          })
          .catch(() => {});
      });

    // One path for every live event, whether it arrived while the backfill was
    // still in flight or after. Two paths is how a parked event ends up folded
    // into the transcript without the side effects a live one gets.
    //
    // Folded once per animation frame, not once per message. Each Channel
    // message is its own task, and every store write re-runs the scans over the
    // whole transcript, so a turn's burst of tool frames folded one by one paid
    // that walk per frame: measured 28.7 s for 6,000 frames into a 3,200-row
    // chat, against 97 ms for the same frames in one write.
    const live: ChatEvent[] = [];
    let flushArmed = false;
    let gone = false;
    function handleLive(ev: ChatEvent) {
      if (flushArmed) {
        live.push(ev);
        return;
      }
      // The first frame of a burst lands at once, so a reader right behind it
      // (a send deciding whether to queue) sees what the wire said; the frames
      // that follow within the same animation frame fold together.
      flushArmed = true;
      nextFrame(flushLive);
      foldNow([ev]);
    }

    function flushLive() {
      flushArmed = false;
      if (gone) return;
      const batch = live.splice(0, live.length);
      if (batch.length) foldNow(batch);
    }

    function foldNow(batch: ChatEvent[]) {
      const folded: ChatEvent[] = [];
      edit((s) => {
        for (const ev of batch) if (foldLive(s, ev)) folded.push(ev);
      });
      // The effects below, and a send right behind this, read the folded state.
      flush();
      for (const ev of folded) liveEffects(ev);
    }
    settleLive = () => {
      if (live.length) foldNow(live.splice(0, live.length));
    };

    /** Fold one frame into `s`. True for live work, whose side effects are due
     *  once the write has landed. */
    function foldLive(s: ChatState, ev: ChatEvent): boolean {
      // History that arrives on the live channel, for a transport that has no
      // transcript to read. Folded and nothing more: the side effects in
      // `liveEffects` all belong to work happening now.
      const fold = replayFold(ev, replaying);
      replaying = fold.replaying;
      // The session has just re-read its own conversation, so anything Tori
      // counts off that conversation was counted before it landed.
      if (ev.type === "sessionStarted" && historySource() === "session-replay") {
        refreshPromptCount();
      }
      // The chat is open now, so the notice saying its history arrives when it
      // opens has been answered. Folded into the same edit as the frame itself,
      // rather than a second write and a second render for one event.
      const clearsNotice = ev.type === "sessionStarted" && emptyNoticeShown && !replacedBackfill;
      if (clearsNotice) emptyNoticeShown = false;
      const dropNotice = () => {
        // Only while it is still the only thing here. A turn sent from this tab
        // before the session finished opening is real conversation, and
        // dropping the notice must not take that with it.
        if (clearsNotice && s.items.length === 1) resetTranscript(s);
      };
      if (fold.as !== "live") {
        drainHeld(s);
        dropNotice();
        // The backfill above drew Tori's own log of this conversation. The
        // agent owns the conversation, so its replay is the authority and
        // replaces that drawing rather than being folded on top of it. Keyed
        // on the first *conversation* frame, so a replay bringing only
        // notices and config leaves the history on screen alone - the same
        // question, and the same seven frames, the log's own rebuild uses.
        if (!replacedBackfill && isConversationEvent(ev)) {
          replacedBackfill = true;
          // The notice goes with everything else on screen, and saying so
          // here is what stops a later reconnect from reading the flag as
          // still-showing and clearing a conversation to match it.
          emptyNoticeShown = false;
          resetTranscript(s);
        }
        applyEvent(s, ev);
        // The replay carries no turn boundaries, exactly like a transcript.
        if (fold.as === "settle") settleBackfill(s);
        // A transport with no transcript to read replays its user turns
        // here, so this is the only place its spent labels can raise the
        // numbering. `seedLabels` only ever raises, so a live turn's own
        // labels arriving this way change nothing.
        if (ev.type === "userMessage") seedLabels(composerKey(), labelsOf(ev.blocks));
        return false;
      }
      // Stamped on arrival, not when folded: a hidden chat holds its frames,
      // and the time a reply landed is not the time its tab was looked at.
      const stamped =
        (ev.type === "textDelta" || ev.type === "userMessage") && ev.at === undefined ? { ...ev, at: Date.now() } : ev;
      if (!props.active && RENDER_ONLY.has(ev.type)) {
        held.push(stamped);
      } else {
        // Anything else may read the state right after, so what was held lands first.
        drainHeld(s);
        dropNotice();
        applyEvent(s, stamped);
      }
      return true;
    }

    function liveEffects(ev: ChatEvent) {
      // Under the account the session actually ran as, which is the cache the
      // next draft on it reads.
      if (ev.type === "sessionReady" || ev.type === "sessionStarted") {
        recordLiveCommands(props.agentId, resolvedProfile(), ev.slashCommands);
      }
      // A session that died before it could take the message being held for it.
      // Handing the message back and turning the tab into a draft again is a
      // better answer than a dead transcript with the user's words inside it:
      // the harness is the thing that failed, and the draft is where a different
      // one can be picked.
      if (ev.type === "sessionError" && ev.fatal && !canSend()) {
        failFirstSend(ev.message);
      }
      // Said out loud as well as marked on the row: the row is behind a menu
      // the user has already closed by the time the answer comes back.
      if (ev.type === "modeRefused") {
        emitWith<ToastEvent>(TOAST, { message: ev.reason, kind: "error" });
        if (ev.mode === askedMode) askedMode = null;
      }
      if (ev.type === "configOptions") recordConfirmed(ev.options);
      // Into the account's store, not just this session's: the quota belongs to
      // the login, and three chats on it are three views of one number. The
      // account of record is the claim the frame is stamped with. A view that
      // disagrees is wrong, and has filed one login's quota under another.
      if (ev.type === "rateLimit") {
        if (ev.profile !== undefined && asTabProfile(ev.profile) !== resolvedProfile()) {
          console.warn("[usage] this chat's account disagreed with its session's claim", {
            session: props.sessionId,
            tab: props.tabId,
            view: resolvedProfile(),
            claim: ev.profile,
          });
          adoptClaim(ev.profile);
        }
        recordReadings(props.agentId, resolvedProfile(), "sessions", readingsOf(rateLimitFrom(ev)));
      }
      // A real turn boundary, not one inferred from a re-read prompt count.
      // Fired on `turnStarted` so the snapshot is the tree *before* this turn's
      // edits, which is the only state reverting the turn can mean.
      if (ev.type === "turnStarted") {
        const at = Math.floor(Date.now() / 1000);
        turnTs = at;
        if (firstTurnTs() === null) setFirstTurnTs(at);
        setTurnStamps((prev) => ({ ...prev, [ev.turnId]: at }));
        // No tool call outlives the turn that opened it, so anything still in
        // here is spent. Cleared per turn rather than never, which would grow
        // the map for as long as the panel is open.
        toolNames.clear();
        if (!props.sideOf) void checkpointChatTurn(props.sessionId, props.cwd, turnTs);
      }
      if (ev.type === "turnCompleted") {
        // A queued message is about to start the next turn, so the work the
        // user is waiting on is not over yet.
        if (ev.outcome === "completed" && !pendingFlush(state)) setDoneAt(Date.now());
      }
      // Tori's own record of whether a turn is in flight. A killed app leaves
      // this set, which is the only way to tell a turn that was interrupted
      // from one that ended: the transcript just stops either way.
      if (ev.type === "turnStarted" || ev.type === "turnCompleted") {
        void invoke("chat_mark_turn", {
          sessionId: props.sessionId,
          turnId: ev.type === "turnStarted" ? ev.turnId : null,
        }).catch(() => {});
      }
      if (ev.type === "toolCallStarted") toolNames.set(ev.toolUseId, ev.name);
      // The session says which files it wrote, so the gutter and the Changes
      // panel do not have to wait for the watcher to notice. The watcher's own
      // event still arrives; both consumers are idempotent.
      const written = filesWritten(ev);
      if (written.length) {
        emitWith<AgentFilesWritten>(AGENT_FILES_WRITTEN, { paths: [...written] });
      }
      // The measurement that makes per-turn attribution exact: these are the
      // paths *this* session wrote, which is what the whole-tree snapshot
      // cannot say when several chats share one worktree. Recorded against the
      // turn's own checkpoint timestamp so the two line up.
      //
      // Reported per tool call and not per write, because a call that wrote
      // nothing Tori could see is exactly the case attribution must know about:
      // an unrecorded `Bash` call leaves a turn looking like a PTY turn, which
      // takes the unfiltered branch and claims another session's edits.
      if (turnTs !== null && (ev.type === "toolCallCompleted" || ev.type === "fileEdit")) {
        void invoke("checkpoint_note_touched", {
          sessionId: props.sessionId,
          promptTs: turnTs,
          // An unrecognised name is honest here: it is not on the
          // path-parseable allowlist, so the turn grades as partial rather than
          // claiming a completeness nothing established.
          tool: toolNames.get(ev.toolUseId) ?? "",
          files: [...written],
        }).catch(() => {});
      }
    }

    /**
     * Start (or restart) the child and claim the session.
     *
     * Re-callable, because a reconnect is the same operation: a fresh
     * `Channel` (one invoke, one channel), a fresh `chat_spawn`, a fresh claim.
     * The host releases the claim when a child dies, so a reconnect re-takes it
     * rather than contending with a ghost.
     *
     * `resume` is forced on for a reconnect whatever this tab was opened as: the
     * session exists on disk by then, and starting it fresh would silently
     * abandon the transcript the panel is still showing.
     */
    function connect(how: Launch) {
      const reconnecting = how !== "start";
      // A reconnect re-attaches to a child that is already running, so only a
      // start answers to the rows the project allows.
      const refused = reconnecting ? null : agentRefusal(props.cwd, props.agentId, props.profile);
      if (refused) {
        const message = `${refused}.`;
        edit((s) =>
          applyEvent(s, { type: "sessionError", sessionId: untrack(() => props.sessionId), message, fatal: true }),
        );
        failFirstSend(message);
        return;
      }
      // Re-armed per connect, not once per panel: a reconnect re-opens the
      // session, so an agent that replays on open replays again.
      replaying = chatTier(findAdapter(props.agentId).chat?.transport).historySource === "session-replay";
      replacedBackfill = false;
      const channel = new Channel<unknown>();
      channel.onmessage = (raw) => {
        const ev = parseChatEvent(raw);
        // An unrecognised frame is dropped, never thrown: a panel must not go
        // down mid-turn over a frame it did not expect.
        if (!ev) return;
        // Parked until the replay has landed, or the session's history would
        // render after its newest turn.
        if (!backfilled) {
          parked.push(ev);
          return;
        }
        handleLive(ev);
      };

      // Where pasted files are written, handed over as a directory the agent
      // may read without asking. Only for a transport that takes uploads: for
      // any other the flag has no template and the directory nothing in it.
      const uploads = chatTier(findAdapter(props.agentId).chat?.transport).attachmentUploads.length > 0;
      const extraDirs = uploads ? attachmentsDir().then((dir) => (dir ? [dir] : [])) : Promise.resolve([]);
      void extraDirs
        .then((extraDirs) => {
          const chrome = settings.chatDefaults.chrome;
          return invoke<SpawnResult>("chat_spawn", {
            sessionId: props.sessionId,
            tabId: props.tabId,
            agentId: props.agentId,
            cwd: props.cwd,
            resume: resumeFor(how),
            // A reconnect keeps the tab's account for the same reason it keeps
            // its session: it is re-attaching to the conversation that is
            // already there, not choosing where to start a new one.
            profile: props.profile,
            // A reconnect is not a fork: the fork already happened, and asking
            // for one again would branch the session a second time.
            forkFrom: reconnecting ? null : (props.forkFrom ?? null),
            // The draft's pick, as argv. A reconnect re-attaches to a session
            // that already has these in force, so re-asserting them would be
            // Tori overriding whatever the conversation switched to since.
            ...launchPick(how),
            restart: how === "restart",
            extraDirs,
            // Carried at spawn as well as reported by the effect below, because
            // a session restored into a background tab would otherwise stream
            // at full price until the first time somebody looked at it and
            // looked away.
            visible: props.active,
            background: props.background ?? false,
            spawner: props.spawner ?? null,
            sideOf: props.sideOf ?? null,
            onEvent: channel,
          }).then((res) => {
            if (res.spawned) setChromeAsked(res.spawned === "rewired" ? "unknown" : chrome ? "on" : "off");
            return res;
          });
        })
        .then((res) => {
          setOwnership(res.ownership);
          // The spawner mark lands with the spawn, before any item names this session.
          if (props.spawner) void refreshLocked();
          // The account of record is the backend's answer, not the tab's guess:
          // a resume passing `null` runs under the transcript's own account, and
          // a tab that kept its `null` would file this session's quota readings
          // under nobody.
          if (res.profileId !== null) adoptClaim(res.profileId);
          if (res.untrusted && !props.background && noteRefused(props.cwd)) {
            void askToTrustUnlessFork(props.cwd, "This project's own agent settings stay off until you trust it.");
          }
          if (res.ownership.type === "granted" && res.ownership.contested) {
            emitWith<ToastEvent>(TOAST, { message: CONTESTED_NOTICE, kind: "error" });
          }
          // A refused claim has no child to send to, so a message held for this
          // session's first turn goes back to the composer now rather than
          // waiting on a session that is never coming. The held message is *not*
          // sent here even when the claim is granted: granted says a child
          // started, not that it can take a turn. See `sendCapable`.
          if (res.ownership.type !== "granted") {
            failFirstSend("that session is already open somewhere else, so nothing was sent.");
          }
        })
        .catch((e) => {
          const refused = String(e) === UNTRUSTED;
          const message = refused ? "This agent stays off until you trust this project." : String(e);
          if (refused) void askToTrustUnlessFork(props.cwd, message);
          edit((s) => applyEvent(s, { type: "sessionError", sessionId: props.sessionId, message, fatal: true }));
          failFirstSend(message);
        });
    }

    reconnect = () => {
      // Cleared before the invoke, so the control stops offering a reconnect
      // that is already under way. A failed spawn drops it straight back to
      // disconnected through the catch above.
      edit((s) => beginReconnect(s));
      untrack(() => connect("reconnect"));
    };
    restartChild = () => {
      edit((s) => beginReconnect(s));
      untrack(() => connect("restart"));
    };

    connectFirst = () => untrack(() => connect("start"));
    setWired(true);
    return () => {
      gone = true;
      void unlistenSpend.then((unlisten) => unlisten());
    };
  });

  // The spawn, and only the spawn, waits on the tab being started. Everything
  // above - the backfill, the parking, the event pipeline - is set up either
  // way, so a chat opened to read is a full transcript with nothing behind it
  // and the first send has only the child left to add.
  //
  // Only `props.started` and the wiring are tracked. `connect` reads `props.active`
  // on its way past, so a plain effect would re-run on every switch to and
  // from this tab - and the re-run would dispose the deadline timer below
  // while the message it is the backstop for is still being held.
  let spawned = false;
  createEffect(
    () => wired() && props.started,
    (go) => {
      if (!go || spawned) return;
      spawned = true;
      connectFirst?.();

      // Nothing may hold a first message forever. The claude transport
      // declares no handshake deadline at all, so a binary that spawns and
      // then wedges would leave the message the user already pressed Enter on
      // sitting in a tab that says "connecting" and never stops. A backstop
      // rather than an expectation: a claude handshake is measured in seconds,
      // an ACP agent fails its own 30s handshake deadline first, and a spawn
      // that cannot start rejects immediately - so this fires only when
      // something has genuinely hung.
      //
      // Read here rather than at mount: an opened chat marks its held message
      // at the moment it starts, which is after mount and before this runs.
      if (untrack(() => hasAutoSend(composerKey()))) {
        const timer = setTimeout(() => {
          if (canSend()) return;
          failFirstSend("that agent did not get a session open in time, so nothing was sent.");
        }, FIRST_SEND_DEADLINE_MS);
        return () => clearTimeout(timer);
      }
    },
  );

  /**
   * Put the draft's pick to an ACP session, now that it has one.
   *
   * Awaited before the held message goes, but the invoke only rejects a switch
   * the transport refuses synchronously (`Switch::Unsupported` or `Unknown`);
   * the agent's own refusal is an event that lands after the message has gone.
   */
  createEffect(
    () => !pickApplied() && canSend(),
    (due) => {
      if (!due || pickTried) return;
      pickTried = true;
      void (async () => {
        try {
          if (opening.model !== null) {
            await invoke("chat_set_model", {
              sessionId: props.sessionId,
              model: opening.model,
              effort: opening.effort,
            });
          }
          if (opening.mode !== null) {
            await invoke("chat_set_mode", { sessionId: props.sessionId, mode: opening.mode });
          }
          setPickApplied(true);
        } catch (e) {
          edit((s) =>
            applyEvent(s, {
              type: "sessionError",
              sessionId: props.sessionId,
              message: `That model was refused, so nothing was sent: ${String(e)}`,
              fatal: false,
            }),
          );
        }
      })();
    },
  );

  let optionsTried = false;
  /** The draft's option picks, once there is a session. Apart from the pick
   *  above because an option rides no argv on any transport, and a refused one
   *  toasts rather than holding the message: it cannot change the answer. */
  createEffect(
    () => canSend(),
    (sendable) => {
      if (optionsTried || !sendable) return;
      optionsTried = true;
      for (const [configId, value] of Object.entries(opening.optionValues)) {
        applyConfigOption(configId, value);
      }
    },
  );

  /**
   * Record what this project's next draft should open on.
   *
   * At send-capable rather than at spawn, because that is where the tab is
   * genuinely locked to this agent: a spawn that never got a session open would
   * otherwise leave the project defaulting to a harness that does not work here.
   *
   * The agent goes down for every session, a fork and a resume included - it is
   * the last one actually used, whichever way the tab was opened. The picks only
   * go down when this tab made them, since a resumed session's model is the one
   * the conversation already had rather than a choice made now.
   *
   * The account goes down beside the agent and on the same rule, because it is
   * the same kind of fact: what this project last ran as. Written in the stored
   * spelling, where the default account is a value rather than a silence, and
   * only for an agent that has two accounts to tell apart: recorded on a
   * one-account install, "the default account" would later outrank a Settings
   * default the user set after adding their second login.
   */
  createEffect(
    () => {
      // A background worker runs on its project contract's picks, not the user's.
      if (remembered || props.background || !canSend()) return null;
      return { workspace: props.workspace, agent: props.agentId, profile: resolvedProfile() };
    },
    (now) => {
      if (!now || remembered) return;
      remembered = true;
      rememberChatPrefs(now.workspace, {
        agent: now.agent,
        ...(namedProfiles(now.agent).length ? { profile: asProfileId(now.profile) } : {}),
        ...(opening.model !== null ? { model: opening.model, effort: opening.effort } : {}),
        ...(opening.mode !== null ? { mode: opening.mode } : {}),
      });
    },
  );

  // A message written before this session could take it: a draft tab's first
  // send, or one handed over by "send to a new chat". Sent here rather than at
  // spawn, because a spawned child is not yet a session that can answer.
  createEffect(
    // The label seed counts as readiness: a held `[Image 1]` may still be
    // renamed by the transcript, and goes out under the name it ends up with.
    () => canSend() && pickApplied() && numberingSettled(),
    (ready) => {
      if (!ready) return;
      untrack(() => {
        const held = takeAutoSend(composerKey());
        if (held === null) return;
        setDraft(composerKey(), "");
        onSend(held, "chat_send_held");
      });
    },
  );

  // This surface ends the child. `chat_close` is a no-op for a session that
  // already ended, so this is safe on every unmount path - including the one
  // that is not a close at all: a first send replaces the tab record, which
  // remounts this component, and the session it is leaving must not outlive it.
  //
  // The composer is deliberately *not* cleared here. It belongs to the tab now,
  // and this unmount happens on a promotion and a revert as well as a close, so
  // clearing would throw away the very message a first send is carrying. The tab
  // clears it when the tab itself goes away.
  //
  // Gated on this tab having started one. A chat opened only to read mounts
  // over a session id it never claimed, and that id can be live in another tab:
  // closing the reader would end somebody else's child.
  onCleanup(() => {
    dropLiveChat(props.sessionId);
    if (!props.started) return;
    if (props.detach) {
      void invoke("chat_detach", { sessionId: props.sessionId, tabId: props.tabId }).catch(() => {});
      return;
    }
    void invoke("chat_close", { sessionId: props.sessionId }).catch(() => {});
  });

  // The Inbox opened this session at its waiting card. Held while a fresh
  // mount is still loading, then dropped when there is none, so a stale ask
  // cannot scroll the transcript on some later block.
  createEffect(
    () => {
      if (pendingCard() !== props.sessionId) return null;
      const waiting = approvals().length + pendingQuestions(raw()).length;
      if (!waiting && !numberingSettled()) return null;
      return waiting;
    },
    (waiting) => {
      if (waiting === null) return;
      untrack(() => {
        setPendingCard(null);
        if (!waiting) return;
        // The card renders from this same update, so it can only be found after it.
        queueMicrotask(() =>
          transcriptEl?.querySelector<HTMLElement>("[data-pending-card]")?.scrollIntoView({ block: "center" }),
        );
      });
    },
  );

  // A blame widget in the editor pointed at one of this session's turns.
  //
  // The editor knows a session and a prompt timestamp, which is how the
  // checkpoints are named; only this tab can turn that into a turn id, because
  // the mapping is built as its own turns run. A turn from a replayed transcript
  // has no stamp, so the tab still comes forward and the transcript stays where
  // it was, which is a better answer than scrolling somewhere arbitrary.
  onCleanup(
    onWith<RevealTurn>(REVEAL_TURN, (ev) => {
      const target = revealTarget(props.sessionId, turnStamps(), ev);
      if (!target) return;
      emitWith<FocusSessionTab>(FOCUS_SESSION_TAB, { tabId: props.tabId });
      if (target.turnId) setAnchorTurn(target.turnId);
    }),
  );

  function submitFromOutside(blocks: ContentBlock[]): string | null {
    settleLive();
    if (state.ended) return "This chat has ended, so nothing was sent.";
    // The composer is hidden while autopilot drives, so nothing else may type here either.
    if (locked()) return "Autopilot is driving this chat, so nothing was sent.";
    if (stopped()) return "This chat is stopped at its spend limit, so nothing was sent.";
    if (state.queueParked) return "This chat's queue is parked. Send or clear it first, then try again.";
    if (!numberingSettled()) return "This chat is still loading, try again in a moment.";
    // Queued either way: the flush driver sends it now when idle and after the
    // running turn otherwise, under the same checks as anything typed.
    cancelResume(props.sessionId);
    edit((s) => enqueue(s, blocks));
    return null;
  }
  onCleanup(
    onWith<ChatSubmit>(CHAT_SUBMIT, (ev) => {
      if (ev.sessionId !== props.sessionId) return;
      const refused = submitFromOutside(ev.blocks);
      if (refused) emitWith<ToastEvent>(TOAST, { message: refused, kind: "error" });
      emitWith<SendToSessionResult>(SEND_TO_SESSION_RESULT, {
        requestId: ev.requestId,
        result: refused ? "blocked" : "sent",
        reason: refused ?? undefined,
      });
    }),
  );

  // Report this chat's status to whoever asks who could be writing in this
  // folder. Exact, not probed: the event stream says when a turn is running.
  //
  // Registration starts before the claim resolves, because there is no answer
  // yet and a session that IS ours must not be invisible for the round trip. A
  // refusal therefore has to un-register: left behind, a chat that never
  // started would report as a live session forever, adding a phantom blocker to
  // the revert guard and a phantom sibling to the multi-chat count.
  //
  // A chat opened only to read its transcript is the same phantom by another
  // route: it has a session id but no child, so it registers nothing until it
  // starts. Twelve of them must count as zero.
  const status = createMemo(() => chatStatus(raw()));
  const background = createMemo(() => outstandingBackground(raw()), {
    equals: (a, b) => a.agents === b.agents && a.tasks === b.tasks,
  });
  createEffect(
    () => {
      if (!props.started || refused()) return null;
      return {
        sessionId: props.sessionId,
        sessionName: props.title,
        agentId: props.agentId,
        folderPath: props.workspace,
        tabId: props.tabId,
        status: asksFor(props.sessionId).length ? ("waitingForAnswer" as const) : status(),
        background: background(),
        visible: props.active,
        spawner: props.spawner,
        doneAt: doneAt(),
        side: props.sideOf,
      };
    },
    (entry) => {
      untrack(() => {
        if (entry) setLiveChat(entry);
        else dropLiveChat(untrack(() => props.sessionId));
      });
    },
  );

  // Tell the host which tab is on screen, so a session behind this one has its
  // per-token deltas coalesced instead of paying to repaint a transcript nobody
  // can see. Deferred: the spawn above already carried the opening value, and
  // re-sending it would race the invoke that establishes the session.
  createEffect(
    () => props.active,
    (active) => {
      // Nothing to coalesce for a session with no child on the other end.
      if (!props.started) return;
      void invoke("chat_set_visible", { sessionId: props.sessionId, visible: active }).catch(() => {});
    },
    { defer: true },
  );

  const related = createRelatedSessions(
    () => props.sessionId,
    () => raw().items,
  );
  const mentionOffer = createMemo(() => linkOffer(props.sessionId, props.workspace));
  const issueLinkFor = (offer: NonNullable<ReturnType<typeof linkOffer>>) => ({
    label: offer.label,
    to: offer.to,
    onLink: () =>
      void offer
        .link()
        .catch((e) =>
          emitWith<ToastEvent>(TOAST, { message: `${offer.label} was not linked: ${errorText(e)}`, kind: "error" }),
        ),
    onDismiss: () => dismissMention(props.sessionId, offer.mention),
  });
  const issueLink = () => {
    const offer = mentionOffer();
    return offer ? issueLinkFor(offer) : null;
  };
  const firstPrompt = createDeferred<{ sender: string; text: string } | null | undefined>(
    (was) => {
      const session = props.sessionId;
      if (!session) return was;
      return invoke<{ sender: string; text: string } | null>("session_first_prompt", { session }).catch(() => null);
    },
    { loadingValue: undefined },
  );

  // The second chat on a worktree: say once, per worktree, that the two share
  // one working tree and that checkpoint attribution suffers for it. A chat
  // with no project shares no worktree with anyone.
  const multiChatNotice = () =>
    !isChatKey(props.workspace) && shouldNotice(chatsInFolder(props.workspace).length, props.workspace, noticed());

  // Too many at once, said in the chat that put the count past the line rather
  // than in all of them. Unlike the notice above this is not dismissible: the
  // cost is still being paid while the banner is up, and it goes away on its own
  // the moment a chat closes or the limit is raised.
  const overCap = () =>
    pastCap(
      props.sessionId,
      liveChats().map((c) => c.sessionId),
      settings.chatDefaults.maxConcurrentChats,
    );
  const capSaid = () => capNotice(liveChats().length, settings.chatDefaults.maxConcurrentChats);

  // What the agent behind this session actually supports, from the adapter's
  // declared transport. Every gate below asks this rather than asking whether
  // the code exists in this build: the code is here for every session, and a
  // second agent would otherwise inherit Claude's measurements by silence.
  const tier = () => chatTier(findAdapter(props.agentId).chat?.transport);

  // A held message is exempt from the autopilot's lock: it is the first prompt
  // this session was opened with, not someone typing into a running one.
  async function sendBlocks(blocks: ContentBlock[], command: "chat_send" | "chat_send_held" = "chat_send") {
    edit((s) => pushUserTurn(s, blocks));
    pinTranscript?.();
    try {
      await invoke(command, { sessionId: props.sessionId, blocks });
      return true;
    } catch (e) {
      edit((s) => {
        clearAwaitingTurn(s);
        applyEvent(s, {
          type: "sessionError",
          sessionId: untrack(() => props.sessionId),
          message: String(e),
          fatal: false,
        });
      });
      return false;
    }
  }

  // The ceiling is checked here because `sendBlocks` does not: `onSend` and
  // `pendingFlush` are where it lives, and this send goes through neither.
  onCleanup(
    registerResume(
      untrack(() => props.sessionId),
      (arm) =>
        untrack(async () => {
          settleLive();
          if (state.ended) return;
          if (running()) {
            edit((s) => pushNotice(s, RESUME_BUSY, "attention"));
            return;
          }
          if (stopped()) {
            edit((s) => pushNotice(s, RESUME_STOPPED, "error"));
            return;
          }
          edit((s) => {
            s.continuing = true;
          });
          const sent = await sendBlocks([{ type: "text", text: toriText("limit-reset", RESUME_TEXT) }]);
          if (sent) {
            void invoke("digest_limit_resumed", {
              sessionId: props.sessionId,
              folder: props.cwd,
              resetsAt: arm.resetsAt,
            }).catch(() => {});
          } else {
            edit((s) => {
              s.continuing = false;
            });
          }
        }),
    ),
  );
  createEffect(
    () => state.ended,
    (ended) => {
      if (ended) cancelResume(props.sessionId);
    },
  );

  // Until the saved queue is in, nothing is written back (the first write would
  // be an empty queue over the saved one) and nothing is sent, since a saved
  // entry's labels are not yet counted as spent.
  const [queueLoaded, setQueueLoaded] = createSignal(false);
  onSettled(() => {
    void loadQueue(props.sessionId).then((entries) => {
      edit((s) => restoreQueue(s, entries));
      raiseLabels(
        composerKey(),
        entries.flatMap((e) => labelsOf(e.blocks)),
      );
      setQueueLoaded(true);
    });
  });
  createEffect(
    () => (queueLoaded() ? { sessionId: props.sessionId, queue: deep(state.queue) } : null),
    (now) => {
      if (now) void saveQueue(now.sessionId, now.queue);
    },
  );
  const numberingSettled = () => labelsSeeded(composerKey()) && queueLoaded();

  // The flush driver. `takeForSend` is atomic precisely because this re-runs the
  // instant the state it reads changes: taking the message and marking the turn
  // in flight separately would let it observe the gap and flush the whole
  // backlog at once.
  const [queueEdit, setQueueEdit] = createSignal<{ id: string; stash: ComposerStash; original: string } | null>(null);
  // The entry open in the composer is not final yet, and the ones behind it
  // keep their order, so the whole queue waits for the edit to end.
  createEffect(
    () => {
      const next = pendingFlush(state);
      return next && next.id !== queueEdit()?.id ? next : null;
    },
    (next) => {
      if (!next) return;
      const taken: QueuedInput[] = [];
      edit((s) => {
        const t = takeForSend(s);
        if (t) taken.push(t);
      });
      if (taken.length) void untrack(() => sendBlocks(taken[0].blocks, taken[0].held ? "chat_send_held" : "chat_send"));
    },
  );

  /**
   * Deliver a message into the turn that is already running.
   *
   * Routed through [[concept_safe_send]]'s probe gate rather than straight at
   * `chat_send`, so a session blocked on a permission prompt is refused with
   * the same reason the PTY route gives instead of having a message written
   * past the question the user still has to answer.
   *
   * The transcript row and the composer's attachments are both taken inside
   * `write`, so a refusal leaves the chips where the user can still see them
   * and puts no phantom row in the transcript.
   *
   * A steer that did not land puts the typed text **back** in the composer, per
   * [[concept_safe_send]]'s own rule that a caller keeps the text on anything
   * but "sent". This path needs it where the queue never did: `Composer.submit`
   * clears the input the moment `onSend` returns, and a steer resolves long
   * after that, so without this a session blocked on a permission prompt would
   * refuse the message and eat it.
   */
  /**
   * Both halves of "this message can go into the running turn".
   *
   * `steerable` knows only that a turn is under way; it cannot know whether
   * *this* agent reads stdin mid-turn. A agent that buffers to turn end
   * would take the write and deliver it as the next turn, which the user could
   * not tell apart from a steer that landed, so the declared tier decides and
   * anything short of `consumed-before-next-tool` queues instead.
   */
  const canSteer = () => steerable(state) && tier().steer === "consumed-before-next-tool";

  async function steer(text: string) {
    // Before the gate, not inside `write`: bailing after the gate has committed
    // would report "sent" for a message that was never composed.
    if (!text && !pendingFor(composerKey()).length) return;
    if (await deliverSteer(text, () => draftBlocks(text))) return;
    restoreDraft(composerKey(), text);
  }

  async function steerQueued(id?: string) {
    const held = stopped();
    if (held) {
      sayHeld(held);
      return;
    }
    if (!canSteer()) return;
    const began: QueuedInput[] = [];
    edit((s) => {
      const target = id ?? oldestQueued(s)?.id;
      const entry = target ? beginSteer(s, target) : null;
      if (entry) began.push(entry);
    });
    const taken = began[0];
    if (!taken) return;
    const sent = await deliverSteer(
      queuedText(taken),
      () => taken.blocks,
      () => untrack(() => queueEdit()?.id === taken.id),
    );
    edit((s) => endSteer(s, taken.id, sent));
  }

  async function deliverSteer(
    text: string,
    compose: () => ContentBlock[],
    cancelled: () => boolean = () => false,
  ): Promise<boolean> {
    const result = await sendWithProbeGate(text, {
      cancelled,
      probe: async () => steerProbe(state),
      write: async () => {
        const blocks = compose();
        // `chat_steer`, not `chat_send`: the latter also flushes a queued mode
        // or model switch, and a steer must leave that for the turn it was
        // promised to rather than spending it on one already running.
        await invoke("chat_steer", { sessionId: props.sessionId, blocks });
        edit((s) => pushSteer(s, blocks));
        pinTranscript?.();
      },
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    }).catch((e): SendResult | null => {
      // Unlike a turn there is no `awaitingTurn` to roll back: the running turn
      // is unaffected by a steer that never left, so this only has to say so.
      // Null rather than a `SendResult`, because none of them is true here and
      // claiming "sent" would be a lie the next branch reads.
      edit((s) =>
        applyEvent(s, { type: "sessionError", sessionId: props.sessionId, message: String(e), fatal: false }),
      );
      return null;
    });
    if (result?.kind === "blocked") emitWith<ToastEvent>(TOAST, { message: BLOCKED_REASON, kind: "error" });
    return result?.kind === "sent";
  }

  // Attachments ride the message they were attached to, whether it opens a
  // turn, steers one or is queued. A queued entry takes its chips with it, so
  // two queued messages can never disagree about which one carries a file.
  // The autopilot drives this session: no composer, and its questions are the autopilot's to answer.
  const locked = () => isLocked(props.sessionId);
  const lockedItem = () =>
    autopilotItems().find((i) => i.session === props.sessionId && !["done", "failed"].includes(i.state));

  function onSend(text: string, command: "chat_send" | "chat_send_held" = "chat_send", queue = false) {
    settleLive();
    // A draft being edited in a scratch tab sends what the editor holds right
    // now, saved or not, and the tab and its file go with it.
    text = takeScratch(composerKey(), text);
    // Recorded on the way out whichever path it takes, since from the user's
    // side all three are "I sent that".
    pushHistory(composerKey(), text);
    // A chat that was opened to read has no child yet. The message is held the
    // way a draft's first send holds one and the tab is told to start, which
    // resumes **this** session id rather than minting a fresh one; the effect
    // above sends it as soon as the transport can take a turn.
    if (!props.started) {
      if (!text && !pendingFor(composerKey()).length) return;
      markAutoSend(composerKey(), text);
      props.onStart();
      return;
    }
    // The transcript is still being read, so an attachment numbered now may
    // yet be renamed. Held the same way, and sent by the same effect, once
    // the numbering is settled.
    if (!numberingSettled()) {
      if (!text && !pendingFor(composerKey()).length) return;
      markAutoSend(composerKey(), text);
      return;
    }
    // The ceiling, enforced where Tori actually decides: the turn boundary. The
    // message is queued rather than refused, so raising the limit sends what was
    // already typed instead of asking for it again - and it is *said*, because a
    // send that silently did nothing is the worst of the three outcomes.
    cancelResume(props.sessionId);
    const held = stopped();
    if (held) {
      enqueueDraft(text, command);
      sayHeld(held);
      return;
    }
    if (running()) {
      if (canSteer() && !queue) {
        void steer(text);
        return;
      }
      enqueueDraft(text, command);
      return;
    }
    const blocks = draftBlocks(text);
    if (!blocks.length) return;
    void sendBlocks(blocks, command);
  }

  const composerSnapshot = () =>
    JSON.stringify([draftFor(composerKey()), pendingFor(composerKey()).map((p) => p.block)]);

  function startQueueEdit(id: string) {
    if (linkedScratchFor(composerKey())) return;
    const entry = state.queue.find((q) => q.id === id);
    if (!entry || queueEdit()?.id === id) return;
    cancelQueueEdit();
    const stash = stashComposer(composerKey());
    setDraft(composerKey(), queuedText(entry));
    offerToComposer(
      composerKey(),
      entry.blocks.filter((b) => b.type !== "text"),
    );
    setQueueEdit({ id, stash, original: composerSnapshot() });
  }

  function cancelQueueEdit() {
    const current = queueEdit();
    if (!current) return;
    setQueueEdit(null);
    clearPending(composerKey());
    unstashComposer(composerKey(), current.stash);
  }

  function saveQueueEdit(text: string) {
    const current = queueEdit();
    if (!current) return;
    const blocks = draftBlocks(text);
    edit((s) => replaceQueued(s, current.id, blocks));
    setQueueEdit(null);
    unstashComposer(composerKey(), current.stash);
  }

  // Words typed into an edit are never thrown away just because the entry left.
  createEffect(
    () => {
      const current = queueEdit();
      if (!current || state.queue.some((q) => q.id === current.id)) return null;
      return current;
    },
    (current) => {
      if (!current) return;
      setQueueEdit(null);
      untrack(() => {
        const changed = composerSnapshot() !== current.original;
        if (changed && !current.stash.draft.trim() && !current.stash.chips.length) return;
        if (changed) pushHistory(composerKey(), draftFor(composerKey()));
        clearPending(composerKey());
        unstashComposer(composerKey(), current.stash);
      });
    },
  );

  function sayHeld(held: BudgetBreach) {
    if (heldSaid()) return;
    setHeldSaid(true);
    edit((s) => pushNotice(s, heldNotice(held), "error"));
  }

  function draftBlocks(text: string): ContentBlock[] {
    const attached = takePending(composerKey());
    return text ? [...attached, { type: "text", text }] : attached;
  }

  function enqueueDraft(text: string, command: "chat_send" | "chat_send_held") {
    const blocks = draftBlocks(text);
    if (blocks.length) edit((s) => enqueue(s, blocks, command === "chat_send_held"));
  }

  function onAnswer(card: ToolItem, answer: Answer) {
    const approval = card.approval;
    if (!approval) return;
    // Cleared locally first: the card must stop reading as blocked the moment
    // the user answers, and the tool's real outcome still comes from
    // `toolCallCompleted`.
    edit((s) => resolveApproval(s, card.toolUseId));
    // The scope travels with the answer and is recorded by the agent, in the
    // agent's own grammar. Tori keeps no rule store of its own to update.
    void invoke("chat_respond_permission", {
      sessionId: props.sessionId,
      requestId: approval.requestId,
      toolUseId: card.toolUseId,
      decision: answer.decision,
      scope: answer.scope,
      reason: answer.reason,
    }).catch((e) => emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" }));
  }

  /** Send a question's answers, and settle the card without waiting.
   *
   *  The local settle is the same move `onAnswer` makes above and for the same
   *  reason: the form must stop being answerable the moment Submit is pressed,
   *  since the request behind it can only take one answer. The agent's own
   *  record arrives separately as the tool result.
   *
   *  A `false` return means nothing was waiting on that id any more, which is
   *  the one case worth a toast: the answer the user just wrote went nowhere. */
  function onAnswerQuestion(item: QuestionItem, answers: QuestionAnswer[]) {
    if (!item.requestId) return;
    edit((s) => pushQuestionAnswers(s, item.toolUseId, answers));
    void invoke<boolean>("chat_answer_question", {
      sessionId: props.sessionId,
      requestId: item.requestId,
      toolUseId: item.toolUseId,
      answers,
    })
      .then((landed) => {
        if (!landed) {
          emitWith<ToastEvent>(TOAST, {
            message: "That question was already closed, so the answer was not sent.",
            kind: "error",
          });
        }
      })
      .catch((e) => emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" }));
  }

  /** What this chat has spent, in the three currencies a ceiling can name. */
  function spend(): Spend {
    const totals = spent();
    return {
      sessionUsd: totals?.session.costUsd ?? null,
      projectUsd: totals?.project.costUsd ?? null,
      // One resolver for both meters and for the ceiling, so a session cannot
      // be stopped against one denominator while the strip draws another.
      contextPercent: contextPercent(state.contextTokens, stripWindow()),
    };
  }

  // A ceiling edited mid-session takes effect at once rather than at the next
  // turn end. Tracked on the limits alone, so an unrelated settings change (a
  // font size) does not re-run the budget check.
  createEffect(
    () => [settings.budgets?.sessionUsd, settings.budgets?.projectUsd, settings.budgets?.contextPercent],
    () => void untrack(applyBudget),
    { defer: true },
  );

  /**
   * A clock the quota surfaces can depend on.
   *
   * `Date.now()` is not reactive, and a window expiring is the one transition
   * nothing sends an event for: a reached limit refuses turns, so no further
   * `rate_limit_event` arrives, and a banner recomputed only when a reading
   * lands would still say "reached" hours after the reset that cleared it. A
   * minute is finer than any of these windows needs.
   */
  const [clock, setClock] = createSignal(Date.now());
  onSettled(() => {
    const tick = setInterval(() => setClock(Date.now()), 60_000);
    return () => clearInterval(tick);
  });

  /** This tab's account, its windows, and what the two thresholds make of them.
   *  One accessor so the banner and the notice cannot disagree about `now`. */
  const quotaWindows = () => {
    const warnAt = usageWarnAt(props.agentId, resolvedProfile());
    const now = clock();
    return windowsFor(props.agentId, resolvedProfile()).map((r) => ({
      reading: r,
      state: quotaState(r, warnAt, now),
      sentence: () => windowSentence(r, warnAt, now),
    }));
  };

  /**
   * The one window of this tab's account whose limit is actually in force.
   *
   * Read from the account store rather than from this session's own last event,
   * which is what makes it right in a chat that has never run a turn: the quota
   * belongs to the login, so a sibling chat hitting the wall is news here too,
   * and a fresh tab on a blocked account must not look open for business.
   *
   * `reached` only. A level merely climbing is the strip's job and, past the
   * threshold, one notice; a banner for it would be permanently up on any busy
   * account, which is how a banner stops being read.
   */
  const quotaBanner = () =>
    quotaWindows()
      .find((w) => w.state === "reached")
      ?.sentence() ?? null;

  // Off this session's own stop, never the account's banner: a sibling chat on
  // the same login has nothing to continue.
  const canResume = () =>
    !!state.limitStop &&
    findAdapter(props.agentId).chat?.transport === "claude_stream_json" &&
    !props.cockpit &&
    !locked();
  const armResume = (byHand = false) => {
    const stop = state.limitStop;
    if (!stop || !canResume()) return;
    arm({ sessionId: props.sessionId, accountKey: accountKey(props.agentId, resolvedProfile()), ...stop, byHand });
  };
  createEffect(
    () => {
      if (!settings.chatDefaults.resumeAtReset) return null;
      const stop = state.limitStop;
      if (!stop || !canResume()) return null;
      return { sessionId: props.sessionId, accountKey: accountKey(props.agentId, resolvedProfile()), ...stop };
    },
    (a) => {
      if (a) arm({ ...a, byHand: false });
    },
  );
  createEffect(
    () => settings.chatDefaults.resumeAtReset,
    (enabled) => {
      untrack(() => {
        if (!enabled && armedFor(props.sessionId)?.byHand === false) cancelResume(props.sessionId);
      });
    },
    { defer: true },
  );

  /** The windows this chat has already spoken about, keyed the way the store
   *  keys a transition. Per chat rather than shared: the news belongs in every
   *  open chat of the account, and one shared flag would put it in whichever
   *  one happened to render first. */
  const said = new Set<string>();

  // One attention notice per window per reset, in this chat. `approaching` only:
  // `reached` has the banner, `expired` and `ok` have nothing to say.
  createEffect(
    () => {
      // A window kept off the strip is one the user said they do not want to hear
      // about, the same rule the OS notification follows.
      const shown = accountWindows(props.agentId, resolvedProfile());
      const due: { key: string; sentence: string }[] = [];
      for (const w of quotaWindows()) {
        if (w.state !== "approaching") continue;
        if (!shown.includes(chipFor(w.reading.kind))) continue;
        const key = transitionKey(props.agentId, resolvedProfile(), w.reading.kind, w.reading.resetsAt, "approaching");
        const sentence = w.sentence();
        if (!sentence) continue;
        due.push({ key, sentence });
      }
      return due;
    },
    (due) => {
      for (const { key, sentence } of due) {
        if (said.has(key)) continue;
        said.add(key);
        edit((s) => pushNotice(s, sentence, "attention"));
      }
    },
  );

  /** Arm or clear the stop, and warn once on the way up. */
  async function applyBudget() {
    // The tier still gates this, but on a different thing than it used to: not
    // "does this agent have a hook Tori can refuse a call from", which is no
    // longer how the ceiling works, but "are this chat's turns Tori's to open".
    // A PTY-only agent's are not. Reporting a ceiling as armed where it is not
    // is the one failure a spend ceiling must not have.
    if (!tier().spendCeilings) return;
    const budgets = settings.budgets;
    if (!budgets) return;
    const now = spend();

    const hit = breach(now, budgets);
    if (hit && !stopped()) {
      setStopped(hit);
      // Into the store as well as the signal: `chatStatus` reads the store, and
      // that is what puts this session on the sidebar's needs-you edge. It is
      // also what stops the flush driver, since `pendingFlush` reads it - see
      // there for why the ceiling is not expressed as a queue hold.
      edit((st) => {
        st.budgetStopped = true;
      });
      edit((s) => pushNotice(s, stopNotice(hit), "error"));
      return;
    }
    if (!hit && stopped()) {
      // The ceiling moved. Clearing the flag is all it takes: the flush driver
      // is watching `pendingFlush`, so whatever was typed while stopped goes out
      // on the next tick rather than needing to be sent again.
      setStopped(null);
      setHeldSaid(false);
      edit((st) => {
        st.budgetStopped = false;
      });
      return;
    }
    // Re-armed whenever the ceiling itself moves, keyed on the limit rather than
    // on a bare flag. Raising a limit after being warned about the old one would
    // otherwise mean never being warned about the new one - the warning would
    // fire once per session for the life of the tab and then go quiet for good.
    const ceiling = `${budgets.sessionUsd}/${budgets.projectUsd}/${budgets.contextPercent}`;
    if (warned() !== ceiling) setWarned(null);
    if (hit || warned() === ceiling) return;
    const near = approaching(now, budgets);
    if (!near) return;
    setWarned(ceiling);
    // The one that changes tier: a ceiling being approached is a heads-up, not
    // a failure, and it read as one for as long as it rode `sessionError`.
    edit((s) => pushNotice(s, warnNotice(near, budgets), "attention"));
  }

  // What an ACP session was asked to switch to and has not answered yet. Its
  // answer (`configOptions`) is the record's trigger: a pick it took is written
  // to the tab and the project, one it refused or answered otherwise is dropped.
  let askedMode: PermissionMode | null = null;
  let askedModel: { model: string; effort: string | null } | null = null;
  function recordConfirmed(options: readonly ChatConfigOption[]) {
    const mode = currentOf(options, "mode");
    if (askedMode !== null && mode === askedMode) {
      rememberChatPrefs(props.workspace, { mode });
      setDraftPick(props.tabId, { mode });
      askedMode = null;
    }
    const model = currentOf(options, "model");
    if (askedModel !== null && model !== null) {
      if (model === askedModel.model) {
        rememberChatPrefs(props.workspace, askedModel);
        setDraftPick(props.tabId, askedModel);
      }
      askedModel = null;
    }
  }

  // The route is asked for at the press rather than held: it names the
  // account's home, and an account renamed or re-homed since this chat opened
  // would otherwise sign the old one in.
  async function onSignIn() {
    const agent = findAdapter(props.agentId).label;
    const view = await invoke<AccountsView>("agent_accounts", { adapterId: props.agentId }).catch(() => null);
    const profile = view?.profiles.find((p) => p.id === asProfileId(resolvedProfile()));
    if (!profile) {
      emitWith<ToastEvent>(TOAST, { message: `Tori could not find this chat's ${agent} account.`, kind: "error" });
      return;
    }
    const job = loginJob(props.agentId, agent, profile.id, profile.label, profile.login, props.cwd);
    if (job) emitWith<OpenJob>(OPEN_JOB, job);
    else emitWith<ToastEvent>(TOAST, { message: loginNote(agent, profile.login) ?? "", kind: "info" });
  }

  function onSelectMode(mode: PermissionMode) {
    edit((s) => selectMode(s, mode));
    void invoke("chat_set_mode", { sessionId: props.sessionId, mode })
      .then(() => {
        // On ACP the invoke resolves on staging, so the record waits for the
        // agent's answer (`recordConfirmed`): written here, a refused mode
        // would reopen every later draft in this project on it.
        if (!pickRidesArgv(findAdapter(props.agentId).chat?.transport)) {
          askedMode = mode;
          return;
        }
        rememberChatPrefs(props.workspace, { mode });
        // And on the tab, which is what a restore reads: a resumed session
        // comes back on the CLI's default mode, so this is the only record of
        // the one it was in.
        setDraftPick(props.tabId, { mode });
      })
      .catch((e) => {
        // The request never left, so the control must stop promising a switch.
        // Left set, it would show a mode the session will never enter.
        edit((s) => {
          if (s.pendingMode === mode) s.pendingMode = null;
        });
        emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" });
      });
  }

  // What the picker may offer: the session's own catalogue when the handshake
  // gave us one, the probe cache when it did not, nothing when neither has an
  // answer. `pickableModels` owns that choice so the picker, the effort control
  // and the meter cannot each decide it differently.
  // One accessor for the adapter's chat table, so the mode fallback and the
  // capability resolver cannot each reach for it differently. It no longer
  // carries models at all; the agent names those.
  const chatConfig = () => findAdapter(props.agentId).chat ?? null;
  // The last answer this agent gave anyone, which is what a picker has before
  // a session exists. Live wins the moment the handshake lands, so this is the
  // pre-session list and not a merge; see `pickableModels`.
  const cached = (): CatalogModel[] => cachedModels(catalogFor(props.agentId, resolvedProfile()));
  const models = () => pickableModels(state.models, cached(), state.contextWindows);

  // Four sources, most-trusted first: a pick this tab sent, the id the child
  // reported, what this tab spawned the child with, the transcript's last turn.
  // A spawn re-declares the model the transcript predates, so 3 outranks 4.
  const shownModel = () =>
    selectedModel(models(), shownModelValue(state), state.model ?? null) ??
    selectedModel(models(), state.openingModel, null) ??
    selectedModel(models(), null, detail()?.model ?? null) ??
    models().find((m) => m.value === "default") ??
    null;

  /**
   * The session's figures with the live ones overlaid on the scanned ones.
   *
   * `chat_session_detail` re-reads the transcript **file**, and it is triggered
   * by the same `turnCompleted` that the store folds in memory - but the CLI
   * has not necessarily flushed that turn to disk yet, so the scan comes back
   * describing the turn *before* the one that just landed. The store has no such
   * lag: `contextTokens` is the newest response's own figure.
   *
   * So the scan stays the baseline (it is the only thing that knows a resumed
   * session's earlier turns) and the store overrides it wherever the store is
   * both live and complete:
   *
   *   - **context** is the latest turn's input, not a total, so the newest
   *     reading is the whole answer rather than a delta to add to the file's.
   *   - **prompts and tool calls** are counted off `items`, which replay seeds
   *     with the session's earlier turns, so the count is complete.
   *   - **compactions** are counted as their events arrive, and replay emits
   *     `compacted` for a resumed session's earlier ones too, so that count is
   *     complete for the same reason.
   *
   * **Turns deliberately stays scanned.** `turnsCompleted` counts this run
   * only: replayed history carries no turn frames, so overriding with it would
   * make a resumed session's turn count collapse to however many turns this
   * window has watched, which is worse than a turn stale.
   */
  const liveDetail = () => {
    const scanned = detail();
    if (!scanned) return null;
    const live = state.contextTokens;
    return {
      ...scanned,
      context_tokens: live ?? scanned.context_tokens,
      prompt_count: promptsSent(state),
      tool_count: toolCallsSeen(state),
      compaction_count: state.compactions,
      compaction_reclaimed: state.compactionReclaimed,
    };
  };

  // The window for the model the **stats row is describing**, which is the one
  // the transcript says ran - not `shownModel()`, the one currently selected in
  // the picker. The two differ after a mid-session switch, where dividing the
  // historical figures by the new model's window would be simply wrong.
  //
  // The budget ceiling reads this too. It used to divide by
  // `shownModel()?.contextWindow` while the strip divided by the resolver,
  // which is two denominators for one ratio: a session could be stopped at a
  // percentage the strip was not showing.
  const stripWindow = () => {
    const ran = detail()?.model;
    if (ran) return contextWindowFor(ran, state.contextWindows, state.contextWindow);
    return shownModel()?.contextWindow ?? state.contextWindow ?? null;
  };

  // What a completed turn measured, kept for the next session on this model so
  // it can open at 0/1M rather than at nothing. Only ever the agent's own
  // figure; see utils/contextWindowMemory.
  // Spread rather than passed by reference: a store proxy read as one object
  // subscribes to the reference, and the reducer merges into it in place, so
  // the effect would never see the model that arrived.
  createEffect(
    () => ({ ...state.contextWindows }),
    (windows) => rememberWindows(windows),
  );

  // The mode the pill shows: the session's own, else the mode the *adapter*
  // nominates. Never the literal "default", which is Claude's spelling and
  // names nothing on a agent whose modes are `auto_edit|yolo`.
  const shownModeValue = () => shownMode(state, defaultMode(chatConfig())?.id ?? null);

  // What this model, on this agent, can actually be asked for. One resolver
  // feeds all three pills, so they cannot disagree about what is on offer.
  // One accessor for the modes on offer, beside `chatConfig` and for the same
  // reason: the selector and the model-switch guard must not each decide
  // separately whether the agent's list or the adapter's table is in charge.
  const liveModes = () => pickableModes(state.modes, chatConfig());
  const offered = () => capabilitiesFor(shownModel(), chatConfig(), liveModes());

  const [statusRequest, setStatusRequest] = createSignal(0);
  const currentModel = () => {
    const value = shownModel()?.value ?? null;
    return value === "default" ? null : value;
  };
  // A turnless child writes no transcript, so a chat with no turns restarts
  // fresh on the same id rather than resuming nothing.
  const resumeFor = (how: Launch) =>
    how === "start" ? props.resume : how === "reconnect" || props.resume || state.items.length > 0;
  const launchPick = (how: Launch) =>
    how === "restart"
      ? { model: currentModel(), mode: shownModeValue(), effort: shownEffort(state) }
      : how === "reconnect"
        ? { model: null, mode: null, effort: null }
        : { model: opening.model, mode: opening.mode, effort: opening.effort };
  // Held until the turn ends: killing the child mid-turn would cut the reply off.
  const [restartHeld, setRestartHeld] = createSignal(false);
  const restart = () => {
    if (running()) {
      setRestartHeld(true);
      toast("This chat restarts when the current turn ends.");
    } else restartChild?.();
  };
  createEffect(
    () => restartHeld() && !running(),
    (due) => {
      if (!due) return;
      setRestartHeld(false);
      restartChild?.();
    },
  );
  const toast = (message: string, kind: ToastEvent["kind"] = "info") => emitWith<ToastEvent>(TOAST, { message, kind });
  const hasTurns = () => state.started && state.items.length > 0;
  const live = () => !refused() && !state.ended;
  // A claude.ai plan is what the CLI's own `/chrome` requires; the org policy it
  // also checks is not readable from here, so a refusal shows as no server.
  const chromeOffered = () =>
    !props.sideOf &&
    live() &&
    pickRidesArgv(chatConfig()?.transport) &&
    (chatConfig()?.chrome_args?.length ?? 0) > 0 &&
    !!state.account?.subscriptionType;
  const mcpLive = () => live() && state.ready && chatConfig()?.transport === "claude_stream_json";
  const [detailsAsked, setDetailsAsked] = createSignal(false);
  const chromeServer = () => state.mcpServers.find((s) => s.name === CHROME_SERVER);
  const setChrome = (on: boolean) =>
    saveSettings({ ...settings, chatDefaults: { ...settings.chatDefaults, chrome: on } }).then(restart, (e) =>
      toast(String(e), "error"),
    );
  const toriActions = (): ToriAction[] => {
    const out: ToriAction[] = [];
    const offerTori = (name: string, run: (args: string) => void) => out.push({ name, run });
    if (props.onSideChat && hasTurns()) {
      offerTori("btw", (question) => {
        const side = props.onSideChat!();
        if (question) {
          setDraft(side.tabId, question);
          markAutoSend(side.tabId, question);
        }
      });
    }
    if (props.onForkFrom && hasTurns()) offerTori("fork", () => props.onForkFrom!());
    if (!props.sideOf && !props.cockpit) offerTori("resume", () => emit(SESSION_HISTORY));
    if (live() && state.started && pickRidesArgv(chatConfig()?.transport)) offerTori("restart", restart);
    if (chromeOffered()) offerTori("chrome", () => setStatusRequest((n) => n + 1));
    if (chatConfig()?.transport === "claude_stream_json") {
      offerTori("permissions", openPermissions);
      offerTori("plugin", openPlugins);
      offerTori("hooks", openHooks);
      if (!props.cockpit)
        offerTori("memory", () => {
          setStatusRequest((n) => n + 1);
          setDetailsAsked(true);
        });
    }
    if (mcpLive() && !props.cockpit)
      offerTori("mcp", () => {
        setStatusRequest((n) => n + 1);
        setDetailsAsked(true);
      });
    if (props.started && !props.cockpit) {
      offerTori("diff", () => setShowDiff(true));
      offerTori("status", () => setStatusRequest((n) => n + 1));
    }
    if (!props.sideOf && live() && offered().modes.some((m) => m.id === "plan"))
      offerTori("plan", () => onSelectMode("plan"));
    if (!props.sideOf && live() && state.started && (chatConfig()?.add_dir_args?.length ?? 0) > 0) {
      offerTori("add-dir", (path) => {
        invoke<string | null>("chat_grant_dir", { sessionId: props.sessionId, cwd: props.cwd, path: path || null })
          .then((dir) => dir && toast(`This chat can now use ${dir}.`))
          .catch((e) => toast(String(e), "error"));
      });
    }
    offerTori("copy", (arg) => {
      const n = arg ? Number(arg) : 1;
      if (!Number.isInteger(n) || n < 1) return toast(`/copy takes a positive number, not "${arg}".`, "error");
      const reply = nthReply(state.items, n);
      if (reply === null) return toast(n === 1 ? "There is no reply to copy yet." : `There is no reply ${n} back.`);
      void copyText(reply).then((ok) =>
        toast(ok ? "Copied." : "Could not reach the clipboard.", ok ? "info" : "error"),
      );
    });
    if (hasTurns()) {
      offerTori("export", () => {
        const name = `${props.title.replace(/[^\w .-]+/g, "").trim() || "chat"}.md`;
        invoke<string | null>("chat_export_markdown", {
          markdown: transcriptMarkdown(state.items, props.title),
          suggestedName: name,
        })
          .then((path) => path && toast(`Saved to ${path}.`))
          .catch((e) => toast(String(e), "error"));
      });
    }
    return out;
  };
  const toriCommands = createMemo(() => toriSlashMenu(toriActions()));
  const runTori = (name: string, args: string) =>
    toriActions()
      .find((a) => a.name === name)
      ?.run(args);

  // The agent and the account are ignored on purpose: a locked session is
  // handed one provider, so the only pair the palette can name is this one.
  function onSelectModel(_agentId: string, _profile: string | null, model: PickableModel) {
    edit((s) => selectModel(s, model));
    // The effort and mode checks below read what the pick just changed.
    flush();
    // Effort is sent with the model because that is how the command carries it:
    // a level the new model does not offer would be rejected, so it is dropped
    // rather than sent and blamed on the model switch.
    const carried = shownEffort(state) ?? "";
    const takeable = model.effortLevels.some((l) => l.level === carried && !l.disabled);
    const effort = takeable ? shownEffort(state) : null;
    applyModelChange(model.value, effort, () => edit((s) => revertModelPick(s, model.value)));

    // A mode the new model does not offer is dropped on the same rule, but it
    // needs a request of its own: mode does not ride the model command.
    //
    // Without this the gate is walkable from one control away. Picking `auto`
    // on Sonnet and then switching to Haiku removes the row from the menu but
    // leaves the session still asking for `auto`, which the CLI accepts, exits
    // 0 on, and silently runs as `default` - the pill promising a mode the
    // session is not in, which is the failure this phase exists to remove.
    const next = modeAfterModelSwitch(model, chatConfig(), shownModeValue(), liveModes());
    if (next !== null) onSelectMode(next);
  }

  function onSelectEffort(effort: string | null) {
    // A model value is required by the command, so an effort-only change re-sends
    // the model the picker is already showing. Without one there is nothing to
    // attach the level to, and the CLI has no effort-only control.
    //
    // Checked *before* the pick is staged: staging first would leave the control
    // promising a level at the next turn that no request ever carried.
    const value = shownModel()?.value;
    if (value === undefined) return;
    edit((s) => selectEffort(s, effort));
    applyModelChange(value, effort, () => edit((s) => revertEffortPick(s, effort)));
  }

  // No pick is replayed at spawn on purpose: a new chat opens on whatever the
  // CLI itself would choose, so the session's defaults are Claude's defaults.
  // The pickers exist for changing course mid-conversation, not for staging a
  // configuration before one.

  /** The one path to `chat_set_model`. A request that never left must not leave
   *  a control promising a switch: the CLI's own error is what the user sees,
   *  rather than a picker that silently shows a model the session never
   *  entered. */
  function applyModelChange(model: string, effort: string | null, revert: () => void) {
    void invoke("chat_set_model", { sessionId: props.sessionId, model, effort })
      // A pick that lands is also the way out of a refused opening pick: the
      // first message is still held, and this is the session finally being on a
      // model it agreed to.
      .then(() => {
        setPickApplied(true);
        // Same split as the mode: an ACP answer is the acceptance, the argv
        // transport's resolved invoke is.
        if (!pickRidesArgv(findAdapter(props.agentId).chat?.transport)) {
          askedModel = { model, effort };
          return;
        }
        // Recorded only once the agent has taken it, so the next draft here
        // opens on a model that was accepted rather than one that was refused.
        rememberChatPrefs(props.workspace, { model, effort });
        // The tab's own record, for the restore. Effort especially: nothing on
        // the wire reports it back and a resume does not carry it, so this is
        // the only place a reload can learn the level from.
        setDraftPick(props.tabId, { model, effort });
      })
      .catch((e) => {
        revert();
        emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" });
      });
  }

  /** The one path to `chat_set_config_option`, for the mirrored controls.
   *
   *  Nothing is reverted on failure because nothing moved optimistically: the
   *  control renders the option set the agent last published, and the agent
   *  answers every switch with a fresh one. So a refused switch leaves the
   *  control showing what is actually in force, and the error says why. */
  function applyConfigOption(configId: string, value: ChatConfigValue) {
    void invoke("chat_set_config_option", { sessionId: props.sessionId, configId, value }).catch((e) =>
      emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" }),
    );
  }

  // Shared with the draft surface, so what an `@` mention resolves to cannot
  // differ between a chat and the draft it grew out of.
  const attachments = composerAttachmentsOf({
    key: composerKey,
    cwd: () => props.cwd,
    tier,
    capabilities: () => state.capabilities,
    onRejected: (reason) => emitWith<ToastEvent>(TOAST, { message: reason, kind: "error" }),
    toriMcp: () => !!findAdapter(props.agentId).chat?.tori_mcp,
    self: () => props.sessionId,
  });

  // Move what is in the composer to a brand-new chat and let it open with that
  // turn. A send the user asked for, at a session that does not exist yet.
  function onSendToNewSession() {
    settleLive();
    // Asked before the fork, not after: opening the tab first would leave an
    // empty chat behind (and a spawned child, and a claimed session id) on a
    // click that turns out to have nothing to send.
    if (!hasSomethingToSend(composerKey())) {
      emitWith<ToastEvent>(TOAST, { message: "Type something first, or attach a file.", kind: "info" });
      return;
    }
    if (props.onForkSession) seedForSend(composerKey(), props.onForkSession());
  }

  /**
   * Go back to how things were before a turn.
   *
   * Three things at once, and only two of them are clean. The tree goes back to
   * that turn's checkpoint, scoped to what this session recorded writing, so a
   * concurrent chat's work is left alone. The replay is cut at the same
   * checkpoint, so the conversation on screen matches the files. But the
   * conversation is carried on by a **fork**, spawned `--resume <old>
   * --fork-session`, whose context is the whole original including the turns
   * being undone - so the agent remembers writing files that are no longer
   * there. That is stated in the confirm, again in the banner, and again in the
   * message the new chat opens with; see `rewind.ts`.
   *
   * Refused mid-turn rather than queued. A revert lands as a write to the
   * worktree, and the turn still running is the other writer.
   */
  async function onRewind(promptTs: number) {
    if (running()) {
      emitWith<ToastEvent>(TOAST, {
        message: "This chat is mid-turn. Let it finish or interrupt it, then rewind.",
        kind: "error",
      });
      return;
    }
    // Cumulative, because rewinding *to* a boundary undoes every turn since,
    // not just the one whose header was clicked.
    //
    // Fails closed. An empty list here is indistinguishable from "nothing to
    // warn about", so swallowing the error would run the rewind with the
    // "another chat wrote this too" prompt silently skipped - the revert itself
    // would still be scoped correctly by the backend, but the user would have
    // been denied the decision this call exists to offer them.
    let files: CheckpointFile[];
    try {
      files = await invoke<CheckpointFile[]>("checkpoint_turn_files", {
        repoPath: props.workspace,
        sessionId: props.sessionId,
        promptTs,
        cumulative: true,
        others: chatsInFolder(props.workspace)
          .map((c) => c.sessionId)
          .filter((id) => id !== props.sessionId),
      });
    } catch (e) {
      emitWith<ToastEvent>(TOAST, {
        message: `Could not work out which files that turn touched, so nothing was rewound: ${String(e)}`,
        kind: "error",
      });
      return;
    }

    // Files the tree says changed that no session claims. The revert is scoped
    // to what this one recorded, so these stay put - said before the fact,
    // because "go back to here" reads as a promise that everything went back.
    const orphans = files.filter((f) => f.unattributed).map((f) => f.path);
    if (orphans.length) {
      const go = await askConfirm({
        title: `${orphans.length} file${orphans.length === 1 ? "" : "s"} will be left alone`,
        message: `${orphans.join(", ")}\n\n${UNATTRIBUTED_NOTICE}\n\nThe rewind leaves these exactly as they are.`,
        confirmLabel: "Rewind the rest",
      });
      if (!go) return;
    }

    const shared = files.filter((f) => f.shared_with?.length).map((f) => f.path);
    let confirmedShared: string[] = [];
    if (shared.length) {
      const who = [...new Set(files.flatMap((f) => f.shared_with ?? []))];
      const alsoRevert = await askConfirm({
        title: `${shared.length} file${shared.length === 1 ? "" : "s"} also written by another chat`,
        message: `${shared.join(", ")} ${shared.length === 1 ? "was" : "were"} also written by ${who.join(", ")}. Rewinding ${shared.length === 1 ? "it" : "them"} undoes that session's work too.`,
        confirmLabel: "Rewind these too",
        danger: true,
      });
      if (alsoRevert) confirmedShared = shared;
    }

    const ok = await askConfirm({
      title: "Rewind to before this turn?",
      message: `Every file this chat wrote from that turn on goes back to how it was. The current state is saved as a checkpoint first, so this is reversible.\n\n${REWIND_CAVEAT}`,
      confirmLabel: "Rewind",
      danger: true,
    });
    if (!ok) return;

    try {
      const outcome = await invoke<RevertOutcome>("checkpoint_revert_tree", {
        repoPath: props.workspace,
        sessionId: props.sessionId,
        promptTs,
        shared: confirmedShared,
      });
      const note = skippedNote(outcome.skipped).trim();
      if (note) emitWith<ToastEvent>(TOAST, { message: note, kind: "info" });
    } catch (e) {
      emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" });
      return;
    }
    // This session is being superseded, so anything it left claiming a turn is
    // in flight has to go with it: a mark left behind would greet whoever
    // reopens the old id with an interruption notice for a turn that was
    // deliberately undone, long after the fact.
    await invoke("chat_mark_turn", { sessionId: props.sessionId, turnId: null }).catch(() => {});
    props.onRewindFrom(promptTs);
  }

  // The Changes panel asking for the same rewind a turn header offers. It names
  // a checkpoint ref it listed, so a turn this tab only replayed is rewindable
  // from there even though its header has no stamp to offer it with.
  onCleanup(
    onWith<RewindChat>(REWIND_CHAT, (ev) => {
      if (ev.sessionId !== props.sessionId) return;
      if (tier().rewind !== "fork" || locked()) {
        emitWith<ToastEvent>(TOAST, { message: "This chat can't be rewound.", kind: "error" });
        return;
      }
      emitWith<FocusSessionTab>(FOCUS_SESSION_TAB, { tabId: props.tabId });
      void onRewind(ev.promptTs);
    }),
  );

  // Undo one hunk of an edit this session made.
  //
  // Gated by the same guard a whole-tree revert takes, because the hazard is the
  // same and smaller only in size: an agent mid-turn in this folder may be
  // writing the very file we are about to rewrite, and whichever write lands
  // second wins silently. The actors are gathered at click time, which is what
  // `folderActors` is built for - the detached tier costs a probe per off-tab
  // session, so it must not run per event.
  //
  // The buffer refresh is not wired here on purpose: the revert writes the file
  // on disk, and the editor reloads it through [[concept_fs_change_pipeline]]'s
  // watcher, the same path a checkpoint revert takes.
  async function onRevertHunk(ref: HunkRef): Promise<boolean> {
    const permission = hunkRevertPermission(await folderActors(props.workspace), props.workspace);
    if (permission.kind === "refuse") {
      emitWith<ToastEvent>(TOAST, { message: permission.reason, kind: "error" });
      return false;
    }
    const name = ref.path.split("/").pop() ?? ref.path;
    const ok = await askConfirm({
      title: `Revert this hunk of ${name}?`,
      message:
        permission.kind === "confirm"
          ? `${permission.reason} Reverting this hunk writes to the file anyway.`
          : "This rewrites that region of the file on disk, back to what the tool call found.",
      confirmLabel: "Revert",
      danger: true,
    });
    if (!ok) return false;
    try {
      const outcome = await invoke<string>("chat_revert_tool_hunk", {
        sessionId: props.sessionId,
        toolUseId: ref.toolUseId,
        cwd: props.cwd,
        path: ref.path,
        hunkIndex: ref.hunkIndex,
        fingerprint: ref.fingerprint,
      });
      // Undoing a creation removes the file, and the card's diff then reads as
      // "unchanged" - true of the bytes, misleading about what happened. Saying
      // which of the two it was is the difference between the two readings.
      emitWith<ToastEvent>(TOAST, {
        message: outcome === "deleted" ? `Removed ${name}, which this call created.` : `Reverted that hunk of ${name}.`,
        kind: "success",
      });
      return true;
    } catch (e) {
      emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" });
      return false;
    }
  }

  function onInterrupt() {
    void invoke("chat_interrupt", { sessionId: props.sessionId }).catch(() => {});
  }

  function endOrphan(childPid: number) {
    void invoke("chat_terminate_orphan", {
      sessionId: props.sessionId,
      childPid,
      agentId: props.agentId,
    })
      .then(() =>
        emitWith<ToastEvent>(TOAST, { message: "Ended the leftover session. Reopen it to continue.", kind: "success" }),
      )
      .catch((e) => emitWith<ToastEvent>(TOAST, { message: String(e), kind: "error" }));
  }

  return (
    <div class={[styles.chat, { [styles.active]: props.active }]} data-cockpit={props.cockpit ? "true" : undefined}>
      <Show when={overCap()}>
        <div class={styles.banner}>
          <span class={styles.bannerText}>{capSaid()}</span>
        </div>
      </Show>

      <Show when={multiChatNotice()}>
        <div class={styles.banner}>
          <span class={styles.bannerText}>{MULTI_CHAT_NOTICE}</span>
          <Button size="sm" onClick={() => markNoticed(props.workspace)}>
            Got it
          </Button>
        </div>
      </Show>

      {/* The one part of a rewind that could not be undone: the fork carries the
          original's whole context, so the agent remembers the turns that are no
          longer above it. Persistent rather than dismissable - the gap lasts as
          long as the session does. */}
      <Show when={props.rewindTo}>
        <div class={styles.banner}>
          <span class={styles.bannerText}>{REWIND_BANNER}</span>
        </div>
      </Show>

      {/* This account's quota, not this session's last frame: a sibling chat on
          the same login hitting the wall is news here too, and a chat that has
          never run a turn must not look open for business. */}
      <Show when={quotaBanner()}>
        {(message) => (
          <div class={`${styles.banner} ${styles.bannerReached}`}>
            <span class={styles.bannerText}>
              {message()}
              <Show when={canResume() && armedFor(props.sessionId)}> {RESUME_ARMED}</Show>
            </span>
            <Show when={canResume()}>
              <Show
                when={armedFor(props.sessionId)}
                fallback={
                  <Button size="sm" onClick={() => armResume(true)}>
                    Resume at reset
                  </Button>
                }
              >
                <Button size="sm" onClick={() => cancelResume(props.sessionId)}>
                  Cancel
                </Button>
              </Show>
            </Show>
          </div>
        )}
      </Show>

      {/* An ownership refusal is an offer, not an error string: go to what
          holds the session, or start a fresh one beside it. */}
      <Show when={heldElsewhere()}>
        {(held) => (
          <div class={styles.refusal}>
            <span class={styles.bannerText}>{refusalMessage(held())}</span>
            <Button
              size="sm"
              variant="primary"
              onClick={() => emitWith<FocusSessionTab>(FOCUS_SESSION_TAB, { tabId: held().tabId })}
            >
              Go to it
            </Button>
            <Show when={props.onForkSession}>
              {(start) => (
                <Button size="sm" onClick={() => start()()}>
                  Start a new chat
                </Button>
              )}
            </Show>
          </div>
        )}
      </Show>

      <Show when={orphaned()}>
        {(orphan) => (
          <div class={styles.refusal}>
            <span class={styles.bannerText}>{refusalMessage(orphan())}</span>
            <Button size="sm" variant="primary" onClick={() => endOrphan(orphan().childPid)}>
              End it
            </Button>
            <Show when={props.onForkSession}>
              {(start) => (
                <Button size="sm" onClick={() => start()()}>
                  Start a new chat
                </Button>
              )}
            </Show>
          </div>
        )}
      </Show>

      {/* Not for a refused claim. No child was ever started there, so the
          health would sit on "connecting" forever - a claim about a process
          that is never coming - and a Reconnect button would offer to take a
          session another tab holds. The refusal banner above already says
          what happened and offers the two real ways out.

          Nor for a chat that has not been started: there is no connection to
          report the health of, and Reconnect would spawn the very child the tab
          is deliberately doing without. */}
      <Show when={props.started && !refused() && !props.cockpit}>
        <StatusStrip
          health={connectionHealth(state)}
          running={running()}
          background={background()}
          compacting={state.compactingItemId !== null}
          awaitingApproval={approvals().length > 0}
          files={touchedFiles()}
          detail={liveDetail()}
          contextWindow={stripWindow()}
          agentId={props.agentId}
          onReconnect={() => reconnect?.()}
          menuRequest={statusRequest()}
          menu={
            <SessionMenu
              showDiff={showDiff()}
              onToggleDiff={() => setShowDiff(!showDiff())}
              collapseWork={settings.chatDefaults.collapseWork}
              onToggleCollapse={() =>
                void saveSettings({
                  ...settings,
                  chatDefaults: { ...settings.chatDefaults, collapseWork: !settings.chatDefaults.collapseWork },
                })
              }
              onSendToNew={props.onForkSession ? onSendToNewSession : undefined}
              // Only once there is something to branch from. A fork of a session
              // with no turns is just a new chat, and offering it as a fork would
              // promise history that does not exist.
              onFork={props.onForkFrom && state.started && state.items.length > 0 ? props.onForkFrom : undefined}
              sides={
                props.onSideChat
                  ? {
                      parentTab: props.tabId,
                      canOpen: state.started && state.items.length > 0,
                      onNew: props.onSideChat,
                    }
                  : undefined
              }
              footer={
                <>
                  <Show when={chromeOffered()}>
                    <ChromeSwitch
                      server={chromeServer()}
                      serversReported={state.started}
                      asked={chromeAsked()}
                      restarting={restartHeld() || connectionHealth(state) === "connecting"}
                      onChange={setChrome}
                    />
                  </Show>
                  <UsageReadout summary={usageSummary({ ...state, promptsInTranscript: promptCount() })} />
                  <SessionInfo
                    mcpServers={state.mcpServers}
                    skills={state.skills}
                    agents={state.agents}
                    plugins={state.plugins}
                    account={state.account}
                    capabilities={publishedCapabilities(tier(), state.capabilities)}
                    cwd={props.cwd}
                    agentId={props.agentId}
                    profile={resolvedProfile()}
                    profileLabel={profileLabel(props.agentId, resolvedProfile())}
                    liveSessionId={mcpLive() ? props.sessionId : undefined}
                    autoMemory={chatConfig()?.transport === "claude_stream_json" ? state.autoMemory : undefined}
                    openNow={detailsAsked()}
                    onOpenedNow={() => setDetailsAsked(false)}
                  />
                </>
              }
            />
          }
        />
      </Show>

      <Show
        when={!showDiff()}
        fallback={
          <SessionDiffView
            sessionId={props.sessionId}
            cwd={props.cwd}
            // Every lane's rows, not the selected one's: this answers "what
            // did this session do to my files", and a subagent's edit going
            // missing would break the one view trusted to be complete.
            items={state.items}
            live={state.started}
            sinceTs={firstTurnTs()}
          />
        }
      >
        <MessageList
          ref={(el) => (transcriptEl = el)}
          pinner={(pin) => (pinTranscript = pin)}
          items={shownItems()}
          onFetchEarlier={earlier() ? fetchEarlier : undefined}
          streaming={running()}
          active={props.active}
          sessionId={props.sessionId}
          cwd={props.cwd}
          skills={state.skills}
          anchorTurnId={anchorTurn()}
          onAnchor={setAnchorTurn}
          // The catalogue's display name when the resolved id matches one, the
          // raw id when it does not: an old id from a resumed transcript is
          // still better named than hidden.
          modelLabelFor={(turnId) => {
            const resolved = turnModel(state, turnId);
            if (!resolved) return null;
            return models().find((m) => m.resolvedModel === resolved)?.label ?? resolved;
          }}
          onAnswer={locked() ? undefined : onAnswer}
          onAnswerQuestion={locked() ? undefined : onAnswerQuestion}
          onSetMode={onSelectMode}
          onSignIn={() => void onSignIn()}
          onRevertHunk={onRevertHunk}
          // Gated on the declaration, not on the checkpoint alone: a agent that
          // cannot fork has no way to carry the conversation across, and offering
          // "rewind to here" there would promise the tree *and* the conversation
          // and deliver only the tree.
          rewindTsFor={(turnId) =>
            tier().rewind === "fork" && !locked() && !props.sideOf ? (turnStamps()[turnId] ?? null) : null
          }
          agentTurn={(turnId) => state.turns[turnId]?.agentInitiated === true}
          laneOpenedBy={(toolUseId) => laneOpenedBy(toolUseId)}
          blockedIn={blockedIn}
          onOpenLane={(agentId) => edit((s) => selectLane(s, agentId))}
          onOpenSession={(session) => emitWith<NavTarget>(NAVIGATE, { session })}
          firstPrompt={firstPrompt()}
          onOpenWorktree={(folder, session) => emitWith<NavTarget>(NAVIGATE, { folder, session: session ?? undefined })}
          onRewind={onRewind}
          onRead={
            LOCAL_SPEECH && settings.chatDefaults.showReadAloud
              ? (body, itemId) => void read(speakableChunks(body), `${props.sessionId}:${itemId}`)
              : undefined
          }
          reading={readingIn(props.sessionId)}
          replyMark={props.cockpit ? ReplyMark : undefined}
          replyAction={props.sideOf ? sendableReply : undefined}
          collapseWork={settings.chatDefaults.collapseWork}
          timestamps={settings.chatDefaults.timestamps}
          showSecrets={settings.secretWatch?.enabled !== false}
          showBlindEdits={settings.blindEdits?.enabled !== false}
          verifications={state.verifications}
          submodules={state.submodules}
          showVerification={settings.verification?.enabled !== false}
        />
      </Show>
      {/* Scoped to this transcript's root, since every attached tab stays
          mounted. */}
      <SelectionToolbar
        root={() => transcriptEl}
        actions={[
          quoteAction((text) => composer?.insertBlock(quoteBlock(text))),
          ...(LOCAL_SPEECH ? [readAction((text) => void readSelection(text))] : []),
        ]}
      />

      <Show when={props.cockpit && asksFor(props.sessionId).length}>
        {(count) => (
          <div class={styles.cockpitCall}>
            <CaptainsCall count={count()} />
          </div>
        )}
      </Show>
      <For each={asksFor(props.sessionId)}>{(ask) => <AskCard ask={ask} here={props.sessionId} />}</For>
      <PendingRequests sessionId={props.sessionId} />

      <LaneStrip
        lanes={laneStrip(state)}
        tasks={backgroundTasks(state)}
        blocked={blockedLanes(raw())}
        selected={state.selectedLane}
        busy={running()}
        mark={providerMarkKey(state.model, props.agentId)}
        onSelect={(agentId) => edit((s) => selectLane(s, agentId))}
        active={props.active}
        sessions={related()}
        issueLink={issueLink()}
        onOpenSession={(session) => emitWith<NavTarget>(NAVIGATE, { session })}
        onUnlink={(other) =>
          void invoke("session_unlink", { a: props.sessionId, b: other }).catch((e) =>
            emitWith<ToastEvent>(TOAST, { message: `The chats were not unlinked: ${String(e)}`, kind: "error" }),
          )
        }
      />

      {/* Last in the stack, on the input's own edge: the plan is the turn's
          running progress, folded to a count by default and opened on demand,
          and what waits on the user (asks, lanes) stays above it. */}
      <Show when={settings.chatDefaults.showPlan}>
        <PlanCard items={state.plan} stale={planStale(state)} />
      </Show>

      <Show
        when={!locked()}
        fallback={
          <LockedBar
            now={lockedItem()?.note ?? "working"}
            progress={0}
            waiting={lockedItem()?.state === "waiting_on_you"}
            onBackToAutopilot={() => setView("autopilot")}
            onStop={() => void stopAutopilot()}
          />
        }
      >
        <Composer
          watching={watchedLane()}
          running={running()}
          steering={canSteer()}
          steerCost={steerCostLabel(tier())}
          queue={state.queue}
          attachments={pendingFor(composerKey())}
          draft={draftFor(composerKey())}
          onDraftChange={(t) => setDraft(composerKey(), t)}
          history={historyFor(composerKey())}
          // This session's own, and the agent's last answer until it has one. A
          // handshake takes a moment to land and a chat opened only to read never
          // gets one at all, and `/` opening on an empty menu in either is worse
          // than a list that may name a command since removed - which the agent
          // refuses with a sentence. Replaced, never merged: once the session has
          // spoken, it is the only authority on what it takes.
          toriCommands={toriCommands()}
          onToriCommand={runTori}
          commands={
            state.slashCommands.length
              ? state.slashCommands
              : cachedCommands(catalogFor(props.agentId, resolvedProfile()))
          }
          skills={state.skills}
          loadFiles={attachments.loadProjectFiles}
          prs={attachments.prs()}
          loadPrs={attachments.loadPrs}
          onAttachPr={attachments.onAttachPr}
          resolvePr={attachments.resolvePr}
          sessions={attachments.sessions()}
          loadSessions={attachments.loadSessions}
          onAttachSession={attachments.onAttachSession}
          navigator={attachments}
          parked={state.queueParked}
          restored={state.queueRestored}
          disabled={refused() || state.ended}
          onSend={onSend}
          onQueue={(text) => onSend(text, "chat_send", true)}
          onAttachFile={attachments.onAttachFile}
          onAttachPaths={attachments.onAttachPaths}
          uploads={attachmentSources(tier(), state.capabilities).uploads}
          attachLongPastes={settings.chatDefaults.attachLongPastes}
          fileExists={(path) => invoke<boolean>("file_exists", { path })}
          handle={(h) => (composer = h)}
          linked={linkedName()}
          onOpenInEditor={props.sideOf ? undefined : () => void openDraftInEditor(composerKey())}
          onUnlink={() => void unlinkScratch(composerKey(), { closeTab: true })}
          onAttachUploads={attachments.onAttachUploads}
          onAttachRejected={(reason) => emitWith<ToastEvent>(TOAST, { message: reason, kind: "error" })}
          stash={stashEntries()}
          onStash={() => void stashDraft(composerKey())}
          onRestoreStash={(id) => void restoreEntry(composerKey(), id, attachmentSources(tier(), state.capabilities))}
          onDiscardStash={(id) => void discardEntry(id)}
          holding={hasAutoSend(composerKey())}
          onInterrupt={onInterrupt}
          onDropQueued={(id) => edit((s) => removeQueued(s, id))}
          onReorderQueued={(ids) => edit((s) => reorderQueue(s, ids))}
          onSteerQueued={(id) => void steerQueued(id)}
          editing={queueEdit()?.id ?? null}
          onEditQueued={startQueueEdit}
          onSaveEdit={saveQueueEdit}
          onCancelEdit={cancelQueueEdit}
          onDropAttachment={(id) => dropPending(composerKey(), id)}
          onSendQueued={() => edit((s) => releaseQueue(s))}
          onDiscardQueued={() => edit((s) => discardQueue(s))}
          // One line for all three switches, above the input. In the bar it sat
          // beside whichever pill was pending and pushed the rest along.
          notice={pendingSwitchNotice(state)}
          // Everything the next turn will run under: the mode, the model and its
          // effort. All the switches land at the same next-turn boundary, so
          // they sit together in the bar under the input.
          controls={
            props.cockpit ? undefined : (
              <>
                {/* Model, then its thinking level, then the mode. The order is the
                  dependency: the effort levels on offer are a property of the
                  selected model, so the control that decides them comes first,
                  and the mode - which no model constrains - sits at the end. */}
                <ModelPicker
                  models={models()}
                  // One provider, which is the whole of the lock: the palette has
                  // no locked mode, it is simply handed a list of one.
                  providers={[
                    lockedProvider(findAdapter(props.agentId), models(), {
                      version: agentVersion(props.agentId),
                      profile: resolvedProfile(),
                      account: profileLabel(props.agentId, resolvedProfile()),
                    }),
                  ]}
                  value={shownModel()?.value ?? null}
                  agentId={props.agentId}
                  profile={resolvedProfile()}
                  profileLabel={profileLabel(props.agentId, resolvedProfile())}
                  effort={shownEffort(state)}
                  modelPending={modelPending(state)}
                  effortPending={effortPending(state)}
                  disabled={refused() || state.ended}
                  onSelectModel={onSelectModel}
                  onSelectEffort={onSelectEffort}
                />
                <Show when={!props.sideOf}>
                  <ModeSelector
                    mode={shownModeValue()}
                    modes={offered().modes}
                    pending={modePending(state)}
                    refusals={state.refusedModes}
                    disabled={refused() || state.ended}
                    onSelect={onSelectMode}
                  />
                </Show>
                {/* Last, after the three Tori has controls of its own for: these
                  are the agent's, in the agent's own words, and their order is
                  the order it published them in. */}
                <ConfigMirror
                  options={state.configOptions}
                  disabled={refused() || state.ended}
                  onSet={applyConfigOption}
                />
                <Show when={!props.sideOf}>
                  <FollowToggle />
                </Show>
              </>
            )
          }
        />
      </Show>

      <Show when={confirmReq()}>
        {(req) => (
          <ConfirmDialog
            title={req().title}
            message={req().message}
            confirmLabel={req().confirmLabel}
            danger={req().danger}
            onConfirm={() => resolveConfirm(true)}
            onCancel={() => resolveConfirm(false)}
          />
        )}
      </Show>
    </div>
  );
}
