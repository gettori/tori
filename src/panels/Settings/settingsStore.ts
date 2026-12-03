// Global user settings store. Loads ~/.config/tori/settings.json via the Rust
// backend, applies typography to CSS tokens, and re-applies live when the
// file changes (hand edit or set_settings) through the settings://changed
// watcher event. The reactive store backs the settings panel (Phase 4).
import { createMemo, createSignal, createStore, flush, getOwner, untrack } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { createLent } from "../../lib/lent";
import { listen } from "@tauri-apps/api/event";
import { emit, emitWith, SETTINGS_CHANGED, TOAST } from "../../utils/events";
import { lspDisabledChanged } from "../../utils/lspServers";
import { offerPackById } from "../../utils/catalogOffers";
import type { ToastEvent } from "../../utils/events";
import { getTheme, reloadUserThemes, setTheme } from "../../theme";
import { editorFontSizePx, terminalFontSizePx, uiScale } from "./utils/scale";
import {
  editorOrigins,
  overlayFile,
  parseOverlay,
  resolveEditorDefaults,
  withOverride,
  type EditorOverlay,
  type Layer,
} from "./utils/workspaceSettings";
import { DEFAULT_PIN_SIDES, type PinSide } from "../../layout/pinRules";
import { isUnderPath } from "../../utils/pathScope";
import type { Promotion } from "../../utils/topics";
import { repoRunAt } from "../../utils/runStore";
import { DEFAULT_LANES, sameLanes, type LaneConfig } from "../../utils/prLanes";

/** Where the sidebar's space tiles sit. Mirrors `SpaceStrip` in
 *  src-tauri/src/settings.rs. */
export type SpaceStrip = "bottom" | "side";
export type Appearance = { theme: string };
export type CardColours = "subtle" | "colourful";
export type BranchLineMode = "off" | "pr" | "full";
export type BranchLineItem =
  | "pr"
  | "stack"
  | "watched"
  | "checks"
  | "skipped"
  | "diff"
  | "files"
  | "spend"
  | "age"
  | "comments";
export type BranchLine = { mode: BranchLineMode; items: Record<BranchLineItem, boolean> };
/** One space's own look, where it differs from the defaults. Mirrors
 *  `SpaceView` in src-tauri/src/settings.rs. */
export type SpaceView = { cardColours?: CardColours; branchLine?: BranchLine };
/** Mirrors `Sidebar` in src-tauri/src/settings.rs. */
export type SidebarSettings = {
  spaceTiles: SpaceStrip;
  cardColours: CardColours;
  branchLine: BranchLine;
  lanes: { default: LaneConfig; spaces: Record<string, LaneConfig> };
  spaceViews: Record<string, SpaceView>;
};
export type Typography = {
  uiFontFamily: string;
  uiFontSize: number;
  editorFontFamily: string;
  editorFontSize: number;
  terminalFontFamily: string;
  terminalFontSize: number;
  lineHeight: number;
};
export type Checkpoints = { enabled: boolean };

/** Where each family of tabs opens (plan phase 11). A pane has no name to pin
 *  to, so a rule names an end of the split tree; `layout/pinRules.ts` is what
 *  resolves one against the tree the workspace actually has. */
export type PanePins = { terminal: PinSide; chat: PinSide; file: PinSide };

/** The forge integration's kill switch. Separate from signing out on purpose:
 *  signing out also stops the traffic but costs the credential, so quieting a
 *  misbehaving poller would disable PR creation and the review surface too. */
/** The forge kill switch, the account each repo picked (written by Rust),
 *  whether a session may watch a pull request, and each space's account per
 *  host, which only preselects the clone picker. */
export type ForgeSettings = {
  enabled: boolean;
  picks: Record<string, string>;
  prWatch: boolean;
  spaceAccounts?: Record<string, Record<string, string>>;
};

/** Git behaviour Tori decides, as opposed to git's own config. Mirrors `Git` in
 *  src-tauri/src/settings.rs. `fetchEveryMinutes: 0` is off, and off stops the
 *  focus fetch as well as the timer, and `cleanupAfterIdleDays: 0` is off. */
export type GitSettings = {
  fetchEveryMinutes: number;
  showTopicWorktrees: boolean;
  cleanupAfterMerge: boolean;
  cleanupAfterIdleDays: number;
  /** What a chat gets when it asks for a worktree in a Topic member. */
  topicPromotion: Promotion;
};
/** What one session state does when a session crosses into it: the OS
 *  notification, and the sound Tori plays itself. Mirrors `Alert` in
 *  src-tauri/src/settings.rs, which is where both are acted on. */
export type Alert = { notify: boolean; sound: boolean };
export type NotificationSettings = { needsYou: Alert; turnFinished: Alert; trayCount: boolean };
/** What a chat reopens with, remembered per project because the right harness,
 *  model and effort are a property of the work rather than of the user. `model`
 *  is the `--model` **value**, never the resolved id the session reports back:
 *  the value is what the flag takes and what survives a re-resolution.
 *
 *  `agent` is the adapter id the last chat here was locked to, which is what a
 *  new draft opens on. Absent in every settings file written before drafts
 *  existed, so it is read through a fallback rather than assumed.
 *
 *  `profile` is the account that agent last ran as, in the **stored** spelling:
 *  the literal `"default"` for the login the user already had, null or absent
 *  only when nothing has been remembered. A tab spells the default account
 *  `null`, so storing that would make "chose the default account" and "never
 *  answered" one value, and the Settings default would then override a project
 *  that had answered. `asProfileId` and `asTabProfile` are the crossings. */
export type ChatPrefs = {
  agent?: string | null;
  profile?: string | null;
  model?: string | null;
  effort?: string | null;
  mode?: string | null;
};
/** Which surface a single click on a sidebar session opens. Chat is the
 *  default; `agent` is the fallback restoring the pre-chat behaviour. */
export type DefaultSurface = "chat" | "agent";
export type TranscriptDensity = "comfortable" | "compact";
/** Which transcript rows show the time they were sent or landed. */
export type Timestamps = "off" | "prompts" | "replies" | "both";
/** Global chat preferences: what a new chat starts with, and how the transcript
 *  renders. Separate from the per-project `chat` map so neither reshapes the
 *  other's on-disk field. */
