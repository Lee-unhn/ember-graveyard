// Scene switch (optional module): EG.enterScene / EG.leaveScene / EG.scene / EG.inside for extension scripts. Not in index.html:
// kit/character.js loads it when a content pack sets CONTENT.scenes (kit/CONTENT-API.md, 換場景). The shared parts (egSc, egBound, egInside,
// the ground-light group decoG) sit at the end of kit/core.js so the engine reads the arena edge the same way with or without this module.
// 場景用同一張 88×88 地形網格：進場時記下原場地（地形、擺設、塔、掉落物、主角位置），場地以外的格子換成「場外」，
// 擺設、塔、小發光點藏起來、不擋路，換上場景的擺設（props）；離場時還原。進場與離場都清掉場上的怪與還在飛的招式（劇情的計時留著）。
'use strict';
const EG_SC_KEYS=['name','shape','r','w','h','center','floor','paint','rows','legend','spawn','back','props'];
function egTer(n,w){if(typeof n==='string'&&n!=='VOID'&&Object.prototype.hasOwnProperty.call(TER,n))return TER[n];egW(w+': unknown terrain '+n);return -1}
const egNum=(v,d)=>typeof v==='number'&&isFinite(v)?v:d;
// 場景自己的擺設：種類與半徑
const EG_SC_PR={__proto__:null,tomb:.7,tree:.45,sarc:.95,fence:.6},EG_SC_MAX=96,EG_SC_SEG=TAU*44/FENCE_N;
function egScPropParse(L,cx,cz,IN,sp){const out=[];if(L===undefined)return out;
  const w=(n,s)=>egW('enterScene.props['+n+']: '+s);if(!Array.isArray(L)){egW('enterScene.props: must be a list');return out}
  let seen=0;
  for(const [n,v] of L.entries()){const o=v&&typeof v==='object'?v:{},R=typeof o.kind==='string'&&EG_SC_PR[o.kind]||0;
    for(const k of Object.keys(o))if(!['kind','x','z','rot','at'].includes(k))w(n,'unknown key '+k+' ignored');
    for(const q of Array.isArray(o.at)?o.at:[[o.x,o.z]]){
      if(++seen>EG_SC_MAX){w(n,'more than '+EG_SC_MAX+' places, the rest skipped');return out}
      const p=Array.isArray(q)?q:[],x=cx+egNum(p[0],NaN),z=cz+egNum(p[1],NaN),i=cellOf(x,z),rot=p[2]===undefined?o.rot:p[2];
      const bad=!R?'kind must be tomb, tree, sarc or fence':!(x===x&&z===z)?'needs x and z (numbers)':i<0||IN[i]<0?'outside the scene':TP[IN[i]].solid?'on a solid cell':Math.hypot(x-sp.x,z-sp.z)<R+.4?'on the spawn point':'';
      if(bad){w(n,bad+', skipped');continue}
      if(rot!==undefined&&egNum(rot,null)===null)w(n,'rot must be a number (degrees), ignored');
      out.push({kind:o.kind,x,z,rot:egNum(rot,null)})}}
  return out}
// 照抄原場地的同種擺設（共用幾何體與材質，樹的材質除外：燒了會變黑）；抄哪一個、預設朝哪由位置決定。柵欄借原場地那 140 段的畫面位置，離場時還回去。
// three.js 每建一個物件抽亂數當編號：用畫面專用的亂數，不動戰局的
const egScProp=(f,a)=>egVis(f,true)(a);
function egScPropPut(P){const own=[];let nf=0;
  for(const {kind,x,z,rot} of P.props){const X=Math.round(x*16),Z=Math.round(z*16),h=h2(X+31,Z-17),ob={x,z,r:.6};let N;
    const a=rot!==null?rot*Math.PI/180:kind==='fence'?Math.PI/2-Math.atan2(z-P.cz,x-P.cx):h2(X-5,Z+77)*TAU;
    if(kind==='fence'){if(!nf){for(let i=0;i<FENCE_N;i++)setFence(i,false);fencePosts.visible=fenceRails.visible=true;fencePosts.frustumCulled=fenceRails.frustumCulled=false}
      const o=new THREE.Object3D();o.rotation.y=a;for(let k=0;k<3;k++){o.position.set(x,[.8,.55,1.3][k],z);o.scale.x=k?EG_SC_SEG:1;o.updateMatrix();k?fenceRails.setMatrixAt(nf*2+k-1,o.matrix):fencePosts.setMatrixAt(nf,o.matrix)}
      N={kind,idx:nf++,x,z,ob,hp0:2}}
    else{const L=props.filter(p=>p.off&&p.kind===kind),T=L[Math.floor(h*L.length)],g=T.g.clone();ob.r=T.ob.r0;
      g.position.set(x,0,z);g.rotation.set(kind==='tomb'?(h-.5)*.2:0,a,0);g.visible=true;scene.add(g);N={kind,g,x,z,ob,hp0:T.hp0,len:T.len};
      if(T.mat){N.burn=0;N.acc={};N.mat=T.mat.clone();N.mat.color.setHex(0x2a211b);g.traverse(c=>{if(c.isMesh)c.material=N.mat})}
      if(T.lid){N.lid=g.children[T.g.children.indexOf(T.lid)];N.lid0=T.lid0;N.lid.position.copy(T.lid0);N.lid.rotation.set(0,0,0)}}
    obstacles.push(ob);own.push(addProp(N))}
  return own}
function egScPropDrop(own){for(const p of own){p.off=true;if(p.g)scene.remove(p.g);if(p.mat)p.mat.dispose();props.splice(props.indexOf(p),1);obstacles.splice(obstacles.indexOf(p.ob),1)}
  if(own.some(p=>p.kind==='fence')){for(const p of props)if(p.kind==='fence')setFence(p.idx,p.state==='up');fencePosts.frustumCulled=fenceRails.frustumCulled=true}}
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
  return {name:typeof d.name==='string'?d.name:'',shape,cx,cz,r,x0,x1,z0,z1,cells:n,IN,spawn,back:bk,props:egScPropParse(d.props,cx,cz,IN,spawn)}}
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
  egSc={name:P.name,shape:P.shape,cx:P.cx,cz:P.cz,r:P.r,x0:P.x0,x1:P.x1,z0:P.z0,z1:P.z1,cells:P.cells,main:M,back,own:egScProp(egScPropPut,P)};
  player.pos.set(P.spawn.x,0,P.spawn.z);camSnap=true;
  egEmit('sceneEnter',P.name);return true}
// stay＝主角留在原地（重來、新的一局時用；它們會自己放主角）
function egSceneLeave(stay){if(!egSc)return false;const S=egSc,M=S.main;
  egSceneClear();egScProp(egScPropDrop,S.own);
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
