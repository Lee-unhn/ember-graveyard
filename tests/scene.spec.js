// Scene switch tests (EG.enterScene / EG.leaveScene / EG.scene, kit/world.js and the hooks in story.js, combat.js, blink.js,
// sprites.js, look.js, spellkit.js) and the scene's own props. Injected into a page; game time is advanced by calling the engine's own logic()/visuals().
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
  test('a fireball with spell extensions blows up at the room edge like a plain one, and still flies to 44 m on the field', () => {
    const far = (room, set) => { fresh(); if (room) ok(EG.enterScene(ROOM), 'entered'); EG.setSpellParams('fire', Object.assign({ shots: 1, life: 9 }, set)); player.pos.set(0, 0, 0); for (const p of props) p.state = 'gone';
      const n0 = EGSpellkit.skProjs.length; spawnFireball(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, -1)); const own = EGSpellkit.skProjs.length > n0, L = own ? EGSpellkit.skProjs : projs, p = L[L.length - 1]; eq(own, !!set.pierce, 'setup: whose list');
      let z = 0, n = 0; while (!p.dead && n++ < 400) { step(1); z = Math.max(z, Math.hypot(p.pos.x, p.pos.z)); } ok(p.dead, 'ended'); if (room) EG.leaveScene(); return z; };
    try { const plain = far(true, {}), special = far(true, { pierce: true }); ok(plain > 11.4 && plain < 12.2, 'plain: ' + plain); near(special, plain, 0.35, 'special as far as plain'); const field = far(false, { pierce: true }); ok(field > 43.9 && field < 44.5, 'on the field: ' + field); }
    finally { if (EG.scene()) EG.leaveScene(); fresh(); }
  }, ['spellkit']);
  test('the tiles outside a room are solid too: whoever ends up in one comes back into the room, never farther out', () => {
    for (const def of [ROOM, { name: 'box', shape: 'rect', w: 14, h: 8, center: [1, 1], floor: 'GRASS', spawn: [0, 0] }]) { fresh(); ok(EG.enterScene(def), 'entered ' + def.name);
      try { let n = 0; for (let i = 0; i < TT.length; i += 7) { const c = cellCenter(i); if (TT[i] !== TER.VOID || Math.hypot(c.x, c.z) > 14) continue; n++; const p = { x: c.x + .3, z: c.z - .2 }; let k = 0; while (TT[cellOf(p.x, p.z)] === TER.VOID && k++ < 40) pushOut(p, .45); ok(k < 40, 'back from ' + c.x + ', ' + c.z); for (let j = 0; j < 10; j++) pushOut(p, .45); ok(egInside(p.x, p.z, 0) && TT[cellOf(p.x, p.z)] !== TER.VOID, 'and it stays'); } ok(n > 20, 'tried ' + n);
        for (let a = 0; a < 6.28; a += .2) { const p = { x: 0, z: 0 }; for (let i = 0; i < 80; i++) { p.x += Math.cos(a) * .31; p.z += Math.sin(a) * .31; pushOut(p, .45); ok(egInside(p.x, p.z, 0), 'walking out at ' + a); } } }
      finally { EG.leaveScene(); } }
    fresh();
  }, ['demo']);
  test('loot dropped inside stays behind: leaving takes its model and label away, the loot outside comes back alone', () => {
    fresh(); dropLoot(new THREE.Vector3(2, 0, 2)); const out = loots[loots.length - 1]; EG.enterScene(ROOM); dropLoot(new THREE.Vector3(3, 0, 1), 3); const L = loots.slice(); ok(L.length > 0 && L.every((x) => x.g.parent && x.el.isConnected), 'setup: dropped inside');
    EG.leaveScene(); eq(loots.length, 1, 'one left'); ok(loots[0] === out, 'the one from outside'); ok(L.every((x) => !x.g.parent && !x.el.isConnected), 'model and label gone');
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
  // ---------------------------------------------------------------- the scene's own props (props: [...])
  // centre away from the origin, so a prop placed without it lands somewhere else
  const YARD = { name: 'yard', shape: 'circle', r: 12, center: [6, -4], floor: 'SOIL', spawn: [0, 8], props: [{ kind: 'tomb', x: 3, z: 0, rot: 0 }, { kind: 'tree', x: -4, z: 0 }, { kind: 'sarc', x: 0, z: -4, rot: 90 },
    { kind: 'fence', rot: 0, at: [[-2, -8], [0, -8], [2, -8, 45]] }] };
  const V = (x, z) => new THREE.Vector3(x, 0, z), mine = (k) => props.filter((p) => !p.off && (!k || p.kind === k)), NP = props.length, NO = obstacles.length;
  const fenceHash = () => { let h = 0; for (const m of [fencePosts, fenceRails]) for (const v of m.instanceMatrix.array) h = (h * 31 + Math.round(v * 1e4)) >>> 0; return h; };
  const poses = (l) => JSON.stringify(l.map((p) => [p.kind, p.state, p.hp, +p.t.toFixed(6), p.ob && p.ob.r, p.g ? [...p.g.position.toArray(), ...p.g.quaternion.toArray(), ...p.g.scale.toArray()].map((v) => +v.toFixed(9)) : 0, p.mat ? p.mat.color.getHex() : 0]));
  const clean = (why) => { eq(props.length, NP, why + ': props'); eq(obstacles.length, NO, why + ': obstacles'); ok(props.every((p) => !p.off), why + ': field props on'); };
  const yardAt = (p, x, z) => { near(p.x, 6 + x, 1e-9, p.kind + ' x'); near(p.z, -4 + z, 1e-9, p.kind + ' z'); };
  test('scene props: a scene without them (or with an empty list) has none, exactly as before', () => {
    fresh(); for (const s of [ROOM, Object.assign({ props: [] }, ROOM)]) { const W = warns(); ok(EG.enterScene(s), 'in'); W.done(); eq(W.w.length, 0, 'no warning'); eq(props.length, NP, 'nothing added'); eq(obstacles.length, NO, 'no obstacle added');
      ok(props.every((p) => p.off) && obstacles.every((o) => !o.r) && !fencePosts.visible && !fenceRails.visible, 'the field is put away'); EG.leaveScene(); clean('left'); }
  });
  test('scene props: placed around the centre, visible, turned by rot (degrees), the field\'s own ones stay hidden', () => {
    fresh(); ok(EG.enterScene(YARD), 'in'); step(2); eq(mine().map((p) => p.kind).join(), 'tomb,tree,sarc,fence,fence,fence', 'six props, in the order given'); const [a, b, c, f0, , f2] = mine();
    yardAt(a, 3, 0); yardAt(b, -4, 0); yardAt(c, 0, -4); yardAt(f0, -2, -8); yardAt(f2, 2, -8);
    const spr = window.EGSprites && EGSprites.state.active; for (const p of [a, b, c]) { ok(scene.children.includes(p.g), p.kind + ' in the scene'); ok(p.g.visible === !spr || EGSprites.debug(p), p.kind + ' drawn'); near(p.g.position.x, p.x, 1e-9, p.kind + ' mesh x'); near(p.g.position.z, p.z, 1e-9, p.kind + ' mesh z'); }
    if (!spr) ok([a, b, c].every((p) => p.g.visible), '3D models visible'); near(a.g.rotation.y, 0, 1e-9, 'tomb rot 0'); near(c.g.rotation.y, Math.PI / 2, 1e-9, 'sarcophagus rot 90');
    ok(props.filter((p) => p.off).length === NP, 'field props hidden'); ok(fencePosts.visible && fenceRails.visible && !fencePosts.frustumCulled && !fenceRails.frustumCulled, 'fence meshes shown, never culled');
    const m = new THREE.Matrix4(), q = new THREE.Vector3(), r = new THREE.Quaternion(), s = new THREE.Vector3(); fencePosts.getMatrixAt(2, m); m.decompose(q, r, s); near(q.x, f2.x, 1e-5, 'post x'); near(q.z, f2.z, 1e-5, 'post z'); near(s.y, 1, 1e-5, 'post size');
    fenceRails.getMatrixAt(4, m); m.decompose(q, r, s); near(new THREE.Euler().setFromQuaternion(r).y, Math.PI / 4, 1e-5, 'third number of a place turns that one'); near(s.x, 2 * Math.PI * 44 / FENCE_N, 1e-5, 'rail length'); fencePosts.getMatrixAt(3, m); m.decompose(q, r, s); ok(s.y < 0.01, 'unused segments not drawn');
  });
  test('scene props: they block the mage and monsters, a fence too; the mage walks up to the tomb and no further', () => {
    fresh(); EG.enterScene(YARD); const [a, b, c, f] = mine(); for (const p of [a, b, c, f]) { ok(p.ob.r > 0.3, p.kind + ' has a radius'); const q = V(p.x + 0.1, p.z); pushOut(q, 0.4); ok(Math.hypot(q.x - p.x, q.z - p.z) >= p.ob.r + 0.4 - 1e-6, p.kind + ' pushes out'); }
    player.pos.set(a.x - 2.5, 0, a.z); keys[KB.right] = true; step(150); keys[KB.right] = false; ok(player.pos.x > a.x - 2.4 && player.pos.x <= a.x - a.ob.r - 0.4 + 1e-6, 'stopped at the tomb: ' + (a.x - player.pos.x).toFixed(2));
  });
  test('scene props: a tomb knocked over crushes the monster behind it (terrain kill, crush hit) and no longer blocks', () => {
    fresh(); EG.enterScene(YARD); const a = mine('tomb')[0], e = dummy('spider', a.x + 0.9, a.z, 40), t0 = terrainKills, hits = [], f = (h) => hits.push(h.kind); EG.on('hit', f);
    damageProps(V(a.x - 1, a.z), 1.5, 99, 'boom'); eq(a.state, 'falling', 'falls'); step(60); EG.off('hit', f); eq(a.state, 'down', 'down'); eq(a.ob.r, 0, 'open'); ok(!e.alive, 'crushed'); ok(hits.includes('crush'), 'crush hit event'); eq(terrainKills, t0 + 1, 'terrain kill');
  });
  test('scene props: a tree catches fire from a fireball and from burning ground, burns out, falls; the field\'s trees keep their colour', () => {
    fresh(); const col = props.filter((p) => p.kind === 'tree').map((p) => p.mat.color.getHex()).join(); EG.enterScene(YARD); const t = mine('tree')[0]; player.pos.set(t.x, 0, t.z + 6);
    dummy('spider', t.x, t.z + 1.4); spawnFireball(V(t.x, t.z + 4).setY(1), V(0, -1)); step(40); eq(t.state, 'burning', 'lit by a fireball'); step(400); eq(t.state, 'down', 'burnt down'); eq(t.ob.r, 0, 'open'); ok(t.mat.color.getHex() !== 0x2a211b, 'charred');
    eq(props.filter((p) => p.off && p.kind === 'tree').map((p) => p.mat.color.getHex()).join(), col, 'field trees untouched'); EG.leaveScene(); EG.enterScene(YARD); const u = mine('tree')[0]; eq(u.state, 'up', 'a new tree'); setT(cellOf(u.x, u.z), TER.FIRE, 4); step(3); eq(u.state, 'burning', 'lit by the ground');
  });
  test('scene props: a sarcophagus lets two monsters out, a fence segment breaks and opens the way', () => {
    fresh(); for (const p of props) if (p.kind === 'sarc') breakProp(p, V(0, 0)); step(90); for (const e of enemies.splice(0)) scene.remove(e.g);   // every field one lies open: the scene's copy must still be shut
    EG.enterScene(YARD); const c = mine('sarc')[0], f = mine('fence')[1]; near(c.lid.position.y, c.lid0.y, 1e-9, 'shut'); near(c.lid.position.x, c.lid0.x, 1e-9, 'lid in place'); damageProps(V(c.x, c.z + 0.5), 0.5, 99, 'fire'); eq(c.state, 'broken', 'opened'); eq(enemies.length, 2, 'two monsters');
    damageProps(V(f.x, f.z + 0.5), 0.1, 99, 'fire'); eq(f.state, 'broken', 'fence broken'); eq(f.ob.r, 0, 'open'); const m = new THREE.Matrix4(), s = new THREE.Vector3(); fencePosts.getMatrixAt(f.idx, m); m.decompose(V(0, 0), new THREE.Quaternion(), s); ok(s.y < 0.01, 'no longer drawn'); eq(mine('fence').filter((p) => p.state === 'up').length, 2, 'its neighbours stand');
  });
  test('scene props: leaving takes them away and the field is as it was (fallen stays fallen, burnt stays burnt, broken fence stays broken); entering again gives new ones', () => {
    fresh(); const T = props.filter((p) => p.kind === 'tomb'), R = props.filter((p) => p.kind === 'tree'), F = props.filter((p) => p.kind === 'fence'); breakProp(T[0], V(0, 0)); breakProp(F[5], V(0, 0)); igniteTree(R[0]); step(460); eq([T[0].state, R[0].state, F[5].state].join(), 'down,down,broken', 'set up'); igniteTree(R[1]); step(5);
    const before = field(), look = poses(props), fh = fenceHash(); EG.enterScene(YARD); ok(fenceHash() !== fh, 'fence meshes in use'); const old = mine(); for (const p of old) p.kind === 'tree' ? igniteTree(p) : breakProp(p, V(0, 0)); step(60);
    EG.leaveScene(); clean('left'); eq(field(), before, 'field state'); eq(poses(props), look, 'poses and colours'); eq(fenceHash(), fh, 'fence meshes as before'); ok(!fencePosts.frustumCulled && !fenceRails.frustumCulled, 'the field\'s fence is still never culled'); ok(old.every((p) => p.off && (!p.g || !scene.children.includes(p.g))), 'old ones out of the scene');
    EG.enterScene(YARD); ok(mine().length === 6 && mine().every((p) => p.state === 'up' && p.hp === p.hp0 && !old.includes(p)), 'a new set, all standing');
    EG.enterScene(Object.assign({}, YARD, { props: [{ kind: 'tomb', x: 0, z: 0 }] })); eq(mine().map((p) => p.kind).join(), 'tomb', 'scene to scene: only the new one'); ok(!fencePosts.visible, 'no fence left over'); EG.leaveScene(); clean('second scene'); eq(fenceHash(), fh, 'fence meshes again');
  });
  test('scene props: death and restart, free play, a new story, a continued story and the title leave none behind', () => {
    for (const [n, go] of [['restart after dying', () => { player.hp = 1; hurtPlayer(50, 'test'); ok(!player.alive, 'dead'); restart(); }], ['free play', () => startFree()], ['new story', () => startStory(0)], ['continued story', () => startStory(2, true)], ['title', () => goTitle()]]) {
      fresh(); const fh = fenceHash(); EG.enterScene(YARD); breakProp(mine('tomb')[0], V(0, 0)); igniteTree(mine('tree')[0]); step(5); player.maxhp = 100; go(); eq(EG.scene(), null, n + ': left'); clean(n); eq(fenceHash(), fh, n + ': fence'); ok(props.every((p) => p.state === 'up'), n + ': field standing'); }
    fresh();
  });
  test('scene props: bad entries are warned about and skipped, the good ones stay, nothing throws', () => {
    fresh(); const at = (o) => Object.assign({ kind: 'tomb', x: 3, z: 3 }, o), S0 = Object.assign({}, YARD, { paint: [{ t: 'OBSID', x: -5, z: 5, r: 1.2 }] });
    const bad = [[null, /kind must be/], [7, /kind must be/], [at({ kind: 'lamp' }), /kind must be/], [at({ kind: 'toString' }), /kind must be/], [at({ kind: ['tomb'] }), /kind must be/], [at({ x: 'a' }), /needs x and z/], [{ kind: 'tree' }, /needs x and z/], [at({ x: NaN }), /needs x and z/], [{ kind: 'tree', at: [3, 4] }, /needs x and z/],
      [at({ x: 13 }), /outside the scene/], [at({ x: 500 }), /outside the scene/], [at({ x: -5, z: 5 }), /on a solid cell/], [at({ x: 0.3, z: 8 }), /on the spawn point/]];
    for (const [o, re] of bad) { const W = warns(); const r = EG.enterScene(Object.assign({}, S0, { props: [o, at({})] })); W.done(); ok(r, 'still entered: ' + JSON.stringify(o)); ok(W.w.some((m) => /props\[0\]/.test(m) && re.test(m) && /skipped/.test(m)), JSON.stringify(o) + ' -> ' + W.w.join(' | ')); eq(mine().length, 1, 'only the good one'); }
    const W = warns(); EG.enterScene(Object.assign({}, S0, { props: 'tomb' })); eq(mine().length, 0, 'not a list'); EG.enterScene(Object.assign({}, S0, { props: [at({ rot: 'east', angle: 3 })] })); eq(mine().length, 1, 'placed with the default direction'); W.done();
    ok(/must be a list/.test(W.w[0]) && W.w.some((m) => /unknown key angle/.test(m)) && W.w.some((m) => /rot must be a number/.test(m)), W.w.join(' | '));
    const many = Array.from({ length: 300 }, (_, k) => [-9 + (k % 19), -5 + (k % 11)]), W2 = warns(); EG.enterScene(Object.assign({}, YARD, { props: [{ kind: 'tomb', at: many }] })); W2.done(); eq(mine().length, 96, 'at most 96'); eq(W2.w.length, 1, 'one line for the rest'); ok(/more than 96/.test(W2.w[0]), W2.w[0]); EG.leaveScene(); clean('after bad data');
  });
  test('scene props: placing them draws no random number, and the same seed gives the same fight twice', () => {
    const run = () => { fresh(); EG.seed(11); EG.enterScene(YARD); const l = mine(), p0 = poses(l); for (const p of l) if (p.kind === 'tree') igniteTree(p); player.pos.set(l[2].x, 0, l[2].z + 3); breakProp(l[2], V(0, 0)); step(500); const r = p0 + poses(l) + hashT() + enemies.map((e) => e.pos.x.toFixed(6) + ',' + e.pos.z.toFixed(6)).join() + Math.random(); EG.seed(null); return r; };
    eq(run(), run(), 'two runs');
    const draws = (s) => { fresh(); const r0 = Math.random; let n = 0; Math.random = () => { n++; return 0.5; }; try { EG.enterScene(s); } finally { Math.random = r0; } EG.leaveScene(); return n; };
    eq(draws(YARD), draws(Object.assign({}, YARD, { props: [] })), 'random numbers drawn while entering');
  });
  test('scene props: five times in and out keep scene objects, GPU geometries, textures and shader programs flat; the trees\' own materials are released', () => {
    fresh(); EG.reduceFlashing(true); const snap = () => { renderer.render(scene, camera); const i = renderer.info; return { kids: scene.children.length, props: props.length, obs: obstacles.length, geo: i.memory.geometries, tex: i.memory.textures, prog: i.programs.length, quads: window.EGSprites && EGSprites.pool ? EGSprites.pool.length + EGSprites.propRecs.length : 0 }; };
    const inout = () => { EG.enterScene(YARD); const t = mine('tree')[0]; let freed = 0; t.mat.addEventListener('dispose', () => freed++); step(2); renderer.render(scene, camera); EG.leaveScene(); step(2); return freed; };
    inout(); const first = JSON.stringify(snap()); for (let k = 0; k < 5; k++) { eq(inout(), 1, 'tree material released'); eq(JSON.stringify(snap()), first, 'round ' + (k + 1)); }
  });
  test('a boss shock wave inside a scene knocks over the scene\'s tombs, not the hidden ones of the field', () => {
    fresh(); const T = props.find((p) => p.kind === 'tomb'); EG.enterScene({ shape: 'circle', r: 12, center: [T.x > 30 ? 30 : T.x, T.z > 30 ? 30 : T.z], spawn: [0, 8], props: [{ kind: 'tomb', x: -3, z: 0 }] }); const a = mine()[0], n = props.filter((p) => p.off && p.state === 'up').length;
    shocks.push({ x: T.x + 3, z: T.z, t: 0, mesh: new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial()), hit: true }); step(100); eq(a.state !== 'up', true, 'control: the scene\'s tomb fell'); eq(props.filter((p) => p.off && p.state === 'up').length, n, 'hidden props untouched');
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

  test('pixel sprites: every scene prop gets its own sprite, follows its state, and the sprites go when the scene does', () => {
    fresh(); const S = EGSprites, n0 = S.propRecs.length; EG.enterScene(YARD); step(2); eq(S.propRecs.length, n0 + 3, 'tomb, tree, sarcophagus (the fence keeps its 3D meshes, as on the field)'); const [a, b, c] = mine();
    for (const p of [a, b, c]) { const d = S.debug(p); ok(d && d.visible, p.kind + ' sprite shown'); ok(!p.g.visible, p.kind + ' 3D model hidden'); eq(d.anim, 'up', p.kind + ' state'); ok(scene.children.includes(d.mesh), 'in the scene'); near(d.x, p.x, 0.1, p.kind + ' x'); near(d.z, p.z, 0.1, p.kind + ' z'); }
    const mesh = S.debug(a).mesh; igniteTree(b); damageProps(V(a.x - 1, a.z), 1.5, 99, 'boom'); step(60); eq(S.debug(a).anim + ',' + S.debug(b).anim, 'fallen,burning', 'states followed');
    EG.leaveScene(); step(2); eq(S.propRecs.length, n0, 'records gone'); eq(S.debug(a), null, 'no record'); ok(!scene.children.includes(mesh), 'sprite out of the scene'); ok(S.propRecs.some((R) => R.m.visible), 'field sprites back');
  }, ['look']);
  test('spellkit: a scene\'s fences carry current along touching segments, hurt a monster, stop at a gap and at a broken one; the field\'s fences are out of it', () => {
    fresh(); const K = EGSpellkit, R = Object.assign({}, YARD, { props: [{ kind: 'fence', rot: 0, at: [[-4, -6], [-2, -6], [0, -6], [2, -6], [6, -6]] }] }); EG.enterScene(R); const F = mine('fence');
    eq(EG.terrain.fence(F[0].x, F[0].z, 0.3), 4, 'four touching segments, not the one 4 m away'); ok(K.fenceT[3] > 0 && !(K.fenceT[4] > 0), 'stops at the gap'); const e = dummy('lizard', F[1].x, F[1].z + 1.4, 1e5), hp = e.hp; step(40); ok(e.hp < hp, 'hurt by the fence');
    EG.clearEffects(); breakProp(F[2], V(0, 0)); eq(EG.terrain.fence(F[0].x, F[0].z, 0.3), 2, 'stops at the broken one'); EG.glow(F[1], { secs: 2 }); step(1); const gl = scene.children.find((o) => o.userData.egSpellkit === 'fence'); ok(gl && gl.visible, 'glow');
    EG.leaveScene(); step(1); ok(!K.fenceT.some((v) => v > 0) && !gl.visible, 'no current or glow left on the field'); const f = props.filter((p) => p.kind === 'fence'); eq(EG.terrain.fence(f[20].x, f[20].z, 0.3), 7, 'field fences conduct as before');
    EG.enterScene(ROOM); eq(EG.terrain.fence(f[20].x, f[20].z, 0.3), 0, 'hidden fences do not conduct');
  }, ['spellkit']);
  test('spellkit: a scene\'s tree is lit by a strike, a scene prop can glow, and the glow goes with the scene', () => {
    fresh(); const K = EGSpellkit; EG.enterScene(YARD); const [a, b] = mine(); eq(EG.propsNear(a.x, a.z, 1).join() === '' ? 0 : EG.propsNear(a.x, a.z, 1).length, 1, 'EG.propsNear finds it'); ok(EG.glow(a, { secs: 5 }), 'glow'); eq(K.glows.size, 1, 'one glow'); EG.terrain.strike(b.x, b.z, 1); eq(b.state, 'burning', 'strike lights the tree'); const n = scene.children.filter((o) => o.userData.egSpellkit === 'glow').length; eq(n, 1, 'glow mesh');
    EG.leaveScene(); eq(K.glows.size, 0, 'no glow left'); eq(scene.children.filter((o) => o.userData.egSpellkit === 'glow').length, 0, 'mesh gone');
  }, ['spellkit']);

  for (const [name, fn] of tests) {
    try { await fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, err: String(e && e.stack || e).slice(0, 400) }); }
  }
  try { if (EG.scene()) EG.leaveScene(); fresh(); } catch (e) {}
  return results;
};
