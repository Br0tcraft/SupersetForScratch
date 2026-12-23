(() => {
  const api = globalThis.browser || globalThis.chrome;
  const CHANNEL = "Superset for Scratch"; // src/core/settings.js
  const KEY = "superset";

  const push = async () => {
    let stored = {};
    try {
      const r = await api.storage.local.get(KEY);
      stored = r[KEY] || {};
    } catch (e) {
      console.warn("[superset] could not read settings", e);
    }
    window.postMessage({ channel: CHANNEL, type: "settings", payload: stored }, window.location.origin);
  };

  window.addEventListener("message", (e) => {
    if (e.source === window && e.data && e.data.channel === CHANNEL && e.data.type === "ready") push();
  });
  api.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes[KEY]) push();
  });

  const s = document.createElement("script");
  s.type = "module";
  s.src = api.runtime.getURL("src/main.js");
  s.onload = () => s.remove();
  (document.head || document.documentElement).appendChild(s);
})();
