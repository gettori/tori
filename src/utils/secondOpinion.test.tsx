import { describe, it, expect, vi } from "vite-plus/test";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: { settings?: unknown }) =>
    Promise.resolve(
      cmd === "set_settings" ? args.settings : cmd === "second_opinion_reviewers" ? ["claude", "codex"] : null,
    ),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}), emit: () => Promise.resolve() }));
vi.mock("./agentEnabled", () => ({
  enabledChatAgents: () => [{ id: "claude" }, { id: "codex" }],
}));

const { reviewerFor } = await import("./secondOpinion");
const { setSpaceDirs } = await import("./spaceDirs");
const { saveSettings, settings } = await import("../panels/Settings/settingsStore");

describe("who gives a second opinion under a space's rule", () => {
  it("skips a reviewer the space leaves out, and says why a stored one cannot run", async () => {
    setSpaceDirs([{ name: "design", path: "/base/design" }]);
    await saveSettings({
      ...settings,
      projectAgents: { "/base/design": [{ agent: "claude", profile: "default" }] },
    });
    expect(await reviewerFor("/base/design/app", "gemini")).toEqual({ agent: "claude", profile: "default" });
    expect(await reviewerFor("/base/design/app", "claude")).toHaveProperty("reason");

    await saveSettings({ ...settings, secondOpinion: { "/base/design/app": { agent: "codex", profile: "default" } } });
    const stored = await reviewerFor("/base/design/app", "claude");
    expect("reason" in stored && stored.reason).toMatch(/not allowed in the design space, so it can't give/);
  });
});
