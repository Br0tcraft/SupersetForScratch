import { createTimerPass, convertRaw, hasRawTimers } from "./pass.js";
import { injectTimerBlocks, injectTimerHat, MAKE_TIMER_KEY } from "./toolbox.js";
import { DEFAULT_TIMER, GLOBAL, LOCAL, displayName, isTimerName } from "./names.js";

const SENSING_BLUE = "#5CB1D6";

export default {
  id: "multi-timers",
  name: "Multiple timers",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "reporter", color: "#5cb1d6" },
  description: "Named timers (public or private) instead of the single timer. Stored as ordinary hidden variables.",
  defaultEnabled: false,
  settings: [
    {
      key: "flagReset",
      type: "boolean",
      label: "Reset the timers a green-flag script reads at the start of that script (works in vanilla Scratch)",
      default: true,
    },
  ],

  load: async ({ addon, console }) => {
    const vm = addon.tab.traps.vm;
    const Blockly = await addon.tab.traps.getBlockly();

    const pass = createTimerPass(vm, { flagReset: () => addon.settings.get("flagReset") });

    const timerOptions = () => {
      const out = new Map();
      const add = (n) => out.set(n, [displayName(n), n]);
      add(DEFAULT_TIMER);
      const stage = vm.runtime.getTargetForStage();
      if (stage) for (const v of Object.values(stage.variables)) if (v.name.startsWith(GLOBAL)) add(v.name);
      const t = vm.editingTarget;
      if (t && !t.isStage) for (const v of Object.values(t.variables)) if (v.name.startsWith(LOCAL)) add(v.name);
      for (const n of pass.seen) if (!out.has(n)) add(n);
      return [...out.values()].sort((a, b) => a[0].localeCompare(b[0]));
    };
    const staticOptions = [[displayName(DEFAULT_TIMER), DEFAULT_TIMER]];

    addon.defineBlock({
      type: "addon_timer",
      json: {
        message0: "timer %1",
        args0: [{ type: "field_dropdown", name: "TIMER", options: timerOptions }],
        category: "sensing",
        extensions: ["colours_sensing", "output_number"],
      },
      fallbackJson: {
        message0: "timer %1",
        args0: [{ type: "field_dropdown", name: "TIMER", options: staticOptions }],
        colour: SENSING_BLUE,
        output: "Number",
      },
    });
    addon.defineBlock({
      type: "addon_resettimer",
      json: {
        message0: "reset timer %1",
        args0: [{ type: "field_dropdown", name: "TIMER", options: timerOptions }],
        category: "sensing",
        extensions: ["colours_sensing", "shape_statement"],
      },
      fallbackJson: {
        message0: "reset timer %1",
        args0: [{ type: "field_dropdown", name: "TIMER", options: staticOptions }],
        colour: SENSING_BLUE,
        previousStatement: null,
        nextStatement: null,
      },
    });
    addon.defineBlock({
      type: "addon_whentimer",
      json: {
        message0: "when %1 > %2",
        args0: [
          { type: "field_dropdown", name: "TIMER", options: timerOptions },
          { type: "input_value", name: "VALUE" },
        ],
        category: "events",
        extensions: ["colours_event", "shape_hat"],
      },
      fallbackJson: {
        message0: "when %1 > %2",
        args0: [
          { type: "field_dropdown", name: "TIMER", options: staticOptions },
          { type: "input_value", name: "VALUE" },
        ],
        colour: "#FFBF00",
        nextStatement: null,
      },
    });

    const comp = addon.tab.traps.getBlocksComponent();
    addon.palette.patchToolbox((xml) => injectTimerHat(injectTimerBlocks(xml, DEFAULT_TIMER), DEFAULT_TIMER));

    const takenNames = (local) => {
      const taken = new Set();
      const stage = vm.runtime.getTargetForStage();
      if (stage) for (const v of Object.values(stage.variables)) if (isTimerName(v.name)) taken.add(displayName(v.name));
      const targets = local ? [vm.editingTarget] : vm.runtime.targets.filter((t) => t.isOriginal !== false);
      for (const t of targets) if (t && !t.isStage) for (const v of Object.values(t.variables)) if (isTimerName(v.name)) taken.add(displayName(v.name));
      return taken;
    };

    const createTimer = (input, scope, retry) => {
      const name = String(input || "").trim();
      if (!name) return;
      const editing = vm.editingTarget;
      const requestedLocal = typeof scope === "boolean"
        ? scope
        : !!scope && (scope.scope === "local" || scope.isLocal === true);
      const local = requestedLocal && !!editing && !editing.isStage;
      if (takenNames(local).has(name)) return retry(name, `A timer named "${name}" already exists.`);
      const internal = (local ? LOCAL : GLOBAL) + name;
      const holder = local ? editing : vm.runtime.getTargetForStage();
      holder.createVariable(internal, internal, "", false);
      const v = holder.variables[internal];
      if (v) v.value = vm.runtime.ioDevices.clock.projectTimer();
      vm.runtime.emitProjectChanged();
    };

    const promptTimer = (defaultValue = "", message = "New timer name:") => {
      if (!comp || typeof comp.handlePromptStart !== "function") {
        console.warn("prompt unavailable");
        return;
      }
      addon.edit.flush();
      comp.handlePromptStart(
        message,
        defaultValue,
        (input, ...args) => {
          const scope = args.find((value) => typeof value === "boolean" ||
            (!!value && typeof value === "object" && ("scope" in value || "isLocal" in value)));
          createTimer(input, scope, (v, msg) => promptTimer(v, msg));
        },
        "New Timer",
        Blockly.SCALAR_VARIABLE_TYPE ?? ""
      );
    };

    addon.tab.onWorkspace((ws) => {
      if (!ws || typeof ws.registerButtonCallback !== "function") return undefined;
      ws.registerButtonCallback(MAKE_TIMER_KEY, () => promptTimer());
      return () => {
        try {
          if (typeof ws.unregisterButtonCallback === "function") ws.unregisterButtonCallback(MAKE_TIMER_KEY);
          else ws.registerButtonCallback(MAKE_TIMER_KEY, () => {});
        } catch {}
      };
    });

    addon.pipeline.registerPass(pass);

    const resetOffsets = () => {
      for (const t of vm.runtime.targets) for (const v of Object.values(t.variables || {})) if (isTimerName(v.name)) v.value = 0;
    };
    vm.runtime.on("PROJECT_START", resetOffsets);
    addon.onDisable(() => vm.runtime.removeListener("PROJECT_START", resetOffsets));

    const convertProject = () => {
      try {
        addon.edit.flush();
        if (!hasRawTimers(vm)) return;
        const n = addon.pipeline.transaction((tx) => {
          tx.ensureHiddenVars([{ id: DEFAULT_TIMER, name: DEFAULT_TIMER, type: "" }]);
          return tx.transformTargets((blocks, target) =>
            convertRaw(blocks, target.getName ? target.getName() : "target", { idOf: pass.idOf, flagReset: addon.settings.get("flagReset") })
          );
        });
        if (n) {
          console.info(`converted the normal timer in ${n} target(s)`);
        }
      } catch (e) {
        console.error("timer conversion failed (project left unchanged)", e);
      }
    };
    vm.on("PROJECT_LOADED", convertProject);
    addon.onDisable(() => vm.removeListener("PROJECT_LOADED", convertProject));
    convertProject();
    addon.workspace.refresh();
  },
};