export type ChatDefaults = {
  defaultSurface: DefaultSurface;
  model?: string | null;
  effort?: string | null;
  mode?: string | null;
  streaming: boolean;
  density: TranscriptDensity;
  toolOutputLines: number;
  showToriHooks: boolean;
  /** Fold each run of thinking, tool calls, hooks and answered questions into
   *  a one line card, so the transcript reads as prompts and replies. */
  collapseWork: boolean;
  /** Render `AskUserQuestion` as an answerable form in the transcript. Off
   *  restores the permission card it used to be, where the only answers are
   *  allow and deny and allowing makes the CLI answer for the user. */
  answerQuestionsInline: boolean;
  /** A paste over 30 lines or 3000 characters becomes a `pasted.txt` chip
   *  rather than text in the box. Off keeps every paste inline. */
  attachLongPastes: boolean;
  /** The read aloud button beside each reply. */
  showReadAloud: boolean;
  /** The plan card above the composer. */
  showPlan: boolean;
  timestamps: Timestamps;
  /** Send a continue by itself once the usage limit a chat stopped on resets.
   *  Off by default; the limit banner can still arm a single chat. */
  resumeAtReset: boolean;
  /** How many live chats before Tori says the cost is adding up. **Zero means
   *  no cap.** It warns rather than refusing: several chats at once is the
   *  point of the surface, and how many is too many is a property of the
   *  machine and the bill rather than of Tori. */
  maxConcurrentChats: number;
  /** Start chats with the agent's Chrome integration. */
  chrome: boolean;
};
/** Binary overrides. `paths` is per adapter id; `path` is the older global
 *  shape, still honoured by the backend as a fallback.
 *
 *  `enabled` is which agents this install offers, keyed by adapter id. Absent
 *  means never answered for, which counts as off - see `utils/agentEnabled`,
 *  which is the only thing that should read this field. */
export type Agent = {
  path?: string | null;
  paths?: Record<string, string>;
  enabled?: Record<string, boolean>;
  /** Which account a new session of one agent starts on, keyed by adapter id,
   *  for a project that has no memory of its own. An agent with no entry starts
   *  on the login the user already had: the default account is the absence of
   *  an answer rather than a stored `"default"`. */
  defaultProfiles?: Record<string, string>;
  /** What each agent's accounts say about their own quota, keyed by adapter id
   *  and then by account. An account with no entry has never been answered for,
   *  which is not the same as showing nothing: see `utils/usageSettings`, which
   *  is the only thing that should read this field. */
  usage?: Record<string, UsageSettings>;
};

/** Which rung of the source ladder reads one account. Derived from that
 *  account's chips rather than stored: see `utils/usageSettings`. `"off"` is a
 *  fourth value because "read nothing for this account" is a real answer. */
export type UsageSource = "off" | "sessions" | "cli" | "token";

/** One account's answer about its own quota. Mirrors `AccountUsage` in
 *  src-tauri/src/settings.rs.
 *
 *  Every field is optional and every absence means something: no `windows` is
 *  an account nobody has answered for (which shows the free pair), an empty
 *  `windows` is the user's own no, no `warnAt` follows the shared threshold. */
export type AccountUsage = {
  windows?: string[];
  warnAt?: number | null;
  notify?: boolean;
  /** The account's own switch for reading its login token. Absent falls back to
   *  the chips that used to be the opt-in. */
  readToken?: boolean;
};

/** Mirrors `UsageSettings` in src-tauri/src/settings.rs: one agent's accounts,
 *  keyed by the backend's profile id (`"default"`, never null). */
export type UsageSettings = {
  accounts?: Record<string, AccountUsage>;
};
/** Editor behaviour that is a preference rather than a project fact.
 *
 *  `formatOnSave` defaults **off**, even though the project's config is what
 *  decides which formatter runs: a repo carrying a `.prettierrc` is not
 *  necessarily a repo that is currently formatted, and the first save in one
 *  would otherwise rewrite a file the user never touched.
 *
 *  `vimMode` is here and **not** in `EditorPrefs`: which formatter runs is a
 *  property of the repo, but whether `hjkl` moves the caret is a property of
 *  the person, and the same hands do not change between projects.
 *
 *  The editing-comfort switches below join them for the same reason `vimMode`
 *  is here: they are answers to "how should the code surface behave", which is
 *  a property of the person rather than of the repo. Every one names the phase
 *  that consumes it, because a toggle the settings panel renders and nothing
 *  reads is worse than a missing feature - it reads as broken rather than
 *  absent. Flat rather than nested per feature, so a user looking for soft wrap
 *  does not have to know whether it is a view concern or a language one. */
/** The four places a caret line can be marked, VS Code's `renderLineHighlight`
 *  spelled the same way it spells it. */
export type ActiveLineHighlight = "none" | "gutter" | "line" | "all";

export type EditorDefaults = {
  formatOnSave: boolean;
  /** Ask the language server to organize this file's imports before writing it.
   *  Off by default for `formatOnSave`'s reason and one of its own: it deletes
   *  imports nothing references yet, which is exactly the state a file is in
   *  halfway through being written. (Wave 7) */
  organizeImportsOnSave: boolean;
  /** Apply every language server's fix-all to this file before organizing and
   *  formatting it. Off by default: an autofix rewrites code the user did not
   *  touch, on a save they made for something else. */
  codeActionsOnSave: boolean;
  /** Draw the language server's lenses (reference counts, implementations)
   *  above the lines they describe. Off by default, and the only editor setting
   *  whose cost is paid whether or not anybody reads it: a lens is not an answer
   *  to a question the user asked, so it is a request per file per edit that
   *  nothing else would have made. (Wave 7) */
  codeLens: boolean;
  /** Drop the spaces and tabs at the end of every line as the file is written.
   *  Off by default for `formatOnSave`'s reason: it rewrites lines the user did
   *  not touch, and in a repo nobody trims, every save becomes a wide diff. */
  trimTrailingWhitespace: boolean;
  /** End the written file with exactly one line break: one is added when it is
   *  missing, and the blank lines after the last line with something on it go
   *  with it. VS Code splits those two halves into two settings; one switch is
   *  what "the file ends properly" means to the person turning it on. */
  insertFinalNewline: boolean;
  vimMode: boolean;
  tabSize: number;
  insertSpaces: boolean;
  /** Vertical guides at each indent level, active one highlighted. (Phase 3) */
  indentGuides: boolean;
  /**
   * Where the line the caret is on is marked: nowhere, in the gutter, across
   * the line, or both.
   *
   * The second value here that is not a switch, and for the same reason as the
   * first: four answers do not fit a checkbox. VS Code's own setting, option
   * for option, because this is a preference people arrive already holding.
   */
  activeLineHighlight: ActiveLineHighlight;
  /** Wrap long lines rather than scrolling horizontally. The palette's
   *  per-tab override outranks this for one buffer. (Phase 2) */
  softWrap: boolean;
  /** Show spaces and tabs as dots and arrows. (Phase 2) */
  renderWhitespace: boolean;
  /** Let the last line scroll up to the top of the viewport. (Phase 2) */
  scrollPastEnd: boolean;
  /** Colour brackets by nesting depth. (Phase 6) */
  rainbowBrackets: boolean;
  /** Vertical connectors between a bracket pair's two lines. (Phase 6) */
  bracketPairGuides: boolean;
  /** Document overview strip down the right edge. (Phase 7) */
  minimap: boolean;
  /** Pin the enclosing scopes of the top visible line over the file. (Wave 6) */
  stickyScroll: boolean;
  /** Word and snippet completion in buffers no language server claims.
   *  (Phase 5) */
  wordCompletion: boolean;
  /** Keep unsaved buffers across a quit instead of prompting to discard
   *  them. (Phase 10) */
  hotExit: boolean;
  /** Render a chain of single-child folders as one row, `src/utils/helpers`,
   *  so a deep package layout costs one line instead of four. (Wave 6) */
  compactFolders: boolean;
  /** Open Markdown and SVG tabs rendered rather than as source. The tab bar's
   *  preview button still flips one tab either way. */
  openRendered: boolean;
  /**
   * Comma-separated tags the TODO panel looks for, e.g. `TODO,FIXME,HACK`.
   * The one value here that is not a switch, and the reason it is a string
   * rather than a list: the overlay validates a workspace override by comparing
   * `typeof` against this default and decides its origin badge by inequality.
   * Both are exact for a string; on an array the first would admit
   * `[1, {}]` and the second would call every workspace value an override.
   * Split into tags by `todoTags` in `utils/todoScan.ts`. (Wave 6)
   */
  todoPatterns: string;
};

