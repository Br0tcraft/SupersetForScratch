export function injectStopHat(xml) {
  const m = /<block\b[^>]*\btype="event_whenflagclicked"[^>]*>/.exec(xml);
  if (!m) return xml;
  let at = m.index + m[0].length;
  if (!/\/\s*>$/.test(m[0])) {
    const tags = /<\/?block\b[^>]*>/g;
    tags.lastIndex = m.index;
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
  return xml.slice(0, at) + '<block type="addon_whenstop"/>' + xml.slice(at);
}
