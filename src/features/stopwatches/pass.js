import { DEFAULT_TIMER, GLOBAL, isTimerName } from "./names.js";
import C from "../../lib/constants.js";

export const OP_READ = "addon_timer";
export const OP_RESET = "addon_resettimer";
export const OP_WHEN = "addon_whentimer";
export const STOPHAT_PREFIX = C.PREFIX + "SH::";

const isBlock = (b) => !!b && typeof b === "object" && !Array.isArray(b);
const slotRef = (inp) => (Array.isArray(inp) && typeof inp[1] === "string" ? inp[1] : null);
const fieldValue = (b, key) => b.fields && b.fields[key] && b.fields[key][0];
export const isRawTimerHat = (b) => isBlock(b) && b.opcode === "event_whengreaterthan" && fieldValue(b, "WHENGREATERTHANMENU") === "TIMER";
const mk = (opcode, extra) =>
  Object.assign({ opcode, next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: false }, extra);

export function machineryIds(blocks) {
  return new Set(Object.keys(blocks).filter((id) => id.startsWith(STOPHAT_PREFIX)));
}

function getterIn(blocks, inp) {
  if (!Array.isArray(inp)) return null;
  const v = inp[1];
  if (Array.isArray(v) && v[0] === 12) return { name: v[1], id: v[2], ref: null };
  if (typeof v === "string" && isBlock(blocks[v]) && blocks[v].opcode === "data_variable") {
    const f = blocks[v].fields.VARIABLE || [];
    return { name: f[0], id: f[1], ref: v };
  }
  return null;
}

function isPrelude(b) {
  if (!isBlock(b) || b.opcode !== "data_setvariableto") return false;
  if (!isTimerName(fieldValue(b, "VARIABLE"))) return false;
  const v = b.inputs && b.inputs.VALUE;
  return Array.isArray(v) && v.length === 2 && v[0] === 1 && Array.isArray(v[1]) && v[1][0] === 10 && String(v[1][1]) === "0";
}

function toSugar(b, opcode, name, seen) {
  b.opcode = opcode;
  b.inputs = {};
  b.fields = { TIMER: [name] };
  if (seen) seen.add(name);
}

