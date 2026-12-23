import U from "../../lib/blockutil.js";

const TYPE = "control_if_else";
const MUTATION_ATTR = "supersetelseif";
const INPUT_CONDITION = (index) => `ADDON_ELSEIF_CONDITION_${index}`;
const INPUT_SUBSTACK = (index) => `ADDON_ELSEIF_SUBSTACK_${index}`;

const mainInput = (input) => Array.isArray(input) && typeof input[1] === "string" ? input[1] : null;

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

function desugar(blocks) {
  for (const id of Object.keys(blocks)) {
    const block = blocks[id];
    if (!U.isBlock(block) || block.opcode !== TYPE || !block.mutation) continue;
    const count = Math.max(0, Math.min(50, Number(block.mutation[MUTATION_ATTR]) || 0));
    if (!count) {
      delete block.mutation[MUTATION_ATTR];
      continue;
    }

    const originalInputs = block.inputs || {};
    const finalElse = originalInputs.SUBSTACK2;
    const nestedIds = [id];
    for (let index = 1; index <= count; index++) {
      let nestedId = `${id}::superset-elseif::${index}`;
      while (blocks[nestedId] || nestedIds.includes(nestedId)) nestedId += "::next";
      nestedIds.push(nestedId);
    }
    for (let index = 0; index <= count; index++) {
      const currentId = nestedIds[index];
      const current = index === 0 ? block : U.mkBlock(TYPE, {
        parent: null,
        topLevel: false,
        mutation: nativeMutation(block.mutation),
      });
      if (index > 0) blocks[currentId] = current;
      const conditionName = index === 0 ? "CONDITION" : INPUT_CONDITION(index);
      const substackName = index === 0 ? "SUBSTACK" : INPUT_SUBSTACK(index);
      const condition = originalInputs[conditionName];
      const substack = originalInputs[substackName];
      const elseInput = index < count ? [2, nestedIds[index + 1]] : finalElse;

      current.opcode = TYPE;
      current.inputs = {};
      if (condition) current.inputs.CONDITION = condition;
      if (substack) current.inputs.SUBSTACK = substack;
      if (elseInput) current.inputs.SUBSTACK2 = elseInput;
      if (index > 0) {
        current.parent = nestedIds[index - 1];
        current.topLevel = false;
        current.next = null;
        delete current.x;
        delete current.y;
      }
      reparentInput(blocks, condition, currentId);
      reparentInput(blocks, substack, currentId);
      reparentInput(blocks, elseInput, currentId);
    }
    block.mutation = nativeMutation(block.mutation);
    if (block.mutation && Object.keys(block.mutation).every((key) => ["tagName", "children"].includes(key))) {
      delete block.mutation;
    }
  }
  return blocks;
}

function isFlattenableChild(blocks, parentId, input) {
  const childId = mainInput(input);
  const child = childId && blocks[childId];
  return !!child && U.isBlock(child) && child.opcode === TYPE && child.parent === parentId &&
    !child.next && !child.topLevel && !child.comment && !child.mutation?.[MUTATION_ATTR] &&
    Object.keys(child.mutation || {}).every((key) => ["tagName", "children", "else", "elseif"].includes(key));
}

function resugar(blocks) {
  for (const id of Object.keys(blocks)) {
    const root = blocks[id];
    if (!U.isBlock(root) || root.opcode !== TYPE || root.mutation?.[MUTATION_ATTR]) continue;
    const parent = root.parent && blocks[root.parent];
    if (parent?.opcode === TYPE && mainInput(parent.inputs && parent.inputs.SUBSTACK2) === id) continue;
    const clauses = [root];
    const clauseIds = [id];
    let cursor = root;
    let cursorId = id;
    while (isFlattenableChild(blocks, cursorId, cursor.inputs && cursor.inputs.SUBSTACK2)) {
      const childId = mainInput(cursor.inputs.SUBSTACK2);
      cursor = blocks[childId];
      cursorId = childId;
      clauses.push(cursor);
      clauseIds.push(childId);
    }
    if (clauses.length < 2) continue;

    const inputs = {};
    clauses.forEach((clause, index) => {
      const condition = clause.inputs && clause.inputs.CONDITION;
      const substack = clause.inputs && clause.inputs.SUBSTACK;
      const conditionName = index === 0 ? "CONDITION" : INPUT_CONDITION(index);
      const substackName = index === 0 ? "SUBSTACK" : INPUT_SUBSTACK(index);
      if (condition) inputs[conditionName] = condition;
      if (substack) inputs[substackName] = substack;
      reparentInput(blocks, condition, id);
      reparentInput(blocks, substack, id);
    });
    const finalElse = clauses[clauses.length - 1].inputs && clauses[clauses.length - 1].inputs.SUBSTACK2;
    if (finalElse) inputs.SUBSTACK2 = finalElse;
    reparentInput(blocks, finalElse, id);

    root.inputs = inputs;
    root.mutation = nativeMutation(root.mutation) || { tagName: "mutation", children: [] };
    root.mutation[MUTATION_ATTR] = String(clauses.length - 1);
    for (let index = 1; index < clauseIds.length; index++) delete blocks[clauseIds[index]];
  }
  return blocks;
}

function hasIfElse(vm) {
  try {
    return (vm.runtime.targets || []).some((target) => {
      if (target.isOriginal === false || !target.id) return false;
      const blocks = JSON.parse(vm.toJSON(target.id)).blocks || {};
      return Object.values(blocks).some((block) => U.isBlock(block) && block.opcode === TYPE);
    });
  } catch {
    return false;
  }
}

export const elseIfPass = {
  id: "else-if",
  order: 5,
  detect: hasIfElse,
  isSugarBlock(block) {
    return !!block && block.type === TYPE;
  },
  desugar,
  resugar,
};
