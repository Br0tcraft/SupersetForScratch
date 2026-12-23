import C from "../../lib/constants.js";
import U from "../../lib/blockutil.js";

export const BREAK = "addon_break";
export const CONTINUE = "addon_continue";
const MARK = "supersetbc";
const LOOP_TYPES = new Set(["control_repeat", "control_repeat_until", "control_forever"]);
const SUBSTACKS = (b) => Object.keys(b.inputs || {}).filter(U.isSubstack);
const valueField = (b, key) => b.fields && b.fields[key] && b.fields[key][0];
const hasMarker = (b) => !!(b && b.mutation && b.mutation[MARK]);

function marker(b, key, value) {
  b.mutation = { ...(b.mutation || {}), tagName: "mutation", children: [], [key]: value };
}
function clearMarker(b, key) {
  if (!b.mutation) return;
  delete b.mutation[key];
  if (Object.keys(b.mutation).every((k) => k === "tagName" || k === "children")) delete b.mutation;
}
function newId(blocks, base) {
  let id = base;
  while (blocks[id]) id += "::next";
  return id;
}
function setVar(blocks, id, parent, varId, value, mark) {
  const b = U.mkBlock("data_setvariableto", {
    parent: parent || null,
    inputs: { VALUE: [1, [10, String(value)]] },
    fields: { VARIABLE: [varId, varId] },
  });
  if (mark) marker(b, MARK, mark);
  blocks[id] = b;
  return id;
}
function getter(varId, name = varId) {
  return [12, name, varId];
}
function reparent(blocks, input, parent) {
  for (const id of U.inputIds(input)) if (blocks[id]) blocks[id].parent = parent;
}
function mutationWithoutFeature(b) {
  if (!b.mutation) return undefined;
  const copy = { ...b.mutation };
  delete copy[MARK];
  return Object.keys(copy).some((k) => k !== "tagName" && k !== "children") ? copy : undefined;
}
function setParentInput(blocks, parent, inputName, first) {
  const p = blocks[parent];
  if (first) {
    p.inputs[inputName] = [2, first];
    blocks[first].parent = parent;
    blocks[first].topLevel = false;
  } else delete p.inputs[inputName];
}

function transfer(blocks, id, kind, info, next) {
  const b = blocks[id];
  const oldTop = b.topLevel;
  const oldX = b.x, oldY = b.y;
  b.inputs = {};
  b.fields = {};
  b.mutation = undefined;
  b.next = next;
  if (next) blocks[next].parent = id;
  if (kind === "break" && info.type === "control_forever") {
    b.opcode = "control_stop";
    b.fields.STOP_OPTION = ["this script", null];
    marker(b, MARK, "forever-break");
    return id;
  }
  b.opcode = "data_setvariableto";
  b.fields.VARIABLE = [info.skip, info.skip];
  b.inputs.VALUE = [1, [10, "1"]];
  marker(b, MARK, kind === "continue" ? "continue" : "break-skip");
  if (kind === "continue") return id;
  const secondId = newId(blocks, `${info.loopId}::bc::break-set`);
  const second = U.mkBlock("data_setvariableto", {
    parent: id,
    inputs: { VALUE: [1, [10, "1"]] },
    fields: { VARIABLE: [info.stop, info.stop] },
    next: null,
  });
  marker(second, MARK, "break-stop");
  blocks[secondId] = second;
  b.next = secondId;
  if (next) blocks[next].parent = secondId;
  if (oldTop) {
    b.topLevel = true; b.x = oldX; b.y = oldY;
    second.parent = id;
  }
  return id;
}

