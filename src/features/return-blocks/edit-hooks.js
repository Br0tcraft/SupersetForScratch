import C from "../../lib/constants.js";
import { enforceReporterWarps, refreshProcedurePalette } from "./blocks.js";

export function createEditHooks({ Blockly, addon, log }) {
  function runStandaloneReporter({ blockId, vm, target, sync }) {
    const tmpId = C.TEMP_PREFIX + blockId;
    sync(true);

    const stage = vm.runtime.getTargetForStage();
    const stackVar = stage && stage.variables && stage.variables[C.STACK_ID];
    if (stackVar && Array.isArray(stackVar.value)) stackVar.value.length = 0;
    const tmpVar = stage && stage.lookupVariableById && stage.lookupVariableById(tmpId);
    if (tmpVar) tmpVar.value = "";

    try {
      vm.runtime.toggleScript(blockId, { target, stackClick: true });
    } catch (e) {
      log.warn("could not run reporter block", e);
      return;
    }

    let attempts = 0;
    const poll = () => {
      if (++attempts > 150) {
        log.warn("standalone reporter timed out", { blockId });
        return;
      }
      const running = vm.runtime.threads.some(
        (t) => t && t.target === target && t.topBlock === blockId && typeof t.status !== "undefined" && t.status !== 4 && !t.isKilled
      );
      if (running) {
        setTimeout(poll, 20);
        return;
      }
      const tmp = stage && stage.lookupVariableById && stage.lookupVariableById(tmpId);
      try {
        vm.runtime.visualReport(blockId, tmp && tmp.value);
      } catch (e) {}
    };
    setTimeout(poll, 20);
  }

  return {
    beforeSync(workspace) {
      if (addon.settings.get("enforceWarp")) enforceReporterWarps(workspace);
    },
    afterSync(workspace) {
      refreshProcedurePalette(workspace, Blockly);
    },
    onBlockClick(info) {
      if (info.wsBlock.type !== "procedures_call" || !info.wsBlock.addonReporter_) return false;
      runStandaloneReporter(info);
      return true;
    },
  };
}
