import { type LogDetail, logAction } from "./log";

const QUIET_MS = 700;
const MAX_BURST_MS = 3000;

interface Burst {
  label: string;
  detail: LogDetail;
  count: number;
  startedAt: number;
}

export class BurstRecorder {
  private burst: Burst | null = null;
  private quietTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly ev: string) {}

  record(label: string, detail: LogDetail = {}) {
    if (this.burst && !this.continuesBurst(label)) this.flush();
    if (!this.burst)
      this.burst = { label, detail, count: 0, startedAt: Date.now() };
    this.burst.count++;
    clearTimeout(this.quietTimer);
    this.quietTimer = setTimeout(() => this.flush(), QUIET_MS);
  }

  flush() {
    clearTimeout(this.quietTimer);
    if (!this.burst) return;
    const { label, detail, count, startedAt } = this.burst;
    this.burst = null;
    logAction(this.ev, { label, count, startedAt, ...detail });
  }

  private continuesBurst(label: string): boolean {
    if (!this.burst || this.burst.label !== label) return false;
    return Date.now() - this.burst.startedAt < MAX_BURST_MS;
  }
}
