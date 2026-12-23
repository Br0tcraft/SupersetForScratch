const MUTATION_ATTR = "supersetopchain";
const INPUT_ARG = (index) => `ADDON_OP_ARG_${index}`;

const OP_CONFIG = {
  operator_add: { symbol: "+", check: null, shadow: ["math_number", "NUM", "0"] },
  operator_subtract: { symbol: "-", check: null, shadow: ["math_number", "NUM", "0"] },
  operator_multiply: { symbol: "*", check: null, shadow: ["math_number", "NUM", "0"] },
  operator_divide: { symbol: "/", check: null, shadow: ["math_number", "NUM", "0"] },
  operator_and: { symbol: "and", check: "Boolean", shadow: null },
  operator_or: { symbol: "or", check: "Boolean", shadow: null },
  operator_join: { symbol: null, check: null, shadow: ["text", "TEXT", ""] },
};

function image(symbol) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><rect x="1" y="1" width="22" height="22" rx="5" ry="5" fill="#59C059" stroke="#389438" stroke-width="1.5"/><path fill="#fff" d="${symbol === "+" ? "M11 6h2v5h5v2h-5v5h-2v-5H6v-2h5z" : "M6 11h12v2H6z"}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

function inputCount(block) {
  return Number(block.supersetOpChainCount_) || 0;
}

function addOperandInput(block, config, index) {
  const argName = INPUT_ARG(index);
  const input = block.appendValueInput(argName);
  if (config.check) input.setCheck(config.check);
  if (config.symbol) input.appendField(config.symbol);
  if (config.shadow && input.connection?.setShadowDom) {
    const shadow = document.createElement("shadow");
    shadow.setAttribute("type", config.shadow[0]);
    const field = document.createElement("field");
    field.setAttribute("name", config.shadow[1]);
    field.textContent = config.shadow[2];
    shadow.appendChild(field);
    input.connection.setShadowDom(shadow);
  }

  if (block.getInput("ADDON_OP_CONTROLS")) {
    if (typeof block.moveInputBefore === "function") {
      block.moveInputBefore(argName, "ADDON_OP_CONTROLS");
    } else {
      const inputs = block.inputList;
      const moving = block.getInput(argName);
      const ref = block.getInput("ADDON_OP_CONTROLS");
      const from = inputs.indexOf(moving);
      const to = inputs.indexOf(ref);
      if (from >= 0 && to >= 0 && from !== to) {
        inputs.splice(from, 1);
        inputs.splice(to > from ? to - 1 : to, 0, moving);
      }
    }
  }
}

function appendControls(block, Blockly, changeCount) {
  if (block.getInput("ADDON_OP_CONTROLS")) block.removeInput("ADDON_OP_CONTROLS", true);
  const controls = block.appendDummyInput("ADDON_OP_CONTROLS");
  if (typeof Blockly.FieldImage === "function") {
    const minus = new Blockly.FieldImage(image("-"), 24, 24, "Remove the last operand", () => {
      changeCount(block, inputCount(block) - 1);
    });
    const plus = new Blockly.FieldImage(image("+"), 24, 24, "Add an operand", () => {
      changeCount(block, inputCount(block) + 1);
    });
    controls.appendField(minus, "ADDON_OP_REMOVE");
    controls.appendField(plus, "ADDON_OP_ADD");
  } else {
    controls.appendField("−").appendField("+");
  }
}

function setOperandCount(block, Blockly, config, count, fireEvent = false) {
  const next = Math.max(0, Math.min(50, Math.floor(Number(count) || 0)));
  const previous = inputCount(block);
  if (next === previous) return;

  const events = Blockly.Events;
  if (events?.disable) events.disable();
  try {
    if (next > previous) {
      for (let index = previous; index < next; index++) {
        addOperandInput(block, config, index + 1);
      }
    } else {
      for (let index = previous; index > next; index--) {
        const argName = INPUT_ARG(index);
        block.removeInput(argName);
      }
    }
    block.supersetOpChainCount_ = next;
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

export function installOpChainsEditor(addon, Blockly, log) {
  if (!Blockly.Blocks) return () => {};
  const restore = [];

  for (const [type, config] of Object.entries(OP_CONFIG)) {
    const definition = Blockly.Blocks[type];
    if (!definition || definition.__supersetOpChainWrapped) {
      if (!definition) log.warn(`native ${type} definition was unavailable`);
      continue;
    }

    const originalInit = definition.init;
    const originalDomToMutation = definition.domToMutation;
    const originalMutationToDom = definition.mutationToDom;

    const changeCount = (block, count) => setOperandCount(block, Blockly, config, count, true);

    const wrappedInit = function (...args) {
      originalInit.apply(this, args);
      this.supersetOpChainCount_ = 0;
      appendControls(this, Blockly, changeCount);
    };
    const wrappedDomToMutation = function (mutation, ...args) {
      if (originalDomToMutation) originalDomToMutation.call(this, mutation, ...args);
      const count = mutation?.getAttribute?.(MUTATION_ATTR);
      setOperandCount(this, Blockly, config, count || 0);
    };
    const wrappedMutationToDom = function (...args) {
      const mutation = originalMutationToDom ? originalMutationToDom.apply(this, args) : null;
      const count = inputCount(this);
      if (!count) return mutation;
      const node = mutation || document.createElement("mutation");
      node.setAttribute(MUTATION_ATTR, String(count));
      return node;
    };
    definition.init = wrappedInit;
    definition.domToMutation = wrappedDomToMutation;
    definition.mutationToDom = wrappedMutationToDom;
    definition.__supersetOpChainWrapped = true;
    restore.push(() => {
      if (definition.init === wrappedInit) definition.init = originalInit;
      if (definition.domToMutation === wrappedDomToMutation) {
        if (originalDomToMutation) definition.domToMutation = originalDomToMutation;
        else delete definition.domToMutation;
      }
      if (definition.mutationToDom === wrappedMutationToDom) {
        if (originalMutationToDom) definition.mutationToDom = originalMutationToDom;
        else delete definition.mutationToDom;
      }
      delete definition.__supersetOpChainWrapped;
    });
  }

  return () => {
    for (const dispose of restore.reverse()) dispose();
    addon.workspace.refresh();
  };
}
