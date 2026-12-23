export const KEY = "superset";
export const CHANNEL = "Superset for Scratch";

function coerce(def, v) {
  switch (def.type) {
    case "boolean":
      return typeof v === "boolean" ? v : def.default;
    case "number": {
      const n = Number(v);
      if (v === undefined || v === null || v === "" || !Number.isFinite(n)) return def.default;
      return Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, n));
    }
    case "select":
      return (def.options || []).some((o) => o.value === v) ? v : def.default;
    default:
      return typeof v === "string" ? v : def.default;
  }
}

export function resolve(stored, features) {
  const s = stored && typeof stored === "object" ? stored : {};
  const out = { debug: !!s.debug, features: {} };
  for (const f of features) {
    const sf = (s.features && s.features[f.id]) || {};
    const settings = {};
    for (const def of f.settings || []) settings[def.key] = coerce(def, sf.settings && sf.settings[def.key]);
    out.features[f.id] = {
      enabled: typeof sf.enabled === "boolean" ? sf.enabled : f.defaultEnabled !== false,
      settings,
    };
  }
  return out;
}
