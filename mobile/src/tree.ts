import { rollupStatuses, statusFromDot, type Rollup } from "../../src/utils/sessionStatus";
import { listsInGlobal } from "../../src/utils/topics";
import { GLOBAL_COLOR, GLOBAL_ICON, GLOBAL_KEY, spaceLabel } from "../../src/utils/globalSpace";

export type Home = { project: string; folder: string; branch: string | null; topic?: string };

export type SessionRow = {
  id: string;
  agent?: string;
  title?: string | null;
  name?: string | null;
  cwd?: string;
  live?: boolean;
  dot?: string;
  last_active: number;
  home?: Home;
  /** The session a fork was made from, read until the fork has a transcript of its own. */
  forkOf?: string;
  side_of?: string;
};

export type UnitGit = { added: number; deleted: number; ahead: number | null; behind: number | null };

export type Phase = "working" | "needs" | "idle" | "ended";

export const PHASE_LABEL: Record<Phase, string> = {
  working: "Working",
  needs: "Needs you",
  idle: "Idle",
  ended: "Ended",
};

export type Unit = {
  label: string;
  folder: string;
  branch: string | null;
  kind: "worktree" | "plain" | "plain-dir" | "incomplete";
  isCurrent: boolean;
  issue?: string | null;
};

export type Project = { name: string; path: string; icon?: string | null; image?: string | null; units: Unit[] };

export type ProjectGroup = { name: string; icon: string | null; color: string | null; projects: Project[] };

export type Space = ProjectGroup & { path: string };

export type TopicMember = {
  repoPath: string;
  displayName: string;
  /** Null for a reference member, which reads the repo's own checkout instead. */
  worktreePath: string | null;
  checkout?: { path: string; branch: string | null } | null;
  order: number;
};

export type Topic = {
  id: string;
  name: string;
  branch: string;
  members: TopicMember[];
  home?: string;
  space?: string;
};

export type Tree = {
  spaces: Space[];
  global?: { icon: string | null; color: string | null; projects: Project[] } | null;
  topics: Topic[];
};

/** Global owns no folder, so a group carries no path. */
export function projectGroups(tree: Tree | undefined): ProjectGroup[] {
  const spaces: ProjectGroup[] = tree?.spaces ?? [];
  const global = tree?.global;
  if (!global?.projects.length) return spaces;
  return [
    ...spaces,
    {
      name: GLOBAL_KEY,
      icon: global.icon ?? GLOBAL_ICON,
      color: global.color ?? GLOBAL_COLOR,
      projects: global.projects,
    },
  ];
}

type Kind = "worktree" | "plain" | "plain-dir";

const KINDS: Record<Kind, [string, string]> = {
  worktree: ["worktree", "worktrees"],
  plain: ["branch", "branches"],
  "plain-dir": ["folder", "folders"],
};

const kindOf = (unit: Unit): Kind => (unit.kind === "incomplete" ? "worktree" : unit.kind);

export const kindName = (unit: Unit) => KINDS[kindOf(unit)][0];

function kindCounts(units: Unit[]): Map<Kind, number> {
  const counts = new Map<Kind, number>();
  for (const unit of units) counts.set(kindOf(unit), (counts.get(kindOf(unit)) ?? 0) + 1);
  return counts;
}

/** "2 worktrees . 1 branch": each kind of unit a project has, counted. */
export function unitCounts(units: Unit[], dot: string): string {
  return [...kindCounts(units)].map(([kind, n]) => `${n} ${KINDS[kind][n === 1 ? 0 : 1]}`).join(` ${dot} `);
}

/** The heading over a project's units: their kind, or both when mixed. */
export function unitsHeading(units: Unit[]): string {
  const text = [...kindCounts(units).keys()].map((kind) => KINDS[kind][1]).join(" and ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function inUnit(home: Home | undefined, unit: Unit): boolean {
  return home?.folder === unit.folder && home.branch === unit.branch;
}

const under = (path: string | undefined, folder: string) =>
  !!path && (path === folder || path.startsWith(`${folder}/`));

// A Topic member's worktree is not a unit in the tree, so the Mac homes its
// sessions nowhere, or under the repo it sits inside; the deeper folder wins.
export function atUnit(row: SessionRow, unit: Unit): boolean {
  if (inUnit(row.home, unit)) return true;
  const home = row.home?.folder;
  return under(row.cwd, unit.folder) && (!home || home.length < unit.folder.length);
}

export function rollupOf(rows: SessionRow[]): Rollup {
  return rollupStatuses(rows.map((row) => ({ status: statusFromDot(row.dot ?? "none") })));
}

export function agentHolds(rows: SessionRow[]): boolean {
  const r = rollupOf(rows);
  return r.waitingForApproval + r.waitingForAnswer + r.executing > 0;
}

export function phaseOf(row: SessionRow): Phase {
  if (!row.live) return "ended";
  const rollup = rollupOf([row]);
  if (rollup.waitingForApproval + rollup.waitingForAnswer > 0) return "needs";
  return rollup.executing > 0 ? "working" : "idle";
}

export function newest(rows: SessionRow[]): SessionRow | undefined {
  return rows.reduce<SessionRow | undefined>(
    (best, row) => (!best || row.last_active > best.last_active ? row : best),
    undefined,
  );
}

export function sessionLabel(row: SessionRow): string {
  return row.name || row.title || row.cwd || row.id;
}

export function projectRows(project: Project, live: SessionRow[]): SessionRow[] {
  return live.filter((row) => project.units.some((unit) => inUnit(row.home, unit)));
}

export function matches(text: string | null | undefined, query: string): boolean {
  return !!text && text.toLowerCase().includes(query.toLowerCase());
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

export function spaceOfRepo<G extends ProjectGroup>(spaces: G[], repoPath: string): G | undefined {
  return spaces.find((s) => s.projects.some((p) => p.path === repoPath));
}

export function spaceTopics(tree: Tree, space: string): Topic[] {
  return tree.topics.filter((t) => t.space === space).sort(byName);
}

export function topicsTabTopics(tree: Tree): Topic[] {
  const known = tree.spaces.map((s) => s.name);
  return tree.topics.filter((t) => listsInGlobal(t, known)).sort(byName);
}

export function topicSpaces(tree: Tree, topic: Topic): string[] {
  const names = [...topic.members]
    .sort((a, b) => a.order - b.order)
    .map((m) => spaceOfRepo(projectGroups(tree), m.repoPath)?.name)
    .filter((n): n is string => !!n)
    .map(spaceLabel);
  return [...new Set(names)];
}

export function joinableTopics(tree: Tree, repoPath: string | null): Topic[] {
  const space = repoPath ? spaceOfRepo(tree.spaces, repoPath)?.name : undefined;
  return [...(space ? spaceTopics(tree, space) : []), ...topicsTabTopics(tree)];
}