function guardStatement(blocks, id, info, next) {
  const original = blocks[id];
  const internalNext = original.mutation?.[MARK] === "break-skip" ? original.next : null;
  const guardId = newId(blocks, `${id}::bc::guard`);
  const equalsId = `${guardId}::equals`;
  const getId = `${guardId}::get`;
  const guard = U.mkBlock("control_if", {
    parent: original.parent,
    next,
    topLevel: original.topLevel,
    ...(original.topLevel ? { x: original.x, y: original.y } : {}),
    inputs: { CONDITION: [2, equalsId], SUBSTACK: [2, id] },
  });
  marker(guard, MARK, "guard");
  const equals = U.mkBlock("operator_equals", {
    parent: guardId,
    inputs: { OPERAND1: [3, getId, [10, "0"]], OPERAND2: [1, [10, "0"]] },
  });
  const get = U.mkBlock("data_variable", { parent: equalsId, fields: { VARIABLE: [info.skip, info.skip] } });
  blocks[guardId] = guard; blocks[equalsId] = equals; blocks[getId] = get;
  original.parent = guardId;
  original.topLevel = false;
  delete original.x; delete original.y;
  original.next = internalNext;
  if (internalNext) blocks[internalNext].parent = id;
  return guardId;
}

function transformScope(blocks, first, parentId, inputName, info, ctx) {
  let cursor = first;
  let head = first;
  let previous = null;
  while (cursor && blocks[cursor]) {
    const b = blocks[cursor];
    const next = b.next;
    let statementFirst = cursor;

    if (b.opcode === BREAK || b.opcode === CONTINUE) {
      if (!info) {
        const label = b.opcode === BREAK ? "break" : "continue";
        ctx.warnings.push(`target "${ctx.name}": removed ${label} outside a supported loop`);
        U.cutOut(blocks, cursor, cursor);
        delete blocks[cursor];
        if (cursor === first) head = next;
        cursor = next;
        continue;
      }
      statementFirst = transfer(blocks, cursor, b.opcode === BREAK ? "break" : "continue", info, next);
    } else if (LOOP_TYPES.has(b.opcode)) {
      processLoop(blocks, cursor, ctx);
    } else {
      for (const sub of SUBSTACKS(b)) {
        const child = U.blockInSlot(b.inputs[sub]);
        if (child) {
          const transformed = transformScope(blocks, child, cursor, sub, info, ctx);
          setParentInput(blocks, cursor, sub, transformed);
        }
      }
    }

    if (!info) {
      previous = cursor;
      cursor = next;
      continue;
    }
    const guardId = guardStatement(blocks, statementFirst, info, next);
    if (previous) {
      blocks[previous].next = guardId;
      blocks[guardId].parent = previous;
      blocks[guardId].topLevel = false;
    } else if (parentId) {
      head = guardId;
      const p = blocks[parentId];
      if (p.next === cursor) p.next = guardId;
      else if (inputName) setParentInput(blocks, parentId, inputName, guardId);
      blocks[guardId].parent = parentId;
      blocks[guardId].topLevel = false;
    } else {
      head = guardId;
    }
    previous = guardId;
    cursor = next;
  }
  return head;
}

function prepareNestedLoops(blocks, first, ctx) {
  for (let cursor = first; cursor && blocks[cursor];) {
    const b = blocks[cursor];
    const next = b.next;
    if (LOOP_TYPES.has(b.opcode)) {
      processLoop(blocks, cursor, ctx);
    } else {
      for (const sub of SUBSTACKS(b)) {
        const child = U.blockInSlot(b.inputs[sub]);
        if (child) prepareNestedLoops(blocks, child, ctx);
      }
    }
    cursor = next;
  }
}

function containsLocalTransfer(blocks, first) {
  for (let cursor = first; cursor && blocks[cursor]; cursor = blocks[cursor].next) {
    const b = blocks[cursor];
    if (b.opcode === BREAK || b.opcode === CONTINUE) return true;
    if (LOOP_TYPES.has(b.opcode)) continue;
    for (const sub of SUBSTACKS(b)) {
      const child = U.blockInSlot(b.inputs[sub]);
      if (child && containsLocalTransfer(blocks, child)) return true;
    }
  }
  return false;
}

