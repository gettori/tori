import { describe, it, expect, vi } from "vite-plus/test";
import { render, screen } from "../../test/harness";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: { settings?: unknown }) => {
    if (cmd === "set_settings") return Promise.resolve(args.settings);
    if (cmd === "inspect_folder") return Promise.resolve({ name: "web", layout: { kind: "plain" } });
    return Promise.resolve(null);
  },
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}), emit: () => Promise.resolve() }));

const { default: MoveToSpaceDialog } = await import("./MoveToSpaceDialog");
const { saveSettings, settings } = await import("../../panels/Settings/settingsStore");
const { setSpaceDirs } = await import("../../utils/spaceDirs");

const row = (agent: string) => [{ agent, profile: "default" }];

async function open(rules: Record<string, { agent: string; profile: string }[]>) {
  setSpaceDirs([
    { name: "design", path: "/base/design" },
    { name: "ops", path: "/base/ops" },
  ]);
  await saveSettings({ ...settings, projectAgents: rules });
  render(() => (
    <MoveToSpaceDialog
      name="web"
      path="/base/design/web"
      base="/base"
      home="/home/me"
      spaces={["ops"]}
      countRunning={() => Promise.resolve(0)}
      onMoved={() => {}}
      onCancel={() => {}}
    />
  ));
  await screen.findByDisplayValue("web");
}

describe("moving a project to another space", () => {
  it("says what its allowed agents become when the spaces' rules differ", async () => {
    await open({ "/base/design": row("claude"), "/base/ops": row("codex") });
    expect(screen.getByText("Allowed agents change: Claude now, Codex in ops.")).toBeTruthy();
  });

  it("says nothing when both spaces allow the same agents", async () => {
    await open({ "/base/design": row("claude"), "/base/ops": row("claude") });
    expect(screen.queryByText(/Allowed agents change/)).toBeNull();
  });

  it("says nothing for a project with a rule of its own, which moves with it", async () => {
    await open({ "/base/design": row("claude"), "/base/ops": row("codex"), "/base/design/web": row("gemini") });
    expect(screen.queryByText(/Allowed agents change/)).toBeNull();
  });
});
