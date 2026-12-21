import { useProject } from "@/stores/project";
import { BurstRecorder } from "./BurstRecorder";
import { type LogDetail, logAction } from "./log";

const MAX_LABEL_LENGTH = 60;
const MODIFIER_KEYS = new Set(["Control", "Shift", "Alt", "Meta", "AltGraph"]);

function labelOf(element: Element): string {
  const title =
    element.getAttribute("aria-label") || element.getAttribute("title");
  const label = title || element.textContent || "";
  return label.trim().slice(0, MAX_LABEL_LENGTH);
}

function describeTarget(target: EventTarget | null): LogDetail {
  if (!(target instanceof Element)) return { target: "window" };
  if (target.closest(".cm-content")) return { target: "editor" };
  const field = target.closest("input, textarea, select");
  if (field)
    return {
      target: field.tagName.toLowerCase(),
      label: field.getAttribute("placeholder"),
    };
  const control = target.closest("button, a, [role], [title]");
  if (control)
    return {
      target: control.tagName.toLowerCase(),
      label: labelOf(control),
      class: control.getAttribute("class"),
    };
  return { target: target.tagName.toLowerCase(), class: target.className };
}

function containerOf(target: EventTarget | null): string {
  if (!(target instanceof Element)) return "document";
  return target.getAttribute("class") || target.tagName.toLowerCase();
}

function isTypedCharacter(e: KeyboardEvent): boolean {
  if (e.key === "Dead" || e.key === "Process") return true;
  if (e.key.length !== 1) return false;
  return e.getModifierState("AltGraph") || !(e.ctrlKey || e.metaKey);
}

function describeKey(e: KeyboardEvent): string {
  if (isTypedCharacter(e)) return "typing";
  const modifiers = [
    e.ctrlKey && "Ctrl",
    e.metaKey && "Meta",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
  ];
  return [...modifiers.filter(Boolean), e.key].join("+");
}

function describeEditorPosition(): LogDetail {
  const { active, cursorLine } = useProject.getState();
  return { file: active, line: cursorLine };
}

function on<K extends keyof WindowEventMap>(
  type: K,
  record: (event: WindowEventMap[K]) => void,
) {
  window.addEventListener(type, record, { capture: true, passive: true });
}

export function recordUserActions() {
  const keys = new BurstRecorder("key");
  const scrolls = new BurstRecorder("scroll");
  const drags = new BurstRecorder("pointer.drag");
  const resizes = new BurstRecorder("resize");

  on("keydown", (e) => {
    if (MODIFIER_KEYS.has(e.key)) return;
    const target = describeTarget(e.target);
    keys.record(describeKey(e), { ...target, ...describeEditorPosition() });
  });
  on("scroll", (e) => scrolls.record(containerOf(e.target)));
  on("resize", () =>
    resizes.record("window", { width: innerWidth, height: innerHeight }),
  );
  on("pointermove", (e) => {
    if (e.buttons) drags.record("drag", describeTarget(e.target));
  });

  for (const type of ["click", "dblclick", "contextmenu"] as const)
    on(type, (e) => {
      keys.flush();
      const modifier = e.ctrlKey || e.metaKey;
      logAction(type, { ...describeTarget(e.target), modifier });
    });
  for (const type of ["copy", "cut", "paste"] as const)
    on(type, (e) => {
      const text = e.clipboardData?.getData("text/plain");
      logAction(type, { ...describeTarget(e.target), length: text?.length });
    });
  for (const type of ["dragstart", "drop"] as const)
    on(type, (e) => logAction(type, describeTarget(e.target)));
  on("change", (e) => logAction("change", describeTarget(e.target)));

  window.addEventListener("focus", () => logAction("webview.focus"));
  window.addEventListener("blur", () => logAction("webview.blur"));
  document.addEventListener("visibilitychange", () =>
    logAction("visibility", { state: document.visibilityState }),
  );
}
