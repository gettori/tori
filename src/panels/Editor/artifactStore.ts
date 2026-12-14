import { createSignal } from "solid-js";
import { parseSyntheticId } from "../../utils/syntheticTabs";

export type ArtifactWritten = {
  id: string;
  title: string;
  kind: "html" | "markdown";
  version: number;
  created: boolean;
  cwd: string | null;
};

const [titles, setTitles] = createSignal<Record<string, string>>({});
const [writeCounts, setWriteCounts] = createSignal<Record<string, number>>({});

export function noteArtifactWritten(w: ArtifactWritten) {
  setTitles((t) => ({ ...t, [w.id]: w.title }));
  setWriteCounts((n) => ({ ...n, [w.id]: (n[w.id] ?? 0) + 1 }));
}

export function writesHeard(id: string): number {
  return writeCounts()[id] ?? 0;
}

export function opensHere(w: ArtifactWritten, root: string): boolean {
  return w.created && !!w.cwd && (w.cwd === root || w.cwd.startsWith(`${root}/`));
}

export function artifactTabTitle(tabId: string): string | null {
  const t = parseSyntheticId(tabId);
  if (t?.kind !== "artifact") return null;
  return titles()[t.arg] ?? null;
}
