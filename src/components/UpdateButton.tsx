import { ArrowDownToLine, Loader2 } from "lucide-react";
import { useT } from "@/lib/i18n";
import { useUpdater } from "@/stores/updater";

export function UpdateButton() {
  const t = useT();
  const { phase, version, progress, install } = useUpdater();

  if (phase === "downloading") {
    const percent = progress ? Math.round(progress * 100) : 0;
    const updatingLabel = t("update.updatingPct", { pct: percent });
    return (
      <button
        className="update-btn updating"
        disabled
        title={updatingLabel}
        aria-label={updatingLabel}
        style={{ "--progress": `${percent}%` } as React.CSSProperties}
      >
        <Loader2 size={13} className="spin" />
        <span className="label">{t("update.updating")}</span>
      </button>
    );
  }

  if (phase !== "available") return null;
  return (
    <button
      className="update-btn"
      title={t("update.available", { version: version ?? "" })}
      onClick={() => void install()}
    >
      <ArrowDownToLine size={13} />
      <span className="label">{t("update.button")}</span>
    </button>
  );
}
