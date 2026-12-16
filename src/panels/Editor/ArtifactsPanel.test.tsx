import { describe, it, expect, vi, beforeEach } from "vite-plus/test";
import { render, screen, waitFor, fireEvent } from "../../test/harness";
import { pointerClick } from "../../test/menus";
import type { ConfirmOpts } from "../../components/Dialogs/ConfirmDialog";
import type { ArtifactScope, ListedArtifact } from "./artifactStore";

const ROOT = "/cfg/chats/c1";

const bridge = vi.hoisted(() => ({
  calls: [] as { cmd: string; args: Record<string, unknown> }[],
  answer: { made: [] as unknown[], added: [] as unknown[] },
  reply: null as (() => Promise<unknown>) | null,
  stored: [] as unknown[],
  config: null as (() => Promise<unknown>) | null,
  listeners: {} as Record<string, ((e: { payload: unknown }) => void)[]>,
}));

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: Record<string, unknown>) => {
    bridge.calls.push({ cmd, args: args ?? {} });
    if (cmd === "chat_artifacts") return bridge.reply ? bridge.reply() : Promise.resolve(bridge.answer);
    if (cmd === "artifact_list") return Promise.resolve(bridge.stored);
    if (cmd === "get_config") return bridge.config ? bridge.config() : Promise.resolve({ spaces: [] });
    return Promise.resolve(null);
  },
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: (name: string, fn: (e: { payload: unknown }) => void) => {
    (bridge.listeners[name] ??= []).push(fn);
    return Promise.resolve(() => {});
  },
}));

const { default: ArtifactsPanel } = await import("./ArtifactsPanel");
const { onWith, OPEN_IN_EDITOR, NAVIGATE } = await import("../../utils/events");
const { syntheticId } = await import("../../utils/syntheticTabs");

const HOME: ArtifactScope = { kind: "home" };

function panel(over: { chatId?: string | null; sessionId?: string | null; library?: ArtifactScope } = {}) {
  const asked = {
    text: vi.fn(async (_title: string, _initial?: string): Promise<string | null> => null),
    confirm: vi.fn(async (_opts: ConfirmOpts) => false),
  };
  const view = render(() => (
    <ArtifactsPanel
      chatId={over.chatId === undefined ? "c1" : over.chatId}
      sessionId={over.sessionId ?? null}
      library={over.library ?? HOME}
      root={ROOT}
      askText={asked.text}
      askConfirm={asked.confirm}
    />
  ));
  return { ...view, asked };
}

function stored(id: string, over: Partial<ListedArtifact> = {}): ListedArtifact {
  return {
    id,
    title: id,
    kind: "html",
    scope: HOME,
    source: { chat: null, session: null, branch: null, agent: null, model: null },
    created: 1,
    versions: [{ n: 1, at: 1, prompt: null }],
    live: true,
    ...over,
  };
}

const called = (cmd: string) => bridge.calls.filter((c) => c.cmd === cmd);

const file = (path: string, size: number) => ({ path, name: path.split("/").pop(), size, modified: 1 });
const lists = () => bridge.calls.filter((c) => c.cmd === "chat_artifacts").length;

beforeEach(() => {
  bridge.calls.length = 0;
  bridge.listeners = {};
  bridge.answer = { made: [], added: [] };
  bridge.reply = null;
  bridge.stored = [];
  bridge.config = null;
});

function hold() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise((yes) => (resolve = yes));
  return { promise, resolve };
}

