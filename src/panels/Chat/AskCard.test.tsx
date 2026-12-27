import { describe, it, expect, vi, beforeEach } from "vite-plus/test";
import { render, screen, fireEvent, waitFor } from "../../test/harness";

const invokes: { cmd: string; args: Record<string, unknown> }[] = [];

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: Record<string, unknown> = {}) => {
    invokes.push({ cmd, args });
    return Promise.resolve(true);
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: () => Promise.resolve(() => {}),
  emit: () => Promise.resolve(),
}));

import AskCard from "./AskCard";
import type { AskApproval, SocketAsk } from "../../utils/socketAsks";

const approvalAsk = (approval: AskApproval): SocketAsk => ({
  id: "ask-1",
  session: "worker",
  question: "Post this?",
  options: ["Approve", "Reject"],
  approval,
  shown_in: ["worker", "autopilot"],
});

beforeEach(() => {
  invokes.length = 0;
});

describe("an approval card", () => {
  it("shows the pull request it would open", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.create",
          head: "203-gate",
          base: "main",
          title: "Gate outward actions",
          body: "Closes the gap.",
          draft: true,
          head_sha: "abc123",
        })}
      />
    ));
    expect(screen.getByText("Gate outward actions")).toBeTruthy();
    expect(screen.getByText(/203-gate at abc123 into main, as a draft/)).toBeTruthy();
    expect(screen.getByText("Closes the gap.")).toBeTruthy();
    expect(screen.getByText("/work/repo")).toBeTruthy();
  });

  it("shows the review verdict, body and every line comment", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          project: "/work/repo",
          action: "review.submit",
          number: 42,
          event: "requestChanges",
          body: "Two things.",
          comments: [
            { path: "src/a.rs", line: 7, side: "RIGHT", startLine: null, startSide: null, body: "Name this." },
            { path: "src/b.rs", line: 18, side: "LEFT", startLine: 12, startSide: "LEFT", body: "Why drop these?" },
          ],
          head_sha: "abc123",
        })}
      />
    ));
    expect(screen.getByText("Request changes on pull request 42")).toBeTruthy();
    expect(screen.getByText("at abc123")).toBeTruthy();
    expect(screen.getByText("Two things.")).toBeTruthy();
    expect(screen.getByText("src/a.rs:7")).toBeTruthy();
    expect(screen.getByText("src/b.rs:12-18 (base)")).toBeTruthy();
    expect(screen.getByText("Name this.")).toBeTruthy();
  });

  it("shows the merge, its method and the head it pins", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.merge",
          number: 42,
          method: "squash",
          head_sha: "abc123",
        })}
      />
    ));
    expect(screen.getByText("Merge pull request 42")).toBeTruthy();
    expect(screen.getByText("squash at abc123")).toBeTruthy();
  });

  it("names the asking session when mirrored into another panel", () => {
    render(() => (
      <AskCard
        here="autopilot"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.merge",
          number: 42,
          method: "squash",
          head_sha: "abc123",
        })}
      />
    ));
    expect(screen.getByText(/worker asks:/)).toBeTruthy();
  });

  it("shows a push's commit and the branch it lands on", () => {
    render(() => (
      <AskCard
        here="autopilot"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.push",
          number: 42,
          head: "42-fix",
          head_sha: "def456",
        })}
      />
    ));
    expect(screen.getByText("Push to pull request 42")).toBeTruthy();
    expect(screen.getByText("def456 onto 42-fix")).toBeTruthy();
  });

  it("shows the thread a reply goes on and the reply", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.thread.reply",
          number: 42,
          thread_id: "PRRT_1",
          path: "src/a.ts",
          line: 12,
          body: "Fixed in the next push",
        })}
      />
    ));
    expect(screen.getByText("Reply on pull request 42")).toBeTruthy();
    expect(screen.getByText("src/a.ts:12")).toBeTruthy();
    expect(screen.getByText("Fixed in the next push")).toBeTruthy();
  });

  it("shows the thread a resolve closes, outdated when it has no line", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.thread.resolve",
          number: 42,
          thread_id: "PRRT_2",
          path: "src/b.ts",
          line: null,
          resolved: true,
        })}
      />
    ));
    expect(screen.getByText("Resolve a thread on pull request 42")).toBeTruthy();
    expect(screen.getByText("src/b.ts (outdated)")).toBeTruthy();
  });

  it("shows a line comment's place, commit and body", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.comment",
          number: 42,
          commit_id: "abc123",
          comment: { path: "src/c.ts", line: 8, side: "RIGHT", startLine: null, startSide: null, body: "Why here?" },
        })}
      />
    ));
    expect(screen.getByText("Comment on pull request 42")).toBeTruthy();
    expect(screen.getByText("src/c.ts:8 at abc123")).toBeTruthy();
    expect(screen.getByText("Why here?")).toBeTruthy();
  });

  it("names the pull request a branch update or a reopen acts on", () => {
    render(() => (
      <>
        <AskCard here="worker" ask={approvalAsk({ project: "/work/repo", action: "pr.update_branch", number: 42 })} />
        <AskCard here="worker" ask={approvalAsk({ project: "/work/repo", action: "pr.reopen", number: 7 })} />
      </>
    ));
    expect(screen.getByText("Update the branch of pull request 42")).toBeTruthy();
    expect(screen.getByText("Reopen pull request 7")).toBeTruthy();
  });

  it("shows the worktree a removal would take, with no project line", () => {
    const { container } = render(() => (
      <AskCard here="worker" ask={approvalAsk({ action: "worktree.remove", folder: "/work/repo-wt" })} />
    ));
    expect(screen.getByText("Remove the worktree /work/repo-wt")).toBeTruthy();
    expect(screen.getByText("Its branch stays")).toBeTruthy();
    expect(container.textContent).not.toContain("undefined");
  });

  it("names the Topic a delete would drop", () => {
    render(() => (
      <AskCard here="worker" ask={approvalAsk({ action: "topic.delete", topic_id: "t-1", display_name: "Billing" })} />
    ));
    expect(screen.getByText("Delete the Topic Billing")).toBeTruthy();
    expect(screen.getByText("Its worktrees and branches stay")).toBeTruthy();
  });

  it("names the member and the Topic a demote would take the worktree from", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          action: "topic.member.demote",
          topic_id: "t-1",
          repo_path: "/r/api",
          display_name: "Billing",
        })}
      />
    ));
    expect(screen.getByText("Remove the worktree of /r/api in the Topic Billing")).toBeTruthy();
    expect(screen.getByText("It stays in the Topic as a reference, and its branch stays")).toBeTruthy();
  });

  it("names the project a remove would delete from disk", () => {
    render(() => <AskCard here="worker" ask={approvalAsk({ action: "project.remove", path: "/work/app" })} />);
    expect(screen.getByText("Delete the project /work/app from disk")).toBeTruthy();
    expect(screen.getByText("Its worktrees and files go with it. This cannot be undone")).toBeTruthy();
  });

  it("names the folder chat a delete would drop", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({ action: "chat.delete", folder: "/c/.home/c9", display_name: "Trip notes" })}
      />
    ));
    expect(screen.getByText("Delete the chat Trip notes")).toBeTruthy();
  });

  it("names the artifact a delete would drop", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({ action: "artifact.delete", id: "a1", display_name: "Release notes" })}
      />
    ));
    expect(screen.getByText("Delete the artifact Release notes")).toBeTruthy();
  });

  it("names the file a local history restore writes over", () => {
    render(() => <AskCard here="worker" ask={approvalAsk({ action: "history.restore", path: "/w/a.ts", ts: 0 })} />);
    expect(screen.getByText(`Put back /w/a.ts as saved ${new Date(0).toLocaleString()}`)).toBeTruthy();
  });

  it("names the worktree a backstop restore puts back", () => {
    render(() => <AskCard here="worker" ask={approvalAsk({ action: "backstop.restore", worktree: "/w", ts: 60 })} />);
    expect(screen.getByText(`Put /w back to its backup from ${new Date(60_000).toLocaleString()}`)).toBeTruthy();
  });

  it("names the rescue copy and the repo it comes back in", () => {
    render(() => <AskCard here="worker" ask={approvalAsk({ action: "rescue.restore", repo: "/r", id: "k-1" })} />);
    expect(screen.getByText("Restore the rescue copy k-1")).toBeTruthy();
    expect(screen.getByText("It comes back as a new worktree of /r")).toBeTruthy();
  });

  it("shows the waiting message an accept delivers and says when it links", () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          action: "chat.request.accept",
          session: "s-2",
          id: "q1",
          link: true,
          display_name: "Planner: can you take the API half?",
        })}
      />
    ));
    expect(screen.getByText("Deliver a waiting message to s-2 and link the two chats")).toBeTruthy();
    expect(screen.getByText("Planner: can you take the API half?")).toBeTruthy();
  });

  it("names the message a discard drops and the chats an unlink parts", () => {
    render(() => (
      <>
        <AskCard here="worker" ask={approvalAsk({ action: "chat.request.discard", session: "s-2", id: "q1" })} />
        <AskCard
          here="worker"
          ask={approvalAsk({ action: "session.unlink", a: "s-1", b: "s-2", display_name: "Planner and Builder" })}
        />
      </>
    ));
    expect(screen.getByText("Discard a waiting message to s-2")).toBeTruthy();
    expect(screen.getByText("Unlink Planner and Builder")).toBeTruthy();
  });

  it("names the project a layout convert moves", () => {
    render(() => <AskCard here="worker" ask={approvalAsk({ action: "layout.convert", project: "/work/app" })} />);
    expect(screen.getByText("Convert /work/app to the worktree layout")).toBeTruthy();
  });

  it("names the chat a close would end, falling back to its id", () => {
    render(() => <AskCard here="worker" ask={approvalAsk({ action: "session.close", id: "s-9" })} />);
    expect(screen.getByText("Close the chat s-9")).toBeTruthy();
  });

  it("still answers with the option picked", async () => {
    render(() => (
      <AskCard
        here="worker"
        ask={approvalAsk({
          project: "/work/repo",
          action: "pr.merge",
          number: 42,
          method: "squash",
          head_sha: "abc123",
        })}
      />
    ));
    fireEvent.click(screen.getByText("Approve"));
    await waitFor(() =>
      expect(invokes).toContainEqual({ cmd: "rpc_ask_answer", args: { id: "ask-1", answer: "Approve" } }),
    );
  });
});
