import { LogicalSize } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";

export class MinWindowSize {
  private appliedScale = 1;
  private wantedScale = 1;
  private isWatchingResize = false;

  constructor(
    private readonly baseWidth: number,
    private readonly baseHeight: number,
  ) {}

  async scaleTo(scale: number): Promise<void> {
    this.wantedScale = scale;
    await this.applyUnlessMaximized();
  }

  private async applyUnlessMaximized(): Promise<void> {
    if (this.appliedScale === this.wantedScale) return;

    const window = getCurrentWindow();
    if (await window.isMaximized()) {
      await this.retryOnResize();
      return;
    }

    const scale = this.wantedScale;
    this.appliedScale = scale;
    await window.setMinSize(
      new LogicalSize(
        Math.round(this.baseWidth * scale),
        Math.round(this.baseHeight * scale),
      ),
    );
  }

  private async retryOnResize(): Promise<void> {
    if (this.isWatchingResize) return;
    this.isWatchingResize = true;
    await getCurrentWindow().onResized(() => this.applyUnlessMaximized());
  }
}
