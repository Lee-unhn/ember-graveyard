// Engine fields asked for by a downstream content pack (DEVLOG timeline #55). Injected into two pages:
//   __runFields('demo')  the demo page with none of the new fields: every default must be what the engine did before
//   __runFields('set')   the test atlases (tests/lib/sprite-fixture.js, with the new sprite fields) and tests/lib/fields-fixture.js
// Game time is advanced by calling the engine's own logic()/visuals(); nothing waits on wall-clock time.
window.__runFields = async (mode) => {
  const tests = [], results = [], SET = mode === 'set';
  const test = (name, fn, only) => { if (!only || only === mode) tests.push([name, fn]); };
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

  for (const [name, fn] of tests) {
    try { await fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, err: e instanceof AssertError ? e.message : String(e && e.stack || e) }); }
  }
  try { fresh(); } catch (e) {}
  return results;
};
