import { FEATURES } from "../src/features/index.js";
import { KEY, resolve } from "../src/core/settings.js";

const api = globalThis.browser || globalThis.chrome;
const UI_KEY = "scratchSuperset.ui";
const translate = (key, fallback, substitutions) => api.i18n?.getMessage(key, substitutions) || fallback;
const featureKey = (id) => id.replaceAll("-", "_");
const featureName = (f) => translate(`feature_${featureKey(f.id)}_name`, f.name);
const featureDescription = (f) => translate(`feature_${featureKey(f.id)}_description`, f.description || "");
const settingLabel = (f, def) => translate(`setting_${featureKey(f.id)}_${def.key}_label`, def.label);
const settingOptionLabel = (f, def, option, index) =>
  translate(`setting_${featureKey(f.id)}_${def.key}_option_${index}`, option.label);

let state = resolve({}, FEATURES);
let ui = { expanded: {}, query: "" };

const SVG_NS = "http://www.w3.org/2000/svg";

const SHAPES = {
  stack: "M0 0h4l2 3h5l2-3h11v15H13l-2 3H6l-2-3H0z",
  reporter: "M5 4h14a5 5 0 0 1 0 10H5a5 5 0 0 1 0-10z",
  boolean: "M3 9l4.5-6h9L21 9l-4.5 6h-9z",
  hat: "M0 16V10C0 3.5 5.5 0 12 0c5.5 0 9.5 1.8 11.5 4v12H13l-2 3H6l-2-3H0z",
  cblock: "M0 0h4l2 3h5l2-3h11v5H13l-2 3H6L4 5H3v8h1l2-3h5l2 3h11v5H13l-2 3H6l-2-3H0z",
  cap: "M0 0h4l2 3h5l2-3h11v12H0z",
};


const FALLBACK_COLORS = ["#855cd6", "#ff6680", "#ffbf00", "#ffab19", "#59c059", "#5cb1d6", "#9966ff"];

const hash = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
};

const iconFor = (f) =>
  (f.icon && { shape: f.icon.shape || "stack", color: f.icon.color || FALLBACK_COLORS[hash(f.id) % FALLBACK_COLORS.length] }) ||
  { shape: "stack", color: FALLBACK_COLORS[hash(f.id) % FALLBACK_COLORS.length] };

function blockIcon(cfg) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 18");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", SHAPES[cfg.shape] || SHAPES.stack);
  path.setAttribute("fill", cfg.color);
  svg.append(path);
  return svg;
}

function chevron() {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", "M9 5l7 7-7 7z");
  path.setAttribute("fill", "currentColor");
  svg.append(path);
  return svg;
}
const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null) continue;
    if (k === "class") n.className = v;
    else if (k === "html") n.innerHTML = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else if (k in n) n[k] = v;
    else n.setAttribute(k, v);
  }
  n.append(...kids.flat().filter((x) => x != null && x !== false));
  return n;
};

let saveTimer;
const save = () => {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => api.storage.local.set({ [KEY]: state }), 150);
};

let uiTimer;
const saveUi = () => {
  clearTimeout(uiTimer);
  uiTimer = setTimeout(() => api.storage.local.set({ [UI_KEY]: { expanded: ui.expanded } }), 200);
};

function settingRow(f, def) {
  const cfg = state.features[f.id];
  const set = (v) => {
    cfg.settings[def.key] = v;
    save();
  };

  let control;
  if (def.type === "boolean") {
    control = el("input", {
      type: "checkbox",
      class: "switch sm",
      checked: !!cfg.settings[def.key],
      onchange: (e) => set(e.target.checked),
    });
  } else if (def.type === "select") {
    control = el(
      "select",
      { onchange: (e) => set(e.target.value) },
      (def.options || []).map((o, index) =>
        el("option", { value: o.value, selected: o.value === cfg.settings[def.key] }, settingOptionLabel(f, def, o, index))
      )
    );
  } else if (def.type === "number") {
    control = el("input", {
      type: "number",
      value: cfg.settings[def.key],
      min: def.min ?? "",
      max: def.max ?? "",
      onchange: (e) => set(Number(e.target.value)),
    });
  } else {
    control = el("input", {
      type: "text",
      value: cfg.settings[def.key],
      onchange: (e) => set(e.target.value),
    });
  }

  return el("label", {}, el("span", {}, settingLabel(f, def)), control);
}

