// Engine fields of DEVLOG timeline #55: the defects that the field tests
// (tests/fields.spec.js through node tests/unit.mjs --fields-only) must catch. tests/run-all.mjs plants every defect at once;
// tests/field-mutations.mjs plants them one at a time. The third field names the page that must notice ('demo' or 'set').

export const FIELD_MUTATIONS = [
  // 1. death tips
  ['[EG_TERM.gas]:EG_TERM.tipGas,...egTips()};', '[EG_TERM.gas]:EG_TERM.tipGas};', 'set'],                                              // content tips ignored
  // 13. projectile spawn and end events
  ['attachLight(p,0xff7a2e,2.3,8);projs.push(p);egProj(p);', 'attachLight(p,0xff7a2e,2.3,8);projs.push(p);', 'demo'],               // a fireball's spawn is not reported
  // (egPE's "only once" guard has no defect here: every caller takes the projectile off its list before reporting, so no engine path
  //  reaches it twice; it stays as a second line of defence, like the blink bound in DEVLOG #154)
  ['projs.splice(i,1);egPE(p,hit);egCur=p.c;', 'projs.splice(i,1);egPE(p);egCur=p.c;', 'demo'],                                       // a hit is reported as expire / wall
  ["p.dead = true; egPE(p, 0, 'detonate');", 'p.dead = true;', 'set'],                                                                  // spellkit's own fireballs never end
  // 2. pose:attack
  ["if(e.atk<=0){e.atk=.9;egEmit('enemyAttack',{enemy:e,type:e.type});hurtPlayer(", 'if(e.atk<=0){e.atk=.9;hurtPlayer(', 'demo'],          // no attack event
  ["    EG.on('enemyAttack', attackPose);\n", '', 'set'],                                                                                  // the sprite ignores the attack
  ['until: time + dur(S, R ? R.dir : \'down\') };', 'until: Infinity };', 'set'],                                                       // the pose never ends
  // 3. EG.enemyLook
  ['egInner(e).scale.setScalar(L.scale);', 'egInner(e);', 'demo'],                                                                      // the 3D model never scales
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
  ['window[n]=egVis(window[n]);', ';', 'demo'],     // only emit is covered
  ['PSys.prototype.emit=egVis(PSys.prototype.emit);', '', 'demo'],                                                                         // the density check draws game numbers
  ['if(CONTENT.render&&CONTENT.render.visualRandom)egVRon=true;', '', 'set'],                                                                // the field is ignored
  ['const g=Math.random;Math.random=egVR||(egVR=mulberry32(20261210));try{return f.apply(this,arguments)}finally{Math.random=g}', 'return f.apply(this,arguments)', 'demo'],   // nothing is swapped
  // 5. sound routes
  ['o.connect(g).connect(egBus());o.start(t)', 'o.connect(g).connect(sfxBus);o.start(t)', 'demo'],                                      // tones bypass the routes
  ["egSfxRoute('pick','ui');", '', 'demo'],                                                                                               // pick on the fx route
  ['egRt=egRoutes[k];try{return f.apply(this,arguments)}finally{egRt=p}', 'egRt=egRoutes[k];return f.apply(this,arguments)', 'demo'],   // the route sticks after a sound
  ['egVol[r]=v;if(egBuses&&egBuses.ctx===AC)egBuses[r].gain.value=v;', 'egVol[r]=v;if(egBuses&&egBuses.ctx===AC)for(const q of EG_ROUTES)egBuses[q].gain.value=v;', 'demo'],   // one volume moves all routes
  // 9. more flipbook keys
  ["spawn('blinkTo', { pos: at1(b.to.x, b.to.z) }); ", '', 'set'],                                                                        // no flipbook at the blink's end
  ["if (was && !e.alive) spawn('death',", "if (was && e.alive) spawn('death',", 'set'],                                                    // no death flipbook
  ["      wrap('dropLoot', (o, a) => quiet(false, () => o.apply(null, a))); }", '      }', 'set'],                                       // loot loses its sparkle
  ["EG.on('pickup', (p) => spawn('pickup', { pos: at1(p.x, p.z, .5) }));", '', 'set'],                                                    // no pickup flipbook
  ["b.egFx = 1; spawn('bloodBolt', { follow: b });", 'b.egFx = 1;', 'set'],                                                               // the bolts fly bare
  ['f.cell = C.cells[C.loop || f.follow ? k % n', 'f.cell = C.cells[C.loop ? k % n', 'set'],                                              // a followed custom effect freezes on its last frame
  ['CUSTOM = /^custom:[A-Za-z0-9_-]+$/', 'CUSTOM = /^$/', 'set'],                                                                         // custom keys refused
  ['if (state.active) { EG.pose = pose; EG.fx = fx; }', 'if (state.active) { EG.pose = pose; }', 'set'],                                 // no EG.fx
  // 14. ground glow fade-in
  ['if(g){const gj=(.7+.6*JG[q]/255)*egGK(ti,t);', 'if(g){const gj=(.7+.6*JG[q]/255);', 'set'],                                       // the factor is never applied
  ['egGA[j]=Math.min(1,egGA[j]+dt/egGF.secs);', 'egGA[j]=1;', 'set'],                                                                   // no fade: straight to the cap
  ['return egGA[j]*egGF.max}', 'return egGA[j]}', 'set'],                                                                               // no cap
  ['if(egFlashOff!==egGOff){egGOff=egFlashOff;for(const j of egGLit)paintCell(j)}', '', 'set'],                                       // stays dim after flashing is back
  ['if(!TP[TT[j]].glow){egGT[j]=255;egGA[j]=0;egGLit.splice(n,1)}', 'if(0){}', 'set'],                                                  // a cell glowing again does not fade
  ['if(CONTENT.render&&CONTENT.render.glowFade)egGlowFade(CONTENT.render.glowFade);', '', 'set'],                                       // the field is ignored
  ['egGF=v?{secs:.4,max:.5,', 'egGF=v?{secs:.1,max:.5,', 'set'],                                                                       // too fast by default
  // 4. short jolts
  ['const r=v.apply(this,arguments);egJoltStep();return r', 'const r=v.apply(this,arguments);return r', 'demo'],                        // jolts never advance
  ['if(enemies.includes(o)){if(o.egJolt||o.egIn)egInner(o).position.set(d.x,d.y,d.z)}', 'if(enemies.includes(o)){o.g.position.x+=d.x;o.g.position.z+=d.z}', 'demo'],   // the monster itself moves
  ['for(const o of egJL)o.egJolt=null;return r.apply', 'return r.apply', 'demo'],                                                       // a reset leaves the prop jolting
  ['if(!(enemies.includes(o)||props.includes(o)&&o.g&&o.pos0))', 'if(!(enemies.includes(o)||props.includes(o)))', 'demo'],              // a fence is accepted
  ['const j = jolt(e); show(R, { x: e.pos.x + j.x, y: e.pos.y + j.y,', 'const j = jolt(e); show(R, { x: e.pos.x + j.x, y: e.pos.y,', 'set'],   // sprite monsters never sink
  ['R.m.position.set(p.x, j.y, p.z)', 'R.m.position.set(p.x, 0, p.z)', 'set'],                                                          // sprite props never sink
  // 6. ground.span
  ['const X = i % GN - i % GN % N, Z = Math.floor(i / GN) - Math.floor(i / GN) % N;', 'const X = i % GN, Z = Math.floor(i / GN);', 'set'],   // each cell of a block picks its own tile
  ['c, gx % G.N, gz % G.N);', 'c, 0, 0);', 'set'],                                                                                          // every cell shows the tile's top-left part
  ['const T0 = at.meta.size, S = T0 / N, TS', 'const T0 = at.meta.size, S = T0, TS', 'set'],                                              // the pattern is drawn N times too big
  ['gt.repeat.set(140 / N, 140 / N)', 'gt.repeat.set(140, 140)', 'set'],                                                                  // the outer ground keeps one tile per metre
  // 12. bands
  ['  if (BD.fog) {', '  if (false) {', 'look'],                                                                                           // the fog stays smooth
  ['m.fragmentShader = m.fragmentShader.replace(BLOOM_AT,', "m.fragmentShader = m.fragmentShader.replace('@@',", 'look'],                    // the bloom stays smooth
  ['      if (BD.mist) bandMist();', '', 'look'],                                                                                           // the mist stays smooth
  ['R = px / 2, K = BD.halo || 4;', 'R = px / 2, K = 4;', 'look'],                                                                          // the halo keeps 4 steps
  ["unit(v.bands.dither, w + '.dither');", '', 'look'],                                                                                     // dither 2 accepted
  // 8. ground.edges
  ['paintTile(G.data, TS, x, y, shown[i], gx % G.N, gz % G.N); fadeTile(i, x, y); paintEdge(i, x, y);', 'paintTile(G.data, TS, x, y, shown[i], gx % G.N, gz % G.N); fadeTile(i, x, y);', 'set'],   // hard square sides
  ['for (const j of [i, i % GN ? i - 1 : -1, i % GN < GN - 1 ? i + 1 : -1, i - GN, i + GN])', 'for (const j of [i])', 'set'],              // neighbours keep stale sides
  ['if (th >= .5 * (1 - (d + .5) / w)) continue;', 'if (th >= .5) continue;', 'set'],                                                      // no fall-off: the whole strip dithers evenly
  ['const th = mk < 0 ? (BAYER', 'const th = true ? (BAYER', 'set'],                                                                       // the mask is ignored
  // follow-ups to the fields above (DEVLOG section 9): glow fade on pixel tiles and CONTENT.look, emitHot, clearWorld and rite bolts, meteor / burn / rite events, EG.fx ground, bloom hue
  ['const k = G.lv[i], n = G.S * 4, b = G.snap[i] || G.tmp; if (k === 1) return;', 'const k = G.lv[i], n = G.S * 4, b = G.tmp; return;', 'set'],              // the new tile shows at once
  ['src0.push(c < 0 || G.lv[j] === 1 || G.old[j] < 0 ? -1 : off(G.old[j], j));', 'src0.push(-1);', 'set'],                                   // the neighbours' sides jump
  ['if (!k) { if (lv[i] === 1) { old[i] = shown[i]; delete G.snap[i]; } else if (lv[i]) snapCell(i); continue; }', '', 'set'],                                                                                       // the tile shown before is never kept
  ['- was[c]) * Math.min(1, g);', '- was[c]);', 'look'],                                                                                        // CONTENT.look's tint and glow jump
  ['&& g < 2 ? egGF.max : 1)', '&& g < 2 ? 1 : 1)', 'look'],                                                                                  // the look glow ignores max
  ["'fireTrail','emitHot'])", "'fireTrail'])", 'demo'],                                                                            // hot ground draws game numbers
  ['booms.length=hot.length=emitHot.acc=0;', 'booms.length=hot.length=0;', 'demo'],                                                            // the leftover fraction survives a reset
  ['for(const b of o.bolts)b.dead=true;r(o.mesh,1)', 'r(o.mesh,1)', 'demo'],                                                                   // blood bolts of a cleared rite stay alive
  ["player.alive=true;player.hp=player.maxhp;player.cast=null;", "projs.length=0;player.alive=true;player.hp=player.maxhp;player.cast=null;", 'demo'],   // clearWorld drops projectiles without a projEnd
  ["if(n)egOb(n,o,'clear')", '', 'demo'],                                                                                                      // clearing ends nothing
  ["m.dead=true;egOb('meteor',m,'land');", 'm.dead=true;', 'demo'],                                                                            // a landing is not reported
  ["burns.push(b);egOb('burn',b)}", 'burns.push(b)}', 'demo'],                                                                                 // burning ground starts unseen
  ["rites.splice(i, 1); egOb('rite', o, 'expire');", 'rites.splice(i, 1);', 'set'],                                                           // a rite run by kit/spellkit.js never ends
  ["cast:(n==='rite'?o.k:o.c)||null", 'cast:o.c||null', 'demo'],                                                                               // a rite reports its centre as its cast
  ['ground: o.ground === true ? FLAT : null', 'ground: null', 'set'],                                                                          // the option is ignored
  ['if (f.ground) { qa.y = qb.y = .06;', 'if (false) { qa.y = qb.y = .06;', 'set'],                                                     // a stretched one still faces the camera
  ["c += egB * max( floor( egM * '", "c += max( floor( egB * '", 'look'],                                                                       // each colour stepped by itself again
  // screens that must not overlap, Tab, numbers carried over (DEVLOG section 10)
  ['egSafe=()=>/^(dialog|', 'egSafe=()=>/^(', 'demo'],                                                                                      // a lit tower does not protect
  ['outro|end)$/.test(', 'end)$/.test(', 'demo'],                                                                                     // nor does a fallen boss
  ['egSafe=()=>/^(', 'egSafe=()=>egSafe.s=egSafe.s||/^(', 'demo'],   // the protection never ends
  ['s.t+=egSafe()?9:dt;', 's.t+=dt;', 'demo'],                                                                                             // the shock wave outlives the boss
  ['&&!e.flags.dark&&player.alive){', '&&!e.flags.dark){', 'demo'],                                                                         // half-health words over the death screen
  ['after(2.8,()=>player.alive&&playDialog(', 'after(2.8,()=>playDialog(', 'demo'],                                                         // the words after the fall over the death screen
  ['if(dlg){dlg.then=null;endDialog()}egNext=null;', 'egNext=null;', 'demo'],                                                 // an open dialogue is carried into the retry
  ["if(e.code==='Tab'&&egPlay()){", "if(e.code==='Tab'){", 'demo'],                                                                         // Tab opens the bag behind every screen
  ['pickups=0;wave=1;', 'pickups=0;', 'demo'],                                                                                              // story monsters hit as hard as the last free-play wave
  ['tk=story.tk||0;', 'tk=terrainKills;', 'demo'],                                                                                          // the ending forgets the terrain kills before a retry
  // small states that outlived their moment (DEVLOG section 11)
  ['dir=egDir(c);', 'dir=new V3(c.target.x-h.x,0,c.target.z-h.z).normalize();', 'demo'],                                                    // a click at the feet sends the spell backwards
  ['return d.lengthSq()<1?d.set(Math.sin(player.face),0,Math.cos(player.face)):d.normalize()', 'return d.normalize()', 'demo'],              // a click on the mage gives no direction
  ['if(e.flash>0&&(e.flash-=dt)<=0)for(const m of e.mats)m.emissive.copy(m.userData.e0);', '', 'demo'],                                       // the hit flash lasts the whole death
  ['egLava(dt);if(player.alive&&!egEnd()){', "if(player.alive&&!egEnd()){if(lmb)tryCast('fire',1);egLava(dt);", 'demo'],                     // burnt to death, the mage still casts and heals
  ['if(egHeld)egNext=t;else t()', 't()', 'demo'],                                                                                             // the next step runs behind a held screen
  ["egNext=null;$('#vig')", "$('#vig')", 'demo'],                                                                      // the waiting step survives a retry
  ["$('#vig').style.boxShadow='';for(", 'for(', 'demo'],                                                                                      // the red rim survives a retry
  ["}else $('#chainTag').hidden=true}", '}}', 'demo'],                                                                                       // the tag of a broken chain stays
  ["if(s)startStory(s.act,true);else{", "if(1)startStory(s?s.act:0,!!s);else{", 'demo'],                                                     // continue without a save starts over
  ['&&egSetOk(k,s[k]))', ')', 'demo'],                                                                                                       // any number is a volume
  // found by a review of sections 9 and 10 (DEVLOG section 12)
  ['||dlg||egSafe())return;', '||egSafe())return;', 'demo'],                                                                                 // killed in the frame the half-health words open
  ["if(egSafe())player.tacc=0;else if(k&&", 'if(k&&', 'demo'],                                                                              // lava burn saved up while nothing hurts
  ["if(o.alive){o.lastKind='';killEnemy(o)}", 'if(o.alive)killEnemy(o);', 'demo'],                                                            // minions swept away count as terrain kills
  ['egGL.includes(j)||egGL.push(j)', 'egGL.push(j)', 'set'],                                                                                // a cell that changes again fades twice as fast
  ['b = G.snap[i] = new Uint8Array(n * S)', 'b = new Uint8Array(n * S); G.old[i] = G.shown[i]; const o1 = 0', 'set'],                                                   // and jumps to the full tile it was fading to
  ['z = f < 1 && G.snap[nb[q]]', 'z = null', 'set'],                                                                                       // so do the sides on its neighbours
  ['qs.set(0, 1, 0);', 'qs.set(0, -1, 0);', 'set'],                                                                                    // a strip on the ground lies upside down
  // rock, terrain and the chain tag (DEVLOG section 13)
  ['if(c&&c.solid){let m=1e9', 'if(0){let m=1e9', 'demo'],                                                                                 // rock that hardens around someone keeps them
  ['m=Math.min(1,1/m);p.x+=X*m', 'm=Math.min(1,.5/m);p.x+=X*m', 'demo'],                                                                   // out more slowly than speed gear walks in: through the wall
  ['else{p.x+=1e-6;p.z+=1e-6}', '', 'demo'],                                                                                               // nobody on the edge of a tile is pushed
  ['if(e.tacc>=12||e.tacc>=e.hp){', 'if(e.tacc>=12){', 'demo'],                                                                            // a boss at 5 health walks out of the fire
  ['time-chainT>1.2', 'time-chainT>1.4', 'demo'],                                                                                          // the tag outlives the chain
  // keyboard and touch (DEVLOG section 13)
  ['if(dlg||r||egPlay())e.preventDefault();', 'e.preventDefault();', 'demo'],                                                              // Space toggles no check box
  ["  addEventListener('blur', joyEnd);", '', 'demo'],                                                                                      // the stick waits for a finger that is gone
  ["if (s === 'fire') lmb = true; tryCast(s);", "if (s === 'fire') lmb = true; else tryCast(s);", 'demo'],                                 // a short tap on the fireball is lost
  ['&&cds[id]<=c.dur-c.t)egQ=', ')egQ=', 'demo'],                                                                                          // a spell that will not be ready replaces the waiting one (section 14)
];
