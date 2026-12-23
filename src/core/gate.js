const STRUCTURAL_EVENTS = new Set([
  "create",
  "delete",
  "change",
  "move",
  "block_create",
  "block_delete",
  "block_change",
  "block_move",
]);
const FLUSH_ON = new Set(["endDrag"]);
const SYNC_MS = 150;

export function installGate({ Blockly, vm, workspace, pipeline, hooks, log }) {
  const nativeListener = vm.blockListener;
  let active = pipeline.usesSuperset();
  let timer = null;
  let dirtyTarget = null;

  const eachHook = (name, ...args) => {
    for (const h of [...hooks]) {
      if (typeof h[name] !== "function") continue;
      try {
        h[name](...args);
      } catch (e) {
        log.warn(`edit hook ${name} failed`, e);
      }
    }
  };

  const commitWorkspace = (target, refresh = true) => {
    eachHook("beforeSync", workspace);
    const dom = Blockly.Xml.workspaceToDom(workspace);
    const res = pipeline.commit(target, new XMLSerializer().serializeToString(dom));
    res.warnings.forEach((w) => log.warn(w));
    if (refresh) eachHook("afterSync", workspace);
  };

  const sync = (force = false) => {
    clearTimeout(timer);
    timer = null;
    if (!force && !dirtyTarget) return;
    const id = dirtyTarget || (vm.editingTarget && vm.editingTarget.id);
    dirtyTarget = null;
    if (!vm.editingTarget || vm.editingTarget.id !== id) return;
    try {
      commitWorkspace(vm.editingTarget);
    } catch (e) {
      log.error("could not convert the workspace to vanilla blocks (VM left unchanged)", e);
    }
  };
  const schedule = () => {
    dirtyTarget = vm.editingTarget && vm.editingTarget.id;
    clearTimeout(timer);
    timer = setTimeout(sync, SYNC_MS);
  };

  const touchesSugarBlock = (e) => {
    const ids = e.ids || (e.blockId ? [e.blockId] : []);
    return ids.some((id) => pipeline.isSugarBlock(workspace.getBlockById(id)));
  };

  const handleSpecialClick = (blockId) => {
    if (!blockId) return false;
    const wsBlock = workspace.getBlockById(blockId);
    if (!wsBlock) return false;
    if (typeof wsBlock.getParent === "function" && wsBlock.getParent()) return false;
    const target = vm.editingTarget;
    if (!target || !target.blocks) return false;
    const vmBlock = target.blocks.getBlock(blockId);
    if (!vmBlock) return false;

    const info = { blockId, wsBlock, vmBlock, target, sync, vm, workspace };
    for (const h of [...hooks]) {
      if (typeof h.onBlockClick !== "function") continue;
      try {
        if (h.onBlockClick(info)) return true;
      } catch (e) {
        log.warn("edit hook onBlockClick failed", e);
      }
    }

    if (!vmBlock.topLevel) {
      let topId = blockId;
      let cur = vmBlock;
      for (let i = 0; cur && cur.parent && i < 1000; i++) {
        topId = cur.parent;
        cur = target.blocks.getBlock(topId);
      }
      const isHat = !!(cur && cur.opcode && /^(event_when|control_start_as_clone|procedures_definition)/.test(cur.opcode));
      if (cur && cur.topLevel && !isHat) {
        try {
          vm.runtime.toggleScript(topId, { target, stackClick: true });
          return true;
        } catch (e) {
          log.warn("could not run stack", e);
        }
      }
    }
    return false;
  };

  const gateListener = (e) => {
    if (!active && STRUCTURAL_EVENTS.has(e.type) && touchesSugarBlock(e)) active = true;
    if (!active) return nativeListener(e);

    const isClick =
      (e.type === "click" && e.targetType === "block") || e.element === "stackclick" || e.type === "stackclick";
    if (isClick && e.blockId) {
      if (handleSpecialClick(e.blockId)) return undefined;
      return nativeListener(e);
    }
    if (STRUCTURAL_EVENTS.has(e.type)) {
      schedule();
      return undefined;
    }
    if (FLUSH_ON.has(e.type) || FLUSH_ON.has(e.element)) sync();
    return nativeListener(e);
  };

  const onPointerDown = () => sync();
  document.addEventListener("pointerdown", onPointerDown, true);

  const offBeforeView = pipeline.onBeforeView(() => {
    if (dirtyTarget && vm.editingTarget && dirtyTarget !== vm.editingTarget.id) {
      const old = vm.runtime.getTargetById(dirtyTarget);
      clearTimeout(timer);
      dirtyTarget = null;
      if (old) {
        try {
          commitWorkspace(old, false);
        } catch (e) {
          log.error("could not save the previous sprite's edits", e);
        }
      }
    }
    active = pipeline.usesSuperset();
  });

  workspace.removeChangeListener(nativeListener);
  workspace.addChangeListener(gateListener);

  return {
    workspace,
    flush: () => sync(),
    uninstall() {
      sync();
      document.removeEventListener("pointerdown", onPointerDown, true);
      offBeforeView();
      workspace.removeChangeListener(gateListener);
      workspace.addChangeListener(nativeListener);
    },
  };
}
