// Tori's own slash commands as data, keyed by command id. The command table
// and the mobile app both read it, so like `settingsCatalog` it imports nothing
// at runtime. `remote` marks the ones the phone offers.

export type SlashSpec = {
  name: string;
  label: string;
  aliases?: string[];
  hint?: string;
  remote?: boolean;
};

export const SLASH: Record<string, SlashSpec> = {
  "session-history": { name: "resume", label: "Session History" },
  "chat-btw": {
    name: "btw",
    label: "Ask a side question in a read-only copy of this chat",
    hint: "<question>",
    remote: true,
  },
  "chat-fork": {
    name: "fork",
    label: "Fork this chat, keeping everything up to here",
    aliases: ["branch"],
    remote: true,
  },
  "chat-diff": { name: "diff", label: "Show what this session changed" },
  "chat-plan": { name: "plan", label: "Switch to plan mode" },
  "chat-add-dir": { name: "add-dir", label: "Give this session another folder", hint: "[path]" },
  "chat-restart": { name: "restart", label: "Restart this chat's agent, keeping the conversation" },
  "chat-chrome": { name: "chrome", label: "Turn Claude in Chrome on or off for this chat" },
  "chat-mcp": { name: "mcp", label: "Manage this session's MCP servers" },
  "chat-permissions": {
    name: "permissions",
    label: "Edit Claude's allow, ask and deny rules",
    aliases: ["allowed-tools"],
  },
  "chat-plugin": { name: "plugin", label: "Install Claude plugins and turn them on or off", aliases: ["plugins"] },
  "chat-memory": { name: "memory", label: "Open Claude's memory files" },
  "chat-hooks": { name: "hooks", label: "Show Claude's hooks" },
  "chat-status": { name: "status", label: "Show this session's account, servers and usage", remote: true },
  "chat-copy": { name: "copy", label: "Copy the last reply, or the Nth latest", hint: "[n]", remote: true },
  "chat-export": { name: "export", label: "Save this conversation as Markdown" },
};
