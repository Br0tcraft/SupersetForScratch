import C from "../../lib/constants.js";
import { returnPass } from "./pass.js";
import { createEditHooks } from "./edit-hooks.js";
import { wrapCalls, setMainWorkspace, setEnabled, collectReporters, resetPaletteSignature } from "./blocks.js";

const RETURN = C.ADDON_RETURN;
const RETURN_XML = `<block type="${RETURN}"><value name="VALUE"><shadow type="text"><field name="TEXT"></field></shadow></value></block>`;

export default async function ({ addon, console }) {
  const Blockly = await addon.tab.traps.getBlockly();
  const vm = addon.tab.traps.vm;

  setEnabled(true);
  addon.defineBlock({
    type: RETURN,
    json: { message0: "return %1", args0: [{ type: "input_value", name: "VALUE" }], extensions: ["colours_more", "shape_end"] },
    fallbackJson: {
      message0: "return %1",
      args0: [{ type: "input_value", name: "VALUE" }],
      previousStatement: null,
      colour: "#FF6680",
      colourSecondary: "#FF4D6A",
      colourTertiary: "#E64D66",
    },
  });
  wrapCalls(Blockly);

  addon.pipeline.registerPass(returnPass);
  addon.edit.use(createEditHooks({ Blockly, addon, log: console }));
  addon.tab.onWorkspace((ws) => {
    setMainWorkspace(ws);
    return () => setMainWorkspace(null);
  });
  addon.palette.add("PROCEDURE", {
    decorate(list, workspace) {
      const reporters = collectReporters(workspace);
      for (const el of list) {
        if (!el || el.tagName !== "block" || !el.querySelector || el.getAttribute("type") !== "procedures_call") continue;
        const m = el.querySelector("mutation");
        if (m && reporters.has(m.getAttribute("proccode"))) m.setAttribute("addonreporter", "true");
      }
    },
    xml: RETURN_XML,
  });

  const clearStack = () => {
    const stage = vm.runtime.getTargetForStage();
    const list = stage && stage.variables[C.STACK_ID];
    if (list && Array.isArray(list.value)) list.value.length = 0;
  };
  vm.runtime.on("PROJECT_STOP_ALL", clearStack);
  addon.self.addEventListener("disabled", () => {
    vm.runtime.removeListener("PROJECT_STOP_ALL", clearStack);
    setEnabled(false);
    resetPaletteSignature();
  });
}
