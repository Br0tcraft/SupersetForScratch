const KEY = Symbol("superset.toolboxPatch");

export function patchToolboxXML(comp, transform, log) {
  if (!comp || typeof comp.getToolboxXML !== "function") {
    if (log) log.warn("toolbox: Blocks component has no getToolboxXML, palette not extended");
    return () => {};
  }
  let st = comp[KEY];
  if (!st) {
    st = { original: comp.getToolboxXML, patches: new Set() };
    const state = st;
    st.wrapper = function (...args) {
      let xml = state.original.apply(this, args);
      if (typeof xml !== "string") return xml;
      for (const p of [...state.patches]) {
        try {
          xml = p(xml);
        } catch (e) {
          if (log) log.warn("toolbox patch failed", e);
        }
      }
      return xml;
    };
    comp[KEY] = st;
    comp.getToolboxXML = st.wrapper;
  }
  st.patches.add(transform);
  const state = st;
  return () => {
    state.patches.delete(transform);
    if (!state.patches.size && comp[KEY] === state) {
      if (comp.getToolboxXML === state.wrapper) comp.getToolboxXML = state.original;
      delete comp[KEY];
    }
  };
}
