import C from "../../lib/constants.js";

export const SH = C.PREFIX + "SH::";
export const DEADLINE = SH + "deadline";
export const STOP_MSG = SH + "stop";
export const OP_STOP = "addon_whenstop";
export const FAR_FUTURE = 1e9;

const isBlock = (b) => !!b && typeof b === "object" && !Array.isArray(b);
const fieldValue = (b, key) => b.fields && b.fields[key] && b.fields[key][0];
const mk = (opcode, extra) =>
  Object.assign({ opcode, next: null, parent: null, inputs: {}, fields: {}, shadow: false, topLevel: false }, extra);

function tree(blocks, topId) {
  const seen = new Set();
  const stack = [topId];
  while (stack.length) {
    const id = stack.pop();
    if (seen.has(id) || !blocks[id]) continue;
    seen.add(id);
    const b = blocks[id];
    if (!isBlock(b)) continue;
    if (b.next) stack.push(b.next);
    for (const inp of Object.values(b.inputs || {})) {
      if (!Array.isArray(inp)) continue;
      for (let i = 1; i < inp.length; i++) {
        if (typeof inp[i] === "string") stack.push(inp[i]);
      }
    }
  }
  return seen;
}

function touchesDeadline(blocks, ids) {
  for (const id of ids) {
    const b = blocks[id];
    if (!isBlock(b)) continue;
    for (const f of Object.values(b.fields || {})) if (f && f[0] === DEADLINE) return true;
    for (const inp of Object.values(b.inputs || {})) {
      if (!Array.isArray(inp)) continue;
      for (let i = 1; i < inp.length; i++) {
        const v = inp[i];
        if (Array.isArray(v) && v[0] === 12 && v[1] === DEADLINE) return true;
      }
    }
  }
  return false;
}

export function machineryScripts(blocks) {
  const out = [];
  if (!blocks || typeof blocks !== "object") return out;
  for (const [id, b] of Object.entries(blocks)) {
    if (!isBlock(b) || !b.topLevel) continue;
    const ids = tree(blocks, id);
    if (touchesDeadline(blocks, ids)) out.push(ids);
  }
  return out;
}

export function removeMachinery(blocks) {
  const scripts = machineryScripts(blocks);
  for (const ids of scripts) for (const id of ids) delete blocks[id];
  return scripts.length;
}

export const hasMachinery = (blocks) => machineryScripts(blocks).length > 0;

function watchdogLoop(blocks, p, parent, delay) {
  const loop = `${p}loop`;
  const set = `${p}set`;
  const add = `${p}add`;
  const tm = `${p}tm`;
  blocks[loop] = mk("control_forever", { parent, inputs: { SUBSTACK: [2, set] } });
  blocks[set] = mk("data_setvariableto", {
    parent: loop,
    fields: { VARIABLE: [DEADLINE, DEADLINE] },
    inputs: { VALUE: [3, add, [10, "0"]] },
  });
  blocks[add] = mk("operator_add", {
    parent: set,
    inputs: { NUM1: [3, tm, [4, "0"]], NUM2: [1, [4, String(delay)]] },
  });
  blocks[tm] = mk("sensing_timer", { parent: add });
  return loop;
}

export function buildMachinery(blocks, delay) {
  const flag = `${SH}flag`;
  blocks[flag] = mk("event_whenflagclicked", { topLevel: true, x: 0, y: 0 });
  blocks[flag].next = watchdogLoop(blocks, `${SH}f::`, flag, delay);

  const hat = `${SH}hat`;
  const iff = `${SH}if`;
  const gt = `${SH}gt`;
  const gtt = `${SH}gtt`;
  const bc = `${SH}bc`;
  blocks[hat] = mk("event_whengreaterthan", {
    topLevel: true,
    x: 0,
    y: 240,
    fields: { WHENGREATERTHANMENU: ["TIMER"] },
    inputs: { VALUE: [3, [12, DEADLINE, DEADLINE], [4, "10"]] },
    next: iff,
  });
  blocks[iff] = mk("control_if", { parent: hat, inputs: { CONDITION: [2, gt], SUBSTACK: [2, bc] } });
  blocks[gt] = mk("operator_gt", {
    parent: iff,
    inputs: { OPERAND1: [3, gtt, [10, ""]], OPERAND2: [3, [12, DEADLINE, DEADLINE], [10, "0"]] },
  });
  blocks[gtt] = mk("sensing_timer", { parent: gt });
  blocks[bc] = mk("event_broadcast", { parent: iff, inputs: { BROADCAST_INPUT: [1, [11, STOP_MSG, STOP_MSG]] } });
  blocks[bc].next = watchdogLoop(blocks, `${SH}h::`, bc, delay);
  return blocks;
}

export function vmHasReceiver(vm, exceptName = null) {
  for (const t of vm.runtime.targets) {
    if (t.isOriginal === false || !t.blocks) continue;
    if (exceptName && t.getName && t.getName() === exceptName) continue;
    const all = t.blocks._blocks || {};
    for (const b of Object.values(all)) {
      const f = b && b.opcode === "event_whenbroadcastreceived" && b.fields && b.fields.BROADCAST_OPTION;
      if (f && f.value === STOP_MSG) return true;
    }
  }
  return false;
}

export function createStopPass(vm, { getDelay = () => 0.2 } = {}) {
  return {
    id: "stop-hat",
    order: 20,

    detect(v) {
      const s = v.runtime.getTargetForStage();
      return !!(s && s.variables && s.variables[STOP_MSG]);
    },
    isSugarBlock: (b) => !!b && b.type === OP_STOP,

    desugar(blocks, ctx) {
      let local = false;
      for (const b of Object.values(blocks)) {
        if (isBlock(b) && b.opcode === OP_STOP) {
          b.opcode = "event_whenbroadcastreceived";
          b.fields = { BROADCAST_OPTION: [STOP_MSG, STOP_MSG] };
          local = true;
        }
      }
      if (local && ctx.declare) ctx.declare(STOP_MSG, STOP_MSG, "broadcast_msg");

      const stage = vm.runtime.getTargetForStage();
      const isStage = !!stage && typeof stage.getName === "function" && stage.getName() === ctx.name;
      if (isStage) {
        removeMachinery(blocks);

        if (local || vmHasReceiver(vm, ctx.name)) {
          buildMachinery(blocks, getDelay());
          if (ctx.declare) {
            ctx.declare(DEADLINE, DEADLINE, "");
            ctx.declare(STOP_MSG, STOP_MSG, "broadcast_msg");
          }
        }
      }
      return blocks;
    },

    resugar(blocks) {
      removeMachinery(blocks);
      for (const b of Object.values(blocks)) {
        if (isBlock(b) && b.opcode === "event_whenbroadcastreceived" && fieldValue(b, "BROADCAST_OPTION") === STOP_MSG) {
          b.opcode = OP_STOP;
          b.fields = {};
        }
      }
      return blocks;
    },
  };
}
