const CATEGORIES = {
  looks: ["visible"],
  control: ["clone"],
  pen: ["pendown"],
  sensing: ["draggable"],
};

export function injectBooleanBlocks(xml, active = true) {
  if (!active || typeof xml !== "string") return xml;
  let out = xml;
  for (const [category, keys] of Object.entries(CATEGORIES)) {
    const marker = `toolboxitemid="${category}"`;
    const at = out.indexOf(marker);
    if (at < 0) continue;
    const end = out.indexOf("</category>", at);
    if (end < 0) continue;
    const add = keys
      .filter((key) => !new RegExp(`<block\\b[^>]*\\btype=[\"']addon_eb_${key}[\"']`).test(out.slice(at, end)))
      .map((key) => `<block type="addon_eb_${key}"/>`)
      .join("");
    if (add) out = out.slice(0, end) + add + out.slice(end);
  }
  return out;
}
