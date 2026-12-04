import { describe, it, expect } from "vite-plus/test";
// Read as text rather than with `node:fs`: this project ships no `@types/node`,
// and `?raw` is how the other source-inspecting test (revertGuard) does it.
import commandsSource from "./commands.ts?raw";
import catalogSource from "./settingsCatalog.ts?raw";
import slashSource from "./slashCatalog.ts?raw";
import { COMMANDS } from "./commands";
import { SETTINGS } from "./settingsCatalog";
import * as events from "./events";

const SOURCES = import.meta.glob<string>("../**/*.{ts,tsx}", { query: "?raw", import: "default", eager: true });

describe("the canonical command table", () => {
  it("has a unique id per command", () => {
    const ids = COMMANDS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("gives every key-carrying command a matcher and a scope", () => {
    // `keys` is what promotes a command into BINDINGS, and the dispatcher reads
    // `scope` and `match` off it. One without the others is a command that the
    // Cmd+/ sheet advertises a key for and nothing ever fires.
    for (const c of COMMANDS.filter((c) => c.keys)) {
      expect(c.match, `${c.id} lists keys but has no matcher`).toBeTypeOf("function");
      expect(c.scope, `${c.id} lists keys but has no scope`).toBeTruthy();
    }
  });

  it("opens a new chat on Cmd+N and a scratch buffer on Cmd+Shift+N", () => {
    const fired = (shiftKey: boolean) =>
      COMMANDS.find((c) =>
        c.match?.({
          code: "KeyN",
          key: shiftKey ? "N" : "n",
          metaKey: true,
          shiftKey,
          altKey: false,
          ctrlKey: false,
        } as KeyboardEvent),
      )?.id;
    expect(fired(false)).toBe("chat-new");
    expect(fired(true)).toBe("editor-new-scratch");
    expect(COMMANDS.find((c) => c.id === "chat-new")?.keys).toEqual(["⌘", "N"]);
    expect(COMMANDS.find((c) => c.id === "editor-new-scratch")?.keys).toEqual(["⌘", "⇧", "N"]);
  });

  it("has no two bindings that the same keystroke can fire", () => {
    // `dispatchHotkey` takes the FIRST binding whose `match` returns true, so a
    // second command answering the same keystroke is not a conflict anybody
    // sees: it is simply dead, while the sheet goes on printing its key. Probed
    // with synthetic events rather than by comparing the `keys` chips, because
    // the chips are display text and the matcher is the thing that fires.
    const bindings = COMMANDS.filter((c) => c.match && c.scope);
    const codes = [
      ...Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`),
      ...Array.from({ length: 9 }, (_, i) => `Digit${i + 1}`),
      "Slash",
      "Period",
      "Equal",
      "Minus",
      "Tab",
      "F12",
    ];
    const mods = [0, 1, 2, 3, 4, 5, 6, 7];
    for (const code of codes) {
      // `e.key` matters as much as `e.code`: half the matchers read one, half
      // the other, so both are set the way a real keydown would.
      const key = code.startsWith("Key")
        ? code.slice(3).toLowerCase()
        : code.startsWith("Digit")
          ? code.slice(5)
          : { Slash: "/", Period: ".", Equal: "=", Minus: "-", Tab: "Tab", F12: "F12" }[code]!;
      for (const m of mods) {
        const e = {
          code,
          key,
          metaKey: !!(m & 1),
          shiftKey: !!(m & 2),
          altKey: !!(m & 4),
          ctrlKey: false,
        } as KeyboardEvent;
        const hits = bindings.filter((c) => c.match!(e)).map((c) => c.id);
        expect(hits.length, `${code} with mods ${m} fires ${hits.join(" and ")}`).toBeLessThan(2);
      }
    }
  });

  it("gives every runnable palette command a run", () => {
    for (const c of COMMANDS.filter((c) => !c.hidden)) {
      expect(c.run, `${c.id} is offered in the palette but does nothing`).toBeTypeOf("function");
    }
  });

  it("only omits `run` for a terminal-scoped or composer-only command", () => {
    // The focused xterm owns the key, so there is no table-level action.
    // Anything else missing a `run` is an oversight.
    for (const c of COMMANDS.filter((c) => !c.run && !(c.hidden && c.slash))) {
      expect(c.scope, `${c.id} has no run and is not terminal-scoped`).toBe("terminal");
    }
  });

  it("never gives an editor command the global scope", () => {
    // The property that matters, and the reason the editor group was keyless to
    // begin with: `global` is dispatched through `dispatchHotkey`, which the
    // terminal calls too, so a global editor binding acts on a file nobody is
    // looking at while a terminal has focus. `window` does not have that
    // problem, which is what lets the language-server commands carry a chord
    // the shortcut sheet can print - a binding the library installs privately
    // is one nothing can tell the user about.
    for (const c of COMMANDS.filter((c) => c.group === "editor")) {
      expect(c.scope, `${c.id} is global; an editor action must not fire at a terminal`).not.toBe("global");
    }
  });

  it("leaves the chord to CodeMirror for every command CodeMirror already binds", () => {
    // These four are `defaultKeymap`'s, so a table-level binding would be a
    // second one firing on the same press. They are listed for discoverability
    // and reached by name only.
    for (const id of [
      "editor-expand-selection",
      "editor-shrink-selection",
      "editor-join-lines",
      "editor-split-selection",
      "editor-save",
    ]) {
      const c = COMMANDS.find((c) => c.id === id);
      if (!c) continue; // named by id so a rename shows up as a miss, not a pass
      if (c.scope !== "editor") expect(c.keys, `${id} carries a key CodeMirror already owns`).toBeUndefined();
    }
  });

  it("lists every selection command as a visible, file-gated row", () => {
    // Their chords are CM6's own, so they appear in no key sheet: the palette
    // row is the only place they are named. A hidden one would be unreachable
    // by name and undiscoverable by key at the same time.
    for (const id of [
      "editor-expand-selection",
      "editor-shrink-selection",
      "editor-join-lines",
      "editor-split-selection",
    ]) {
      const c = COMMANDS.find((c) => c.id === id);
      expect(c, `${id} is missing from the table`).toBeTruthy();
      expect(c?.hidden, `${id} is hidden, and has no key to be found by instead`).toBeFalsy();
      expect(c?.requires, `${id} acts on a buffer, so it needs one`).toContain("editorFile");
    }
  });

  it("imports nothing outside utils/events and the settings and slash catalogues", () => {
    // Load-bearing, not stylistic. `hotkeys.ts` derives BINDINGS from this table
    // and TerminalView imports `hotkeys.ts`, so an import added here lands in
    // the terminal's chunk. That is the whole reason every `run` emits an event
    // and `requires` is a tag rather than a store read.
    const imports = [...commandsSource.matchAll(/^import[\s\S]*?from\s+"([^"]+)";$/gm)].map((m) => m[1]);
    expect([...imports].sort()).toEqual(["./events", "./settingsCatalog", "./slashCatalog"]);
  });

  it("emits no event nothing listens for", () => {
    // A row whose listener was removed or never registered does nothing when
    // picked, and nothing else would notice.
    const heard = new Set(
      Object.entries(SOURCES)
        .filter(([path]) => !/\.(test|stories)\.tsx?$/.test(path))
        .flatMap(([, source]) =>
          [...source.matchAll(/\bon(?:Event)?(?:With)?(?:<[^>]*>)?\(\s*([A-Z][A-Z0-9_]*)\b/g)].map((m) => m[1]),
        ),
    );
    const emitted = [...commandsSource.matchAll(/\bemit(?:With)?(?:<[^>]*>)?\(\s*([A-Z][A-Z0-9_]*)/g)].map((m) => m[1]);
    expect(emitted.length).toBeGreaterThan(50);
    for (const constant of new Set(emitted)) {
      const value = (events as Record<string, unknown>)[constant];
      expect(typeof value, `${constant} is emitted but not exported by events.ts`).toBe("string");
      expect(heard.has(constant), `${constant} is emitted but nothing in src listens for it`).toBe(true);
    }
  });

  it("keeps the settings and slash catalogues free of anything that survives the bundler", () => {
    // The catalogue is admitted above on the terms its own header states: a list
    // of labels. An ordinary import added to it would reach the terminal's chunk
    // through this table, which is exactly what the rule above exists to stop, so
    // it is checked rather than trusted. `import type` is erased and costs
    // nothing.
    for (const source of [catalogSource, slashSource]) {
      const imports = [...source.matchAll(/^import\s+(type\s+)?[\s\S]*?from\s+"([^"]+)";$/gm)];
      const runtime = imports.filter((m) => !m[1]).map((m) => m[2]);
      expect(runtime).toEqual([]);
    }
  });
});

describe("the registry after the omnibox absorbed the two pickers", () => {
  it("keeps ⌘P and ⌘K as one entry and its alias", () => {
    // Two keys, because "which file" and "what can I run" are asked differently
    // often. One overlay, because they are the same list read two ways.
    const box = COMMANDS.find((c) => c.id === "omnibox")!;
    const alias = COMMANDS.find((c) => c.id === "command-palette")!;
    expect(box.keys).toEqual(["⌘", "P"]);
    expect(alias.keys).toEqual(["⌘", "K"]);
    // Neither lists itself: opening the box is what you already did.
    expect(box.hidden).toBe(true);
    expect(alias.hidden).toBe(true);
  });
});

describe("the Preferences commands", () => {
  const prefs = COMMANDS.filter((c) => c.id.startsWith("prefs:"));

  it("offers one per setting and one per value of a one-of setting, and nothing the catalogue does not name", () => {
    // The registration a later phase forgets. A setting wired to a feature but
    // missing from the catalogue is unreachable by name, which reads as the
    // feature being absent rather than as the row being missing.
    expect(prefs.map((c) => c.id).sort()).toEqual(
      SETTINGS.flatMap((s) => [`prefs:${s.id}`, ...(s.options ?? []).map((o) => `prefs:${s.id}:${o.value}`)]).sort(),
    );
  });

  it("names every one after its setting, under one prefix", () => {
    // The prefix is what keeps thirty rows out of the way of the twenty that are
    // actions: they surface only once you type towards one.
    for (const s of SETTINGS) {
      const c = prefs.find((c) => c.id === `prefs:${s.id}`)!;
      expect(c.label).toBe(`Preferences: ${s.label}`);
      expect(c.sub, `${s.id} does not say which section it lives in`).toBeTruthy();
    }
  });

  it("carries no key, so none of them can shadow a real binding", () => {
    for (const c of prefs) expect(c.keys, `${c.id} carries a key`).toBeUndefined();
  });

  it("gates nothing on a tab being open", () => {
    // A preference is not an action on a buffer: "no file open" is a refusal
    // that would make Settings unreachable from the palette in an empty window.
    for (const c of prefs) expect(c.requires, `${c.id} is refused without a tab`).toBeUndefined();
  });
});

describe("the rerun-task binding", () => {
  const rerun = COMMANDS.find((c) => c.id === "rerun-last-task")!;

  it("fires on ⌘⇧B, which nothing else answers", () => {
    // ⌘B is the sidebar toggle and refuses Shift, so the pair is a real pair;
    // the table-wide duplicate probe above is what keeps it one.
    const press = (mods: Partial<KeyboardEvent>) =>
      rerun.match!({
        key: "b",
        code: "KeyB",
        metaKey: false,
        shiftKey: false,
        altKey: false,
        ctrlKey: false,
        ...mods,
      } as KeyboardEvent);
    expect(press({ metaKey: true, shiftKey: true })).toBe(true);
    expect(press({ metaKey: true })).toBe(false);
  });

  it("survives terminal focus, unlike the omnibox", () => {
    // ⌘P is window-scoped so it cannot steal a key from a program running in the
    // terminal. Re-running the build while reading the last one's output is
    // exactly the case that argument does not cover.
    expect(rerun.scope).toBe("global");
  });
});
