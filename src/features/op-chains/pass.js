import U from "../../lib/blockutil.js";

const MUTATION_ATTR = "supersetopchain";
const INPUT_ARG = (index) => `ADDON_OP_ARG_${index}`;

const OP_INPUTS = {
  operator_add: ["NUM1", "NUM2"],
  operator_subtract: ["NUM1", "NUM2"],
  operator_multiply: ["NUM1", "NUM2"],
  operator_divide: ["NUM1", "NUM2"],
  operator_and: ["OPERAND1", "OPERAND2"],
  operator_or: ["OPERAND1", "OPERAND2"],
  operator_join: ["STRING1", "STRING2"],
};

function reparentInput(blocks, input, parentId) {
  for (const id of U.inputIds(input)) if (blocks[id]) blocks[id].parent = parentId;
}

function nativeMutation(mutation) {
  if (!mutation) return undefined;
  const copy = { tagName: mutation.tagName || "mutation", children: mutation.children || [] };
  for (const [key, value] of Object.entries(mutation)) {
    if (key !== "tagName" && key !== "children" && key !== MUTATION_ATTR) copy[key] = value;
  }
  return copy;
}

function resugar(blocks) {
  for (const [id, block] of Object.entries(blocks)) {
    const pair = block && OP_INPUTS[block.opcode];
    if (!U.isBlock(block) || !pair) continue;
    const [leftKey, rightKey] = pair;
    const extrasOuterFirst = [];
    const nestedIds = [];
    let base = block;

    while (true) {
      const left = base.inputs && base.inputs[leftKey];
      const nestedId = Array.isArray(left) && typeof left[1] === "string" ? left[1] : null;
      if (!nestedId || !nestedId.startsWith(`${id}::superset-op::`) || nestedIds.includes(nestedId)) break;
      const nested = blocks[nestedId];
      if (!U.isBlock(nested) || nested.opcode !== block.opcode) break;
      extrasOuterFirst.push(base.inputs[rightKey]);
      nestedIds.push(nestedId);
      base = nested;
    }
    if (!nestedIds.length) continue;

    const extras = extrasOuterFirst.reverse();
    const inputs = {};
    if (base.inputs && base.inputs[leftKey]) inputs[leftKey] = base.inputs[leftKey];
    if (base.inputs && base.inputs[rightKey]) inputs[rightKey] = base.inputs[rightKey];
    extras.forEach((input, index) => {
      if (input) inputs[INPUT_ARG(index + 1)] = input;
    });
    block.inputs = inputs;
    for (const input of Object.values(inputs)) reparentInput(blocks, input, id);
    for (const nestedId of nestedIds) delete blocks[nestedId];

    const mutation = nativeMutation(block.mutation) || { tagName: "mutation", children: [] };
    mutation[MUTATION_ATTR] = String(nestedIds.length);
    block.mutation = mutation;
  }
  return blocks;
}

function desugar(blocks) {
  for (const id of Object.keys(blocks)) {
    const block = blocks[id];
    const pair = block && OP_INPUTS[block.opcode];
    if (!U.isBlock(block) || !pair || !block.mutation) continue;
    const count = Math.max(0, Math.min(50, Number(block.mutation[MUTATION_ATTR]) || 0));
    if (!count) {
      delete block.mutation[MUTATION_ATTR];
      continue;
    }

    const [leftKey, rightKey] = pair;
    const originalInputs = block.inputs || {};
    const operands = [originalInputs[leftKey], originalInputs[rightKey]];
    for (let index = 1; index <= count; index++) {
      operands.push(originalInputs[INPUT_ARG(index)]);
    }

    const nodeIds = [];
    for (let index = 0; index < count; index++) {
      let nestedId = `${id}::superset-op::${index}`;
      while (blocks[nestedId] || nodeIds.includes(nestedId)) nestedId += "::next";
      nodeIds.push(nestedId);
    }
    nodeIds.push(id);

    for (let index = 0; index <= count; index++) {
      const currentId = nodeIds[index];
      const isOuter = index === count;
      const current = isOuter ? block : U.mkBlock(block.opcode, {
        parent: nodeIds[index + 1],
        topLevel: false,
        mutation: nativeMutation(block.mutation),
      });
      if (!isOuter) {
        blocks[currentId] = current;
        current.next = null;
        delete current.x;
        delete current.y;
      }

      const leftInput = index === 0 ? operands[0] : [2, nodeIds[index - 1]];
      const rightInput = operands[index + 1];

      current.inputs = {};
      if (leftInput) current.inputs[leftKey] = leftInput;
      if (rightInput) current.inputs[rightKey] = rightInput;
      reparentInput(blocks, leftInput, currentId);
      reparentInput(blocks, rightInput, currentId);
    }

    block.mutation = nativeMutation(block.mutation);
    if (block.mutation && Object.keys(block.mutation).every((key) => ["tagName", "children"].includes(key))) {
      delete block.mutation;
    }
  }
  return blocks;
}

export const opChainsPass = {
  id: "op-chains",
  detect(vm) {
    return vm.runtime.targets.some((target) => {
      const blocks = target.blocks && target.blocks._blocks;
      return !!blocks && Object.keys(blocks).some((id) => id.includes("::superset-op::"));
    });
  },
  isSugarBlock(block) {
    return !!block && !!OP_INPUTS[block.type] && Number(block.supersetOpChainCount_) > 0;
  },
  desugar,
  resugar,
};
