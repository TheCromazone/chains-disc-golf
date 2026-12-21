import * as THREE from 'three';
import { canResizeScene, createResolutionController } from './resolution.js';
import { buildCourse, makeRng, COURSES, courseById, courseLayout } from './course.js';
import { DISCS, THROWS, discById, launch, step, DT, isDone, resultOf, simulate, speedFor, releasePos, makeGusts, gustPeak } from './physics.js';
import { loadBag, saveBag, caddie, puttDisc } from './bag.js';
import { throwStats } from './throw-stats.js';
import * as playUI from './play-ui.js';
import { createCharacter, DEFAULT_AVATAR, AVATAR_OPTIONS, randomAvatar } from './player.js';
import { SHADOW_ONLY } from './gltf-player.js';
import { loadManifest, asset } from './assets.js';
import { warmPlayerSkinning } from './player-skinning.js';
import { loadModels, modelStatus, fullBodies, hasFullBody, model } from './models.js';
import { createDiscMesh, setDiscPose } from './disc.js';
import { clearFraction, pushOut } from './cam-collide.js';
import { createPuffs } from './puffs.js';
import { createCelebration } from './celebration.js';
import { createWindFx } from './wind.js';
import { puttStyle, puttPref } from './putt-style.js';
import { createShotGuide } from './shot-guide.js';
import { suggestPower, basketLine, puttPower, playsLike } from './shot-planning.js';
import { createFlightTrail } from './flight-trail.js';
import { createTemporal, ATHLETE_STENCIL, HAND_STENCIL } from './temporal.js';
import { createAimLine, createAimChevrons } from './aim-line.js';
import { setupInput } from './input.js';
import { createCoach } from './coach.js';
import { planBotThrow } from './bot.js';
import { verdict } from './hazards.js';
import { createNet } from './net.js';
import { icon } from './icons.js';
import { MAX_PLAYERS, PROTOCOL_VERSION, safeName, roomName, uniqueName, turnKey, lobbyPublic, validateThrowRequest, sanitizeAvatar, safeColor, safeOrder, safeRoom, tokenTag } from './protocol.js';
import * as UI from './ui.js';
import { createMatches } from './match.js';
import { unlock, sfx, setMuted, isMuted, audioState, setVolume } from './audio.js';
// ui: stats, career, settings and the hole map (their hooks below are each marked `ui:`)
import { createStats } from './stats.js';
import { createCareer, report } from './career.js';
import { createSettings, savedMotion, savedVolume, savedQuality } from './settings.js';
import { createMinimap } from './minimap.js';
import * as U from './units.js';

const $ = UI.$;
const COLORS = ['#ff4d3d', '#2f80ff', '#ffd23f', '#38d47a', '#ff7ad9', '#9b6bff', '#ff8a2b', '#16c2d4', '#ffffff', '#151820', '#8e2440', '#b6e33c'];   // twelve: a full room never repeats a jersey
const BOT_NAMES = ['Ricky', 'Paige', 'Simon', 'Eagle', 'Calvin', 'Kristin'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
// Throw timing, phase against time (throw-poses.js phases). The release half (.5 -> 1) is explosive then decelerating, as a
// real hit is: the arm is fastest through the hit (.62, HIT_T after .5) and the follow-through settles. A windup played for
// someone else (a bot, a guest's replay) reaches back steadily and arrives at .5 already at that speed; a run-up (x-step or
// crow hop, RUNUP.dur) hands over to the drive at its full coil (.35) and pulls into .5 in RUNUP.pull.
const RELEASE = { dur: .75, pow: 1.8 }, releasePhase = t => .5 + .5 * (1 - (1 - Math.min(1, Math.max(0, t) / RELEASE.dur)) ** RELEASE.pow);
const HIT_T = RELEASE.dur * (1 - .76 ** (1 / RELEASE.pow)), HIT_RATE = .5 * RELEASE.pow / RELEASE.dur;   // releasePhase(HIT_T) = .62; phase per second at .5
const HIT_V = HIT_RATE * (1 - HIT_T / RELEASE.dur) ** (RELEASE.pow - 1);   // phase per second through the hit
const hermite = (s, v0, v1) => 3 * s * s - 2 * s ** 3 + v0 * (s ** 3 - 2 * s * s + s) + v1 * (s ** 3 - s * s);   // 0 -> 1 with end slopes v0, v1
const windupPhase = (s, dur) => .5 * hermite(s, 0, HIT_RATE * dur / .5);
const RUNUP = { dur: .8, pull: .15, v0: .45, min: 40, cam: { back: -.9, side: 3.7, up: 1.5, ahead: .9, lookY: .93, fov: 60, wide: 31, tall: [1, .3] } };   // seconds; drive phase/s as the pull starts; metres to the pin below which nobody runs up
// RUNUP.cam frames a watched run-up on its own: from straight behind, the reach-back pointed into the lens and the strides ran
// along the line of sight, so the x-step read as "jogging in place under an unrelated upper body" (a ChatGPT critique,
// 3.5/10), and even 13 degrees off the line the arm reaching back into the lens foreshortened to "a disc held at the chest".
// A three-quarter view instead, ~30 degrees off the line on the thrower's chest side (side > 0: the left of a right-hander,
// mirrored for a left-hander), following the athlete's own travel, aimed only `ahead` m in front of him (at .8 the reach-back
// ran off the edge of a portrait frame). Wider was worse with Gemini, in the same blind A/B: at 45 degrees the reach-back read
// longer but the shot "stares at the woods instead of down the fairway" (5.5), and side-on (90) the approach read as "walking
// backward blindly" with the flight hidden (3). This view: 7-7.5.
// g19 (m-throw 1/4 vs DGM, two rounds of pose work unread): from 30 degrees behind, the reach-back still pointed at the lens and
// every critic saw "the arm frozen straight out in front of the chest", "hips and chest turn together". Now side-on, broadcast
// style: on his chest side, 3.7 m out (portrait: tall[0] x as far, which must keep the bench behind the lens, and tall[1] x the lead, so his reach fits),
// panning with him on a 31-degree lens (his whole body ~4/5 of the frame: at 36, ~3/5 of a 480x270 strip cell, the elbow and
// the disc tucked at his chest read as one blob) and leading him by `ahead` m so the line he throws
// down fills the far side of the frame. The lens stands .9 m ahead of the lie (`back` < 0), which keeps every tee's bench,
// and the bag on hole 1's, out from between it and his feet (runCamSpot steps it along the line if furniture is in the shot).
// The reach-back, the hips opening ahead of the chest and the wrap read in profile; the flight is not lost: after the wrap it
// cuts to the running chase.
// Shader warm-up, bounded: compileAsync polls KHR_parallel_shader_compile, and on a busy GPU (several tabs, an old phone) a program
// can report incomplete forever and the game sat on its loading screen. After the warm-up budget, carry on: the first frames compile what is left.
let warming = null;   // a warm-up in flight: nothing may dispose a material it is polling (compileAsync throws on one and never resolves)
// compileAsync's own poll throws on a material disposed meanwhile (a player swapped to its full-detail body) and then never
// resolves; this one polls the same programs and lets a disposed material go.
const warmShaders = (budget = 1300) => {
  const w = new Promise(resolve => {
    let mats; try { mats = renderer.compile(scene, camera); } catch { resolve(); return; }
    const t0 = performance.now(), check = () => {
      for (const m of mats) { const pr = renderer.properties.get(m).currentProgram; if (!pr || pr.isReady()) mats.delete(m); }
      if (!mats.size || performance.now() - t0 > budget) resolve(); else setTimeout(check, 10);
    };
    check();
  }).finally(() => { if (warming === w) warming = null; });
  return (warming = w);
};
// Textures and GLBs still downloading (TextureLoader and GLTFLoader report to the default manager): until they land the turf
// and athletes draw black and the impostor trees not at all. The loading screen waits for them, up to a cap.
const assetsIdle = (() => { const m = THREE.DefaultLoadingManager, start = m.itemStart, end = m.itemEnd; let pending = 0, waiters = [];
  m.itemStart = url => { pending++; start(url); }; m.itemEnd = url => { end(url); if (--pending <= 0) { pending = 0; waiters.splice(0).forEach(r => r()); } };
  return (cap = 20000) => pending ? Promise.race([new Promise(r => waiters.push(r)), sleep(cap)]) : Promise.resolve(); })();
{ let shown = 0; THREE.DefaultLoadingManager.onProgress = (url, loaded, total) => {   // a slow phone network sees the wait move
  const el = document.querySelector('#loading:not(.hidden) .muted'), pct = Math.round(88 * loaded / total);
  if (el && total > 3 && pct > shown) { shown = pct; el.textContent = `Growing the course… ${pct}%`; } }; }
const isMobile = matchMedia('(pointer: coarse)').matches || innerWidth < 700;
const systemReducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let reducedMotion = systemReducedMotion || savedMotion();   // ui: Settings > Motion can ask for it too

const G = {
  phase: 'menu', mode: 'solo', players: [], holeIdx: 0, holeCount: 9, cur: -1, seed: 7,
  aim: { yaw: 0, pitch: 0 }, throwType: 'backhand', discId: 'driver', overview: false,
  flight: null, pending: null, releaseT: 0, tween: null, introT: 0,
  settings: { holes: '9', difficulty: 'medium', quality: isMobile ? 'low' : 'high', order: 'away' },
  net: null, lobby: [], gesture: { power: 0, lateral: 0 }, previewDirty: true, lastPreview: 0, inbox: [],
  avatar: { ...DEFAULT_AVATAR }, courseId: 'pine',
  sessionId: '', shotSeq: 0, lastShotSeq: 0, syncing: false, thrownTurn: '',
};
try { const saved=JSON.parse(localStorage.getItem('chains.avatar') || '{}');Object.assign(G.avatar,saved);if(saved.glasses==null&&saved.shades)G.avatar.glasses='sport'; G.courseId = localStorage.getItem('chains.course') || 'pine'; } catch { /* private mode */ }
const saveLocal = (k, v) => { try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* ignore */ } };
G.bag = loadBag();   // play: the eight discs carried (bag.js; localStorage chains.bag)
// ui: the graphics choice is remembered now, and the stat engine follows the one human whose phone this is (never a bot or a guest)
G.settings.quality = savedQuality() || G.settings.quality; setVolume(savedVolume());
const stats = createStats((() => { try { return localStorage; } catch { return null; } })(), COURSES.map(c => c.id)), minimap = createMinimap();
const statP = () => G.players.find(p => !p.isBot && isMine(p));
const strHash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

