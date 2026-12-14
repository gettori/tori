import { Errored, For, Loading, Match, Show, Switch, createEffect, createMemo, createSignal, untrack } from "solid-js";
import type { JSX } from "@solidjs/web";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import Dialog from "../../components/Dialog/Dialog";
import Button from "../../components/Button/Button";
import PdfView from "../Editor/PdfView";
import CodeBlock from "./CodeBlock";
import { langOfPath } from "./highlight";
import { attachmentKind } from "../../utils/chatCompose";
import type { ContentBlock, RefTarget } from "../../utils/chatTypes";
import { attachmentTip, thumbSrc } from "./attachmentInfo";
import { emitWith, NAVIGATE, type NavTarget } from "../../utils/events";
import { revealPaths } from "../../utils/pathActions";
import { unitAt, type ForgeUnit } from "../../utils/sessionActivity";
import styles from "./Chat.module.css";

type FileRef = Extract<ContentBlock, { type: "fileRef" }>;

/** The lines a selection covers, or the whole file. A selection that carried its
 *  own text shows that, since it is what the agent will be sent. */
function regionOf(block: FileRef, file: string): string {
  if (block.text) return block.text;
  if (block.startLine === null) return file;
  const end = block.endLine ?? block.startLine;
  return file
    .split("\n")
    .slice(block.startLine - 1, end)
    .join("\n");
}

function FileText(props: { block: FileRef }) {
  // A selection that carries its text needs no read at all, which is also what
  // keeps a preview working for a file deleted since it was selected.
  const file = createMemo<string | null>(() =>
    props.block.text ? null : invoke<string>("fs_read_file", { path: props.block.path }),
  );
  return (
    <Errored fallback={<p class={styles.previewNote}>This file cannot be shown as text.</p>}>
      <Loading on={props.block.path} fallback={<p class={styles.previewNote}>Reading the file...</p>}>
        <CodeBlock lang={langOfPath(props.block.path)} code={regionOf(props.block, file() ?? "")} />
      </Loading>
    </Errored>
  );
}

function textOf(block: ContentBlock): string | null {
  return block.type === "text" ? block.text : null;
}

/** A link's facts, and the address the agent will be pointed at. */
function factsOf(block: ContentBlock): string[] {
  const lines = [...(attachmentTip(block).lines ?? [])];
  if (block.type === "ref" && block.target.kind === "pr") lines.push(block.target.url);
  return lines;
}

const OPEN_REF = {
  pr: "Open pull request",
  session: "Open session",
  project: "Show project",
  space: "Show space",
} as const;

/** What a dropped folder is: a checkout Tori tracks, or any other folder.
 *  `unknown` while the disk has not answered. */
type Folder = { kind: "unit"; unit: ForgeUnit } | { kind: "dir" } | { kind: "unknown" };

function Facts(props: { lines: readonly string[] }) {
  return (
    <ul class={styles.previewFacts}>
      <For each={props.lines}>{(line) => <li>{line}</li>}</For>
    </ul>
  );
}

/**
 * What an attachment is, opened from its chip. Each kind is shown by the viewer
 * the editor already has for it, so a picture, a PDF and a source file look the
 * same here as in a tab; a link to a pull request or a session, which has no
 * file, shows what the agent will be told about it.
 */
