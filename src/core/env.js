const FIBER_KEY = /^__react(InternalInstance|Fiber)\$/;

const fiberOf = (el) => {
  const k = Object.keys(el).find((x) => FIBER_KEY.test(x));
  return k ? el[k] : null;
};

function findUp(fiber, test) {
  for (let f = fiber, n = 0; f && n < 500; f = f.return, n++) if (test(f)) return f;
  return null;
}

function findDown(root, test, limit = 20000) {
  const stack = [root];
  let n = 0;
  while (stack.length && n++ < limit) {
    const f = stack.pop();
    if (!f) continue;
    if (test(f)) return f;
    if (f.sibling) stack.push(f.sibling);
    if (f.child) stack.push(f.child);
  }
  return null;
}

const isBlocksComponent = (f) => {
  const s = f.stateNode;
  return !!(s && typeof s === "object" && s.ScratchBlocks && s.props && s.props.vm);
};

export function findEditor() {
  const el = document.querySelector('[class*="gui_blocks-wrapper"], [class*="blocks_blocks"]');
  const root = el && fiberOf(el);
  if (!root) return null;
  const f = findUp(root, isBlocksComponent) || findDown(root, isBlocksComponent);
  return f ? { vm: f.stateNode.props.vm, Blockly: f.stateNode.ScratchBlocks, component: f.stateNode } : null;
}