// ---------- renderer / scene ----------
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, stencil: true, powerPreference: 'high-performance' });   // stencil: athletes tag their pixels for the phone resolve's soft outline (temporal.js)
renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = .74;   // sunlit turf lands mid-high and shade keeps a real dark; ACES rolls the sun's haze and aureole off instead of clipping them
// Mobile's finish: Desktop grades the frame in a full-screen pass after ACES (effects.js GRADE: gain and lift, a gentle
// S-curve, saturation about luma, greens toward olive, a cool-shade/warm-sun split tone, a cool veil in the deepest darks).
// Mobile folds the same grade, minus grain and vignette, into the tone-mapping step every material already runs, so the
// broadcast colour costs a few ALU ops a pixel and no render target; the vignette is a CSS layer (ui.css #vignette).
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
  vec3 c = sqrt( clamp( ACESFilmicToneMapping( color ), 0., 1. ) );   // a gamma-2 display space: sqrt and a square instead of two pows a pixel
  c = clamp( c * vec3( 1.095, 1.08, 1.045 ) + vec3( 0., .003, .01 ), 0., 1. );   // brighter and warmer than Desktop's gain: no bloom or sun shafts lift it
  c = mix( c, c * c * ( 3. - 2. * c ), .28 );
  float l = dot( c, vec3( .2126, .7152, .0722 ) ), lead = clamp( ( c.g - max( c.r, c.b ) ) * 3., 0., 1. );
  c = mix( vec3( l ), c, 1.09 ); c.r += ( c.g - c.r ) * lead * .25;   // 1.04 left Mobile's foliage duller than Desktop's 1.12 grade
  c *= mix( vec3( .94, .99, 1.06 ), vec3( 1.035, 1., .965 ), smoothstep( .06, .5, l ) );
  c = mix( vec3( l ), c, mix( .9, 1., smoothstep( .04, .3, l ) ) ) + vec3( .018, .022, .03 ) * ( 1. - l ) * ( 1. - l ) * ( 1. - l );
  c = max( c, 0. ); return c * c; }`);
// Alpha-to-coverage cut-outs (leaves, tufts, hair, impostors, banners) ramp over ~2 px centred on the cut, not three's one
// pixel above it. On a held frame the temporal resolve (temporal.js) averages the jittered coverage into a soft edge, the way
// Disc Golf Masters' leaves fall off (gauntlet r2 crisp: "hard one-pixel alpha cut-out edges on foliage and hair").
THREE.ShaderChunk.alphatest_fragment = THREE.ShaderChunk.alphatest_fragment.replace('smoothstep( alphaTest, alphaTest + fwidth( diffuseColor.a ), diffuseColor.a )',
  'smoothstep( alphaTest - min( fwidth( diffuseColor.a ), alphaTest ), alphaTest + fwidth( diffuseColor.a ), diffuseColor.a )');   // capped below so a fully transparent texel never gains coverage
const toneFor = q => q === 'low' ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;   // 17-tap PCF honours shadow.radius: a visible penumbra under the canopies (PCFSoft ignores it)
{ const sm = renderer.shadowMap, render = sm.render, show = v => { SHADOW_ONLY.visible = v; if (course?.shadowOnly) course.shadowOnly.visible = v; }; sm.render = (...a) => { show(true); try { render.apply(sm, a); } finally { show(false); } }; }   // the athletes' shadow proxies (gltf-player.js) and the conifers' (course.js planted) draw in the shadow passes only
const scene = new THREE.Scene();
const taa = createTemporal();   // temporal.js: jittered, accumulated edges on held frames, both tiers
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.2, 1600);
const resolution = createResolutionController(isMobile);
let post = null, resolutionScale = 1, frameAverage = 1/60;
const forcedDpr = +new URLSearchParams(location.search).get('dpr') || 0;   // QA: a fixed pixel ratio (e.g. a supersampled ground truth for the aliasing metric)
const lineMats = [];   // screen-space line materials that need the framebuffer size
const resize = () => { if (!innerWidth || !innerHeight) return;   // a page opened in a background tab (or a hidden pane) reports 0x0: an aspect of 0/0 poisoned the camera with NaN for good
  renderer.setPixelRatio(forcedDpr || Math.min(devicePixelRatio, 2, Math.sqrt((isMobile ? 2100000 : 4500000) / (innerWidth * innerHeight))) * resolutionScale); /* phones render at 2x (1.5x on a 3x screen read as soft stair-steps; the 2.1 M pixel cap keeps a 960 x 540 view at exactly 2x, 1.8 M gave 1.86x resampled up to the screen); the frame-budget scaler sheds pixels on slow ones */ renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.fov = camera.aspect < 0.8 ? 74 : camera.aspect < 1.2 ? 66 : 58; camera.updateProjectionMatrix(); post?.resize(Math.round(innerWidth*renderer.getPixelRatio()),Math.round(innerHeight*renderer.getPixelRatio()), resolutionScale); for (const m of lineMats) { m.resolution.set(innerWidth * renderer.getPixelRatio(), innerHeight * renderer.getPixelRatio()); m.uniforms.px.value = renderer.getPixelRatio(); } };   // widths in CSS px: a phone's 2x buffer had halved them
addEventListener('resize', resize); resize();

let course, world, holes, effects = null;
const cam = { pos: new THREE.Vector3(0, 10, 30), look: new THREE.Vector3(), tPos: new THREE.Vector3(), tLook: new THREE.Vector3(), mode: 'menu', lastHv: new THREE.Vector3(0, 0, -1), fov: 58 };
// Flight preview: a screen-space ribbon (aim-line.js: a white core in a soft dark halo, tapering with depth, readable at any
// pixel ratio), the landing ring in the same hand (shot-guide.js), and on a short putt, where the line stands down, two
// chevrons on the turf that turn with the aim. A drive's core swells slowly toward the basket so the direction reads at a glance.
const preview = new THREE.Group(); preview.visible = false; scene.add(preview);
const aimLine = createAimLine(preview), previewMat = aimLine.material;
const shotGuide = createShotGuide(preview);
const aimChevrons = createAimChevrons(preview);
lineMats.push(previewMat, shotGuide.material, aimChevrons.material); resize();
addEventListener('resize', () => { G.previewDirty = true; });   // turning the phone swaps the putt lens, and with it where the line hands over to the chevrons
const trail = createFlightTrail(scene);
// Soft projected contact shadow, only Full draws it.
const shadowCanvas=document.createElement('canvas');shadowCanvas.width=shadowCanvas.height=64;
const shadowInk=shadowCanvas.getContext('2d'), shadowGrad=shadowInk.createRadialGradient(32,32,2,32,32,32);
shadowGrad.addColorStop(0,'rgba(0,0,0,.5)');shadowGrad.addColorStop(1,'rgba(0,0,0,0)');shadowInk.fillStyle=shadowGrad;shadowInk.fillRect(0,0,64,64);
const contactShadow=new THREE.Mesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(shadowCanvas),transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2}));
contactShadow.visible=false;scene.add(contactShadow);

const _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), _q0 = new THREE.Quaternion();
const aimDir = () => [Math.cos(G.aim.yaw), Math.sin(G.aim.yaw)];
const rightOf = d => [-d[1], d[0]];
const curP = () => G.players[G.cur];
const basketPos = () => holes[G.holeIdx].basket;
const distToBasket = (x, z) => Math.hypot(basketPos()[0] - x, basketPos()[1] - z);
const isMine = p => G.mode !== 'online' ? !p.isBot : p.peerId === G.net?.id();
const iControl = p => p.isBot ? (G.mode !== 'online' || G.net.isHost) : isMine(p);
const netSend = msg => { if (G.mode !== 'online' || !G.net) return; G.net.isHost ? G.net.broadcast(msg) : G.net.toHost(msg); };
const buzz = pattern => { try { navigator.vibrate?.(pattern); } catch { /* no haptics */ } };   // Android only; iOS Safari ignores it

// ---------- players ----------
// Every athlete (players, the clubhouse hero) tags its pixels in the stencil, so the phone resolve softens his outline into
// the scene (temporal.js) instead of leaving a cut-out edge. The disc is a separate mesh and keeps its crisp rim.
// Phones also take his fresnel rim light off: with no history on his interior it drew sharp pale seams round every hair
// lock and a light band inside the hand and forearm against the grass (g13 crisp: "a light halo-like rim with a hard boundary").
// ponytail: read at build; a tier switch mid-round keeps the old players' rim until their bodies are rebuilt
const athlete = c => { c.group.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) { Object.assign(m, /^(hold|rest)_/.test(o.name) ? HAND_STENCIL : ATHLETE_STENCIL); if (m.userData.rim && G.settings.quality === 'low') m.userData.rim.value.w = 0; } }); return c; };   // his modelled hands: bit 2 (temporal.js)
function createPlayer({ name, color, isBot = false, difficulty = 'medium', peerId = null, avatar = null, hand }, i) {
  // bots and unnamed humans get a deterministic random look (same on every online client) in their player colour
  color = safeColor(color, COLORS[i % COLORS.length]); avatar = avatar && sanitizeAvatar(avatar); name = safeName(name);   // a room's config comes off the network
  const appearance = avatar ? { ...avatar, jersey: color } : randomAvatar(makeRng(strHash(name) + i * 97), { jersey: color, name, ...(hand ? { hand } : {}) });
  const char = athlete(createCharacter(appearance));
  char.setGround?.((x, z) => world.height(x, z));
  scene.add(char.group);
  const marker = new THREE.Mesh(new THREE.RingGeometry(0.27, 0.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
  marker.visible = false; scene.add(marker);
  return { name, color, isBot, difficulty, peerId, appearance, scores: [], strokes: 0, done: false, lie: [0, 0, 0], lieDist: 0, char, marker, discMesh: null, discId: null };
}
// The lie's ring lies on the ground's own slope: held level, the uphill side sank into any bank and a "C" was left.
function layMarker(m, [x, , z]) { m.position.set(x, world.height(x, z) + .04, z); m.quaternion.setFromUnitVectors(UP, _v.set(...world.normal(x, z))); }
// Every athlete in a round wears the full-detail body. Only the one on the tee used to: the others stand beside the tee camera and
// round the basket, where the low-detail body's coarse bake read as broken (r4 phone QA), and rebuilding both bodies at every
// turn reset whoever had just thrown mid-reaction. Mobile's full bodies land after the round can start (models.js fullBodies):
// one built before that is swapped once, at a turn change or while the player lines up his own shot.
function upgradeBody(p) {
  if (!p.char.lod || !hasFullBody(p.char.avatar.figure === 'female' ? 'golfer_f' : 'golfer')) return;
  if (warming) { warming.then(() => upgradeBody(p)); return; }   // swap once the warm-up has let go of the old body's materials
  const next = athlete(createCharacter(p.appearance));
  next.setGround?.((x, z) => world.height(x, z));
  next.group.position.copy(p.char.group.position); next.group.rotation.copy(p.char.group.rotation);
  scene.remove(p.char.group); p.char.dispose(); p.char = next; scene.add(next.group);
}
function ensureDisc(p, discId) {
  if (p.discId === discId && p.discMesh) return;
  if (p.discMesh) { scene.remove(p.discMesh); p.discMesh.userData.dispose?.(); }
  p.discMesh = createDiscMesh(discById(discId)); p.discId = discId; scene.add(p.discMesh);
}
function clearPlayers() { for (const p of G.players) { scene.remove(p.char.group); scene.remove(p.marker); p.marker.geometry.dispose(); p.marker.material.dispose(); if (p.discMesh) { scene.remove(p.discMesh); p.discMesh.userData.dispose?.(); } p.char.dispose(); } G.players = []; }

// ---------- course + hero (menu avatar) ----------
let hero = null, windFx = null;
const puffs = createPuffs(scene);
const celebration = createCelebration(scene);
// A calm creator stage uses the same actor, camera and renderer as the course.
const stageCanvas=document.createElement('canvas');stageCanvas.width=4;stageCanvas.height=256;
const stageInk=stageCanvas.getContext('2d'),stageGradient=stageInk.createLinearGradient(0,0,0,256);
stageGradient.addColorStop(0,'#8fd3e6');stageGradient.addColorStop(.6,'#cfeef0');stageGradient.addColorStop(1,'#a9d6d2');stageInk.fillStyle=stageGradient;stageInk.fillRect(0,0,4,256);
const stageBackground=new THREE.CanvasTexture(stageCanvas);stageBackground.colorSpace=THREE.SRGBColorSpace;
const stage=new THREE.Group(); scene.add(stage); stage.visible=false;
const podium=new THREE.Mesh(new THREE.CylinderGeometry(.92,1.04,.07,64),new THREE.MeshStandardMaterial({color:'#e9eef0',roughness:.45}));stage.add(podium);
const podiumRing=new THREE.Mesh(new THREE.TorusGeometry(1.04,.025,8,64).rotateX(Math.PI/2),new THREE.MeshBasicMaterial({color:'#55c5d5'}));podiumRing.position.y=.005;stage.add(podiumRing);
const heroBlob=new THREE.Mesh(new THREE.PlaneGeometry(1.4,1.4).rotateX(-Math.PI/2),new THREE.MeshBasicMaterial({map:contactShadow.material.map,transparent:true,depthWrite:false,opacity:.5}));heroBlob.position.y=.038;stage.add(heroBlob);
const studioFill=new THREE.HemisphereLight('#ffffff','#d0e8df',.9);scene.add(studioFill);studioFill.visible=false;
let cameraOffset=null,panelOffset=0;
function frameInterface() {
  const staged=cam.mode==='locker';   // the locker keeps its calm creator stage; the clubhouse hero stands on a real green
  stage.visible=staged;studioFill.visible=staged;
  course.group.visible=!staged;if(course.sky)course.sky.visible=!staged;
  scene.background=staged?stageBackground:null;
  if(staged&&hero)stage.position.copy(hero.group.position).add(new THREE.Vector3(0,-.04,0));
  menuBlob.visible=cam.mode==='menu'&&!!hero?.group.visible;
  heroKick.value.w=cam.mode==='menu'?MENU.kick:0;scrim.visible=menuBlob.visible&&camera.aspect>1.2;   // portrait sees the ground where the sheet stands
  panelOffset=0;
  if(camera.aspect<1.2){
    const panel=document.querySelector(staged?'#locker .panel':cam.mode==='menu'?'#menu .panel':'#controls');   // portrait: centre the shot in the view above the panel
    const bottom=panel?.getBoundingClientRect().top||innerHeight;
    if(bottom>80&&bottom<innerHeight)panelOffset=(innerHeight-bottom-80)/2;
  }
}
function applyViewOffset() {   // the portrait panel's offset plus the putt's lens shift (cam.shift, half-frames), once the pose is final
  const offset=Math.round((panelOffset+cam.shift*innerHeight/2)*2)/2,key=`${innerWidth}:${innerHeight}:${offset}`;
  if(cameraOffset!==key){cameraOffset=key;if(offset)camera.setViewOffset(innerWidth,innerHeight,0,offset,innerWidth,innerHeight);else camera.clearViewOffset();}
}
const LAYOUTS = COURSES.map(courseLayout), COURSE_IDS = COURSES.map(c => c.id);
const ORDER_COPY = { away: ['Real order', 'Farthest from the basket throws next, like a real round.'], through: ['All at once', 'Each player plays out the whole hole, then the next one tees off.'] };
// Clubhouse stage (the DGM title screen): the athlete on the approach to a green, its basket a few metres behind his
// off-shoulder and the woods past it closing the top of the frame. Trees inside ~25 m keep 95% of their contrast
// through the haze, so staging close is what clears the fog. Of the greens whose approach runs away from the sun (the
// low key then lights his face and the woods instead of haloing him) the one with the most trees past it wins.
const MENU = { short: 5, lat: 1.25, face: .2, kick: 8, haze: 1.6, wide: { back: 3.3, up: 1.3, aim: 1.37, x: .38, fov: 23 }, portrait: { back: 3.2, up: 1.2, aim: 1.2, x: .6, fov: 50 } };
const menuStage = { d: [0, 1], r: [-1, 0] };
// Contact shade under the clubhouse hero: the key light sits behind the lens, so his own shadow falls out of sight behind him.
const blobCanvas = document.createElement('canvas'); blobCanvas.width = blobCanvas.height = 64; const blobInk = blobCanvas.getContext('2d'), blobGrad = blobInk.createRadialGradient(32, 32, 0, 32, 32, 32);
blobGrad.addColorStop(0, 'rgba(0,0,0,.72)'); blobGrad.addColorStop(.38, 'rgba(0,0,0,.42)'); blobGrad.addColorStop(1, 'rgba(0,0,0,0)'); blobInk.fillStyle = blobGrad; blobInk.fillRect(0, 0, 64, 64);
const menuBlob = new THREE.Mesh(heroBlob.geometry, new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(blobCanvas), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); menuBlob.scale.setScalar(.62); menuBlob.visible = false; scene.add(menuBlob);
// Contact shade under every athlete on the course (a blind critique, 2026-10-17: "no contact shadow under his feet at the putt"):
// in a crown's shadow the sun casts none, and he stood on the turf like a cut-out. A soft dark disc under the pelvis, square to the
// slope, following him through the throw's travel.
const footBlobMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,   // the falloff drawn in the shader: the clubhouse blob's canvas map came out empty here
  vertexShader: 'varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'varying vec2 vUv;void main(){float r=length(vUv-.5)*2.;float a=.72*pow(1.-smoothstep(0.,1.,r),1.4);gl_FragColor=vec4(0.,0.,0.,a);}' }), footBlobs = new Map(), _vBlob = new THREE.Vector3();
const teeMatTop = (x, z) => {   // the tee's turf mat (props.js: 1.6 x 5 m, its top face at teeY + .07) stands proud of the ground the blob would sit on
  const h = holes[G.holeIdx]; if (!h) return -Infinity;
  const dx = x - h.tee[0], dz = z - h.tee[1], c = Math.cos(h.yaw), s = Math.sin(h.yaw), lx = c * dx - s * dz, lz = s * dx + c * dz;
  return Math.abs(lx) < .8 && Math.abs(lz + .9) < 2.5 ? h.teeY + .07 : -Infinity;
};
function updateFootBlobs() {
  for (const [p, m] of footBlobs) if (!G.players.includes(p)) { scene.remove(m); footBlobs.delete(p); }
  const onCourse = !['menu', 'locker', 'courses'].includes(cam.mode);
  for (const p of G.players) {
    let m = footBlobs.get(p); if (!m) { m = new THREE.Mesh(heroBlob.geometry, footBlobMat); m.scale.setScalar(.5); m.renderOrder = 1; scene.add(m); footBlobs.set(p, m); }
    m.visible = onCourse && p.char.group.visible; if (!m.visible || p.animationDt > 0) continue;
    const r = p.char.joints?.root ? p.char.joints.root.getWorldPosition(_vBlob) : p.char.group.position, n = world.normal(r.x, r.z);
    m.position.set(r.x, Math.max(world.height(r.x, r.z) + .03, teeMatTop(r.x, r.z) + .01), r.z); m.quaternion.setFromUnitVectors(UP, _v.set(n[0], n[1], n[2]));
  }
}
// Key art: a kicker raking the hero's far edge and a sheet of haze standing just behind him, so he poses in front of the woods
// instead of being pasted on them. The kicker is patched into the hero's own materials (a scene light would recompile every
// course material on the way in and out of the clubhouse); the haze is depth tested, so it veils only what stands behind him.
// Both are off outside the clubhouse, where the hero is hidden anyway.
const heroKick = { value: new THREE.Vector4(1, .84, .64, 0) }, heroKickDir = { value: new THREE.Vector3(.8, .25, -.55).normalize() };   // view space: from behind him, high on the frame's right; the strength is grazing-weighted in the shader
function kickLight(root) {
  root.traverse(o => { for (const m of [].concat(o.material || [])) {
    if (!m.isMeshStandardMaterial || m.userData.kick) continue;
    const prev = m.onBeforeCompile, prevKey = m.customProgramCacheKey; m.userData.kick = true;
    m.onBeforeCompile = (s, r) => { prev.call(m, s, r); Object.assign(s.uniforms, { heroKick, heroKickDir });
      s.fragmentShader = 'uniform vec4 heroKick; uniform vec3 heroKickDir;\n' + s.fragmentShader.replace('#include <lights_fragment_end>', '{ IncidentLight kick = IncidentLight(heroKick.rgb * heroKick.a * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 2.5), heroKickDir, true); RE_Direct(kick, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight); }\n#include <lights_fragment_end>'); };
    m.customProgramCacheKey = () => prevKey.call(m) + '|kick'; m.needsUpdate = true;
  } });
}
// Full: the sheet shows the woods themselves, defocused: a quarter-res snapshot of this frame with the hero hidden (no shadow
// pass), read through a 12-tap golden-angle disc between its first two mips, the cheap shallow depth of field of a long lens:
// soft enough to sit behind him, sharp enough that the basket and banners still read (a heavier blur read as a smeared photo).
// Lite gets it too: plain haze over Lite's foliage cards read as blotchy low-res blobs, and the clubhouse has the budget for
// a quarter-res second look (Mobile draws straight to the canvas, so the sheet tone-maps and encodes itself; into Full's
// linear target both chunks are no-ops).
const backdrop = { rt: null, mat: new THREE.ShaderMaterial({ uniforms: { map: { value: null }, texel: { value: new THREE.Vector2() }, blur: { value: .8 }, lod: { value: .7 } }, transparent: true, depthWrite: false,
  vertexShader: 'varying vec4 vClip; void main() { gl_Position = vClip = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
  fragmentShader: `uniform sampler2D map; uniform vec2 texel; uniform float blur, lod; varying vec4 vClip;
    void main() { vec2 uv = vClip.xy / vClip.w * .5 + .5; vec3 c = vec3(0.);
      for (int i = 0; i < 12; i++) { float r = sqrt((float(i) + .5) / 12.) * blur, a = float(i) * 2.39996; c += textureLod(map, uv + vec2(cos(a), sin(a)) * r * texel, lod).rgb; }
      gl_FragColor = vec4(c / 12., 1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }` }) };   // the blur's radius is in snapshot texels (4 px each)
const scrim = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), backdrop.mat); scrim.visible = false; scene.add(scrim);
function snapBackdrop() {
  const s = renderer.getDrawingBufferSize(new THREE.Vector2()), w = Math.max(32, s.x >> 2), h = Math.max(18, s.y >> 2);
  if (!backdrop.rt) backdrop.rt = new THREE.WebGLRenderTarget(w, h, { type: renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float') ? THREE.HalfFloatType : THREE.UnsignedByteType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });   // linear HDR, like the scene pass it lands in; MSAA so chains and twigs don't alias into blocks
  else if (backdrop.rt.width !== w || backdrop.rt.height !== h) backdrop.rt.setSize(w, h);
  backdrop.mat.uniforms.map.value = backdrop.rt.texture; backdrop.mat.uniforms.texel.value.set(1 / w, 1 / h);
  const shown = [hero.group, heroDisc, scrim, menuBlob].map(o => [o, o.visible]), auto = renderer.shadowMap.autoUpdate;
  for (const [o] of shown) o.visible = false; renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(backdrop.rt); renderer.render(scene, camera); renderer.setRenderTarget(null);
  for (const [o, v] of shown) o.visible = v; renderer.shadowMap.autoUpdate = auto;
}
function placeHero() {
  hero.setPhase(null);
  if (cam.mode === 'locker') { const h = holes[0], d = [h.basket[0] - h.tee[0], h.basket[1] - h.tee[1]], L = Math.hypot(d[0], d[1]); hero.group.position.set(h.tee[0], h.teeY + 0.07, h.tee[1]); hero.faceDir(d[0] / L, d[1] / L); }   // locker: on the pad, down the fairway
  else stageClubhouse();
  if (G.phase === 'menu') updateCamera(10);   // the locker pad and the clubhouse green are ~200 m apart: cut between them, don't fly
}
function stageClubhouse() {
  const sun = course.sunDir, S = MENU; let best = null;
  for (const h of holes) for (const turn of [-.5, -.25, 0, .25, .5]) {   // the approach line, or swung round the basket to find level ground
    const a = h.way[h.way.length - 2], D = [h.basket[0] - a[0], h.basket[1] - a[1]], L = Math.hypot(D[0], D[1]), c = Math.cos(turn) / L, s = Math.sin(turn) / L;
    const d = [D[0] * c - D[1] * s, D[0] * s + D[1] * c], r = rightOf(d), x = h.basket[0] - d[0] * S.short + r[0] * S.lat, z = h.basket[1] - d[1] * S.short + r[1] * S.lat, cx = x - d[0] * S.wide.back, cz = z - d[1] * S.wide.back;
    const bx = h.basket[0] + d[0] * 12, bz = h.basket[1] + d[1] * 12, woods = world.treesNear(bx, bz).reduce((n, t) => n + Math.max(0, 1 - Math.hypot(t.x - bx, t.z - bz) / 12), 0);
    const score = (d[0] * sun.x + d[1] * sun.z < -.3 ? 100 : 0) + woods - Math.abs(world.height(cx, cz) - world.height(x, z)) * 3 - (world.inWater(x, z) || world.inWater(cx, cz) ? 1e3 : 0);   // dry feet, then the sun at the lens's back, then close woods on level ground
    if (!best || score > best.score) best = { score, d, r, x, z };
  }
  const { d, r, x, z } = best; menuStage.d = d; menuStage.r = r;
  const y = world.height(x, z), a = Math.PI + S.face;   // square to the lens (eye contact, like a title screen), a touch toward the panel
  hero.group.position.set(x, y, z);
  hero.faceDir(d[0] * Math.cos(a) + r[0] * Math.sin(a), d[1] * Math.cos(a) + r[1] * Math.sin(a));   // once: steering faceDir every frame reads as aiming and coils the stance
  const n = world.normal(x, z); menuBlob.position.set(x, y + .03, z); menuBlob.quaternion.setFromUnitVectors(UP, _v.set(n[0], n[1], n[2]));
}
let heroDisc = null;
function makeHero() { if (hero) { scene.remove(hero.group); hero.dispose(); } if (heroDisc) { scene.remove(heroDisc); heroDisc.userData.dispose?.(); } hero = athlete(createCharacter(G.avatar)); hero.group.visible = G.phase === 'menu'; hero.setGround?.((x, z) => world.height(x, z)); kickLight(hero.group); scene.add(hero.group); heroDisc = createDiscMesh(discById('driver')); scene.add(heroDisc); placeHero(); }
// Disc in the hand. Idle: carried by the rim at the thigh, plate hanging beside the leg. Throwing: gripped so the
// plate rides the wrist through the windup and is exactly level with the planned release normal at phase .62.
const _qh = new THREE.Quaternion(), _qg = new THREE.Quaternion(), _off = new THREE.Vector3(), _nrm = new THREE.Vector3(), _gp = new THREE.Vector3(), _gn = new THREE.Vector3();
const CARRY_N = new THREE.Vector3(0, .35, -1).normalize(), CARRY_OFF = new THREE.Vector3(0, -.095, -.02), GRIP_TIP = .16, GRIP_SINK = .012, _gh = new THREE.Vector3(), _gr = new THREE.Vector3(), _gt = new THREE.Vector3();
function holdDisc(char, mesh, n, spin, throwType) {
  char.hand.getWorldPosition(_v); char.hand.getWorldQuaternion(_qh); if (!throwType) char.carry?.();   // a disc on show outside a throw: the cover-shot pose, not a bystander's idle
  const rel = throwType && char.getPhase() !== null ? char.releaseFrame?.(throwType) : null;
  if (rel) {
    _qg.copy(char.group.quaternion).invert();
    _nrm.set(n[0], n[1], n[2]).applyQuaternion(_qg).applyQuaternion(rel.qInv).applyQuaternion(_qh);
    _off.copy(rel.dir).multiplyScalar(.075).y -= .015; _off.applyQuaternion(rel.qInv).applyQuaternion(_qh);
  } else { _nrm.copy(CARRY_N).applyQuaternion(_qh); _off.copy(CARRY_OFF).applyQuaternion(_qh); spin = 0; }
  _v.add(_off);
  // backhand set-up: the rim seated in the gripping hand, handed over to the release frame through the windup (level at .62)
  const w = rel ? char.gripPose?.(_gp, _gn) || 0 : 0;
  if (w > 0) { _v.lerp(_gp, w); _nrm.normalize().lerp(_gn, w); spin *= 1 - w;
    // tipped ~9° toward the lens about the rim in the palm (at ~14° critics saw "a serving plate"), and sunk ~1 cm into the hooked fingers (seated on the thumb, the fingers hung below the plate as a claw): dead level at chest height the tee camera saw the disc exactly
    // edge-on, "a thin hot-pink stick" with no plate or rim; tipped, the plate shows a lit ellipse above a darker rim
    char.hand.getWorldPosition(_gh).sub(_v); _nrm.normalize(); _gh.addScaledVector(_nrm, -_gh.dot(_nrm)).normalize();   // _gh: in-plane, centre to the gripped rim
    _gr.copy(_v).addScaledVector(_gh, .1); _nrm.addScaledVector(_gt.subVectors(camera.position, _v).normalize(), GRIP_TIP * w).normalize();
    _gt.set(1, 0, 0).applyQuaternion(camera.quaternion); _nrm.addScaledVector(_gt, -_nrm.dot(_gt) * w).normalize();   // and rolled about the view so its rim runs level across the frame: tipped sideways the plate read as a pink blade stabbing down past the hand
    _v.copy(_gr).addScaledVector(_gh.addScaledVector(_nrm, -_gh.dot(_nrm)).normalize(), -.1).addScaledVector(_nrm, -GRIP_SINK * w); }
  // through the pull the plate stays near its release plane instead of following the forearm, which pitched it nose-up in the
  // pocket (Gemini: "the disc flips nearly vertical as the elbow bends"); at .62 the forearm's own frame gives that plane anyway
  const ph = rel ? char.getPhase() : null;
  if (ph > .4 && ph < .62) { const u = Math.min(1, (ph - .4) / .07), k = .7 * u * u * (3 - 2 * u); _nrm.lerp(_gt.set(n[0], n[1], n[2]), k).normalize(); }
  setDiscPose(mesh, [_v.x, _v.y, _v.z], [_nrm.x, _nrm.y, _nrm.z], spin);
}
function updateHub() { const i = COURSES.findIndex(c => c.id === G.courseId); UI.setHub({ name: G.avatar.name, jersey: G.avatar.jersey, course: COURSES[i], holes: LAYOUTS[i], img: asset('courses', G.courseId), career: career.summary(), settings: settings.summary(G.settings.quality) }); }   // ui: the two doors' lines
let courseQueue = Promise.resolve(), wantedCourse = null;
function loadCourse(requested) {
  const id = courseById(requested).id;
  wantedCourse = id;
  courseQueue = courseQueue.catch(() => {}).then(() => {
    if (id === wantedCourse) return applyCourse(id);
  });
  return courseQueue;
}
async function applyCourse(id) {
  const def = courseById(id); if (course && course.def.id === def.id && course.quality === G.settings.quality) return;
  // Course selection has its own opaque status. Let it paint before rebuilding.
  const fade = !!course && $('roundPrep').hidden;
  if (fade) { UI.fade(true); await sleep(340); }
  try {
    await rebuildCourse(def);
  } finally {
    if (fade) UI.fade(false);
  }
}
async function rebuildCourse(def) {
  // Keep the current scene usable while the module and sky are in flight.
  const quality = G.settings.quality;
  const nextEffects = quality === 'high' ? await import('./effects.js') : null;
  // The sky panorama (course.js skyDome), loaded before the build because the environment fill is prefiltered from the dome. Mobile takes the 2048 copy.
  // Phones only: on Desktop the bloom, shafts and aerial pass blew a sunlit cloud in the tee's canopy gap into a warm smudge
  // (blind check: phone light 4/4, intro 4/4; desktop look 0/4), so Desktop keeps the gradient dome.
  const panoUrl = quality === 'low' && asset('skies', def.id + '-mobile');
  const pano = panoUrl ? await new THREE.TextureLoader().loadAsync(panoUrl).then(t => Object.assign(t, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, minFilter: THREE.LinearFilter, generateMipmaps: false })).catch(() => null) : null;   // magnified almost everywhere, and no mip chain means no seam where the azimuth wraps; null, not false: course.dispose() calls pano?.dispose() (Desktop's false threw and left every later course change on a black screen)
  if (def.id !== wantedCourse) { pano?.dispose(); return; }
  course?.dispose(); course = null;
  post?.dispose(); post = null; resolutionScale = 1; resolution.restart(); frameAverage = 1/60; resize();
  renderer.toneMapping = toneFor(quality); document.body.classList.toggle('gfx-mobile', quality === 'low');
  effects = nextEffects;
  course = buildCourse(scene, renderer, { course: def, quality, effects, pano });
  if (effects) { post = effects.postprocessing(renderer, scene, camera, { photographic: true }); resize(); }   // no temporal resolve on Desktop (see draw())
  windFx?.dispose(); windFx = createWindFx(scene, course.holes, course.world.height);
  world = course.world; holes = course.holes; course.setHole(0);
  G.courseId = def.id; saveLocal('chains.course', def.id); updateHub();
  if (hero) placeHero();
  if (G.phase === 'menu' && hero) updateCamera(10);   // snap the menu camera to the new course
  if (window.__chains) Object.assign(window.__chains, { course, world, holes });
}

// ---------- game flow ----------
let startRun = 0;
// Yield across paint before a cold skin solve. A hidden host still has to
// start, even if requestAnimationFrame is suspended by the OS.
function prepFrame() {
  if (document.hidden) return Promise.resolve();
  return new Promise(resolve => {
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() => { clearTimeout(timer); setTimeout(resolve, 0); });
  });
}
async function startGame(config) {
  const run = ++startRun;
  UI.menuError();
  const prep = $('roundPrep'), detail = prep.querySelector('b');
  prep.querySelector('small').textContent = 'Preparing round';
  detail.textContent = 'Setting up the tee';
  prep.hidden = false;
  try {
    return await prepareRound(config, run, detail);
  } catch (error) {
    if (run === startRun) {
      console.error('Round setup failed', error);
      toMenu();
      UI.menuError('Round could not start. Please try again.');
    }
    return false;
  } finally {
    if (run === startRun) prep.hidden = true;
  }
}
async function prepareRound(config, run, detail) {
  G.phase = 'loading'; G.inbox = []; G.flight = null; G.remoteShot = null; G.pending = null; G.tween = null; G.cur = -1; cam.mode = 'courses';
  await prepFrame();
  if (run !== startRun || G.phase !== 'loading') return false;
  clearPlayers();
  await gfxSwitch.catch(() => {});
  if (run !== startRun || G.phase !== 'loading') return false;
  await loadCourse(config.courseId || wantedCourse || G.courseId);
  if (run !== startRun || G.phase !== 'loading') return false;   // left (or restarted) while the course loaded: no ghost round
  hero.group.visible = false;
  G.sessionId = config.sessionId || crypto.randomUUID(); G.shotSeq = 0; G.lastShotSeq = 0;
  G.seed = course.def.seed; G.holeCount = config.holeCount; G.holeIdx = 0; G.mode = config.mode; G.matchId = config.matchId || null; G.asyncThrows = []; G.order = safeOrder(config.order);
  const players = G.players = [];
  for (const [i, p] of config.players.entries()) {
    detail.textContent = `Players · ${i + 1} of ${config.players.length}`;
    if (i > 0) await prepFrame();
    if (run !== startRun || G.phase !== 'loading') return false;
    players.push(createPlayer({ ...p, color: p.color || p.avatar?.jersey || COLORS[i % COLORS.length] }, i));
  }
  detail.textContent = `Hole ${(config.startHole || 0) + 1} · ${course.def.name}`;
  await prepFrame();
  if (run !== startRun || G.phase !== 'loading') return false;
  await warmShaders();
  if (run !== startRun || G.phase !== 'loading') { if (G.players === players) clearPlayers(); return false; }   // a newer start owns G.players now: leave its players alone
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  for (const id of ['menu', 'setup', 'online', 'score', 'help', 'courses', 'locker', 'matches']) UI.hide(id);
  UI.show('hud'); UI.selectThrow(G.throwType); UI.selectDisc(G.discId);
  if (config.startHole) G.holeIdx = config.startHole;
  startHole();
  return true;
}
function startHole() {
  const h = holes[G.holeIdx]; course.setHole(G.holeIdx);
  // ui: a round's first hole (or an invite turn, which picks its match's card up again) opens the stat card; every hole opens a fresh throw list
  if (G.holeIdx === 0 || !stats.tracking) stats.beginRound({ courseId: G.courseId, holeCount: G.holeCount, mode: G.mode, match: G.matchId, at: G.holeIdx }); stats.beginHole();
  const rng = makeRng(G.seed * 31 + G.holeIdx * 7 + 1);
  const ws = rng() * 3.5 * course.def.wind, wa = rng() * Math.PI * 2; world.wind = [Math.cos(wa) * ws, Math.sin(wa) * ws];
  world.gust = .2 + .3 * rng();   // play: the hole's gustiness (physics.js makeGusts); runSim seeds each throw's gusts
  const d = [h.basket[0] - h.tee[0], h.basket[1] - h.tee[1]], L = Math.hypot(d[0], d[1]); d[0] /= L; d[1] /= L;
  G.players.forEach((p, i) => {
    p.strokes = 0; p.done = false; p.lie = [h.tee[0], h.teeY, h.tee[1]]; p.lieDist = h.len; p.marker.visible = false;
    const [sx, sz] = teeSpot(i);
    p.char.group.position.set(sx, world.height(sx, sz), sz);
    p.char.faceDir(d[0], d[1]); p.char.setPhase(null); p.char.snap?.();
    ensureDisc(p, p.discId || 'driver'); p.discMesh.visible = false;
  });
  UI.setHud({ hole: G.holeIdx + 1, par: h.par, len: h.len, dist: h.len, throwNo: 'Tee', playerName: '' });
  UI.setControlsEnabled(false); UI.waiting(null); preview.visible = false;
  resolution.restart();
  G.phase = 'intro'; G.introT = reducedMotion ? introDur(h) : 0; G.aim.pitch = 0; cam.mode = 'intro'; G.overview = false;
  // Broadcast-style title over the flyover (the HUD is hidden while data-phase is 'intro'; set it now so the HUD never flashes).
  const title = $('holeTitle'); if (title) { title.classList.remove('out'); title.firstElementChild.textContent = `Hole ${G.holeIdx + 1}${h.name ? ` · ${h.name}` : ''}`; title.querySelector('span').textContent = `Par ${h.par} · ${U.dist(h.len)}${h.note ? ` · ${h.note}` : ''}`; }   // a signature hole's name and its hazard note (course.js sig)
  document.body.dataset.phase = 'intro';
}
function updateWindHud() {
  const [wx, wz] = world.wind, ws = Math.hypot(wx, wz);
  UI.setHud({ windText: ws < 0.3 ? 'calm' : `${U.wind(ws)} · gusts ${U.wind(gustPeak(world.wind, world.gust)).split(' ')[0]}`, windDeg: (Math.atan2(wz, wx) - G.aim.yaw) * 180 / Math.PI - 90 });
}
function honorsOrder(hole = G.holeIdx) {   // best score on the previous hole tees first; a tie keeps that hole's own tee order
  const prev = hole - 1, before = prev >= 0 ? honorsOrder(prev) : G.players;
  return [...before].map((p, i) => ({ p, i })).sort((a, b) => (prev >= 0 ? (a.p.scores[prev] ?? 99) - (b.p.scores[prev] ?? 99) : 0) || a.i - b.i).map(o => o.p);
}
function nextTurn() {
  if (G.phase === 'menu') return;
  const alive = G.players.filter(p => !p.done);
  if (!alive.length) return endHole();
  // Play-through: the player on the tee keeps the disc until it is in the chains, then the next in honours order tees off.
  const cur = curP();
  let next = G.order === 'through' ? (cur && !cur.done && cur.strokes > 0 ? cur : honorsOrder().find(p => !p.done)) : honorsOrder().find(p => !p.done && p.strokes === 0);
  if (!next) next = alive.reduce((a, b) => (b.lieDist > a.lieDist ? b : a));
  setupTurn(G.players.indexOf(next));
}
// Players still to tee off wait in rows of four beside the pad, 2.8 m to the thrower's left and from 1.2 m behind the tee.
function teeSpot(i) {
  const h = holes[G.holeIdx], d = [h.basket[0] - h.tee[0], h.basket[1] - h.tee[1]], L = Math.hypot(d[0], d[1]) || 1; d[0] /= L; d[1] /= L;
  const r = rightOf(d), row = Math.floor(i / 4), col = i % 4, back = 1.2 + col * 1.3, left = 2.8 + row * 1.5;
  return [h.tee[0] - d[0] * back - r[0] * left, h.tee[1] - d[1] * back - r[1] * left, d];   // d: he faces down the hole
}
// Everyone who has thrown stands at their own lie while they wait; nobody shares a spot with the thrower.
function parkOthers(idx) {
  const [bx, bz] = basketPos(), taken = [[G.players[idx].lie[0], G.players[idx].lie[2]]];
  G.players.forEach((q, i) => {
    if (i === idx) return;
    if (q.strokes === 0 && !q.done) {   // still to tee off: back to his spot beside the pad if a turn handed to him without a throw (a skip, a restore) left him on the tee
      const [x, z, d] = teeSpot(i), g = q.char.group.position;
      if (Math.hypot(g.x - x, g.z - z) > .3) { g.set(x, world.height(x, z), z); q.char.faceDir(d[0], d[1]); q.char.setPhase(null); q.char.snap?.(); }
      return;
    }
    const d = [bx - q.lie[0], bz - q.lie[2]], L = Math.hypot(d[0], d[1]) || 1; d[0] /= L; d[1] /= L;
    const r = rightOf(d);
    let x = q.lie[0], z = q.lie[2];
    // someone who has holed out waits a couple of metres off the basket, not inside its footprint where his tap-in left him
    if (q.done) { const ox = x - bx, oz = z - bz, od = Math.hypot(ox, oz); if (od < 2.6) { const ux = od > .05 ? ox / od : -d[0], uz = od > .05 ? oz / od : -d[1]; x = bx + ux * 2.6; z = bz + uz * 2.6; } }
    // step out of the thrower's line: anyone standing within 1.6 m of the lie→basket segment, or of its run 4 m past the pole, moves
    // to its side (a holed-out bot waiting 2.6 m behind the basket stood in a short putt's line, his head over the band: r4 iOS)
    const [ax, az] = taken[0], ex = bx - ax, ez = bz - az, EL = Math.hypot(ex, ez) || 1, rn = rightOf([ex / EL, ez / EL]);
    const along = ((x - ax) * ex + (z - az) * ez) / EL, across = (x - ax) * rn[0] + (z - az) * rn[1];
    if (along > -1 && along < EL + 4 && Math.abs(across) < 1.6) { const push = (across < 0 ? -1.8 : 1.8) - across; x += rn[0] * push; z += rn[1] * push; }
    const x0 = x, z0 = z;
    for (let k = 1; k < 8 && taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 1.1); k++) { x = x0 + r[0] * 1.3 * k; z = z0 + r[1] * 1.3 * k; }
    taken.push([x, z]);
    const moved = Math.hypot(q.char.group.position.x - x, q.char.group.position.z - z) > .3;
    q.char.group.position.set(x, world.height(x, z), z); q.char.faceDir(d[0], d[1]); q.char.setPhase(null); if (moved) q.char.snap?.();   // a jump to a new spot: no cross-fade sliding his feet into the stance there
  });
}
function setupTurn(idx) {
  G.players.forEach(upgradeBody);
  const p = G.players[idx], cut = G.cur !== idx; G.cur = idx;
  const lie = p.lie, dist = distToBasket(lie[0], lie[2]);
  G.aim.yaw = Math.atan2(basketPos()[1] - lie[2], basketPos()[0] - lie[0]); G.aim.pitch = 0;
  // walked to the lie off camera, or the turn cut over to him: he arrives in his aim stance (snap below) instead of skating into it
  const fresh = cut || Math.hypot(p.char.group.position.x - lie[0], p.char.group.position.z - lie[2]) > .3;
  p.char.group.position.set(lie[0], world.height(lie[0], lie[2]), lie[2]);
  p.char.setPhase(null);
  parkOthers(idx);
  layMarker(p.marker, lie); p.marker.visible = p.strokes > 0;
  // sensible default club for the distance (players can change it)
  { const own = !p.isBot && isMine(p), c = caddie({ dist, bag: own ? G.bag : undefined, wind: world.wind, dir: [Math.cos(G.aim.yaw), Math.sin(G.aim.yaw)], elev: holes[G.holeIdx].basketY - lie[1], rough: world.rough(lie[0], lie[2]) });   // play: the caddie's pick from the bag (bag.js)
    G.throwType = c.throwType; G.discId = c.discId; playUI.setCaddie(own ? c : null); playUI.setPlaysLike(null); }
  UI.selectThrow(G.throwType); UI.selectDisc(G.discId); ensureDisc(p, G.discId); p.discMesh.visible = true;
  UI.setHud({ dist, circle: dist <= 10, playerName: p.name, throwNo: p.strokes === 0 ? 'Tee shot' : `Throw ${p.strokes + 1}`, elev: holes[G.holeIdx].basketY - lie[1], toPar: p.scores.reduce((s, v, i) => v == null ? s : s + v - holes[i].par, 0) });
  updateWindHud();
  UI.setPower(0); G.gesture = { power: 0, lateral: 0 }; G.previewDirty = true; G.previewPower = null; G.planDirty = false;
  G.phase = 'aim'; cam.mode = 'aim'; G.overview = false; $('btnOverview').classList.remove('on'); $('btnOverview').setAttribute('aria-pressed', 'false');
  // a drive watched from the aim camera (a bot's, a guest's) starts at the back of the pad: the athlete waits there for the run-up
  for (const q of G.players) q.runUp = false;
  if (!isMine(p) && dist > RUNUP.min && runUpClear(lie, [Math.cos(G.aim.yaw), Math.sin(G.aim.yaw)])) { p.runUp = true; p.char.setThrow('xstep'); p.char.setPhase(0); }
  p.char.setPutt?.(puttStyle(dist, isMine(p) ? puttPref() : 'auto'));   // how a putt from here is made (push, spin, step, upshot): src/putt-style.js
  if (fresh) p.char.snap?.(p.runUp ? null : G.throwType);   // already in the stance for the throw picked above (the run-up's standing start is a throw pose)
  if (p.isBot) { UI.setControlsEnabled(false); preview.visible = false; if (iControl(p)) botTurn(p); else UI.waiting(`${p.name} is throwing…`); }
  else if (isMine(p)) { UI.setControlsEnabled(true); UI.waiting(null); preview.visible = true; if (G.mode === 'local' && G.players.filter(q => !q.isBot).length > 1) UI.toast(`${p.name}'s throw`, `${U.dist(dist)} to the basket`, 1600); }
  else { UI.setControlsEnabled(false); preview.visible = false; UI.waiting(`${p.name} is throwing…`); }
  mapNow();   // ui: the hole map takes the new lie (a bot's or a guest's too; their aim line has no landing estimate)
  if (G.mode === 'online' && G.net?.isHost) G.net.broadcast({ t: 'turn', sessionId: G.sessionId, turn: turnKey(G) });
}
async function botTurn(p) {
  const session = G.sessionId, hole = G.holeIdx, turn = turnKey(G);
  const stillBotTurn = () => p.isBot && iControl(p) && curP() === p && G.phase === 'aim' && G.sessionId === session && G.holeIdx === hole && turnKey(G) === turn;
  UI.waiting(`${p.name} is thinking…`);
  await sleep(700); if (!stillBotTurn()) return;
  const plan = await planBotThrow({ pos: p.lie, world, difficulty: p.difficulty, lefty: p.appearance?.hand === 'left' });
  if (!stillBotTurn()) return;
  G.throwType = plan.throwType; G.discId = plan.discId; UI.selectThrow(G.throwType); UI.selectDisc(G.discId); ensureDisc(p, G.discId); p.discMesh.visible = true;
  G.aim.yaw = Math.atan2(plan.dir[1], plan.dir[0]);
  UI.waiting(`${p.name} · ${THROWS[plan.throwType].name}, ${discById(plan.discId).type.toLowerCase()}`);
  G.phase = 'windup';
  windUp(p, G.throwType, .9, () => doThrow(G.cur, { power: plan.power, hyzer: plan.hyzer, yawOffset: plan.yawOffset, launchOffset: 0 }), u => UI.setPower(plan.power * u));
}
// Someone else's throw, played to the hit: from the run-up's standing start (p.runUp) a drive runs in through the x-step (or the
// forehand's crow hop) and pulls from the full coil; otherwise the athlete reaches back from the aim stance. done() hands over
// to doThrow at .5, where the release curve carries on at the same speed.
function windUp(p, type, dur, done, progress = null) {
  const run = p.runUp && /^(backhand|forehand)/.test(type) ? (type.startsWith('forehand') ? 'fxstep' : 'xstep') : null;
  if (p.runUp && !run) { p.char.setPhase(null); p.runUp = false; }   // a putt or an overhead from the back of the pad: walk-in is not modelled, start from the stance (p.runUp also holds the camera back)
  if (run) {
    const T = RUNUP.dur + RUNUP.pull; p.char.setThrow(run);
    G.tween = { t: 0, dur: T, raw: true, done, fn: u => {
      const t = u * T; progress?.(u);
      if (t < RUNUP.dur) { p.char.setThrow(run); p.char.setPhase(t / RUNUP.dur); }
      else { p.char.setThrow(type); p.char.setPhase(.35 + .15 * hermite((t - RUNUP.dur) / RUNUP.pull, RUNUP.v0 * RUNUP.pull / .15, HIT_RATE * RUNUP.pull / .15)); }   // at RUNUP.v0, the speed the run-up's last keys hand over with (tools/author-throws.mjs PAST)
    } };
    return;
  }
  p.char.setThrow(type);
  G.tween = { t: 0, dur, raw: true, done, fn: u => { progress?.(u); p.char.setPhase(windupPhase(u, dur)); } };
}
// Room behind the lie for a run-up: firm, dry, in bounds, no trunk within reach of the line and no step in the ground.
function runUpClear(lie, d) {
  const y0 = world.height(lie[0], lie[2]);
  for (const s of [.3, .8, 1.3, 1.8]) {
    const x = lie[0] - d[0] * s, z = lie[2] - d[1] * s;
    if (world.inWater(x, z) || (world.inBounds && !world.inBounds(x, z)) || Math.abs(world.height(x, z) - y0) > .3) return false;
    if (world.treesNear(x, z).some(t => Math.hypot(t.x - x, t.z - z) < (t.r || .3) + .55)) return false;
  }
  return true;
}
function doThrow(pi, o, sim = null) {
  const p = G.players[pi];
  const startPhase = THREE.MathUtils.clamp(p.char.getPhase() ?? .5, 0, .5);
  // A swipe let go before .5 runs on to the hit (.62) on one curve, from the swipe's own speed as the finger lifts to the release
  // curve's at the hit, which lands on the same frame as before (HIT_T after the lead-in). It used to cover the lead-in to .5 in
  // ~27 ms at 2.8 phase/s whatever the finger was doing: the first frame jumped .425 -> .478, the wrist 39 cm and the soles 2-3 cm.
  const leadIn = (.5 - startPhase) * .36, T = leadIn + HIT_T, span = .62 - startPhase, v1 = HIT_V * T / span, w = G.gesture;
  const rate = p === curP() && w?.t != null ? Math.max(0, w.rate) * Math.max(0, 1 - (performance.now() - w.t) / 100) : 0;   // the finger held still before lifting: no speed left
  G.phase = 'release'; G.releaseT = 0; G.pending = { pi, o, sim, fired: false, startPhase, leadIn, v0: Math.min(Math.sqrt(9 - v1 * v1), rate * T / span), v1 };   // v0 capped: the curve stays monotone, never past .62 early
  p.char.setThrow(G.throwType); UI.setControlsEnabled(false); preview.visible = false;
}
function runSim(params) {
  const s = launch({ ...params, disc: discById(params.discId), gusts: makeGusts(world.wind, world.gust, G.seed * 131 + G.holeIdx * 17 + (G.shotSeq + 1) * 7919) }, world.basket);   // play: this throw's gusts, from the hole and the throw's number (the caller takes ++G.shotSeq next)
  const traj = [], events = []; let i = 0, le = 0;
  const rnd = v => Math.round(v * 1000) / 1000;
  while (!isDone(s) && s.t < 25) {
    step(s, world, DT);
    if (i++ % 4 === 0) traj.push([rnd(s.p[0]), rnd(s.p[1]), rnd(s.p[2]), rnd(s.n[0]), rnd(s.n[1]), rnd(s.n[2]), rnd(s.spinRate)]);
    for (; le < s.events.length; le++) events.push([rnd(s.t), s.events[le]]);
  }
  if (!isDone(s)) s.mode = 'rest';
  traj.push([rnd(s.p[0]), rnd(s.p[1]), rnd(s.p[2]), rnd(s.n[0]), rnd(s.n[1]), rnd(s.n[2]), rnd(s.spinRate)]);
  const result = resultOf(s, world); world.judge?.(params.pos, traj, result);   // the hole's OB lines, island, mandos and drop zone (hazards.js): ruled here, so the host's result carries it to every client
  return { traj, events, result };
}
// A guest's throw request (or the host's replay of it) can be lost, e.g. over a relay link that dropped while a phone was locked,
// and the round then waited forever on "Confirming your throw…". Still waiting on the same turn after 7 s, the guest asks for a
// snapshot, which puts it back to aiming; it asks again every 12 s while the host is unreachable. A late confirmation cannot count
// twice: the host accepts one throw per turn key, and a replay older than the snapshot's shot number is ignored.
let confirmTimer = null;
function watchConfirm(turn, ms = 7000) {
  clearTimeout(confirmTimer);
  const room = G.net;
  confirmTimer = setTimeout(() => {
    if (G.net !== room || G.phase !== 'awaitThrow' || turnKey(G) !== turn || G.inbox.length) return;
    room.toHost({ t: 'sync-request' }); watchConfirm(turn, 12000);
  }, ms);
}
function launchNow() {
  G.remoteShot = null;
  const { pi, o, sim: given } = G.pending; const p = G.players[pi];
  let params, sim;
  if (given) { params = given.params; sim = given; }
  else {
    const d = aimDir(), pos = releasePos(world, p.lie, d);   // same release point the preview and bots plan from
    params = { throwType: G.throwType, discId: G.discId, power: o.power, hyzer: o.hyzer || 0, yawOffset: o.yawOffset || 0, launchOffset: o.launchOffset ?? G.aim.pitch, dir: d, pos, lefty: p.appearance?.hand === 'left' };
    if (G.mode === 'online' && !G.net.isHost) {
      G.net.toHost({ t: 'throw-request', turn: turnKey(G), params });
      G.phase = 'awaitThrow'; G.pending = null; UI.waiting('Confirming your throw…'); watchConfirm(turnKey(G)); return;
    }
    sim = runSim(params);
    const seq = ++G.shotSeq; G.lastShotSeq = seq;
    netSend({ t: 'throw', sessionId: G.sessionId, seq, turn: turnKey(G), pi, params, traj: sim.traj, events: sim.events, result: sim.result });
  }
  ensureDisc(p, params.discId); p.discMesh.visible = true; G.lastParams = params;
  if (sim.traj.length) holdDisc(p.char, p.discMesh, sim.traj[0].slice(3, 6), 0, params.throwType);
  G.flight = { pi, params, traj: sim.traj, events: sim.events, result: sim.result, t: 0, ei: 0, spin: 0, spinRate: 4 + speedFor(params.throwType, params.power) * 3 };
  // the hand lets go a little ahead of (or behind) the physics' release point: the disc leaves the hand where it was drawn and
  // eases onto the flight path over its first .16 s, a few metres out, so neither the hit nor the ribbon jumps
  { const d = p.discMesh.position, q = sim.traj[0], off = q && [d.x - q[0], d.y - q[1], d.z - q[2]]; G.flight.from = off && Math.hypot(...off) < 1.2 ? off : null; }
  G.flight.lock = params.throwType === 'putt' && staysInFrame(sim.traj);   // a putt holds its aim frame into the chains, unless it leaves that frame
  trail.start(discById(params.discId)?.color || "#ffffff", G.flight.lock ? basketPos() : null);   // a putt in its locked frame: a faint wisp (flight-trail.js)
  G.phase = 'flight'; cam.mode = 'flight'; sfx.whoosh(params.power, params.throwType === 'putt');
  if (p.runUp) { cam.mode = 'aim'; G.flight.camAt = CHASE.at; }   // a watched run-up keeps its side-on camera through the wrap (Gemini: "the cut at release wipes it out") and the follow-through, then glides to the chase (flightCam)
  UI.setHud({ throwNo: `Throw ${p.strokes + 1}` });
}
// The putt's locked broadcast frame holds only while the disc stays inside it; a putt thrown long (a missed lag, a putt chosen
// from 25 m) used to sail out of the picture with the camera standing still. The aim camera is still in place at release.
function staysInFrame(traj) {
  camera.updateMatrixWorld();
  for (let i = 0; i < traj.length; i += 3) { const q = traj[i]; _v.set(q[0], q[1], q[2]).project(camera); if (_v.z > 1 || Math.abs(_v.x) > .88 || Math.abs(_v.y) > .9) return false; }
  const q = traj[traj.length - 1]; _v.set(q[0], q[1], q[2]).project(camera); return _v.z <= 1 && Math.abs(_v.x) <= .88 && Math.abs(_v.y) <= .9;
}
function updateFlight(dt) {
  const f = G.flight, p = G.players[f.pi], n = f.traj.length;
  const chainAt=f.events.find(e=>e[1]==='chains')?.[0];
  f.playbackRate=chainAt!==undefined && f.t>chainAt-.15 && f.t<chainAt+.40 ? .28 : f.params.throwType==='putt' ? 1 : CHASE.rate;
  dt*=f.playbackRate; f.t += dt;
  const fi = f.t * 60, i = Math.min(Math.floor(fi), n - 1), a = f.traj[i], b = f.traj[Math.min(i + 1, n - 1)], u = Math.min(1, fi - i);
  const pos = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
  if (f.camAt != null && f.t >= f.camAt) { f.camAt = null; if (cam.mode === 'aim') { cam.mode = 'flight'; f.cut = true; f.glide = { t0: f.t, P: cam.pos.clone(), L: cam.look.clone(), F: cam.fov, S: cam.shift }; } }   // the chase starts running where it would be; flightCam glides the lens there from the side-on view
  if (f.from) { const w = Math.max(0, 1 - f.t / .16) ** 2; if (w > 0) for (let k = 0; k < 3; k++) pos[k] += f.from[k] * w; else f.from = null; }
  const nn = [a[3] + (b[3] - a[3]) * u, a[4] + (b[4] - a[4]) * u, a[5] + (b[5] - a[5]) * u];
  if (a.length > 6) f.spinRate = a[6] + (b[6] - a[6]) * u; else f.spinRate *= (1 - 0.12 * dt);   // older peers send six-wide records
  f.spin += f.spinRate * dt;
  // The putt's hero pass (r3 m-putt 0/4: "a tiny orange sliver beside the hand, lost in the basket"): seen from the locked frame
  // behind him a 21 cm putter flies dead level ~1 m under the lens, a 2 cm edge-on line. Out of the hand it grows to PUTT_HERO
  // and tips its plate PUTT_TIP toward the lens, so a lit ellipse travels to the chains; from just after the first contact it
  // eases back to true size and the physics' own tilt, so the catch and the drop into the tray are the real disc.
  const hit = f.events[0]?.[0] ?? n / 60, hw = f.params.throwType === 'putt' ? THREE.MathUtils.smoothstep(f.t, 0, .12) * (1 - THREE.MathUtils.smoothstep(f.t, hit + .04, hit + .22)) : 0;
  if (hw > 0) { _v.set(camera.position.x - pos[0], camera.position.y - pos[1], camera.position.z - pos[2]).normalize(); nn[0] += _v.x * PUTT_TIP * hw; nn[1] += _v.y * PUTT_TIP * hw; nn[2] += _v.z * PUTT_TIP * hw; }
  const hs = 1 + (PUTT_HERO - 1) * hw; p.discMesh.scale.set(hs, .6 * hs, hs);   // createDiscMesh's .6 thickness
  setDiscPose(p.discMesh, pos, nn, f.spin * THROWS[f.params.throwType].spin * (f.params.lefty ? -1 : 1));
  f.pos = pos; f.hv = [b[0] - a[0], 0, b[2] - a[2]]; f.vy = b[1] - a[1]; trail.push(pos, f.t);
  while (f.ei < f.events.length && f.events[f.ei][0] <= f.t) { onFlightEvent(f.events[f.ei][1]); f.ei++; }
  UI.setHud({ dist: Math.hypot(basketPos()[0] - pos[0], basketPos()[1] - pos[2]) });
  if (i >= n - 1 && f.t > n / 60 + 0.6) { G.flight = null; resolveThrow(f.pi, f.result, f); }
}
const PUTT_HERO = 1.4, PUTT_TIP = .4;   // updateFlight's putt hero pass: scale in the air, and the plate's tip toward the lens (~22 deg)
const SURFACE_AT = p => world.inWater(p[0], p[2]) ? 'water' : world.rough(p[0], p[2]) > 0.5 ? 'dirt' : 'grass';
function onFlightEvent(e) {
  if (document.hidden) return;
  const f = G.flight, at = f?.pos, strength = f?.hv ? Math.min(2, Math.hypot(f.hv[0], f.hv[2]) * 60 / 12) : 1;
  if (at && ['land', 'skip', 'flop', 'roll', 'splash'].includes(e)) puffs.burst(at, e, strength, e === 'splash' ? 'water' : SURFACE_AT(at));
  if (e === 'chains' || e === 'chainout') course.strike(world.basket);
  if (e === 'chains' || e === 'drop') { sfx[e === 'drop' ? 'drop' : 'chains'](G.flight?.params.power ?? .6); UI.toast('Chains!', 'Right in the heart!', 1600); if (G.players?.[f?.pi]?.lieDist > 8) sfx.voice('chains'); return; }   // a tap-in gets no shout
  if ((e === 'chainout' || e === 'band' || e === 'rim') && !G.flight?.result.holed && !G.flight?.missReaction) { if(G.flight)G.flight.missReaction=true;sfx.ohh(); sfx.voice('ohh'); }
  const m = { land: () => sfx.thud(strength, at ? SURFACE_AT(at) : 'grass'), skip: () => sfx.skip(), tree: () => { sfx.tree(); UI.toast('Tree!', '', 900); if (f && !f.treeCall) { f.treeCall = true; sfx.voice('tree'); } }, branch: () => { sfx.leaves(); UI.toast('Kicked by a branch', '', 900); }, chains: () => sfx.chains(), drop: () => sfx.drop(), chainout: () => { sfx.chainout(); UI.toast('Chain out!', 'too hard', 1200); }, band: () => { sfx.band(); UI.toast('Off the band', '', 900); }, pole: () => sfx.pole(), arch: () => { sfx.pole(); UI.toast('Off the arch', '', 900); }, rim:() => { sfx.band(); UI.toast('Off the rim', '', 900); }, splash: () => sfx.splash(), roll: () => sfx.roll(), flop: () => sfx.thud(0.5), ob: () => {} };   // out of bounds: the womp plays with the verdict (resolveThrow)
  m[e]?.();
}
function resolveThrow(pi, r, f = null) {
  G.remoteShot = null;
  if (G.mode === 'async' && G.asyncThrows) G.asyncThrows.push({ t: G.lastParams?.throwType, d: G.lastParams?.discId, m: r.thrown, left: r.dist, ob: r.ob, holed: r.holed });
  const p = G.players[pi], h = holes[G.holeIdx];
  // ui: one stat event per throw of this phone's own player. Any penalised result is OB to the card, whatever the kind; the play
  // builder's G.lastThrow (disc, throw, speed) is read when it is there, the launch params when it is not
  const mine = statP() === p, lt = G.lastThrow || {}, discOf = d => (d && typeof d === 'object' ? d.id : d);
  if (mine) stats.throw({ tee: p.strokes === 0, from: p.lieDist, to: r.dist, thrown: r.thrown, holed: !!r.holed, ob: !!(r.ob || r.penalty || r.mando), fairway: !!r.rest && world.rough(r.rest[0], r.rest[2]) <= .5, disc: discOf(lt.disc) || G.lastParams?.discId, throwType: lt.throwType || G.lastParams?.throwType, speed: lt.speed });
  p.strokes++;
  let title, sub, obFrom = null;
  if (r.holed) {
    p.done = true; p.scores[G.holeIdx] = p.strokes;
    if (isMine(p)) buzz([30, 40, 60]);
    p.char.react?.(p.strokes<h.par?'celebrate':p.strokes>h.par?'slump':'idle');
    // a tap-in leaves him standing in the basket's footprint, where no lens parts him from the cage (QA: every short par was shot
    // through the chains): he steps back to arm's length as the camera cuts to the reaction, as a player does once he's holed out
    { const [bx, bz] = basketPos(), g = p.char.group.position, dx = g.x - bx, dz = g.z - bz, dd = Math.hypot(dx, dz);
      if (dd < 1.25) { const ad = aimDir(), ux = dd > .05 ? dx / dd : -ad[0], uz = dd > .05 ? dz / dd : -ad[1], x = bx + ux * 1.3, z = bz + uz * 1.3; g.set(x, world.height(x, z), z); } }
    title = UI.scoreName(p.strokes, h.par); sub = `${p.name} · ${p.strokes} throw${p.strokes > 1 ? 's' : ''}`;
    if (p.strokes <= h.par) { const kind = p.strokes === 1 ? 'ace' : p.strokes - h.par <= -2 ? 'eagle' : p.strokes - h.par === -1 ? 'birdie' : 'par'; sfx.fanfare(kind); sfx.applause(); sfx.voice(kind); }
    if (!reducedMotion && p.strokes <= h.par) { const at = p.char.group.position; celebration.burst([at.x, at.y, at.z], p.strokes === 1 || p.strokes < h.par - 1); }
  } else if (r.ob) { p.strokes++; obFrom = p.lie; p.lie = r.lie; [title, sub] = verdict(r); }
  else { p.lie = r.rest; title = r.thrown < 1 ? 'Dropped it' : `${U.dist(r.thrown)} · ${world.rough(r.rest[0], r.rest[2]) > .5 ? 'Rough' : 'Fairway'}`; sub = `${U.dist(r.dist, true)} to the basket${Number.isFinite(r.airTime) ? ` · ${r.airTime.toFixed(1)} s flight` : ''}`; }
  const pickup = !r.holed && p.strokes >= h.par + 5;   // this throw ends the hole at the cap: never a "nice shot"
  // nice: a long throw that ends near the pin, or a putt or approach from inside 20 m that leaves a tap-in (a 10 m putt sliding 5 m past was cheered)
  // the cheer keeps the throw's numbers (DGM's landing callout is the distance thrown): "Nice shot!" used to replace "61 m · Fairway"
  if (!r.holed && !r.ob && !pickup && r.thrown > 8 && r.dist < (p.lieDist > 20 ? Math.max(8, p.lieDist * .35) : 2.5)) { sub = `${title} · ${U.dist(r.dist, true)} to go`; title = 'Nice shot!'; sfx.applause(); sfx.voice('nice'); }
  // The gallery's verdict: a good throw gets the group clapping (on screen and the other players on the course), a bad one a
  // sad trombone and the thrower's slump. A chain-out already drew its "ohh" in flight.
  const bad = !r.holed && (pickup || r.ob || r.thrown < 1 || r.dist > p.lieDist + 2 || (p.lieDist > 12 && r.thrown < p.lieDist * .3) || (p.lieDist <= 5 && !f?.missReaction));
  const good = r.holed ? p.strokes <= h.par : title === 'Nice shot!';
  if (good) { UI.react('good'); for (const q of G.players) if (q !== p) q.char.react?.('clap'); }
  else if (bad) { UI.react('bad'); sfx.womp(); sfx.voice(r.ob ? 'ob' : 'bad'); p.char.react?.('slump'); }
  else if (f?.missReaction) p.char.react?.('dismay');   // a chain-out or lip-out: the hands go to the head
  else if (r.holed) sfx.claps();
  if (pickup) { p.done = true; p.scores[G.holeIdx] = h.par + 6; title = 'Picked up'; sub = `max score for the hole (${h.par + 6})`; }   // a fixed cap, even when the last throw went out of bounds
  if (mine && p.done && stats.endHole(h.par, p.scores[G.holeIdx])) updateHub();   // ui: the hole is filed into the career at once (and the clubhouse's career line with it)
  p.lieDist = distToBasket(p.lie[0], p.lie[2]);
  layMarker(p.marker, p.lie); p.marker.visible = !p.done;
  const session = G.sessionId, hole = G.holeIdx;
  if (p.done) setTimeout(() => { if (G.sessionId === session && G.holeIdx === hole && p.done && G.players.includes(p)) p.discMesh.visible = false; }, 2500);
  // Out of bounds, your own throw off line: DGM's choice, the drop where it went out (a tap anywhere, or 6 s) or a rethrow from the
  // lie it left, both +1. Bots and online rooms keep the drop (the host's result is the room's; the choice would need a message).
  const choose = !!obFrom && r.choice !== false && !p.done && isMine(p) && !p.isBot && G.mode !== 'online';   // r.choice false: a missed mando or island has one lie, its drop zone
  if (choose) { sub = r.dz ? 'Rethrow, or play from the drop zone' : 'Rethrow, or play from where it went out'; $('btnObDrop').textContent = r.dz ? 'Drop zone' : 'Move to lie'; }   // the pills under it name the two choices
  UI.toast(title, sub, r.holed ? 2400 : choose ? 6000 : 2000); UI.setHud({ dist: p.lieDist, holed: r.holed });
  cam.hold = r.holed ? null : { fov: cam.fov, shift: cam.shift };   // a miss holds the landing shot (or the putt's locked frame); only a holed throw cuts to the reaction
  G.phase = 'result'; cam.mode = 'result';
  updateCamera(10); // Cut to the reaction so a short celebration never starts offscreen.
  // a landing shot's verdict stands over the disc, as DGM's distance callout does (QA: "NICE SHOT!" sat right on the landed disc)
  if (cam.hold) { camera.updateMatrixWorld(); _v.copy(p.char.group.position).y += 1; const near = _v.distanceTo(camera.position) < 9; _v.project(camera); UI.verdictSide(near && _v.z < 1 && Math.abs(_v.x) < 1 ? (_v.x + 1) / 2 : null);   // a thrower standing in the held frame keeps the verdict off him (first: its side sets its width)
    _v.set(r.rest[0], r.rest[1], r.rest[2]).project(camera); UI.verdictAbove(_v.z < 1 && Math.abs(_v.x) < 1 ? (1 - _v.y) / 2 : null); }
  else UI.verdictAbove(null);
  if (f?.params && f.traj?.length > 1) {   // play: the throw's numbers for the stats system, and the card for anything but a putt (clear of the disc and the basket)
    G.lastThrow = throwStats(f); camera.updateMatrixWorld(); const b = world.basket, at = q => { _v.set(q[0], q[1], q[2]).project(camera); return _v.z < 1 ? [(_v.x + 1) / 2 * innerWidth, (1 - _v.y) / 2 * innerHeight] : null; };
    if (f.params.throwType !== 'putt' && r.thrown > 8) playUI.showThrowStats(G.lastThrow, [at(r.rest), at([b.x, b.y, b.z]), at([b.x, b.y + .9, b.z]), at([b.x, b.y + 1.6, b.z])]);
  }
  // the verdict holds 2.4 s, or until a tap (skipBeat): DGM is aiming again within a second of most landings
  const advance = () => { if (G.skipResult !== advance) return; G.skipResult = null; UI.obChoice(null); if (G.sessionId === session && G.holeIdx === hole && curP() === p && G.phase === 'result') { UI.fade(true); setTimeout(() => { if (G.sessionId === session && G.holeIdx === hole && G.phase === 'result') { nextTurn(); cam.snap = true; } UI.fade(false); }, 320); } };
  if (choose) UI.obChoice(() => { if (G.skipResult !== advance) return; p.lie = obFrom; p.lieDist = distToBasket(obFrom[0], obFrom[2]); layMarker(p.marker, obFrom); UI.setHud({ dist: p.lieDist }); advance(); }, advance);
  G.skipResult = advance; G.resultAt = performance.now(); setTimeout(advance, choose ? 6000 : 2400);
}
// A tap on the course cuts the flyover to the tee, and a verdict short once it has been seen (.6 s). Not online: the host
// paces a room's turns. Taps on buttons and dialogs are theirs (the swipe pad is idle in both beats, and covers half the glass).
function skipBeat(e) {
  if (G.mode === 'online' || e.target.closest?.('button,a,input,select,textarea,dialog,.overlay')) return;
  if (G.phase === 'intro') G.introT = Math.max(G.introT, introDur(holes[G.holeIdx]));   // straight to the dissolve (the old white flash's INTRO_FLASH threw here and "Tap to skip" did nothing)
  else if (G.phase === 'result' && G.skipResult && performance.now() - G.resultAt > 600) G.skipResult();
}
function endHole() {
  G.phase = 'holeEnd'; preview.visible = false; UI.setControlsEnabled(false);
  if (G.mode === 'async') {   // an invite match: one turn is one hole; the score goes to the match and the next player gets the ping
    const p = G.players[0], summary = { matchId: G.matchId, hole: G.holeIdx, strokes: p.scores[G.holeIdx], throws: G.asyncThrows.slice(0, 20) }, session = G.sessionId;
    setTimeout(() => { if (G.sessionId !== session) return; toMenu(); matches.holeDone(summary); }, 900);
    return;
  }
  const final = G.holeIdx >= G.holeCount - 1;
  UI.renderScorecard({ players: G.players, holes: holes.slice(0, G.holeCount), holeIdx: G.holeIdx, final, isHost: G.net?.isHost, online: G.mode === 'online', best: final ? personalBest() : null });
  report(stats, COURSE_IDS);   // ui: the Stats and Highlights tabs, when this phone's player has a card for the round
}
// Personal best per course and hole count for the one human on this phone (solo and online rounds; pass & play has several).
function personalBest() {
  const humans = G.players.filter(p => !p.isBot && isMine(p));
  if (humans.length !== 1) return null;
  const p = humans[0], played = holes.slice(0, G.holeCount);
  if (played.some((h, i) => p.scores[i] == null)) return null;
  const toPar = played.reduce((s, h, i) => s + p.scores[i] - h.par, 0), key = `chains.best.${G.courseId}.${G.holeCount}`;
  let prev = null; try { prev = JSON.parse(localStorage.getItem(key)); } catch { /* private mode */ }
  const isNew = prev == null || toPar < prev.toPar;
  if (isNew) saveLocal(key, { toPar, date: Date.now() });
  return { toPar, prev: prev?.toPar ?? null, isNew };
}
function advanceHole() {
  const nextHole = G.holeIdx >= G.holeCount - 1 ? 0 : G.holeIdx + 1;   // a shot for the next hole that reached a lagging guest early is kept, not thrown away
  G.inbox = G.inbox.filter(m => m.sessionId === G.sessionId && m.turn?.split(':')[1] === String(nextHole)); G.flight = null; G.pending = null; G.tween = null;
  UI.hide('score'); UI.show('hud');
  if (G.holeIdx >= G.holeCount - 1) { for (const p of G.players) p.scores = []; G.holeIdx = 0; } else G.holeIdx++;
  startHole();
}
function applyRemoteThrow(m) {   // only called when this client is idle in 'aim' (or still in the intro)
  if (m.sessionId !== G.sessionId || !G.players[m.pi] || m.turn !== turnKey(G)) { G.net?.toHost({ t: 'sync-request' }); return; }
  G.remoteShot = m;
  if (G.cur !== m.pi) setupTurn(m.pi);
  G.throwType = m.params.throwType; G.discId = m.params.discId; UI.selectThrow(G.throwType); UI.selectDisc(G.discId);
  G.aim.yaw = Math.atan2(m.params.dir[1], m.params.dir[0]);
  const p = G.players[m.pi], sim = { traj: m.traj, events: m.events, result: m.result, params: m.params }; ensureDisc(p, G.discId); p.discMesh.visible = true; UI.waiting(null); preview.visible = false;
  // Our own throw, confirmed: the athlete already swung to the release point while the request went out. Let it fly from there;
  // winding up again from the start showed every guest its own throw twice. (HIT_T into the release is the .62 launch point.)
  if (G.phase === 'awaitThrow' && isMine(p)) { doThrow(m.pi, {}, sim); G.releaseT = HIT_T + .001; return; }
  G.phase = 'windup'; cam.mode = 'aim';
  windUp(p, G.throwType, .7, () => doThrow(m.pi, {}, sim), u => UI.setPower(m.params.power * u));   // the watcher's ring fills to their power, as it does for a bot (it sat on an empty POWER)
}
function toMenu() {
  ++startRun;
  $('roundPrep').hidden = true;
  if (G.net?.isHost) try { G.net.broadcast({ t: 'closed' }); } catch { /* best effort */ }
  else if (G.net) try { G.net.toHost({ t: 'bye' }); } catch { /* best effort */ }   // left on purpose: the host need not hold the place
  celebration.clear();
  input.cancel(); for (const t of disconnectTimers.values()) clearTimeout(t); disconnectTimers.clear(); deferredNet = [];
  G.sessionId = ''; G.cur = -1; G.nextRequested = null; G.syncing = false; G.room = null; $('online').classList.remove('in-room');
  G.phase = 'menu'; G.flight = null; G.pending = null; G.tween = null; cam.mode = 'menu'; G.inbox = [];
  clearPlayers(); preview.visible = false; for (const id of ['hud', 'score', 'online', 'setup', 'courses', 'locker', 'career', 'settings']) UI.hide(id); UI.show('menu');
  stats.endRound(); minimap.hide(); updateHub();   // ui
  hero.group.visible = true;
  if (course) { course.setHole(0); placeHero(); }
  if (G.net) { G.net.close(); G.net = null; }
  G.mode = 'solo'; G.matchId = null; matches.refreshBadge(); roomMark(null);
}

