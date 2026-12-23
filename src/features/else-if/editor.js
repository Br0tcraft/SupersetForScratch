const TYPE = "control_if_else";
const MUTATION_ATTR = "supersetelseif";
const INPUT_CONDITION = (index) => `ADDON_ELSEIF_CONDITION_${index}`;
const INPUT_THEN = (index) => `ADDON_ELSEIF_THEN_${index}`;
const INPUT_SUBSTACK = (index) => `ADDON_ELSEIF_SUBSTACK_${index}`;

function image(symbol) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5" ry="5" fill="#EC9C13" stroke="#CF8B17" stroke-width="1.5"/><path fill="#fff" d="${symbol === "+" ? "M11 6h2v5h5v2h-5v5h-2v-5H6v-2h5z" : "M6 11h12v2H6z"}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function inputCount(block) {
  return Number(block.supersetElseIfCount_) || 0;
}

function addBranchInputs(block, index) {
  const conditionName = INPUT_CONDITION(index);
  const thenName = INPUT_THEN(index);
  const substackName = INPUT_SUBSTACK(index);
  block.appendValueInput(conditionName).setCheck("Boolean").appendField("else if");
  block.appendDummyInput(thenName).appendField("then");
  block.appendStatementInput(substackName);
  const moveBefore = (name, reference) => {
    if (typeof block.moveInputBefore === "function") {
      block.moveInputBefore(name, reference);
      return;
    }
    const moving = block.getInput(name);
    const ref = typeof reference === "string" ? block.getInput(reference) : reference;
    const inputs = block.inputList;
    const from = inputs.indexOf(moving);
    const to = inputs.indexOf(ref);
    if (from >= 0 && to >= 0 && from !== to) {
      inputs.splice(from, 1);
      inputs.splice(to > from ? to - 1 : to, 0, moving);
    }
  };
  const substack2 = block.getInput("SUBSTACK2");
  if (substack2) {
    const inputs = block.inputList || [];
    const substack2Index = inputs.indexOf(substack2);
    const prevInput = substack2Index > 0 ? inputs[substack2Index - 1] : null;
    const anchor = prevInput && prevInput.name !== "SUBSTACK" && !prevInput.name?.startsWith("ADDON_ELSEIF_")
      ? prevInput
      : substack2;
    if (typeof block.moveInputBefore === "function" && anchor === prevInput && !anchor.name) {
      for (const name of [conditionName, thenName, substackName]) {
        const moving = block.getInput(name);
        const from = inputs.indexOf(moving);
        const to = inputs.indexOf(anchor);
        if (from >= 0 && to >= 0 && from !== to) {
          inputs.splice(from, 1);
          inputs.splice(to > from ? to - 1 : to, 0, moving);
        }
      }
    } else {
      const refName = anchor.name || "SUBSTACK2";
      moveBefore(conditionName, refName);
      moveBefore(thenName, refName);
      moveBefore(substackName, refName);
    }
  }
}

function appendControls(block, Blockly, changeCount) {
  if (block.getInput("ADDON_ELSEIF_CONTROLS")) block.removeInput("ADDON_ELSEIF_CONTROLS", true);
  const controls = block.appendDummyInput("ADDON_ELSEIF_CONTROLS");
  if (typeof Blockly.FieldImage === "function") {
    const minus = new Blockly.FieldImage(image("-"), 24, 24, "Remove the last else-if branch", () => {
      changeCount(block, inputCount(block) - 1);
    });
    const plus = new Blockly.FieldImage(image("+"), 24, 24, "Add an else-if branch", () => {
      changeCount(block, inputCount(block) + 1);
    });
    controls.appendField(minus, "ADDON_ELSEIF_REMOVE");
    controls.appendField(plus, "ADDON_ELSEIF_ADD");
  } else {
    controls.appendField("−").appendField("+");
  }
}

