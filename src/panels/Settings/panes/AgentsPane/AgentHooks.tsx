import { For, Show, createSignal, onCleanup, onSettled, untrack } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { rowDomId } from "../../components/paneKit";
import { askForAgentCard } from "../../../../utils/agentCard";
import { OPEN_SETTINGS, emitWith, type OpenSettings } from "../../../../utils/events";
import styles from "../../Settings.module.css";

type Scope = "user" | "project" | "local";

type Hook = { event: string; matcher: string | null; kind: string; detail: string | null };

type ScopeHooks = { scope: Scope; path: string; hooks: Hook[]; unreadable: string | null };

const SCOPE_LABEL: Record<Scope, string> = { user: "User", project: "Project", local: "Local" };
const POLL_MS = 2000;
export const HOOKS_ENTRY = "agent-hooks";

// Set by `/hooks` before Settings opens, the same one-shot as `/permissions`.
let revealOnMount = false;
export function openHooks() {
  revealOnMount = true;
  askForAgentCard("claude");
  emitWith<OpenSettings>(OPEN_SETTINGS, { entry: HOOKS_ENTRY });
}

export default function AgentHooks(props: { projectRoot: string | null }) {
  const [scopes, setScopes] = createSignal<ScopeHooks[]>([]);
  const [error, setError] = createSignal<string | null>(null);
  let root: HTMLDivElement | undefined;

  async function load() {
    try {
      const next = await invoke<ScopeHooks[]>("claude_hooks", { profile: null, project: props.projectRoot });
      if (JSON.stringify(next) !== JSON.stringify(scopes())) setScopes(next);
      setError(null);
    } catch (e) {
      setError(String(e));
    }
  }

  void untrack(load);
  const timer = window.setInterval(() => void load(), POLL_MS);
  onCleanup(() => window.clearInterval(timer));
  onSettled(() => {
    if (!revealOnMount) return;
    revealOnMount = false;
    root?.scrollIntoView?.({ block: "start" });
  });

  const byEvent = () => {
    const out = new Map<string, (Hook & { scope: Scope })[]>();
    for (const s of scopes())
      for (const h of s.hooks) out.set(h.event, [...(out.get(h.event) ?? []), { ...h, scope: s.scope }]);
    return [...out.entries()].sort(([a], [b]) => a.localeCompare(b));
  };
  const unreadable = () => scopes().flatMap((s) => (s.unreadable ? [{ path: s.path, reason: s.unreadable }] : []));

  return (
    <div id={rowDomId(HOOKS_ENTRY)} ref={root}>
      <div class={styles.groupHead}>
        <span class={styles.groupTitle}>Hooks</span>
        <span class={styles.sectionRule} />
      </div>
      <div class={styles.accountsCard}>
        <div class={styles.cardMeta}>
          Claude's hooks from its user, project and local settings files. Edit them in those files.
        </div>
        <Show when={byEvent().length} fallback={<div class={styles.cardMeta}>No hooks.</div>}>
          <For each={byEvent()}>
            {([event, hooks]) => (
              <div class={styles.permList}>
                <div class={styles.permListHead}>{event}</div>
                <For each={hooks}>
                  {(h) => (
                    <div class={styles.permRow}>
                      <code class={styles.permRule}>{h.detail ?? h.kind}</code>
                      <Show when={h.matcher}>{(m) => <span class={styles.chip}>{m()}</span>}</Show>
                      <Show when={h.kind !== "command"}>
                        <span class={styles.chip}>{h.kind}</span>
                      </Show>
                      <span class={styles.chip}>{SCOPE_LABEL[h.scope]}</span>
                    </div>
                  )}
                </For>
              </div>
            )}
          </For>
        </Show>
        <For each={unreadable()}>
          {(s) => (
            <div class={styles.fileError}>
              {s.path} could not be read: {s.reason}
            </div>
          )}
        </For>
        <Show when={error()}>{(e) => <div class={styles.fileError}>{e()}</div>}</Show>
      </div>
    </div>
  );
}