/** The keys of `EditorDefaults` a command can flip and the panel draws as a
 *  checkbox, which is every one whose value is a boolean.
 *
 *  Derived from the shape rather than written out, so a setting that is not a
 *  switch cannot quietly become flippable by being added to the type: the
 *  compiler rejects `toggles: "todoPatterns"` rather than a `Preferences:`
 *  command turning a list of tags into `true`. */
export type EditorToggleKey = {
  [K in keyof EditorDefaults]: EditorDefaults[K] extends boolean ? K : never;
}[keyof EditorDefaults];

/** One project's editor overrides. `null`/absent means "no answer here" and
 *  falls through to `editorDefaults`, which is distinct from an explicit
 *  `false` - that is this project saying no.
 *
 *  Only `formatOnSave` is overridable per project, because only it is a
 *  property of the repo. The comfort switches in `EditorDefaults` are the
 *  person's and stay global. */
export type EditorPrefs = { formatOnSave?: boolean | null };

/**
 * Spend ceilings. **Null means unlimited, and that is the default**: a budget
 * nobody asked for that quietly stops an agent mid-task would be worse than no
 * budget at all, so every ceiling here is opt-in.
 *
 * Two currencies, because they answer different questions. Dollars are what a
 * bill is denominated in; context percentage is what actually degrades a long
 * session, and a user watching for one is usually not watching for the other.
 */
export type Budgets = {
  /** Ceiling for one chat session, in dollars. */
  sessionUsd: number | null;
  /** Ceiling across every session in a project, in dollars. Two chats open on
   *  one repo spend one budget. */
  projectUsd: number | null;
  /** Stop when a turn's context window passes this percentage. */
  contextPercent: number | null;
  /** Ceiling for one autopilot item across all its sessions, in dollars, unless
   *  its project or the item sets its own. */
  itemUsd: number | null;
  /** Warn once at this fraction of whichever ceiling is in force. */
  warnAtFraction: number;
  /** Show what a branch, a pull request and an autopilot item have cost. */
  showSpend: boolean;
};
export type Settings = {
  appearance: Appearance;
  sidebar: SidebarSettings;
  typography: Typography;
  checkpoints: Checkpoints;
  panePins: PanePins;
  forge: ForgeSettings;
  git: GitSettings;
  notifications: NotificationSettings;
  chatDefaults: ChatDefaults;
  budgets: Budgets;
  editorDefaults: EditorDefaults;
  agent: Agent;
  /** Keyed by project path. A project with no entry has never had a pick. */
  chat: Record<string, ChatPrefs>;
  /** Keyed by project path, same shape and same reason as `chat`. */
  editor: Record<string, EditorPrefs>;
  /** The palette rows each project allows, keyed by project path: see
   *  `utils/projectAgents`. */
  projectAgents?: Record<string, AgentRow[]>;
  /** The agent and account each project's second opinion runs on, keyed by
   *  project path: see `utils/secondOpinion`. */
  secondOpinion?: Record<string, AgentRow>;
  /** Mirrors `Lsp` in src-tauri/src/settings.rs. */
  lsp: { disabled: string[]; neverOffer: string[] };
  /** Mirrors `Dap` in src-tauri/src/settings.rs. */
  dap: { disabled: string[] };
  /** Mirrors `Format` in src-tauri/src/settings.rs. */
  format: { byExtension: Record<string, string>; disabled: string[] };
  /** Mirrors `Autopilot` in src-tauri/src/settings.rs. */
  autopilot: AutopilotSettings;
  /** Mirrors `Remote` in src-tauri/src/settings.rs. Written only by `remote_set`;
   *  a save from here keeps whatever the file says. */
  remote: { enabled: boolean; address: string | null; port: number };
  /** Mirrors `WorktreePrefs` in src-tauri/src/settings.rs, keyed by project path. */
  worktree: Record<string, WorktreePrefs>;
  /** Mirrors `SecretWatch` in src-tauri/src/settings.rs. `patterns` is edited in
   *  the file only; a save from here keeps whatever the file says. */
  secretWatch: { enabled: boolean; patterns: string[] };
  /** Mirrors `BlindEdits` in src-tauri/src/settings.rs. */
  blindEdits: { enabled: boolean };
  /** Mirrors `Verification` in src-tauri/src/settings.rs. `commands` is keyed
   *  by project path; a project with no entry uses the built-in list. */
  verification: { enabled: boolean; commands: Record<string, string[]> };
  /** Mirrors `ConflictRadar` in src-tauri/src/settings.rs. */
  conflictRadar: { enabled: boolean };
  /** Mirrors `Speech` in src-tauri/src/settings.rs. A null voice is the system's own. */
  speech: { rate: number; voice: string | null };
  /** Mirrors `ReviewRule` in src-tauri/src/settings.rs, keyed by project path. */
  reviewRequested?: Record<string, ReviewRule>;
  /** Mirrors `PrRule` in src-tauri/src/settings.rs, keyed by project path. */
  prRules?: Record<string, PrRule>;
  /** Mirrors `PrFixLoop` in src-tauri/src/settings.rs, keyed by project path. No entry is off. */
  prFixLoop?: Record<string, PrFixLoop>;
  /** Mirrors `ExecutionLevel` in src-tauri/src/settings.rs, keyed by project path. */
  execution?: Record<string, ExecutionLevel>;
  /** Mirrors `Unattended` in src-tauri/src/settings.rs. Null is the built-in list. */
  unattended?: Unattended;
  /** Mirrors `port_links` in src-tauri/src/settings.rs: the project paths whose
   *  dev servers show as links. */
  portLinks?: string[];
};

export type ExecutionLevel = "asMe" | "boxedWhenUnattended" | "alwaysBoxed";
export type Unattended = { deny: string[] | null; allowedDomains: string[] | null };

/** What a project does when a pull request asks for your review. A null prompt
 *  runs the built-in one; a null pick falls back the way any spawn does, and a
 *  null mode opens the agent's read-only one. */
export type ReviewRule = {
  action: "off" | "worktree" | "review";
  prompt: string | null;
  maxPerHour: number;
  agent: string | null;
  account: string | null;
  model: string | null;
  effort: string | null;
  mode: string | null;
};