export function resugarBlocks(blocks, ctx = {}, seen = null) {
  const skip = machineryIds(blocks);
  for (const [id, h] of Object.entries(blocks)) {
    if (skip.has(id) || !isBlock(h) || h.opcode !== "event_whenflagclicked") continue;
    let n = h.next;
    while (n && !skip.has(n) && isPrelude(blocks[n])) {
      const after = blocks[n].next;
      delete blocks[n];
      n = after;
    }
    if (n !== h.next) {
      h.next = n;
      if (n && blocks[n]) blocks[n].parent = id;
    }
  }
  for (const [id, b] of Object.entries(blocks)) {
    if (skip.has(id) || blocks[id] !== b || !isBlock(b)) continue;
    if (b.opcode === "operator_subtract") {
      const left = slotRef(b.inputs && b.inputs.NUM1);
      const g = getterIn(blocks, b.inputs && b.inputs.NUM2);
      if (left && !skip.has(left) && isBlock(blocks[left]) && blocks[left].opcode === "sensing_timer" && g && (!g.ref || !skip.has(g.ref)) && isTimerName(g.name)) {
        delete blocks[left];
        if (g.ref) delete blocks[g.ref];
        toSugar(b, OP_READ, g.name, seen);
      }
    } else if (b.opcode === "data_setvariableto" && isTimerName(fieldValue(b, "VARIABLE"))) {
      const v = slotRef(b.inputs && b.inputs.VALUE);
      if (v && !skip.has(v) && isBlock(blocks[v]) && blocks[v].opcode === "sensing_timer") {
        delete blocks[v];
        toSugar(b, OP_RESET, fieldValue(b, "VARIABLE"), seen);
      }
    } else if (isRawTimerHat(b)) {
      const addId = slotRef(b.inputs && b.inputs.VALUE);
      const add = addId && !skip.has(addId) && blocks[addId];
      if (!isBlock(add) || add.opcode !== "operator_add") continue;
      const g = getterIn(blocks, add.inputs && add.inputs.NUM2);
      const threshold = add.inputs && add.inputs.NUM1;
      if (!g || !isTimerName(g.name) || (g.ref && skip.has(g.ref)) || !Array.isArray(threshold)) continue;
      delete blocks[addId];
      if (g.ref) delete blocks[g.ref];
      const thresholdId = slotRef(threshold);
      if (thresholdId && blocks[thresholdId]) blocks[thresholdId].parent = id;
      b.opcode = OP_WHEN;
      b.fields = { TIMER: [g.name] };
      b.inputs = { VALUE: threshold };
      if (seen) seen.add(g.name);
    }
  }
  for (const [id, b] of Object.entries(blocks)) {
    if (skip.has(id) || !isBlock(b)) continue;
    if (isRawTimerHat(b)) {
      b.opcode = OP_WHEN;
      b.fields = { TIMER: [DEFAULT_TIMER] };
      if (seen) seen.add(DEFAULT_TIMER);
      ctx.rawConverted = (ctx.rawConverted || 0) + 1;
    } else if (b.opcode === "sensing_timer") {
      toSugar(b, OP_READ, DEFAULT_TIMER, seen);
      ctx.rawConverted = (ctx.rawConverted || 0) + 1;
    } else if (b.opcode === "sensing_resettimer") {
      toSugar(b, OP_RESET, DEFAULT_TIMER, seen);
      ctx.rawConverted = (ctx.rawConverted || 0) + 1;
    }
  }
  return blocks;
}

const timerOf = (b) => {
  const n = fieldValue(b, "TIMER");
  return isTimerName(n) ? n : DEFAULT_TIMER;
};

function collectReads(blocks, startId, reads, out, seen = new Set()) {
  for (let id = startId; id && !seen.has(id); id = blocks[id] && blocks[id].next) {
    seen.add(id);
    const b = blocks[id];
    if (!isBlock(b)) break;
    if (reads.has(id)) out.add(reads.get(id));
    for (const inp of Object.values(b.inputs || {})) {
      for (let i = 1; i < inp.length; i++) if (typeof inp[i] === "string" && blocks[inp[i]]) collectReads(blocks, inp[i], reads, out, seen);
    }
  }
}

