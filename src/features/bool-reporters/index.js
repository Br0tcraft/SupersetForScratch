import * as P from "./pass.js";
import { injectBooleanBlocks } from "./toolbox.js";

const { EB, OPCODE, SPECS, ownVarId, newVarId } = P;

export default {
  id: "bool-reporters",
  name: "Extended Booleans",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "boolean", color: "#59c059" },
  description: "visible?, clone?, pen down? and draggable? blocks.",
  defaultEnabled: true,
  settings: [],
  load: async ({ addon, console }) => {
    const vm = addon.tab.traps.vm;
    const runtime = vm.runtime;
    let active = true;
    addon.onDisable(() => {
      active = false;
    });
    for (const [key, s] of Object.entries(SPECS)) {
      const base = {
        type: OPCODE + key,
        message0: `${s.name}?`,
        output: "Boolean",
        outputShape: 1,
      };
      const plain = { ...base, colour: s.color, colourSecondary: s.color, colourTertiary: "#575E75" };
      const ext = { visible: "colours_looks", clone: "colours_control", draggable: "colours_sensing" }[key];
      addon.defineBlock({
        type: base.type,
        json: ext ? { ...base, extensions: [ext, "output_boolean"] } : plain,
        fallbackJson: plain,
      });
    }

    addon.pipeline.registerPass({
      id: "bool-reporters",
      order: 100,
      detect: () => runtime.targets.some((t) => Object.keys(t.variables).some((id) => id.startsWith(EB))),
      isSugarBlock: (b) => !!b && b.type.startsWith(OPCODE),
      desugar: P.desugar,
      resugar: P.resugar,
    });

    const rebuild = (wanted, initialVars = [], deleteVars = [], variableIds = new Map()) =>
      addon.pipeline.transaction((tx) => {
        const vars = [...initialVars];
        const changed = tx.transformTargets((blocks, target) => {
          if (!wanted.has(target)) return false;
          P.resugar(blocks);
          const next = P.desugar(blocks, {
            target,
            name: target.getName(),
            variableIds: variableIds.get(target),
            declare: (id, name, type, opts) => vars.push({ id, name, type, target, value: opts.value }),
          });
          for (const id of Object.keys(blocks)) delete blocks[id];
          Object.assign(blocks, next);
          return true;
        });
        tx.ensureHiddenVars(vars);
        tx.deleteVariables(deleteVars);
        return changed;
      });

    const needsMigration = new Set();
    for (const target of runtime.targets) {
      if (target.isStage || !target.isOriginal) continue;
      const blocks = JSON.parse(vm.toJSON(target.id)).blocks || {};
      if (Object.keys(target.variables || {}).some((id) => id.startsWith(EB)) || P.hasTrackableSetter(blocks)) {
        needsMigration.add(target);
      }
    }
    if (needsMigration.size) {
      rebuild(needsMigration);
    }

    addon.palette.patchToolbox((xml) =>
      injectBooleanBlocks(xml, active && !!vm.editingTarget && !vm.editingTarget.isStage)
    );

    const repair = () => {
      const seen = new Set();
      const broken = new Set();
      const repairVars = [];
      const repairDeletes = [];
      const repairIds = new Map();
      for (const t of runtime.targets) {
        if (t.isStage || !t.isOriginal) continue;
        for (const id of Object.keys(t.variables).filter((v) => v.startsWith(EB))) {
          if (seen.has(id)) {
            const key = id.slice(EB.length).split("::")[0];
            const { name, value } = t.variables[id];
            repairDeletes.push({ id, target: t });
            const replacementId = newVarId(key);
            repairVars.push({ id: replacementId, name, value, target: t });
            repairIds.set(t, { ...(repairIds.get(t) || {}), [key]: replacementId });
            broken.add(t);
          }
          seen.add(id);
        }
        const blocks = Object.values(t.blocks._blocks);
        const defined = new Set(
          blocks.filter((b) => b.opcode === "procedures_prototype").map((b) => b.mutation.proccode)
        );
        const orphan = (b) =>
          b.opcode === "procedures_call" && b.mutation.proccode.startsWith(EB) && !defined.has(b.mutation.proccode);
        if (blocks.some(orphan)) {
          for (const b of blocks.filter(orphan)) {
            const key = b.mutation.proccode.slice(EB.length).split(" ")[0];
            if (!ownVarId(t, key)) {
              repairVars.push(
                { id: newVarId(key), name: SPECS[key].name, target: t, value: SPECS[key].read(t) ? 1 : 0 }
              );
            }
          }
          broken.add(t);
        }
      }
      if (broken.size) {
        rebuild(broken, repairVars, repairDeletes, repairIds);
      }
    };

    const syncValues = () => {
      for (const t of runtime.targets) {
        if (t.isStage) continue;
        for (const [key, s] of Object.entries(SPECS)) {
          const id = ownVarId(t, key);
          if (!id) continue;
          const value = s.read(t) ? 1 : 0;
          if (Number(t.variables[id].value) !== value) t.variables[id].value = value;
        }
      }
    };

    const timer = setInterval(() => {
      try {
        repair();
        syncValues();
      } catch (e) {
        console.warn("Extended Booleans update failed", e);
      }
    }, 250);
    addon.onDisable(() => clearInterval(timer));
  },
};
