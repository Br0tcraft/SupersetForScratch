import { elseIfPass } from "./pass.js";
import { installElseIfEditor } from "./editor.js";

export default async function ({ addon, console }) {
  const Blockly = await addon.tab.traps.getBlockly();
  installElseIfEditor(addon, Blockly, console);
  addon.pipeline.registerPass(elseIfPass);
}
