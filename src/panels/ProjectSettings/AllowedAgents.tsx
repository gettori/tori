import { createEffect, createMemo, createSignal, For, Show } from "solid-js";

import Button from "../../components/Button/Button";
import Checkbox from "../../components/Checkbox/Checkbox";
import SegmentedControl from "../../components/SegmentedControl/SegmentedControl";
import { enabledChatAgents } from "../../utils/agentEnabled";
import { namedProfiles, profileLabel } from "../../utils/agentHealth";
import { findAdapter } from "../../utils/agents";
import { emitWith, TOAST, type ToastEvent } from "../../utils/events";
import { projectRows, rowLabel, setProjectRows, soleProfile, type Rule } from "../../utils/projectAgents";
import type { AgentRow } from "../Settings/settingsStore";
import styles from "./ProjectSettingsDialog.module.css";
import own from "./AgentsSection.module.css";

type RuleRow = AgentRow & { key: string; label: string; name: string; account: string };

const rowKey = (r: AgentRow) => `${r.agent}:${r.profile}`;

function ruleRows(allowed: AgentRow[]): RuleRow[] {
  const offered: RuleRow[] = enabledChatAgents().flatMap((a) => {
    const named = namedProfiles(a.id);
    const rows = named.length
      ? named.map((p) => ({ agent: a.id, profile: p.id }))
      : [{ agent: a.id, profile: soleProfile(a.id) }];
    return rows.map((r) => ({
      ...r,
      key: rowKey(r),
      label: rowLabel(r.agent, r.profile),
      name: findAdapter(r.agent).label,
      account: profileLabel(r.agent, r.profile) ?? "",
    }));
  });
  // A row the rule allows stays listed after its account or agent is gone,
  // so the rule it still enforces can be cleared.
  const gone = allowed
    .filter((r) => !offered.some((o) => o.key === rowKey(r)))
    .map((r) => ({
      ...r,
      key: rowKey(r),
      label: `${rowLabel(r.agent, r.profile)} (unavailable)`,
      name: rowLabel(r.agent, r.profile),
      account: "unavailable",
    }));
  return [...offered, ...gone];
}

type Mode = "every" | "only";

const toast = (message: string) => emitWith<ToastEvent>(TOAST, { message, kind: "error" });

/**
 * Which agents may start a session under `path`, a project's folder or a
 * space's.
 *
 * **The two rule states are a mode, not an empty list.** Every mode saves an
 * empty set, which is what "no rule" has always been, and a rule loaded with
 * an empty set opens in Every mode. Ticks survive the switch to Every and back,
 * so an accidental press costs nothing until Save.
 */
export default function AllowedAgents(props: {
  path: string;
  scope?: "project" | "space";
  inherited?: Rule | null;
  onDirty?: (dirty: boolean) => void;
}) {
  const allowed = () => projectRows(props.path);
  const rows = () => ruleRows(allowed());
  const [mode, setMode] = createSignal<Mode>("every");
  const [checked, setChecked] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal(false);

  // Keyed on content: every settings save hands back a fresh array, and an
  // unrelated one (a chat remembering its model) must not wipe unsaved ticks.
  const storedKeys = createMemo(() => allowed().map(rowKey).sort(), { equals: (a, b) => a.join() === b.join() });
  const reset = (keys: string[]) => {
    setMode(keys.length ? "only" : "every");
    setChecked(keys);
  };
  createEffect(storedKeys, reset);

  const only = () => mode() === "only";
  const space = () => props.scope === "space";
  const isOn = (key: string) => checked().includes(key);
  const toggle = (key: string, on: boolean) => setChecked((now) => (on ? [...now, key] : now.filter((k) => k !== key)));
  const draft = (): AgentRow[] =>
    only()
      ? rows()
          .filter((r) => isOn(r.key))
          .map((r) => ({ agent: r.agent, profile: r.profile }))
      : [];
  const dirty = () => draft().map(rowKey).sort().join() !== storedKeys().join();
  const canSave = () => dirty() && (!only() || checked().length > 0);
  createEffect(
    () => [props.onDirty, dirty()] as const,
    ([onDirty, isDirty]) => {
      onDirty?.(isDirty);
    },
  );
  const followed = () =>
    props.inherited &&
    `Follows the ${props.inherited.space} space: ${props.inherited.rows.map((r) => rowLabel(r.agent, r.profile)).join(", ")}.`;
  const summary = () => {
    if (!only()) return props.inherited ? `Same as the ${props.inherited.space} space` : "Every agent allowed";
    if (!checked().length) return "Tick at least one agent";
    return `${checked().length} of ${rows().length} agents allowed`;
  };
  const lede = () => {
    if (only() && space())
      return "Only the agents you tick can start a session in this space's chats, and in its projects that have no rule of their own.";
    if (only()) return "Only the agents you tick can start or resume a session in this project.";
    if (space())
      return "Any agent you have configured can start a session in this space. Each project can still set its own.";
    return followed() || "Any agent you have configured can start a session here. Nothing to pick.";
  };

  async function save() {
    if (!canSave() || busy()) return;
    setBusy(true);
    try {
      await setProjectRows(props.path, draft());
    } catch (e) {
      toast(String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div class={styles.wide}>
      <SegmentedControl
        class={styles.modes}
        aria-label="Which agents are allowed"
        options={[
          { value: "every", label: props.inherited ? "Same as space" : "Every agent" },
          { value: "only", label: "Only selected" },
        ]}
        value={mode()}
        onChange={setMode}
      />
      <p class={styles.lede}>{lede()}</p>
      {/* Drawn in both modes, inert in one, so what Only mode would ask is
          visible before the switch. Every box is `disabled` too, so the
          hidden subtree holds nothing the keyboard could land on. */}
      <div class={[own.list, { [own.idle]: !only() }]} aria-hidden={!only() ? "true" : undefined}>
        <For each={rows()}>
          {(row) => (
            <Checkbox
              class={`${own.row} ${only() && isOn(row.key) ? own.rowOn : ""}`.trim()}
              checked={only() && isOn(row.key)}
              disabled={!only()}
              onChange={(on) => toggle(row.key, on)}
              aria-label={row.label}
              label={
                <span class={own.label}>
                  <span class={own.name}>{row.name}</span>
                  <Show when={row.account}>
                    <span class={own.account}>{row.account}</span>
                  </Show>
                </span>
              }
            />
          )}
        </For>
      </div>
      <div class={styles.actions}>
        <span class={styles.actionHint}>
          {summary()}
          <Show when={dirty()}>
            <span class={styles.unsaved}>Unsaved changes</span>
          </Show>
        </span>
        <Show when={dirty()}>
          <Button disabled={busy()} onClick={() => reset(storedKeys())}>
            Discard
          </Button>
        </Show>
        <Button variant="primary" disabled={!canSave() || busy()} onClick={() => void save()}>
          Save
        </Button>
      </div>
    </div>
  );
}