describe("ArtifactsPanel", () => {
  it("lists what the chat made and what was added, and opens a row as a file tab", async () => {
    bridge.answer = {
      made: [file(`${ROOT}/plan.md`, 1200), file(`${ROOT}/rows.csv`, 2_200_000)],
      added: [file("/cfg/attachments/h1/brief.pdf", 30)],
    };
    panel();
    const made = await screen.findByRole("list", { name: "Made in this chat" });
    expect(made.textContent).toContain("plan.md");
    expect(made.textContent).toContain("Markdown · 1.2 KB");
    expect(made.textContent).toContain("CSV · 2.1 MB");
    expect(screen.getByRole("list", { name: "Added by you" }).textContent).toContain("brief.pdf");

    const opened: string[] = [];
    const off = onWith<{ path: string }>(OPEN_IN_EDITOR, ({ path }) => opened.push(path));
    fireEvent.click(screen.getByText("plan.md"));
    off();
    expect(opened).toEqual([`${ROOT}/plan.md`]);
  });

  it("re-lists when the chat's folder changes, and only then", async () => {
    panel();
    await screen.findByText("Nothing here yet");
    await waitFor(() => expect(bridge.listeners["fs://changed"]?.length).toBe(1));
    const before = lists();

    const fire = (root: string) => bridge.listeners["fs://changed"][0]({ payload: { root, paths: [`${root}/x`] } });
    fire("/w/api");
    bridge.answer = { made: [file(`${ROOT}/notes.txt`, 5)], added: [] };
    fire(ROOT);
    await screen.findByText("notes.txt");
    expect(lists()).toBe(before + 1);
  });

  it("says nothing is here while the first list is read, then lists it", async () => {
    const first = hold();
    bridge.reply = () => first.promise;
    const { container } = panel();
    expect(await screen.findByText("Nothing here yet")).toBeTruthy();
    expect(container.querySelector("[data-artifacts]")?.textContent).toContain("Artifacts0");

    first.resolve({ made: [file(`${ROOT}/plan.md`, 10)], added: [] });
    expect(await screen.findByText("plan.md")).toBeTruthy();
    expect(screen.queryByText("Nothing here yet")).toBeNull();
  });

  it("keeps the rows and the count while a folder change is listed again", async () => {
    bridge.answer = { made: [file(`${ROOT}/plan.md`, 10)], added: [] };
    const { container } = panel();
    await screen.findByText("plan.md");
    await waitFor(() => expect(bridge.listeners["fs://changed"]?.length).toBe(1));
    const before = lists();

    const again = hold();
    bridge.reply = () => again.promise;
    bridge.listeners["fs://changed"][0]({ payload: { root: ROOT, paths: [`${ROOT}/x`] } });
    await waitFor(() => expect(lists()).toBe(before + 1));
    expect(screen.getByText("plan.md")).toBeTruthy();
    expect(container.querySelector("[data-artifacts]")?.textContent).toContain("Artifacts1");

    again.resolve({ made: [file(`${ROOT}/plan.md`, 10), file(`${ROOT}/notes.txt`, 5)], added: [] });
    expect(await screen.findByText("notes.txt")).toBeTruthy();
    expect(container.querySelector("[data-artifacts]")?.textContent).toContain("Artifacts2");
  });

  it("says the list could not be read instead of claiming nothing is here, and tries again", async () => {
    const first = hold();
    bridge.reply = () => first.promise.then(() => Promise.reject("folder is gone"));
    panel();
    await waitFor(() => expect(called("get_config").length).toBe(1));
    await new Promise((settle) => setTimeout(settle));
    first.resolve(null);
    expect(await screen.findByText("The artifacts could not be listed")).toBeTruthy();
    expect(screen.getByText("folder is gone")).toBeTruthy();
    expect(screen.queryByText("Nothing here yet")).toBeNull();

    bridge.reply = null;
    bridge.answer = { made: [file(`${ROOT}/plan.md`, 10)], added: [] };
    fireEvent.click(screen.getByText("Try again"));
    expect(await screen.findByText("plan.md")).toBeTruthy();
  });

  it("groups this chat's artifacts, the Library and, once the config has answered, what removed places left", async () => {
    bridge.answer = { made: [file(`${ROOT}/plan.md`, 10)], added: [file("/cfg/attachments/h1/brief.pdf", 30)] };
    bridge.stored = [
      stored("mine", { title: "Mine", source: { chat: "c1", session: null, branch: null, agent: null, model: null } }),
      stored("home", { title: "Home chart" }),
      stored("gone-space", { title: "Left behind", scope: { kind: "space", name: "Gone" } }),
      stored("gone-project", { title: "Old repo notes", scope: { kind: "project", path: "/p/gone" } }),
      stored("work", { title: "Work report", scope: { kind: "space", name: "Work" } }),
    ];
    const config = hold();
    bridge.config = () => config.promise;
    panel();

    expect((await screen.findByRole("list", { name: "This chat" })).textContent).toContain("Mine");
    const library = screen.getByRole("list", { name: "Library" });
    expect(library.textContent).toContain("Home chart");
    expect(library.textContent).not.toContain("Mine");
    expect(screen.getByRole("list", { name: "Made in this chat" }).textContent).toContain("plan.md");
    expect(screen.getByRole("list", { name: "Added by you" }).textContent).toContain("brief.pdf");
    expect(screen.queryByRole("list", { name: "From removed spaces and projects" })).toBeNull();

    config.resolve({ spaces: [{ name: "Work", projects: [] }] });
    const orphans = await screen.findByRole("list", { name: "From removed spaces and projects" });
    expect(orphans.textContent).toContain("Left behind");
    expect(orphans.textContent).toContain("Old repo notes");
    expect(orphans.textContent).not.toContain("Work report");
  });

  it("lists a project session's artifacts and its project's Library, with nothing from removed places", async () => {
    const project: ArtifactScope = { kind: "project", path: "/p/api" };
    bridge.stored = [
      stored("ran", {
        title: "Run notes",
        scope: project,
        source: { chat: null, session: "s1", branch: "main", agent: null, model: null },
      }),
      stored("other", { title: "Older report", scope: project }),
      stored("gone", { title: "Left behind", scope: { kind: "space", name: "Gone" } }),
    ];
    panel({ chatId: null, sessionId: "s1", library: project });

    expect((await screen.findByRole("list", { name: "This session" })).textContent).toContain("Run notes");
    expect(screen.getByRole("list", { name: "Library" }).textContent).toContain("Older report");
    await waitFor(() => expect(called("get_config").length).toBe(1));
    expect(screen.queryByText("Left behind")).toBeNull();
    expect(called("chat_artifacts")).toEqual([]);
  });

  it("opens a version by its prompt, renames and deletes through Tori's dialogs", async () => {
    bridge.stored = [
      stored("a1", {
        title: "Chart",
        versions: [
          { n: 1, at: 1, prompt: "make a chart of sales" },
          { n: 2, at: 2, prompt: "make it bigger" },
        ],
      }),
    ];
    const { asked } = panel();
    await screen.findByText("Chart");
    expect(screen.getByRole("list", { name: "Library" }).textContent).toContain("2 versions");

    const opened: string[] = [];
    const off = onWith<{ path: string }>(OPEN_IN_EDITOR, ({ path }) => opened.push(path));
    pointerClick(screen.getByLabelText("Chart actions"));
    await screen.findByRole("menu");
    expect(screen.getAllByRole("menuitem").map((r) => r.textContent)).toEqual([
      "v2: make it bigger",
      "v1: make a chart of sales",
      "Rename",
      "Delete",
    ]);
    pointerClick(screen.getByRole("menuitem", { name: "v1: make a chart of sales" }));
    off();
    expect(opened).toEqual([syntheticId("artifact", ROOT, "a1@1")]);

    asked.text.mockResolvedValueOnce("Sales chart");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    pointerClick(screen.getByLabelText("Chart actions"));
    pointerClick(await screen.findByRole("menuitem", { name: "Rename" }));
    await waitFor(() =>
      expect(called("artifact_rename").map((c) => c.args)).toEqual([{ id: "a1", title: "Sales chart" }]),
    );
    expect(asked.text).toHaveBeenCalledWith("Rename artifact", "Chart");

    asked.confirm.mockResolvedValueOnce(true);
    const lists = called("artifact_list").length;
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    pointerClick(screen.getByLabelText("Chart actions"));
    pointerClick(await screen.findByRole("menuitem", { name: "Delete" }));
    await waitFor(() => expect(called("artifact_delete").map((c) => c.args)).toEqual([{ id: "a1" }]));
    expect(asked.confirm.mock.calls[0][0]).toMatchObject({ danger: true, confirmLabel: "Delete" });
    await waitFor(() => expect(called("artifact_list").length).toBe(lists + 1));
  });

  it("links a live source back and names a gone one from its snapshot", async () => {
    const project: ArtifactScope = { kind: "project", path: "/p/api" };
    const source = { chat: null, branch: "main", agent: "claude", model: "opus" };
    bridge.stored = [
      stored("live", { title: "Live one", scope: project, source: { ...source, session: "s9" }, live: true }),
      stored("dead", { title: "Dead one", scope: project, source: { ...source, session: "s8" }, live: false }),
    ];
    panel({ chatId: null, sessionId: "s1", library: project });
    await screen.findByText("Live one");

    const went: unknown[] = [];
    const off = onWith(NAVIGATE, (t) => went.push(t));
    fireEvent.click(screen.getByRole("button", { name: "From claude \u00b7 opus \u00b7 main" }));
    off();
    expect(went).toEqual([{ session: "s9", folder: "/p/api" }]);

    expect(screen.getByText("claude \u00b7 opus \u00b7 main, source deleted").tagName).toBe("SPAN");
  });
});
