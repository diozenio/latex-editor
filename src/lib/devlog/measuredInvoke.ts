import { type InvokeArgs, invoke } from "@tauri-apps/api/core";
import { type LogDetail, logPerformance } from "./log";

const LOGGABLE_ARGS = new Set([
  "project",
  "path",
  "name",
  "file",
  "line",
  "page",
  "from",
  "to",
  "refresh",
]);

interface PendingCommand {
  command: string;
  startedAt: number;
}

const pendingCommands = new Set<PendingCommand>();

export function describePendingCommands(): LogDetail[] {
  const now = performance.now();
  return [...pendingCommands].map(({ command, startedAt }) => ({
    command,
    ms: Math.round(now - startedAt),
  }));
}

function sizeOf(value: unknown): number | undefined {
  if (typeof value === "string" || Array.isArray(value)) return value.length;
  if (value instanceof ArrayBuffer) return value.byteLength;
  return undefined;
}

function describeArgs(args: InvokeArgs = {}): LogDetail {
  const described: LogDetail = {};
  for (const [name, value] of Object.entries(args)) {
    if (LOGGABLE_ARGS.has(name)) described[name] = value;
    else described[`${name}Size`] = sizeOf(value);
  }
  return described;
}

export async function measuredInvoke<T>(
  command: string,
  args?: InvokeArgs,
): Promise<T> {
  const pending = { command, startedAt: performance.now() };
  pendingCommands.add(pending);
  const detail: LogDetail = {
    command,
    args: describeArgs(args),
    concurrent: pendingCommands.size,
    ok: false,
  };
  try {
    const response = await invoke<T>(command, args);
    detail.ok = true;
    detail.responseSize = sizeOf(response);
    return response;
  } finally {
    pendingCommands.delete(pending);
    logPerformance("ipc", performance.now() - pending.startedAt, detail);
  }
}
