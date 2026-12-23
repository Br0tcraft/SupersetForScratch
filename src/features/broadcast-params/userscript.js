import { bindPassVm, migrateLegacyBroadcastVars } from "./pass.js";
import { installBroadcastEditor } from "./editor.js";
import { installPromptEditor } from "./prompt-editor.js";

export default async function ({ addon, console }) {
  const Blockly = await addon.tab.traps.getBlockly();
  const vm = addon.tab.traps.vm;
  addon.pipeline.registerPass(bindPassVm(vm));
  const migratedTargets = migrateLegacyBroadcastVars(addon);
  if (migratedTargets) console.info(`migrated Broadcast+ parameters in ${migratedTargets} target(s)`);
  addon.pipeline.cleanupOrphans();
  addon.onDisable(installBroadcastEditor(addon, Blockly, console));
  addon.onDisable(installPromptEditor(addon, Blockly, console));
}
