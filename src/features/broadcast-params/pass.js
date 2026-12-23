import U from "../../lib/blockutil.js";
import {
  ARG_INPUT, GET, HAT, PARAM, SEND_OPS, SET, broadcastIdsIn,
  buildMetaMap, getBroadcastId, parseVarId, varId, varName,
} from "./protocol.js";

const emptyText = () => [1, [10, ""]];
const isParamVariable = (value) => Array.isArray(value) && value[0] === 12 && parseVarId(value[2]);

function dropReporter(blocks, id) {
  const block = blocks[id];
  if (!block) return;
  const parent = block.parent && blocks[block.parent];
  if (parent && parent.inputs) {
    for (const [name, input] of Object.entries(parent.inputs)) {
      if (U.inputIds(input).includes(id)) parent.inputs[name] = emptyText();
    }
  }
  U.deleteTree(blocks, id);
}

function expandCompressedParams(blocks, metaMap) {
  for (const id of Object.keys(blocks)) {
    const block = blocks[id];
    if (isParamVariable(block) && metaMap.has(parseVarId(block[2]).bid)) {
      blocks[id] = U.mkBlock(GET, {
        fields: { VARIABLE: [block[1], block[2]] },
        topLevel: true,
        x: block[3] || 0,
        y: block[4] || 0,
      });
      continue;
    }
    if (!U.isBlock(block) || !block.inputs) continue;
    for (const [name, input] of Object.entries(block.inputs)) {
      const slot = isParamVariable(input[1]) ? 1 : isParamVariable(input[2]) ? 2 : 0;
      if (!slot) continue;
      const parsed = parseVarId(input[slot][2]);
      if (!parsed || !metaMap.has(parsed.bid)) continue;
      const newId = `${id}::bp-param::${name}`;
      blocks[newId] = U.mkBlock(GET, {
        fields: { VARIABLE: [input[slot][1], input[slot][2]] }, parent: id,
      });
      const shadow = slot === 1 && Array.isArray(input[2]) && input[2][0] !== 12 ? input[2] : null;
      block.inputs[name] = shadow ? [3, newId, shadow] : [2, newId];
    }
  }
}

function desugar(blocks, ctx, metaMap) {
  for (const id of Object.keys(blocks)) {
    const block = blocks[id];
    if (!U.isBlock(block)) continue;
    if (SEND_OPS.includes(block.opcode)) {
      const argKeys = Object.keys(block.inputs || {}).filter((key) => key.startsWith(ARG_INPUT));
      const hasMutation = block.mutation && block.mutation.addonbroadcast === "true";
      if (!argKeys.length && !hasMutation) continue;
      const bid = getBroadcastId(blocks, block);
      const meta = metaMap.get(bid) || [];
      if (argKeys.length && !meta.length) {
        throw new Error(`Broadcast parameters for “${ctx.name}” have no saved signature; edit the message parameters and retry.`);
      }
      const setterIds = [];
      meta.forEach((parameter, index) => {
        const input = block.inputs[`${ARG_INPUT}p${index}`] || emptyText();
        const setterId = `${id}::bp-set::${index}`;
        blocks[setterId] = U.mkBlock(SET, {
          inputs: { VALUE: input },
          fields: { VARIABLE: [parameter.fullName, parameter.varId] },
        });
        for (const child of U.inputIds(input)) if (blocks[child]) blocks[child].parent = setterId;
        setterIds.push(setterId);
        ctx.declare(parameter.varId, parameter.fullName, "");
      });
      if (setterIds.length) {
        const chain = U.linkUp(blocks, setterIds);
        U.insertBefore(blocks, id, chain.first, chain.last);
      }
      delete block.mutation;
      for (const key of argKeys) delete block.inputs[key];
    } else if (block.opcode === PARAM) {
      const mutation = block.mutation || {};
      const bid = mutation.bid;
      const index = Number(mutation.index);
      const parameter = (metaMap.get(bid) || []).find((entry) => entry.index === index);
      if (!parameter) {
        dropReporter(blocks, id);
      } else {
        block.opcode = GET;
        block.fields = { VARIABLE: [parameter.fullName, parameter.varId] };
        delete block.mutation;
        ctx.declare(parameter.varId, parameter.fullName, "");
      }
    } else if (block.opcode === HAT && block.fields) {
      for (const key of Object.keys(block.fields)) if (key.startsWith("ADDON_CHIP_")) delete block.fields[key];
    }
  }
}

