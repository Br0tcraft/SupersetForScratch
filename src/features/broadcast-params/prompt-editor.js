import { buildMetaMap } from "./protocol.js";
import { applySignature } from "./pass.js";

const PANEL_ATTR = "data-superset-broadcast-params";

function broadcastType(Blockly) {
  return Blockly.BROADCAST_MESSAGE_VARIABLE_TYPE || "broadcast_msg";
}

function variablesOfType(workspace, type) {
  const map = workspace && workspace.getVariableMap && workspace.getVariableMap();
  if (!map || typeof map.getVariablesOfType !== "function") return [];
  return map.getVariablesOfType(type) || [];
}

function findByName(workspace, name, type) {
  if (!name) return null;
  const normalized = String(name).trim();
  return variablesOfType(workspace, type).find((variable) => variable.name === normalized) || null;
}

function getSignature(vm, bid) {
  const stage = vm.runtime.getTargetForStage();
  return (buildMetaMap(stage && stage.variables).get(bid) || []).map((entry) => ({
    orig: entry.index,
    name: entry.name,
  }));
}

function installStyles(body, panel, promptButtons) {
  const input = body.querySelector("input");
  const label = body.querySelector('[class*="prompt_label"]');
  const nativeButton = promptButtons && promptButtons.querySelector("button");
  if (label) panel.querySelector("[data-param-title]").className = label.className;
  if (input) {
    for (const field of panel.querySelectorAll("input")) {
      field.className = input.className;
      field.style.width = "auto";
    }
  }
  if (nativeButton) {
    const style = getComputedStyle(nativeButton);
    for (const button of panel.querySelectorAll("button")) {
      button.style.color = style.color;
      button.style.background = style.backgroundColor;
      button.style.border = style.border;
      button.style.borderRadius = style.borderRadius;
      button.style.font = style.font;
    }
  }
}

function createPanel(rows, body, buttons) {
  const panel = document.createElement("section");
  panel.setAttribute(PANEL_ATTR, "");
  panel.style.cssText = "margin-top:16px;text-align:left;width:100%;min-width:0;box-sizing:border-box";

  const title = document.createElement("div");
  title.dataset.paramTitle = "";
  title.textContent = "Parameters";
  title.style.cssText = "font-weight:600;margin-bottom:8px";

  const list = document.createElement("div");
  list.style.cssText = "display:grid;gap:8px;max-height:30vh;overflow:auto;overflow-x:hidden;padding:2px;min-width:0;box-sizing:border-box";

  const controls = document.createElement("div");
  controls.style.cssText = "display:flex;justify-content:flex-start;margin-top:8px";

  const button = (text, label, action) => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = text;
    element.setAttribute("aria-label", label);
    element.style.cssText = "padding:6px 10px;cursor:pointer;margin:0 6px 0 0";
    element.addEventListener("click", action);
    return element;
  };

  const render = () => {
    list.replaceChildren();
    rows.forEach((row, index) => {
      const item = document.createElement("div");
      item.style.cssText = "display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;flex-wrap:wrap";

      const name = document.createElement("input");
      name.type = "text";
      name.value = row.name;
      name.placeholder = `param${index + 1}`;
      name.maxLength = 100;
      name.setAttribute("aria-label", `Parameter ${index + 1} name`);
      name.style.cssText = "flex:1 1 12rem;min-width:0;max-width:100%;padding:7px;box-sizing:border-box";
      name.addEventListener("input", () => { row.name = name.value; });

      const moveUp = button("↑", `Move parameter ${index + 1} up`, () => {
        if (!index) return;
        [rows[index - 1], rows[index]] = [rows[index], rows[index - 1]];
        render();
      });
      const moveDown = button("↓", `Move parameter ${index + 1} down`, () => {
        if (index >= rows.length - 1) return;
        [rows[index + 1], rows[index]] = [rows[index], rows[index + 1]];
        render();
      });
      const remove = button("−", `Remove parameter ${index + 1}`, () => {
        rows.splice(index, 1);
        render();
      });
      item.append(name, moveUp, moveDown, remove);
      list.append(item);
    });
  };

  controls.append(button("+ Add parameter", "Add a parameter", () => {
    rows.push({ orig: null, name: `param${rows.length + 1}` });
    render();
    const fields = list.querySelectorAll("input");
    fields[fields.length - 1]?.focus();
  }));
  panel.append(title, list, controls);
  render();
  installStyles(body, panel, buttons);
  return panel;
}

function resolvePromptTarget(workspace, type, prompt, callback) {
  if (callback && callback.supersetParamsOnlyBid) {
    return { bid: callback.supersetParamsOnlyBid, mode: "params-only" };
  }
  const existing = findByName(workspace, prompt.defaultValue, type);
  if (existing) return { bid: existing.getId(), mode: "rename" };
  return { bid: null, mode: "new" };
}

function getComponentPrompt(component) {
  const prompt = component && component.state && component.state.prompt;
  return prompt && typeof prompt === "object" ? prompt : null;
}

