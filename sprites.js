// Pixel-art sprites (optional engine module). A content pack that sets CONTENT.sprites turns the scene into 2.5D pixel art:
// characters, props and spell effects become camera-facing sprites cut from PNG atlases, the ground becomes pixel tiles that
// follow the terrain, and (optional) the whole scene renders at about 360 rows, scaled up by a whole number with hard edges.
// kit/character.js loads this file only when CONTENT.sprites exists, so a page without sprite assets never runs it.
// Field format: kit/CONTENT-API.md, section CONTENT.sprites.
//   EGSprites.state        active, ready, counts, low-resolution size and scale
//   EGSprites.validate(v)  problems in a CONTENT.sprites value ([] = usable)
//   EGSprites.debug(x)     what the player, a monster or a prop shows now (animation, direction, cell, mirror, size)
(function () {
  'use strict';
  const T = THREE, SP = window.CONTENT && CONTENT.sprites;
  const state = { active: false, ready: false, atlases: 0, actors: 0, props: 0, fx: 0, fxPeak: 0, tiles: false, lowRes: false, scale: 1, w: 0, h: 0, rows: 0, step: [0, 0], failed: [] };
  const ACTORS = ['player', 'spider', 'lizard', 'ghost', 'lord'], ANIMS = ['idle', 'walk', 'cast', 'hurt', 'die'], DIRS = ['down', 'up', 'side', 'left', 'right'];
  const PROPS = { tomb: ['up', 'fallen'], tree: ['up', 'burning', 'burnt'], sarc: ['up', 'broken'], tower: ['unlit', 'lit'] };
  const FX = { fireball: 1.2, orb: 1.2, explosion: 3, zap: 2, chain: .7, meteor: 2, impact: 5, ring: 1, hit: 1,  // effect -> default size (world units)
    blinkFrom: 2, blinkTo: 2, blinkPath: .8, death: 1.5, pickup: 1.2, bloodBolt: .8 };                            // custom:<name> keys: 1, played by EG.fx
  const FOLLOW = ['fireball', 'orb', 'meteor', 'ring', 'bloodBolt'], CUSTOM = /^custom:[A-Za-z0-9_-]+$/;         // these loop while their object lives (so does any effect EG.fx follows)
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v), num = (v) => typeof v === 'number' && isFinite(v);
  const warn = (m) => { if (typeof cwarn === 'function') cwarn(m); else console.warn('[content] ' + m); };

  // --- validation (types and names; cell ranges are checked once the atlas is loaded)
  const refOk = (x) => Number.isInteger(x) && x >= 0 || Array.isArray(x) && x.length === 2 && (Number.isInteger(x[0]) && x[0] >= 0 || typeof x[0] === 'string') && Number.isInteger(x[1]) && x[1] >= 0
    || isObj(x) && (Number.isInteger(x.row) && x.row >= 0 || typeof x.row === 'string') && [x.from, x.to].every((v) => v === undefined || Number.isInteger(v) && v >= 0);
  const listOk = (l) => Array.isArray(l) && l.length > 0 && l.every(refOk);
  const seqOk = (s) => listOk(s) || isObj(s) && (listOk(s.frames) || s.row !== undefined && refOk({ row: s.row, from: s.from, to: s.to })) && (s.fps === undefined || num(s.fps) && s.fps > 0) && (s.loop === undefined || typeof s.loop === 'boolean');
  const animOk = (a) => seqOk(a) || isObj(a) && DIRS.some((d) => a[d] !== undefined) && DIRS.every((d) => a[d] === undefined || seqOk(a[d])) && (a.mirror === undefined || typeof a.mirror === 'boolean');
  const setOk = (s) => listOk(s) || isObj(s) && (listOk(s.frames) || Array.isArray(s.variants) && s.variants.length > 0 && s.variants.every(listOk)) && (s.fps === undefined || num(s.fps) && s.fps >= 0) && (s.sync === undefined || typeof s.sync === 'boolean');
  function validate(v) {
    const bad = [], C = 'CONTENT.sprites', W = (w, m) => bad.push(w + ' 要是' + m);
    const keys = (o, known, w, re) => { for (const k of Object.keys(o)) if (!known.includes(k) && !(re && re.test(k))) warn(w + '.' + k + ' 不是可用的欄位，略過'); };
    if (!isObj(v)) return [C + ' 要是物件'];
    keys(v, ['atlases', 'actors', 'props', 'ground', 'fx', 'pixelScreen', 'ppu'], C);
    const pos = (x, w) => { if (x !== undefined && !(num(x) && x > 0)) W(w, '大於 0 的數字'); };
    pos(v.ppu, C + '.ppu');
    if (!isObj(v.atlases)) W(C + '.atlases', '物件：{ 名字: { image, meta } }');
    const names = isObj(v.atlases) ? Object.keys(v.atlases) : [];
    for (const n of names) { const a = v.atlases[n], w = C + '.atlases.' + n;
      if (!isObj(a) || typeof a.image !== 'string' || !a.image || !(typeof a.meta === 'string' && a.meta || isObj(a.meta))) W(w, ' { image: 圖檔路徑, meta: JSON 路徑或物件 }'); else keys(a, ['image', 'meta'], w); }
    const atl = (o, w) => { if (!names.includes(o.atlas)) W(w + '.atlas', ' atlases 裡的一個名字'); };
    const obj = (x, w) => { if (x === undefined) return false; if (!isObj(x)) { W(w, '物件'); return false; } return true; };
    if (obj(v.actors, C + '.actors')) for (const [k, a] of Object.entries(v.actors)) { const w = C + '.actors.' + k;
      if (!ACTORS.includes(k)) { warn(w + ' 不是可用的角色（' + ACTORS.join('、') + '），略過'); continue; }
      if (!obj(a, w)) continue; atl(a, w); keys(a, ['atlas', 'ppu', 'shadow', 'lit', 'corpse', ...ANIMS], w, /^(cast:(fire|bolt|meteor|blood)|pose:[A-Za-z0-9_-]+)$/);
      pos(a.ppu, w + '.ppu'); if (a.shadow !== undefined && !(num(a.shadow) && a.shadow >= 0)) W(w + '.shadow', '0 以上的數字');
      if (a.corpse !== undefined && !(num(a.corpse) && a.corpse >= 0)) W(w + '.corpse', '0 以上的數字'); if (a.lit !== undefined && typeof a.lit !== 'boolean') W(w + '.lit', ' true 或 false');
      if (a.idle === undefined) W(w + '.idle', '動作（每個角色至少要有待機）');
      for (const n of Object.keys(a)) if ((ANIMS.includes(n) || /^(cast|pose):/.test(n)) && a[n] !== undefined && !animOk(a[n])) W(w + '.' + n, '動作：格子清單、{ frames, fps, loop }、{ row, from, to, fps }，或依方向 { down, up, side, left, right }'); }
    if (obj(v.props, C + '.props')) for (const [k, p] of Object.entries(v.props)) { const w = C + '.props.' + k;
      if (!PROPS[k]) { warn(w + ' 不是可用的擺設（' + Object.keys(PROPS).join('、') + '），略過'); continue; }
      if (!obj(p, w)) continue; atl(p, w); keys(p, ['atlas', 'ppu', 'lit', 'order', ...PROPS[k]], w); pos(p.ppu, w + '.ppu');
      if (p.order !== undefined && typeof p.order !== 'boolean') W(w + '.order', ' true 或 false');
      if (p[PROPS[k][0]] === undefined) W(w + '.' + PROPS[k][0], '格子（這種擺設的基本樣子）');
      for (const s of PROPS[k]) if (p[s] !== undefined && !setOk(p[s])) W(w + '.' + s, '格子清單（每個擺設固定挑一格）或 { frames, fps } 動畫'); }
    if (obj(v.ground, C + '.ground')) { const g = v.ground, w = C + '.ground'; atl(g, w); keys(g, ['atlas', 'tiles', 'detail', 'glow', 'span', 'edges'], w);
      if (g.edges !== undefined && typeof g.edges !== 'boolean' && !(obj(g.edges, w + '.edges') && (keys(g.edges, ['width', 'mask'], w + '.edges'), true)
        && (g.edges.width === undefined || Number.isInteger(g.edges.width) && g.edges.width >= 1) && (g.edges.mask === undefined || Number.isInteger(g.edges.mask) && g.edges.mask >= 0))) W(w + '.edges', 'true、false，或 { width: 1 以上的整數（像素）, mask: 地磚編號 }');
      if (g.span !== undefined && !(Number.isInteger(g.span) && g.span >= 1 && g.span <= 8)) W(w + '.span', '1 到 8 的整數');
      if (!isObj(g.tiles)) W(w + '.tiles', '物件：{ 地形名: 地磚 }');
      else for (const [k, s] of Object.entries(g.tiles)) { if (k !== 'default' && !(k in TER)) { warn(w + '.tiles.' + k + ' 不是地形名（' + Object.keys(TER).join('、') + '），略過'); continue; }
        if (!setOk(s)) W(w + '.tiles.' + k, '地磚清單（每格依座標固定挑一塊）或 { frames, fps } 動畫'); }
      for (const b of ['detail', 'glow']) if (g[b] !== undefined && typeof g[b] !== 'boolean') W(w + '.' + b, ' true 或 false'); }
    if (obj(v.fx, C + '.fx')) for (const [k, f] of Object.entries(v.fx)) { const w = C + '.fx.' + k;
      if (!(k in FX) && !CUSTOM.test(k)) { warn(w + ' 不是可用的特效（' + Object.keys(FX).join('、') + '，或 custom:名字），略過'); continue; }
      if (!obj(f, w)) continue; atl(f, w); keys(f, ['atlas', 'frames', 'fps', 'size', 'blend', 'particles', 'dim', 'face'], w);
      if (f.dim !== undefined && !(num(f.dim) && f.dim >= 0 && f.dim <= 1)) W(w + '.dim', ' 0 到 1 的數字'); if (f.face !== undefined && f.face !== 'flip' && f.face !== 'turn') W(w + '.face', ' "flip" 或 "turn"');
      if (!listOk(f.frames)) W(w + '.frames', '格子清單'); pos(f.fps, w + '.fps'); pos(f.size, w + '.size');
      if (f.blend !== undefined && f.blend !== 'add' && f.blend !== 'alpha') W(w + '.blend', ' "add" 或 "alpha"'); if (f.particles !== undefined && typeof f.particles !== 'boolean') W(w + '.particles', ' true 或 false'); }
    const ps = v.pixelScreen;
    if (ps !== undefined && typeof ps !== 'boolean' && !(isObj(ps) && (ps.rows === undefined || Number.isInteger(ps.rows) && ps.rows >= 120 && ps.rows <= 1080))) W(C + '.pixelScreen', ' true、false 或 { rows: 120 到 1080 的整數 }');
    return bad;
  }

  if (!SP) { window.EGSprites = { state, validate }; return; }    // nothing to do: the page stays exactly as it is
  const problems = validate(SP);
  if (problems.length) {
    for (const m of problems) warn(m + '（像素素材整組停用）');
    if (typeof egFail === 'function') egFail(problems[0]);
    window.EGSprites = { state, validate, problems }; return;
  }
  state.active = true;
  const pixelOn = !!SP.pixelScreen, ROWS = isObj(SP.pixelScreen) && SP.pixelScreen.rows || 360, PPU = SP.ppu || 27.5;
  state.rows = pixelOn ? ROWS : 0;
  // characters drawn as sprites (or the whole screen in low resolution) make the separate low-res character pass unnecessary:
  // anything still drawn as a 3D model is then rendered in the main pass with the rest of the scene, against the same depth
  if (pixelOn || isObj(SP.actors) && Object.keys(SP.actors).some((k) => ACTORS.includes(k))) { if (window.EGPixel) { EGPixel.state.on = false; camera.layers.enable(EGPixel.CHAR); } }

  // --- atlases
  const A = {};
  function loadAtlas(name, a) {
    const meta = typeof a.meta === 'string' ? fetch(a.meta).then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }) : Promise.resolve(a.meta);
    const img = new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('image')); im.src = a.image; });
    return Promise.all([meta, img]).then(([m, im]) => {
      const w = 'CONTENT.sprites.atlases.' + name + ' 的 meta', int = (x) => Number.isInteger(x) && x > 0;
      if (!isObj(m) || !['sprite', 'tile', 'fx'].includes(m.kind)) throw new Error(w + ' 的 kind 要是 sprite、tile 或 fx');
      if (m.kind === 'tile') { if (!int(m.size)) throw new Error(w + ' 的 size 要是正整數'); m.frameW = m.frameH = m.size; }
      if (!int(m.frameW) || !int(m.frameH) || !int(m.cols) || !int(m.rows)) throw new Error(w + ' 要有正整數的 frameW、frameH、cols、rows');
      if (m.frameW * m.cols > im.width || m.frameH * m.rows > im.height) throw new Error(w + '：格子超出圖檔（' + im.width + '×' + im.height + '）');
      const an = Array.isArray(m.anchor) && m.anchor.length === 2 && m.anchor.every(num) ? m.anchor : m.kind === 'sprite' ? [.5, 1] : [.5, .5];
      const empty = new Set((Array.isArray(m.frames) ? m.frames : []).filter((f) => f && f.empty).map((f) => f.row * m.cols + f.col));
      const tex = new T.Texture(im); tex.magFilter = tex.minFilter = T.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
      const at = { name, meta: m, img: im, tex, W: im.width, H: im.height, ax: an[0], ay: an[1], empty, mats: {}, rows: Array.isArray(m.rowNames) ? m.rowNames : [] };
      if (m.kind === 'tile') { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); g.drawImage(im, 0, 0); at.px = g.getImageData(0, 0, im.width, im.height).data; }
      A[name] = at; state.atlases++;
    }).catch((e) => { state.failed.push(name); warn('CONTENT.sprites.atlases.' + name + ' 讀不到或格式不對（' + (e && e.message || e) + '），用到它的部分維持原樣'); });
  }
  // cell references: a cell number (row-major), [row, col] (row by number or by rowNames) or { row, from, to } (a run of columns)
  function cells(list, at, w) {
    const m = at.meta, out = [], row = (r) => (typeof r === 'string' ? at.rows.indexOf(r) : r);
    const add = (r, c) => { if (!(r >= 0 && r < m.rows && c >= 0 && c < m.cols)) return warn(w + ' 的格子 [' + r + ', ' + c + '] 不在圖集裡，略過');
      if (at.empty.has(r * m.cols + c)) return warn(w + ' 的格子 [' + r + ', ' + c + '] 是空格，略過'); out.push(r * m.cols + c); };
    for (const x of list) {
      if (typeof x === 'number') add(Math.floor(x / m.cols), x % m.cols); else if (Array.isArray(x)) add(row(x[0]), x[1]);
      else { const r = row(x.row), a = x.from ?? 0, b = x.to ?? m.cols - 1, s = b >= a ? 1 : -1; for (let c = a; c !== b + s; c += s) add(r, c); }
    }
    return out;
  }
  const seq = (s, at, w, loop) => { if (Array.isArray(s)) s = { frames: s }; const c = cells(s.frames || [{ row: s.row, from: s.from, to: s.to }], at, w);
    return c.length ? { cells: c, fps: s.fps || 8, loop: s.loop ?? loop } : null; };
  function anim(a, at, w, loop) {
    if (!DIRS.some((d) => isObj(a) && a[d] !== undefined)) { const s = seq(a, at, w, loop); return s && { down: s, up: s, side: s, mirror: !(isObj(a) && a.mirror === false) }; }
    const o = { mirror: a.mirror !== false }; for (const d of DIRS) if (a[d] !== undefined) o[d] = seq(a[d], at, w + '.' + d, loop);
    return DIRS.some((d) => o[d]) ? o : null;
  }
  // which cells a direction shows; `side` faces right and is mirrored for left
  function pick(an, dir) {
    if (dir === 'right') return an.right ? [an.right, false] : an.side ? [an.side, false] : [an.down || an.up, false];
    if (dir === 'left') return an.left ? [an.left, false] : an.side ? [an.side, an.mirror] : [an.down || an.up, false];
    const s = an[dir] || an.down || an.up || an.side || an.right || an.left; return [s, false];
  }
  // frame sets for props and tiles: a list = one fixed cell per object (picked from its position), { frames, fps } = animation, { variants: [[...], ...], fps }
  function fset(s, at, w) {
    if (Array.isArray(s)) { const c = cells(s, at, w); return c.length ? { v: c.map((x) => [x]), fps: 0 } : null; }
    const v = (s.variants || [s.frames]).map((x, i) => cells(x, at, w + (s.variants ? '.variants[' + i + ']' : '.frames'))).filter((x) => x.length);
    return v.length ? { v, fps: s.fps || 0, sync: !!s.sync } : null;
  }
  const pickSet = (S, a, b, t) => { const v = S.v[Math.min(S.v.length - 1, Math.floor(a * S.v.length))]; return S.fps ? v[Math.floor(t * S.fps + (S.sync ? 0 : b * v.length)) % v.length] : v[0]; };
  function mat(at, lit, fx) {
    const k = fx ? 'f' + fx : lit ? 'l' : 'b'; if (at.mats[k]) return at.mats[k];
    const o = { map: at.tex, vertexColors: true, side: T.DoubleSide };
    return (at.mats[k] = fx ? new T.MeshBasicMaterial(Object.assign(o, { transparent: true, depthWrite: false, fog: false, blending: fx === 'add' ? T.AdditiveBlending : T.NormalBlending, alphaTest: fx === 'add' ? 0 : .02 }))
      : new (lit ? T.MeshLambertMaterial : T.MeshBasicMaterial)(Object.assign(o, { alphaTest: .5 })));
  }

  // --- quads: one small geometry each (own cell and corners), pooled so the count never grows
  const pool = [], shPool = [];
  function quad(material) {
    let m = pool.pop();
    if (!m) { const g = new T.PlaneGeometry(1, 1); g.setAttribute('color', new T.BufferAttribute(new Float32Array(12).fill(1), 3)); m = new T.Mesh(g, material); m.frustumCulled = false; }
    m.material = material; m.renderOrder = material.transparent ? 0 : 3; m.visible = true; m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); m.scale.set(1, 1, 1); tint(m, 1, 1, 1); scene.add(m); return m;
  }
  const free = (m) => { if (m) { scene.remove(m); pool.push(m); } };
  function tint(m, r, g, b) { const c = m.geometry.attributes.color; if (c.array[0] === r && c.array[1] === g && c.array[2] === b) return; for (let i = 0; i < 4; i++) c.setXYZ(i, r, g, b); c.needsUpdate = true; }
  // put one atlas cell on a quad: w x h world units, the anchor (fraction of the cell from its top-left) at the quad's origin
  function setCell(m, at, cell, flip, w, h, ax = at.ax, ay = at.ay) {
    const M = at.meta, c = cell % M.cols, r = Math.floor(cell / M.cols), e = .001, P = m.geometry.attributes.position, U = m.geometry.attributes.uv;
    let u0 = (c * M.frameW + e) / at.W, u1 = ((c + 1) * M.frameW - e) / at.W; const v1 = 1 - (r * M.frameH + e) / at.H, v0 = 1 - ((r + 1) * M.frameH - e) / at.H;
    if (flip) { [u0, u1] = [u1, u0]; ax = 1 - ax; }
    const x0 = -ax * w, x1 = (1 - ax) * w, y1 = ay * h, y0 = (ay - 1) * h;
    P.setXYZ(0, x0, y1, 0); P.setXYZ(1, x1, y1, 0); P.setXYZ(2, x0, y0, 0); P.setXYZ(3, x1, y0, 0);
    U.setXY(0, u0, v1); U.setXY(1, u1, v1); U.setXY(2, u0, v0); U.setXY(3, u1, v0); P.needsUpdate = U.needsUpdate = true;
  }
  // a small hard-edged ellipse for the shadow under a sprite
  const shTex = (() => { const c = document.createElement('canvas'); c.width = 16; c.height = 8; const g = c.getContext('2d'); g.fillStyle = '#000';
    for (let y = 0; y < 8; y++) for (let x = 0; x < 16; x++) if (((x - 7.5) / 8) ** 2 + ((y - 3.5) / 4) ** 2 <= 1) g.fillRect(x, y, 1, 1);
    const t = new T.CanvasTexture(c); t.magFilter = t.minFilter = T.NearestFilter; t.generateMipmaps = false; return t; })();
  // drawn with the opaque things, after the ground (0) and the terrain overlay (1) and before the sprites (3), so it never covers a sprite's feet
