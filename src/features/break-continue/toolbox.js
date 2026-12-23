const TYPES = ["addon_break", "addon_continue"];

export function injectBreakContinue(xml) {
  const marker = 'toolboxitemid="control"';
  const at = xml.indexOf(marker);
  if (at < 0) return xml;
  const end = xml.indexOf("</category>", at);
  if (end < 0) return xml;
  const additions = TYPES
    .filter((type) => !new RegExp(`<block\\b[^>]*\\btype=["']${type}["']`).test(xml.slice(at, end)))
    .map((type) => `<block type="${type}"/>`)
    .join("");
  return additions ? xml.slice(0, end) + additions + xml.slice(end) : xml;
}