function processLoop(blocks, id, ctx) {
  const loop = blocks[id];
  if (!LOOP_TYPES.has(loop.opcode) || loop.mutation?.[MARK] === "loop") return;
  const type = loop.opcode;
  if (type === "control_repeat_until" && isEmptyPrimitiveInput(loop.inputs?.CONDITION)) return;
  if (type === "control_repeat" && isEmptyPrimitiveInput(loop.inputs?.TIMES)) return;
  const bodyInput = loop.inputs && loop.inputs.SUBSTACK;
  let bodyFirst = U.blockInSlot(bodyInput);
  if (bodyFirst) prepareNestedLoops(blocks, bodyFirst, ctx);
  bodyFirst = U.blockInSlot(loop.inputs && loop.inputs.SUBSTACK);
  if (!containsLocalTransfer(blocks, bodyFirst)) return;
  const vars = {
    type,
    loopId: id,
    skip: `${C.PREFIX}BC::${id}::skip`,
    stop: `${C.PREFIX}BC::${id}::break`,
    count: `${C.PREFIX}BC::${id}::remaining`,
  };
  ctx.declare(vars.skip, vars.skip, "");
  if (type !== "control_forever") ctx.declare(vars.stop, vars.stop, "");
  if (type === "control_repeat") ctx.declare(vars.count, vars.count, "");

  let transformedBody = bodyFirst;
  if (bodyFirst) transformedBody = transformScope(blocks, bodyFirst, id, "SUBSTACK", vars, ctx);

  const resetId = newId(blocks, `${id}::bc::reset-skip`);
  setVar(blocks, resetId, id, vars.skip, 0, "reset-skip");
  let bodyFirstId = resetId;

  let originalCondition;
  if (type === "control_repeat_until") originalCondition = loop.inputs.CONDITION;
  if (type === "control_repeat") {
    const times = loop.inputs.TIMES;
    const roundId = newId(blocks, `${id}::bc::round`);
    const round = U.mkBlock("operator_round", {
      parent: null,
      inputs: { NUM: times },
    });
    blocks[roundId] = round; reparent(blocks, times, roundId);
    const countInit = newId(blocks, `${id}::bc::init-count`);
    const countSet = U.mkBlock("data_setvariableto", {
      inputs: { VALUE: [3, roundId, [10, "0"]] },
      fields: { VARIABLE: [vars.count, vars.count] },
    });
    marker(countSet, MARK, "init-count");
    blocks[countInit] = countSet; round.parent = countInit;
    vars.countInit = countInit;
  }

  if (type === "control_repeat") {
    const decId = newId(blocks, `${id}::bc::decrement`);
    const minusId = `${decId}::minus`;
    const countGet = `${decId}::get`;
    blocks[decId] = U.mkBlock("data_setvariableto", {
      inputs: { VALUE: [3, minusId, [10, "0"]] },
      fields: { VARIABLE: [vars.count, vars.count] },
    });
    marker(blocks[decId], MARK, "decrement");
    blocks[minusId] = U.mkBlock("operator_subtract", {
      parent: decId,
      inputs: { NUM1: [3, countGet, [10, "0"]], NUM2: [1, [10, "1"]] },
    });
    blocks[countGet] = U.mkBlock("data_variable", {
      parent: minusId, fields: { VARIABLE: [vars.count, vars.count] },
    });
    // Put the decrement after the original body, even when break or continue skips the rest.
    if (transformedBody) {
      const lastBody = U.lastInChain(blocks, transformedBody);
      blocks[lastBody].next = decId;
      blocks[decId].parent = lastBody;
    } else {
      blocks[resetId].next = decId;
      blocks[decId].parent = resetId;
    }
  }

  const resetStopId = newId(blocks, `${id}::bc::reset-break`);
  if (type !== "control_forever") {
    setVar(blocks, resetStopId, null, vars.stop, 0, "init-break");
  }
  const initSkipId = newId(blocks, `${id}::bc::init-skip`);
  setVar(blocks, initSkipId, null, vars.skip, 0, "init-skip");

  if (type === "control_repeat") {
    const countGet = `${id}::bc::cond-count`;
    const gtId = `${id}::bc::cond-gt`;
    const notId = `${id}::bc::cond-not`;
    const stopCheck = `${id}::bc::cond-break-check`;
    const stopGet = `${id}::bc::cond-break`;
    const orId = `${id}::bc::cond-or`;
    blocks[countGet] = U.mkBlock("data_variable", { parent: gtId, fields: { VARIABLE: [vars.count, vars.count] } });
    blocks[gtId] = U.mkBlock("operator_gt", {
      parent: notId,
      inputs: { OPERAND1: [3, countGet, [10, "0"]], OPERAND2: [1, [10, "0"]] },
    });
    blocks[notId] = U.mkBlock("operator_not", { parent: orId, inputs: { OPERAND: [2, gtId] } });
    blocks[stopCheck] = U.mkBlock("operator_equals", {
      parent: orId,
      inputs: { OPERAND1: [3, stopGet, [10, "0"]], OPERAND2: [1, [10, "1"]] },
    });
    blocks[stopGet] = U.mkBlock("data_variable", { parent: stopCheck, fields: { VARIABLE: [vars.stop, vars.stop] } });
    blocks[orId] = U.mkBlock("operator_or", {
      parent: id,
      inputs: { OPERAND1: [2, notId], OPERAND2: [2, stopCheck] },
    });
    marker(blocks[orId], MARK, "count-condition");
    loop.opcode = "control_repeat_until";
    loop.inputs = { ...loop.inputs, CONDITION: [2, orId] };
    delete loop.inputs.TIMES;
    marker(loop, MARK, "loop");
  } else if (type === "control_repeat_until") {
    const condId = newId(blocks, `${id}::bc::cond-or`);
    const stopCheck = `${condId}::break-check`;
    const stopGet = `${condId}::break`;
    const oldCondition = loop.inputs.CONDITION;
    blocks[condId] = U.mkBlock("operator_or", {
      parent: id,
      inputs: { OPERAND1: oldCondition, OPERAND2: [2, stopCheck] },
    });
    reparent(blocks, oldCondition, condId);
    blocks[stopCheck] = U.mkBlock("operator_equals", {
      parent: condId,
      inputs: { OPERAND1: [3, stopGet, [10, "0"]], OPERAND2: [1, [10, "1"]] },
    });
    blocks[stopGet] = U.mkBlock("data_variable", { parent: stopCheck, fields: { VARIABLE: [vars.stop, vars.stop] } });
    loop.inputs.CONDITION = [2, condId];
    marker(blocks[condId], MARK, "condition");
    marker(loop, MARK, "loop");
  } else {
    marker(loop, MARK, "loop");
  }

  if (transformedBody) {
    blocks[resetId].next = transformedBody;
    blocks[transformedBody].parent = resetId;
    blocks[transformedBody].topLevel = false;
  }
  loop.inputs = loop.inputs || {};
  loop.inputs.SUBSTACK = [2, bodyFirstId];
  blocks[bodyFirstId].parent = id;
  if (type === "control_repeat") {
    const inits = [resetStopId, vars.countInit, initSkipId].filter(Boolean);
    U.linkUp(blocks, inits);
    U.insertBefore(blocks, id, inits[0], inits[inits.length - 1]);
  } else {
    U.linkUp(blocks, [resetStopId, initSkipId].filter((x) => type !== "control_forever" || x !== resetStopId));
    const inits = type === "control_forever" ? [initSkipId] : [resetStopId, initSkipId];
    U.insertBefore(blocks, id, inits[0], inits[inits.length - 1]);
  }
}

