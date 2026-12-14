// Where a file a reply names lives, as far as Tori can tell: in another worktree
// Tori tracks, or here, which covers the workspace the reply was written in and
// every path Tori tracks no worktree for. The editor opens a file outside its
// root as a tab of its own, so here is the right answer for those too.

import { invoke } from "@tauri-apps/api/core";
import { emitWith, NAVIGATE, type NavTarget } from "../../utils/events";
import { isUnderPath } from "../../utils/pathScope";
import { openFile, opensInDefaultApp } from "../../utils/pathActions";
import { folderOwner, forgeUnits, unitOwning } from "../../utils/sessionActivity";
import { topics } from "../../utils/topicStore";
import { rootOf, topicRoots } from "../../utils/topics";
import type { LinkTarget } from "./links";

export type FilePlace = { kind: "here" } | { kind: "worktree"; folder: string; label: string };

const base = (p: string) => p.replace(/\/+$/, "").split("/").pop() ?? p;

/** `here` covers a Topic's other members too: the editor already spans them,
 *  so a file in a sibling worktree opens without moving anything. */
export function placeOf(path: string, cwd: string): FilePlace {
  if (cwd && isUnderPath(path, cwd)) return { kind: "here" };
  const topic = cwd ? topics().find((t) => topicRoots(t).some((r) => isUnderPath(cwd, r))) : undefined;
  if (topic && rootOf(path, topicRoots(topic))) return { kind: "here" };
  const unit = unitOwning(path);
  if (!unit) return { kind: "here" };
  const project = folderOwner(unit.folderPath)?.projectName ?? base(unit.projectPath);
  return { kind: "worktree", folder: unit.folderPath, label: `${project} / ${unit.branch ?? base(unit.folderPath)}` };
}

/** Everything `placeOf` reads that can load after a path is first placed. */
export function placeKey(): string {
  const roots = topics().flatMap((t) => topicRoots(t));
  const units = forgeUnits().map((u) => [
    u.folderPath,
    u.projectPath,
    u.branch,
    folderOwner(u.folderPath)?.projectName,
  ]);
  return JSON.stringify([roots, units]);
}

/** Open `path` where it lives. A file in another worktree selects that worktree
 *  first, unless it is a kind that goes to its default app, which needs no
 *  worktree on screen. */
export function openPlaced(path: string, line: number | undefined, place: FilePlace) {
  if (place.kind === "here" || opensInDefaultApp(path)) return void openFile(path, line);
  emitWith<NavTarget>(NAVIGATE, { folder: place.folder, file: path, line });
}

/** Paths known to exist. Only hits are kept: a file the agent writes after it
 *  first named it has to become a link on the next render. */
const existing = new Set<string>();

export async function fileExists(path: string): Promise<boolean> {
  if (existing.has(path)) return true;
  const ok = await invoke<boolean>("file_exists", { path }).catch(() => false);
  if (ok) existing.add(path);
  return ok;
}

/** Follow a link from the transcript, a reply's or a prompt's. */
export function followLink(target: LinkTarget, cwd: string) {
  if (target.kind === "external") {
    // Through the opener plugin rather than `window.open`, which the webview
    // is free to answer by navigating.
    void invoke("plugin:opener|open_url", { url: target.url }).catch(() => {});
  } else if (target.kind === "navigate") {
    emitWith<NavTarget>(NAVIGATE, target.target);
  } else if (target.kind === "file") {
    openPlaced(target.path, target.line, { kind: "here" });
  } else if (target.kind === "outside") {
    openPlaced(target.path, target.line, placeOf(target.path, cwd));
  }
}
