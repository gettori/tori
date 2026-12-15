import { createSignal } from "solid-js";
import { invoke } from "@tauri-apps/api/core";
import { parseSyntheticId } from "../../utils/syntheticTabs";

export type ArtifactKind = "html" | "markdown";

export type ArtifactWritten = {
  id: string;
  title: string;
  kind: ArtifactKind;
  version: number;
  created: boolean;
  cwd: string | null;
};

export type ArtifactScope = { kind: "project"; path: string } | { kind: "space"; name: string } | { kind: "home" };

export type ListedArtifact = {
  id: string;
  title: string;
  kind: ArtifactKind;
  scope: ArtifactScope;
  source: {
    chat: string | null;
    session: string | null;
    branch: string | null;
    agent: string | null;
    model: string | null;
  };
  created: number;
  versions: { n: number; at: number; prompt: string | null }[];
  live: boolean | null;
};

const [titles, setTitles] = createSignal<Record<string, string>>({});
const [writeCounts, setWriteCounts] = createSignal<Record<string, number>>({});
const [allWrites, setAllWrites] = createSignal(0);

export function noteArtifactWritten(w: ArtifactWritten) {
  setTitles((t) => ({ ...t, [w.id]: w.title }));
  setWriteCounts((n) => ({ ...n, [w.id]: (n[w.id] ?? 0) + 1 }));
  setAllWrites((n) => n + 1);
}

export async function countArtifacts(made: (a: ListedArtifact) => boolean): Promise<number | null> {
  const all = await invoke<ListedArtifact[]>("artifact_list").catch(() => null);
  return all && all.filter(made).length;
}

export function noteArtifactRenamed(id: string, title: string) {
  setTitles((t) => ({ ...t, [id]: title }));
}

export function writesHeard(id: string): number {
  return writeCounts()[id] ?? 0;
}

export const anyWritesHeard = allWrites;

export function opensHere(w: ArtifactWritten, root: string): boolean {
  return w.created && !!w.cwd && (w.cwd === root || w.cwd.startsWith(`${root}/`));
}

export type ArtifactVersion = number | "newest";

export function artifactArg(id: string, version: ArtifactVersion): string {
  return version === "newest" ? id : `${id}@${version}`;
}

export function parseArtifactArg(arg: string): { id: string; version: ArtifactVersion } {
  const at = arg.lastIndexOf("@");
  const n = at < 0 ? NaN : Number(arg.slice(at + 1));
  return Number.isInteger(n) ? { id: arg.slice(0, at), version: n } : { id: arg, version: "newest" };
}

export function artifactTabTitle(tabId: string): string | null {
  const t = parseSyntheticId(tabId);
  if (t?.kind !== "artifact") return null;
  const { id, version } = parseArtifactArg(t.arg);
  const title = titles()[id];
  if (!title) return null;
  return version === "newest" ? title : `${title} v${version}`;
}
