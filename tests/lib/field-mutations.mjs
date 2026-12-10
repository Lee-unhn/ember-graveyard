// Engine fields of DEVLOG timeline #55: the defects that the field tests
// (tests/fields.spec.js through node tests/unit.mjs --fields-only) must catch. tests/run-all.mjs plants every defect at once;
// tests/field-mutations.mjs plants them one at a time. The third field names the page that must notice ('demo' or 'set').

export const FIELD_MUTATIONS = [
  // 1. death tips
  ['[EG_TERM.gas]:EG_TERM.tipGas,...egTips()};', '[EG_TERM.gas]:EG_TERM.tipGas};', 'set'],                                              // content tips ignored
  // 13. projectile spawn and end events
  ['attachLight(p,0xff7a2e,2.3,8);projs.push(p);egProj(p);', 'attachLight(p,0xff7a2e,2.3,8);projs.push(p);', 'demo'],               // a fireball's spawn is not reported
  ['function egPE(p,hit,w){if(p.egEnd)return;p.egEnd=1;', 'function egPE(p,hit,w){', 'demo'],                                       // a projectile ends twice
  ['projs.splice(i,1);egPE(p,hit);egCur=p.c;', 'projs.splice(i,1);egPE(p);egCur=p.c;', 'demo'],                                       // a hit is reported as expire / wall
  ["p.dead = true; egPE(p, 0, 'detonate');", 'p.dead = true;', 'set'],                                                                  // spellkit's own fireballs never end
  // 2. pose:attack
  ["if(e.atk<=0){e.atk=.9;egEmit('enemyAttack',{enemy:e,type:e.type});hurtPlayer(", 'if(e.atk<=0){e.atk=.9;hurtPlayer(', 'demo'],          // no attack event
  ["    EG.on('enemyAttack', attackPose);\n", '', 'set'],                                                                                  // the sprite ignores the attack
  ['until: time + dur(S, R ? R.dir : \'down\') };', 'until: Infinity };', 'set'],                                                       // the pose never ends
  // 3. EG.enemyLook
  ['e.egIn=g}e.egIn.scale.setScalar(L.scale);', 'e.egIn=g}', 'demo'],                                                                // the 3D model never scales
  ['m.color.copy(u.c0).multiply(', 'm.color.copy(u.c0);(', 'demo'],                                                                   // the 3D tint is lost
  ['k = L ? L.scale : 1, w = M.frameW', 'k = 1, w = M.frameW', 'set'],                                                                  // the sprite keeps its size
  ['c = L ? L.tint : ONE;', 'c = ONE;', 'set'],                                                                                         // the sprite keeps its colour
  // 7. props order
  ['pickSet(S, R.cfg.order ? (R.idx % S.v.length + .5) / S.v.length : R.h1, R.h2, time)', 'pickSet(S, R.h1, R.h2, time)', 'set'],          // order ignored
  // 10, 11. flipbook dim and face
  ['const k = typeof egFlashOff !== \'undefined\' && egFlashOff ? f.C.dim : 1, c = f.tint;', 'const k = 1, c = f.tint;', 'set'],             // flipbooks stay bright
  ['placeFx(f); shade(f);', 'placeFx(f);', 'set'],                                                                                           // only the spawn frame is dimmed
  ["setCell(m, C.at, f.cell, C.face === 'flip' && f.flip, w, h, .5, .5);", 'setCell(m, C.at, f.cell, false, w, h, .5, .5);', 'set'],            // never mirrored
  ["if (C.face === 'turn') m.rotateOnAxis(Z, f.ang);", '', 'set'],                                                                            // never turned
  ['f.flip = dx < 0; f.ang = Math.atan2(dy, dx);', 'f.flip = dx < 0; f.ang = Math.atan2(dx, dy);', 'set'],                                 // turned the wrong way
  // 15. the screen's own random numbers
  ["for(const n of ['visuals','explode','zapBurst','bolt','fireballVisual','fireTrail'])window[n]=egVis(window[n]);", '', 'demo'],     // only emit is covered
  ['PSys.prototype.emit=egVis(PSys.prototype.emit);', '', 'demo'],                                                                         // the density check draws game numbers
  ['if(CONTENT.render&&CONTENT.render.visualRandom)egVRon=true;', '', 'set'],                                                                // the field is ignored
  ['const g=Math.random;Math.random=egVR||(egVR=mulberry32(20261210));try{return f.apply(this,arguments)}finally{Math.random=g}', 'return f.apply(this,arguments)', 'demo'],   // nothing is swapped
  // 5. sound routes
  ['o.connect(g).connect(egBus());o.start(t)', 'o.connect(g).connect(sfxBus);o.start(t)', 'demo'],                                      // tones bypass the routes
  ["egSfxRoute('pick','ui');", '', 'demo'],                                                                                               // pick on the fx route
  ['egRt=egRoutes[k];try{return f.apply(this,arguments)}finally{egRt=p}', 'egRt=egRoutes[k];return f.apply(this,arguments)', 'demo'],   // the route sticks after a sound
  ['egVol[r]=v;if(egBuses&&egBuses.ctx===AC)egBuses[r].gain.value=v;', 'egVol[r]=v;if(egBuses&&egBuses.ctx===AC)for(const q of EG_ROUTES)egBuses[q].gain.value=v;', 'demo'],   // one volume moves all routes
];
