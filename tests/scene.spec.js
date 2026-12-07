// Scene switch tests (EG.enterScene / EG.leaveScene / EG.scene, kit/world.js and the hooks in story.js, combat.js, blink.js,
// sprites.js, look.js, spellkit.js). Injected into a page; game time is advanced by calling the engine's own logic()/visuals().
//   __runScene('demo')      the demo page (no optional modules)
//   __runScene('look')      the test CONTENT.look with the test atlases (pixel tiles, prop sprites, decorations, tower halos)
//   __runScene('spellkit')  the test CONTENT.spellkit (cells that return to their old type after a timed state)
window.__runScene = async (mode) => {
  const tests = [], results = [];
  const test = (name, fn, only) => { if (!only || only.includes(mode)) tests.push([name, fn]); };
  class AssertError extends Error {}
  const ok = (c, m) => { if (!c) throw new AssertError(m || 'expected truthy'); };
  const eq = (a, b, m) => { if (a !== b) throw new AssertError(`${m || 'eq'}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); };
  const near = (a, b, tol, m) => { if (!(Math.abs(a - b) <= tol)) throw new AssertError(`${m || 'near'}: expected ${b}±${tol}, got ${a}`); };
  const step = (n, dt = 1 / 60) => { for (let k = 0; k < n; k++) { time += dt; shared.uTime.value = time; logic(dt); visuals(dt); } };
  const fresh = () => {
    while (dlg) endDialog();
    for (const k in keys) keys[k] = false; lmb = false;
    clearWorld(); resetTerrain(); running = true; paused = false; waveTimer = 1e9;   // no free-play wave in the middle of a test (DEVLOG #155)
    Object.assign(story, { on: false, phase: 'idle', act: 0, unlocked: new Set(['fire', 'bolt', 'meteor', 'blood']), tier: { fire: 1 }, seen: new Set(), boss: null });
    player.pos.set(0, 0, 0); player.maxhp = player.hp = 1e6; player.alive = true; player.cast = null; player.face = 0;
    for (const T of TOWERS) { T.lit = false; T.acc = {}; T.beam.visible = false; }
    for (const k in cds) cds[k] = 0; for (const id of MENUS) document.querySelector('#' + id).hidden = true; syncMenu();
    EG.resetSpellParams(); EG.seed(null); EG.reduceFlashing(false); camSnap = true; step(2);
  };
  const hashT = () => { let h = 0; for (let i = 0; i < TT.length; i++) h = (h * 31 + TT[i]) >>> 0; for (let i = 0; i < TM.length; i++) h = (h * 31 + Math.round(TM[i] * 1000)) >>> 0; return h; };
  const count = (t) => { let n = 0; for (let i = 0; i < TT.length; i++) if (TT[i] === t) n++; return n; };
  const tile = (x, z) => TT[cellOf(x, z)];
  const field = () => JSON.stringify({ t: hashT(), obs: obstacles.map((o) => o.r), props: props.map((p) => [p.g ? p.g.visible : null, !!p.off, p.state, p.hp]),
    fence: [fencePosts.visible, fenceRails.visible], deco: decoG.visible, towers: TOWERS.map((T) => [T.beam.parent.visible, T.beam.visible, !!T.off]) });
  const dummy = (type, x, z, hp = 1e5) => { spawnEnemy(type, x, z, 1); const e = enemies[enemies.length - 1]; e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); e.hp = e.maxhp = hp; e.pos.set(x, e.pos.y, z); return e; };
  const warns = () => { const w = []; const c0 = console.warn; console.warn = (...a) => w.push(a.join(' ')); return { w, done: () => { console.warn = c0; } }; };
  const ROOM = { name: 'trial', shape: 'circle', r: 10, floor: 'GRASS', paint: [{ t: 'WISP', x: 4, z: 0, r: 1.2 }, { t: 'WATER', x0: -6, z0: -2, x1: -4, z1: 2 }, { t: 'BONE', at: [[0, -7]] }], spawn: [0, 5] };
  const inRoom = (x, z) => Math.hypot(x, z) <= ROOM.r;

  // ---------------------------------------------------------------- the field without a scene
  test('without a scene: EG.scene() is null, the arena edge is still the 42.5 m circle, projectiles still fly to 44 m', () => {
    fresh(); eq(EG.scene(), null, 'no scene'); eq(egSc, null, 'egSc');
    const p = { x: 60, z: 0 }; egBound(p, 0.4); near(p.x, 42.5, 1e-9, 'circle edge ignores the radius as before');
    ok(egInside(0, 43.9, 1.5) && !egInside(0, 44.1, 1.5), 'projectile limit at 44 m'); eq(count(TER.VOID), 0, 'no outside cells on the field');
    ok(['sceneEnter', 'sceneLeave'].every((n) => EG.events.includes(n)), 'scene events listed');
  });
  // ---------------------------------------------------------------- entering
  test('enterScene lays the room into the grid: floor, painted cells, everything else becomes the outside type', () => {
    fresh(); const got = []; const f = (n) => got.push(n); EG.on('sceneEnter', f);
    ok(EG.enterScene(ROOM), 'entered'); EG.off('sceneEnter', f); eq(got.join(), 'trial', 'sceneEnter with the name');
    const s = EG.scene(); eq(s.name, 'trial', 'name'); eq(s.shape, 'circle', 'shape');
    let inside = 0, wrong = 0; for (let i = 0; i < TT.length; i++) { const c = cellCenter(i), I = inRoom(c.x, c.z); if (I) inside++; if (I === (TT[i] === TER.VOID)) wrong++; }
    eq(wrong, 0, 'outside cells exactly those outside the circle'); eq(s.cells, inside, 'cell count'); ok(inside > 290 && inside < 340, 'about pi*10^2 cells: ' + inside);
    eq(tile(4.5, 0.5), TER.WISP, 'disc paint'); eq(tile(-5.5, 0.5), TER.WATER, 'rectangle paint'); eq(tile(0.5, -6.5), TER.BONE, 'single cell paint'); eq(tile(0.5, 8.5), TER.GRASS, 'floor');
    near(player.pos.x, 0, 1e-9, 'spawn x'); near(player.pos.z, 5, 1e-9, 'spawn z');
  });
  test('the field is put away: props, fences, ground lights and towers hidden and not blocking; monsters cleared without counting kills', () => {
    fresh(); TOWERS[1].lit = true; TOWERS[2].beam.visible = true; dummy('spider', 3, 3); dummy('ghost', -3, 3); const k0 = player.kills;
    EG.enterScene(ROOM); step(3);
    ok(props.every((p) => p.off), 'every prop off'); ok(props.filter((p) => p.g).every((p) => !p.g.visible), 'prop meshes hidden');
    ok(!fencePosts.visible && !fenceRails.visible && !decoG.visible, 'fences and ground lights hidden');
    ok(TOWERS.every((T) => T.off && !T.beam.parent.visible && !T.beam.visible && T.light.intensity === 0), 'towers hidden and dark (also the lit one)');
    ok(obstacles.every((o) => !o.r), 'no obstacle blocks'); eq(enemies.length, 0, 'monsters gone'); eq(player.kills, k0, 'not counted as kills');
  });
  test('the room edge holds the mage, walkers and floaters (circle), and walls are solid cells', () => {
    fresh(); EG.enterScene(ROOM);
    const p = new THREE.Vector3(30, 0, 0); pushOut(p, 0.4); ok(Math.hypot(p.x, p.z) <= ROOM.r - 0.4 + 1e-6, 'pushOut keeps a point inside: ' + p.x);
    const w = dummy('spider', 0, 0), g = dummy('ghost', 0, 0); w.pos.set(25, 0, 0); g.pos.set(0, 0, -25); step(2);
    ok(inRoom(w.pos.x, w.pos.z) && inRoom(g.pos.x, g.pos.z), 'walker and floater pulled back in: ' + [w.pos.x, g.pos.z]);
    ok(TP[TER.VOID].solid, 'outside cells are solid'); keys[KB.right] = true; step(240); keys[KB.right] = false; ok(Math.hypot(player.pos.x, player.pos.z) <= ROOM.r, 'walking right for 4 s stops at the edge: ' + player.pos.x.toFixed(2));
  });
  test('outside cells never change: spells, explosions, the cellular automaton and setT leave them alone', () => {
    fresh(); EG.enterScene(ROOM); const i = cellOf(15.5, 0.5); eq(TT[i], TER.VOID, 'outside');
    for (const el of ['fire', 'bolt', 'meteor', 'crater', 'blood']) applyEl(i, el); setT(i, TER.LAVA, 9); terrainBlast(new THREE.Vector3(15.5, 0, 0.5), 3, 'meteor'); meteorTerrain(new THREE.Vector3(15.5, 0, 0.5), 3);
    step(60); eq(TT[i], TER.VOID, 'still outside'); eq(count(TER.VOID) + EG.scene().cells, GN * GN, 'outside count unchanged');
  });
  test('terrain works inside: a fireball on the wisp graves sets them off, the blast is a terrain kill', () => {
    fresh(); EG.seed(7); EG.enterScene(ROOM); player.pos.set(0, 0, 0); const e = dummy('spider', 4.5, 0.5, 120), t0 = terrainKills;
    spawnFireball(new THREE.Vector3(0, 1, 0.5), new THREE.Vector3(1, 0, 0)); step(180);
    ok(!e.alive, 'killed'); ok(terrainKills > t0, 'terrain kill counted'); eq(count(TER.WISP), 0, 'every grave went off'); EG.seed(null);
  });
  test('projectiles stop at the room edge (1.5 m past it), not at 44 m', () => {
    fresh(); EG.enterScene(ROOM); player.pos.set(0, 0, 0); spawnFireball(new THREE.Vector3(0, 1, 0), new THREE.Vector3(1, 0, 0)); const p = projs[projs.length - 1];
    let far = 0; for (let k = 0; k < 120 && !p.dead; k++) { far = Math.max(far, p.pos.x); step(1); } ok(p.dead, 'gone'); ok(far <= ROOM.r + 1.6, 'never past the edge: ' + far.toFixed(2));
  });
  // ---------------------------------------------------------------- leaving
  test('leaveScene puts everything back: terrain and timers, obstacles, props, towers, loot, the mage at the entry point', () => {
    fresh(); TOWERS[0].lit = true; TOWERS[3].beam.visible = true; step(2); const tomb = props.find((p) => p.kind === 'tomb');
    dropLoot(new THREE.Vector3(2, 0, 2)); const L = loots[loots.length - 1], nl = loots.length;
    const before = field(), l0 = TOWERS[0].light.intensity; player.pos.set(7, 0, -3);
    ok(EG.enterScene(ROOM), 'in'); ok(!L.g.visible && L.el.style.display === 'none' && loots.length === 0, 'loot put away');
    for (let k = 0; k < 4; k++) applyEl(cellOf(4.5, 0.5), 'fire'); step(100);
    const got = []; const f = (n) => got.push(n); EG.on('sceneLeave', f); ok(EG.leaveScene(), 'out'); EG.off('sceneLeave', f);
    eq(got.join(), 'trial', 'sceneLeave with the name'); eq(EG.scene(), null, 'no scene'); eq(field(), before, 'terrain, obstacles, props, fences, towers as before');
    ok(loots.length === nl && L.g.visible && L.el.style.display === '', 'loot back'); near(player.pos.x, 7, 1e-9, 'back x'); near(player.pos.z, -3, 1e-9, 'back z');
    step(2); ok(TOWERS[0].light.intensity > 0 && l0 > 0, 'lit tower shines again'); ok(!tomb.off, 'tomb back on');
    eq(EG.leaveScene(), false, 'leaving twice does nothing');
  });
  test('back: [x, z] puts the mage there on leaving; enemies of the room are cleared', () => {
    fresh(); EG.enterScene(Object.assign({}, ROOM, { back: [-20, 4] })); dummy('lizard', 2, 2); EG.leaveScene();
    near(player.pos.x, -20, 1e-9, 'x'); near(player.pos.z, 4, 1e-9, 'z'); eq(enemies.length, 0, 'no monster carried out');
  });
  test('story timers survive the switch, timers of a spell in flight do not', () => {
    fresh(); let story1 = 0, spell1 = 0; after(0.5, () => story1++); egCur = { id: 'meteor', n: 1, mul: 1 }; after(0.5, () => spell1++); egCur = null;
    EG.enterScene(ROOM); step(60); eq(story1, 1, 'story timer ran'); eq(spell1, 0, 'spell timer dropped');
  });
  test('switching from one scene to another returns to the first entry point; the field comes back unchanged', () => {
    fresh(); const before = field(); player.pos.set(-9, 0, 9);
    EG.enterScene(ROOM); ok(EG.enterScene({ name: 'b', shape: 'rect', w: 12, h: 8, floor: 'PAVE' }), 'second'); eq(EG.scene().name, 'b', 'now b');
    EG.leaveScene(); eq(field(), before, 'field unchanged'); near(player.pos.x, -9, 1e-9, 'x'); near(player.pos.z, 9, 1e-9, 'z');
  });
  test('clearWorld (death, restart, new game) leaves the scene and restores the field first', () => {
    fresh(); const before = field(); EG.enterScene(ROOM); clearWorld(); resetTerrain(); eq(EG.scene(), null, 'left'); eq(field(), before, 'field restored');
    ok(props.every((p) => !p.off), 'props on');
  });
  // ---------------------------------------------------------------- shapes and bad input
  test('rect: the box is the edge; rows: one cell per character, legend picks the terrain, a space or unknown character is outside', () => {
    fresh(); ok(EG.enterScene({ shape: 'rect', w: 20, h: 10, center: [5, 0] }), 'rect');
    const s = EG.scene(); eq(s.box.join(), '-5,-5,15,5', 'box'); const p = new THREE.Vector3(40, 0, 40); pushOut(p, 0.4); near(p.x, 14.6, 1e-9, 'x clamp'); near(p.z, 4.6, 1e-9, 'z clamp');
    eq(tile(-5.5, 0.5), TER.VOID, 'left of the box'); eq(tile(-4.5, 0.5), TER.SOIL, 'inside with default floor');
    const W = warns(); const r = EG.enterScene({ rows: ['ww..', ' .x.', '..b.'], legend: { w: 'WISP', '.': 'SOIL', b: 'BONE' } }); W.done(); ok(r, 'rows');
    eq(tile(-1.5, -1), TER.WISP, 'row 0 col 0'); eq(tile(-1.5, 0), TER.VOID, 'space'); eq(tile(0.5, 0), TER.VOID, 'unknown x'); eq(tile(0.5, 1), TER.BONE, 'row 2 col 2');
    eq(EG.scene().cells, 10, 'ten cells'); ok(W.w.some((m) => /legend has no "x"/.test(m)), 'warned about x');
  });
  test('a bad scene is refused with a warning and changes nothing', () => {
    fresh(); const before = field(), pos = [player.pos.x, player.pos.z];
    const W = warns(); const r = [EG.enterScene(null), EG.enterScene({ shape: 'hex' }), EG.enterScene({ r: 1 }), EG.enterScene({ floor: 'PLASMA' }), EG.enterScene({ rows: [5] }), EG.enterScene({ shape: 'rect', w: 10 }), EG.enterScene({ r: 5, center: [400, 400] })]; W.done();
    eq(r.join(), 'false,false,false,false,false,false,false', 'all refused'); eq(EG.scene(), null, 'no scene'); eq(field(), before, 'field untouched'); eq([player.pos.x, player.pos.z].join(), pos.join(), 'mage untouched');
    ok(W.w.length >= 7, 'a warning each: ' + W.w.length); const W2 = warns(); ok(EG.enterScene({ r: 5, colour: 'red', paint: [{ t: 'LAVA' }, { t: 'NOPE', at: [[0, 0]] }], spawn: [30, 0] }), 'unknown key, bad paint and bad spawn are warnings only'); W2.done();
    ok(W2.w.some((m) => /unknown key colour/.test(m)) && W2.w.some((m) => /needs at/.test(m)) && W2.w.some((m) => /unknown terrain NOPE/.test(m)) && W2.w.some((m) => /spawn is outside/.test(m)), 'four warnings'); ok(inRoom(player.pos.x, player.pos.z), 'mage on a free cell');
  });
  // ---------------------------------------------------------------- story, props, blink
  test('in a scene the towers do not guide or ignite: standing on the tower spot does nothing', () => {
    fresh(); Object.assign(story, { on: true, act: 1, phase: 'goto', ign: 0 }); const T = TOWERS[1];
    EG.enterScene({ shape: 'circle', r: 8, center: [T.x, T.z], spawn: [0, 5] }); step(5); ok(!guide.visible, 'no guide arrow 5 m from the tower spot');
    player.pos.set(T.x, 0, T.z); step(200); eq(story.ign, 0, 'no ignition'); eq(story.phase, 'goto', 'still goto');
    EG.leaveScene(); player.pos.set(T.x, 0, T.z); step(5); ok(story.ign > 0, 'control: on the field the same spot ignites'); ok(true); story.on = false;
  });
  test('hidden props cannot be hit, burn or fall while away', () => {
    fresh(); const tomb = props.find((p) => p.kind === 'tomb'), tree = props.find((p) => p.kind === 'tree'); igniteTree(tree); const t0 = tree.t;
    EG.enterScene(ROOM); damageProps(new THREE.Vector3(tomb.x, 0, tomb.z), 2, 99, 'boom'); step(120);
    eq(tomb.state, 'up', 'tomb untouched'); eq(tomb.hp, tomb.hp0, 'tomb hp'); eq(tree.state, 'burning', 'tree waits'); near(tree.t, t0, 1e-9, 'burn timer frozen');
    EG.leaveScene(); step(30); ok(tree.t < t0, 'burns on after coming back');
  });
  test('blink never ends outside the room', () => {
    fresh(); const was = EG.blinkEnabled(); EG.enableBlink(true); EG.enterScene(ROOM); player.pos.set(8, 0, 0); cds.blink = 0;
    EG.blink(1, 0); ok(Math.hypot(player.pos.x, player.pos.z) <= ROOM.r, 'stayed in: ' + player.pos.x.toFixed(2)); EG.enableBlink(was);
  });
  // ---------------------------------------------------------------- optional modules
  test('pixel tiles: outside cells get the flat dark tile, prop and tower sprites hide, decorations and tower halos go dark', () => {
    fresh(); TOWERS[2].lit = true; step(3); const G = EGSprites.ground, i = cellOf(15.5, 0.5);
    ok(EGLook.decor.some((I) => I.m && I.m.visible), 'control: decorations show on the field'); ok(EGSprites.propRecs.some((R) => R.m.visible), 'control: prop sprites show');
    EG.enterScene(ROOM); step(3);
    eq(EGSprites.tileFor(i), -2, 'outside tile'); eq(G.shown[i], -2, 'painted'); const k = ((GN - 1 - Math.floor(i / GN)) * G.S) * G.TS * 4 + (i % GN) * G.S * 4;
    eq([G.data[k], G.data[k + 1], G.data[k + 2]].join(), TP[TER.VOID].col.slice(0, 3).join(), 'tile colour');
    ok(EGSprites.propRecs.every((R) => !R.m.visible), 'prop and tower sprites hidden'); ok(EGLook.decor.every((I) => !I.m || !I.m.visible), 'decorations hidden');
    ok(EGLook.decor.every((I) => !I.light || I.light.intensity === 0), 'decoration lights off'); ok(EGLook.halos.every((h) => !h.m.visible), 'halos hidden (lit tower too)');
    EG.leaveScene(); step(3); ok(EGLook.decor.some((I) => I.m && I.m.visible) && EGSprites.propRecs.some((R) => R.m.visible), 'back after leaving'); ok(EGSprites.tileFor(i) >= 0, 'field tile back');
  }, ['look']);
  test('spellkit: the field\'s pending returns (charged water) wait outside the room and come back with the field', () => {
    fresh(); const i = cellOf(30.5, 30.5); TT[i] = TER.BLOOD; TM[i] = 5; applyEl(i, 'volt'); eq(TT[i], TER.SHOCK, 'charged'); const n = EGSpellkit.state.back; ok(n > 0, 'a pending return: ' + n);
    EG.enterScene(ROOM); eq(EGSpellkit.state.back, 0, 'none inside'); step(30); EG.leaveScene(); eq(EGSpellkit.state.back, n, 'back again'); eq(TT[i], TER.SHOCK, 'cell as it was');
  }, ['spellkit']);

  for (const [name, fn] of tests) {
    try { await fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, err: String(e && e.stack || e).slice(0, 400) }); }
  }
  try { if (EG.scene()) EG.leaveScene(); fresh(); } catch (e) {}
  return results;
};