export type PrEvent = "changes_requested" | "check_failed" | "conflicting";

export type PrRule = {
  on: PrEvent[];
  maxPerHour: number;
};

export type PrFixLoop = {
  maxAttempts: number;
  stopOnReview: boolean;
};

/** What a project runs in the worktrees Tori creates. An empty command runs
 *  nothing; `setupWait` holds `worktree.new` and `session.spawn` until setup exits,
 *  `teardownCommand` runs before a worktree is removed, and `runCommand` is
 *  started and stopped by hand. `openBrowser` opens a run's first port once it listens, and `runOnCreate`
 *  starts it in a worktree created from the app once setup is done. `initSubmodules` clones a new
 *  worktree's submodules before its setup. `ports` is
 *  how many of the worktree's ten ports are exported, all ten when unset. */
export type WorktreePrefs = {
  setupCommand: string;
  setupWait: boolean;
  teardownCommand: string;
  runCommand: string;
  openBrowser: boolean;
  runOnCreate: boolean;
  initSubmodules: boolean;
  ports?: number;
};

/** `available` is the feature: off, there is no cockpit. `enabled` is whether it
 *  was running, written only by `autopilot.start` and `autopilot.stop`; a save
 *  from here keeps whatever the file says. */
export type AutopilotSettings = {
  available: boolean;
  enabled: boolean;
  agent: string;
  profile: string | null;
  model: string | null;
  effort: string | null;
  stallMinutes: number;
  compactAt: number | null;
  /** Kept under the live chats cap in Rust; the brief reads the clamped value. */
  maxWorkers: number;
};

/** One chat palette row: an agent and one of its accounts. Mirrors `AgentRow`
 *  in src-tauri/src/settings.rs. `profile` is the stored spelling, where the
 *  default account is the literal `"default"`. */
export type AgentRow = { agent: string; profile: string };

export const DEFAULT_SETTINGS: Settings = {
  appearance: { theme: "tori-dark" },
  sidebar: {
    spaceTiles: "bottom",
    cardColours: "colourful",
    branchLine: {
      mode: "full",
      items: {
        pr: true,
        stack: true,
        watched: true,
        checks: true,
        skipped: false,
        diff: true,
        files: true,
        spend: true,
        age: true,
        comments: true,
      },
    },
    lanes: { default: structuredClone(DEFAULT_LANES), spaces: {} },
    spaceViews: {},
  },
  forge: { enabled: true, picks: {}, prWatch: false },
  git: {
    fetchEveryMinutes: 10,
    showTopicWorktrees: false,
    cleanupAfterMerge: false,
    cleanupAfterIdleDays: 0,
    topicPromotion: "ask",
  },
  notifications: {
    needsYou: { notify: true, sound: false },
    turnFinished: { notify: false, sound: false },
    trayCount: true,
  },
  typography: {
    uiFontFamily: '"Inter", -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif',
    uiFontSize: 15,
    editorFontFamily: '"SF Mono", Menlo, Monaco, monospace',
    editorFontSize: 15,
    // Mirrors `default_terminal_font_family` in src-tauri/src/settings.rs: the
    // bundled Nerd Font (public/fonts) first, the platform's monospace behind
    // it. Only used before the backend's settings arrive; the file is the
    // source of truth.
    terminalFontFamily: '"JetBrainsMono Nerd Font Mono", "SF Mono", Menlo, Monaco, monospace',
    terminalFontSize: 15,
    lineHeight: 1.5,
  },
  checkpoints: { enabled: true },
  // Today's layout: terminals and chat on the left, files on the right.
  panePins: { ...DEFAULT_PIN_SIDES },
  chatDefaults: {
    defaultSurface: "chat",
    streaming: true,
    density: "comfortable",
    toolOutputLines: 20,
    showToriHooks: false,
    collapseWork: false,
    answerQuestionsInline: true,
    attachLongPastes: true,
    showReadAloud: true,
    showPlan: true,
    timestamps: "prompts",
    resumeAtReset: false,
    maxConcurrentChats: 4,
    chrome: false,
  },
  budgets: {
    sessionUsd: null,
    projectUsd: null,
    contextPercent: null,
    itemUsd: null,
    warnAtFraction: 0.8,
    showSpend: true,
  },
  // The comfort defaults follow the tickets: the three that only cost a line of
  // pixels are on, the three cosmetic overlays are off (a stance nobody asked
  // for is worse than a switch), and the two behavioural ones are on because a
  // completion that never appears and a quit that still discards work are the
  // states these features exist to end.
  editorDefaults: {
    formatOnSave: false,
    organizeImportsOnSave: false,
    codeActionsOnSave: false,
    codeLens: false,
    trimTrailingWhitespace: false,
    insertFinalNewline: false,
    vimMode: false,
    // CodeMirror's own indent unit, so Tab and the formatter's options are what
    // they were before this was a setting. VS Code's 4 would re-indent every
    // Tab press in a two-space file.
    tabSize: 2,
    insertSpaces: true,
    indentGuides: true,
    // Both places, which is where the caret line has always been marked here.
    // VS Code defaults to the line alone; this defaults to what Tori already
    // looked like, so turning the setting on for the first time changes nothing.
    activeLineHighlight: "all",
    softWrap: false,
    renderWhitespace: false,
    scrollPastEnd: true,
    rainbowBrackets: false,
    bracketPairGuides: false,
    minimap: false,
    stickyScroll: false,
    wordCompletion: true,
    hotExit: true,
    compactFolders: true,
    openRendered: false,
    todoPatterns: "TODO,FIXME,HACK,XXX",
  },
  agent: {},
  chat: {},
  editor: {},
  projectAgents: {},
  secondOpinion: {},
  lsp: { disabled: [], neverOffer: [] },
  dap: { disabled: [] },
  format: { byExtension: {}, disabled: [] },
  autopilot: {
    available: false,
    enabled: false,
    agent: "claude",
    profile: null,
    model: null,
    effort: null,
    stallMinutes: 20,
    compactAt: null,
    maxWorkers: 2,
  },
  remote: { enabled: false, address: null, port: 47821 },
  worktree: {},
  secretWatch: { enabled: true, patterns: [] },
  blindEdits: { enabled: true },
  verification: { enabled: true, commands: {} },
  conflictRadar: { enabled: true },
  speech: { rate: 1, voice: null },
  reviewRequested: {},
  prRules: {},
  execution: {},
  unattended: { deny: null, allowedDomains: null },
  portLinks: [],
};

/**
 * What shipped, captured before anything can write over it.
 *
 * `createStore` below proxies `DEFAULT_SETTINGS` *itself*, so the first save
 * rewrites that very object: read it afterwards and it reports the user's
 * values, not the built-in ones. Without this copy the bottom two layers of the
 * three-layer resolution collapse into one, and "where did this value come
 * from" can never answer "the default".
 */
const BUILT_IN_EDITOR: EditorDefaults = { ...DEFAULT_SETTINGS.editorDefaults };

