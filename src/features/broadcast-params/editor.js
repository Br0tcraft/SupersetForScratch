import {
  ARG_INPUT, HAT, MENU, PARAM, SEND_OPS, buildMetaMap,
} from "./protocol.js";
import { applySignature } from "./pass.js";
import { openParameterPrompt } from "./prompt-editor.js";

function blockBid(block) {
  if (!block) return null;
  if (block.type === HAT) return block.getFieldValue("BROADCAST_OPTION");
  if (block.type === PARAM) return block.bpBid_ || null;
  const direct = block.getFieldValue && block.getFieldValue("BROADCAST_OPTION");
  if (direct) return direct;
  const menu = block.getInputTargetBlock("BROADCAST_INPUT");
  if (menu && menu.type === MENU) return menu.getFieldValue("BROADCAST_OPTION") || null;
  const input = block.getInput("BROADCAST_INPUT");
  const field = input && input.fieldRow && input.fieldRow.find((item) => item.name === "BROADCAST_OPTION");
  return field && field.getValue ? field.getValue() : null;
}

function variableMeta(vm, bid) {
  const stage = vm.runtime.getTargetForStage();
  return buildMetaMap(stage && stage.variables).get(bid) || [];
}

function openSignatureEditor(addon, bid, refreshAll) {
  if (!bid) return;
  const vm = addon.tab.traps.vm;
  addon.edit.flush();
  const current = variableMeta(vm, bid);
  const rows = current.map((parameter) => ({ orig: parameter.index, name: parameter.name }));
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-labelledby", "superset-broadcast-params-title");
  dialog.style.cssText = "border:0;border-radius:12px;padding:20px;max-width:440px;width:calc(100% - 40px);box-shadow:0 12px 40px #0005;font:14px system-ui;color:#222";
  const title = document.createElement("h2");
  title.id = "superset-broadcast-params-title";
  title.textContent = "Broadcast parameters";
  title.style.cssText = "font-size:18px;margin:0 0 8px";
  const help = document.createElement("p");
  help.textContent = "Add parameters, rename them, or reorder them. Drag rows with the handle; existing values are preserved when possible.";
  help.style.cssText = "margin:0 0 12px;color:#555;line-height:1.4";
  const list = document.createElement("div");
  list.style.cssText = "display:grid;gap:8px;max-height:42vh;overflow:auto";
  const buttons = document.createElement("div");
  buttons.style.cssText = "display:flex;justify-content:space-between;gap:8px;margin-top:16px";
  const rowsList = rows;
  let dragging = null;
  const redraw = () => {
    list.replaceChildren();
    rowsList.forEach((row, index) => {
      const line = document.createElement("div");
      line.draggable = true;
      line.style.cssText = "display:flex;align-items:center;gap:8px";
      line.addEventListener("dragstart", () => { dragging = index; });
      line.addEventListener("dragover", (event) => event.preventDefault());
      line.addEventListener("drop", (event) => {
        event.preventDefault();
        if (dragging == null || dragging === index) return;
        const [moved] = rowsList.splice(dragging, 1);
        rowsList.splice(index, 0, moved);
        dragging = null;
        redraw();
      });
      const handle = document.createElement("span");
      handle.textContent = "⋮⋮";
      handle.title = "Drag to reorder";
      handle.setAttribute("aria-hidden", "true");
      handle.style.cssText = "cursor:grab;color:#777;user-select:none";
      const input = document.createElement("input");
      input.type = "text";
      input.value = row.name;
      input.maxLength = 100;
      input.setAttribute("aria-label", `Parameter ${index + 1} name`);
      input.placeholder = `param${index + 1}`;
      input.style.cssText = "flex:1;min-width:0;padding:8px;border:1px solid #bbb;border-radius:6px";
      input.addEventListener("input", () => { row.name = input.value; });
      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "Remove";
      remove.addEventListener("click", () => { rowsList.splice(index, 1); redraw(); });
      line.append(handle, input, remove);
      list.append(line);
    });
  };
  const button = (text, action, primary = false) => {
    const element = document.createElement("button");
    element.type = "button";
    element.textContent = text;
    element.style.cssText = `padding:8px 12px;border:0;border-radius:6px;cursor:pointer;${primary ? "background:#4c97ff;color:white" : "background:#eee;color:#222"}`;
    element.addEventListener("click", action);
    return element;
  };
  const cancel = button("Cancel", () => dialog.close());
  const save = button("Save", () => {
    const cleaned = rowsList.map((row) => ({ orig: row.orig, name: row.name.trim() })).filter((row) => row.name);
    try {
      applySignature(addon, bid, cleaned);
      dialog.close();
      refreshAll();
    } catch (error) {
      addon.console.error("could not update broadcast parameters", error);
      help.textContent = error.message || "Could not update the signature.";
      help.style.color = "#b00020";
    }
  }, true);
  buttons.append(button("+ Add parameter", () => {
    rowsList.push({ orig: null, name: `param${rowsList.length + 1}` });
    redraw();
    const inputs = list.querySelectorAll("input");
    inputs[inputs.length - 1]?.focus();
  }), document.createElement("span"), cancel, save);
  dialog.append(title, help, list, buttons);
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  document.body.append(dialog);
  redraw();
  if (typeof dialog.showModal === "function") dialog.showModal();
  else dialog.setAttribute("open", "");
}