function resugar(blocks, ctx, metaMap) {
  expandCompressedParams(blocks, metaMap);
  for (const block of Object.values(blocks)) {
    if (!U.isBlock(block) || block.opcode !== GET) continue;
    const field = block.fields && block.fields.VARIABLE;
    const parsed = field && parseVarId(field[1]);
    if (!parsed || !metaMap.has(parsed.bid)) continue;
    block.opcode = PARAM;
    block.fields = {};
    block.mutation = { tagName: "mutation", children: [], bid: parsed.bid, index: String(parsed.index) };
  }

  for (const id of Object.keys(blocks)) {
    const block = blocks[id];
    if (!U.isBlock(block) || !SEND_OPS.includes(block.opcode)) continue;
    if (block.mutation && block.mutation.addonbroadcast === "true") continue;
    const bid = getBroadcastId(blocks, block);
    const meta = bid && metaMap.get(bid);
    if (!meta || !meta.length) continue;
    const found = new Map();
    let cursor = id;
    for (;;) {
      const previousId = blocks[cursor] && blocks[cursor].parent;
      const previous = previousId && blocks[previousId];
      if (!previous || previous.next !== cursor || previous.opcode !== SET) break;
      const field = previous.fields && previous.fields.VARIABLE;
      const index = field ? meta.findIndex((entry) => entry.varId === field[1]) : -1;
      if (index < 0 || found.has(index)) break;
      found.set(index, previousId);
      cursor = previousId;
    }
    block.inputs = block.inputs || {};
    meta.forEach((parameter, index) => {
      const key = `${ARG_INPUT}p${index}`;
      const setterId = found.get(index);
      const input = setterId && blocks[setterId].inputs && blocks[setterId].inputs.VALUE;
      if (input) {
        block.inputs[key] = input;
        for (const child of U.inputIds(input)) if (blocks[child]) blocks[child].parent = id;
        delete blocks[setterId].inputs.VALUE;
      }
      if (!block.inputs[key]) block.inputs[key] = emptyText();
    });
    for (const setterId of found.values()) {
      U.cutOut(blocks, setterId, setterId);
      U.deleteTree(blocks, setterId);
    }
    block.mutation = {
      tagName: "mutation", children: [], addonbroadcast: "true",
      argumentids: JSON.stringify(meta.map((_, index) => `p${index}`)),
    };
  }
}

function remapSignature(blocks, bid, mapping, newMeta) {
  const resolve = (id) => {
    const parsed = parseVarId(id);
    if (!parsed || parsed.bid !== bid) return undefined;
    const newIndex = mapping.get(parsed.index);
    return newIndex === undefined ? null : newMeta[newIndex] || null;
  };
  const tasks = [];
  for (const id of Object.keys(blocks)) {
    const block = blocks[id];
    if (Array.isArray(block)) {
      if (block[0] === 12 && resolve(block[2]) !== undefined) tasks.push({ id, kind: "top" });
      continue;
    }
    if (!U.isBlock(block)) continue;
    const variable = block.fields && block.fields.VARIABLE;
    if ((block.opcode === SET || block.opcode === GET) && variable && resolve(variable[1]) !== undefined) {
      tasks.push({ id, kind: block.opcode === SET ? "set" : "get" });
    }
    for (const [key, input] of Object.entries(block.inputs || {})) {
      const slot = Array.isArray(input[1]) && input[1][0] === 12 ? 1 : Array.isArray(input[2]) && input[2][0] === 12 ? 2 : 0;
      if (slot && resolve(input[slot][2]) !== undefined) tasks.push({ id, kind: "inline", key, slot });
    }
  }
  for (const task of tasks) {
    const block = blocks[task.id];
    if (!block) continue;
    if (task.kind === "top") {
      const next = resolve(block[2]);
      if (next) { block[1] = next.fullName; block[2] = next.varId; }
      else delete blocks[task.id];
    } else if (task.kind === "inline") {
      const primitive = block.inputs[task.key][task.slot];
      const next = resolve(primitive[2]);
      if (next) { primitive[1] = next.fullName; primitive[2] = next.varId; }
      else block.inputs[task.key] = emptyText();
    } else {
      const next = resolve(block.fields.VARIABLE[1]);
      if (next) block.fields.VARIABLE = [next.fullName, next.varId];
      else if (task.kind === "set") { U.cutOut(blocks, task.id, task.id); U.deleteTree(blocks, task.id); }
      else dropReporter(blocks, task.id);
    }
  }
  return tasks.length > 0;
}

