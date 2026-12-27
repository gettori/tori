---
summary: `tori mcp` is a stdio MCP server over the socket's method table: tools listed per caller kind, one connection per call
status: current
updated: 2026-12-27
source: plan "tori mcp: the MCP front on the socket" on branch orchestrator; commits b69f5ada, 1fbc5991, cee102ec, 5963da85, 928f500e, 12bcab53, a375fb7a; src-tauri/src/mcp.rs; src-tauri/src/rpc/table.rs; src-tauri/src/rpc/mod.rs (mcp_config_args, mcp_launch, mcp_allow); plan "Approval gate for background sessions" (gettori/tori#203) on branch orchestrator, commits 277c772e, 66dbe76d and 4f3069ce; plan "Session, pull request, project and space references in the composer" (gettori/tickets#10), src-tauri/src/agents.rs (ChatConfig.tori_mcp); gettori/tickets#46 on branch agents-launching-agents, plan "Agents launching agents: wait reasons, check, handoff, loop", commits 9ad18c06, 78628446, 7fefbcd6, dc61f72c; gettori/tickets#110 on branch agent-mcp-tools, plan "Agents: everything Tori does, as tori MCP tools", src-tauri/src/rpc/table.rs (confirm), src-tauri/src/rpc/approvals.rs (Draft), src-tauri/src/mcp.rs (INSTRUCTIONS)
---

# tori MCP server

`src-tauri/src/mcp.rs` is the second front on the app socket: `tori mcp`, the app binary in CLI mode speaking MCP over stdio. Every Tori launched claude session gets it, and so does every ACP session whose adapter sets `send_mcp_servers`.

## Responsibility

It turns MCP's `tools/list` and `tools/call` into socket calls and holds no logic of its own ([[adr_one_protocol_several_fronts]]). Defaults, refusals and lookups stay in the socket ([[component_app_socket]]), so a tool and its `tori` CLI command ([[component_tori_cli]]) always answer the same way.

What it owns is only what MCP needs and the socket cannot know:

- **Tool names.** The method with `.` as `_` (`sessions_list`, `session_spawn`), no `tori_` prefix, since claude already shows `mcp__tori__<tool>`.
- **Relative paths.** `folder`, `project` and `path` are made absolute against the caller's cwd from `caller`, because the socket would read them against the app's.
- **Instructions.** `initialize` answers with `instructions` (`INSTRUCTIONS` in `mcp.rs`): use Tori's tool where one exists instead of the shell (`worktree_new` over `git worktree add`, the PR tools over `gh pr`), and take a refusal at its word rather than redoing the action from the shell. It also points at the `topic_` tools, `run_start` and `run_stop`, `window_open` and `chat_draft`, and says that a tool which deletes, restores or writes over something, or changes a link between chats, asks the user first. Static, not trimmed per caller kind, so the handshake needs no socket call. Claude Code puts it in the system prompt; whether an ACP agent reads it is unmeasured. A hint, not a gate.
- **The blocking default.** `ask_create`, `ask_wait` and `session_wait` get `timeout: 240` when the agent leaves it out, under codex-acp's 300s kill ([[concept_blocking_tool_call_ceiling]]).

## How it works

- **One table, two readers.** `rpc/table.rs` holds `METHODS`: name, description, a `schemars` params schema, the caller kinds admitted, and the call. The dispatcher and `tools/list` both read it, so a new row is served and published at once. The params structs' field doc comments are the tool parameter descriptions, so they stay even where a comment cleanup would cut them.
- **Caller kinds.** `Local`, `Outside`, `Terminal`, `Chat`, `Worker`, `Device`, `Browser`. `Backend::kind` resolves `Worker` from the worker mark in `SessionStates`. A row that leaves a kind out is refused by the dispatcher and left out of the list, so the list never advertises a tool the socket will refuse. Rows name a set rather than a list: `ANYONE`, `NOT_WORKERS`, `ANYONE_AND_DEVICES`, `NOT_WORKERS_AND_DEVICES`, `LOCAL_AND_AGENTS` (Local, Terminal, Chat), `SCREENS` and a few more. Workers get reads, never a write that changes the user's things.
- **The list is computed per request.** `tools/list` asks `caller` for the kind each time. The worker mark lands just after the spawn reply and the child's server starts later, but nothing orders the two, so a list cached at startup could miss it.
- **One socket connection per call, each on its own thread.** The socket dispatches one request at a time per connection, so a blocking `ask_create` on a shared connection would stall a `sessions_list` behind it. A socket error comes back as a tool result with `isError: true`, so the agent reads the refusal text.
- **Handshake.** `initialize` echoes the client's `protocolVersion`; `ping` answers `{}`; notifications get no reply, including opencode's `notifications/cancelled` for an id already answered ([[concept_acp_agent_quirks]]).

## Confirm rows

A row with `confirm` builds a `Draft` and reads an `approval_id` from its params. It covers what deletes, restores, writes over or relinks: `topic.delete`, `topic.member.demote`, `worktree.remove`, `session.close`, `project.remove`, `chat.delete`, `layout.convert`, the history, backstop and rescue restores, `artifact.delete`, `chat.request.accept` and `chat.request.discard`, `session.unlink`. Who is asked depends on the caller:

- A foreground claude chat: the harness prompt. `mcp_allow` leaves confirm rows out of the pre-allowed names, as it does outward ones.
- A background chat or a terminal tab: refused with NEEDS_APPROVAL until it passes an `approval_id` from `ask_create` for that exact draft. The card renders the draft (`ApprovalDraft.tsx`, which the phone reuses).
- `Outside` and `Device`: not gated, the same line the outward gate draws ([[adr_a_background_session_needs_a_tori_gate]]).

`every_confirm_row_goes_through_the_gate_before_its_call` in `rpc/table.rs` proves each one refuses a Terminal caller with no approval. Outward writes added later (PR thread reply and resolve, review comments, update branch, reopen) go through `gated_outward` like `pr.create`.

Rows the socket serves by asking the window (runs, packs, layout) follow [[concept_daemon_asks_the_window]].

## Launch

- **claude**: one static `~/.config/tori/claude-mcp.json` (`command: "tori", args: ["mcp"]`), passed as `--mcp-config` on every spawn and resume. The server finds `tori` through the `bin/tori` PATH link and inherits `TORI_SOCK` and `TORI_CALLER`. The injected settings pre-allow Tori's tools per session: `mcp__tori__*` for a background session, every row not marked `outward` by name otherwise, so `pr_create`, `pr_push`, `review_submit` and `pr_merge` prompt in the foreground. See [[concept_mcp_config_scopes]].
- **ACP**: `session/new` and `session/load` carry one stdio server whose command is the `bin/tori` link, with `TORI_SOCK` and `TORI_CALLER` as `env` pairs minted for that session (`rpc::mcp_launch`). Only when the adapter sets `send_mcp_servers` (codex, opencode). pi-acp drops the array.

## Prompt references

A reference in a prompt names the tool that reads it: `pr_get` for `[PR n]`, `session_history` for `[Session: x]`, `projects_list` and `sessions_list` for `[Project: x]` and `[Space: x]`. The webview learns whether a chat has this server from `ChatConfig.tori_mcp`, set at adapter load for stream-json and for ACP with `send_mcp_servers`, and offers session, project and space references only when it does ([[concept_prompt_references]]).

## Workers

A session spawned by a chat session is a worker. It is refused `session_spawn`, `session_steer`, `session_wait`, `session_handoff`, `autopilot_loop` and `ask_answer`, none of which its list shows (`autopilot_loop` with the queue's own refusal), with "a worker never spawns or steers; finish your turn and your spawner reads it". It may read `session_check`, so a reviewer worker reads its writer's verdict. Its questions are not refused: `ask_create` puts the card in the worker's own panel, and the spawner sees the same question in `session_wait`'s reply (`{id, state, question, last}`) and can relay it and settle it with `ask_answer`. Whichever side answers first settles the ask. A permission pending in the worker shows up in `session_wait` only as `needs_you` with `question: null`. An approval ask is the exception to the spawner answering: `ask_answer` refuses it, and its card is mirrored into the worker's root background chat so the user sees it there ([[adr_a_background_session_needs_a_tori_gate]]).

## Related

- [[component_app_socket]]: the table, the dispatcher and every method a tool calls
- [[component_tori_cli]]: the first front, same binary, same calls
- [[adr_one_protocol_several_fronts]]: why this front is thin
- [[concept_mcp_config_scopes]]: how claude is handed the server without writing its config
- [[concept_acp_agent_quirks]]: which ACP agents honour `mcpServers`
- [[concept_blocking_tool_call_ceiling]]: why the blocking default is 240s
- [[adr_a_background_session_needs_a_tori_gate]]: why pre-allowing these tools is a recorded narrowing
- [[adr_a_workers_questions_bubble_up_to_its_spawner]]: why a worker asks rather than being refused
- [[concept_prompt_references]]: the composer references these tools read
- [[concept_daemon_asks_the_window]]: how a daemon row reaches work only the app can do
- [[gotcha_settings_payload_test_scans_tool_names]]: why the settings payload test empties `allow` first