// ---------- gestures ----------
function onAim({ dx, dy, speed = 0, touch = false }) {
  if ((G.phase !== 'aim' && G.phase !== 'windup') || !isMine(curP()) || curP().isBot) return;   // a second finger keeps aiming through the swipe
  // a thumb's slow drag is fine aim (~9° per 100 px), a quick one sweeps (~22°); mouse and keys keep the old rate
  const k = G.overview ? 0.0025 : touch ? .0016 + .0022 * Math.min(1, speed / 1.2) : 0.0038;
  G.aim.yaw += dx * k;
  G.aim.pitch = Math.max(-6, Math.min(16, G.aim.pitch - dy * (touch ? .045 : 0.06)));
  if (touch) coach.aimed(Math.hypot(dx, dy), G.phase === 'windup');
  G.planDirty = true; G.planChangedAt = performance.now();
  G.previewDirty = true; updateWindHud();
}
function onGesture(g) {
  const p = curP(); if (!p || p.isBot || !isMine(p)) return;
  if (g.state === 'start') { if (G.phase !== 'aim') return; G.phase = 'windup'; G.gesture.lateral = 0; G.gesture.power = 0; G.gesture.t = null; G.gesture.rate = 0; p.char.setThrow(G.throwType); p.char.setPhase(0); UI.setHint(G.throwType, 'release to throw'); return; }
  if (G.phase !== 'windup') return;
  if (g.state === 'move') {
    if (!g.valid) { p.char.setPhase(0); UI.setPower(0); G.gesture.power = 0; G.gesture.t = null; G.gesture.rate = 0; UI.setHint(G.throwType, `Wrong way — ${THROWS[G.throwType].hint}`); return; }
    G.gesture.power = g.progress; G.gesture.lateral = g.lateral; G.previewDirty = true;
    const w = G.gesture, now = performance.now(), ph = g.progress * .5, dt = w.t == null ? 0 : (now - w.t) / 1000;   // the windup's speed under the finger (phase/s, ~50 ms smoothing): the release runs on from it
    if (dt > 0) w.rate += ((ph - w.ph) / dt - w.rate) * Math.min(1, dt / .05); if (w.t == null || dt > 0) { w.t = now; w.ph = ph; }
    UI.setPower(g.progress);
    const th = THROWS[G.throwType];
    UI.setHint(G.throwType, th.latMode === 'hyzer' ? (g.lateral > 0.08 ? 'hyzer' : g.lateral < -0.08 ? 'anhyzer' : 'flat') : (Math.abs(g.lateral) > 0.08 ? (g.lateral > 0 ? 'aim right' : 'aim left') : 'straight'));
    return;
  }
  if (g.state === 'cancel' || !g.valid) { G.phase = 'aim'; p.char.setPhase(null); UI.setPower(0); G.gesture.power = 0; G.previewDirty = true; if (g.state !== 'cancel') UI.badSwipe(G.throwType); else UI.setHint(G.throwType, 'longer swipe = more power'); return; }
  // fire
  const th = THROWS[G.throwType], wob = Math.min(1, g.wobble * 1.5);
  const o = { power: g.progress, hyzer: 0, yawOffset: (Math.random() - 0.5) * 6 * wob, launchOffset: G.aim.pitch };
  UI.releaseTag(g.progress, wob, o.yawOffset);   // the wobble's pull only; the stroke's own lateral aim below is intended
  if (th.latMode === 'hyzer') o.hyzer = Math.max(-35, Math.min(35, g.lateral * 80)); else o.yawOffset += Math.max(-25, Math.min(25, g.lateral * 50));
  UI.setHint(G.throwType, 'longer swipe = more power');
  buzz(15); coach.thrown();
  doThrow(G.cur, o);
  document.body.classList.add('thrown');   // the swipe hint fades after the first real throw (ui.css)
}
function gestureParams(power, lateral) {
  const th = THROWS[G.throwType], p = curP();
  const o = { throwType: G.throwType, discId: G.discId, disc: discById(G.discId), power, hyzer: 0, lefty: p.appearance?.hand === 'left', yawOffset: 0, launchOffset: G.aim.pitch, dir: aimDir(), pos: releasePos(world, p.lie, aimDir()) };
  if (th.latMode === 'hyzer') o.hyzer = Math.max(-35, Math.min(35, lateral * 80)); else o.yawOffset = Math.max(-25, Math.min(25, lateral * 50));
  return o;
}
const previewWorld = () => ({ ...world, treesNear: () => [], basket: world.basket });
// ui: the hole map (minimap.js) gets the lie, the aim and, while the guide plans this player's throw, where it lands
function mapNow() { const p = curP(), h = holes[G.holeIdx], sp = G.shotPreview; if (p && h) minimap.update({ hole: h, idx: G.holeIdx, def: course.def, lie: p.lie, yaw: G.aim.yaw, land: preview.visible && sp?.rest ? sp.rest : null, color: p.color }); }
function updatePreview() {
  if (!preview.visible) return;
  const now = performance.now();
  // Refresh the power search after aim settles, keeping swipe feedback cheap.
  if (G.planDirty && G.phase === 'aim' && now - G.planChangedAt > 200) { G.previewPower = null; G.previewDirty = true; G.planDirty = false; }
  if (!G.previewDirty || now - G.lastPreview < 70) return;
  G.previewDirty = false; G.lastPreview = now;
  // The landing guide plans the shot; it never solves the putt. Inside the circle, for putts, and once the swipe starts,
  // the ring, readout and power mark go away, so the player's swipe decides it. A drive's swiped ribbon stops at 70% of the
  // flight; a putt's (shot-planning.js basketLine) stops at the basket: idle it meets the chains, swiped it shows that power.
  const charging = G.phase === 'windup', assist = G.throwType !== 'putt' && curP().lieDist > 10, guided = assist && !charging;
  if (G.previewPower == null) { G.previewPower = assist ? suggestPower(gestureParams(.72, 0), previewWorld()) : puttPower(gestureParams(.72, 0), world);
    playUI.setPlaysLike(assist ? playsLike(gestureParams(G.previewPower, 0), world.wind, curP().lieDist, holes[G.holeIdx].basketY - curP().lie[1]) : null, curP().lieDist); }   // play: what the hill and the wind make this lie play like
  const pw = charging ? Math.max(.10, G.gesture.power) : G.previewPower;
  const o = gestureParams(pw, charging ? G.gesture.lateral : 0);
  const r = simulate(o, previewWorld(), { record: true, every: 6, maxT: 12 });
  const estimate = shotGuide.set(r.result, world, G.throwType === 'putt');
  shotGuide.group.visible = guided;
  UI.setShotPlan(guided ? { ...estimate, power: pw } : null, assist ? G.previewPower : null);
  G.shotPreview = { ...estimate, power: pw, rest: r.result.rest, guided }; mapNow();
  // A drive's ribbon starts 1.5 m out, at his shoulder, instead of slashing across his back. A putt's leaves his hand, depth tested:
  // from behind his shoulder its first metre runs behind his body, so it emerges from him instead of dropping in from the upper
  // right (its first 1.5 m, rising, sat over his head in the putt lens) or painting over him.
  previewMat.depthTest = !assist;
  // A putt's line stops ~1.7 m short of the pole, pointing into the chains: run on into the cage its last dashes crossed the
  // band and chains, 'a row of white dashes cutting through the top of the basket' (r3 camera), and the basket is the target.
  // 1.2 m still left a stub over the chains' near edge: the line closes on the cage from the lens's side, so its last metres
  // project onto it.
  const lie = curP().lie, pts = (guided ? r.traj : assist ? r.traj.slice(0, Math.max(2, Math.floor(r.traj.length * 0.7))) : basketLine(o, world).traj.filter((q, i) => i < 2 || distToBasket(q[0], q[2]) > 1.7)).filter((q, i, a) => i >= a.length - 2 || !assist || Math.hypot(q[0] - lie[0], q[2] - lie[2]) > 1.5);
  // Faded in where it leaves him (a drive's 1.5 m out at the shoulder, a putt's at the hand) and out where it stops: a guided
  // drive's runs on into its landing ring at half strength, a swiped drive's 70% fades away (the flight goes on), a putt's dies
  // into the chains.
  aimLine.set(pts, guided ? { fadeIn: 1.5, fadeOut: 4, end: .5, swell: .3 } : assist ? { fadeIn: 1.5, fadeOut: 12, end: 0, swell: .3 } : { fadeIn: .8, fadeOut: 1.2, end: .15 });
  // A putt's line stands down where the lens can't see it leave his hand (aim-line.js REACH: inside 4 m on its side, 7 m upright),
  // and two chevrons on the turf aim it instead. Gated on the putt itself, not on the line: set() also hides it when under two
  // points survive, and a drive's chevrons would have lain at the basket's foot 100 m away.
  const D = distToBasket(lie[0], lie[2]), tall = camera.aspect < 1.2, short = aimChevrons.shows(G.throwType === 'putt', D, tall);   // tall: the aim lens's own portrait test (aimFrameBase)
  if (short) aimLine.mesh.visible = false;
  aimLine.color.set(guided && estimate.danger ? '#ff9275' : charging ? '#5cf0a8' : '#ffffff');
  // The chevrons only where the line stands down: beside it (the old ground arrow showed on every throw) they were a second aim
  // cue pulling the eye off the line. They lie at the basket's foot, the far apex .45 m short of the pole, where the putt lens
  // looks and the aim's swing shows most: both lenses stand behind him, so the turf within ~2 m of him sits behind his legs
  // (the old arrow's 1.7 m tip showed only as its two barbs upright and a sliver under the frame on its side).
  aimChevrons.mesh.visible = short;
  if (short) {   // upright inside ~5 m their line starts beside him on the lens's side, so his shorts don't hide the far arms (aim-line.js lay)
    const d = aimDir(), r = rightOf(d), cs = Math.sign((cam.tPos.x - lie[0]) * r[0] + (cam.tPos.z - lie[2]) * r[1]) || -1;
    const [ax, az, ux, uz] = aimChevrons.lay(lie, d, r, D, cs, tall), n = world.normal ? world.normal(ax, az) : [0, 1, 0];
    aimChevrons.mesh.position.set(ax, world.height(ax, az) + .02, az); aimChevrons.side = cs;
    aimChevrons.mesh.quaternion.setFromUnitVectors(UP, _v.set(n[0], n[1], n[2]).normalize()).multiply(_q0.setFromAxisAngle(UP, Math.atan2(-ux, -uz))); aimChevrons.color.copy(aimLine.color);   // laid on the slope; local -z down their line
  }
}

