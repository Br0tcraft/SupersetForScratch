export function defineBlock(Blockly, log, { type, json, fallbackJson }) {
  if (Blockly.Blocks[type]) return false;
  Blockly.Blocks[type] = {
    init() {
      try {
        this.jsonInit(json);
      } catch (e) {
        if (!fallbackJson) throw e;
        log.warn(`block "${type}": scratch-blocks extensions unavailable, using fallback look`, e);
        this.jsonInit(fallbackJson);
      }
    },
  };
  return true;
}
