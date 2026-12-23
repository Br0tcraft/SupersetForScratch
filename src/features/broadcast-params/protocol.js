import C from "../../lib/constants.js";

export const PREFIX = `${C.PREFIX}broadcast::`;
export const ARG_INPUT = "ADDON_ARG_";
export const SEND_OPS = ["event_broadcast", "event_broadcastandwait"];
export const PARAM = "addon_broadcast_param";
export const SET = "data_setvariableto";
export const GET = "data_variable";
export const HAT = "event_whenbroadcastreceived";
export const MENU = "event_broadcast_menu";

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ID_RE = new RegExp(`^${escapeRe(PREFIX)}([^:]*?)::(\\d+)$`);

export const varId = (bid, index) => `${PREFIX}${encodeURIComponent(bid)}::${index}`;
export const varName = (bid, index, name) => `${varId(bid, index)}::s::${encodeURIComponent(name)}`;

export function parseVarId(id) {
  const match = typeof id === "string" && ID_RE.exec(id);
  if (!match) return null;
  try {
    return { bid: decodeURIComponent(match[1]), index: Number(match[2]) };
  } catch {
    return null;
  }
}

export function buildMetaMap(variables) {
  const map = new Map();
  for (const [id, variable] of Object.entries(variables || {})) {
    const parsed = parseVarId(id);
    if (!parsed) continue;
    const fullName = Array.isArray(variable) ? variable[0] : variable && variable.name;
    const marker = `${id}::s::`;
    if (typeof fullName !== "string" || !fullName.startsWith(marker)) continue;
    let name;
    try {
      name = decodeURIComponent(fullName.slice(marker.length));
    } catch {
      continue;
    }
    if (!map.has(parsed.bid)) map.set(parsed.bid, []);
    map.get(parsed.bid).push({ ...parsed, name, varId: id, fullName });
  }
  for (const entries of map.values()) entries.sort((a, b) => a.index - b.index);
  return map;
}

export function getBroadcastId(blocks, block) {
  const input = block && block.inputs && block.inputs.BROADCAST_INPUT;
  if (!input) return null;
  for (const candidate of [input[2], input[1]]) {
    if (Array.isArray(candidate) && candidate[0] === 11) return candidate[2];
    if (typeof candidate === "string") {
      const menu = blocks[candidate];
      const field = menu && menu.fields && menu.fields.BROADCAST_OPTION;
      if (field) return field[1];
    }
  }
  return null;
}

export function broadcastIdsIn(blocks) {
  const ids = new Set();
  for (const block of Object.values(blocks || {})) {
    if (!block || Array.isArray(block)) continue;
    if (block.opcode === HAT) {
      const field = block.fields && block.fields.BROADCAST_OPTION;
      if (field && field[1]) ids.add(field[1]);
    } else if (SEND_OPS.includes(block.opcode)) {
      const bid = getBroadcastId(blocks, block);
      if (bid) ids.add(bid);
    }
  }
  return ids;
}