// ---------- camera ----------
const ease = t => t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
const baseFov = () => camera.aspect < 0.8 ? 74 : camera.aspect < 1.2 ? 66 : 58;   // mirrors resize(); narrower lenses below are per camera mode
const DEG = Math.PI / 180;
cam.shift = cam.tShift = 0;   // vertical lens shift in half-frames (a putt's level camera looking down onto the green), eased like the pose
// Over-the-left-shoulder aim frame (the Disc Golf Masters broadcast lens): a chest-high camera ~2 m behind the athlete's left
// shoulder, near level, so he fills the right third cropped at the thigh. Drives: axis a few degrees right of the aim, pin
// left of centre, horizon just under the middle, head ~18% from the top. Putts: a 24° (tall) lens 3.4 m from the athlete and
// ~24° round his left side, so the frame reads in three depths: he stands on the right third cut at the upper thigh (the
// reference's own crop: his back x 0.68-0.92, head top ~12%), the putting hand and disc clear of his body, the whole basket (flag
// to base plate) on the midline at the reference's size, the banners and trunks behind it small. A normal-to-long lens, not a
// wide one: at 36° from 2.4 m he was cut at the knee and the basket read small; a 22-26° lens from 2.4-2.8 m blew the banners up
// as tall as the athlete (as a 40° wide lens from 3.5 m flattened everything into one crowded layer); square behind him he was a
// slab of jersey hiding the disc. From 1.9 m at 21° his hair sat ~8% from the top edge and the basket ~80% down, pinched between
// the banners and his disc hand. At 32° from 2.3 m (eyes 22%, band 42%) the critics called the lower third empty dirt and the
// far ground line at mid-frame flat: the slightly longer lens from 0.4 m further back puts the cage centre at ~47% and the field
// line ~60% down, like the reference's lower chest-high camera, with the dirt in front of the basket down to the bottom quarter.
// That rig still cut him at mid-thigh, a small figure beside the basket, with a bench sliced by the left edge: 2.15 m back
// (P.x pans the pin 3% left of centre) he stands cut at the hip like the reference, eyes 19%, cage centre ~45%, and the
// frame's left edge clears the green-side bench. But from ~1.7 m up (band just over the midline) it still looked down on a
// downhill green: the far ground line cut the frame in half, the cage stood against the dark crown behind it and the two
// banners crowded its left side. Now the camera sits ~1.5 m up, chest height and level (band 54%, base plate 84%, the far
// ground line ~65% down as in the reference, the canopy's haze opening the top half); P.x pans the pin to 39%, so its base
// plate stands clear left of the swipe pill, the banners drop to the left edge's framing and the bench leaves frame; and 1.2 m
// to his side (27°) the pin's parallax opens ~100 px (at 640) between it and the banners, his back still on the right third.
// That rig lost once the woods behind brightened: at 39% and 54% down the basket read as a small prop sunk in the lower left
// under the athlete's torso. Measured off the reference at 640x360 (its green sits 1 m *above* the lie; ours ~1 m under), the
// pin stands on the midline (flag 29%, lid 40%, band 45%, base ~72%), the far ground line ~60% down, his back x 0.72-0.92 with
// eyes ~20%. So the lens is a dolly-zoom longer (42° across, 24° tall) from 3.1 m back and 1.35 m aside: the athlete keeps his
// size and is pushed to the right edge, the pin grows ~15% and sits at 49%, band 45%, base ~78%, far ground ~60%.
// The camera stays level and slides its lens
// instead (cam.shift, applyViewOffset), so a green below the lie drops into frame without tipping the trunks inward (pitched
// down onto the tray, it read as looking into a pit). It takes the height (lo-hi) that sets the athlete's eyes at P.eye and the
// basket band at P.band (half-frame units above centre: 20% and 45% from the top), so uphill, flat and downhill greens frame
// alike; a short putt's bigger basket lifts the band until its base plate stays over P.base (86%, a phone's 82%). On the
// course's downhill putts (every green sits ~1 m under a 6.5 m lie) that puts the lens ~1.8 m up. A short phone (puttS) keeps
// the earlier 2.3 m rig, the pin at 38% and the band at the midline: its 29° lens is set by the swipe ring, not hfov.
// Out of the lo-hi range the band wins until the eyes would pass P.eye. A lateral nudge of up to P.nudge clears trunks from
// behind the basket (puttDodge). Portrait keeps its lift rule. Wide screens hold the horizontal lens (hfov), a 2:1 phone
// widening past it rather than cropping under P.vmin tall (29° on a short phone, whose swipe ring takes the frame's lower
// third); portrait holds the vertical one. Shared by the aim camera and the hole intro's landing. Writes pos/look, returns the
// vertical fov.
const AIM = { drive: { back: 2.3, side: .75, up: 1.42, pitch: 2, yaw: 4.8, hfov: 55 }, putt: { back: 3.1, side: 1.35, lo: .9, hi: 2.3, eye: .55, band: .16, base: -.72, x: .03, nudge: [-.05, .15], hfov: 42, vmin: 10 },
  tall: { drive: { back: 4, side: .75, up: 2.35, pitch: 10, yaw: 3, fov: 60 }, putt: { back: 2.3, side: .6, up: 1.4, lift: .3, eye: .58, band: .1, fov: 56 } } };
// An upright phone's drive (QA on an iPhone 17, r4): from 2.9 m back at chest height he stood mid-frame, x .47-.85 and head to
// toe .46-.87, the pin just over his shoulder and the fairway behind his reach-back. Mobile golf's lens instead: higher (over
// his cap) and further back, tipped 10 degrees down, so he stands low on the right (x .55-.82, .55-.84, feet clear of the swipe
// pill) and the line runs up the frame from his feet to the pin (x .42, .30-.42 down) with the fairway open round it.
// w7-3 camera verdicts (won 4/4, narrow): "his head almost touches the top edge", "the basket sits a little low over empty dirt": eyes .6 -> .55 (head top ~12%) and band .1 -> .16 (the lid ~42% down, as in the reference), so the rig rises a little and the basket stands higher over less dirt.
AIM.puttS = { ...AIM.putt, back: 2.3, side: 1.2, hi: 1.9, hfov: 50, eye: .6, band: -.02, base: -.64, x: .24 };
// A phone on its side (playtest: "the player goes off the screen"): the broadcast drive lens cut the athlete at the hip and
// pushed his arm out of the right edge. Further back on a taller lens he stands whole, feet to head, in the right third over
// the swipe pad (ui.css landscape split), with the line and the pin left of centre.
// r4 QA: from .95 m aside, looking straight down the line, his reach-back and hip stood under the swipe hint and the release
// grade at 53-60%, and his feet ran off the bottom edge. 1.2 m aside, turned 3 degrees right and tipped 1 more, he stands at
// x .62-.74 with his feet on the frame (.98) and the pin moves left of centre (.47), the labels hanging between. (1.35 m and 4.3
// degrees put him at .63-.75 but brought Pine 1's cart and tent into view: 7 more draw calls on a phone.)
AIM.driveS = { back: 3.4, side: 1.2, up: 1.55, pitch: 6, yaw: 3, vfov: 38 };   // a short phone: the swipe pill and ring fill the lower third's middle
// A lie beside a trunk, a tent or a banner: the rig's spot behind the shoulder could stand inside it or behind it (QA on an
// iPhone: a birch trunk filled two thirds of a putt's frame; on a desktop the same lie looked at the back of a feather flag
// over the athlete). Each lie scores the rig's spot and its alternatives (the mirror side, a wider or narrower shoulder, a step
// closer) by a clear line from the athlete's head to the lens, clear air over the first 8 m ahead of it and the athlete where the
// rig puts him across the frame (a phone's portrait lens is narrow: a wider shoulder put him out of it), and keeps the best, the
// rig's own spot on a tie. Once per lie, measured down the line to the pin, so aiming never swaps sides.
const AIM_SPOTS = [[1, 1], [1, -1], [1, 1.8], [1, -1.8], [1, .3], [.8, -1], [.8, 1], [.65, -.5], [.65, .5], [.85, 2.6], [.85, -2.6]];   // back and side factors; the last two stand wide beside a trunk right behind the lie (QA: one 1.5 m behind blocked every other spot), the lens turning to keep him in
const aimSpot = { key: '', k: 0 };
// the upright camera blockers (feather flags, tents, the arch's legs) as trunk-like records: a feather flag a metre off the lens
// filled a third of a portrait frame beside the athlete (QA on Lakeshore), and only trees counted against a spot
const uprights = () => (world.camBlockers || []).filter(c => Math.abs(c.b[1] - c.a[1]) > .5).map(c => ({ x: c.a[0], z: c.a[2], r: c.r }));
function aimSpotFor(lie, P, side, putt, halfW) {
  const h = holes[G.holeIdx], key = `${G.seed}|${G.holeIdx}|${lie.x.toFixed(1)}|${lie.z.toFixed(1)}|${putt}|${P === AIM.tall.putt || P === AIM.tall.drive}`;
  if (aimSpot.key === key) return aimSpot.k;
  const L = Math.hypot(h.basket[0] - lie.x, h.basket[1] - lie.z) || 1, d = [(h.basket[0] - lie.x) / L, (h.basket[1] - lie.z) / L], r = rightOf(d), head = lie.y + 1.35;
  let best = 0, top = -1, off0 = 0, score0 = 0; const scores = [];
  AIM_SPOTS.forEach(([fb, fs], k) => {
    const x = lie.x - d[0] * P.back * fb - r[0] * side * fs, z = lie.z - d[1] * P.back * fb - r[1] * side * fs, y = Math.max(lie.y, world.height(x, z)) + (P.up || 1.6);
    const see = clearFraction(world, lie.x, head, lie.z, x, y, z, .3, .15), ahead = clearFraction(world, x, y, z, x + d[0] * 8, head, z + d[1] * 8, .3, 0, .6);
    const vx = putt ? h.basket[0] - x : d[0], vz = putt ? h.basket[1] - z : d[1], ax = lie.x - x, az = lie.z - z;   // the lens looks at the pin (putt) or down the line; is the athlete inside its width?
    const off = Math.abs(Math.atan2(vx * az - vz * ax, vx * ax + vz * az));
    if (k === 0) off0 = off;   // the rig's composition (a phone's portrait putt keeps him half out at the edge, over the shoulder)
    const framed = Math.max(0, 1 - Math.abs(off - off0) / (halfW * .5));
    // a trunk close in front of the lens fills the frame even when it blocks neither line (the QA birch: 1 m out, 11° off centre)
    const lens = [...world.treesNear(x, z), ...uprights()].reduce((m, t) => { const tx = t.x - x, tz = t.z - z, D = Math.hypot(tx, tz) || 1e-3, a = Math.abs(Math.atan2(vx * tz - vz * tx, vx * tx + vz * tz));
      return a - Math.asin(Math.min(1, (t.r + .2) / D)) < halfW + .2 ? Math.max(m, Math.min(1, (3 - (D - t.r)) / 2.4)) : m; }, 0);   // the trunk's own width counts (with its stubs): one 1 m off the lens filled a portrait frame from 33° off its centre line
    // a putt's lens holds the pin near its centre, so a spot that sees him past the frame's edge putts to an empty frame (r4 QA on a
    // phone: a wide spot round a pine at 8-14 m framed the basket, a trunk and nobody; the rig's own puts him ~.8 of the way out)
    const lost = putt && off > halfW ? 2 : 0;
    const score = see + ahead * .6 + framed * .8 - lens - lost - k * .02;   // the nearest alternative wins a tie
    scores.push(+score.toFixed(3));
    if (k === 0) score0 = score;
    if (score > top + 1e-6) { top = score; best = k; }
  });
  if (top - score0 < .15) best = 0;   // only a real obstruction moves the rig: a leaf card's worth of difference keeps the familiar framing
  aimSpot.key = key; aimSpot.k = best; aimSpot.scores = scores; return best;
}
// A watched run-up: the side-on view (RUNUP.cam) through the approach, the hit, the wrap and the follow-through, then a glide
// to the running chase (launchNow's camAt, flightCam's f.glide). It used to dolly round behind him from the hit: square to the line, that swing is a quarter circle in
// half a second, and its middle frames lost him off the frame's edge with the fairway not yet in view.
// the run-up lens for a side (sgn > 0: left of the line) `back` m behind the lie, into out; one place, so runCamSpot scores the
// spot the camera takes
function runLens(lie, d, sgn, back, out) {
  const C = RUNUP.cam, r = rightOf(d), s = C.side * sgn * (camera.aspect < 1.2 ? C.tall[0] : 1), x = lie.x - d[0] * back - r[0] * s, z = lie.z - d[1] * back - r[1] * s;
  return out.set(x, Math.max(lie.y, world.height(x, z)) + C.up, z);
}
const runAhead = () => RUNUP.cam.ahead * (camera.aspect < 1.2 ? RUNUP.cam.tall[1] : 1);
function aimFrame(lie, d, putt, pos, look) {
  const fov = aimFrameBase(lie, d, putt, pos, look), p = curP();
  if (!p?.runUp || putt) return fov;
  const C = RUNUP.cam, ahead = runAhead(), at = p.char.joints?.root?.getWorldPosition(_v3) || lie, spot = runCamSpot(lie, d);
  runLens(lie, d, spot.side * (p.appearance?.hand === 'left' ? -1 : 1), spot.back, pos); look.set(at.x + d[0] * ahead, lie.y + C.lookY, at.z + d[1] * ahead);
  return camera.aspect < 1.2 ? C.fov : C.wide;   // held through the hit and the wrap (critics: "keep the camera anchored during the power phase"); launchNow's camAt cuts to the chase
}
const hudFloor = (() => { let k = '', y = 0; return () => {   // the swipe hint's top edge in CSS px, read once per viewport (#pad's padding sets it, safe area included)
  const key = innerWidth + 'x' + innerHeight; if (k !== key) { const pad = $('pad'), r = pad.getBoundingClientRect(); y = r.height ? r.bottom - parseFloat(getComputedStyle(pad).paddingBottom) - 36 : innerHeight - 138; if (r.height) k = key; }
  return y; }; })();
