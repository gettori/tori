---
summary: pick chooses an allowed default and lets inherited picks give way; spawn_session refuses a non-resume spawn outside the rule
status: current
updated: 2026-12-17
source: "Space agent allowlist plan, phase backend-refusal (branch misc-2026.12.14); commit 447e40bc; src-tauri/src/chat/pick.rs:108; src-tauri/src/chat/pick.rs:260; src-tauri/src/chat/commands.rs:315"
---

# Refusal lives in spawn_session

## Context

The agent rule ([[concept_agent_rule]]) was checked only in the webview, so MCP `session.spawn`, autopilot workers and second opinions could start any agent. `fill_picks` also copies the spawner's own agent and account into the request before `pick`, so a pick the caller asked for and one it merely inherited looked the same.

## Decision

The check is split in two.

- `pick_from` takes `Firm { agent, account }` (`src-tauri/src/chat/pick.rs:108`). Inherited picks that the rule excludes give way to the rule's default. Firm picks pass through unchanged.
- `spawn_session` calls `pick::gate` first (`src-tauri/src/chat/commands.rs:315`, `src-tauri/src/chat/pick.rs:260`) and refuses a final agent and account outside the rule. A resume is skipped without loading anything, so an existing session never becomes unopenable.

## Alternatives rejected

- **Refuse in `pick` alone.** Second opinion calls `spawn_session` directly and never meets `pick`.
- **A check in each caller.** The next caller forgets it. `spawn_session` is the one gate every start passes.

## Consequences

A worker that only inherited its spawner's agent lands on an allowed one instead of failing. On the MCP path the rule is read up to three times (pick, worker wording, gate); cheap, and kept apart so `pick` stays free of the runner wording.

## Related

- [[concept_agent_rule]] how the rule resolves
- [[adr_a_background_session_needs_a_tori_gate]] another check that sits on the spawn path
