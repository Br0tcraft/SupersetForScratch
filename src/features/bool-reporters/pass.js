import C from "../../lib/constants.js";
import U from "../../lib/blockutil.js";

export const EB = C.PREFIX + "EB::";
export const OPCODE = "addon_eb_";

export const SPECS = {
  visible: { name: "visible", color: "#9966FF", read: (t) => t.visible },
  clone: { name: "clone", color: "#FFAB19", read: (t) => !t.isOriginal },
  pendown: {
    name: "pen down", color: "#0FBD8C",
    read: (t) => !!(t.getCustomState && t.getCustomState("Scratch.pen") || {}).penDown,
  },
  draggable: { name: "draggable", color: "#5CB1D6", read: (t) => t.draggable },
};

const SETTERS = {
  looks_show: ["visible", 1],
  looks_hide: ["visible", 0],
  pen_penDown: ["pendown", 1],
  pen_penUp: ["pendown", 0],
};
const DRAG = ["not draggable", "draggable"];

export const ownVarId = (target, key) =>
  Object.keys(target.variables || {}).find((id) => id.startsWith(`${EB}${key}::`));
export const newVarId = (key) => `${EB}${key}::${Math.random().toString(36).slice(2, 10)}`;

function classify(b) {
  if (b.opcode === "sensing_setdragmode") {
    const v = DRAG.indexOf(b.fields.DRAG_MODE && b.fields.DRAG_MODE[0]);
    return v < 0 ? null : ["draggable", v];
  }
  return SETTERS[b.opcode] || null;
}

export const hasTrackableSetter = (blocks) =>
  Object.values(blocks || {}).some((b) => U.isBlock(b) && !b.shadow && classify(b));

function restore(b, key, value) {
  delete b.mutation;
  b.inputs = {};
  b.fields = {};
  if (key === "draggable") {
    b.opcode = "sensing_setdragmode";
    b.fields.DRAG_MODE = [DRAG[value], null];
  } else {
    b.opcode = Object.keys(SETTERS).find((op) => SETTERS[op][0] === key && SETTERS[op][1] === value);
  }
}

const mutation = (proccode, extra) =>
  Object.assign({ tagName: "mutation", children: [], proccode, argumentids: "[]", warp: "true" }, extra);

const setVar = (parent, key, id, value) =>
  U.mkBlock("data_setvariableto", {
    parent,
    inputs: { VALUE: [1, [10, String(value)]] },
    fields: { VARIABLE: [SPECS[key].name, id] },
  });

export function desugar(blocks, ctx) {
  const target = ctx.target;
  const all = Object.entries(blocks).filter(([, b]) => U.isBlock(b));
  const sugarUsed = all.filter(([, b]) => b.opcode.startsWith(OPCODE));
  const used = all.flatMap(([, b]) => {
    if (b.opcode.startsWith(OPCODE)) return [b.opcode.slice(OPCODE.length)];
    const setter = !b.shadow && classify(b);
    return setter ? [setter[0]] : [];
  });
  if (target.isStage) {
    if (sugarUsed.length) {
      const key = sugarUsed[0][1].opcode.slice(OPCODE.length);
      throw new Error(`target "${ctx.name}": the Stage has no ${key}? state`);
    }
    return blocks;
  }

  const ids = {};
  for (const key of Object.keys(SPECS)) {
    const existing = (ctx.variableIds && ctx.variableIds[key]) || ownVarId(target, key);
    if (!existing && !used.includes(key)) continue;
    ids[key] = existing || newVarId(key);
    ctx.declare(ids[key], SPECS[key].name, "", { local: true, value: SPECS[key].read(target) ? 1 : 0 });
  }

  const extra = {};
  for (const [, b] of all) {
    if (b.opcode.startsWith(OPCODE)) {
      const key = b.opcode.slice(OPCODE.length);
      b.opcode = "operator_equals";
      b.fields = {};
      b.inputs = {
        OPERAND1: [3, [12, SPECS[key].name, ids[key]], [10, ""]],
        OPERAND2: [1, [10, "1"]],
      };
      continue;
    }
    const hit = !b.shadow && classify(b);
    if (!hit || !ids[hit[0]]) continue;
    const [key, value] = hit;
    const proccode = `${EB}${key} ${value}`;
    const def = `${proccode}::def`;
    if (!extra[def]) {
      const proto = `${proccode}::proto`;
      const body = `${proccode}::body`;
      const set = `${proccode}::set`;
      extra[def] = U.mkBlock("procedures_definition", {
        topLevel: true, x: -700, y: -700 - Object.keys(extra).length * 40,
        next: body, inputs: { custom_block: [1, proto] },
      });
      extra[proto] = U.mkBlock("procedures_prototype", {
        parent: def, shadow: true,
        mutation: mutation(proccode, { argumentnames: "[]", argumentdefaults: "[]" }),
      });
      extra[body] = U.mkBlock(b.opcode, { parent: def, next: set, fields: { ...b.fields } });
      extra[set] = setVar(body, key, ids[key], value);
    }
    b.opcode = "procedures_call";
    b.inputs = {};
    b.fields = {};
    b.mutation = mutation(proccode);
  }

  if (ids.clone) {
    const hat = `${EB}clonehat`;
    extra[hat] = U.mkBlock("control_start_as_clone", { topLevel: true, x: -700, y: -900, next: `${hat}::set` });
    extra[`${hat}::set`] = setVar(hat, "clone", ids.clone, 1);
  }
  return { ...extra, ...blocks };
}

const keyOfVar = (ref) =>
  Array.isArray(ref) && ref[0] === 12 && String(ref[2]).startsWith(EB) ? ref[2].slice(EB.length).split("::")[0] : null;

const dropChain = (blocks, first) => {
  for (const id of U.chainBlocks(blocks, first)) U.deleteTree(blocks, id);
};

export function resugar(blocks) {
  for (const id of Object.keys(blocks)) {
    const b = blocks[id];
    if (!U.isBlock(b)) continue;
    if (b.opcode === "procedures_definition" && String(U.proccodeOf(blocks, b)).startsWith(EB)) {
      dropChain(blocks, id);
    } else if (b.opcode === "control_start_as_clone" && b.next) {
      const v = blocks[b.next].fields.VARIABLE;
      if (v && String(v[1]).startsWith(`${EB}clone::`) && !blocks[b.next].next) dropChain(blocks, id);
    }
  }
  for (const b of Object.values(blocks)) {
    if (!U.isBlock(b)) continue;
    if (b.opcode === "procedures_call" && b.mutation && b.mutation.proccode.startsWith(EB)) {
      const [key, value] = b.mutation.proccode.slice(EB.length).split(" ");
      restore(b, key, Number(value));
    } else if (b.opcode === "operator_equals") {
      const key = keyOfVar(b.inputs.OPERAND1 && b.inputs.OPERAND1[1]);
      const rhs = b.inputs.OPERAND2 && b.inputs.OPERAND2[1];
      if (SPECS[key] && Array.isArray(rhs) && String(rhs[1]) === "1") {
        b.opcode = OPCODE + key;
        b.inputs = {};
      }
    }
  }
  return blocks;
}
