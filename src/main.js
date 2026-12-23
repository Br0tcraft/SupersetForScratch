import { Runtime } from "./core/runtime.js";
import { FEATURES } from "./features/index.js";

if (!window.__scratchSuperset) {
  window.__scratchSuperset = new Runtime(FEATURES);
  window.__scratchSuperset.start();
}