const [settings, setSettingsDraft] = createStore<Settings>(DEFAULT_SETTINGS);
export { settings };

// Merges shallowly, and a key set to undefined is deleted.
function setSettings(next: Settings) {
  setSettingsDraft((s) => {
    for (const k of Object.keys(next) as (keyof Settings)[]) {
      if (next[k] === undefined) delete s[k];
      else (s as Record<string, unknown>)[k] = next[k];
    }
  });
}

// --- Global zoom (VSCode's "Zoom In/Out" model) ---------------------------
//
// A single multiplier layered on top of every base font size (chrome, editor,
// terminal) so one shortcut scales the whole UI together. The user's chosen base
// sizes in Settings stay untouched; zoom is a reversible overlay (Cmd+0 -> 1).
// Persisted to localStorage (not the settings JSON) so a rapid Cmd+= burst is
// instant and never churns the on-disk file or triggers the settings watcher.
const ZOOM_KEY = "tori.zoom";
// Exported so the Settings row's bounds are these bounds. A row that allowed a
// value `clampZoom` then refused would show a number the app is not at.
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 3;
const ZOOM_STEP = 0.1;

function clampZoom(z: number): number {
  // Snap to a 0.1 grid so repeated ± steps don't drift on float error.
  const snapped = Math.round(z * 10) / 10;
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, snapped));
}

function readStoredZoom(): number {
  const raw = Number(localStorage.getItem(ZOOM_KEY));
  return Number.isFinite(raw) && raw > 0 ? clampZoom(raw) : 1;
}

const [zoom, setZoomSignal] = createSignal(readStoredZoom());
export { zoom };

/** Effective terminal font size in px (base setting × zoom), read by xterm.
 *  Reactive: reads both the store and the zoom signal. */
export const terminalFontSize = () => terminalFontSizePx(settings.typography.terminalFontSize, zoom());

/** The live `--ui-scale` value, for the few sizes that have to be computed in JS
 *  rather than in a `calc(<base> * var(--ui-scale))` token: the pane floors that
 *  bound divider drags. Reactive, so those floors track the UI size the way the
 *  CSS ones do. */
export const chromeScale = () => uiScale(settings.typography.uiFontSize, zoom());

/** The one way in. Clamps to the 0.1 grid, persists, and re-folds the result
 *  into the CSS tokens, so the Settings row and ⌘= cannot diverge. */
export function setZoom(z: number) {
  const next = clampZoom(z);
  setZoomSignal(next);
  localStorage.setItem(ZOOM_KEY, String(next));
  // Re-fold the new zoom into the chrome/editor CSS tokens. (The terminal reads
  // terminalFontSize() reactively, so it needs no explicit re-apply here.)
  applySettings(settings, next);
}
function stepZoom(by: number) {
  let current = 1;
  setZoomSignal((z) => (current = z));
  setZoom(current + by);
}
export function zoomIn() {
  stepZoom(ZOOM_STEP);
}
export function zoomOut() {
  stepZoom(-ZOOM_STEP);
}
export function resetZoom() {
  setZoom(1);
}

/** Map typography onto the CSS tokens that the chrome and editor read. */
export function applySettings(s: Settings, z = zoom()) {
  const st = document.documentElement.style;
  st.setProperty("--tori-font-ui", s.typography.uiFontFamily);
  // Chrome sizing flows from one multiplier: every type step (and, in later
  // phases, spacing and control dimensions) is `calc(<base> * var(--ui-scale))`.
  // Scale is the chosen UI font size over the 15px design baseline, times the
  // global zoom, so the 15px default rests at 1.0 and renders every base at its
  // authored px.
  st.setProperty("--ui-scale", String(uiScale(s.typography.uiFontSize, z)));
  st.setProperty("--editor-font-family", s.typography.editorFontFamily);
  st.setProperty("--editor-font-size", `${editorFontSizePx(s.typography.editorFontSize, z)}px`);
  // Transcript prose rides the *terminal's* size, not the chrome's. A chat and a
  // terminal are the same activity in this app - reading what a CLI said back -
  // so the two panes have to read at one size, and the size a user reaches for
  // when text is too small to read output in is the terminal's. Only the size:
  // the transcript stays in the UI face, since it is prose, not a cell grid.
  st.setProperty("--chat-font-size", `${terminalFontSizePx(s.typography.terminalFontSize, z)}px`);
  st.setProperty("--ui-line-height", String(s.typography.lineHeight));
}

/** Surface theme problems as toasts. A theme that will not paint has to say so:
 *  silently landing on a different theme than the settings file names is exactly
 *  the "my theme changed on its own" the import notice exists to avoid.
 *
 *  Capped, because the contrast gate reports every failing pair and a badly
 *  hand-edited palette can fail dozens at once. Three plus a count is a
 *  notification; thirty is a wall the user has to dismiss one row at a time. */
const MAX_THEME_TOASTS = 3;

function reportThemeProblems(problems: string[]) {
  for (const message of problems.slice(0, MAX_THEME_TOASTS)) {
    emitWith<ToastEvent>(TOAST, { message, kind: "error" });
  }
  const rest = problems.length - MAX_THEME_TOASTS;
  if (rest > 0) {
    emitWith<ToastEvent>(TOAST, {
      message: `...and ${rest} more theme problem${rest === 1 ? "" : "s"}.`,
      kind: "error",
    });
  }
}

// Compared, because re-resolving reconfigures every open buffer and most
// settings changes are something else.
let lspDisabled = "";

/** Apply tokens, then the theme named by settings.appearance (the source of
 *  truth). An id nothing provides falls back to the default; a theme that fails
 *  the contrast gate paints nothing, so the app stays where it was. */
function applyAll(s: Settings) {
  applySettings(s);
  reportThemeProblems(setTheme(s.appearance.theme));
  offerMissingTheme(s.appearance.theme);
  const disabled = String(s.lsp?.disabled ?? []);
  if (disabled !== lspDisabled) {
    lspDisabled = disabled;
    lspDisabledChanged();
  }
}

// Whether the file has been read at all. Told apart from its contents because
// the built-in defaults are a plausible-looking answer to every question: a
// consumer that refuses an action on an empty setting has to know whether the
// setting is empty or merely unread. A failed read still counts as loaded - the
// defaults are then the answer the whole app is running on.
const [settingsLoaded, setSettingsLoaded] = createSignal(false);
export { settingsLoaded };

/** Read settings from disk into the store and apply them. */
export async function loadSettings() {
  try {
    const s = await invoke<Settings>("get_settings");
    setSettings(s);
    applyAll(s);
  } catch {
    // keep current store / defaults
  } finally {
    setSettingsLoaded(true);
  }
}

/** Mirrors `settings::UNREADABLE`, what a save over a settings.json that does
 *  not parse is refused with. */
export const SETTINGS_UNREADABLE = "settings.json could not be read";

