// Test-only values for the engine fields of DEVLOG timeline #55 (death tips, sound routes, visual random numbers, ground glow fade-in).
// Injected before any page script (Page.addScriptToEvaluateOnNewDocument), after tests/lib/sprite-fixture.js on the "set" page.
// The demo content (content/demo/world.js) assigns CONTENT.text and CONTENT.render as whole objects, so the test values are merged
// in by setters on those two keys: the page still runs its own content, plus these fields.
(function () {
  'use strict';
  const C = (window.CONTENT = window.CONTENT || {});
  const add = { text: { deathTips: { '測試光柱': '測試提示：光柱落下前地上有圈。', '熔岩': '內容包的熔岩提示。' } }, render: { visualRandom: true, glowFade: true } };
  for (const k of Object.keys(add)) {
    let v = C[k] ? Object.assign(C[k], add[k]) : add[k];   // a content pack that never sets the key still gets the test values
    Object.defineProperty(C, k, { configurable: true, enumerable: true, get: () => v, set: (x) => { v = x && typeof x === 'object' ? Object.assign(x, add[k]) : x; } });
  }
  window.__EG_FIELDS = add;
  // sprite fields (the test atlases of tests/lib/sprite-fixture.js are already in CONTENT.sprites)
  const SP = C.sprites;
  if (SP) {
    SP.actors.spider['pose:attack'] = { frames: [[1, 2], [1, 3]], fps: 8 };                       // 2. a monster's attack pose
    // 7. the towers take their cells in tower order (four different cells while unlit, one animation each while lit)
    // 10, 11. the fireball flipbook mirrors when it flies left; the orb turns with its flight and keeps its colour while flashing is reduced
    Object.assign(SP.fx.fireball, { face: 'flip' }); Object.assign(SP.fx.orb, { face: 'turn', dim: 1 });
    // 9. blink ends and path, a monster falling, loot picked up, the blood rite's bolts, and one effect of the content's own
    Object.assign(SP.fx, { blinkFrom: { atlas: 'fx', frames: [[0, 0], [0, 1]], fps: 10 }, blinkTo: { atlas: 'fx', frames: [[0, 2]], fps: 10 },
      blinkPath: { atlas: 'fx', frames: [[1, 1]], fps: 10 }, death: { atlas: 'fx', frames: [[0, 3], [0, 2]], fps: 8 }, pickup: { atlas: 'fx', frames: [[1, 2]], fps: 6 },
      bloodBolt: { atlas: 'fx', frames: [[1, 0], [1, 3]], fps: 12 }, 'custom:spark': { atlas: 'fx', frames: [[0, 0], [0, 1], [0, 2]], fps: 10, size: 2 } });
    SP.ground.span = 2;                                                                                                       // 6. one 16-pixel tile over 2 x 2 cells
    SP.ground.edges = { width: 3 };                                                                                           // 8. dithered sides between terrain types
    SP.props.tower = { atlas: 'props', order: true, unlit: [[1, 3], [0, 0], [0, 3], [1, 1]], lit: { variants: [[[1, 4], [1, 5]], [[0, 4], [0, 5]], [[0, 1]], [[1, 2]]], fps: 4 } };
  }
})();
