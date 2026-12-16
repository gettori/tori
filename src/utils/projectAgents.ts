// Rules match by path prefix, not through the discovered spaces: those arrive
// after launch, and a rule must not lose that race. Only a chat's rule needs a
// space's folder, and until the config lands the backend's own check holds it.
import { findAdapter } from "./agents";
import { agentHealthFor, asProfileId, namedProfiles, profileLabel } from "./agentHealth";
import { isUnderPath } from "./pathScope";
import { chatPlace, chatsRoot } from "./chats";
import { spaceDir, spaceNamed } from "./spaceDirs";
import { memberRoot, topicAtHome } from "./topics";
import { saveSettings, settings, type AgentRow } from "../panels/Settings/settingsStore";

/** What a refused row says, where a sentence will not fit. */
export const NOT_ALLOWED = "Not allowed in this project";

/** The rows one project allows, empty when it has no rule. */
export function projectRows(projectPath: string): AgentRow[] {
  return settings.projectAgents?.[projectPath] ?? [];
}

/** A rule and the space it comes from, null when a project set it. */
export type Rule = { rows: AgentRow[]; space: string | null };

/** The rule governing `folder`, or null when nothing limits it. The deepest
 *  path wins, so a project's own rule replaces its space's. A chat or a Topic
 *  with no member lives under Tori's own dir, so it answers to its space. */
export function ruleAt(folder: string | null | undefined): Rule | null {
  if (!folder) return null;
  const root = chatsRoot();
  const chat = root ? chatPlace(folder, root) : null;
  if (chat) return chat.space ? spaceRule(chat.space) : null;
  const topic = topicAtHome(folder);
  if (topic) return topic.space && !topic.members.some(memberRoot) ? spaceRule(topic.space) : null;
  let best: { path: string; rows: AgentRow[] } | null = null;
  for (const [path, rows] of Object.entries(settings.projectAgents ?? {})) {
    if (rows.length && isUnderPath(folder, path) && (!best || path.length > best.path.length)) best = { path, rows };
  }
  return best && { rows: best.rows, space: spaceNamed(best.path) };
}

/** The rule of the space whose folder holds `path`, or null. What a project
 *  there follows while it has no rule of its own. */
export function spaceRuleOver(path: string): Rule | null {
  const name = spaceNamed(path.slice(0, path.lastIndexOf("/")));
  return name ? spaceRule(name) : null;
}

function spaceRule(name: string): Rule | null {
  const dir = spaceDir(name);
  const rows = dir ? settings.projectAgents?.[dir] : undefined;
  return rows?.length ? { rows, space: name } : null;
}

/** The sentence a move of the project at `from` to `to` shows about its
 *  agents, or null when nothing changes. A project's own rule moves with it,
 *  so only one that follows a rule above it can change. */
export function movedAgents(from: string, to: string, space: string): string | null {
  if (projectRows(from).length) return null;
  const listed = (rule: Rule | null) =>
    rule
      ? rule.rows
          .map((r) => rowLabel(r.agent, r.profile))
          .sort()
          .join(", ")
      : "any agent";
  const before = listed(ruleAt(from));
  const after = listed(ruleAt(to));
  return before === after ? null : `Allowed agents change: ${before} now, ${after} in ${space}.`;
}

/** The rows the rule governing `folder` allows, or null when it has none. */
export function allowedRows(folder: string | null | undefined): AgentRow[] | null {
  return ruleAt(folder)?.rows ?? null;
}

/** The account an agent with nothing to tell apart runs on, in the stored
 *  spelling: its default login where there is one, else its only account. */
export function soleProfile(agentId: string): string {
  const listed = agentHealthFor(agentId)?.profiles;
  return !listed?.length || listed.some((p) => p.id === asProfileId(null)) ? asProfileId(null) : listed[0].id;
}

/** A row's name, spelled the way the palette spells it. */
export function rowLabel(agentId: string, profile: string): string {
  const account = profileLabel(agentId, profile);
  return account ? `${findAdapter(agentId).label} / ${account}` : findAdapter(agentId).label;
}

/** Why the rule governing `folder` refuses `agentId` on `profile`, in the tab
 *  spelling, or null when it allows it or there is no rule. */
export function agentRefusal(
  folder: string | null | undefined,
  agentId: string,
  profile: string | null,
): string | null {
  // A Topic chat runs in the Topic's home and works in every member, so every
  // member's rule applies, and the refusal says which member refused.
  const roots = (topicAtHome(folder)?.members ?? []).flatMap((m) => {
    const root = memberRoot(m);
    return root ? [{ name: m.displayName, refused: refusalAt(root, agentId, profile) }] : [];
  });
  if (roots.length) {
    const refused = roots.filter((r) => r.refused);
    if (!refused.length) return null;
    const allowed = roots.filter((r) => !r.refused);
    const label = refused[0].refused!;
    const where = `${label} is not allowed in ${refused.map((r) => r.name).join(", ")}`;
    return allowed.length ? `${where}, only in ${allowed.map((r) => r.name).join(", ")}` : where;
  }
  const refused = refusalAt(folder, agentId, profile);
  if (!refused) return null;
  const space = ruleAt(folder)?.space;
  return `${refused} is not allowed in ${space ? `the ${space} space` : "this project"}`;
}

/** The row `folder`'s project refuses, by name, or null when it allows it. */
function refusalAt(folder: string | null | undefined, agentId: string, profile: string | null): string | null {
  const rows = allowedRows(folder);
  if (!rows) return null;
  // A palette row on a one-account install carries `null` whichever account
  // that is, so it is read as the account it would actually run on.
  const id = profile === null && !namedProfiles(agentId).length ? soleProfile(agentId) : asProfileId(profile);
  if (rows.some((r) => r.agent === agentId && r.profile === id)) return null;
  return rowLabel(agentId, id);
}

/** Replace the rows one project allows. None removes the rule. */
export function setProjectRows(projectPath: string, rows: AgentRow[]): Promise<void> {
  const next = { ...settings.projectAgents };
  if (rows.length) next[projectPath] = rows;
  else delete next[projectPath];
  return saveSettings({ ...settings, projectAgents: next });
}
