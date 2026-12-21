import { logAction, logPerformance, takeUnsentEntries } from "./log";
import { recordRuntimeMetrics } from "./runtimeMetrics";
import { recordStoreActivity } from "./storeActivity";
import { recordUserActions } from "./userActions";

const FLUSH_MS = 250;

function sendEntriesToDevServer() {
  const entries = takeUnsentEntries();
  if (entries.length) import.meta.hot?.send("quilltex:log", entries);
}

export function startDevlog() {
  setInterval(sendEntriesToDevServer, FLUSH_MS);
  window.addEventListener("pagehide", sendEntriesToDevServer);
  const session = {
    userAgent: navigator.userAgent,
    devicePixelRatio: window.devicePixelRatio,
    metrics: PerformanceObserver.supportedEntryTypes,
  };
  logAction("webview.start", session);
  logPerformance("webview.start", performance.now(), session);
  recordUserActions();
  recordStoreActivity();
  recordRuntimeMetrics();
}
