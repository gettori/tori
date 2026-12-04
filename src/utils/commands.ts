// The one canonical command table. Everything that can be *run* by name is here:
// the omnibox lists it, the Cmd+/ sheet lists the subset that carries keys,
// and `hotkeys.ts` dispatches that same subset. A command cannot be added,
// changed, or removed in one surface without the others following, which is the
// drift that makes a printed shortcut list lie.
//
// **This module imports `./events` and `./settingsCatalog`, and nothing else,
// deliberately.** `hotkeys.ts` derives its bindings from here and `TerminalView`
// imports `hotkeys.ts`, so any import added here lands in the terminal's chunk.
// That is why every `run` emits an event instead of calling the thing it means,
// and why enablement travels as a declarative `requires` tag rather than as a
// read of some store: resolving the tags is the omnibox's job (see
// components/Omnibox), and it already sits at the leaf of the graph where reading the
// editor and git stores costs nothing. The catalogue is admitted on the same
// terms: it is a list of labels that imports nothing at runtime, which
// `commands.test.ts` checks rather than takes on trust.
import { SECTION_TITLES, SETTINGS, SETTING_TABS } from "./settingsCatalog";
import {
  emit,
  emitWith,
  CHECK_UPDATES,
  OPEN_ABOUT,
  FOCUS_SEARCH,
  FOCUS_TERMINAL,
  FOCUS_TOASTS,
  RUN_LAST_TASK,
  START_RUN,
  STOP_RUN,
  DEBUG_START,
  DEBUG_STOP,
  DEBUG_TOGGLE_BREAKPOINT,
  DEBUG_PICK,
  type DebugPick,
  FOCUS_PROJECT_SEARCH,
  FOCUS_PR_REVIEW,
  TAB_JUMP,
  TAB_CYCLE,
  CLOSE_TAB,
  NEXT_WAITING_SESSION,
  NEW_CHAT,
  READ_LAST_REPLY,
  READ_SELECTION,
  STOP_READING,
  STOP_CHAT,
  type StopChat,
  OPEN_OMNIBOX,
  type OpenOmnibox,
  TOGGLE_SHORTCUTS,
  OPEN_DIGEST,
  ZOOM_IN,
  ZOOM_OUT,
  ZOOM_RESET,
  TOGGLE_AUTOPILOT_VIEW,
  TOGGLE_INBOX,
  OPEN_INBOX,
  type OpenInbox,
  SESSION_HISTORY,
  NEW_TERMINAL,
  CONTINUE_IN_CHAT,
  TOGGLE_AUTOPILOT_POPUP,
  RELOAD_APP,
  TOGGLE_SIDEBAR,
  COLLAPSE_PROJECTS,
  GROUP_BRANCHES,
  EXPAND_PROJECTS,
  TOGGLE_TERMINAL,
  TOGGLE_EDITOR,
  TOGGLE_FILETREE,
  TOGGLE_DOCK,
  SPLIT_PANE,
  type SplitPane,
  CLOSE_PANE,
  MOVE_TAB_TO_PANE,
  type MoveTabToPane,
  SET_RIGHT_MODE,
  type SetRightMode,
  EDITOR_SAVE,
  EDITOR_SAVE_AS,
  EDITOR_NEW_SCRATCH,
  EDITOR_CLOSE_TAB,
  EDITOR_TOGGLE_PREVIEW,
  EDITOR_TOGGLE_SOFT_WRAP,
  EDITOR_GOTO_LINE,
  EDITOR_NAV_BACK,
  EDITOR_NAV_FORWARD,
  EDITOR_REOPEN_CLOSED,
  EDITOR_EXPAND_SELECTION,
  EDITOR_SHRINK_SELECTION,
  EDITOR_JOIN_LINES,
  EDITOR_SPLIT_SELECTION,
  PREFS_TOGGLE,
  PREFS_SET,
  type PrefsSet,
  type PrefsToggle,
  OPEN_SETTINGS,
  type OpenSettings,
  EDITOR_LSP_DEFINITION,
  EDITOR_LSP_REFERENCES,
  EDITOR_LSP_RENAME,
  EDITOR_LSP_FORMAT,
  EDITOR_LSP_CODE_ACTION,
  EDITOR_PEEK_DEFINITION,
  EDITOR_PEEK_REFERENCES,
  EDITOR_PEEK_IMPLEMENTATION,
  EDITOR_PEEK_TYPE_DEFINITION,
  EDITOR_LSP_SOURCE_ACTION,
  SOURCE_KINDS,
  type SourceAction,
  GIT_STAGE_ACTIVE,
  GIT_UNSTAGE_ACTIVE,
  GIT_COMMIT,
  GIT_PUSH,
  GIT_FETCH,
  GIT_PULL,
  GIT_PULL_REBASE,
  GIT_SYNC,
  GIT_STAGE_ALL,
  GIT_UNSTAGE_ALL,
  GIT_DISCARD_ALL,
  GIT_COMMIT_SIGNOFF,
  GIT_UNDO_COMMIT,
  GIT_STASH_STAGED,
  GIT_MERGE_BRANCH,
  GIT_REBASE_BRANCH,
  GIT_ABORT,
  GIT_CONTINUE,
  GIT_SKIP,
  GIT_AUTOSQUASH,
  GIT_BRANCH_CREATE,
  GIT_BRANCH_RENAME,
  GIT_BRANCH_DELETE,
  LINK_ISSUE,
  UNLINK_ISSUE,
  OPEN_GROUPING,
  NEW_TOPIC,
  NEW_SPACE,
  NEW_PROJECT,
  ATTACH_FOLDER,
  SPACE_SETTINGS,
  OPEN_GRAPH,
} from "./events";

/** Where a command is listed, in the palette and in the Cmd+/ sheet. */
export type CommandGroup =
  | "navigate"
  | "view"
  | "search"
  | "terminal"
  | "session"
  | "editor"
  | "git"
  | "settings"
  | "help";

