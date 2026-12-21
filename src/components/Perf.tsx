import { Profiler, type ProfilerOnRenderCallback, type ReactNode } from "react";
import { logPerformance } from "@/lib/devlog/log";

const SLOW_COMMIT_MS = 8;

const recordSlowCommit: ProfilerOnRenderCallback = (id, phase, duration) => {
  if (duration >= SLOW_COMMIT_MS)
    logPerformance("react.commit", duration, { id, phase });
};

export function Perf({ id, children }: { id: string; children: ReactNode }) {
  if (!import.meta.env.DEV) return children;
  return (
    <Profiler id={id} onRender={recordSlowCommit}>
      {children}
    </Profiler>
  );
}
