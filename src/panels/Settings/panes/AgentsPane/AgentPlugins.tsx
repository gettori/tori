import { For, Show, createDeferred, createSignal, onSettled } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import Button from "../../../../components/Button/Button";
import { rowDomId } from "../../components/paneKit";
import { askForAgentCard } from "../../../../utils/agentCard";
import { OPEN_SETTINGS, emitWith, type OpenSettings } from "../../../../utils/events";
import styles from "../../Settings.module.css";

/** Mirrors `crate::agent_plugins::InstalledPlugin`. */
export type InstalledPlugin = {
  id: string;
  name: string;
  marketplace: string | null;
  version: string | null;
  scope: string | null;
  installPath: string | null;
  enabled: boolean;
};

/** Mirrors `crate::agent_plugins::ProfilePluginsView`. */
export type ProfilePluginsView = {
  profileId: string;
  label: string;
  home: string;
  plugins: InstalledPlugin[];
};

/** Mirrors `crate::agent_plugins::PluginsView`. */
export type PluginsView = {
  adapterId: string;
  declared: boolean;
  profiles: ProfilePluginsView[];
};

type PluginAction = { kind: "install" | "enable" | "disable"; plugin: string };

type OptionSchema = { title?: string; description?: string; sensitive?: boolean };
type PluginOptions = { schema: Record<string, OptionSchema>; inputs: Record<string, string> };

export const PLUGINS_ENTRY = "agent-plugins";

// Set by `/plugin` before Settings opens, the same one-shot as `/permissions`.
let revealOnMount = false;
export function openPlugins() {
  revealOnMount = true;
  askForAgentCard("claude");
  emitWith<OpenSettings>(OPEN_SETTINGS, { entry: PLUGINS_ENTRY });
}

/** Where it came from and at what scope, as one short fact beside the name. */
function origin(p: InstalledPlugin): string {
  return [p.marketplace, p.scope].filter(Boolean).join(", ");
}

/**
 * What each account of this agent has installed, read off its home.
 *
 * The same shape as the Files group above it: one account at a time, tabs
 * only once there are two, the home path as the card's heading. For Claude,
 * install, on, off and options run its own `claude plugin` commands, and every
 * open chat reloads its plugins after.
 */
