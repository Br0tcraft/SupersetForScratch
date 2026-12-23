import { opChainsPass } from "./pass.js";
import { installOpChainsEditor } from "./editor.js";

export default async function ({ addon, console }) {
  const Blockly = await addon.tab.traps.getBlockly();
  addon.onDisable(installOpChainsEditor(addon, Blockly, console));
  addon.pipeline.registerPass(opChainsPass);
}
