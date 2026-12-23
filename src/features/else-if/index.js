import userscript from "./userscript.js";

export default {
  id: "else-if",
  name: "If / else-if chains",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "cblock", color: "#ffab19" },
  description: "Add else-if branches to Scratch if/else blocks",
  defaultEnabled: true,
  settings: [],
  load: userscript,
};
