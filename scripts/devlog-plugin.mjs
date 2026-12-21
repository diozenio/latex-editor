import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const logsDir = fileURLToPath(new URL("../logs", import.meta.url));
const archiveDir = join(logsDir, "archive");
const LOG_FILES = ["actions.jsonl", "performance.jsonl"];
const ARCHIVES_KEPT = 5;
const SILENT_AFTER_MS = 2500;
const SILENCE_CHECK_MS = 500;
const SESSION_FLAG = "QUILLTEX_DEVLOG_STARTED";

function archivePreviousLogs() {
  const previous = LOG_FILES.filter((name) => existsSync(join(logsDir, name)));
  if (!previous.length) return;
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const destination = join(archiveDir, stamp);
  mkdirSync(destination, { recursive: true });
  for (const name of previous)
    renameSync(join(logsDir, name), join(destination, name));
  const expired = readdirSync(archiveDir).sort().slice(0, -ARCHIVES_KEPT);
  for (const name of expired)
    rmSync(join(archiveDir, name), { recursive: true, force: true });
}

function append(file, entries) {
  if (!entries.length) return;
  const lines = entries.map((entry) => `${JSON.stringify(entry)}\n`);
  appendFileSync(join(logsDir, `${file}.jsonl`), lines.join(""));
}

function toLogLine({ t, ev, ms, detail }) {
  return { t, src: "webview", ev, ms, ...detail };
}

class SilenceDetector {
  lastHeartbeatAt = 0;
  visible = false;
  silent = false;

  receive(heartbeat) {
    const now = Date.now();
    if (this.silent)
      this.report("webview.responsive", now, now - this.lastHeartbeatAt);
    this.silent = false;
    this.lastHeartbeatAt = now;
    this.visible = heartbeat.detail.visible;
  }

  check(hasClients) {
    if (!hasClients) this.visible = false;
    const now = Date.now();
    const elapsed = now - this.lastHeartbeatAt;
    if (!this.visible || this.silent || elapsed < SILENT_AFTER_MS) return;
    this.silent = true;
    this.report("webview.silent", now, elapsed);
  }

  report(ev, t, ms) {
    append("performance", [{ t, src: "vite", ev, ms }]);
  }
}

export function devlog() {
  return {
    name: "quilltex-devlog",
    apply: "serve",
    configureServer(server) {
      mkdirSync(logsDir, { recursive: true });
      if (!process.env[SESSION_FLAG]) archivePreviousLogs();
      process.env[SESSION_FLAG] = "1";

      const silence = new SilenceDetector();
      server.ws.on("quilltex:log", (entries) => {
        const heartbeat = entries.findLast(({ ev }) => ev === "heartbeat");
        if (heartbeat) silence.receive(heartbeat);
        for (const file of ["actions", "performance"]) {
          const lines = entries.filter((entry) => entry.file === file);
          append(file, lines.map(toLogLine));
        }
      });
      const timer = setInterval(
        () => silence.check(server.ws.clients.size > 0),
        SILENCE_CHECK_MS,
      );
      server.httpServer?.on("close", () => clearInterval(timer));
    },
  };
}
