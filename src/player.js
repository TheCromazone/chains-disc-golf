// Procedural rigged golfer with a customisable avatar (skin, hair, headwear, jersey with a printed
// canvas texture, build). Faces -Z. Root yaw + = turns left. Throw animations are keyframed per throw
// type; phase 0..0.5 is the windup (scrubbed by the swipe), 0.5..1 the release/follow-through.
import * as THREE from 'three';
import { createGLTFCharacter, idlePhase } from './gltf-player.js';
import { FACE_OPTIONS, FACE_DEFAULTS, EYE_COLORS, createFaceParts } from './face-parts.js';
import { paintDetail, jerseyStyle, JERSEY_STYLES } from './materials.js';

export const AVATAR_OPTIONS = {
  ...FACE_OPTIONS,
  skin: ['#f6dcc4', '#eec0a0', '#d9a382', '#c68a5e', '#a86b42', '#8d5a3b', '#6b4229', '#4a2d1c'],
  eyeColor: EYE_COLORS,
  // Keep the scanned roots intact. Shell-only cuts and a missing shaved scalp
  // exposed holes; unsupported saved cuts safely use the natural short style.
  hair: ['short'],
  hairColor: ['#1b1410', '#3b2a1c', '#6b4a2b', '#a5733d', '#d9b26a', '#e6dccb', '#8a2b1a', '#556070'],
  jerseyStyle: JERSEY_STYLES,
  jersey: ['#ff4d3d', '#2f80ff', '#ffd23f', '#38d47a', '#ff7ad9', '#9b6bff', '#ffffff', '#151820', '#ff8a2b', '#16c2d4'],
  accent: ['#ffffff', '#151820', '#ffd23f', '#ff4d3d', '#2f80ff', '#38d47a', '#16c2d4', '#ff8a2b'],
  shorts: ['#23262e', '#f4f4f4', '#1d3557', '#3d5a2a', '#6b2d2d', '#5a4632', '#2f80ff', '#151820'],
  socks: ['#f4f4f4', '#151820', '#ff4d3d', '#2f80ff', '#ffd23f', '#38d47a', '#ff7ad9'],
  shoes: ['#f1f1f1', '#151820', '#ff4d3d', '#2f80ff', '#ffd23f', '#38d47a'],
  wristband: ['none', 'right', 'left', 'both'],
  headwear: ['cap', 'backcap', 'beanie', 'visor', 'bucket', 'headband', 'none'],
  headwearColor: ['#151820', '#ffffff', '#ff4d3d', '#2f80ff', '#ffd23f', '#38d47a', '#3d5a2a', '#6b2d2d'],
  build: ['slim', 'athletic', 'broad'],
  height: ['short', 'average', 'tall'],
  hand: ['right', 'left'],
  figure: ['male', 'female'],
};
export const DEFAULT_AVATAR = { hand: 'right', figure: 'male', ...FACE_DEFAULTS, name: 'You', skin: '#d9a382', hair: 'short', hairColor: '#3b2a1c', jersey: '#ff4d3d', jerseyStyle: 'pro', accent: '#ffffff', shorts: '#23262e', socks: '#f4f4f4', shoes: '#f1f1f1', wristband: 'none', headwear: 'none', headwearColor: '#151820', number: 7, shades: false, build: 'athletic', height: 'average' };
export function normalizeAvatar(value = {}) {
  const a={...DEFAULT_AVATAR},colors=new Set(['skin','hairColor','jersey','accent','shorts','socks','shoes','headwearColor','eyeColor']);
  for(const [key,options]of Object.entries(AVATAR_OPTIONS))if(colors.has(key)?typeof value[key]==='string'&&/^#[a-f\d]{6}$/i.test(value[key]):options.includes(value[key]))a[key]=value[key];
  if(typeof value.name==='string')a.name=value.name.trim().slice(0,24)||'You';
  if(Number.isFinite(value.number))a.number=Math.max(0,Math.min(99,Math.trunc(value.number)));
  if(value.glasses===undefined&&value.shades===true)a.glasses='sport';
  a.shades=a.glasses==='sport';a.lod=value.lod===true;return a;
}
export function randomAvatar(rng = Math.random, overrides = {}) {
  const pick = a => a[Math.floor(rng() * a.length)];
  const jersey = overrides.jersey || pick(AVATAR_OPTIONS.jersey);
  const figure = overrides.figure || (rng() < 0.5 ? 'female' : 'male');
  const facialHair = figure === 'male' && rng() < 0.3 ? pick(FACE_OPTIONS.facialHair) : 'none';
  return { ...DEFAULT_AVATAR, ...Object.fromEntries(Object.entries(FACE_OPTIONS).map(([k,v])=>[k,pick(v)])), facialHair, eyeColor: pick(EYE_COLORS), skin: pick(AVATAR_OPTIONS.skin), hair: pick(AVATAR_OPTIONS.hair), hairColor: pick(AVATAR_OPTIONS.hairColor), jersey, jerseyStyle: rng() < 0.55 ? 'solid' : pick(JERSEY_STYLES), accent: pick(AVATAR_OPTIONS.accent.filter(c => c !== jersey)), shorts: pick(AVATAR_OPTIONS.shorts), socks: pick(AVATAR_OPTIONS.socks), shoes: pick(AVATAR_OPTIONS.shoes), wristband: rng() < 0.3 ? pick(AVATAR_OPTIONS.wristband) : 'none', headwear: pick(AVATAR_OPTIONS.headwear), headwearColor: pick(AVATAR_OPTIONS.headwearColor), number: Math.floor(rng() * 99) + 1, shades: rng() < 0.5, build: pick(AVATAR_OPTIONS.build), height: pick(AVATAR_OPTIONS.height), hand: rng() < 0.12 ? 'left' : 'right', figure, ...overrides };
}

import { JOINTS, IDLE, K, mirrorPose, keysFor, poseAt, readyPose, heroPose, clapPose, STANCE_FADE, stanceFade } from './throw-poses.js';

export function createCharacter(opts = {}) {
  const a = normalizeAvatar({ ...(opts.color ? { jersey: opts.color } : {}), ...(opts.cap ? { headwearColor: opts.cap } : {}), ...opts });
  const imported = createGLTFCharacter(a); if (imported) return imported;
  const g = new THREE.Group();
  const materials = new Set();
  const std = c => { const m = new THREE.MeshStandardMaterial({ color: c, roughness: .8 }); materials.add(m); return m; };
  const skinM=paintDetail(std(a.skin),'skin'), shirtM=paintDetail(jerseyStyle(std(a.jersey),a.jerseyStyle,a.accent,.285,[0,1.31,0]),'jersey'), accentM=std(a.accent), shortsM=std(a.shorts), shoeM=std(a.shoes), hairM=std(a.hairColor), hatM=std(a.headwearColor), gloveM=std('#ffffff'),soleM=std('#b6cbd6');
  const ell = (parent, m, x,y,z, sx,sy,sz) => {const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,20,14),m);mesh.position.set(x,y,z);mesh.scale.set(sx,sy,sz);parent.add(mesh);return mesh;};
  const tube = (parent,m,x,y,z,r,len) => {const mesh=new THREE.Mesh(new THREE.CapsuleGeometry(r,len,4,12),m);mesh.position.set(x,y,z);parent.add(mesh);return mesh;};
  const joint = (parent,x,y,z) => {const o=new THREE.Group();o.position.set(x,y,z);parent.add(o);return o;};
  const ROOT_Y=.64;
  const root=joint(g,0,ROOT_Y,0),spine=joint(root,0,.08,0),headG=joint(spine,0,.44,0);
  const width={slim:.93,athletic:1,broad:1.1}[a.build]||1;
  ell(root,shortsM,0,-.02,0,.185*width,.09,.12);
  ell(spine,shirtM,0,.19,0,.235*width,.285,.15);
  tube(spine,accentM,0,.40,0,.072,.025);
  ell(headG,skinM,0,.23,0,.275,.295,.255);
  for(const side of [-1,1])ell(headG,skinM,side*.272,.225,.005,.035,.052,.04);
  const face=createFaceParts(headG,a);
  if(a.hair!=='none') {
    const shell=new THREE.Mesh(new THREE.SphereGeometry(1,24,12,0,Math.PI*2,0,Math.PI*(a.hair==='buzz'?.39:.38)),hairM);shell.position.set(0,.245,.009);shell.scale.set(.285,.30,.27);headG.add(shell);
    if(a.hair==='short')ell(headG,hairM,-.10,.425,-.17,.14,.055,.078);
    if(a.hair==='curly')for(let i=0;i<7;i++){const angle=i*Math.PI*2/7;ell(headG,hairM,Math.cos(angle)*.205,.465,Math.sin(angle)*.19,.085,.07,.082);}
    if(a.hair==='long')ell(headG,hairM,0,.08,.24,.12,.24,.06);
    if(a.hair==='bun')ell(headG,hairM,0,.44,.25,.10,.095,.092);
  }
  if(a.headwear!=='none') {
    if(a.headwear!=='visor')ell(headG,hatM,0,.46,.01,.288,.105,.272);
    const band=new THREE.Mesh(new THREE.TorusGeometry(.263,.026,8,24),hatM);band.rotation.x=Math.PI/2;band.position.y=.415;headG.add(band);
    if(a.headwear!=='beanie')ell(headG,hatM,0,.417,a.headwear==='backcap'?.235:-.235,.265,.018,.13);
  }
  const arm=side=>{
    const shoulder=joint(spine,side*.24,.34,0),elbow=joint(shoulder,0,-.24,0),hand=joint(elbow,0,-.205,0);
    ell(shoulder,shirtM,0,-.04,0,.073,.125,.08);
    tube(shoulder,skinM,0,-.15,0,.043,.07);ell(elbow,skinM,0,0,0,.045,.045,.045);tube(elbow,skinM,0,-.08,0,.038,.085);tube(elbow,gloveM,0,-.16,0,.045,.018);
    ell(hand,gloveM,0,0,-.012,.062,.065,.055);ell(hand,gloveM,-side*.05,.015,-.043,.028,.04,.031);
    return {shoulder,elbow,hand};
  };
  const R=arm(1),L=arm(-1),lefty=a.hand==='left';
  const leg=side=>{const hip=joint(root,side*.115,-.02,0),knee=joint(hip,0,-.26,0);tube(hip,shortsM,0,-.115,0,.070,.12);ell(knee,skinM,0,0,0,.046,.05,.046);tube(knee,skinM,0,-.13,0,.044,.15);ell(knee,soleM,0,-.333,-.052,.083,.027,.154);ell(knee,shoeM,0,-.285,-.052,.079,.063,.15);return {hip,knee};};
  const RL=leg(1),LL=leg(-1);
  const joints={root,spine,head:headG,shR:R.shoulder,elR:R.elbow,shL:L.shoulder,elL:L.elbow,hipR:RL.hip,knR:RL.knee,hipL:LL.hip,knL:LL.knee};
  for(const [name,j] of Object.entries(joints))j.name=name;
  g.traverse(o=>{if(o.isMesh)o.castShadow=true;});
  const tall={short:.94,average:1,tall:1.06}[a.height]||1; g.scale.setScalar(tall);

  const motionEuler = new THREE.Euler(), motionA = new THREE.Quaternion(), motionB = new THREE.Quaternion();
  const cur = {}; for (const j of JOINTS) cur[j] = [...IDLE[j]]; cur.rootY = 0;
  let throwType = 'backhand', phase = null, time = idlePhase() * 10, mood = null, locomotion = null;
  let aimHit = false, aimFrames = 0, gripHit = false, grips = 0, carryHit = false, carries = 0, aimType = 'backhand';   // aiming = faceDir steered and the disc gripped for a throw every frame; the cover shot needs a carried disc (see gltf-player.js)
  let kept = false, snapN = 0;   // keepTravel(): the throw's travel moved into the group's position; snapN: snap() frames left
  const apply = () => { for (const j of JOINTS) joints[j].rotation.set(cur[j][0], cur[j][1], cur[j][2]); root.position.set(0, ROOT_Y + cur.rootY, 0); };
  const frames = new Map(), _gi = new THREE.Quaternion();
  let puttAs = 'putt'; const styled = t => t === 'putt' ? puttAs : t;   // the way a putt is made from this lie (gltf-player.js setPutt)
  function releaseFrame(t) {
    t = styled(t); if (phase === null) { aimType = t; gripHit = true; }
    const key = t + (lefty ? '_left' : ''); if (frames.has(key)) return frames.get(key);
    let pose = poseAt(keysFor(t), .62); if (lefty) pose = mirrorPose(pose);
    for (const j of JOINTS) joints[j].rotation.set(pose[j][0], pose[j][1], pose[j][2]);
    g.updateMatrixWorld(true); _gi.copy(g.quaternion).invert();
    const handJ = lefty ? L.hand : R.hand, elbowJ = lefty ? L.elbow : R.elbow;
    const q = handJ.getWorldQuaternion(new THREE.Quaternion()).premultiply(_gi);
    const dir = handJ.getWorldPosition(new THREE.Vector3()).sub(elbowJ.getWorldPosition(new THREE.Vector3())).normalize().applyQuaternion(_gi);
    const shown = root.position.clone(); apply(); root.position.x = shown.x; root.position.z = shown.z; g.updateMatrixWorld(true);
    const frame = { qInv: q.invert(), dir }; frames.set(key, frame); return frame;
  }

  return {
    group: g, hand: lefty ? L.hand : R.hand, elbow: lefty ? L.elbow : R.elbow, headY: 1.39*tall, joints, avatar: a, source: 'procedural', releaseFrame, clips: ['idle','practice',...Object.keys(K),'celebrate','slump','walk'], faceParts: face.parts, setFace: face.setFace,
    setPutt(style) { puttAs = style; }, setThrow(t) { throwType = styled(t); },
    setPhase(p) { if (p === null || phase === null) kept = false; phase = p; if(p!==null)mood=null; },                       // null = idle
    keepTravel() { if (phase === null || kept) return; g.updateMatrixWorld(true); const a = root.getWorldPosition(new THREE.Vector3()); root.position.x = root.position.z = 0; g.updateMatrixWorld(true); const b = root.getWorldPosition(new THREE.Vector3()); g.position.x += a.x - b.x; g.position.z += a.z - b.z; kept = true; },
    react(name) { mood={name,t:0};phase=null; },
    play(name) { locomotion=name;phase=null;mood=null;time=0; },
    getPhase() { return phase ?? (aimFrames >= 2 ? 0 : null); },
    carry() { carryHit = true; },
    snap(aim = null) { snapN = 6; if (aim) { aimHit = gripHit = true; aimFrames = grips = 1; aimType = styled(aim); } },   // moved to a new spot or cut to his turn: the pose there (the stance for aim) shows at once (gltf-player.js)
    update(dt) {
      time += dt; aimFrames = aimHit ? aimFrames + 1 : 0; aimHit = false; grips = gripHit ? grips + 1 : 0; gripHit = false; carries = carryHit ? carries + 1 : 0; carryHit = false;
      let target;
      if (phase === null) {
        target = {}; for (const j of JOINTS) target[j] = [...IDLE[j]]; target.rootY = Math.sin(time * 1.8) * 0.004;
        target.spine[0] += Math.sin(time * 1.8) * 0.02; target.spine[2] += Math.sin(time * 0.6) * 0.015; target.shR[2] += Math.sin(time * 1.3) * 0.02; target.shL[2] -= Math.sin(time * 1.1) * 0.02;
        target.head[1] += Math.sin(time * 0.45) * 0.22; target.head[0] += Math.sin(time * 0.7) * 0.04;
        if(!mood&&!locomotion) target=aimFrames>=2&&grips>=1?readyPose(aimType,time):carries>=1?heroPose(time):target;
        if(locomotion==='walk') { const step=Math.sin(time*Math.PI*2);target.hipR[0]=step*.45;target.hipL[0]=-step*.45;target.shR[0]=-step*.4;target.shL[0]=step*.4; }
        if(locomotion==='practice') { const swing=(Math.sin(time*Math.PI/1.2)+1)*.5;target.root[1]=-.35+swing*.55;target.shR[0]=.7+swing*.5;target.elR[0]=1.2-swing*.6; }
        if(mood?.name==='clap') { mood.t+=dt; if(mood.t<2.6) target=clapPose(time); else mood=null; }
        else if(mood) { mood.t+=dt;const strength=Math.sin(Math.min(1,mood.t/2.4)*Math.PI);if(mood.name==='celebrate'){target.shR[0]=2.9*strength;target.shL[0]=2.9*strength;target.elR[0]=.4;target.elL[0]=.4;target.rootY=.1*strength;}else{target.spine[0]=.28*strength;target.head[0]=.35*strength;target.shR[0]=.1;}if(mood.t>=2.4)mood=null; }
      } else target = poseAt(keysFor(throwType), phase);
      if (lefty) target = mirrorPose(target);
      const k = phase === null && !(snapN > 0 && snapN--) ? 1 - Math.exp(-7 * dt) : 1; // phase is already eased by the shared key sampler; just placed (snap()): at once
      for (const j of JOINTS) for (let i = 0; i < 3; i++) cur[j][i] += (target[j][i] - cur[j][i]) * k;
      cur.rootY += (target.rootY - cur.rootY) * k;
      apply();
      if (phase !== null) {
        // Blender bakes the same eased Euler poses at 50 Hz; glTF interpolates quaternions.
        // Sample that exact contract in Lite so fast release frames do not drift between rigs.
        const frame=THREE.MathUtils.clamp(phase,0,1)*50,lo=Math.floor(frame),u=frame-lo;
        let a0=poseAt(keysFor(throwType),lo/50),a1=poseAt(keysFor(throwType),Math.min(50,lo+1)/50);
        if(lefty){a0=mirrorPose(a0);a1=mirrorPose(a1);}
        for(const j of JOINTS){motionA.setFromEuler(motionEuler.fromArray([...a0[j],'XYZ']));motionB.setFromEuler(motionEuler.fromArray([...a1[j],'XYZ']));joints[j].quaternion.copy(motionA).slerp(motionB,u);}
        root.position.y=ROOT_Y+a0.rootY+(a1.rootY-a0.rootY)*u;
        if(!kept){root.position.x=a0.rootX+(a1.rootX-a0.rootX)*u;root.position.z=a0.rootZ+(a1.rootZ-a0.rootZ)*u;}
        if(phase<STANCE_FADE&&aimFrames>=2&&!/^f?xstep/.test(throwType)){   // a run-up starts from its own standing pose   // the swipe starts from the coiled aim stance and morphs into the clip across the windup
          const w=stanceFade(phase);let r=readyPose(aimType,time);if(lefty)r=mirrorPose(r);
          for(const j of JOINTS)joints[j].quaternion.slerp(motionA.setFromEuler(motionEuler.fromArray([...r[j],'XYZ'])),w);
          root.position.y+=(ROOT_Y+r.rootY-root.position.y)*w; root.position.x*=1-w; root.position.z*=1-w;
        }
      }
    },
    faceDir(dx, dz) { g.rotation.y = Math.atan2(-dx, -dz); aimHit = true; },
    dispose() { face.dispose(); g.traverse(o => { if (o.geometry) o.geometry.dispose(); }); for(const m of materials)m.dispose(); },
  };
}
