---
summary: Allowed agents resolve by deepest path prefix in project_agents; space chats map to the space folder; spawn_session refuses
status: current
updated: 2026-12-17
source: "Space agent allowlist plan (branch misc-2026.12.14); commits a1d61df7, 447e40bc, 43b399f9, b112f5d6; src/utils/projectAgents.ts:26; src-tauri/src/chat/pick.rs:87; src-tauri/src/chat/pick.rs:162; src-tauri/src/settings.rs:1842"
---

# Agent rule

A rule is a list of allowed agent and account rows. Without one, every agent enabled in Settings > Agents is allowed. Rules are set per project ("Only selected" in Project Settings) and per space (Space Settings > Agents).

## How it resolves

- **One map.** Both kinds live in `settings.project_agents`, keyed by folder path. A space rule is keyed by the space folder, so the deepest matching prefix wins and a project without its own rule inherits its space's. A project's own rule replaces the space rule and may allow agents the space does not.
- **Chats.** Space chats live at `<config>/chats/<space>/<id>`, under no space folder, so the lookup maps them first: `ruleAt` (`src/utils/projectAgents.ts:26`) through `chatPlace`, and `Places::rule_folder` (`src-tauri/src/chat/pick.rs:87`) on the backend. A Home chat has no rule.
- **Topics.** A Topic home checks each present member against its own rule ("X is not allowed in a, only in b"). A Topic with no present member uses its space's rule.
- **Source.** The lookup returns the rows and the space name when the matched key is a space folder, so the refusal says "in the <space> space" or "in this project". Both sides use the same wording.
- **Frontend space folders.** The webview has no shared config, so `src/utils/spaceDirs.ts` holds space name to folder, fed by the sidebar's config loads. It is a plain module value: a sidebar `createEffect` feeding it broke `sidebarOrder.test.tsx`. Until the config lands, a space chat has no frontend rule, and the backend gate still refuses.

## Where it is enforced

The composer, the second opinion reviewer choice and the project's reviewer picker filter or refuse in the webview. The backend refuses every non-resume spawn in `spawn_session` through `pick::gate`, see [[adr_refusal_in_spawn_session]]. `session_spawn` checks once more after `pick`, so a refused autopilot worker carries "do not retry it on another agent" for the runner.

## Lifecycle

- Moving a project rekeys its own rule. An inheriting project takes the new space's rule, and the move dialog shows "Allowed agents change: X now, Y in space." (`movedAgents`), see [[concept_space_move]].
- Deleting a space calls `forget_agent_rules_under` (`src-tauri/src/settings.rs:1842`), dropping `project_agents` and `second_opinion` keys at or under the space folder. It matches the sidebar's path spelling, not the canonical folder.

## Related

- [[adr_refusal_in_spawn_session]] why refusal is in `spawn_session`
- [[concept_space_move]] the move that rekeys a project's rule
- [[concept_chats]] where space chats live
- [[adr_global_is_a_separate_resolved_field]] why Home has no folder and so no rule
