import Switch from "../../components/Switch/Switch";
import type { McpServer } from "../../utils/chatTypes";
import styles from "./Chat.module.css";

export const CHROME_SERVER = "claude-in-chrome";

export type ChromeAsked = "on" | "off" | "unknown";

export default function ChromeSwitch(props: {
  server: McpServer | undefined;
  serversReported: boolean;
  asked: ChromeAsked;
  restarting: boolean;
  onChange: (on: boolean) => void;
}) {
  const on = () => (props.serversReported || props.asked === "unknown" ? !!props.server : props.asked === "on");
  const status = () => {
    if (props.restarting) return "Restarting";
    if (!props.serversReported) return on() ? "On from the next message" : "Off";
    if (props.server) {
      // `connected` is the CLI's own server, not the browser: a call still
      // fails until the extension is running in Chrome.
      return props.server.status === "connected" ? "On, needs the extension running" : props.server.status;
    }
    // The CLI drops the flag when the account's org disallows Claude in Chrome,
    // and says nothing on the wire.
    return props.asked === "on" ? "Not loaded, your organization may not allow it" : "Off";
  };
  return (
    <div class={styles.chromeRow}>
      <Switch
        checked={on()}
        disabled={props.restarting}
        onChange={(next) => props.onChange(next)}
        label="Chrome"
        aria-label="Claude in Chrome"
        tooltip="Let the agent read and act in your own Chrome, signed in as you. Restarts this chat, keeping the conversation, and applies to new chats too."
      />
      <span class={styles.chromeStatus}>{status()}</span>
    </div>
  );
}
