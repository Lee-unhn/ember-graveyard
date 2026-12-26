#!/usr/bin/env node
// Screen self-check loop: open every menu/result screen at desktop and phone size, screenshot it, and assert
// the layout rules a human reviewer would otherwise eyeball (card inside the viewport, no sideways scroll,
// buttons big enough to tap, nothing behind the title screen, zero console errors).
//   node tests/screens.mjs                  screenshots go to .screens/ (gitignored) for a quick look
//   node tests/screens.mjs --save=p3a       also copy them to docs/screens/p3a/ (kept in the repo, course material)
//   node tests/screens.mjs https://...      check a deployed copy
import { mkdirSync, writeFileSync, copyFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { ROOT, serve, openPage, reporter, sleep, spriteInit, lookInit, spellkitInit, fieldsInit } from './lib/browser.mjs';

const args = process.argv.slice(2);
const remote = args.find((a) => /^https?:/.test(a));
const save = (args.find((a) => a.startsWith('--save=')) || '').slice(7);
const R = reporter('screens' + (remote ? ' @ ' + remote : ''));
const OUT = join(ROOT, '.screens'); mkdirSync(OUT, { recursive: true });

// each scene: how to reach it, which overlay must be on top (null = gameplay view)
// [name, js to reach it, overlay that must be on top, js to undo, overlays allowed underneath]
const SCENES = [
  ['loading', `$('#loading').hidden=false`, '#loading', `$('#loading').hidden=true`, ['intro']],
  ['title', `1`, '#intro'],
  ['title-continue', `writeSave(2);refreshTitle()`, '#intro', `clearSave();refreshTitle()`],
  ['settings', `openSub('settings','intro')`, '#settings', `backSub('settings')`],
  ['help', `openSub('help','intro')`, '#help', `backSub('help')`],
  ['credits', `openSub('credits','intro')`, '#credits', `backSub('credits')`],
  ['play-terrain', `startFree();player.maxhp=player.hp=1e9;for(const e of enemies)killEnemy(e);enemies.length=0;
    const C=(x,z)=>(Math.round(z)+GH)*GN+Math.round(x)+GH;
    for(let x=-9;x<=9;x++)for(let z=-9;z<=9;z++){if(Math.hypot(x-4,z-3)<3.3)setT(C(x,z),TER.LAVA,30);else if(Math.hypot(x+4,z-2)<3)setT(C(x,z),TER.WATER);else if(Math.hypot(x,z+5)<2.4)setT(C(x,z),TER.BLOOD)}
    caAcc=-1e9;zoom=.6`, null],
  ['pause', `togglePause(true)`, '#pause'],
  ['pause-confirm', `$('#pTitle').click()`, '#pause', `$('#pNo').click()`],
  ['result', `togglePause(false);story.actT0=time-95;story.actKills0=player.kills-23;story.actTk0=terrainKills-6;story.actLoot0=pickups-2;story.bestChain=3;showResult(0,null)`, '#result', `closeResult()`],
  ['dead', `caAcc=0;player.hp=1;hurtPlayer(5,'熔岩')`, '#dead'],
  // F14: the same HUD checks without touch controls (a desktop browser zoomed to 200% is 640 x 400 CSS pixels) and in the middle of an act, not only at the boss
  ['fight-hud-desktop', `startStory(0);while(dlg)endDialog();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});logic(.1)`, null],
  ['boss-hud-desktop', `startStory(0);while(dlg)endDialog();player.maxhp=player.hp=1e9;startBoss();for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});logic(.1)`, null],
  // optional blink move switched on (DEVLOG timeline #47): a fifth skill tile right after a blink, on the desktop bar and (below) on the touch bar
  ['blink-hud-desktop', `EG.enableBlink(true);startFree();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});cds.blink=0;EG.blink(1,0);logic(.1)`, null, `EG.enableBlink(false)`],
  ['touch-play', `document.querySelector('#dead').hidden=true;EGControls.enableTouch();startFree();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0})`, null],
  // boss fight on a phone: the objective bar and the boss health bar must not cover each other or the status panel, the bag/pause buttons or the rotate hint (DEVLOG #84)
  ['boss-hud', `EGControls.enableTouch();startStory(0);while(dlg)endDialog();player.maxhp=player.hp=1e9;startBoss();for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});logic(.1)`, null],
  ['fight-hud', `startStory(0);while(dlg)endDialog();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});logic(.1)`, null],  ['blink-hud', `EG.enableBlink(true);startFree();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});cds.blink=0;EG.blink(-1,0);logic(.1)`, null, `EG.enableBlink(false)`],
];

const LAYOUT = (sel) => `(() => {
  const vw = innerWidth, vh = innerHeight, out = { sideScroll: document.scrollingElement.scrollWidth > vw + 1 };
  const onTitle = !document.querySelector('#intro').hidden; // judge by what is on screen, not by the class the page sets
  const titleHud = onTitle ? [...document.querySelectorAll('.hud')].filter((e) => { const r = e.getBoundingClientRect(); return getComputedStyle(e).display !== 'none' && r.width * r.height > 0; }).length : 0;
  out.titleHud = titleHud;
  // gameplay HUD blocks that are on screen must not overlap each other and must stay inside the viewport
  const hudIds = ['#status', '#objective', '#bossbar', '#bottom', '#hint', '#chainTag', '#touchBtns', '#rotateHint'], seen = [];
  for (const id of hudIds) { const e = document.querySelector(id); if (!e || e.hidden || getComputedStyle(e).display === 'none') continue; const r = e.getBoundingClientRect(); if (r.width * r.height > 0) seen.push([id, r]); }
  out.hudOverlap = []; out.hudOutside = seen.filter(([, r]) => r.left < -1 || r.right > vw + 1).map(([id]) => id);
  for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) { const a = seen[i][1], b = seen[j][1]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.hudOverlap.push(seen[i][0] + ' x ' + seen[j][0]); }
  out.bossShown = !document.querySelector('#bossbar').hidden;
  // touch mode: every on-screen touch control is at least 44 px and fully inside the screen
  out.smallTouch = document.body.classList.contains('touch') ? [...document.querySelectorAll('#touchBtns button, .sk')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect())
    .filter((r) => r.width < 44 || r.height < 44 || r.left < 0 || r.right > vw + 1 || r.bottom > vh + 1).length : 0;
  if (${JSON.stringify(sel)}) {
    const o = document.querySelector(${JSON.stringify(sel)}); out.visible = !!o && !o.hidden && getComputedStyle(o).display !== 'none';
    const card = o && o.querySelector('.card'); const b = card && card.getBoundingClientRect();
    out.cardInside = !!b && b.left >= -1 && b.right <= vw + 1 && b.top >= -1;
    out.cardScrollable = !!b && (b.bottom <= vh + 1 || card.scrollHeight > card.clientHeight || o.scrollHeight > o.clientHeight);
    out.smallButtons = [...o.querySelectorAll('button:not([hidden])')].filter((e) => e.offsetParent).map((e) => e.getBoundingClientRect())
      .filter((r) => r.width < 24 || r.height < 24).length;
    out.others = [...document.querySelectorAll('.overlay')].filter((e) => e !== o && !e.hidden && getComputedStyle(e).display !== 'none').map((e) => e.id);
  }
  return out; })()`;

const srv = remote ? null : await serve();
const url = remote || `http://127.0.0.1:${srv.address().port}/index.html`;
const files = [];
const HUD_SCENES = ['fight-hud-desktop', 'boss-hud-desktop', 'boss-hud', 'fight-hud', 'blink-hud-desktop', 'blink-hud'];
const spritesOnly = args.includes('--sprites-only'), sceneOnly = args.includes('--scene-only');   // --scene-only: only the scene-switch shots
const fieldsOnly = args.includes('--fields-only');   // --fields-only: only the engine-field shots (DEVLOG timeline #55)
for (const [vp, w, h, only] of spritesOnly || sceneOnly || fieldsOnly ? [] : [['desktop', 1280, 720], ['phone', 375, 667], ['phone-narrow', 320, 568, ['boss-hud']], ['phone-landscape', 667, 375, ['boss-hud']],
  ['zoom-200', 640, 400, HUD_SCENES], ['phone-tall', 375, 812, HUD_SCENES], ['phone-wide', 812, 375, HUD_SCENES]]) {
  const page = await openPage(url, { width: w, height: h });
  try {
    R.ok(await page.waitFor(`document.querySelector('#loading').hidden && !document.querySelector('#go').disabled`, 60000), `${vp}: loading screen finishes and unlocks the buttons`);
    await page.evaluate(`try{localStorage.clear()}catch(e){}`);
    let n = 0;
    for (const [name, js, sel, after, under = []] of SCENES) {
      if (only && !only.includes(name)) continue;
      await page.evaluate(js);
      if (name === 'dead') await page.waitFor(`!document.querySelector('#dead').hidden`, 5000);
      await sleep(500);
      const f = join(OUT, `${vp}-${String(n++).padStart(2, '0')}-${name}.jpg`);
      writeFileSync(f, Buffer.from((await page.send('Page.captureScreenshot', { format: 'jpeg', quality: 82 })).result.data, 'base64')); files.push(f);
      const L = await page.evaluate(LAYOUT(sel));
      const bad = [];
      if (L.sideScroll) bad.push('page scrolls sideways');
      if (L.titleHud) bad.push(`${L.titleHud} battle HUD panels behind the title`);
      if (L.smallTouch) bad.push(`${L.smallTouch} touch controls under 44 px or off screen`);
      if (name.startsWith('boss-hud') || name.startsWith('fight-hud') || name.startsWith('blink-hud')) {
        if (name.startsWith('boss-hud') && !L.bossShown) bad.push('boss health bar is not shown');
        if (L.hudOverlap.length) bad.push('HUD blocks overlap: ' + L.hudOverlap.join(', '));
        if (L.hudOutside.length) bad.push('HUD blocks leave the screen sideways: ' + L.hudOutside.join(', '));
      }
      if (sel) {
        if (!L.visible) bad.push(sel + ' not visible');
        if (!L.cardInside) bad.push('card leaves the viewport');
        if (!L.cardScrollable) bad.push('card cut off at the bottom with no scroll');
        if (L.smallButtons) bad.push(`${L.smallButtons} buttons under 24px`);
        const extra = L.others.filter((id) => !under.includes(id));
        if (extra.length) bad.push('other overlays also open: ' + extra.join(','));
      }
      R.ok(bad.length === 0, `${vp}: ${name}`, bad.join('; '));
      if (after) await page.evaluate(after);
    }
    R.ok(page.errors.length === 0, `${vp}: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
}

// pixel sprites (kit/sprites.js) with the test atlases: play view at full resolution and with the whole screen in low resolution.
// The low-resolution shot is read back pixel by pixel: inside the play area every k x k block (k = the scale) must be one colour.
const pngRGBA = (buf) => { // minimal PNG reader (8-bit RGB / RGBA, the formats Chrome writes): returns { w, h, px(x, y) -> [r, g, b] }
  let o = 8, w = 0, h = 0, ct = 0; const idat = [];
  while (o < buf.length) { const n = buf.readUInt32BE(o), t = buf.toString('latin1', o + 4, o + 8), d = buf.subarray(o + 8, o + 8 + n); o += 12 + n;
    if (t === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (t === 'IDAT') idat.push(d); else if (t === 'IEND') break; }
  const bpp = ct === 6 ? 4 : 3, raw = inflateSync(Buffer.concat(idat)), stride = w * bpp, out = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) { const f = raw[y * (stride + 1)], src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) { const a = x >= bpp ? out[y * stride + x - bpp] : 0, b = y ? out[(y - 1) * stride + x] : 0, c = x >= bpp && y ? out[(y - 1) * stride + x - bpp] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      out[y * stride + x] = (src[x] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255; } }
  return { w, h, px: (x, y) => [...out.subarray(y * stride + x * bpp, y * stride + x * bpp + 3)] };
};
for (const [vp, w, h] of [['desktop', 1280, 720], ['phone', 375, 667]]) for (const [mode, opts] of [['sprites', {}], ['sprites-lowres', { pixelScreen: { rows: 360 } }]]) {
  if (remote || sceneOnly || fieldsOnly) break;
  const page = await openPage(url, { width: w, height: h, mobile: vp === 'phone', init: spriteInit(opts) });
  try {
    R.ok(await page.waitFor(`!document.querySelector('#go').disabled && window.EGSprites && EGSprites.state.ready`, 60000), `${vp}: ${mode}: test atlases loaded`);
    await page.evaluate(`try{localStorage.clear()}catch(e){};startFree();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});
      for(const [x,z] of [[2.5,-2],[-2.5,-1.5],[0,-4]]){spawnEnemy('spider',x,z,1);const e=enemies[enemies.length-1];e.T=Object.assign({},e.T,{speed:0,dmg:0})}
      const C=(x,z)=>(Math.round(z)+GH)*GN+Math.round(x)+GH;for(let x=-6;x<=6;x++)for(let z=-6;z<=2;z++){if(Math.hypot(x-3,z+3)<2)setT(C(x,z),TER.LAVA,30);else if(Math.hypot(x+3,z+2)<1.8)setT(C(x,z),TER.WATER)}caAcc=-1e9;
      window.__fr=0;(function f(){__fr++;requestAnimationFrame(f)})()`);
    await page.waitFor(`EGSprites.state.actors >= 4 && __fr > 6`, 10000); // a few drawn frames, counted by the page itself
    const png = Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64');
    const f = join(OUT, `${vp}-${mode}.png`); writeFileSync(f, png); files.push(f);
    const L = await page.evaluate(`(() => { const d = EGSprites.debug(player); return { side: document.scrollingElement.scrollWidth > innerWidth + 1, k: EGSprites.state.scale, low: EGSprites.state.lowRes, cw: parseFloat(canvas.style.width) || innerWidth, ch: parseFloat(canvas.style.height) || innerHeight, shown: !!d && d.visible, actors: EGSprites.state.actors }; })()`);
    // the block check reads the canvas alone: page overlays (toast, damage numbers, panels) are hidden for a second shot
    const only = mode === 'sprites-lowres' ? (await page.evaluate(`(() => { const st = document.createElement('style'); st.id = 'egOnlyCanvas'; st.textContent = 'body * { visibility: hidden !important } #c { visibility: visible !important }'; document.head.appendChild(st); return 1; })()`),
      await page.waitFor(`(window.__fr0 = window.__fr0 || __fr) && __fr > __fr0 + 2`, 5000), Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')) : png;
    const img = pngRGBA(only), bad = [];
    if (L.side) bad.push('page scrolls sideways'); if (!L.shown) bad.push('player sprite not shown');
    let lum = 0, lum2 = 0, n = 0; for (let y = 0; y < img.h; y += 7) for (let x = 0; x < img.w; x += 7) { const [r, g, b] = img.px(x, y), l = .3 * r + .59 * g + .11 * b; lum += l; lum2 += l * l; n++; }
    const std = Math.sqrt(lum2 / n - (lum / n) ** 2); if (std < 4) bad.push(`blank picture (luminance std ${std.toFixed(1)})`);
    if (mode === 'sprites-lowres') {
      if (!L.low || !Number.isInteger(L.k) || L.k < 2) bad.push('not in low resolution at a whole-number scale ' + L.k);
      // the middle of the play area (HUD panels sit at the edges): every k x k block aligned to the canvas corner must be one colour
      let blocks = 0, mixed = 0; const k = L.k, x0 = Math.ceil(L.cw * .2 / k) * k, x1 = Math.floor(L.cw * .8 / k) * k, y0 = Math.ceil(L.ch * .3 / k) * k, y1 = Math.floor(L.ch * .7 / k) * k;
      for (let y = y0; y < y1; y += k) for (let x = x0; x < x1; x += k) { const c = img.px(x, y).join(); blocks++; for (let j = 0; j < k && c; j++) for (let i = 0; i < k; i++) if (img.px(x + i, y + j).join() !== c) { mixed++; j = k; break; } }
      if (mixed / blocks > .01) bad.push(`${mixed} of ${blocks} ${k}x${k} blocks are not one colour`);
      R.ok(bad.length === 0, `${vp}: ${mode}: ${blocks} blocks checked at x${k}, ${mixed} mixed`, bad.join('; '));
    } else R.ok(bad.length === 0, `${vp}: ${mode}: play view with ${L.actors} sprites`, bad.join('; '));
    R.ok(page.errors.length === 0, `${vp}: ${mode}: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
}
// night look (kit/look.js) with the test atlases: the play view with decorations, a lit tower with its halo and no flame, a lava pool glowing
for (const [vp, w, h] of [['desktop', 1280, 720], ['phone', 375, 667]]) {
  if (remote || sceneOnly || fieldsOnly) break;
  const page = await openPage(url, { width: w, height: h, mobile: vp === 'phone', init: lookInit({}, { sprites: {} }) });
  try {
    R.ok(await page.waitFor(`!document.querySelector('#go').disabled && window.EGSprites && EGSprites.state.ready && window.EGLook && EGLook.state.decorReady`, 60000), `${vp}: look: test look and atlases loaded`);
    await page.evaluate(`try{localStorage.clear()}catch(e){};startFree();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});
      const T=TOWERS[0];T.lit=true;player.pos.set(T.x,0,T.z+5);camSnap=true;const C=(x,z)=>cellOf(x+.5,z+.5);for(let x=-2;x<=2;x++)for(let z=1;z<=3;z++)setT(C(T.x+x+4,T.z+z),TER.LAVA,30);caAcc=-1e9;
      window.__fr=0;(function f(){__fr++;requestAnimationFrame(f)})()`);
    await page.waitFor(`__fr > 8`, 10000);
    const png = Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64');
    const f = join(OUT, `${vp}-look.png`); writeFileSync(f, png); files.push(f);
    const L = await page.evaluate(`(() => { const T = TOWERS[0], v = new THREE.Vector3(); const onScreen = (x, y, z) => { v.set(x, y, z).project(camera); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1; };
      return { side: document.scrollingElement.scrollWidth > innerWidth + 1, decor: EGLook.decor.filter((I) => I.m && I.m.visible && onScreen(I.x, .5, I.z)).length,
        halo: EGLook.halos.some((h) => h.owner === T && h.m.visible), flame: ADD.list.filter((q) => Math.abs(q.x - T.x) < .6 && Math.abs(q.z - T.z) < .6 && q.y > 3 && q.a0 > 0).length, err: EGLook.state.err }; })()`);
    const img = pngRGBA(png), bad = [];
    if (L.side) bad.push('page scrolls sideways'); if (L.decor < 2) bad.push(`decorations on screen ${L.decor}`); if (!L.halo) bad.push('no halo on the lit tower'); if (L.flame) bad.push(`${L.flame} visible flame particles`); if (L.err) bad.push(L.err);
    let lum = 0, lum2 = 0, n = 0; for (let y = 0; y < img.h; y += 7) for (let x = 0; x < img.w; x += 7) { const [r, g, b] = img.px(x, y), l = .3 * r + .59 * g + .11 * b; lum += l; lum2 += l * l; n++; }
    const std = Math.sqrt(lum2 / n - (lum / n) ** 2); if (std < 4) bad.push(`blank picture (luminance std ${std.toFixed(1)})`);
    R.ok(bad.length === 0, `${vp}: look: play view with ${L.decor} decorations on screen, the lit tower's halo, no visible flame`, bad.join('; '));
    R.ok(page.errors.length === 0, `${vp}: look: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
}
// terrain actions and spell extensions (kit/spellkit.js): the skill bar with the pack's name, label and icon, and the act result
// with the "terrain assist" row; nothing may overflow at desktop or phone width
for (const [vp, w, h] of [['desktop', 1280, 720], ['phone', 375, 667]]) {
  if (remote || sceneOnly || fieldsOnly) break;
  const page = await openPage(url, { width: w, height: h, mobile: vp === 'phone', init: spellkitInit() });
  try {
    R.ok(await page.waitFor(`!document.querySelector('#go').disabled && window.EGSpellkit && EGSpellkit.state.on`, 60000), `${vp}: spellkit: test CONTENT.spellkit loaded`);
    await page.evaluate(`try{localStorage.clear()}catch(e){};startStory();while(dlg)endDialog();player.maxhp=player.hp=1e9;window.__fr=0;(function f(){__fr++;requestAnimationFrame(f)})()`);
    await page.waitFor(`__fr > 8`, 10000);
    let png = Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'); let f = join(OUT, `${vp}-spellkit-bar.png`); writeFileSync(f, png); files.push(f);
    const B = await page.evaluate(`(() => { const t = document.querySelector('.sk[data-s="fire"]'), r = t.getBoundingClientRect(), i = t.querySelector('img.egIcon'), ir = i && i.getBoundingClientRect(), bar = document.querySelector('#skills').getBoundingClientRect();
      return { side: document.scrollingElement.scrollWidth > innerWidth + 1, icon: !!i && ir.width > 0 && ir.left >= r.left - .5 && ir.right <= r.right + .5 && ir.top >= r.top - .5 && ir.bottom <= r.bottom + .5,
        clear: (() => { const k = t.querySelector('.k').getBoundingClientRect(); return !i || ir.left >= k.right || ir.bottom <= k.top || ir.top >= k.bottom; })(), inView: bar.left >= -.5 && bar.right <= innerWidth + .5 && bar.bottom <= innerHeight + .5, name: t.querySelector('.n').textContent, over: t.scrollWidth > t.clientWidth + 1 }; })()`);
    const bad = []; if (B.side) bad.push('page scrolls sideways'); if (!B.icon) bad.push('icon missing or outside its tile'); if (!B.inView) bad.push('skill bar leaves the screen'); if (B.over) bad.push('fire tile overflows'); if (!B.clear) bad.push('icon covers the key hint'); if (B.name !== '測試焰') bad.push('name ' + B.name);
    R.ok(bad.length === 0, `${vp}: spellkit: the skill bar shows the pack name and icon inside the tile, clear of the key hint`, bad.join('; '));
    await page.evaluate(`EGSpellkit.state.assists = EGSpellkit.state.act0 + 3; showResult(0, null);`); await sleep(200);
    png = Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'); f = join(OUT, `${vp}-spellkit-result.png`); writeFileSync(f, png); files.push(f);
    const Rr = await page.evaluate(`(() => { const rows = [...document.querySelectorAll('#rTab tr')], box = document.querySelector('#result .card') || document.querySelector('#result'), b = box.getBoundingClientRect(), a = rows.find((r) => r.textContent.startsWith('地形助攻'));
      return { idx: rows.indexOf(a), text: a ? a.textContent : '', fits: rows.every((r) => { const q = r.getBoundingClientRect(); return q.left >= b.left - .5 && q.right <= b.right + .5; }), side: document.scrollingElement.scrollWidth > innerWidth + 1, btn: (() => { const q = document.querySelector('#rNext').getBoundingClientRect(); return q.bottom <= innerHeight + .5 && q.top >= 0; })() }; })()`);
    const bad2 = []; if (Rr.idx !== 3) bad2.push('assist row at ' + Rr.idx); if (!/3 隻/.test(Rr.text)) bad2.push('text ' + Rr.text); if (!Rr.fits) bad2.push('a row leaves the card'); if (Rr.side) bad2.push('page scrolls sideways'); if (!Rr.btn) bad2.push('next button off screen');
    R.ok(bad2.length === 0, `${vp}: spellkit: the act result lists the terrain assists right after the terrain kills and still fits`, bad2.join('; '));
    R.ok(page.errors.length === 0, `${vp}: spellkit: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
}
const SCENES_INIT = 'window.CONTENT = window.CONTENT || {}; window.CONTENT.scenes = true;';   // a content pack that asks for kit/scene.js
// scene switch (EG.enterScene): a round room on the demo page and on the look page with pixel tiles; outside the room the ground is dark,
// inside it is not, nothing of the field (props, towers) is on screen, and the page does not scroll sideways
for (const [vp, w, h] of [['desktop', 1280, 720], ['phone', 375, 667]]) for (const [mode, init, ready] of [['scene', SCENES_INIT, 'true'], ['scene-look', SCENES_INIT + lookInit({}, { sprites: {} }), 'window.EGSprites && EGSprites.state.ready && EGLook.state.decorReady']]) {
  if (remote || fieldsOnly) break;
  const page = await openPage(url, { width: w, height: h, mobile: vp === 'phone', init });
  try {
    R.ok(await page.waitFor(`!document.querySelector('#go').disabled && typeof EG.enterScene === 'function' && ${ready}`, 60000), `${vp}: ${mode}: page ready`);
    await page.evaluate(`try{localStorage.clear()}catch(e){};startFree();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});
      EG.enterScene({ name: 'shot', shape: 'circle', r: 7, floor: 'GRASS', paint: [{ t: 'WISP', x: -3, z: 0, r: 1.5 }, { t: 'WATER', x0: 2, z0: -2, x1: 4, z1: 1 }, { t: 'BONE', x: 0, z: 4, r: 1 }], spawn: [0, 1] });
      spawnEnemy('spider', 3, -4, 1); spawnEnemy('ghost', 4, 2, 1); for (const e of enemies) e.T = Object.assign({}, e.T, { speed: 0, dmg: 0 });
      window.__fr=0;(function f(){__fr++;requestAnimationFrame(f)})()`);
    await page.waitFor(`__fr > 8`, 10000);
    const png = Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64');
    const f = join(OUT, `${vp}-${mode}.png`); writeFileSync(f, png); files.push(f);
    const S = await page.evaluate(`(() => { const v = new THREE.Vector3(), px = (x, z) => { v.set(x, 0, z).project(camera); const X = Math.round((v.x + 1) / 2 * innerWidth), Y = Math.round((1 - v.y) / 2 * innerHeight), el = Math.abs(v.x) < .95 && Math.abs(v.y) < .95 && document.elementFromPoint(X, Y); return [X, Y, !!el && el.tagName === "CANVAS"]; };   // only ground the page shows (not under a HUD box)
      const far = (x, z) => enemies.every((e) => Math.hypot(e.pos.x - x, e.pos.z - z) > 3), out = [[-9.5, 1], [9.5, 1], [0, -9.5], [-2.5, -9.4], [2.5, -9.4], [-8, -7]].filter(([x, z]) => far(x, z)).map(([x, z]) => px(x, z)).filter((q) => q[2]), ins = [[0, -2], [-1, 3], [3, 3]].map(([x, z]) => px(x, z)).filter((q) => q[2]);
      const shown = (o) => { v.set(o.x, 1, o.z).project(camera); return Math.abs(v.x) < 1 && Math.abs(v.y) < 1; };
      return { out, ins, side: document.scrollingElement.scrollWidth > innerWidth + 1, props: props.filter((p) => p.g && p.g.visible && shown(p)).length, spr: window.EGSprites && EGSprites.propRecs ? EGSprites.propRecs.filter((R) => R.m.visible).length : 0, scene: !!EG.scene() }; })()`);
    const img = pngRGBA(png), lum = ([x, y]) => { let s = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const [r, g, b] = img.px(x + dx, y + dy); s += .3 * r + .59 * g + .11 * b; } return s / 25; };
    const lo = S.out.map(lum), hi = S.ins.map(lum), bad = [];
    if (!S.scene) bad.push('no scene'); if (S.side) bad.push('page scrolls sideways'); if (S.props || S.spr) bad.push(`field props on screen ${S.props} / sprites ${S.spr}`);
    if (!lo.length || !hi.length) bad.push('sample points off screen'); if (Math.max(...lo) > 14) bad.push('outside not dark: ' + lo.map((x) => x.toFixed(1)).join(','));
    if (Math.min(...hi) <= Math.max(...lo) + 4) bad.push('room not brighter than outside: ' + hi.map((x) => x.toFixed(1)).join(','));
    R.ok(bad.length === 0, `${vp}: ${mode}: a round room, dark outside (${lo.map((x) => x.toFixed(0)).join('/')}), lit inside (${hi.map((x) => x.toFixed(0)).join('/')}), no field props`, bad.join('; '));
    R.ok(page.errors.length === 0, `${vp}: ${mode}: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
}
// a scene's own props (EG.enterScene, props): the same room without and with them, two shots; the picture must change where each prop stands
// (measured half-way up it) and not on the empty floor. 3D models on the demo page, sprites (the fence stays 3D) on the look page. Also looked at by eye.
for (const [vp, w, h] of [['desktop', 1280, 720], ['phone', 375, 667]]) for (const [mode, init, ready] of [['scene-props', SCENES_INIT, 'true'], ['scene-props-look', SCENES_INIT + lookInit({}, { sprites: {} }), 'window.EGSprites && EGSprites.state.ready && EGLook.state.decorReady']]) {
  if (remote || fieldsOnly) break;
  const page = await openPage(url, { width: w, height: h, mobile: vp === 'phone', init });
  try {
    R.ok(await page.waitFor(`!document.querySelector('#go').disabled && typeof EG.enterScene === 'function' && ${ready}`, 60000), `${vp}: ${mode}: page ready`);
    await page.evaluate(`try{localStorage.clear()}catch(e){};startFree();player.maxhp=player.hp=1e9;waveTimer=1e9;
      window.__room=(p)=>{EG.enterScene({name:'yard',shape:'circle',r:9,floor:'SOIL',spawn:[0,3],props:p});for(const n of document.querySelectorAll('#toast,#note'))n.style.visibility='hidden';window.__fr=0};
      window.__yard=[{kind:'tomb',x:-2.6,z:-1.5,rot:0},{kind:'tomb',x:3,z:3.5,rot:40},{kind:'tree',x:2.2,z:-1},{kind:'sarc',x:0.2,z:-3,rot:90},{kind:'fence',rot:0,at:[[-3.95,-5.5],[-1.975,-5.5],[0,-5.5],[1.975,-5.5],[3.95,-5.5]]}];
      window.__fr=0;(function f(){__fr++;requestAnimationFrame(f)})();__room([])`);
    const shot = async () => { await page.waitFor(`__fr > 40`, 20000); return Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'); };
    const a = pngRGBA(await shot()); await page.evaluate(`__room(__yard)`); const png = await shot(), b = pngRGBA(png), f = join(OUT, `${vp}-${mode}.png`); writeFileSync(f, png); files.push(f);
    const pts = await page.evaluate(`(() => { const v = new THREE.Vector3(), px = (x, y, z) => { v.set(x, y, z).project(camera); const X = Math.round((v.x + 1) / 2 * innerWidth), Y = Math.round((1 - v.y) / 2 * innerHeight), el = Math.abs(v.x) < .95 && Math.abs(v.y) < .95 && document.elementFromPoint(X, Y); return el && el.tagName === 'CANVAS' ? [X, Y] : null; };
      return { props: props.filter((p) => !p.off).map((p) => [p.kind, px(p.x, p.kind === 'fence' ? 1.3 : p.kind === 'sarc' ? .5 : .7, p.z)]).filter((q) => q[1]), floor: [[1.2, 1], [-1.6, 1.4], [-1.5, 5]].map(([x, z]) => px(x, 0, z)).filter(Boolean) }; })()`);
    const diff = ([x, y]) => { let s = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const p = a.px(x + dx, y + dy), q = b.px(x + dx, y + dy); s += Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]) + Math.abs(p[2] - q[2]); } return s / 147; };
    const D = pts.props.map(([k, p]) => [k, diff(p)]), F = pts.floor.map(diff), kinds = new Set(D.map((d) => d[0])), floor = Math.max(...F), bad = [];
    if (!F.length) bad.push('no floor sample'); if (kinds.size < 4) bad.push('kinds on screen: ' + [...kinds].join()); for (const [k, d] of D) if (!(d > 3 && d > floor * 1.5)) bad.push(`${k} not visible (change ${d.toFixed(1)}, floor ${floor.toFixed(1)})`);
    R.ok(bad.length === 0, `${vp}: ${mode}: tomb, tree, sarcophagus and fence are drawn (change ${D.map((d) => d[0] + ' ' + d[1].toFixed(0)).join(', ')}; empty floor ${F.map((x) => x.toFixed(1)).join('/')})`, bad.join('; '));
    R.ok(page.errors.length === 0, `${vp}: ${mode}: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
}
// engine fields (DEVLOG timeline #55) on the page with every new field set: ground tiles over 2 x 2 cells with dithered edges between
// terrain types; fireballs flying left (mirrored) and right; a trembling monster; charged water fading in while flashing is reduced; the
// death and custom flipbooks; then the night look with bands. Each shot is also looked at by eye (.screens/desktop-fields-*.png).
const lumStats = (img, w, h) => { const L = []; for (let y = 20; y < h - 20; y += 23) for (let x = 20; x < w - 20; x += 23) { const [r, g, b] = img.px(x, y); L.push(.3 * r + .59 * g + .11 * b); }
  const m = L.reduce((a, b) => a + b, 0) / L.length; return { mean: m, sd: Math.sqrt(L.reduce((a, b) => a + (b - m) ** 2, 0) / L.length) }; };
for (const [vp, w, h] of [['desktop', 1280, 720]]) {
  if (remote || sceneOnly || spritesOnly) break;
  const shot = async (page, name) => { const png = Buffer.from((await page.send('Page.captureScreenshot', { format: 'png' })).result.data, 'base64'); const f = join(OUT, `${vp}-fields-${name}.png`); writeFileSync(f, png); files.push(f); return pngRGBA(png); };
  let page = await openPage(url, { width: w, height: h, init: fieldsInit() + '\n' + spellkitInit() });
  try {
    R.ok(await page.waitFor(`!document.querySelector('#go').disabled && window.EGSprites && EGSprites.state.ready && window.EGSpellkit && EGSpellkit.state.on`, 60000), `${vp}: fields: page ready`);
    await page.evaluate(`try{localStorage.clear()}catch(e){};startFree();player.maxhp=player.hp=1e9;for(const e of enemies)killEnemy(e);enemies.length=0;waveTimer=1e9;
      const C=(x,z)=>(Math.round(z)+GH)*GN+Math.round(x)+GH;
      for(let x=-9;x<=9;x++)for(let z=-9;z<=9;z++){if(Math.hypot(x-4,z-3)<3.3)setT(C(x,z),TER.LAVA,30);else if(Math.hypot(x+4,z-2)<3)setT(C(x,z),TER.WATER);else if(Math.hypot(x,z+5)<2.4)setT(C(x,z),TER.BLOOD)}
      caAcc=-1e9;zoom=.6;window.__fr=0;(function f(){__fr++;requestAnimationFrame(f)})()`);
    await page.waitFor(`__fr > 8`, 10000);
    let img = await shot(page, 'ground'), st = lumStats(img, w, h);
    const G = await page.evaluate(`({ span: EGSprites.ground && EGSprites.ground.N, edges: !!(EGSprites.ground && EGSprites.ground.edges) })`);
    R.ok(G.span === 2 && G.edges && st.sd > 8, `${vp}: fields: ground tiles over 2 x 2 cells with dithered terrain edges (picture spread ${st.sd.toFixed(0)})`, JSON.stringify(G));
    await page.evaluate(`clearWorld();EG.clearEffects();resetTerrain();player.pos.set(0,0,0);camSnap=true;zoom=.6;EG.reduceFlashing(true);
      for(let x=-7;x<=-4;x++)for(let z=3;z<=6;z++)setT((z+GH)*GN+x+GH,TER.SHOCK,30);
      spawnEnemy('lizard',4,4,1);const e=enemies.at(-1);e.T=Object.assign({},e.T,{speed:0,dmg:0});EG.jolt(e,'tremble',{secs:10});window.__liz=e;
      window.__fr=0`);
    await page.waitFor(`__fr > 10`, 10000);   // the water has started to glow; then the fireballs (slowed to stay on screen) and the short flipbooks
    await page.evaluate(`const h=handPos();for(const d of [[-1,.15],[1,-.15]]){spawnFireball(h,new THREE.Vector3(d[0],0,d[1]).normalize());projs.at(-1).vel.multiplyScalar(.08)}
      EG.fx('death',{pos:[2,.5,-3]});EG.fx('custom:spark',{from:{x:-3,z:-4},to:{x:3,y:1,z:-4}});window.__fr=0`); await page.waitFor(`__fr > 2`, 10000);
    const P = await page.evaluate(`({ death: EGSprites.fxList.some((f) => f.key === 'death'), spark: EGSprites.fxList.some((f) => f.key === 'custom:spark') })`);   // short flipbooks: read before the shot
    img = await shot(page, 'fx'); st = lumStats(img, w, h);
    const F = await page.evaluate(`(() => { const fb = EGSprites.fxList.filter((f) => f.key === 'fireball'); return { left: fb.some((f) => f.flip), right: fb.some((f) => !f.flip), jolt: EG.jolting(__liz), death: ${P.death}, spark: ${P.spark}, glow: EG.glowFade() }; })()`);
    R.ok(F.left && F.right && F.jolt && F.death && F.spark && F.glow && st.sd > 8, `${vp}: fields: fireballs both ways (left one mirrored), a trembling lizard, death and custom flipbooks, glow fading in`, JSON.stringify(F));
    R.ok(page.errors.length === 0, `${vp}: fields: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
  page = await openPage(url, { width: w, height: h, init: lookInit({ bands: { bloom: 4, fog: 5, mist: 3, halo: 3 } }, { sprites: {} }) });
  try {
    R.ok(await page.waitFor(`!document.querySelector('#go').disabled && window.EGSprites && EGSprites.state.ready && window.EGLook && EGLook.state.on`, 60000), `${vp}: fields-look: page ready`);
    await page.evaluate(`try{localStorage.clear()}catch(e){};startFree();player.maxhp=player.hp=1e9;for(const e of enemies)e.T=Object.assign({},e.T,{speed:0,dmg:0});window.__fr=0;(function f(){__fr++;requestAnimationFrame(f)})()`);
    await page.waitFor(`__fr > 20`, 10000);
    const img = await shot(page, 'look-bands'), st = lumStats(img, w, h), B = await page.evaluate(`JSON.stringify(EGLook.state.bands || null)`);
    R.ok(/bloom/.test(B) && /fog/.test(B) && st.mean > 2, `${vp}: fields-look: the night look with bands on (mean ${st.mean.toFixed(0)})`, B);
    R.ok(page.errors.length === 0, `${vp}: fields-look: console errors 0`, page.errors.slice(0, 3).join(' | '));
  } finally { await page.close(); }
}
srv?.close();
console.log(`  screenshots: ${files.length} in .screens/`);
if (save) {
  const dir = join(ROOT, 'docs', 'screens', save); mkdirSync(dir, { recursive: true });
  for (const f of readdirSync(OUT).filter((x) => x.endsWith('.jpg'))) copyFileSync(join(OUT, f), join(dir, f));
  console.log('  saved to docs/screens/' + save);
}
process.exit(R.done() ? 1 : 0);
