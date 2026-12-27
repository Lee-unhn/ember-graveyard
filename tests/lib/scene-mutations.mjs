// defects for the scene switch (EG.enterScene / EG.leaveScene in kit/world.js and its hooks in story.js, combat.js, blink.js,
// sprites.js, look.js, spellkit.js). tests/run-all.mjs plants them all at once; tests/scene-mutations.mjs plants them one at a time
// and requires node tests/unit.mjs --scene-only to turn red. The third field names the scene page that must notice.
export const SCENE_MUTATIONS = [
  // the room's edge and walls
  ['if(R>m&&R>1e-6){p.x=S.cx+dx/R*m;p.z=S.cz+dz/R*m}', '', 'demo'],                                                                    // a circle room has no edge
  ['else{p.x=clamp(p.x,S.x0+r,S.x1-r);p.z=clamp(p.z,S.z0+r,S.z1-r)}', 'else{}', 'demo'],                                               // a box room has no edge
  ["{n:'場外',col:[5,5,9,255],solid:1}", "{n:'場外',col:[5,5,9,255]}", 'demo'],                                                       // outside cells do not block
  ['if(!e.T.float)pushOut(e.pos,e.radius);else egBound(e.pos,e.radius)', 'if(!e.T.float)pushOut(e.pos,e.radius)', 'demo'],           // floaters leave the room
  ['||!egInside(p.pos.x,p.pos.z,1.5)){', '||Math.hypot(p.pos.x,p.pos.z)>44){', 'demo'],                                               // projectiles fly through the wall
  // (blink's own bound egInside is a second guard: the solid outside cells already stop it, so its check is caught by the 'outside cells do not block' defect above)
  ['function setT(i,t,tm){if(i<0||TT[i]===TER.VOID)return;', 'function setT(i,t,tm){if(i<0)return;', 'demo'],                        // spells turn outside cells into lava
  // laying the room out
  ['put(cellOf(cx+q[0],cz+q[1]))', 'put(cellOf(cx+q[1],cz+q[0]))', 'demo'],                                                           // single cells painted with x and z swapped
  ['mark(cellOf(cx-Wd/2+j+.5,cz-H/2+k+.5),t)', 'mark(cellOf(cx-Wd/2+j+.5,cz+H/2-k-.5),t)', 'demo'],                                   // rows drawn upside down
  ["for(const k of Object.keys(d))if(!EG_SC_KEYS.includes(k))egW('enterScene: unknown key '+k+' ignored');", '', 'demo'],             // a misspelt key passes silently
  // putting the field away and back
  ['for(const o of obstacles)o.r=0;', '', 'demo'],                                                                                      // tombs and towers still block inside the room
  ['for(const p of props){p.off=true;if(p.g)p.g.visible=false}', 'for(const p of props){if(p.g)p.g.visible=false}', 'demo'],        // hidden props still take hits and burn
  ['fencePosts.visible=fenceRails.visible=decoG.visible=false;', 'decoG.visible=false;', 'demo'],                                      // the fence stays in the room
  ['enemies.length=0;\n  const keep=timers.filter(T=>!T.c);', '\n  const keep=timers.filter(T=>!T.c);', 'demo'],                       // monsters follow into the room
  ['const keep=timers.filter(T=>!T.c);EG.clearEffects();timers.push(...keep);', 'EG.clearEffects();', 'demo'],                        // story timers are lost
  ['loots:loots.splice(0)', 'loots:[]', 'demo'],                                                                                         // loot on the field shows in the room
  ['TT.set(M.TT);TM.set(M.TM);THP.set(M.THP);', 'TM.set(M.TM);THP.set(M.THP);', 'demo'],                                               // the room's terrain stays on the field
  ['const back=P.back||back0||', 'const back=back0||', 'demo'],                                                                         // back is ignored
  ['let back0=null;if(egSc){back0=egSc.back;egSceneLeave(true)}', 'let back0=null;', 'demo'],                                         // a second scene keeps the first room as the field
  ['function clearWorld(){if(egSc)egSceneLeave(true);', 'function clearWorld(){', 'demo'],                                             // dying in a room keeps the room
  ['function updateProps(dt){for(const p of props){if(p.off)continue;', 'function updateProps(dt){for(const p of props){', 'demo'],   // a tree burns down while away
  ["if(p.state!=='up'||p.off)continue;", "if(p.state!=='up')continue;", 'demo'],                                                       // a hidden tomb breaks
  // the scene's own props
  ['obstacles.push(ob);own.push(addProp(N))', 'own.push(addProp(N))', 'demo'],                                                         // scene props do not block
  ['x=cx+egNum(p[0],NaN),z=cz+egNum(p[1],NaN)', 'x=egNum(p[0],NaN),z=egNum(p[1],NaN)', 'demo'],                                      // the scene's centre is ignored
  ['rot!==null?rot*Math.PI/180:', '', 'demo'],                                                                                          // rot is ignored
  ['g.visible=true;scene.add(g);', 'scene.add(g);', 'demo'],                                                                            // a copy of a hidden prop stays hidden
  ["if(own.some(p=>p.kind==='fence'))for(", "if(own.some(p=>p.kind==='fence'))fencePosts.frustumCulled=true;for(", 'demo'],                           // after a room with fences the field's own vanish when the arena's middle is off screen
  ['N.mat=T.mat.clone();', 'N.mat=T.mat;', 'demo'],                                                                                      // a scene tree chars a tree of the field
  ['N.lid.position.copy(T.lid0);', '', 'demo'],                                                                                          // the copy of an opened sarcophagus is open
  ['egScProp(egScPropDrop,S.own);', '', 'demo'],                                                                                                  // scene props stay after leaving
  ['if(p.g)scene.remove(p.g);if(p.mat)', 'if(p.mat)', 'demo'],                                                                          // their meshes stay in the three.js scene
  ['if(p.mat)p.mat.dispose();', '', 'demo'],                                                                                             // tree materials are never released
  ["setFence(p.idx,p.state==='up');", 'setFence(p.idx,true);', 'demo'],                                                                 // a broken fence of the field stands again
  ["const bad=!R?'kind must be tomb, tree, sarc or fence':", 'const bad=', 'demo'],                                                   // an unknown kind throws
  ["i<0||IN[i]<0?'outside the scene':", '', 'demo'],                                                                                     // props outside the room
  ["TP[IN[i]].solid?'on a solid cell':", '', 'demo'],                                                                                    // props inside a wall
  ["Math.hypot(x-sp.x,z-sp.z)<R+.4?'on the spawn point':", '', 'demo'],                                                                // the mage starts inside a tomb
  ['if(++seen>EG_SC_MAX)', 'if(0)', 'demo'],                                                                                             // no upper limit
  ['egVis(f,true)(a)', 'f(a)', 'demo'],                                                                                                  // three.js ids are drawn from the seeded sequence
  ['h=h2(X+31,Z-17)', 'h=Math.random()', 'demo'],                                                                                        // placing props draws random numbers
  ["if(p.state==='up'&&!p.off&&(p.kind==='tomb'", "if(p.state==='up'&&(p.kind==='tomb'", 'demo'],                                      // a boss shock wave breaks hidden props
  ["EG.on('sceneEnter', sceneProps); EG.on('sceneLeave', sceneProps);", '', 'look'],                                                     // scene props have no sprites
  ['free(R.m); propRecs.splice(i, 1);', 'propRecs.splice(i, 1);', 'look'],                                                              // their sprites stay in the scene
  ["for (const n of ['sceneEnter', 'sceneLeave']) EG.on(n, () => { fences = props.filter((p) => p.kind === 'fence' && !p.off); });", '', 'spellkit'],   // scene fences do not conduct
  ['if (Math.hypot(q.x - l.x, q.z - l.z) > SEG * 1.3) break; l = q;', '', 'spellkit'],                                                 // current jumps a gap
  // towers and story
  ['if(T.off){T.light.intensity=0;continue}', '', 'demo'],                                                                              // lit towers shine into the room
  ['&&player.alive&&!egSc){if(story.phase===', '&&player.alive){if(story.phase===', 'demo'],                                           // a tower ignites from inside a room
  ["story.on&&!egSc&&(story.phase==='goto'", "story.on&&(story.phase==='goto'", 'demo'],                                               // the guide arrow points out of the room
  // optional modules
  ["byT[i] = spec[k] || (k === 'VOID' ? null : fall);", 'byT[i] = spec[k] || fall;', 'look'],                                          // outside cells drawn as soil tiles
  ['R.m.visible = !!S && !(R.p.tower ? R.p.tower.off : R.p.off);', 'R.m.visible = !!S;', 'look'],                                       // prop sprites stay in the room
  ['const show = !!I.m && up(I.owner) && !egSc;', 'const show = !!I.m && up(I.owner);', 'look'],                                       // decorations stay in the room
  ['else if (o.off) k = 0;', '', 'look'],                                                                                               // tower halos glow in the room
  ["EG.on('sceneEnter', () => { if (!backAway) backAway = new Map(back); back.clear(); state.back = 0; });", '', 'spellkit'],          // field returns leak into the room
  ['for(const L of loots.splice(0)){scene.remove(L.g);egFreeMat(L.g);L.el.remove()}', '', 'demo'],                                      // loot dropped inside is carried out
  ['fencePosts.visible=fenceRails.visible=true;', '', 'demo'],                                                                            // fences of a scene are not drawn
  ['const out = !egInside(p.pos.x, p.pos.z, 1.5);', 'const out = Math.hypot(p.pos.x, p.pos.z) > 44;', 'spellkit'],                    // fireballs with extensions leave the room
];
