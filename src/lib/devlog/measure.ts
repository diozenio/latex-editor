import { type LogDetail, logPerformance } from "./log";

export function measure<T>(ev: string, work: () => T, detail?: LogDetail): T {
  if (!import.meta.env.DEV) return work();
  const startedAt = performance.now();
  try {
    return work();
  } finally {
    logPerformance(ev, performance.now() - startedAt, detail);
  }
}

export async function measureAsync<T>(
  ev: string,
  work: () => Promise<T>,
  detail?: LogDetail,
): Promise<T> {
  if (!import.meta.env.DEV) return work();
  const startedAt = performance.now();
  try {
    return await work();
  } finally {
    logPerformance(ev, performance.now() - startedAt, detail);
  }
}
