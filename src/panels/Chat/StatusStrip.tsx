import { Show, createEffect, createSignal, onCleanup, onSettled } from "solid-js";
import type { JSX } from "@solidjs/web";
import { Ellipsis } from "../../components/Icon/icons";
import Icon from "../../components/Icon/Icon";
import Button from "../../components/Button/Button";
import IconButton from "../../components/IconButton/IconButton";
import SessionStats, { type SessionDetail } from "./SessionStats";
import type { ConnectionHealth } from "./chatStore";
import { backgroundLabel } from "../../utils/sessionStatus";
import { anchorLayer } from "../../lib/layer";
import styles from "./Chat.module.css";

/**
 * The one-line session readout above the transcript: what the session is doing
 * right now, the files it has touched, and the session's own figures (model,
 * prompts, turns, tool calls, compactions, context) on the same component the
 * toolbar uses. Everything occasional - fork, send-to-new-chat, rules, what the
 * session loaded - lives behind the overflow menu on the right, so the strip
 * never grows into the wall of controls it replaced.
 *
 * **What it has spent is not here**, deliberately. The session token total used
 * to sit in this row and it was the same figure `UsageReadout` shows in the
 * menu, minus that one's cost, turn count and "counts only the turns this chat
 * watched finish" caveat - so the strip carried the version most likely to be
 * misread, on a resumed session where it undercounts. It also sat beside the
 * context figure, which is a different measurement entirely (the latest turn's
 * input against the window, not a sum over turns, and no output tokens), and
 * two token numbers side by side invite being read as one.
 *
 * The elapsed clock is presentational: it starts from the moment this panel saw
 * the turn begin, which is what "how long has it been working" means to the
 * person watching it.
 */
export default function StatusStrip(props: {
  health: ConnectionHealth;
  running: boolean;
  /** Background work still outstanding once the turn is over, which reads as
   *  waiting rather than idle. */
  background?: { agents: number; tasks: number };
  awaitingApproval: boolean;
  /** A compaction is running inside the turn. Named separately because it is
   *  the one kind of work that produces nothing to look at for half a minute:
   *  "Working" is true but says the least exactly when the wait is longest. */
  compacting?: boolean;
  /** Distinct files this session's tool calls touched. */
  files: number;
  /** This session's figures, or null before the transcript has been read (a
   *  chat with no turns yet has no file to read them from). */
  detail: SessionDetail | null;
  /** The window the one resolver produced for the session's model, or null.
   *  Threaded through rather than resolved in the stats row, so this strip and
   *  the composer meter never disagree about the denominator. */
  contextWindow: number | null;
  /** Passed straight to the stats row, which shows the provider's mark beside
   *  the model and needs the adapter for ids that do not name a vendor. */
  agentId?: string;
  onReconnect: () => void;
  /** The overflow menu's contents; the strip owns only the open/close state. */
  menu: JSX.Element;
  menuRequest?: number;
}) {
  const [menuOpen, setMenuOpen] = createSignal(false);
  createEffect(
    () => props.menuRequest ?? 0,
    (n) => {
      if (n) setMenuOpen(true);
    },
  );
  const [elapsed, setElapsed] = createSignal(0);
  let root: HTMLDivElement | undefined;
  let trigger!: HTMLButtonElement;
  let timer: number | undefined;

  createEffect(
    () => props.running,
    (running) => {
      window.clearInterval(timer);
      if (!running) return;
      const started = Date.now();
      setElapsed(0);
      timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000);
    },
  );
  onCleanup(() => window.clearInterval(timer));

  // The menu closes on any click outside the strip, the way every dropdown in
  // the app behaves; listening only while open keeps the document handler from
  // running for a menu nobody has touched.
  createEffect(menuOpen, (open) => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (root?.contains(e.target as Node)) return;
      setMenuOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  });

  const waiting = () => !!props.background && props.background.agents + props.background.tasks > 0;

  const label = () => {
    if (props.health === "disconnected") return "Disconnected";
    if (props.health === "connecting") return "Connecting";
    if (props.awaitingApproval) return "Waiting for approval";
    if (props.compacting) return "Compacting";
    if (props.running) return "Working";
    return waiting() ? backgroundLabel(props.background!) : "Idle";
  };

  const tone = () => {
    if (props.health === "disconnected") return styles.stripBad;
    if (props.awaitingApproval) return styles.stripAttention;
    if (props.running || waiting() || props.health === "connecting") return styles.stripBusy;
    return styles.stripIdle;
  };

  const clock = () => {
    const s = elapsed();
    return s >= 60 ? `${Math.floor(s / 60)}m ${s % 60}s` : `${s}s`;
  };

  return (
    <div class={styles.strip} ref={root}>
      <span class={[styles.stripStatus, tone()]}>
        <span class={styles.stripDot} aria-hidden="true" />
        {label()}
        <Show when={props.running}>
          <span class={styles.stripTime}>{clock()}</span>
        </Show>
      </span>
      <Show when={props.health === "disconnected"}>
        <Button size="xs" onClick={() => props.onReconnect()} tooltip="Resume this session in a new process">
          Reconnect
        </Button>
      </Show>
      <Show when={props.files > 0}>
        <span class={styles.stripSep} aria-hidden="true" />
        <span class={styles.stripItem}>
          {props.files} file{props.files === 1 ? "" : "s"}
        </span>
      </Show>
      <Show when={props.detail}>
        {(d) => (
          <>
            <span class={styles.stripSep} aria-hidden="true" />
            <SessionStats detail={d()} contextWindow={props.contextWindow} agentId={props.agentId} />
          </>
        )}
      </Show>
      <div class={styles.stripSpacer} />
      {/* No `active`: `IconButton`'s pressed look sets `aria-pressed`, and a menu
          trigger is expanded rather than pressed. The open state is drawn off
          `aria-expanded` instead, which is the attribute that is true. */}
      <IconButton
        size="sm"
        ref={(el) => (trigger = el)}
        class={styles.stripMenuButton}
        icon={<Icon icon={Ellipsis} />}
        tooltip="Session menu"
        aria-label="Session menu"
        aria-expanded={menuOpen() ? "true" : "false"}
        onClick={() => setMenuOpen(!menuOpen())}
      />
      <Show when={menuOpen()}>
        <MenuSurface anchor={trigger} onClose={() => setMenuOpen(false)}>
          {props.menu}
        </MenuSurface>
      </Show>
    </div>
  );
}

// In the top layer so the pane's overflow cannot clip the menu, or the session
// details panel that hangs off its side. It stays in the strip's DOM, so a
// press inside either one is still inside the strip and does not close it.
function MenuSurface(props: { anchor: HTMLElement; onClose: () => void; children: JSX.Element }) {
  let surface!: HTMLDivElement;
  onSettled(() => {
    surface.showPopover();
    return anchorLayer(props.anchor, surface, "bottom-end", 4);
  });
  return (
    <div
      ref={surface}
      popover="manual"
      class={styles.stripMenu}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest("[data-closes-menu]")) props.onClose();
      }}
    >
      {props.children}
    </div>
  );
}
