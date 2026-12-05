import { For, Show, createDeferred, createSignal, onCleanup, refresh, untrack } from "solid-js";
import { dynamic } from "@solidjs/web";
import { Ellipsis, Plus } from "../../src/components/Icon/icons";
import Icon from "../../src/components/Icon/Icon";
import { WheelGlyph } from "../../src/components/Autopilot/Wheel";
import { agentMark } from "../../src/components/Icon/agentMarks";
import SyncMarks from "../../src/components/SyncMarks/SyncMarks";
import { syncMarks } from "../../src/utils/branchSync";
import { ago } from "../../src/utils/relativeTime";
import { bucketByLastActive } from "../../src/utils/sessionBuckets";
import AskSheet, { type Ask } from "./AskSheet";
import type { Crew } from "./Autopilot";
import { ChoiceSheet } from "./Organize";
import NewSheet, { type Started } from "./NewSheet";
import type { RemoteClient } from "./remote";
import { DOT, ConnectionBanner, PhaseMark } from "./Root";
import { GitCounts, PushTop, watchGit, watchSync } from "./Screens";
import { PHASE_LABEL, agentHolds, atUnit, phaseOf, sessionLabel, type SessionRow, type Topic, type Unit } from "./tree";
import styles from "./shell.module.css";

const EARLIER_LIMIT = 100;
// The Mac runs the project's teardown command first, up to two minutes.
const REMOVE_REPLY_MS = 160_000;

export function AgentMark(props: { agent: string | undefined; size: number }) {
  return (
    <Show when={agentMark(props.agent)} fallback={<span>{(props.agent ?? "?").slice(0, 1).toUpperCase()}</span>}>
      {(mark) => {
        const Mark = dynamic(() => mark());
        return <Mark size={`${props.size}px`} />;
      }}
    </Show>
  );
}

function NowCard(props: { row: SessionRow; where?: string; crewed: boolean; spinning: boolean; onOpen: () => void }) {
  const phase = () => phaseOf(props.row);
  return (
    <li>
      <button class={styles.card} data-phase={phase()} onClick={() => props.onOpen()}>
        <span class={styles.cardHead}>
          <span class={styles.agentTile}>
            <AgentMark agent={props.row.agent} size={15} />
          </span>
          <span class={styles.cardTitle}>{sessionLabel(props.row)}</span>
        </span>
        <span class={styles.stateRow}>
          <PhaseMark phase={phase()} />
          <span class={styles.stateLabel} data-phase={phase()}>
            {PHASE_LABEL[phase()]}
          </span>
          <span class={styles.time}>
            {props.where ? `${props.where} ${DOT} ` : ""}
            {ago(props.row.last_active)}
          </span>
          <Show when={props.crewed}>
            <span class={styles.apChip} data-spin={props.spinning}>
              <WheelGlyph size={12} />
              Autopilot
            </span>
          </Show>
        </span>
      </button>
    </li>
  );
}

function HistoryItem(props: { row: SessionRow; where?: string; onOpen: () => void }) {
  return (
    <li>
      <button class={`${styles.item} ${styles.historyItem}`} onClick={() => props.onOpen()}>
        <span class={styles.historyMark}>
          <AgentMark agent={props.row.agent} size={14} />
        </span>
        <span class={styles.historyTitle}>{sessionLabel(props.row)}</span>
        <span class={styles.time}>
          {props.where ? `${props.where} ${DOT} ` : ""}
          {ago(props.row.last_active)}
        </span>
      </button>
    </li>
  );
}

/** The live sessions in `units` and the ended ones the Mac lists for their folders. */
export function unitSessions(
  client: RemoteClient,
  units: () => Unit[],
  live: () => SessionRow[],
  topic?: Pick<Topic, "id" | "home">,
) {
  const owned = (row: SessionRow) =>
    !row.side_of && (units().some((unit) => atUnit(row, unit)) || (!!topic && row.home?.topic === topic.id));
  const folders = () => [...units().map((unit) => unit.folder), ...(topic?.home ? [topic.home] : [])];
  const here = () => live().filter(owned);
  const earlier = createDeferred<SessionRow[] | undefined>(
    (was) => {
      if (!client.generation()) return was;
      return untrack(() =>
        Promise.all(
          folders().map((cwd) => client.request<SessionRow[]>("sessions.list", { cwd, limit: EARLIER_LIMIT })),
        )
          .then((lists) => {
            const rows = new Map(
              lists
                .flat()
                .filter((row) => !row.live && owned(row))
                .map((row) => [row.id, row]),
            );
            return [...rows.values()].sort((a, b) => b.last_active - a.last_active);
          })
          .catch(() => was ?? []),
      );
    },
    { loadingValue: undefined },
  );
  onCleanup(
    client.subscribe("sessions", (data) => {
      if ((data as { kind?: string } | null)?.kind === "session.ended") void refresh(earlier);
    }),
  );
  return { here, earlier };
}