/** Persist settings; the watcher echo re-loads the store into agreement. */
export async function saveSettings(next: Settings): Promise<void> {
  let saved: Settings;
  // A plain await, not a `.catch` on it: the extra tick would let a second
  // save start from the settings this one has not stored yet.
  try {
    saved = await invoke<Settings>("set_settings", { settings: next });
  } catch (e) {
    // Said here, once, since most callers drop a failed save on purpose.
    if (String(e).startsWith(SETTINGS_UNREADABLE)) emitWith<ToastEvent>(TOAST, { kind: "error", message: String(e) });
    throw e;
  }
  setSettings(saved);
  applyAll(saved);
  // Listeners read the store back as they hear this.
  if (!getOwner()) flush();
  emit(SETTINGS_CHANGED);
}

/** This project's remembered chat picks, or an empty set for one that has never
 *  had any. */
export function chatPrefs(projectPath: string): ChatPrefs {
  return settings.chat?.[projectPath] ?? {};
}

/**
 * Remember one or more chat picks for a project, leaving the rest alone.
 *
 * Merged rather than replaced because the three picks are made independently:
 * writing the whole record on a model change would erase an effort level the
 * user had chosen a moment earlier.
 *
 * Failure is swallowed on purpose. A pick that could not be persisted is a
 * preference not carried to the next session, which is not worth a toast during
 * a live chat - the pick itself already took effect.
 */
export function rememberChatPrefs(projectPath: string, prefs: ChatPrefs): void {
  const next: Settings = untrack(() => ({
    ...settings,
    chat: { ...settings.chat, [projectPath]: { ...chatPrefs(projectPath), ...prefs } },
  }));
  void saveSettings(next).catch(() => {});
}

/** Forget every remembered chat pick at or under `projectPath`, the worktrees
 *  long since removed included: the picks are keyed by worktree folder, and
 *  nothing purges one when its worktree goes. */
export function forgetChatPrefsUnder(projectPath: string): Promise<void> {
  const chat = Object.fromEntries(Object.entries(settings.chat ?? {}).filter(([k]) => !isUnderPath(k, projectPath)));
  return saveSettings({ ...settings, chat });
}

// ---- The per-workspace overlay ------------------------------------------
//
// `<workspace>/.tori/settings.json`, the third layer under the built-in
// defaults and this user's settings file. The rule for which layer wins lives
// in `workspaceSettings.ts`; what lives here is the one loaded overlay and the
// workspace it belongs to.
//
// One at a time, not a map keyed by path, because only the selected workspace's
// answers are ever in force: the editor reads them, the Settings panel badges
// them, and a background workspace's overlay would be a cache with no reader.

const selectedRoot = createLent<string | null>(null);
export const overlayRoot = selectedRoot.read;
export const lendOverlayRoot = selectedRoot.lend;
// Tagged with the workspace it was read for, so answers still on hand when the
// selection moves on never apply to the next workspace.
const [loaded, setLoaded] = createSignal<{ root: string | null; values: EditorOverlay }>({ root: null, values: {} });
const overlayFor = (root: string | null): EditorOverlay => {
  const l = loaded();
  return l.root === root ? l.values : {};
};

/** Read the overlay for a workspace. */
export async function loadWorkspaceSettings(root: string | null): Promise<void> {
  selectedRoot.set(root);
  if (!root) return;
  const raw = await invoke<unknown>("get_workspace_settings", { root }).catch(() => null);
  // Re-checked after the await: the selection can move while the read is in
  // flight, and a slow answer for the old workspace must not overwrite the new.
  if (overlayRoot() !== root) return;
  setLoaded({ root, values: parseOverlay(raw, BUILT_IN_EDITOR) });
}

/**
 * The editor settings in force for one named workspace.
 *
 * The overlay answers only for the workspace it was loaded from. Asking about a
 * different project has to fall through to the user layer rather than borrow
 * this one's answers, or a function handed an explicit path would quietly
 * report a *different* project's settings.
 */
function editorDefaultsFor(root: string | null): EditorDefaults {
  const own = root && root === overlayRoot() ? overlayFor(root) : {};
  return resolveEditorDefaults(BUILT_IN_EDITOR, settings.editorDefaults, own);
}

/** The editor settings in force here: workspace answer, user answer, default.
 *  Reactive - read this rather than `settings.editorDefaults`, which is only the
 *  middle layer. */
export function editorDefaults(): EditorDefaults {
  return editorDefaultsFor(overlayRoot());
}

/** Which layer supplied each value, for the Settings panel's badge. */
export function editorOrigin(): Record<keyof EditorDefaults, Layer> {
  return editorOrigins(BUILT_IN_EDITOR, settings.editorDefaults, overlayFor(overlayRoot()));
}

/**
 * Set or clear this workspace's answer for one setting; `undefined` clears it.
 *
 * The store moves first and the file is written after, so the editor reacts at
 * the speed of a click rather than of a disk. A write that fails leaves the two
 * disagreeing until the next load, which is the same bargain every other
 * preference here makes (see `rememberChatPrefs`), and is reported rather than
 * swallowed because this one writes into the user's repo.
 */
export async function setWorkspaceOverride<K extends keyof EditorDefaults>(
  key: K,
  value: EditorDefaults[K] | undefined,
): Promise<void> {
  const root = overlayRoot();
  if (!root) return;
  let next!: EditorOverlay;
  setLoaded((was) => ({ root, values: (next = withOverride(was.root === root ? was.values : {}, key, value)) }));
  try {
    await invoke("set_workspace_settings", { root, settings: overlayFile(next) });
  } catch (e) {
    emitWith<ToastEvent>(TOAST, { message: `Saving this workspace's settings failed: ${e}`, kind: "error" });
  }
  emit(SETTINGS_CHANGED);
}

/**
 * Whether a save in `projectPath` should run the project's formatter first.
 *
 * The project's own answer where it has one, the resolved default otherwise. The
 * three-way distinction is the point: `undefined` and `null` both mean "this
 * project has never been asked", while `false` is a project that was asked and
 * said no, and must not be overruled by the global default being on.
 *
 * A null path (no workspace selected) can only be the default: there is no
 * project to have an opinion.
 */
export function formatOnSaveFor(projectPath: string | null): boolean {
  const own = projectPath ? ownFormatOnSave(projectPath) : undefined;
  return own ?? editorDefaultsFor(projectPath).formatOnSave ?? false;
}

/** The deepest project's own answer for `folder`, so the answer a project gives
 *  reaches every worktree under it. Undefined when no project has one. */
function ownFormatOnSave(folder: string): boolean | undefined {
  let best: { path: string; on: boolean } | null = null;
  for (const [path, prefs] of Object.entries(settings.editor ?? {})) {
    const on = prefs?.formatOnSave;
    if (on == null || !isUnderPath(folder, path)) continue;
    if (!best || path.length > best.path.length) best = { path, on };
  }
  return best?.on;
}

/** Whether a save should organize this project's imports first.
 *
 *  Reads the plain default rather than `formatOnSave`'s per-project override:
 *  which formatter runs is a property of the repo, and a repo can carry a
 *  config saying so. Whether a language server should rewrite your import block
 *  on every save is a habit, and the person who has it has it everywhere. */
