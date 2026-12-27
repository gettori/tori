import { For, Show } from "solid-js";
import type { AskApproval } from "../../utils/socketAsks";
import styles from "./Chat.module.css";

const VERDICT = { approve: "Approve", comment: "Comment", requestChanges: "Request changes" } as const;

export default function ApprovalDraft(props: { approval: AskApproval }) {
  const pr = () => (props.approval.action === "pr.create" ? props.approval : undefined);
  const review = () => (props.approval.action === "review.submit" ? props.approval : undefined);
  const push = () => (props.approval.action === "pr.push" ? props.approval : undefined);
  const merge = () => (props.approval.action === "pr.merge" ? props.approval : undefined);
  const spawn = () => (props.approval.action === "session.spawn" ? props.approval : undefined);
  const attach = () => (props.approval.action === "pty.attach" ? props.approval : undefined);
  const remove = () => (props.approval.action === "worktree.remove" ? props.approval : undefined);
  const topicDelete = () => (props.approval.action === "topic.delete" ? props.approval : undefined);
  const demote = () => (props.approval.action === "topic.member.demote" ? props.approval : undefined);
  const removeProject = () => (props.approval.action === "project.remove" ? props.approval : undefined);
  const deleteChat = () => (props.approval.action === "chat.delete" ? props.approval : undefined);
  const deleteArtifact = () => (props.approval.action === "artifact.delete" ? props.approval : undefined);
  const close = () => (props.approval.action === "session.close" ? props.approval : undefined);
  return (
    <div class={styles.askDraft}>
      <Show when={props.approval.submodule_path}>
        {(path) => <span class={styles.askDraftMeta}>In submodule {path()}, its own repo</span>}
      </Show>
      <Show when={pr()}>
        {(pr) => (
          <>
            <strong>{pr().title}</strong>
            <span class={styles.askDraftMeta}>
              {pr().head} at {pr().head_sha} into {pr().base}
              {pr().draft ? ", as a draft" : ""}
            </span>
            <pre class={styles.askDraftBody}>{pr().body}</pre>
          </>
        )}
      </Show>
      <Show when={review()}>
        {(review) => (
          <>
            <strong>
              {VERDICT[review().event]} on pull request {review().number}
            </strong>
            <span class={styles.askDraftMeta}>at {review().head_sha}</span>
            <pre class={styles.askDraftBody}>{review().body}</pre>
            <For each={review().comments}>
              {(c) => (
                <div>
                  <span class={styles.askDraftMeta}>
                    {c.path}:{c.startLine == null ? "" : `${c.startLine}-`}
                    {c.line}
                    {c.side === "LEFT" ? " (base)" : ""}
                  </span>
                  <pre class={styles.askDraftBody}>{c.body}</pre>
                </div>
              )}
            </For>
          </>
        )}
      </Show>
      <Show when={push()}>
        {(push) => (
          <>
            <strong>Push to pull request {push().number}</strong>
            <span class={styles.askDraftMeta}>
              {push().head_sha} onto {push().head}
            </span>
          </>
        )}
      </Show>
      <Show when={merge()}>
        {(merge) => (
          <>
            <strong>Merge pull request {merge().number}</strong>
            <span class={styles.askDraftMeta}>
              {merge().method} at {merge().head_sha}
            </span>
          </>
        )}
      </Show>
      <Show when={spawn()}>
        {(spawn) => (
          <>
            <strong>
              Start {spawn().agent} in {spawn().mode}
            </strong>
            <span class={styles.askDraftMeta}>It runs tools without asking you</span>
          </>
        )}
      </Show>
      <Show when={attach()}>
        {(attach) => (
          <>
            <strong>Type into terminal {attach().tab}</strong>
            <span class={styles.askDraftMeta}>It sees what the shell printed and types into it</span>
          </>
        )}
      </Show>
      <Show when={remove()}>
        {(remove) => (
          <>
            <strong>Remove the worktree {remove().folder}</strong>
            <span class={styles.askDraftMeta}>Its branch stays</span>
          </>
        )}
      </Show>
      <Show when={topicDelete()}>
        {(topic) => (
          <>
            <strong>Delete the Topic {topic().display_name ?? topic().topic_id}</strong>
            <span class={styles.askDraftMeta}>Its worktrees and branches stay</span>
          </>
        )}
      </Show>
      <Show when={demote()}>
        {(demote) => (
          <>
            <strong>
              Remove the worktree of {demote().repo_path} in the Topic {demote().display_name ?? demote().topic_id}
            </strong>
            <span class={styles.askDraftMeta}>It stays in the Topic as a reference, and its branch stays</span>
          </>
        )}
      </Show>
      <Show when={removeProject()}>
        {(project) => (
          <>
            <strong>Delete the project {project().path} from disk</strong>
            <span class={styles.askDraftMeta}>Its worktrees and files go with it. This cannot be undone</span>
          </>
        )}
      </Show>
      <Show when={deleteChat()}>
        {(chat) => (
          <>
            <strong>Delete the chat {chat().display_name ?? chat().folder}</strong>
            <span class={styles.askDraftMeta}>
              Its conversation and the files it made go. This cannot be undone. Its artifacts stay in the Library
            </span>
          </>
        )}
      </Show>
      <Show when={deleteArtifact()}>
        {(artifact) => (
          <>
            <strong>Delete the artifact {artifact().display_name ?? artifact().id}</strong>
            <span class={styles.askDraftMeta}>Every version of it goes. This cannot be undone</span>
          </>
        )}
      </Show>
      <Show when={close()}>
        {(close) => (
          <>
            <strong>Close the chat {close().display_name ?? close().id}</strong>
            <span class={styles.askDraftMeta}>Its transcript stays, and it resumes from there</span>
          </>
        )}
      </Show>
      <Show when={props.approval.project}>{(project) => <span class={styles.askDraftMeta}>{project()}</span>}</Show>
    </div>
  );
}
