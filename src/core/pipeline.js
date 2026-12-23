import core from "../lib/index.js";
import C from "../lib/constants.js";

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const hiddenVarRe = new RegExp(`<variable\\b[^>]*\\bid="${escRe(C.PREFIX)}[^"]*"[^>]*>[^<]*</variable>`, "g");

export function createPipeline(vm, log, onChange = () => {}, onTransactionCommit = () => {}) {
  const passes = new Map();
  const beforeView = new Set();
  let listening = false;
  let transactionActive = false;

  const ordered = () => [...passes.values()].sort((a, b) => (a.order || 0) - (b.order || 0));
  const safe = (fn) => {
    try {
      return !!fn();
    } catch (e) {
      return false;
    }
  };
  const usesSuperset = () => ordered().some((p) => p.detect && safe(() => p.detect(vm)));
  const isSugarBlock = (b) => ordered().some((p) => p.isSugarBlock && safe(() => p.isSugarBlock(b)));

  function view(xml) {
    let out = xml.replace(hiddenVarRe, "");
    const target = vm.editingTarget;
    if (!target || !usesSuperset()) return out;

    const original = target.blocks.toXML(target.comments);
    if (!original) return out;
    const at = out.lastIndexOf(original);
    if (at < 0) throw new Error("could not find the block XML inside the workspaceUpdate payload");

    let blocks = JSON.parse(vm.toJSON(target.id)).blocks;
    const ctx = { name: "view", warnings: [] };
    for (const p of ordered().reverse()) if (p.resugar) blocks = p.resugar(blocks, ctx) || blocks;
    ctx.warnings.forEach((w) => log.warn(w));
    const viewXml = core.blocksToXml(blocks, target.comments);
    return out.slice(0, at) + viewXml + out.slice(at + original.length);
  }

  const onUpdate = (data) => {
    for (const fn of [...beforeView]) {
      try {
        fn(data);
      } catch (e) {
        log.warn("beforeView hook failed", e);
      }
    }
    if (!data || typeof data.xml !== "string") return;
    try {
      data.xml = view(data.xml);
    } catch (e) {
      log.error("view transform failed, showing the vanilla blocks instead", e);
    }
  };
  const syncListener = () => {
    if (passes.size && !listening) {
      vm.prependListener("workspaceUpdate", onUpdate);
      listening = true;
    } else if (!passes.size && listening) {
      vm.removeListener("workspaceUpdate", onUpdate);
      listening = false;
    }
  };

  function ensureCommittedHiddenVars(vars) {
    const stage = vm.runtime.getTargetForStage();
    for (const [id, v] of vars) {
      const owner = v.target || stage;
      if (!owner.variables[id]) {
        owner.createVariable(id, v.name, v.type);
        if (v.value !== undefined && owner.variables[id]) owner.variables[id].value = v.value;
      }
    }
  }

  function collectUsedVariableIds(blockMaps) {
    const used = new Set();
    for (const blocks of blockMaps) {
      for (const b of Object.values(blocks || {})) {
        if (!b || !b.fields) continue;
        for (const f of Object.values(b.fields)) if (f && f.id) used.add(f.id);
      }
    }
    return used;
  }

  function removeVariable(owner, id, preserveMonitor = false) {
    if (!preserveMonitor && typeof owner.deleteVariable === "function") owner.deleteVariable(id);
    else delete owner.variables[id];
  }

  function transaction(build) {
    if (transactionActive) throw new Error("pipeline transactions cannot be nested");
    transactionActive = true;
    try {
      return runTransaction(build);
    } finally {
      transactionActive = false;
    }
  }

  function runTransaction(build) {
    if (typeof build !== "function") throw new TypeError("pipeline.transaction expects a callback");
    const targets = [];
    const seenBlocks = new Set();
    for (const target of vm.runtime.targets) {
      if (target.isOriginal === false || !target.blocks || seenBlocks.has(target.blocks)) continue;
      seenBlocks.add(target.blocks);
      targets.push(target);
    }
    const ownerKeys = new Map(targets.map((target, index) => [target, `target-${index}`]));
    let externalOwnerId = 0;
    const states = new Map();
    const ensure = new Map();
    const deletes = new Map();
    const valueUpdates = new Map();
    let cleanupRequested = false;
    let cleanupCandidates = [];
    let acceptingPlan = true;
    const assertPlanOpen = () => {
      if (!acceptingPlan) throw new Error("pipeline transaction plan is already closed");
    };

    const stateFor = (target) => {
      let state = states.get(target);
      if (!state) {
        state = { target, blocks: JSON.parse(vm.toJSON(target.id)).blocks || {}, changed: false, internal: null };
        states.set(target, state);
      }
      return state;
    };
    const ownerFor = (item) => {
      const owner = item.target || vm.runtime.getTargetForStage();
      if (!owner || !owner.variables) throw new Error("cannot mutate hidden variables before their owner is available");
      if (typeof item.id !== "string" || !item.id.startsWith(C.PREFIX)) {
        throw new Error(`hidden variable id must start with ${C.PREFIX}`);
      }
      return owner;
    };
    const keyFor = (owner, id) => {
      if (!ownerKeys.has(owner)) ownerKeys.set(owner, `external-${++externalOwnerId}`);
      return `${ownerKeys.get(owner)}::${id}`;
    };
    const api = {
      transformTargets(transform) {
        assertPlanOpen();
        if (typeof transform !== "function") throw new TypeError("transformTargets expects a callback");
        let changed = 0;
        for (const target of targets) {
          const state = stateFor(target);
          if (transform(state.blocks, target)) {
            state.changed = true;
            changed++;
          }
        }
        return changed;
      },
      ensureHiddenVars(vars) {
        assertPlanOpen();
        for (const item of vars || []) {
          const owner = ownerFor(item);
          const key = keyFor(owner, item.id);
          if (!ensure.has(key)) ensure.set(key, { ...item, owner });
        }
      },
      deleteHiddenVars(ids) {
        assertPlanOpen();
        const stage = vm.runtime.getTargetForStage();
        queueDeletes((ids || []).map((id) => ({ id, target: stage })));
      },
      deleteVariables(items) {
        assertPlanOpen();
        queueDeletes(items);
      },
      setVariableValue(target, id, value) {
        assertPlanOpen();
        const owner = ownerFor({ target, id });
        valueUpdates.set(keyFor(owner, id), { owner, id, value });
      },
      cleanupOrphans() { assertPlanOpen(); cleanupRequested = true; },
    };
    function queueDeletes(items) {
      for (const item of items || []) {
        const owner = ownerFor(item);
        const { id } = item;
        deletes.set(keyFor(owner, id), { owner, id, preserveMonitor: !!item.preserveMonitor });
      }
    }

    let result;
    try {
      result = build(api);
    } catch (error) {
      acceptingPlan = false;
      throw error;
    }
    if (result && typeof result.then === "function") {
      acceptingPlan = false;
      Promise.resolve(result).catch((error) => log.warn("asynchronous transaction callback rejected", error));
      throw new TypeError("pipeline.transaction callback must be synchronous");
    }
    acceptingPlan = false;
    const prepared = [];
    for (const state of states.values()) {
      if (!state.changed) continue;
      state.internal = core.toVmBlocks(state.blocks);
      prepared.push(state);
    }

    const stage = vm.runtime.getTargetForStage();
    if (cleanupRequested && stage && stage.variables) {
      const stagedBlocks = new Map(prepared.map((state) => [state.target.blocks, state.internal.blocks]));
      const blockMaps = vm.runtime.targets.map((target) =>
        stagedBlocks.get(target.blocks) || (target.blocks && target.blocks._blocks)
      );
      const used = collectUsedVariableIds(blockMaps);
      cleanupCandidates = Object.keys(stage.variables).filter((id) =>
        id.startsWith(C.PREFIX) && !used.has(id) && !ensure.has(keyFor(stage, id))
      ).map((id) => ({ owner: stage, id }));
    }

    for (const key of ensure.keys()) deletes.delete(key);

    const varSnapshots = new Map();
    const rememberVariable = (owner, id) => {
      const key = keyFor(owner, id);
      if (!varSnapshots.has(key)) {
        const value = owner.variables[id];
        varSnapshots.set(key, {
          owner, id, existed: !!value, reference: value,
          properties: value && typeof value === "object" ? { ...value } : value,
        });
      }
    };
    for (const item of ensure.values()) rememberVariable(item.owner, item.id);
    for (const item of deletes.values()) rememberVariable(item.owner, item.id);
    for (const item of valueUpdates.values()) rememberVariable(item.owner, item.id);
    for (const item of cleanupCandidates) rememberVariable(item.owner, item.id);
    const blockSnapshots = prepared.map(({ target }) => ({
      target, blocks: target.blocks._blocks, scripts: target.blocks._scripts,
    }));
    let changed = false;
    try {
      for (const item of ensure.values()) {
        const { owner, id, name, type = "", value } = item;
        if (!owner.variables[id]) {
          owner.createVariable(id, name, type);
          if (value !== undefined && owner.variables[id]) owner.variables[id].value = value;
          changed = true;
        }
      }
      for (const { owner, id, value } of valueUpdates.values()) {
        if (!owner.variables[id]) throw new Error(`cannot set value for missing hidden variable "${id}"`);
        if (owner.variables[id].value !== value) {
          owner.variables[id].value = value;
          changed = true;
        }
      }
      for (const { target, internal } of prepared) {
        target.blocks._blocks = internal.blocks;
        target.blocks._scripts = internal.scripts;
        target.blocks.resetCache();
        changed = true;
      }
      const actualDeletes = new Map(deletes);
      for (const item of cleanupCandidates) {
        const { owner, id } = item;
        const retained = ordered().some((p) => p.retainHidden && safe(() => p.retainHidden(id, vm)));
        const key = keyFor(owner, id);
        if (!retained && !actualDeletes.has(key)) actualDeletes.set(key, item);
      }
      for (const { owner, id, preserveMonitor } of actualDeletes.values()) {
        if (!owner.variables[id]) continue;
        removeVariable(owner, id, preserveMonitor);
        changed = true;
      }
    } catch (error) {
      for (const { target, blocks, scripts } of blockSnapshots) {
        try {
          target.blocks._blocks = blocks;
          target.blocks._scripts = scripts;
          target.blocks.resetCache();
        } catch (rollbackError) {
          log.error("transaction block rollback failed", rollbackError);
        }
      }
      for (const snapshot of varSnapshots.values()) {
        const { owner, id, existed, reference, properties } = snapshot;
        try {
          if (!existed) {
            if (owner.variables[id]) removeVariable(owner, id);
          } else {
            owner.variables[id] = reference;
            if (reference && typeof reference === "object") {
              for (const key of Object.keys(reference)) delete reference[key];
              Object.assign(reference, properties);
            }
          }
        } catch (rollbackError) {
          log.error("transaction variable rollback failed", rollbackError);
        }
      }
      throw error;
    }

    if (changed) {
      try { vm.runtime.emitProjectChanged(); }
      catch (e) { log.warn("project-changed notification failed after transaction", e); }
      try { onTransactionCommit(); }
      catch (e) { log.warn("post-transaction callback failed", e); }
    }
    return result;
  }

  function cleanupOrphans() {
    let removed = [];
    transaction((tx) => {
      const stage = vm.runtime.getTargetForStage();
      if (!stage) return;
      tx.cleanupOrphans();
      removed = Object.keys(stage.variables || {}).filter((id) => id.startsWith(C.PREFIX));
    });
    const stage = vm.runtime.getTargetForStage();
    return removed.filter((id) => stage && !stage.variables[id]);
  }

  function cleanupOrphansDirect() {
    const stage = vm.runtime.getTargetForStage();
    if (!stage || !stage.variables) return [];
    const used = collectUsedVariableIds(vm.runtime.targets.map((t) => t.blocks && t.blocks._blocks));
    const removed = [];
    for (const id of Object.keys(stage.variables)) {
      const retained = ordered().some((p) => p.retainHidden && safe(() => p.retainHidden(id, vm)));
      if (id.startsWith(C.PREFIX) && !used.has(id) && !retained) {
        removeVariable(stage, id);
        removed.push(id);
      }
    }
    return removed;
  }

  function commit(target, xmlText) {
    if (!target || !target.blocks) throw new Error("no target to commit to");
    const name = target.getName ? target.getName() : (target.sprite && target.sprite.name) || "target";
    const hidden = new Map();
    const ctx = {
      target,
      name,
      warnings: [],
      declare: (id, n, type, opts) => {
        if (!hidden.has(id)) {
          hidden.set(id, {
            name: n,
            type,
            target: opts && opts.local ? target : null,
            value: opts && opts.value,
          });
        }
      },
    };
    let blocks = core.xmlToSb3Blocks(xmlText);
    for (const p of ordered()) if (p.desugar) blocks = p.desugar(blocks, ctx) || blocks;
    const internal = core.toVmBlocks(blocks);

    ensureCommittedHiddenVars(hidden);
    target.blocks._blocks = internal.blocks;
    target.blocks._scripts = internal.scripts;
    target.blocks.resetCache();
    vm.runtime.emitProjectChanged();
    cleanupOrphansDirect();
    return { warnings: ctx.warnings };
  }

  function transformTargets(transform) {
    return transaction((tx) => tx.transformTargets(transform));
  }

  function ensureHiddenVars(vars) {
    return transaction((tx) => tx.ensureHiddenVars(vars));
  }

  function deleteHiddenVars(ids) {
    return transaction((tx) => tx.deleteHiddenVars(ids));
  }

  return {
    registerPass(pass) {
      if (passes.has(pass.id)) throw new Error(`pass "${pass.id}" already registered`);
      passes.set(pass.id, pass);
      syncListener();
      onChange();
      return () => {
        if (passes.get(pass.id) !== pass) return;
        passes.delete(pass.id);
        syncListener();
        onChange();
      };
    },
    onBeforeView(fn) {
      beforeView.add(fn);
      return () => beforeView.delete(fn);
    },
    size: () => passes.size,
    usesSuperset,
    isSugarBlock,
    view,
    commit,
    transaction,
    transformTargets,
    ensureHiddenVars,
    deleteHiddenVars,
    cleanupOrphans,
  };
}
