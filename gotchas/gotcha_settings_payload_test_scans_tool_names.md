---
summary: the settings payload test greps the payload for a model name; permissions.allow lists tool names, so session_model trips it
status: current
updated: 2026-12-27
source: "gettori/tickets#110 on branch agent-mcp-tools; src-tauri/src/chat/approval.rs (toris_settings_payload_can_only_add_a_hook_never_replace_the_users)"
---

# The settings payload test scans tool names too

Do NOT scan the whole injected settings payload as a string when checking that it names no model: empty `permissions.allow` first. The test `toris_settings_payload_can_only_add_a_hook_never_replace_the_users` in `chat/approval.rs` looks for model names in the payload, and `allow` lists every pre-allowed Tori tool by name. Once `session.model` was opened to agents, `mcp__tori__session_model` matched and the test failed, though the payload set no model. The tool names are pinned by their own assertions, so the scan only has to cover the rest.

## Related

- [[component_tori_mcp]] where the pre-allowed names come from
