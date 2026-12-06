// Scene switch (optional module): EG.enterScene / EG.leaveScene / EG.scene / EG.inside for extension scripts. Not in index.html:
// kit/character.js loads it when a content pack sets CONTENT.scenes (kit/CONTENT-API.md, 換場景). The shared parts (egSc, egBound, egInside,
// the ground-light group decoG) sit at the end of kit/core.js so the engine reads the arena edge the same way with or without this module.
// 場景用同一張 88×88 地形網格：進場時記下原場地（地形、擺設、塔、掉落物、主角位置），場地以外的格子換成「場外」，
// 擺設、塔、地上的小發光點藏起來、不擋路；離場時全部還原。進場與離場都清掉場上的怪與還在飛的招式（劇情的計時留著）。
'use strict';
const EG_SC_KEYS=['name','shape','r','w','h','center','floor','paint','rows','legend','spawn','back'];
function egTer(n,w){if(typeof n==='string'&&n!=='VOID'&&Object.prototype.hasOwnProperty.call(TER,n))return TER[n];egW(w+': unknown terrain '+n);return -1}
const egNum=(v,d)=>typeof v==='number'&&isFinite(v)?v:d;
// 場景的格子：IN[i]＝這格在場景裡的地形，-1＝場外。座標（paint、spawn、rows）都以 center 為原點
function egSceneParse(d){
  if(!d||typeof d!=='object'||Array.isArray(d)){egW('enterScene: not an object');return null}
  for(const k of Object.keys(d))if(!EG_SC_KEYS.includes(k))egW('enterScene: unknown key '+k+' ignored');
  const c=Array.isArray(d.center)?d.center:[0,0],cx=egNum(c[0],0),cz=egNum(c[1],0),shape=d.rows!==undefined?'rows':d.shape===undefined?'circle':d.shape;
  if(!['circle','rect','rows'].includes(shape)){egW('enterScene: shape must be circle, rect or rows');return null}
  const floor=d.floor===undefined?TER.SOIL:egTer(d.floor,'enterScene.floor');if(floor<0)return null;
  const IN=new Int16Array(GN*GN).fill(-1);let x0=1e9,x1=-1e9,z0=1e9,z1=-1e9,n=0;
  const mark=(i,t)=>{if(i<0)return;if(IN[i]<0)n++;IN[i]=t;const p=cellCenter(i);x0=Math.min(x0,p.x-.5);x1=Math.max(x1,p.x+.5);z0=Math.min(z0,p.z-.5);z1=Math.max(z1,p.z+.5)};
  let r=0;
  if(shape==='rows'){const rows=d.rows,L=d.legend&&typeof d.legend==='object'?d.legend:{};
    if(!Array.isArray(rows)||!rows.length||rows.some(s=>typeof s!=='string')){egW('enterScene: rows must be a list of strings');return null}
    const H=rows.length,Wd=Math.max(...rows.map(s=>s.length)),warned=new Set();
    for(let k=0;k<H;k++)for(let j=0;j<rows[k].length;j++){const ch=rows[k][j];if(ch===' ')continue;
      if(!Object.prototype.hasOwnProperty.call(L,ch)){if(!warned.has(ch)){warned.add(ch);egW('enterScene: legend has no "'+ch+'", left outside')}continue}
      const t=egTer(L[ch],'enterScene.legend');if(t>=0)mark(cellOf(cx-Wd/2+j+.5,cz-H/2+k+.5),t)}}
  else{r=egNum(d.r,0);const w=egNum(d.w,0),h=egNum(d.h,0);
    if(shape==='circle'?!(r>=2):!(w>=2&&h>=2)){egW('enterScene: too small (circle needs r >= 2, rect needs w and h >= 2)');return null}
    for(let i=0;i<GN*GN;i++){const p=cellCenter(i);if(shape==='circle'?Math.hypot(p.x-cx,p.z-cz)<=r:Math.abs(p.x-cx)<=w/2&&Math.abs(p.z-cz)<=h/2)mark(i,floor)}}
  if(!n){egW('enterScene: no cell inside the grid');return null}
  for(const o of Array.isArray(d.paint)?d.paint:[]){if(!o||typeof o!=='object'){egW('enterScene.paint: not an object');continue}
    const t=egTer(o.t,'enterScene.paint');if(t<0)continue;const put=i=>{if(i>=0&&IN[i]>=0)IN[i]=t};
    if(Array.isArray(o.at))for(const q of o.at){if(Array.isArray(q)&&isFinite(q[0])&&isFinite(q[1]))put(cellOf(cx+q[0],cz+q[1]))}
    else if(isFinite(o.r)&&isFinite(o.x)&&isFinite(o.z))cellsIn(new V3(cx+o.x,0,cz+o.z),o.r,put);
    else if([o.x0,o.z0,o.x1,o.z1].every(v=>isFinite(v)))for(let i=0;i<GN*GN;i++){const p=cellCenter(i);if(p.x>=cx+Math.min(o.x0,o.x1)&&p.x<=cx+Math.max(o.x0,o.x1)&&p.z>=cz+Math.min(o.z0,o.z1)&&p.z<=cz+Math.max(o.z0,o.z1))put(i)}
    else egW('enterScene.paint: needs at, or x z r, or x0 z0 x1 z1')}
  const sp=Array.isArray(d.spawn)?d.spawn:[0,0];let spawn=new V3(cx+egNum(sp[0],0),0,cz+egNum(sp[1],0));
  const free=q=>{const i=cellOf(q.x,q.z);return i>=0&&IN[i]>=0&&!TP[IN[i]].solid};
  if(!free(spawn)){egW('enterScene: spawn is outside or on a solid cell, using the first free cell');let k=-1;for(let i=0;i<GN*GN;i++)if(IN[i]>=0&&!TP[IN[i]].solid){k=i;break}if(k<0){egW('enterScene: no free cell');return null}spawn=cellCenter(k)}
  const bk=Array.isArray(d.back)&&isFinite(d.back[0])&&isFinite(d.back[1])?{x:d.back[0],z:d.back[1]}:null;
  return {name:typeof d.name==='string'?d.name:'',shape,cx,cz,r,x0,x1,z0,z1,cells:n,IN,spawn,back:bk}}