export default function AttachmentPreview(props: {
  block: ContentBlock | null;
  missing: boolean;
  onClose: () => void;
  onOpenInEditor: (path: string, line: number | null) => void;
  /** Go to what a link names, inside Tori. */
  onOpenRef?: (target: RefTarget) => void;
}) {
  const fileRef = () => (props.block?.type === "fileRef" ? props.block : null);
  const kind = () => {
    const f = fileRef();
    return f ? attachmentKind(f.path) : null;
  };
  const tip = () => (props.block ? attachmentTip(props.block) : null);

  // A project or worktree dragged in from the sidebar arrives as a path like any
  // file, and the editor has nothing to show for a folder. Only a whole path
  // with no extension asks the disk, so a file's preview never waits on it.
  const maybeFolder = () => {
    const f = fileRef();
    return f && f.startLine === null && !f.text && !/\.[^/.]+$/.test(f.path) ? f.path : null;
  };
  const [dirs, setDirs] = createSignal<Record<string, boolean>>({});
  createEffect(maybeFolder, (path) => {
    if (!path || unitAt(path) || path in untrack(dirs)) return;
    void (async () => invoke<boolean>("fs_is_dir", { path }))().then(
      (ok) => setDirs((d) => ({ ...d, [path]: ok === true })),
      () => setDirs((d) => ({ ...d, [path]: false })),
    );
  });
  const folder = (): Folder | null => {
    const f = fileRef();
    if (!f) return null;
    const unit = unitAt(f.path);
    if (unit) return { kind: "unit", unit };
    if (maybeFolder() === null) return null;
    const dir = dirs()[f.path];
    if (dir === undefined) return { kind: "unknown" };
    return dir ? { kind: "dir" } : null;
  };

  const actions = (): JSX.Element => (
    <>
      <Show when={props.onOpenRef && props.block?.type === "ref" ? props.block.target : null}>
        {(t) => (
          <Button
            onClick={() => {
              props.onOpenRef?.(t());
              props.onClose();
            }}
          >
            {OPEN_REF[t().kind]}
          </Button>
        )}
      </Show>
      <Show when={props.block?.type === "ref" && props.block.target.kind === "pr" ? props.block.target : null}>
        {(pr) => (
          <Button onClick={() => void invoke("plugin:opener|open_url", { url: pr().url }).catch(() => {})}>
            Open on the forge
          </Button>
        )}
      </Show>
      <Show when={folder()?.kind === "unit" ? (folder() as Extract<Folder, { kind: "unit" }>).unit : null}>
        {(unit) => (
          <Button
            onClick={() => {
              emitWith<NavTarget>(NAVIGATE, { folder: unit().folderPath, branch: unit().branch ?? undefined });
              props.onClose();
            }}
          >
            {unit().folderPath === unit().projectPath ? "Show project" : "Show worktree"}
          </Button>
        )}
      </Show>
      <Show when={folder()?.kind === "dir" ? fileRef() : null}>
        {(f) => <Button onClick={() => void revealPaths([f().path])}>Show in Finder</Button>}
      </Show>
      <Show when={fileRef() && !props.missing && !folder() ? fileRef() : null}>
        {(f) => (
          <Button
            onClick={() => {
              props.onOpenInEditor(f().path, f().startLine);
              props.onClose();
            }}
          >
            Open in editor
          </Button>
        )}
      </Show>
      <Button variant="primary" onClick={() => props.onClose()}>
        Close
      </Button>
    </>
  );

  return (
    <Dialog
      open={props.block !== null}
      title={tip()?.heading ?? ""}
      // A file's facts head its viewer. Anything else has only facts, which
      // the body shows, so saying them here as well would say them twice.
      description={fileRef() && !folder() ? tip()?.lines?.join(", ") : undefined}
      size="wide"
      onClose={() => props.onClose()}
      actions={actions()}
    >
      <Show when={props.block}>
        {(block) => (
          <Switch fallback={<Facts lines={factsOf(block())} />}>
            <Match when={props.missing && fileRef()}>
              {(f) => (
                <p class={styles.previewNote}>
                  No file at {f().path} any more. It was moved or deleted after it was attached.
                </p>
              )}
            </Match>
            {/* Fitted to the dialog rather than the editor's full size viewer,
                which scrolls a screenshot at its natural size. Open in editor
                is the way to that. */}
            <Match when={block().type === "image" || kind() === "image" ? block() : null}>
              {(b) => (
                <img
                  class={styles.previewImage}
                  src={thumbSrc(b()) ?? convertFileSrc(fileRef()!.path)}
                  alt={tip()?.heading ?? "Image"}
                />
              )}
            </Match>
            <Match when={kind() === "pdf" ? fileRef() : null}>
              {(f) => (
                <div class={styles.previewFrame}>
                  <PdfView
                    path={f().path}
                    goto={f().startLine === null ? null : { path: f().path, line: f().startLine!, nonce: 1 }}
                  />
                </div>
              )}
            </Match>
            <Match when={!folder() && fileRef()}>{(f) => <FileText block={f()} />}</Match>
            <Match when={textOf(block())}>{(text) => <p class={styles.previewProse}>{text()}</p>}</Match>
          </Switch>
        )}
      </Show>
    </Dialog>
  );
}
