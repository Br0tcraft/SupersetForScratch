const RAW_TIMER = /<block\b[^>]*\btype="sensing_timer"[^>]*\/>\s*/g;
const RAW_RESET = /<block\b[^>]*\btype="sensing_resettimer"[^>]*\/>\s*/g;

const esc = (s) => String(s).replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]);

export const MAKE_TIMER_KEY = "MAKE_A_TIMER";

export function injectTimerBlocks(xml, defaultTimer, buttonText = "Make a Timer") {
  const at = xml.indexOf('toolboxitemid="sensing"');
  if (at < 0) return xml;
  const end = xml.indexOf("</category>", at);
  if (end < 0) return xml;
  const body = xml.slice(at, end).replace(RAW_TIMER, "").replace(RAW_RESET, "");
  const v = esc(defaultTimer);
  const add =
    `<sep gap="36"/>` +
    `<button text="${esc(buttonText)}" callbackKey="${MAKE_TIMER_KEY}"></button>` +
    `<block type="addon_timer"><field name="TIMER">${v}</field></block>` +
    `<block type="addon_resettimer"><field name="TIMER">${v}</field></block>`;
  return xml.slice(0, at) + body + add + xml.slice(end);
}

export function injectTimerHat(xml, defaultTimer) {
  const start = /<block\b[^>]*\btype="event_whengreaterthan"[^>]*>/.exec(xml);
  if (!start) return xml;
  const openingEnd = start.index + start[0].length;
  let at = openingEnd;
  if (!/\/\s*>$/.test(start[0])) {
    const tags = /<\/?block\b[^>]*>/g;
    tags.lastIndex = start.index;
    let depth = 0;
    let tag;
    while ((tag = tags.exec(xml))) {
      if (/^<\//.test(tag[0])) depth--;
      else if (!/\/\s*>$/.test(tag[0])) depth++;
      if (depth === 0) {
        at = tags.lastIndex;
        break;
      }
    }
    if (depth !== 0) return xml;
  }
  const v = esc(defaultTimer);
  return xml.slice(0, at) + `<block type="addon_whentimer"><field name="TIMER">${v}</field><value name="VALUE"><shadow type="math_number"><field name="NUM">10</field></shadow></value></block>` + xml.slice(at);
}
