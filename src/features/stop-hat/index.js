import { createStopPass, OP_STOP, DEADLINE, STOP_MSG, FAR_FUTURE, hasMachinery, removeMachinery, buildMachinery, vmHasReceiver } from "./pass.js";
import { injectStopHat } from "./toolbox.js";

const STOP_ICON = `data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0idXRmLTgiPz4KPCEtLSBHZW5lcmF0b3I6IEFkb2JlIElsbHVzdHJhdG9yIDE5LjEuMCwgU1ZHIEV4cG9ydCBQbHVnLUluIC4gU1ZHIFZlcnNpb246IDYuMDAgQnVpbGQgMCkgIC0tPgo8c3ZnIHZlcnNpb249IjEuMSIgaWQ9IkxheWVyXzEiIHhtbG5zPSJodHRwOi8vd3d3LnczLm9yZy8yMDAwL3N2ZyIgeG1sbnM6eGxpbms9Imh0dHA6Ly93d3cudzMub3JnLzE5OTkveGxpbmsiIHg9IjBweCIgeT0iMHB4IgoJIHZpZXdCb3g9IjAgMCAxNCAxNCIgc3R5bGU9ImVuYWJsZS1iYWNrZ3JvdW5kOm5ldyAwIDAgMTQgMTQ7IiB4bWw6c3BhY2U9InByZXNlcnZlIj4KPHN0eWxlIHR5cGU9InRleHQvY3NzIj4KCS5zdDB7ZmlsbDojRUM1OTU5O3N0cm9rZTojQjg0ODQ4O3N0cm9rZS1saW5lY2FwOnJvdW5kO3N0cm9rZS1saW5lam9pbjpyb3VuZDtzdHJva2UtbWl0ZXJsaW1pdDoxMDt9Cjwvc3R5bGU+Cjxwb2x5Z29uIGNsYXNzPSJzdDAiIHBvaW50cz0iNC4zLDAuNSA5LjcsMC41IDEzLjUsNC4zIDEzLjUsOS43IDkuNywxMy41IDQuMywxMy41IDAuNSw5LjcgMC41LDQuMyAiLz4KPC9zdmc+Cg==`

export default {
  id: "stop-hat",
  name: "Hat: when stop clicked",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "hat", color: "#ffab19" },
  description: "Runs a script when the stop sign is pressed (hidden Stage watchdog)",
  defaultEnabled: false,
  settings: [
    {
      key: "delay",
      type: "number",
      label: "Delay after pressing Stop, in seconds (must be longer than one project frame)",
      default: 0.2,
      min: 0.05,
      max: 2,
    },
  ],

  load: async ({ addon, console }) => {
    const vm = addon.tab.traps.vm;
    const pass = createStopPass(vm, { getDelay: () => addon.settings.get("delay") });

    addon.defineBlock({
      type: OP_STOP,
      json: {
        message0: "when %1 clicked",
        args0: [{ type: "field_image", src: STOP_ICON, width: 24, height: 24, alt: "stop" }],
        extensions: ["colours_event", "shape_hat"],
      },
      fallbackJson: {
        message0: "when %1 clicked",
        args0: [{ type: "field_image", src: STOP_ICON, width: 24, height: 24, alt: "stop" }],
        colour: "#FFBF00",
        nextStatement: null,
      },
    });
    addon.palette.patchToolbox(injectStopHat);
    addon.pipeline.registerPass(pass);

    const sync = (force = false) => {
      try {
        const stage = vm.runtime.getTargetForStage();
        if (!stage) return;
        const want = vmHasReceiver(vm);
        addon.pipeline.transaction((tx) => {
          if (want) {
            tx.ensureHiddenVars([
              { id: DEADLINE, name: DEADLINE, type: "", value: FAR_FUTURE },
              { id: STOP_MSG, name: STOP_MSG, type: "broadcast_msg" },
            ]);
            if (stage.variables[DEADLINE] && stage.variables[DEADLINE].value === 0) {
              tx.setVariableValue(stage, DEADLINE, FAR_FUTURE);
            }
          }
          tx.transformTargets((blocks, target) => {
            if (!target.isStage) return false;
            const has = hasMachinery(blocks);
            if (want && (!has || force)) {
              removeMachinery(blocks);
              buildMachinery(blocks, addon.settings.get("delay"));
              return true;
            }
            if (!want && has) {
              removeMachinery(blocks);
              return true;
            }
            return false;
          });
          if (!want) tx.cleanupOrphans();
        });
      } catch (e) {
        console.error("stop hat sync failed", e);
      }
    };

    addon.edit.use({ afterSync: () => sync() });
    const onDelay = (e) => {
      if (e.detail && e.detail.key === "delay") sync(true);
    };
    addon.settings.addEventListener("change", onDelay);
    vm.on("PROJECT_LOADED", sync);
    addon.onDisable(() => {
      addon.settings.removeEventListener("change", onDelay);
      vm.removeListener("PROJECT_LOADED", sync);
    });
    sync();
  },
};