function aimFrameBase(lie, d, putt, pos, look) {
  const h = holes[G.holeIdx], r = rightOf(d), portrait = camera.aspect < 1.2, P0 = portrait ? AIM.tall[putt ? 'putt' : 'drive'] : putt ? innerHeight > 520 ? AIM.putt : AIM.puttS : innerHeight > 520 ? AIM.drive : AIM.driveS;
  const P = P0;
  const vt = portrait ? Math.tan(P.fov * DEG / 2) : P.vfov ? Math.tan(P.vfov * DEG / 2) : Math.max(Math.tan((innerHeight > 520 && P.vmin || 14.5) * DEG), Math.tan(P.hfov * DEG / 2) / camera.aspect);   // tangent of the vertical half-angle; 29° at least on a short phone, so it keeps headroom
  const side0 = P.side + (putt && P.nudge ? puttDodge(lie, P) : 0), [fb, fs] = AIM_SPOTS[aimSpotFor(lie, P, side0, putt, Math.atan(vt * camera.aspect))], back = P.back * fb, side = side0 * fs, rho = Math.hypot(back, side);
  pos.set(lie.x - d[0] * back - r[0] * side, lie.y, lie.z - d[1] * back - r[1] * side);
  // a tap-in: from behind the shoulder the athlete's back hid the whole basket, and the chains' slow-motion catch played to his
  // jersey (QA on a phone). The lens climbs over his throwing shoulder and looks down into the basket instead.
  const tapL = Math.hypot(h.basket[0] - lie.x, h.basket[1] - lie.z), tap = putt && tapL < 1.8, tapS = side * (1.4 + (1.8 - tapL) * .8);   // the nearer the pin, the wider round his shoulder
  if (tap) { pos.set(lie.x - d[0] * 1.5 - r[0] * tapS, lie.y + 2.55, lie.z - d[1] * 1.5 - r[1] * tapS); look.set(h.basket[0], h.basketY + .75, h.basket[1]); return 2 * Math.atan(vt) / DEG; }
  const bd = Math.hypot(h.basket[0] - pos.x, h.basket[1] - pos.z), bh = h.basketY - lie.y + 1.4, eye = putt && Math.atan(P.eye * vt), band = putt && Math.atan(P.band * vt);   // bh: band centre over the lie
  const B = putt && P.lo ? Math.max(P.band, P.base + 1.4 / bd / vt) : P.band;   // a short putt's basket looms: lift the band until its base plate (1.4 m under it) stays over P.base
  const eh = (curP()?.char.headY || 1.72) - .09;   // eyes in the putting stance, which sinks them ~9 cm
  let up = P.up + (putt && P.lift ? Math.max(-.5, Math.min(.5, P.lift * (lie.y - h.basketY))) : 0);
  if (putt && P.lo) for (let lo = P.lo, hi = P.hi, i = 0; i < 12; i++) { up = (lo + hi) / 2; if ((eh - up) / rho - (bh - up) / bd > (P.eye - B) * vt) lo = up; else hi = up; }   // level lens: the eyes-to-band gap on screen falls as the camera rises
  pos.y += up;
  if (putt && P.lo) cam.tShift = Math.max(-.3, Math.min(1, Math.min(B - (bh - up) / bd / vt, P.eye - (eh - up) / rho / vt)));   // slide the lens, don't tip it: the green drops into frame and the trunks stay upright
  const pitch = (putt ? P.lo ? 0 : Math.max(-4, Math.min(14, Math.min(band - Math.atan2(bh - up, bd), eye - Math.atan2(eh - up, rho)) / DEG)) : P.pitch) - G.aim.pitch;   // drag up = look up
  let yaw = putt ? Math.atan2(side, bd) + Math.sign(fs) * Math.atan((P.x || 0) * vt * camera.aspect) : Math.sign(fs) * P.yaw * DEG;
  if (!putt) {   // a drive's lens turns as far as it must to keep the athlete whole (QA, a portrait phone in the woods: a wide-shoulder spot round a trunk left him cut in half at the edge of the ~15° half-width)
    // Reserve the outside arm's reach on a narrow forehand. Keep the lens
    // fixed through the windup, including the part pulled behind the shoulder.
    const reach = portrait && G.throwType.startsWith('forehand') ? .97 : .3;
    const th = Math.atan2(side, back);
    const lim = Math.max(0, Math.atan(vt * camera.aspect) - Math.atan(reach / Math.max(1, rho)) - .5 * DEG);
    yaw = Math.max(th - lim, Math.min(th + lim, yaw));
    // the swipe hint stands ~140 px off the bottom whatever the phone: on a short one (360 x 640) it reached his shins, so the
    // lens slides up until his feet (.84 down) clear it again, as the putt's lens slides; not mid-flyover, which lands here
    if (portrait && cam.mode !== 'intro') cam.tShift = Math.max(0, 2 * (.84 - hudFloor() / innerHeight));
  }
  const fx = d[0] * Math.cos(yaw) + r[0] * Math.sin(yaw), fz = d[1] * Math.cos(yaw) + r[1] * Math.sin(yaw);
  look.set(pos.x + fx * 14, pos.y - Math.tan(pitch * DEG) * 14, pos.z + fz * 14);
  return 2 * Math.atan(vt) / DEG;
}
// The run-up camera's spot for a lie: the thrower's chest side unless a trunk, a tent or a banner stands in the way of the
// athlete (at the lie or the start of his run-up) or right in front of the lens, then the throwing side; RUNUP.cam.back along
// the line unless tee furniture is in the shot there, then a step further on or back. Once per lie.
const runCam = { key: '', side: 1, back: 0 }, _ray = new THREE.Raycaster();
function runCamSpot(lie, d) {
  const fore = G.throwType.startsWith('forehand') ? -1 : 1, key = `${G.holeIdx}:${lie.x.toFixed(1)}:${lie.z.toFixed(1)}:${fore}:${camera.aspect < 1.2}`; if (runCam.key === key) return runCam;   // a forehand's chest faces the other way
  const C = RUNUP.cam, head = lie.y + 1.4, hand = curP()?.appearance?.hand === 'left' ? -1 : 1, ahead = runAhead(), tv = Math.tan((camera.aspect < 1.2 ? C.fov : C.wide) * DEG / 2), th = tv * camera.aspect;
  const hit = (from, dir, far) => { _ray.set(from, dir); _ray.far = far; return _ray.intersectObjects(course.props || [], false).length ? 1 : 0; };
  const score = (sgn, back) => {
    const L = runLens(lie, d, sgn * hand, back, new THREE.Vector3()), { x, y, z } = L;   // the spot aimFrame takes (a left-hander's mirrored)
    const lens = [...world.treesNear(x, z).map(t => Math.hypot(t.x - x, t.z - z) - t.r), ...(world.camBlockers || world.capsules || []).map(c => Math.hypot((c.a[0] + c.b[0]) / 2 - x, (c.a[2] + c.b[2]) / 2 - z) - c.r)];
    // the others waiting beside the pad (2.8 m to the thrower's left on a tee) or at their lies: none near the lens or in the way
    const seg = (px, pz) => { const ex = lie.x - x, ez = lie.z - z, t = Math.max(0, Math.min(1, ((px - x) * ex + (pz - z) * ez) / (ex * ex + ez * ez || 1))); return Math.hypot(px - x - ex * t, pz - z - ez * t); };
    const crowd = G.players.some(q => q !== curP() && (Math.hypot(q.char.group.position.x - x, q.char.group.position.z - z) < 2.2 || seg(q.char.group.position.x, q.char.group.position.z) < .7));
    // and the built props themselves (tee signs, benches, the bag on one, bins, banners): rays from the lens to the athlete's chest
    // and knees along his run-up, and out 2.2 m into the frame's lower corners, where a bin beside the lens fills a corner without
    // crossing either (side-on from 3.7 m, the bag on hole 1's bench hid his feet)
    let props = 0; for (const s of [0, .75, 1.5]) for (const hy of [1.2, .45]) { _v.set(lie.x - d[0] * s, lie.y + hy, lie.z - d[1] * s).sub(L); const far = _v.length(); props += hit(L, _v.normalize(), far); }
    const f = new THREE.Vector3(lie.x + d[0] * ahead, lie.y + C.lookY, lie.z + d[1] * ahead).sub(L).normalize(), rt = new THREE.Vector3().crossVectors(f, UP).normalize(), up = new THREE.Vector3().crossVectors(rt, f);
    for (const a of [-.8, 0, .8]) props += hit(L, _v.copy(f).addScaledVector(rt, a * th).addScaledVector(up, -.75 * tv).normalize(), 2.2);
    return clearFraction(world, lie.x, head, lie.z, x, y, z, .3, .15) + clearFraction(world, lie.x - d[0] * 1.5, head, lie.z - d[1] * 1.5, x, y, z, .3, .15) - (lens.some(m => m < 1.4) ? 1 : 0) - (crowd ? 1.5 : 0) - props * .8;
  };
  let top = -Infinity;   // the chest side unless the throwing side is clearly better; the nominal spot unless another is
  for (const sgn of [fore, -fore]) [C.back, C.back + .7, C.back - .7].forEach((back, i) => { const s = score(sgn, back) - (sgn === fore ? 0 : .1) - i * .05; if (s > top + 1e-6) { top = s; runCam.side = sgn; runCam.back = back; } });
  runCam.key = key; return runCam;
}
// Putt background: a trunk standing behind the basket's band and flag reads as a pole growing out of the target. Each lie
// scores the camera's lateral nudges (5 cm steps across P.nudge; + swings the athlete toward the frame edge, - toward the pin)
// by the trunk behind that window (the band's left rim to the flag's free end, band foot to flag top): angular overlap x
// trunk width x share of the window's height, fading with the haze past the pin. The cheapest wins, a small nudge preferred;
// the rig then eases there. Once per lie, measured down the lie's line to the pin, so aiming never swims.
const dodge = { key: '', ds: 0 };
// Hole intro's opening drone: back/side/up from the pad, eyes on the ground `ahead` m down the line (+lift). Low and near level,
// so the establishing shot has sky over the tree line and the fairway running from the pad to the target up the middle
// (from 13 m up, looking ~30° down an uphill hole, the frame was all turf with the gantry and pin pinned under its top edge).
const INTRO = { back: 20, side: 1.5, up: 7, ahead: 40, lift: 1.5 };   // far enough back that the group waiting by the pad stands whole in frame
// The hole flyover (the Disc Golf Masters intro flies the hole from the tee to the basket). It opens on that establishing
// drone, easing forward and down toward the tee exactly as before, so the frame at 1.7 s is unchanged; from there one line
// glides down the fairway (w12 critics: "plunges into the woods at ground level with the heading wandering", "lands against
// the side of a tree", "never lands on the basket") ~4 m over the turf, under the crowns, riding the ground's humps, the eyes
// locked on the basket so the heading never swings, each key shifted off the line only where a crown blocks the leg in (and
// then kept near the last key's shift), to a basket-centred view 6.5 m short of it, held, then a dissolve to the tee.
// A hole with the event arch on its line flies straight through its opening at that height (r3 m-intro verdicts: climbing
// 3.5 m over the beam and dropping back under the crowns read as "a cut or teleport" between a close-up of the banner and a
// low hillside; the white flash over the cut left "a washed-out shot of the player", so the cut is now bare).
// One centripetal Catmull-Rom in space walked by arc length on one Hermite in time whose start speed is the push-in's at 1.7 s.
// The landing (r3 g20 m-intro verdicts, 0/4: "the last sample is a hard cut back to a close, cropped over-the-shoulder shot of
// the athlete at the tee while the intro overlay is still up - no hold on the basket"): the basket holds 1.8 s, the title
// bows out half a second into it so the shot settles clean, then the held frame dissolves (veil, ui.css) into the tee view.
const INTRO_T1 = 1.7, INTRO_HOLD = 1.8, INTRO_DRIFT = .7, introSpan = h => Math.min(4.6, Math.max(3.8, h.len / 19)), introDur = h => INTRO_T1 + introSpan(h) + INTRO_HOLD;
// the dissolve: the last flyover frame copied, in the task that drew it (a WebGL canvas is blank to drawImage once composited),
// to a 2D canvas over the game that fades out while the tee view plays underneath; freed once it has gone
const veil = Object.assign(document.createElement('canvas'), { id: 'veil' }); veil.setAttribute('aria-hidden', 'true'); canvas.after(veil);
veil.addEventListener('animationend', () => { veil.width = veil.height = 0; veil.classList.remove('out'); });
let handBack = false;
function dissolve() {
  if (reducedMotion) return;
  veil.width = canvas.width; veil.height = canvas.height; veil.getContext('2d').drawImage(canvas, 0, 0);
  veil.classList.remove('out'); void veil.offsetWidth; veil.classList.add('out');   // restart the fade
}
const intro = { key: '' };
function wayAt(h, a) {   // the hole's own line (tee, dogleg, basket) a metres from the tee: [x, z, ux, uz]
  const w = h.way; let i = 0;
  for (; i < w.length - 2; i++) { const L = Math.hypot(w[i + 1][0] - w[i][0], w[i + 1][1] - w[i][1]); if (a <= L) break; a -= L; }
  const p = w[i], q = w[i + 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, ux = (q[0] - p[0]) / L, uz = (q[1] - p[1]) / L;
  return [p[0] + ux * a, p[1] + uz * a, ux, uz];
}
function introPath(h, t, pos, look) {
  const d = [h.basket[0] - h.tee[0], h.basket[1] - h.tee[1]], L = Math.hypot(d[0], d[1]); d[0] /= L; d[1] /= L;
  const r = rightOf(d), I = INTRO, f0 = baseFov(), u = ease(Math.min(t, INTRO_T1) / 4.7);
  _v.set(h.tee[0], h.teeY, h.tee[1]); const aimFov = aimFrame(_v, d, false, _v2, _v3);   // the old push-in's landing: the tee's aim camera
  const P0 = _v.set(h.tee[0] - d[0] * I.back - r[0] * I.side, h.teeY + I.up, h.tee[1] - d[1] * I.back - r[1] * I.side), ax = h.tee[0] + d[0] * I.ahead, az = h.tee[1] + d[1] * I.ahead;
  if (t <= INTRO_T1) {
    pos.lerpVectors(P0, _v2, u); look.set(ax, world.height(ax, az) + I.lift, az).lerp(_v3, u);
    pos.y = Math.max(pos.y, world.height(pos.x, pos.z) + 1.6); return f0 + (aimFov - f0) * u;
  }
  const key = `${G.holeIdx}:${h.tee}:${camera.aspect.toFixed(3)}:${innerHeight}`;
  if (intro.key !== key) {
    const P1 = new THREE.Vector3().lerpVectors(P0, _v2, u), L1 = new THREE.Vector3(ax, world.height(ax, az) + I.lift, az).lerp(_v3, u); P1.y = Math.max(P1.y, world.height(P1.x, P1.z) + 1.6);
    const v1 = 4 * INTRO_T1 / 4.7 ** 2 * P0.distanceTo(_v2);   // the push-in's speed at 1.7 s
    const Lw = h.way.reduce((s, q, i) => i ? s + Math.hypot(q[0] - h.way[i - 1][0], q[1] - h.way[i - 1][1]) : 0, 0);
    const gnd = (x, z) => Math.max(world.height(x, z), world.height(x + 5, z), world.height(x - 5, z), world.height(x, z + 5), world.height(x, z - 5));   // rides over humps, never into them
    const B = new THREE.Vector3(h.basket[0], h.basketY + .9, h.basket[1]);
    let s0 = 0;
    const at = (a, up, from, g = gnd) => {   // over the line a m out: a clear leg in first, then room from the crowns beside it (w12: "a tree canopy covers the left 40% of the frame"), then the smallest move off the last key's shift
      let best = null, sc = -1e9, bs = 0;
      for (const side of [0, -1.5, 1.5, -3, 3, -4.5, 4.5]) for (const dy of [0, 1, 2, 4]) {
        const [x0, z0, wx, wz] = wayAt(h, a), x = x0 - wz * side, z = z0 + wx * side, y = g(x, z) + up + dy;
        const room = world.treesNear(x, z).reduce((m, t) => t.y + t.fy - t.fr < y + 3 ? Math.min(m, Math.hypot(t.x - x, t.z - z) - t.fr) : m, 5);   // metres to the nearest crown low enough to fill the frame's side
        const inside = world.treesNear(x, z).reduce((m, t) => Math.min(m, Math.hypot(t.x - x, t.z - z, y - t.y - t.fy) - t.fr * 1.2), 1);   // < 0: the key itself sits in a crown (the leg's cast only docks 5% for a hit at its far end)
        const q = clearFraction(world, from.x, from.y, from.z, x, y, z, .8, 0, 1.5) + Math.max(0, room) * .08 + Math.min(0, inside) - Math.abs(side - s0) * .03 - Math.abs(side) * .02 - dy * .04;
        if (q > sc + 1e-3) { sc = q; best = new THREE.Vector3(x, y, z); bs = side; }
      }
      s0 = bs; return best;
    };
    // the arch's beam (a level capsule, its underside c.r under its axis) where it straddles this hole's first leg
    const [, , ux0, uz0] = wayAt(h, 0), beam = (world.capsules || []).find(c => c.a[1] === c.b[1]), am = beam && [(beam.a[0] + beam.b[0]) / 2 - h.tee[0], (beam.a[2] + beam.b[2]) / 2 - h.tee[1]];
    const aA = am && Math.abs(am[1] * ux0 - am[0] * uz0) < 3 && am[0] * ux0 + am[1] * uz0;   // metres down the line, if it stands on it
    let a2 = Math.min(Math.max(14, Lw * .36), Lw * .6), K;
    if (aA > 8 && aA < Lw * .7) {   // straight through the opening's middle, ~3.6 m over its ground and 1.6 m under the beam, 6 m either side of it on the same line
      const ox = h.tee[0] + am[0], oz = h.tee[1] + am[1], y = Math.min(world.height(ox, oz) + 3.6, beam.a[1] - beam.r - 1.6) - world.height(ox, oz);
      K = [P1, ...[-6, 0, 6].map(k => new THREE.Vector3(ox + ux0 * k, y + world.height(ox + ux0 * k, oz + uz0 * k), oz + uz0 * k))]; a2 = aA + 6;
    } else K = [P1, at(a2, 10, P1)];   // a high key a third of the way out, then a key every ~12 m
    const aE = Lw - 6.5, n = Math.max(1, Math.round((aE - a2) / 12));
    for (let i = 1; i < n; i++) K.push(at(a2 + (aE - a2) * i / n, 4, K[K.length - 1], world.height));
    const [, , ux, uz] = wayAt(h, Lw), rb = rightOf([ux, uz]); let P4 = null, best = -1;
    for (const sg of [0, 1.5, -1.5, 3, -3]) {   // the basket straight ahead, from wherever the woods leave the view open
      const x = h.basket[0] - ux * 6.5 + rb[0] * sg, z = h.basket[1] - uz * 6.5 + rb[1] * sg, y = Math.max(h.basketY + 1.9, world.height(x, z) + 1.7);
      const fr = clearFraction(world, B.x, B.y, B.z, x, y, z, .8) - Math.abs(sg) * .02; if (fr > best + .05) { best = fr; P4 = new THREE.Vector3(x, y, z); }
    }
    // the landing drift (g21 m-intro verdicts: "frames 7 and 8 are nearly identical, so the hold on the basket eats part of the
    // sample"): the glide reaches that view still moving and eases on, in and down, to a closer, lower hero shot of the basket that
    // comes to rest as the hold ends; shortened where a crown or the turf would get in the way, no drift at all if every try does
    const fw = [h.basket[0] - P4.x, h.basket[1] - P4.z], fl = Math.hypot(fw[0], fw[1]) || 1; let P5 = null;
    for (const k of [1, .7, .4]) {
      const x = P4.x + fw[0] / fl * 2.4 * k, z = P4.z + fw[1] / fl * 2.4 * k, y = Math.max(P4.y - .6 * k, world.height(x, z) + 1.2);
      if (clearFraction(world, P4.x, P4.y, P4.z, x, y, z, .5, 0) > .99 && clearFraction(world, B.x, B.y, B.z, x, y, z, .8) > best - .03) { P5 = new THREE.Vector3(x, y, z); break; }
    }
    K.push(P4, P5 || P4.clone().add(new THREE.Vector3(fw[0] / fl * .02, 0, fw[1] / fl * .02)));
    intro.pos = new THREE.CatmullRomCurve3(K, false, 'centripetal'); intro.L1 = L1; intro.B = B;
    intro.pos.arcLengthDivisions = 60 * (K.length - 1); const ls = intro.pos.getLengths(); intro.L4 = ls[60 * (K.length - 2)]; intro.L = ls[ls.length - 1];   // arc length to P4 (the glide) and on to P5 (the drift)
    intro.v = (intro.L - intro.L4) / (INTRO_DRIFT * (1 - Math.exp(-INTRO_HOLD / INTRO_DRIFT)));   // the drift's opening speed, m/s: the glide arrives at it
    intro.look = h.way.length > 2 ? new THREE.CatmullRomCurve3([L1, ...Array.from({ length: n }, (_, i) => { const [x, z] = wayAt(h, Math.min(a2 + (aE - a2) * i / n + 25, Lw)); return new THREE.Vector3(x, world.height(x, z) + 1.5, z); }), B], false, 'centripetal') : null;   // a dogleg's eyes follow its bend (locked on the basket they would stare into the woods)
    intro.m0 = Math.min(1.5, v1 * introSpan(h) / intro.L4); intro.m1 = intro.v * introSpan(h) / intro.L4; intro.key = key;
  }
  // Hermite: leaves at the push-in's speed and reaches the basket view at the drift's (m1 on an s^8 term, so the glide is as it was
  // until its last stretch); the drift then decays to rest over the hold
  const s = Math.min(1, (t - INTRO_T1) / introSpan(h)), e = Math.min(1, (s * s * s - 2 * s * s + s) * intro.m0 + s * s * (3 - 2 * s) + intro.m1 * s ** 8 * (s - 1)), tau = Math.max(0, t - INTRO_T1 - introSpan(h));
  intro.pos.getPointAt(Math.min(1, (e * intro.L4 + intro.v * INTRO_DRIFT * (1 - Math.exp(-tau / INTRO_DRIFT))) / intro.L), pos); if (intro.look) intro.look.getPointAt(e, look); else look.lerpVectors(intro.L1, intro.B, THREE.MathUtils.smoothstep(e, 0, .3));   // the eyes slide down the line on to the basket and stay there
  return f0 + (aimFov - f0) * u;
}
// Disc flight camera (the critics: "it flies itself into the scenery instead of following the disc"; it used to trail a
// fixed 9 m behind on a lagging lerp, so it rushed the tee arch and dived into the hill). It holds the aim frame for the
// follow-through, then blends (with a lift over the athlete's head) into a chase CHASE.back behind and CHASE.up over the disc,
// looking a little ahead of it along its heading so the disc sits in the frame's centre third. The chase is placed on the disc
// every frame (no lag); only the heading is smoothed. Each frame the segment from the disc out to the wanted spot is cast
// against trunks, crowns, the arch and the ground (cam-collide.js); a hit pulls the camera in fast and it lets out slowly.
// Around touchdown (known ahead: the flight is simulated before it plays) it eases into a raised three-quarter shot that
// frames where the disc comes to rest with the basket beyond it, and a miss holds that shot through the result.
// Under the event arch the chase ducks: near the beam it stays 3 m under the banner's lower edge (the disc passes ~4 m
// up, the banner's edge 6+), so the gate frames the fairway and the banner only grazes the top edge for an instant instead of
// filling it (the critics: "flies straight into the tee arch"). Never below `floor` (just over the disc).
function beamCeiling(x, z, floor) {
  let y = Infinity;
  for (const c of world.capsules || []) {
    if (Math.abs(c.a[1] - c.b[1]) > .5) continue;   // the beam; the legs are upright
    const ex = c.b[0] - c.a[0], ez = c.b[2] - c.a[2], s = Math.max(0, Math.min(1, ((x - c.a[0]) * ex + (z - c.a[2]) * ez) / (ex * ex + ez * ez || 1))), d = Math.hypot(x - c.a[0] - ex * s, z - c.a[2] - ez * s);
    if (d < 25) y = Math.min(y, c.a[1] - c.r - 3.2 + Math.max(0, d - 1) * .3);
  }
  return Math.max(y, floor);
}
const chaseFov = () => camera.aspect < .8 ? 66 : camera.aspect < 1.2 ? 58 : CHASE.fov;   // an upright phone's 50° (vertical) lens was only ~24° wide: discs left the frame
const CHASE = { fov: 50, hold: .1, blend: .6, back: 4.5, up: 1.5, lead: 3, lift: .3, land: .45, rate: .75, track: 6, at: .37, glide: .36 };   // rate: a drive plays at 3/4 speed, a 60 m drive hangs ~2.5 s as a real one does (the physics' 1.9 s read as a dolly shot)
// The chase's pull-in sees trunks and crowns only: the built blockers have their own rules (the lens ducks under the arch's beam,
// beamCeiling, and steps beside its legs, the tents and the flags, the nudge below). A drive skimming the arch's leg 0.4 m off its
// cover put the segment behind the disc inside the leg's 1.2 m berth, so the pull dragged the lens in to 0.6 m behind the disc and
// against the BIRDIE BREW post for half a second (r4: the desktop host's view of a phone guest's drive, reproduced with a bot's).
const chaseWorld = (() => { let w0 = null, cw = null; return () => { if (w0 !== world) { w0 = world; cw = Object.create(world); cw.camBlockers = []; } return cw; }; })();
function flightPlan(f) {
  const n = f.traj.length, R = f.traj[n - 1], S = f.traj[0], h = holes[G.holeIdx];
  // the landing shot takes over once the disc is nearly home: a roller runs on for seconds after it touches down (one ran 30 m
  // downhill through the woods while the camera already stood at its resting place), and the chase rides along until then
  const e = f.events.find(e => /^(land|splash|flop|roll)$/.test(e[1])); let k = n - 1;
  while (k > 0 && Math.hypot(f.traj[k - 1][0] - f.traj[n - 1][0], f.traj[k - 1][2] - f.traj[n - 1][2]) < 5) k--;
  const tLand = Math.max(e ? e[0] : n / 60, k / 60);
  const bx = h.basket[0] - R[0], bz = h.basket[1] - R[2], bd = Math.hypot(bx, bz), sd = Math.hypot(R[0] - S[0], R[2] - S[2]) || 1, fx = (R[0] - S[0]) / sd, fz = (R[2] - S[2]) / sd;
  let ux = bd > 2 ? bx / bd : fx, uz = bd > 2 ? bz / bd : fz; if (ux * fx + uz * fz < -.2) { ux = fx; uz = fz; }   // past the pin: keep looking the way it flew, never swing round
  const rs = rightOf([ux, uz]), ry = R[1] + .1;
  const pref = (S[0] - R[0]) * rs[0] + (S[2] - R[2]) * rs[1] > 0 ? 1 : -1, T = [h.basket[0], h.basketY + 1.3, h.basket[1]];
  // Behind the disc on the side it came from first, raised until the basket shows over the crest; in the woods (a roller that
  // ran in under the trees) swung round it, and in closer, until the line to the disc is clear. The camera stands where that
  // line is still clear: it used to be pushed out to at least 45% of the way, past a trunk the line hit sooner, and the whole
  // result shot was bark.
  // metres a spot stands inside a crown's leaf spread (the cards reach past the collider) or a trunk's berth
  const crowded = P => world.treesNear(P.x, P.z).reduce((m, t) => Math.max(m, t.fr * 1.3 - Math.hypot(t.x - P.x, t.y + t.fy - P.y, t.z - P.z), t.r + 1.2 - Math.hypot(t.x - P.x, t.z - P.z)), 0);
  // and, with the pin near (2-45 m), a spot from which the disc and the basket fit one frame: a portrait phone's lens is ~17° each
  // side of centre, so a spot round the side of the disc (QA: a roller 7 m short of the pin among birches) showed turf and trunks
  // with the pin out of shot
  const halfW = Math.atan(Math.tan(chaseFov() * DEG / 2) * camera.aspect), _d = new THREE.Vector3(), _t = new THREE.Vector3();
  let LP = null, best = -Infinity;
  // a disc at a trunk's foot sits inside the 1 m berth the line test keeps, so every spot read as blocked and the shot fell back
  // to looking straight down past the bark (QA: a disc 0.64 m from a birch): the berth shrinks to the room the disc has
  const berth = Math.max(.15, Math.min(1, ...world.treesNear(R[0], R[2]).map(t => Math.hypot(t.x - R[0], t.z - R[2]) - t.r - .1)));
  for (const ang of [.35, -.35, .9, -.9, 1.5, -1.5, 2.3, -2.3]) for (const reach of [6.4, 3.8]) for (const up of [2.2, 3.4, 4.6, 6]) {   // 2.2: under a low canopy
    const ca = Math.cos(ang), sa = Math.sin(ang) * pref, dx = -ux * ca + rs[0] * sa, dz = -uz * ca + rs[1] * sa;
    const x = R[0] + dx * reach, z = R[2] + dz * reach, y = Math.max(world.height(x, z) + up * reach / 6.4 + .1, ry + up * reach / 6.4);
    const fr = clearFraction(world, R[0], ry, R[2], x, y, z, berth, 1.2, 1.05), P = new THREE.Vector3(R[0] + (x - R[0]) * fr, ry + (y - ry) * fr, R[2] + (z - R[2]) * fr), out = P.distanceTo(_v.set(R[0], ry, R[2]));
    const sight = bd > 2 && bd < 45 ? clearFraction(world, P.x, P.y, P.z, T[0], T[1], T[2], .2, .3, .7) : 1;
    const both = bd > 2 && bd < 45 ? Math.max(0, Math.min(1, 1 - (_d.set(R[0], ry, R[2]).sub(P).normalize().angleTo(_t.set(...T).sub(P).normalize()) - 1.2 * halfW) / halfW)) : 1;
    // a trunk close in front of the lens fills a portrait frame even when the line to the disc is clear (QA: half a landing shot was bark)
    const lens = world.treesNear(P.x, P.z).reduce((m, t) => { const tx = t.x - P.x, tz = t.z - P.z, D = Math.hypot(tx, tz) || 1e-3, a = _d.set(tx, 0, tz).normalize().angleTo(_t.set(R[0] - P.x, 0, R[2] - P.z).normalize());
      return a - Math.asin(Math.min(1, (t.r + .2) / D)) < halfW ? Math.max(m, Math.min(1, (3 - (D - t.r)) / 2.4)) : m; }, 0);
    const score = fr * 2 + sight * (.4 + .6 * both) + both * .5 - Math.abs(up - 3.4) * .06 - Math.abs(ang) * .12 - (reach < 6 ? .35 : 0) - (out < 2.2 ? 3 : 0) - crowded(P) * .8 - lens * .8;
    if (score > best) { best = score; LP = P; }
  }
  if (LP.distanceTo(_v.set(R[0], ry, R[2])) < 2.2) {   // boxed in: look down on it from over its head, from the side with a clear line to it, no trunk at the lens and nobody waiting there (QA: a disc at a waiting player's feet framed the top of his cap; one at a birch's foot put the lens against the bark)
    let top = -Infinity; for (const [a, b] of [[-ux, -uz], [rs[0], rs[1]], [-rs[0], -rs[1]], [ux, uz]]) { const x = R[0] + a * 2, z = R[2] + b * 2, y = ry + 3.4;
      const people = Math.min(9, ...G.players.map(q => q.char.group.position).filter(q => Math.hypot(q.x - R[0], q.z - R[2]) < 4).map(q => Math.hypot(q.x - x, q.z - z)));
      const bark = Math.min(3, ...world.treesNear(x, z).map(t => Math.hypot(t.x - x, t.z - z) - t.r));
      const sc = clearFraction(world, R[0], ry, R[2], x, y, z, .4, .2, 1) * 2 + Math.min(1, bark / 1.5) * 1.5 + Math.min(1, people / 2);
      if (sc > top) { top = sc; LP.set(x, y, z); } }
  }
  // aim between the disc at rest and the basket so both hold the frame (the disc low, the pin and the tree line beyond it, not a wall of hillside); a far pin: down the line
  const la = Math.min(bd * .45, 9), LL = new THREE.Vector3(R[0] + ux * la, ry + .25 + la * .06, R[2] + uz * la);
  if (bd > 2 && bd < 45) { _v.set(R[0], ry, R[2]).sub(LP).normalize(); _v2.set(...T).sub(LP).normalize();
    const dd = _v.dot(_v2), th = Math.acos(Math.min(1, dd)), halfW = Math.atan(Math.tan(chaseFov() * DEG / 2) * camera.aspect);
    const pin = Math.min(dd > .72 ? .5 : dd > .55 ? .3 : 0, th > 1e-3 ? .6 * halfW / th : .5);   // the pin shares the frame only while it stands near the disc's bearing; the disc stays inside 60% of the half-width
    LL.copy(LP).addScaledVector(_v.multiplyScalar(1 - pin).addScaledVector(_v2, pin).normalize(), 10); }
  return { H: cam.pos.clone(), HL: cam.look.clone(), F0: cam.fov, S0: cam.shift, t0: f.t, dir: new THREE.Vector3(f.params.dir[0], 0, f.params.dir[1]).normalize(), pull: 1, tLand, LP, LL };   // t0: when the chase took over (a watched run-up hands over at camAt, not at the release)
}
// A watched run-up hands over late (camAt): by the end of the follow-through the disc is ~20 m down the fairway. The chase used
// to set off from the tee at rest and needed a second and a half to catch it, the disc a 2 px speck all the way (r4: a desktop
// host lost a phone guest's drive), and its swoop down the line passed a lens-width from the arch's leg (the host's frame parked
// on the BIRDIE BREW post) before overshooting into the crown the disc had slowed in. Now, at the end of the
// follow-through, the chase starts already running where the thrower's own camera is by then: 4.5 m behind the disc, at its
// speed, and the lens glides onto it from the side-on view (the cut read as "the camera cuts from behind to front").
function flightCam(f, dt) {
  const D = f.pos, cut = !f.cam && f.cut, c = f.cam || (f.cam = flightPlan(f)), S = THREE.MathUtils.smoothstep;
  if (cut) { c.t0 = f.t - CHASE.hold - CHASE.blend; c.F0 = chaseFov(); c.S0 = 0; if (Math.hypot(f.hv[0], f.hv[2]) > 1e-4) c.dir.set(f.hv[0], 0, f.hv[2]).normalize(); }   // the blends done: no shoulder arc, the chase lens
  _v3.set(f.hv[0], 0, f.hv[2]); if (_v3.lengthSq() > 1e-8) c.dir.lerp(_v3.normalize(), 1 - Math.exp(-4 * dt)).normalize();
  const hv = c.dir; let cx = D[0] - hv.x * CHASE.back, cy = D[1] + CHASE.up, cz = D[2] - hv.z * CHASE.back;
  // wide of trunks, but never nearer than ~1.8 m: with a 1.2 m berth any disc flying a metre past a trunk pulled the lens to 1.1 m
  // behind it, a disc filling a sixth of a phone's frame (r4 probe: 51 chase frames inside 1.5 m on 8 drives, 13 now); pushOut
  // keeps the lens itself off the bark
  const fr = clearFraction(chaseWorld(), D[0], D[1], D[2], cx, cy, cz, .8);
  c.pull = cut ? fr : c.pull + (fr - c.pull) * (1 - Math.exp(-(fr < c.pull ? 7 : 2.5) * dt));   // in briskly past a trunk, out slowly; never a one-frame lurch
  const q = Math.max(.38, c.pull); cx = D[0] + (cx - D[0]) * q; cy = D[1] + (cy - D[1]) * q; cz = D[2] + (cz - D[2]) * q;
  // beside the line, not on it: an upright blocker (the arch's 2.5 m pillars, a tent, a feather flag) the lens passes near filled
  // a third of a portrait frame (QA: every Meadows tee shot past the BIRDIE BREW pillar). The chase spot steps sideways until the
  // blocker's near edge clears the frame's half-width (a portrait lens is only ~17° each side, so one 6 m ahead still needs ~3 m),
  // weighted smoothly in and out of the window and eased in time, with the side fixed per blocker so the lens never swaps across
  // one: the tracker is fed the target's velocity, and any step in the push would show as a lurch. Up to 4.5 m off the leg's axis
  // (3.2 m left a drive skimming the arch's leg passing 1.9 m from its cover, the banner half a landscape frame: r4 watcher frames).
  { const rn = rightOf([hv.x, hv.z]), tw = Math.tan(Math.atan(Math.tan(chaseFov() * DEG / 2) * camera.aspect)); let want = 0; c.side ||= new Map();
    (world.camBlockers || []).forEach((bk, k) => { if (Math.abs(bk.b[1] - bk.a[1]) < .5) return;
      const ox = cx - bk.a[0], oz = cz - bk.a[2], ahead = -(ox * hv.x + oz * hv.z), side = ox * rn[0] + oz * rn[1];
      const wA = S(ahead, -1.5, 0) * (1 - S(ahead, 5.5 + 2 * bk.r, 8 + 2 * bk.r)) * (1 - S(cy, Math.max(bk.a[1], bk.b[1]) + .5, Math.max(bk.a[1], bk.b[1]) + 2));   // a wide one sooner: the step must be made by the time the lens is level with it
      if (wA <= 0) { c.side.delete(k); return; }
      if (!c.side.has(k)) c.side.set(k, side < 0 ? -1 : 1);
      const sg = c.side.get(k), need = Math.min(4.5, bk.r + .5 + Math.max(0, ahead) * tw) - side * sg;
      if (need > 0) want += sg * need * wA; });
    want = Math.max(-4.5, Math.min(4.5, want));
    c.nudge = cut ? want : (c.nudge || 0) + (want - (c.nudge || 0)) * (1 - Math.exp(-5 * dt)); cx += rn[0] * c.nudge; cz += rn[1] * c.nudge; }
  const ceil = beamCeiling(cx, cz, D[1] + .2), lift = CHASE.lift * Math.max(0, Math.min(1, (ceil - D[1] - 1) / 2));   // under the arch: level with the disc, the banner out of the top of frame
  cy = Math.min(Math.max(cy, D[1] + 1), ceil); cy = Math.max(cy, world.height(cx, cz) + 1.5);
  // the hand-off's blends run from the moment the chase took over: timed from the release, a run-up's late hand-off (camAt .55)
  // found the look already swung onto the disc and the arc 84% done, and the frame jumped from behind the thrower to the disc
  const ct = f.t - (c.t0 || 0), w = S(ct, CHASE.hold, CHASE.hold + CHASE.blend), wl = S(ct, CHASE.hold * .5, CHASE.hold + CHASE.blend * .8), wg = S(f.t, c.tLand - CHASE.land, c.tLand + CHASE.land * 1.4);
  const arc = Math.sin(Math.PI * w), rt = rightOf([hv.x, hv.z]); _v.set(cx - rt[0] * arc, cy + arc * 1.5, cz - rt[1] * arc);   // up and past the thrower's left shoulder (the aim camera's side), never through his head
  // A critically damped tracker on the chase spot, fed its velocity: the camera leaves the follow-through at rest and eases up
  // to the disc's speed. (Lerping from the fixed aim spot to a target running away at 25 m/s made it sit still, then race the
  // disc at twice its speed to catch a 14 m gap.) Zero lag once caught, no overshoot.
  if (!c.p) { c.p = cut ? _v.clone() : c.H.clone(); c.pv = cut ? new THREE.Vector3(f.hv[0], f.vy || 0, f.hv[2]).multiplyScalar(60 * f.playbackRate) : new THREE.Vector3(); c.T = _v.clone(); if (cut) cam.snap = true; }
  // Into the leaves: the disc slows in a crown (physics drags it there) and the chase, fed its slowing spot, overshot into the
  // foliage, so the lens sat inside the leaf cards with the disc lost behind them for a second (r4 watcher frames). The chase
  // spot stays where it stood as the disc went in and the camera coasts to a stop outside, still looking at the disc; it sets off
  // again once the disc is out and the way to its spot is clear (the spot behind a disc leaving a crown is in that crown).
  // A disc that ends its flight within 12 m of where it went into the leaves (dropped by the branches) sends the camera on to the
  // landing shot at once: held at the crown's edge, a phone stared at a wall of leaf cards for a second and a half (r4 probe).
  const leaves = world.treesNear(D[0], D[2]).some(t => Math.hypot(D[0] - t.x, D[2] - t.z, D[1] - t.y - t.fy) < t.fr);
  if (leaves && c.leafAt == null) { const R = f.traj[f.traj.length - 1]; if (Math.hypot(R[0] - D[0], R[2] - D[2]) < 12) c.leafAt = f.t; }
  if (leaves) c.leafT = f.t;   // the last moment it was in there
  const held = c.leaf && !leaves && clearFraction(world, c.p.x, c.p.y, c.p.z, _v.x, _v.y, _v.z, .3, 0) < 1;
  // Through a crown's edge and flying on, the held lens's way to the live spot ran back through that crown, so it never cleared:
  // the camera stood behind the leaves while the disc flew 18 m off (r4 verifier: Pine 2 and 5 tee lines). It cuts to the running
  // chase instead, once the spot behind the disc sees it clear of the leaves, .25 s after it came out (or 7 m off) at the latest.
  if (held && c.leafAt == null && (clearFraction(world, D[0], D[1], D[2], _v.x, _v.y, _v.z, .3, 0) === 1 || f.t - c.leafT > .25 || c.p.distanceTo(_v3.set(D[0], D[1], D[2])) > 1.6 * CHASE.back)) {
    c.leaf = null; c.p.copy(_v); pushOut(world, c.p); c.pv.set(f.hv[0], f.vy || 0, f.hv[2]).multiplyScalar(60 * f.playbackRate); c.T.copy(_v).addScaledVector(c.pv, -dt); cam.snap = true; }   // c.T a frame back: the tracker reads the disc's pace, not a stop
  else if (leaves || held) _v.copy(c.leaf ||= _v.clone());
  else if (c.leaf) { c.leaf = null; c.T.copy(_v); }   // the spring takes up the live spot again, without a one-frame velocity spike
  if (dt > 0) {
    _v2.copy(_v).sub(c.T).divideScalar(dt); c.T.copy(_v);
    if (ct > CHASE.hold) for (let i = 0, n = Math.ceil(dt / .008), h = dt / n, W = CHASE.track; i < n; i++) {
      if (c.leaf) { c.pv.multiplyScalar(Math.exp(-1.5 * W * h)); c.p.addScaledVector(c.pv, h); continue; }   // ~2 m to a stop from a drive's pace, no spring back
      c.pv.addScaledVector(_v3.copy(_v).sub(c.p), W * W * h).addScaledVector(_v3.copy(_v2).sub(c.pv), 2 * W * h); c.p.addScaledVector(c.pv, h);
    }
    if (ct > CHASE.hold) { pushOut(world, c.p);   // and the lens round a crown, a trunk or a leg the tracker's path cuts through, never in it
      for (const q of G.players) { const o = q.char.group.position, dx = c.p.x - o.x, dz = c.p.z - o.z, d = Math.hypot(dx, dz); if (d < .8 && d > 1e-3 && c.p.y < o.y + 2.2) { c.p.x = o.x + dx / d * .8; c.p.z = o.z + dz / d * .8; } } }   // nor through a partner waiting at his lie on the line
  }
  cam.tPos.copy(c.p);
  // a little over the disc: the fairway ahead and the tree line, not a wall of hillside. Pulled in close behind it (a trunk on the
  // line) the lens looks nearer: 3 m ahead from 1.2 m back put the disc under the frame's bottom edge for a second (r4 probe)
  const ld = Math.min(1, c.p.distanceTo(_v3.set(D[0], D[1], D[2])) / CHASE.back);
  cam.tLook.lerpVectors(c.HL, _v2.set(D[0] + hv.x * CHASE.lead * ld, D[1] + lift * ld, D[2] + hv.z * CHASE.lead * ld), wl);
  const wf = c.leafAt != null && (f.t > c.leafAt + .35 || c.p.distanceTo(_v3.set(D[0], D[1], D[2])) > 1.6 * CHASE.back) ? 1 : wg;   // a cut, a beat after it went in (sooner if it drifts 7 m off through the crown): blended there, the lens threaded the trunks between
  if (wf === 1 && wg < 1 && !c.landCut) { c.landCut = true; cam.snap = true; }
  if (wf > 0) { cam.tPos.lerp(c.LP, wf); cam.tLook.lerp(c.LL, wf); pushOut(world, cam.tPos); }
  cam.tShift = (c.S0 || 0) * (1 - w);   // a long putt leaving its locked frame lets the lens shift go with the move, not in one frame
  const fov = c.F0 + (chaseFov() - c.F0) * w;   // the aim lens eases out with the move: no zoom-out snap at release
  // g21 (m-throw: "the camera cuts from behind to front"): a watched run-up's side-on view now holds through the follow-through
  // (CHASE.at flight s, ~.49 s: the m-throw strip's last frame is .43 s after the release) and then glides into the chase
  // instead of cutting: the chase rig runs from the hand-off as the cut had it, and the lens eases from where the side-on view
  // stood onto it over CHASE.glide flight s (the eyes on the same ease: led, the first frame of the move already panned ~20 deg)
  if (!f.glide) return fov;
  const g = f.glide, e = S(f.t, g.t0, g.t0 + CHASE.glide);
  cam.tPos.lerpVectors(g.P, cam.tPos, e); cam.tPos.y += Math.sin(Math.PI * e) * .5; pushOut(world, cam.tPos); cam.tLook.lerpVectors(g.L, cam.tLook, e); cam.tShift = g.S * (1 - e);
  if (e >= 1) f.glide = null;
  return g.F + (fov - g.F) * e;
}
function puttDodge(lie, P) {
  const h = holes[G.holeIdx], key = `${G.holeIdx}:${lie.x.toFixed(2)}:${lie.z.toFixed(2)}`;
  if (dodge.key === key) return dodge.ds;
  const [bx, bz] = h.basket, L = Math.hypot(bx - lie.x, bz - lie.z) || 1, d = [(bx - lie.x) / L, (bz - lie.z) / L], r = rightOf(d), cy = lie.y + 1.6;
  const trees = new Set([0, 12, 24, 36].flatMap(k => world.treesNear(bx + d[0] * k, bz + d[1] * k)));   // 3x3 cells of 12 m round each: 45 m past the pin
  let best = Infinity; dodge.ds = 0;
  for (let ds = P.nudge[0]; ds <= P.nudge[1] + 1e-3; ds += .05) {
    const cx = lie.x - d[0] * P.back - r[0] * (P.side + ds), cz = lie.z - d[1] * P.back - r[1] * (P.side + ds), D = Math.hypot(bx - cx, bz - cz), ux = (bx - cx) / D, uz = (bz - cz) / D;
    const wl = -Math.atan2(.3, D) - .004, wr = Math.atan2(.42, D) + .004, w0 = Math.atan2(h.basketY + 1.3 - cy, D), w1 = Math.atan2(h.basketY + 2.07 - cy, D);   // the flag flies right of the mast
    let cost = ds * ds * 3e-3;   // a 5 cm nudge is nearly free; the full 15 cm (the athlete ~5% nearer the pin) must clear a trunk's worth
    for (const t of trees) {
      const tx = t.x - cx, tz = t.z - cz, along = tx * ux + tz * uz; if (along < D + 1 || along > D + 45) continue;
      const a = Math.atan2(tz * ux - tx * uz, along), w = Math.atan2(t.r, along), ov = Math.min(wr, a + w) - Math.max(wl, a - w); if (ov <= 0) continue;
      const v = Math.min(w1, Math.atan2(t.y + t.h - cy, along)) - Math.max(w0, Math.atan2(t.y - cy, along));   // the trunk runs on up through the crown
      if (v > 0) cost += ov * w * v / (w1 - w0) * Math.exp((D - along) / 60);
    }
    if (cost < best - 1e-9) { best = cost; dodge.ds = ds; }
  }
  dodge.key = key; return dodge.ds;
}
function updateCamera(dt) {
  if (document.body.dataset.phase !== G.phase) document.body.dataset.phase = G.phase;
  frameInterface();
  const h = holes[G.holeIdx] || holes[0];
  let k = 5, fov = baseFov(); cam.tShift = 0;   // only a landscape putt's aimFrame slides the lens
  if (cam.mode === 'menu') {   // clubhouse: a low portrait of the athlete cut at mid-thigh (key art's crop: never at a joint), basket over his off-shoulder, woods closing the top
    const { d, r } = menuStage, t = performance.now() / 1000, p = hero.group.position, wide = camera.aspect > 1.2, S = wide ? MENU.wide : MENU.portrait, sway = Math.sin(t * 0.18) * 0.06;
    // wide: the athlete just left of centre in the view right of the panel (whatever its width), so he stands near the frame's middle; the axis swings left to put him there
    const right = wide ? (document.querySelector('#menu .panel')?.getBoundingClientRect().right || 0) / innerWidth : 0, sx = wide ? right + (1 - right) * S.x - .5 : S.x - .5;
    const yaw = -Math.atan(sx * 2 * Math.tan(S.fov * DEG / 2) * camera.aspect) + sway * .02, fx = d[0] * Math.cos(yaw) + r[0] * Math.sin(yaw), fz = d[1] * Math.cos(yaw) + r[1] * Math.sin(yaw);
    cam.tPos.set(p.x - d[0] * S.back - r[0] * sway, p.y + S.up, p.z - d[1] * S.back - r[1] * sway);
    cam.tLook.set(cam.tPos.x + fx * S.back * 2, 2 * (p.y + S.aim) - cam.tPos.y, cam.tPos.z + fz * S.back * 2); k = 4; fov = S.fov;   // the axis meets the athlete's S.aim height, so his framing holds on any slope; aimed twice as far so the lie-focused tufts gather round the basket, not the lens
    _v.set(p.x - cam.tPos.x, 0, p.z - cam.tPos.z).normalize(); scrim.position.set(p.x + _v.x * MENU.haze, p.y + 1.5, p.z + _v.z * MENU.haze); scrim.lookAt(cam.tPos.x, p.y + 1.5, cam.tPos.z); scrim.scale.set(16, 10, 1);   // the haze sheet, square to the lens, wider than any sway
  } else if (cam.mode === 'locker') {   // creator stage: orbit the avatar's front, slow sway
    const h0 = holes[0], t = performance.now() / 1000, d = [h0.basket[0] - h0.tee[0], h0.basket[1] - h0.tee[1]], L = Math.hypot(d[0], d[1]); d[0] /= L; d[1] /= L;
    const r = rightOf(d), p = hero.group.position, wide = camera.aspect > 1.2;
    const faceEdit=document.querySelector('.locker-tabs [aria-selected="true"]')?.dataset.category==='face';
    const hy = hero.headY || 1.39;   // frame whichever rig loaded: the athlete's face sits higher than the Mii's
    const ang = Math.sin(t * 0.18) * 0.04 - .10, dist = faceEdit ? Math.max(.95, hy * .62) : 3.25;
    const fx = d[0] * Math.cos(ang) + r[0] * Math.sin(ang), fz = d[1] * Math.cos(ang) + r[1] * Math.sin(ang);   // direction from hero to camera, swept around his front
    const side = wide ? (faceEdit ? .45 : 1.25) : 0;   // desktop: the panel sits on the left, so frame the hero right of centre
    cam.tPos.set(p.x + fx * dist + r[0] * side, p.y + (faceEdit ? hy + .03 : hy * .97), p.z + fz * dist + r[1] * side);
    cam.tLook.set(p.x + r[0] * side, p.y + (faceEdit ? hy - .01 : hy * .62), p.z + r[1] * side); k = 4;
  } else if (cam.mode === 'courses') {   // slow flyover of the whole course
    const t = performance.now() / 1000 * 0.06, cx = holes.reduce((a, h) => a + h.basket[0], 0) / holes.length, cz = holes.reduce((a, h) => a + h.basket[1], 0) / holes.length;
    const ox = cx + Math.cos(t) * 80, oz = cz + Math.sin(t) * 80;   // low and close: a higher orbit rose out of the sky dome and showed the world's edge
    cam.tPos.set(ox, Math.max(world.height(ox, oz), world.height(cx, cz)) + 30, oz); cam.tLook.set(cx, world.height(cx, cz), cz); k = 1.5;
  } else if (cam.mode === 'intro') {   // the hole flyover (introPath)
    fov = introPath(h, G.introT, cam.tPos, cam.tLook); k = 1e3;   // no smoothing: the eased path is the motion
  } else if (cam.mode === 'aim' || (cam.mode === 'result' && !G.flight && !cam.hold) || (cam.mode === 'flight' && G.flight?.lock)) {   // a putt keeps its aim frame locked from the stroke into the chains, as the broadcast holds it
    const p = curP(); if (!p) return;
    const d = aimDir(), lie = p.char.group.position;
    if (G.overview && cam.mode === 'aim') {
      const dist = Math.max(20, distToBasket(lie.x, lie.z));
      const mx = (lie.x + basketPos()[0]) / 2, mz = (lie.z + basketPos()[1]) / 2;
      cam.tPos.set(mx - d[0] * dist * 0.22, world.height(mx, mz) + Math.max(45, dist * 0.95), mz - d[1] * dist * 0.22); cam.tLook.set(mx, world.height(mx, mz), mz); k = 4;
    } else if (cam.mode === 'result') {
      // the reaction from in front of the athlete; when he holed out from inside 6.5 m the pin stands on that line, so the lens
      // swings 40° to the clearer side (QA on a phone: a tap-in's reaction framed him through the basket's chains and cage)
      const key = `${G.cur}|${lie.x.toFixed(2)}|${lie.z.toFixed(2)}`;
      if (cam.react?.key !== key) { const bd = distToBasket(lie.x, lie.z), swing = bd < 1.5 ? 1.2 : .7, me = curP();   // a tap-in stands at the basket: only a side view parts them
        // a side's score: the line to the athlete clear of trunks and props, and nobody else standing near it (QA: a partner a
        // metre off the lens filled half the reaction shot)
        const side = a => { const ux = d[0] * Math.cos(a) + rightOf(d)[0] * Math.sin(a), uz = d[1] * Math.cos(a) + rightOf(d)[1] * Math.sin(a), cx = lie.x + ux * 3.8, cz = lie.z + uz * 3.8;
          const crowd = G.players.some(q => { if (q === me) return false; const o = q.char.group.position, t = Math.max(0, Math.min(1, ((o.x - lie.x) * ux + (o.z - lie.z) * uz) / 3.8)); return Math.hypot(o.x - lie.x - ux * 3.8 * t, o.z - lie.z - uz * 3.8 * t) < .9 && t > .15; });
          // and no trunk or upright (a feather flag's sail reaches ~.5 m past its pole) between the lens and him inside the frame
          // (QA on a small phone: a holed putt's celebration played behind a CHAINS OPEN flag that filled half the frame)
          const lens = [...world.treesNear(cx, cz), ...uprights()].some(t => { const tx = t.x - cx, tz = t.z - cz, D = Math.hypot(tx, tz), ax = lie.x - cx, az = lie.z - cz, L = Math.hypot(ax, az);
            return D < L - .3 && Math.acos(Math.max(-1, Math.min(1, (tx * ax + tz * az) / (D * L || 1)))) - Math.asin(Math.min(1, (t.r + .5) / Math.max(D, t.r + .5))) < .4; });
          return clearFraction(world, lie.x, lie.y + 1.4, lie.z, cx, lie.y + 1.45, cz, .3, .15) - (crowd ? 1 : 0) - (lens ? .8 : 0); };
        const opts = bd < 6.5 ? [swing, -swing, swing * 1.4, -swing * 1.4, swing * .6, -swing * .6] : [0, .5, -.5, 1, -1];   // a long make keeps the straight-on view unless someone or something stands in it
        let best = opts[0], top = -Infinity; for (const a of opts) { const sc = side(a) - Math.abs(a) * .05; if (sc > top + .01) { top = sc; best = a; } }
        cam.react = { key, a: best }; }
      const r=rightOf(d), ca = Math.cos(cam.react.a), sa = Math.sin(cam.react.a), fx = d[0] * ca + r[0] * sa, fz = d[1] * ca + r[1] * sa;
      cam.tPos.set(lie.x+fx*3.8+r[0]*.7*ca,lie.y+1.45,lie.z+fz*3.8+r[1]*.7*ca);
      cam.tLook.set(lie.x,lie.y+(camera.aspect<1.2?.92:1.08),lie.z); k=5; fov=camera.aspect<1.2?54:38;   // wide: a raised fist (2.2 m) left the top of a 38° frame
    }
    else { fov = aimFrame(lie, d, G.throwType === 'putt', cam.tPos, cam.tLook);
      if (G.phase === 'aim') { const fx = cam.tLook.x - cam.tPos.x, fz = cam.tLook.z - cam.tPos.z, ax = lie.x - cam.tPos.x, az = lie.z - cam.tPos.z;   // where he stands in the frame the lens is heading for: pass & play's call never hops sides mid-ease
        UI.heroSide(.5 + .5 * (az * fx - ax * fz) / Math.max(.1, ax * fx + az * fz) / (Math.tan(fov * DEG / 2) * camera.aspect)); } }
  } else if (cam.mode === 'flight' || cam.mode === 'result') {
    if (G.flight?.pos) { fov = flightCam(G.flight, dt); k = 1e3; }
    else if (cam.hold) { cam.tPos.copy(cam.pos); cam.tLook.copy(cam.look); fov = cam.hold.fov; cam.tShift = cam.hold.shift; }
  }
  const a = cam.snap ? 1 : 1 - Math.exp(-k * dt); cam.snap = false;
  cam.pos.lerp(cam.tPos, a); cam.look.lerp(cam.tLook, a); cam.fov += (fov - cam.fov) * a; cam.shift += (cam.tShift - cam.shift) * a;
  if (!Number.isFinite(cam.pos.x + cam.pos.y + cam.pos.z + cam.look.x + cam.look.y + cam.look.z + cam.fov + cam.shift)) {   // one bad frame must not blind the camera forever: lerp never recovers from NaN
    if (Number.isFinite(cam.tPos.x + cam.tPos.y + cam.tPos.z + cam.tLook.x + cam.tLook.y + cam.tLook.z)) { cam.pos.copy(cam.tPos); cam.look.copy(cam.tLook); } else { cam.pos.set(0, 30, 0); cam.look.set(0, 0, 1); }
    cam.fov = Number.isFinite(fov) ? fov : baseFov(); cam.shift = 0;
  }
  const gy = world.height(cam.pos.x, cam.pos.z) + 0.7; if (cam.pos.y < gy) cam.pos.y = gy;
  camera.position.copy(cam.pos); camera.lookAt(cam.look);
  // A lie ring under the lens bows out: the thrower stands on his own, and from the putt camera 3 m behind him the unlit ring in his
  // colour filled the foot of a phone frame, under the swipe pad (polish r5). Past 9 m it shows in full, as the others' do.
  for (const q of G.players) if (q.marker.visible) q.marker.material.opacity = .8 * THREE.MathUtils.smoothstep(cam.pos.distanceTo(q.marker.position), 4, 9);
  if (Math.abs(camera.fov - cam.fov) > .01) { camera.fov = cam.fov; camera.updateProjectionMatrix(); }   // resize() resets fov by aspect; this re-applies the mode's lens every frame
  applyViewOffset();
  if (scrim.visible) snapBackdrop(); else if (backdrop.rt) { backdrop.rt.dispose(); backdrop.rt = null; }   // the snapshot's target lives only while the clubhouse shows
  // Target tag (ui.css #pin): the basket's distance on a hairline just over the flag while a hole is in play; it bows out as
  // the camera closes inside ~20 m, where the basket itself is the target. This frame's matrices, so it never trails the drone.
  if (/^(intro|aim|windup|release|flight)$/.test(G.phase)) { camera.updateMatrixWorld(); _v.set(h.basket[0], h.basketY + 2.3, h.basket[1]); const fade = THREE.MathUtils.smoothstep(_v.distanceTo(camera.position), 14, 22); _v.project(camera); UI.placePin((_v.x + 1) / 2 * innerWidth, (1 - _v.y) / 2 * innerHeight, _v.z < 1 ? fade : 0); }
  else UI.placePin(0, 0, 0);
  // The landing tag (DGM's "To Throw 61m") hangs under the reticle while a planned shot is aimed: down the line a landing short of
  // the pin sits just under it on screen, so a tag standing over the reticle ran into the pin's own tag. Off the frame it bows out.
  const sp = G.shotPreview;
  if (G.phase === 'aim' && preview.visible && sp?.guided && sp.rest) {
    camera.updateMatrixWorld(); _v.set(sp.rest[0], sp.rest[1] + .05, sp.rest[2]).project(camera);
    UI.placeLandTag((_v.x + 1) / 2 * innerWidth, (1 - _v.y) / 2 * innerHeight, _v.z < 1 && Math.abs(_v.x) < .92 && _v.y > -.72 && _v.y < .95, sp);
  } else UI.placeLandTag(0, 0, false);
}

// ---------- main loop ----------
let frameStamp = null, time = 0; const nearFocus = new THREE.Vector3();
const _gazeTarget = new THREE.Vector3();
// Open the game with ?fps=1 on a phone to read the real frame rate; the only way to certify the mobile targets.
const fpsTag = new URLSearchParams(location.search).has('fps') ? document.body.appendChild(Object.assign(document.createElement('div'), { style: 'position:fixed;left:8px;bottom:8px;z-index:99;padding:4px 8px;border-radius:8px;background:rgba(0,0,0,.6);color:#fff;font:600 12px/1.4 system-ui;pointer-events:none' })) : null;
let fpsNext = 0;
function loop(timestamp = performance.now()) {
  // rAF passes a timestamp; only the explicit boolean true denotes a background tick.
  const background = timestamp === true;
  if (!background) requestAnimationFrame(loop);
  if (document.hidden && !background) return;
  // Presentation timestamps stay evenly spaced when JS work before our callback varies.
  const now = background ? performance.now() : timestamp;
  const rawDt = frameStamp === null ? 0 : Math.max(0, now - frameStamp) / 1000;
  frameStamp = now;
  // A hidden host's timer fires about once a second: replay all of it in 50 ms steps, or its flights ran at a quarter speed and guests outran it.
  if (background) { for (let left = Math.min(rawDt, 3); left > 1e-4; left -= .05) frame(Math.min(.05, left), rawDt, true); return; }
  frame(Math.min(G.maxDt || .05, rawDt), rawDt, false);
}
function frame(dt, rawDt, background) {
  if ((contextLost && !G.net?.isHost) || G.syncing || G.phase === 'loading') return;
  time += dt; input.update(dt);
  // Ignore background/paused frames; resolution changes never alter simulation time.
  if(fpsTag&&performance.now()>fpsNext){fpsNext=performance.now()+500;fpsTag.textContent=`${Math.round(1/frameAverage)} fps · ${G.settings.quality==='low'?'Mobile':'Desktop'} · ${Math.round(renderer.getPixelRatio()*100)/100}x · ${innerWidth}×${innerHeight} · sound ${audioState()}${isMuted() ? ' (muted)' : ''}`;}
  // Require sustained pressure. Ignore shader hitches and defer buffer reallocations
  // until the stroke and chase have finished. Recovery needs several seconds of headroom.
  if (!background && rawDt > .004 && rawDt < .1 && !document.hidden) {
    frameAverage += (rawDt - frameAverage) * (1 - Math.exp(-rawDt / .55));
    const canResize = !forcedDpr && canResizeScene(G);
    const next = resolution.sample(rawDt, frameAverage, resolutionScale, canResize);
    if (next !== resolutionScale) { resolutionScale = next; resize(); }
  }
  if (!course) return;
  // the coach waits for the turn's toast: in pass & play its card covered most of "Ben's throw"
  coach.update(dt, { on: cam.mode === 'aim' && (G.phase === 'aim' || G.phase === 'windup') && !G.overview && playable() && !document.body.classList.contains('result-mode') && !$('toast').classList.contains('show'), throwType: G.throwType, windup: G.phase === 'windup' });
  if (G.phase === 'intro') { G.introT += dt; const D = introDur(holes[G.holeIdx]);
    $('holeTitle')?.classList.toggle('out', G.introT > D - INTRO_HOLD + .5);   // the title clears over the held basket
    if (G.introT > D || G.inbox.length) { if (background || contextLost) { nextTurn(); cam.snap = true; } else handBack = true; } }   // to the tee after this frame is drawn (draw()'s caller: the dissolve copies it)
  if (G.inbox.length && (G.phase === 'aim' || G.phase === 'awaitThrow') && G.mode === 'online') applyRemoteThrow(G.inbox.shift());
  if (G.nextRequested && G.phase === 'holeEnd') { G.nextRequested = null; advanceHole(); }
  if (G.tween) { const tw = G.tween; tw.t += dt; const u = Math.min(1, tw.t / tw.dur); tw.fn(tw.raw ? u : u * u * (3 - 2 * u)); if (u >= 1) { G.tween = null; tw.done?.(); } }
  // Bot and remote windups already have a time-based run-up tween.
  if (G.phase === 'windup' && !G.tween && !curP().isBot) {
    const c = curP().char, phase = c.getPhase() ?? 0;
    c.setPhase(THREE.MathUtils.lerp(phase, G.gesture.power * .5, 1 - Math.exp(-dt / .035)));
  }
  let flightDt = dt, released = null;
  if (G.pending && (G.phase === 'release' || G.phase === 'flight' || G.phase === 'result')) {
    G.releaseT += dt; const p = G.players[G.pending.pi];
    const P = G.pending, leadIn = P.leadIn || 0, T = leadIn + HIT_T;
    const ph = leadIn && G.releaseT < T ? P.startPhase + (.62 - P.startPhase) * hermite(G.releaseT / T, P.v0, P.v1) : releasePhase(G.releaseT - leadIn);   // the swipe's end runs on into the hit at its speed (doThrow)
    if (!P.fired && G.releaseT >= T) {
      // Sample the actual release key even when a frame straddles contact.
      flightDt = Math.min(dt, G.releaseT - T);
      p.char.setPhase(.62);
      p.char.update((p.animationDt || 0) + dt - flightDt);
      p.animationDt = 0;
      released = p;
      P.fired = true;
      launchNow();
    }
    p.char.setPhase(ph);
    if (ph >= 1) { G.pending = null; const session = G.sessionId; setTimeout(() => { if (G.sessionId === session && G.players.includes(p) && (p !== curP() || G.phase === 'flight')) { p.char.keepTravel?.(); p.char.setPhase(null); } }, G.lastParams?.throwType === 'putt' ? 0 : 350); }   // the athlete stays where the follow-through carried him; a putt's finish starts sinking at once (gltf-player PUTT_RELAX), as DGM's arm drops while the disc is still in the air
  }
  if (G.flight) updateFlight(flightDt);
  if (background || contextLost) return; // Keep host authority alive without drawing an unavailable canvas.
  // Preserve the live athlete's cadence. Stagger the gallery's skin and foot solves.
  for (let i = 0; i < G.players.length; ++i) {
    const p = G.players[i];
    p.animationDt = (p.animationDt || 0) + (released === p ? flightDt : dt);
    const near = p.char.group.position.distanceToSquared(camera.position) < 25 * 25;
    const rate = near ? (isMobile ? 30 : 60) : 15;
    const slot = Math.floor(time * rate + (i % 4) / 4);
    if (p !== curP() && p.char.getPhase() == null && p.animationSlot === slot) continue;
    p.animationSlot = slot;
    const b = world.basket, at = G.flight?.pos;
    if (b) p.char.lookAt?.(_gazeTarget.set(at ? at[0] : b.x, at ? at[1] : b.y + 1.35, at ? at[2] : b.z));
    p.char.update(p.animationDt); p.animationDt = 0;
  }
  updateFootBlobs();
  if (hero?.group.visible) { hero.update(dt); if (heroDisc) { heroDisc.visible = true; hero.group.getWorldDirection(_v2); holdDisc(hero, heroDisc, [_v2.x * .25, 1, _v2.z * .25], time * .3); } } else if (heroDisc) heroDisc.visible = false;
  const p = curP();
  if (p && (G.phase === 'aim' || G.phase === 'windup' || (G.phase === 'release' && G.pending && !G.pending.fired))) {
    const d = aimDir(); p.char.faceDir(d[0], d[1]);
    // disc in hand, oriented like the release
    const lat = G.phase === 'windup' ? G.gesture.lateral : 0;
    const shot = gestureParams(.5, lat);
    if (G.phase === 'release') Object.assign(shot, G.pending.sim?.params || G.pending.o);
    holdDisc(p.char, p.discMesh, launch(shot, world.basket).n, 0, G.throwType);
    updatePreview();
  }
  updateCamera(dt);
  if (preview.visible && aimChevrons.mesh.visible && G.phase === 'aim' && camera.aspect < 1.2) { const l = curP().lie, r = rightOf(aimDir()); if ((Math.sign((cam.tPos.x - l[0]) * r[0] + (cam.tPos.z - l[2]) * r[1]) || -1) !== aimChevrons.side) G.previewDirty = true; }   // the lens settled on the other side of him (a new lie's spot, a mirrored one by a trunk): the chevrons follow
  // Shadows follow what the camera shows: the disc in flight, the landing spot a miss holds on (the box used to snap back to
  // the thrower and a 70 m drive's landing lost its tree shadows), else the player. The near cascade (Desktop's crisp
  // shadows and sun flecks) stays where the throw began until the next turn: carried along at the disc's 25 m/s its
  // sharpness window and flecks slid across the turf ("the shadows move really fast"), and the far map alone holds still.
  const focus = G.flight?.pos ? _v2.set(G.flight.pos[0], G.flight.pos[1], G.flight.pos[2]) : G.phase === 'result' && cam.hold ? cam.look : p ? p.char.group.position : cam.look;
  if (!G.flight && G.phase !== 'result') nearFocus.copy(focus);
  course.update(dt, time, focus, camera.position, nearFocus, camera,
    G.phase === 'windup' || !!G.pending || !!G.tween,
    G.flight?.pos || (G.phase === 'result' && cam.hold) ? 0 :
      p && (G.phase === 'aim' || G.phase === 'windup') ? .96 : null);
  puffs.update(dt, camera, renderer); celebration.update(dt); windFx?.update(time, dt, world.wind, focus, camera, !G.flight && cam.mode === 'aim' && G.throwType === 'putt');   // held only over a putt: there the level lens puts a ribbon straight across the basket at flag height
  if (G.throwType !== 'putt') aimLine.advance(dt);   // a putt's line holds still (its direction is the basket)
  contactShadow.visible=!!G.flight?.pos;
  if(contactShadow.visible){const a=G.flight.pos,y=world.height(a[0],a[2]),h=Math.max(0,a[1]-y);contactShadow.position.set(a[0],y+.025,a[2]);contactShadow.scale.setScalar(.35+h*.07);contactShadow.material.opacity=Math.max(.05,.7-h*.06);}
  trail.update(camera, !!G.flight);
  draw();
  if (handBack) { handBack = false; if (G.phase === 'intro') { dissolve(); nextTurn(); cam.snap = true; } }   // the held basket dissolves into the tee
}
// One frame to the screen (Desktop's post chain, else the canvas), through the temporal resolve while the camera holds still.
// Not through the throw and the flight: the aim camera holds while the arm and the disc sweep across the turf, and the
// history's colour box let them leave a tinted streak behind (drive clip, release).
// Phones only: on Desktop the resolve's Gaussian softened a 4x-MSAA + FXAA frame that was already clean (blind build-vs-build
// check, r2: desktop crispness and look 0/4 against round 1, "softened all over like a blurry upscale"; phones won 3/4).
// A putt eases from the resolve into the live frame instead (temporal.js FADE): its locked lens snapped from soft to raw at the swipe.
function draw() { const still = taa.begin(renderer, camera, !post && !/^(windup|release|flight)$/.test(G.phase), G.throwType === 'putt'); if (post) post.render(still); else { renderer.render(scene, camera); if (still) taa.canvas(renderer); } taa.end(camera); }

// ---------- HUD / menu wiring ----------
function pickThrow(id) { if (G.phase !== 'aim') return; G.throwType = id; UI.selectThrow(id); if (id === 'putt' && discById(G.discId).cls !== 'putter') { const pd = puttDisc(G.bag); G.discId = pd; UI.selectDisc(pd); ensureDisc(curP(), pd); curP().discMesh.visible = true; } G.previewDirty = true; G.previewPower = null; sfx.click(); }
function pickDisc(id) { if (G.phase !== 'aim') return; G.discId = id; ensureDisc(curP(), id); curP().discMesh.visible = true; UI.selectDisc(id); G.previewDirty = true; G.previewPower = null; sfx.click(); }
UI.buildThrowButtons(pickThrow); UI.buildDiscChips(pickDisc, G.bag);
$('btnBag').onclick = () => { sfx.click(); playUI.openBag(G.bag, G.avatar.hand === 'left', bag => { G.bag = bag; saveBag(bag); UI.buildDiscChips(pickDisc, bag); }); };   // play: the bag screen (play-ui.js)
$('btnTarget').onclick = () => { if (G.phase === 'aim') { const l = curP().lie; G.aim.yaw = Math.atan2(basketPos()[1] - l[2], basketPos()[0] - l[0]); G.aim.pitch = 0; G.previewDirty = true; G.previewPower = null; G.planDirty = false; sfx.click(); } };
document.addEventListener('pointerdown', skipBeat);
$('btnOverview').onclick = () => { if (G.phase !== 'aim') return; G.overview = !G.overview; $('btnOverview').classList.toggle('on', G.overview); $('btnOverview').setAttribute('aria-pressed', String(G.overview)); sfx.click(); };
// Full screen: Android and iPad browsers can hand the game the whole screen (the button in the course tools). An iPhone's
// Safari cannot; it plays full screen only from the Home Screen, so the first turn on its side there says how, once.
{
  const root = document.documentElement, standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const canFull = !standalone && !!(root.requestFullscreen || root.webkitRequestFullscreen) && !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  const isFull = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  if (canFull) {
    $('btnFull').classList.remove('hidden');
    $('btnFull').onclick = () => { try { if (isFull()) (document.exitFullscreen || document.webkitExitFullscreen).call(document); else (root.requestFullscreen || root.webkitRequestFullscreen).call(root, { navigationUI: 'hide' })?.catch?.(() => {}); } catch { /* refused */ } sfx.click(); };
    for (const type of ['fullscreenchange', 'webkitfullscreenchange']) document.addEventListener(type, () => $('btnFull').setAttribute('aria-pressed', String(isFull())));
  } else if (!standalone && /iPhone|iPod/.test(navigator.userAgent)) {
    let told = false; try { told = sessionStorage.getItem('chains.fullTip') === '1'; } catch { /* private mode */ }
    addEventListener('resize', () => {
      if (told || innerWidth <= innerHeight || G.phase !== 'aim') return;   // not over the flyover: the HUD (and its toast) is hidden then
      told = true; try { sessionStorage.setItem('chains.fullTip', '1'); } catch { /* private mode */ }
      setTimeout(() => UI.toast('Want it full screen?', 'Safari: Share → Add to Home Screen, then play from the icon', 4200), 600);
    });
  }
}
$('btnMute').onclick = $('btnHubSound').onclick = e => { setMuted(!isMuted()); UI.setSoundMuted(isMuted()); saveLocal('chains.muted', isMuted() ? '1' : '0'); if (!isMuted()) sfx.click(); if (e.detail !== 0) e.currentTarget.blur(); };   // pointer clicks return to gameplay; keyboard activation keeps the button focused
// The mute choice persists; ?mute=1 starts silent for test browsers and simulators (it is not saved).
{ let m = new URLSearchParams(location.search).has('mute'); try { m ||= localStorage.getItem('chains.muted') === '1'; } catch { /* private mode */ } if (m) { setMuted(true); UI.setSoundMuted(true); } }
// Hosted: Huck Yeah serves Chains as its disc golf (huckyeah.vercel.app/discgolf/, opened with ?host=huckyeah). The clubhouse
// then wears the host's colours and offers the way back to its menu. The host is kept for the tab: invite links and reloads
// drop the query. `home` may name the host's menu on another of its origins (its GitHub Pages copy); anything else is ignored.
{
  const HOSTS = { huckyeah: { name: 'Huck Yeah', home: '../', origins: /^https:\/\/(huckyeah(-[a-z0-9-]+)?\.vercel\.app|thecromazone\.github\.io)$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/ } };
  const q = new URLSearchParams(location.search), keep = (k, v) => { try { if (v) sessionStorage.setItem(k, v); else v = sessionStorage.getItem(k); } catch { /* private mode */ } return v; };
  const id = keep('chains.host', q.get('host')) || (location.pathname.startsWith('/discgolf/') ? 'huckyeah' : null), host = HOSTS[id];
  if (host) {
    let home = new URL(host.home, location.href); try { const h = new URL(keep('chains.hostHome', q.get('home')) || ''); if (host.origins.test(h.origin)) home = h; } catch { /* no home given */ }
    const named = keep('chains.hostName', q.get('name')), name = /^[\p{L}\p{N} .'-]{1,24}$/u.test(named || '') ? named : host.name;   // the host's current brand
    document.documentElement.dataset.host = id;
    $('hostName').textContent = name; $('brandSmall').textContent = `${name} · disc golf`;
    $('hostHome').href = home.href; $('hostHome').classList.remove('hidden');
  }
}
$('btnMenu').onclick = async () => { if (!(await UI.confirmLeave())) return; const match = G.mode === 'async' ? G.matchId : null; toMenu(); if (match) matches.openMatch(match); };   // leaving an invite turn returns to its scorecard; the hole is not recorded
$('btnHelp').onclick = () => { UI.hide('menu'); UI.show('help'); $('btnCoachReplay').disabled = false; $('btnCoachReplay').lastElementChild.textContent = 'Replay the thumb tutorial'; };
$('btnCoachReplay').onclick = e => { coach.replay(); e.currentTarget.disabled = true; e.currentTarget.lastElementChild.textContent = 'It starts on your next throw'; sfx.click(); }; $('btnHelpClose').onclick = () => { UI.hide('help'); UI.show('menu'); };
$('btnScoreNext').onclick = () => { if (G.mode === 'online' && !G.net?.isHost) return; netSend({ t: 'next', sessionId: G.sessionId, holeIdx: G.holeIdx }); advanceHole(); };
$('btnScoreMenu').onclick = toMenu;
UI.seg('holesSeg', v => G.settings.holes = v); UI.seg('diffSeg', v => G.settings.difficulty = v);
// Turn order for Solo, Pass & play and new rooms (the clubhouse and the Pass & play sheet share it); remembered on this device.
function setOrder(v) { G.settings.order = safeOrder(v); saveLocal('chains.order', G.settings.order); UI.setSeg('orderSeg', G.settings.order); UI.setSeg('setupOrderSeg', G.settings.order); $('setupOrderHint').textContent = ORDER_COPY[G.settings.order][1]; }
try { G.settings.order = safeOrder(localStorage.getItem('chains.order')); } catch { /* private mode */ }
UI.seg('orderSeg', setOrder); UI.seg('setupOrderSeg', setOrder); setOrder(G.settings.order);
$('qualSeg').querySelector(`[data-v="${G.settings.quality}"]`)?.classList.add('on'); $('qualSeg').querySelector(`[data-v="${G.settings.quality === 'low' ? 'high' : 'low'}"]`)?.classList.remove('on');
let gfxSwitch = Promise.resolve();   // a graphics switch in flight: Play waits for it, and taps in a row apply in order
UI.seg('qualSeg', v => {
  G.settings.quality = v; saveLocal('chains.quality', v); updateHub();
  resize();
  gfxSwitch = gfxSwitch.then(async () => {
    if (G.settings.quality !== v) return;
    await loadModels(renderer, v);
    if (G.settings.quality !== v) return;
    await loadCourse(wantedCourse || G.courseId);
    makeHero();
    upgradeBodies();
  }).catch(error => {
    console.error('Graphics change failed', error);
    if (G.phase === 'menu') UI.menuError('Graphics could not load. Please try again.');
  });
});
// Mobile's full-detail bodies land after the first frame: rebuild the clubhouse athlete on them, and the round's athletes while the
// player lines up his own shot (otherwise at the next turn change)
function upgradeBodies() { fullBodies.then(async up => { while (warming) await warming; if (!up) return; if (hero?.group.visible) makeHero(); const p = curP(); if (p && G.phase === 'aim' && isMine(p) && !p.runUp) G.players.forEach(upgradeBody); }); }
for (const type of ['touchend', 'pointerup', 'click']) document.addEventListener(type, unlock, { capture: true, passive: true });   // audio.js: which gestures can start sound

const me = () => ({ name: G.avatar.name.trim() || 'You', avatar: G.avatar });
// ui: the career sheet and the settings sheet. Both open over the clubhouse; Settings also opens over a round (the tools menu),
// where it comes back to the HUD and reprints whatever is on it in the chosen units.
const career = createCareer({ stats, courses: COURSES, onBack: () => { career.close(); UI.show('menu'); }, onPlay: () => { career.close(); UI.show('menu'); $('btnSolo').click(); } });
$('btnCareer').onclick = () => { UI.hide('menu'); career.open(G.avatar.name.trim()); sfx.click(); };
const reprint = () => { updateHub(); const p = curP(), h = holes?.[G.holeIdx]; if (!p || !h || G.phase === 'menu') return; UI.setHud({ par: h.par, len: h.len, dist: p.lieDist, circle: p.lieDist <= 10, elev: h.basketY - p.lie[1] }); updateWindHud(); G.previewDirty = true; };
const settings = createSettings({
  units: reprint, volume: setVolume, coach: () => coach.replay(), reset: () => { stats.reset(); updateHub(); },
  muted: m => { setMuted(m); UI.setSoundMuted(m); saveLocal('chains.muted', m ? '1' : '0'); if (!m) sfx.click(); },
  hand: v => onAvatarChange('hand', v), motion: r => { reducedMotion = systemReducedMotion || r; },
  read: () => ({ muted: isMuted(), hand: G.avatar.hand, quality: G.settings.quality }),
  closed: () => { if (G.phase === 'menu') UI.show('menu'); },
});
$('btnSettings').onclick = () => { UI.hide('menu'); settings.open(false); sfx.click(); };
$('btnInSettings').onclick = () => settings.open(true);
$('btnSolo').onclick =() => G.phase === 'menu' && startGame({ mode: 'solo', holeCount: +G.settings.holes, order: G.settings.order, players: [me(), { name: BOT_NAMES[0], isBot: true, difficulty: G.settings.difficulty }, { name: BOT_NAMES[1], isBot: true, difficulty: G.settings.difficulty }] });

// courses + locker room
$('btnCourses').onclick = () => { UI.hide('menu'); UI.show('courses'); cam.mode = 'courses'; sfx.click(); UI.renderCourseCards(COURSES, LAYOUTS, G.courseId, chooseCourse, id => asset('courses', id), id => { const b = stats.data.courses[id]?.[G.settings.holes]?.best; return b == null ? '' : `Best ${b === 0 ? 'E' : b > 0 ? `+${b}` : `−${-b}`}`; }); };   // ui: the card's best for the holes picked

async function chooseCourse(id) {
  const prep = $('roundPrep');
  if (!prep.hidden || G.phase !== 'menu') return;
  const run = ++startRun;
  const active = () => run === startRun && G.phase === 'menu';
  document.activeElement?.blur?.();
  UI.menuError();
  sfx.click();
  const def = courseById(id);
  wantedCourse = def.id;
  prep.querySelector('small').textContent = 'Changing course';
  prep.querySelector('b').textContent = def.name;
  prep.hidden = false;
  try {
    await prepFrame();
    await gfxSwitch.catch(() => {});
    if (!active()) return;
    await loadCourse(def.id);
    if (!active()) return;
    UI.hide('courses');
    UI.show('menu');
    cam.mode = 'menu';
    updateCamera(10);
    await prepFrame();
  } catch (error) {
    if (!active()) return;
    console.error('Course setup failed', error);
    wantedCourse = G.courseId;
    UI.menuError('Course could not load. Select another course.');
  } finally {
    if (active()) prep.hidden = true;
  }
}
$('btnCoursesBack').onclick = () => { UI.hide('courses'); UI.show('menu'); cam.mode = 'menu'; };
let heroTimer = null;
const onAvatarChange = (k, v) => { G.avatar[k] = v; saveLocal('chains.avatar', G.avatar); updateHub(); if (k === 'name') return; if (['eyes','eyeColor','brows','nose','mouth','facialHair','glasses','shades'].includes(k)) { hero?.setFace?.(G.avatar); return; } clearTimeout(heroTimer); heroTimer = setTimeout(makeHero, 120); };
let lockerFrom = 'menu';   // the clubhouse, or a waiting room (which gets the new look when the locker closes)
const openLocker = (from = 'menu') => { lockerFrom = from; $('btnLockerDone').lastElementChild.textContent = from === 'online' ? 'Back to the room' : 'Ready to play'; UI.hide(from); UI.show('locker'); cam.mode = 'locker'; placeHero(); sfx.click(); UI.renderLocker(G.avatar, AVATAR_OPTIONS, onAvatarChange); };
$('btnLocker').onclick = () => openLocker('menu');
$('btnRoomLocker').onclick = () => { if (G.net && !G.net.locked && G.phase === 'menu') openLocker('online'); };
$('btnRandomAvatar').onclick = () => { G.avatar = randomAvatar(Math.random, { name: G.avatar.name }); saveLocal('chains.avatar', G.avatar); makeHero(); updateHub(); UI.renderLocker(G.avatar, AVATAR_OPTIONS, onAvatarChange); sfx.click(); };
$('btnLockerDone').onclick = () => {
  const back = lockerFrom === 'online' && G.net && G.phase === 'menu' ? 'online' : 'menu'; lockerFrom = 'menu';
  UI.hide('locker'); UI.show(back); cam.mode = 'menu'; placeHero(); sfx.click();
  if (back === 'online' && !G.net.locked) {   // wear the new look in the waiting room (and in the round it starts)
    if (G.net.isHost) { const host = G.lobby.find(p => p.host); if (host) { host.name = uniqueName(roomName(G.avatar.name, host.name), G.lobby.filter(p => p !== host).map(p => p.name)); host.avatar = { ...G.avatar, name: host.name }; } publishLobby(); }
    else G.net.toHost({ t: 'look', avatar: { ...G.avatar } });
  }
};

// pass & play setup
let setupPlayers = [];
function renderSetup() {
  $('playerList').innerHTML = '';
  setupPlayers.forEach((p, i) => {
    const row = document.createElement('div'); row.className = 'row';
    row.innerHTML = `<i class="dot" style="background:${COLORS[i % COLORS.length]};width:16px;height:16px"></i><input value="${UI.escapeText(p.name)}" maxlength="14" style="flex:1" aria-label="${p.isBot ? 'Bot' : 'Player'} ${i + 1} name"><span class="muted">${p.isBot ? 'bot' : 'player'}</span><button data-x="${i}">✕</button>`;
    row.querySelector('input').oninput = e => p.name = e.target.value;
    row.querySelector('button').onclick = () => { setupPlayers.splice(i, 1); renderSetup(); };
    $('playerList').appendChild(row);
  });
}
$('btnLocal').onclick = () => { setupPlayers = [{ name: 'Player 1' }, { name: 'Player 2' }]; renderSetup(); UI.hide('menu'); UI.show('setup'); };
$('btnAddHuman').onclick = () => { if (setupPlayers.length < MAX_PLAYERS) { setupPlayers.push({ name: `Player ${setupPlayers.length + 1}` }); renderSetup(); } };
$('btnAddBot').onclick = () => { if (setupPlayers.length < MAX_PLAYERS) { setupPlayers.push({ name: BOT_NAMES[setupPlayers.filter(p => p.isBot).length % BOT_NAMES.length], isBot: true, difficulty: G.settings.difficulty }); renderSetup(); } };
$('btnSetupBack').onclick = () => { UI.hide('setup'); UI.show('menu'); };
$('btnSetupStart').onclick = () => { if (!setupPlayers.length || G.phase !== 'menu') return; let mine = false; startGame({ mode: 'local', holeCount: +G.settings.holes, order: G.settings.order, players: setupPlayers.map(p => { const first = !p.isBot && !mine; if (first) mine = true; return { ...p, name: p.name.trim() || 'Player', avatar: first ? { ...G.avatar } : null, hand: p.isBot ? undefined : 'right' }; }) }); };   // a guest's random look never makes them silently left-handed

// online: the host validates commands, computes flight and owns membership.
const disconnectTimers = new Map();
let deferredNet = [];
function roundConfig() {
  return { mode: 'online', sessionId: G.sessionId, courseId: G.courseId, holeCount: G.holeCount, order: G.order,
    players: G.players.map(p => ({ name: p.name, color: p.color, isBot: p.isBot, difficulty: p.difficulty, peerId: p.peerId, avatar: p.appearance })) };
}
function snapshot() {
  return { config: roundConfig(), holeIdx: G.holeIdx, cur: G.cur, phase: G.phase, seq: G.shotSeq,
    players: G.players.map(p => ({ scores: [...p.scores], strokes: p.strokes, done: p.done, lie: [...p.lie], lieDist: p.lieDist })),
    flight: G.flight ? structuredClone({ ...G.flight, cam: null, glide: null }) : null, shot: G.remoteShot || null };   // the chase rig holds THREE vectors: a guest rebuilds its own (sent, they arrived as plain objects and flightCam threw every frame)
}
async function restoreRoom(s) {
  if (G.syncing || !s?.config || s.config.players.length > MAX_PLAYERS) return;
  G.syncing = true;
  G.net.locked = true;
  try {
    if (!(await startGame(s.config)) || !G.net) return;
    G.holeIdx = s.holeIdx; startHole();
    s.players.forEach((state, i) => Object.assign(G.players[i], state));
    G.shotSeq = s.seq; G.lastShotSeq = s.seq;
    if (s.cur >= 0 && s.cur < G.players.length && s.phase !== 'intro') {
      setupTurn(s.cur);
      if (s.flight) {
        G.flight = s.flight; G.phase = 'flight'; cam.mode = 'flight'; G.pending = null;
        const p = curP(); p.char.setThrow(s.flight.params.throwType); p.char.setPhase(1);
        ensureDisc(p, s.flight.params.discId); p.discMesh.visible = true; UI.setControlsEnabled(false); preview.visible = false; updateFlight(0);
      } else if (s.shot) applyRemoteThrow(s.shot);
      else if (s.phase === 'holeEnd') endHole();
      else if (s.phase === 'result' || curP().done) nextTurn();
    }
    UI.toast('Back in the round', 'Scores restored', 1500);
  } finally { G.syncing = false; const queue = deferredNet; deferredNet = []; queue.forEach(onNet); }
}
// ---------- waiting room ----------
// Everyone sees the round (course, holes, turn order) and who is in; guests ready up, the host starts. Starting before
// everyone is ready takes a second tap, so nobody gets pulled into a round mid-locker.
const isReady = p => !!(p.host || p.isBot || p.ready);
const myTag = () => G.net && !G.net.isHost ? tokenTag(G.net.token) : null;
const isMeInLobby = p => G.net?.isHost ? !!p.host : !!p.tag && p.tag === myTag();
// Jerseys as the round will dress them: everyone who skipped the locker wears the default red, so repeats get a free colour.
function lobbyColors(lobby) {
  const taken = new Set();
  return lobby.map((p, i) => { let c = safeColor(p.avatar?.jersey, '').toLowerCase(); if (!c || taken.has(c)) c = COLORS.find(k => !taken.has(k)) || COLORS[i % COLORS.length]; taken.add(c); return c; });
}
// The number in the trim colour, unless it would vanish on the shirt (white on yellow): then ink or white, whichever reads.
const lum = hex => { const v = parseInt(hex.slice(1), 16), c = x => { x /= 255; return x <= .04 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }; return .2126 * c(v >> 16) + .7152 * c(v >> 8 & 255) + .0722 * c(v & 255); };
const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + .05) / (y + .05); };
const numberInk = (fill, accent) => contrast(fill, accent) >= 2.2 ? accent : contrast(fill, '#12374e') > contrast(fill, '#ffffff') ? '#12374e' : '#ffffff';
const jerseySVG = (fill, accent, num) => `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M17 5 9 8 3 17l7 5 3-4v25h22V18l3 4 7-5-6-9-8-3c-1 3.6-3.6 5.6-7 5.6S18 8.6 17 5Z" fill="${fill}" stroke="#0c111426" stroke-width="1"/><path d="M17 5c1 3.6 3.6 5.6 7 5.6s6-2 7-5.6M3.6 16.2l6.6 4.6M44.4 16.2l-6.6 4.6" fill="none" stroke="${accent}" stroke-width="2.4" stroke-linecap="round"/><text x="24" y="36" text-anchor="middle" fill="${accent}">${num}</text></svg>`;
let seenCards = new Set(), readyBefore = new Set(), startArmed = 0, startArmTimer = null, roomShown = '';
function renderLobby() {
  const host = !!G.net?.isHost, room = G.room || safeRoom(null, COURSE_IDS), colors = lobbyColors(G.lobby);
  // the round card
  const def = courseById(room.courseId), li = COURSES.indexOf(def), [orderName, orderHint] = ORDER_COPY[room.order];
  if ($('roomCourseArt').dataset.course !== def.id) { const img = asset('courses', def.id); $('roomCourseArt').dataset.course = def.id; $('roomCourseArt').innerHTML = img ? `<img src="${img}" alt="">` : UI.courseMapSVG(def, LAYOUTS[li]); }
  $('roomCourseName').textContent = def.name; $('roomRoundSub').textContent = `${room.holes} holes · ${orderName}`; $('roomOrderHint').textContent = orderHint;
  $('roomRoundEyebrow').textContent = host ? 'Your round' : `${G.lobby.find(p => p.host)?.name || 'The host'}'s round`;
  const shown = JSON.stringify(room); if (roomShown && shown !== roomShown && !host) { const card = $('roomRound'); card.classList.remove('changed'); void card.offsetWidth; card.classList.add('changed'); }
  roomShown = shown;
  $('roomSettings').classList.toggle('hidden', !host);
  if (host) { $('roomCourse').value = room.courseId; UI.setSeg('roomHoles', room.holes); UI.setSeg('roomOrder', room.order); }
  // the roster: a jersey card per player, then open seats to fill out the grid (tapping one shares the invite)
  const list = $('lobbyList'), cards = [], now = new Set(), nowReady = new Set();
  G.lobby.forEach((p, i) => {
    const key = p.tag || (p.host ? 'host' : `bot:${p.name}`), look = p.avatar || randomAvatar(makeRng(strHash(p.name) + i * 97), { jersey: colors[i], name: p.name });
    const ready = isReady(p), me = isMeInLobby(p), card = document.createElement('li');
    now.add(key); if (ready) nowReady.add(key);
    card.className = ['wr-card', me && 'me', ready && 'ready', p.host && 'host', p.isBot && 'bot', p.disconnected && 'away', !seenCards.has(key) && 'new', ready && !p.host && !p.isBot && !readyBefore.has(key) && seenCards.has(key) && 'pop'].filter(Boolean).join(' ');
    const status = p.disconnected ? 'Reconnecting…' : p.host ? 'Host' : p.isBot ? 'Bot' : p.ready ? 'Ready' : 'Not ready';
    const num = Math.max(0, Math.min(99, Math.round(+look.number || 0)));
    card.innerHTML = `<span class="wr-jersey">${jerseySVG(colors[i], numberInk(colors[i], safeColor(look.accent, '#ffffff')), num)}${ready && !p.host ? `<i class="wr-badge">${icon('check')}</i>` : ''}</span><span class="wr-who"><b>${UI.escapeText(p.name)}</b><span class="wr-pill">${status}${me ? '<em>· you</em>' : ''}</span></span>`;
    if (host && p.isBot && !G.net.locked) {
      const x = document.createElement('button'); x.className = 'wr-x'; x.type = 'button'; x.textContent = '✕'; x.setAttribute('aria-label', `Remove ${p.name}`);
      x.onclick = () => { const at = G.lobby.indexOf(p); if (at >= 0 && !G.net?.locked) { G.lobby.splice(at, 1); publishLobby(); sfx.click(); } };
      card.append(x);
    }
    cards.push(card);
  });
  let seats = Math.min(MAX_PLAYERS, Math.max(4, G.lobby.length + 1)); seats = Math.min(MAX_PLAYERS, seats + seats % 2);   // two to a row
  for (let k = G.lobby.length; k < seats; k++) {
    const open = document.createElement('li'); open.className = 'wr-card wr-open';
    open.innerHTML = `<button type="button" class="wr-invite"><span data-icon="share">${icon('share')}</span><span>Open seat</span></button>`;
    open.querySelector('button').onclick = shareRoom; cards.push(open);
  }
  list.replaceChildren(...cards); seenCards = now; readyBefore = nowReady;
  // counts, the guest's ready button, the host's start button
  const waiting = G.lobby.filter(p => !isReady(p)), mine = G.lobby.find(isMeInLobby), locked = !!G.net?.locked;
  $('roomStatus').textContent = `${G.lobby.length} of ${MAX_PLAYERS} · ${waiting.length ? `${waiting.length} not ready` : 'all ready'}`;
  $('roomStatus').classList.toggle('all', !waiting.length);
  $('hostControls').classList.toggle('hidden', !host); $('btnReady').classList.toggle('hidden', host);
  if (!host) {
    const on = !!mine?.ready, hostName = G.lobby.find(p => p.host)?.name || 'the host';
    $('btnReady').classList.toggle('on-ready', on); $('btnReady').setAttribute('aria-pressed', String(on)); $('btnReady').disabled = !mine || locked;
    $('readyLabel').textContent = on ? 'Ready!' : "I'm ready";
    $('readySub').textContent = locked ? 'Starting…' : on ? `Waiting for ${hostName} to start · tap to undo` : 'Tap when you’re set to play';
  }
  $('btnLobbyBot').disabled = G.lobby.length >= MAX_PLAYERS || locked;
  const armed = waiting.length && performance.now() - startArmed < 3000;
  $('btnLobbyStart').disabled = G.lobby.length === 0 || locked;
  $('btnLobbyStart').classList.toggle('armed', !!armed); $('btnLobbyStart').classList.toggle('waiting', !!waiting.length && !armed);
  $('startLabel').textContent = armed ? 'Tap again to start' : waiting.length ? 'Start anyway' : 'Start round';
  $('startSub').textContent = armed ? `${waiting.length} not ready: ${waiting.map(p => p.name).join(', ')}` : waiting.length ? `Waiting on ${waiting.length === 1 ? waiting[0].name : `${waiting.length} players`}` : `${G.lobby.length} ${G.lobby.length === 1 ? 'player' : 'players'} · ${room.holes} holes`;
}
const publishLobby = () => { renderLobby(); G.net?.broadcast({ t: 'lobby', players: lobbyPublic(G.lobby), code: G.net.code, room: G.room }); };
function rejectGuest(id, reason) { G.net.send(id, { t: 'rejected', reason }); G.net.disconnect(id); }
let turnCheck = null;
// A request for a turn this guest has already thrown: the one the host took (its stroke still in flight), or an earlier one. The
// relay sends frames queued while a phone was locked once it is back, and a request the host was slow to see arrives after the
// guest, handed its turn back, threw again. A guest still waiting on such a turn resyncs on its own (watchConfirm, turn markers).
const playedTurn = (m, from) => { if (m.turn === G.thrownTurn) return true; const [s, h, c, k] = String(m.turn).split(':'), p = G.players[+c]; return s === G.sessionId && p?.peerId === from && (+h < G.holeIdx || (+h === G.holeIdx && +k < p.strokes)); };
function roomGone(title, sub) { if (!G.net || G.net.isHost) return; toMenu(); UI.toast(title, sub, 4000); }
addEventListener('pagehide', () => { if (G.net?.isHost) try { G.net.broadcast({ t: 'closed' }); } catch { /* best effort */ } });
function onNet(ev) {
  if (!G.net) return;
  if (G.syncing && ev.type === 'msg') { deferredNet.push(ev); return; }
  if (ev.type === 'join' && G.net.isHost) {
    if (ev.version !== PROTOCOL_VERSION) return rejectGuest(ev.id, 'Reload the game to use the current room version.');
    if (typeof ev.token !== 'string' || ev.token.length > 64) return rejectGuest(ev.id, 'Invalid player session. Please reload.');
    const returning = G.lobby.find(p => p.token === ev.token);
    if (returning) {
      const oldId = returning.peerId, pi = G.lobby.indexOf(returning);
      clearTimeout(disconnectTimers.get(ev.token)); disconnectTimers.delete(ev.token);
      returning.peerId = ev.id; returning.disconnected = false; returning.isBot = false;
      if (G.net.locked && G.players[pi]) {
        const p = G.players[pi]; p.peerId = ev.id; p.isBot = false;
        if (curP() === p && G.phase === 'windup' && G.tween && !G.remoteShot) { G.tween = null; G.pending = null; setupTurn(pi); }
        else if (curP() === p && G.phase === 'aim') setupTurn(pi);
        G.net.broadcast({ t: 'rejoin', pi, peerId: ev.id });
        G.net.send(ev.id, { t: 'snapshot', state: snapshot() });
      }
      if (oldId !== ev.id) G.net.disconnect(oldId);
      publishLobby(); return;
    }
    if (G.net.locked) return rejectGuest(ev.id, 'This round has started, and the room stays closed to new players. Ask the host to make a new room for the next round.');
    if (G.lobby.length >= MAX_PLAYERS) return rejectGuest(ev.id, `This room is full (${MAX_PLAYERS} players).`);
    G.lobby.push({ name: uniqueName(roomName(ev.name, 'Guest'), G.lobby.map(p => p.name)), peerId: ev.id, avatar: sanitizeAvatar(ev.avatar), token: ev.token }); publishLobby(); sfx.click();
  } else if (ev.type === 'leave') {
    if (G.net.isHost) {
      const li = G.lobby.findIndex(p => p.peerId === ev.id); if (li < 0) return;
      const member = G.lobby[li];
      // In the lobby too: a guest who steps out to text the code (a suspended page) for 25 s was dropped at once, and if the host
      // started meanwhile it came back to "This round has started". Its place is held; still gone after 30 s, it is let go.
      member.disconnected = true; publishLobby();
      UI.toast(`${member.name} disconnected`, 'Holding their place for 30 seconds', 2500);
      const room = G.net;
      clearTimeout(disconnectTimers.get(member.token));
      disconnectTimers.set(member.token, setTimeout(() => {
        disconnectTimers.delete(member.token); if (G.net !== room || !member.disconnected) return;
        const li = G.lobby.indexOf(member); if (li < 0) return;
        if (!G.net.locked) { G.lobby.splice(li, 1); publishLobby(); return; }
        const p = G.players[li]; if (!p) return;
        p.isBot = true; p.peerId = null; p.difficulty = 'medium'; member.isBot = true;
        G.net.broadcast({ t: 'botify', pi: li });
        UI.toast(`${p.name} is away`, 'A bot keeps the round moving', 2500);
        if (curP() === p && G.phase === 'aim') botTurn(p);
      }, 30000));
    } else { UI.waiting('Reconnecting to the host…'); UI.setControlsEnabled(false); input.cancel(); }
  } else if (ev.type === 'reconnected') {
    UI.waiting(null);   // the host answers a rejoin with the lobby or a snapshot on its own: asking again rebuilt the round twice
  } else if (ev.type === 'lost') {
    roomGone('Lost the connection to the host', 'The room has closed. Start a new room or an invite match.');
  } else if (ev.type === 'msg') {
    const m = ev.data; if (!m || typeof m.t !== 'string') return;
    if (G.net.isHost) {
      if (m.t === 'bye') {   // a guest left the lobby on purpose: free its place now (a dropped one is held for 30 s)
        const member = G.lobby.find(p => p.peerId === ev.from);
        if (member && !G.net.locked) { clearTimeout(disconnectTimers.get(member.token)); disconnectTimers.delete(member.token); G.lobby.splice(G.lobby.indexOf(member), 1); publishLobby(); }
        return;
      }
      if (m.t === 'ready' || m.t === 'look') {   // waiting room: a guest readies up or changes its look in the locker
        const member = G.lobby.find(p => p.peerId === ev.from && !p.host);
        if (!member || G.net.locked) return;
        if (m.t === 'ready') { const was = !!member.ready; member.ready = m.ready === true; if (member.ready && !was) sfx.click(); }
        else {
          const look = sanitizeAvatar(m.avatar); if (!look) return;
          if (look.name && look.name !== member.name) member.name = uniqueName(roomName(look.name, member.name), G.lobby.filter(p => p !== member).map(p => p.name));   // renamed in the locker
          member.avatar = { ...look, name: member.name };
        }
        publishLobby(); return;
      }
      if (m.t === 'sync-request') { G.net.send(ev.from, G.net.locked ? { t: 'snapshot', state: snapshot() } : { t: 'lobby', players: lobbyPublic(G.lobby), code: G.net.code, room: G.room }); return; }
      // Guests send input only: never accept a client's trajectory, result, next-hole or lobby message.
      if (m.t === 'throw-request') {
        if (playedTurn(m, ev.from)) return;   // a late copy of a throw that already counted: denying it sent the guest's phone through a resync mid-flight
        if (G.phase !== 'aim' || !validateThrowRequest(m, G, ev.from)) { G.net.send(ev.from, { t: 'throw-denied', reason: 'Waiting for your turn. Syncing the scorecard…' }); return; }
        const p = curP(), q = m.params, d = q.dir;
        const params = { throwType: q.throwType, discId: q.discId, power: q.power, hyzer: q.hyzer, yawOffset: q.yawOffset, launchOffset: q.launchOffset,
          dir: [...d], pos: releasePos(world, p.lie, d), lefty: p.appearance?.hand === 'left' };
        const sim = runSim(params), seq = ++G.shotSeq;
        const shot = { t: 'throw', sessionId: G.sessionId, turn: m.turn, seq, pi: G.cur, params, ...sim };
        G.lastShotSeq = seq; G.thrownTurn = m.turn; G.net.broadcast(shot); applyRemoteThrow(shot);
      }
      return;
    }
    if (ev.from !== `chains-dg-${G.net.code}`) return;
    if (m.t === 'lobby') { G.lobby = Array.isArray(m.players) ? m.players.slice(0, MAX_PLAYERS) : []; G.room = safeRoom(m.room, COURSE_IDS); $('roomCode').textContent = m.code; renderLobby(); }
    else if (m.t === 'start') { G.net.locked = true; G.syncing = true; startGame(m.config).finally(() => { G.syncing = false; const queue = deferredNet; deferredNet = []; queue.forEach(onNet); }); }
    else if (m.t === 'snapshot') restoreRoom(m.state);
    else if (m.t === 'throw' && m.sessionId === G.sessionId && Number.isInteger(m.seq) && m.seq > G.lastShotSeq) { G.lastShotSeq = m.seq; G.inbox.push(m); }
    else if (m.t === 'next' && m.sessionId === G.sessionId && m.holeIdx === G.holeIdx) { if (G.phase === 'holeEnd') advanceHole(); else G.nextRequested = m; }
    else if (m.t === 'botify' && G.players[m.pi]) { const p = G.players[m.pi]; p.isBot = true; p.peerId = null; UI.toast(`${p.name} is away`, 'A bot keeps the round moving', 2000); }
    else if (m.t === 'rejoin' && G.players[m.pi]) { G.players[m.pi].isBot = false; G.players[m.pi].peerId = m.peerId; }
    else if (m.t === 'throw-denied') { UI.toast('Round synchronizing', m.reason, 2000); G.net.toHost({ t: 'sync-request' }); }
    else if (m.t === 'rejected') { const reason = m.reason; G.net.close(); G.net = null; leaveRoomView(); UI.onlineError(reason); roomMark(null); }
    else if (m.t === 'closed') roomGone('The host left', 'The room has closed. Start a new room or an invite match.');
    else if (m.t === 'turn') {   // the host's turn marker: a guest still on an older turn (a lost shot) resyncs instead of waiting forever
      clearTimeout(turnCheck);
      if (m.sessionId === G.sessionId && m.turn !== turnKey(G) && G.phase !== 'flight' && G.phase !== 'release' && G.phase !== 'result') turnCheck = setTimeout(() => { if (G.net && m.turn !== turnKey(G) && !G.inbox.length && ['aim', 'awaitThrow', 'windup'].includes(G.phase)) G.net.toHost({ t: 'sync-request' }); }, 2000);
    }
  } else if (ev.type === 'error') {
    if (ev.err?.type === 'network' || ev.err?.type === 'server-error') UI.onlineError('The room service is reconnecting. Please keep this page open.');
  }
}
// An invite link (?room=CODE) opens straight onto Join: the big Create button had invited friends opening empty rooms of their own.
const setInvited = code => {
  $('online').classList.toggle('invited', !!code); UI[code ? 'show' : 'hide']('inviteNote'); UI[code ? 'show' : 'hide']('btnHostInstead');
  $('onlineTitle').textContent = code ? `Join room ${code}` : 'Online room'; if (code) $('joinCode').value = code;
};
const openLive = (invite = '') => { UI.hide('menu'); UI.show('online'); leaveRoomView(); $('onlineName').value ||= roomName(G.avatar.name, ''); setInvited(invite); };
// The online panel turns into the waiting room once a room exists, and back into the create/join choice when it is gone.
function enterRoomView() { seenCards = new Set(); readyBefore = new Set(); roomShown = ''; startArmed = 0; $('online').classList.add('in-room'); $('onlineTitle').textContent = 'Waiting room'; UI.hide('onlineChoice'); UI.show('lobby'); renderLobby(); }
function adoptName(name) { if (name && name !== G.avatar.name) { G.avatar.name = name; saveLocal('chains.avatar', G.avatar); updateHub(); } }
function leaveRoomView() { $('online').classList.remove('in-room'); UI.hide('lobby'); UI.show('onlineChoice'); G.room = null; setInvited(''); }
// A guest's room stays in the address bar (?room=CODE) and the tab remembers being in it: a reload, or iOS bringing back a tab it had
// put away, reopened the clubhouse (or a Join to tap) while the host held the seat for 30 s. Now it joins again by itself.
const inRoom = () => { try { return sessionStorage.getItem('chains.inRoom') || ''; } catch { return ''; } };
function roomMark(code) {
  try { if (code) sessionStorage.setItem('chains.inRoom', code); else sessionStorage.removeItem('chains.inRoom'); } catch { /* private mode: no rejoin */ }
  const u = new URL(location.href); if (code) u.searchParams.set('room', code); else u.searchParams.delete('room');   // left: a reload is the clubhouse again
  if (u.href !== location.href) history.replaceState(null, '', u.pathname + u.search + u.hash);
}
$('btnHostInstead').onclick = () => { setInvited(''); $('joinCode').value = ''; };
$('onlineName').addEventListener('focus', e => { if (['You', 'Player'].includes(e.target.value)) e.target.select(); });   // the default name is a placeholder: typing replaces it
// Invite matches (src/match.js): turn-based, over plain HTTPS, so phones on any network can play together.
const matches = createMatches({
  hideMenus: () => { for (const id of ['menu', 'online', 'setup', 'courses', 'help', 'score']) UI.hide(id); },
  showMenu: () => UI.show('menu'), openLive, me, toast: UI.toast, buzz, inRound: () => G.phase !== 'menu',
  course: () => { const c = courseById(G.courseId); return { id: c.id, name: c.name }; },
  holes: () => +G.settings.holes,
  pars: id => LAYOUTS[Math.max(0, COURSES.findIndex(c => c.id === id))].map(h => h.par),
  startTurn: ({ matchId, courseId, holeCount, hole }) => startGame({ mode: 'async', matchId, courseId, holeCount, startHole: hole, players: [{ ...me(), hand: G.avatar.hand }] }),
});
$('btnOnline').onclick = () => { sfx.click(); matches.open(); };
$('btnOnlineBack').onclick = () => { G.net?.close(); G.net = null; UI.hide('online'); UI.show('menu'); };
$('btnLeave').onclick = toMenu;
$('btnCreate').onclick = async () => {
  const typed = roomName($('onlineName').value, ''), name = typed || 'Host'; UI.onlineError(); UI.setConnecting('btnCreate', true); $('btnJoin').disabled = true;
  try {
    G.net?.close(); G.net = createNet();
    const room = G.net, code = await room.host(name, onNet); if (G.net !== room) return;
    adoptName(typed); G.lobby = [{ name, peerId: room.id(), host: true, avatar: { ...G.avatar, name } }]; $('roomCode').textContent = code;
    G.room = { courseId: COURSE_IDS.includes(G.courseId) ? G.courseId : COURSE_IDS[0], holes: +G.settings.holes === 3 ? 3 : 9, order: safeOrder(G.settings.order) };
    enterRoomView();
  } catch (e) { UI.onlineError('Could not create a room: ' + (e.message || e)); G.net?.close(); G.net = null; }
  finally { UI.setConnecting('btnCreate', false); $('btnJoin').disabled = false; }
};
$('btnJoin').onclick = async () => {
  const typed = roomName($('onlineName').value, ''), name = typed || 'Guest', code = $('joinCode').value.trim().toUpperCase(); UI.onlineError();
  if (!/^[A-Z2-9]{4}$/.test(code)) { UI.onlineError('Enter the four-character room code.'); $('joinCode').focus(); return; }
  UI.setConnecting('btnJoin', true); $('btnCreate').disabled = true;
  // A network that blocks a direct link (cellular, strict Wi-Fi) costs a 10 s try before the relay takes over. Past 4 s, say what is
  // happening, or "Connecting…" looks stuck and people reload.
  let note = 'Still connecting… on cellular this can take about 10 seconds.', late = false;
  const slow = setTimeout(() => { late = true; UI.onlineNote(note); }, 4000);
  try {
    G.net?.close(); G.net = createNet(); G.lobby = [];
    const room = G.net; room.onStatus = s => { if (s === 'relay') { note = 'Switching to the backup connection…'; if (late) UI.onlineNote(note); } };
    await room.join(code, name, onNet, { ...G.avatar, name }); room.onStatus = null; if (G.net !== room) return;
    adoptName(typed); $('roomCode').textContent = code; enterRoomView(); roomMark(code);
  } catch (e) { UI.onlineError('Could not join: ' + (e.message || e)); G.net?.close(); G.net = null; try { sessionStorage.removeItem('chains.inRoom'); } catch {} }   // the link stays for a manual retry; no rejoin by itself
  finally { clearTimeout(slow); UI.onlineNote(); UI.setConnecting('btnJoin', false); $('btnCreate').disabled = false; }
};
$('btnLobbyBot').onclick = () => { if (G.lobby.length < MAX_PLAYERS && !G.net.locked) { G.lobby.push({ name: uniqueName(BOT_NAMES[G.lobby.filter(p => p.isBot).length % BOT_NAMES.length], G.lobby.map(p => p.name)), isBot: true }); publishLobby(); sfx.click(); } };
$('btnReady').onclick = () => {
  const mine = G.lobby.find(isMeInLobby); if (!G.net || G.net.isHost || G.net.locked || !mine) return;
  mine.ready = !mine.ready; renderLobby(); G.net.toHost({ t: 'ready', ready: mine.ready }); sfx.click(); if (mine.ready) buzz(20);
};
// The host's round settings: shown to everyone on the round card, changed only here.
$('roomCourse').innerHTML = COURSES.map(c => `<option value="${c.id}">${UI.escapeText(c.name)}</option>`).join('');
$('roomCourse').onchange = e => { if (!G.net?.isHost || G.net.locked || !G.room) return; G.room.courseId = safeRoom({ ...G.room, courseId: e.target.value }, COURSE_IDS).courseId; publishLobby(); };
UI.seg('roomHoles', v => { if (!G.net?.isHost || G.net.locked || !G.room) return; G.room.holes = +v === 3 ? 3 : 9; G.settings.holes = String(G.room.holes); UI.setSeg('holesSeg', G.settings.holes); publishLobby(); });
UI.seg('roomOrder', v => { if (!G.net?.isHost || G.net.locked || !G.room) return; G.room.order = safeOrder(v); setOrder(G.room.order); publishLobby(); });
$('btnLobbyStart').onclick = () => {
  if (!G.net?.isHost || G.net.locked || !G.lobby.length || !G.room) return;
  // not everyone is ready: the first tap only arms the button and names who is still getting set
  if (G.lobby.some(p => !isReady(p)) && performance.now() - startArmed > 3000) { startArmed = performance.now(); renderLobby(); clearTimeout(startArmTimer); startArmTimer = setTimeout(renderLobby, 3050); return; }
  startArmed = 0; clearTimeout(startArmTimer);
  G.net.locked = true; renderLobby();
  const colors = lobbyColors(G.lobby), room = G.room;
  const config = { mode: 'online', sessionId: crypto.randomUUID(), courseId: room.courseId, holeCount: room.holes, order: room.order,
    players: G.lobby.map((p, i) => ({ name: safeName(p.name), isBot: !!p.isBot, difficulty: G.settings.difficulty, peerId: p.peerId || null, avatar: p.avatar || null, color: colors[i] })) };
  G.net.broadcast({ t: 'start', config }); startGame(config);
};
// Phones open the share sheet (Messages, WhatsApp…) with the link; desktops copy it. Either way the code stays on screen.
const shareSheet = isMobile && !!navigator.share;
$('shareRoomLabel').textContent = shareSheet ? 'Invite' : 'Copy link';
async function shareRoom() {
  if (!G.net) return;
  const url = new URL(location.href); url.search = ''; url.searchParams.set('room', G.net.code); url.hash = '';
  if (shareSheet) {
    try { await navigator.share({ title: 'Chains — Disc Golf', text: `Join my disc golf room in Chains — code ${G.net.code}`, url: url.href }); return; }
    catch (e) { if (e?.name === 'AbortError') return; }   // dismissed the sheet: nothing to do
  }
  try { await navigator.clipboard.writeText(url.href); $('shareRoomLabel').textContent = 'Link copied'; UI.toast('Invite link copied', 'Paste it to your friends', 1600); }
  catch { UI.toast('Room code ' + G.net.code, url.href, 4000); }
}
$('btnShareRoom').onclick = shareRoom;

