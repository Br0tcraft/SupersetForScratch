import { findEditor } from "./env.js";
import { createPipeline } from "./pipeline.js";
import { installGate } from "./gate.js";
import { createPalette } from "./palette.js";
import { createAddon } from "./addon-api.js";
import { CHANNEL, resolve } from "./settings.js";
import { installProjectFeatures, syncProjectComment } from "./project-features.js";

const POLL_MS = 500;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function makeLogger(prefix, debug) {
  const mk = (level, always) => (...a) => {
    if (always || debug()) console[level](prefix, ...a);
  };
  return {
    log: mk("log"),
    info: mk("info"),
    warn: mk("warn", true),
    error: mk("error", true),
    scope: (name) => makeLogger(`${prefix}[${name}]`, debug),
  };
}

export class Runtime {
  constructor(features) {
    this.features = features;
    this.config = resolve({}, features);
    this.loaded = new Map();
    this.workspaceSubs = new Set();
    this.editHooks = new Set();
    this.vm = this.Blockly = this.workspace = this.pipeline = this.palette = this.gate = null;
    this.applied = false;
    this.queue = Promise.resolve();
    this.log = makeLogger("[superset]", () => this.config.debug);
  }

  start() {
    window.addEventListener("message", (e) => {
      if (e.source !== window || !e.data || e.data.channel !== CHANNEL || e.data.type !== "settings") return;
      this.applied = true;
      this.enqueue(() => this.apply(e.data.payload));
    });
    this.ready = this.waitForEditor();
    this.ready
      .then(() => {
        installProjectFeatures(this);
        if (!this.applied) this.enqueue(() => this.apply({}));
      })
      .catch((e) => this.log.error("startup failed", e));
    window.postMessage({ channel: CHANNEL, type: "ready" }, window.location.origin);
  }

  enqueue(fn) {
    this.queue = this.queue.then(fn).catch((e) => this.log.error("settings apply failed", e));
  }

  async waitForEditor() {
    let ed;
    while (!(ed = findEditor())) await sleep(POLL_MS);
    this.vm = ed.vm;
    this.Blockly = ed.Blockly;
    this.component = ed.component;
    this.pipeline = createPipeline(ed.vm, this.log.scope("pipeline"), () => {
      this.reconcileGate();
      this.refreshSoon();
    }, () => this.refreshSoon());
    this.palette = createPalette(ed.Blockly, this.log.scope("palette"));
    this.pollWorkspace();
    setInterval(() => this.pollWorkspace(), POLL_MS);
    this.log.info("editor found");
  }

  resolveWorkspace() {
    if (!this.component) {
      const ed = findEditor();
      if (ed) this.component = ed.component;
    }
    const c = this.component;
    if (!c) return null;
    if ("workspace" in c) return c.workspace || null;
    if (!this._warnedFallback) {
      this._warnedFallback = true;
      this.log.warn("Blocks component has no .workspace; falling back to Blockly.getMainWorkspace()");
    }
    const m = this.Blockly.getMainWorkspace && this.Blockly.getMainWorkspace();
    return m && !m.isFlyout && !m.isMutator ? m : null;
  }

  pollWorkspace() {
    const ws = this.resolveWorkspace();
    if (ws && ws !== this.workspace) {
      this.log.info("workspace attached");
      this.setWorkspace(ws);
    } else if (ws && this.palette) {
      this.palette.heal(ws);
    }
  }

  setWorkspace(ws) {
    for (const s of this.workspaceSubs) this.runCleanup(s);
    if (this.gate) {
      this.gate.uninstall();
      this.gate = null;
    }
    this.workspace = ws;
    this.reconcileGate();
    for (const s of this.workspaceSubs) this.runSub(s);
    this.refreshSoon();
  }

  runSub(s) {
    try {
      const c = s.cb(this.workspace);
      s.cleanup = typeof c === "function" ? c : null;
    } catch (e) {
      this.log.warn("workspace callback failed", e);
    }
  }
  runCleanup(s) {
    const c = s.cleanup;
    s.cleanup = null;
    if (c) {
      try {
        c();
      } catch (e) {
        this.log.warn("workspace cleanup failed", e);
      }
    }
  }
  onWorkspace(cb) {
    const s = { cb, cleanup: null };
    this.workspaceSubs.add(s);
    if (this.workspace) this.runSub(s);
    return () => {
      this.workspaceSubs.delete(s);
      this.runCleanup(s);
    };
  }

  reconcileGate() {
    const want = !!this.workspace && !!this.pipeline && this.pipeline.size() > 0;
    if (this.gate && (!want || this.gate.workspace !== this.workspace)) {
      this.gate.uninstall();
      this.gate = null;
    }
    if (want && !this.gate) {
      this.gate = installGate({
        Blockly: this.Blockly,
        vm: this.vm,
        workspace: this.workspace,
        pipeline: this.pipeline,
        hooks: this.editHooks,
        log: this.log.scope("gate"),
      });
    }
  }

  refreshSoon() {
    clearTimeout(this._refresh);
    this._refresh = setTimeout(() => {
      try {
        this.vm.refreshWorkspace();
      } catch (e) {
        this.log.warn("refreshWorkspace failed", e);
      }
    }, 0);
  }

  async apply(stored) {
    await this.ready;
    this.config = resolve(stored, this.features);
    for (const f of this.features) {
      const c = this.config.features[f.id];
      const cur = this.loaded.get(f.id);
      if (c.enabled && !cur) await this.load(f);
      else if (!c.enabled && cur) this.unload(f.id);
      else if (cur) cur._updateSettings(c.settings);
    }
    syncProjectComment(this.vm, this.config, this.features);
  }

  async load(f) {
    const addon = createAddon(this, f, this.config.features[f.id].settings);
    this.loaded.set(f.id, addon);
    try {
      await f.load({ addon, console: addon.console });
      this.log.info(`enabled ${f.id}`);
    } catch (e) {
      this.log.error(`feature "${f.id}" failed to load`, e);
      this.unload(f.id);
    }
  }

  unload(id) {
    const addon = this.loaded.get(id);
    if (!addon) return;
    this.loaded.delete(id);
    try {
      if (this.gate) this.gate.flush();
    } catch (e) {
      this.log.warn("flush before disable failed", e);
    }
    addon._dispose();
    this.log.info(`disabled ${id}`);
  }
}
