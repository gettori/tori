import { setPendingFileOpen } from "../../utils/pendingFileOpen";
import {
  createSignal,
  For,
  Match,
  Show,
  Switch,
  onSettled,
  onCleanup,
  createEffect,
  createMemo,
  untrack,
} from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { afterPaint } from "../../utils/afterPaint";
import { isLocked } from "../../utils/autopilotStore";
import { extensionConnected, openPort, portsAt } from "../../utils/portsStore";
import { spendFor } from "../../utils/spendStore";
import { showSpend } from "../../utils/usageSettings";
import { tearingDown } from "../../utils/teardowns";
import { openPlace, placeLabel } from "../../utils/placeLabel";
import { runAt, runnable, startRun, stopRun } from "../../utils/runStore";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { homeDir } from "@tauri-apps/api/path";
import Dropdown from "../../components/Menu/Dropdown";
import ReviewRequests from "./ReviewRequests";
import type { MenuItem } from "../../components/Menu/rows";
import PromptModal from "../../components/Dialogs/PromptModal";
import PickerModal from "../../components/Dialogs/PickerModal";
import ConfirmDeleteSpace, { type DeleteEntry } from "../../components/Dialogs/ConfirmDeleteSpace";
import AttachFolderDialog from "../../components/Dialogs/AttachFolderDialog";
import DetachConfirm from "../../components/Dialogs/DetachConfirm";
import ConfirmDialog, { type ConfirmReq, type ConfirmOpts } from "../../components/Dialogs/ConfirmDialog";
import WorktreeRemoveDialog from "../../components/Dialogs/WorktreeRemoveDialog";
import MoveToTopicDialog from "../../components/Dialogs/MoveToTopicDialog";
import BranchRemoveDialog from "../../components/Dialogs/BranchRemoveDialog";
import InitGitDialog from "../../components/Dialogs/InitGitDialog";
import ConvertLayoutDialog, { type ConversionPreview } from "../../components/Dialogs/ConvertLayoutDialog";
import RestoreWorktreeDialog, { type Rescued } from "../../components/Dialogs/RestoreWorktreeDialog";
import { moveWorkspaces, type PathMove } from "../../utils/moveWorkspace";
import { setSpaceDirs } from "../../utils/spaceDirs";
import { resumeMoves, unfinishedMoves, type PlannedMove } from "../../utils/moveProjects";
import { unsavedUnder } from "../../utils/unsavedPaths";
import AddBranchDialog, { type BranchPick, type IssueSourceProps } from "../../components/Dialogs/AddBranchDialog";
import {
  errorText,
  issueDocument,
  type AssignedIssues,
  pendingReviews,
  unitIssueOf,
  type Found,
  type Issue,
  type LinkOutcome,
  type UnitIssue,
} from "../../utils/issues";
import ChangeOriginDialog from "../../components/Dialogs/ChangeOriginDialog";
import type { UnitOrigin } from "../../utils/unitOrigin";
import NewProjectDialog from "../../components/Dialogs/NewProjectDialog";
import MoveToSpaceDialog from "../../components/Dialogs/MoveToSpaceDialog";
import { claimProjectFolder, prepareClone, projectJob, type NewProjectMode } from "../../utils/newProject";
import SpaceDialog from "../../components/Dialogs/SpaceDialog";
import SpaceSettingsDialog from "../SpaceSettings/SpaceSettingsDialog";
import { pushToast, type ToastAction, type ToastKind } from "../../components/Toasts/Toasts";
import Button from "../../components/Button/Button";
import OverlayScroll from "../../components/Scrollbar/OverlayScroll";
import {
  on as onEvent,
  onWith,
  emit,
  emitWith,
  FOCUS_SEARCH,
  OPEN_GROUPING,
  NEW_TOPIC,
  NEW_SPACE,
  NEW_PROJECT,
  ATTACH_FOLDER,
  SPACE_SETTINGS,
  OPEN_GRAPH,
  NAVIGATE,
  SET_RIGHT_MODE,
  type NavTarget,
  type SetRightMode,
  SESSIONS_REFRESH,
  DRAG_ABS_PATH_MIME,
  OPEN_JOB,
  NEW_SESSION,
  NEW_CHAT_AT,
  DRAFT_INTO_NEW,
  TABS_JOINED,
  PURGE_UNDER_PATH,
  TERMINAL_TAB_FOCUSED,
  ADD_BRANCH_UNIT,
  LINK_ISSUE,
  OPEN_REVIEW,
  REMOVE_BRANCH_UNIT,
  UNLINK_ISSUE,
  type AddBranchUnit,
  type OpenReview,
  type RemoveBranchUnit,
  type OpenJob,
  type NewSession,
  type NewChatAt,
  type DraftIntoNew,
  type TabsJoined,
  type PurgeUnderPath,
  type LiveTab,
  type TerminalTabFocused,
  SESSION_DELETED,
  type SessionDeleted,
  SESSION_ACTION,
  type SessionAction,
  OPEN_IN_EDITOR,
  type OpenInEditor,
  TOGGLE_DOCK,
  OPEN_SETTINGS,
  type OpenSettings,
  ACTIVATE_SPACE,
  type ActivateSpace,
  NEW_CHAT,
  type NewChat,
  OPEN_CHAT,
  type OpenChat,
  COLLAPSE_PROJECTS,
  GROUP_BRANCHES,
  EXPAND_PROJECTS,
} from "../../utils/events";
import { fetchRootIfStale } from "../../utils/remoteSync";
import { isUnderPath, sameCwd } from "../../utils/pathScope";
import { projectUnitKind } from "../../utils/topicMembers";
import { traceSwitchStart } from "../../utils/perfTrace";
import { syntheticId } from "../../utils/syntheticTabs";
import { openProjectSettings, projectShown } from "../../utils/projectSettings";
import { projectUntrusted } from "../../utils/projectTrust";
import { noteCheckpointTicks } from "../../utils/checkpoints";
import { needsYouOrWorking, rollupStatuses, type LiveSessionStatus, type Rollup } from "../../utils/sessionStatus";
import { liveChatIds } from "../../utils/chatSessions";
import { findAdapter } from "../../utils/agents";
import { asTabProfile } from "../../utils/agentHealth";
import {
  sessions,
  fetchSessions,
  trackFolders,
  refreshSessions,
  findSession,
  onFolderScan,
  type SessionMeta,
  type FolderScan,
  type SessionsChanged,
} from "../../utils/sessionStore";
import {
  noteLiveTabs,
  noteFolderOwners,
  noteForgeUnits,
  noteAttention,
  probeBatch,
  probeSession,
  probeActive,
  liveSessionStatuses,
  inUnit,
} from "../../utils/sessionActivity";
import { noteNavTree, unitName } from "../../utils/navIndex";
import { forgeChip, forgeDoor } from "../../utils/forgeChip";
import {
  finishedLook,
  overlapMark,
  resyncRadar,
  resyncRoot,
  syncFor,
  syncMarks,
  syncUnits,
  withOverlap,
  type FinishedPr,
} from "../../utils/branchSync";
import { overlapsAt, watchRadar } from "../../utils/radar";
import { finishedPr, prRelation } from "../../utils/prRelation";
import { resetToUpstream } from "../../utils/gitActions";
import type { GuardAsk } from "../../utils/gitGuard";
import { compactAgo } from "../../utils/compactAge";
import SyncMarks from "../../components/SyncMarks/SyncMarks";
import TooltipLines from "../../components/Tooltip/TooltipLines";
import { forgeAccountName, forgeErrorMessage, needsAttention } from "../../utils/forgeTypes";
import { defaultBranchOf } from "../../utils/defaultBranch";
import { apiCanServe } from "../../utils/createPr";
import {
  forgeHosts,
  forgeOrgNotice,
  forgePause,
  forgeRepo,
  noteForgeEnabled,
  pickForgeAccount,
  accountWithAccess,
  forgeAccountCount,
  forgeAccountOf,
  forgeAvatar,
  mergeWatched,
  prWatchProjects,
  cardProjects,
  type PrWatchPolled,
  noteWatchedProjects,
  pollNow,
  topicProjects,
  pollOnFocus,
  startForgePolling,
  unitStatus,
  forgeViewer,
  requestedReviews,
  reviewRequests,
  type WatchedProject,
} from "../../utils/forgeStatus";
import {
  branchLineFor,
  cardColoursFor,
  laneConfigFor,
  portLinksAt,
  reviewRule,
  runProjectFor,
  settings as appSettings,
} from "../Settings/settingsStore";
import { LANE_HUE, LANE_LABEL, laneOf, laneOrder, startsParked, type LaneId } from "../../utils/prLanes";
import { prChildState } from "../../utils/prChildState";
import Icon from "../../components/Icon/Icon";
import IconButton from "../../components/IconButton/IconButton";
import ProjectIcon from "../../components/Icon/ProjectIcon";
import { resolveIcon } from "../../components/Icon/iconRegistry";
import { GROUP_COLORS, applySpaceTint, groupColor, groupColorName, spaceHue, spaceHueRgb } from "../../utils/spaceTint";
import { shortHome, spaceInitials } from "../../utils/names";
import { rememberSelection, rememberedInSpace, rememberedGlobal } from "../../utils/selectionMemory";
import {
  Ban,
  Folder,
  FolderInput,
  Ellipsis,
  Search,
  Tag,
  House,
  Plus,
  TriangleAlert,
  SquareTerminal,
  Unlink,
  Plug,
  ShieldAlert,
  ShieldOff,
  UserRound,
  Play,
  Square,
} from "../../components/Icon/icons";
import { BranchMark, WorktreeMark } from "../../components/Icon/gitMarks";
import {
  attemptFolderName,
  branchStem,
  groupAttempts,
  samePath,
  type AttemptGroup,
  type AttemptRecord,
} from "./attempts";
import { groupStacks, type StackEntry } from "./stacks";
import Tooltip from "../../components/Tooltip/Tooltip";
import TopicList from "./TopicList";
import ChatList from "./ChatList";
import MisplacedProjects from "./MisplacedProjects";
import UnfinishedMove from "./UnfinishedMove";
import GroupingDialog from "../../components/Dialogs/GroupingDialog";
import { GROUP_CAP, capList, moreLabel } from "./capList";
import { arrange, arrive, moveKeys, orderedKeys, unitKey } from "./arrange";
import { createSidebarDrag, type DragCommit, type SidebarDragProps } from "./sidebarDrag";
import {
  colourGroup,
  createGroup,
  freeHue,
  freeName,
  groupOf,
  putInGroup,
  renameGroup,
  takeOut,
  ungroup,
  type BranchGroup,
} from "./groups";
import {
  projectLanes,
  projectOrder,
  saveProjectOrder,
  saveProjectOrderSeen,
  startSidebarOrder,
} from "../../utils/sidebarOrder";
import { projectListOrder, saveProjectListOrder, startProjectListOrder } from "../../utils/projectListOrder";
import {
  NEW_CHAT_NAME,
  chatIdOf,
  chatSelection,
  chats,
  chatsRoot,
  ensureChatsRoot,
  forgetChat,
  newChat,
  sessionFields,
  type Chat,
} from "../../utils/chats";
import { purgeWorkspace } from "../../utils/purgeWorkspace";
import { createTopicActions } from "./topicActions";
import { applyTopic, topics, watchTopics } from "../../utils/topicStore";
import {
  chatKey,
  isChatKey,
  topicKey,
  topicSelection,
  chatRoot,
  newTopicDraft,
  isShellsKey,
  isReference,
  tabUnderFolder,
  inSpace,
  listsInGlobal,
  spaceGone,
  type Topic,
} from "../../utils/topics";
import { dockOpen } from "../../layout/dockStore";
import BranchLine, { drawnFacts, type BranchLineProps } from "./BranchLine";
import { prWatchMenu, type PrWatchRow } from "../../utils/prWatchMenu";
import StatusBubble, { CountBubble } from "./StatusBubble";
import { latestUnreviewed, runSecondOpinion, secondOpinionRunning } from "../../utils/secondOpinion";
import SpaceTile, { TileProbe } from "./SpaceTile";
import { GLOBAL_COLOR, GLOBAL_ICON, GLOBAL_KEY, GLOBAL_NAME, allSpaces, spaceLabel } from "../../utils/globalSpace";
import {
  applyOperation,
  displayBranch,
  ownsFolder,
  type Operation,
  type SubmoduleWork,
  type WorktreeStatus,
} from "../../utils/worktreeOperation";
import {
  BranchRow,
  IssueMark,
  EmptyRow,
  FoldRow,
  GroupHead,
  GroupRow,
  MoreRow,
  ProjectRow,
  TrunkRow,
  attemptGroup,
  stackGroup,
  GroupCard,
  LaneCard,
  ParkedLanes,
  RowGlide,
  type GroupNameDraft,
} from "./SidebarRows";
import TopicRows, { matchesTopic, type TopicFold } from "./TopicRows";
import rows from "./SidebarRows.module.css";
import ForkReviewMark from "./ForkReviewMark";
import { countArtifacts } from "../Editor/artifactStore";
import styles from "./LeftSidebar.module.css";

// Glyph for a branch-unit row, keyed by its git kind: a worktree (or an empty
// .bare stub) reads as a folder with a branch off it, a branch of a plain repo
// as a branch, and a non-git folder as a plain folder (matching a space's
// folder mark). This used to mark the *project* row; it sits on the branch rows
// now, where the distinction is about the thing named on the row rather than
// about a container whose own identity the project icon carries.
//
// The two git kinds animate while a session under them is executing, so a
// scan down the column finds the working folder without reading a chip; a
// non-git folder has no sessions to report and stays the static Lucide glyph.
//
// `current` is git's checked-out branch, which the row used to say in a teal
// bullet at its right edge. The glyph draws a branch and its tip, so it can
// say where HEAD is in the ink it already has, and the end cluster keeps its
// width for the things that change.
function UnitIcon(props: { kind: string | undefined; active: boolean; current: boolean; operation?: boolean }) {
  const operation = () => (props.operation ? "true" : undefined);
  return (
    <Switch fallback={<Icon icon={Folder} />}>
      <Match when={props.kind === "worktree" || props.kind === "incomplete" || props.kind === "converting"}>
        <WorktreeMark
          active={props.active}
          current={props.current}
          stub={props.kind !== "worktree"}
          data-operation={operation()}
        />
      </Match>
      <Match when={props.kind === "plain"}>
        <BranchMark active={props.active} current={props.current} data-operation={operation()} />
      </Match>
    </Switch>
  );
}

// Hover text for the glyph, which is the one thing on the row that says these
// two without words: a filled branch tip for the current checkout, a dashed
// folder for a .bare with nothing in it.
function iconLabel(u: BranchUnit): string | undefined {
  const parts: string[] = [];
  if (u.isCurrent) parts.push("Current checkout");
  if (u.kind === "incomplete") {
    parts.push("A .bare with no worktrees (right-click to add one or remove it)");
  }
  if (u.kind === "converting") {
    parts.push("A conversion to the worktree layout stopped partway (right-click to undo it)");
  }
  return parts.length ? parts.join(". ") : undefined;
}

const parentOf = (path: string) => path.replace(/\/[^/]+\/?$/, "") || "/";

// Mark a drag from a sidebar row as carrying one or more absolute paths, which
// the terminal inserts verbatim as `@<abspath>` (newline-separated for a space).
function startAbsDrag(e: DragEvent, paths: string | string[]) {
  const value = (Array.isArray(paths) ? paths : [paths]).filter(Boolean).join("\n");
  if (!value) return;
  e.dataTransfer?.setData(DRAG_ABS_PATH_MIME, value);
  e.dataTransfer?.setData("text/plain", value);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = "copy";
}

// A branch-unit: a worktree folder, a branch of a plain repo, a non-git folder
// (plain-dir), or a cleanable stub (incomplete). All four share `folderPath`,
// the working dir the session/editor anchors on.
type BranchUnit = {
  label: string;
  folderPath: string;
  branch: string | null;
  kind: string; // "worktree" | "plain" | "plain-dir" | "incomplete"
  isCurrent: boolean;
  issue?: UnitIssue;
  madeBy?: UnitOrigin;
  operation?: Operation;
};
type Branch = { name: string; current: boolean };
// `icon`/`iconFile` are what the user chose (a Lucide name, or an image in the
// icon store); `favicon` is what discovery found inside the project. All three
// are optional and resolved in that order by ProjectIcon.
type Project = {
  name: string;
  path: string;
  branchUnits: BranchUnit[];
  icon?: string;
  iconFile?: string;
  favicon?: string;
  availability?: "ok" | "missing";
  groups?: BranchGroup[];
};
type Space = {
  name: string;
  path: string;
  projects: Project[];
  icon?: string;
  // A swatch name; absent means the hue is derived from `name`.
  color?: string;
};
// A space's projects, Global's included; only a named `Space` has a folder.
type Group = Pick<Space, "name" | "projects" | "icon" | "color">;
// The built-in space. No `path`: it owns no folder, so nothing that makes or
// removes folders under a space can be handed it.
type GlobalSpace = { projects: Project[]; icon?: string; color?: string };
type ResolvedConfig = { path: string; roots: string[]; spaces: Space[]; global: GlobalSpace; misplaced?: string[] };

export type Selection = {
  // Absent means "unit": a selection persisted before Topics carried no kind.
  kind?: "unit" | "topic" | "chat";
  topicId?: string;
  chatId?: string;
  topicName?: string;
  // Present members' folders in order, and the one the editor, git and a spawn
  // run against. Null when no member is present; `folderPath` then mirrors "".
  roots?: string[];
  activeRoot?: string | null;
  /** A Topic's home folder, where its new chats run. */
  home?: string | null;
  spaceName: string;
  projectName: string;
  projectPath: string;
  // The branch-unit's working folder: the anchor every path consumer uses.
  folderPath: string;
  branch: string;
  // What the breadcrumb shows. `branch` is the selection's identity and stays
  // `(detached)` while a rebase runs.
  branchLabel?: string;
  projectKind: string;
  agent?: string;
  // Which account of `agent` the selected session belongs to; `null` is the
  // default profile. Required so a selection that reaches a spawn cannot omit
  // it and resume somebody else's session under the wrong login.
  profile: string | null;
  sessionId?: string;
  sessionPath?: string;
  // What a file-addressed adapter resumes with; equals sessionPath.
  sessionFile?: string;
  // The session's recorded cwd: where a resume should spawn (Phase 4).
  sessionCwd?: string;
  sessionTitle?: string;
  sessionName?: string | null;
};

type StackGroup = Extract<StackEntry<BranchUnit>, { kind: "stack" }>;

// How many branch-units a project card shows before it truncates. Six is about
// what a card can hold without becoming a wall, and it covers a repo's usual
// working set; everything past it is one click away, and never hidden from the
// rollups (the truncation row reports for what it hides).
const BRANCH_CAP = GROUP_CAP;

const LS_EXPANDED = "tori.expanded.v1";
const LS_ACTIVE_SPACE = "tori.active-space.v1";
// Bump the suffix when `ResolvedConfig` changes shape: a cached copy from an
// older build is rendered before the fresh one arrives.
const LS_CONFIG = "tori.sidebar-config.v2";

function loadCachedConfig(): ResolvedConfig | null {
  try {
    const cfg = JSON.parse(localStorage.getItem(LS_CONFIG) ?? "null");
    if (!Array.isArray(cfg?.spaces)) return null;
    setSpaceDirs(cfg.spaces);
    return cfg;
  } catch {
    return null;
  }
}

function loadActiveSpace(): string | null {
  try {
    return localStorage.getItem(LS_ACTIVE_SPACE);
  } catch {
    return null;
  }
}

function loadExpanded(): Set<string> {
  try {
    const raw = localStorage.getItem(LS_EXPANDED);
    if (raw) return new Set<string>(JSON.parse(raw) as string[]);
  } catch {
    // ignore
  }
  return new Set<string>();
}

// A live module setter flushes, which an effect callback cannot do: write after it.
const later = (write: () => void) => queueMicrotask(write);

