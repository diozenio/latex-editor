export type LogFile = "actions" | "performance";
export type LogDetail = Record<string, unknown>;

export interface LogEntry {
  file: LogFile;
  t: number;
  ev: string;
  ms?: number;
  detail: LogDetail;
}

let unsentEntries: LogEntry[] = [];

function roundToTenth(ms: number): number {
  return Math.round(ms * 10) / 10;
}

export function logAction(ev: string, detail: LogDetail = {}) {
  if (!import.meta.env.DEV) return;
  unsentEntries.push({ file: "actions", t: Date.now(), ev, detail });
}

export function logPerformance(ev: string, ms: number, detail: LogDetail = {}) {
  if (!import.meta.env.DEV) return;
  const entry = { t: Date.now(), ev, ms: roundToTenth(ms), detail };
  unsentEntries.push({ file: "performance", ...entry });
}

export function takeUnsentEntries(): LogEntry[] {
  const entries = unsentEntries;
  unsentEntries = [];
  return entries;
}
