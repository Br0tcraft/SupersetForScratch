const MARKER_RE = /^\/\/\s*Superset For Scratch:\s*(\[[^\n\r]*\])/m;
const MODAL_ATTR = "data-superset-feature-modal";

export function parseFeatureComment(text) {
  if (typeof text !== "string") return null;
  const match = MARKER_RE.exec(text);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[1]);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : null;
  } catch {
    return null;
  }
}

function findStageComment(stage) {
  if (!stage || !stage.comments) return null;
  for (const [id, comment] of Object.entries(stage.comments)) {
    const ids = parseFeatureComment(comment && comment.text);
    if (ids) return { id, comment, ids };
  }
  return null;
}

export function syncProjectComment(vm, config, features) {
  const stage = vm && vm.runtime && vm.runtime.getTargetForStage && vm.runtime.getTargetForStage();
  if (!stage || !stage.comments) return;
  const enabledIds = features
    .map((f) => f.id)
    .filter((id) => config.features[id] && config.features[id].enabled);
  const existing = findStageComment(stage);
  const projectIds = [...new Set([...(existing ? existing.ids : []), ...enabledIds])];
  const text = `// Superset For Scratch: ${JSON.stringify(projectIds)}`;

  if (existing) {
    if (existing.comment.text !== text) {
      existing.comment.text = text;
    }
    return;
  }
  if (!enabledIds.length) return;

  if (typeof stage.createComment === "function") {
    stage.createComment(undefined, undefined, text, 20, 20, 260, 80, true);
  } else {
    const id = `ss-features-${Date.now()}`;
    stage.comments[id] = {
      id,
      blockId: null,
      x: 20,
      y: 20,
      width: 260,
      height: 80,
      minimized: true,
      text,
    };
  }
}

function showEnableModal(missingFeatures, onConfirm) {
  if (typeof document === "undefined") return;
  const existing = document.querySelector(`[${MODAL_ATTR}]`);
  if (existing) existing.remove();

  const overlay = document.createElement("div");
  overlay.setAttribute(MODAL_ATTR, "1");
  overlay.style.cssText = [
    "position:fixed", "inset:0", "z-index:10000",
    "background:rgba(0,0,0,0.5)", "display:flex",
    "align-items:center", "justify-content:center",
    "font-family:'Helvetica Neue',Helvetica,Arial,sans-serif",
  ].join(";");

  const modal = document.createElement("div");
  modal.style.cssText = [
    "background:#fff", "color:#575e75", "border-radius:10px",
    "width:min(28rem,92vw)", "box-shadow:0 8px 24px rgba(0,0,0,0.25)",
    "overflow:hidden", "border:4px solid rgba(255,255,255,0.25)",
  ].join(";");

  const header = document.createElement("div");
  header.style.cssText = [
    "background:#4c97ff", "color:#fff", "padding:12px 16px",
    "font-weight:700", "font-size:15px",
  ].join(";");
  header.textContent = "Superset For Scratch Features";

  const body = document.createElement("div");
  body.style.cssText = "padding:16px;font-size:14px;line-height:1.45;";

  const intro = document.createElement("p");
  intro.style.cssText = "margin:0 0 10px 0;";
  intro.textContent = "This project uses Superset For Scratch features that are currently disabled:";

  const list = document.createElement("ul");
  list.style.cssText = "margin:0 0 12px 0;padding-left:20px;";
  for (const feature of missingFeatures) {
    const li = document.createElement("li");
    li.textContent = feature.name || feature.id;
    list.appendChild(li);
  }

  const question = document.createElement("p");
  question.style.cssText = "margin:0;";
  question.textContent = "Enable these features now?";

  body.append(intro, list, question);

  const buttons = document.createElement("div");
  buttons.style.cssText = [
    "display:flex", "justify-content:flex-end", "gap:8px",
    "padding:0 16px 16px 16px",
  ].join(";");

  const close = () => overlay.remove();

  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.textContent = "Cancel";
  cancelBtn.style.cssText = [
    "padding:8px 16px", "border-radius:6px", "border:1px solid #d9d9d9",
    "background:#fff", "color:#575e75", "font-weight:700", "cursor:pointer",
  ].join(";");
  cancelBtn.addEventListener("click", close);

  const enableBtn = document.createElement("button");
  enableBtn.type = "button";
  enableBtn.textContent = "Enable";
  enableBtn.style.cssText = [
    "padding:8px 16px", "border-radius:6px", "border:none",
    "background:#4c97ff", "color:#fff", "font-weight:700", "cursor:pointer",
  ].join(";");
  enableBtn.addEventListener("click", () => {
    close();
    onConfirm();
  });

  buttons.append(cancelBtn, enableBtn);
  modal.append(header, body, buttons);
  overlay.appendChild(modal);
  document.body.appendChild(overlay);
}

export function installProjectFeatures(runtime) {
  const { vm } = runtime;
  if (!vm || typeof vm.on !== "function") return () => {};

  const checkProject = () => {
    const stage = vm.runtime && vm.runtime.getTargetForStage && vm.runtime.getTargetForStage();
    const found = findStageComment(stage);
    if (!found) return;
    const missing = found.ids
      .map((id) => runtime.features.find((f) => f.id === id))
      .filter((f) => f && (!runtime.config.features[f.id] || !runtime.config.features[f.id].enabled));
    if (!missing.length) return;

    showEnableModal(missing, () => {
      for (const f of missing) {
        runtime.config.features[f.id] = {
          ...(runtime.config.features[f.id] || {}),
          enabled: true,
        };
      }
      runtime.enqueue(async () => {
        await runtime.apply(runtime.config);
        if (typeof vm.refreshWorkspace === "function") vm.refreshWorkspace();
      });
    });
  };

  vm.on("PROJECT_LOADED", checkProject);
  checkProject();
  return () => {
    if (typeof vm.removeListener === "function") vm.removeListener("PROJECT_LOADED", checkProject);
  };
}
