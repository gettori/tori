import { Errored, Show, createDeferred } from "solid-js";
import { invoke } from "@tauri-apps/api/core";

import MarkdownPreview from "./MarkdownPreview";
import { writesHeard, type ArtifactVersion } from "./artifactStore";
import styles from "./ArtifactView.module.css";

type Shown = { id: string; title: string; kind: "html" | "markdown"; version: number; path: string };

/**
 * One version of an artifact. HTML runs in a frame with no `allow-same-origin`:
 * Tauri counts the `tori-artifact:` scheme as local, so the main frame's invoke
 * key is all that keeps the frame from IPC, and that flag would hand it over.
 */
export default function ArtifactView(props: { id: string; version: ArtifactVersion }) {
  const shown = createDeferred<Shown | undefined>(
    () => {
      writesHeard(props.id);
      return invoke<Shown>("artifact_get", {
        id: props.id,
        version: props.version === "newest" ? null : props.version,
      });
    },
    { loadingValue: undefined },
  );

  return (
    <div class={styles.view}>
      <Errored fallback={(err) => <div class={styles.empty}>This artifact could not be read: {String(err())}</div>}>
        <Show when={shown()} fallback={<div class={styles.empty}>Reading the artifact...</div>}>
          {(s) => (
            <>
              <div class={styles.head}>
                <span class={styles.name}>{s().title}</span>
                <span class={styles.note}>v{s().version}</span>
              </div>
              <Show
                when={s().kind === "html"}
                fallback={
                  <Show when={{ path: s().path, write: writesHeard(props.id) }} keyed>
                    {(doc) => <MarkdownPreview path={doc.path} />}
                  </Show>
                }
              >
                <Show when={`tori-artifact://localhost/${s().id}/${s().version}?w=${writesHeard(props.id)}`} keyed>
                  {(src) => (
                    <iframe class={styles.frame} sandbox="allow-scripts allow-popups" src={src} title={s().title} />
                  )}
                </Show>
              </Show>
            </>
          )}
        </Show>
      </Errored>
    </div>
  );
}
