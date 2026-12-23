import core from "../../lib/index.js";
import C from "../../lib/constants.js";
import _desugar from "../../lib/desugar.js";
import _resugar from "../../lib/resugar.js";

const { desugarTarget } = _desugar;
const { resugarTarget } = _resugar;

export const returnPass = {
  id: "return-blocks",
  order: 0,

  detect(vm) {
    const stage = vm.runtime.getTargetForStage();
    return !!(stage && stage.variables && stage.variables[C.STACK_ID]);
  },

  isSugarBlock: (b) => !!b && b.type === C.ADDON_RETURN,

  desugar(blocks, ctx) {
    const target = { name: ctx.name, blocks };
    const rctx = { warnings: ctx.warnings, tmpVars: new Set(), usesStack: false };
    desugarTarget(target, rctx);
    if (rctx.usesStack) ctx.declare(C.STACK_ID, C.STACK_NAME, "list");
    for (const tmp of rctx.tmpVars) ctx.declare(tmp, tmp, "");
    return target.blocks;
  },

  resugar(blocks, ctx) {
    const target = { name: "view", blocks };
    const rctx = { warnings: ctx.warnings, standaloneReporters: new Set() };
    resugarTarget(target, rctx);
    return core.markReporterCalls(target.blocks, rctx.standaloneReporters);
  },
};
