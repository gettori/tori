import { SLASH_COMMANDS } from "../../utils/commands";
import type { SlashCommand } from "../../utils/chatTypes";
import type { ChatItem } from "./chatStore";

export type ToriAction = { name: string; run: (args: string) => void };

export function toriSlashMenu(actions: readonly ToriAction[]): SlashCommand[] {
  return SLASH_COMMANDS.flatMap((c) =>
    c.slash && actions.some((a) => a.name === c.slash!.name)
      ? [
          {
            name: c.slash.name,
            description: c.label,
            argumentHint: c.slash.hint ?? null,
            aliases: c.slash.aliases ?? [],
          },
        ]
      : [],
  );
}

export function toriInvocation(text: string, commands: readonly SlashCommand[]): { name: string; args: string } | null {
  const m = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  if (!m) return null;
  const hit = commands.find((c) => c.name === m[1] || c.aliases.includes(m[1]));
  return hit ? { name: hit.name, args: (m[2] ?? "").trim() } : null;
}

export function unshadowed(agent: readonly SlashCommand[], tori: readonly SlashCommand[]): SlashCommand[] {
  const taken = new Set(tori.flatMap((c) => [c.name, ...c.aliases]));
  return agent.filter((c) => !taken.has(c.name));
}

function replies(items: readonly ChatItem[]): string[] {
  const byTurn = new Map<string, string[]>();
  for (const it of items) {
    if (it.kind !== "text" || it.agentId !== null || !it.text.trim()) continue;
    const parts = byTurn.get(it.turnId) ?? [];
    parts.push(it.text);
    byTurn.set(it.turnId, parts);
  }
  return [...byTurn.values()].map((parts) => parts.join("\n\n"));
}

export function nthReply(items: readonly ChatItem[], n: number): string | null {
  const all = replies(items);
  return all[all.length - n] ?? null;
}

export function transcriptMarkdown(items: readonly ChatItem[], title: string): string {
  const out: string[] = [`# ${title}`];
  let replyOpen = false;
  // Tool calls stay out: their output is the agent's working, not the conversation.
  for (const it of items) {
    if (it.kind === "user") {
      const text = it.blocks
        .map((b) => (b.type === "text" ? b.text : b.type === "fileRef" ? `@${b.path}` : ""))
        .filter(Boolean)
        .join("\n\n");
      if (!text) continue;
      out.push(`## You\n\n${text}`);
      replyOpen = false;
    } else if (it.kind === "text" && it.agentId === null && it.text.trim()) {
      out.push(replyOpen ? it.text : `## Agent\n\n${it.text}`);
      replyOpen = true;
    }
  }
  return `${out.join("\n\n")}\n`;
}
