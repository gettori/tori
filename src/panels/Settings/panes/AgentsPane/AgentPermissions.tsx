import { For, Show, createSignal, onCleanup, onSettled } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import Button from "../../../../components/Button/Button";
import { rowDomId } from "../../components/paneKit";
import { askForAgentCard } from "../../../../utils/agentCard";
import { OPEN_SETTINGS, emitWith, type OpenSettings } from "../../../../utils/events";
import styles from "../../Settings.module.css";

type Scope = "user" | "project" | "local";
type List = "allow" | "ask" | "deny";

type Rules =
  | { state: "parsed"; allow: string[]; ask: string[]; deny: string[] }
  | { state: "unreadable"; reason: string };

type ScopeRules = {
  scope: Scope;
  path: string;
  exists: boolean;
  rules: Rules;
};

type Edit =
  | { kind: "add"; list: List; rule: string }
  | { kind: "remove"; list: List; rule: string }
  | { kind: "move"; from: List; to: List; rule: string };

const LISTS: { id: List; label: string }[] = [
  { id: "allow", label: "Allow" },
  { id: "ask", label: "Ask" },
  { id: "deny", label: "Deny" },
];
const SCOPE_LABEL: Record<Scope, string> = { user: "User", project: "Project", local: "Local" };
// Outside writes (the CLI saving an "always allow", a hand edit) show up
// without a reload; the files are small and read in one go.
const POLL_MS = 2000;
export const PERMISSIONS_ENTRY = "agent-permissions";

// Set by `/permissions` before Settings opens. Settings reveals its entry before
// the agent's page has rendered this, so the scroll is ours to do on mount.
let revealOnMount = false;
export function openPermissions() {
  revealOnMount = true;
  askForAgentCard("claude");
  emitWith<OpenSettings>(OPEN_SETTINGS, { entry: PERMISSIONS_ENTRY });
}

export default function AgentPermissions(props: { projectRoot: string | null }) {
  const [scopes, setScopes] = createSignal<ScopeRules[]>([]);
  const [error, setError] = createSignal<string | null>(null);
  const [rule, setRule] = createSignal("");
  const [list, setList] = createSignal<List>("allow");
  const [scope, setScope] = createSignal<Scope>(props.projectRoot ? "local" : "user");
  let root: HTMLDivElement | undefined;

  const where = () => ({ profile: null, project: props.projectRoot });
  async function load() {
    try {
      const next = await invoke<ScopeRules[]>("claude_permissions", where());
      if (JSON.stringify(next) !== JSON.stringify(scopes())) setScopes(next);
    } catch (e) {
      setError(String(e));
    }
  }
  async function edit(on: Scope, change: Edit) {
    setError(null);
    try {
      await invoke("claude_permissions_edit", { ...where(), scope: on, edit: change });
    } catch (e) {
      setError(String(e));
    }
    await load();
  }
  function add(e: Event) {
    e.preventDefault();
    const text = rule().trim();
    if (!text) return;
    void edit(scope(), { kind: "add", list: list(), rule: text }).then(() => setRule(""));
  }

  void load();
  const timer = window.setInterval(() => void load(), POLL_MS);
  onCleanup(() => window.clearInterval(timer));
  onSettled(() => {
    if (!revealOnMount) return;
    revealOnMount = false;
    root?.scrollIntoView?.({ block: "start" });
  });

  const rows = (l: List) =>
    scopes().flatMap((s) => (s.rules.state === "parsed" ? s.rules[l].map((r) => ({ rule: r, scope: s.scope })) : []));
  const unreadable = () =>
    scopes().flatMap((s) => (s.rules.state === "unreadable" ? [{ path: s.path, reason: s.rules.reason }] : []));

  return (
    <div id={rowDomId(PERMISSIONS_ENTRY)} ref={root}>
      <div class={styles.groupHead}>
        <span class={styles.groupTitle}>Permissions</span>
        <span class={styles.sectionRule} />
      </div>
      <div class={styles.accountsCard}>
        <div class={styles.cardMeta}>
          Claude's own rules, read from and written to its settings files. Running chats pick a change up on their next
          tool call.
        </div>
        <For each={LISTS}>
          {(l) => (
            <div class={styles.permList}>
              <div class={styles.permListHead}>{l.label}</div>
              <Show when={rows(l.id).length} fallback={<div class={styles.cardMeta}>No rules.</div>}>
                <For each={rows(l.id)}>
                  {(r) => (
                    <div class={styles.permRow}>
                      <code class={styles.permRule}>{r.rule}</code>
                      <span class={styles.chip}>{SCOPE_LABEL[r.scope]}</span>
                      <For each={LISTS.filter((o) => o.id !== l.id)}>
                        {(o) => (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={() => void edit(r.scope, { kind: "move", from: l.id, to: o.id, rule: r.rule })}
                          >
                            To {o.label.toLowerCase()}
                          </Button>
                        )}
                      </For>
                      <Button
                        size="xs"
                        variant="ghost"
                        onClick={() => void edit(r.scope, { kind: "remove", list: l.id, rule: r.rule })}
                      >
                        Remove
                      </Button>
                    </div>
                  )}
                </For>
              </Show>
            </div>
          )}
        </For>
        <form class={styles.permAdd} onSubmit={add}>
          <input
            class={styles.permInput}
            placeholder="Bash(npm test:*)"
            aria-label="Rule"
            value={rule()}
            onInput={(e) => setRule(e.currentTarget.value)}
          />
          <select aria-label="List" value={list()} onChange={(e) => setList(e.currentTarget.value as List)}>
            <For each={LISTS}>{(l) => <option value={l.id}>{l.label}</option>}</For>
          </select>
          <select aria-label="Scope" value={scope()} onChange={(e) => setScope(e.currentTarget.value as Scope)}>
            <For each={scopes()}>
              {(s) => (
                <option value={s.scope} title={s.path}>
                  {SCOPE_LABEL[s.scope]}
                </option>
              )}
            </For>
          </select>
          <Button size="xs" type="submit">
            Add
          </Button>
        </form>
        <For each={unreadable()}>
          {(s) => (
            <div class={styles.fileError}>
              {s.path} could not be read, so it is left alone: {s.reason}
            </div>
          )}
        </For>
        <Show when={error()}>{(e) => <div class={styles.fileError}>{e()}</div>}</Show>
      </div>
    </div>
  );
}