/**
 * Where a key-carrying command is handled, which decides whether it survives
 * terminal focus.
 *
 * - `global`: routed through `dispatchHotkey`, which BOTH the window listener
 *   and TerminalView's `attachCustomKeyEventHandler` call, so it fires even
 *   while an xterm textarea has DOM focus (which otherwise swallows keydown
 *   before it reaches window).
 * - `window`: window listener only. Cmd+P is deliberately here, not global:
 *   the omnibox should not steal the key from a program running in the terminal.
 * - `terminal`: owned by the focused terminal itself and has no table-level
 *   action, because it acts on one xterm instance rather than emitting a
 *   global event. Listed here so the sheet stays complete.
 * - `editor`: owned by CodeMirror's keymap, so no dispatcher here fires it, and
 *   it never becomes a menu accelerator, which would take the key from the
 *   composer and the terminal too. Listed so the sheet and the menu show it.
 */
export type CommandScope = "global" | "window" | "terminal" | "editor";

/**
 * What has to be true for a command to do anything, as a tag rather than a
 * predicate. A predicate would have to read the editor and git stores, and
 * importing either here would put them in the terminal's chunk (see the module
 * comment). The palette resolves these into a refusal reason.
 */
export type Requirement =
  | "editorTab"
  | "editorFile"
  | "gitRoot"
  | "staged"
  | "ahead"
  /** The active file's server offers whole-file actions. Unlike the tags above,
   *  an unmet `sourceActions` **hides** the command rather than disabling it:
   *  the others mean "you have not done the prerequisite yet", which is worth
   *  saying, and this one means "this language has no such feature", which is
   *  not actionable and would put three dead rows in every palette. Same rule
   *  the Outline tab uses to hide itself. */
  | "sourceActions"
  /** The active file's server advertises this provider. Hides when unmet, for
   *  `sourceActions`' reason. */
  | "implementationProvider"
  | "typeDefinitionProvider"
  /** The worktree in front belongs to a project with a run command. Hides
   *  when unmet, since most projects never set one. */
  | "runCommand"
  | "runIdle"
  | "runLive"
  | "heldSelection"
  | "frontChat"
  | "reading"
  /** This Mac can run Read aloud. Hides when unmet, since an Intel Mac never
   *  can. */
  | "localSpeech"
  /** A branch is selected. Hides when unmet, so a Topic lists only its own
   *  pair. */
  | "frontUnit"
  /** A Topic is selected. Hides when unmet, for `frontUnit`'s reason. */
  | "frontTopic"
  | "frontIssue"
  | "frontFolder"
  /** A session is selected. Hides when unmet, for `frontUnit`'s reason. */
  | "frontSession"
  | "sessionAgent";

export type Command = {
  id: string;
  label: string;
  group: CommandGroup;
  /** Secondary text in the palette. */
  sub?: string;
  /** Key chips, in display order. Present means this is also a binding. */
  keys?: string[];
  scope?: CommandScope;
  match?: (e: KeyboardEvent) => boolean;
  /** Absent for `terminal` scope, whose handler lives in TerminalView. */
  run?: (e?: KeyboardEvent) => void;
  /** All must hold, in order; the first unmet one supplies the refusal reason. */
  requires?: Requirement[];
  /** Keep out of the palette's list (it is the palette, or it needs a key event
   *  to mean anything). Still dispatched, still listed in the sheet. */
  hidden?: boolean;
  keywords?: string[];
  slash?: SlashSpec;
};

export type SlashSpec = {
  name: string;
  aliases?: string[];
  hint?: string;
};

const chatOnly = (id: string, label: string, slash: SlashSpec): Command => ({
  id,
  label,
  group: "session",
  hidden: true,
  slash,
});

const cmd = (key: string) => (e: KeyboardEvent) =>
  e.metaKey && !e.shiftKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === key;

const cmdShift = (key: string) => (e: KeyboardEvent) =>
  e.metaKey && e.shiftKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === key;

// Cmd+Option chords match on `e.code` (physical key), never `e.key`: macOS
// rewrites `e.key` to the Option glyph while Option is held (Opt+J -> "∆"), so a
// key-based match would silently never fire.
const cmdOpt = (code: string) => (e: KeyboardEvent) =>
  e.metaKey && e.altKey && !e.shiftKey && !e.ctrlKey && e.code === code;

// Same reason as `cmdOpt` for matching on `e.code`: Option rewrites `e.key`
// (Shift+Opt+F -> "Ï"). This one is the library's own Shift-Alt-F, mirrored
// here so the sheet can print it.
const shiftOpt = (code: string) => (e: KeyboardEvent) =>
  e.shiftKey && e.altKey && !e.metaKey && !e.ctrlKey && e.code === code;

// Ctrl chords, on `e.code` for the same reason the Option ones are: Shift
// rewrites `e.key` for a punctuation key (Shift+- -> "_"), so the shifted half
// of a pair would never match its own unshifted spelling.
const ctrl = (code: string) => (e: KeyboardEvent) =>
  e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && e.code === code;

const ctrlShift = (code: string) => (e: KeyboardEvent) =>
  e.ctrlKey && e.shiftKey && !e.metaKey && !e.altKey && e.code === code;

const cmdCtrl = (code: string) => (e: KeyboardEvent) =>
  e.metaKey && e.ctrlKey && !e.altKey && !e.shiftKey && e.code === code;

const RIGHT_MODES: { mode: SetRightMode["mode"]; section?: SetRightMode["section"]; label: string }[] = [
  { mode: "files", label: "Files" },
  { mode: "files", section: "scripts", label: "Scripts" },
  { mode: "files", section: "outline", label: "Outline" },
  { mode: "files", section: "todos", label: "TODOs" },
  { mode: "changes", label: "Changes" },
  { mode: "pulls", label: "Pull requests" },
  { mode: "search", label: "Search" },
  { mode: "debug", label: "Debug" },
  { mode: "session", label: "Session" },
];

/**
 * Every command, in display order. Key-carrying entries come first and in the
 * order the Cmd+/ sheet has always shown them, since `BINDINGS` is a filtered
 * view over this list and the sheet renders that view in place.
 */
