import { type LogDetail, logPerformance } from "./log";
import { describePendingCommands } from "./measuredInvoke";

const TICK_MS = 250;
const TICKS_PER_HEARTBEAT = 4;
const LAG_THRESHOLD_MS = 100;
const SLOW_INPUT_MS = 104;
const MIN_SCRIPT_MS = 5;

interface ScriptTiming extends PerformanceEntry {
  invoker: string;
  sourceURL: string;
  sourceFunctionName: string;
  forcedStyleAndLayoutDuration: number;
}

interface LongAnimationFrame extends PerformanceEntry {
  blockingDuration: number;
  renderStart: number;
  styleAndLayoutStart: number;
  scripts: ScriptTiming[];
}

interface MemoryPerformance extends Performance {
  memory?: { usedJSHeapSize: number };
}

function usedHeapMb(): number | undefined {
  const { memory } = performance as MemoryPerformance;
  if (!memory) return undefined;
  return Math.round(memory.usedJSHeapSize / 1_048_576);
}

function describeCanvases(): LogDetail {
  const canvases = [...document.querySelectorAll("canvas")];
  const pixels = canvases.reduce((sum, c) => sum + c.width * c.height, 0);
  return { canvases: canvases.length, canvasMegapixels: pixels / 1_000_000 };
}

function recordHeartbeat() {
  let previousTick = performance.now();
  let ticks = 0;
  setInterval(() => {
    const now = performance.now();
    const lag = now - previousTick - TICK_MS;
    previousTick = now;
    const visible = !document.hidden;
    if (lag > LAG_THRESHOLD_MS) logPerformance("loop.lag", lag, { visible });
    if (++ticks % TICKS_PER_HEARTBEAT) return;
    logPerformance("heartbeat", lag, {
      visible,
      focused: document.hasFocus(),
      heapMb: usedHeapMb(),
      domNodes: document.getElementsByTagName("*").length,
      ...describeCanvases(),
      pending: describePendingCommands(),
    });
  }, TICK_MS);
}

function describeScripts(scripts: ScriptTiming[]): LogDetail[] {
  return scripts
    .filter((script) => script.duration >= MIN_SCRIPT_MS)
    .map((script) => ({
      ms: Math.round(script.duration),
      invoker: script.invoker,
      source: script.sourceURL,
      function: script.sourceFunctionName,
      forcedLayoutMs: Math.round(script.forcedStyleAndLayoutDuration),
    }));
}

function recordLongFrame(entry: PerformanceEntry) {
  const frame = entry as LongAnimationFrame;
  const end = frame.startTime + frame.duration;
  const detail: LogDetail = {
    startedAt: Math.round(performance.timeOrigin + frame.startTime),
    blockingMs: Math.round(frame.blockingDuration),
    scripts: describeScripts(frame.scripts),
  };
  if (frame.renderStart) detail.renderMs = Math.round(end - frame.renderStart);
  if (frame.styleAndLayoutStart)
    detail.styleAndLayoutMs = Math.round(end - frame.styleAndLayoutStart);
  logPerformance("frame.long", frame.duration, detail);
}

function recordLongTask(task: PerformanceEntry) {
  const startedAt = Math.round(performance.timeOrigin + task.startTime);
  logPerformance("task.long", task.duration, { startedAt });
}

function recordSlowInput(entry: PerformanceEntry) {
  const input = entry as PerformanceEventTiming;
  logPerformance("input.slow", input.duration, {
    type: input.name,
    queuedMs: Math.round(input.processingStart - input.startTime),
    handlersMs: Math.round(input.processingEnd - input.processingStart),
  });
}

function observe(
  type: string,
  record: (entry: PerformanceEntry) => void,
  options: { durationThreshold?: number } = {},
) {
  const observer = new PerformanceObserver((list) =>
    list.getEntries().forEach(record),
  );
  observer.observe({ type, ...options } as PerformanceObserverInit);
}

export function recordRuntimeMetrics() {
  recordHeartbeat();
  const supported = PerformanceObserver.supportedEntryTypes;
  if (supported.includes("long-animation-frame"))
    observe("long-animation-frame", recordLongFrame);
  else if (supported.includes("longtask")) observe("longtask", recordLongTask);
  if (supported.includes("event"))
    observe("event", recordSlowInput, { durationThreshold: SLOW_INPUT_MS });
}
