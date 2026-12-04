import { invoke } from "@tauri-apps/api/core";
import type { McpServer } from "../../utils/chatTypes";

export type McpAction =
  | { kind: "status" }
  | { kind: "toggle"; server: string; enabled: boolean }
  | { kind: "reconnect"; server: string }
  | { kind: "authenticate"; server: string }
  | { kind: "clearAuth"; server: string };

/** A server as `mcp_status` reports it, which unlike `system/init` includes the
 *  ones turned off and how each one connects. */
export type LiveMcpServer = McpServer & { transport: string | null };

type Raw = { name?: unknown; status?: unknown; tools?: unknown; error?: unknown; config?: { type?: unknown } };

export function parseMcpStatus(response: unknown): LiveMcpServer[] {
  const servers = (response as { mcpServers?: unknown } | null)?.mcpServers;
  if (!Array.isArray(servers)) return [];
  return servers.flatMap((raw: Raw) =>
    typeof raw?.name === "string" && typeof raw.status === "string"
      ? [
          {
            name: raw.name,
            status: raw.status,
            toolCount: Array.isArray(raw.tools) ? raw.tools.length : null,
            error: typeof raw.error === "string" ? raw.error : null,
            transport: typeof raw.config?.type === "string" ? raw.config.type : null,
          },
        ]
      : [],
  );
}

export const chatMcp = <T = unknown>(sessionId: string, action: McpAction) =>
  invoke<T>("chat_mcp", { sessionId, action });

// Only a server Claude holds its own OAuth token for can be signed out of; the
// CLI refuses the rest, a stdio server measured as "Cannot clear auth".
export const canSignOut = (s: LiveMcpServer) => s.transport === "http" || s.transport === "sse";