export function desugarBlocks(blocks, ctx, opts = {}) {
  const idOf = opts.idOf || ((name) => name);
  const reads = new Map();
  const names = new Set();

  for (const [id, b] of Object.entries(blocks)) {
    if (!isBlock(b)) continue;
    if (b.opcode === OP_WHEN) {
      const name = timerOf(b);
      names.add(name);
      const addId = `${id}::add`;
      const threshold = b.inputs && b.inputs.VALUE || [1, [4, "10"]];
      const thresholdId = slotRef(threshold);
      blocks[addId] = mk("operator_add", {
        parent: id,
        inputs: {
          NUM1: threshold,
          NUM2: [3, [12, name, idOf(name, ctx.name)], [4, "0"]],
        },
      });
      if (thresholdId && blocks[thresholdId]) blocks[thresholdId].parent = addId;
      b.opcode = "event_whengreaterthan";
      b.fields = { WHENGREATERTHANMENU: ["TIMER"] };
      b.inputs = { VALUE: [3, addId, [4, "10"]] };
    } else if (b.opcode === OP_READ) {
      const name = timerOf(b);
      names.add(name);
      reads.set(id, name);
      const tId = `${id}::tm`;
      blocks[tId] = mk("sensing_timer", { parent: id });
      b.opcode = "operator_subtract";
      b.fields = {};
      b.inputs = { NUM1: [3, tId, [4, "0"]], NUM2: [3, [12, name, idOf(name, ctx.name)], [4, "0"]] };
    } else if (b.opcode === OP_RESET) {
      const name = timerOf(b);
      names.add(name);
      const tId = `${id}::tm`;
      blocks[tId] = mk("sensing_timer", { parent: id });
      b.opcode = "data_setvariableto";
      b.fields = { VARIABLE: [name, idOf(name, ctx.name)] };
      b.inputs = { VALUE: [3, tId, [10, "0"]] };
    }
  }

  if (opts.flagReset !== false && reads.size) {
    for (const [hatId, hat] of Object.entries(blocks)) {
      if (!isBlock(hat) || hat.opcode !== "event_whenflagclicked") continue;
      const used = new Set();
      collectReads(blocks, hatId, reads, used);
      if (!used.size) continue;
      const ids = [...used].sort().map((name, i) => {
        const pid = `${hatId}::tr${i}`;
        blocks[pid] = mk("data_setvariableto", {
          fields: { VARIABLE: [name, idOf(name, ctx.name)] },
          inputs: { VALUE: [1, [10, "0"]] },
        });
        return pid;
      });
      ids.forEach((pid, i) => {
        blocks[pid].parent = i === 0 ? hatId : ids[i - 1];
        blocks[pid].next = i + 1 < ids.length ? ids[i + 1] : null;
      });
      const oldNext = hat.next;
      hat.next = ids[0];
      blocks[ids[ids.length - 1]].next = oldNext;
      if (oldNext && blocks[oldNext]) blocks[oldNext].parent = ids[ids.length - 1];
    }
  }

  if (ctx.declare) for (const n of names) if (n.startsWith(GLOBAL)) ctx.declare(n, n, "");
  return blocks;
}

export function convertRaw(blocks, targetName, opts = {}) {
  const ctx = { name: targetName, warnings: [], rawConverted: 0 };
  resugarBlocks(blocks, ctx);
  if (!ctx.rawConverted) return false;
  desugarBlocks(blocks, { name: targetName, warnings: [], declare() {} }, opts);
  return true;
}

export function hasRawTimers(vm) {
  for (const t of vm.runtime.targets) {
    if (t.isOriginal === false || !t.blocks) continue;
    let blocks;
    try {
      blocks = JSON.parse(vm.toJSON(t.id)).blocks || {};
    } catch {
      continue;
    }
    const ctx = { rawConverted: 0 };
    resugarBlocks(blocks, ctx);
    if (ctx.rawConverted) return true;
  }
  return false;
}

export function createTimerPass(vm, { flagReset = () => true } = {}) {
  const seen = new Set();

  const idOf = (name, targetName) => {
    const stage = vm.runtime.getTargetForStage();
    const t = vm.runtime.targets.find((x) => x.isOriginal !== false && !x.isStage && x.getName && x.getName() === targetName);
    for (const holder of [t, stage]) {
      if (!holder || !holder.variables) continue;
      for (const v of Object.values(holder.variables)) if (v.name === name) return v.id;
    }
    return name;
  };

  return {
    id: "multi-timers",
    order: 10,
    seen,
    idOf,

    detect(v) {
      return v.runtime.targets.some((t) => t.variables && Object.values(t.variables).some((x) => isTimerName(x.name)));
    },
    isSugarBlock: (b) => !!b && (b.type === OP_READ || b.type === OP_RESET || b.type === OP_WHEN),
    retainHidden(id, v) {
      if (isTimerName(id)) return true;
      const stage = v.runtime.getTargetForStage();
      const x = stage && stage.variables && stage.variables[id];
      return !!(x && isTimerName(x.name));
    },

    desugar(blocks, ctx) {
      return desugarBlocks(blocks, ctx, { idOf, flagReset: flagReset() });
    },
    resugar(blocks, ctx) {
      seen.clear();
      return resugarBlocks(blocks, ctx, seen);
    },
  };
}
