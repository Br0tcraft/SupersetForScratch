import userscript from "./userscript.js";

export default {
  id: "broadcast-params",
  name: "Broadcast parameters",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "stack", color: "#ffbf00" },
  description: "Add parameters to broadcast messages. Right click a broadcast block to set parameters",
  defaultEnabled: false,
  settings: [],
  load: userscript,
};
