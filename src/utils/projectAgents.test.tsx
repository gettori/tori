import { describe, it, expect, vi } from "vite-plus/test";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: { settings?: unknown }) => Promise.resolve(cmd === "set_settings" ? args.settings : null),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}), emit: () => Promise.resolve() }));

const { agentRefusal, allowedRows } = await import("./projectAgents");
const { setSpaceDirs } = await import("./spaceDirs");
const chats = await import("./chats");
const { noteTopics } = await import("./topics");
const { saveSettings, settings } = await import("../panels/Settings/settingsStore");

describe("agentRefusal in a Topic's home folder", () => {
  it("applies every member's rule and names the member that refuses", async () => {
    await saveSettings({
      ...settings,
      projectAgents: {
        "/w/api": [{ agent: "claude", profile: "default" }],
        "/w/web": [{ agent: "codex", profile: "default" }],
      },
    });
    const member = (repoPath: string, order: number) => ({
      repoPath,
      displayName: repoPath.split("/").pop()!,
      worktreePath: `${repoPath}/.tori/worktrees/x`,
      state: { kind: "present" as const },
      order,
    });
    noteTopics([
      {
        id: "x",
        name: "X",
        branch: "x",
        createdAt: 1,
        home: "/cfg/topics/x",
        members: [member("/w/api", 0), member("/w/web", 1)],
      },
    ]);

    const refused = agentRefusal("/cfg/topics/x", "claude", "default");
    expect(refused).toMatch(/not allowed in web, only in api$/);
    expect(agentRefusal("/w/api/.tori/worktrees/x", "claude", "default")).toBeNull();
  });
});

describe("a space's rule", () => {
  const rows = (folder: string) => allowedRows(folder)?.map((r) => r.agent) ?? null;
  const member = (repoPath: string) => ({
    repoPath,
    displayName: repoPath.split("/").pop()!,
    worktreePath: `${repoPath}/.tori/worktrees/y`,
    state: { kind: "present" as const },
    order: 0,
  });

  async function given() {
    await saveSettings({
      ...settings,
      projectAgents: {
        "/base/design": [{ agent: "claude", profile: "default" }],
        "/base/design/web": [{ agent: "codex", profile: "default" }],
      },
    });
    setSpaceDirs([{ name: "design", path: "/base/design" }]);
    vi.spyOn(chats, "chatsRoot").mockReturnValue("/cfg/chats");
  }

  it("governs a project with no rule of its own, and a project's own rule replaces it", async () => {
    await given();
    expect(rows("/base/design/app/src")).toEqual(["claude"]);
    expect(rows("/base/design/web")).toEqual(["codex"]);
    expect(agentRefusal("/base/design/app", "codex", "default")).toMatch(/not allowed in the design space$/);
    expect(agentRefusal("/base/design/web", "claude", "default")).toMatch(/not allowed in this project$/);
  });

  it("governs the space's chats and leaves Home's alone", async () => {
    await given();
    expect(agentRefusal("/cfg/chats/design/abc", "codex", "default")).toMatch(/not allowed in the design space$/);
    expect(agentRefusal("/cfg/chats/design/abc", "claude", "default")).toBeNull();
    expect(rows("/cfg/chats/.home/abc")).toBeNull();
  });

  it("reaches a Topic through an inheriting member, and a memberless Topic directly", async () => {
    await given();
    noteTopics([
      {
        id: "y",
        name: "Y",
        branch: "y",
        createdAt: 1,
        home: "/cfg/topics/y",
        space: "design",
        members: [member("/base/design/app")],
      },
      { id: "z", name: "Z", branch: "z", createdAt: 1, home: "/cfg/topics/z", space: "design", members: [] },
    ]);
    expect(agentRefusal("/cfg/topics/y", "codex", "default")).toMatch(/not allowed in app$/);
    expect(agentRefusal("/cfg/topics/z", "codex", "default")).toMatch(/not allowed in the design space$/);
  });
});
