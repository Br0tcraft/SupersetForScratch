import { BREAK, CONTINUE, breakContinuePass } from "./pass.js";
import { injectBreakContinue } from "./toolbox.js";

const CONTROL = "#FFAB19";
const block = (type, message) => ({
  type,
  json: {
    message0: message,
    extensions: ["colours_control", "shape_end"],
  },
  fallbackJson: { message0: message, colour: CONTROL, previousStatement: null, nextStatement: null },
});

export default {
  id: "break-continue",
  name: "Break and continue",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "cblock", color: "#ffab19" },
  description: "Adds break and continue to loops. A break inside a forever loop becomes ‘stop this script’.",
  defaultEnabled: false,
  settings: [],
  load: async ({ addon }) => {
    addon.defineBlock(block(BREAK, "break"));
    addon.defineBlock(block(CONTINUE, "continue"));
    addon.palette.patchToolbox(injectBreakContinue);
    addon.pipeline.registerPass(breakContinuePass);
  },
};
