import userscript from "./userscript.js";

export default {
  id: "op-chains",
  name: "Operator chains",
  credits: [{ name: "Br0tcraft", role: "contributor", url: "https://scratch.mit.edu/users/Br0tcraft/" }],
  icon: { shape: "reporter", color: "#59c059" },
  description: "Extend +, -, *, /, and, or, and join blocks with extra operands",
  defaultEnabled: true,
  settings: [],
  load: userscript,
};