function featureRow(f) {
  const cfg = state.features[f.id];
  const defs = f.settings || [];
  const open = !!ui.expanded[f.id];

  const nameId = "name-" + f.id;
  const bodyId = "body-" + f.id;

  const toggle = el("input", {
    id: "on-" + f.id,
    type: "checkbox",
    class: "switch",
    checked: cfg.enabled,
    "aria-labelledby": nameId,
  });

  const settingsBox = el(
    "div",
    { class: "settings", hidden: !cfg.enabled || !defs.length },
    defs.map((d) => settingRow(f, d))
  );

  const body = el(
    "div",
    { class: "body", id: bodyId },
    el(
      "div",
      { class: "body-clip" },
      el(
        "div",
        { class: "body-content" },
        featureDescription(f) ? el("p", { class: "desc" }, featureDescription(f)) : null,
        (Array.isArray(f.credits) && f.credits.length)
          ? el(
              "div",
              { class: "feature-credits" },
              el("strong", {}, translate("featureCreditsLabel", "Credits: ")),
              f.credits.map((credit) => {
                const person = credit.url
                  ? el("a", { href: credit.url, target: "_blank", rel: "noopener noreferrer" }, credit.name)
                  : el("span", {}, credit.name);
                return el("span", {}, person, credit.role ? ` (${credit.role})` : "");
              })
            )
          : null,
        defs.length ? settingsBox : null
      )
    )
  );

  const section = el("section", {
    class: "feature" + (open ? " open" : ""),
    "data-id": f.id,
  });

  const nameBtn = el(
    "button",
    {
      class: "name",
      type: "button",
      id: nameId,
      "aria-expanded": String(open),
      "aria-controls": bodyId,
      onclick: () => {
        const isOpen = section.classList.toggle("open");
        nameBtn.setAttribute("aria-expanded", String(isOpen));
        if (isOpen) ui.expanded[f.id] = true;
        else delete ui.expanded[f.id];
        saveUi();
        updateExpandBtn();
      },
    },
    el("span", {}, featureName(f)),
    ...(f.badges || []).map((b) => el("span", { class: "badge" }, b)),
    el("span", { class: "chev" }, chevron())
  );

  toggle.addEventListener("change", () => {
    cfg.enabled = toggle.checked;
    settingsBox.hidden = !cfg.enabled || !defs.length;
    save();
    updateCount();
  });

  const head = el(
    "div",
    { class: "head" },
    el("span", { class: "icon-slot" }, blockIcon(iconFor(f))),
    nameBtn,
    toggle
  );

  section.append(head, body);
  return section;
}

