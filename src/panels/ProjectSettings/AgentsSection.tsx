import { createMemo, For, Show } from "solid-js";

import Button from "../../components/Button/Button";
import Select from "../../components/Select/Select";
import { asTabProfile, namedProfiles } from "../../utils/agentHealth";
import { findAdapter } from "../../utils/agents";
import { emitWith, TOAST, type ToastEvent } from "../../utils/events";
import { isUnderPath, sameCwd } from "../../utils/pathScope";
import { agentRefusal, rowLabel, soleProfile, spaceRuleOver } from "../../utils/projectAgents";
import { reviewerChoices, setStoredReviewer } from "../../utils/secondOpinion";
import type { SpaceProject } from "../../utils/topicMembers";
import { forgetChatPrefsUnder, settings, type AgentRow, type ChatPrefs } from "../Settings/settingsStore";
import ProjectContractEditor from "../Settings/panes/AutopilotPane/ProjectContractEditor";
import { Section } from "./Section";
import styles from "./ProjectSettingsDialog.module.css";
import AllowedAgents from "./AllowedAgents";

const rowKey = (r: AgentRow) => `${r.agent}:${r.profile}`;

const ANY_OTHER = "";

/** Who gives this project's second opinions: one agent and account, or by
 *  default the first enabled reviewer that is not the session's own agent. */
function SecondOpinionPick(props: { projectPath: string }) {
  const choices = createMemo<string[] | undefined>(() => reviewerChoices(), { loadingValue: undefined });
  const stored = () => settings.secondOpinion?.[props.projectPath] ?? null;
  const options = () => {
    const rows = (choices() ?? [])
      .flatMap((id) => {
        const named = namedProfiles(id);
        return named.length
          ? named.map((p) => ({ agent: id, profile: p.id }))
          : [{ agent: id, profile: soleProfile(id) }];
      })
      .filter((r) => !agentRefusal(props.projectPath, r.agent, asTabProfile(r.profile)));
    const s = stored();
    if (s && !rows.some((r) => rowKey(r) === rowKey(s))) rows.push(s);
    return [
      { value: ANY_OTHER, label: "A different agent from the session's" },
      ...rows.map((r) => ({ value: rowKey(r), label: rowLabel(r.agent, r.profile) })),
    ];
  };
  const pick = (value: string) => {
    const [agent, ...rest] = value.split(":");
    const row = value === ANY_OTHER ? null : { agent, profile: rest.join(":") };
    void setStoredReviewer(props.projectPath, row).catch((e) => toast(String(e)));
  };
  return (
    <div class={styles.wide}>
      <p class={styles.lede}>
        Second opinion asks another agent to review a session's work, read-only. Only agents with a read-only mode can
        review.
      </p>
      <Select
        aria-label="Agent for second opinions"
        options={options()}
        value={stored() ? rowKey(stored()!) : ANY_OTHER}
        onChange={pick}
      />
    </div>
  );
}

const basename = (p: string) => p.slice(p.lastIndexOf("/") + 1) || p;

const agentOf = (p: ChatPrefs) =>
  p.agent ? (p.profile ? rowLabel(p.agent, p.profile) : findAdapter(p.agent).label) : null;
const anyPick = (p: ChatPrefs) => !!(p.agent || p.model || p.effort || p.mode);

const toast = (message: string) => emitWith<ToastEvent>(TOAST, { message, kind: "error" });

/**
 * Which agents may start or resume a session in this project, and the chat
 * picks each of its worktrees remembers.
 */
export default function AgentsSection(props: {
  project: SpaceProject;
  /** Whether a list here holds unsaved edits, by list name. */
  onDirty?: (list: string, dirty: boolean) => void;
}) {
  // Only worktrees still on disk: a key left by a removed one names a folder
  // nobody can open a chat in, though the reset still clears it.
  const remembered = () => {
    const units = props.project.branchUnits ?? [];
    return Object.entries(settings.chat ?? {})
      .filter(([k, p]) => isUnderPath(k, props.project.path) && anyPick(p))
      .filter(([k]) => units.some((u) => sameCwd(u.folderPath, k)))
      .sort(([a], [b]) => a.localeCompare(b));
  };
  const anyStored = () => Object.keys(settings.chat ?? {}).some((k) => isUnderPath(k, props.project.path));

  return (
    <>
      <Section heading="Allowed agents">
        <AllowedAgents
          path={props.project.path}
          inherited={spaceRuleOver(props.project.path)}
          onDirty={(dirty) => props.onDirty?.("allowed", dirty)}
        />
      </Section>

      <Section heading="Second opinion">
        <SecondOpinionPick projectPath={props.project.path} />
      </Section>

      <Section
        heading="Remembered per worktree"
        meta={
          <Button
            size="sm"
            disabled={!anyStored()}
            onClick={() => void forgetChatPrefsUnder(props.project.path).catch((e) => toast(String(e)))}
          >
            Forget all
          </Button>
        }
      >
        <Show
          when={remembered().length}
          fallback={<p class={styles.empty}>Nothing remembered yet. A new worktree starts on your defaults.</p>}
        >
          <div class={styles.table} role="table" aria-label="Remembered per worktree">
            <div class={styles.tableHead} role="row">
              <For each={["Worktree", "Agent", "Model", "Effort", "Mode"]}>
                {(h) => <span role="columnheader">{h}</span>}
              </For>
            </div>
            <For each={remembered()}>
              {([folder, picks]) => (
                <div class={styles.tableRow} role="row">
                  <span role="cell" class={styles.mono}>
                    {basename(folder)}
                  </span>
                  <span role="cell">{agentOf(picks) ?? "-"}</span>
                  <span role="cell">{picks.model ?? "-"}</span>
                  <span role="cell">{picks.effort ?? "-"}</span>
                  <span role="cell">{picks.mode ?? "-"}</span>
                </div>
              )}
            </For>
          </div>
        </Show>
      </Section>

      <Section
        heading="Autopilot contract"
        meta={
          <Show when={settings.autopilot.available}>
            <span class={styles.badgeOn}>Autopilot on</span>
          </Show>
        }
      >
        <Show
          when={settings.autopilot.available}
          fallback={
            <div class={styles.card}>
              <span class={styles.cardTitle}>Autopilot is off</span>
              <span class={styles.cardBody}>This project's contract shows here while autopilot is on.</span>
            </div>
          }
        >
          <ProjectContractEditor project={props.project.path} onDirty={(on) => props.onDirty?.("sources", on)} />
        </Show>
      </Section>
    </>
  );
}
