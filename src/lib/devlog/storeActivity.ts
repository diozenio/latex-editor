import { useApp } from "@/stores/app";
import { useProject } from "@/stores/project";
import { logAction } from "./log";
import { measureAsync } from "./measure";

type AppState = ReturnType<typeof useApp.getState>;
type ProjectState = ReturnType<typeof useProject.getState>;

function recordAppChanges(state: AppState, previous: AppState) {
  if (state.current !== previous.current)
    logAction("project.open", { project: state.current });
  if (state.ui !== previous.ui) logAction("ui", { ...state.ui });
  if (state.dialog !== previous.dialog)
    logAction("dialog", { kind: state.dialog?.kind });
  if (state.toasts.length > previous.toasts.length) {
    const toast = state.toasts[state.toasts.length - 1];
    logAction("toast", { kind: toast.kind, message: toast.message });
  }
}

function recordProjectChanges(state: ProjectState, previous: ProjectState) {
  if (state.active !== previous.active)
    logAction("tab.active", { file: state.active });
  if (state.tabs !== previous.tabs) logAction("tabs", { tabs: state.tabs });
  if (state.compiling !== previous.compiling)
    logAction("compiling", { compiling: state.compiling });
  if (state.result && state.result !== previous.result)
    logAction("compile.result", {
      ok: state.result.ok,
      durationMs: state.result.durationMs,
      logLength: state.result.log.length,
      diagnostics: state.result.diagnostics.length,
    });
  if (state.git && state.git !== previous.git)
    logAction("git.status", {
      branch: state.git.branch,
      changedFiles: state.git.files.length,
      ahead: state.git.ahead,
      behind: state.git.behind,
    });
}

function measureStoreMethods() {
  const project = useProject.getState();
  useProject.setState({
    load: (name) => measureAsync("project.load", () => project.load(name)),
    openFile: (path, line) =>
      measureAsync("project.openFile", () => project.openFile(path, line), {
        path,
      }),
    compile: () => measureAsync("project.compile", project.compile),
    onExternalChange: (paths) =>
      measureAsync(
        "project.externalChange",
        () => project.onExternalChange(paths),
        { paths },
      ),
  });
  const app = useApp.getState();
  useApp.setState({
    init: () => measureAsync("app.init", app.init),
    refreshProjects: () =>
      measureAsync("app.refreshProjects", app.refreshProjects),
  });
}

export function recordStoreActivity() {
  measureStoreMethods();
  useApp.subscribe(recordAppChanges);
  useProject.subscribe(recordProjectChanges);
}