function matches(f, q) {
  if (!q) return true;
  const haystack = [
    f.id,
    f.name,
    f.description,
    featureName(f),
    featureDescription(f),
    ...(f.badges || []),
    ...(f.settings || []).map((s) => `${s.key} ${s.label} ${settingLabel(f, s)}`),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(q);
}

function aboutSection() {
  const manifest = api.runtime?.getManifest?.() || {};
  const repoUrl = manifest.homepage_url;
  const repo = repoUrl
    ? el("a", { href: repoUrl, target: "_blank", rel: "noopener noreferrer" }, translate("repositoryLink", "Project repository"))
    : el("span", { class: "muted" }, translate("repositoryMissing", "Repository link has not been configured yet."));
  const translatorCredits = translate("translatorCredits", "Base English text; maintainer credit pending.");
  const requestedLocale = api.i18n?.getUILanguage?.() || navigator.language || "en";
  const locale = requestedLocale.toLowerCase().startsWith("de") ? "de" : "en";
  return el(
    "details",
    { class: "about" },
    el("summary", {}, translate("aboutCredits", "About & credits")),
    el(
      "div",
      { class: "about-content" },
      el("p", {}, el("strong", {}, translate("repositoryLabel", "Source: ")), repo),
      el("p", {}, el("strong", {}, translate("translationLabel", "Translation: ")), `${locale} ${translatorCredits}`)
    )
  );
}

function render() {
  const list = document.getElementById("list");
  const q = ui.query.trim().toLowerCase();
  const matched = FEATURES.filter((f) => matches(f, q));

  list.replaceChildren();

  if (!matched.length && q) {
    list.append(el("div", { class: "empty" }, translate("noMatches", `No features match “${ui.query.trim()}”.`, [ui.query.trim()])));
    return;
  }

  const frag = document.createDocumentFragment();
  for (const f of matched) frag.append(featureRow(f));
  if (!q) frag.append(aboutSection());
  list.append(frag);
}

const searchInput = document.getElementById("search");
const clearBtn = document.getElementById("clear");
const expandBtn = document.getElementById("expand-all");

let searchTimer;
searchInput.addEventListener("input", () => {
  clearBtn.hidden = !searchInput.value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    ui.query = searchInput.value;
    render();
  }, 80);
});

clearBtn.addEventListener("click", () => {
  searchInput.value = "";
  clearBtn.hidden = true;
  ui.query = "";
  render();
  searchInput.focus();
});

searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    searchInput.value = "";
    clearBtn.hidden = true;
    ui.query = "";
    render();
    searchInput.blur();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "/" && document.activeElement !== searchInput && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    searchInput.focus();
    searchInput.select();
  }
});

function updateExpandBtn() {
  const allOpen = FEATURES.length > 0 && FEATURES.every((f) => ui.expanded[f.id]);
  expandBtn.textContent = allOpen ? translate("collapseAll", "Collapse all") : translate("expandAll", "Expand all");
}

expandBtn.addEventListener("click", () => {
  const allOpen = FEATURES.length > 0 && FEATURES.every((f) => ui.expanded[f.id]);
  const open = !allOpen;

  ui.expanded = open ? Object.fromEntries(FEATURES.map((f) => [f.id, true])) : {};
  saveUi();

  document.querySelectorAll("#list .feature").forEach((sec) => {
    sec.classList.toggle("open", open);
    sec.querySelector(".name")?.setAttribute("aria-expanded", String(open));
  });
  updateExpandBtn();
});

function updateCount() {
  const total = FEATURES.length;
  const on = FEATURES.filter((f) => state.features[f.id]?.enabled).length;
  document.getElementById("count").textContent = translate("featuresOn", `${on} of ${total} features on`, [on, total]);
}

async function init() {
  try {
    const stored = await api.storage.local.get([KEY, UI_KEY]);
    state = resolve(stored[KEY], FEATURES);
    if (stored[UI_KEY] && typeof stored[UI_KEY] === "object") {
      ui.expanded = stored[UI_KEY].expanded && typeof stored[UI_KEY].expanded === "object"
        ? stored[UI_KEY].expanded
        : {};
    }
  } catch {
  }

  const debug = document.getElementById("debug");
  document.title = translate("extensionName", "Superset For Scratch");
  searchInput.placeholder = translate("searchPlaceholder", "Search features…");
  clearBtn.setAttribute("aria-label", translate("clearSearch", "Clear search"));
  document.getElementById("debug-label").textContent = translate("debugLog", "Debug log");
  debug.checked = !!state.debug;
  debug.addEventListener("change", () => {
    state.debug = debug.checked;
    save();
  });

  render();
  updateCount();
  updateExpandBtn();
}

init();