export function SessionList(props: {
  here: SessionRow[];
  earlier: SessionRow[] | undefined;
  crew: () => Crew;
  autopilotOn: boolean;
  where?: (row: SessionRow) => string | undefined;
  onOpen: (row: SessionRow) => void;
}) {
  const buckets = () => bucketByLastActive(props.earlier ?? [], Date.now() / 1000);
  return (
    <>
      <Show when={props.here.length > 0}>
        <h2 class={styles.label}>Now</h2>
        <ul class={styles.cards}>
          <For each={props.here}>
            {(row) => (
              <NowCard
                row={row}
                where={props.where?.(row)}
                crewed={props.crew().sessions.has(row.id)}
                spinning={props.autopilotOn}
                onOpen={() => props.onOpen(row)}
              />
            )}
          </For>
        </ul>
      </Show>
      <For
        each={buckets()}
        fallback={
          <Show when={props.here.length === 0}>
            <p class={styles.empty}>{props.earlier === undefined ? "Loading" : "No sessions here yet"}</p>
          </Show>
        }
      >
        {(bucket) => (
          <>
            <h2 class={styles.label}>{bucket.label}</h2>
            <ul class={styles.group}>
              <For each={bucket.sessions}>
                {(row) => <HistoryItem row={row} where={props.where?.(row)} onOpen={() => props.onOpen(row)} />}
              </For>
            </ul>
          </>
        )}
      </For>
    </>
  );
}

export default function UnitScreen(props: {
  client: RemoteClient;
  unit: Unit;
  project: string | null;
  back: string;
  live: () => SessionRow[];
  crew: () => Crew;
  autopilotOn: boolean;
  onOpen: (row: SessionRow) => void;
  onBack: () => void;
  onRemoved: () => void;
  topics: Topic[];
  onChanged: () => void;
}) {
  const { here, earlier } = untrack(() => unitSessions(props.client, () => [props.unit], props.live));
  const git = watchGit(
    untrack(() => props.client),
    () => [props.unit.folder],
  );
  const sync = watchSync(
    untrack(() => props.client),
    () => [props.unit],
  );

  const [sheet, setSheet] = createSignal(false);
  const [menu, setMenu] = createSignal(false);
  const [ask, setAsk] = createSignal<Ask | null>(null);
  const removable = () => props.unit.kind === "worktree" && props.project !== null;
  const [moving, setMoving] = createSignal(false);
  const homeTopics = () => props.topics.filter((t) => !t.members.some((m) => m.worktreePath === props.unit.folder));
  const remove = () => {
    setMenu(false);
    const branch = props.unit.branch;
    setAsk({
      title: `Remove worktree \u201c${props.unit.label}\u201d?`,
      message: `${branch ? `The branch ${branch} stays. ` : ""}A worktree with uncommitted changes, ignored files that look like work, or a live session is not removed from the phone.`,
      confirm: "Remove worktree",
      danger: true,
      run: () =>
        props.client
          .request("worktree.remove", { project: props.project, folder: props.unit.folder }, REMOVE_REPLY_MS)
          .then(props.onRemoved),
    });
  };
  const started = (s: Started) => {
    setSheet(false);
    props.onOpen({
      id: s.id,
      agent: s.agent,
      cwd: s.folder,
      live: true,
      last_active: Math.floor(Date.now() / 1000),
      home: { project: "", folder: s.folder, branch: s.folder === props.unit.folder ? props.unit.branch : null },
    });
  };

  return (
    <div class={styles.glow}>
      <PushTop
        back={props.back}
        onBack={props.onBack}
        end={
          <>
            <button class={styles.newPill} onClick={() => setSheet(true)}>
              <Icon icon={Plus} size={13} strokeWidth={2.6} />
              New
            </button>
            <Show when={removable()}>
              <span class={styles.menuAnchor}>
                <button
                  class={styles.more}
                  aria-label="More"
                  aria-expanded={menu() ? "true" : "false"}
                  onClick={() => setMenu(!menu())}
                >
                  <Icon icon={Ellipsis} size={20} strokeWidth={2} />
                </button>
                <Show when={menu()}>
                  <span class={styles.menuDim} onClick={() => setMenu(false)} />
                  <span class={styles.menu} role="menu">
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenu(false);
                        setMoving(true);
                      }}
                    >
                      Move to Topic
                    </button>
                    <button role="menuitem" onClick={remove}>
                      Remove worktree
                    </button>
                  </span>
                </Show>
              </span>
            </Show>
          </>
        }
      />
      <ConnectionBanner client={props.client} />
      <div class={styles.scroll}>
        <div class={styles.unitHead}>
          <span class={styles.headTitle}>{props.unit.label}</span>
          <GitCounts
            git={git()?.[props.unit.folder]}
            lead={
              <Show when={props.unit.branch && props.unit.branch !== props.unit.label}>
                <span>{props.unit.branch}</span>
              </Show>
            }
          />
          <SyncMarks marks={agentHolds(here()) ? [] : syncMarks(sync(props.unit))} />
        </div>
        <SessionList
          here={here()}
          earlier={earlier()}
          crew={props.crew}
          autopilotOn={props.autopilotOn}
          onOpen={props.onOpen}
        />
      </div>
      <Show when={ask()}>{(open) => <AskSheet ask={open()} onDone={() => setAsk(null)} />}</Show>
      <Show when={moving()}>
        <ChoiceSheet
          title={`Move ${props.unit.label} to a Topic`}
          message="The worktree joins the Topic as it is, on its own branch."
          choices={homeTopics().map((t) => ({ label: t.name, meta: t.branch, value: t.id }))}
          onPick={(topicId) =>
            props.client
              .request("topic.member.add", {
                topic_id: topicId,
                repo_path: props.project,
                worktree_path: props.unit.folder,
              })
              .then(props.onChanged)
          }
          onDone={() => setMoving(false)}
        />
      </Show>
      <Show when={sheet()}>
        <NewSheet
          client={props.client}
          unit={props.unit}
          project={props.project}
          onStarted={started}
          onDone={() => setSheet(false)}
        />
      </Show>
    </div>
  );
}
