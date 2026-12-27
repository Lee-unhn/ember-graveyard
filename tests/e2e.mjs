#!/usr/bin/env node
// End-to-end: drive the game only through real keyboard / mouse events (Chrome DevTools Input domain),
// then read the resulting page state. Setup shortcuts are marked "setup:" and never replace the action under test.
//   node tests/e2e.mjs [--url=https://...]
import { serve, openPage, reporter, sleep, spriteInit, lookInit, spellkitInit, fieldsInit } from './lib/browser.mjs';

const live = (process.argv.find((a) => a.startsWith('--url=')) || '').slice(6);
const rep = reporter('e2e');
const srv = live ? null : await serve();
const url = live || `http://127.0.0.1:${srv.address().port}/index.html`;
const W = 1280, H = 800;

async function storyFlow() {
  const p = await openPage(url, { width: W, height: H });
  try {
    rep.ok(await p.waitFor(`!document.querySelector('#goStory').disabled`), 'story button becomes enabled after the atlas is drawn');
    rep.ok(await p.waitFor(`window.EGControls && !EGControls.touch`, 5000), 'a desktop browser is not mistaken for a touch device (P4)');
    await p.clickSel('#goStory');
    rep.ok(await p.evaluate(`document.querySelector('#intro').hidden && !document.querySelector('#dialog').hidden`), 'click "story mode" -> intro closes, dialogue opens');
    rep.ok((await p.evaluate(`document.querySelector('#dWho').textContent`)) === '灰翁', 'first speaker is the elder');
    let presses = 0;
    while (await p.evaluate(`!document.querySelector('#dialog').hidden`) && presses < 20) { await p.key('Space', ' ', ' '); presses++; await sleep(60); }
    rep.ok(presses >= 5 && presses <= 10, `Space advances the opening dialogue (${presses} presses for 5 lines)`);
    // objective text and skill-bar classes are refreshed by the next frame, so wait for them (slow CI renders few frames)
    rep.ok(await p.waitFor(`story.phase === 'fight' && /擊倒/.test(document.querySelector('#objective').textContent)`, 5000), 'after dialogue: fight phase with a kill objective');
    rep.ok(await p.waitFor(`document.querySelector('.sk[data-s=bolt]').classList.contains('locked')`, 5000), 'locked spells are greyed out in the skill bar');

    // movement: hold W
    await p.evaluate(`(() => { for (const e of enemies) { e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); } })()`); // setup: freeze monsters so the test is deterministic
    const z0 = await p.evaluate('player.pos.z');
    // hold W until the mage has walked 1.5 units (max 5 s): a fixed hold time fails on slow CI and on slowing terrain (mud, water)
    await p.keyDown('KeyW'); await p.waitFor(`player.pos.z < ${z0} - 1.5`, 5000); await p.keyUp('KeyW');
    const z1 = await p.evaluate('player.pos.z');
    rep.ok(z0 - z1 > 1.5, `holding W moves the mage north (${(z0 - z1).toFixed(2)} units)`);

    // aim + left click casts the fireball
    await p.mouse('mouseMoved', W / 2 + 120, H / 2 - 160);
    await p.mouse('mousePressed', W / 2 + 120, H / 2 - 160);
    const sawProjectile = await p.waitFor(`projs.some(q => q.kind === 'fire')`, 3000);
    await p.mouse('mouseReleased', W / 2 + 120, H / 2 - 160);
    rep.ok(sawProjectile, 'left click casts a fireball toward the cursor');
    rep.ok(await p.evaluate(`(() => { const q = projs.find(q => q.kind === 'fire'); if (!q) return true; return q.vel.x > 0 && q.vel.z < 0; })()`), 'fireball flies toward the cursor (up-right)');

    // locked spell feedback
    await p.mouse('mousePressed', W / 2 + 120, H / 2 - 160); // start another fireball so the press lands mid-cast
    await p.mouse('mouseReleased', W / 2 + 120, H / 2 - 160);
    await p.key('Digit2', '2', '2'); await sleep(80);
    // read the target opacity the game sets, not the computed one: the 0.3 s fade-in makes computed values timing-dependent on slow CI machines
    rep.ok(await p.waitFor(`document.querySelector('#msg').textContent.includes('還沒學會') && document.querySelector('#msg').style.opacity === '1' && player.cast?.id !== 'bolt'`, 2000),
      'pressing 2 before the thunder lighthouse shows "not learned yet", even mid-cast');

    // inventory: open with I, click an item, it gets equipped
    await p.evaluate(`(() => { const it = makeItem(2); Object.assign(it, { slot: 'head', type: 'helm', w: 2, h: 2, st: { hp: 25 } }); place(it); })()`); // setup: give one helmet
    await p.key('KeyI', 'i', 'i'); await sleep(100);
    rep.ok(await p.evaluate(`!document.querySelector('#inv').hidden && document.querySelectorAll('#grid .it').length === 1`), 'I opens the inventory showing the helmet');
    await p.clickSel('#grid .it'); await sleep(100);
    rep.ok(await p.evaluate(`equipped.head && player.maxhp === 125 && /125/.test(document.querySelector('#sheet').textContent)`), 'clicking the helmet equips it and the stat sheet shows 125 HP');
    await p.key('KeyI', 'i', 'i'); await sleep(80);
    rep.ok(await p.evaluate(`document.querySelector('#inv').hidden`), 'I closes the inventory');

    // death and retry
    await p.evaluate(`hurtPlayer(99999)`); // setup: lethal hit
    rep.ok(await p.waitFor(`!document.querySelector('#dead').hidden`, 3000), 'death screen appears');
    await p.key('KeyR', 'r', 'r'); await sleep(150);
    rep.ok(await p.evaluate(`document.querySelector('#dead').hidden && player.alive && story.phase === 'fight' && story.act === 0`), 'R restarts the current act');

    // skip whole dialogue with the button
    await p.evaluate(`playDialog('t2', null)`); // setup: open a dialogue
    await p.clickSel('#dSkip'); await sleep(60);
    rep.ok(await p.evaluate(`document.querySelector('#dialog').hidden && !paused`), '"skip dialogue" closes it and resumes the game');
    rep.ok(p.errors.length === 0, 'story flow: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function freeFlow() {
  const p = await openPage(url, { width: W, height: H });
  try {
    await p.waitFor(`!document.querySelector('#go').disabled`);
    await p.clickSel('#go'); await sleep(200);
    rep.ok(await p.evaluate(`!story.on && enemies.filter(e => e.alive).length === 50`), 'click "free play" -> 50 monsters, story off');
    rep.ok(await p.evaluate(`[...document.querySelectorAll('.sk')].every(s => !s.classList.contains('locked'))`), 'all four spells available in free play');
    await p.clickSel('#segRoute button[data-v="1"]'); rep.ok(await p.evaluate('shared.uMode.value === 1'), 'Lab: "procedural" switches the shader');
    await p.clickSel('#segRoute button[data-v="2"]'); rep.ok(await p.evaluate('shared.uMode.value === 2'), 'Lab: "quads only" switches the shader');
    await p.clickSel('#segRoute button[data-v="0"]');
    await p.clickSel('#segTier button[data-v="0"]'); rep.ok(await p.evaluate(`document.querySelector('#mfire').textContent === '單發'`), 'Lab: "basic" relabels the fireball');
    await p.clickSel('#segTier button[data-v="1"]');
    // right click = chain lightning
    // setup: freeze monsters and park nine of them where the cursor aims, so "spells kill" does not depend on random spawn spots
    await p.evaluate(`(() => { const al = enemies.filter(e => e.alive); al.forEach((e, i) => { e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 });
      if (i < 9) e.pos.set(player.pos.x - 2.4 + (i % 3) * 1.6, 0, player.pos.z - 5 - Math.floor(i / 3) * 1.4); }); })()`);
    await p.mouse('mouseMoved', W / 2, H / 2 - 150); await p.mouse('mousePressed', W / 2, H / 2 - 150, 'right'); await p.mouse('mouseReleased', W / 2, H / 2 - 150, 'right');
    rep.ok(await p.waitFor(`projs.some(q => q.kind === 'bolt') || cds.bolt > 0`, 3000), 'right click casts chain lightning');
    // keys 3 and 4
    // cast times run in game time; on a software-rendered CI box a frame can take 0.2 s, so wait for the condition, not a fixed time (DEVLOG #58)
    await p.waitFor('!player.cast', 10000); await p.key('Digit3', '3', '3');
    rep.ok(await p.waitFor('cds.meteor > 0', 6000), 'key 3 casts meteor rain');
    await p.waitFor('!player.cast', 10000); await p.key('Digit4', '4', '4');
    rep.ok(await p.waitFor('cds.blood > 0 && rites.length > 0', 6000), 'key 4 casts the blood rune');
    rep.ok(await p.waitFor('player.kills > 0', 8000), 'spells kill monsters in real time');
    // atlas viewer and sound toggles
    await p.clickSel('#btnAtlas'); rep.ok(await p.evaluate(`!document.querySelector('#atlasPop').hidden`), '"view flipbook" shows the atlas');
    await p.clickSel('#btnSound'); rep.ok(await p.evaluate(`!soundOn && /關/.test(document.querySelector('#btnSound').textContent)`), 'sound toggle switches off');
    await p.clickSel('#btnVoice'); rep.ok(await p.evaluate(`!voiceOn`), 'voice toggle switches off');
    rep.ok(p.errors.length === 0, 'free flow: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function terrainFlow() {
  const p = await openPage(url, { width: W, height: H });
  try {
    await p.waitFor(`!document.querySelector('#go').disabled`);
    // wait until the game has really started: on the slow CI box the title screen can still cover the canvas, and the mouse never reaches the game (DEVLOG #59)
    await p.clickSel('#go'); rep.ok(await p.waitFor(`running && document.querySelector('#intro').hidden`, 30000), 'free play has started before the terrain test');
    // setup: a dry-grass field north of the mage, one spider at the aim point, four lizards further out on the grass
    await p.evaluate(`(() => { for (const e of enemies) e.pos.set(30, 0, 30 - Math.random() * 5), e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 });
      player.pos.set(0, 0, 0); for (let z = -11; z <= -3; z++) for (let x = -4; x <= 4; x++) setT(cellOf(x + .5, z + .5), TER.GRASS);
      // three spiders 3 cells from the impact: outside the blast radius, so only the spreading fire can kill them
      spawnEnemy('spider', .5, -5.5, 1); for (const [x, z] of [[-2.5, -5.5], [3.5, -5.5], [.5, -8.5]]) spawnEnemy('spider', x, z, .6);
      for (const e of enemies) e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); window.__tk0 = terrainKills;
      // the camera glides after the mage was moved; snap it now, or the aim point below is projected through a camera that is still on its way (DEVLOG #44, #51)
      camSnap = true; updateCamera(1 / 60);
      // project() reads camera.matrixWorldInverse, which three.js only refreshes when a frame renders: without this the aim point is sometimes projected through the previous frame's camera (seen as a flaky "casts a fireball" failure with aim stuck at 0,0)
      camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert(); })()`);
    const aim = await p.evaluate(`(() => { const v = new THREE.Vector3(.5, 1, -5.5).project(camera); return [(v.x * .5 + .5) * innerWidth, (-v.y * .5 + .5) * innerHeight]; })()`);
    // hold the button until the game has actually cast: on a slow software-GPU CI box a short click can fall between two frames
    await p.mouse('mouseMoved', aim[0], aim[1]); await p.mouse('mousePressed', aim[0], aim[1]);
    const cast = await p.waitFor(`projs.some(q => q.kind === 'fire') || cds.fire > 0`, 10000); await p.mouse('mouseReleased', aim[0], aim[1]);
    const diag = () => p.evaluate(`(() => { let fire = 0, ash = 0; for (let i = 0; i < TT.length; i++) { if (TT[i] === TER.FIRE) fire++; if (TT[i] === TER.ASH) ash++; }
      return { running, intro: !document.querySelector('#intro').hidden, fireballs: projs.filter(q => q.kind === 'fire').length, cdFire: +cds.fire.toFixed(2), fireCells: fire, ashCells: ash, terrainKills, kills: player.kills, fps: document.querySelector('#sFps').textContent, gameTime: +time.toFixed(1), touch: !!(window.EGControls && EGControls.touch), aim: [+aim.x.toFixed(1), +aim.z.toFixed(1)] }; })()`);
    rep.ok(cast, 'holding the left button casts a fireball at the grass', cast ? undefined : await diag());
    const lit = await p.waitFor(`(() => { let n = 0; for (let i = 0; i < TT.length; i++) if (TT[i] === TER.FIRE) n++; return n >= 3; })()`, 30000);
    rep.ok(lit, 'the fireball sets the dry grass on fire', lit ? undefined : await diag());
    const spread = await p.waitFor(`(() => { let n = 0; for (let z = -11; z <= -3; z++) for (let x = -4; x <= 4; x++) { const t = TT[cellOf(x + .5, z + .5)]; if (t === TER.FIRE || t === TER.ASH) n++; } return n >= 20; })()`, 60000);
    rep.ok(spread, 'the fire spreads across the field on its own', spread ? undefined : await diag());
    const tk = await p.waitFor(`terrainKills > window.__tk0`, 60000);
    rep.ok(tk, 'monsters standing in the fire die as terrain kills', tk ? undefined : await diag());
    const ash = await p.waitFor(`(() => { let n = 0; for (let z = -11; z <= -3; z++) for (let x = -4; x <= 4; x++) if (TT[cellOf(x + .5, z + .5)] === TER.ASH) n++; return n >= 5; })()`, 60000);
    rep.ok(ash, 'burnt grass turns to ash and stays on the map', ash ? undefined : await diag());
    rep.ok(p.errors.length === 0, 'terrain flow: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function menusFlow() {
  const p = await openPage(url, { width: W, height: H });
  const ready = () => p.waitFor(`document.querySelector('#loading').hidden && !document.querySelector('#go').disabled`, 60000);
  const shown = (sel) => `!document.querySelector('${sel}').hidden`;
  try {
    rep.ok(await ready(), 'loading screen goes away once the atlas is drawn');
    rep.ok(await p.evaluate(`getComputedStyle(document.querySelector('#bottom')).display === 'none' && getComputedStyle(document.querySelector('#lab')).display === 'none'`), 'title screen hides the battle HUD');
    // settings: keyboard on the first slider, value is saved
    await p.clickSel('#btnSettings');
    rep.ok(await p.evaluate(`${shown('#settings')} && document.activeElement.id === 'sBright'`), 'settings opens with focus on the first slider (brightness)');
    await p.key('ArrowLeft', 'ArrowLeft');
    rep.ok(await p.waitFor(`Math.abs(SET.bright - 1.3) < 1e-9 && JSON.parse(localStorage.getItem('eg-settings')).bright === 1.3`, 3000), 'arrow key lowers screen brightness and the value is saved');
    await p.key('ArrowRight', 'ArrowRight');                // one press back up to the 140% default so the rest of the run sees the normal picture
    await p.evaluate(`document.querySelector('#sShake').focus()`); const sh = [await p.evaluate(`SET.reduceShake`)]; for (let k = 0; k < 2; k++) { await p.key('Space', ' ', ' '); await sleep(80); sh.push(await p.evaluate(`SET.reduceShake`)); }
    rep.ok(sh[1] === !sh[0] && sh[2] === sh[0], 'Space ticks and unticks a check box in the settings', sh);
    await p.key('Escape', 'Escape');
    rep.ok(await p.evaluate(`document.querySelector('#settings').hidden && ${shown('#intro')}`), 'Esc returns from settings to the title');
    // story start, skip the opening
    await p.clickSel('#goStory');
    for (let k = 0; k < 20 && await p.evaluate(shown('#dialog')); k++) { await p.key('Space', ' ', ' '); await sleep(60); }
    rep.ok(await p.waitFor(`story.phase === 'fight'`, 5000), 'story reaches the first fight');
    await p.evaluate(`for (const e of enemies) e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 })`); // setup: harmless monsters
    // pause really stops the game: holding W while paused does not move the mage
    await p.key('Escape', 'Escape');
    rep.ok(await p.evaluate(`${shown('#pause')} && menuOpen`), 'Esc pauses the game');
    const z0 = await p.evaluate('player.pos.z');
    await p.keyDown('KeyW'); await sleep(700); await p.keyUp('KeyW');
    rep.ok(Math.abs(await p.evaluate('player.pos.z') - z0) < 1e-6, 'holding W while paused does not move the mage');
    await p.key('KeyP', 'p');
    rep.ok(await p.evaluate(`document.querySelector('#pause').hidden && !menuOpen`), 'P resumes');
    await p.keyDown('KeyW'); const moved = await p.waitFor(`player.pos.z < ${z0} - 1`, 5000); await p.keyUp('KeyW');
    rep.ok(moved, 'after resuming, W moves the mage again');
    // back to title through the confirmation
    await p.key('Escape', 'Escape'); await p.clickSel('#pTitle');
    rep.ok(await p.evaluate(shown('#pConfirm')), 'leaving asks for confirmation first');
    await p.clickSel('#pYes');
    rep.ok(await p.evaluate(`${shown('#intro')} && !running && ${shown('#goContinue')} && /第 1 幕/.test(document.querySelector('#goContinue').textContent)`), 'confirm -> title with a "continue act 1" button');
    // continue after a reload, from act 3
    await p.evaluate(`writeSave(2)`); // setup: pretend two towers were already lit
    await p.send('Page.reload'); await sleep(300);
    rep.ok(await ready() && await p.evaluate(`${shown('#goContinue')} && /第 3 幕/.test(document.querySelector('#goContinue').textContent)`), 'after a reload the title offers "continue act 3"');
    await p.clickSel('#goContinue');
    for (let k = 0; k < 20 && await p.evaluate(shown('#dialog')); k++) { await p.key('Space', ' ', ' '); await sleep(60); }
    rep.ok(await p.evaluate(`story.act === 2 && TOWERS[0].lit && TOWERS[1].lit && !TOWERS[2].lit && story.unlocked.has('bolt')`), 'continue resumes act 3 with towers 1-2 lit and their spells learnt');
    // result screen: Space continues
    await p.evaluate(`showResult(2, () => { window.__next = 1 })`); // setup: the tower-lighting sequence itself is covered by the smoke probe
    await p.key('Space', ' ', ' ');
    rep.ok(await p.evaluate(`window.__next === 1 && document.querySelector('#result').hidden`), 'Space closes the act result and continues the story');
    // death by lava: cause + tip, then back to title
    await p.evaluate(`for (const e of enemies) e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); player.hp = 1;
      for (let dz = -2; dz <= 2; dz++) for (let dx = -2; dx <= 2; dx++) setT(cellOf(player.pos.x + dx, player.pos.z + dz), TER.LAVA, 30)`);
    // setup: a 5x5 lava patch with a lifetime; a single cell cools at once (no lifetime) or hardens on a neighbouring puddle before the damage adds up (DEVLOG #33, #35)
    rep.ok(await p.waitFor(shown('#dead'), 10000), 'standing in lava at 1 HP ends in the death screen');
    rep.ok(await p.evaluate(`/熔岩/.test(document.querySelector('#deadCause').textContent) && /熔岩/.test(document.querySelector('#deadTip').textContent)`), 'death screen names lava and gives the lava tip');
    await p.clickSel('#deadTitle');
    rep.ok(await p.evaluate(`${shown('#intro')} && document.querySelector('#dead').hidden && getComputedStyle(document.querySelector('#bottom')).display === 'none'`), '"back to title" from the death screen');
    rep.ok(p.errors.length === 0, 'menus flow: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function touchFlow() {
  // a landscape phone with touch emulation; every action under test is a real touch event
  const p = await openPage(url + (url.includes('?') ? '&' : '?') + 'touch=1', { width: 844, height: 390, mobile: true });
  try {
    rep.ok(await p.waitFor(`document.querySelector('#loading').hidden && !document.querySelector('#go').disabled && window.EGControls && EGControls.touch`, 60000), 'touch mode switches on for ?touch=1');
    rep.ok(await p.evaluate(`/手機操作/.test(document.querySelector('#introNote').textContent)`), 'title screen explains the touch controls');
    await p.evaluate(`startFree(); player.maxhp = player.hp = 1e9; for (const e of enemies) { e.pos.set(30, 0, 30); e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); }`); // setup
    // joystick: drag up on the left half
    const z0 = await p.evaluate('player.pos.z');
    await p.touch('touchStart', [[150, 250]]); await p.touch('touchMove', [[150, 190]]);
    const moved = await p.waitFor(`player.pos.z < ${z0} - 1.5`, 8000);
    await p.touch('touchEnd');
    rep.ok(moved, 'dragging up on the left half walks the mage north');
    rep.ok(await p.waitFor(`!keys[KB.up] && !keys[KB.down] && !keys[KB.left] && !keys[KB.right]`, 2000), 'lifting the finger stops the mage');
    // tap a skill: auto-aim at the nearest monster
    await p.evaluate(`spawnEnemy('lizard', player.pos.x + 6, player.pos.z, 1); enemies[enemies.length - 1].T = Object.assign({}, enemies[enemies.length - 1].T, { speed: 0, dmg: 0 }); cds.bolt = 0`); // setup
    await p.tapSel('.sk.bolt');
    rep.ok(await p.waitFor(`cds.bolt > 0`, 5000), 'tapping the chain lightning tile casts it');
    rep.ok(await p.evaluate(`Math.abs(Math.sin(player.face) - 1) < 0.2`), 'the cast faces the nearest monster (east)');
    // hold the fireball tile: keeps firing until released
    await p.evaluate(`cds.fire = 0`);
    const fb = await p.evaluate(`(() => { const b = document.querySelector('.sk.fire').getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()`);
    await p.touch('touchStart', [fb]);
    rep.ok(await p.waitFor(`lmb && (projs.some((q) => q.kind === 'fire') || cds.fire > 0)`, 5000), 'holding the fireball tile fires');
    await p.touch('touchEnd');
    rep.ok(await p.waitFor(`!lmb`, 2000), 'releasing the tile stops firing');
    // pause button
    await p.tapSel('#tPause');
    rep.ok(await p.waitFor(`!document.querySelector('#pause').hidden`, 3000), 'the pause button pauses');
    rep.ok(p.errors.length === 0, 'touch flow: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function blinkFlow() {
  // blink (DEVLOG timeline #47): hold D toward a band of solid rock the mage cannot walk through, press F, land on the far side
  const p = await openPage(url, { width: W, height: H });
  try {
    await p.waitFor(`document.querySelector('#loading').hidden && !document.querySelector('#go').disabled`, 60000);
    rep.ok(await p.evaluate(`!EG.blinkEnabled() && !document.querySelector('.sk[data-s=blink]')`), 'blink is off on the demo page (no tile)');
    await p.clickSel('#go'); await sleep(200);
    // setup: blink on, monsters parked far away and harmless, props near the start without collision, a 2 m band of rock from x = 2 to 4
    await p.evaluate(`EG.enableBlink(true); window.__blinks = []; EG.on('blink', (a) => __blinks.push(a));
      for (const e of enemies) { e.pos.set(30, 0, 30); e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); }
      for (const o of obstacles) if (Math.hypot(o.x, o.z) < 14) o.r = 0;
      player.pos.set(0, 0, 0); for (let x = 2; x < 4; x++) for (let z = -8; z < 8; z++) setT(cellOf(x + .5, z + .5), TER.OBSID)`);
    rep.ok(await p.evaluate(`!document.querySelector('.sk[data-s=blink]').hidden && /F/.test(document.querySelector('.sk[data-s=blink] .k').textContent)`), 'blink on: a fifth skill tile shows the F key');
    await p.keyDown('KeyD');
    rep.ok(await p.waitFor(`player.pos.x > 1.3`, 5000), 'holding D walks the mage east to the rock'); await sleep(400);
    rep.ok(await p.evaluate(`player.pos.x < 2`), 'the rock band stops the walk');
    await p.key('KeyF', 'f', 'f');
    rep.ok(await p.waitFor(`__blinks.length === 1`, 3000), 'pressing F fires one blink event');
    rep.ok(await p.evaluate(`player.pos.x > 4.4 && Math.abs(player.pos.z) < .3`), 'F carries the mage across the rock band');
    rep.ok(await p.evaluate(`(() => { const b = __blinks[0]; return b.from.x > 1.3 && b.from.x < 2 && b.to.x > 4.4 && b.to.x - b.from.x <= 5.5 + 1e-9; })()`), 'the event reports from (before the rock) and to (past it), at most 5.5 apart');
    rep.ok(await p.evaluate(`cds.blink > 0 && cds.blink <= 2.5`), 'the cooldown runs');
    // the tile's cooldown ring is redrawn by its own animation frame, so wait for it instead of reading it at once
    rep.ok(await p.waitFor(`+document.querySelector('.sk[data-s=blink] .cd').style.getPropertyValue('--p') > 0`, 3000), 'the tile shows the cooldown');
    const x1 = await p.evaluate('player.pos.x');
    await p.keyUp('KeyD'); await p.keyDown('KeyA'); await sleep(30); await p.key('KeyF', 'f', 'f'); await p.keyUp('KeyA'); await sleep(150);
    rep.ok(await p.evaluate(`__blinks.length === 1 && player.pos.x > 4.2 && player.pos.x <= ${x1} + .01`), 'F again during the cooldown does nothing (no second event, still past the rock)');
    rep.ok(await p.waitFor(`cds.blink === 0`, 8000), 'the cooldown runs out');
    // walk west until the far edge of the rock is less than 5.5 away (x < 6.5), so the blink can clear it; the mage drifts a little after each key, so a fixed spot is not used
    await p.keyDown('KeyA'); await p.waitFor(`player.pos.x < 6.5`, 5000); await p.key('KeyF', 'f', 'f'); await p.keyUp('KeyA');
    const back = await p.waitFor(`__blinks.length === 2 && player.pos.x < 2`, 5000);
    rep.ok(back, 'after the cooldown, A + F blinks back west across the rock', back ? '' : await p.evaluate(`JSON.stringify({ blinks: __blinks, x: player.pos.x, cd: cds.blink, running, paused, menuOpen, held: EG.isPaused(), alive: player.alive, keyA: keys.KeyA })`));
    rep.ok(p.errors.length === 0, 'blink flow: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function blinkSafetyFlow() {
  // DEVLOG timeline #49, real keys only: an old saved key map with a spell on F, Ctrl/Meta/Alt + F, keys behind the ending screen, cooldowns into a new game
  const p = await openPage(url, { width: W, height: H });
  const ready = () => p.waitFor(`document.querySelector('#loading').hidden && !document.querySelector('#go').disabled && window.EG && EG.enableBlink`, 60000);
  const keyMod = async (code, mod) => { const base = { code, key: code.slice(-1).toLowerCase(), windowsVirtualKeyCode: code.charCodeAt(code.length - 1), modifiers: mod };
    await p.send('Input.dispatchKeyEvent', { type: 'keyDown', ...base }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', ...base }); };
  const gameTime = async (s) => { const t = await p.evaluate('time'); await p.waitFor(`time > ${t} + ${s}`, 30000); }; // game time, not wall time (frames are capped at 0.05 s)
  try {
    await ready();
    // setup: the key map a player saved before blink existed, with the fireball moved to F; then a reload, as on the player's next visit
    await p.evaluate(`localStorage.setItem(EG_KEY('eg-keys'), JSON.stringify({ up: 'KeyW', left: 'KeyA', down: 'KeyS', right: 'KeyD', fire: 'KeyF', bolt: 'Digit2', meteor: 'Digit3', blood: 'Digit4', inv: 'KeyI' }))`);
    await p.send('Page.reload'); await sleep(300); await ready();
    const kb = await p.evaluate('JSON.stringify(KB)');
    rep.ok(await p.evaluate(`(() => { const v = Object.values(KB).filter(Boolean); return KB.fire === 'KeyF' && KB.blink === '' && new Set(v).size === v.length; })()`), 'old key map with the fireball on F: after the reload the fireball keeps F, blink has no key, no two actions share a key', kb);
    await p.clickSel('#go'); rep.ok(await p.waitFor('running', 30000), 'blink safety: free play started');
    // setup: blink on, harmless monsters far away, no props near the start, long cooldowns so they are still running when the next game starts
    await p.evaluate(`EG.enableBlink(true); window.__b = []; window.__c = []; EG.on('blink', (a) => __b.push(a)); EG.on('cast', (id) => __c.push(id));
      for (const e of enemies) { e.pos.set(30, 0, 30); e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); } for (const o of obstacles) if (Math.hypot(o.x, o.z) < 14) o.r = 0;
      player.pos.set(0, 0, 0); EG.setSpellParams('blink', { cd: 30 }); EG.setSpellParams('meteor', { cd: 30 })`);
    await keyMod('KeyF', 0);
    rep.ok(await p.waitFor(`__c.includes('fire')`, 5000) && await p.evaluate(`__b.length === 0`), 'F casts the fireball only, no blink', await p.evaluate('JSON.stringify({ b: __b, c: __c })'));
    // setup: blink back on F, the fireball back on 1, nothing cooling down
    await p.evaluate(`KB.blink = 'KeyF'; KB.fire = 'Digit1'; EGControls.redrawKeys(); for (const k in cds) cds[k] = 0; __c.length = 0; player.pos.set(0, 0, 0)`);
    await gameTime(.4);
    for (const [name, mod] of [['Alt', 1], ['Ctrl', 2], ['Meta', 4]]) { await keyMod('KeyF', mod); await keyMod('Digit1', mod); }
    await gameTime(.3);
    rep.ok(await p.evaluate(`__b.length === 0 && __c.length === 0 && cds.blink === 0`), 'Ctrl+F, Meta+F, Alt+F do not blink; Ctrl/Meta/Alt+1 do not cast', await p.evaluate('JSON.stringify({ b: __b.length, c: __c })'));
    await keyMod('KeyF', 8);
    rep.ok(await p.waitFor(`__b.length === 1`, 5000), 'Shift+F blinks (Shift is not a browser shortcut)');
    await keyMod('Digit3', 0); rep.ok(await p.waitFor(`__c.includes('meteor')`, 5000), 'setup check: 3 casts the meteor, both cooldowns now run');
    await p.waitFor('!player.cast', 30000);
    // setup: jump to the ending screen of a story (the boss is not under test)
    await p.evaluate(`story.on = true; story.t0 = time; showEnding(); __b.length = 0; __c.length = 0; window.__pos = [player.pos.x, player.pos.z]`);
    rep.ok(await p.evaluate(`!document.querySelector('#ending').hidden`), 'the ending screen is shown');
    const cdBlink = await p.evaluate('cds.blink'); await p.evaluate('cds.blink = 0; cds.fire = 0');
    await keyMod('KeyF', 0); await keyMod('Digit1', 0); await p.keyDown('KeyD'); await gameTime(.6); await p.keyUp('KeyD');
    rep.ok(await p.evaluate(`__b.length === 0 && __c.length === 0 && !player.cast && Math.hypot(player.pos.x - __pos[0], player.pos.z - __pos[1]) < 1e-6`), 'behind the ending screen F does not blink, 1 does not cast, holding D does not move the mage',
      await p.evaluate('JSON.stringify({ b: __b.length, c: __c, cast: player.cast && player.cast.id, moved: [player.pos.x - __pos[0], player.pos.z - __pos[1]] })'));
    await p.evaluate(`cds.blink = ${cdBlink}`); // setup: the blink cooldown left from before the ending (cleared above only so the ending check could not hide behind it)
    await p.clickSel('#endAgain');
    rep.ok(await p.waitFor(`story.on && story.act === 0 && document.querySelector('#ending').hidden`, 5000), 'the ending button starts a new game');
    rep.ok(await p.evaluate(`Object.values(cds).every((v) => v === 0)`), 'the new game starts with every cooldown ready (blink and meteor were still cooling down)', await p.evaluate('JSON.stringify(cds)'));
    rep.ok(p.errors.length === 0, 'blink safety: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function keyTapFlow() {
  // DEVLOG timeline #48: a real tap of a spell key, made while its cooldown is ready and nothing is paused, must always cast.
  // KEYTAPS=n sets the number of presses (default 100, 25 per key); every press is a keyDown + keyUp sent back to back (shorter than a frame).
  const N = +process.env.KEYTAPS || 100, ids = ['fire', 'bolt', 'meteor', 'blood'], code = { fire: 'Digit1', bolt: 'Digit2', meteor: 'Digit3', blood: 'Digit4' };
  const p = await openPage(url, { width: 800, height: 500 });
  try {
    await p.waitFor(`document.querySelector('#loading').hidden && !document.querySelector('#go').disabled`, 60000);
    await p.clickSel('#go'); rep.ok(await p.waitFor('running', 30000), 'key taps: free play started');
    // setup: harmless monsters far away, an unkillable mage, short cooldowns on 2-4 (the cooldown is not under test: every press waits until it is ready)
    await p.evaluate(`(() => { player.maxhp = player.hp = 1e9; for (const e of enemies) { e.pos.set(30, 0, 30); e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); }
      for (const id of ['bolt', 'meteor', 'blood']) EG.setSpellParams(id, { cd: .05 });
      window.__kt = []; EG.on('cast', (id) => __kt.push(id)); window.__snap = null;
      addEventListener('keydown', (e) => { if (/^Digit[1-4]$/.test(e.code)) __snap = { key: e.code, casting: player.cast && player.cast.id, cds: { ...cds } }; }, true); })()`);
    const sc = ['tap', 'tap while walking', 'right after another spell', 'tap while the mouse moves', 'tap while holding the left button'];
    const miss = {}, misses = [];
    for (let i = 0; i < N; i++) {
      const id = ids[i % 4], dir = ['KeyW', 'KeyA', 'KeyS', 'KeyD'][(i >> 2) % 4]; let s = sc[(i >> 2) % sc.length];
      if (s === sc[4] && id === 'fire') s = sc[0]; // a held left button already casts the fireball on its own
      await p.waitFor(`cds.${id} === 0 && running && !paused && !menuOpen && !dlg && !EG.isPaused()`, 8000);
      if (s === sc[1]) await p.keyDown(dir);
      if (s === sc[2]) { const o = ids[(i + 1 + (i >> 2) % 3) % 4]; await p.evaluate(`cds.${o} = 0`); await p.key(code[o], code[o].slice(-1)); await sleep((i * 37) % 250); }
      if (s === sc[3]) for (let k = 0; k < 3; k++) await p.mouse('mouseMoved', 250 + (i * 13 + k * 40) % 300, 150 + (i * 7) % 200);
      if (s === sc[4]) { await p.mouse('mouseMoved', 520, 180); await p.mouse('mousePressed', 520, 180); await p.waitFor(`player.cast && player.cast.id === 'fire'`, 3000); }
      const n0 = await p.evaluate('__kt.length');
      await p.key(code[id], code[id].slice(-1));
      if (s === sc[4]) await p.mouse('mouseReleased', 520, 180);
      if (s === sc[1]) await p.keyUp(dir);
      // the press counts as cast if the cast event for this spell arrives before the mage is idle again (a press during another cast may wait for that cast to end)
      // the wait ends as soon as the mage is idle; the 30 s cap is only for slow software rendering, where 血環's 1.9 s of game time took over 6 s of wall time on CI
      await p.waitFor(`__kt.slice(${n0}).includes('${id}') || !player.cast`, 30000);
      if (!(await p.evaluate(`__kt.slice(${n0}).includes('${id}')`))) { miss[s] = (miss[s] || 0) + 1; if (misses.length < 3) misses.push({ id, s, at: await p.evaluate('__snap') }); }
      if (i % 8 === 7) await p.evaluate('player.pos.set(0, 0, 0)'); // setup: keep the mage in the middle
    }
    const total = Object.values(miss).reduce((a, b) => a + b, 0);
    console.log(`  key taps: ${total} of ${N} presses did not cast (${(100 * total / N).toFixed(1)}%)`, JSON.stringify(miss));
    rep.ok(total === 0, `every one of ${N} real spell-key taps casts when the spell is ready (taps, walking, right after another cast, mouse moving, left button held)`, { miss, first: misses });
    rep.ok(p.errors.length === 0, 'key taps: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

// pixel sprites (kit/sprites.js) with the test atlases: real keys turn the sprite, a real click casts and the effect flipbooks come and go;
// the low-resolution page still aims where the cursor is (the canvas is shown at a whole-number scale, slightly smaller than the window)
async function spriteFlow() {
  for (const [mode, opts] of [['normal', {}], ['lowres', { pixelScreen: { rows: 360 } }]]) {
    const p = await openPage(url, { width: W, height: H, init: spriteInit(opts) });
    try {
      rep.ok(await p.waitFor(`!document.querySelector('#go').disabled && window.EGSprites && EGSprites.state.ready`, 30000), `sprites(${mode}): page with the test atlases boots`);
      await p.clickSel('#go');
      await p.evaluate(`for (const e of enemies) e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); player.maxhp = player.hp = 1e9;`); // setup: still monsters, no death
      // record every animation the player sprite shows, each frame, from now on
      await p.evaluate(`window.__anims = new Set(); (function f() { const d = EGSprites.debug(player); if (d) __anims.add(d.anim + ':' + d.dir + ':' + d.flip); requestAnimationFrame(f); })()`);
      if (mode === 'normal') for (const [code, dir, flip] of [['KeyS', 'down', false], ['KeyW', 'up', false], ['KeyD', 'right', false], ['KeyA', 'left', true]]) {
        await p.keyDown(code);
        const got = await p.waitFor(`__anims.has('walk:${dir}:${flip}') && EGSprites.debug(player).dir === '${dir}'`, 5000);
        await p.keyUp(code);
        rep.ok(got, `sprites: holding ${code.slice(3)} shows the walk cells facing ${dir}${flip ? ' (side row mirrored)' : ''}`);
      }
      if (mode === 'normal') rep.ok(await p.waitFor(`EGSprites.debug(player).anim === 'idle'`, 3000), 'sprites: letting go of the keys returns to idle');
      await p.evaluate('EG.clearEffects()');
      await p.mouse('mouseMoved', W / 2 + 120, H / 2 - 160); await p.mouse('mousePressed', W / 2 + 120, H / 2 - 160);
      const fly = await p.waitFor(`EGSprites.fxList.some(f => f.key === 'fireball') && projs.some(q => q.kind === 'fire')`, 5000);
      await p.mouse('mouseReleased', W / 2 + 120, H / 2 - 160);
      rep.ok(fly && await p.evaluate(`[...__anims].some(a => a.startsWith('cast:'))`), `sprites(${mode}): a real click shows the cast cells and a fireball flipbook`);
      rep.ok(await p.evaluate(`(() => { const q = projs.find(q => q.kind === 'fire'); return !q || q.vel.x > 0 && q.vel.z < 0; })()`), `sprites(${mode}): the fireball flies toward the cursor (up-right)`);
      rep.ok(await p.waitFor(`!projs.length && !player.cast && EGSprites.fxList.length === 0`, 15000), `sprites(${mode}): every effect flipbook is gone after the fireballs land`);
      if (mode === 'lowres') rep.ok(await p.evaluate(`EGSprites.state.lowRes && Number.isInteger(EGSprites.state.scale) && EGSprites.state.scale >= 2`), 'sprites(lowres): the page runs in low resolution at a whole-number scale');
      rep.ok(p.errors.length === 0, `sprites(${mode}): no console errors`, p.errors.slice(0, 3));
    } finally { await p.close(); }
  }
}

// night look (kit/look.js) with the test CONTENT.look and atlases: real keys walk while the light strengths keep following the engine and the
// decoration lights flicker; walking into the lone decoration with block stops at its edge; a real click casts; a lit tower shows no flame
async function lookFlow() {
  const p = await openPage(url, { width: W, height: H, init: lookInit({}, { sprites: {} }) });
  try {
    rep.ok(await p.waitFor(`!document.querySelector('#go').disabled && window.EGSprites && EGSprites.state.ready && window.EGLook && EGLook.state.decorReady`, 30000), 'look: page with the test look and atlases boots');
    await p.clickSel('#go');
    await p.evaluate(`for (const e of enemies) e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); player.maxhp = player.hp = 1e9; TOWERS[0].lit = true;
      window.__lk = { f0: EGLook.state.frames, b: new Set(), bad: 0 }; (function f() { const L = CONTENT.look, hq = EGPost.state.on ? L.highMul : 1;
        if (Math.abs(hemi.intensity - (.6 - .44 * dark) * SET.bright * L.hemi.mul * hq) > 1e-6) __lk.bad++; __lk.b.add(EGLook.groups[0].items[0].light.intensity.toFixed(4)); requestAnimationFrame(f); })()`);
    const x0 = await p.evaluate('player.pos.x');
    await p.keyDown('KeyD'); const walked = await p.waitFor(`player.pos.x > ${x0} + 1.5`, 8000); await p.keyUp('KeyD');
    const lk = await p.evaluate(`({ frames: EGLook.state.frames - __lk.f0, flicker: __lk.b.size, bad: __lk.bad, err: EGLook.state.err })`);
    rep.ok(walked && lk.frames >= 3 && lk.flicker >= 3 && lk.bad === 0 && !lk.err, 'look: holding D walks while every frame keeps ambient = engine x multipliers and the decoration lights flicker', lk);
    const I = await p.evaluate(`(() => { const I = EGLook.groups[2].items[0]; player.pos.set(I.x + 3, 0, I.z); camSnap = true; return { x: I.x, z: I.z }; })()`);
    await p.keyDown('KeyA'); await p.waitFor(`player.pos.x < ${I.x} + 1.3`, 3000); await sleep(400); await p.keyUp('KeyA');
    const stop = await p.evaluate(`Math.hypot(player.pos.x - ${I.x}, player.pos.z - ${I.z})`);
    rep.ok(stop >= 1.2 - 1e-6 && stop < 1.6, `look: walking into the decoration with block 0.8 stops at its edge (${stop.toFixed(2)} m from its centre)`);
    await p.evaluate(`player.pos.set(0, 0, 0); camSnap = true; EG.clearEffects();`); await sleep(100);
    await p.mouse('mouseMoved', W / 2 + 120, H / 2 - 160); await p.mouse('mousePressed', W / 2 + 120, H / 2 - 160);
    const fly = await p.waitFor(`projs.some(q => q.kind === 'fire')`, 5000); await p.mouse('mouseReleased', W / 2 + 120, H / 2 - 160);
    rep.ok(fly, 'look: a real click casts a fireball with the look module on');
    const fl = await p.evaluate(`new Promise((ok) => setTimeout(() => { const T = TOWERS[0]; ok({ near: ADD.list.filter((q) => Math.abs(q.x - T.x) < .6 && Math.abs(q.z - T.z) < .6 && q.y > 3).length,
      shown: ADD.list.filter((q) => Math.abs(q.x - T.x) < .6 && Math.abs(q.z - T.z) < .6 && q.y > 3 && (q.s0 > 0 || q.a0 > 0)).length }); }, 600))`);
    rep.ok(fl.near > 0 && fl.shown === 0, `look: the lit tower emits its flame invisibly (${fl.near} particles, none visible)`, fl);
    rep.ok(p.errors.length === 0, 'look: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function spellkitFlow() {
  const p = await openPage(url, { width: W, height: H, init: spellkitInit() });
  try {
    rep.ok(await p.waitFor(`!document.querySelector('#go').disabled && window.EGSpellkit && EGSpellkit.state.on`, 30000), 'spellkit: page with the test CONTENT.spellkit boots and the module is on');
    await p.clickSel('#go');
    const bar = await p.evaluate(`(() => { const t = document.querySelector('.sk[data-s="fire"]'), img = t.querySelector('img.egIcon'), r = img && img.getBoundingClientRect();
      return { name: t.querySelector('.n').textContent, label: t.querySelector('.m').textContent, icon: !!img && img.complete && img.naturalWidth === 4 && r.width === 18 }; })()`);
    rep.ok(bar.name === '測試焰' && bar.label === '穿透' && bar.icon, 'spellkit: the skill bar shows the pack\'s name, label and icon for the fireball', bar);
    // setup: still monsters, a sturdy mage, plain soil around the middle, and a listener that keeps the module's spell events
    await p.evaluate(`for (const e of enemies) e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); player.maxhp = player.hp = 1e9;
      for (const q of props) if (q.kind !== 'fence' && Math.hypot(q.x, q.z) < 14) { q.state = 'down'; if (q.ob) q.ob.r = 0; }
      for (let x = -12; x <= 12; x++) for (let z = -12; z <= 12; z++) { const i = cellOf(x + .5, z + .5); TT[i] = TER.SOIL; TM[i] = 0; paintCell(i); }
      window.__ev = []; EG.on('spell', (o) => __ev.push({ type: o.type, spell: o.spell, x: o.x, z: o.z, index: o.index, t: time }));`);
    // the screen point over a spot on the ground (the camera follows the mage, so read it each time)
    const at = async (x, z) => p.evaluate(`(() => { const v = new THREE.Vector3(${x}, 0, ${z}).project(camera); return [(v.x * .5 + .5) * innerWidth, (-v.y * .5 + .5) * innerHeight]; })()`);
    // 1. a real left click with seed 1.2: the fireball lands where the mouse points, waits, then blows
    await p.evaluate(`player.pos.set(0, 0, 0); camSnap = true; EG.setSpellParams('fire', { shots: 1, seed: 1.2 });`);
    // the first frame clears camSnap and draws from the new place; a fixed wait read the title camera on a busy machine
    const cam = await p.waitFor(`!camSnap && Math.hypot(camPos.x - player.pos.x, camPos.z - CAM_B * zoom - player.pos.z) < .01`, 15000);
    let [sx, sy] = await at(0, -6); await p.mouse('mouseMoved', sx, sy); await p.mouse('mousePressed', sx, sy);
    await p.waitFor(`EGSpellkit.skProjs.length > 0`, 3000); await p.mouse('mouseReleased', sx, sy);
    const seeded = await p.waitFor(`__ev.some((o) => o.type === 'seed')`, 5000), seed = await p.evaluate(`__ev.find((o) => o.type === 'seed')`);
    const blew = await p.waitFor(`__ev.some((o) => o.type === 'explode')`, 8000), boom = await p.evaluate(`__ev.find((o) => o.type === 'explode')`), dt = boom ? boom.t - seed.t : -1;
    rep.ok(cam && seeded && blew && Math.hypot(seed.x, seed.z + 6) < 1.2 && Math.abs(dt - 1.2) < 0.1, `spellkit: a real click lays a fireball seed at the mouse point that blows after its wait (${dt.toFixed(2)} s game time)`, await p.evaluate('__ev'));
    // 2. key 2 with fromSky: a warning ring at the mouse point, then a strike there
    await p.evaluate(`__ev.length = 0; EG.setSpellParams('bolt', { fromSky: 0.4 }); story.unlocked.add('bolt');`); [sx, sy] = await at(5, 3); await p.mouse('mouseMoved', sx, sy);
    await p.key('Digit2', '2', '2'); const warned = await p.waitFor(`scene.children.some((o) => o.userData.egSpellkit === 'warn')`, 3000);
    const struck = await p.waitFor(`__ev.some((o) => o.type === 'strike')`, 5000), st = await p.evaluate(`__ev.find((o) => o.type === 'strike')`);
    rep.ok(warned && struck && Math.hypot(st.x - 5, st.z - 3) < 1.2, 'spellkit: key 2 with fromSky shows a warning ring and strikes from the sky at the mouse point', st);
    // 3. key 3 with the line pattern: ten drops in a straight line toward the mouse, in order
    await p.evaluate(`__ev.length = 0; EG.setSpellParams('meteor', { pattern: 'line' }); story.unlocked.add('meteor');`); [sx, sy] = await at(-8, 0); await p.mouse('mouseMoved', sx, sy);
    await p.key('Digit3', '3', '3'); const landed = await p.waitFor(`__ev.filter((o) => o.type === 'land').length >= 10`, 20000);
    const line = await p.evaluate(`__ev.filter((o) => o.type === 'land').map((o) => [o.x, o.z, o.index])`);
    const ordered = line.every((q, i) => q[2] === i), straight = line.every((q) => Math.abs(q[1] - line[0][1]) < 0.3), spaced = line.every((q, i) => !i || Math.abs(Math.abs(q[0] - line[i - 1][0]) - 1.6) < 0.05);
    rep.ok(landed && ordered && straight && spaced, 'spellkit: key 3 with the line pattern drops ten meteors 1.6 m apart in a straight line toward the mouse', { landed, ordered, straight, spaced, line: line.map((q) => q.map((v) => +v.toFixed(2))) });
    // 4. key 4 with a fire wall: a ring of fire around the mage
    await p.evaluate(`EG.clearEffects(); story.unlocked.add('blood'); EG.setSpellParams('blood', { fireWall: 1.7 }); for (let x = -4; x <= 4; x++) for (let z = -4; z <= 4; z++) { const i = cellOf(player.pos.x + x + .5, player.pos.z + z + .5); TT[i] = TER.SOIL; TM[i] = 0; paintCell(i); }`);
    await p.key('Digit4', '4', '4'); const wall = await p.waitFor(`__ev.some((o) => o.type === 'wall')`, 3000);
    const ringOk = await p.evaluate(`(() => { let on = 0, n = 0; for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; n++; if (tileAt(player.pos.x + Math.cos(a) * 1.7, player.pos.z + Math.sin(a) * 1.7) === TER.FIRE) on++; } return on / n; })()`);
    rep.ok(wall && ringOk >= 0.8, `spellkit: key 4 with fireWall raises a ring of fire around the mage (${Math.round(ringOk * 100)} % of the circle burning)`);
    // 5. clicking the renamed skill tile still casts the fireball
    await p.evaluate(`__ev.length = 0; EG.resetSpellParams(); EG.setSpellParams('fire', { shots: 1, toAim: true }); cds.fire = 0;`); await sleep(400);
    await p.clickSel('.sk[data-s="fire"]'); rep.ok(await p.waitFor(`__ev.some((o) => o.type === 'explode' && o.spell === 'fire')`, 5000), 'spellkit: clicking the renamed fireball tile casts it');
    rep.ok(p.errors.length === 0, 'spellkit: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

async function sceneFlow() {
  // scene switch (EG.enterScene): inside a small round room the real keys and mouse work, the edge holds, the room's terrain reacts, blink stays in;
  // leaving brings the field back. Setup shortcuts (entering, leaving, parking monsters) are marked; every action under test is a real event.
  const p = await openPage(url, { width: W, height: H, init: 'window.CONTENT = window.CONTENT || {}; window.CONTENT.scenes = true;' });   // a pack that asks for kit/scene.js
  try {
    await p.waitFor(`document.querySelector('#loading').hidden && !document.querySelector('#go').disabled && typeof EG.enterScene === 'function'`, 60000);
    await p.clickSel('#go'); await sleep(200);
    // setup: no monsters, blink on, a room of radius 8 with a patch of wisp graves east of the middle
    const field = await p.evaluate(`(() => { for (const e of enemies) { e.pos.set(30, 0, 30); e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); } EG.enableBlink(true);
      window.__sc = []; EG.on('sceneEnter', (n) => __sc.push('in:' + n)); EG.on('sceneLeave', (n) => __sc.push('out:' + n)); player.pos.set(5, 0, 5);
      const ok = EG.enterScene({ name: 'e2e', shape: 'circle', r: 8, floor: 'SOIL', paint: [{ t: 'WISP', x: 0, z: -4, r: 1.6 }], spawn: [0, 2] });
      return { ok, n: enemies.length, props: props.filter((q) => q.g && q.g.visible).length }; })()`);
    rep.ok(field.ok && field.n === 0 && field.props === 0, 'scene: entering clears the monsters and hides the props', field);
    await p.keyDown('KeyD'); await p.waitFor(`player.pos.x > 7`, 5000); await sleep(500); await p.keyUp('KeyD');
    rep.ok(await p.evaluate(`Math.hypot(player.pos.x, player.pos.z) <= 8 && player.pos.x > 6.5`), 'scene: holding D walks the mage to the room edge and the edge holds');
    await p.keyDown('KeyA'); await p.waitFor(`player.pos.x < 0.5`, 6000); await p.keyUp('KeyA');
    // aim at the graves (a world point turned into screen pixels) and press the left button
    const aim = await p.evaluate(`(() => { const v = new THREE.Vector3(0.5, 0, -3.5).project(camera); return [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)]; })()`);
    const w0 = await p.evaluate(`TT.filter((t) => t === TER.WISP).length`);
    await p.mouse('mouseMoved', aim[0], aim[1]); await p.mouse('mousePressed', aim[0], aim[1]);
    await p.waitFor(`projs.some((q) => q.kind === 'fire') || cds.fire > 0`, 5000); await p.mouse('mouseReleased', aim[0], aim[1]);
    rep.ok(await p.waitFor(`TT.filter((t) => t === TER.WISP).length < ${w0}`, 8000), `scene: a fireball clicked onto the graves sets them off (${w0} graves before)`);
    // blink east from near the edge: the mage stays in the room
    await p.waitFor('cds.blink === 0', 5000); await p.keyDown('KeyD'); await p.waitFor(`player.pos.x > 5`, 5000); await p.key('KeyF', 'f', 'f'); await p.keyUp('KeyD'); await sleep(200);
    rep.ok(await p.evaluate(`Math.hypot(player.pos.x, player.pos.z) <= 8`), 'scene: D + F near the edge does not blink out of the room');
    // setup: leave
    const back = await p.evaluate(`(() => { EG.leaveScene(); return { x: player.pos.x, z: player.pos.z, props: props.filter((q) => q.g && q.g.visible).length, ev: __sc.join() }; })()`);
    rep.ok(Math.abs(back.x - 5) < 1e-9 && Math.abs(back.z - 5) < 1e-9 && back.props > 20 && back.ev === 'in:e2e,out:e2e', 'scene: leaving puts the mage where it entered and the props back', back);
    await p.keyDown('KeyD'); await p.waitFor(`player.pos.x > 12`, 6000); await p.keyUp('KeyD');
    rep.ok(await p.evaluate(`player.pos.x > 12`), 'scene: back on the field the mage walks past the old room edge');
    // the scene's own props: setup enters a room with a tomb to the east and a tree to the north; walking and the fireball are real input
    const n0 = await p.evaluate(`props.length`);
    rep.ok(await p.evaluate(`EG.enterScene({ name: 'yard', shape: 'circle', r: 9, floor: 'SOIL', spawn: [0, 3], props: [{ kind: 'tomb', x: 4, z: 3, rot: 90 }, { kind: 'tree', x: 0, z: -3 }, { kind: 'fence', rot: 0, at: [[-2, -7], [0, -7], [2, -7]] }] }) && props.filter((q) => !q.off).length === 5`), 'scene props: a room with a tomb, a tree and three fence segments');
    await p.keyDown('KeyD'); await p.waitFor(`player.pos.x > 2.4`, 5000); await sleep(700); await p.keyUp('KeyD');
    const stop = await p.evaluate(`({ x: player.pos.x, r: props.find((q) => !q.off && q.kind === 'tomb').ob.r })`);
    rep.ok(stop.x > 2.4 && stop.x <= 4 - stop.r - 0.4 + 1e-6, 'scene props: holding D, the tomb stops the mage', stop);
    await p.keyDown('KeyA'); await p.waitFor(`player.pos.x < 0.3`, 6000); await p.keyUp('KeyA');
    const at = await p.evaluate(`(() => { const v = new THREE.Vector3(0, 0, -3).project(camera); return [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)]; })()`);
    await p.evaluate(`spawnEnemy('spider', 0, -1.6, 1); { const e = enemies[enemies.length - 1]; e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); e.pos.set(0, e.pos.y, -1.6); }`);   // setup: a monster in front of the tree (a fireball goes off on monsters)
    await p.waitFor('!(cds.fire > 0)', 5000); await p.mouse('mouseMoved', at[0], at[1]); await p.mouse('mousePressed', at[0], at[1]);
    const lit = await p.waitFor(`props.find((q) => !q.off && q.kind === 'tree').state !== 'up'`, 8000); await p.mouse('mouseReleased', at[0], at[1]);
    rep.ok(lit, 'scene props: a fireball clicked at the monster in front of the tree sets the tree on fire');
    rep.ok(await p.waitFor(`props.find((q) => !q.off && q.kind === 'tree').state === 'down'`, 25000), 'scene props: the tree burns out and falls');
    const left = await p.evaluate(`(() => { EG.leaveScene(); return { n: props.length, up: props.filter((q) => q.kind === 'tree' && q.state === 'up').length, trees: props.filter((q) => q.kind === 'tree').length, off: props.filter((q) => q.off).length }; })()`);
    rep.ok(left.n === n0 && left.off === 0 && left.up === left.trees, 'scene props: gone after leaving, every tree of the field still stands', left);
    rep.ok(p.errors.length === 0, 'scene: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

// engine fields of DEVLOG #55 on the page with every new field set (tests/lib/fields-fixture.js): real clicks and keys only for the action
// under test. A fireball clicked to the left reports its spawn and end and its flipbook mirrors; a spider that reaches the mage shows its
// attack pose; a trembling lizard in the fireball's path still takes the hit and dies with the death flipbook; walking onto loot plays the
// pickup flipbook on the ui sound route; standing on lava ends the run with the content pack's lava tip
async function fieldsFlow() {
  const p = await openPage(url, { width: W, height: H, init: fieldsInit() + '\n' + spellkitInit() });
  try {
    rep.ok(await p.waitFor(`!document.querySelector('#go').disabled && window.EGSprites && EGSprites.state.ready && window.EGSpellkit && EGSpellkit.state.on`, 30000), 'fields: page with every new field boots');
    await p.clickSel('#go');
    // setup: no waves, an immortal mage, a record of events, flipbook keys and monster animations every frame
    await p.evaluate(`waveTimer = 1e9; clearWorld(); player.maxhp = player.hp = 1e9; player.pos.set(0, 0, 0); camSnap = true;
      window.__f = { ev: [], fx: new Set(), anims: new Set() }; for (const n of ['projSpawn', 'projEnd', 'enemyAttack', 'pickup']) EG.on(n, (x) => __f.ev.push(n + (x && x.why ? ':' + x.why : '')));
      (function f() { for (const q of EGSprites.fxList) __f.fx.add(q.key + (q.flip ? ':flip' : '')); for (const e of enemies) { const d = EGSprites.debug(e); if (d) __f.anims.add(e.type + ':' + d.anim); } requestAnimationFrame(f); })();`);
    await sleep(200);
    await p.mouse('mouseMoved', W / 2 - 220, H / 2); await p.mouse('mousePressed', W / 2 - 220, H / 2);
    const shot = await p.waitFor(`__f.ev.includes('projSpawn') && __f.fx.has('fireball:flip')`, 5000); await p.mouse('mouseReleased', W / 2 - 220, H / 2);
    rep.ok(shot, 'fields: a real click to the left spawns a fireball (projSpawn) whose flipbook is mirrored');
    rep.ok(await p.waitFor(`__f.ev.some((e) => e.startsWith('projEnd:'))`, 8000), 'fields: the fireball reports its end');
    await p.evaluate(`spawnEnemy('spider', 2, 0, 1); enemies.at(-1).T = Object.assign({}, enemies.at(-1).T, { dmg: 1 });`);   // setup: a spider beside the mage
    rep.ok(await p.waitFor(`__f.ev.includes('enemyAttack') && __f.anims.has('spider:pose:attack')`, 8000), 'fields: the spider strikes (enemyAttack) and shows its attack pose');
    const L = await p.evaluate(`(() => { clearWorld(); player.pos.set(0, 0, 0); spawnEnemy('lizard', 6, 0, 1); const e = enemies.at(-1); e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 }); e.hp = 1;
      EG.clearEffects(); EG.jolt(e, 'tremble', { secs: 10 }); window.__liz = e; return { x: e.pos.x, z: e.pos.z }; })()`);
    await sleep(200); const ax = W / 2 + 140, ay = H / 2 - 10;
    const L1 = await p.evaluate(`({ x: __liz.pos.x, z: __liz.pos.z })`); await sleep(300);   // settled (a prop near the spawn point may push it out first)
    const still = await p.evaluate(`EG.jolting(__liz) && __liz.pos.x === ${L1.x} && __liz.pos.z === ${L1.z}`);   // trembling moves the picture, not the monster
    const stillWhy = await p.evaluate(`JSON.stringify({ j: EG.jolting(__liz), x: __liz.pos.x, z: __liz.pos.z, x0: ${L1.x}, z0: ${L1.z}, spawn: ${JSON.stringify(L)} })`);
    await p.mouse('mouseMoved', ax, ay); await p.mouse('mousePressed', ax, ay); await p.waitFor(`projs.length > 0 || !__liz.alive`, 3000); await p.mouse('mouseReleased', ax, ay);
    const died = await p.waitFor(`!__liz.alive`, 8000);
    rep.ok(still && died && await p.evaluate(`__f.ev.includes('projEnd:hit') && __f.fx.has('death')`), 'fields: a trembling lizard keeps its place, is hit by the fireball and dies with the death flipbook',
      await p.evaluate(`JSON.stringify({ still: ${stillWhy}, alive: __liz.alive, fx: [...__f.fx], ev: __f.ev.slice(-6) })`));
    await p.evaluate(`clearWorld(); EG.clearEffects(); player.pos.set(0, 0, 0); camSnap = true; dropLoot(new THREE.Vector3(3, 0, 0), 1);
      window.__route = null; const pk = sfx.pick, t0 = tone; let inPick = false;   // the route is set inside the engine's own wrapper: read it where the pick sound plays its tones
      tone = function () { if (inPick) __route = egRt; return t0.apply(this, arguments); }; sfx.pick = Object.assign(function () { inPick = true; try { return pk.apply(this, arguments); } finally { inPick = false; } }, pk);`);
    await p.keyDown('KeyD'); const got = await p.waitFor(`__f.ev.includes('pickup')`, 6000); await p.keyUp('KeyD');
    rep.ok(got && await p.waitFor(`__f.fx.has('pickup')`, 2000) && await p.evaluate(`__route === 'ui'`), 'fields: walking onto loot plays the pickup flipbook and its sound goes on the ui route',
      await p.evaluate(`JSON.stringify({ got: ${got}, route: __route, fx: [...__f.fx] })`));
    await p.evaluate(`player.maxhp = player.hp = 5; for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) setT(cellOf(player.pos.x + x, player.pos.z + z), TER.LAVA, 99);`);   // setup: lava underfoot (lava with no time left cools at once)
    rep.ok(await p.waitFor(`!document.querySelector('#dead').hidden`, 15000) && await p.evaluate(`document.querySelector('#deadTip').textContent === '提示：內容包的熔岩提示。'`), 'fields: standing on lava ends the run with the content pack\'s lava tip',
      await p.evaluate(`JSON.stringify({ tip: document.querySelector('#deadTip').textContent, hp: player.hp, tile: TT[cellOf(player.pos.x, player.pos.z)], lava: TER.LAVA })`));
    rep.ok(p.errors.length === 0, 'fields: no console errors', p.errors.slice(0, 3));
  } finally { await p.close(); }
}

const only = (process.argv.find((a) => a.startsWith('--only=')) || '').slice(7);
try { if (only === 'keytaps') await keyTapFlow(); else if (only === 'blinksafety') await blinkSafetyFlow(); else if (only === 'sprites') await spriteFlow(); else if (only === 'look') await lookFlow(); else if (only === 'spellkit') await spellkitFlow(); else if (only === 'scene') await sceneFlow(); else if (only === 'fields') await fieldsFlow(); else { await storyFlow(); await freeFlow(); await terrainFlow(); await menusFlow(); await touchFlow(); await blinkFlow(); await blinkSafetyFlow(); await keyTapFlow(); await sceneFlow(); if (!live) { await spriteFlow(); await lookFlow(); await spellkitFlow(); await fieldsFlow(); } } }
catch (e) { rep.ok(false, 'e2e crashed', e.message); }
finally { srv?.close(); }
process.exit(rep.done() ? 1 : 0);
