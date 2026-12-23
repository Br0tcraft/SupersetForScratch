import C from "../../lib/constants.js";

export const TM = C.PREFIX + "TM::";
export const GLOBAL = TM + "G::";
export const LOCAL = TM + "L::";
export const DEFAULT_TIMER = GLOBAL + "timer";

const SCOPE_LEN = 3;

export const isTimerName = (n) => typeof n === "string" && n.startsWith(TM) && n.length > TM.length + SCOPE_LEN;
export const isLocalTimer = (n) => typeof n === "string" && n.startsWith(LOCAL);
export const displayName = (n) => (isTimerName(n) ? n.slice(TM.length + SCOPE_LEN) : n);
