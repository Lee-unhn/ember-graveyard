// Engine fields asked for by a downstream content pack (DEVLOG timeline #55). Injected into two pages:
//   __runFields('demo')  the demo page with none of the new fields: every default must be what the engine did before
//   __runFields('set')   the test atlases (tests/lib/sprite-fixture.js, with the new sprite fields) and tests/lib/fields-fixture.js
//   __runFields('look')  the test CONTENT.look (tests/lib/look-fixture.js) with bands set; runs only the tests marked 'look'
// Game time is advanced by calling the engine's own logic()/visuals(); nothing waits on wall-clock time.
window.__runFields = async (mode) => {
  const tests = [], results = [], SET = mode === 'set';
  const test = (name, fn, only) => { if (only ? only === mode : mode !== 'look') tests.push([name, fn]); };   // 'look' runs only its own tests
  class AssertError extends Error {}
  const ok = (c, m) => { if (!c) throw new AssertError(m || 'expected truthy'); };
  const eq = (a, b, m) => { if (a !== b) throw new AssertError(`${m || 'eq'}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
  const near = (a, b, tol, m) => { if (!(Math.abs(a - b) <= tol)) throw new AssertError(`${m || 'near'}: expected ${b}±${tol}, got ${a}`); };
  const step = (n, dt = 1 / 60) => { for (let k = 0; k < n; k++) { time += dt; shared.uTime.value = time; logic(dt); visuals(dt); } };
  const vis = (n, dt = 1 / 60) => { for (let k = 0; k < n; k++) { time += dt; visuals(dt); } };
  const mon = (...a) => { spawnEnemy(...a); return enemies[enemies.length - 1]; };
  const fresh = () => {
    while (dlg) endDialog();
    for (const k in keys) keys[k] = false; lmb = false;
    clearWorld(); resetTerrain(); running = true; paused = false; waveTimer = 1e9;   // no free-play wave mid-test (DEVLOG #155)
    Object.assign(story, { on: false, phase: 'idle', act: 0, unlocked: new Set(['fire', 'bolt', 'meteor', 'blood']), tier: { fire: 1 }, seen: new Set(), boss: null });
    player.pos.set(0, 0, 0); player.maxhp = player.hp = 1e6; player.alive = true; player.cast = null; player.hurtT = 0; player.moving = false; player.float = 0;
    for (const k in cds) cds[k] = 0; for (const id of MENUS) document.querySelector('#' + id).hidden = true; syncMenu();
    EG.resetSpellParams(); EG.seed(null); EG.reduceFlashing(false);
    camSnap = true; step(2);
  };
  const die = (cause) => { fresh(); hurtPlayer(1e9, cause); const r = [document.querySelector('#deadCause').textContent, document.querySelector('#deadTip').textContent]; fresh(); return r; };

  // ---------------------------------------------------------------- 1. death tips from the content pack
  test('death tips: without CONTENT.text.deathTips the engine has its own three tips and the default for anything else', () => {
    eq(Object.keys(DEATH_TIPS).length, 3, 'three engine tips'); eq(JSON.stringify(egTips()), '{}', 'no content tips');
    eq(die(EG_TERM.lava)[1], '提示：' + EG_TERM.tipLava, 'lava'); eq(die('測試光柱')[1], '提示：' + EG_TERM.tipDefault, 'an unknown cause gets the default');
  }, 'demo');
  test('death tips: CONTENT.text.deathTips adds a tip for a cause of its own and replaces an engine tip of the same cause', () => {
    const [c, t] = die('測試光柱'); eq(c, '擊倒你的是：測試光柱', 'cause line'); eq(t, '提示：測試提示：光柱落下前地上有圈。', 'content tip');
    eq(die(EG_TERM.lava)[1], '提示：內容包的熔岩提示。', 'content replaces the lava tip');
    eq(die(EG_TERM.gas)[1], '提示：' + EG_TERM.tipGas, 'the other engine tips stay'); eq(die('別的死因')[1], '提示：' + EG_TERM.tipDefault, 'default for the rest');
  }, 'set');

  // ---------------------------------------------------------------- 13. projectile spawn and end events
  const projLog = (fn) => { const L = [], a = (x) => L.push(['spawn', x.proj, x.kind, x.cast]), b = (x) => L.push(['end', x.proj, x.kind, x.cast, x.why]);
    EG.on('projSpawn', a); EG.on('projEnd', b); try { fn(); } finally { EG.off('projSpawn', a); EG.off('projEnd', b); } return L; };
  const V = (x, z) => new THREE.Vector3(x, 0, z), still = (e) => { e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); return e; };
  test('projectile events: each fireball and orb reports its spawn (kind, cast record) and exactly one end: hit, expire or clear', () => {
    fresh(); const e = still(mon('lizard', 0, 8, 50));
    let L = projLog(() => { releaseCast({ id: 'fire', target: V(0, 8), k: { id: 'fire', n: 7, mul: 1 } }); step(90); });
    const sp = L.filter((x) => x[0] === 'spawn'), en = L.filter((x) => x[0] === 'end');
    eq(sp.length, spellP('fire').shots, 'one spawn per fireball'); ok(sp.every((x) => x[2] === 'fire' && x[3] && x[3].n === 7), 'kind and cast record');
    eq(en.length, sp.length, 'one end per fireball'); ok(sp.every((x) => en.filter((y) => y[1] === x[1]).length === 1), 'each fireball ends once');
    ok(en.some((x) => x[4] === 'hit') && en.every((x) => ['hit', 'expire'].includes(x[4])), 'hit the monster or flew out: ' + en.map((x) => x[4]).join());
    eq(projs.length, 0, 'none left');
    fresh(); L = projLog(() => { releaseCast({ id: 'bolt', target: V(30, 0), k: { id: 'bolt', n: 8, mul: 1 } }); step(100); });
    eq(L.map((x) => x[0] + ':' + x[2] + ':' + (x[4] || '')).join(), 'spawn:bolt:,end:bolt:expire', 'an orb into empty ground expires');
    fresh(); L = projLog(() => { releaseCast({ id: 'fire', target: V(-20, 0), k: { id: 'fire', n: 9, mul: 1 } }); step(3); EG.clearEffects(); EG.clearEffects(); });
    ok(L.filter((x) => x[0] === 'end').every((x) => x[4] === 'clear') && L.filter((x) => x[0] === 'end').length === L.filter((x) => x[0] === 'spawn').length, 'cleared mid-flight: one clear each, not twice');
    fresh(); player.pos.set(40, 0, 0); L = projLog(() => { releaseCast({ id: 'bolt', target: V(60, 0), k: { id: 'bolt', n: 10, mul: 1 } }); step(40); }); player.pos.set(0, 0, 0);
    eq(L.filter((x) => x[0] === 'end').map((x) => x[4]).join(), 'wall', 'an orb leaving the arena ends with wall');
  });
  test('projectile events: a fireball carried by kit/spellkit.js (pierce) still reports one spawn and one end (detonate)', () => {
    fresh(); EG.setSpellParams('fire', { pierce: true });
    const L = projLog(() => { releaseCast({ id: 'fire', target: V(0, 10), k: { id: 'fire', n: 11, mul: 1 } }); step(120); }); EG.resetSpellParams();
    const sp = L.filter((x) => x[0] === 'spawn'), en = L.filter((x) => x[0] === 'end');
    ok(sp.length > 0 && en.length === sp.length && en.every((x) => x[4] === 'detonate'), 'spawn ' + sp.length + ', ends ' + en.map((x) => x[4]).join());
  }, 'set');

  // ---------------------------------------------------------------- 2. a monster's attack plays pose:attack
  const attackOnce = (e) => { let hit = null; const f = (a) => { if (a.enemy === e && !hit) hit = EGSprites.debug(e); }, h = player.hp; EG.on('enemyAttack', f);
    try { e.atk = 0.05; for (let k = 0; k < 30 && !hit; k++) step(1); } finally { EG.off('enemyAttack', f); } return { at: hit, now: EGSprites.debug(e), hurt: player.hp < h }; };
  test('monster attack: the enemyAttack event fires when a monster strikes, on the demo page too', () => {
    fresh(); const e = mon('spider', 0.9, 0, 1); e.T = Object.assign({}, e.T, { speed: 0 }); const got = [], f = (a) => got.push(a.type + ':' + (a.enemy === e)); EG.on('enemyAttack', f);
    try { e.atk = 0.05; step(10); } finally { EG.off('enemyAttack', f); }
    eq(got.join(), 'spider:true', 'one attack event with the monster');
  });
  test('monster attack: a monster with a pose:attack action shows it from the strike for one run of its frames, then goes back', () => {
    fresh(); const e = mon('spider', 0.9, 0, 1); e.T = Object.assign({}, e.T, { speed: 0 }); step(2);
    const r = attackOnce(e), M = EGSprites.actorCfg.spider.at.meta;
    ok(r.hurt, 'the strike hurt the player'); eq(r.now.anim, 'pose:attack', 'pose shown right after the strike');
    eq(r.now.row * M.cols + r.now.col, M.cols + 2, 'first attack cell (row 1, col 2)');
    step(9); eq(EGSprites.debug(e).anim, 'pose:attack', 'still the attack pose after 0.15 s'); ok(EGSprites.debug(e).col === 3, 'second attack cell');
    step(8); ok(EGSprites.debug(e).anim !== 'pose:attack', 'back to idle or walk after 0.28 s (2 frames at 8 fps): ' + EGSprites.debug(e).anim);
    const keep = EGSprites.actorCfg.spider.an['pose:attack']; delete EGSprites.actorCfg.spider.an['pose:attack'];
    try { fresh(); const e2 = mon('spider', 0.9, 0, 1); e2.T = Object.assign({}, e2.T, { speed: 0 }); step(2); const r2 = attackOnce(e2); ok(r2.hurt && r2.now.anim !== 'pose:attack' && !e2.egPose, 'control: without pose:attack nothing changes (' + r2.now.anim + ')'); }
    finally { EGSprites.actorCfg.spider.an['pose:attack'] = keep; }
  }, 'set');

  // ---------------------------------------------------------------- 3. a monster's own scale and tint (EG.enemyLook)
  test('monster look: EG.enemyLook scales the 3D model and tints its materials, keeps position and radius, null restores', () => {
    fresh(); const e = mon('lizard', 3, 3, 1), c0 = e.mats.map((m) => m.color.getHex()), r0 = e.radius;
    ok(!e.egIn && !e.egLook, 'nothing added before a call');
    ok(EG.enemyLook(e, { scale: 1.6, tint: [1, 0.5, 0.25] }), 'accepted'); eq(e.egIn.scale.x, 1.6, 'model group scaled'); eq(e.g.scale.x, 1, 'the monster group itself (hit wobble) untouched');
    const c = new THREE.Color(c0[0]).multiply(new THREE.Color(1, 0.5, 0.25)).getHex(); eq(e.mats[0].color.getHex(), c, 'first material tinted');
    eq(e.radius, r0, 'radius unchanged'); eq(e.pos, e.g.position, 'position still the group position');
    ok(EG.enemyLook(e, { tint: 0x80ff00 }), 'hex tint'); eq(e.egIn.scale.x, 1.6, 'scale kept when only tint changes');
    ok(!EG.enemyLook(e, { scale: -1 }) && !EG.enemyLook({}, { scale: 2 }) && !EG.enemyLook(e, { tint: [1, 2] }), 'bad values refused');
    ok(EG.enemyLook(e, null), 'reset'); eq(e.egIn.scale.x, 1, 'scale back'); eq(e.mats.map((m) => m.color.getHex()).join(), c0.join(), 'colours back exactly');
  });
  test('monster look: a sprite monster is drawn at the new size with the tint on its vertex colours; others unchanged', () => {
    fresh(); const a = mon('spider', 4, 0, 1), b = mon('spider', -4, 0, 1); vis(1);
    const w0 = EGSprites.debug(a).w, h0 = EGSprites.debug(a).h, col = (x) => [...EGSprites.debug(x).mesh.geometry.attributes.color.array.slice(0, 3)].map((v) => +v.toFixed(3)).join();
    EG.enemyLook(a, { scale: 1.5, tint: [1, 0.5, 0.25] }); vis(1);
    near(EGSprites.debug(a).w, w0 * 1.5, 1e-9, 'width x1.5'); near(EGSprites.debug(a).h, h0 * 1.5, 1e-9, 'height x1.5'); eq(col(a), '1,0.5,0.25', 'tinted');
    eq(EGSprites.debug(b).w, w0, 'the other spider keeps its size'); eq(col(b), '1,1,1', 'and its colour');
    a.flash = 0.05; vis(1); const f = 1 + 2.5; eq(col(a), [f, f * 0.5, f * 0.25].map((v) => +v.toFixed(3)).join(), 'the hit flash still brightens on top of the tint');
    a.flash = 0; EG.enemyLook(a, null); vis(1); eq(EGSprites.debug(a).w, w0, 'reset size'); eq(col(a), '1,1,1', 'reset colour');
  }, 'set');

  // ---------------------------------------------------------------- 4. short jolts (EG.jolt): the picture moves, the thing does not
  const sarc = () => props.find((p) => p.kind === 'sarc' && p.g && !p.off);
  test('jolt: shake, tremble and sink move a 3D monster\'s model only; its position, radius and hits stay; it ends back at rest', () => {
    fresh(); const e = still(mon('lizard', 3, 3, 1)), p0 = e.pos.clone(), r0 = e.radius, dist = [];
    ok(EG.jolt(e, 'shake'), 'accepted'); ok(EG.jolting(e), 'jolting');
    for (let f = 0; f < 20; f++) { vis(1); dist.push(e.egIn.position.x); ok(e.pos.equals(p0) && e.radius === r0, 'position and radius unchanged'); }
    ok(Math.max(...dist.map(Math.abs)) > .03 && Math.max(...dist.map(Math.abs)) <= .08, 'shakes up to 0.08 m'); ok(dist.some((x) => x < 0) && dist.some((x) => x > 0), 'both ways');
    const hp = e.hp; dealDamage(e, 5, 'test'); ok(e.hp < hp, 'still takes hits'); vis(30); ok(!EG.jolting(e), 'over after 0.5 s'); eq(e.egIn.position.length(), 0, 'back at rest');
    EG.jolt(e, 'tremble', { amp: .1 }); const m = []; for (let f = 0; f < 30; f++) { vis(1); m.push(e.egIn.position.length()); } ok(Math.max(...m) > .03 && Math.max(...m) <= .1 * Math.SQRT2 + 1e-9, 'trembles within amp');
    ok(EG.jolt(e, null), 'stopped'); eq(e.egIn.position.length(), 0, 'stop: at rest'); ok(e.pos.equals(p0), 'never moved');
    EG.jolt(e, 'sink', { secs: 1, amp: .4 }); vis(30); near(e.egIn.position.y, -.4, 1e-9, 'sunk 0.4 m half way'); eq(e.pos.y, p0.y, 'its own height unchanged'); vis(40); eq(e.egIn.position.y, 0, 'up again');
    ok(!EG.jolt({}, 'shake') && !EG.jolt(e, 'spin') && !EG.jolt(e, 'shake', { secs: 0 }) && !EG.jolt(e, 'shake', { amp: 3 }), 'bad values refused');
    EG.jolt(e, 'tremble'); killEnemy(e); clearWorld(); vis(2); ok(!EG.jolting(e), 'a monster that left drops its jolt');
  });
  test('jolt: a 3D prop jolts around where it stands; its obstacle and position stay, and a reset puts it back', () => {
    fresh(); const p = sarc(); ok(p, 'a sarcophagus'); const g0 = p.pos0.clone(), ob = p.ob && [p.ob.x, p.ob.z, p.ob.r].join();
    ok(EG.jolt(p, 'shake', { amp: .2 }), 'accepted'); let mx = 0; for (let f = 0; f < 20; f++) { vis(1); mx = Math.max(mx, Math.abs(p.g.position.x - g0.x)); ok(!p.ob || [p.ob.x, p.ob.z, p.ob.r].join() === ob, 'obstacle unchanged'); }
    ok(mx > .05 && mx <= .2, 'shakes'); eq(p.g.position.z, g0.z, 'only sideways'); vis(30); ok(p.g.position.equals(g0), 'back where it stood');
    EG.jolt(p, 'sink'); vis(20); ok(p.g.position.y < g0.y - .3, 'sinks'); fresh(); vis(2); ok(p.g.position.equals(g0) && !EG.jolting(p), 'a reset mid-jolt leaves it where it stood');
    ok(!EG.jolt(props.find((q) => q.kind === 'fence'), 'shake'), 'a fence (no body of its own) is refused');
  }, 'demo');
  test('jolt: a sprite monster and a sprite prop are drawn at the jolt offset; the monster itself does not move', () => {
    fresh(); const e = still(mon('spider', 4, 0, 1)), p = sarc(); vis(1); const y0 = EGSprites.debug(e).y, py0 = EGSprites.debug(p).y;
    EG.jolt(e, 'sink', { amp: .5 }); EG.jolt(p, 'sink', { amp: .3 }); vis(36);
    near(EGSprites.debug(e).y, y0 - .5, 1e-9, 'monster drawn 0.5 m lower'); eq(e.pos.y, 0, 'the monster stays'); near(EGSprites.debug(p).y, py0 - .3, 1e-9, 'prop drawn 0.3 m lower');
    vis(60); eq(EGSprites.debug(e).y, y0, 'back'); eq(EGSprites.debug(p).y, py0, 'prop back');
  }, 'set');

  // ---------------------------------------------------------------- 6. ground.span: one tile over N x N cells, at the atlas's own pixel size
  test('ground span: span 2 makes each 16-pixel tile cover 2 x 2 cells pixel for pixel; the cells of a block share one tile; texture 4 times smaller', () => {
    fresh(); const G = EGSprites.ground; eq(G.N, 2, 'span'); eq(G.S, 8, '8 pixels per cell'); eq(G.TS, GN * 8, 'texture side'); ok(G.TS <= 4096, 'texture <= 4096');
    eq(ground.material.map.repeat.x, 70, 'the ground outside the grid: one tile per 2 m');
    const gx0 = 40, gz0 = 40; for (let z = 0; z < 8; z++) for (let x = 0; x < 8; x++) setT((gz0 + z) * GN + gx0 + x, TER.GRASS); vis(1);
    const seen = new Set(); for (let z = 0; z < 8; z += 2) for (let x = 0; x < 8; x += 2) { const i = (gz0 + z) * GN + gx0 + x, c = G.shown[i]; seen.add(c);
      ok([1, GN, GN + 1].every((d) => G.shown[i + d] === c), 'block ' + x + ',' + z + ' shares one tile'); }
    ok(seen.size > 1, 'blocks differ among themselves (both grass variants used)');
    const bx = gx0 + 2, bz = gz0 + 2;   // a block inside the grass, so no side blends with another terrain (item 8)
    const blockDiff = () => { const at = G.at, cell = G.shown[bz * GN + bx], sx = (cell % at.meta.cols) * 16, sy = Math.floor(cell / at.meta.cols) * 16, Y0 = (GN - 1 - bz) * 8; let diff = 0;
      for (let r = 0; r < 16; r++) for (let k = 0; k < 16; k++) { const s = ((sy + r) * at.W + sx + k) * 4, d = ((Y0 + 7 - r) * G.TS + bx * 8 + k) * 4; for (let c = 0; c < 4; c++) if (at.px[s + c] !== G.data[d + c]) diff++; }
      return diff; };
    eq(blockDiff(), 0, 'the block shows the whole tile, top left at the north-west cell, unscaled');
    const E0 = G.edges; G.edges = null;   // the repaint without edges (a pack with span and no edges) takes the same parts
    try { for (const t of [TER.SOIL, TER.GRASS]) { for (let z = 0; z < 2; z++) for (let x = 0; x < 2; x++) setT((bz + z) * GN + bx + x, t); vis(1); }
      eq(blockDiff(), 0, 'edges off: a repainted block shows the whole tile too'); }
    finally { G.edges = E0; fresh(); }
  }, 'set');

  // ---------------------------------------------------------------- 8. ground.edges: dithered sides between two terrain types
  test('ground edges: near a side with another terrain the tiles dither into each other within width pixels; same terrain and the outside stay hard', () => {
    fresh(); const G = EGSprites.ground, E = G.edges, n = G.S, at = G.at; eq(E.w, 3, 'width 3'); eq(E.mask, -1, 'Bayer pattern');
    const x0 = 20, z0 = 20; for (let z = 0; z < 10; z++) for (let x = 0; x < 10; x++) setT((z0 + z) * GN + x0 + x, z >= 2 && z < 8 && x >= 2 && x < 8 ? TER.PAVE : TER.SOIL); setT((z0 + 4) * GN + x0 + 9, TER.VOID); vis(1);
    const pix = (gx, gz, k, r) => { const o = (((GN - 1 - gz) * n + n - 1 - r) * G.TS + gx * n + k) * 4; return G.data.slice(o, o + 3).join(); };
    const tileCol = (c) => { const M = at.meta, o = ((Math.floor(c / M.cols) * M.size + 8) * at.W + (c % M.cols) * M.size + 8) * 4; return at.px.slice(o, o + 3).join(); };
    const soil = tileCol(G.shown[z0 * GN + x0]), pave = tileCol(G.shown[(z0 + 4) * GN + x0 + 4]), voidC = TP[TER.VOID].col.slice(0, 3).join();
    const count = (gx, gz, k, c) => { let m = 0; for (let r = 0; r < n; r++) if (pix(gx, gz, k, r) === c) m++; return m; };
    const set = () => { const a = count(x0 + 2, z0 + 4, 0, soil), b = count(x0 + 1, z0 + 4, n - 1, pave); ok(a > 0 && a < n, 'pave cell, west column: some soil (' + a + ')'); ok(b > 0 && b < n, 'soil cell, east column: some pave (' + b + ')');
      eq(count(x0 + 2, z0 + 4, 2, soil), 0, 'column 2: chance 1/12 falls under every Bayer threshold of that column (fall-off)');
      for (let k = 3; k < n - 3; k++) eq(count(x0 + 2, z0 + 4, k, soil), 0, 'column ' + k + ' (>= width in): no soil'); return [a, b]; };
    const [a1, b1] = set(); let inner = 0; for (let k = 0; k < n; k++) inner += count(x0 + 4, z0 + 4, k, soil); eq(inner, 0, 'a pave cell among pave: no soil');
    eq(count(x0 + 8, z0 + 4, n - 1, voidC), 0, 'nothing blends in from the outside (VOID)');
    setT((z0 + 4) * GN + x0 + 2, TER.SOIL); vis(1); eq(count(x0 + 3, z0 + 4, 0, soil) > 0, true, 'a cell that changes repaints its neighbours\' sides'); setT((z0 + 4) * GN + x0 + 2, TER.PAVE); vis(1);
    const m0 = E.mask; try { E.mask = 15; G.shown.fill(-1); vis(1);   // tile 15 is black: threshold 0, the whole strip takes the neighbour
      for (let k = 0; k < 3; k++) eq(count(x0 + 2, z0 + 4, k, soil), n - 2 * k, 'mask: column ' + k + ' all soil but the corners'); eq(count(x0 + 2, z0 + 4, 3, soil), 0, 'mask: none past width'); }
    finally { E.mask = m0; G.shown.fill(-1); vis(1); } fresh(); void a1; void b1;
  }, 'set');

  // ---------------------------------------------------------------- 7. props.<kind>.order: the n-th prop takes the n-th cell
  test('prop order: with order the towers show their cells in tower order, whatever their position', () => {
    fresh(); const recs = EGSprites.propRecs.filter((r) => r.kind === 'tower'), cols = recs[0].cfg.at.meta.cols;
    const cellOf2 = (rc) => [Math.floor(rc.cell / cols), rc.cell % cols].join(':');
    eq(recs.length, TOWERS.length, 'one record per tower'); for (const T of TOWERS) { T.lit = false; T.pulse = 0; } vis(1);
    eq(recs.map(cellOf2).join(), '1:3,0:0,0:3,1:1', 'unlit cells in tower order');
    const h = recs.map((r) => r.h1); recs.forEach((r, i) => { r.h1 = (i * 0.37 + 0.11) % 1; }); vis(1);
    eq(recs.map(cellOf2).join(), '1:3,0:0,0:3,1:1', 'the same after the position hashes change (a tower moved)');
    TOWERS[0].lit = TOWERS[2].lit = true; vis(1); eq(cellOf2(recs[0]).split(':')[0] + ':' + recs[0].name, '1:lit', 'tower 0 lit: its own animation (row 1)'); eq(cellOf2(recs[2]), '0:1', 'tower 2 lit: its own cell');
    recs[0].cfg.order = false; try { recs.forEach((r) => { r.h1 = 0.05; }); vis(1);
      ok(recs.filter((r) => r.name === 'unlit').every((r) => cellOf2(r) === '1:3'), 'control: without order every unlit tower takes the entry its position hash picks (here the first)'); }
    finally { recs[0].cfg.order = true; recs.forEach((r, i) => { r.h1 = h[i]; }); for (const T of TOWERS) T.lit = false; vis(1); }
  }, 'set');

  // ---------------------------------------------------------------- 10, 11. flipbooks: dimmed while flashing is reduced; following ones turn with their flight
  const fxOf = (key) => EGSprites.fxList.filter((f) => f.key === key), colr = (f) => +f.m.geometry.attributes.color.array[0].toFixed(3);
  const shoot1 = (id, x, z) => { releaseCast({ id, target: V(x, z), k: { id, n: 1, mul: 1 } }); vis(1); };
  test('flipbook dim: additive flipbooks drop to x0.3 while flashing is reduced (dim 1 keeps an effect as it is), and come back', () => {
    fresh(); story.tier = {}; shoot1('fire', 0, 10); explode(V(3, 3), 1); vis(1);
    ok(fxOf('fireball').length >= 1 && fxOf('explosion').length === 1, 'fireball and explosion flipbooks: ' + EGSprites.fxList.map((f) => f.key).join()); eq(colr(fxOf('fireball')[0]), 1, 'full colour'); eq(colr(fxOf('explosion')[0]), 1, 'full colour');
    EG.reduceFlashing(true); vis(1); ok(fxOf('fireball').every((f) => colr(f) === 0.3), 'fireballs x0.3'); eq(colr(fxOf('explosion')[0]), 0.3, 'explosion x0.3');
    shoot1('bolt', 10, 0); eq(colr(fxOf('orb')[0]), 1, 'the orb has dim 1: unchanged'); explode(V(-3, 3), 1); vis(0); eq(colr(fxOf('explosion').at(-1)), 0.3, 'a new explosion starts dimmed');
    EG.reduceFlashing(false); vis(1); ok(fxOf('fireball').concat(fxOf('explosion')).every((f) => colr(f) === 1), 'back to full colour');
  }, 'set');
  test('flipbook face: the fireball flipbook mirrors when it flies left on screen; the orb turns to its direction of flight', () => {
    fresh(); story.tier = {};   // the camera follows the mage from behind: screen right is +x, screen up is -z
    shoot1('fire', -20, 0); const left = fxOf('fireball')[0]; vis(2); ok(left.flip === true, 'flies left');
    const u = left.m.geometry.attributes.uv.array; ok(u[0] > u[2], 'left: the cell is drawn mirrored (u runs right to left)'); EG.clearEffects();
    shoot1('fire', 20, 0); const right = fxOf('fireball')[0]; vis(2); const u2 = right.m.geometry.attributes.uv.array; ok(!right.flip && u2[0] < u2[2], 'right: not mirrored'); EG.clearEffects();
    const turn = (x, z) => { shoot1('bolt', x, z); vis(2); const f = fxOf('orb')[0], q = camera.quaternion.clone().invert().multiply(f.m.quaternion), e = new THREE.Euler().setFromQuaternion(q); EG.clearEffects(); return e.z * 180 / Math.PI; };
    near(turn(20, 0), 0, 8, 'orb to the right: about 0 deg'); near(Math.abs(turn(-20, 0)), 180, 8, 'to the left: about 180 deg'); near(turn(0, -20), 90, 25, 'away from the camera (up the screen): about 90 deg');
    const fb = EGSprites.fxCfg.fireball.face; EGSprites.fxCfg.fireball.face = ''; try { shoot1('fire', -20, 0); vis(2); const uu = fxOf('fireball')[0].m.geometry.attributes.uv.array; ok(uu[0] < uu[2], 'control: without face a left-flying fireball is not mirrored'); }
    finally { EGSprites.fxCfg.fireball.face = fb; EG.clearEffects(); }
  }, 'set');

  // ---------------------------------------------------------------- 9. more flipbook keys: blink, death, pickup, blood bolts, custom:<name>
  const at3 = (f) => { const p = f.follow ? f.follow.pos : f.pos; return [p.x, p.y, p.z].map((v) => +v.toFixed(2)).join(','); };
  test('flipbook keys: without the new keys a blink, a kill, a pickup and a blood rite add no flipbook, and EG.fx is not there', () => {
    fresh(); egEmit('blink', { from: { x: 0, z: 0 }, to: { x: 4, z: 0 } }); egEmit('pickup', { x: 1, z: 1 }); killEnemy(mon('spider', 3, 3)); startBlood(); step(90);
    ok(!window.EGSprites || !EGSprites.fxList || EGSprites.fxList.length === 0, 'no flipbooks'); eq(typeof EG.fx, 'undefined', 'EG.fx');
  }, 'demo');
  test('flipbook keys: a blink plays blinkFrom and blinkTo at its two ends and blinkPath stretched between them', () => {
    fresh(); egEmit('blink', { from: { x: 0, z: 0 }, to: { x: 4, z: -2 } });
    eq(fxOf('blinkFrom').map(at3).join(' '), '0,1,0', 'start'); eq(fxOf('blinkTo').map(at3).join(' '), '4,1,-2', 'end');
    const b = fxOf('blinkPath'); eq(b.length, 1, 'one path'); ok(b[0].beam && b[0].beam[0].x === 0 && b[0].beam[1].x === 4 && b[0].beam[1].z === -2, 'from start to end');
    vis(30); eq(fxOf('blinkFrom').length + fxOf('blinkTo').length + fxOf('blinkPath').length, 0, 'each plays once and goes');
  }, 'set');
  test('flipbook keys: a monster killed plays death where it stood (once); its death burst is replaced, dropped loot keeps its sparkle', () => {
    fresh(); const e = mon('spider', 3, -2), P = PSys.prototype, e0 = P.emit; let n = 0; P.emit = function () { n++; return e0.apply(this, arguments); };
    try { killEnemy(e); ok(n === 0 || loots.length > 0, 'no death particles'); eq(fxOf('death').map(at3).join(' '), '3,0.5,-2', 'death at the monster');
      killEnemy(e); eq(fxOf('death').length, 1, 'a second kill of the dead: nothing');
      EG.seed(7); let t = 0; while (!loots.length && t++ < 60) { n = 0; killEnemy(mon('lizard', 1, 1)); } ok(loots.length > 0, 'some loot dropped'); ok(n >= 10, 'its sparkle still emitted: ' + n); }
    finally { P.emit = e0; EG.seed(null); }
  }, 'set');
  test('flipbook keys: an item picked up plays pickup where it lay', () => { fresh(); egEmit('pickup', { x: 2, z: 3 }); eq(fxOf('pickup').map(at3).join(' '), '2,0.5,3', 'at the item'); }, 'set');
  test('flipbook keys: each blood-rite bolt carries a bloodBolt flipbook, looping while it flies, gone when it lands', () => {
    fresh(); [[2, 3], [-2, 3], [0, 5]].forEach(([x, z]) => mon('spider', x, z, 2)); startBlood(); const R = rites[0]; let t = 0;
    while (!R.bolts.length && t++ < 300) step(1); ok(R.bolts.length > 0, 'bolts out'); step(1);
    const F = fxOf('bloodBolt'); eq(F.length, R.bolts.filter((b) => !b.dead).length, 'one flipbook per flying bolt'); ok(F.every((f) => R.bolts.includes(f.follow)), 'each follows its bolt');
    step(40); ok(fxOf('bloodBolt').every((f) => !f.follow.dead), 'a landed bolt drops its flipbook');
    t = 0; while (rites.length && t++ < 600) step(1); eq(fxOf('bloodBolt').length, 0, 'none left after the rite');
  }, 'set');
  test('flipbook keys: EG.fx plays custom:<name> at a point, stretched, or looping on an object until it is .dead; an unknown key is refused', () => {
    fresh(); const a = EG.fx('custom:spark', { pos: [1, 2, 3] }); ok(a && at3(a) === '1,2,3', 'at a point'); eq(a.C.size, 2, 'its own size');
    const b = EG.fx('custom:spark', { from: { x: 0, z: 0 }, to: { x: 5, y: 1, z: 0 } }); ok(b.beam && b.beam[1].x === 5 && b.beam[1].y === 1, 'stretched');
    const o = { pos: V(4, 4), dead: false }, c = EG.fx('custom:spark', { follow: o, tint: [1, 0, 0] }); vis(60);
    ok(fxOf('custom:spark').includes(c) && !fxOf('custom:spark').includes(a), 'the followed one loops past its 3 frames, the others are gone');
    eq(c.C.cells.indexOf(c.cell), Math.floor(c.t * c.C.fps) % 3, 'and runs its frames again (not stuck on the last)');
    eq(colr(c), 1, 'tint red'); o.pos.x = 7; vis(1); eq(at3(c), '7,0,4', 'it moves with the object'); o.dead = true; vis(1); eq(fxOf('custom:spark').length, 0, 'gone with it');
    eq(EG.fx('custom:nothing', { pos: [0, 0, 0] }), null, 'unknown key'); eq(EG.fx('death', { pos: [0, 0, 0] }).key, 'death', 'an engine key plays too');
  }, 'set');

  // ---------------------------------------------------------------- 15. the screen's own random numbers
  // a seeded fight with the screen updated every frame: kills, every monster's hp and the next game random number
  const fight = (density) => { const PS = (0, eval)('SET'), p0 = PS.particles, s0 = PS.reduceShake; PS.particles = density; PS.reduceShake = true; applySettings();   // the page's settings (a global const, read by indirect eval: SET here is the mode flag)
    const kl = []; const onK = (t) => kl.push(t + '@' + Math.round(time * 60)); EG.on('kill', onK);
    try { fresh(); caAcc = 0; emitHot.acc = 0; for (const c in cds) cds[c] = 0;   // the terrain and ember timers carry over from the run before; start both fights level
      shakeAmt = 0; hitStop = 0; mouse.set(0, 0); camSnap = true;   // the player faces the mouse through the camera, and a shaking camera moves the aim: no shake in this fight
      EG.seed(4242); const k0 = player.kills, t0 = time; kl.length = 0; [[0, 9], [2, 10], [-2, 11], [9, 3], [10, 5], [-9, -4]].forEach(([x, z], i) => spawnEnemy(i % 2 ? 'lizard' : 'spider', x, z, 2));
      const L = enemies.slice(), k = (id) => ({ id, n: 0, mul: 1 });
      for (let f = 0; f < 300; f++) { if (f === 5) releaseCast({ id: 'fire', target: V(0, 9), k: k('fire') }); if (f === 60) releaseCast({ id: 'bolt', target: V(9, 3), k: k('bolt') });
        if (f === 120) releaseCast({ id: 'meteor', target: V(0, 10), k: k('meteor') }); time += 1 / 60; logic(1 / 60); visuals(1 / 60); }
      return JSON.stringify({ kills: player.kills - k0, hp: L.map((e) => Math.round(e.hp * 1e3)), next: Math.random(), n: enemies.length, kl: kl.map((s) => s.replace(/@(\d+)/, (m, x) => '@' + (x - Math.round(t0 * 60)))) }); }
    finally { PS.particles = p0; PS.reduceShake = s0; applySettings(); EG.seed(null); EG.off('kill', onK); } };
  test('screen random numbers: off by default; with them on, particle density low or high gives the same fight (kills, hp, next number)', () => {
    const was = EG.visualRandom(); try {
      if (!SET) eq(was, false, 'off on the demo page');
      EG.visualRandom(false); const a = fight('low'), b = fight('high'); ok(a !== b, 'control: off, low and high density draw different game numbers');
      EG.visualRandom(true); const c = fight('low'), d = fight('high');
      eq(c, d, 'on: the same fight at low and high density');
      EG.seed(5); const x = Math.random(); EG.seed(5); EG.withVisualRandom(() => { for (let i = 0; i < 9; i++) Math.random(); }); eq(Math.random(), x, 'withVisualRandom draws none of the game numbers');
    } finally { EG.visualRandom(was); }
  });
  test('screen random numbers: with them on, the screen update, explosions, sparks, arcs and fireball trails draw none of the game numbers', () => {
    const was = EG.visualRandom(), draw = () => { const p = { pos: V(0, 1, 0), vel: V(5, 0, 0), dead: false, acc: {} }; EG.seed(31); const x = Math.random(); EG.seed(31);
      setT(cellOf(2, 2), TER.FIRE); visuals(1 / 60); visuals(1 / 60); explode(V(1, 0, 1), 1); zapBurst(V(1, 1, 1)); bolt(V(0, 1, 0), V(3, 1, 3), .3, .1, true); fireballVisual(p); fireTrail(p, 0.1); p.dead = true;
      const same = Math.random() === x; EG.seed(null); return same; };
    try { fresh(); EG.visualRandom(false); ok(!draw(), 'control: off, they draw game numbers'); fresh(); EG.visualRandom(true); ok(draw(), 'on: the game sequence is untouched'); }
    finally { EG.visualRandom(was); fresh(); }
  });
  test('screen random numbers: CONTENT.render.visualRandom: true turns them on at load', () => { eq(EG.visualRandom(), true, 'on'); }, 'set');

  // ---------------------------------------------------------------- 14. ground glow fades in, cell by cell, while flashing is reduced
  const GX = 30, GZ = 30, mid = (GZ * GN + GX), gpx = () => gData[(((GN - 1 - GZ) * TPX + (TPX >> 1)) * TW + GX * TPX + (TPX >> 1)) * 4];
  const block = (t) => { for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) setT((GZ + z) * GN + GX + x, t); };
  const fullGlow = () => { fresh(); block(TER.SHOCK); vis(1); const v = gpx(); block(TER.SOIL); vis(1); eq(gpx(), 0, 'soil: no glow'); return v; };
  test('glow fade: off by default; a cell that starts glowing while flashing is reduced is at full brightness at once', () => {
    eq(EG.glowFade(), null, 'off'); const v = fullGlow(); ok(v > 0, 'charged water glows'); EG.reduceFlashing(true); block(TER.SHOCK); vis(1); eq(gpx(), v, 'full at once'); fresh();
  }, 'demo');
  test('glow fade: with it on and flashing reduced the glow rises over >= 0.3 s to at most 0.5, cell by cell; back to full when flashing is back', () => {
    eq(JSON.stringify(EG.glowFade()), '{"secs":0.4,"max":0.5}', 'CONTENT.render.glowFade: true gives the defaults');
    const v = fullGlow(); EG.reduceFlashing(true); block(TER.SHOCK); const r = []; for (let f = 0; f < 45; f++) { vis(1); r.push(gpx() / v); }
    ok(r[0] < .1, 'starts dark: ' + r[0].toFixed(3)); ok(r.every((x, k) => !k || x >= r[k - 1]), 'never drops'); near(r.at(-1), .5, .01, 'ends at 0.5');
    const t50 = r.findIndex((x) => x >= .5 * .95) / 60; ok(t50 >= .3, 'reaches the cap after >= 0.3 s: ' + t50.toFixed(2));
    block(TER.SOIL); vis(1); block(TER.SHOCK); vis(1); ok(gpx() / v < .1, 'glowing again later: fades in again'); vis(45); near(gpx() / v, .5, .01, 'and stays at the cap');
    EG.reduceFlashing(false); vis(1); eq(gpx(), v, 'flashing back: a cell already at the cap repaints at full brightness at once');
    EG.reduceFlashing(true); vis(1); near(gpx() / v, .5, .01, 'reduced again: a fully lit cell drops to the cap at once'); EG.reduceFlashing(false); vis(1); block(TER.SOIL); vis(1); block(TER.SHOCK); vis(1); eq(gpx(), v, 'not reduced: full at once'); fresh();
  }, 'set');
  test('glow fade: EG.glowFade sets secs and max, false turns it off; bad values are refused', () => {
    try { eq(JSON.stringify(EG.glowFade({ secs: 1, max: .25 })), '{"secs":1,"max":0.25}', 'set'); const v = fullGlow(); EG.reduceFlashing(true); block(TER.SHOCK); vis(30); near(gpx() / v, .125, .02, 'half way at 0.5 s');
      vis(40); near(gpx() / v, .25, .01, 'cap 0.25'); eq(EG.glowFade({ secs: 0 }), undefined, 'secs 0 refused'); eq(EG.glowFade([1]), undefined, 'array refused'); eq(EG.glowFade(false), null, 'off'); vis(1); eq(gpx(), v, 'off: full'); }
    finally { EG.glowFade(true); fresh(); }
  }, 'set');

  // ---------------------------------------------------------------- 12. bands: bloom, exponential fog, ground mist and halo in a few flat steps (CONTENT.look.bands)
  // each helper renders or reads one gradient and counts its distinct red levels; the 'look' page sets bloom 4, fog 5, mist 3, halo 3
  const levels = (px, step = 4) => { const s = new Set(); for (let i = 0; i < px.length; i += step) s.add(px[i]); return s.size; };
  const offscreen = (w, h, draw) => { const rt = new THREE.WebGLRenderTarget(w, h, { format: THREE.RGBAFormat }), c0 = renderer.getClearColor(new THREE.Color()), a0 = renderer.getClearAlpha(), r0 = renderer.getRenderTarget();
    try { renderer.setRenderTarget(rt); renderer.setClearColor(0x000000, 1); renderer.clear(); draw(); const out = new Uint8Array(w * h * 4); renderer.readRenderTargetPixels(rt, 0, 0, w, h, out); return out; }
    finally { renderer.setRenderTarget(r0); renderer.setClearColor(c0, a0); rt.dispose(); } };
  // a white floor running away from the camera into black exponential fog: one column, bottom (near) to top (far)
  const fogLevels = () => { const S = new THREE.Scene(), cam = new THREE.PerspectiveCamera(60, 1, .1, 500), m = new THREE.MeshBasicMaterial({ color: 0xffffff });
    S.fog = new THREE.FogExp2(0x000000, .04); const f = new THREE.Mesh(new THREE.PlaneGeometry(4, 400), m); f.rotation.x = -Math.PI / 2; f.position.set(0, -1, -200); S.add(f); cam.lookAt(0, -1, -30);
    const px = offscreen(4, 128, () => renderer.render(S, cam)); m.dispose(); f.geometry.dispose(); const col = []; for (let y = 0; y < 128; y++) col.push(px[(y * 4 + 1) * 4]); return levels(col, 1); };
  // the post-effect final pass over a black picture with a 0..1 bloom ramp, every other effect neutral
  const bloomPx = (rgb) => { const U = EGPost.finalMat.uniforms, keep = {}, ramp = new Uint8Array(256 * 4); for (let i = 0; i < 256; i++) ramp.set([...rgb(i), 255], i * 4);
    const tex = (d, w) => { const t = new THREE.DataTexture(d, w, 1, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.NearestFilter; t.needsUpdate = true; return t; };
    const black = tex(new Uint8Array([0, 0, 0, 255]), 1), bl = tex(ramp, 256), set = { tMain: black, tSoft: black, tBloom: bl, uBloom: 1, uTilt: 0, uSat: 1, uCon: 1, uVig: 0, uExp: 1, uCA: 0 };
    for (const k in set) { keep[k] = U[k].value; U[k].value = set[k]; } const t0 = U.uTint.value.clone(); U.uTint.value.set(1, 1, 1);
    const S = new THREE.Scene(), q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), EGPost.finalMat); q.frustumCulled = false; S.add(q);
    try { return offscreen(256, 1, () => renderer.render(S, new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1))); }
    finally { for (const k in keep) U[k].value = keep[k]; U.uTint.value.copy(t0); black.dispose(); bl.dispose(); q.geometry.dispose(); } };
  const bloomLevels = () => levels(bloomPx((i) => [i, i, i]));
  const mistLevels = () => { if (!EGMist.sheets.length) EGMist.update(); vis(1); const cv = EGMist.sheets[0].m.material.map.image; return levels(cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data.subarray(3), 4); };
  test('bands: without CONTENT.look the bloom, the fog and the mist stay smooth gradients', () => {
    fresh(); ok(fogLevels() > 20, 'fog: many levels (' + fogLevels() + ')'); ok(bloomLevels() > 60, 'bloom: many levels (' + bloomLevels() + ')'); ok(mistLevels() > 60, 'mist: many alpha levels');
  }, 'demo');
  test('bands: bloom 4, fog 5, mist 3, halo 3 give at most that many steps plus zero', () => {
    fresh(); eq(EGLook.state.bands.slice().sort().join(), 'bloom,fog,mist', 'all three patched');
    const f = fogLevels(), b = bloomLevels(), m = mistLevels(); ok(f >= 3 && f <= 6, 'fog: 5 steps + 0 (' + f + ')'); ok(b >= 3 && b <= 5, 'bloom: 4 steps + 0 (' + b + ')'); ok(m >= 2 && m <= 4, 'mist: 3 steps + 0 (' + m + ')');
    const h = EGLook.haloTex(40).image; ok(levels(h.getContext('2d').getImageData(0, 0, 40, 40).data) <= 4, 'halo texture: 3 steps + 0');
    ok(EGLook.validate(Object.assign({}, EGLook.cfg, { bands: { fog: 1 } })).length > 0 && EGLook.validate(Object.assign({}, EGLook.cfg, { bands: { mist: 2.5 } })).length > 0
      && EGLook.validate(Object.assign({}, EGLook.cfg, { bands: { dither: 2 } })).length > 0, 'bad bands refused');
  }, 'look');

  // ---------------------------------------------------------------- 16. follow-ups to the fields above (DEVLOG section 9)
  test('glow fade: with pixel tiles a cell that starts glowing goes from the tile it showed to the new one over >= 0.3 s; its neighbours\' dithered sides too', () => {
    const G = EGSprites.ground, S = G.S, E0 = G.edges, avg = (i) => { let s = 0; const x = i % GN * S, y = (GN - 1 - Math.floor(i / GN)) * S; for (let r = 0; r < S; r++) for (let k = 0; k < S; k++) { const o = ((y + r) * G.TS + x + k) * 4; s += G.data[o] - G.data[o + 2]; } return s / (S * S); };
    const out = mid + 3, far = (u, a, b) => (u - a) / (b - a);   // out: a soil cell beside the 5 x 5 block (its west column shows the block's tile)
    try { fresh(); block(TER.SOIL); vis(1); const a = avg(mid), ao = avg(out); block(TER.LAVA); vis(1); const b = avg(mid), bo = avg(out); ok(Math.abs(b - a) > 8 && Math.abs(bo - ao) > .5, 'control: the lava tile differs from soil at once, inside and on the side: ' + [a, b, ao, bo].map((v) => v.toFixed(1)).join());
      block(TER.SOIL); vis(1); EG.reduceFlashing(true); block(TER.LAVA); const r = [], ro = []; for (let f = 0; f < 45; f++) { vis(1); r.push(far(avg(mid), a, b)); ro.push(far(avg(out), ao, bo)); }
      for (const [n, q, tol] of [['cell', r, .05], ['side', ro, .2]]) { ok(q[0] < .1, n + ' starts at the old tile: ' + q[0].toFixed(3)); ok(q.every((x, k) => !k || x >= q[k - 1] - tol / 5), n + ' never goes back'); near(q.at(-1), 1, .001, n + ' ends at the new tile');
        const t80 = q.findIndex((x) => x >= .8) / 60; ok(t80 >= .3 && t80 <= .4, n + ' reaches 80 % after ' + t80.toFixed(2) + ' s'); }
      block(TER.SOIL); vis(1); eq(avg(mid), a, 'glow gone: the old tile at once'); G.edges = null; block(TER.LAVA); vis(1); eq(avg(mid), a, 'hard sides: starts at the old tile too'); vis(30); eq(avg(mid), b, 'and ends at the new one'); }
    finally { G.edges = E0; G.shown.fill(-1); fresh(); }
  }, 'set');
  test('glow fade: a cell that changes to another glowing terrain half way goes on from what it shows, over the full time', () => {
    const G = EGSprites.ground, S = G.S, px = (i) => { const x = i % GN * S, y = (GN - 1 - Math.floor(i / GN)) * S, o = []; for (let r = 0; r < S; r++) for (let k = 0; k < S; k++) for (let a = 0; a < 3; a++) o.push(G.data[((y + r) * G.TS + x + k) * 4 + a]); return o; }, diff = (a, b) => Math.max(...a.map((v, k) => Math.abs(v - b[k])));
    const cells = { inside: mid, border: mid + 2, neighbour: mid + 3 }, all = () => Object.fromEntries(Object.entries(cells).map(([n, i]) => [n, px(i)]));
    try { EG.glowFade({ secs: 2, max: .5 }); fresh(); block(TER.SOIL); vis(1); block(TER.LAVA); vis(1); const lava = all(); block(TER.SOIL); vis(1); EG.reduceFlashing(true); block(TER.BLOOD); vis(1); vis(30); near(egGA[mid], .25, .01, 'a quarter in');
      const a = all(); block(TER.LAVA); vis(1); const b = all(); vis(1); const c = all(); for (const n in cells) { ok(diff(a[n], b[n]) <= 1, n + ': nothing moves in the frame of the change: ' + diff(a[n], b[n])); ok(diff(b[n], c[n]) <= 4, n + ': no jump in the next: ' + diff(b[n], c[n])); }
      vis(59); near(egGA[mid], .5, .01, 'half way after half the time'); vis(62); eq(egGA[mid], 1, 'done after the full time'); for (const n in cells) ok(diff(all()[n], lava[n]) === 0, n + ': ends at the new tile'); }
    finally { EG.glowFade(true); G.shown.fill(-1); fresh(); }
  }, 'set');
  const cellPx = (i) => Array.from(EGLook.cellTex.image.data.subarray(((GN - 1 - Math.floor(i / GN)) * GN + i % GN) * 4).slice(0, 4));
  test('glow fade: CONTENT.look\'s terrain tint and glow fade in the same way, to at most max; without EG.glowFade they change at once', () => {
    fresh(); block(TER.SOIL); vis(1); const a = cellPx(mid), b = EGLook.cellOfT[TER.FIRE]; ok(a[0] < b[0] && b[3] > 200, 'soil is tinted, fire glows');
    EG.reduceFlashing(true); block(TER.FIRE); vis(1); eq(cellPx(mid).join(), b.join(), 'glowFade off: at once'); block(TER.SOIL); vis(1);
    try { EG.glowFade(true); block(TER.FIRE); const r = []; for (let f = 0; f < 45; f++) { vis(1); r.push(cellPx(mid)); }
      eq(r[0].join(), a.join(), 'starts at the old cell'); near(r.at(-1)[3], b[3] * .5, 1, 'the glow ends at max 0.5'); eq(r.at(-1)[0], b[0], 'the tint ends at its own');
      ok(r.findIndex((p) => p[3] >= b[3] * .4) / 60 >= .3 && r.findIndex((p) => p[0] >= a[0] + (b[0] - a[0]) * .8) / 60 >= .3, 'both take >= 0.3 s to 80 %');
      EG.reduceFlashing(false); vis(1); eq(cellPx(mid).join(), b.join(), 'flashing back: full at once'); EG.reduceFlashing(true); vis(1); near(cellPx(mid)[3], b[3] * .5, 1, 'reduced again: a lit cell drops to max'); }
    finally { EG.glowFade(false); fresh(); }
  }, 'look');
  test('glow fade: on the screen (pixel tiles and night look together) ground that starts to glow takes >= 0.3 s to 80 % of its brightness', () => {
    const gl = renderer.getContext(), W = gl.drawingBufferWidth, H = gl.drawingBufferHeight, v = new THREE.Vector3();
    const run = (reduced) => { fresh(); const cells = []; for (let x = -3; x <= 3; x++) for (let z = -5; z <= -3; z++) cells.push(cellOf(x + .5, z + .5)); for (const i of cells) setT(i, TER.SOIL); EG.reduceFlashing(reduced); vis(2);
      const lum = () => { EGPost.render(); renderer.setRenderTarget(null); const W1 = gl.drawingBufferWidth, H1 = gl.drawingBufferHeight, px = new Uint8Array(W1 * H1 * 4); gl.readPixels(0, 0, W1, H1, gl.RGBA, gl.UNSIGNED_BYTE, px); let s = 0, n = 0;
        for (let x = -2.4; x <= 2.5; x += .4) for (let z = -4.4; z <= -3.4; z += .25) { v.set(x, 0, z).project(camera); const o = (Math.round((v.y + 1) / 2 * H1) * W1 + Math.round((v.x + 1) / 2 * W1)) * 4; s += .2126 * px[o] + .7152 * px[o + 1] + .0722 * px[o + 2]; n++; } return s / n; };
      const a = lum(); for (const i of cells) setT(i, TER.FIRE); const r = []; for (let f = 0; f < 32; f++) { vis(1); r.push(lum()); } return { a, r, t80: r.findIndex((x) => x >= a + (Math.max(...r) - a) * .8) / 60 * 1000, peak: Math.max(...r) }; };
    try { EG.glowFade(true); const n = run(false), q = run(true); window.__glowScreen = { normal: n, reduced: q }; ok(n.peak - n.a > 8, 'control: the fire is brighter than the soil: ' + n.a.toFixed(1) + ' -> ' + n.peak.toFixed(1));
      ok(q.t80 >= 300, 'reduced: 80 % after ' + q.t80.toFixed(0) + ' ms'); ok((q.r[0] - q.a) / (q.peak - q.a) < .15, 'reduced: the first frame is still dark'); }
    finally { EG.glowFade(false); fresh(); } void W; void H;
  }, 'look');
  test('screen random numbers: sparks and steam from hot ground (emitHot) draw none of the game numbers; resetTerrain drops their leftover fraction', () => {
    const was = EG.visualRandom(), draw = () => { hot.length = 0; for (const [x, t] of [[2, TER.FIRE], [4, TER.LAVA], [6, TER.STEAM], [8, TER.WISP]]) { const i = cellOf(x, 2); TT[i] = t; hot.push(i); } emitHot.acc = 0; EG.seed(77); const x = Math.random(); EG.seed(77); emitHot(1); const same = Math.random() === x; EG.seed(null); return same; };
    try { fresh(); EG.visualRandom(false); ok(!draw(), 'control: off, they draw game numbers'); fresh(); EG.visualRandom(true); ok(draw(), 'on: the game sequence is untouched');
      hot.length = 0; hot.push(cellOf(2, 2)); emitHot.acc = 0; emitHot(.1); near(emitHot.acc, .4, 1e-9, 'a fraction is left over'); resetTerrain(); eq(emitHot.acc, 0, 'resetTerrain drops it'); }
    finally { EG.visualRandom(was); fresh(); }
  });
  test('projectile events: clearWorld (restart, new game) reports each projectile in flight once, with why clear', () => {
    fresh(); const L = projLog(() => { releaseCast({ id: 'fire', target: V(-20, 0), k: { id: 'fire', n: 12, mul: 1 } }); releaseCast({ id: 'bolt', target: V(20, 0), k: { id: 'bolt', n: 13, mul: 1 } }); step(2); clearWorld(); clearWorld(); });
    const sp = L.filter((x) => x[0] === 'spawn'), en = L.filter((x) => x[0] === 'end'); eq(sp.length, spellP('fire').shots + 1, 'spawned'); eq(en.length, sp.length, 'one end each'); ok(en.every((x) => x[4] === 'clear' && x[1].dead), 'why clear, and dead'); eq(projs.length, 0, 'none left');
  });
  const OBJ = ['meteor', 'burn', 'rite'], objLog = (fn) => { const L = [], on = OBJ.flatMap((n) => [[n + 'Spawn', (x) => L.push({ n, e: 'spawn', o: x[n], x })], [n + 'End', (x) => L.push({ n, e: 'end', o: x[n], x })]]);
    for (const [n, f] of on) EG.on(n, f); try { fn(); } finally { for (const [n, f] of on) EG.off(n, f); } return L; };
  const ends = (L, n) => L.filter((x) => x.n === n && x.e === 'end').map((x) => x.x.why).join(), paired = (L) => L.filter((x) => x.e === 'spawn').every((s) => L.filter((x) => x.e === 'end' && x.o === s.o).length === 1);
  test('meteor, burn and rite events: each reports one spawn and one end (land, expire) with its cast record and place', () => {
    fresh(); let L = objLog(() => { egCur = { id: 'meteor', n: 21, mul: 1 }; dropMeteor(V(5, -6), 1, 0); egCur = null; step(330); });
    eq(L.map((x) => x.n + ':' + x.e + ':' + (x.x.why || '')).join(), 'meteor:spawn:,meteor:end:land,burn:spawn:,burn:end:expire', 'a single meteor, in order'); ok(paired(L), 'each ends once'); ok(L.every((x) => x.x.cast && x.x.cast.n === 21), 'cast record');
    ok(L.every((x) => Math.abs(x.x.x - 5) < 1e-6 && Math.abs(x.x.z + 6) < 1e-6), 'the landing point');
    for (const k of [0, 1]) { fresh(); if (k && window.EGSpellkit && EGSpellkit.state.on) EG.setSpellParams('blood', { focus: true });   // k 1: kit/spellkit.js runs the rite
      L = objLog(() => { egCur = { id: 'blood', n: 22, mul: 1 }; startBlood(); egCur = null; step(220); }); EG.resetSpellParams();
      eq(L.map((x) => x.n + ':' + x.e + ':' + (x.x.why || '')).join(), 'rite:spawn:,rite:end:expire', 'a blood rite'); ok(paired(L) && L.every((x) => x.x.cast.n === 22), 'one end, cast record'); }
  });
  test('meteor, burn and rite events: clearEffects and clearWorld end them with why clear, once; the blood bolts of a cleared rite are dead', () => {
    for (const clear of [() => EG.clearEffects(), () => clearWorld()]) { fresh(); story.tier = {}; let B = [];
      const L = objLog(() => { addBurn(V(3, 3), 2, 5); startBlood(); step(60); dropMeteor(V(-4, 4), 1, 0); step(3); B = rites[0].bolts.slice(); ok(B.length > 0 && B.some((b) => !b.dead), 'bolts circling'); clear(); clear(); });
      for (const n of OBJ) eq(ends(L, n), 'clear', n); ok(paired(L), 'each once'); ok(B.every((b) => b.dead), 'every blood bolt is dead'); }
  });
  test('EG.fx ground: true lays the flipbook flat on the ground, at a point, on an object or stretched; without it nothing changes', () => {
    fresh(); const up = new THREE.Vector3(0, 0, 1), n = (f) => up.clone().set(0, 0, 1).applyQuaternion(f.m.quaternion), a = EG.fx('custom:spark', { pos: [3, 2, -4], ground: true, scale: 2.5 }); vis(1);
    near(n(a).y, 1, 1e-6, 'faces straight up'); eq([a.m.position.x, +a.m.position.y.toFixed(3), a.m.position.z].join(), '3,0.06,-4', 'on the ground whatever y'); a.m.geometry.computeBoundingBox(); const bb = a.m.geometry.boundingBox; near(bb.max.x - bb.min.x, 5, 1e-6, 'size x scale metres wide');
    const o = { pos: V(1, 1), dead: false }, b = EG.fx('custom:spark', { follow: o, ground: true }); o.pos.x = 6; vis(1); ok(n(b).y > .999 && b.m.position.x === 6, 'follows its object, flat'); o.dead = true;
    const c = EG.fx('custom:spark', { from: [0, 1, 0], to: [6, 1, 0], ground: true }), P = c.m.geometry.attributes.position, pt = [0, 1, 2, 3].map((k) => [P.getX(k), P.getY(k), P.getZ(k)]); ok(pt.every((p) => Math.abs(p[1] - .06) < 1e-6), 'stretched: all four corners on the ground'); near(pt[2][2] - pt[0][2], 2, 1e-6, 'its own width across, the top of the picture towards -z');
    const d = EG.fx('custom:spark', { pos: [3, 2, -4] }); ok(Math.abs(d.m.quaternion.dot(camera.quaternion)) > .9999 && d.m.position.y === 2, 'control: without ground it faces the camera');
  }, 'set');
  test('bands: bloom steps keep the hue: a coloured ramp has the same few levels and no band changes colour', () => {
    fresh(); const px = bloomPx((i) => [i, i * .6, i * .3]), lit = []; for (let i = 0; i < px.length; i += 4) if (px[i] > 8) lit.push([px[i], px[i + 1] / px[i], px[i + 2] / px[i]]);
    ok(lit.length > 100, 'most of the ramp is lit'); ok(lit.every((p) => p[1] > .45 && p[1] < .75 && p[2] > .2 && p[2] < .45), 'green / red about 0.6, blue / red about 0.3 in every band: ' + JSON.stringify(lit.find((p) => !(p[1] > .45 && p[1] < .75 && p[2] > .2 && p[2] < .45))));
    const reds = lit.map((p) => p[0]).filter((v, k, L) => !k || Math.abs(v - L[k - 1]) > 6); ok(reds.length <= 4, 'at most 4 steps: ' + reds.join());
  }, 'look');

  // ---------------------------------------------------------------- 17. screens that must not overlap, Tab, numbers carried over (DEVLOG section 10)
  const Q = (s) => document.querySelector(s), shown = (s) => !Q(s).hidden, SAVE = localStorage.getItem(SAVE_KEY);
  const act = (i) => { fresh(); Object.assign(story, { on: true, act: i, phase: 'goto', actT0: time, actKills0: 0, actTk0: 0, actLoot0: 0, t0: time }); for (const a of ACTS) if (a.dlg) story.seen.add(a.dlg); player.pos.set(TOWERS[i].x, 0, TOWERS[i].z); };
  const noFoe = () => { for (const e of enemies) { e.T = Object.assign({}, e.T, { dmg: 0, speed: 0 }); } };
  const hurts = () => { const h = player.hp; hurtPlayer(7, '測試'); const d = h - player.hp; player.hp = h; return d === 7; };
  const done = () => { while (dlg) { dlg.then = null; endDialog(); } resultThen = null; Q('#ending').hidden = true; Q('#dead').hidden = true; story.on = false; story.phase = 'idle'; TOWERS.forEach((T) => { setTowerLit(T, false); }); fresh(); if (SAVE === null) localStorage.removeItem(SAVE_KEY); else localStorage.setItem(SAVE_KEY, SAVE); };
  const boss = () => { fresh(); story.on = true; story.act = ACTS.length - 1; story.t0 = time; player.pos.set(0, 0, 14); startBoss(); story.boss.T = Object.assign({}, story.boss.T, { speed: 0, dmg: 0 }); return story.boss; };
  test('no harm from the moment a tower is lit until the next act starts fighting', () => {
    try { act(0); ok(hurts(), 'control: hurt on the way to the tower'); igniteTower(TOWERS[0]); hurtPlayer(1e9, '測試'); ok(player.alive, 'a deadly hit right after lighting does nothing');
      step(80); ok(shown('#result'), 'the act result opens'); ok(player.alive && !shown('#dead'), 'and nothing else'); ok(!hurts(), 'safe behind the result'); closeResult(); while (dlg) endDialog(); eq(story.phase, 'fight', 'act 2 is on'); ok(hurts(), 'hurt again once the next act fights'); }
    finally { done(); }
  });
  test('no harm after the last tower until the boss fight starts', () => {
    try { act(ACTS.length - 1); igniteTower(TOWERS[ACTS.length - 1]); step(80); closeResult(); ok(!hurts(), 'safe'); while (dlg) endDialog(); eq(story.phase, 'boss', 'boss fight'); ok(hurts(), 'hurt again'); } finally { done(); }
  });
  test('the boss falls: its shock wave is gone, nothing hurts the mage, the ending opens alone', () => {
    try { const b = boss(); b.shockT = 0; step(20); ok(shocks.length > 0, 'setup: a wave is out'); ok(hurts(), 'control: hurt in the fight'); const m = shocks[0].mesh; killEnemy(b); step(1); eq(shocks.length, 0, 'wave gone'); ok(!m.parent, 'and out of the scene'); hurtPlayer(1e9, '測試'); ok(player.alive, 'nothing hurts');
      step(200); eq(dlg && dlg.id, EG_FLOW.down, 'the words after the fall'); while (dlg) endDialog(); ok(shown('#ending') && !shown('#dead'), 'ending alone'); hurtPlayer(1e9, '測試'); ok(player.alive, 'nor behind the ending'); }
    finally { done(); }
  });
  test('the boss falls to a spell of a mage who is already down: no words over the death screen, retry goes on to them', () => {
    try { const b = boss(); hurtPlayer(1e9, '測試'); ok(!player.alive, 'down'); killEnemy(b); step(200); eq(dlg, null, 'no dialogue'); ok(!shown('#ending'), 'no ending'); restart(); eq(dlg && dlg.id, EG_FLOW.down, 'after the retry'); } finally { done(); }
  });
  for (const [way, go] of [['the title and a new game', () => { goTitle(); startStory(0); }], ['a retry', () => restart()], ['continue', () => { writeSave(1); goTitle(); Q('#goContinue').onclick(); }], ['free play', () => { goTitle(); startFree(); }]])
    test('no harm ends with ' + way, () => {
      for (const lit of [true, false]) try { if (lit) { act(1); igniteTower(TOWERS[1]); } else killEnemy(boss()); ok(!hurts(), 'setup: safe'); if (!lit && way === 'a retry') continue;   // a retry after the fall goes to the ending
        go(); while (dlg) endDialog(); ok(player.alive && hurts(), 'hurt again (' + (lit ? 'tower' : 'boss') + ')'); } finally { done(); }
    });
  test('half health of the boss while the mage is down: no dialogue; a retry closes any open dialogue and drops what follows it', () => {
    try { const b = boss(); hurtPlayer(1e9, '測試'); b.hp = b.maxhp * .4; step(3); eq(dlg, null, 'silent'); restart(); eq(dlg, null, 'still silent'); story.boss.hp = story.boss.maxhp * .4; step(1); eq(dlg && dlg.id, EG_FLOW.half, 'control: standing, it plays');
      let n = 0; dlg.then = () => n++; restart(); eq(dlg, null, 'closed by the retry'); ok(Q('#dialog').hidden && !paused, 'box shut, game on'); eq(n, 0, 'the follow-up is dropped'); }
    finally { done(); }
  });
  test('Tab opens the bag only while playing; on the title, pause, settings, death and ending screens the key is left to the browser', () => {
    const tab = () => { const e = new KeyboardEvent('keydown', { code: 'Tab', bubbles: true, cancelable: true }); window.dispatchEvent(e); const r = (e.defaultPrevented ? 'taken' : 'free') + (shown('#inv') ? '+bag' : ''); if (shown('#inv')) toggleInv(); return r; };
    try { fresh(); eq(tab(), 'taken+bag', 'control: playing'); togglePause(true); eq(tab(), 'free', 'pause'); openSub('settings', 'pause'); eq(tab(), 'free', 'settings'); backSub('settings'); togglePause(false);
      hurtPlayer(1e9, '測試'); eq(tab(), 'free', 'down'); fresh(); EG.pause(true, 'test'); eq(tab(), 'free', 'held by an extension'); EG.pause(false, 'test'); story.on = true; story.t0 = time; showEnding(); eq(tab(), 'free', 'ending'); done(); goTitle(); eq(tab(), 'free', 'title'); }
    finally { EG.pause(false, 'test'); done(); Q('#intro').hidden = true; titleMode(false); }
  });
  test('the wave of free play does not make story monsters hit harder', () => {
    try { fresh(); wave = 10; startStory(0); while (dlg) endDialog(); const e = still(mon('spider', 0, 0)); e.T.dmg = 6; e.pos.set(player.pos.x + .9, 0, player.pos.z); e.atk = 0; for (const o of enemies) if (o !== e) o.alive = false; const h = player.hp; logic(1 / 60); near(h - player.hp, 6, .1, 'one bite'); } finally { done(); }
  });
  test('the ending counts terrain kills over the whole run; terrainKills itself still starts over with every reset', () => {
    try { startStory(0); while (dlg) endDialog(); const kill = (n, kind) => { for (let k = 0; k < n; k++) dealDamage(mon('spider', 5, 5, 1), 1e6, kind); };
      const k0 = player.kills; eq(k0, 0, 'a new run'); kill(8, 'terrain'); kill(2, 'fire'); eq(terrainKills, 8, 'so far'); hurtPlayer(1e9, '測試'); restart(); eq(terrainKills, 0, 'the engine counter starts over'); kill(1, 'terrain'); kill(1, 'fire');
      showEnding(); ok(/擊倒 12 隻・地形擊殺 9（75%）/.test(Q('#endSub').textContent), Q('#endSub').textContent); startStory(0); while (dlg) endDialog(); kill(1, 'terrain'); showEnding(); ok(/擊倒 1 隻・地形擊殺 1（100%）/.test(Q('#endSub').textContent), 'a new run counts from 0: ' + Q('#endSub').textContent); }
    finally { done(); }
  });

  test('the words at half health open: the same frame does not hurt any more; after them the fight goes on', () => {
    try { const b = boss(); b.T = Object.assign({}, b.T, { dmg: 50 }); player.hp = 10; b.hp = b.maxhp * .49; b.atk = 0; b.shockT = 99; b.pos.set(player.pos.x, 0, player.pos.z - b.radius - .6); logic(1 / 60);
      eq(dlg && dlg.id, EG_FLOW.half, 'setup: the words are open'); ok(player.alive && player.hp >= 10, 'still standing'); while (dlg) endDialog(); b.atk = 0; logic(1 / 60); ok(!player.alive, 'control: the next bite counts'); } finally { done(); }
  });
  test('lava while nothing hurts is not saved up for the next act', () => {
    try { act(0); igniteTower(TOWERS[0]); player.tacc = 2; for (const e of enemies) e.alive = false; const c = cellOf(player.pos.x, player.pos.z); TT[c] = TER.LAVA; updatePlayer(1 / 60); eq(player.tacc, 0, 'nothing saved'); story.phase = 'fight'; TT[c] = TER.LAVA; updatePlayer(1 / 60); ok(player.tacc > 0 && player.tacc < 1, 'control: counts from zero in the fight'); } finally { done(); }
  });
  test('minions swept away when the boss falls are not terrain kills, even if terrain hurt them last; a boss wave breaks nothing any more', () => {
    try { const b = boss(), m = mon('spider', 20, 20, 50); m.T = Object.assign({}, m.T, { speed: 0, dmg: 0 }); dealDamage(m, 1, 'terrain'); eq(m.lastKind, 'terrain', 'setup'); const tk = story.tk || 0, t0 = terrainKills, k0 = player.kills;
      const p = props.find((q) => q.kind === 'tomb' && q.state === 'up'); p.hp = 1e3; b.shockT = 0; step(1); const s = shocks[0]; ok(!!s, 'setup: a wave'); s.t = .3; s.x = p.x - (1 + 13 * .3 / 1.5); s.z = p.z; updateShocks(1e-6); eq(p.hp, 997, 'control: the wave front hits the stone');
      killEnemy(b); updateShocks(1e-6); eq(p.hp, 997, 'not after the fall'); eq(shocks.length, 0, 'gone'); step(100); ok(!m.alive, 'swept away'); eq(player.kills, k0 + 2, 'both counted as kills'); eq(story.tk || 0, tk, 'not as terrain kills'); eq(terrainKills, t0, 'nor in terrainKills'); } finally { done(); }
  });

  // ---------------------------------------------------------------- 18. small states that outlived their moment (DEVLOG section 11)
  const rec1 = (id) => ({ id, n: 1, mul: 1 }), frame = () => { const r = window.requestAnimationFrame; window.requestAnimationFrame = () => 0; try { loop(); } finally { window.requestAnimationFrame = r; } };   // one turn of the page's own loop
  test('a spell aimed at the feet flies the way the mage faces: closer than the hand, on the mage, and just past the hand', () => {
    for (const id of ['fire', 'bolt']) for (const [x, z] of [[.3, 0], [0, 0], [.55, 0], [.8, .1], [1.5, 0]]) { fresh(); player.face = Math.PI / 2; releaseCast({ id, target: V(x, z), k: rec1(id) }); const v = projs.map((p) => p.vel);
      ok(v.length > 0 && v.every((q) => q.x > .8 * Math.hypot(q.x, q.z) && Math.hypot(q.x, q.z) > 1), id + ' at ' + [x, z] + ': ' + v.map((q) => [q.x.toFixed(2), q.z.toFixed(2)])); near(projs[0].pos.x, .6, .01, 'leaves from the hand'); }
    fresh(); player.face = 0; releaseCast({ id: 'bolt', target: V(6, 8), k: rec1('bolt') }); const q = projs[0].vel; near(q.x / q.z, .75, 1e-9, 'far away: straight along the line from the mage to the target'); fresh();
  }, 'demo');
  test('the hit flash of the killing blow runs out while the monster is dying', () => {
    fresh(); const e = mon('lizard', 5, 5, 1); dealDamage(e, 1, 'fire'); logic(1 / 60); ok(e.mats.some((m) => m.emissive.r > m.userData.e0.r + .5), 'setup: lit by the hit'); dealDamage(e, 1e6, 'fire'); ok(e.flash > 0, 'the killing blow flashes');
    step(9); ok(e.dying > 0 && enemies.includes(e), 'still dying'); ok(e.flash <= 0, 'flash over: ' + e.flash); ok(e.mats.every((m) => m.emissive.equals(m.userData.e0)), 'its own colours'); step(40); ok(!enemies.includes(e), 'gone as before');
  }, 'demo');
  test('burnt to death by lava: no step, no cast, no healing in that frame', () => {
    const run = (hp) => { fresh(); TT[cellOf(0, 0)] = TER.LAVA; player.hp = hp; player.tacc = 3.999; lmb = true; keys[KB.right] = true; updatePlayer(1 / 60); lmb = false; keys[KB.right] = false; };
    run(1000); ok(player.alive && player.hp < 1000 && player.pos.x > 0 && player.cast && cds.fire > 0, 'control: alive, the mage burns, walks and casts'); run(1); ok(!player.alive, 'dead'); eq(player.hp, 0, 'health'); eq(player.pos.x, 0, 'no step'); eq(cds.fire, 0, 'no cast'); eq(player.cast, null, 'nothing in hand'); fresh();
  }, 'demo');
  test('the step after a dialogue waits while EG.pause holds the game, runs once it is released, and is dropped by a retry or the title', () => {
    let n = 0; const hold = () => EG.pause(true, 'test'), play = () => { playDialog(EG_FLOW.down, () => n++); endDialog(); };
    try { fresh(); play(); eq(n, 1, 'nobody holds: at once, as before'); EG.on('dialogEnd', hold); play(); eq(n, 1, 'held'); frame(); eq(n, 1, 'still held a frame later'); EG.pause(false, 'test'); eq(n, 1, 'not inside the release'); frame(); eq(n, 2, 'the next frame'); frame(); eq(n, 2, 'only once');
      for (const drop of [clearWorld, goTitle]) { fresh(); n = 0; play(); drop(); EG.pause(false, 'test'); running = true; frame(); eq(n, 0, 'dropped'); } }
    finally { EG.off('dialogEnd', hold); EG.pause(false, 'test'); done(); Q('#intro').hidden = true; titleMode(false); }
  }, 'demo');
  for (const [way, go] of [['a retry right after a hit', () => restart()], ['pausing right after a hit, the title and a new game', () => { togglePause(true); goTitle(); startStory(0); }]])
    test(way + ' takes the red rim away and starts no hurt pose', () => {
      const red = () => /0?\.55\)/.test(Q('#vig').style.boxShadow);
      try { act(0); hurtPlayer(1, '測試'); ok(red(), 'setup: red'); go(); while (dlg) endDialog(); ok(!red(), 'gone at once'); eq(player.hurtT, 0, 'no hurt pose'); player.maxhp = player.hp = 1e6; step(30); ok(!red(), 'and stays away'); hurtPlayer(1, '測試'); ok(red(), 'the next hit shows it again'); step(20); ok(!red(), 'which fades as before'); }
      finally { done(); Q('#intro').hidden = true; titleMode(false); }
    }, 'demo');
  test('a terrain chain that starts over takes the old ×N away at once', () => {
    fresh(); const e = mon('spider', 9, 9); onTerrainKill(e); onTerrainKill(e); ok(shown('#chainTag'), 'setup: ×2'); time += 1.3; onTerrainKill(e); eq(chainN, 1, 'starts over'); ok(!shown('#chainTag'), 'tag gone'); onTerrainKill(e); ok(shown('#chainTag') && /2/.test(Q('#chainTag').textContent), '×2 again'); fresh();
  }, 'demo');
  test('continue when the save is gone or broken: stays on the title, says so, offers no continue; no new game', () => {
    let started = 0; const f = () => started++; EG.on('newGame', f); EG.on('continueGame', f);
    try { for (const bad of [null, '{oops', '{"v":1,"act":99}']) { fresh(); writeSave(1); goTitle(); ok(shown('#goContinue'), 'setup: offered'); if (bad === null) localStorage.removeItem(SAVE_KEY); else localStorage.setItem(SAVE_KEY, bad); Q('#msg').textContent = ''; Q('#goContinue').focus(); Q('#goContinue').onclick();
        eq(started, 0, 'nothing started'); ok(!running && shown('#intro') && !shown('#goContinue'), 'title without continue'); ok(/存檔/.test(Q('#msg').textContent) && Q('#msg').style.opacity === '1', 'a note'); ok(+getComputedStyle(Q('#msg')).zIndex > +getComputedStyle(Q('#intro')).zIndex, 'above the title screen'); eq(document.activeElement && document.activeElement.id, 'goStory', 'the keyboard goes on from new game'); } }
    finally { EG.off('newGame', f); EG.off('continueGame', f); done(); Q('#intro').hidden = true; titleMode(false); }
  }, 'demo');
  test('settings: each saved field is checked against its own range; a bad one takes the default, the good ones stay', async () => {
    const key = EG_KEY('eg-settings'), was = localStorage.getItem(key), src = (await (await fetch('kit/systems.js')).text()).split('\n').find((l) => l.startsWith('try{const s=JSON.parse(localStorage.getItem(EG_KEY('));
    const load = (json) => { localStorage.setItem(key, json); const o = Object.assign({}, SET_DEFAULT); new Function('SET', src)(o); return o; }, D = SET_DEFAULT;
    try { const a = load('{"master":1e400,"music":100,"sfx":0.25,"voice":-1,"bright":9,"subSize":1.6,"particles":"ultra","fx":"low","reduceShake":true,"lootShapes":0}');
      eq(JSON.stringify(a), JSON.stringify(Object.assign({}, D, { sfx: .25, subSize: 1.6, fx: 'low', reduceShake: true })), 'bad ones default, good ones kept'); const g = { fx: 'low', bright: 2.5, master: 0, music: 1, sfx: 0, voice: .05, particles: 'mid', reduceShake: true, subSize: .8, lootShapes: false };
      eq(JSON.stringify(load(JSON.stringify(g))), JSON.stringify(g), 'every value the sliders can give is kept'); }
    finally { if (was === null) localStorage.removeItem(key); else localStorage.setItem(key, was); }
  }, 'demo');

  // ---------------------------------------------------------------- 5. sound routes
  // record every connect() made while fn runs: which node feeds which, and the gain each gain node starts at
  const wires = (fn) => { const P = AudioNode.prototype, c0 = P.connect, L = []; P.connect = function (d, ...a) { L.push([this, d]); return c0.call(this, d, ...a); };
    try { fn(); } finally { P.connect = c0; } return L; };
  const routeOf = (L) => { const B = ['warn', 'ui', 'fx'].map((r) => EG.sfxBus(r)); return [...new Set(L.filter(([, d]) => B.includes(d) || d === sfxBus).map(([, d]) => d === sfxBus ? 'direct' : ['warn', 'ui', 'fx'][B.indexOf(d)]))].join('+'); };
  test('sound routes: three gain-1 routes feed the sound-effect bus; every engine sound goes through one of them (pick: ui, the rest: fx)', () => {
    initAudio(); ok(AC && sfxBus, 'audio on'); soundOn = true;
    for (const r of ['warn', 'ui', 'fx']) { const b = EG.sfxBus(r); eq(b.gain.value, 1, r + ' gain 1'); }
    const L0 = wires(() => EG.sfxBus('fx')); eq(L0.length, 0, 'the routes are built once');
    const got = {}; for (const k of ['cast', 'whoosh', 'boom', 'zap', 'pick', 'hurt', 'blood']) { lastBoom = -1; got[k] = routeOf(wires(() => k === 'boom' ? sfx.boom(1) : sfx[k]())); }
    eq(JSON.stringify(got), JSON.stringify({ cast: 'fx', whoosh: 'fx', boom: 'fx', zap: 'fx', pick: 'ui', hurt: 'fx', blood: 'fx' }), 'route per engine sound');
    eq(routeOf(wires(() => EG.sound('warn', () => tone(440, 440, 0.1, 'sine', 0.1)))), 'warn', 'EG.sound routes a direct tone'); eq(egRt, 'fx', 'and the route is back to fx');
    const gains = []; const G0 = AC.createGain; AC.createGain = function () { const g = G0.call(this); gains.push(g); return g; };
    const AP = AudioParam.prototype, sv = AP.setValueAtTime, vals = new Map(); AP.setValueAtTime = function (v, t) { if (!vals.has(this)) vals.set(this, v); return sv.call(this, v, t); };
    try { tone(500, 500, 0.1, 'sine', 0.123); } finally { AC.createGain = G0; AP.setValueAtTime = sv; } eq(vals.get(gains[0].gain), 0.123, 'a tone keeps its own volume (its gain starts at 0.123)');
  });
  test('sound routes: EG.sfxRoute moves a sound to another route, EG.sfxVolume changes one route only; bad values are refused', () => {
    initAudio(); soundOn = true;
    try { ok(EG.sfxRoute('hurt', 'warn'), 'hurt -> warn'); eq(routeOf(wires(() => sfx.hurt())), 'warn', 'hurt now on warn'); eq(EG.sfxRoutes().hurt, 'warn', 'listed');
      ok(EG.sfxVolume('fx', 0.25), 'fx volume'); eq(+EG.sfxBus('fx').gain.value.toFixed(3), 0.25, 'fx at 0.25'); eq(EG.sfxBus('warn').gain.value, 1, 'warn untouched'); eq(EG.sfxBus('ui').gain.value, 1, 'ui untouched');
      ok(!EG.sfxRoute('hurt', 'loud') && !EG.sfxVolume('ui', -1) && !EG.sfxVolume('nope', 1), 'refused'); }
    finally { EG.sfxRoute('hurt', 'fx'); EG.sfxVolume('fx', 1); }
  });

  test('the chain tag is shown for as long as the chain can go on, 1.2 s', () => {
    try { fresh(); const e = mon('spider', 9, 9); onTerrainKill(e); onTerrainKill(e); time += 1.15; updateTerrain(1e-6); ok(shown('#chainTag'), 'still counting'); onTerrainKill(e); eq(chainN, 3, 'and it does go on'); time += 1.25; updateTerrain(1e-6); ok(!shown('#chainTag'), 'gone'); onTerrainKill(e); eq(chainN, 1, 'starts over'); } finally { fresh(); }
  }, 'demo');
  test('terrain finishes a boss that has less health left than one portion of terrain damage', () => {
    try { const b = boss(); TT[cellOf(b.pos.x, b.pos.z)] = TER.FIRE; const m = TP[TER.FIRE].ed * 2; b.hp = 5; b.tacc = 0; terrainEffects(b, 4 / m); ok(b.alive, 'setup: 4 of 5'); terrainEffects(b, 1.5 / m); ok(!b.alive, 'down at 5.5 of 5');
      const c = boss(); TT[cellOf(c.pos.x, c.pos.z)] = TER.FIRE; c.tacc = 0; const h = c.hp; terrainEffects(c, 11 / m); eq(c.hp, h, 'a healthy one: nothing below 12'); terrainEffects(c, 2 / m); near(h - c.hp, 13, .01, 'then the whole portion'); } finally { done(); }
  }, 'demo');
  // rock tiles: a square grid patch of radius R around (0, 0) on bare soil
  const rock = (R, T = TER.OBSID) => { TT.fill(TER.SOIL); for (let i = 0; i < GN * GN; i++) { const c = cellCenter(i); if (Math.hypot(c.x, c.z) <= R) TT[i] = T; } };
  const inRock = (p) => TP[tileAt(p.x, p.z)].solid;
  test('rock that hardens around someone lets them out: standing or walking, any patch size, body and frame rate; one way at a time, no jump', () => {
    try { for (const R of [.8, 1.5, 2.5, 3.5, 6]) for (const r of [.35, .45, .8]) { rock(R); for (let k = 0; k < 60; k++) { const t = k * 2.399, d = R * .9 * Math.sqrt((k + .5) / 60), s = { x: Math.cos(t) * d, z: Math.sin(t) * d }; if (!inRock(s)) continue;
        let p = { ...s }, n = 0; while (inRock(p) && n++ < 60) { const q = { ...p }; solidPush(p, r); ok(Math.hypot(p.x - q.x, p.z - q.z) <= 1 + 1e-9, 'a metre at most'); } ok(n <= 2 * R + 2, 'standing, R ' + R + ' r ' + r + ': ' + n + ' steps');
        for (let j = 0; j < 30; j++) solidPush(p, r); ok(!inRock(p) && Math.hypot(p.x, p.z) < R + 2.5, 'stays out, next to the patch');
        for (const dt of [1 / 60, 1 / 30, 1 / 20]) for (const a of [0, 1, 2.2, 3.9, 5.1]) { p = { ...s }; let i = 0; for (; i < 60 && inRock(p); i++) { p.x += Math.cos(a) * 6.2 * dt; p.z += Math.sin(a) * 6.2 * dt; solidPush(p, r); } ok(i < 60, 'walking ' + a + ' at ' + 1 / dt + ' fps, R ' + R); } } } }
    finally { resetTerrain(); fresh(); }
  }, 'demo');
  test('a rock wall holds: walking into it never comes out on the other side, also at 20 fps and at an angle; a body that touches a tile is still pushed clear', () => {
    try { TT.fill(TER.SOIL); for (let z = -12; z < 12; z++) TT[cellOf(3.5, z + .5)] = TER.OBSID;
      for (const dt of [1 / 60, 1 / 20]) for (const a of [0, .5, -.9, 1.3]) for (const r of [.35, .45, .8]) { const p = { x: 0, z: .3 }; let far = 0; for (let i = 0; i * dt < 1.4; i++) { p.x += Math.cos(a) * 6.2 * dt; p.z += Math.sin(a) * 6.2 * dt; solidPush(p, r); far = Math.max(far, p.x); } ok(far <= 3 - r + 1e-9, 'angle ' + a + ': ' + far); }
      // speed gear on paving at 20 fps: 6.2 x 1.6 x 1.1 x .05 = .55 m a frame, and beyond
      for (const s of [.45, .5, .546, .6, .7, .8]) for (const a of [0, .3, -.6]) for (const r of [.35, .45]) { const p = { x: 0, z: .3 }; let far = 0; for (let i = 0; i < 60; i++) { p.x += Math.cos(a) * s; if (i < 14) p.z += Math.sin(a) * s; solidPush(p, r); far = Math.max(far, p.x); } ok(far <= 3 - r + 1e-9, s + ' m a frame, angle ' + a + ': ' + far); }
      const e = { x: 4, z: .5 }; solidPush(e, .4); solidPush(e, .4); near(e.x, 4.4, 1e-5, 'exactly on the edge of a tile: pushed clear'); near(e.z, .5, 1e-5, 'straight'); }
    finally { resetTerrain(); fresh(); }
  }, 'demo');
  test('blink sees the same rock as before: a spot is taken when its tile or a tile within reach is rock, also exactly on an edge', () => {
    try { rock(2.5); let n = 0; for (let x = -4; x <= 4; x += .125) for (let z = -4; z <= 4; z += .125) { let want = false; for (let i = 0; i < GN * GN; i++) if (TP[TT[i]].solid) { const c = cellCenter(i); if (Math.hypot(Math.max(0, Math.abs(x - c.x) - .5), Math.max(0, Math.abs(z - c.z) - .5)) < .4) { want = true; break; } }
        const p = { x, z }; solidPush(p, .4); eq(p.x !== x || p.z !== z, want, 'at ' + x + ', ' + z); n += want; } ok(n > 1000, 'spots in rock: ' + n); }
    finally { resetTerrain(); fresh(); }
  }, 'demo');

  // ---------------------------------------------------------------- 19. keyboard and touch (enableTouch stays on, so these run last)
  test('Space belongs to the page while nobody plays (check boxes, menu buttons); in play, in a dialogue and on the result screen the game keeps it', () => {
    const space = () => { const e = new KeyboardEvent('keydown', { code: 'Space', key: ' ', bubbles: true, cancelable: true }); (document.activeElement || document.body).dispatchEvent(e); dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); return e.defaultPrevented; };
    try {
      fresh(); ok(space(), 'in play: kept'); togglePause(true); ok(!space(), 'pause menu: free'); openSub('settings', 'pause'); Q('#sShake').focus(); ok(!space(), 'check box in the settings: free'); backSub('settings'); togglePause(false); ok(space(), 'back in play: kept');
      playDialog(EG_FLOW.half, null); const i0 = dlg.i; ok(space(), 'dialogue: kept'); space(); ok(!dlg || dlg.i > i0, 'and it turns the page'); while (dlg) endDialog();
      let next = 0; showResult(0, () => next++); ok(space(), 'result: kept'); eq(next, 1, 'and it goes on');
      fresh(); player.alive = false; ok(!space(), 'fallen: free'); fresh(); goTitle(); ok(!space(), 'title: free');
    } finally { fresh(); Q('#intro').hidden = true; titleMode(false); }
  }, 'demo');
  const touch = (el, type, id, x, y) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { changedTouches: [{ identifier: id, clientX: x, clientY: y }] }));
  test('joystick: a window that loses focus lets go of the finger, so the next touch steers again', () => {
    fresh(); EGControls.enableTouch(); const z = Q('#touchZone'), m = () => ['up', 'down', 'left', 'right'].filter((n) => keys[KB[n]]).join();
    try { touch(z, 'touchstart', 1, 100, 200); touch(z, 'touchmove', 1, 100, 150); eq(m(), 'up', 'setup: walking'); dispatchEvent(new Event('blur')); eq(m(), '', 'stopped'); eq(Q('#joyBase').style.display, 'none', 'stick put away');
      touch(z, 'touchmove', 1, 100, 150); eq(m(), '', 'the old finger steers no more'); touch(z, 'touchstart', 2, 100, 200); touch(z, 'touchmove', 2, 150, 200); eq(m(), 'right', 'a new touch does'); }
    finally { EGControls.joyEnd(); }
  }, 'demo');
  test('fireball tile: a tap shorter than a frame casts once; a tap during another spell waits its turn, once; holding keeps firing', () => {
    EGControls.enableTouch(); const el = Q('.sk[data-s=fire]'), tap = () => { touch(el, 'touchstart', 5, 1, 1); touch(el, 'touchend', 5, 1, 1); }; let n = 0; const f = (id) => { if (id === 'fire') n++; }; EG.on('cast', f);
    try { fresh(); tap(); eq(n, 1, 'cast'); ok(!lmb, 'finger up'); step(90); eq(n, 1, 'and only once');
      fresh(); n = 0; touch(el, 'touchstart', 5, 1, 1); step(3); touch(el, 'touchend', 5, 1, 1); step(90); eq(n, 1, 'a slower tap: once too');
      fresh(); n = 0; tryCast('meteor'); step(2); tap(); eq(n, 0, 'not yet'); step(120); eq(n, 1, 'after the other spell, once');
      fresh(); n = 0; tap(); step(2); tap(); tap(); step(90); ok(n <= 2, 'three quick taps never give more than two: ' + n);
      fresh(); n = 0; touch(el, 'touchstart', 5, 1, 1); step(120); touch(el, 'touchend', 5, 1, 1); const held = n; step(60); ok(held >= 4 && held <= 6, 'held for 2 s: ' + held); eq(n, held, 'stops with the finger'); }
    finally { EG.off('cast', f); lmb = false; fresh(); }
  }, 'demo');
  test('a spell that cannot be ready when the running cast ends does not take the place of the one that waits', () => {
    EGControls.enableTouch(); const el = Q('.sk[data-s=fire]'), tap = () => { touch(el, 'touchstart', 5, 1, 1); touch(el, 'touchend', 5, 1, 1); }, L = [], f = (id) => L.push(id); EG.on('cast', f);
    try { fresh(); tap(); step(2); tryCast('bolt'); step(2); tap(); step(90); eq(L.join(), 'fire,bolt', 'the orb that waited comes'); 
      fresh(); L.length = 0; tryCast('meteor'); step(2); tryCast('bolt'); step(2); tap(); step(120); eq(L.join(), 'meteor,fire', 'one that is ready does take its place: the last wish counts');
      fresh(); L.length = 0; cds.bolt = .3; tryCast('meteor'); step(2); tryCast('bolt'); step(120); eq(L.join(), 'meteor,bolt', 'one that gets ready in time may wait'); }
    finally { EG.off('cast', f); lmb = false; fresh(); }
  }, 'demo');

  for (const [name, fn] of tests) {
    try { await fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, err: e instanceof AssertError ? e.message : String(e && e.stack || e) }); }
  }
  try { fresh(); } catch (e) {}
  return results;
};