export const COMMANDS: Command[] = [
  {
    id: "omnibox",
    keys: ["⌘", "P"],
    label: "Go to File...",
    group: "navigate",
    scope: "window",
    match: cmd("p"),
    run: () => emitWith<OpenOmnibox>(OPEN_OMNIBOX, { home: "file", prefix: "" }),
    // Listing the box inside the box.
    hidden: true,
  },
  {
    // An alias, not a second overlay: the same box, opened on everything
    // rather than on files. Two keys because the two questions are asked
    // differently often.
    id: "command-palette",
    keys: ["⌘", "K"],
    label: "Go to Anything",
    group: "navigate",
    scope: "global",
    match: cmd("k"),
    run: () => emitWith<OpenOmnibox>(OPEN_OMNIBOX, { home: "all", prefix: "" }),
    hidden: true,
  },
  {
    id: "nav-back",
    keys: ["⌃", "−"],
    label: "Back",
    group: "navigate",
    // `window`, not `global`, for the omnibox's reason: these act on the editor's
    // jump list, and a program running in the terminal should keep its own
    // control keys.
    scope: "window",
    match: ctrl("Minus"),
    run: () => emit(EDITOR_NAV_BACK),
  },
  {
    id: "nav-forward",
    keys: ["⌃", "⇧", "−"],
    label: "Forward",
    group: "navigate",
    scope: "window",
    match: ctrlShift("Minus"),
    run: () => emit(EDITOR_NAV_FORWARD),
  },
  {
    id: "reopen-closed-tab",
    keys: ["⌘", "⇧", "T"],
    label: "Reopen Closed Tab",
    group: "navigate",
    // `window` for the same reason as its neighbours: this acts on the editor's
    // tab strip, and a terminal has its own claim on Cmd+Shift+T.
    scope: "window",
    match: cmdShift("t"),
    run: () => emit(EDITOR_REOPEN_CLOSED),
  },
  {
    // `window`, like its neighbours: it acts on the editor's tab strip, and a
    // program in the terminal keeps its own Cmd+Shift+R.
    id: "focus-pr-review",
    keys: ["⌘", "⇧", "R"],
    label: "Go to the pull request review form",
    group: "git",
    scope: "window",
    match: cmdShift("r"),
    run: () => emit(FOCUS_PR_REVIEW),
    requires: ["editorTab"],
  },
  {
    id: "filter-sidebar",
    keys: ["⌘", "⇧", "E"],
    label: "Filter the sidebar",
    group: "navigate",
    scope: "global",
    match: cmdShift("e"),
    run: () => emit(FOCUS_SEARCH),
  },
  {
    id: "shortcut-sheet",
    keys: ["⌘", "/"],
    label: "Show this shortcut sheet",
    group: "help",
    scope: "global",
    match: cmd("/"),
    run: () => emit(TOGGLE_SHORTCUTS),
  },
  {
    id: "open-settings",
    keys: ["⌘", ","],
    label: "Open Settings",
    group: "settings",
    scope: "global",
    match: cmd(","),
    run: () => emitWith<OpenSettings>(OPEN_SETTINGS, {}),
    // The palette lists its own Open Settings row.
    hidden: true,
  },
  {
    id: "check-updates",
    label: "Check for updates",
    group: "help",
    run: () => emit(CHECK_UPDATES),
  },
  {
    id: "about",
    label: "About Tori",
    group: "help",
    run: () => emit(OPEN_ABOUT),
  },
  {
    id: "review-inbox",
    keys: ["⌘", "⇧", "X"],
    label: "Inbox",
    group: "view",
    scope: "global",
    match: cmdShift("x"),
    run: () => emit(TOGGLE_INBOX),
  },
  {
    id: "open-inbox",
    label: "Show the Inbox",
    group: "view",
    run: () => emit(OPEN_INBOX),
    // The palette already has the toggle above.
    hidden: true,
  },
  {
    id: "since-you-looked",
    label: "Since You Last Looked",
    group: "view",
    scope: "global",
    run: () => emit(OPEN_DIGEST),
  },
  ...(
    [
      ["needsYou", "Needs You"],
      ["permissions", "Permissions"],
      ["review", "Review"],
    ] as const
  ).map(([tab, label]): Command => ({
    id: `inbox:${tab}`,
    label: `Inbox: ${label}`,
    group: "view",
    run: () => emitWith<OpenInbox>(OPEN_INBOX, { tab }),
  })),
  {
    id: "autopilot-view",
    keys: ["⌘", "⇧", "J"],
    label: "Autopilot / Workspace",
    group: "view",
    scope: "global",
    match: cmdShift("j"),
    run: () => emit(TOGGLE_AUTOPILOT_VIEW),
  },
  {
    id: "autopilot-popup",
    keys: ["⌘", "L"],
    label: "Autopilot Overlay",
    group: "view",
    scope: "window",
    match: cmd("l"),
    run: () => emit(TOGGLE_AUTOPILOT_POPUP),
  },
  {
    id: "zoom-in",
    keys: ["⌘", "="],
    label: "Zoom In",
    group: "view",
    scope: "global",
    // Accept both ⌘= and ⌘⇧+ (same physical key): e.key is "=" unshifted, "+"
    // shifted, so a user pressing either way zooms in.
    match: (e) => e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "=" || e.key === "+"),
    run: () => emit(ZOOM_IN),
  },
  {
    id: "zoom-out",
    keys: ["⌘", "−"],
    label: "Zoom Out",
    group: "view",
    scope: "global",
    match: (e) => e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "-" || e.key === "_"),
    run: () => emit(ZOOM_OUT),
  },
  {
    id: "zoom-reset",
    keys: ["⌘", "0"],
    label: "Actual Size",
    group: "view",
    scope: "global",
    match: (e) => e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && e.key === "0",
    run: () => emit(ZOOM_RESET),
  },
  {
    id: "reload",
    keys: ["⌘", "R"],
    label: "Reload the app (frontend only)",
    group: "view",
    scope: "global",
    match: cmd("r"),
    run: () => emit(RELOAD_APP),
  },
  {
    id: "collapse-projects",
    keys: ["⌘", "⌥", "←"],
    label: "Collapse All Projects",
    group: "view",
    scope: "window",
    match: cmdOpt("ArrowLeft"),
    run: () => emit(COLLAPSE_PROJECTS),
  },
  {
    id: "expand-projects",
    keys: ["⌘", "⌥", "→"],
    label: "Expand All Projects",
    group: "view",
    scope: "window",
    match: cmdOpt("ArrowRight"),
    run: () => emit(EXPAND_PROJECTS),
  },
  {
    id: "group-branches",
    keys: ["⌘", "G"],
    label: "Group Selected Branches",
    group: "view",
    scope: "window",
    match: cmd("g"),
    run: () => emit(GROUP_BRANCHES),
  },
  {
    id: "toggle-sidebar",
    keys: ["⌘", "B"],
    label: "Toggle Sidebar",
    group: "view",
    scope: "global",
    match: cmd("b"),
    run: () => emit(TOGGLE_SIDEBAR),
  },
  {
    id: "toggle-terminal",
    keys: ["⌘", "⌥", "J"],
    label: "Toggle Terminal",
    group: "view",
    scope: "global",
    match: cmdOpt("KeyJ"),
    run: () => emit(TOGGLE_TERMINAL),
  },
  {
    id: "toggle-dock",
    // Not ⌘⇧J: the editor joins lines on it.
    keys: ["⌘", "⌃", "J"],
    label: "Toggle Dock",
    group: "view",
    scope: "global",
    match: cmdCtrl("KeyJ"),
    run: () => emit(TOGGLE_DOCK),
  },
  {
    id: "toggle-editor",
    keys: ["⌘", "⌥", "E"],
    label: "Toggle Editor",
    group: "view",
    scope: "global",
    match: cmdOpt("KeyE"),
    run: () => emit(TOGGLE_EDITOR),
  },
  {
    id: "toggle-filetree",
    keys: ["⌘", "⌥", "B"],
    label: "Toggle File Tree",
    group: "view",
    scope: "global",
    match: cmdOpt("KeyB"),
    run: () => emit(TOGGLE_FILETREE),
  },
  {
    id: "focus-toasts",
    keys: ["⌘", "⌥", "T"],
    label: "Focus notifications",
    sub: "Tab moves between toasts; Escape dismisses the focused one.",
    group: "view",
    scope: "global",
    match: cmdOpt("KeyT"),
    run: () => emit(FOCUS_TOASTS),
  },
  {
    id: "project-search",
    keys: ["⌘", "⇧", "F"],
    label: "Search in Project",
    group: "search",
    scope: "global",
    match: cmdShift("f"),
    run: () => emit(FOCUS_PROJECT_SEARCH),
  },
  {
    id: "terminal-search",
    keys: ["⌘", "F"],
    label: "Search in the focused terminal",
    group: "search",
    scope: "terminal",
    match: cmd("f"),
    // No `run`: the focused xterm owns it. Nothing for the palette to offer.
    hidden: true,
  },
  {
    id: "focus-terminal",
    keys: ["⌘", "J"],
    label: "Focus the terminal",
    group: "terminal",
    scope: "global",
    match: cmd("j"),
    run: () => emit(FOCUS_TERMINAL),
  },
  {
    // The build-and-watch loop: run it, read the output, fix, run it again. The
    // second half is the whole point, so it costs a keystroke rather than a
    // picker that would ask the question already answered.
    //
    // Global rather than window, unlike ⌘P: the reason to keep the omnibox out
    // of a running program's keys does not apply, since re-running the build is
    // exactly what you want while reading the last one's output.
    id: "rerun-last-task",
    keys: ["⌘", "⇧", "B"],
    label: "Run the last task again",
    group: "terminal",
    scope: "global",
    match: cmdShift("b"),
    run: () => emit(RUN_LAST_TASK),
  },
  {
    id: "run-command-start",
    label: "Start the run command",
    group: "terminal",
    requires: ["runCommand", "runIdle"],
    run: () => emit(START_RUN),
  },
  {
    id: "run-command-stop",
    label: "Stop the run command",
    group: "terminal",
    requires: ["runCommand", "runLive"],
    run: () => emit(STOP_RUN),
  },
  {
    id: "tab-jump",
    keys: ["⌘", "1–9"],
    label: "Jump to tab 1 to 9 in the focused pane",
    group: "terminal",
    scope: "global",
    match: (e) => e.metaKey && !e.shiftKey && !e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key),
    // The only command whose target is the key that fired it, so it is the only
    // one that cannot be run from a list of names.
    run: (e) => {
      if (e) emitWith(TAB_JUMP, { index: Number(e.key) - 1 });
    },
    hidden: true,
  },
  {
    id: "tab-cycle",
    keys: ["⌃", "Tab"],
    label: "Cycle the focused pane's tabs",
    group: "terminal",
    scope: "global",
    match: (e) => e.ctrlKey && !e.metaKey && !e.shiftKey && e.key === "Tab",
    run: () => emit(TAB_CYCLE),
  },
  {
    id: "close-tab",
    keys: ["⌘", "W"],
    label: "Close Tab",
    group: "terminal",
    scope: "global",
    match: cmd("w"),
    run: () => emit(CLOSE_TAB),
  },
  {
    id: "new-terminal",
    label: "New Terminal",
    group: "terminal",
    run: () => emit(NEW_TERMINAL),
    requires: ["frontFolder"],
  },
  {
    id: "chat-new",
    keys: ["⌘", "N"],
    label: "New Chat",
    sub: "A chat in Home, with no project.",
    group: "session",
    scope: "window",
    match: cmd("n"),
    run: () => emit(NEW_CHAT),
  },
  {
    id: "next-waiting",
    keys: ["⌘", "⇧", "A"],
    label: "Next Waiting Session",
    group: "session",
    scope: "global",
    match: cmdShift("a"),
    run: () => emit(NEXT_WAITING_SESSION),
  },
  {
    id: "session-history",
    label: "Session History",
    group: "session",
    run: () => emit(SESSION_HISTORY),
    requires: ["frontFolder"],
    slash: { name: "resume" },
  },
  {
    id: "continue-in-chat",
    label: "Continue This Session in Chat",
    group: "session",
    run: () => emit(CONTINUE_IN_CHAT),
    requires: ["frontSession", "sessionAgent"],
  },
  {
    id: "stop-chat",
    keys: ["⌘", "."],
    label: "Stop Turn",
    group: "session",
    // Global, not window: stopping a runaway turn is the thing you most want to
    // do while looking at something else, and a `window` binding would be
    // swallowed the moment a terminal had focus.
    scope: "global",
    match: cmd("."),
    run: () => emitWith<StopChat>(STOP_CHAT, { sessionId: null }),
    // The palette lists every stoppable chat by name instead, which is the case
    // this binding deliberately refuses to guess at (see `chatToStop`).
    hidden: true,
  },
  {
    id: "read-selection",
    label: "Read Selection Aloud",
    group: "session",
    run: () => emit(READ_SELECTION),
    requires: ["localSpeech", "heldSelection"],
  },
  {
    id: "read-last-reply",
    label: "Read Last Reply Aloud",
    group: "session",
    run: () => emit(READ_LAST_REPLY),
    requires: ["localSpeech", "frontChat"],
  },
  {
    id: "stop-reading",
    label: "Stop Reading Aloud",
    group: "session",
    run: () => emit(STOP_READING),
    requires: ["localSpeech", "reading"],
  },
  // Composer-only: each needs the session it was typed in, which no palette
  // row has, so ChatView runs them and they carry no `run`.
  chatOnly("chat-btw", "Ask a side question in a read-only copy of this chat", { name: "btw", hint: "<question>" }),
  chatOnly("chat-fork", "Fork this chat, keeping everything up to here", { name: "fork", aliases: ["branch"] }),
  chatOnly("chat-diff", "Show what this session changed", { name: "diff" }),
  chatOnly("chat-plan", "Switch to plan mode", { name: "plan" }),
  chatOnly("chat-add-dir", "Give this session another folder", { name: "add-dir", hint: "[path]" }),
  chatOnly("chat-restart", "Restart this chat's agent, keeping the conversation", { name: "restart" }),
  chatOnly("chat-chrome", "Turn Claude in Chrome on or off for this chat", { name: "chrome" }),
  chatOnly("chat-mcp", "Manage this session's MCP servers", { name: "mcp" }),
  chatOnly("chat-permissions", "Edit Claude's allow, ask and deny rules", {
    name: "permissions",
    aliases: ["allowed-tools"],
  }),
  chatOnly("chat-plugin", "Install Claude plugins and turn them on or off", {
    name: "plugin",
    aliases: ["plugins"],
  }),
  chatOnly("chat-memory", "Open Claude's memory files", { name: "memory" }),
  chatOnly("chat-hooks", "Show Claude's hooks", { name: "hooks" }),
  chatOnly("chat-status", "Show this session's account, servers and usage", { name: "status" }),
  chatOnly("chat-copy", "Copy the last reply, or the Nth latest", { name: "copy", hint: "[n]" }),
  chatOnly("chat-export", "Save this conversation as Markdown", { name: "export" }),

  // --- Editor -------------------------------------------------------------
  //
  // Almost no keys. CM6's own `Mod-s` stays the sole save key, which is why
  // Save is `editor` scope: a table-level binding would fire while a terminal
  // had focus, saving a file nobody was looking at. The one exception is
  // Cmd+Shift+N below, which is not a CM6 binding at all - it has to work with
  // no buffer open, which is exactly when there is no keymap to hold it.
  {
    id: "editor-new-scratch",
    keys: ["⌘", "⇧", "N"],
    label: "New Scratch Buffer",
    sub: "An untitled file, kept until you save it somewhere.",
    group: "editor",
    // `window` for the tab strip's reason: this opens an editor tab, and a
    // program running in the terminal keeps its own claim on the key.
    scope: "window",
    match: cmdShift("n"),
    run: () => emit(EDITOR_NEW_SCRATCH),
  },
  {
    id: "editor-save",
    keys: ["\u2318", "S"],
    label: "Save",
    group: "editor",
    scope: "editor",
    match: cmd("s"),
    run: () => emit(EDITOR_SAVE),
    requires: ["editorFile"],
  },
  {
    id: "editor-save-as",
    label: "Save As...",
    // Says what happens to the tab, because that is the part a person cannot
    // guess: it follows the file rather than staying on the old one.
    sub: "The tab follows it. A scratch buffer's own file is removed.",
    group: "editor",
    run: () => emit(EDITOR_SAVE_AS),
    requires: ["editorFile"],
  },
  {
    id: "editor-close-tab",
    label: "Close editor tab",
    group: "editor",
    run: () => emit(EDITOR_CLOSE_TAB),
    // Any tab, not just a file one: the graph is closed the same way.
    requires: ["editorTab"],
  },
  {
    id: "editor-toggle-preview",
    label: "Toggle preview (Markdown, SVG)",
    group: "editor",
    run: () => emit(EDITOR_TOGGLE_PREVIEW),
    requires: ["editorFile"],
  },
  {
    id: "editor-toggle-soft-wrap",
    label: "Toggle soft wrap",
    // Says which way the setting points, because the command reads as a
    // question ("wrapped or not?") that the palette can already answer.
    sub: "This tab only. Settings holds the default.",
    group: "editor",
    run: () => emit(EDITOR_TOGGLE_SOFT_WRAP),
    requires: ["editorFile"],
  },
  {
    id: "editor-goto-line",
    label: "Go to line",
    group: "editor",
    run: () => emit(EDITOR_GOTO_LINE),
    requires: ["editorFile"],
  },
  // The chords for these four are CM6's, declared in CodeEditor's keymap and
  // deliberately absent here: `Mod-i` already belongs to `defaultKeymap`, and a
  // second binding in this table would fire on a buffer nobody is looking at.
  // The rows exist so the commands are discoverable, and named the way the
  // editor's other rows are.
  {
    id: "editor-expand-selection",
    label: "Expand selection",
    sub: "Grow to the enclosing syntax node.",
    group: "editor",
    run: () => emit(EDITOR_EXPAND_SELECTION),
    requires: ["editorFile"],
  },
  {
    id: "editor-shrink-selection",
    label: "Shrink selection",
    sub: "Step back down one expansion.",
    group: "editor",
    run: () => emit(EDITOR_SHRINK_SELECTION),
    requires: ["editorFile"],
  },
  {
    id: "editor-join-lines",
    label: "Join lines",
    group: "editor",
    run: () => emit(EDITOR_JOIN_LINES),
    requires: ["editorFile"],
  },
  {
    id: "editor-split-selection",
    label: "Split selection into lines",
    sub: "One cursor per selected line.",
    group: "editor",
    run: () => emit(EDITOR_SPLIT_SELECTION),
    requires: ["editorFile"],
  },

  // The language-server four. `languageServerExtensions()` already binds them
  // to F12 / Shift-F12 / F2 / Shift-Alt-F inside the editor's own keymap, which
  // is a set of shortcuts nothing in the app could print and a Mac laptop
  // cannot press without holding Fn. They are registered here so the palette
  // and the Cmd+/ sheet know them, with a Cmd-Opt combo alongside the
  // function-row default.
  //
  // `window`, not `global`: an LSP action is aimed at the editor, and a global
  // binding would fire it at a file nobody is looking at while a terminal had
  // focus. The editor's own keymap preventDefaults whatever it handles, so
  // pressing one of these with the editor focused cannot fire it twice.
  {
    id: "lsp-definition",
    keys: ["⌘", "⌥", "D"],
    label: "Go to Definition",
    sub: "F12",
    group: "editor",
    scope: "window",
    match: cmdOpt("KeyD"),
    run: () => emit(EDITOR_LSP_DEFINITION),
    requires: ["editorFile"],
  },
  {
    id: "lsp-references",
    keys: ["⌘", "⌥", "R"],
    label: "Find References",
    sub: "⇧F12",
    group: "editor",
    scope: "window",
    match: cmdOpt("KeyR"),
    run: () => emit(EDITOR_LSP_REFERENCES),
    requires: ["editorFile"],
  },
  {
    id: "lsp-rename",
    keys: ["⌘", "⌥", "N"],
    label: "Rename symbol",
    sub: "F2",
    group: "editor",
    scope: "window",
    match: cmdOpt("KeyN"),
    run: () => emit(EDITOR_LSP_RENAME),
    requires: ["editorFile"],
  },
  {
    id: "lsp-code-action",
    keys: ["⌘", "⌥", "A"],
    label: "Show code actions",
    // The chord every other editor uses, bound in CodeEditor's own keymap
    // beside F2. `⌘.` is not free: it is `stop-chat`, deliberately global so a
    // runaway turn can be stopped from any surface, including this one.
    sub: "⌥⏎",
    group: "editor",
    scope: "window",
    match: cmdOpt("KeyA"),
    run: () => emit(EDITOR_LSP_CODE_ACTION),
    requires: ["editorFile"],
  },
  // The whole-file actions. No keys: each is a thing you do to a file
  // occasionally and by name, and three more chords would cost more than they
  // saved. `sourceActions` keeps them out of the palette entirely in a language
  // whose server has none, which is most of them.
  ...(
    [
      [
        "lsp-organize-imports",
        "Organize imports",
        SOURCE_KINDS.organizeImports,
        "Sorts them and drops the ones nothing uses.",
      ],
      [
        "lsp-remove-unused",
        "Remove unused code",
        SOURCE_KINDS.removeUnused,
        "Whatever the language server can prove is unreachable.",
      ],
      ["lsp-sort-imports", "Sort imports", SOURCE_KINDS.sortImports, "Order only. Nothing is added or removed."],
    ] as const
  ).map(([id, label, kind, sub]): Command => ({
    id,
    label,
    sub,
    group: "editor",
    run: () => emitWith<SourceAction>(EDITOR_LSP_SOURCE_ACTION, { kind, label }),
    requires: ["editorFile", "sourceActions"],
  })),
  {
    id: "lsp-format",
    // Not only the language server's, despite the id: the editor tries the
    // project's own Biome or Prettier first and falls back to the server only
    // where there is none. One entry rather than two, because "format this
    // file" is one thing the user wants and the answer to "with what?" is the
    // project's, not theirs.
    //
    // Already reachable on a Mac keyboard, so it keeps the library's binding
    // rather than gaining a second one.
    keys: ["⇧", "⌥", "F"],
    label: "Format document",
    group: "editor",
    scope: "window",
    match: shiftOpt("KeyF"),
    run: () => emit(EDITOR_LSP_FORMAT),
    requires: ["editorFile"],
  },
  {
    id: "peek-definition",
    keys: ["⌘", "⌥", "P"],
    label: "Peek definition",
    // VS Code's own chord for this, bound in CodeEditor's keymap beside F2 and
    // ⌥⏎. Peek is the counterpart to `⌘⌥D`, not a replacement: that one takes
    // you there, this one brings it here.
    sub: "⌥F12",
    group: "editor",
    scope: "window",
    match: cmdOpt("KeyP"),
    run: () => emit(EDITOR_PEEK_DEFINITION),
    requires: ["editorFile"],
  },
  {
    // No chord. The references *panel* already has ⌘⌥R, and a second reference
    // gesture is worth a palette entry rather than a third combination nobody
    // would remember which half of.
    id: "peek-references",
    label: "Peek references",
    sub: "Show them here instead of in the panel.",
    group: "editor",
    run: () => emit(EDITOR_PEEK_REFERENCES),
    requires: ["editorFile"],
  },
  {
    id: "peek-implementation",
    label: "Go to implementation",
    sub: "⌘F12",
    group: "editor",
    run: () => emit(EDITOR_PEEK_IMPLEMENTATION),
    requires: ["editorFile", "implementationProvider"],
  },
  {
    id: "peek-type-definition",
    label: "Go to type definition",
    sub: "⇧⌘F12",
    group: "editor",
    run: () => emit(EDITOR_PEEK_TYPE_DEFINITION),
    requires: ["editorFile", "typeDefinitionProvider"],
  },
  ...RIGHT_MODES.map((m): Command => ({
    id: `mode:${m.section ?? m.mode}`,
    label: `Show ${m.label}`,
    group: "editor",
    run: () => emitWith<SetRightMode>(SET_RIGHT_MODE, { mode: m.mode, section: m.section }),
  })),

  // --- Debug ---------------------------------------------------------------
  {
    // `window` rather than `global`: F5 is a bare function key with no
    // modifier, and a program running in the terminal is entitled to it. The
    // editor is where a debug run is started from and where its pane lives.
    id: "debug-start",
    keys: ["F5"],
    label: "Start debugging",
    sub: "Runs the last target, or asks which one",
    group: "editor",
    scope: "window",
    match: (e) => e.key === "F5" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey,
    run: () => emit(DEBUG_START),
  },
  {
    id: "debug-stop",
    keys: ["\u21e7", "F5"],
    label: "Stop debugging",
    group: "editor",
    scope: "window",
    match: (e) => e.key === "F5" && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey,
    run: () => emit(DEBUG_STOP),
  },
  {
    // The way to set a breakpoint before a run: the gutter column that takes a
    // click only shows while something is being debugged.
    id: "debug-toggle-breakpoint",
    keys: ["F9"],
    label: "Toggle breakpoint",
    group: "editor",
    scope: "window",
    match: (e) => e.key === "F9" && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey,
    run: () => emit(DEBUG_TOGGLE_BREAKPOINT),
    requires: ["editorFile"],
  },
  // The three target kinds, each opening the picker on its own tab. Listed
  // separately rather than as one "Debug\u2026" row because they are the three
  // different things somebody means, and the palette is where you say which.
  ...(
    [
      { kind: "file", label: "Debug this file", requires: ["editorFile"] },
      { kind: "script", label: "Debug a package script\u2026", requires: [] },
      { kind: "attach", label: "Attach the debugger to a port\u2026", requires: [] },
    ] as const
  ).map((t): Command => ({
    id: `debug:${t.kind}`,
    label: t.label,
    group: "editor",
    requires: [...t.requires],
    run: () => emitWith<DebugPick>(DEBUG_PICK, { kind: t.kind }),
  })),

  // --- Panes ---------------------------------------------------------------
  //
  // Keyless on purpose (plan phase 8): splitting is a layout decision made now
  // and then lived with, not a thing reached mid-typing, and every free chord
  // in this range already belongs to something a terminal program can claim.
  {
    id: "split-pane-right",
    label: "Split Right",
    group: "view",
    run: () => emitWith<SplitPane>(SPLIT_PANE, { dir: "row" }),
  },
  {
    id: "split-pane-down",
    label: "Split Down",
    group: "view",
    run: () => emitWith<SplitPane>(SPLIT_PANE, { dir: "column" }),
  },
  {
    id: "move-tab-next-pane",
    label: "Move this tab to the next pane",
    group: "view",
    run: () => emitWith<MoveTabToPane>(MOVE_TAB_TO_PANE, { direction: "next" }),
  },
  {
    id: "close-pane",
    label: "Close Pane",
    sub: "Its tabs move to the pane beside it",
    group: "view",
    run: () => emit(CLOSE_PANE),
  },

  // --- Git ----------------------------------------------------------------
  {
    id: "git-stage",
    label: "Stage this file",
    group: "git",
    run: () => emit(GIT_STAGE_ACTIVE),
    requires: ["gitRoot", "editorFile"],
  },
  {
    id: "git-unstage",
    label: "Unstage this file",
    group: "git",
    run: () => emit(GIT_UNSTAGE_ACTIVE),
    requires: ["gitRoot", "editorFile"],
  },
  {
    id: "git-commit",
    label: "Commit staged changes",
    group: "git",
    run: () => emit(GIT_COMMIT),
    requires: ["gitRoot", "staged"],
  },
  {
    id: "git-push",
    label: "Push to origin",
    group: "git",
    run: () => emit(GIT_PUSH),
    requires: ["gitRoot", "ahead"],
  },
  // The rarer half of the Changes tab's menu. Searchable by name here rather
  // than nested two levels deep in the dots, which is where VS Code puts them
  // and where nobody finds them twice.
  {
    id: "git-fetch",
    label: "Git: Fetch",
    group: "git",
    run: () => emit(GIT_FETCH),
    requires: ["gitRoot"],
  },
  {
    id: "git-pull",
    label: "Git: Pull",
    group: "git",
    run: () => emit(GIT_PULL),
    requires: ["gitRoot"],
  },
  {
    id: "git-pull-rebase",
    label: "Git: Pull (Rebase)",
    group: "git",
    run: () => emit(GIT_PULL_REBASE),
    requires: ["gitRoot"],
  },
  {
    id: "git-sync",
    label: "Git: Sync (pull, then push)",
    group: "git",
    run: () => emit(GIT_SYNC),
    requires: ["gitRoot"],
  },
  {
    id: "git-stage-all",
    label: "Git: Stage All Changes",
    group: "git",
    run: () => emit(GIT_STAGE_ALL),
    requires: ["gitRoot"],
  },
  {
    id: "git-unstage-all",
    label: "Git: Unstage All Changes",
    group: "git",
    run: () => emit(GIT_UNSTAGE_ALL),
    requires: ["gitRoot", "staged"],
  },
  {
    id: "git-discard-all",
    label: "Git: Discard All Changes",
    group: "git",
    run: () => emit(GIT_DISCARD_ALL),
    requires: ["gitRoot"],
  },
  {
    id: "git-commit-signoff",
    label: "Git: Commit (Signed Off)",
    group: "git",
    run: () => emit(GIT_COMMIT_SIGNOFF),
    requires: ["gitRoot", "staged"],
  },
  {
    id: "git-undo-commit",
    label: "Git: Undo Last Commit",
    group: "git",
    run: () => emit(GIT_UNDO_COMMIT),
    requires: ["gitRoot"],
  },
  {
    id: "git-stash-staged",
    label: "Git: Stash Staged",
    group: "git",
    run: () => emit(GIT_STASH_STAGED),
    requires: ["gitRoot", "staged"],
  },
  {
    id: "git-merge",
    label: "Git: Merge Branch...",
    group: "git",
    run: () => emit(GIT_MERGE_BRANCH),
    requires: ["gitRoot"],
  },
  {
    id: "git-rebase",
    label: "Git: Rebase Branch...",
    group: "git",
    run: () => emit(GIT_REBASE_BRANCH),
    requires: ["gitRoot"],
  },
  {
    id: "git-autosquash",
    label: "Git: Autosquash Fixups",
    group: "git",
    run: () => emit(GIT_AUTOSQUASH),
    requires: ["gitRoot"],
  },
  {
    id: "git-continue",
    label: "Git: Continue Merge or Rebase",
    group: "git",
    run: () => emit(GIT_CONTINUE),
    requires: ["gitRoot"],
  },
  {
    id: "git-skip",
    label: "Git: Skip Commit (Rebase)",
    group: "git",
    run: () => emit(GIT_SKIP),
    requires: ["gitRoot"],
  },
  {
    id: "git-abort",
    label: "Git: Abort Merge or Rebase",
    group: "git",
    run: () => emit(GIT_ABORT),
    requires: ["gitRoot"],
  },
  {
    id: "git-branch-create",
    label: "Git: Create Branch...",
    group: "git",
    run: () => emit(GIT_BRANCH_CREATE),
    requires: ["gitRoot"],
  },
  {
    id: "git-branch-rename",
    label: "Git: Rename Branch...",
    group: "git",
    run: () => emit(GIT_BRANCH_RENAME),
    requires: ["gitRoot"],
  },
  {
    id: "git-branch-delete",
    label: "Git: Delete Branch...",
    group: "git",
    run: () => emit(GIT_BRANCH_DELETE),
    requires: ["gitRoot"],
  },
  {
    id: "issue-link",
    label: "Link Issue to This Worktree...",
    group: "git",
    run: () => emit(LINK_ISSUE),
    requires: ["frontUnit"],
  },
  {
    id: "issue-unlink",
    label: "Unlink Issue",
    group: "git",
    run: () => emit(UNLINK_ISSUE),
    requires: ["frontUnit", "frontIssue"],
  },
  {
    id: "topic-issue-link",
    label: "Link Issue to This Topic...",
    group: "git",
    run: () => emit(LINK_ISSUE),
    requires: ["frontTopic"],
  },
  {
    id: "topic-issue-unlink",
    label: "Unlink Issue from This Topic",
    group: "git",
    run: () => emit(UNLINK_ISSUE),
    requires: ["frontTopic", "frontIssue"],
  },
  {
    id: "graph",
    label: "Show Graph",
    group: "git",
    run: () => emit(OPEN_GRAPH),
    requires: ["frontUnit"],
  },
  { id: "new-topic", label: "New Topic...", group: "navigate", run: () => emit(NEW_TOPIC) },
  { id: "new-space", label: "New Space...", group: "navigate", run: () => emit(NEW_SPACE) },
  { id: "new-project", label: "New Project...", group: "navigate", run: () => emit(NEW_PROJECT) },
  { id: "attach-folder", label: "Attach Folder...", group: "navigate", run: () => emit(ATTACH_FOLDER) },
  { id: "sort-projects", label: "Sort Projects into Spaces...", group: "navigate", run: () => emit(OPEN_GROUPING) },
  { id: "space-settings", label: "Space Settings...", group: "settings", run: () => emit(SPACE_SETTINGS) },
  {
    id: "pair-phone",
    label: "Pair a Phone...",
    group: "settings",
    run: () => emitWith<OpenSettings>(OPEN_SETTINGS, { entry: "remote" }),
  },
  ...SETTING_TABS.map((t): Command => ({
    id: `settings-tab:${t.id}`,
    label: `Settings: ${t.label}`,
    group: "settings",
    run: () => emitWith<OpenSettings>(OPEN_SETTINGS, { entry: t.id }),
  })),

  // --- Preferences ---------------------------------------------------------
  //
  // One row per setting, generated rather than written out, so a setting added
  // to the catalogue is reachable by name on the day it is added instead of on
  // the day someone remembers this table.
  //
  // All prefixed, and all keyless. The prefix is what keeps thirty rows out of
  // the way of the twenty that are actions: an empty palette is a list of things
  // to do, and these only surface once you type towards one.
  //
  // A boolean the layer resolution answers for flips in place, in whichever
  // layer is in force. Everything else opens the panel filtered to itself: a
  // font stack has no other value to toggle to, and a command that guessed at
  // one would be a worse affordance than the field.
  ...SETTINGS.map((s): Command => ({
    id: `prefs:${s.id}`,
    label: `Preferences: ${s.label}`,
    sub: SECTION_TITLES[s.section],
    group: "settings",
    keywords: ["prefs"],
    run: s.toggles
      ? () => emitWith<PrefsToggle>(PREFS_TOGGLE, { key: s.toggles! })
      : () => emitWith<OpenSettings>(OPEN_SETTINGS, { query: s.label, entry: s.id }),
  })),
  ...SETTINGS.flatMap((s) =>
    (s.options ?? []).map((o): Command => ({
      id: `prefs:${s.id}:${o.value}`,
      label: `${s.label}: ${o.label}`,
      sub: SECTION_TITLES[s.section],
      group: "settings",
      keywords: ["prefs"],
      run: () => emitWith<PrefsSet>(PREFS_SET, { id: s.id, value: o.value }),
    })),
  ),
];

export const SLASH_COMMANDS: readonly Command[] = COMMANDS.filter((c) => c.slash);