export function openParameterPrompt(addon, Blockly, bid) {
  if (!bid) return false;
  const component = addon.tab.traps.getBlocksComponent();
  const workspace = addon.tab.traps.getWorkspace();
  if (!component || typeof component.handlePromptStart !== "function" || !workspace) return false;
  const variable = workspace.getVariableMap().getVariableById(bid);
  const name = variable ? variable.name : "message";
  const callback = () => {};
  callback.supersetParamsOnlyBid = bid;
  component.handlePromptStart(
    `Parameters for “${name}”`,
    name,
    callback,
    "Broadcast parameters",
    broadcastType(Blockly),
  );
  return true;
}

export function installPromptEditor(addon, Blockly, log) {
  const vm = addon.tab.traps.vm;
  const type = broadcastType(Blockly);
  const restoreCallbacks = new Set();
  let queued = false;
  let disposed = false;

  const applyWhenReady = (workspace, targetBid, mode, submittedName, rows) => {
    let attempts = 0;
    const apply = () => {
      if (disposed) return;
      let bid = targetBid;
      if (mode === "new") {
        const created = findByName(workspace, submittedName, type);
        bid = created ? created.getId() : null;
      }
      if (bid && vm.runtime.getTargetForStage()?.lookupVariableById(bid)) {
        try {
          addon.edit.flush();
          applySignature(addon, bid, rows);
        } catch (error) {
          log.error("could not apply broadcast parameters", error);
        }
        return;
      }
      if (++attempts < 40) setTimeout(apply, 50);
    };
    setTimeout(apply, 0);
  };

  const inspect = () => {
    queued = false;
    if (disposed) return;
    const component = addon.tab.traps.getBlocksComponent();
    const prompt = getComponentPrompt(component);
    if (!prompt || prompt.varType !== type || typeof prompt.callback !== "function") return;

    const body = document.querySelector('[class*="prompt_body_"]');
    const buttonRow = body && body.querySelector('[class*="prompt_button-row"]');
    if (!body || !buttonRow) return;
    const modal = body.closest('[class*="modal_modal-content"]');
    if (modal) {
      modal.style.setProperty("width", "min(38rem, 92vw)", "important");
      modal.style.setProperty("max-width", "92vw", "important");
      modal.style.setProperty("box-sizing", "border-box", "important");
      modal.style.setProperty("overflow-x", "hidden", "important");
    }
    body.style.maxWidth = "100%";
    body.style.minWidth = "0";
    body.style.boxSizing = "border-box";

    const workspace = addon.tab.traps.getWorkspace();
    if (!workspace) return;
    const activeCallback = prompt.callback;
    const existingWrapper = activeCallback.supersetParamsWrapped ? activeCallback : null;
    if (existingWrapper) {
      const panel = body.querySelector(`[${PANEL_ATTR}]`);
      if (panel) return;
    }

    const callback = existingWrapper ? existingWrapper.supersetOriginal : activeCallback;
    const target = existingWrapper ? existingWrapper.supersetTarget : resolvePromptTarget(workspace, type, prompt, callback);
    const rows = existingWrapper ? existingWrapper.supersetRows : (target.bid ? getSignature(vm, target.bid) : []);
    const initial = existingWrapper ? existingWrapper.supersetInitial : JSON.stringify(rows.map((row) => [row.orig, row.name]));
    const panel = createPanel(rows, body, buttonRow);
    buttonRow.parentNode.insertBefore(panel, buttonRow);

    const paramsOnly = target.mode === "params-only";
    if (paramsOnly) {
      body.querySelectorAll('[class*="prompt_label"]').forEach((element) => { element.style.display = "none"; });
      const input = body.querySelector("input");
      if (input && input.parentElement) input.parentElement.style.display = "none";
    }

    if (existingWrapper) return;

    const wrapped = function (input, ...args) {
      const name = String(input || "").trim();
      const result = paramsOnly ? undefined : callback.call(this, input, ...args);
      const clean = rows.map((row) => ({ orig: row.orig, name: row.name.trim() })).filter((row) => row.name);
      const changed = JSON.stringify(clean.map((row) => [row.orig, row.name])) !== initial;
      if (changed || (target.mode === "new" && clean.length)) {
        applyWhenReady(workspace, target.bid, target.mode, name, clean);
      }
      return result;
    };
    wrapped.supersetParamsWrapped = true;
    wrapped.supersetOriginal = callback;
    wrapped.supersetTarget = target;
    wrapped.supersetRows = rows;
    wrapped.supersetInitial = initial;
    wrapped.supersetParamsOnlyBid = callback.supersetParamsOnlyBid;
    prompt.callback = wrapped;
    restoreCallbacks.add(() => {
      if (prompt.callback === wrapped) prompt.callback = callback;
    });
  };

  const schedule = () => {
    if (queued || disposed) return;
    queued = true;
    requestAnimationFrame(inspect);
  };
  const observer = new MutationObserver(schedule);
  observer.observe(document.body, { childList: true, subtree: true });
  schedule();

  return () => {
    disposed = true;
    observer.disconnect();
    for (const restore of restoreCallbacks) restore();
    restoreCallbacks.clear();
    document.querySelectorAll(`[${PANEL_ATTR}]`).forEach((panel) => panel.remove());
  };
}
