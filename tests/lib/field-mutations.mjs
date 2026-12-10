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
];