export default function AgentPlugins(props: {
  agentId: string;
  /** Bumped by the accounts list when an account is added or removed, so the
   *  homes are re-resolved against the new set. */
  accountsNonce?: number;
}) {
  const [changed, setChanged] = createSignal(0);
  // Catches inside: an uncaught rejection would halt the reactive system.
  const view = createDeferred<PluginsView | undefined>(
    (was) => {
      const key = `${props.agentId}:${props.accountsNonce ?? 0}:${changed()}`;
      if (!props.agentId) return was;
      return invoke<PluginsView>("agent_plugins", { adapterId: key.split(":")[0] }).catch(() => undefined);
    },
    { loadingValue: undefined },
  );

  const profiles = () => view()?.profiles ?? [];
  const [picked, setPicked] = createSignal<string | null>(null);
  const shown = () => profiles().find((p) => p.profileId === picked()) ?? profiles()[0];
  const managed = () => props.agentId === "claude";

  const [busy, setBusy] = createSignal(false);
  const [note, setNote] = createSignal<{ text: string; error: boolean } | null>(null);
  const [toInstall, setToInstall] = createSignal("");
  const [options, setOptions] = createSignal<{ plugin: string; loaded: PluginOptions } | null>(null);
  const [values, setValues] = createSignal<Record<string, string>>({});

  async function change(work: () => Promise<string | null | undefined | void>) {
    setBusy(true);
    setNote(null);
    try {
      const said = await work();
      if (said) setNote({ text: said, error: false });
      setChanged((n) => n + 1);
      await invoke("chat_reload_plugins").catch((e) =>
        setNote({ text: `Saved, but open chats keep their old commands until restarted: ${e}`, error: true }),
      );
      return true;
    } catch (e) {
      setNote({ text: String(e), error: true });
      return false;
    } finally {
      setBusy(false);
    }
  }
  const run = (action: PluginAction) => {
    const profile = shown()?.profileId;
    return change(() => invoke<string | null>("claude_plugin_run", { profile, action }));
  };
  function install(e: Event) {
    e.preventDefault();
    const plugin = toInstall().trim();
    if (!plugin) return;
    void run({ kind: "install", plugin }).then((ok) => ok && setToInstall(""));
  }
  async function openOptions(plugin: string) {
    if (options()?.plugin === plugin) return setOptions(null);
    setNote(null);
    try {
      const loaded = await invoke<PluginOptions>("claude_plugin_options", { profile: shown()?.profileId, plugin });
      setValues({});
      setOptions({ plugin, loaded });
    } catch (e) {
      setNote({ text: String(e), error: true });
    }
  }
  function saveOptions(e: Event) {
    e.preventDefault();
    const open = options();
    if (!open) return;
    const request = { profile: shown()?.profileId, plugin: open.plugin, values: values() };
    void change(() => invoke("claude_plugin_configure", request)).then((ok) => ok && setOptions(null));
  }

  let root: HTMLDivElement | undefined;
  onSettled(() => {
    if (!revealOnMount) return;
    revealOnMount = false;
    root?.scrollIntoView?.({ block: "start" });
  });

  return (
    <div id={rowDomId(PLUGINS_ENTRY)} ref={root}>
      <Show when={view()?.declared}>
        <div class={styles.groupHead}>
          <span class={styles.groupTitle}>Plugins</span>
          <span class={styles.sectionRule} />
          <Show when={profiles().length > 1}>
            <div class={styles.groupTabs}>
              <For each={profiles()}>
                {(profile) => (
                  <button
                    type="button"
                    class={styles.groupTab}
                    aria-pressed={profile.profileId === shown()?.profileId ? "true" : "false"}
                    onClick={() => {
                      setPicked(profile.profileId);
                      setOptions(null);
                    }}
                  >
                    {profile.label}
                  </button>
                )}
              </For>
            </div>
          </Show>
        </div>
        <Show when={shown()}>
          {(profile) => (
            <div class={styles.accountsCard}>
              <div class={styles.acctHead}>
                <span class={styles.acctHome}>{profile().home}</span>
              </div>
              <Show
                when={profile().plugins.length}
                fallback={<div class={styles.cardMeta}>No plugins installed for this account.</div>}
              >
                <ul class={styles.modelList}>
                  <For each={profile().plugins}>
                    {(p) => (
                      <li class={styles.modelRow} title={p.installPath ?? undefined}>
                        <span class={styles.modelName}>{p.name}</span>
                        <Show when={p.version}>{(v) => <code class={styles.modelId}>{v()}</code>}</Show>
                        {/* Installed and switched off is a state the agent's own
                          list reports, so it is shown rather than dropped. */}
                        <Show when={!p.enabled}>
                          <span class={styles.chip}>off</span>
                        </Show>
                        <Show when={origin(p)}>
                          <span class={styles.modelEffort}>{origin(p)}</span>
                        </Show>
                        <Show when={managed()}>
                          <Button
                            size="xs"
                            variant="ghost"
                            disabled={busy()}
                            onClick={() => void run({ kind: p.enabled ? "disable" : "enable", plugin: p.id })}
                          >
                            {p.enabled ? "Turn off" : "Turn on"}
                          </Button>
                          <Button size="xs" variant="ghost" disabled={busy()} onClick={() => void openOptions(p.id)}>
                            Options
                          </Button>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
              <Show when={options()}>
                {(open) => (
                  <form class={styles.permList} onSubmit={saveOptions}>
                    <div class={styles.permListHead}>{open().plugin}</div>
                    <Show
                      when={Object.keys(open().loaded.schema).length}
                      fallback={<div class={styles.cardMeta}>This plugin has no options.</div>}
                    >
                      <For each={Object.entries(open().loaded.schema)}>
                        {([key, field]) => (
                          <>
                            <label class={styles.permRow}>
                              <span class={styles.permRule}>{field.title ?? key}</span>
                              <input
                                class={styles.permInput}
                                type={field.sensitive ? "password" : "text"}
                                placeholder={field.sensitive ? "Unchanged" : undefined}
                                value={values()[key] ?? (field.sensitive ? "" : (open().loaded.inputs[key] ?? ""))}
                                onInput={(e) => {
                                  const next = e.currentTarget.value;
                                  setValues((v) => ({ ...v, [key]: next }));
                                }}
                              />
                            </label>
                            <Show when={field.description}>{(d) => <div class={styles.cardMeta}>{d()}</div>}</Show>
                          </>
                        )}
                      </For>
                      <div class={styles.permAdd}>
                        <Button size="xs" type="submit" disabled={busy()}>
                          Save
                        </Button>
                      </div>
                    </Show>
                  </form>
                )}
              </Show>
              <Show when={managed()}>
                <form class={styles.permAdd} onSubmit={install}>
                  <input
                    class={styles.permInput}
                    placeholder="plugin@marketplace"
                    aria-label="Plugin to install"
                    value={toInstall()}
                    onInput={(e) => setToInstall(e.currentTarget.value)}
                  />
                  <Button size="xs" type="submit" disabled={busy()}>
                    {busy() ? "Working" : "Install"}
                  </Button>
                </form>
              </Show>
              <Show when={note()}>
                {(n) => <div class={n().error ? styles.fileError : styles.cardMeta}>{n().text}</div>}
              </Show>
            </div>
          )}
        </Show>
      </Show>
    </div>
  );
}