export function organizeImportsOnSaveFor(projectPath: string | null): boolean {
  return editorDefaultsFor(projectPath).organizeImportsOnSave ?? false;
}

/** Whether a save should apply the language servers' fix-all first. A habit, as
 *  `organizeImportsOnSaveFor` reads it. */
export function codeActionsOnSaveFor(projectPath: string | null): boolean {
  return editorDefaultsFor(projectPath).codeActionsOnSave ?? false;
}

/** Whether the code editor is in vim mode, in the workspace in force. */
export function vimModeOn(): boolean {
  return editorDefaults().vimMode ?? false;
}

/**
 * Set one editor default, in whichever layer is in force.
 *
 * The panel's checkboxes and the palette's `Preferences: ...` commands both come
 * through here, so the two cannot disagree about where a click lands. Always
 * writing the global layer would make a key look dead wherever a workspace
 * overrides it: the write would land under the overlay, the overlay would keep
 * winning, and the toggle would do nothing however often it was pressed.
 *
 * Swallowed on failure for the same reason a chat pick is: the choice has
 * already taken effect on screen.
 */
export function setEditorDefault<K extends keyof EditorDefaults>(key: K, on: EditorDefaults[K]): void {
  if (editorOrigin()[key] === "workspace") {
    void setWorkspaceOverride(key, on);
    return;
  }
  const next: Settings = {
    ...settings,
    editorDefaults: { ...settings.editorDefaults, [key]: on },
  };
  void saveSettings(next).catch(() => {});
}

/** How often the background fetch runs, in minutes. Zero is off.
 *
 *  Its own setter rather than a generic one, because the scheduler reads this
 *  through `SETTINGS_CHANGED` and rebuilding the timer on a value nobody wrote
 *  is a fetch on every unrelated save. */
export function setFetchEveryMinutes(minutes: number): void {
  const next: Settings = { ...settings, git: { ...settings.git, fetchEveryMinutes: minutes } };
  void saveSettings(next).catch(() => {});
}

/** Flip one editor default. What a `Preferences: ...` command runs, which is why
 *  it reads the resolved value rather than the stored one: the thing being
 *  flipped is what the user can see. Only the boolean settings have an "other"
 *  value to flip to, which is what `EditorToggleKey` says in the type. */
export function toggleEditorDefault(key: EditorToggleKey): void {
  setEditorDefault(key, !editorDefaults()[key]);
}

/** Never offer to install this server again. Swallowed on failure for the same
 *  reason a chat pick is: the offer is already gone for this session. */
export function neverOfferInstall(serverId: string): void {
  const never = settings.lsp?.neverOffer ?? [];
  if (never.includes(serverId)) return;
  const next: Settings = { ...settings, lsp: { ...settings.lsp, neverOffer: [...never, serverId] } };
  void saveSettings(next).catch(() => {});
}

/** Add a server to your `lsp.disabled`, or take it off. */
export function setServerDisabled(serverId: string, disabled: boolean): Promise<void> {
  const rest = (settings.lsp?.disabled ?? []).filter((id) => id !== serverId);
  return saveSettings({ ...settings, lsp: { ...settings.lsp, disabled: disabled ? [...rest, serverId] : rest } });
}

/** Add a debug adapter to your `dap.disabled`, or take it off. */
export function setDebuggerDisabled(adapterId: string, disabled: boolean): Promise<void> {
  const rest = (settings.dap?.disabled ?? []).filter((id) => id !== adapterId);
  return saveSettings({ ...settings, dap: { ...settings.dap, disabled: disabled ? [...rest, adapterId] : rest } });
}

/** Add a formatter to your `format.disabled`, or take it off. */
export function setFormatterDisabled(formatterId: string, disabled: boolean): Promise<void> {
  const rest = (settings.format?.disabled ?? []).filter((id) => id !== formatterId);
  return saveSettings({
    ...settings,
    format: { ...settings.format, disabled: disabled ? [...rest, formatterId] : rest },
  });
}

/** Remember this project's format-on-save answer. Swallowed on failure for the
 *  same reason a chat pick is: the choice already took effect. */
export function rememberFormatOnSave(projectPath: string, on: boolean | null): void {
  const next: Settings = {
    ...settings,
    editor: {
      ...settings.editor,
      [projectPath]: { ...settings.editor?.[projectPath], formatOnSave: on },
    },
  };
  void saveSettings(next).catch(() => {});
}

const NO_SETUP: WorktreePrefs = {
  setupCommand: "",
  setupWait: false,
  teardownCommand: "",
  runCommand: "",
  openBrowser: true,
  runOnCreate: false,
  initSubmodules: true,
};

/** What this project runs in a new worktree; nothing for one never set up. */
export function worktreePrefs(projectPath: string): WorktreePrefs {
  return { ...NO_SETUP, ...settings.worktree?.[projectPath] };
}

/** The project whose run command covers `worktree`, the deepest one holding it,
 *  else the project of the worktree's accepted repo run command, or null. */
export function runProjectFor(worktree: string): string | null {
  let best: string | null = null;
  for (const [project, prefs] of Object.entries(settings.worktree ?? {})) {
    if (!prefs.runCommand?.trim() || !isUnderPath(worktree, project)) continue;
    if (!best || project.length > best.length) best = project;
  }
  return best ?? repoRunAt(worktree)?.project ?? null;
}

/** The run command `worktree` would start: the user's, else the repo's. */
export function runCommandFor(worktree: string): string {
  const project = runProjectFor(worktree);
  const mine = project ? worktreePrefs(project).runCommand : "";
  return mine.trim() ? mine : (repoRunAt(worktree)?.command ?? "");
}

/** Change this project's worktree setup, leaving the other field alone. Not
 *  swallowed like a chat pick: a setup command that silently failed to save
 *  would leave the next worktree without its install. */
export function rememberWorktreePrefs(projectPath: string, patch: Partial<WorktreePrefs>): Promise<void> {
  return saveSettings({
    ...settings,
    worktree: { ...settings.worktree, [projectPath]: { ...worktreePrefs(projectPath), ...patch } },
  });
}

const RULE_OFF: ReviewRule = {
  action: "off",
  prompt: null,
  maxPerHour: 5,
  agent: null,
  account: null,
  model: null,
  effort: null,
  mode: null,
};

export function reviewRule(projectPath: string): ReviewRule {
  return { ...RULE_OFF, ...settings.reviewRequested?.[projectPath] };
}

export function setReviewRule(projectPath: string, patch: Partial<ReviewRule>): Promise<void> {
  return saveSettings({
    ...settings,
    reviewRequested: { ...settings.reviewRequested, [projectPath]: { ...reviewRule(projectPath), ...patch } },
  });
}

const PR_RULE_OFF: PrRule = { on: [], maxPerHour: 3 };

export function prRule(projectPath: string): PrRule {
  return { ...PR_RULE_OFF, ...settings.prRules?.[projectPath] };
}