function detachLastBranchToElse(block, index) {
  const conditionName = INPUT_CONDITION(index);
  const substackName = INPUT_SUBSTACK(index);
  const conditionInput = block.getInput(conditionName);
  if (conditionInput?.connection?.targetBlock()) conditionInput.connection.disconnect();

  const branchInput = block.getInput(substackName);
  const branch = branchInput?.connection?.targetBlock();
  if (!branch) return;
  branchInput.connection.disconnect();

  const elseInput = block.getInput("SUBSTACK2");
  const existingElse = elseInput?.connection?.targetBlock();
  if (existingElse) {
    elseInput.connection.disconnect();
    let last = branch;
    while (last.getNextBlock && last.getNextBlock()) last = last.getNextBlock();
    if (last.nextConnection && existingElse.previousConnection) {
      last.nextConnection.connect(existingElse.previousConnection);
    }
  }
  if (elseInput?.connection && branch.previousConnection) {
    elseInput.connection.connect(branch.previousConnection);
  }
}

function setBranchCount(block, Blockly, count, fireEvent = false) {
  const next = Math.max(0, Math.min(50, Math.floor(Number(count) || 0)));
  const previous = inputCount(block);
  if (next === previous) return;

  if (next < previous) detachLastBranchToElse(block, previous);
  const events = Blockly.Events;
  if (events?.disable) events.disable();
  try {
    if (next > previous) {
      for (let index = previous; index < next; index++) addBranchInputs(block, index + 1);
    } else {
      for (let index = previous; index > next; index--) {
        block.removeInput(INPUT_SUBSTACK(index), true);
        block.removeInput(INPUT_THEN(index), true);
        block.removeInput(INPUT_CONDITION(index), true);
      }
    }
    block.supersetElseIfCount_ = next;
  } finally {
    if (events?.enable) events.enable();
  }

  const ChangeEvent = events && (events.BlockChange || events.Change);
  if (fireEvent && ChangeEvent && events?.fire) {
    try {
      events.fire(new ChangeEvent(
        block,
        "mutation",
        events.BlockChange ? MUTATION_ATTR : null,
        String(previous),
        String(next)
      ));
    } catch { }
  }
}

export function installElseIfEditor(addon, Blockly, log) {
  const definition = Blockly.Blocks && Blockly.Blocks[TYPE];
  if (!definition || definition.__supersetElseIfWrapped) {
    if (!definition) log.warn("native control_if_else definition was unavailable");
    return () => {};
  }

  const originalInit = definition.init;
  const originalDomToMutation = definition.domToMutation;
  const originalMutationToDom = definition.mutationToDom;

  const changeCount = (block, count) => setBranchCount(block, Blockly, count, true);

  definition.init = function (...args) {
    originalInit.apply(this, args);
    this.supersetElseIfCount_ = 0;
    appendControls(this, Blockly, changeCount);
  };
  definition.domToMutation = function (mutation, ...args) {
    if (originalDomToMutation) originalDomToMutation.call(this, mutation, ...args);
    const count = mutation?.getAttribute?.(MUTATION_ATTR);
    setBranchCount(this, Blockly, count || 0);
  };
  definition.mutationToDom = function (...args) {
    const mutation = originalMutationToDom ? originalMutationToDom.apply(this, args) : null;
    const count = inputCount(this);
    if (!count) return mutation;
    const node = mutation || document.createElement("mutation");
    node.setAttribute(MUTATION_ATTR, String(count));
    return node;
  };
  definition.__supersetElseIfWrapped = true;

  const restore = () => {
    if (definition.init === wrappedInit) definition.init = originalInit;
    if (definition.domToMutation === wrappedDomToMutation) definition.domToMutation = originalDomToMutation;
    if (definition.mutationToDom === wrappedMutationToDom) definition.mutationToDom = originalMutationToDom;
    delete definition.__supersetElseIfWrapped;
  };
  const wrappedInit = definition.init;
  const wrappedDomToMutation = definition.domToMutation;
  const wrappedMutationToDom = definition.mutationToDom;
  addon.onDisable(restore);
  return restore;
}
