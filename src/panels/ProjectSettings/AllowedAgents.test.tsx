import { describe, it, expect, vi } from "vite-plus/test";
import { fireEvent, render, screen } from "../../test/harness";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (cmd: string, args: { settings?: unknown }) => Promise.resolve(cmd === "set_settings" ? args.settings : null),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: () => Promise.resolve(() => {}), emit: () => Promise.resolve() }));
vi.mock("../../utils/agentEnabled", () => ({
  enabledChatAgents: () => [
    { id: "claude", label: "Claude" },
    { id: "codex", label: "Codex" },
  ],
}));

const { default: AllowedAgents } = await import("./AllowedAgents");
const { saveSettings, settings } = await import("../Settings/settingsStore");
const { setSpaceDirs } = await import("../../utils/spaceDirs");
const { spaceRuleOver } = await import("../../utils/projectAgents");

describe("a space's allowed agents", () => {
  it("saves the ticked rows at the space's folder, and Every clears them", async () => {
    await saveSettings({ ...settings, projectAgents: {} });
    render(() => <AllowedAgents path="/base/design" scope="space" />);

    fireEvent.click(screen.getByRole("button", { name: "Only selected" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Codex" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() =>
      expect(settings.projectAgents?.["/base/design"]).toEqual([{ agent: "codex", profile: "default" }]),
    );

    fireEvent.click(screen.getByRole("button", { name: "Every agent" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(settings.projectAgents?.["/base/design"]).toBeUndefined());
  });
});

describe("a project in a space with a rule", () => {
  it("reads Same as space and names what it follows, while Only selected offers every agent", async () => {
    setSpaceDirs([{ name: "design", path: "/base/design" }]);
    await saveSettings({ ...settings, projectAgents: { "/base/design": [{ agent: "codex", profile: "default" }] } });
    render(() => <AllowedAgents path="/base/design/web" inherited={spaceRuleOver("/base/design/web")} />);

    expect(screen.getByRole("button", { name: "Same as space" })).toBeTruthy();
    expect(screen.getByText("Follows the design space: Codex.")).toBeTruthy();
    expect(screen.getByText("Same as the design space")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Only selected" }));
    expect(screen.getByRole("checkbox", { name: "Claude" })).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Codex" })).toBeTruthy();
  });

  it("reads Every agent outside a space with a rule", async () => {
    await saveSettings({ ...settings, projectAgents: {} });
    render(() => <AllowedAgents path="/base/design/web" inherited={spaceRuleOver("/base/design/web")} />);
    expect(screen.getByRole("button", { name: "Every agent" })).toBeTruthy();
  });
});