const shGeo = new T.PlaneGeometry(1, 1), shMat = new T.MeshBasicMaterial({ map: shTex, opacity: .45, depthWrite: false, color: 0, blending: T.CustomBlending, blendSrc: T.SrcAlphaFactor, blendDst: T.OneMinusSrcAlphaFactor });
  const shadow = () => { const m = shPool.pop() || Object.assign(new T.Mesh(shGeo, shMat), { frustumCulled: false, renderOrder: 2 }); m.rotation.set(-Math.PI / 2, 0, 0); m.visible = true; scene.add(m); return m; };
  const freeSh = (m) => { if (m) { scene.remove(m); shPool.push(m); } };

  // --- camera: facing direction, foreshortening, low-resolution pixel steps
  const cam = { gx: 0, gz: -1, sin: 1 }, v3 = new T.Vector3(), v2 = new T.Vector2();
  function camFrame() {
    camera.getWorldDirection(v3); const gl = Math.hypot(v3.x, v3.z) || 1;
    Object.assign(cam, { gx: v3.x / gl, gz: v3.z / gl, sin: Math.max(.2, -v3.y) });
    if (pixelOn && state.h) { const ppx = 2 * (camera.position.y / cam.sin) * Math.tan(camera.fov * Math.PI / 360) / state.h; state.step = [ppx, ppx / cam.sin]; }
  }
  // snap a ground position to the low-resolution pixel lattice (screen right and screen up, at the focus distance)
  // a short jolt (EG.jolt): where the picture is drawn, never where the thing is
  const J = { x: 0, y: 0, z: 0 }, jolt = (o) => (typeof egJO === 'function' ? egJO(o, J) : J);
  function snap(p) {
    const [sx, sz] = state.step; if (!pixelOn || !sx) return p;
    const a = Math.round((p.x * -cam.gz + p.z * cam.gx) / sx) * sx, b = Math.round((p.x * cam.gx + p.z * cam.gz) / sz) * sz;
    p.x = a * -cam.gz + b * cam.gx; p.z = a * cam.gx + b * cam.gz; return p;
  }
  // which of down / up / left / right a ground direction is on screen (a little stickiness near the diagonals)
  function dirOf(dx, dz, prev) {
    const sx = dx * -cam.gz + dz * cam.gx, sy = dx * cam.gx + dz * cam.gz; if (Math.hypot(sx, sy) < 1e-6) return prev;
    const side = Math.abs(sx) > Math.abs(sy) * (prev === 'left' || prev === 'right' ? .8 : 1.25);
    return side ? (sx > 0 ? 'right' : 'left') : sy > 0 ? 'up' : 'down';
  }

  // --- characters
  const actorCfg = {};
  function buildActors() {
    for (const [k, a] of Object.entries(isObj(SP.actors) ? SP.actors : {})) {
      const at = A[a.atlas]; if (!ACTORS.includes(k) || !at) continue;
      if (at.meta.kind !== 'sprite') { warn('CONTENT.sprites.actors.' + k + ' 的圖集要是 sprite 種類，略過'); continue; }
      const an = {}; for (const n of Object.keys(a)) if (ANIMS.includes(n) || /^(cast|pose):/.test(n)) { const x = anim(a[n], at, 'CONTENT.sprites.actors.' + k + '.' + n, n === 'idle' || n === 'walk'); if (x) an[n] = x; }
      if (!an.idle) { warn('CONTENT.sprites.actors.' + k + '.idle 沒有可用的格子，這個角色維持原樣'); continue; }
      actorCfg[k] = { at, an, ppu: a.ppu || PPU, shadow: a.shadow ?? .5, corpse: a.corpse || 0, mat: mat(at, a.lit !== false) };
    }
  }
  const rec = (cfg) => ({ cfg, m: quad(cfg.mat), sh: cfg.shadow ? shadow() : null, anim: '', t: 0, dir: 'down', hurt: 0, pf: 0, cell: -1, flip: false, x: 0, y: 0, z: 0 });
  const ONE = [1, 1, 1], dur = (an, dir) => { const s = an && pick(an, dir)[0]; return s ? s.cells.length / s.fps : 0; };
  // s: { x, y, z, dx, dz (facing on the ground), moving, dead, cast (spell id or ''), castK (0..1), hurt (true on the frame a hit lands), flash }
  function show(R, s, dt) {
    const C = R.cfg; R.dir = dirOf(s.dx, s.dz, R.dir);
    if (s.hurt && C.an.hurt) R.hurt = dur(C.an.hurt, R.dir);
    R.hurt = Math.max(0, R.hurt - dt);
    let a = s.dead ? 'die' : s.pose && C.an['pose:' + s.pose] ? 'pose:' + s.pose : s.cast ? (C.an['cast:' + s.cast] ? 'cast:' + s.cast : 'cast') : R.hurt > 0 ? 'hurt' : s.moving ? 'walk' : 'idle';
    if (!C.an[a]) a = 'idle';
    if (a !== R.anim) { R.anim = a; R.t = 0; } else R.t += dt;
    const [S, flip] = pick(C.an[a], R.dir), n = S.cells.length;
    const i = s.cast && /^cast/.test(a) ? Math.min(n - 1, Math.floor(s.castK * n)) : S.loop ? Math.floor(R.t * S.fps) % n : Math.min(n - 1, Math.floor(R.t * S.fps));
    const M = C.at.meta, L = s.look, k = L ? L.scale : 1, w = M.frameW / C.ppu * k, h = M.frameH / C.ppu * k, p = snap(v3.set(s.x, 0, s.z));   // look: EG.enemyLook
    R.cell = S.cells[i]; R.flip = flip; R.x = p.x; R.y = s.y; R.z = p.z; R.w = w; R.h = h;
    setCell(R.m, C.at, R.cell, flip, w, h); R.m.position.set(p.x, s.y, p.z); R.m.quaternion.copy(camera.quaternion);
    const f = s.flash ? 1 + 2.5 * (typeof egFlashOff !== 'undefined' && egFlashOff ? .3 : 1) : 1, c = L ? L.tint : ONE; tint(R.m, f * c[0], f * c[1], f * c[2]);
    if (R.sh) { R.sh.position.set(p.x, .03, p.z); R.sh.scale.set(C.shadow * 2 * k, C.shadow * k, 1); }
  }
  // a pose the content asks for (EGSprites.pose / EG.pose): an extra action 'pose:<name>' shown instead of cast, hurt, walk and idle until it runs out
  const poseOf = (x) => x.egPose && x.egPose.until > time ? x.egPose.name : '';
  function pose(x, name, secs = Infinity) {
    if (x !== player && !enemies.includes(x)) return false;
    if (!name) { delete x.egPose; return true; }
    x.egPose = { name: String(name), until: time + (typeof secs === 'number' && secs >= 0 ? secs : Infinity) };
    const C = actorCfg[x === player ? 'player' : x.type]; return !!(C && C.an['pose:' + name]);
  }
  // a monster's attack (engine event enemyAttack) plays its 'pose:attack' once, unless another pose is running
  function attackPose(a) { const e = a.enemy, C = actorCfg[e.type], S = C && C.an['pose:attack']; if (!S || poseOf(e)) return;
    const R = mons.get(e); e.egPose = { name: 'attack', until: time + dur(S, R ? R.dir : 'down') }; }
  let you = null; const mons = new Map();
  function releaseRec(R) { free(R.m); freeSh(R.sh); }
  function updateActors(dt) {
    const pc = actorCfg.player;
    if (pc) {
      if (!you) { you = rec(pc); you.lx = player.pos.x; you.lz = player.pos.z; }
      const c = player.cast, mv = !!player.moving && player.alive && !c, ph = player.hurtT;
      const dx = mv ? player.pos.x - you.lx : Math.sin(player.face), dz = mv ? player.pos.z - you.lz : Math.cos(player.face);
      show(you, { x: player.pos.x, y: player.float, z: player.pos.z, dx, dz, moving: mv, dead: !player.alive, cast: c ? c.id : '', castK: c ? c.t / c.dur : 0, hurt: ph > you.pf + 1e-9, pose: poseOf(player) }, dt);
      you.pf = ph; you.lx = player.pos.x; you.lz = player.pos.z;
      EGP.g.visible = false; EGP.shadow.visible = !you.sh;
    }
    for (const R of mons.values()) R.seen = false;
    for (const e of enemies) {
      const C = actorCfg[e.type]; if (!C) continue;
      let R = mons.get(e); if (!R) { R = rec(C); R.lx = e.pos.x; R.lz = e.pos.z; mons.set(e, R); }
      R.seen = true; R.dying = e.dying >= 0;
      const mx = e.pos.x - R.lx, mz = e.pos.z - R.lz, mv = dt > 0 && Math.hypot(mx, mz) / dt > .25;
      const j = jolt(e); show(R, { x: e.pos.x + j.x, y: e.pos.y + j.y, z: e.pos.z + j.z, dx: Math.sin(e.rotY), dz: Math.cos(e.rotY), moving: mv && e.alive, dead: !e.alive, cast: '', castK: 0, hurt: (e.flinch || 0) > R.pf + 1e-9, flash: e.flash > 0, pose: e.alive ? poseOf(e) : '', look: e.egLook }, dt);
      R.pf = e.flinch || 0; R.lx = e.pos.x; R.lz = e.pos.z; e.g.visible = false;
    }
    // a monster that left the list: a dying one finishes its fall animation (and lies for `corpse` seconds), anything else goes at once
    for (const [e, R] of mons) if (!R.seen) {
      const left = R.dying ? dur(R.cfg.an.die, R.dir) + R.cfg.corpse - R.t : 0;
      if (left > 0) { R.t += dt; const [S, flip] = pick(R.cfg.an[R.anim] || R.cfg.an.idle, R.dir); R.cell = S.cells[Math.min(S.cells.length - 1, Math.floor(R.t * S.fps))]; setCell(R.m, R.cfg.at, R.cell, flip, R.w, R.h); R.m.quaternion.copy(camera.quaternion); }
      else { releaseRec(R); mons.delete(e); }
    }
    state.actors = mons.size + (you ? 1 : 0);
  }
  function dropMonsters() { for (const R of mons.values()) releaseRec(R); mons.clear(); }

  // --- props: tombstones, trees, sarcophagi, towers (logic, collision and breaking stay as they are)
  const propRecs = [], propCfg = {};
  const addProp2D = (kind, p, idx) => propRecs.push({ kind, p, g: p.tower ? p.tower.beam.parent : p.g, cfg: propCfg[kind], idx, m: quad(propCfg[kind].mat), h1: h2(Math.round(p.x * 16), Math.round(p.z * 16)), h2: h2(Math.round(p.z * 16) + 7, Math.round(p.x * 16) - 3), name: '', cell: -1 });
  function buildProps() {
    const P = isObj(SP.props) ? SP.props : {};
    for (const [k, c] of Object.entries(P)) {
      const at = A[c.atlas]; if (!PROPS[k] || !at) continue;
      const st = {}; for (const s of PROPS[k]) if (c[s] !== undefined) { const x = fset(c[s], at, 'CONTENT.sprites.props.' + k + '.' + s); if (x) st[s] = x; }
      if (!st[PROPS[k][0]]) continue;
      propCfg[k] = { at, st, ppu: c.ppu || PPU, mat: mat(at, c.lit !== false), order: c.order === true };   // order: the n-th prop of this kind takes the n-th entry
      const list = k === 'tower' ? TOWERS.map((t) => ({ tower: t, x: t.x, z: t.z })) : props.filter((p) => p.kind === k && (!egSc || p.off));
      for (const [idx, p] of list.entries()) addProp2D(k, p, idx);
    }
    sceneProps();
  }
  // a scene's own props get a sprite while the scene lasts (counted from 0 per kind for `order`)
  function sceneProps() {
    for (let i = propRecs.length - 1; i >= 0; i--) { const R = propRecs[i]; if (!R.p.tower && !props.includes(R.p)) { free(R.m); propRecs.splice(i, 1); } }
    const n = {}; if (egSc) for (const p of props) if (!p.off && propCfg[p.kind]) { n[p.kind] = (n[p.kind] || 0) + 1; if (!propRecs.some((R) => R.p === p)) addProp2D(p.kind, p, n[p.kind] - 1); }
    state.props = propRecs.length;
  }
  EG.on('sceneEnter', sceneProps); EG.on('sceneLeave', sceneProps);
  const propState = (R) => {
    const p = R.p; if (R.kind === 'tower') return p.tower.lit || p.tower.pulse ? 'lit' : 'unlit';
    if (p.state === 'up') return 'up'; if (R.kind === 'tomb') return 'fallen'; if (R.kind === 'sarc') return 'broken';
    return p.state === 'burning' ? (R.cfg.st.burning ? 'burning' : 'up') : 'burnt';
  };
  function updateProps() {
    for (const R of propRecs) {
      if (R.p.tower) { for (const o of R.g.children) if (o !== R.p.tower.beam) o.visible = false; } else R.g.visible = false;
      const s = R.name = propState(R), S = R.cfg.st[s]; R.m.visible = !!S && !(R.p.tower ? R.p.tower.off : R.p.off); if (!R.m.visible) continue;   // off = hidden by a scene
      const M = R.cfg.at.meta, w = M.frameW / R.cfg.ppu, h = M.frameH / R.cfg.ppu, j = jolt(R.p), p = snap(v3.set(R.p.x + j.x, 0, R.p.z + j.z));
      R.cell = pickSet(S, R.cfg.order ? (R.idx % S.v.length + .5) / S.v.length : R.h1, R.h2, time); setCell(R.m, R.cfg.at, R.cell, false, w, h); R.m.position.set(p.x, j.y, p.z); R.m.quaternion.copy(camera.quaternion);
    }
  }

  // --- ground tiles: one tile per terrain cell, repainted when the cell changes or its animation steps
  const G = { on: false };
  function buildGround() {
    const g = SP.ground; if (!isObj(g)) return; const at = A[g.atlas]; if (!at) return;
    if (at.meta.kind !== 'tile') return warn('CONTENT.sprites.ground 的圖集要是 tile 種類，地面維持原樣');
    // span N: one tile covers N x N cells at the atlas's own pixel size (each cell shows its 1/N part), so the ground texture is N times smaller per side
    let N = g.span || 1; if (at.meta.size % N) { warn('CONTENT.sprites.ground.span：地磚 ' + at.meta.size + ' 像素不能平分成 ' + N + ' 份，改用 1'); N = 1; }
    const T0 = at.meta.size, S = T0 / N, TS = GN * S;
    if (TS > renderer.capabilities.maxTextureSize) return warn('CONTENT.sprites.ground：地磚 ' + T0 + ' 像素、跨 ' + N + ' 格時地面貼圖 ' + TS + ' 超過顯示卡上限，地面維持原樣');
    const spec = {}; for (const [k, s] of Object.entries(g.tiles)) { const x = fset(s, at, 'CONTENT.sprites.ground.tiles.' + k); if (x) spec[k] = x; }
    const fall = spec.default || spec.SOIL || Object.values(spec)[0]; if (!fall) return;
    const byT = []; for (const [k, i] of Object.entries(TER)) byT[i] = spec[k] || (k === 'VOID' ? null : fall);   // VOID (outside a scene) without its own tile: a flat dark tile
    const H1 = new Float32Array(GN * GN), H2 = new Float32Array(GN * GN);
    for (let i = 0; i < GN * GN; i++) { const X = i % GN - i % GN % N, Z = Math.floor(i / GN) - Math.floor(i / GN) % N;   // the cells of one N x N block share their tile
      H1[i] = h2(X * 7 + 101, Z * 13 + 57); H2[i] = h2(X * 3 + 911, Z * 5 + 3); }
    const data = new Uint8Array(TS * TS * 4), tex = new T.DataTexture(data, TS, TS, T.RGBAFormat);
    tex.magFilter = tex.minFilter = T.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true;
    Object.assign(G, { on: true, at, S, N, TS, byT, H1, H2, data, tex, shown: new Int32Array(GN * GN).fill(-1), old: new Int32Array(GN * GN).fill(-1), lv: new Float32Array(GN * GN).fill(1), tmp: new Uint8Array(S * S * 4), snap: {}, lo: new Int16Array(GN), hi: new Int16Array(GN), full: true, up: 0, buf: new Uint8Array(TS * S * 4), src: { isDataTexture: true, image: { data: null, width: 0, height: 0 } }, at2: new T.Vector2() });
    terrMat.map = tex; terrMat.transparent = false; terrMat.needsUpdate = true;
    // outside the 88 x 88 terrain grid the ground keeps going: give it the soil tile, one tile per N units
    const c = document.createElement('canvas'); c.width = c.height = T0; const cx = c.getContext('2d'), im = cx.createImageData(T0, T0); paintTile(im.data, T0, 0, 0, pickSet(byT[TER.SOIL], 0, 0, 0), 0, 0, T0); cx.putImageData(im, 0, 0);
    const gt = new T.CanvasTexture(c); gt.wrapS = gt.wrapT = T.RepeatWrapping; gt.repeat.set(140 / N, 140 / N); gt.magFilter = gt.minFilter = T.NearestFilter; gt.generateMipmaps = false;
    ground.material.map = gt; ground.material.needsUpdate = true;
    G.glow = scene.children.find((o) => o.material === glowMat); if (G.glow && g.glow !== true) G.glow.visible = false;
    // edges: near a side whose neighbour is another terrain, pixels take the neighbour's tile (chance 1/2 at the side, falling to 0 at `width`
    // pixels in), thresholded by a 4 x 4 Bayer pattern or by the red channel of tile `mask`
    if (g.edges) { const e = g.edges === true ? {} : g.edges, m = e.mask, nT = at.meta.cols * at.meta.rows;
      if (m !== undefined && m >= nT) warn('CONTENT.sprites.ground.edges.mask：地磚編號 ' + m + ' 超出圖集（共 ' + nT + ' 塊），改用抖動圖樣');
      G.edges = { w: Math.min(S >> 1 || 1, e.width || Math.max(1, S >> 2)), mask: m !== undefined && m < nT ? m : -1 }; G.mk = new Uint8Array(GN * GN); }
    G.detail = g.detail === true; state.tiles = true;
  }
  // copy the n x n part (ox, oy: which part, counted in n from the tile's top left) of tile `cell` of the tile atlas into an RGBA buffer `dst`
  // (row length `dw`) at x, y, top row last (textures start at the bottom); n is one cell (the whole tile unless ground.span cuts it)
  function paintTile(dst, dw, x, y, cell, ox = 0, oy = 0, n = G.S) {
    if (cell < 0) { const c = TP[TER.VOID].col; for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) { const d = ((y + r) * dw + x + k) * 4; dst[d] = c[0]; dst[d + 1] = c[1]; dst[d + 2] = c[2]; dst[d + 3] = 255; } return; }
    const at = G.at, M = at.meta, S = M.size, sx = (cell % M.cols) * S + ox * n, sy = Math.floor(cell / M.cols) * S + oy * n, px = at.px;
    for (let r = 0; r < n; r++) { const s = ((sy + r) * at.W + sx) * 4, d = ((y + n - 1 - r) * dw + x) * 4; for (let k = 0; k < n * 4; k++) dst[d + k] = px[s + k]; }
  }
  const tileFor = (i) => { const s = G.byT[TT[i]]; return s ? pickSet(s, G.H1[i], G.H2[i], time) : -2; };
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  // after paintTile drew cell i at x, y: blend the neighbours' tiles in near its four sides (west, east, north = -z = the tile's top, south)
  function paintEdge(i, x, y) {
    const E = G.edges, n = G.S, w = E.w, at = G.at, M = at.meta, S0 = M.size, gx = i % GN, gz = (i / GN) | 0, t = TT[i], dst = G.data, dw = G.TS, px = at.px;
    if (t === TER.VOID) return;
    const nb = [gx > 0 ? i - 1 : -1, gx < GN - 1 ? i + 1 : -1, gz > 0 ? i - GN : -1, gz < GN - 1 ? i + GN : -1], src = [], src0 = [];
    const off = (c, j) => (Math.floor(c / M.cols) * S0 + (((j / GN) | 0) % G.N) * n) * at.W + (c % M.cols) * S0 + (j % GN % G.N) * n;
    for (let q = 0; q < 4; q++) { const j = nb[q], c = j < 0 || TT[j] === t || TT[j] === TER.VOID ? -1 : G.shown[j];
      src.push(c < 0 ? -1 : off(c, j)); src0.push(c < 0 || G.lv[j] === 1 || G.old[j] < 0 ? -1 : off(G.old[j], j)); }
    if (src.every((s) => s < 0)) return;
    const mk = E.mask, mx = mk < 0 ? 0 : (mk % M.cols) * S0, my = mk < 0 ? 0 : Math.floor(mk / M.cols) * S0;
    for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) {
      const d0 = k, d1 = n - 1 - k, d2 = r, d3 = n - 1 - r; let q = 0, d = d0; if (d1 < d) { q = 1; d = d1; } if (d2 < d) { q = 2; d = d2; } if (d3 < d) { q = 3; d = d3; }
      if (d >= w || src[q] < 0) continue;
      const th = mk < 0 ? (BAYER[(r & 3) * 4 + (k & 3)] + .5) / 16 : px[((my + r % S0) * at.W + mx + k % S0) * 4] / 255;
      if (th >= .5 * (1 - (d + .5) / w)) continue;
      const s = (src[q] + r * at.W + k) * 4, o = ((y + n - 1 - r) * dw + x + k) * 4, f = G.lv[nb[q]], z = f < 1 && G.snap[nb[q]], b = z || px, p = z ? ((n - 1 - r) * n + k) * 4 : src0[q] < 0 ? s : (src0[q] + r * at.W + k) * 4; for (let a = 0; a < 4; a++) dst[o + a] = b[p + a] + (px[s + a] - b[p + a]) * f;
    }
  }
  // glow fade (EG.glowFade while flashing is reduced): a cell that starts to glow goes from the tile it showed (old) to its new one as egGV runs 0 to 1 (lv);
  // one that changes again half way starts from the pixels it shows (snap)
  function fadeTile(i, x, y) {
    const k = G.lv[i], n = G.S * 4, b = G.snap[i] || G.tmp; if (k === 1) return;
    if (b === G.tmp) paintTile(b, G.S, 0, 0, G.old[i], i % GN % G.N, ((i / GN) | 0) % G.N);
    for (let r = 0; r < G.S; r++) for (let a = 0, d = ((y + r) * G.TS + x) * 4; a < n; a++) G.data[d + a] = b[r * n + a] + (G.data[d + a] - b[r * n + a]) * k;
  }
  function snapCell(i) {
    const { S, TS } = G, n = S * 4, b = G.snap[i] = new Uint8Array(n * S), o = ((GN - 1 - Math.floor(i / GN)) * TS + i % GN) * n; G.lv[i] = 0;
    for (let r = 0; r < S; r++) b.set(G.data.subarray(o + r * TS * 4, o + r * TS * 4 + n), r * n);
  }
  function updateGround() {
    if (!G.on) return; const { S, TS, shown, lo, hi, old, lv } = G; let area = 0; lo.fill(GN); hi.fill(-1);
    const E = G.edges, mk = G.mk, todo = [];
    for (let i = 0; i < GN * GN; i++) { const c = tileFor(i), k = Math.min(1, egGV(i)); if (!k) { if (lv[i] === 1) { old[i] = shown[i]; delete G.snap[i]; } else if (lv[i]) snapCell(i); continue; } if (c === shown[i] && k === lv[i]) continue; shown[i] = c; lv[i] = k;
      if (E) { for (const j of [i, i % GN ? i - 1 : -1, i % GN < GN - 1 ? i + 1 : -1, i - GN, i + GN]) if (j >= 0 && j < GN * GN && !mk[j]) { mk[j] = 1; todo.push(j); } continue; }   // a cell's sides change with it
      const gx = i % GN, gz = Math.floor(i / GN); paintTile(G.data, TS, gx * S, (GN - 1 - gz) * S, c, gx % G.N, gz % G.N); fadeTile(i, gx * S, (GN - 1 - gz) * S); if (gx < lo[gz]) lo[gz] = gx; if (gx > hi[gz]) hi[gz] = gx; }
    for (const i of todo) { mk[i] = 0; const gx = i % GN, gz = Math.floor(i / GN), x = gx * S, y = (GN - 1 - gz) * S;
      paintTile(G.data, TS, x, y, shown[i], gx % G.N, gz % G.N); fadeTile(i, x, y); paintEdge(i, x, y); if (gx < lo[gz]) lo[gz] = gx; if (gx > hi[gz]) hi[gz] = gx; }
    for (let z = 0; z < GN; z++) if (hi[z] >= 0) area += hi[z] - lo[z] + 1;
    if (!area) return;
    if (G.full || area > GN * GN * .35) { G.tex.needsUpdate = true; G.full = false; G.up++; return; }
    for (let z = 0; z < GN; z++) if (hi[z] >= 0) {                                     // send only the changed strip of each row of cells
      const x = lo[z] * S, y = (GN - 1 - z) * S, w = (hi[z] - lo[z] + 1) * S, n = w * 4;
      for (let r = 0; r < S; r++) { const s = ((y + r) * TS + x) * 4; G.buf.set(G.data.subarray(s, s + n), r * n); }
      Object.assign(G.src.image, { data: G.buf.subarray(0, n * S), width: w, height: S }); G.at2.set(x, y); renderer.copyTextureToTexture(G.at2, G.src, G.tex); G.up++;
    }
  }

  // --- spell effects: flipbooks that play once, or loop while the object they follow lives
  const fxCfg = {}, fxList = [];
  function buildFx() {
    for (const [k, f] of Object.entries(isObj(SP.fx) ? SP.fx : {})) {
      const at = A[f.atlas]; if (!(k in FX) && !CUSTOM.test(k) || !at) continue;
      const c = cells(f.frames, at, 'CONTENT.sprites.fx.' + k + '.frames'); if (!c.length) continue;
      const blend = f.blend || at.meta.blend || 'add';
      fxCfg[k] = { at, cells: c, fps: f.fps || 12, size: f.size || FX[k] || 1, loop: FOLLOW.includes(k), particles: f.particles === true, mat: mat(at, false, blend === 'alpha' ? 'alpha' : 'add'),
        dim: f.dim ?? (blend === 'alpha' ? 1 : .3), face: f.face || '' };   // dim: colour while flashing is reduced; face: turn with the direction of travel
    }
  }
  // o: { pos | follow (anything with .pos and .dead) | beam: [a, b], scale, tint: [r, g, b], ground: object whose scale.x sizes a ground ring }
  function spawn(key, o) {
    const C = fxCfg[key]; if (!C || fxList.length >= 400) return null;
    const f = { key, C, m: quad(C.mat), t: 0, follow: o.follow || null, pos: o.pos ? o.pos.clone() : null, scale: o.scale || 1, beam: o.beam || null, ground: o.ground || null, cell: C.cells[0], tint: o.tint || ONE, flip: false, ang: 0 };
    shade(f);
    fxList.push(f); placeFx(f); state.fx = fxList.length; state.fxPeak = Math.max(state.fxPeak, fxList.length); return f;
  }
  const qa = new T.Vector3(), qb = new T.Vector3(), qs = new T.Vector3(), Z = new T.Vector3(0, 0, 1);
  // the effect's colour: its tint, times `dim` while flashing is reduced (EG.reduceFlashing; additive effects default to 0.3, like the engine's flashes)
  function shade(f) { const k = typeof egFlashOff !== 'undefined' && egFlashOff ? f.C.dim : 1, c = f.tint; tint(f.m, c[0] * k, c[1] * k, c[2] * k); }
  // face: which way a followed object moves on screen (its velocity, or its last step), from two projected points; kept while it stands still
  function heading(f, p) {
    const v = f.follow.vel; if (v) qb.copy(v).multiplyScalar(.05).add(p); else if (f.lp) qb.copy(p).add(p).sub(f.lp); else qb.copy(p); f.lp = (f.lp || new T.Vector3()).copy(p);
    qa.copy(p).project(camera); qb.project(camera); const dx = (qb.x - qa.x) * camera.aspect, dy = qb.y - qa.y; if (Math.hypot(dx, dy) < 1e-6) return;
    f.flip = dx < 0; f.ang = Math.atan2(dy, dx);
  }
  function placeFx(f) {
    const C = f.C, M = C.at.meta, size = C.size * f.scale * (f.ground ? f.ground.scale.x : 1), w = size, h = size * M.frameH / M.frameW, m = f.m;
    const p0 = f.follow ? f.follow.pos : f.pos; if (C.face && f.follow && !f.beam && !f.ground) heading(f, p0);
    setCell(m, C.at, f.cell, C.face === 'flip' && f.flip, w, h, .5, .5);
    if (f.beam) {                                                         // stretched from a to b, turned to face the camera
      qa.copy(f.beam[0]); qb.copy(f.beam[1]); if (f.ground) { qa.y = qb.y = .06; qs.set(0, 1, 0); } else camera.getWorldDirection(qs); qs.crossVectors(qs, v3.subVectors(qb, qa)).normalize().multiplyScalar(C.size * f.scale / 2);
      const P = m.geometry.attributes.position; P.setXYZ(0, qa.x + qs.x, qa.y + qs.y, qa.z + qs.z); P.setXYZ(1, qb.x + qs.x, qb.y + qs.y, qb.z + qs.z);
      P.setXYZ(2, qa.x - qs.x, qa.y - qs.y, qa.z - qs.z); P.setXYZ(3, qb.x - qs.x, qb.y - qs.y, qb.z - qs.z); P.needsUpdate = true; m.position.set(0, 0, 0); m.rotation.set(0, 0, 0); return;
    }
    const p = f.follow ? f.follow.pos : f.pos;
    if (f.ground) { m.position.set(p.x, .06, p.z); m.rotation.set(-Math.PI / 2, 0, 0); } else { m.position.copy(p); m.quaternion.copy(camera.quaternion); if (C.face === 'turn') m.rotateOnAxis(Z, f.ang); }
  }
  function updateFx(dt) {
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i], C = f.C, n = C.cells.length; f.t += dt;
      const k = Math.floor(f.t * C.fps), done = f.follow ? f.follow.dead : k >= n;
      if (done) { free(f.m); fxList.splice(i, 1); continue; }
      f.cell = C.cells[C.loop || f.follow ? k % n : Math.min(n - 1, k)]; placeFx(f); shade(f);
    }
    state.fx = fxList.length;
  }
  function clearFx() { for (const f of fxList) free(f.m); fxList.length = 0; state.fx = 0; }
  // particles off while an engine effect runs, so its flipbook replaces it; the effect's light, shake and sound stay
  let muted = false; const NOOP = () => null;
  function mute(on) { const was = muted; muted = on; if (on) ADD.emit = SMOKE.emit = NOOP; else { delete ADD.emit; delete SMOKE.emit; } return was; }
  const quiet = (on, fn) => { const was = mute(on); try { return fn(); } finally { mute(was); } };
  let inMeteor = false;
  // the projectile of `kind` the engine actually put into projs while fn ran (the last one, or null): the orb flipbook follows that
  // object, not projs' last entry. Another module may take the new orb out of projs again (kit/spellkit.js moves it to its own list
  // when CONTENT sets bolt.hitElem) or create none at all (bolt.fromSky); and the two modules load in either order (DEVLOG #150)
  function pushed(kind, fn) {
    const L = projs, own = Object.prototype.hasOwnProperty.call(L, 'push'), prev = L.push; let got = null;
    L.push = function (...a) { for (const x of a) if (x && x.kind === kind) got = x; return prev.apply(this, a); };
    try { fn(); } finally { if (own) L.push = prev; else delete L.push; }
    return got;
  }
  function hookFx() {
    const has = (k) => !!fxCfg[k] && !fxCfg[k].particles, wrap = (name, fn) => { const o = window[name], w = function () { return fn(o, arguments); }; window[name] = Object.assign(w, o); }; // the replacement carries the original's own properties (a content pack may have tagged it)
    if (fxCfg.fireball) { wrap('fireballVisual', (o, a) => { spawn('fireball', { follow: a[0], scale: a[2] || 1, tint: a[1] }); if (fxCfg.fireball.particles) o.apply(null, a); });
      if (has('fireball')) wrap('fireTrail', () => {}); }
    if (fxCfg.orb) wrap('spawnOrb', (o, a) => { let r; const p = pushed('bolt', () => { r = quiet(has('orb'), () => o.apply(null, a)); }); if (p) spawn('orb', { follow: p }); return r; });
    wrap('explode', (o, a) => { const key = inMeteor && fxCfg.impact ? 'impact' : fxCfg.explosion ? 'explosion' : '';
      if (!key) return quiet(false, () => o.apply(null, a)); quiet(!fxCfg[key].particles, () => o.apply(null, a)); spawn(key, { pos: a[0], scale: a[1] ?? 1, tint: a[2] }); });
    if (fxCfg.zap) wrap('zapBurst', (o, a) => { quiet(has('zap'), () => o.apply(null, a)); spawn('zap', { pos: a[0] }); });
    if (fxCfg.chain) wrap('bolt', (o, a) => { if (!a[4]) return o.apply(null, a); spawn('chain', { beam: [a[0].clone(), a[1].clone()] }); if (fxCfg.chain.particles) o.apply(null, a); });
    wrap('updateMeteors', (o, a) => {
      if (fxCfg.meteor) for (const m of meteors) if (!m.egFx) { m.egFx = 1; m.mesh.visible = false; spawn('meteor', { follow: m }); }
      inMeteor = true; try { quiet(has('meteor') || muted, () => o.apply(null, a)); } finally { inMeteor = false; }
      if (has('meteor')) for (const r of rocks) r.mesh.visible = false;
    });
    if (fxCfg.ring) wrap('startBlood', (o, a) => { o.apply(null, a); const r = rites[rites.length - 1]; if (!fxCfg.ring.particles) r.mesh.visible = false; spawn('ring', { follow: r, ground: r.mesh }); });
    // blink ends and path, a monster falling, loot picked up, the blood rite's bolts (each while it flies)
    const at1 = (x, z, y = 1) => new T.Vector3(x, y, z);
    EG.on('blink', (b) => { spawn('blinkFrom', { pos: at1(b.from.x, b.from.z) }); spawn('blinkTo', { pos: at1(b.to.x, b.to.z) }); spawn('blinkPath', { beam: [at1(b.from.x, b.from.z), at1(b.to.x, b.to.z)] }); });
    EG.on('pickup', (p) => spawn('pickup', { pos: at1(p.x, p.z, .5) }));
    if (fxCfg.death) { wrap('killEnemy', (o, a) => { const e = a[0], was = !!e && e.alive; const r = quiet(has('death'), () => o.apply(null, a)); if (was && !e.alive) spawn('death', { pos: at1(e.pos.x, e.pos.z, .5) }); return r; });
      wrap('dropLoot', (o, a) => quiet(false, () => o.apply(null, a))); }   // the death flipbook replaces the death burst; dropped loot keeps its sparkle
    if (fxCfg.bloodBolt) wrap('updateRites', (o, a) => { const r = quiet(has('bloodBolt') || muted, () => o.apply(null, a));
      for (const R of rites) for (const b of R.bolts) if (!b.egFx && !b.dead) { b.egFx = 1; spawn('bloodBolt', { follow: b }); } return r; });
    if (fxCfg.hit) wrap('dealDamage', (o, a) => { const e = a[0], was = !!e && e.alive; o.apply(null, a); if (was) spawn('hit', { pos: v3.set(e.pos.x, e.T.float ? 1.6 : .8, e.pos.z) }); });
  }

  // --- whole screen in low resolution, scaled up by a whole number
  const keep = new T.Vector3();
  function lowSize() {
    const dpr = window.devicePixelRatio || 1; let k = Math.max(1, Math.round(innerHeight * dpr / ROWS));
    if (EGPost.state.lite && dpr / k > .75) k = Math.ceil(dpr / .75);           // postfx caps the pixel ratio at .75 without a graphics card
    if (renderer.getPixelRatio() !== dpr / k) renderer.setPixelRatio(dpr / k);
    const s = renderer.getDrawingBufferSize(v2), cw = s.x * k / dpr + 'px', ch = s.y * k / dpr + 'px';
    if (canvas.style.width !== cw || canvas.style.height !== ch) Object.assign(canvas.style, { width: cw, height: ch, imageRendering: 'pixelated' });
    Object.assign(state, { lowRes: true, scale: k, w: s.x, h: s.y });
  }
  const render0 = EGPost.render;
  EGPost.render = function () {
    if (!pixelOn) return render0();
    lowSize(); camFrame(); keep.copy(camera.position); snap(camera.position); camera.updateMatrixWorld();
    const U = EGPost.uniforms.uTilt, tilt = U.value; U.value = 0;           // no tilt-shift blur in this mode
    try { render0(); } finally { U.value = tilt; camera.position.copy(keep); camera.updateMatrixWorld(); }
  };

  // --- every frame, after the engine's own visual update
  function update(dt) {
    camFrame(); updateActors(dt); updateProps(); updateGround(); updateFx(dt);
    if (G.on && !G.detail && window.EGDetail) for (const S of EGDetail.sets) S.mesh.visible = false;
  }
  Promise.all(Object.entries(SP.atlases).map(([n, a]) => loadAtlas(n, a))).then(() => {
    buildActors(); buildProps(); buildGround(); buildFx(); hookFx();
    // take visuals at the moment of wrapping, not when this file ran: another module (kit/look.js) may have wrapped it while the atlases loaded
    const visuals0 = window.visuals; window.visuals = Object.assign(function (dt) { visuals0(dt); update(dt); }, visuals0);
    const cw = window.clearWorld; window.clearWorld = function () { cw.apply(null, arguments); dropMonsters(); clearFx(); };
    const ce = EG.clearEffects; EG.clearEffects = function () { ce.apply(EG, arguments); clearFx(); };
    EG.on('enemyAttack', attackPose);
    camFrame(); update(0); state.ready = true;
  });
  // tests read what is shown; nothing here changes the game
  function debug(x) {
    const R = x === player ? you : mons.get(x) || propRecs.find((r) => r.p === x || r.p.tower === x); if (!R) return null;
    const M = (R.cfg.at || {}).meta, c = R.cell;
    return { anim: R.anim || R.name, dir: R.dir, cell: c, row: M ? Math.floor(c / M.cols) : -1, col: M ? c % M.cols : -1, flip: !!R.flip, visible: R.m.visible, x: R.m.position.x, y: R.m.position.y, z: R.m.position.z, w: R.w, h: R.h, mesh: R.m };
  }
  // EG.fx(key, { pos | follow | from + to, scale, tint }): play a flipbook of CONTENT.sprites.fx (an engine key or custom:<name>) at a point
  // ({ x, y, z } or [x, y, z]), on an object with .pos (looped until its .dead), or stretched from one point to another; ground: true lays it flat on the ground
  const vec = (p) => (Array.isArray(p) ? new T.Vector3(p[0], p[1], p[2]) : new T.Vector3(p.x, p.y || 0, p.z));
  const FLAT = { scale: { x: 1 } };
  function fx(key, o = {}) {
    if (!fxCfg[key]) { warn('EG.fx：CONTENT.sprites.fx 沒有 ' + key + '（或圖集讀不到），略過'); return null; }
    const q = { scale: o.scale, tint: o.tint, ground: o.ground === true ? FLAT : null }; if (o.follow && o.follow.pos) q.follow = o.follow; else if (o.from && o.to) q.beam = [vec(o.from), vec(o.to)]; else if (o.pos) q.pos = vec(o.pos); else return null;
    return spawn(key, q);
  }
  if (state.active) { EG.pose = pose; EG.fx = fx; }
  window.EGSprites = { state, validate, debug, snap, actorCfg, fxCfg, fxList, propRecs, ground: G, tileFor: (i) => (G.on ? tileFor(i) : -1), shown: (i) => (G.on ? G.shown[i] : -1), pool, update, pose, fx };
})();
