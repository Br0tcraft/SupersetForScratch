export function createPalette(Blockly, log) {
  const perWs = new WeakMap();
  const parse = (xml) => new DOMParser().parseFromString(xml, "text/xml").documentElement;

  function add(ws, category, contrib) {
    if (typeof ws.registerToolboxCategoryCallback !== "function" || typeof ws.getToolboxCategoryCallback !== "function") {
      log.warn(`palette: toolbox category callbacks unavailable, "${category}" not extended`);
      return () => {};
    }
    let cats = perWs.get(ws);
    if (!cats) perWs.set(ws, (cats = new Map()));
    let entry = cats.get(category);
    if (!entry) {
      const original = ws.getToolboxCategoryCallback(category);
      if (!original) {
        log.warn(`palette: no callback for category "${category}"`);
        return () => {};
      }
      entry = { original, contribs: new Set() };
      cats.set(category, entry);
      const e = entry;
      e.wrapped = (w) => {
        const list = e.original(w);
        for (const c of e.contribs) {
          try {
            if (c.decorate) c.decorate(list, ws);
            if (c.xml) list.push(parse(typeof c.xml === "function" ? c.xml(ws) : c.xml));
          } catch (err) {
            log.warn(`palette: contribution to "${category}" failed`, err);
          }
        }
        return list;
      };
      ws.registerToolboxCategoryCallback(category, e.wrapped);
    }
    entry.contribs.add(contrib);
    const e = entry;
    return () => {
      e.contribs.delete(contrib);
      if (!e.contribs.size && cats.get(category) === e) {
        if (ws.getToolboxCategoryCallback(category) === e.wrapped) {
          ws.registerToolboxCategoryCallback(category, e.original);
        }
        cats.delete(category);
      }
    };
  }

  function heal(ws) {
    const cats = perWs.get(ws);
    if (!cats) return;
    for (const [category, entry] of cats) {
      const current = ws.getToolboxCategoryCallback(category);
      if (current === entry.wrapped) continue;
      if (typeof current === "function") entry.original = current;
      ws.registerToolboxCategoryCallback(category, entry.wrapped);
    }
  }

  return { add, heal };
}
