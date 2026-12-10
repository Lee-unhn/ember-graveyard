// Engine fields of DEVLOG timeline #55: the sprite fields the 'set' page adds to the test atlases, and the defects that the field tests
// (tests/fields.spec.js through node tests/unit.mjs --fields-only) must catch. tests/run-all.mjs plants every defect at once;
// tests/field-mutations.mjs plants them one at a time. The third field names the page that must notice ('demo' or 'set').
export const FIELD_SPRITES = {};
export const FIELD_MUTATIONS = [
  // 1. death tips
  ['[EG_TERM.gas]:EG_TERM.tipGas,...egTips()};', '[EG_TERM.gas]:EG_TERM.tipGas};', 'set'],                                              // content tips ignored
];