export function setPrRule(projectPath: string, patch: Partial<PrRule>): Promise<void> {
  return saveSettings({
    ...settings,
    prRules: { ...settings.prRules, [projectPath]: { ...prRule(projectPath), ...patch } },
  });
}

const FIX_LOOP_DEFAULT: PrFixLoop = { maxAttempts: 3, stopOnReview: true };

export function prFixLoop(projectPath: string): PrFixLoop | null {
  const loop = settings.prFixLoop?.[projectPath];
  return loop ? { ...FIX_LOOP_DEFAULT, ...loop } : null;
}

export function setPrFixLoop(projectPath: string, patch: Partial<PrFixLoop>): Promise<void> {
  return saveSettings({
    ...settings,
    prFixLoop: { ...settings.prFixLoop, [projectPath]: { ...FIX_LOOP_DEFAULT, ...prFixLoop(projectPath), ...patch } },
  });
}

export function clearPrFixLoop(projectPath: string): Promise<void> {
  const { [projectPath]: _, ...rest } = settings.prFixLoop ?? {};
  return saveSettings({ ...settings, prFixLoop: rest });
}

export function executionLevel(projectPath: string): ExecutionLevel {
  return settings.execution?.[projectPath] ?? "boxedWhenUnattended";
}

export function setExecutionLevel(projectPath: string, level: ExecutionLevel): Promise<void> {
  return saveSettings({ ...settings, execution: { ...settings.execution, [projectPath]: level } });
}

export function portLinksOn(projectPath: string): boolean {
  return settings.portLinks?.includes(projectPath) ?? false;
}

/** Whether `path`, a project or one of its worktrees, is in a project that shows
 *  dev server links. */
export function portLinksAt(path: string): boolean {
  return settings.portLinks?.some((project) => isUnderPath(path, project)) ?? false;
}

export function setPortLinks(projectPath: string, on: boolean): Promise<void> {
  const rest = (settings.portLinks ?? []).filter((p) => p !== projectPath);
  return saveSettings({ ...settings, portLinks: on ? [...rest, projectPath] : rest });
}

export function setSidebar(patch: Partial<SidebarSettings>): Promise<void> {
  return saveSettings({ ...settings, sidebar: { ...settings.sidebar, ...patch } });
}

export const lanesFor = (space: string): LaneConfig =>
  settings.sidebar.lanes.spaces[space] ?? settings.sidebar.lanes.default;

/** Value-equal, since every save hands back a fresh object for every Space
 *  (gotcha_every_settings_save_replaces_every_per_project_map). */
export const laneConfigFor = (space: () => string) => createMemo(() => lanesFor(space()), { equals: sameLanes });

export function setLanes(space: string | null, patch: Partial<LaneConfig>): Promise<void> {
  const lanes = settings.sidebar.lanes;
  if (space === null) return setSidebar({ lanes: { ...lanes, default: { ...lanes.default, ...patch } } });
  return setSidebar({ lanes: { ...lanes, spaces: { ...lanes.spaces, [space]: { ...lanesFor(space), ...patch } } } });
}

export function resetLanes(space: string | null): Promise<void> {
  const lanes = settings.sidebar.lanes;
  if (space === null) return setSidebar({ lanes: { ...lanes, default: structuredClone(DEFAULT_LANES) } });
  const { [space]: _, ...spaces } = lanes.spaces;
  return setSidebar({ lanes: { ...lanes, spaces } });
}

export const cardColoursFor = (space: string): CardColours =>
  settings.sidebar.spaceViews?.[space]?.cardColours ?? settings.sidebar.cardColours;

export const branchLineFor = (space: string): BranchLine =>
  settings.sidebar.spaceViews?.[space]?.branchLine ?? settings.sidebar.branchLine;

export function setSpaceView(space: string, patch: SpaceView): Promise<void> {
  const views = settings.sidebar.spaceViews ?? {};
  return setSidebar({ spaceViews: { ...views, [space]: { ...views[space], ...patch } } });
}

/** Whether `space` holds any setting of its own rather than the defaults. */
export const spaceHasOwn = (space: string): boolean =>
  settings.sidebar.lanes.spaces[space] !== undefined || settings.sidebar.spaceViews?.[space] !== undefined;

export function resetSpace(space: string): Promise<void> {
  const { [space]: _, ...spaces } = settings.sidebar.lanes.spaces;
  const { [space]: __, ...views } = settings.sidebar.spaceViews ?? {};
  return setSidebar({ lanes: { ...settings.sidebar.lanes, spaces }, spaceViews: views });
}

export const spaceAccountFor = (space: string, host: string): string | null =>
  settings.forge.spaceAccounts?.[space]?.[host] ?? null;

export function setSpaceAccount(space: string, host: string, accountId: string | null): Promise<void> {
  const all = settings.forge.spaceAccounts ?? {};
  const { [host]: _, ...rest } = all[space] ?? {};
  const hosts = accountId ? { ...rest, [host]: accountId } : rest;
  const { [space]: __, ...others } = all;
  const spaceAccounts = Object.keys(hosts).length ? { ...others, [space]: hosts } : others;
  return saveSettings({ ...settings, forge: { ...settings.forge, spaceAccounts } });
}

export function setUnattended(patch: Partial<Unattended>): Promise<void> {
  const unattended = { deny: null, allowedDomains: null, ...settings.unattended, ...patch };
  return saveSettings({ ...settings, unattended });
}

/** Re-read the themes folder, then re-apply the active theme so an edit to the
 *  file currently in use lands without a restart. `setTheme` is what decides
 *  whether that repaints: a theme edited into something illegible paints
 *  nothing, and a theme whose file was deleted falls back to the default.
 *
 *  Only when the active theme came from that folder, though. Re-applying a
 *  bundled theme because some *other* file was saved repaints the whole app and
 *  re-emits THEME_APPLIED, which has the terminal reassign its options for a
 *  change that cannot have touched it. */
async function refreshUserThemes() {
  const wasUserTheme = getTheme(settings.appearance.theme)?.source !== "bundled";
  reportThemeProblems(await reloadUserThemes());
  const isUserTheme = getTheme(settings.appearance.theme)?.source !== "bundled";
  if (wasUserTheme || isUserTheme) reportThemeProblems(setTheme(settings.appearance.theme));
  offerMissingTheme(settings.appearance.theme);
}

// A theme nothing provides may have left the bundle for the catalog.
function offerMissingTheme(id: string) {
  if (!getTheme(id)) void offerPackById("themes", id, "upgrade");
}

/** Load once, start the file watchers, and re-load on external changes. */
export async function initSettings() {
  // Themes before settings: settings.json may name a user theme, and resolving
  // it only after the first paint would flash the fallback and report a theme
  // that in fact exists.
  reportThemeProblems(await reloadUserThemes());
  await loadSettings();
  await invoke("settings_watch_start").catch(() => {});
  await listen("settings://changed", () => loadSettings());
  await invoke("themes_watch_start").catch(() => {});
  await listen("themes://changed", () => refreshUserThemes());
}
