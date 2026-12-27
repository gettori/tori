---
summary: a daemon row needing the app calls screen.request; webview-only work goes out as an event and waits on a reply command
status: current
updated: 2026-12-27
source: "gettori/tickets#110 on branch agent-mcp-tools, plan \"Agents: everything Tori does, as tori MCP tools\"; src-tauri/src/rpc/daemon.rs (DaemonScreen, SCREEN_WAIT, PACK_WAIT, LAYOUT_WAIT); src-tauri/src/rpc/mod.rs (screen closure, layout_in_sidebar, LAYOUT_REPLIES, layout_reply)"
---

# The daemon asks the window

The socket is served by `tori daemon`, but some work only the app can do: starting a worktree's run command, installing a pack with the app's LSP state, converting a layout while the editor's state moves with it. A daemon row reaches that work with `self.screen.request(method, params)`, and refuses with the window's error when no window is attached.

## How it works

- **The request.** `DaemonScreen` in `rpc/daemon.rs` sends the method to the attached app. The app's `screen()` closure in `rpc/mod.rs` matches the method name and runs it on a spawned thread, so a slow arm never blocks the next request.
- **Waits per method.** `SCREEN_WAIT` (10s) by default. `packs.*` get `PACK_WAIT` (180s), since a download and an unpack outlast ten seconds. `layout.*` get the app's `LAYOUT_WAIT` plus 20s, so the daemon never gives up before the app's own wait does.
- **Work only the webview can do.** Some arms cannot finish in Rust: a layout conversion has to check open tabs and unsaved files and move editor state. `layout_in_sidebar` emits `layout://convert {id, project, undo}`, the sidebar does the work, and it answers through the `layout_reply(id, result, error)` tauri command. The arm waits on `LAYOUT_REPLIES` for that id.
- **A timeout is not a failure.** When the wait runs out, the error says the conversion may still finish, because the webview has not been told to stop and may complete it a moment later.

## Why it is this way

The daemon holds the sessions and the window attaches ([[adr_a_daemon_holds_the_sessions_and_the_window_attaches]]), so app state the daemon lacks has to come over that attachment rather than being copied into the daemon. Reusing the webview's own conversion code, rather than porting it to Rust, keeps one path for a click and for an agent, so they cannot drift apart.

## Related

- [[component_app_socket]] the dispatcher that runs these rows
- [[component_tori_mcp]] the tools that call them
- [[concept_worktree_layout_conversion]] the conversion the reply bridge exists for
