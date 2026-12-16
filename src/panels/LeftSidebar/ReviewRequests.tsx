import { createSignal, For, Show } from "solid-js";
import Dropdown from "../../components/Menu/Dropdown";
import { MenuRow } from "../../components/Menu/rows";
import menuStyles from "../../components/Menu/Menu.module.css";
import Icon from "../../components/Icon/Icon";
import { GitPullRequest, LoaderCircle } from "../../components/Icon/icons";
import Tooltip from "../../components/Tooltip/Tooltip";
import type { IssueRef } from "../../utils/issues";
import rows from "./SidebarRows.module.css";
import styles from "./ReviewRequests.module.css";

const plural = (n: number) => `${n} pull request${n === 1 ? "" : "s"}`;

/** The project row's review-request mark and its picker. Picking a request keeps
 *  the menu open with that row spinning until its worktree exists; the mark
 *  itself spins for as long as any is being made, so closing the menu early
 *  still leaves something saying work is under way. */
export default function ReviewRequests(props: {
  projectName: string;
  pending: IssueRef[];
  /** Makes the worktree and opens it. Settles once both are done or failed. */
  onOpen: (number: number) => Promise<void>;
}) {
  const [open, setOpen] = createSignal(false);
  const [creating, setCreating] = createSignal<ReadonlySet<number>>(new Set());

  const pick = async (number: number) => {
    if (creating().has(number)) return;
    setCreating((s) => new Set(s).add(number));
    try {
      await props.onOpen(number);
    } finally {
      setCreating((s) => {
        const next = new Set(s);
        next.delete(number);
        return next;
      });
      setOpen(false);
    }
  };

  const label = () => {
    const busy = [...creating()];
    if (busy.length === 1) return `Creating worktree for #${busy[0]}`;
    if (busy.length > 1) return `Creating worktrees for ${plural(busy.length)}`;
    return `${plural(props.pending.length)} waiting on your review`;
  };

  return (
    <Show when={props.pending.length > 0 || creating().size > 0}>
      {/* The row toggles the project on click, which picking must not also do. */}
      <span onClick={(e) => e.stopPropagation()}>
        <Dropdown
          as="span"
          open={open()}
          onOpenChange={setOpen}
          placement="bottom-end"
          aria-label={`Review requests for ${props.projectName}`}
          menu={
            <div role="group" aria-label="Review requested">
              <span class={menuStyles.heading} aria-hidden="true">
                Review requested
              </span>
              <For each={props.pending}>
                {(r) => {
                  const number = Number(r.key);
                  const busy = () => creating().has(number);
                  return (
                    <MenuRow
                      closeOnSelect={false}
                      refusing={busy()}
                      tooltip={r.title}
                      onClick={() => void pick(number)}
                    >
                      <span class={styles.request}>
                        <span class={styles.title}>{r.title}</span>
                        <span class={styles.meta}>
                          <Show when={busy()} fallback={r.author ? `${r.display} by ${r.author}` : r.display}>
                            <Icon icon={LoaderCircle} size={12} class={styles.spin} aria-hidden="true" />
                            Creating worktree...
                          </Show>
                        </span>
                      </span>
                    </MenuRow>
                  );
                }}
              </For>
            </div>
          }
        >
          <Tooltip
            as="button"
            type="button"
            class={`${rows.rowGlyph} ${rows.reviewMark}`}
            aria-label={`${props.projectName}: ${label()}`}
            label={label()}
            aria-busy={creating().size > 0 ? "true" : undefined}
            data-review-requests={props.pending.length}
          >
            <Show when={creating().size > 0} fallback={<Icon icon={GitPullRequest} />}>
              <Icon icon={LoaderCircle} class={styles.spin} />
            </Show>
            <Show when={props.pending.length > 1}>{props.pending.length}</Show>
          </Tooltip>
        </Dropdown>
      </span>
    </Show>
  );
}