export default function LeftSidebar(props: {
  selected: Selection | null;
  onSelect: (s: Selection | null) => void;
  // Moves a Topic's active member; the selection itself stays a Topic.
  onActiveRoot?: (root: string | null) => void;
  liveTabs?: LiveTab[];
  /** The sidebar is hidden but the space rail stays: draw the rail alone. */
  railOnly?: boolean;
}) {
  // Seeded from the last load so the tree paints at once: a cold `get_config`
  // probes every project with git. The side effects in `loadConfig` run only on
  // the fresh result, never on this copy.
  const [config, setConfig] = createSignal<ResolvedConfig | null>(loadCachedConfig());
  onCleanup(watchTopics());

  // Errors surface as auto-dismissing toasts (bottom-right) rather than a banner
  // pinned above the tree. setError keeps its old signature so all call sites are
  // unchanged; the stack itself moved to components/Toasts (#105), where the
  // empty-string no-op (the old "clear the banner" idiom) now lives too.
  function setError(msg: string, kind: ToastKind = "error", action?: ToastAction) {
    pushToast(msg, kind, action);
  }
  const [expanded, setExpanded] = createSignal<Set<string>>(loadExpanded());
  // Nothing a poll answers moves a row while the pointer is over the list or a
  // row is in flight: the row under the cursor would slide away from the
  // click. The user's own drop still lands at once.
  const [pointerIn, setPointerIn] = createSignal(false);
  const [dragOn, setDragOn] = createSignal(false);
  const held = () => pointerIn() || dragOn();

  // Group edits show at once and write `tori.toml` behind them. An edit is
  // dropped once its writes have landed and a reload has read them back.
  const [groupEdits, setGroupEdits] = createSignal<Record<string, BranchGroup[]>>({});
  const groupWrites = new Map<string, number>();
  const groupsOf = (p: Project) => groupEdits()[p.path] ?? p.groups ?? [];
  function writeGroups(p: Project, next: BranchGroup[]) {
    setGroupEdits({ ...groupEdits(), [p.path]: next });
    groupWrites.set(p.path, (groupWrites.get(p.path) ?? 0) + 1);
    const settle = () => {
      const left = (groupWrites.get(p.path) ?? 1) - 1;
      groupWrites.set(p.path, left);
      if (left > 0) return;
      void loadConfig().then(() => {
        if (groupWrites.get(p.path)) return;
        const { [p.path]: _, ...rest } = groupEdits();
        setGroupEdits(rest);
      });
    };
    invoke("set_project_groups", { path: p.path, groups: next }).then(settle, (e) => {
      setError(String(e));
      settle();
    });
  }
  // Kept here rather than in the input: a reload remounts the tree, and the
  // editor comes back with the text and the selection it had.
  const [groupDraft, setGroupDraft] = createSignal<{ path: string; name: string; draft: GroupNameDraft } | null>(null);
  const editGroup = (p: Project, name: string) =>
    setGroupDraft({ path: p.path, name, draft: { text: name, start: 0, end: name.length } });
  const collapsedKey = (p: Project, name: string) => `cg:${p.path}#${name}`;
  const [picked, setPicked] = createSignal<{ path: string; keys: string[]; anchor: string } | null>(null);
  const pickedIn = (p: Project) => {
    const pk = picked();
    return pk?.path === p.path ? pk.keys : [];
  };
  const projectActions = new Map<string, { order: () => string[]; groupPicked: () => void }>();
  function pickClick(p: Project, u: BranchUnit, e: MouseEvent): boolean {
    if (!e.metaKey && !e.shiftKey) return false;
    const key = unitKey(u);
    const pk = picked()?.path === p.path ? picked()! : { path: p.path, keys: [], anchor: key };
    if (e.shiftKey) {
      const order = projectActions.get(p.path)?.order() ?? [];
      const [a, b] = [order.indexOf(pk.anchor), order.indexOf(key)].sort((x, y) => x - y);
      const range = a >= 0 && b >= 0 ? order.slice(a, b + 1) : [key];
      setPicked({ ...pk, keys: [...new Set([...pk.keys, ...range])] });
    } else {
      const keys = pk.keys.includes(key) ? pk.keys.filter((k) => k !== key) : [...pk.keys, key];
      setPicked(keys.length ? { path: p.path, keys, anchor: key } : null);
    }
    return true;
  }
  const groupPickMenu = (p: Project, u: BranchUnit): MenuItem[] => {
    const keys = pickedIn(p);
    if (keys.length < 2 || !keys.includes(unitKey(u))) return [];
    return [
      { label: `Group ${keys.length} branches`, onClick: () => projectActions.get(p.path)?.groupPicked() },
      { separator: true },
    ];
  };
  onCleanup(onEvent(GROUP_BRANCHES, () => picked() && projectActions.get(picked()!.path)?.groupPicked()));
  const clearPicked = (e: KeyboardEvent) => e.key === "Escape" && picked() && setPicked(null);
  onSettled(() => {
    window.addEventListener("keydown", clearPicked);
    return () => window.removeEventListener("keydown", clearPicked);
  });
  function createHeldValue<T>(live: () => T): () => T {
    let kept: { v: T } | null = null;
    return createMemo(() => {
      const v = live();
      if (!held() || !kept) kept = { v };
      return kept.v;
    });
  }
  // Per-project origin URL, keyed by project path: gates whether the add-branch
  // dialog fetches and folds in remote branches, and whether the menu offers to
  // change an origin or to set a first one.
  //
  // The URL rather than a flag, because the forge chip has to tell a GitHub
  // remote from a GitLab one, and a boolean can only tell it from nothing. A
  // missing key is "not probed yet" and a `null` value is "probed, no origin";
  // `forgeChip` reads the difference so a launch does not flash every row inert.
  const [origins, setOrigins] = createSignal<Record<string, string | null>>({});
  // Shared entries a container's worktrees never received, per container. Only
  // a non-zero count is drawn: an always-present "0 missing" would be noise on
  // every project, the same rule the Problems tab follows.
  const [sharedGaps, setSharedGaps] = createSignal<Record<string, number>>({});
  // Per-project fan-out attempts, keyed by project path. Git already reports an
  // attempt's worktree; this is only what git has no field for (its group and
  // its goal), so it is fetched alongside the config rather than folded into it.
  const [attempts, setAttempts] = createSignal<Record<string, AttemptRecord[]>>({});
  const [query, setQuery] = createSignal("");
  // The filter is behind a toggle now. Closing clears it: a tree filtered by a
  // field nobody can see is a tree that has lost rows for no stated reason.
  const [searching, setSearching] = createSignal(false);
  function closeSearch() {
    setQuery("");
    setSearching(false);
  }
  /** The tree is showing Global. With no named space it is all there is. */
  const inGlobal = () => activeSpaceName() === GLOBAL_KEY || (!!config() && !hasSpaces());
  const filterNoun = () => (inGlobal() ? "topics, folders and chats" : "chats, topics and projects");
  /** What the tree's heading says, which is whatever the strip has lit. */
  const headingName = () => (inGlobal() ? GLOBAL_NAME : (activeSpace()?.name ?? "Spaces"));
  const globalLook = () => ({
    name: GLOBAL_NAME,
    icon: config()?.global?.icon ?? GLOBAL_ICON,
    color: config()?.global?.color ?? GLOBAL_COLOR,
  });
  let searchEl: HTMLInputElement | undefined;

  // Spaces are "spaces" (Arc-style): shown as an icon strip at the bottom, one
  // active at a time, and the tree renders only the active space's projects.
  // The FULL list (never q-filtered) so the space strip is stable while filtering.
  const visibleSpaces = () => config()?.spaces ?? [];
  const hasSpaces = () => visibleSpaces().length > 0;
  const treeSpaces = (): Group[] => allSpaces(config());
  const globalAsSpace = (): Group => ({
    name: GLOBAL_KEY,
    projects: config()?.global?.projects ?? [],
    icon: globalLook().icon,
    color: globalLook().color,
  });
  const spacesWithHome = (): Group[] => [...visibleSpaces(), globalAsSpace()];
  const globalProjects = () => (config()?.global?.projects ?? []).filter(projectVisible);

  const [activeSpaceName, setActiveSpaceName] = createSignal<string | null>(loadActiveSpace());
  createEffect(activeSpaceName, (n) => {
    try {
      if (n) localStorage.setItem(LS_ACTIVE_SPACE, n);
    } catch {
      // ignore quota
    }
  });
  const activeSpace = (): Space | null => {
    if (inGlobal()) return null;
    const gs = visibleSpaces();
    return gs.find((g) => g.name === activeSpaceName()) ?? gs[0] ?? null;
  };
  const activeProjects = () => (activeSpace()?.projects ?? []).filter(projectVisible);

  // Where a right-click on the tree's empty area put the space menu, and the
  // one thing that opens it. Anchor mode rather than a wrapping ContextMenu:
  // the trigger would swallow every row's own menu on the way past.
  const [spaceAnchor, setSpaceAnchor] = createSignal<{ x: number; y: number }>();

  // A right-click nobody claimed belongs to the space. `ContextMenu`'s trigger stops
  // the ones it takes (see ContextMenu on nesting), and the guard covers a
  // plain handler that only prevents, so what reaches here is the empty area.
  function onSpaceAreaMenu(e: MouseEvent) {
    if (e.defaultPrevented || !(inGlobal() || activeSpace())) return;
    e.preventDefault();
    setSpaceAnchor({ x: e.clientX, y: e.clientY });
  }

  // Which unit of `p` a folder means. A worktree owns its folder, but a plain
  // repo's branch-units all share the repository's, so there the branch is the
  // identity: take the one named, else the checkout, and only then the first row.
  function unitAt(p: Project, folderPath: string, branch?: string | null): BranchUnit | undefined {
    const here = p.branchUnits.filter((u) => sameCwd(u.folderPath, folderPath));
    if (here.length < 2) return here[0];
    return (branch ? here.find((u) => unitName(u) === branch) : undefined) ?? here.find((u) => u.isCurrent) ?? here[0];
  }

  // No `ensureBranch`: navigating must not check anything out behind a click
  // that only said "show me that".
  function restoreInSpace(g: Group): boolean {
    const back = rememberedInSpace(g.name);
    if (!back) return false;
    if (back.kind === "chat") {
      const c = chats().find((c) => c.id === back.chatId);
      if (!c || chatSpace(c) !== g.name) return false;
      props.onSelect(chatSelection(c, g.name));
      return true;
    }
    if (back.kind === "topic") {
      const f = topics().find((f) => f.id === back.topicId);
      if (!f || !inSpace(f, g.name)) return false;
      if (props.selected?.kind === "topic" && props.selected.topicId === f.id) return true;
      selectTopic(f, back.activeRoot ?? null);
      return true;
    }
    return restoreUnit(g, back);
  }

  function restoreUnit(g: Group, back: Selection): boolean {
    const p = g.projects.find((p) => unitAt(p, back.folderPath, back.branch));
    const u = p && unitAt(p, back.folderPath, back.branch);
    if (!p || !u) return false;
    if (unitSelected(u)) return true;
    traceSwitchStart("worktree", u.folderPath);
    props.onSelect({
      ...back,
      spaceName: g.name,
      projectName: p.name,
      projectPath: p.path,
      folderPath: u.folderPath,
      branch: unitName(u),
      branchLabel: displayBranch(u),
      projectKind: u.kind,
      // A selection persisted before accounts existed has no profile field, so
      // it reads as the default account, which is what it ran as.
      profile: back.profile ?? null,
    });
    return true;
  }

  // Re-resolved against the live records: the stored copy is a snapshot, and
  // a Topic's members may have come or gone since.
  function restoreGlobal(): boolean {
    const back = rememberedGlobal();
    if (back?.kind === "chat") {
      const c = chats().find((c) => c.id === back.chatId);
      if (!c || chatSpace(c) !== GLOBAL_KEY) return false;
      props.onSelect(chatSelection(c, GLOBAL_KEY));
      return true;
    }
    if (back && back.kind !== "topic") return restoreUnit(globalAsSpace(), back);
    const f = back?.topicId ? topics().find((f) => f.id === back.topicId) : null;
    if (!f || !inGlobalTree(f)) return false;
    if (props.selected?.kind === "topic" && props.selected.topicId === f.id) return true;
    selectTopic(f, back!.activeRoot ?? null);
    return true;
  }

  // Switching space switches the work, not just the tree. Nothing remembered
  // means nothing selected: leaving the previous space's worktree open is the
  // bug this fixes, the sidebar showing one context and every pane another.
  function switchSpace(g: Group) {
    if (activeSpaceName() === g.name) return;
    setActiveSpaceName(g.name);
    if (!restoreInSpace(g)) props.onSelect(null);
  }

  // Global is a space like the others, so leaving for it clears the same way.
  function switchToGlobal() {
    if (inGlobal()) return;
    setActiveSpaceName(GLOBAL_KEY);
    if (!restoreGlobal()) props.onSelect(null);
  }

  // In-app replacement for window.prompt (unimplemented in WKWebView). Holds the
  // pending request plus its resolver; askText opens the modal and awaits an
  // answer, resolving with the entered string or null on cancel.
  const [promptReq, setPromptReq] = createSignal<{
    title: string;
    initial: string;
    note?: string;
    resolve: (v: string | null) => void;
  } | null>(null);
  function askText(title: string, initial = "", note?: string): Promise<string | null> {
    return new Promise((resolve) => setPromptReq({ title, initial, note, resolve }));
  }
  function resolvePrompt(v: string | null) {
    const req = promptReq();
    setPromptReq(null);
    req?.resolve(v);
  }

  // Async yes/no confirmation (see ConfirmDialog): the in-app replacement for
  // window.confirm, resolving true on confirm and false on cancel.
  const [confirmReq, setConfirmReq] = createSignal<ConfirmReq | null>(null);
  function askConfirm(opts: ConfirmOpts): Promise<boolean> {
    return new Promise((resolve) => setConfirmReq({ ...opts, resolve }));
  }
  const guardAsk: GuardAsk = { confirm: askConfirm, refuse: (reason) => pushToast(reason, "error") };
  function resolveConfirm(v: boolean) {
    const req = confirmReq();
    setConfirmReq(null);
    req?.resolve(v);
  }

  // In-app single-select picker (see PickerModal). Mirrors askText: askPick
  // opens the picker over `items` and awaits a choice, resolving with the
  // selected string or null on cancel. Select-only: the attach flows that used
  // its `creatable` and `reserve` modes have their own dialog now, and what is
  // left here picks from a fixed list.
  const [pickReq, setPickReq] = createSignal<{
    title: string;
    items: string[];
    resolve: (v: string | null) => void;
  } | null>(null);
  function askPick(title: string, items: string[]): Promise<string | null> {
    return new Promise((resolve) => setPickReq({ title, items, resolve }));
  }
  function resolvePick(v: string | null) {
    const req = pickReq();
    setPickReq(null);
    req?.resolve(v);
  }

  // A find hit already carries every field a link keeps, so there is no
  // `issues_get` after it: that would be a second request for the same four.
  async function askIssue(projectPath: string, title: string): Promise<UnitIssue | null> {
    const input = (await askText(title, "", "A number, repo#N or an issue URL"))?.trim();
    if (!input) return null;
    const found = await invoke<Found>("issues_find", { projectPath, input }).catch((e) => {
      setError(errorText(e));
      return null;
    });
    if (!found) return null;
    if (!found.hits.length) {
      setError(`No issue found for ${input}`);
      return null;
    }
    const labels = found.hits.map((h) => `${h.display} ${h.title}`);
    const at = found.hits.length === 1 ? 0 : labels.indexOf((await askPick("Which issue?", labels)) ?? "");
    const hit = found.hits[at];
    return hit ? unitIssueOf(hit) : null;
  }

  async function linkUnitIssue(p: Project, u: BranchUnit) {
    if (!u.branch) return;
    const issue = await askIssue(p.path, `Link issue to ${u.branch}`);
    if (!issue) return;
    await invoke("issues_record", { projectPath: p.path, branch: u.branch, issue }).catch((e) =>
      setError(errorText(e)),
    );
  }

  async function unlinkUnitIssue(p: Project, u: BranchUnit) {
    if (!u.branch) return;
    await invoke("issues_forget", { projectPath: p.path, branch: u.branch }).catch((e) => setError(errorText(e)));
  }

  // The delete-space confirmation. Opened with provisional entry names from the
  // tree; the async preview (flags + size) and the running-agent count fill in.
  type SpacePreview = { sizeBytes: number; entries: DeleteEntry[] };
  // The worktree removal confirmation. Opened with the unit + repo; dirty/unpushed
  // fill in async from `worktree_status`, `busy` gates the buttons during removal.
  const [wtReq, setWtReq] = createSignal<{
    p: Project;
    u: BranchUnit;
    dirty: boolean | null;
    unpushed: boolean | null;
    hasRemote: boolean | null;
    ignoredWork: string[];
    submodules: SubmoduleWork[];
    operation: Operation | null;
    largeFiles: string[];
    keepsCopy: boolean | null;
    keepsCopyWithBranch: boolean | null;
    runningCount: number;
    busy: boolean;
  } | null>(null);

  // The worktree a "Move to topic" was asked for.
  const [moveReq, setMoveReq] = createSignal<{ g: Group; p: Project; u: BranchUnit } | null>(null);
  const [attachAt, setAttachAt] = createSignal<string | null>(null);
  const [detachReq, setDetachReq] = createSignal<{ p: Project; busy: boolean } | null>(null);

  // The branch removal confirmation (plain-repo branch units). Mirrors wtReq:
  // unpushed/hasRemote fill in async from `branch_status`, `busy` gates the buttons.
  const [brReq, setBrReq] = createSignal<{
    p: Project;
    u: BranchUnit;
    unpushed: boolean | null;
    hasRemote: boolean | null;
    busy: boolean;
  } | null>(null);

  // The "Initialize git" dialog for a non-git folder (branch + optional origin +
  // layout). `busy` gates the buttons while init runs.
  const [initReq, setInitReq] = createSignal<{ p: Project; busy: boolean } | null>(null);
  const [convertReq, setConvertReq] = createSignal<{
    p: Project;
    preview: ConversionPreview | null;
    refusal: string | null;
    blockers: string[];
    busy: boolean;
  } | null>(null);
  const [rescueCounts, setRescueCounts] = createSignal<Record<string, number>>({});
  const [restoreReq, setRestoreReq] = createSignal<{ p: Project; rescues: Rescued[] | null; busy: boolean } | null>(
    null,
  );

  // The space-level "New…" dialog: create an empty folder, clone a repo, or
  // bootstrap a bare + worktree project, chosen by a segmented control.
  const [newReq, setNewReq] = createSignal<{ g: Space; busy: boolean } | null>(null);
  const [spaceMoveReq, setSpaceMoveReq] = createSignal<{ p: Project; from: string } | null>(null);

  // The create-space dialog. `busy` gates double-submit like the sibling dialogs.
  const [spaceReq, setSpaceReq] = createSignal<{ busy: boolean } | null>(null);
  // The settings dialog's space, by settings key: a name, or `GLOBAL_KEY`.
  const [spaceSettings, setSpaceSettings] = createSignal<string | null>(null);

  // The origin dialog, for a repo that has one and for a repo that does not:
  // setting a first origin and replacing an existing one are the same command
  // and the same question, and the dialog tells them apart by `current`.
  const [originReq, setOriginReq] = createSignal<{
    p: Project;
    current: string | null;
    busy: boolean;
  } | null>(null);

  // The add-branch / add-worktree dialog. `remotes` is read off disk when it
  // opens and refreshed by the `git://fetch-done` handler, which is what
  // `fetching` reports while a fetch this dialog asked for is in flight.
  // `deleting` is the row whose delete is waiting to be confirmed.
  const [branchReq, setBranchReq] = createSignal<{
    p: Project;
    mode: "branch" | "worktree";
    locals: string[];
    remotes: string[];
    taken: string[];
    fetching: boolean;
    deleting: { branch: string; unpushed: boolean | null; busy: boolean } | null;
    busy: boolean;
    prefill?: string;
    baseDefault?: string;
    issues: boolean;
    issueKey?: string;
  } | null>(null);

  // Drag-to-reorder state for the space tiles.
  // `dragSpace` is the name being dragged; `dropHint` marks the tile the drop
  // would land before/after, for the insertion indicator.
  const [dragSpace, setDragSpace] = createSignal<string | null>(null);
  const [dropHint, setDropHint] = createSignal<{ name: string; after: boolean } | null>(null);

  const railed = () => appSettings.sidebar.spaceTiles === "side";

  const [deleteReq, setDeleteReq] = createSignal<{
    mode: "space" | "folder" | "project";
    name: string;
    path: string;
    entries: DeleteEntry[];
    loading: boolean;
    runningCount: number;
    sizeBytes: number | null;
    artifacts: number | null;
  } | null>(null);

  // For folding an absolute path to `~` in the delete confirmation. Read once
  // and kept, rather than per dialog: it cannot change while the app is running,
  // and `""` never folds anything, which is the right answer before it lands.
  const [home, setHome] = createSignal("");
  void homeDir()
    .then((h) => setHome(h.replace(/\/$/, "")))
    .catch(() => {});

  // Live tabs grouped under a folder (prefix match on the tab's workspace).
  // A command tab counts by its cwd: a clone into this space is killed by the
  // delete exactly as a shell here is, so the confirm has to say so.
  //
  // `state === "live"` is the whole of "live" now. Since lazy restore a tab is
  // no longer proof that anything is running: a restored strip is full of
  // entries with nothing behind them, and counting those would tell the user
  // twelve things are running in a folder where nothing is.
  function liveTabsUnder(path: string): LiveTab[] {
    return (props.liveTabs ?? []).filter((t) => t.state === "live" && tabUnderFolder(t, path));
  }

  // How many things are running under `path`: every live shell/agent tab there,
  // plus any pgrep-matched session that no live tab already represents (dedup by
  // the tab's soft sessionId). Live tabs catch shell + fresh-agent tabs that pgrep
  // can't see; the pgrep pass still catches a detached resumed session with no tab.
  //
  // The dedup is the sharp half. It suppresses the probe for every session a tab
  // already names, so before `liveTabsUnder` filtered on state an *inert* tab
  // holding a stored session id hid that session from the probe entirely - and
  // this count is what destructive confirms are worded from.
  //
  // Inclusive on purpose, unlike the tree's own attribution: a Topic agent
  // running in this repo's `.tori/worktrees/` belongs to the Topic, but
  // removing the repo still kills it, so the confirm has to count it.
  async function countRunningAgents(path: string): Promise<number> {
    const tabs = (props.liveTabs ?? []).filter((t) => t.state === "live" && isUnderPath(t.cwd ?? t.workspace, path));
    const tabSessions = new Set(tabs.map((t) => t.sessionId).filter((x): x is string => !!x));
    const nested = await invoke<SessionMeta[]>("list_sessions", { folder: path, inclusive: true }).catch(
      () => [] as SessionMeta[],
    );
    const offTab = nested.filter((s) => !tabSessions.has(s.id) && isUnderPath(s.cwd, path));
    if (offTab.length === 0) return tabs.length;
    // One batch probe for the whole folder: probing each off-tab session on its
    // own is a subprocess per session, which a busy folder pays on every count.
    const detached = await invoke<string[]>("sessions_running", {
      sessions: offTab.map((s) => ({ id: s.id, agent: s.agent ?? "claude" })),
    }).catch(() => [] as string[]);
    return tabs.length + detached.length;
  }

  // The probe, PTY activity and transcript tail all live in `sessionActivity`
  // now: the tray, the dock badge and Phase 5's History panel need the same
  // composition, and none of them should have to mount a sidebar for it. What
  // stays here is feeding it the four things it cannot derive.
  createEffect(
    () => props.liveTabs ?? [],
    (tabs) => later(() => noteLiveTabs(tabs)),
  );
  // A space Topic's chats run under its workspace key, so the key is what
  // carries the space to them; a global Topic's chats belong to no space.
  createEffect(
    () => {
      const known = new Set((config()?.spaces ?? []).map((g) => g.name));
      return Object.fromEntries([
        ...treeSpaces().flatMap((g) =>
          g.projects.flatMap((p) =>
            p.branchUnits.map((u) => [u.folderPath, { spaceName: g.name, projectName: p.name }]),
          ),
        ),
        ...topics()
          .filter((t) => t.space && known.has(t.space))
          .map((t) => [topicKey(t.id), { spaceName: t.space!, projectName: t.name }]),
      ]);
    },
    (owners) => later(() => noteFolderOwners(owners)),
  );
  // The forge's half of the needs-you pipeline: every branch-unit and whether
  // its pull request wants looking at.
  //
  // Here rather than in the store because the forge status is keyed by *project
  // path* and a session knows only its folder, and this is the one place that
  // holds both. Every space, not just the active one: a failing check on a
  // project you are not currently looking at is exactly the case the tray and
  // the dock badge exist for. (Polling is still active-space-only - this reports
  // whatever the store happens to know, and knows nothing itself.)
  //
  // It reads no dot and no session, so it cannot end up reacting to the statuses
  // it is about to change.
  createEffect(
    () =>
      treeSpaces().flatMap((g) =>
        g.projects.flatMap((p) =>
          p.branchUnits.map((u) => {
            const st = u.branch ? unitStatus(p.path, u.branch) : null;
            return {
              folderPath: u.folderPath,
              projectPath: p.path,
              branch: u.branch,
              kind: u.kind,
              isCurrent: u.isCurrent,
              attention:
                st !== null && needsAttention(st, { viewer: forgeViewer(p.path), requested: requestedReviews(p.path) }),
              prKnown: st !== null,
              pullRequest: st?.pullRequest
                ? { number: st.pullRequest.number, state: st.pullRequest.state, title: st.pullRequest.title }
                : null,
              madeBy: u.madeBy,
            };
          }),
        ),
      ),
    (units) => later(() => noteForgeUnits(units)),
  );

  createEffect(
    () => [spacesWithHome(), origins()] as const,
    ([spaces, urls]) => later(() => noteNavTree(spaces, urls)),
  );

  // Attention, the one input the store cannot see for itself: it is the sidebar
  // that knows what is selected, and this component that owns the window-focus
  // listener.
  const [windowFocused, setWindowFocused] = createSignal(true);
  createEffect(
    () => [props.selected?.sessionId ?? null, windowFocused()] as const,
    ([session, focused]) => noteAttention(session, focused),
  );

  // Turn-level checkpoints (Finding E): snapshot the working tree at each new
  // human prompt, live-tab sessions only, gated by the checkpoints setting.
  // The actual rising-edge detection lives in checkpoints.ts so it can be
  // unit-tested off this component.
  async function refreshCheckpointTicks() {
    if (!appSettings.checkpoints.enabled) return;
    const live = (props.liveTabs ?? []).filter((t) => t.kind === "agent" && t.sessionId);
    if (!live.length) return;
    const allSessions = Object.values(sessions()).flat();
    const ticks = (
      await Promise.all(
        live.map(async (t) => {
          const meta = allSessions.find((s) => s.id === t.sessionId);
          if (!meta) return null;
          const agent = meta.agent ?? "claude";
          const tail = await invoke<{ count: number; last_ts: number }>("session_prompt_tail", {
            path: meta.path,
            agent,
          }).catch(() => null);
          if (!tail) return null;
          return { sessionId: t.sessionId!, repoPath: meta.cwd, promptCount: tail.count, lastPromptTs: tail.last_ts };
        }),
      )
    ).filter((t): t is NonNullable<typeof t> => t != null);
    // Chat sessions checkpoint themselves off their own `turnStarted`, which is
    // the real boundary rather than one inferred from a re-read prompt count.
    // Passing them here keeps the poller's state current without letting it fire
    // a second snapshot for a turn already captured.
    if (ticks.length) await noteCheckpointTicks(ticks, liveChatIds());
  }
  createEffect(
    () => [props.liveTabs, sessions()] as const,
    () => void untrack(refreshCheckpointTicks),
  );

  // Detached sessions (no live tab) cap at the hollow running dot - working/
  // needs-you both need a real PTY to observe, which only a live tab has. The
  // composition, and the two live lists built on it, are `sessionActivity`'s
  // now; what remains here is rendering them.

  // Rollup helper: the per-state counts among every live session that matches
  // `pred`, for a collapsed branch/project row or a non-active space tile's
  // badge (all four states - waiting, executing, idle, running - each with its
  // own glyph + hue).
  function bubbleFor(pred: (s: LiveSessionStatus) => boolean) {
    return rollupStatuses(liveSessionStatuses().filter(pred));
  }

  // Does this live session belong to `u`? Keyed off the unit row Rust placed
  // it under rather than off a per-row session array, so the rollup does not
  // depend on the rows existing.
  function statusInUnit(s: LiveSessionStatus, u: BranchUnit) {
    return inUnit(s.home, u);
  }

  // No session has a row of its own any more, so a rollup is never a second
  // report of something already on screen: the row that shows it is the only
  // place it appears. Whether to count at all is now purely a question of which
  // *rows* are rendered, which each call site knows.
  function bubbleForUnits(us: readonly BranchUnit[]) {
    return bubbleFor((s) => us.some((u) => statusInUnit(s, u)));
  }

  /// The files a catch-up would fight over, for a tooltip rather than a report.
  ///
  /// The clause above them already counts them ("3 files would conflict"), so
  /// listing every one is a second telling that grows without limit: the list
  /// is unbounded, and twenty of them filled a 280px box twenty lines deep.
  /// Three names answer "which ones" for the cases where that is answerable at
  /// a glance, and the rest is a number again.
  function conflictLines(paths: readonly string[]): string[] {
    const CAP = 3;
    if (paths.length <= CAP) return [...paths];
    return [...paths.slice(0, CAP), `+${paths.length - CAP} more files`];
  }

  // The rollup badge, as every row here wants it: an accessor in, a node out.
  // `StatusBubble` owns the states and their order; this is only the shorthand
  // that keeps a call site reading as the row it belongs to.
  const statusBubble = (get: () => Rollup | null) => <StatusBubble rollup={get} />;

  // The one door a repo needs, on the repo's own row: an account for its host,
  // or a choice between the accounts that host already has.
  //
  // Here rather than on a branch row because neither question is about a branch.
  // Drawn per branch, "add an account" had to be suppressed on all but one row,
  // and the only rule for picking that row was positional: filtering moved the
  // door, truncation hid it behind `+N`, and collapsing the project took it away
  // entirely - which is when a tidy sidebar is hardest to sign in from.
  function forgeDoorNode(p: Project) {
    const door = createMemo(() =>
      forgeDoor({ origin: origins()[p.path], hosts: forgeHosts(), paused: forgePause(p.path) }),
    );
    const connect = () => {
      const d = door();
      return d?.kind === "connect" ? d : null;
    };
    const pickItems = (): MenuItem[] => {
      const repo = forgeRepo(p.path);
      if (repo?.kind !== "pick") return [];
      return [
        { heading: `${repo.host} account` },
        ...repo.candidates.map((a) => ({
          label: accountWithAccess(p.path, a),
          onClick: () => void pickForgeAccount(p.path, a.id).catch((e) => setError(forgeErrorMessage(e))),
        })),
      ];
    };
    return (
      <>
        <Show when={connect()}>
          {(c) => (
            <Tooltip
              as="button"
              type="button"
              class={rows.rowGlyph}
              aria-label={`${p.name}: add an account for ${c().host}`}
              label={c().title}
              data-forge-door="connect"
              onClick={(e: MouseEvent) => {
                e.stopPropagation();
                emitWith<OpenSettings>(OPEN_SETTINGS, { entry: "forge" });
              }}
            >
              <Icon icon={Plug} />
            </Tooltip>
          )}
        </Show>
        {/* Ahead of the doors below, because it outranks them: an account that
            exists and is signed in still cannot see this repo, so "add an
            account" would send the user to fix something that is not broken. */}
        <Show when={forgeOrgNotice(p.path)}>
          {(notice) => (
            <Tooltip
              as="button"
              type="button"
              class={rows.rowGlyph}
              aria-label={`${p.name}: ${notice().message}`}
              label={`${notice().message} ${notice().action}.`}
              data-forge-door="orgUnapproved"
              onClick={(e: MouseEvent) => {
                e.stopPropagation();
                emitWith<OpenSettings>(OPEN_SETTINGS, { entry: "forge" });
              }}
            >
              <Icon icon={ShieldAlert} />
            </Tooltip>
          )}
        </Show>
        <Show when={door()?.kind === "pickAccount"}>
          {/* The row toggles the project on click, which picking must not also do. */}
          <span onClick={(e) => e.stopPropagation()}>
            <Dropdown as="span" items={pickItems()} placement="bottom-end" aria-label={`Pick an account for ${p.name}`}>
              <Tooltip
                as="button"
                type="button"
                class={rows.rowGlyph}
                aria-label={`Pick an account for ${p.name}`}
                label="Pick which account this repo uses"
                data-forge-door="pickAccount"
              >
                <Icon icon={UserRound} />
              </Tooltip>
            </Dropdown>
          </span>
        </Show>
      </>
    );
  }

  // Only once a second account exists: with one, every repo is on it.
  function accountAvatarNode(p: Project) {
    const account = () => (forgeAccountCount() >= 2 ? forgeAccountOf(p.path) : null);
    return (
      <Show when={account()}>
        {(a) => (
          <Tooltip
            as="span"
            class={rows.accountAvatar}
            role="img"
            aria-label={`${p.name}: ${forgeAccountName(a())}`}
            label={forgeAccountName(a())}
            data-forge-account={a().id}
          >
            <Show when={forgeAvatar(a())} fallback={forgeAccountName(a()).slice(0, 1).toUpperCase()}>
              {(url) => <img src={url()} alt="" draggable="false" />}
            </Show>
          </Tooltip>
        )}
      </Show>
    );
  }

  async function openReview(p: Project, number: number) {
    try {
      const folder = await invoke<string>("create_review_worktree", { projectPath: p.path, number });
      await loadConfig();
      await navigateTo({ folder, select: true });
    } catch (e) {
      setError(errorText(e));
    }
  }

  function reviewRequestsNode(p: Project) {
    const pending = createMemo(() =>
      pendingReviews(
        reviewRequests(p.path),
        p.branchUnits.flatMap((u) => (u.branch ? [u.branch] : [])),
        (b) => unitStatus(p.path, b)?.pullRequest?.number ?? null,
      ),
    );
    return <ReviewRequests projectName={p.name} pending={pending()} onOpen={(n) => openReview(p, n)} />;
  }

  // Reverse-lookup a session id to its (space, project, unit, session) tuple
  // and select it exactly as clicking its sidebar row would - the notification
  // click handler and the tray's per-session menu entries both focus this way.
  async function selectSessionById(sessionId: string): Promise<boolean> {
    if (selectFromStore(sessionId)) return true;
    // A tray or notification click can carry an id and nothing else, and must
    // work whether or not the sidebar ever opened that folder. The live tab
    // hosting the session is what knows where it lives, so on a miss list that
    // one folder and try again rather than sweeping every space.
    const tab = (props.liveTabs ?? []).find((t) => t.sessionId === sessionId);
    if (!tab) return false;
    await fetchSessions(tab.workspace);
    return selectFromStore(sessionId);
  }

  // The store lookup on its own, so the retry above is one call rather than a
  // copy of the walk.
  function selectFromStore(sessionId: string): boolean {
    const hit = findSession(sessionId);
    if (!hit) return false;
    const root = chatsRoot();
    const chat = root ? chats().find((c) => c.id === chatIdOf(hit.session.cwd, root)) : undefined;
    if (chat) {
      openChat(chat, hit.session);
      return true;
    }
    for (const g of treeSpaces()) {
      for (const p of g.projects) {
        const u = unitAt(p, hit.folder, hit.session.branch);
        if (u) {
          void selectSession(g, p, u, hit.session);
          return true;
        }
      }
    }
    return false;
  }

  // Select the branch-unit that owns `folderPath` (a shell tab's home), the way
  // clicking its branch row would. Used as the tab -> sidebar sync for a tab with
  // no session, and as the fallback when a session tab's session isn't resolvable.
  function selectBranchByFolder(folderPath: string): boolean {
    for (const g of treeSpaces()) {
      for (const p of g.projects) {
        // No branch to go on: `unitAt` falls back to the checkout, which is the
        // only branch of a plain repo a tab can actually be looking at. The first
        // row would be a different one, and selecting it would ask to check it out.
        const u = unitAt(p, folderPath);
        if (u) {
          void selectUnit(g, p, u);
          return true;
        }
      }
    }
    return false;
  }

  // Select a unit inside `project`, reading the tree loadConfig has just
  // re-discovered rather than the caller's copy of it. A plain repo's branch
  // units all share one folder, so callers there match on the branch.
  function selectUnitIn(project: Project, pick: (u: BranchUnit) => boolean): BranchUnit | undefined {
    for (const g of treeSpaces()) {
      for (const p of g.projects) {
        if (!samePath(p.path, project.path)) continue;
        const u = p.branchUnits.find(pick);
        if (u) void selectUnit(g, p, u);
        return u;
      }
    }
    return undefined;
  }

  // The reverse of a sidebar selection driving the terminal: the user clicked a
  // terminal tab, so move our selection to match. Load the owning folder's
  // sessions first (the store may not hold a folder outside the active space
  // yet), then select the session; fall back to selecting the branch if it
  // can't be resolved.
  async function focusFromTerminalTab(d: TerminalTabFocused) {
    if (d.sessionId) {
      // A tab click is on the path of a switch the user is watching, so the
      // listing is fetched only for a session the store does not hold yet.
      if (selectFromStore(d.sessionId)) return;
      if (isChatKey(d.folderPath)) return;
      await fetchSessions(d.folderPath);
      if (await selectSessionById(d.sessionId)) return;
    }
    selectBranchByFolder(d.folderPath);
  }

  // The unit a folder names, and for a worktree project's own folder, which no
  // unit sits in, its checked out unit.
  function locate(folder: string, branch?: string | null) {
    for (const g of treeSpaces()) {
      for (const p of g.projects) {
        const u = unitAt(p, folder, branch);
        if (u) return { g, p, u };
      }
    }
    for (const g of treeSpaces()) {
      const p = g.projects.find((p) => samePath(p.path, folder));
      const u = p?.branchUnits.find((u) => u.kind !== "plain" || u.isCurrent);
      if (p && u) return { g, p, u };
    }
    return undefined;
  }

  // A link or a notification: the space shown, the project open, then the
  // session's tab or the unit. Only a `select` target may check out: a click
  // that said "show me" must not change the tree under whatever else is open.
  // Answers whether the target ended up selected.
  async function navigateTo(t: NavTarget): Promise<boolean> {
    if (t.chat) return openChatById(t.chat);
    if (t.topic) return openTopicAt(t);
    if (t.select && (t.project || t.space)) return switchToPlace(t);
    if (t.project || t.space) {
      showInSpaces(t);
      return false;
    }
    if (t.session && !findSession(t.session) && t.folder) await fetchSessions(t.folder);
    const hit = t.session ? findSession(t.session) : undefined;
    const at = hit ? locate(hit.folder, hit.session.branch) : t.folder ? locate(t.folder, t.branch) : undefined;
    if (!at) {
      if (t.session && (await selectSessionById(t.session))) return true;
      pushToast("That worktree is no longer in Tori.", "info");
      return false;
    }
    if (!t.select && at.u.kind === "plain" && at.u.branch && currentBranch(at.p) !== at.u.branch) {
      pushToast(`${at.p.name} has another branch checked out, so Tori left it as it is.`, "info");
      return false;
    }
    const was = activeSpaceName();
    setActiveSpaceName(at.g.name);
    const next = new Set([...expanded(), pkey(at.g, at.p)]);
    const stack = shownPr(at.p, at.u)?.stack;
    if (stack) next.delete(skey(at.g, at.p, stack.number));
    setExpanded(next);
    if (t.select) {
      const ok = hit ? await selectSession(at.g, at.p, at.u, hit.session) : await selectUnit(at.g, at.p, at.u);
      if (!ok) setActiveSpaceName(was);
      return ok;
    }
    if (hit) void selectSession(at.g, at.p, at.u, hit.session);
    else void selectUnit(at.g, at.p, at.u);
    return true;
  }

  function openChatById(id: string): boolean {
    const c = chats().find((c) => c.id === id);
    if (!c) {
      pushToast("That chat is no longer in Tori.", "info");
      return false;
    }
    openChat(c);
    return true;
  }

  async function openTopicAt(t: NavTarget): Promise<boolean> {
    const f = topics().find((f) => f.id === t.topic);
    if (!f) {
      pushToast("That Topic is no longer in Tori.", "info");
      return false;
    }
    if (t.session && !findSession(t.session)) await fetchSessions(topicKey(f.id));
    openTopic(f, t.root ?? null, t.session ? findSession(t.session)?.session : undefined);
    return true;
  }

  function switchToPlace(t: NavTarget): boolean {
    const g = t.project
      ? treeSpaces().find((g) => g.projects.some((p) => samePath(p.path, t.project!)))
      : spacesWithHome().find((g) => spaceLabel(g.name) === t.space);
    if (!g) {
      pushToast(`That ${t.project ? "project" : "space"} is no longer in Tori.`, "info");
      return false;
    }
    if (g.name === GLOBAL_KEY) switchToGlobal();
    else switchSpace(g);
    const p = g.projects.find((p) => samePath(p.path, t.project ?? ""));
    if (p) setExpanded(new Set([...expanded(), pkey(g, p)]));
    return true;
  }

  // The browser extension's new chat: nothing runs until the person sends it.
  async function draftFromBrowser(d: { folder: string; text: string; attach: string[] }) {
    const at = locate(d.folder);
    if (!at || !(await navigateTo({ folder: d.folder }))) return;
    emitWith<NewChatAt>(NEW_CHAT_AT, {
      folderPath: at.u.folderPath,
      projectName: at.p.name,
      prompt: d.text,
      attach: d.attach,
    });
  }

  // A project or space a prompt referenced: shown, with nothing selected, so
  // a click on a reference never moves what the editor and terminal are on.
  function showInSpaces(t: NavTarget) {
    const spaces = treeSpaces();
    const g = t.project
      ? spaces.find((g) => g.projects.some((p) => samePath(p.path, t.project!)))
      : spaces.find((g) => spaceLabel(g.name) === t.space);
    if (!g) {
      pushToast(`That ${t.project ? "project" : "space"} is no longer in Tori.`, "info");
      return;
    }
    setActiveSpaceName(g.name);
    const p = g.projects.find((p) => samePath(p.path, t.project ?? ""));
    if (p) setExpanded(new Set([...expanded(), pkey(g, p)]));
  }

  // A History row was acted on. The dropdown has no access to the selection
  // chain (and so to `ensureBranch`'s plain-repo checkout guard), the rename
  // prompt or the delete confirm, so it names the session and the sidebar does
  // exactly what its own row does - one implementation of each action rather
  // than a second copy in the terminal pane.
  async function runSessionAction(d: SessionAction) {
    if (d.action === "open") {
      await selectSessionById(d.sessionId);
      return;
    }
    const hit = findSession(d.sessionId);
    if (!hit) return;
    if (d.action === "rename") await renameSession(hit.session);
    else await deleteSession(hit.session);
  }

  // Every window listener is registered here in the body, not in the async
  // `onMount` below. None of them needs an await, and the five awaited Tauri
  // `listen` calls in there are a window during which an event fired at startup
  // lands on nobody. Tab focus is the one that made this load-bearing: with the
  // sidebar's session rows gone it is the *only* thing that turns a session into
  // the selection, so dropping one leaves the editor's Session panel blank with
  // nothing left to click to fix it.
  onCleanup(onWith<SessionAction>(SESSION_ACTION, (d) => void runSessionAction(d)));
  onCleanup(
    onWith<NavTarget>(NAVIGATE, (t) => {
      void navigateTo(t).then((ok) => {
        if (ok && t.file) setPendingFileOpen({ path: t.file, line: t.line, diff: t.diff, at: Date.now() });
        if (ok && t.panel) emitWith<SetRightMode>(SET_RIGHT_MODE, { mode: t.panel });
      });
    }),
  );
  // The tab draws first: selecting its session wakes everything that reads the
  // selection, and that work would otherwise land inside the tab's first frame.
  onCleanup(onWith<TerminalTabFocused>(TERMINAL_TAB_FOCUSED, (d) => afterPaint(() => void focusFromTerminalTab(d))));
  onCleanup(
    onWith<OpenChat>(OPEN_CHAT, ({ id }) => {
      const c = chats().find((c) => c.id === id);
      if (c) openChat(c);
    }),
  );
  // "Delete the branch" from the Pull Requests panel, after it landed one.
  //
  // Routed here rather than done there because this is where the guards live: a
  // dirty worktree, unpushed commits, and agents still running in the folder.
  // The unit's own kind picks which dialog it gets, since a worktree removal is
  // a folder removal and a plain branch is not.
  onCleanup(
    onWith<RemoveBranchUnit>(REMOVE_BRANCH_UNIT, (d) => {
      for (const g of treeSpaces()) {
        for (const p of g.projects) {
          if (p.path !== d.projectPath) continue;
          const u = p.branchUnits.find((u) => u.branch === d.branch);
          if (!u) continue;
          if (u.kind === "worktree") openRemoveWorktree(p, u);
          else openRemoveBranch(p, u);
          return;
        }
      }
      setError(`No branch unit named "${d.branch}" is open in this project.`);
    }),
  );
  // "New branch from base" in the Pull Requests panel. Routed here for the same
  // reason the removal is: this owns the branch-unit list, and the project's own
  // kind is what says whether it gets a worktree or a branch.
  onCleanup(
    onWith<AddBranchUnit>(ADD_BRANCH_UNIT, (d) => {
      for (const g of treeSpaces()) {
        for (const p of g.projects) {
          if (p.path !== d.projectPath) continue;
          const kind = projectUnitKind(p);
          if (kind !== "plain" && kind !== "worktree" && kind !== "incomplete") {
            setError(`"${p.name}" has no branches to add to.`);
            return;
          }
          void openBranchDialog(p, kind === "plain" ? "branch" : "worktree", d.name ?? d.base ?? undefined, d.issue);
          return;
        }
      }
      setError(`No project at "${d.projectPath}" is open here.`);
    }),
  );
  onCleanup(
    onWith<OpenReview>(OPEN_REVIEW, (d) => {
      const p = treeSpaces()
        .flatMap((g) => g.projects)
        .find((q) => q.path === d.projectPath);
      if (p) void openReview(p, d.number);
      else setError(`No project at "${d.projectPath}" is open here.`);
    }),
  );
  function selectedUnit(): { g: Group; p: Project; u: BranchUnit } | null {
    const sel = props.selected;
    if (!sel || (sel.kind ?? "unit") !== "unit") return null;
    for (const g of treeSpaces()) {
      const p = g.projects.find((q) => q.path === sel.projectPath);
      const u = p?.branchUnits.find((x) => x.folderPath === sel.folderPath && x.branch === sel.branch);
      if (p && u) return { g, p, u };
    }
    setError(`No branch unit named "${sel.branch}" is open in this project.`);
    return null;
  }
  function issueCommand(unlink: boolean) {
    const sel = props.selected;
    if (sel?.kind === "topic") {
      const topic = topics().find((t) => t.id === sel.topicId);
      if (topic) void (unlink ? topicActions.unlinkIssue(topic) : topicActions.linkIssue(topic));
      return;
    }
    const at = selectedUnit();
    if (at) void (unlink ? unlinkUnitIssue(at.p, at.u) : linkUnitIssue(at.p, at.u));
  }
  onCleanup(onEvent(LINK_ISSUE, () => issueCommand(false)));
  onCleanup(onEvent(UNLINK_ISSUE, () => issueCommand(true)));
  onCleanup(
    onEvent(OPEN_GRAPH, () => {
      const at = selectedUnit();
      if (at) void openGraph(at.g, at.p, at.u);
    }),
  );
  onCleanup(onEvent(NEW_TOPIC, () => topicActions.openNew(activeSpace()?.name)));
  onCleanup(onEvent(NEW_SPACE, () => addSpace()));
  onCleanup(
    onEvent(NEW_PROJECT, () => {
      const g = activeSpace();
      if (g) openNewProject(g);
      else setError("Global has no folder to make a project in. Switch to a space first.", "info");
    }),
  );
  onCleanup(onEvent(ATTACH_FOLDER, () => void attachFolder()));
  onCleanup(onEvent(SPACE_SETTINGS, () => setSpaceSettings(activeSpace()?.name ?? GLOBAL_KEY)));
  onCleanup(onEvent(SESSIONS_REFRESH, () => refreshSessions()));
  onCleanup(onEvent(COLLAPSE_PROJECTS, () => setProjectsOpen(false)));
  onCleanup(onEvent(EXPAND_PROJECTS, () => setProjectsOpen(true)));
  // Deferred to the next frame so focus lands after the sidebar is revealed
  // (App un-hides it on the same event; a synchronous focus would hit a
  // display:none element and be dropped).
  // Opens it when it is closed; the input focuses itself on mount, so this only
  // has to reach for the field when it was already there.
  onCleanup(
    onEvent(FOCUS_SEARCH, () => {
      if (!searching()) return setSearching(true);
      requestAnimationFrame(() => searchEl?.select());
    }),
  );

  const pickFolder = (prompt: string) =>
    invoke<string | null>("pick_folder", { prompt }).catch((e) => {
      setError(String(e));
      return null;
    });

  const [unfinished, setUnfinished] = createSignal<PlannedMove[] | null>(null);
  const [grouping, setGrouping] = createSignal(false);
  onCleanup(onEvent(OPEN_GROUPING, () => setGrouping(true)));
  onSettled(() => {
    void unfinishedMoves().then(setUnfinished, (e) => setError(String(e)));
  });

  async function resumeUnfinished() {
    try {
      const done = await resumeMoves();
      setUnfinished(null);
      if (done.warning) setError(done.warning);
    } catch (e) {
      setError(String(e));
      setUnfinished(await unfinishedMoves().catch(() => unfinished()));
    }
    await loadConfig();
  }

  async function attachFolder() {
    const at = await pickFolder("Choose a folder to attach");
    if (at) setAttachAt(at);
  }

  async function locateFolder(p: Project) {
    const at = await pickFolder(`Where is ${p.name} now?`);
    if (!at) return;
    try {
      await invoke("relocate_attached_folder", { old: p.path, new: at });
      await loadConfig();
    } catch (e) {
      setError(String(e));
    }
  }

  // A bare clone's worktrees can sit anywhere, so its folders are its units'.
  const foldersOf = (p: Project) => [...new Set([p.path, ...p.branchUnits.map((u) => u.folderPath)])];
  const topicsHolding = (p: Project) => topics().filter((t) => t.members.some((m) => samePath(m.repoPath, p.path)));
  const detachFacts = (p: Project) => {
    const held = topicsHolding(p);
    const tabs = new Set(
      foldersOf(p).flatMap((f) =>
        liveTabsUnder(f)
          .filter((t) => t.sessionId)
          .map((t) => t.id),
      ),
    );
    return {
      sessions: tabs.size,
      leaves: held.filter((t) => t.members.length > 1).map((t) => t.name),
      empties: held.filter((t) => t.members.length === 1).map((t) => t.name),
    };
  };

  async function confirmDetach() {
    const req = detachReq();
    if (!req) return;
    setDetachReq({ ...req, busy: true });
    const folders = foldersOf(req.p);
    try {
      for (const path of folders) emitWith<PurgeUnderPath>(PURGE_UNDER_PATH, { path });
      for (const t of topicsHolding(req.p)) {
        if (t.members.length === 1) await topicActions.discard(t);
        else await topicActions.dropRepo(t, req.p.path);
      }
      await invoke("detach_folder", { path: req.p.path });
      dropSelectionUnder((f) => folders.some((at) => isUnderPath(f, at)));
      setDetachReq(null);
      await loadConfig();
    } catch (e) {
      setDetachReq(null);
      setError(String(e));
    }
  }

  function openDeleteSpace(g: Space) {
    setDeleteReq({
      mode: "space",
      name: g.name,
      path: g.path,
      entries: g.projects.map((p) => ({ name: p.name, kind: "repo", dirty: false, unpushed: false })),
      loading: true,
      runningCount: 0,
      sizeBytes: null,
      artifacts: 0,
    });
    // Only patch the request if it still targets this space (guards a fast re-open).
    const forThis = (fn: (r: NonNullable<ReturnType<typeof deleteReq>>) => typeof r) =>
      setDeleteReq((r) => (r && r.path === g.path ? fn(r) : r));
    invoke<SpacePreview>("space_delete_preview", { path: g.path })
      .then((pv) => forThis((r) => ({ ...r, entries: pv.entries, sizeBytes: pv.sizeBytes, loading: false })))
      .catch(() => forThis((r) => ({ ...r, loading: false })));
    countRunningAgents(g.path).then((n) => forThis((r) => ({ ...r, runningCount: n })));
    void countArtifacts((a) => a.scope.kind === "space" && a.scope.name === g.name).then((n) =>
      forThis((r) => ({ ...r, artifacts: n })),
    );
  }

  // Open the typed-name confirmation for removing a non-git project folder. Reuses
  // the space delete dialog (same blast-radius preview) with folder wording; the
  // `folder` mode routes confirm to `remove_folder`.
  function openRemoveFolder(p: Project) {
    setDeleteReq({
      mode: "folder",
      name: p.name,
      path: p.path,
      entries: [],
      loading: true,
      runningCount: 0,
      sizeBytes: null,
      artifacts: 0,
    });
    const forThis = (fn: (r: NonNullable<ReturnType<typeof deleteReq>>) => typeof r) =>
      setDeleteReq((r) => (r && r.path === p.path ? fn(r) : r));
    invoke<SpacePreview>("space_delete_preview", { path: p.path })
      .then((pv) => forThis((r) => ({ ...r, entries: pv.entries, sizeBytes: pv.sizeBytes, loading: false })))
      .catch(() => forThis((r) => ({ ...r, loading: false })));
    countRunningAgents(p.path).then((n) => forThis((r) => ({ ...r, runningCount: n })));
  }

  // Open the typed-name confirmation for removing a git project (plain repo or
  // worktree container). Uses `project_delete_preview`, whose first entry is the
  // repo root's own uncommitted/unpushed state (a plain repo's key signal); the
  // `project` mode routes confirm to `remove_project`.
  function openRemoveProject(p: Project) {
    setDeleteReq({
      mode: "project",
      name: p.name,
      path: p.path,
      entries: [],
      loading: true,
      runningCount: 0,
      sizeBytes: null,
      artifacts: 0,
    });
    const forThis = (fn: (r: NonNullable<ReturnType<typeof deleteReq>>) => typeof r) =>
      setDeleteReq((r) => (r && r.path === p.path ? fn(r) : r));
    invoke<SpacePreview>("project_delete_preview", { path: p.path })
      .then((pv) => forThis((r) => ({ ...r, entries: pv.entries, sizeBytes: pv.sizeBytes, loading: false })))
      .catch(() => forThis((r) => ({ ...r, loading: false })));
    countRunningAgents(p.path).then((n) => forThis((r) => ({ ...r, runningCount: n })));
  }

  // A folder is going away. A unit selection under it clears; a Topic whose
  // active member is under it moves to its next present root and only clears
  // when none remains, so removing one member never closes the Topic.
  function dropSelectionUnder(gone: (folder: string) => boolean) {
    const sel = props.selected;
    if (!sel) return;
    if (sel.kind === "topic") {
      const roots = (sel.roots ?? []).filter((r) => !gone(r));
      if (sel.activeRoot && !gone(sel.activeRoot)) return;
      if (!roots.length) props.onSelect(null);
      else props.onActiveRoot?.(roots[0]);
      return;
    }
    if (gone(sel.folderPath)) props.onSelect(null);
  }

  // Runs before the removal, so no pane is left on a folder that is about to
  // vanish. A plain unit off the current branch is skipped: picking it checks out.
  function selectNeighbourOf(p: Project, u: BranchUnit) {
    const sel = props.selected;
    const gone = (f: string) => isUnderPath(f, u.folderPath);
    if (!sel || sel.kind === "topic" || !gone(sel.folderPath)) return dropSelectionUnder(gone);
    const g = treeSpaces().find((g) => g.projects.includes(p));
    const at = p.branchUnits.indexOf(u);
    const usable = (x: BranchUnit) =>
      x !== u && !gone(x.folderPath) && (x.kind === "worktree" || (x.kind === "plain" && x.isCurrent));
    const next =
      p.branchUnits.slice(at + 1).find(usable) ?? p.branchUnits.slice(0, Math.max(at, 0)).reverse().find(usable);
    if (g && next) void selectUnit(g, p, next);
    else props.onSelect(null);
  }

  // Confirmed: tear down PTYs + editor tabs under the target BEFORE the native
  // delete (so no agent writes into a vanishing cwd), then remove the folder and
  // clear the selection if it pointed inside. Routes by mode: a space calls
  // `delete_space`, a plain folder `remove_folder`, a git project `remove_project`.
  async function discardSpaceTopics(space: string) {
    for (const t of topics().filter((t) => inSpace(t, space))) await topicActions.discard(t);
  }

  async function confirmDeleteSpace(dropArtifacts: boolean) {
    const req = deleteReq();
    if (!req) return;
    setDeleteReq(null);
    const cmd = req.mode === "folder" ? "remove_folder" : req.mode === "project" ? "remove_project" : "delete_space";
    try {
      if (req.mode === "space") {
        await discardSpaceTopics(req.name);
        for (const c of chats().filter((c) => c.space === req.name)) {
          for (const s of c.sessions) await tearDownSession(s);
          purgeWorkspace(chatKey(c.id));
          forgetChat(c.id);
          if (selectedChatId() === c.id) props.onSelect(null);
        }
      }
      emitWith<PurgeUnderPath>(PURGE_UNDER_PATH, { path: req.path });
      await invoke(cmd, req.mode === "space" ? { path: req.path, dropArtifacts } : { path: req.path });
      dropSelectionUnder((f) => isUnderPath(f, req.path));
      await loadConfig();
    } catch (e) {
      setError(String(e));
    }
  }

  // Persist expansion state so the tree reopens where you left it.
  createEffect(
    () => [...expanded()],
    (open) => {
      try {
        localStorage.setItem(LS_EXPANDED, JSON.stringify(open));
      } catch {
        // ignore quota
      }
    },
  );

  // Latest request wins: a worktree made and then recorded raises two changes
  // in a row, and the older answer landing last would drop what the newer saw.
  let configSeq = 0;
  async function loadConfig() {
    const mine = ++configSeq;
    try {
      const cfg = await invoke<ResolvedConfig>("get_config");
      if (mine !== configSeq) return;
      setSpaceDirs(cfg.spaces);
      setConfig(cfg);
      try {
        localStorage.setItem(LS_CONFIG, JSON.stringify(cfg));
      } catch {
        // ignore quota
      }
      setError("");
      // (Re)install the shallow root watch so external folder creates surface.
      invoke("roots_watch_start", { roots: cfg.roots }).catch(() => {});
      // Every row's sync state: the new ones are computed, the departed ones
      // dropped, and the rest left holding what they had. Fire-and-forget, so a
      // slow batch never holds the tree back from rendering.
      const listed = allSpaces(cfg);
      const owned = listed.flatMap((g) => g.projects.flatMap((p) => p.branchUnits.filter(ownsFolder)));
      invoke("operation_watch_start", { folders: [...new Set(owned.map((u) => u.folderPath))] }).catch(() => {});
      const repos = listed.flatMap((g) =>
        g.projects.filter((p) => !["plain-dir", "converting"].includes(projectUnitKind(p) ?? "")).map((p) => p.path),
      );
      invoke<Record<string, number> | null>("rescue_counts", { repos }).then(
        (counts) => setRescueCounts(counts ?? {}),
        () => {},
      );
      void syncUnits(listed.flatMap((g) => g.projects.flatMap((p) => p.branchUnits)));
      // Seed the adopted set from the first real discovery (idempotent, and a
      // no-op on empty), so existing folders are never flagged historical.
      const folders = listed.flatMap((g) => g.projects.flatMap((p) => p.branchUnits.map((u) => u.folderPath)));
      invoke("seed_adopted", { folders }).catch(() => {});
      // Seed each plain repo's attached-branch set once (origin default, else the
      // checkout), so it shows a sensible branch instead of every local branch.
      const plainRepos = listed
        .flatMap((g) => g.projects)
        .filter((p) => p.branchUnits.some((u) => u.kind === "plain"))
        .map((p) => p.path);
      for (const repo of plainRepos) invoke("seed_attached", { repo }).catch(() => {});
      // Populate the per-project origin URL (fire-and-forget) so the remote menu
      // items resolve to the right variant by the time a menu is opened, and the
      // forge chip knows which remotes its API can actually serve.
      void (async () => {
        const map: Record<string, string | null> = {};
        await Promise.all(
          listed
            .flatMap((g) => g.projects)
            .filter((p) => {
              const k = projectUnitKind(p);
              return k === "plain" || k === "worktree" || k === "incomplete";
            })
            .map(async (p) => {
              try {
                map[p.path] = await invoke<string | null>("git_origin", { projectPath: p.path });
              } catch {
                map[p.path] = null;
              }
            }),
        );
        setOrigins(map);
      })();
      // Only bare containers link `.shared/` into their worktrees, so only they
      // can have a gap. Read here rather than per render: the answer changes
      // when a worktree is created, which is a config change and lands back in
      // this function.
      void (async () => {
        const map: Record<string, number> = {};
        await Promise.all(
          listed
            .flatMap((g) => g.projects)
            .filter((p) => projectUnitKind(p) === "worktree")
            .map(async (p) => {
              map[p.path] = await invoke<number>("shared_drift", { container: p.path }).catch(() => 0);
            }),
        );
        setSharedGaps(map);
      })();
      // Same shape for the fan-out groups: every git project is asked, since the
      // answer is normally an empty list and the call reconciles the map against
      // git, which is what keeps a group whose worktree was removed outside Tori
      // from rendering at all.
      void (async () => {
        const map: Record<string, AttemptRecord[]> = {};
        await Promise.all(
          listed
            .flatMap((g) => g.projects)
            .filter((p) => gitProject(p))
            .map(async (p) => {
              try {
                map[p.path] = await invoke<AttemptRecord[]>("list_project_attempts", { root: p.path });
              } catch {
                map[p.path] = [];
              }
            }),
        );
        setAttempts(map);
      })();
    } catch (e) {
      if (mine === configSeq) setError(String(e));
    }
  }

  // Open the create-space dialog (needs a root to mkdir under).
  function addSpace() {
    if (!(config()?.roots ?? []).length) return;
    setSpaceReq({ busy: false });
  }

  // Confirmed: the single `add_space` command (mkdir + icon write + one emit).
  // It emits `config://changed`, which drives the reload, so there is no manual
  // loadConfig here. On failure, surface the error and leave the dialog open.
  async function confirmSpace(opts: { name: string; icon: string | null; color: string | null }) {
    if (!spaceReq()) return;
    setSpaceReq({ busy: true });
    try {
      const roots = config()?.roots ?? [];
      if (!roots.length) throw new Error("No base folder configured");
      await invoke("add_space", {
        root: roots[0],
        name: opts.name,
        icon: opts.icon,
        color: opts.color,
      });
      setSpaceReq(null);
    } catch (e) {
      setError(String(e));
      setSpaceReq({ busy: false });
    }
  }

  // Reorder drag lives alongside the tile's existing abs-path drag (which drops a
  // space's project paths into the terminal): the abs-path payload is still set,
  // and `dragSpace` gates the in-bar reorder.
  function onSpaceDragOver(e: DragEvent, g: Group) {
    if (!dragSpace() || dragSpace() === g.name) return;
    e.preventDefault(); // mark this tile a valid drop target
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = railed() ? e.clientY > r.top + r.height / 2 : e.clientX > r.left + r.width / 2;
    setDropHint({ name: g.name, after });
  }

  async function onSpaceDrop(e: DragEvent, g: Group) {
    const from = dragSpace();
    const hint = dropHint();
    setDragSpace(null);
    setDropHint(null);
    if (!from || from === g.name) return;
    e.preventDefault();
    const after = hint?.name === g.name ? hint.after : false;
    // Full new order of space names (persisted so the next reload keeps it).
    const next = visibleSpaces()
      .map((s) => s.name)
      .filter((n) => n !== from);
    let at = next.indexOf(g.name);
    if (at < 0) return;
    if (after) at += 1;
    next.splice(at, 0, from);
    try {
      await invoke("set_space_order", { names: next });
    } catch (err) {
      setError(String(err));
    }
  }

  async function runInTab(g: Space, name: string, url: string, worktreeLayout: boolean, accountId: string | null) {
    const bad = await claimProjectFolder(g.path, name);
    if (bad) return setError(bad);
    let include: string | null;
    try {
      include = await prepareClone(url, accountId);
    } catch (e) {
      return setError(forgeErrorMessage(e));
    }
    setError("");
    emitWith<OpenJob>(OPEN_JOB, projectJob(g.path, name, url, worktreeLayout, include));
  }

  // Open the space-level "New…" dialog.
  function openNewProject(g: Space) {
    setNewReq({ g, busy: false });
  }

  const baseFolder = () => config()?.roots[0];
  const moveTargets = (from: string) =>
    (config()?.spaces ?? []).map((s) => s.name).filter((n) => n !== from && n !== GLOBAL_KEY);

  function moved(warnings: string[]) {
    setNewReq(null);
    setSpaceMoveReq(null);
    if (warnings.length) setError(warnings.join(" "));
    void loadConfig();
  }

  // Confirmed: route by mode. An empty folder is a direct `add_folder` invoke; a
  // clone or bare + worktree runs in a terminal tab (native git progress +
  // ambient auth). url/name pass as positional args (never interpolated), so
  // there is no shell injection.
  async function confirmNewProject(opts: {
    mode: NewProjectMode;
    name: string;
    url: string;
    worktreeLayout: boolean;
    accountId: string | null;
  }) {
    const req = newReq();
    if (!req) return;
    const { g } = req;
    if (opts.mode === "folder") {
      setNewReq({ ...req, busy: true });
      try {
        await invoke("add_folder", { spacePath: g.path, name: opts.name });
        await loadConfig();
        setNewReq(null);
      } catch (e) {
        setError(String(e));
        setNewReq({ ...req, busy: false });
      }
      return;
    }
    // A clone opens a terminal tab; runInTab validates the name and surfaces
    // its own errors, so close the dialog and hand off.
    setNewReq(null);
    await runInTab(g, opts.name, opts.url, opts.worktreeLayout, opts.accountId);
  }

  async function cleanupStub(u: BranchUnit) {
    const ok = await askConfirm({
      title: "Remove this empty container?",
      message: "Deletes the .bare repository and its folder. Any branches only in it are lost.",
      confirmLabel: "Remove",
      danger: true,
    });
    if (!ok) return;
    try {
      await invoke("cleanup_incomplete", { path: u.folderPath });
    } catch (e) {
      setError(String(e));
    }
  }

  async function openConvert(p: Project) {
    setConvertReq({ p, preview: null, refusal: null, blockers: [], busy: false });
    const [preview, refusal] = await invoke<ConversionPreview>("conversion_preview", { projectPath: p.path }).then(
      (v) => [v, null] as const,
      (e) => [null, String(e)] as const,
    );
    const blockers = await convertBlockers(p.path);
    setConvertReq((r) => (r?.p === p ? { ...r, preview, refusal, blockers } : r));
  }

  async function convertBlockers(path: string): Promise<string[]> {
    const running = await countRunningAgents(path);
    const unsaved = unsavedUnder(path).length;
    return [
      ...(running
        ? [
            `${running} terminal or agent tab${running === 1 ? " is" : "s are"} running in this project. Close ${running === 1 ? "it" : "them"} first.`,
          ]
        : []),
      ...(unsaved
        ? [
            `${unsaved} file${unsaved === 1 ? " has" : "s have"} unsaved changes in this project. Save or discard ${unsaved === 1 ? "it" : "them"} first.`,
          ]
        : []),
    ];
  }

  // The checkout's tabs, breakpoints and tree state follow it into the new
  // folder rather than being purged: nothing was deleted, only moved.
  async function runConversion(path: string): Promise<ConversionPreview> {
    const done = await invoke<ConversionPreview>("convert_to_worktree_layout", { projectPath: path });
    moveWorkspaces([{ from: path, to: `${path}/${done.leaf}` }, ...done.tori]);
    return done;
  }

  async function confirmConvert() {
    const req = convertReq();
    if (!req?.preview) return;
    const { p } = req;
    setConvertReq({ ...req, busy: true });
    try {
      const done = await runConversion(p.path);
      setConvertReq(null);
      await loadConfig();
      selectUnitIn(p, (u) => u.branch === done.branch);
    } catch (e) {
      setConvertReq(null);
      setError(String(e));
    }
  }

  async function openRestore(p: Project) {
    setRestoreReq({ p, rescues: null, busy: false });
    try {
      const rescues = await invoke<Rescued[]>("rescue_list", { repo: p.path });
      setRestoreReq((r) => (r?.p === p ? { ...r, rescues } : r));
    } catch (e) {
      setRestoreReq(null);
      setError(errorText(e));
    }
  }

  async function confirmRestore(id: string) {
    const req = restoreReq();
    if (!req) return;
    const { p } = req;
    setRestoreReq({ ...req, busy: true });
    try {
      const folder = await invoke<string>("rescue_restore", { repo: p.path, id });
      setRestoreReq(null);
      await loadConfig();
      selectUnitIn(p, (u) => samePath(u.folderPath, folder));
    } catch (e) {
      setRestoreReq(null);
      setError(errorText(e));
    }
  }

  async function convertForAgent(path: string, undo: boolean): Promise<unknown> {
    if (undo) {
      await invoke("undo_conversion", { projectPath: path });
      await loadConfig();
      return {};
    }
    const blockers = await convertBlockers(path);
    if (blockers.length) throw new Error(blockers.join(" "));
    const done = await runConversion(path);
    await loadConfig();
    return done;
  }

  async function undoConversion(p: Project) {
    try {
      await invoke("undo_conversion", { projectPath: p.path });
      await loadConfig();
    } catch (e) {
      setError(String(e));
    }
  }

  // No confirm: prune only drops git's records of folders that are already gone.
  async function pruneWorktrees(p: Project) {
    try {
      const n = await invoke<number>("prune_worktree_records", { repoPath: p.path });
      setError(
        n === 0
          ? `${p.name} has no stale worktrees.`
          : `Pruned ${n} stale worktree${n === 1 ? "" : "s"} from ${p.name}.`,
        n === 0 ? "info" : "success",
      );
    } catch (e) {
      setError(String(e));
    }
  }

  // --- worktree lifecycle ---

  // Open the removal confirmation for a worktree, then fetch its dirty/unpushed
  // status so the dialog can warn about work about to be lost. The teardown of any
  // live PTYs/editor tabs and the actual delete happen on confirm.
  function openRemoveWorktree(p: Project, u: BranchUnit) {
    setWtReq({
      p,
      u,
      dirty: null,
      unpushed: null,
      hasRemote: null,
      ignoredWork: [],
      submodules: [],
      operation: u.operation ?? null,
      largeFiles: [],
      keepsCopy: null,
      keepsCopyWithBranch: null,
      runningCount: 0,
      busy: false,
    });
    // Count what's running under the worktree (shell tabs + agents), so removal
    // warns before it tears their PTYs down.
    countRunningAgents(u.folderPath).then((n) =>
      setWtReq((r) => (r && r.u.folderPath === u.folderPath ? { ...r, runningCount: n } : r)),
    );
    // Git alone calls a squash-merged branch unpushed once its remote is
    // deleted: no upstream, and its commits are on no remote ref. The merged
    // pull request's head is the proof they were pushed.
    const finished = finishedPr(u.folderPath, u.branch, syncFor(u.folderPath, u.branch));
    const landed =
      finished?.state === "merged" && (finished.relation?.kind === "at" || finished.relation?.kind === "behind");
    invoke<WorktreeStatus>("worktree_status", {
      path: u.folderPath,
    })
      .then((s) =>
        setWtReq((r) =>
          r && r.u.folderPath === u.folderPath
            ? {
                ...r,
                dirty: s.dirty,
                unpushed: s.unpushed && !landed,
                hasRemote: s.hasRemote,
                ignoredWork: s.ignoredWork,
                submodules: s.submodules,
                operation: s.operation,
                largeFiles: s.largeFiles,
                keepsCopy: s.keepsCopy,
                keepsCopyWithBranch: s.keepsCopyWithBranch,
              }
            : r,
        ),
      )
      .catch(() =>
        setWtReq((r) =>
          r && r.u.folderPath === u.folderPath ? { ...r, dirty: false, unpushed: false, hasRemote: false } : r,
        ),
      );
  }

  // Confirmed: tear down any PTYs + editor tabs under the worktree first (so no
  // agent writes into a vanishing cwd). Delete the remote branch first while the
  // local branch's tracking config still exists to resolve it (a failure there is
  // reported but does not abort the removal), then force-remove the worktree,
  // deleting the local branch too when asked. `force` is passed since the dialog has
  // already shown any uncommitted/unpushed warning.
  async function confirmRemoveWorktree(opts: { deleteLocal: boolean; deleteRemote: boolean }) {
    const req = wtReq();
    if (!req) return;
    const { p, u } = req;
    setWtReq({ ...req, busy: true });
    selectNeighbourOf(p, u);
    emitWith<PurgeUnderPath>(PURGE_UNDER_PATH, { path: u.folderPath });
    try {
      if (opts.deleteRemote && u.branch) {
        try {
          await invoke("delete_remote_branch", { repo: p.path, branch: u.branch });
        } catch (e) {
          setError(`Remote branch not deleted: ${String(e)}`);
        }
      }
      if (opts.deleteLocal && u.branch) {
        await invoke("remove_worktree_and_branch", {
          repoPath: p.path,
          worktreePath: u.folderPath,
          branch: u.branch,
          force: true,
        });
      } else {
        await invoke("remove_worktree", { repoPath: p.path, worktreePath: u.folderPath, force: true });
      }
      setWtReq(null);
      await loadConfig();
    } catch (e) {
      setWtReq(null);
      setError(String(e));
    }
  }

  // --- plain-dir git lifecycle ---

  // Open the "Initialize git" dialog for a non-git folder.
  function openInitGit(p: Project) {
    setInitReq({ p, busy: false });
  }

  // Confirmed: initialize git in the folder, in place. `bare` picks the layout (a
  // normal `git init` vs a `.bare` + worktree container); a given URL is set as
  // origin afterward (both layouts support it). Re-discovers on success.
  async function confirmInitGit(opts: { branch: string; url: string; bare: boolean }) {
    const req = initReq();
    if (!req) return;
    const { p } = req;
    setInitReq({ ...req, busy: true });
    try {
      if (opts.bare) {
        await invoke("bare_init", { projectPath: p.path, branch: opts.branch || null });
      } else {
        // git_init returns whether an initial commit was made; a false means git has
        // no identity, so the repo is unborn (branches can't be created yet).
        const committed = await invoke<boolean>("git_init", {
          projectPath: p.path,
          branch: opts.branch || null,
        });
        if (!committed) {
          setError(
            "Repo created, but git has no user.name/user.email set, so no initial commit was made. Configure a git identity, then commit to start creating branches.",
            "info",
          );
        }
      }
      if (opts.url) {
        await invoke("git_remote_add", { projectPath: p.path, url: opts.url });
      }
      setInitReq(null);
      await loadConfig();
    } catch (e) {
      setInitReq(null);
      setError(String(e));
    }
  }

  // Open the origin dialog, on the URL the repo has *now* rather than on the
  // cached one: the map is refreshed per config load, and this is the one place
  // the exact current value is the thing being compared against.
  async function openOrigin(p: Project) {
    let current = origins()[p.path] ?? null;
    try {
      current = await invoke<string | null>("git_origin", { projectPath: p.path });
    } catch {
      /* fall through with whatever the map had */
    }
    setOriginReq({ p, current, busy: false });
  }

  // Confirmed: point origin at the new URL. `git_remote_add` does a set-url when
  // origin already exists, so the same command sets a first one and replaces an
  // existing one. Note: remote-tracking refs (refs/remotes/origin/*) keep their
  // old state until the next fetch; pointing at a *different* repo leaves stale
  // tracking branches (and any worktree upstreams) until you fetch.
  async function confirmOrigin(url: string) {
    const req = originReq();
    if (!req) return;
    setOriginReq({ ...req, busy: true });
    try {
      await invoke("git_remote_add", { projectPath: req.p.path, url });
      setOrigins((m) => ({ ...m, [req.p.path]: url }));
      setOriginReq(null);
    } catch (e) {
      setOriginReq(null);
      setError(String(e));
    }
  }

  // --- plain-repo branch actions (attach/detach model) ---

  const hasOrigin = (p: Project) => (origins()[p.path] ?? null) !== null;

  /** Whether a fetch on `repo` is news for the open picker. A container's fetch
   *  is reported once for the container when Tori ran it and once per folder in
   *  it when the sweep did, and both mean the same refs moved. */
  const coversPicker = (req: NonNullable<ReturnType<typeof branchReq>>, repo: string) =>
    req.p.path === repo || req.p.branchUnits.some((u) => u.folderPath === repo);

  // Repos already warned about a missing credential helper, so the notice fires
  // once per session, not on every fetch.
  const helperWarned = new Set<string>();
  // Only these fetches are this listener's to report: `fetchIn` toasts its own
  // failure, and a second unnamed copy of it would land beside that one.
  const loudFetches = new Set<string>();

  // Kick the loud fetch, the one that may stop and ask: a one-time (per session)
  // warning when no credential helper will cache the login, then the fetch
  // itself. The git://fetch-done handler folds what lands into the open picker.
  function beginBackgroundFetch(repo: string) {
    if (!helperWarned.has(repo)) {
      helperWarned.add(repo);
      invoke<boolean>("git_has_credential_helper", { repo })
        .then((has) => {
          if (!has) {
            setError(
              "No git credential helper configured - you'll be prompted every fetch. Configure one (e.g. osxkeychain) to cache credentials.",
              "info",
            );
          }
        })
        .catch(() => {});
    }
    loudFetches.add(repo);
    invoke("git_fetch", { repo }).catch((e) => {
      loudFetches.delete(repo);
      // No thread started, so no done or error event is coming: the picker's
      // own pulse has to be put out from here or it runs forever.
      setBranchReq((r) => (r && coversPicker(r, repo) ? { ...r, fetching: false } : r));
      setError(`${placeLabel(repo)}: ${String(e)}`);
    });
  }

  // Open the add-branch / add-worktree dialog: list what is local and what the
  // last fetch left on disk, both of which are ref reads and neither of which
  // touches the network. One dialog for the two menu rows, because the question
  // is the same and only what is done with the answer differs.
  async function openBranchDialog(p: Project, mode: "branch" | "worktree", prefill?: string, issueKey?: string) {
    let branches: Branch[];
    try {
      branches = await invoke<Branch[]>("list_branches", { path: p.path });
    } catch (e) {
      return setError(String(e));
    }
    // The remote list used to arrive only with `git://fetch-done`, which made
    // the whole picker wait on a network round trip for refs that were already
    // in `refs/remotes` - and show nothing at all offline. It is a
    // `for-each-ref`: hundreds of branches cost milliseconds.
    const remotes = await invoke<string[]>("list_remote_branches", { repo: p.path }).catch(() => []);
    // What a new branch starts on. Origin's default is the answer nearly every
    // time; a repo with no origin has none, and where HEAD is standing is the
    // next best thing (and what creating a branch did before it was asked).
    const fallback = branches.find((b) => b.current)?.name;
    const baseDefault =
      (await invoke<string | null>("repo_default_branch", { repo: p.path }).catch(() => null)) ?? fallback;
    // A branch the tree already shows is listed but refused: it is still an
    // answer to "which branches are there" and not one to "which do you want".
    const shown = mode === "worktree" ? "worktree" : "plain";
    const issues = await invoke<boolean>("issues_source", { projectPath: p.path }).catch(() => false);
    setBranchReq({
      p,
      mode,
      locals: branches.map((b) => b.name),
      remotes,
      taken: p.branchUnits.filter((u) => u.kind === shown && u.branch).map((u) => u.branch as string),
      fetching: false,
      deleting: null,
      busy: false,
      prefill,
      baseDefault,
      issues,
      issueKey,
    });
    // Quiet and floored at the schedule's cadence, so opening the picker on a
    // container the sweep just covered costs nothing and can never stop to ask
    // for a password. What lands folds in; nothing waits on it. The header's
    // own Fetch is the one that goes and looks properly.
    if (hasOrigin(p)) fetchRootIfStale(p.path);
  }

  // The picker's Fetch: the loud one, with the askpass bridge behind it, for
  // when the branch you are looking for is not in the list. `fetching` is set
  // here rather than on the quiet fetch above because this is the only one that
  // is certain to report back.
  function fetchForBranchDialog() {
    const req = branchReq();
    if (!req || req.fetching) return;
    setBranchReq({ ...req, fetching: true });
    beginBackgroundFetch(req.p.path);
  }

  /** Rewrite the armed delete, if it is still the one that asked. */
  const forDeleting = (
    branch: string,
    fn: (d: { branch: string; unpushed: boolean | null; busy: boolean }) => typeof d,
  ) => setBranchReq((r) => (r?.deleting?.branch === branch ? { ...r, deleting: fn(r.deleting) } : r));

  // Arm the picker's delete: the confirm strip goes up at once and the one fact
  // that decides whether this is safe - commits the remote has never seen -
  // fills in behind it, exactly as the tree's own removal dialog does it.
  function askDeleteBranchInPicker(branch: string) {
    const req = branchReq();
    if (!req || req.deleting) return;
    setBranchReq({ ...req, deleting: { branch, unpushed: null, busy: false } });
    invoke<{ unpushed: boolean; hasRemote: boolean }>("branch_status", { repo: req.p.path, branch })
      .then((s) => forDeleting(branch, (d) => ({ ...d, unpushed: s.unpushed })))
      .catch(() => forDeleting(branch, (d) => ({ ...d, unpushed: false })));
  }

  // Confirmed: `git branch -D` through the same command the tree's removal uses,
  // then re-read the branch list rather than splicing the row out, because the
  // delete also prunes the store entry and the truth is cheap to ask for.
  async function confirmDeleteBranchInPicker() {
    const req = branchReq();
    const deleting = req?.deleting;
    if (!req || !deleting || deleting.busy) return;
    setBranchReq({ ...req, deleting: { ...deleting, busy: true } });
    try {
      await invoke("delete_branch", { repo: req.p.path, branch: deleting.branch });
    } catch (e) {
      setBranchReq((r) => (r ? { ...r, deleting: null } : r));
      return setError(String(e));
    }
    const locals = await invoke<Branch[]>("list_branches", { path: req.p.path })
      .then((bs) => bs.map((b) => b.name))
      .catch(() => req.locals.filter((name) => name !== deleting.branch));
    setBranchReq((r) => (r ? { ...r, locals, deleting: null } : r));
  }

  // Confirmed. Where the branch was found is what says how to add it, and the
  // dialog carries that rather than this re-deriving it from the name: a local
  // branch attaches, a remote-only one attaches with tracking, and a name that
  // is neither is created on the base the dialog names and checked out.
  async function confirmAddBranch(pick: BranchPick) {
    const req = branchReq();
    if (!req) return;
    const { p, mode } = req;
    setBranchReq({ ...req, busy: true });
    try {
      if (pick.issue) return await startFromIssue(p, mode, pick, pick.issue);
      if (mode === "worktree") {
        // create_worktree DWIMs the target itself (an existing local checks out,
        // a remote-only name is tracked, a brand-new name starts a branch off
        // `base`, or off origin's default when there is none), so the kind is
        // the dialog's business here and not this command's. It answers the
        // folder it made, which is the only thing that tells one worktree row
        // from another.
        const folder = await invoke<string>("create_worktree", {
          repoPath: p.path,
          branch: pick.name,
          base: pick.base ?? null,
        });
        setBranchReq(null);
        await loadConfig();
        const unit = selectUnitIn(p, (u) => samePath(u.folderPath, folder));
        const at = unit?.folderPath ?? folder;
        emitWith<DraftIntoNew>(DRAFT_INTO_NEW, { workspace: at, root: at, projectName: p.name });
        return;
      }
      if (pick.kind === "remote") {
        await invoke("attach_remote_branch", { repo: p.path, branch: pick.name });
      } else if (pick.kind === "local") {
        await invoke("attach_branch", { repo: p.path, branch: pick.name });
      } else {
        await invoke("new_branch", { repo: p.path, branch: pick.name, base: pick.base ?? null });
        await invoke("git_checkout", { repoPath: p.path, branch: pick.name });
      }
      setBranchReq(null);
      await loadConfig();
      // Naming a branch that did not exist is asking to work on it, and git is
      // already on it: land the selection there too. Attaching an existing
      // branch is not, and selecting it would raise the checkout confirm.
      if (pick.kind === "new") selectUnitIn(p, (u) => u.branch === pick.name);
    } catch (e) {
      setBranchReq(null);
      setError(errorText(e));
    }
  }

  // Started from an issue. Linking goes first because the host makes the
  // branch; after that it is added like any other branch, tracking the one the
  // host made, then the unit remembers its issue and opens on a draft of it.
  async function startFromIssue(
    p: Project,
    mode: "branch" | "worktree",
    pick: BranchPick,
    from: { issue: Issue; link: boolean },
  ) {
    const { issue, link } = from;
    if (link) {
      const outcome = await invoke<LinkOutcome>("issues_link", {
        projectPath: p.path,
        key: issue.key,
        branch: pick.name,
        base: pick.base ?? null,
      });
      if (outcome === "unlinked") {
        setError(`${pick.name} was already on GitHub, so it is not linked to ${issue.display}`, "info");
      }
    }
    let folder = p.path;
    if (mode === "worktree") {
      // No base once linked: with none, `create_worktree` fetches and tracks
      // the matching remote branch, which is the one the host just made.
      folder = await invoke<string>("create_worktree", {
        repoPath: p.path,
        branch: pick.name,
        base: link ? null : (pick.base ?? null),
      });
    } else {
      if (link || pick.kind === "remote") await invoke("attach_remote_branch", { repo: p.path, branch: pick.name });
      else if (pick.kind === "local") await invoke("attach_branch", { repo: p.path, branch: pick.name });
      else await invoke("new_branch", { repo: p.path, branch: pick.name, base: pick.base ?? null });
      await invoke("git_checkout", { repoPath: p.path, branch: pick.name });
    }
    await invoke("issues_record", { projectPath: p.path, branch: pick.name, issue: unitIssueOf(issue) }).catch((e) =>
      setError(errorText(e)),
    );
    setBranchReq(null);
    await loadConfig();
    const unit = selectUnitIn(p, (u) =>
      mode === "worktree" ? samePath(u.folderPath, folder) : u.branch === pick.name,
    );
    const issueDoc = issueDocument(issue);
    emitWith<NewChatAt>(NEW_CHAT_AT, {
      folderPath: unit?.folderPath ?? folder,
      projectName: p.name,
      prompt: issue.title,
      ...(issueDoc ? { document: issueDoc } : {}),
      origin: { display: issue.display, url: issue.url },
    });
  }

  const issueSourceFor = (p: Project): IssueSourceProps => ({
    assigned: () => invoke<AssignedIssues>("issues_assigned", { projectPath: p.path }),
    get: (key) => invoke<Issue>("issues_get", { projectPath: p.path, key }),
    find: (input) => invoke<Found>("issues_find", { projectPath: p.path, input }),
    ahead: (base) =>
      invoke<{ unpushed: boolean }>("branch_status", { repo: p.path, branch: base }).then((s) => s.unpushed),
  });

  // Switch the shared working tree to this branch (runs the checkout guard).
  async function checkoutUnit(g: Group, p: Project, u: BranchUnit) {
    await selectUnit(g, p, u);
  }

  // --- fan-out ---

  // Fan out: create N attempts at one task, each its own worktree on its own
  // branch, with the dependency directories cloned in.
  //
  // Two questions rather than a dialog: the goal is the one thing git will not
  // record, and the count is the whole rest of the decision. The branches are
  // derived from the goal instead of being typed three times, since attempts are
  // alternatives to be thrown away, not names anyone has to live with.
  //
  // Sequential, not parallel: `git worktree add` takes the repository index
  // lock, so three at once would race for it.
  async function fanOut(p: Project) {
    // An attempt is a worktree on a new branch, and a branch has to start from a
    // commit. Asked before the two questions rather than left to git: the
    // refusal does not depend on the answers, and `git worktree add -b` meets an
    // unborn HEAD with "fatal: invalid reference: HEAD" and a hint about
    // `--orphan`, which is not what anyone here wants. A repo initialized while
    // git had no identity lands in exactly this state (see `confirmInitGit`).
    let head: string;
    try {
      head = await invoke<string>("git_head_sha", { projectPath: p.path });
    } catch (e) {
      return setError(String(e));
    }
    if (!head) {
      return setError(
        `“${p.name}” has no commits yet, so there is nothing for the attempts to branch from. Commit once, then fan out.`,
        "info",
      );
    }

    const goal = await askText(
      "Fan out: what are these attempts for?",
      "",
      "Recorded with the group, so a promotion later can still say what was being attempted.",
    );
    if (goal == null) return; // cancelled
    const what = goal.trim();
    if (!what) return;
    const count = await askPick("How many attempts?", ["2", "3", "4"]);
    if (!count) return;

    const stem = branchStem(what);
    const groupId = `${stem}-${Date.now().toString(36)}`;
    const uncloned = new Set<string>();
    let made = 0;
    for (let i = 1; i <= Number(count); i++) {
      try {
        const created = await invoke<{ path: string; branch: string; uncloned: string[] }>("create_attempt", {
          root: p.path,
          groupId,
          goal: what,
          branch: `${stem}-${i}`,
        });
        created.uncloned.forEach((d) => uncloned.add(d));
        made++;
      } catch (e) {
        // Stop rather than press on: the same failure (a name collision, a
        // locked index) will hit every remaining attempt. The ones already
        // created stay, as a group of however many succeeded.
        setError(`Created ${made} of ${count} attempts. ${String(e)}`);
        break;
      }
    }
    await loadConfig();
    // The group appearing in the tree is the success message. Only the part the
    // tree cannot show is said out loud: a dependency directory that was not
    // cloned, which the user would otherwise meet at the first build.
    if (uncloned.size) {
      setError(`Not cloned into the attempts (install them there): ${[...uncloned].join(", ")}`, "info");
    }
  }

  // Promote one attempt and discard the rest of its group. The winner is kept
  // exactly as it stands, on its own branch: nothing here merges, and what to do
  // with that branch afterwards is ordinary git work.
  async function promoteAttempt(p: Project, u: BranchUnit, a: AttemptRecord) {
    const losers = (attempts()[p.path] ?? []).filter((x) => x.groupId === a.groupId && !samePath(x.path, a.path));
    const n = losers.length;
    // What is still running inside the attempts about to be deleted. Counted
    // before the confirm, as worktree removal does: a promotion removes with
    // `force`, so nothing further down stops for a live agent, and the tabs are
    // torn down here a moment later.
    const running = (await Promise.all(losers.map((l) => countRunningAgents(l.path)))).reduce((a, b) => a + b, 0);
    const ok = await askConfirm({
      title: `Promote “${unitName(u)}”?`,
      message:
        `“${unitName(u)}” is kept as it is, on its own branch and unmerged. ` +
        (n === 0
          ? "It stops being an attempt."
          : `The other ${n} attempt${n === 1 ? "" : "s"} in this group ` +
            `${n === 1 ? "is" : "are"} deleted outright: worktree, branch, sessions and checkpoints. ` +
            (running > 0
              ? `${running} terminal tab${running === 1 ? "" : "s"} or agent${running === 1 ? " is" : "s are"} running in them and will be stopped. `
              : "") +
            "This cannot be undone."),
      confirmLabel: "Promote",
      danger: n > 0,
    });
    if (!ok) return;

    // Tear down PTYs and editor tabs under each loser before it goes, so no
    // agent is left writing into a vanishing cwd (as worktree removal does).
    for (const loser of losers) emitWith<PurgeUnderPath>(PURGE_UNDER_PATH, { path: loser.path });
    try {
      // The recorded path, not the unit's: it is what the backend resolves the
      // group by, and a synthesized unit carries no other identity.
      const problems = await invoke<string[]>("promote_attempt", {
        root: p.path,
        winnerPath: a.path,
      });
      dropSelectionUnder((f) => losers.some((l) => isUnderPath(f, l.path)));
      // Per-loser problems: the promotion itself succeeded, so this is not an
      // error dialog, but each line names a leftover someone has to clear by
      // hand and saying nothing would leave it to be discovered.
      if (problems.length) {
        setError(`Promoted. ${problems.length} attempt(s) did not fully go: ${problems.join("; ")}`);
      }
    } catch (e) {
      setError(String(e));
    }
    await loadConfig();
  }

  // Open the removal confirmation for a plain-repo branch, then fetch its
  // unpushed / has-remote status so the dialog can warn and offer remote deletion.
  function openRemoveBranch(p: Project, u: BranchUnit) {
    if (!u.branch) return;
    const branch = u.branch;
    setBrReq({ p, u, unpushed: null, hasRemote: null, busy: false });
    invoke<{ unpushed: boolean; hasRemote: boolean }>("branch_status", { repo: p.path, branch })
      .then((s) =>
        setBrReq((r) => (r && r.u.branch === branch ? { ...r, unpushed: s.unpushed, hasRemote: s.hasRemote } : r)),
      )
      .catch(() => setBrReq((r) => (r && r.u.branch === branch ? { ...r, unpushed: false, hasRemote: false } : r)));
  }

  // Confirmed branch removal. Delete the remote branch first (while the local
  // branch's tracking config still resolves it; a failure there is reported but
  // does not abort). Then either delete the local branch (git branch -D + prune the
  // store) or, when local is unchecked, just detach it (drop it from Tori's list,
  // git branch kept). Its sessions re-home onto the current checkout either way.
  async function confirmRemoveBranch(opts: { deleteLocal: boolean; deleteRemote: boolean }) {
    const req = brReq();
    if (!req || !req.u.branch) return;
    const { p, u } = req;
    const branch = u.branch!;
    setBrReq({ ...req, busy: true });
    try {
      if (opts.deleteRemote) {
        try {
          await invoke("delete_remote_branch", { repo: p.path, branch });
        } catch (e) {
          setError(`Remote branch not deleted: ${String(e)}`);
        }
      }
      await invoke(opts.deleteLocal ? "delete_branch" : "detach_branch", { repo: p.path, branch });
      setBrReq(null);
    } catch (e) {
      setBrReq(null);
      setError(String(e));
    }
  }

  // --- session actions, reached from the History dropdown ---

  // Persist a session name (null clears it, reverting to the title). set_session_name
  // now emits sessions://changed, so the terminal tab + any other listener refresh
  // too; the explicit refreshSessions keeps this pane instant rather than waiting
  // for the round-trip.
  async function applySessionName(s: SessionMeta, name: string | null) {
    try {
      await invoke("set_session_name", { id: s.id, name: name?.trim() || null });
      await refreshSessions();
    } catch (e) {
      setError(String(e));
    }
  }

  async function renameSession(s: SessionMeta) {
    const name = await askText("Rename session:", s.name ?? s.title);
    if (name === null) return; // cancelled
    await applySessionName(s, name);
  }

  async function deleteSession(s: SessionMeta) {
    if (isLocked(s.id)) return;
    // A session with no transcript is a different act wearing the same button:
    // its conversation lives wherever its agent keeps it, no protocol verb
    // removes one, and all that happens here is that Tori stops listing it.
    // Saying "its history is removed" there would promise something Tori cannot
    // do, and the promise would be believed.
    const hasTranscript = findAdapter(s.agent ?? "claude").parser_kind != null;
    const ok = await askConfirm({
      title: hasTranscript ? "Delete this session’s transcript?" : "Forget this session?",
      message: hasTranscript
        ? "Its history is removed and cannot be undone."
        : "Tori stops listing it. The agent keeps the conversation, and Tori cannot delete its copy.",
      confirmLabel: hasTranscript ? "Delete" : "Forget",
      danger: true,
    });
    if (!ok) return;
    try {
      await tearDownSession(s);
      await refreshSessions();
    } catch (e) {
      setError(String(e));
    }
  }

  async function tearDownSession(s: SessionMeta) {
    // The child goes first, and it is what releases the ownership claim (see
    // `ChatHost::close`). Deleting the file under a live session would leave
    // it writing a transcript nothing lists and holding an id nothing can
    // reclaim - `chat_close` is a no-op for a session that is not live, so
    // this is safe for every session, chat or not.
    await invoke("chat_close", { sessionId: s.id, reason: "killed" }).catch(() => {});
    void invoke("autopilot_closed_by_hand", { session: s.id }).catch(() => {});
    // Any tab driving it closes too, rather than sitting on a transcript that
    // no longer exists.
    emitWith<SessionDeleted>(SESSION_DELETED, { sessionId: s.id });
    await invoke("delete_session", { path: s.path, agent: s.agent ?? "claude" });
    await invoke("checkpoint_prune", { repoPath: s.cwd, sessionId: s.id }).catch(() => {});
    await invoke("hooks_status_prune", { sessionId: s.id }).catch(() => {});
  }

  const selectedChatId = () => (props.selected?.kind === "chat" ? (props.selected.chatId ?? null) : null);

  // A chat opens on its newest session, or on the one a tab or a notification
  // named, so the panels that follow a session (Artifacts' writing mark) have one.
  // Where a chat lists: its own space, or Home when it has none or its space
  // is gone, the same rule a Topic follows.
  const chatSpace = (c: Chat) => (c.space && !goneSpace(c.space) ? c.space : GLOBAL_KEY);
  const chatAtKey = (key: string) => chats().find((c) => chatKey(c.id) === key);

  function openChat(c: Chat, session = c.sessions[0]) {
    setActiveSpaceName(chatSpace(c));
    if (selectedChatId() === c.id && (!session || props.selected?.sessionId === session.id)) return;
    props.onSelect(chatSelection(c, chatSpace(c), session));
  }

  // A chat picked before its first send has no session yet; it takes the first
  // one the listing turns up.
  createEffect(
    () => {
      const sel = props.selected;
      if (sel?.kind !== "chat" || sel.sessionId) return null;
      const c = chats().find((c) => c.id === sel.chatId);
      return c?.sessions.length ? c : null;
    },
    (c) => {
      if (c) openChat(c);
    },
  );

  async function startChat(space: string | null, prompt?: string) {
    try {
      const c = await newChat(space);
      openChat(c);
      emitWith<DraftIntoNew>(DRAFT_INTO_NEW, {
        workspace: chatKey(c.id),
        root: c.folder,
        projectName: NEW_CHAT_NAME,
        prompt,
      });
    } catch (e) {
      setError(`Could not start a chat: ${e}`);
    }
  }

  async function renameChat(c: Chat) {
    const newest = c.sessions[0];
    if (!newest) return;
    const name = await askText("Rename chat:", c.name ?? "");
    if (name === null) return;
    await applySessionName(newest, name);
  }

  async function deleteChat(c: Chat) {
    const name = c.name ?? NEW_CHAT_NAME;
    const made = await countArtifacts((a) => a.source.chat === c.id);
    let dropArtifacts = false;
    const kept =
      made === null
        ? " Tori could not list its artifacts, so any it made stay in the Library."
        : made === 1
          ? " Its artifact stays in the Library, with the prompt that made it."
          : made > 1
            ? ` Its ${made} artifacts stay in the Library, with the prompts that made them.`
            : "";
    const ok = await askConfirm({
      title: `Delete ${name}?`,
      message: `Its conversation and the files it made are removed. This cannot be undone.${kept}`,
      confirmLabel: "Delete chat",
      danger: true,
      ...(made ? { altLabel: "Delete chat and artifacts", onAlt: () => (dropArtifacts = true) } : {}),
    });
    if (!ok && !dropArtifacts) return;
    try {
      for (const s of c.sessions) await tearDownSession(s);
      await invoke("chat_delete", { folder: c.folder, dropArtifacts });
      purgeWorkspace(chatKey(c.id));
      forgetChat(c.id);
      if (selectedChatId() === c.id) props.onSelect(null);
      await refreshSessions();
    } catch (e) {
      setError(String(e));
    }
  }

  const chatMenu = (c: Chat): MenuItem[] => [
    {
      label: "Rename…",
      onClick: () => void renameChat(c),
      refusing: !c.sessions.length,
      note: c.sessions.length ? undefined : "Named from its first message",
    },
    { separator: true },
    { label: "Delete chat", danger: true, onClick: () => void deleteChat(c) },
  ];

  // --- per-node context menus ---

  // Which space this menu belongs to, in the space's own glyph and hue. The
  // strip is a row of near-identical tiles and the menu opens at the cursor, so
  // without the header the menu is four rows that never say what they act on.
  const spaceMenuHead = (g: Pick<Space, "name" | "icon" | "color">) => (
    <span class={styles.spaceMenuHead} style={{ "--space-hue-rgb": spaceHueRgb(g.name, g.color) }}>
      <Show when={resolveIcon(g.icon)} fallback={<span class={styles.spaceMenuMark}>{spaceInitials(g.name)}</span>}>
        {(glyph) => <Icon icon={glyph()} />}
      </Show>
      <span class={styles.spaceMenuName}>{g.name}</span>
    </span>
  );

  // In the order the rows are reached for: the creation paths at the top, the
  // space's own edit under them, and the destructive row alone at the bottom
  // rather than one row above a benign one.
  //
  // Both "New in" and "New space" name their target, which is the whole of what
  // "New…" and "Add new space" failed to do while sitting next to each other:
  // one of them creates inside this space, the other creates a sibling of it,
  // and the old labels read as near-synonyms.
  const viewRows = (): MenuItem[] => [
    { label: "Collapse all", keys: "\u2318\u2325\u2190", onClick: () => setProjectsOpen(false) },
    { label: "Expand all", keys: "\u2318\u2325\u2192", onClick: () => setProjectsOpen(true) },
  ];

  const spaceMenu = (g: Space): MenuItem[] => [
    { heading: spaceMenuHead(g) },
    { separator: true },
    { label: "New chat", onClick: () => void startChat(g.name) },
    { label: `New in “${g.name}”`, onClick: () => openNewProject(g) },
    { separator: true },
    {
      label: "New Topic",
      hint: `Groups worktrees from ${g.name}'s projects`,
      onClick: () => topicActions.openNew(g.name),
    },
    { separator: true },
    { label: "New space", onClick: () => addSpace() },
    { separator: true },
    ...viewRows(),
    { separator: true },
    { label: "Space settings\u2026", onClick: () => setSpaceSettings(g.name) },
    { separator: true },
    { label: "Delete space", danger: true, onClick: () => openDeleteSpace(g) },
  ];

  // Global has no folder to make projects in and no name to change, so its
  // menu makes what Global holds and edits how it looks.
  const globalMenu = (): MenuItem[] => [
    { heading: spaceMenuHead(globalLook()) },
    { separator: true },
    { label: "New chat", onClick: () => void startChat(null) },
    { label: "New topic", onClick: () => topicActions.openNew() },
    { separator: true },
    {
      label: "Attach folder…",
      hint: "Use a folder from anywhere on disk. Nothing is moved.",
      onClick: () => void attachFolder(),
    },
    { separator: true },
    ...viewRows(),
    { separator: true },
    { label: "Space settings\u2026", onClick: () => setSpaceSettings(GLOBAL_KEY) },
  ];

  // A project with a working tree git can branch from: a plain repo or a
  // worktree container. Not a non-git folder, and not a bare stub, which has no
  // checkout to attempt anything against.
  const gitProject = (p: Project) => projectUnitKind(p) === "plain" || projectUnitKind(p) === "worktree";

  // What a project's menu is acting on: the icon its row wears, its name, and
  // its kind as a badge. The rows alone never said which of the three menus had
  // opened, nor which row it opened on.
  //
  // The project's own icon rather than a glyph for its kind: the badge already
  // carries the kind, and what the eye is matching against is the row it just
  // right-clicked. `ProjectIcon` resolves it the same way that row does, so the
  // two cannot show different things.
  const projectMenuHead = (p: Project) => {
    const kind = p.availability === "missing" ? "missing" : projectUnitKind(p);
    return (
      <span class={styles.projectMenuHead}>
        <ProjectIcon seed={p.path} icon={p.icon} iconFile={p.iconFile} favicon={p.favicon} />
        <span class={styles.projectMenuName}>{p.name}</span>
        <span class={styles.projectMenuBadge}>
          {kind === "missing" ? "Missing" : kind === "plain-dir" ? "Folder" : kind === "plain" ? "Repo" : "Bare"}
        </span>
      </span>
    );
  };

  // Three groups under the header, in the order the rows are reached for: what
  // this kind of project can make, then what it can be pointed at and where its
  // settings live, then the destructive row alone at the bottom.
  //
  // **The destructive row is last, and it is this function that puts it there.**
  // It used to sit mid-list with `Agents…` and `Change icon…` under it, so a
  // click one row low hit delete. Each kind supplies its own removal as the
  // `remove` half of its rows rather than pushing it into the middle of them.
  const projectMenu = (g: Group, p: Project): MenuItem[] => {
    const detach: MenuItem = {
      label: "Detach…",
      note: "The folder stays where it is",
      onClick: () => setDetachReq({ p, busy: false }),
    };
    if (p.availability === "missing")
      return [
        { heading: projectMenuHead(p) },
        { separator: true },
        { label: "Locate…", onClick: () => void locateFolder(p) },
        detach,
      ];
    const kind = kindMenu(g, p);
    const remove = g.name === GLOBAL_KEY ? detach : kind.remove;
    const restore: MenuItem[] = rescueCounts()[p.path]
      ? [{ label: "Restore deleted worktree", onClick: () => void openRestore(p) }]
      : [];
    const rows = [...kind.rows, ...restore];
    return [
      { heading: projectMenuHead(p) },
      { separator: true },
      ...rows,
      // No leading separator on a menu whose kind contributed nothing.
      ...(rows.length ? [{ separator: true } as MenuItem] : []),
      // Git kinds only, and one row for both jobs: setting a first origin and
      // replacing an existing one are the same command asking the same
      // question, so the label is all that differs. It keeps the warn
      // treatment it has always had: mutating, but recoverable, which is
      // neither an ordinary row nor the destructive one.
      ...(projectUnitKind(p) === "plain-dir" || projectUnitKind(p) === "converting"
        ? []
        : [
            {
              label: hasOrigin(p) ? "Change origin" : "Set origin",
              warn: true,
              onClick: () => void openOrigin(p),
            } as MenuItem,
          ]),
      { label: "Project settings", onClick: () => openProjectSettings(p.path) },
      ...(baseFolder() && projectUnitKind(p) !== "converting" && moveTargets(g.name).length
        ? [{ label: "Move to space…", onClick: () => setSpaceMoveReq({ p, from: g.name }) } as MenuItem]
        : []),
      ...(remove ? [{ separator: true } as MenuItem, remove] : []),
    ];
  };

  const FROM_DISK = "Deletes the folder from disk";

  // Keyed by git kind: a worktree container spawns worktrees, a plain-dir
  // initializes git, a plain repo branches. `remove` is handed back separately
  // rather than appended here, because `projectMenu` owns where it lands.
  const kindMenu = (g: Group, p: Project): { rows: MenuItem[]; remove?: MenuItem } => {
    switch (projectUnitKind(p)) {
      case "worktree":
        return {
          rows: [
            { label: "Add worktree", onClick: () => void openBranchDialog(p, "worktree") },
            { label: "Fan out", onClick: () => fanOut(p) },
            { label: "Prune worktrees", onClick: () => void pruneWorktrees(p) },
          ],
          remove: {
            label: "Remove project",
            danger: true,
            note: FROM_DISK,
            onClick: () => openRemoveProject(p),
          },
        };
      case "plain-dir": {
        // A non-git folder: it anchors sessions directly (no branch node), so its
        // menu carries the folder-level actions.
        const u = p.branchUnits[0];
        return {
          rows: [
            { label: "New session", onClick: () => startSession(g, p, u) },
            { separator: true },
            { label: "Initialize git", onClick: () => openInitGit(p) },
          ],
          remove: { label: "Remove folder", danger: true, note: FROM_DISK, onClick: () => openRemoveFolder(p) },
        };
      }
      case "plain":
        return {
          rows: [
            { label: "Add branch", onClick: () => void openBranchDialog(p, "branch") },
            { label: "Fan out", onClick: () => fanOut(p) },
            { label: "Convert to worktree layout", onClick: () => void openConvert(p) },
          ],
          remove: {
            label: "Remove project",
            danger: true,
            note: FROM_DISK,
            onClick: () => openRemoveProject(p),
          },
        };
      case "incomplete":
        // A bare container with no worktrees (a killed bootstrap, or all worktrees
        // removed). It is still a valid `.bare`, so offer the worktree-container
        // actions to bring one back, plus stub removal.
        return {
          rows: [
            { label: "Add worktree", onClick: () => void openBranchDialog(p, "worktree") },
            { label: "Prune worktrees", onClick: () => void pruneWorktrees(p) },
          ],
          remove: {
            label: "Remove empty container",
            danger: true,
            onClick: () => cleanupStub(p.branchUnits[0]),
          },
        };
      case "converting":
        // A conversion stopped partway. Its files sit in a staging folder and
        // its repo may be half bare, so undo is the only safe thing to offer.
        return { rows: [{ label: "Undo conversion", onClick: () => void undoConversion(p) }] };
      default:
        return {
          rows: [],
          remove: {
            label: "Remove project",
            danger: true,
            note: FROM_DISK,
            onClick: () => openRemoveProject(p),
          },
        };
    }
  };

  const watchItems = (p: Project, u: BranchUnit): MenuItem[] => {
    const pr = u.branch ? unitStatus(p.path, u.branch)?.pullRequest : null;
    if (!appSettings.forge.prWatch || !pr || pr.state !== "open") return [];
    const chats = liveTabsUnder(u.folderPath)
      .filter((t) => t.kind === "chat" && t.sessionId)
      .map((t) => {
        const meta = findSession(t.sessionId!)?.session;
        return { sessionId: t.sessionId!, name: meta?.name || meta?.title || "Untitled chat" };
      });
    const settle = (run: Promise<unknown>) => void run.then(readPrWatches, (e) => setError(String(e)));
    return [
      { separator: true },
      ...prWatchMenu(chats, prWatches(), pr.url, {
        watch: (session) => settle(invoke("pr_watch_start", { session, project: p.path, number: pr.number })),
        unwatch: (session) => settle(invoke("pr_watch_stop", { session, url: pr.url })),
      }),
    ];
  };

  const secondOpinionItem = (folder: string): MenuItem => {
    const item = latestUnreviewed(folder);
    if (!item)
      return {
        label: "Second opinion",
        refusing: true,
        note: "No session here has unreviewed work",
        onClick: () => {},
      };
    if (item.secondOpinion?.state === "running" || secondOpinionRunning(item.unit.id))
      return { label: "Second opinion running", disabled: true, onClick: () => {} };
    return {
      label: "Second opinion",
      onClick: () => void runSecondOpinion({ id: item.unit.id, cwd: item.folder, agent: item.agent }),
    };
  };

  const unitMenu = (g: Group, p: Project, u: BranchUnit): MenuItem[] => {
    // An incomplete stub (a .bare with no worktree): it can still spawn a worktree
    // (its branches live in .bare), so offer that as well as removal.
    if (u.kind === "incomplete") {
      return [
        { label: "Add worktree", onClick: () => void openBranchDialog(p, "worktree") },
        { separator: true },
        { label: "Remove empty container", danger: true, onClick: () => cleanupStub(u) },
      ];
    }
    const items: MenuItem[] = [
      { label: "New session", onClick: () => startSession(g, p, u) },
      { label: "Graph", onClick: () => openGraph(g, p, u) },
    ];
    // Only where the branch is the one checked out, since the reset moves HEAD.
    const checkedOut = u.kind === "worktree" || (u.kind === "plain" && u.isCurrent);
    if (checkedOut && syncFor(u.folderPath, u.branch)?.upstream.superseded) {
      items.push({
        label: "Reset to upstream",
        onClick: async () => {
          if (await resetToUpstream(u.folderPath, guardAsk)) await resyncRoot(u.folderPath);
        },
      });
    }
    items.push(...watchItems(p, u));
    if (checkedOut) items.push(secondOpinionItem(u.folderPath));
    if (u.branch) {
      items.push({ label: "Link issue\u2026", onClick: () => void linkUnitIssue(p, u) });
      if (u.issue) items.push({ label: "Unlink issue", onClick: () => void unlinkUnitIssue(p, u) });
    }
    if (u.kind === "worktree") {
      items.push({ separator: true });
      items.push({ label: "Move to topic…", onClick: () => setMoveReq({ g, p, u }) });
      items.push({ label: "Remove worktree", warn: true, onClick: () => openRemoveWorktree(p, u) });
    }
    // Plain branch-unit: checkout always; detach/delete only off the current
    // checkout and only when the unit actually has a branch (never the folder fallback).
    if (u.kind === "plain" && u.branch != null) {
      items.push({ separator: true });
      items.push({ label: "Checkout", onClick: () => checkoutUnit(g, p, u) });
      if (!u.isCurrent) {
        items.push({ label: "Remove branch", warn: true, onClick: () => openRemoveBranch(p, u) });
      }
    }
    return items;
  };

  // An attempt's own menu. Deliberately short: an attempt exists to be worked in
  // and then either promoted or discarded with its group, so it carries neither
  // the worktree removal nor the checkout items an ordinary unit has.
  const attemptMenu = (g: Group, p: Project, u: BranchUnit, a: AttemptRecord): MenuItem[] => [
    { label: "New session", onClick: () => startSession(g, p, u) },
    { separator: true },
    { label: "Promote this attempt", warn: true, onClick: () => promoteAttempt(p, u, a) },
  ];

  function setProjectsOpen(open: boolean) {
    const g = inGlobal() ? globalAsSpace() : activeSpace();
    if (!g) return;
    const next = new Set(expanded());
    for (const p of g.projects) {
      if (open) next.add(pkey(g, p));
      else next.delete(pkey(g, p));
    }
    setExpanded(next);
  }

  function toggle(key: string) {
    const next = new Set(expanded());
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setExpanded(next);
  }

  // The detached tier: every session a scan turned up that no live tab and no
  // chat is hosting. Without this a session started outside Tori stays invisible
  // until someone clicks its row, because nothing else ever probes it.
  function sweepDetached(scans: readonly FolderScan[]) {
    const hosted = new Set<string>(untrack(() => liveChatIds()));
    // Only a live tab hosts anything. An inert tab naming a session would keep
    // this sweep from ever probing it, which is exactly the session the sweep
    // exists to find: one running with nothing in Tori driving it.
    for (const t of untrack(() => props.liveTabs ?? [])) if (t.sessionId && t.state === "live") hosted.add(t.sessionId);
    const want: { id: string; agent: string }[] = [];
    const seen = new Set<string>();
    for (const { list } of scans) {
      for (const s of list) {
        if (hosted.has(s.id) || seen.has(s.id)) continue;
        seen.add(s.id);
        want.push({ id: s.id, agent: s.agent ?? "claude" });
      }
    }
    // One batched pgrep for the whole sweep. Probing per session would be a
    // subprocess per transcript on disk, paid again on every sessions://changed.
    if (want.length > 0) void probeBatch(want);
  }

  onCleanup(onFolderScan(sweepDetached));

  // What the store must cover, from two independent sources:
  //   * every branch-unit in the active space, so the data does not wait on the
  //     tree being expanded at the right node;
  //   * the folder of every live tab, whatever space it belongs to, because a
  //     tab survives a space switch and its needs-you pipeline must survive it
  //     too.
  // The apply runs untracked, which is what keeps reading the store inside
  // trackFolders from re-triggering this on its own write.
  createEffect(
    () => [activeSpace(), props.liveTabs] as const,
    ([space, tabs]) => {
      void trackFolders([
        ...(space?.projects ?? []).flatMap((p) => p.branchUnits.map((u) => u.folderPath)),
        ...(tabs ?? []).map((t) => t.workspace),
      ]);
    },
  );

  // The Historical section, its Adopt button and the verdict call that fed them
  // all live in the History dropdown now. The verdict writes to disk (it
  // auto-adopts), so it belongs to whichever surface actually renders that
  // section and to no other - the sidebar asking for it here would adopt
  // folders it no longer shows any ghosts for.

  const pkey = (g: Group, p: Project) => `p:${g.name}/${p.name}`;
  // "Show all branches" for one project, stored in the same expanded-set (and so
  // the same localStorage) as the project and group disclosures: opening a long
  // list is a deliberate act, and it should still be open next launch.
  const mkey = (g: Group, p: Project) => `m:${g.name}/${p.name}`;

  const currentBranch = (p: Project) => p.branchUnits.find((u) => u.isCurrent)?.branch ?? null;

  // Safe checkout guard (plain repos only). Opening/resuming a branch whose name
  // is not the current checkout would otherwise show the wrong files, so confirm,
  // `git checkout`, and re-discover. Worktrees own their dir and never checkout.
  // Returns false to abort (cancel or a failed/dirty checkout) so the caller
  // leaves the selection and tree untouched.
  async function ensureBranch(p: Project, u: BranchUnit, target: string | null): Promise<boolean> {
    if (u.kind !== "plain" || !target) return true;
    const cur = currentBranch(p);
    if (cur === null || cur === target) return true;
    // Plain-repo checkout is non-destructive to tabs: nothing is killed, but the
    // shared tree changes under any tab open here, so warn with the live count.
    const n = liveTabsUnder(p.path).length;
    const running =
      n > 0
        ? ` ${n} terminal tab${n === 1 ? " is" : "s are"} running here; their files will change to “${target}”.`
        : "";
    const ok = await askConfirm({
      title: `Switch ${p.name} to “${target}”?`,
      message: `This checks out "${target}" (currently "${cur}") and changes the shared working tree.${running}`,
      confirmLabel: "Switch",
    });
    if (!ok) return false;
    try {
      await invoke("git_checkout", { repoPath: p.path, branch: target });
    } catch (e) {
      setError(`Checkout failed: ${String(e)}`);
      return false;
    }
    setError("");
    await loadConfig(); // re-discover: isCurrent + mismatch badges refresh now
    return true;
  }

  async function selectUnit(g: Group, p: Project, u: BranchUnit): Promise<boolean> {
    // The span opens at the click, not at the flip: `ensureBranch` can run a
    // checkout first, and a switch the user waited through is a switch.
    traceSwitchStart("worktree", u.folderPath);
    if (!(await ensureBranch(p, u, u.branch))) return false;
    props.onSelect({
      kind: "unit",
      spaceName: g.name,
      projectName: p.name,
      projectPath: p.path,
      folderPath: u.folderPath,
      branch: unitName(u),
      branchLabel: displayBranch(u),
      projectKind: u.kind,
      // A unit with no session selected names no account: the profile arrives
      // with the session, since that is the thing an account belongs to.
      profile: null,
    });
    return true;
  }

  // "New session" menu action: select the unit (running the checkout guard), then
  // ask the terminal area to launch a fresh agent session in its folder. Merely
  // selecting the unit only enables the "+ Claude" button, which the label's
  // "New session" promise would not fulfil on its own.
  async function startSession(g: Group, p: Project, u: BranchUnit) {
    if (await selectUnit(g, p, u)) {
      emitWith<NewSession>(NEW_SESSION, { folderPath: u.folderPath, projectName: p.name });
    }
  }

  // "Graph" menu action: select the unit first, exactly as "New session" does.
  // The graph tab is workspace-scoped, and a tab opened into a workspace nobody
  // is looking at would be invisible until you happened to switch back.
  async function openGraph(g: Group, p: Project, u: BranchUnit) {
    if (await selectUnit(g, p, u)) {
      emitWith<OpenInEditor>(OPEN_IN_EDITOR, { path: syntheticId("graph", u.folderPath) });
    }
  }

  async function selectSession(g: Group, p: Project, u: BranchUnit, s: SessionMeta): Promise<boolean> {
    traceSwitchStart("worktree", u.folderPath);
    // A session wants its recorded branch checked out, when it recorded one.
    const target = s.branch || u.branch;
    if (!(await ensureBranch(p, u, target))) return false;
    props.onSelect({
      kind: "unit",
      spaceName: g.name,
      projectName: p.name,
      projectPath: p.path,
      folderPath: u.folderPath,
      branch: unitName(u),
      branchLabel: displayBranch(u),
      projectKind: u.kind,
      agent: s.agent,
      // The index derived this from the root the transcript was found under, so
      // it is the account the session is actually in rather than a guess.
      // Through `asTabProfile`, because the index spells the default account
      // with its real id and a selection spells it `null`.
      profile: asTabProfile(s.profile),
      sessionId: s.id,
      sessionPath: s.path,
      sessionFile: s.path,
      sessionCwd: s.cwd,
      sessionTitle: s.title,
      sessionName: s.name,
    });
    // Probe on selection so the status reflects this session immediately, not
    // just on the next sessions://changed/window-focus trigger.
    void probeSession(s.id, s.agent ?? "claude");
    return true;
  }

  // A branch-unit reads as selected when it is the direct selection OR when a
  // session under it is (its sessions carry the unit's folderPath + label), so
  // the branch stays highlighted as the context while a session is open.
  // A Topic is never a unit, even while its active member is this very
  // folder: the Topic row is its home, and the chip below points there.
  function unitSelected(u: BranchUnit) {
    const s = props.selected;
    return s != null && s.kind !== "topic" && s.folderPath === u.folderPath && s.branch === unitName(u);
  }

  // The Topics this folder is a member of, so a unit row can point back at
  // its other home. Kept here rather than lifted out of `TopicList` because
  // that list shows only in Global and this chip renders in a named space.
  function topicsAt(folder: string): Topic[] {
    return topics().filter((f) => f.members.some((m) => !!m.worktreePath && sameCwd(m.worktreePath, folder)));
  }

  // Display only: the probe, forge polling and session homes still see every
  // unit. A selected one stays, for the same reason the branch cap keeps it.
  const inSpaces = (units: BranchUnit[]) =>
    appSettings.git.showTopicWorktrees
      ? units
      : units.filter((u) => unitSelected(u) || topicsAt(u.folderPath).length === 0);

  function selectTopic(f: Topic, preferredRoot: string | null, session?: SessionMeta) {
    // Keyed by the workspace key, not the bare id, so the legs the editor
    // reports (which key on the workspace) land on this span.
    traceSwitchStart("topic", topicKey(f.id));
    props.onSelect({ ...topicSelection(f, preferredRoot), ...(session && sessionFields(session)) });
  }

  function openTopic(f: Topic, root: string | null, session?: SessionMeta) {
    selectTopic(f, root, session);
    const g = f.space ? config()?.spaces.find((g) => g.name === f.space) : undefined;
    setActiveSpaceName(g ? g.name : GLOBAL_KEY);
  }

  const gkey = (g: Group, p: Project, groupId: string) => `a:${g.name}/${p.name}/${groupId}`;
  // Collapsed, not open: a stack starts open, and the set keeps its one meaning
  // of "the user changed this from its default".
  const skey = (g: Group, p: Project, stack: number) => `s:${g.name}/${p.name}/${stack}`;

  function unitChip(p: Project, u: BranchUnit) {
    const sync = syncFor(u.folderPath, u.branch);
    const status = unitStatus(p.path, u.branch);
    return forgeChip({
      origin: origins()[p.path],
      hosts: forgeHosts(),
      branch: u.branch,
      paused: forgePause(p.path),
      status,

      // Zero once answered, undefined until then: a row cannot be told apart
      // from "the base itself" any other way, and guessing zero would put a
      // "ready" mark on every branch for the instant before the batch lands.
      offBase: sync ? (sync.base?.ahead ?? 0) : undefined,
      hasUpstream: sync?.upstream.has_upstream,
      relation: prRelation(u.folderPath, u.branch, status?.pullRequest, sync),
    });
  }

  function shownPr(p: Project, u: BranchUnit) {
    return unitChip(p, u).kind === "pr" ? (unitStatus(p.path, u.branch)?.pullRequest ?? null) : null;
  }

  function unitChild(p: Project, u: BranchUnit) {
    const kind = unitChip(p, u).kind;
    if (kind === "hidden" || kind === "unknown") return "pending";
    const status = kind === "pr" ? unitStatus(p.path, u.branch) : null;
    const pr = status?.pullRequest;
    const asked = pr?.state === "open" && (requestedReviews(p.path)?.includes(pr.number) ?? false);
    return prChildState(status, forgeViewer(p.path), asked);
  }

  // One branch-unit node. A leaf since the session rows went: sessions are
  // reached from the terminal pane's History dropdown now, so a branch has
  // nothing left to expand and clicking it means one thing - select this unit.
  // Shared by the flat worktree/branch list and by the attempts inside a group,
  // which are the same node one indent deeper.
  function unitNode(
    g: () => Group,
    p: Project,
    u: BranchUnit,
    attempt?: AttemptRecord,
    layer = false,
    drag?: SidebarDragProps,
  ) {
    // One rollup for the row: the glyph's pulse and the status chip are two
    // readings of the same fact, and computing it twice is how they drift.
    const rollup = () => bubbleForUnits([u]);
    const branchLine = () => branchLineFor(g().name);
    const sync = () => syncFor(u.folderPath, u.branch);
    const spent = () =>
      u.branch && showSpend() ? spendFor({ kind: "branch", project: p.path, branch: u.branch }) : null;
    // While an agent holds this row, the row is about the agent. Half of these
    // marks are being rewritten as you read them, since an executing agent is
    // writing files and may be committing, and "uncommitted changes" during an
    // agent run is a mark that is always true and therefore says nothing. The
    // quiet states keep theirs: `idle` and `running` ask nothing of you.
    const held = () => {
      const r = rollup();
      return r.waitingForApproval + r.waitingForAnswer + r.executing > 0;
    };
    // Whether this branch reports a pull request at all. Nothing is drawn in
    // the end cluster for the forge any more: a branch with a PR says so on
    // its second line, and a branch without one says so by not having the
    // line.
    //
    // Read off `chip().kind` rather than off "is there a PR in the store",
    // because that kind has already asked every question a row must ask before
    // it may report anything: the remote is one the API serves, the poller is
    // running, a tick has landed. Asking the store directly would put a line
    // on a row whose poller stopped an hour ago and let it age there in
    // silence, which is the trap `forgeChip` exists to close.
    const showPr = () => chip().kind === "pr";
    const status = () => unitStatus(p.path, u.branch);
    const relation = () => prRelation(u.folderPath, u.branch, status()?.pullRequest, sync());
    // Memoized, not a bare accessor: the row reads it several times and each
    // read would otherwise re-parse the origin URL.
    const chip = createMemo(() => unitChip(p, u));
    // The default branch's pull request is a release to another long-lived
    // branch: merging it finishes nothing on this row.
    const trunk = () => u.branch !== null && u.branch === defaultBranchOf(p.path);
    const finished = (): FinishedPr | null => {
      const pr = showPr() && !trunk() ? status()?.pullRequest : null;
      return pr && pr.state !== "open" ? { state: pr.state, relation: relation() } : null;
    };
    // Kept while an agent holds the row: a file another worktree is changing
    // too is the one mark that matters most while the agent is still writing.
    const overlap = () => (u.kind !== "plain" || u.isCurrent ? overlapMark(overlapsAt(u.folderPath)) : null);
    const openPr = () => (showPr() && status()?.pullRequest?.state === "open" ? status()!.pullRequest : null);
    const reviewAsked = () => {
      const pr = openPr();
      return pr !== null && (requestedReviews(p.path)?.includes(pr.number) ?? false);
    };
    const line = (): BranchLineProps => ({
      status: showPr() ? status()! : null,
      base: sync()?.base,
      branchSpend: spent(),
      watched: showPr() && prWatches().some((w) => w.url === status()?.pullRequest?.url),
      reviewAsked: reviewAsked(),
      viewer: forgeViewer(p.path),
      release: trunk(),
      operation: u.operation,
      show: branchLine(),
    });
    const allMarks = createMemo(() => withOverlap(held() ? [] : syncMarks(sync(), finished()), overlap()));
    // An open PR's line carries the conflict mark and its tooltip names the
    // files, so the row does not say it twice.
    const hiddenConflict = () =>
      openPr() && drawnFacts(line()).has("pr") ? allMarks().find((m) => m.kind === "conflict") : undefined;
    const marks = createMemo(() => (hiddenConflict() ? allMarks().filter((m) => m.kind !== "conflict") : allMarks()));
    const watch = createMemo(() => (portLinksAt(u.folderPath) ? portsAt(u.folderPath) : () => []));
    const listening = () => watch()();
    // One hover target for the whole run rather than one per glyph: they are
    // 13px each, none of them is focusable, and the reader wants the branch's
    // standing in one place rather than four hovers to assemble it.
    // What the glyphs mean, and then what the row knows on top of that. The
    // second half was the same weight as the first, which is what made a
    // four-fact tooltip read as a dump.
    const storyLead = () => marks().map((m) => m.title);
    const storyRest = () => {
      const out: string[] = [];
      const at = sync()?.head_committed_at;
      if (at) out.push(`Last commit ${compactAgo(at)}`);
      if (!hiddenConflict()) out.push(...conflictLines(sync()?.base?.conflicts ?? []));
      return out;
    };
    return (
      <BranchRow
        label={displayBranch(u)}
        icon={
          <UnitIcon kind={u.kind} active={rollup().executing > 0} current={u.isCurrent} operation={!!u.operation} />
        }
        iconLabel={iconLabel(u)}
        selected={unitSelected(u)}
        picked={pickedIn(p).includes(unitKey(u))}
        nested={attempt != null || layer}
        look={finishedLook(finished())}
        menu={attempt ? attemptMenu(g(), p, u, attempt) : [...groupPickMenu(p, u), ...unitMenu(g(), p, u)]}
        onClick={(e) => {
          if (pickClick(p, u, e)) return;
          setPicked(null);
          selectUnit(g(), p, u);
        }}
        onDragStart={(e) => startAbsDrag(e, u.folderPath)}
        rowProps={drag}
        trail={<Show when={u.issue}>{(issue) => <IssueMark issue={issue()} />}</Show>}
        meta={u.operation || drawnFacts(line()).size > 0 ? <BranchLine {...line()} /> : undefined}
        end={
          <>
            <Show when={tearingDown(u.folderPath)}>
              <span class={rows.tearingDown}>Tearing down</span>
            </Show>
            <ForkReviewMark folder={u.folderPath} />
            <Show when={runnable(u.folderPath) && runProjectFor(u.folderPath)}>
              {(project) => {
                const run = () => runAt(u.folderPath);
                const label = () =>
                  run()?.state === "stopping" ? "Stopping" : run() ? "Stop the run command" : "Start the run command";
                return (
                  <IconButton
                    size="xs"
                    class={rows.runButton}
                    icon={<Icon icon={run() ? Square : Play} />}
                    tooltip={label()}
                    tooltipWhenDisabled
                    disabled={run()?.state === "stopping"}
                    data-run-button
                    onClick={(e: MouseEvent) => {
                      e.stopPropagation();
                      if (run()) stopRun(u.folderPath);
                      else startRun(project(), u.folderPath);
                    }}
                  />
                );
              }}
            </Show>
            <For each={listening()}>
              {(port) => (
                <Tooltip
                  as="button"
                  type="button"
                  class={[rows.portChip, { [rows.portChipConnected]: extensionConnected() }]}
                  aria-label={`Open localhost:${port}`}
                  label={
                    extensionConnected()
                      ? `Listening on localhost:${port}, the Tori extension is connected`
                      : `Listening on localhost:${port}`
                  }
                  data-port-chip={port}
                  onClick={(e: MouseEvent) => {
                    e.stopPropagation();
                    openPort(port);
                  }}
                >
                  {`:${port}`}
                </Tooltip>
              )}
            </For>
            <SyncMarks marks={marks()} label={<TooltipLines lead={storyLead()} rest={storyRest()} />} />
            <For each={topicsAt(u.folderPath)}>
              {(f) => (
                <IconButton
                  size="xs"
                  class={rows.topicChip}
                  icon={<Icon icon={Tag} />}
                  aria-label={`Open Topic ${f.name}`}
                  tooltip={f.name}
                  data-topic-chip={f.id}
                  onClick={(e: MouseEvent) => {
                    e.stopPropagation();
                    openTopic(f, u.folderPath);
                  }}
                />
              )}
            </For>
            <StatusBubble rollup={rollup} noPrAttention />
          </>
        }
      />
    );
  }

  // The truncation control at the foot of a long branch list: "N more branches"
  // while the list is cut, "Show less" once it is open.
  //
  // Rendered as a branch node rather than as a footer beside them, so the rail
  // runs through it and stops on it: it is an item in the list, not a caption
  // under one. Being a branch node it takes the rail, the hover pill and the
  // label x for free.
  //
  // `hidden` is an accessor, not an array: the row is created once and its label,
  // glyph and badge track the disclosure from the inside, so toggling never has
  // to recreate the node.
  function moreNode(g: () => Group, p: Project, hidden: () => BranchUnit[]) {
    const key = () => mkey(g(), p);
    const open = () => expanded().has(key());
    // `end`: a hidden branch has no row of its own to report on, so this one
    // carries the rollup for all of them - the same rule that puts a collapsed
    // project's rollup on its project row. Without it a running agent on the
    // 20th branch would surface nowhere.
    return (
      <MoreRow
        label={open() ? "Show less" : moreLabel(hidden().length, ["branch", "branches"])}
        open={open()}
        onClick={() => toggle(key())}
        end={statusBubble(() => (open() ? null : bubbleForUnits(hidden())))}
      />
    );
  }

  // The unit an attempt renders as. A worktree container already reports one
  // (git listed the worktree); a plain repo lists branches instead, so there the
  // record is all there is and the unit is built from it. `branch` stays null
  // rather than guessing: a name collision puts folder `<stem>-2` on branch
  // `<stem>`, and the folder is the half that is certain.
  function attemptStandIn(attempt: AttemptRecord): BranchUnit {
    return {
      label: attemptFolderName(attempt.path),
      folderPath: attempt.path,
      branch: null,
      kind: "worktree",
      isCurrent: false,
    };
  }

  // One fan-out group: the goal as the header, its attempts nested beneath.
  // Grouping is the whole point - three attempts at one question are one thing
  // in the tree, not three unrelated worktrees sitting next to `main`.
  function attemptGroupNode(g: () => Group, p: Project, grp: AttemptGroup<BranchUnit>, drag?: SidebarDragProps) {
    const key = () => gkey(g(), p, grp.groupId);
    const open = () => expanded().has(key());
    const units = () => grp.members.map((m) => m.unit);
    // Same rollup rule as a project row: everything under a closed group, and
    // nothing under an open one, whose attempt rows each carry their own.
    return (
      <GroupRow
        {...attemptGroup(grp.goal, grp.members.length)}
        rowProps={drag}
        open={open()}
        onClick={() => {
          toggle(key());
          // The attempts under it start collapsed, so nothing else would load
          // their sessions and the group would roll up an empty set.
          if (open()) for (const u of units()) void fetchSessions(u.folderPath);
        }}
        end={statusBubble(() => (open() ? null : bubbleForUnits(units())))}
      >
        <Show when={open()}>
          <For each={grp.members}>{(m) => unitNode(g, p, m.unit, m.attempt)}</For>
        </Show>
      </GroupRow>
    );
  }

  // Looked up by number on every read, because the poll answers anew each tick
  // and a group object kept here would go stale.
  function stackGroupNode(
    g: () => Group,
    p: Project,
    grp: { get: () => StackGroup | undefined },
    drag?: SidebarDragProps,
  ) {
    return (
      <Show when={grp.get()}>
        {(s) => {
          const key = () => skey(g(), p, s().stack.number);
          const open = () => !expanded().has(key());
          return (
            <GroupRow
              {...stackGroup(s().stack.size, s().stack.baseRef)}
              rowProps={drag}
              open={open()}
              onClick={() => toggle(key())}
              end={statusBubble(() => (open() ? null : bubbleForUnits(s().members)))}
            >
              <Show when={open()}>
                <For each={s().members}>{(u) => unitNode(g, p, u, undefined, true)}</For>
                <TrunkRow name={s().stack.baseRef} />
              </Show>
            </GroupRow>
          );
        }}
      </Show>
    );
  }

  // --- filtering ---
  // Project names, and nothing else: with the session rows gone there is no
  // session for a match to reveal, and a filter that hid whole projects on the
  // strength of a title you could not then see would be worse than none.
  // Searching sessions is the History dropdown's own field.
  const q = () => query().trim().toLowerCase();
  function projectVisible(p: Project) {
    return !q() || p.name.toLowerCase().includes(q());
  }

  const tkey = (g: Group) => `t:${g.name}`;
  const spaceTopicsCollapsed = () => {
    const g = activeSpace();
    return !!g && expanded().has(tkey(g));
  };
  const spkey = (g: Group) => `sp:${g.name}`;
  const spaceProjectsCollapsed = () => {
    const g = activeSpace();
    return !!g && expanded().has(spkey(g));
  };
  const spaceTopics = createMemo(() => {
    const g = activeSpace();
    return g ? topics().filter((t) => inSpace(t, g.name)) : [];
  });
  const shownSpaceTopics = createMemo(() => spaceTopics().filter((t) => matchesTopic(t, query())));
  const topicsGroupSpace = () => (shownSpaceTopics().length > 0 ? activeSpace() : null);
  const knownSpaces = () => (config() ? visibleSpaces().map((g) => g.name) : null);
  const goneSpace = (name: string | undefined) => spaceGone(name, knownSpaces());

  // Every selection is also the bookmark for the way back to it: its space, or
  // Global's slot. A Topic whose space is gone lists in Global, so that is
  // where it is remembered.
  createEffect(
    () => {
      const s = props.selected;
      return s?.kind === "topic" && goneSpace(s.spaceName) ? { ...s, spaceName: "" } : s;
    },
    (s) => rememberSelection(s),
  );
  const inGlobalTree = (t: Topic) => listsInGlobal(t, knownSpaces());
  const gtkey = `t:${GLOBAL_KEY}`;
  const globalTopicsCollapsed = () => expanded().has(gtkey);
  const gpkey = `gp:${GLOBAL_KEY}`;
  const globalProjectsCollapsed = () => expanded().has(gpkey);
  const globalTopics = createMemo(() => topics().filter(inGlobalTree));
  const shownGlobalTopics = createMemo(() => globalTopics().filter((t) => matchesTopic(t, query())));
  const counted = (shown: number, all: number) => (q() ? `${shown} of ${all}` : `${all}`);
  const gckey = `gc:${GLOBAL_KEY}`;
  const globalChatsCollapsed = () => expanded().has(gckey);
  const matchChats = (list: readonly Chat[]) => {
    const needle = q();
    return needle ? list.filter((c) => (c.name ?? NEW_CHAT_NAME).toLowerCase().includes(needle)) : [...list];
  };
  const homeChats = createMemo(() => chats().filter((c) => chatSpace(c) === GLOBAL_KEY));
  const shownChats = createMemo(() => matchChats(homeChats()));
  const spaceChats = createMemo(() => {
    const g = activeSpace();
    return g ? chats().filter((c) => chatSpace(c) === g.name) : [];
  });
  const shownSpaceChats = createMemo(() => matchChats(spaceChats()));
  const chatStatus = (c: Chat) => bubbleFor((s) => s.folderPath === chatKey(c.id));

  // A space's Chats group, Home's included: `space` keys its remembered open
  // states and is where its + makes the next chat.
  function chatGroup(space: () => string, all: () => Chat[]) {
    const shown = createMemo(() => matchChats(all()));
    const ckey = () => `gc:${space()}`;
    const mkey = () => `gcm:${space()}`;
    return (
      <Show when={all().length > 0}>
        <ChatList
          chats={shown()}
          count={counted(shown().length, all().length)}
          filtered={!!q()}
          open={!expanded().has(ckey())}
          onToggle={() => toggle(ckey())}
          moreOpen={expanded().has(mkey())}
          onToggleMore={() => toggle(mkey())}
          selectedId={selectedChatId()}
          status={chatStatus}
          rollupOf={(cs) => bubbleFor((s) => cs.some((c) => s.folderPath === chatKey(c.id)))}
          menu={chatMenu}
          onOpen={openChat}
          onAdd={() => void startChat(space() === GLOBAL_KEY ? null : space())}
        />
      </Show>
    );
  }

  function projectFold({ g, list, key }: { g: () => Group | null; list: () => Project[]; key: () => string }) {
    const capped = () => !q();
    const open = () => expanded().has(key());
    const kept = (p: Project) => {
      const at = g();
      return (
        (!!at && expanded().has(pkey(at, p))) ||
        p.branchUnits.some(unitSelected) ||
        needsYouOrWorking(bubbleForUnits(p.branchUnits))
      );
    };
    // A project with no rank yet sorts above every ranked one, so a new
    // project lands on top; among themselves they keep the config's order.
    const ranked = (ps: readonly Project[]) =>
      arrange(ps, { keysOf: (p) => [p.path], order: projectListOrder(g()?.name ?? "") })[0].shown;
    const sorted = createMemo(() => ranked(list()));
    const allPaths = () => ranked(g()?.projects ?? []).map((p) => p.path);
    createEffect(
      () => {
        const at = g();
        if (!config() || !at || at.projects.length === 0) return null;
        return { name: at.name, paths: allPaths() };
      },
      (order) => {
        if (order) later(() => saveProjectListOrder(order.name, order.paths));
      },
    );
    const split = createMemo(() =>
      capped() && !open() ? capList(sorted(), GROUP_CAP, kept) : { shown: sorted(), hidden: [] as Project[] },
    );
    const drag = createSidebarDrag({
      onActive: setDragOn,
      onCommit: ({ from, to }: DragCommit) => {
        const at = g();
        const rows = split().shown;
        if (!at || !("section" in to) || rows.length === 0) return;
        const before = to.index < rows.length;
        const target = rows[before ? to.index : rows.length - 1].path;
        saveProjectListOrder(at.name, moveKeys(allPaths(), [from], [target], before ? "before" : "after"));
      },
    });
    const dragFor = (p: Project, at: { index: () => number }) =>
      drag.rowProps({
        key: p.path,
        section: "main",
        get index() {
          return at.index();
        },
        paths: p.path,
      });
    const folds = () => capped() && (open() ? list().length > GROUP_CAP : split().hidden.length > 0);
    const row = () => (
      <Show when={folds()}>
        <FoldRow
          label={open() ? "Show less" : moreLabel(split().hidden.length, ["project", "projects"])}
          open={open()}
          end={statusBubble(() => (open() ? null : bubbleForUnits(split().hidden.flatMap((p) => p.branchUnits))))}
          onClick={() => toggle(key())}
        />
      </Show>
    );
    return { shown: () => split().shown, row, dragFor };
  }
  const globalFold = projectFold({
    g: () => globalAsSpace(),
    list: globalProjects,
    key: () => `pm:${GLOBAL_KEY}`,
  });
  const spaceFold = projectFold({
    g: activeSpace,
    list: activeProjects,
    key: () => `pm:${activeSpace()?.name ?? ""}`,
  });

  let unlistenConfig: UnlistenFn | undefined;
  let unlistenOperation: UnlistenFn | undefined;
  let unlistenSessions: UnlistenFn | undefined;
  let unlistenNavOpen: UnlistenFn | undefined;
  let unlistenNavDraft: UnlistenFn | undefined;
  let unlistenNavPurge: UnlistenFn | undefined;
  let unlistenNavMoved: UnlistenFn | undefined;
  let unlistenLayout: UnlistenFn | undefined;
  let unlistenPrWatches: UnlistenFn | undefined;
  let unlistenFetchDone: UnlistenFn | undefined;
  let unlistenBaseChanged: UnlistenFn | undefined;
  let unlistenRadar: UnlistenFn | undefined;
  let unlistenFetchError: UnlistenFn | undefined;
  let offFocus: (() => void) | undefined;
  let offActivateSpace: (() => void) | undefined;
  let offNewChat: (() => void) | undefined;
  onCleanup(startSidebarOrder());
  onCleanup(startProjectListOrder());
  const boot = async () => {
    offActivateSpace = onWith<ActivateSpace>(ACTIVATE_SPACE, ({ name }) => setActiveSpaceName(name));
    offNewChat = onWith<NewChat | null>(
      NEW_CHAT,
      (d) => void startChat(inGlobal() ? null : (activeSpace()?.name ?? null), d?.prompt),
    );
    void ensureChatsRoot();
    await invoke("config_watch_start").catch(() => {});
    await invoke("sessions_watch_start").catch(() => {});
    await loadConfig();
    unlistenConfig = await listen("config://changed", () => void loadConfig());
    unlistenOperation = await listen<{ folder: string; operation: Operation | null }>("worktree://operation", (e) => {
      const cfg = config();
      if (!cfg) return;
      const { config: next, reload } = applyOperation(cfg, e.payload.folder, e.payload.operation);
      if (next !== cfg) setConfig(next);
      if (reload) void loadConfig();
    });
    unlistenPrWatches = await listen("pr_watch://changed", readPrWatches);
    unlistenSessions = await listen<SessionsChanged | null>("sessions://changed", (e) => {
      // No explicit tail re-read: the tail-state effect now triggers on the
      // store as well as on liveTabs, so a refresh that changed something
      // already drives one, and a refresh that changed nothing has nothing to
      // re-read - a tail only moves when its transcript does, which is what
      // raised this event.
      //
      // `folders` names what actually moved, so a heartbeat during one
      // streaming session re-lists that session's folder rather than every
      // folder the tree covers. A null payload still means all of them.
      void refreshSessions(e.payload?.folders ?? undefined);
      probeActive();
    });
    // Presence surfaces (phase 3): the tray's per-session menu entries and a
    // needs-you notification both focus the same way a sidebar row click does.
    unlistenNavOpen = await listen<NavTarget>("nav://open", (e) => emitWith<NavTarget>(NAVIGATE, e.payload));
    unlistenNavDraft = await listen<{ folder: string; text: string; attach: string[] }>(
      "nav://draft",
      (e) => void draftFromBrowser(e.payload),
    );
    // A folder the phone or an agent removes: its tabs close here first, as on a Remove worktree.
    unlistenNavPurge = await listen<PurgeUnderPath>("nav://purge", (e) => {
      emitWith<PurgeUnderPath>(PURGE_UNDER_PATH, e.payload);
      dropSelectionUnder((f) => isUnderPath(f, e.payload.path));
    });
    // A project an agent moved into a space: its tabs follow, as on a Move to.
    unlistenNavMoved = await listen<{ moves: PathMove[] }>("nav://moved", (e) => moveWorkspaces(e.payload.moves));
    unlistenLayout = await listen<{ id: number; project: string; undo: boolean }>("layout://convert", (e) => {
      const { id, project, undo } = e.payload;
      void convertForAgent(project, undo).then(
        (result) => invoke("layout_reply", { id, result, error: null }),
        (err) => invoke("layout_reply", { id, result: null, error: errorText(err) }),
      );
    });
    // Window refocus re-probes so a dot clears promptly after e.g. a Ctrl+C
    // exit-to-shell that happened while the window was unfocused (its own
    // transcript write, if any, may already have been debounced away).
    offFocus = await getCurrentWindow().onFocusChanged(({ payload: focused }) => {
      setWindowFocused(focused);
      if (focused) {
        probeActive();
        // The forge's own focus tick. `startForgePolling` also listens for the
        // DOM focus event; this is the signal the rest of the sidebar has always
        // trusted for a native refocus. Both go through `pollOnFocus`, so
        // whichever wins the race does the same thing, and the 30s per-project
        // gap absorbs the loser.
        void pollOnFocus();
        // An attached folder can leave with a drive and come back with it,
        // and nothing under the base folder watches outside it.
        if (untrack(() => config()?.global?.projects.length)) void loadConfig();
      }
    });
    // Fold remote-only branches into the open add-branch dialog as they land.
    // Guarded on the request still being for this repo, so a late or duplicate
    // fetch-done after a cancel or a reopen cannot resurrect or double a list.
    unlistenFetchDone = await listen<{ repo: string; quiet?: boolean }>("git://fetch-done", async (e) => {
      if (!e.payload.quiet) loudFetches.delete(e.payload.repo);
      const forThis = (fn: (r: NonNullable<ReturnType<typeof branchReq>>) => typeof r) =>
        setBranchReq((r) => (r && coversPicker(r, e.payload.repo) ? fn(r) : r));
      if (branchReq() && coversPicker(branchReq()!, e.payload.repo)) {
        const repo = branchReq()!.p.path;
        try {
          const remotes = await invoke<string[]>("list_remote_branches", { repo });
          forThis((r) => ({ ...r, remotes, fetching: false }));
        } catch {
          // Leave the local-only list usable; just stop claiming a fetch.
          forThis((r) => ({ ...r, fetching: false }));
        }
      }
      // Quiet or not: a fetch is the one thing that moves a branch's standing
      // without anybody here touching it, and this event already arrives once
      // per folder in the container.
      void resyncRoot(e.payload.repo);
      // A manual fetch is one repo you just acted on, so reloading the tree is
      // the point of it. The scheduled sweep is every repo at once, where the
      // same call would be one full rediscovery per container, on a timer.
      if (!e.payload.quiet) loadConfig();
    });
    unlistenBaseChanged = await listen<{ repo: string }>("git://base-changed", (e) => void resyncRoot(e.payload.repo));
    watchRadar();
    unlistenRadar = await listen<{ units: { path: string }[] }>(
      "radar://changed",
      (e) => void resyncRadar(e.payload.units),
    );
    unlistenFetchError = await listen<{ repo: string; error: string; quiet?: boolean }>("git://fetch-error", (e) => {
      // A sweep fails on every repo behind a password prompt it refuses to
      // show. That is the expected resting state of those repos, not an error
      // line across the sidebar.
      if (e.payload.quiet) return;
      if (loudFetches.delete(e.payload.repo))
        setError(
          `${placeLabel(e.payload.repo)}: ${e.payload.error || "Fetch failed"}`,
          "error",
          openPlace(e.payload.repo),
        );
      setBranchReq((r) => (r && coversPicker(r, e.payload.repo) ? { ...r, fetching: false } : r));
    });
  };
  onSettled(() => {
    void boot();
  });
  onCleanup(() => {
    unlistenConfig?.();
    unlistenOperation?.();
    unlistenPrWatches?.();
    unlistenSessions?.();
    unlistenNavOpen?.();
    unlistenNavDraft?.();
    unlistenNavPurge?.();
    unlistenNavMoved?.();
    unlistenLayout?.();
    unlistenFetchDone?.();
    unlistenBaseChanged?.();
    unlistenRadar?.();
    unlistenFetchError?.();
    offFocus?.();
    offActivateSpace?.();
    offNewChat?.();
  });

  // --- forge polling ---------------------------------------------------------

  // The kill switch, straight from Settings. Read through an effect rather than
  // at mount so switching it off stops the schedule on the click, not on the
  // next launch.
  createEffect(
    () => appSettings.forge?.enabled ?? true,
    (on) => later(() => noteForgeEnabled(on)),
  );

  const activeTopicId = () => (props.selected?.kind === "topic" ? (props.selected.topicId ?? null) : null);
  const activeTopicRoot = () => (props.selected?.kind === "topic" ? (props.selected.activeRoot ?? null) : null);
  const topicStatus = (f: Topic) => bubbleFor((s) => s.home?.topic === f.id);
  const topicFold = (key: string): TopicFold => ({
    get open() {
      return expanded().has(key);
    },
    onToggle: () => toggle(key),
    rollupOf: (ts) => bubbleFor((s) => ts.some((t) => t.id === s.home?.topic)),
  });

  const [expandedTopics, setExpandedTopics] = createSignal<string[]>([]);
  const topicActions = createTopicActions({
    activeId: activeTopicId,
    guard: guardAsk,
    onSelect: (f, moved) => {
      const current = props.selected?.topicId === f.id ? (props.selected.activeRoot ?? null) : null;
      selectTopic(f, moved && current === moved.from ? moved.to : current);
    },
    onCreated: (f) => openTopic(f, null),
    onMoved: (f) => openTopic(f, props.selected?.topicId === f.id ? (props.selected.activeRoot ?? null) : null),
    onDeleted: (f) => {
      if (props.selected?.kind === "topic" && props.selected.topicId === f.id) props.onSelect(null);
    },
    countRunning: countRunningAgents,
    onExpanded: setExpandedTopics,
    askIssue,
  });
  const watchedTopics = createMemo(() => {
    const open = props.selected?.kind === "topic" ? props.selected.topicId : null;
    const openRows = expandedTopics();
    const g = activeSpace();
    const onScreen = (t: Topic) =>
      openRows.includes(t.id) &&
      (inGlobal() ? inGlobalTree(t) && !globalTopicsCollapsed() : !!g && inSpace(t, g.name) && !spaceTopicsCollapsed());
    return topics()
      .filter((t) => t.id === open || onScreen(t))
      .map((topic) => ({ topic, visible: true }));
  });

  // Whether a reference's Topic branch exists, locally or on origin: until it
  // does there is no pull request to look for. Only a yes is kept, since a
  // promotion can make the branch at any time; a no is asked again whenever
  // the watched Topics change, which a promote or a demote always does.
  const [topicBranches, setTopicBranches] = createSignal<Record<string, true>>({});
  const probing = new Set<string>();
  createEffect(
    () =>
      watchedTopics().map(({ topic }) => ({
        branch: topic.branch,
        repos: topic.members.filter(isReference).map((m) => m.repoPath),
      })),
    (watching) => {
      for (const { branch, repos } of watching) {
        for (const repoPath of repos) {
          const k = `${repoPath}\n${branch}`;
          if (untrack(topicBranches)[k] || probing.has(k)) continue;
          probing.add(k);
          void invoke<{ local: boolean; remote: boolean }>("probe_topic_branch", { repoPath, branch })
            .then((p) => p.local || p.remote)
            .catch(() => false)
            .then((known) => {
              probing.delete(k);
              if (known) setTopicBranches((prev) => ({ ...prev, [k]: true }));
            });
        }
      }
    },
  );

  // What the poller watches, and which of it is on screen.
  //
  // **The active space only.** A tick costs one request per project, so watching
  // every space would multiply the hourly budget by the number of spaces in
  // order to keep chips fresh on rows that are not rendered anywhere. Projects
  // the API cannot serve are filtered out here rather than asked and refused:
  // a GitLab checkout would spend a request to be told `unsupportedRemote`,
  // every tick, forever.
  //
  // `visible` is the project's disclosure, not the row's exact presence. It only
  // orders the ask (the per-tick cap falls on the tail), so the cost of being
  // approximate is that a branch hidden behind "N more branches" is asked about
  // slightly earlier than it deserves - not that anything goes unasked.
  // A watched pull request is polled even when its space is not the active one.
  const [prWatchPolled, setPrWatchPolled] = createSignal<readonly PrWatchPolled[]>([]);
  const [prWatches, setPrWatches] = createSignal<readonly PrWatchRow[]>([]);
  const readPrWatches = () => {
    void invoke<PrWatchPolled[] | null>("pr_watch_polled").then(
      (list) => setPrWatchPolled(list ?? []),
      () => setPrWatchPolled([]),
    );
    void invoke<PrWatchRow[] | null>("pr_watch_list").then(
      (list) => setPrWatches(list ?? []),
      () => setPrWatches([]),
    );
  };
  createEffect(
    () => appSettings.forge.prWatch,
    () => readPrWatches(),
  );

  createEffect(
    () => {
      const g = activeSpace();
      const seen = origins();
      const hosts = forgeHosts();
      const spaces: WatchedProject[] = (g?.projects ?? [])
        .filter((p) => apiCanServe(seen[p.path] ?? null, hosts))
        .map((p) => {
          const open = expanded().has(pkey(g!, p));
          return {
            path: p.path,
            units: p.branchUnits.filter((u) => u.branch).map((u) => ({ branch: u.branch, visible: open })),
          };
        });
      // A project whose review rule is on is asked about from any space, for its
      // review requests only: no units, so no branch statuses.
      const ruled: WatchedProject[] = treeSpaces()
        .flatMap((s) => s.projects)
        .filter((p) => reviewRule(p.path).action !== "off" && apiCanServe(seen[p.path] ?? null, hosts))
        .map((p) => ({ path: p.path, units: [] }));
      const watched = mergeWatched([
        spaces,
        ruled,
        topicProjects(watchedTopics(), (repo, branch) => !!topicBranches()[`${repo}\n${branch}`]).filter((p) =>
          apiCanServe(seen[p.path] ?? null, hosts),
        ),
        prWatchProjects(prWatchPolled()),
        cardProjects().filter((p) => apiCanServe(seen[p.path] ?? null, hosts)),
      ]);
      return watched;
    },
    (watched) => {
      // The opening tick. `startForgePolling` deliberately does not fire one at
      // mount (nothing is watched yet), so the first ask is here, the moment there
      // is something to ask about. Re-running on every disclosure toggle is safe:
      // `mayPoll` holds each project to one tick per 30 seconds.
      //
      // Out of compute because polling reads the store it schedules against: tracked,
      // this effect would re-run on every failed tick's backoff write.
      later(() => {
        noteWatchedProjects(watched);
        if (watched.length) void pollNow("focus", Date.now(), undefined, watched);
      });
    },
  );

  onCleanup(startForgePolling());

  // The window's background wash follows the active space. Written as one
  // inline custom property on `<html>` (see utils/spaceTint.ts for why that is
  // safe alongside the theme resolver), and cleared when there is no active
  // space at all so the token layer keeps the last word on an untinted window.
  createEffect(
    () => {
      const g = inGlobal() ? globalLook() : activeSpace();
      return g ? spaceHue(g.name, g.color) : null;
    },
    (hue) => applySpaceTint(hue),
  );
  onCleanup(() => applySpaceTint(null));

  // ---- Each name's own width ----
  //
  // The lit tile does not decide whether it has room; it just takes what is
  // there and ellipsizes. What this measures is only the target its name
  // animates OUT to, one per name: a shared target makes a short name's box
  // reach full width early and then stall for the rest of the duration.
  const [nameW, setNameW] = createSignal<Record<string, number>>({});
  let probeEl: HTMLSpanElement | undefined;
  let probeNameEl: HTMLSpanElement | undefined;
  let probeTextEl: HTMLSpanElement | undefined;

  function measureNames() {
    if (!probeEl || !probeNameEl || !probeTextEl) return;
    const each: Record<string, number> = {};
    for (const name of [GLOBAL_NAME, ...visibleSpaces().map((g) => g.name)]) {
      probeTextEl.textContent = name;
      // Rounded up, with a pixel to spare: a fractional target is a target the
      // text does not quite fit into, and the tile clips its own last letter.
      each[name] = Math.ceil(probeNameEl.getBoundingClientRect().width) + 1;
    }
    const prev = nameW();
    const same =
      Object.keys(each).length === Object.keys(prev).length && Object.entries(each).every(([n, w]) => prev[n] === w);
    if (!same) setNameW(each);
  }

  /** The measured target for one tile's name, or nothing while unmeasured -
   *  the stylesheet's own cap stands in until the first pass lands. */
  const nameTarget = (name: string) => {
    const w = nameW()[name];
    return w ? `${w}px` : undefined;
  };

  // Inter is a webfont, so the first measurement can land in the fallback face
  // and report a narrower name than the one that ends up on screen - which the
  // tile then clips, because the target it was given is too small. `loadingdone`
  // as well as `ready`: the set resolves once, and a face can arrive later.
  onSettled(() => {
    const fonts = document.fonts;
    if (!fonts) return;
    void fonts.ready.then(() => measureNames());
    const remeasure = () => measureNames();
    fonts.addEventListener("loadingdone", remeasure);
    return () => fonts.removeEventListener("loadingdone", remeasure);
  });

  // The other things that move a name's width without touching the names:
  // zoom, and in dev a stylesheet edit. Both show up as the probe's own box
  // changing size, since it keeps the last name it measured. The pass ends on
  // that same name, so the box it leaves is the box it found and the observer
  // does not fire again on its own work. Guarded because jsdom has no observer.
  onSettled(() => {
    if (!probeNameEl || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measureNames());
    ro.observe(probeNameEl);
    return () => ro.disconnect();
  });

  // The set of names is the other input. After paint, or the probe has no box.
  createEffect(
    () =>
      visibleSpaces()
        .map((g) => g.name)
        .join(" "),
    () => {
      requestAnimationFrame(() => measureNames());
    },
  );

  // The strip's tile for one space. `SpaceTile` owns the shape; what is decided
  // here is the state it wears.
  const spaceTile = (g: Space) => {
    // Lit only while the tree is actually showing this space. In Global the
    // strip has moved on, and a second lit tile would say the sidebar is
    // showing two things.
    const on = () => !inGlobal() && activeSpace()?.name === g.name;
    return (
      <SpaceTile
        name={g.name}
        icon={g.icon}
        color={g.color}
        nameWidth={nameTarget(g.name)}
        active={on()}
        rail={railed()}
        dragging={dragSpace() === g.name}
        dropBefore={dropHint()?.name === g.name && !dropHint()!.after}
        dropAfter={dropHint()?.name === g.name && dropHint()!.after}
        menu={spaceMenu(g)}
        rollup={spaceRollup(g)}
        onClick={() => switchSpace(g)}
        onDragStart={(e) => {
          startAbsDrag(
            e,
            g.projects.map((p) => p.path),
          );
          setDragSpace(g.name);
        }}
        onDragOver={(e) => onSpaceDragOver(e, g)}
        onDrop={(e) => onSpaceDrop(e, g)}
        onDragEnd={() => {
          setDragSpace(null);
          setDropHint(null);
        }}
      />
    );
  };

  const dockTabCount = () => (props.liveTabs ?? []).filter((t) => isShellsKey(t.workspace)).length;

  const globalTile = () => (
    <SpaceTile
      name={GLOBAL_NAME}
      icon={globalLook().icon}
      color={globalLook().color}
      nameWidth={nameTarget(GLOBAL_NAME)}
      active={inGlobal()}
      rail={railed()}
      fixed
      menu={globalMenu()}
      rollup={() => {
        const shown = inGlobal() && !props.railOnly;
        return rollupStatuses(
          liveSessionStatuses().filter((s) => {
            if (isChatKey(s.folderPath)) {
              const c = chatAtKey(s.folderPath);
              if (c && chatSpace(c) !== GLOBAL_KEY) return false;
              return !shown || globalChatsCollapsed() || !shownChats().some((c) => chatKey(c.id) === s.folderPath);
            }
            const t = s.home?.topic ? globalTopics().find((t) => t.id === s.home!.topic) : undefined;
            if (t) return !shown || globalTopicsCollapsed() || !matchesTopic(t, query());
            if (s.spaceName !== GLOBAL_KEY) return false;
            const p = config()?.global?.projects.find((p) => p.branchUnits.some((u) => u.folderPath === s.folderPath));
            return !shown || globalProjectsCollapsed() || (p != null && !projectVisible(p));
          }),
        );
      }}
      onClick={switchToGlobal}
    />
  );

  function projectNode(group: () => Group, p: Project, rowDrag: SidebarDragProps) {
    const colourful = () => cardColoursFor(group().name) === "colourful";
    const popen = () => expanded().has(pkey(group(), p));
    const missing = () => p.availability === "missing";
    // A non-git folder has no branch node, and now no session rows
    // either: its project row *is* the branch-unit, a leaf that selects
    // its single unit when clicked.
    const plainDir = () => projectUnitKind(p) === "plain-dir";
    const folderUnit = () => p.branchUnits[0];
    // The flat units and the fan-out groups. An attempt of a worktree
    // container arrives as an ordinary worktree unit, so it is lifted
    // out here rather than rendered twice.
    const split = () => groupAttempts(inSpaces(p.branchUnits), attempts()[p.path] ?? [], attemptStandIn);
    const prStacks = createHeldValue(
      () => new Map(split().units.map((u) => [unitKey(u), shownPr(p, u)?.stack ?? null] as const)),
    );
    // A stack stands in the list as its number and an attempt group as its
    // id, which `For` keeps by value, so a poll tick that rebuilds the groups
    // does not rebuild every row in the card with them.
    const groups = () => groupsOf(p);
    const byBranch = createMemo(
      () => new Map(split().units.flatMap((u) => (u.branch ? [[u.branch, u] as const] : []))),
    );
    const membersOf = (name: string) =>
      (groups().find((gr) => gr.name === name)?.branches ?? []).flatMap((b) => byBranch().get(b) ?? []);
    const grouped = createMemo(() => new Set(groups().flatMap((gr) => gr.branches)));
    const loose = () => split().units.filter((u) => !u.branch || !grouped().has(u.branch));
    const stacked = createMemo(() => groupStacks(loose(), (u) => prStacks().get(unitKey(u)) ?? null));
    const stackOf = (n: number) => stacked().find((e): e is StackGroup => e.kind === "stack" && e.stack.number === n);
    const attemptOf = (id: string) => split().groups.find((grp) => grp.groupId === id);
    // A unit, a stack's number, or `attempt:<id>` / `group:<name>`.
    type Entry = BranchUnit | number | string;
    const unitsOf = (e: Entry): BranchUnit[] => {
      if (typeof e === "number") return stackOf(e)?.members ?? [];
      if (typeof e === "string" && e.startsWith("group:")) return membersOf(e.slice(6));
      if (typeof e === "string") return attemptOf(e.slice(8))?.members.map((m) => m.unit) ?? [];
      return [e];
    };
    const entryKey = (e: Entry) => (typeof e === "number" ? `stack:${e}` : typeof e === "string" ? e : unitKey(e));
    const entries = (): Entry[] => [
      ...stacked().map((e) => (e.kind === "unit" ? e.unit : e.stack.number)),
      ...split().groups.map((grp) => `attempt:${grp.groupId}`),
      ...groups()
        .filter((gr) => membersOf(gr.name).length > 0)
        .map((gr) => `group:${gr.name}`),
    ];
    const base = () => defaultBranchOf(p.path);
    const isGroupEntry = (e: Entry) => typeof e === "string" && e.startsWith("group:");
    const lanes = laneConfigFor(() => group().name);
    const liveLane = (u: BranchUnit): LaneId | null | "pending" => {
      if (u.branch !== null && u.branch === base()) return null;
      const child = unitChild(p, u);
      return child === "pending" ? child : laneOf(child, lanes());
    };
    const heldLanes = createHeldValue(() => {
      if (!lanes().enabled) return new Map<string, LaneId | null | "pending">();
      const all = [...split().units, ...split().groups.flatMap((grp) => grp.members.map((m) => m.unit))];
      return new Map(all.map((u) => [unitKey(u), liveLane(u)] as const));
    });
    const drawn = (lane: LaneId | null | "pending") => lane === null || laneOrder(lanes()).includes(lane as LaneId);
    const laneOfUnit = (u: BranchUnit) => {
      const held = heldLanes().get(unitKey(u));
      return held !== undefined && (held === "pending" || drawn(held)) ? held : liveLane(u);
    };
    const isPending = (u: BranchUnit | undefined) => u !== undefined && laneOfUnit(u) === "pending";
    const placeOf = (u: BranchUnit): LaneId | null => {
      const known = laneOfUnit(u);
      if (known !== "pending") return known;
      const last = projectLanes(p.path)[unitKey(u)];
      if (last === "main") return null;
      const id = last?.slice(5) as LaneId | undefined;
      return id && laneOrder(lanes()).includes(id) ? id : "working";
    };
    // The selected unit survives the cap in its own place: a highlight you
    // cannot see is worse than a longer list.
    const showAll = () => expanded().has(mkey(group(), p));
    const sections = createMemo(() =>
      arrange(entries(), {
        keysOf: (e) => unitsOf(e).map(unitKey),
        order: projectOrder(p.path),
        base: base(),
        cap: { size: BRANCH_CAP, keep: (e) => unitsOf(e).some(unitSelected), open: showAll() },
        lanes: lanes().enabled
          ? {
              of: (e) => (unitsOf(e)[0] ? placeOf(unitsOf(e)[0]) : null),
              order: laneOrder(lanes()),
              isGroup: isGroupEntry,
            }
          : undefined,
      }),
    );
    const section = () => sections()[0];
    const laneSection = (id: LaneId) => sections().find((sec) => sec.id === `lane:${id}`);
    const laneIds = () => sections().flatMap((sec) => (sec.id.startsWith("lane:") ? [sec.id.slice(5) as LaneId] : []));
    const laneUnits = (id: LaneId) => (laneSection(id)?.shown ?? []).flatMap(unitsOf);
    const laneKey = (id: LaneId) => `lane:${p.path}#${id}`;
    const parked = (id: LaneId) => startsParked(id) !== expanded().has(laneKey(id));
    const openLanes = () => laneIds().filter((id) => !parked(id));
    const parkedLanes = () => laneIds().filter(parked);
    const shown = () => ({ units: section().shown, hidden: section().hidden.flatMap(unitsOf) });
    const allUnitsOrder = () => {
      const keys = new Set(p.branchUnits.map(unitKey));
      for (const grp of split().groups) for (const m of grp.members) keys.add(unitKey(m.unit));
      return orderedKeys([...keys], projectOrder(p.path), base());
    };
    const lanesOnScreen = () => {
      const seen: Record<string, string> = { ...projectLanes(p.path) };
      for (const sec of sections())
        for (const e of [...sec.shown, ...sec.hidden]) {
          const units = unitsOf(e);
          if (!isGroupEntry(e) && isPending(units[0])) continue;
          for (const u of units) seen[unitKey(u)] = isGroupEntry(e) ? "group" : sec.id;
        }
      return seen;
    };
    createEffect(
      () => {
        if (missing() || p.branchUnits.length === 0) return null;
        if (!lanes().enabled) return { entries: allUnitsOrder(), seen: null };
        const seen = lanesOnScreen();
        return { entries: arrive(allUnitsOrder(), projectLanes(p.path), seen), seen };
      },
      (plan) => {
        if (!plan) return;
        later(() =>
          plan.seen ? saveProjectOrderSeen(p.path, plan.entries, plan.seen) : saveProjectOrder(p.path, plan.entries),
        );
      },
    );
    const groupOpen = (name: string) => !expanded().has(collapsedKey(p, name));
    const visibleOrder = () =>
      [...section().shown, ...openLanes().flatMap((id) => laneSection(id)?.shown ?? [])].flatMap((e) =>
        isGroupEntry(e) && !groupOpen((e as string).slice(6)) ? [] : unitsOf(e).map(unitKey),
      );
    const dragSection = (key: string) => {
      const branch = branchOfKey(key);
      if (branch && groupOf(groups(), branch)) return "group";
      if (key.startsWith("group:")) return "groupHead";
      return sections().find((sec) => [...sec.shown, ...sec.hidden].some((e) => entryKey(e) === key))?.id ?? null;
    };
    const branchOfKey = (key: string) => split().units.find((u) => unitKey(u) === key)?.branch ?? null;
    function newGroup(branches: string[]) {
      const name = freeName(groups());
      const colour = colourful()
        ? freeHue(
            groups(),
            GROUP_COLORS.map((c) => c.name),
          )
        : undefined;
      writeGroups(p, createGroup(groups(), name, branches, colour));
      editGroup(p, name);
    }
    projectActions.set(p.path, {
      order: visibleOrder,
      groupPicked: () => {
        const keys = pickedIn(p);
        const branches = visibleOrder()
          .filter((k) => keys.includes(k))
          .flatMap((k) => branchOfKey(k) ?? []);
        setPicked(null);
        if (branches.length > 0) newGroup(branches);
      },
    });
    onCleanup(() => projectActions.delete(p.path));
    const drag = createSidebarDrag({
      onActive: setDragOn,
      refuse: (from, to, zone) => {
        if (!lanes().enabled || zone === "middle" || to.section.startsWith("group:")) return null;
        const src = dragSection(from);
        if (src === "group" || src === to.section) return null;
        if (src === "groupHead") return to.section === "main" ? null : "Groups sit above the lanes.";
        return src?.startsWith("lane:")
          ? `Lanes follow PR state. Reorder inside ${LANE_LABEL[src.slice(5) as LaneId]}, or drop into a group.`
          : "Lanes follow PR state. Drop into a group instead.";
      },
      onCommit: ({ from, to }: DragCommit) => {
        const fromBranch = branchOfKey(from);
        if ("groupWith" in to) {
          if (!fromBranch) return;
          if (to.groupWith.startsWith("group:")) {
            const name = to.groupWith.slice(6);
            const at = groups().find((gr) => gr.name === name)?.branches.length ?? 0;
            writeGroups(p, putInGroup(groups(), name, fromBranch, at));
            return;
          }
          const target = branchOfKey(to.groupWith);
          if (target && target !== fromBranch) newGroup([target, fromBranch]);
          return;
        }
        if (to.section.startsWith("group:")) {
          if (!fromBranch) return;
          const name = to.section.slice(6);
          const list = groups().find((gr) => gr.name === name)?.branches ?? [];
          const was = list.indexOf(fromBranch);
          writeGroups(p, putInGroup(groups(), name, fromBranch, was >= 0 && was < to.index ? to.index - 1 : to.index));
          return;
        }
        const list = (sections().find((sec) => sec.id === to.section) ?? section()).shown;
        if (list.length === 0) return;
        const member = fromBranch ? groupOf(groups(), fromBranch) : undefined;
        const moving = member
          ? [from]
          : (() => {
              const e = list.find((x) => entryKey(x) === from);
              return e === undefined ? null : unitsOf(e).map(unitKey);
            })();
        if (!moving) return;
        if (member && fromBranch) writeGroups(p, takeOut(groups(), fromBranch));
        const before = to.index < list.length;
        const target = unitsOf(list[before ? to.index : list.length - 1]).map(unitKey);
        saveProjectOrder(p.path, moveKeys(allUnitsOrder(), moving, target, before ? "before" : "after"));
      },
    });
    const dragFor = (e: Entry, index: () => number, section = "main") =>
      drag.rowProps({
        key: entryKey(e),
        section,
        get index() {
          return index();
        },
        get paths() {
          return unitsOf(e).map((u) => u.folderPath);
        },
        groupable: typeof e === "object" || (typeof e === "string" && e.startsWith("group:")),
      });
    function groupCardNode(name: string, index: () => number) {
      const members = () => membersOf(name);
      const colour = () => groups().find((gr) => gr.name === name)?.colour;
      const open = () => groupOpen(name);
      const draft = () => {
        const d = groupDraft();
        return d?.path === p.path && d.name === name ? d.draft : null;
      };
      const rename = (text: string | null) => {
        if (!draft()) return;
        setGroupDraft(null);
        const next = text === null ? null : renameGroup(groups(), name, text);
        if (!next || text === name) return;
        if (!open()) {
          toggle(collapsedKey(p, name));
          toggle(collapsedKey(p, text!.trim()));
        }
        writeGroups(p, next);
      };
      return (
        <GroupCard
          name={name}
          count={members().length}
          open={open()}
          holdsSelection={!open() && members().some(unitSelected)}
          draft={draft()}
          onDraft={(d) => setGroupDraft({ path: p.path, name, draft: d })}
          onRename={rename}
          onToggle={() => toggle(collapsedKey(p, name))}
          tint={colourful() ? groupColor(colour()) : null}
          end={statusBubble(() => (open() ? null : bubbleForUnits(members())))}
          menu={[
            { label: "Rename", onClick: () => editGroup(p, name) },
            ...(colourful()
              ? [
                  { separator: true as const },
                  { heading: "Colour" },
                  {
                    swatches: GROUP_COLORS.map((c) => ({ value: c.name, label: c.name, hex: c.hex })),
                    value: groupColorName(colour()),
                    onPick: (c: string | null) => writeGroups(p, colourGroup(groups(), name, c)),
                  },
                ]
              : []),
            { separator: true },
            { label: "Ungroup", onClick: () => writeGroups(p, ungroup(groups(), name)) },
          ]}
          rowProps={dragFor(`group:${name}`, index)}
          tailProps={drag.rowProps({
            key: `group:${name}`,
            section: "main",
            get index() {
              return index();
            },
            paths: [],
            zone: "bottom",
          })}
        >
          <For each={members()}>
            {(u, i) =>
              unitNode(
                group,
                p,
                u,
                undefined,
                false,
                drag.rowProps({
                  key: unitKey(u),
                  section: `group:${name}`,
                  get index() {
                    return i();
                  },
                  paths: u.folderPath,
                }),
              )
            }
          </For>
        </GroupCard>
      );
    }
    const entryNode = (e: Entry, at: { index: () => number }, sec: string) =>
      typeof e === "number" ? (
        stackGroupNode(group, p, { get: () => stackOf(e) }, dragFor(e, at.index, sec))
      ) : isGroupEntry(e) ? (
        groupCardNode((e as string).slice(6), at.index)
      ) : typeof e === "string" ? (
        <Show when={attemptOf(e.slice(8))} keyed>
          {(grp) => attemptGroupNode(group, p, grp, dragFor(e, at.index, sec))}
        </Show>
      ) : (
        unitNode(group, p, e, undefined, false, dragFor(e, at.index, sec))
      );
    // Show the control only when it has something to say. Open, that is
    // "the list is longer than the cap"; closed, "something is actually
    // hidden" - which a cap+1 list whose last unit is selected is not.
    const truncated = () => (showAll() ? section().shown.length > BRANCH_CAP : shown().hidden.length > 0);
    // Everything under this project, groups included, for the rollup a
    // collapsed project row shows.
    const allUnits = () => [...split().units, ...split().groups.flatMap((grp) => grp.members.map((m) => m.unit))];
    return (
      <ProjectRow
        name={p.name}
        icon={<ProjectIcon seed={p.path} icon={p.icon} iconFile={p.iconFile} favicon={p.favicon} />}
        disclosure={!plainDir() && !missing()}
        open={popen()}
        editing={projectShown(p.path)}
        attached={
          group().name === GLOBAL_KEY
            ? { parent: shortHome(parentOf(p.path), home()), full: shortHome(p.path, home()) }
            : undefined
        }
        missing={missing()}
        menu={projectMenu(group(), p)}
        onClick={() => {
          if (missing() || !plainDir()) toggle(pkey(group(), p));
          else selectUnit(group(), p, folderUnit());
        }}
        rowProps={rowDrag}
        end={
          <>
            {/* Lit only when a worktree is missing a shared file, since
              a healthy container has nothing to say. Opens the
              project's settings on the section that has the gap. */}
            <Show when={sharedGaps()[p.path]}>
              {(n) => (
                <IconButton
                  size="xs"
                  class={rows.driftMark}
                  icon={<Icon icon={Unlink} />}
                  aria-label={`${p.name}: shared files missing from a worktree`}
                  tooltip={`${n()} shared ${n() === 1 ? "file is" : "files are"} missing from a worktree`}
                  onClick={(e: MouseEvent) => {
                    e.stopPropagation();
                    openProjectSettings(p.path, "worktrees");
                  }}
                />
              )}
            </Show>
            {/* Every untrusted project, since its language servers,
                debuggers and formatters stay off until it is trusted. */}
            <Show when={projectUntrusted(p.path)}>
              <IconButton
                size="sm"
                class={rows.trustMark}
                icon={<Icon icon={ShieldOff} />}
                aria-label={`${p.name}: not trusted`}
                tooltip="Not trusted: its language servers, debuggers and formatters are off"
                onClick={(e: MouseEvent) => {
                  e.stopPropagation();
                  openProjectSettings(p.path, "tooling");
                }}
              />
            </Show>
            {reviewRequestsNode(p)}
            {accountAvatarNode(p)}
            {forgeDoorNode(p)}
            {statusBubble(() =>
              plainDir() ? bubbleForUnits([folderUnit()]) : !popen() ? bubbleForUnits(allUnits()) : null,
            )}
          </>
        }
      >
        <Show when={popen() && missing()}>
          <div class={styles.missingNote}>
            <Icon icon={TriangleAlert} class={styles.missingNoteIcon} />
            <div class={styles.missingNoteBody}>
              <p>
                Tori can't find <strong>{shortHome(p.path, home())}</strong>. The drive may be unplugged, or the folder
                was moved. Sessions from the old place stay there.
              </p>
              <div class={styles.missingNoteActions}>
                <Button size="sm" variant="primary" onClick={() => void locateFolder(p)}>
                  Locate…
                </Button>
                <Button size="sm" onClick={() => setDetachReq({ p, busy: false })}>
                  Detach
                </Button>
              </div>
            </div>
          </div>
        </Show>
        <Show when={popen() && !plainDir() && !missing()}>
          <For
            each={shown().units}
            fallback={
              <Show when={split().groups.length === 0 && laneIds().length === 0}>
                <EmptyRow>no branches</EmptyRow>
              </Show>
            }
          >
            {(e, i) => entryNode(e, { index: i }, "main")}
          </For>
          <Show when={truncated()}>{moreNode(group, p, () => shown().hidden)}</Show>
          <For each={openLanes()}>
            {(id) => (
              <LaneCard
                lane={id}
                count={laneUnits(id).length}
                hue={colourful() ? LANE_HUE[id] : null}
                onPark={() => toggle(laneKey(id))}
              >
                <For each={laneSection(id)?.shown ?? []}>{(e, i) => entryNode(e, { index: i }, `lane:${id}`)}</For>
              </LaneCard>
            )}
          </For>
          <Show when={parkedLanes().length > 0}>
            <ParkedLanes
              lanes={parkedLanes().map((id) => ({
                lane: id,
                count: laneUnits(id).length,
                holdsSelection: laneUnits(id).some(unitSelected),
                hue: colourful() ? LANE_HUE[id] : null,
              }))}
              onOpen={(id) => toggle(laneKey(id))}
            />
          </Show>
          <Show when={drag.refused()}>
            {(r) => (
              <div class={styles.dragRefused} style={{ left: `${r().x + 14}px`, top: `${r().y + 14}px` }}>
                <Icon icon={Ban} />
                <span>{r().reason}</span>
              </div>
            )}
          </Show>
        </Show>
      </ProjectRow>
    );
  }

  // A space tile's own rollup: for the inactive spaces, their whole tree is
  // structurally hidden (Arc-style, only the active space renders), so every
  // one of their live sessions bubbles to the tile. For the active space, its
  // own rendered project rows already carry their own bubble when collapsed -
  // only a project the search filter hid entirely (never rendered, so no row
  // to bubble to) still needs to surface on the tile.
  function spaceRollup(g: Group) {
    // "Active" here means its tree is on screen. In Global, or with the sidebar
    // down to its rail, nothing of it is rendered, so all of its sessions
    // bubble to the tile.
    const isActive = () => !inGlobal() && !props.railOnly && activeSpace()?.name === g.name;
    const chatHere = (s: LiveSessionStatus) => {
      const c = chatAtKey(s.folderPath);
      return !!c && chatSpace(c) === g.name;
    };
    const inThis = (s: LiveSessionStatus) => (isChatKey(s.folderPath) ? chatHere(s) : s.spaceName === g.name);
    return () =>
      isActive()
        ? rollupStatuses(
            liveSessionStatuses().filter((s) => {
              if (!inThis(s)) return false;
              if (isChatKey(s.folderPath)) return !shownSpaceChats().some((c) => chatKey(c.id) === s.folderPath);
              const topic = s.home?.topic;
              if (topic && spaceTopics().some((t) => t.id === topic))
                return !shownSpaceTopics().some((t) => t.id === topic);
              const p = g.projects.find((p) => p.branchUnits.some((u) => u.folderPath === s.folderPath));
              return p != null && !projectVisible(p);
            }),
          )
        : bubbleFor(inThis);
  }

  return (
    <div
      class={[
        `${styles.tree} ${rows.rowScope}`,
        { [styles.railed]: railed(), [styles.railOnly]: railed() && props.railOnly },
      ]}
      onPointerEnter={() => setPointerIn(true)}
      onPointerLeave={() => setPointerIn(false)}
    >
      <div
        class={styles.treeHead}
        // Focus gone from the head is the filter abandoned. Moving inside it
        // (to a tab) is not, which would otherwise close on the way past.
        onFocusOut={(e) => {
          if (!searching()) return;
          const next = e.relatedTarget as Node | null;
          if (next && e.currentTarget.contains(next)) return;
          closeSearch();
        }}
      >
        {/* A strut, zero wide: it holds the first line at the pane strips'
            height, so the field taking a second one grows the head downward
            instead of lifting the title. */}
        <span class={styles.headStrut} aria-hidden="true" />
        {/* Withheld until there is a space to name, or it would read "Spaces"
            at every cold start. */}
        <Show when={inGlobal() || activeSpace()}>
          <div class={styles.spaceHeader} onContextMenu={onSpaceAreaMenu}>
            <span class={styles.spaceHeaderName}>{headingName()}</span>
            <Show when={inGlobal()}>
              <Dropdown as="span" wrapper class={styles.spaceHeaderMenu} items={globalMenu()} placement="corner">
                <Button
                  variant="ghost"
                  size="sm"
                  class={styles.spaceHeaderMenuBtn}
                  tooltip={`Actions for ${GLOBAL_NAME}`}
                  icon={<Icon icon={Ellipsis} />}
                />
              </Dropdown>
            </Show>
            <Show when={activeSpace()}>
              {(g) => (
                <Dropdown as="span" wrapper class={styles.spaceHeaderMenu} items={spaceMenu(g())} placement="corner">
                  <Button
                    variant="ghost"
                    size="sm"
                    class={styles.spaceHeaderMenuBtn}
                    tooltip={`Actions for ${g().name}`}
                    icon={<Icon icon={Ellipsis} />}
                  />
                </Dropdown>
              )}
            </Show>
          </div>
        </Show>
        <Show when={searching()}>
          <input
            ref={(el) => {
              searchEl = el;
              // Opened to be typed in. After paint, or the element is not
              // focusable yet.
              requestAnimationFrame(() => el.focus());
            }}
            class={styles.searchInput}
            // A placeholder is not a name: it goes the moment anything is
            // typed, and this field is now mounted only while it is in use.
            aria-label={`Filter ${filterNoun()}`}
            placeholder={`Filter ${filterNoun()} (⌘⇧E)`}
            value={query()}
            onInput={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => e.key === "Escape" && closeSearch()}
          />
        </Show>
        {/* Only while the field is shut: open, the field is the affordance and
            the icon would be a second one beside it, in the space it wants. */}
        <Show when={!searching()}>
          <Button
            class={styles.searchToggle}
            variant="ghost"
            size="md"
            aria-label="Filter"
            tooltip="Filter (⌘⇧E)"
            icon={<Icon icon={Search} />}
            onClick={() => setSearching(true)}
          />
        </Show>
      </div>

      {/* Hidden rather than unmounted, unlike a space's tree: it hosts the
          Topic dialogs, which a Topic row in any space opens. */}
      <TopicList
        hidden={!inGlobal()}
        onContextMenu={onSpaceAreaMenu}
        class={styles.topicList}
        spaces={treeSpaces()}
        targets={visibleSpaces()}
        query={query()}
        activeId={activeTopicId()}
        activeRoot={activeTopicRoot()}
        onOpenMember={(f, root) => selectTopic(f, root)}
        topicStatus={topicStatus}
        fold={topicFold(`tm:${GLOBAL_KEY}`)}
        listing={(t) => (!inGlobalTree(t) ? null : goneSpace(t.space) ? "gone" : "listed")}
        actions={topicActions}
        lead={chatGroup(() => GLOBAL_KEY, homeChats)}
        collapsed={globalTopicsCollapsed()}
        head={
          <GroupHead
            label="Topics"
            count={counted(shownGlobalTopics().length, globalTopics().length)}
            filtered={!!q()}
            open={!globalTopicsCollapsed()}
            onToggle={() => toggle(gtkey)}
            end={statusBubble(() =>
              globalTopicsCollapsed()
                ? rollupStatuses(
                    liveSessionStatuses().filter((s) => shownGlobalTopics().some((t) => t.id === s.home?.topic)),
                  )
                : null,
            )}
            addLabel={`New Topic in ${GLOBAL_NAME}`}
            onAdd={() => topicActions.openNew()}
          />
        }
        tail={
          <>
            <Show when={(config()?.global?.projects.length ?? 0) > 0}>
              <GroupHead
                label="Projects"
                count={counted(globalProjects().length, config()?.global?.projects.length ?? 0)}
                filtered={!!q()}
                open={!globalProjectsCollapsed()}
                onToggle={() => toggle(gpkey)}
                end={statusBubble(() =>
                  globalProjectsCollapsed() ? bubbleFor((s) => s.spaceName === GLOBAL_KEY && !s.home?.topic) : null,
                )}
                addLabel="Attach folder…"
                onAdd={() => void attachFolder()}
              />
              <Show when={!globalProjectsCollapsed()}>
                <For each={globalFold.shown()} fallback={<EmptyRow>no matches in {GLOBAL_NAME}</EmptyRow>}>
                  {(p, i) => projectNode(globalAsSpace, p, globalFold.dragFor(p, { index: i }))}
                </For>
                {globalFold.row()}
              </Show>
            </Show>
          </>
        }
        empty={
          <Show when={!config()?.global?.projects.length && !homeChats().length}>
            <div class={`tree-empty ${styles.globalEmpty}`}>
              <p>Chats you start, folders you attach and Topics that cross spaces show up here.</p>
              <Button size="sm" icon={<Icon icon={FolderInput} />} onClick={() => void attachFolder()}>
                Attach folder…
              </Button>
            </div>
          </Show>
        }
      />

      <Show when={!inGlobal()}>
        <OverlayScroll
          class={styles.treeScroll}
          contentClass={rows.glideFrame}
          onContextMenu={onSpaceAreaMenu}
          data-spaces-tree
        >
          <RowGlide />
          {chatGroup(() => activeSpace()?.name ?? "", spaceChats)}
          <Show when={topicsGroupSpace()}>
            {(g) => {
              const open = () => !spaceTopicsCollapsed();
              return (
                <>
                  <GroupHead
                    label="Topics"
                    count={counted(shownSpaceTopics().length, spaceTopics().length)}
                    filtered={!!q()}
                    open={open()}
                    onToggle={() => toggle(tkey(g()))}
                    end={statusBubble(() =>
                      open() ? null : bubbleFor((s) => shownSpaceTopics().some((t) => t.id === s.home?.topic)),
                    )}
                    addLabel={`New Topic in ${g().name}`}
                    onAdd={() => topicActions.openNew(g().name)}
                  />
                  <Show when={open()}>
                    <TopicRows
                      topics={spaceTopics()}
                      query={query()}
                      spaces={visibleSpaces()}
                      actions={topicActions}
                      activeId={activeTopicId()}
                      activeRoot={activeTopicRoot()}
                      onOpenMember={(f, root) => selectTopic(f, root)}
                      topicStatus={topicStatus}
                      fold={topicFold(`tm:${g().name}`)}
                    />
                  </Show>
                </>
              );
            }}
          </Show>
          {/* Non-empty only while a space is active, so `activeSpace()!` holds. */}
          <Show when={activeProjects().length > 0}>
            <GroupHead
              label="Projects"
              count={counted(activeProjects().length, activeSpace()!.projects.length)}
              filtered={!!q()}
              open={!spaceProjectsCollapsed()}
              onToggle={() => toggle(spkey(activeSpace()!))}
              end={statusBubble(() =>
                spaceProjectsCollapsed() ? bubbleForUnits(activeProjects().flatMap((p) => p.branchUnits)) : null,
              )}
              addLabel={`New in “${activeSpace()!.name}”`}
              onAdd={() => openNewProject(activeSpace()!)}
            />
            <Show when={!spaceProjectsCollapsed()}>
              <For each={spaceFold.shown()}>
                {(p, i) => projectNode(() => activeSpace()!, p, spaceFold.dragFor(p, { index: i }))}
              </For>
              {spaceFold.row()}
            </Show>
          </Show>

          <Show when={(config()?.spaces ?? []).length > 0 && activeProjects().length === 0}>
            <Show
              when={!q() && activeSpace()}
              fallback={
                <Show when={shownSpaceTopics().length === 0 && shownSpaceChats().length === 0}>
                  <EmptyRow>no matches in this space</EmptyRow>
                </Show>
              }
            >
              {(g) => (
                <div class="tree-empty">
                  <p>This space has no projects yet. Press Add to create, clone or add one.</p>
                  <Button icon={<Icon icon={Plus} />} onClick={() => openNewProject(g())}>
                    Add
                  </Button>
                </div>
              )}
            </Show>
          </Show>
        </OverlayScroll>

        <Show when={activeSpace()}>
          {(g) => (
            <Dropdown
              open={spaceAnchor() != null}
              anchor={spaceAnchor() ?? { x: 0, y: 0 }}
              onOpenChange={(open) => !open && setSpaceAnchor(undefined)}
              items={spaceMenu(g())}
            />
          )}
        </Show>
      </Show>
      <Show when={inGlobal()}>
        <Dropdown
          open={spaceAnchor() != null}
          anchor={spaceAnchor() ?? { x: 0, y: 0 }}
          onOpenChange={(open) => !open && setSpaceAnchor(undefined)}
          items={globalMenu()}
        />
      </Show>

      <Show when={unfinished()} keyed>
        {(moves) => <UnfinishedMove moves={moves} onResume={resumeUnfinished} />}
      </Show>
      <MisplacedProjects
        paths={config()?.misplaced ?? []}
        home={home()}
        onAttach={setAttachAt}
        onSort={() => setGrouping(true)}
      />
      <Show when={grouping() && config()?.roots[0]}>
        {(base) => (
          <GroupingDialog
            base={base()}
            onDone={(warnings) => {
              setGrouping(false);
              for (const w of warnings) setError(w);
              void loadConfig();
            }}
            onCancel={() => setGrouping(false)}
          />
        )}
      </Show>
      {/* Outside the tree's gate: the strip is how you leave a space, so it
          renders for every one, Global included even before any named space
          exists. */}
      <Show when={config()}>
        <div
          class={[
            styles.spaceBar,
            {
              [styles.rail]: railed(),
              [styles.belowMisplaced]: !!config()?.misplaced?.length || !!unfinished(),
            },
          ]}
        >
          <TileProbe
            glyph={House}
            ref={(el) => (probeEl = el)}
            nameRef={(el) => (probeNameEl = el)}
            textRef={(el) => (probeTextEl = el)}
          />
          <div class={styles.stripNav}>
            {/* Outside the scroller and ahead of it, past a rule: a long space
                list can never carry Global off, and it keeps the first slot. */}
            {globalTile()}
            <Show when={hasSpaces()}>
              <div class={styles.spaceDivider} />
            </Show>
            <div class={styles.spaceScroll}>
              <For each={visibleSpaces()}>{(g) => spaceTile(g)}</For>
            </div>

            {/* The rail has the height to spare that the strip never had, so
                New space gets a tile there instead of hiding in a menu. */}
            <Show when={railed()}>
              <Tooltip
                as="button"
                type="button"
                class={`${styles.stripBtn} ${styles.addSpaceBtn}`}
                label="New space"
                placement="right"
                aria-label="New space"
                onClick={() => addSpace()}
              >
                <Icon icon={Plus} />
              </Tooltip>
            </Show>
          </div>

          <Tooltip
            as="button"
            type="button"
            class={[`${styles.stripBtn} ${styles.dockBtn}`, { [styles.active]: dockOpen() }]}
            label={dockOpen() ? "Hide the dock (⌘⌃J)" : "Show the dock (⌘⌃J)"}
            placement={railed() ? "right" : undefined}
            aria-label="Dock"
            aria-pressed={dockOpen() ? "true" : "false"}
            onClick={() => emit(TOGGLE_DOCK)}
          >
            <Icon icon={SquareTerminal} />
            <Show when={!dockOpen() && dockTabCount() > 0}>
              <CountBubble>{dockTabCount()}</CountBubble>
            </Show>
          </Tooltip>
        </div>
      </Show>

      <Show when={promptReq()}>
        <PromptModal
          title={promptReq()!.title}
          initial={promptReq()!.initial}
          note={promptReq()!.note}
          onSubmit={(v) => resolvePrompt(v)}
          onCancel={() => resolvePrompt(null)}
        />
      </Show>

      <Show when={pickReq()}>
        <PickerModal
          title={pickReq()!.title}
          items={pickReq()!.items}
          placeholder="Type to filter…"
          onSubmit={(v) => resolvePick(v)}
          onCancel={() => resolvePick(null)}
        />
      </Show>

      <Show when={deleteReq()}>
        {(req) => (
          <ConfirmDeleteSpace
            spaceName={req().name}
            kind={req().mode}
            path={shortHome(req().path, home())}
            entries={req().entries}
            loading={req().loading}
            runningCount={req().runningCount}
            sizeBytes={req().sizeBytes}
            title={
              req().mode === "folder"
                ? `Remove folder “${req().name}”?`
                : req().mode === "project"
                  ? `Remove project “${req().name}”?`
                  : undefined
            }
            confirmLabel={
              req().mode === "folder" ? "Remove folder" : req().mode === "project" ? "Remove project" : undefined
            }
            topics={req().mode === "space" ? topics() : undefined}
            chats={
              req().mode === "space"
                ? chats()
                    .filter((c) => c.space === req().name)
                    .map((c) => c.name ?? NEW_CHAT_NAME)
                : undefined
            }
            spaces={config()?.spaces}
            artifacts={req().mode === "space" ? req().artifacts : undefined}
            onConfirm={(dropArtifacts) => confirmDeleteSpace(dropArtifacts)}
            onCancel={() => setDeleteReq(null)}
          />
        )}
      </Show>

      <Show when={confirmReq()}>
        <ConfirmDialog
          title={confirmReq()!.title}
          message={confirmReq()!.message}
          confirmLabel={confirmReq()!.confirmLabel}
          danger={confirmReq()!.danger}
          altLabel={confirmReq()!.altLabel}
          onAlt={() => {
            confirmReq()!.onAlt?.();
            resolveConfirm(false);
          }}
          onConfirm={() => resolveConfirm(true)}
          onCancel={() => resolveConfirm(false)}
        />
      </Show>

      <Show when={wtReq()}>
        {(req) => (
          <WorktreeRemoveDialog
            label={displayBranch(req().u)}
            path={req().u.folderPath}
            branch={req().u.branch}
            dirty={req().dirty}
            unpushed={req().unpushed}
            hasRemote={req().hasRemote}
            ignoredWork={req().ignoredWork}
            submodules={req().submodules}
            operation={req().operation}
            largeFiles={req().largeFiles}
            keepsCopy={req().keepsCopy}
            keepsCopyWithBranch={req().keepsCopyWithBranch}
            runningCount={req().runningCount}
            busy={req().busy}
            onConfirm={(opts) => confirmRemoveWorktree(opts)}
            onCancel={() => setWtReq(null)}
          />
        )}
      </Show>

      <Show when={attachAt()} keyed>
        {(at) => (
          <AttachFolderDialog
            path={at}
            home={home()}
            onChange={() => pickFolder("Choose a folder to attach")}
            onDone={(_, warning) => {
              setAttachAt(null);
              if (warning) setError(warning);
              void loadConfig();
            }}
            onCancel={() => setAttachAt(null)}
          />
        )}
      </Show>

      <Show when={detachReq()?.p} keyed>
        {(p) => (
          <DetachConfirm
            name={p.name}
            path={shortHome(p.path, home())}
            {...detachFacts(p)}
            busy={detachReq()?.busy}
            onConfirm={() => void confirmDetach()}
            onCancel={() => setDetachReq(null)}
          />
        )}
      </Show>

      <Show when={moveReq()} keyed>
        {(req) => (
          <MoveToTopicDialog
            repoPath={req.p.path}
            worktreePath={req.u.folderPath}
            label={req.u.label}
            branch={req.u.branch}
            space={req.g.name === GLOBAL_KEY ? undefined : req.g.name}
            topics={topics()}
            spaces={treeSpaces()}
            onDone={(topic) => {
              const root = req.u.folderPath;
              const created = !topics().some((f) => f.id === topic.id);
              applyTopic(topic);
              setMoveReq(null);
              emitWith<TabsJoined>(TABS_JOINED, {
                from: root,
                to: topicKey(topic.id),
                home: chatRoot(topicSelection(topic)),
              });
              openTopic(topic, root);
              const draft = created ? newTopicDraft(topic) : null;
              if (draft) emitWith<DraftIntoNew>(DRAFT_INTO_NEW, draft);
            }}
            onCancel={() => setMoveReq(null)}
          />
        )}
      </Show>

      <Show when={brReq()}>
        {(req) => (
          <BranchRemoveDialog
            branch={req().u.branch!}
            unpushed={req().unpushed}
            hasRemote={req().hasRemote}
            busy={req().busy}
            onConfirm={(opts) => confirmRemoveBranch(opts)}
            onCancel={() => setBrReq(null)}
          />
        )}
      </Show>

      <Show when={convertReq()}>
        {(req) => (
          <ConvertLayoutDialog
            projectName={req().p.name}
            projectPath={req().p.path}
            preview={req().preview}
            refusal={req().refusal}
            blockers={req().blockers}
            busy={req().busy}
            onConfirm={() => void confirmConvert()}
            onCancel={() => setConvertReq(null)}
          />
        )}
      </Show>

      <Show when={restoreReq()}>
        {(req) => (
          <RestoreWorktreeDialog
            projectName={req().p.name}
            rescues={req().rescues}
            busy={req().busy}
            onRestore={(id) => void confirmRestore(id)}
            onCancel={() => setRestoreReq(null)}
          />
        )}
      </Show>

      <Show when={initReq()}>
        <InitGitDialog
          folderName={initReq()!.p.name}
          busy={initReq()!.busy}
          onConfirm={(opts) => confirmInitGit(opts)}
          onCancel={() => setInitReq(null)}
        />
      </Show>

      <Show when={branchReq()}>
        {(req) => (
          <AddBranchDialog
            mode={req().mode}
            projectName={req().p.name}
            projectPath={shortHome(req().p.path, home())}
            locals={req().locals}
            remotes={req().remotes}
            taken={req().taken}
            fetching={req().fetching}
            onFetch={hasOrigin(req().p) ? () => fetchForBranchDialog() : undefined}
            deleting={req().deleting}
            onDeleteAsk={(branch) => askDeleteBranchInPicker(branch)}
            onDeleteConfirm={() => void confirmDeleteBranchInPicker()}
            onDeleteCancel={() => setBranchReq((r) => (r ? { ...r, deleting: null } : r))}
            busy={req().busy}
            prefill={req().prefill}
            baseDefault={req().baseDefault}
            issues={req().issues ? issueSourceFor(req().p) : undefined}
            issueKey={req().issues ? req().issueKey : undefined}
            onConfirm={(pick) => void confirmAddBranch(pick)}
            onCancel={() => setBranchReq(null)}
          />
        )}
      </Show>

      <Show when={originReq()}>
        {(req) => (
          <ChangeOriginDialog
            projectName={req().p.name}
            current={req().current}
            busy={req().busy}
            onConfirm={(url) => void confirmOrigin(url)}
            onCancel={() => setOriginReq(null)}
          />
        )}
      </Show>

      <Show when={newReq()}>
        <NewProjectDialog
          spaceName={newReq()!.g.name}
          busy={newReq()!.busy}
          onConfirm={(opts) => confirmNewProject(opts)}
          onCancel={() => setNewReq(null)}
          move={
            baseFolder()
              ? {
                  base: baseFolder()!,
                  home: home(),
                  pickFolder: () => pickFolder(`Choose a folder to move into ${newReq()!.g.name}`),
                  countRunning: countRunningAgents,
                  onMoved: (_, warnings) => moved(warnings),
                }
              : undefined
          }
        />
      </Show>

      <Show when={spaceMoveReq() && baseFolder()}>
        <MoveToSpaceDialog
          name={spaceMoveReq()!.p.name}
          path={spaceMoveReq()!.p.path}
          base={baseFolder()!}
          home={home()}
          spaces={moveTargets(spaceMoveReq()!.from)}
          countRunning={countRunningAgents}
          onMoved={(_, warnings) => moved(warnings)}
          onCancel={() => setSpaceMoveReq(null)}
        />
      </Show>

      <Show when={spaceReq()}>
        <SpaceDialog
          mode="new"
          name=""
          icon={null}
          color={null}
          spaces={(config()?.spaces ?? []).map((s) => s.name)}
          busy={spaceReq()!.busy}
          onConfirm={(opts) => confirmSpace(opts)}
          onCancel={() => setSpaceReq(null)}
        />
      </Show>
      <Show when={spaceSettings()}>
        {(key) => {
          const global = () => key() === GLOBAL_KEY;
          const look = () =>
            global()
              ? { ...globalLook(), path: undefined, projects: config()?.global?.projects ?? [] }
              : (config()?.spaces ?? []).find((sp) => sp.name === key());
          return (
            <Show when={look()}>
              {(g) => (
                <SpaceSettingsDialog
                  space={key()}
                  name={g().name}
                  icon={g().icon ?? null}
                  color={g().color ?? null}
                  path={g().path}
                  projects={g().projects.length}
                  global={global()}
                  onClose={() => setSpaceSettings(null)}
                />
              )}
            </Show>
          );
        }}
      </Show>
    </div>
  );
}