// 清場：怪（不算擊倒）、招式、還在飛的東西；施法排的計時一起清，劇情的計時（不是施法排的）留著
function egSceneClear(){for(const e of enemies){e.alive=false;e.gone=true;scene.remove(e.g);egFree(e.g);if(e.hpEl)e.hpEl.remove()}enemies.length=0;
  const keep=timers.filter(T=>!T.c);EG.clearEffects();timers.push(...keep);player.cast=null;egQ=[]}
function egRepaint(){for(let i=0;i<GN*GN;i++)paintCell(i);terrFull=true;hot.length=0;caAcc=0;chainN=0;chainT=-9;$('#chainTag').hidden=true}
function egSceneEnter(d){
  const P=egSceneParse(d);if(!P)return false;
  let back0=null;if(egSc){back0=egSc.back;egSceneLeave(true)}   // 從一個場景換到另一個：先回原場地，離開新場景時回到第一次進場的地方
  const M={TT:TT.slice(),TM:TM.slice(),THP:THP.slice(),booms:booms.splice(0),obs:obstacles.map(o=>o.r),loots:loots.splice(0),
    props:props.map(p=>p.g?p.g.visible:null),fence:fencePosts.visible,deco:decoG.visible,towers:TOWERS.map(T=>({g:T.beam.parent.visible,beam:T.beam.visible,light:T.light.intensity}))};
  for(const L of M.loots){L.g.visible=false;L.el.style.display='none'}
  egSceneClear();
  for(const o of obstacles)o.r=0;
  for(const p of props){p.off=true;if(p.g)p.g.visible=false}
  fencePosts.visible=fenceRails.visible=decoG.visible=false;
  for(const T of TOWERS){T.off=true;T.beam.parent.visible=false;T.beam.visible=false;T.light.intensity=0}
  for(let i=0;i<GN*GN;i++){const t=P.IN[i];TT[i]=t<0?TER.VOID:t;TM[i]=0;THP[i]=t===TER.OBSID?3:0}egRepaint();
  const back=P.back||back0||{x:player.pos.x,z:player.pos.z};
  egSc={name:P.name,shape:P.shape,cx:P.cx,cz:P.cz,r:P.r,x0:P.x0,x1:P.x1,z0:P.z0,z1:P.z1,cells:P.cells,main:M,back};
  player.pos.set(P.spawn.x,0,P.spawn.z);camSnap=true;
  egEmit('sceneEnter',P.name);return true}
// stay＝主角留在原地（重來、新的一局時用；它們會自己放主角）
function egSceneLeave(stay){if(!egSc)return false;const S=egSc,M=S.main;
  egSceneClear();
  TT.set(M.TT);TM.set(M.TM);THP.set(M.THP);booms.length=0;booms.push(...M.booms);egRepaint();
  obstacles.forEach((o,k)=>{if(k<M.obs.length)o.r=M.obs[k]});
  props.forEach((p,k)=>{p.off=false;if(p.g&&M.props[k]!==null)p.g.visible=M.props[k]});
  fencePosts.visible=fenceRails.visible=M.fence;decoG.visible=M.deco;
  TOWERS.forEach((T,k)=>{const o=M.towers[k];T.off=false;T.beam.parent.visible=o.g;T.beam.visible=o.beam;T.light.intensity=o.light});
  for(const L of M.loots){L.g.visible=true;L.el.style.display='';loots.push(L)}
  egSc=null;if(!stay){player.pos.set(S.back.x,0,S.back.z);camSnap=true}
  egEmit('sceneLeave',S.name);return true}
const egSceneInfo=()=>egSc&&{name:egSc.name,shape:egSc.shape,center:[egSc.cx,egSc.cz],r:egSc.r,box:[egSc.x0,egSc.z0,egSc.x1,egSc.z1],cells:egSc.cells,back:[egSc.back.x,egSc.back.z]};
Object.assign(EG,{enterScene:egSceneEnter,leaveScene:()=>egSceneLeave(false),scene:egSceneInfo,inside:(x,z)=>egInside(x,z,0)});