function parseDom(xml) {
  const root = new DOMParser().parseFromString(xml, "text/xml").documentElement;
  return root.nodeName === "xml" ? root.firstElementChild : root;
}

export function installBroadcastEditor(addon, Blockly, log) {
  const vm = addon.tab.traps.vm;
  const restore = [];
  const definitions = Blockly.Blocks;
  const originalParamDefinition = definitions[PARAM];
  if (!definitions[PARAM]) {
    definitions[PARAM] = {
      init() {
        this.appendDummyInput().appendField(new Blockly.FieldLabel("parameter"), "PARAM_LABEL");
        this.setOutput(true, "String");
        try { this.setColour(Blockly.Colours?.event?.primary || "#FFBF00"); } catch { this.setColour("#FFBF00"); }
        this.bpBid_ = "";
        this.bpIndex_ = NaN;
      },
      setParameter(bid, index, label = "parameter") {
        this.bpBid_ = bid || "";
        this.bpIndex_ = Number(index);
        this.getField("PARAM_LABEL")?.setValue(label);
      },
      mutationToDom() {
        const mutation = document.createElement("mutation");
        mutation.setAttribute("bid", this.bpBid_ || "");
        mutation.setAttribute("index", Number.isNaN(this.bpIndex_) ? "" : String(this.bpIndex_));
        return mutation;
      },
      domToMutation(mutation) {
        const storedBid = mutation.getAttribute("bid") || "";
        let bid = storedBid;
        if (!variableMeta(vm, bid).length) {
          try { bid = decodeURIComponent(storedBid); } catch { }
        }
        const index = Number(mutation.getAttribute("index"));
        const entry = variableMeta(vm, bid).find((parameter) => parameter.index === index);
        this.setParameter(bid, index, entry ? entry.name : "parameter");
      },
    };
    restore.push(() => {
      if (definitions[PARAM] !== originalParamDefinition) {
        if (originalParamDefinition) definitions[PARAM] = originalParamDefinition;
        else delete definitions[PARAM];
      }
    });
  }

  function buildSlots(block, count, metadata = []) {
    const events = Blockly.Events;
    if (events && events.disable) events.disable();
    try {
      for (const input of block.inputList.slice()) {
        if (input.name && input.name.startsWith(ARG_INPUT)) block.removeInput(input.name, true);
      }
      block.addonLabels_ = [];
      for (let index = 0; index < count; index++) {
        const input = block.appendValueInput(`${ARG_INPUT}p${index}`);
        const label = new Blockly.FieldLabel(metadata[index]?.name || `param${index + 1}`);
        input.appendField(label);
        block.addonLabels_.push(label);
        if (input.connection?.setShadowDom) {
          const shadow = parseDom('<shadow type="text"><field name="TEXT"></field></shadow>');
          if (shadow) input.connection.setShadowDom(shadow);
        }
      }
      block.addonCount_ = count;
      if (count) block.setInputsInline(true);
      else if (block.addonOriginalInline_ !== undefined) block.setInputsInline(block.addonOriginalInline_);
    } finally {
      if (events && events.enable) events.enable();
    }
  }

  const dropdownActionValue = "__superset_edit_broadcast_parameters__";
  const wrappedDropdownFields = new WeakSet();
  function installDropdownAction(field) {
    if (!field || wrappedDropdownFields.has(field) || typeof field.getOptions !== "function" || typeof field.setValue !== "function") return;
    const getOptions = field.getOptions;
    const setValue = field.setValue;
    field.getOptions = function (...args) {
      const options = getOptions.apply(this, args) || [];
      if (options.some((option) => Array.isArray(option) && option[1] === dropdownActionValue)) return options;
      return [...options, ["Edit broadcast parameters…", dropdownActionValue]];
    };
    field.setValue = function (value, ...args) {
      if (value === dropdownActionValue) {
        const bid = this.getValue && this.getValue();
        if (!openParameterPrompt(addon, Blockly, bid)) {
          openSignatureEditor(addon, bid, () => {
            const workspace = addon.tab.traps.getWorkspace();
            if (workspace) refreshAll(workspace);
          });
        }
        return;
      }
      return setValue.call(this, value, ...args);
    };
    wrappedDropdownFields.add(field);
    restore.push(() => {
      field.getOptions = getOptions;
      field.setValue = setValue;
      wrappedDropdownFields.delete(field);
    });
  }

  for (const type of SEND_OPS) {
    const definition = definitions[type];
    if (!definition || definition.__supersetBroadcastWrapped) continue;
    const originalInit = definition.init;
    const originalDom = definition.domToMutation;
    const originalMutation = definition.mutationToDom;
    definition.init = function (...args) {
      originalInit.apply(this, args);
      this.addonCount_ = 0;
      this.addonLabels_ = [];
      this.addonOriginalInline_ = this.inputsInline;
      const block = this;
      const baseDomToMutation = block.domToMutation;
      const baseMutationToDom = block.mutationToDom;
      block.domToMutation = function (xml) {
        if (baseDomToMutation) baseDomToMutation.call(this, xml);
        if (xml?.getAttribute?.("addonbroadcast") === "true") {
          let count = 0;
          try { count = JSON.parse(xml.getAttribute("argumentids") || "[]").length; } catch { }
          buildSlots(this, count);
        }
      };
      block.mutationToDom = function (...mutationArgs) {
        const mutation = baseMutationToDom ? baseMutationToDom.apply(this, mutationArgs) : null;
        if (!this.addonCount_) return mutation;
        const node = mutation || document.createElement("mutation");
        node.setAttribute("addonbroadcast", "true");
        node.setAttribute("argumentids", JSON.stringify(Array.from({ length: this.addonCount_ }, (_, index) => `p${index}`)));
        return node;
      };
    };
    definition.__supersetBroadcastWrapped = true;
    restore.push(() => {
      definition.init = originalInit;
      definition.domToMutation = originalDom;
      definition.mutationToDom = originalMutation;
      delete definition.__supersetBroadcastWrapped;
    });
  }

  const CHIP_FIELD = "ADDON_BP_CHIP_";

  const chipColours = (hat) => {
    let fill = "#FFAB19";
    let stroke = "#CC9900";
    try {
      const style = hat.style || {};
      fill = style.colourSecondary || hat.colourSecondary_ || (hat.getColour && hat.getColour()) || fill;
      stroke = style.colourTertiary || hat.colourTertiary_ || stroke;
    } catch { }
    return { fill, stroke };
  };

  const makeChipField = (name) => {
    const chip = new Blockly.FieldLabel(name);
    const px = 8;
    const shiftX = px + 2;
    const origRender = chip.render_ && chip.render_.bind(chip);
    if (origRender) {
      chip.render_ = function () {
        origRender();
        if (this.size_) this.size_.width += shiftX + px + 4;
      };
    }
    return chip;
  };

  const styleChip = (chip, colours) => {
    const root = chip.getSvgRoot && chip.getSvgRoot();
    if (!root) return false;
    const text = root.querySelector("text");
    if (!text) return false;
    const px = 8;
    const py = 3;
    text.style.fill = "#FFFFFF";
    if (text.dataset.bpBase === undefined) text.dataset.bpBase = String(parseFloat(text.getAttribute("x") || "0") || 0);
    text.setAttribute("x", String(parseFloat(text.dataset.bpBase) + px));
    let box;
    try { box = text.getBBox(); } catch { return false; }
    if (!box || box.width <= 0 || box.height <= 0) return false;
    const x = box.x - px;
    const y = box.y - py;
    const w = box.width + px * 2;
    const h = box.height + py * 2;
    const r = h / 2;
    const d = `M ${x + r},${y} H ${x + w - r} A ${r},${r} 0 0 1 ${x + w - r},${y + h} H ${x + r} A ${r},${r} 0 0 1 ${x + r},${y} Z`;
    let bg = root.querySelector(".addon-bp-chip-bg");
    if (!bg) {
      bg = document.createElementNS("http://www.w3.org/2000/svg", "path");
      bg.setAttribute("class", "addon-bp-chip-bg");
      bg.setAttribute("stroke-width", "1");
      root.insertBefore(bg, text);
    }
    bg.setAttribute("fill", colours.fill);
    bg.setAttribute("stroke", colours.stroke);
    bg.setAttribute("d", d);
    return true;
  };

  const startParamDrag = (hat, index, label, ev) => {
    const ws = hat.workspace;
    const bid = blockBid(hat);
    if (!bid || !ws) return;
    Blockly.Events.setGroup(true);
    try {
      const nb = ws.newBlock(PARAM);
      nb.setParameter(bid, index, label);
      nb.initSvg();
      nb.render();
      const pt = Blockly.utils.svgMath.screenToWsCoordinates(ws, new Blockly.utils.Coordinate(ev.clientX, ev.clientY));
      nb.moveTo(new Blockly.utils.Coordinate(pt.x - 8, pt.y - 8));
      Blockly.Events.fire(new Blockly.Events.BlockCreate(nb));
      const down = new PointerEvent("pointerdown", {
        clientX: ev.clientX,
        clientY: ev.clientY,
        pointerId: ev.pointerId,
        pointerType: ev.pointerType,
        button: 0,
        buttons: 1,
        bubbles: true,
      });
      const gesture = ws.getGesture(down);
      if (!gesture) throw new Error("no gesture");
      gesture.handleBlockStart(down, nb);
      gesture.handleWsStart(down, ws);
    } catch (error) {
      Blockly.Events.setGroup(false);
      log.warn("could not start dragging a parameter", error);
    }
  };

  const bindChipDrag = (hat, chip, index, label) => {
    const root = chip.getSvgRoot && chip.getSvgRoot();
    if (!root) return false;
    root.style.cursor = "grab";
    root.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || hat.isInFlyout) return;
      e.stopPropagation();
      const sx = e.clientX;
      const sy = e.clientY;
      const done = () => {
        document.removeEventListener("pointermove", move, true);
        document.removeEventListener("pointerup", done, true);
      };
      const move = (ev) => {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        done();
        startParamDrag(hat, index, label, ev);
      };
      document.addEventListener("pointermove", move, true);
      document.addEventListener("pointerup", done, true);
    });
    return true;
  };

  const refreshHat = (block, metadata) => {
    if (!block || block.isInFlyout) return;
    const bid = blockBid(block);
    const entries = (bid && metadata.get(bid)) || [];
    const key = `${bid}|${entries.map((entry) => entry.name).join("\u0001")}`;
    let rebuilt = false;
    if (key !== block.addonChipKey_) {
      block.addonChipKey_ = key;
      rebuilt = true;
      const input = block.inputList && block.inputList[0];
      if (!input) return;
      for (let i = 0; i < (block.addonChipCount_ || 0); i++) {
        try { input.removeField(CHIP_FIELD + i); } catch { }
      }
      block.addonChips_ = [];
      let missingSvg = false;
      entries.forEach((entry, i) => {
        const chip = makeChipField(entry.name);
        input.appendField(chip, CHIP_FIELD + i);
        block.addonChips_.push(chip);
        if (!bindChipDrag(block, chip, entry.index, entry.name)) missingSvg = true;
      });
      block.addonChipCount_ = entries.length;
      if (missingSvg) block.addonChipKey_ = null;
      if (block.rendered) block.render();
    }
    const colours = chipColours(block);
    const styleKey = colours.fill + colours.stroke;
    if (rebuilt || block.addonChipStyle_ !== styleKey) {
      let ok = true;
      for (const chip of block.addonChips_ || []) if (!styleChip(chip, colours)) ok = false;
      block.addonChipStyle_ = ok ? styleKey : null;
    }
  };

  const refreshAll = (workspace) => {
    const stage = vm.runtime.getTargetForStage();
    const metadata = buildMetaMap(stage && stage.variables);
    for (const block of workspace.getAllBlocks(false)) {
      if (block.type === MENU || block.type === HAT) installDropdownAction(block.getField && block.getField("BROADCAST_OPTION"));
      if (block.type === HAT) {
        refreshHat(block, metadata);
        continue;
      }
      if (!SEND_OPS.includes(block.type)) continue;
      const bid = blockBid(block);
      const entries = (bid && metadata.get(bid)) || [];
      if (block.addonCount_ !== entries.length) buildSlots(block, entries.length, entries);
      else (block.addonLabels_ || []).forEach((label, index) => label.setValue(entries[index]?.name || `param${index + 1}`));
      if (block.rendered) block.render();
    }
  };

  const registry = Blockly.ContextMenuRegistry?.registry;
  const menuId = "supersetBroadcastParamsEdit";
  if (registry && Blockly.ContextMenuRegistry.ScopeType?.BLOCK) {
    try {
      registry.register({
      id: menuId,
      scopeType: Blockly.ContextMenuRegistry.ScopeType.BLOCK,
      displayText: "Edit broadcast parameters…",
      weight: 100,
      preconditionFn: ({ block }) => block && (SEND_OPS.includes(block.type) || block.type === HAT || block.type === PARAM) && !block.isInFlyout ? "enabled" : "hidden",
      callback: ({ block }) => {
        const bid = blockBid(block);
        if (openParameterPrompt(addon, Blockly, bid)) return;
        openSignatureEditor(addon, bid, () => {
          const workspace = addon.tab.traps.getWorkspace();
          if (workspace) refreshAll(workspace);
        });
      },
      });
      restore.push(() => { try { registry.unregister(menuId); } catch { } });
    } catch (error) {
      log.warn("block context menu registration failed; broadcast dropdown editing remains available", error);
    }
  } else {
    log.warn("scratch-blocks context menu registry unavailable; broadcast parameters can still be edited from broadcast dropdowns");
  }

  const removeWorkspace = addon.tab.onWorkspace((workspace) => {
    const onChange = () => refreshAll(workspace);
    const onSignatureChange = (event) => {
      if (!event.detail || !event.detail.bid) return;
      setTimeout(onChange, 0);
    };
    workspace.addChangeListener(onChange);
    refreshAll(workspace);
    const onUpdate = () => setTimeout(onChange, 0);
    window.addEventListener("scratch-superset-broadcast-signature", onSignatureChange);
    vm.on("workspaceUpdate", onUpdate);
    return () => {
      workspace.removeChangeListener(onChange);
      window.removeEventListener("scratch-superset-broadcast-signature", onSignatureChange);
      vm.removeListener("workspaceUpdate", onUpdate);
    };
  });
  restore.push(removeWorkspace);

  return () => { while (restore.length) restore.pop()(); };
}
