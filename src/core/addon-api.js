import { defineBlock } from "./blocks-api.js";
import { patchToolboxXML } from "./toolbox-patch.js";

export function createAddon(rt, feature, initialSettings) {
  const disposers = [];
  const track = (fn) => {
    disposers.push(fn);
    return fn;
  };
  const selfTarget = new EventTarget();
  const settingsTarget = new EventTarget();
  const values = { ...initialSettings };
  const log = rt.log.scope(feature.id);

  const addon = {
    id: feature.id,
    console: log,
    self: {
      id: feature.id,
      addEventListener: (...a) => selfTarget.addEventListener(...a),
      removeEventListener: (...a) => selfTarget.removeEventListener(...a),
    },
    settings: {
      get: (k) => values[k],
      addEventListener: (...a) => settingsTarget.addEventListener(...a),
      removeEventListener: (...a) => settingsTarget.removeEventListener(...a),
    },
    tab: {
      traps: {
        vm: rt.vm,
        getBlockly: async () => rt.Blockly,
        getWorkspace: () => rt.workspace,
        getBlocksComponent: () => rt.component || null,
      },
      onWorkspace: (cb) => track(rt.onWorkspace(cb)),
    },
    workspace: {
      refresh: () => rt.refreshSoon(),
    },
    pipeline: {
      registerPass: (pass) => track(rt.pipeline.registerPass(pass)),
      transaction: (build) => rt.pipeline.transaction(build),
      transformTargets: (transform) => rt.pipeline.transformTargets(transform),
      ensureHiddenVars: (vars) => rt.pipeline.ensureHiddenVars(vars),
      deleteHiddenVars: (ids) => rt.pipeline.deleteHiddenVars(ids),
      cleanupOrphans: () => rt.pipeline.cleanupOrphans(),
    },
    edit: {
      use(hooks) {
        rt.editHooks.add(hooks);
        return track(() => rt.editHooks.delete(hooks));
      },
      flush: () => rt.gate && rt.gate.flush(),
    },
    palette: {
      add: (category, contrib) => addon.tab.onWorkspace((ws) => rt.palette.add(ws, category, contrib)),
      patchToolbox: (transform) => {
        const off = patchToolboxXML(rt.component, transform, log);
        rt.refreshSoon();
        return track(() => { off(); rt.refreshSoon(); });
      },
    },
    defineBlock: (def) => defineBlock(rt.Blockly, log, def),
    onDisable: (fn) => void track(fn),

    _updateSettings(next) {
      for (const [key, value] of Object.entries(next)) {
        if (values[key] === value) continue;
        values[key] = value;
        settingsTarget.dispatchEvent(new CustomEvent("change", { detail: { key, value } }));
      }
    },
    _dispose() {
      try {
        selfTarget.dispatchEvent(new Event("disabled"));
      } catch (e) {
        log.warn("disabled listener failed", e);
      }
      for (const fn of disposers.splice(0).reverse()) {
        try {
          fn();
        } catch (e) {
          log.warn("cleanup failed", e);
        }
      }
    },
  };
  return addon;
}