export function applySignature(addon, bid, rows) {
  const stage = addon.tab.traps.vm.runtime.getTargetForStage();
  if (!stage || !stage.variables) throw new Error("Cannot edit broadcast parameters before the Stage is available.");
  const oldMeta = buildMetaMap(stage.variables).get(bid) || [];
  const newMeta = rows.map((row, index) => ({
    index, name: row.name, varId: varId(bid, index), fullName: varName(bid, index, row.name),
  }));
  const mapping = new Map();
  rows.forEach((row, index) => {
    if (row.orig != null && oldMeta.some((entry) => entry.index === row.orig)) mapping.set(row.orig, index);
  });
  addon.pipeline.transaction((tx) => {
    tx.transformTargets((blocks) => remapSignature(blocks, bid, mapping, newMeta));
    tx.deleteHiddenVars(oldMeta.map((entry) => entry.varId));
    tx.ensureHiddenVars(newMeta.map((entry) => ({ id: entry.varId, name: entry.fullName, type: "" })));
    tx.cleanupOrphans();
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("scratch-superset-broadcast-signature", { detail: { bid } }));
  }
}

export function migrateLegacyBroadcastVars(addon) {
  const legacyPrefix = "ADDON-BroadcastPlus::BR::";
  const stage = addon.tab.traps.vm.runtime.getTargetForStage();
  if (!stage || !stage.variables) return 0;
  const replacements = new Map();
  const newVars = [];
  for (const [oldId, variable] of Object.entries(stage.variables || {})) {
    if (!oldId.startsWith(legacyPrefix)) continue;
    const suffix = oldId.slice(legacyPrefix.length);
    const separator = suffix.lastIndexOf("::");
    if (separator < 0 || !/^\d+$/.test(suffix.slice(separator + 2))) continue;
    const bid = suffix.slice(0, separator);
    const index = Number(suffix.slice(separator + 2));
    const oldName = Array.isArray(variable) ? variable[0] : variable && variable.name;
    const nameMarker = `${oldId}::`;
    const encodedName = typeof oldName === "string" && oldName.startsWith(nameMarker) ? oldName.slice(nameMarker.length) : "";
    const typeSeparator = encodedName.indexOf("::");
    const name = typeSeparator >= 0 && /^[sb]$/.test(encodedName.slice(0, typeSeparator))
      ? encodedName.slice(typeSeparator + 2)
      : `param${index + 1}`;
    const next = { varId: varId(bid, index), fullName: varName(bid, index, name) };
    replacements.set(oldId, next);
    newVars.push({ id: next.varId, name: next.fullName, type: "" });
  }
  if (!replacements.size) return 0;

  return addon.pipeline.transaction((tx) => {
    const changedTargets = tx.transformTargets((blocks) => {
      let changed = false;
      const replace = (value) => {
        if (!Array.isArray(value) || value[0] !== 12 || !replacements.has(value[2])) return;
        const next = replacements.get(value[2]);
        value[1] = next.fullName;
        value[2] = next.varId;
        changed = true;
      };
      for (const block of Object.values(blocks)) {
        if (Array.isArray(block)) { replace(block); continue; }
        if (!U.isBlock(block)) continue;
        for (const field of Object.values(block.fields || {})) {
          if (Array.isArray(field) && replacements.has(field[1])) {
            const next = replacements.get(field[1]);
            field[0] = next.fullName;
            field[1] = next.varId;
            changed = true;
          }
        }
        for (const input of Object.values(block.inputs || {})) {
          for (let index = 1; index < input.length; index++) replace(input[index]);
        }
      }
      return changed;
    });
    tx.ensureHiddenVars(newVars);
    tx.deleteHiddenVars([...replacements.keys()]);
    return changedTargets;
  });
}

export const broadcastParamsPass = {
  id: "broadcast-params",
  order: 10,
  detect(vm) {
    const stage = vm.runtime.getTargetForStage();
    return !!(stage && stage.variables && buildMetaMap(stage.variables).size);
  },
  isSugarBlock(block) {
    return !!block && (block.type === PARAM || (SEND_OPS.includes(block.type) && block.inputList?.some((input) => input.name?.startsWith(ARG_INPUT))));
  },
  retainHidden(id, vm) {
    const parsed = parseVarId(id);
    if (!parsed) return false;
    const stage = vm.runtime.getTargetForStage();
    if (stage && stage.variables && stage.variables[parsed.bid]) return true;
    return vm.runtime.targets.some((target) => target.blocks && broadcastIdsIn(target.blocks._blocks).has(parsed.bid));
  },
  desugar(blocks, ctx) {
    const stage = this._vm && this._vm.runtime.getTargetForStage();
    const metaMap = buildMetaMap(stage && stage.variables);
    desugar(blocks, ctx, metaMap);
    return blocks;
  },
  resugar(blocks, ctx) {
    const stage = this._vm && this._vm.runtime.getTargetForStage();
    const metaMap = buildMetaMap(stage && stage.variables);
    resugar(blocks, ctx, metaMap);
    return blocks;
  },
};

export function bindPassVm(vm) {
  broadcastParamsPass._vm = vm;
  return broadcastParamsPass;
}