function desugar(blocks, ctx) {
  const roots = Object.keys(blocks).filter((id) => U.isBlock(blocks[id]) && !blocks[id].parent && blocks[id].topLevel);
  for (const id of roots) {
    const root = blocks[id];
    if (root && LOOP_TYPES.has(root.opcode)) {
      processLoop(blocks, id, ctx);
      if (root.next) {
        prepareNestedLoops(blocks, root.next, ctx);
        transformScope(blocks, root.next, null, null, null, ctx);
      }
    }
    else {
      prepareNestedLoops(blocks, id, ctx);
      transformScope(blocks, id, null, null, null, ctx);
    }
  }
  return blocks;
}

function hiddenIsUsed(vm) {
  try {
    return (vm.runtime.targets || []).some((target) => {
      if (target.isOriginal === false || !target.id) return false;
      const b = JSON.parse(vm.toJSON(target.id)).blocks || {};
      return Object.values(b).some((x) => U.isBlock(x) && hasMarker(x));
    });
  } catch { return false; }
}

function unlink(blocks, id) {
  const b = blocks[id];
  if (!b) return null;
  const parentId = b.parent, next = b.next;
  if (parentId && blocks[parentId]) {
    const p = blocks[parentId];
    if (p.next === id) p.next = next;
    else {
      for (const name of Object.keys(p.inputs || {})) {
        if (U.isSubstack(name) && U.blockInSlot(p.inputs[name]) === id) {
          if (next) p.inputs[name][1] = next;
          else delete p.inputs[name];
          break;
        }
      }
    }
  }
  if (next) {
    blocks[next].parent = parentId || null;
    if (!parentId) {
      blocks[next].topLevel = true;
      if (b.topLevel) {
        if (b.x === undefined) delete blocks[next].x; else blocks[next].x = b.x;
        if (b.y === undefined) delete blocks[next].y; else blocks[next].y = b.y;
      }
    }
  }
  delete blocks[id];
  return next;
}
function removeTreeKeep(blocks, id, keep) {
  if (!id || keep.has(id) || !blocks[id]) return;
  const b = blocks[id];
  for (const inp of Object.values(b.inputs || {})) for (const child of U.inputIds(inp)) removeTreeKeep(blocks, child, keep);
  delete blocks[id];
}
function removeFeatureMutation(b) {
  const m = mutationWithoutFeature(b);
  if (m) b.mutation = m;
  else delete b.mutation;
}
function unwrapGuard(blocks, id) {
  const guard = blocks[id];
  const child = U.blockInSlot(guard.inputs.SUBSTACK);
  const parentId = guard.parent;
  const next = guard.next;
  const parent = parentId && blocks[parentId];
  if (parent) {
    if (parent.next === id) parent.next = child || next;
    else for (const key of Object.keys(parent.inputs || {})) {
      if (U.isSubstack(key) && U.blockInSlot(parent.inputs[key]) === id) {
        if (child || next) parent.inputs[key][1] = child || next;
        else delete parent.inputs[key];
        break;
      }
    }
  }
  if (child) {
    blocks[child].parent = parentId || null;
    blocks[child].topLevel = !parentId;
    const last = U.lastInChain(blocks, child);
    blocks[last].next = next;
    if (next) blocks[next].parent = last;
  } else if (next) {
    blocks[next].parent = parentId || null;
    blocks[next].topLevel = !parentId;
  }
  const keep = new Set(child ? U.chainBlocks(blocks, child) : []);
  for (const inp of Object.values(guard.inputs || {})) for (const ref of U.inputIds(inp)) removeTreeKeep(blocks, ref, keep);
  delete blocks[id];
}
function restoreTransfer(blocks, id) {
  const b = blocks[id];
  const kind = b.mutation[MARK];
  if (kind === "break-skip") {
    const second = b.next && blocks[b.next];
    if (second && second.mutation?.[MARK] === "break-stop") unlink(blocks, b.next);
    b.opcode = BREAK; b.inputs = {}; b.fields = {}; b.next = second ? second.next : b.next;
  } else if (kind === "continue") {
    b.opcode = CONTINUE; b.inputs = {}; b.fields = {};
  } else if (kind === "forever-break") {
    b.opcode = BREAK; b.inputs = {}; b.fields = {};
  } else return;
  removeFeatureMutation(b);
}