// ---------- boot ----------
const playable = () => curP() && !curP().isBot && isMine(curP()) && !G.syncing && !contextLost && !document.querySelector('dialog[open]') && (G.mode !== 'online' || G.net?.isHost || G.net?.conns.size > 0);
const input = setupInput({ sceneEl: canvas, padEl: $('pad'), getThrow: () => G.throwType, onAim, onGesture,
  canAim: () => playable() && (G.phase === 'aim' || G.phase === 'windup'), canThrow: () => playable() && ['aim','windup'].includes(G.phase), onTrace: UI.gestureTrace,
  onShortcut(code) {
    unlock();
    if (code.startsWith('Digit')) { const id = G.bag[+code.slice(-1) - 1]; if (id) pickDisc(id); }
    else if (code === 'KeyQ' || code === 'KeyE') { const types = Object.keys(THROWS), i = types.indexOf(G.throwType); pickThrow(types[(i + (code === 'KeyQ' ? -1 : 1) + types.length) % types.length]); }
    else $({ KeyT: 'btnTarget', KeyO: 'btnOverview', KeyM: 'btnMute' }[code])?.click();
  }
});
const coach = createCoach({ hud: $('hud'), pad: $('pad') });
document.addEventListener('keydown', unlock, { capture: true });
for (const type of ['gesturestart', 'gesturechange']) document.addEventListener(type, e => e.preventDefault(), { passive: false });   // iOS Safari: a stray two-finger pinch would zoom the whole game
let contextLost = false;
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); contextLost = true; input.cancel(); document.body.classList.add('gfx-lost'); });   // ui.css shows 'Restoring graphics…' over any screen
canvas.addEventListener('webglcontextrestored', () => { contextLost = false; resize(); G.previewDirty = true; document.body.classList.remove('gfx-lost'); });
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => { frameStamp = performance.now(); resolution.restart(); if (document.hidden) { hiddenAt = Date.now(); return; } resize(); if (G.mode === 'online' && !G.net?.isHost && Date.now() - hiddenAt > 8000) G.net?.toHost({ t: 'sync-request' }); });   // a glance away no longer rebuilds the whole round
setInterval(() => { if (document.hidden && G.mode === 'online' && G.net?.isHost) loop(true); }, 100);
window.chainsStarted = true;   // every module evaluated: index.html's watch for a module that threw while loading stands down
setTimeout(async () => {
  try {
  await loadManifest();
  await loadModels(renderer, G.settings.quality);
  await loadCourse(G.courseId);
  makeHero(); updateHub(); updateCamera(10); cam.pos.copy(cam.tPos); cam.look.copy(cam.tLook);
  const status = document.querySelector('#loading .muted');
  if (status) status.textContent = 'Lighting the course…';
  // Use the shader wait and spare menu time to prepare the other body.
  // Never hold the first menu frame or an in-progress round for this.
  fullBodies.then(() => warmPlayerSkinning(
    ['golfer', 'golfer_f', 'golfer_lod', 'golfer_f_lod'].map(model),
    () => G.phase === 'menu',
  ));
  await Promise.all([warmShaders(1800), assetsIdle(4000)]);
  UI.hide('loading'); try { sessionStorage.removeItem('chains.bootRetry'); } catch { /* private mode */ }   // booted: the next failure gets its own automatic reload (index.html)
  loop(); upgradeBodies();   // after the warm-up: rebuilding the hero while compileAsync polls its materials threw and stalled boot 6 s
  window.__chains = { G, renderer, scene, camera, course, world, holes, cam, AIM, input, coach, stats, career, settings, get hero() { return hero; }, get post() { return post; }, puffs, get windFx() { return windFx; }, renderFrame: draw, taa, performance: () => ({ frameMs: frameAverage * 1000, resolutionScale, postEnabled: !!post, ratio: renderer.getPixelRatio() }), startGame, nextTurn, doThrow, runSim, RUNUP, resolveThrow, flightPlan, setupTurn, loadCourse, makeHero, THREE, aimSpot, AIM_SPOTS, aimSpotFor };
  const params = new URLSearchParams(location.search || location.hash.replace(/^#/, '?')), invite = (params.get('room') || '').toUpperCase(); if (/^[A-Z2-9]{4}$/.test(invite)) { const back = inRoom() === invite; openLive(invite); if (back) { $('onlineTitle').textContent = `Back to room ${invite}`; UI.hide('inviteNote'); $('btnJoin').click(); } }   // a reload mid-room: straight back in, not "type your name, then tap Join"
  else { matches.boot(); if (params.get('friends') === '1' && !matches.isOpen()) matches.open(); }   // ?friends=1: a host's "play online" lands on Friends
  if (['host', 'name', 'home', 'friends'].some(k => params.has(k))) { const u = new URL(location.href); for (const k of ['host', 'name', 'home', 'friends']) u.searchParams.delete(k); history.replaceState(null, '', u.pathname + u.search + u.hash); }   // kept for the tab in sessionStorage
  } catch (error) {
    if (window.chainsBootFailed) { console.error('Game startup failed', error); chainsBootFailed(error?.message || error); return; }   // index.html: one reload by itself, then the reason and a button
    const loading = $('loading'); loading.replaceChildren();
    const message = document.createElement('p'); message.textContent = 'The course could not load. Check your connection, then try again.';
    const retry = document.createElement('button'); retry.textContent = 'Reload game'; retry.onclick = () => location.reload();
    const detail = document.createElement('small'); detail.className = 'boot-error'; detail.textContent = String(error?.message || error).slice(0, 160);   // a phone has no console: the reason, small, for the bug report
    loading.append(message, retry, detail); console.error('Game startup failed', error);
  }
}, 60);
