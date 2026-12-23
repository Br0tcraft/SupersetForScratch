import userscript from "./userscript.js";

export default {
  id: "return-blocks",
  name: "Return blocks / custom reporters",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "reporter", color: "#ff6680" },
  description: "Adds a “return” block. Custom blocks that return a value become reporters.",
  defaultEnabled: true,
  settings: [
    {
      key: "enforceWarp",
      type: "boolean",
      label: "Force “run without screen refresh” on reporter procedures to prevent race conditions.",
      default: true,
    },
  ],
  load: userscript,
};