function resugar(blocks) {
  for (const id of Object.keys(blocks)) {
    const loop = blocks[id];
    if (!U.isBlock(loop) || loop.mutation?.[MARK] !== "loop") continue;
    const condRef = U.blockInSlot(loop.inputs && loop.inputs.CONDITION);
    const cond = condRef && blocks[condRef];
    const isCounted = cond?.mutation?.[MARK] === "count-condition";
    const originalInput = isCounted
      ? (() => {
          const init = Object.keys(blocks).find((key) => blocks[key]?.mutation?.[MARK] === "init-count" && blocks[key].fields?.VARIABLE?.[1] && String(blocks[key].fields.VARIABLE[1]).includes(`BC::${id}::remaining`));
          const roundId = init && U.blockInSlot(blocks[init].inputs.VALUE);
          const round = roundId && blocks[roundId];
          return round && round.opcode === "operator_round" ? round.inputs.NUM : undefined;
        })()
      : cond && cond.opcode === "operator_or" ? cond.inputs.OPERAND1 : loop.inputs.CONDITION;

    const body = U.blockInSlot(loop.inputs.SUBSTACK);
    if (body && blocks[body]?.mutation?.[MARK] === "reset-skip") {
      const next = blocks[body].next;
      if (next) blocks[next].parent = id;
      if (next) loop.inputs.SUBSTACK = [2, next]; else delete loop.inputs.SUBSTACK;
      delete blocks[body];
    }
    const last = loop.inputs.SUBSTACK && U.blockInSlot(loop.inputs.SUBSTACK);
    if (last) {
      const chain = U.chainBlocks(blocks, last);
      const dec = chain.find((x) => blocks[x]?.mutation?.[MARK] === "decrement");
      if (dec) {
        for (const input of Object.values(blocks[dec].inputs || {})) {
          for (const child of U.inputIds(input)) removeTreeKeep(blocks, child, new Set());
        }
        unlink(blocks, dec);
      }
    }

    if (isCounted && originalInput) {
      const roundId = U.blockInSlot(blocks[Object.keys(blocks).find((key) => blocks[key]?.mutation?.[MARK] === "init-count" && String(blocks[key].fields?.VARIABLE?.[1]).includes(`BC::${id}::remaining`))]?.inputs.VALUE);
      const round = roundId && blocks[roundId];
      const oldExpr = round && round.inputs.NUM;
      const keep = new Set(U.inputIds(oldExpr));
      if (roundId) removeTreeKeep(blocks, roundId, keep);
      removeTreeKeep(blocks, condRef, new Set());
      loop.opcode = "control_repeat";
      loop.inputs.TIMES = originalInput;
      delete loop.inputs.CONDITION;
      reparent(blocks, originalInput, id);
    } else {
      if (cond && cond.opcode === "operator_or") {
        const orig = cond.inputs.OPERAND1;
        const keep = new Set(U.inputIds(orig));
        removeTreeKeep(blocks, condRef, keep);
        loop.inputs.CONDITION = orig;
        reparent(blocks, orig, id);
      }
    }

    const helperIds = Object.keys(blocks).filter((blockId) =>
      ["init-break", "init-skip", "init-count"].includes(blocks[blockId]?.mutation?.[MARK])
    );
    for (const blockId of helperIds.reverse()) unlink(blocks, blockId);
  }
  for (const id of Object.keys(blocks)) if (blocks[id]?.mutation?.[MARK] === "guard") unwrapGuard(blocks, id);
  for (const id of Object.keys(blocks)) if (blocks[id]?.mutation?.[MARK]) restoreTransfer(blocks, id);
  for (const b of Object.values(blocks)) if (U.isBlock(b) && b.mutation?.[MARK]) removeFeatureMutation(b);
  return blocks;
}

function isEmptyPrimitiveInput(input) {
  return !Array.isArray(input) ||
    (input[0] === 1 && Array.isArray(input[1]) && input[1][0] === 10 && String(input[1][1] ?? "").trim() === "");
}

export const breakContinuePass = {
  id: "break-continue",
  order: 100,
  detect(v) {
    return (v.runtime.targets || []).some((target) => {
      const blocks = target.blocks && (target.blocks._blocks || target.blocks);
      return blocks && Object.values(blocks).some((b) =>
        b && (b.opcode === BREAK || b.opcode === CONTINUE || b.type === BREAK || b.type === CONTINUE || b.mutation?.supersetbc));
    });
  },
  isSugarBlock: (b) => !!b && (b.type === BREAK || b.type === CONTINUE),
  desugar,
  resugar,
  retainHidden(id, v) {
    if (!id.startsWith(`${C.PREFIX}BC::`)) return false;
    return (v.runtime.targets || []).some((target) => {
      const blocks = target.blocks && (target.blocks._blocks || target.blocks);
      return blocks && Object.values(blocks).some((b) =>
        b && Object.values(b.fields || {}).some((field) => field && field[1] === id));
    });
  },
};
