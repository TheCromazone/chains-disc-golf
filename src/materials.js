import * as THREE from 'three';
import { texture } from './assets.js';
export const windTime = { value: 0 };
export const windVec = { value: new THREE.Vector2(0, 0) };   // world.wind / 7, shared by every swaying material

// Physically based surfaces on stylised shapes: real light response, textures where the manifest has them.
// The name survives from the toon rounds so every prop call site upgrades at once.
export function toonMaterial(options = {}) {
  return new THREE.MeshStandardMaterial({ roughness: .88, metalness: 0, ...options });
}
export const surface = toonMaterial;

// Fresnel rim added as a light (not a tint), damped on bright surfaces: separates figures from the ground
// the way broadcast lighting does. A dark jersey keeps its edge; a white sock does not bloom.
export function rimLight(material, { color = '#e6f0f7', strength = .38, power = 3 } = {}) {
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey;
  material.userData.rim = { value: new THREE.Vector4(...new THREE.Color(color).toArray(), strength) };
  material.onBeforeCompile = s => {
    prev.call(material, s);
    s.uniforms.rimLight = material.userData.rim;
    s.fragmentShader = 'uniform vec4 rimLight;\n' + s.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { float f = 1. - saturate(dot(normalize(normal), normalize(vViewPosition))); f = pow(f, ${power.toFixed(1)});
        float lum = dot(diffuseColor.rgb, vec3(.3, .59, .11));
        reflectedLight.directSpecular += rimLight.rgb * f * rimLight.a * (1. - .55 * lum); }`);
  };
  material.customProgramCacheKey = () => prevKey.call(material) + '|rim';
  return material;
}

export function cartoonSky() {
  return new THREE.Mesh(new THREE.SphereGeometry(1100, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { horizon: { value: new THREE.Color('#d6f4fa') }, zenith: { value: new THREE.Color('#329ce9') } },
    vertexShader: 'varying vec3 vDirection;void main(){vDirection=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'uniform vec3 horizon;uniform vec3 zenith;varying vec3 vDirection;void main(){float h=clamp(normalize(vDirection).y,0.,1.);gl_FragColor=vec4(mix(horizon,zenith,smoothstep(0.,.72,h)),1.);\n#include <colorspace_fragment>\n}',
  }));
}

// ---------- ground ----------
// Photo turf carries blade detail and local hue swings; the vertex palette sets each zone's mean albedo, because every
// tile is divided by its linear mean (numpy over the shipped JPEGs), so the palette is what the turf averages to.
// Anti-tiling: two rotated scales of each tile blended by value noise with the variance kept, times a big mottle
// tile, times macro drift; fairways add mown stripes along the tee-basket line. Worn gravel, sand and leaf litter
// cover the turf by splat weight (gravel/earth, sand, litter, dry) through one shared noisy edge with a damp rim.
// GROUND_GLSL is shared with the blade carpet (grass.js): its vertex shader tints and thins each blade with the same
// functions at the blade's root, so the carpet is the ground it grows from.
const TILE_MEAN = { lawn: [.1715, .2665, .0543], rough: [.129, .1734, .0524], mottle: [.1503, .2229, .0626], chips: [.157, .1099, .0712] };
const vec3s = a => `vec3(${a.map(x => x.toFixed(4)).join(',')})`;
export const GROUND_GLSL = `
float gHash(vec2 p){vec3 q=fract(p.xyx*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}   // no sin(): cheap and stable on phones
float gNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(gHash(i),gHash(i+vec2(1,0)),f.x),mix(gHash(i+vec2(0,1)),gHash(i+vec2(1,1)),f.x),f.y);}
#ifdef GROUND_LITE   // Lite: the same turf as Full (r3 nature: its one-octave drift, no clumps, thin patches, scuffs or clover read "a smooth painted green carpet", ground 1/4); only its olive differs
#define gOlive .63   /* Lite has no grade to ease greens toward olive: the turf does it alone (.7 read "a uniform, overly saturated green", r3 ground) */
#define gGain vec3(1.26,1.21,1.04)   /* Full's thin patches, rough weeds and clump gaps took ~12% off its lawn (tee hill rgb 91,107,55 -> 82,95,52); this gives it back */
#else
#define gOlive .62
#define gGain 1.
#endif
#define gThin(p) (1.-smoothstep(.36,.62,gNoise(p/3.2+51.)*.45+gNoise(p/14.+83.)*.55))   /* 3 m and 15 m lumpy patches of thin, sun-dried turf between lush ones: value and height, not just hue */
vec2 gSpot(vec2 p,float edge){   // sparse bare-soil scuffs (x) and clover/broadleaf weed mats (y), 0.5-1.2 m, one per 2.4 m cell at most; thicker along trail and apron edges
  vec2 q=p/2.4,i=floor(q),f=q-i-.3-.4*vec2(gHash(i+5.1),gHash(i+9.7));float h=gHash(i+3.3),r=length(f)/(.1+.15*gHash(i+1.9))+(gNoise(p*2.7+i*3.1)-.5)*.7;
  return vec2(step(h,.07+edge*.3),step(.92-edge*.1,h))*(1.-smoothstep(.7,1.,r));
}
float gEdge(float g,vec2 trail){return max(smoothstep(.02,.25,g)*(1.-smoothstep(.4,.7,g)),trail.y*smoothstep(.45,.65,abs(trail.x))*(1.-smoothstep(.8,1.6,abs(trail.x))));}   // the worn margin of gravel beds and trails
vec2 gCell(vec2 p){   // Voronoi: x = F2-F1 (0 on a border between two tufts), y = the tuft's own random vigour
  vec2 i=floor(p),f=p-i;float d1=8.,d2=8.,id=0.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){vec2 g=vec2(x,y),o=g+.15+.7*vec2(gHash(i+g),gHash(i+g+37.1))-f;float d=dot(o,o);
    if(d<d1){d2=d1;d1=d;id=gHash(i+g+71.3);}else d2=min(d2,d);}
  return vec2(sqrt(d2)-sqrt(d1),id);
}
#define gWorn(p) smoothstep(.47,.76,gNoise(p/7.+91.)*.7+gNoise(p/1.5+37.)*.3)   /* scattered worn, sun-scorched patches 2-8 m across, frayed at 1.5 m: straw through the green */
#define gPatchy(p) (gNoise(p/5.3+71.)*.65+gNoise(p/1.7+13.)*.35)
float gBreak(vec2 p){return gNoise(p*1.3+5.)*.6+gNoise(p*4.1+17.)*.4-.5;}   // fingers along every splat edge
#define gMacro(p) (gNoise(p/37.)*.6+gNoise(p/11.+5.)*.4)
#define gWarm(p,rough) mix(vec3(1.),vec3(1.1,1.02,.78),smoothstep(.5,.8,gNoise(p/23.+40.)))*mix(vec3(1.),vec3(.76,.9,.78),smoothstep(.6,.76,gNoise(p/1.9+13.))*rough*.8)   /* sun-warmed patches; clover and weed clumps in the rough */
#define gPatch(p) (gNoise(p/1.3+23.)*.65+gNoise(p/.45+7.)*.35)   /* damp and sun-bleached patches in the litter */
float gDry(float w,float b){return smoothstep(.3,.85,w+b*.5);}
vec3 gCover(vec4 s,vec2 trail,float b){   // gravel, sand, litter over the turf; the trail is gravel too, 1 m wide
  float t=trail.y*(1.-smoothstep(.42,.62,abs(trail.x)+b*.5));
  return vec3(max(smoothstep(.3,.7,s.x+b*.6),t*.95),s.y,smoothstep(.25,.7,s.z+b*.5));
}
vec3 gTurf(vec2 p,vec3 zone,vec2 turf,float dry){   // zone albedo -> turf: 10-40 m drift, 2-8 m patches, stripes, straw
  vec3 c=zone*(.78+gMacro(p)*.44)*gWarm(p,1.-turf.x);float th=gThin(p);c*=mix(1.14,.74,th);c=mix(c,dot(c,vec3(.3,.59,.11))*vec3(1.3,1.12,.62),th*.25);
  c*=mix(vec3(.62,.8,.78),vec3(1.22,1.12,.72),smoothstep(.28,.72,gPatchy(p)));   // lush blue-green in the damp, sun-baked yellow-green on the crowns: a lawn is never one green at 640 px
  c*=1.+(smoothstep(-.03,.03,abs(fract(turf.y/7.)-.5)-.25)-.5)*mix(.14,.32,turf.x);   // 3.5 m mown stripes with a mower's crisp edge, fainter in the rough
  c=mix(c,dot(c,vec3(.3,.59,.11))*vec3(1.42,1.18,.62),dry*.65);
  float wn=gWorn(p);c=mix(c,dot(c,vec3(.3,.59,.11))*vec3(1.4,1.15,.6),wn*.7)*(1.-wn*.16);   // worn patches go straw-olive and a touch darker (thin cover shows thatch)
  return mix(vec3(dot(c,vec3(.3,.59,.11))),c,gOlive)*vec3(1.05,1.,.9)*gGain;   // summer olive, not lime: a fifth less saturation, a touch warmer
}`;
// Full also shades a contact band where each tee pad meets the ground (pads: [x, z, cos yaw, sin yaw], 1.6 x 3.2 m).
// No derivative bump: dFdx is constant per 2x2 pixel quad, so pebble-scale bumps render as blocky speckle.
// Fallback when the manifest has no ground tiles: the vertex palette alone (the default color_fragment).
export function terrainSplat(material, geometry, { splat, turf, pads, pin = { value: new THREE.Vector4(1e4, 1e4, 0, 0) }, lite = false }) {
  geometry.setAttribute('splat', new THREE.BufferAttribute(splat, 4)); geometry.setAttribute('turf', new THREE.BufferAttribute(turf, 4));
  const tiles = { gLawn: texture('grass'), gRough: texture('turf_rough'), gMottle: texture('turf_mottle'), gGravel: texture('gravel'), gSand: texture('sand'), gDuff: texture('litter') };
  if (!Object.values(tiles).every(Boolean)) return material;
  const chips = [texture('chips', { flipY: false }), texture('chips_n', { flipY: false, srgb: false })];   // tools/build-chips.py: rows run with +z, so no flip (its normal's y is d/dz)
  if (chips.every(Boolean)) Object.assign(tiles, { gChips: chips[0], gChipsN: chips[1] });
  for (const t of Object.values(tiles)) t.anisotropy = lite ? 8 : 16;   // the tee camera sees the ground at a grazing angle; at 4x phones' turf and mulch read "smeared" under the temporal resolve (blind check vs round 1, ground 0/4)
  // Phones band-limit the photo turf (r20 crisp, 0/4 against the round before: "grainy per-pixel speckle across the fairway grass").
  // The 8 m mottle and the 5.5 m turned clump tile are there for 0.5-8 m patches, but their texels (16 and 5 mm) fall to a pixel or
  // less from ~10 m out, so their top mips drew per-pixel noise over the whole mid lawn: two mips coarser (texels ~4 px) keeps the
  // patches without the speckle. The fine blade tiles keep every mip at the feet and lose one past ~10 m. Ground luma energy finer
  // than 2 px halves on the phone tee and putt; both tiles weigh a little more there, so 4-8 px patch detail stays where it was.
  const tile = (name, s, b = '0.') => `gTile(${name},p,${s},${vec3s(TILE_MEAN[name.slice(1).toLowerCase()])},${b})`;
  material.onBeforeCompile = s => {
    for (const k in tiles) s.uniforms[k] = { value: tiles[k] };
    s.uniforms.gPads = { value: pads.map(p => new THREE.Vector4(...p)) }; s.uniforms.gPin = pin;
    s.vertexShader = 'attribute vec4 splat,turf;varying vec4 vSplat,vTurf;varying vec2 vGround;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSplat=splat;vTurf=turf;vGround=position.xz;');
    s.fragmentShader = `${lite ? '#define GROUND_LITE\n' : ''}${tiles.gChips ? '#define GROUND_CHIPS\nuniform sampler2D gChips,gChipsN;' : ''}vec3 gChipN=vec3(0.);uniform sampler2D gLawn,gRough,gMottle,gGravel,gSand,gDuff;uniform vec4 gPads[${pads.length}],gPin;varying vec4 vSplat,vTurf;varying vec2 vGround;${GROUND_GLSL}
      vec3 gTile(sampler2D t,vec2 p,float s,vec3 mean,float bias){
        vec3 a=texture2D(t,p/s,bias).rgb;
        ${lite ? '' : `vec3 b=texture2D(t,mat2(.8,-.6,.6,.8)*p/(s*1.9)+.37).rgb; float w=smoothstep(.3,.7,gNoise(p/(s*2.7)+11.));
        a=mean+(mix(a,b,w)-mean)*inversesqrt(w*w+(1.-w)*(1.-w));`}
        return a/mean;
      }\n` + s.fragmentShader.replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal=normalize(normal+(viewMatrix*vec4(gChipN.x,0.,gChipN.y,0.)).xyz*gChipN.z);').replace('#include <color_fragment>', `{ vec2 p=vGround; float br=gBreak(p),dry=gDry(vSplat.w,br);
        float fb=${lite ? 'smoothstep(6.,14.,length(vViewPosition))' : '0.'};   // the fine tiles' mip bias
        vec3 detail=mix(${tile('gRough', 1.7, 'fb')},${tile('gLawn', .9, 'fb')},vTurf.x);
        detail*=mix(vec3(1.),gTile(gMottle,mat2(.6,.8,-.8,.6)*p,8.,${vec3s(TILE_MEAN.mottle)},${lite ? '2.' : '0.'}),${lite ? '.85' : '.7'});   // two orientations break the photo's diagonal mowing bands into patches
        detail*=mix(1.,dot(gTile(gRough,mat2(-.28,.96,-.96,-.28)*p,5.5,${vec3s(TILE_MEAN.rough)},${lite ? '2.' : '0.'}),vec3(.33)),${lite ? '.6' : '.45'});   // clumps 0.5-2 m wide that still read at 20-80 m, where the fine tiles have gone to their mean (Mobile too: two fetches, mean 1; its mid lawn read "a smooth painted green", ground 1/4)
        vec3 c=gTurf(p,vColor,vTurf.xy,dry)*mix(detail,vec3(dot(detail,vec3(.33))),dry*.4);
        vec2 fp=fwidth(p); float fw=max(fp.x,fp.y);   // metres per pixel along the view: the tee camera sees the slope at ~8 degrees, so ~.1 m at 20 m
        float lv=clamp(log2(fw*${lite ? '9.' : '14.'}/.3),0.,6.),l0=floor(lv),lt=lv-l0,s0=.3*exp2(l0);   // tufts stay ~14 px wide at every distance (7 at the critics' 640 px): a fine octave hands over to one twice as coarse instead of fading to a smooth mean, so the far hill keeps its clumps
        vec2 k0=gCell(p/s0+l0*17.),k1=gCell(p/(s0*2.)+l0*17.+17.);
        vec2 eb=${lite ? 'vec2(smoothstep(0.,3.*fw/s0,k0.x),smoothstep(0.,1.5*fw/s0,k1.x))' : 'vec2(1.)'};   // Lite: 1 inside a tuft, 0 on its border (~3 px): neighbouring tufts' vigour, thatch and tussock meet at the mean instead of stepping on a one-pixel polygon edge (r20 crisp: "speckle", "blocky")
        float gw=${lite ? '.16' : '.07'},gp=mix(1.-smoothstep(0.,gw+fw*1.4/s0,k0.x),1.-smoothstep(0.,gw+fw*.7/s0,k1.x),lt),cl=mix(mix(.5,k0.y,eb.x),mix(.5,k1.y,eb.y),lt)*(1.-gp*${lite ? '.5' : '.75'});   // dark soil and shadow between tufts; each tuft its own vigour
        c=mix(c*mix(${lite ? '1.,1.42' : '.82,1.26'},smoothstep(.3,.85,cl)),mix(c*.42,${vec3s([.15, .095, .05])},max(dry,gWorn(p)*.6)*.7),(1.-smoothstep(.12,.35,cl))*${lite ? '.3' : '.8'});   // light clumps over dark thatch, bare soil where it is dry: what a photo tile averaged to its mean cannot show at 20 m. Lite: wide soft gaps, half as dark (its sharp, untemporal frame drew Full's thin dark seams as cracked tiles on the tee's hill)
        c=mix(c,dot(c,vec3(.3,.59,.11))*vec3(1.25,1.12,.6),smoothstep(.75,1.,cl)*.3);   // the odd tuft gone to seed, olive-tan
        { float wz=smoothstep(.32,.72,gNoise(p/4.3+29.)*.6+gNoise(p/1.5+3.)*.4)*(1.-dry*.5),fd=.1+wz*.42,t0=fract(k0.y*53.7),t1=fract(k1.y*53.7);   // worn zones 2-6 m across where a third to half the clumps are dead thatch
          float dead=mix(step(t0,fd)*eb.x,step(t1,fd)*eb.y,lt)*(1.-gp*.6),lush=mix(step(.74,t0)*eb.x,step(.74,t1)*eb.y,lt)*(1.-wz*.7),lm=dot(c,vec3(.3,.59,.11));
          c=mix(c,lm*mix(vec3(1.4,1.14,.6),vec3(1.05,.8,.48)*.78,${lite ? 'mix(step(.5,fract(k0.y*91.3)),step(.5,fract(k1.y*91.3)),lt)' : 'step(.5,fract(k0.y*91.3))'}),dead*${lite ? '.62' : '.55'});   // a clump of dead thatch is straw or brown, not a darker green: the hue breaks the lawn up at 20-40 m, where every clump is a few pixels (gauntlet r3 ground: "a smooth tinted carpet with no blade or soil breakup")
          c=mix(c,max(mix(vec3(lm),c,1.3),0.)*.58,lush*.75); }   // and a quarter are dense tussocks, dark in their own shade and a richer green: Disc Golf Masters' lawn is dark clumps on a paler, drier mat
        br+=(cl-.45)*1.1;   // every cover edge frays at clump scale: tufts into the gravel, bare fingers into the turf
        vec2 sp=gSpot(p,gEdge(vSplat.x,vTurf.zw));
        c=mix(c,dot(c,vec3(.3,.59,.11))*vec3(.62,1.02,.72)*mix(.95,mix(.7,1.25,step(.55,gNoise(p*21.))),1.-smoothstep(.015,.04,fw)),sp.y*.8);   // clover: round leaves, bluer and darker than the grass
        c=mix(c,mix(${vec3s([.2, .14, .085])},c*.6,step(.62,gNoise(p*9.+4.))*(1.-smoothstep(.04,.1,fw))),sp.x);   // scuffed to soil, a few blades left
        float d=length(vViewPosition),u=${lite ? 'clamp((5.8-d)/2.8,0.,1.)*.55' : 'clamp((8.5-d)/5.,0.,1.)*.9+.12*(1.-smoothstep(9.,15.,d))'};
        c=mix(c,dot(c,vec3(.3,.59,.11))*vec3(.62,1.25,.28),u*.75)*(1.-u*.18);
        ${lite ? `{ float pz=(1.-smoothstep(20.,32.,distance(p,gPin.xy)))*smoothstep(10.,16.,d),lr=dot(vColor*gGain,vec3(.3,.59,.11))+.002;   // the lawn 10-30 m past the pin, under the putt's air
          c*=pow(max(dot(c,vec3(.3,.59,.11)),.001)/lr,.9*pz)*(1.-.12*pz); }   // its clumps' light and dark pushed apart (luminance only): the air lifted it to "a pale, smooth green" with the grass variation gone (r3 ground)` : ''}   // under the blade carpet the gaps are shaded green undergrowth, not the flat photo or bare soil
        vec3 cov=gCover(vSplat,vTurf.zw,br);
        cov.z=max(cov.z,smoothstep(.6,.78,gNoise(p*2.3+61.)*.7+gNoise(p*7.1+5.)*.3)*smoothstep(0.,.3,vSplat.z+br*.3)*.9*(1.-smoothstep(24.,32.,distance(p,gPin.xy))));   // round the pin, chip islands 15-50 cm strewn a metre or two past the mulch's edge: the circle frays out instead of ending on a lobed line (r3 ground: "a hard, blotchy edge"). Only there: on the tee's ridge the same islands under the crowns read as a pale, flat dirt bank (r3 nature c1, light 1/4)
        float reach=smoothstep(.02,.4,vSplat.z+br*.5);   // beyond the litter's edge single leaves stray into the turf (Mobile too: its mulch ended on a clean blend)
        if(reach>0.){ vec3 l=texture2D(gDuff,p/2.3).rgb; float dp=gPatch(p);
          l=mix(l,texture2D(gDuff,mat2(.6,-.8,.8,.6)*p/1.2+.3).rgb,smoothstep(.35,.65,gNoise(p/.9+41.)));   // finer, fresher shreds in drifts: chip size varies (Mobile too: one tile read "a flat, uniform brown")
          l=mix(l,texture2D(gDuff,p/2.3,8.).rgb,.12+smoothstep(3.,18.,d)*.4);   // its contrast eases with distance toward the tile's own mean, as the gravel's does: chip-scale flecks read as speckle on a phone (a blind critique, 2026-10-17)
          float ll=dot(l,vec3(.3,.59,.11));
          l=mix(l,vec3(ll),.2+dp*.3)*vec3(2.4,2.6,2.1)*mix(.62,1.3,dp);   // shredded bark and leaves, 2-6 cm, lit to DGM's (sunlit ~#b08a60, shade ~#5a4632): damp dark patches, sun-bleached ones
          #ifdef GROUND_CHIPS
          // Near the eye the flat litter photo (no relief, magnified ~1.5x in front of the putt lens: "a soft, blurry decal", r3 ground 0/4)
          // gives way to a wood-chip tile (tools/build-chips.py): sharp chips, bark flakes and twigs over dark soil, cavities baked in and
          // a normal the sun lights. 0.7 m a tile at the feet; out to the pin the same tile at 1.7 m, turned (coarser nuggets, as mulch
          // is), so the relief carries to the basket; gone where its chips would fall under ~4 px. Divided by its mean: the palette holds.
          float f0=1.-smoothstep(.007,.018,fw),f1=(1.-f0)*(1.-smoothstep(.02,.045,fw)),nk=(f0+f1)*max(cov.z,reach*.6);
          if(nk>0.){ vec2 cq=p/.7,cr=mat2(.6,-.8,.8,.6)*p/1.7+.31;
            vec3 ch=(texture2D(gChips,cq).rgb*f0+texture2D(gChips,cr).rgb*f1)/(f0+f1)/${vec3s(TILE_MEAN.chips)};
            vec3 lm=texture2D(gDuff,p/2.3,9.).rgb*vec3(2.4,2.6,2.1)*mix(.62,1.3,dp);   // the photo's own mean: its blotches give way to the chips
            l=mix(l,mix(lm,vec3(dot(lm,vec3(.3,.59,.11))),.25),nk*.55)*mix(vec3(1.),pow(mix(vec3(dot(ch,vec3(.3,.59,.11))),ch,.5),vec3(1.3))*.9,nk);   // a touch less orange, as real mulch is: DGM's sits at ~#77614d
            gChipN=vec3(((texture2D(gChipsN,cq).xy*2.-1.)*f0+((texture2D(gChipsN,cr).xy*2.-1.)*mat2(.6,-.8,.8,.6))*f1)/(f0+f1),nk); }   // the turned tile's slope turned back to world x, z
          #endif
          float big=smoothstep(.28,.74,gNoise(p/2.7+77.)*.65+gNoise(p/.85+19.)*.35);
          l*=mix(vec3(.72,.69,.66),vec3(1.17,1.14,1.08),big);   // damp dark hollows and sun-dried drifts 1-3 m across, over the chips too, so the circle is not one even, tiled brown (r3 ground: "hard, uniform and tiled")
          c=mix(c,l,max(cov.z,reach*smoothstep(.1,.2,ll)*.85)); }
        if(cov.x>0.){ vec3 g=texture2D(gGravel,p/1.3).rgb;   // packed pea gravel, shaded per pebble in the tile; its contrast eases with distance so it cannot speckle
          g=mix(g,${vec3s([.328, .306, .271])},smoothstep(3.,16.,d)*.25)*vec3(1.5,1.43,1.25)*mix(1.,.62,smoothstep(.55,.85,gNoise(p*.8+3.)))*mix(1.,dot(texture2D(gGravel,mat2(.6,.8,-.8,.6)*p/4.1).rgb,vec3(1.12)),.55);   // packed earth shows in patches; stones three times the size keep a grain at 20 m (Mobile too: its trail read as a flat beige decal)
          c=mix(c,g,cov.x)*(1.-cov.x*(1.-cov.x)*.6); }   // a damp trodden rim at the turf
        if(cov.y>0.) c=mix(c,texture2D(gSand,p*.32).rgb,cov.y);
        ${lite ? '' : `float pd=1e3; for(int i=0;i<${pads.length};i++){ vec2 q=p-gPads[i].xy; q=vec2(q.x*gPads[i].z-q.y*gPads[i].w,q.x*gPads[i].w+q.y*gPads[i].z); pd=min(pd,max(abs(q.x)-.8,abs(q.y)-1.6)); }
        c*=1.-.45*(1.-smoothstep(0.,.25,pd));   // contact shade where the pad sits on the ground`}
        diffuseColor.rgb=c; }`);
  };
  material.customProgramCacheKey = () => 'chains-ground-v16' + (lite ? '-lite' : '');
  return material;
}

// ---------- painted detail ----------
// Original painted256pxJPEG detail tiles modulate the bright palette without PBR.
// A missing manifest entry uses deterministic canvas grain; grey128 means no change.
const PAINT = {   // strength ≈ peak luminance swing of the fine grain; broad mottling is a third of it
  jersey:   { tile: .13, strength: .14, mode: 'local', marks: [] },
  skin:     { tile: .24, strength: .055, mode: 'local', marks: [] },
  rough:    { tile: 1.7, strength: .52, mode: 'ground', marks: [] },
  green:    { tile: 1.2, strength: .28, mode: 'ground', marks: [] },
  sand:     { tile: 3.0, strength: .42, mode: 'ground', marks: [] },
  pine:     { tile: 4.0, strength: .90, mode: 'leaf', marks: [] },
  metal:    { tile: .30, strength: .25, mode: 'vertical', marks: [] },
  grass:    { tile: 2.2, strength: .16, mode: 'ground', marks: [{ n: 420, amp: 60, w: [14, 30], h: [8, 16], alpha: .5 }, { n: 1500, amp: 128, w: [2.5, 4.5], h: [10, 22], tilt: .6 }] },
  leaf:     { tile: 5.0, strength: .90, mode: 'leaf',   marks: [{ n: 300, amp: 110, w: [12, 24], h: [9, 18], alpha: .7 }, { n: 800, amp: 90, w: [3.5, 7], h: [3.5, 7] }] },
  bark:     { tile: 1.4, strength: .48, mode: 'vertical', marks: [{ n: 220, amp: 120, w: [3, 6], h: [30, 90], alpha: .8 }] },
  concrete: { tile: 1.0, strength: .09, mode: 'ground', marks: [{ n: 1400, amp: 120, w: [3, 6], h: [3, 6] }] },
  water:    { tile: 3.0, strength: .14, mode: 'ground', scroll: true, marks: [{ n: 360, amp: 120, w: [14, 36], h: [2, 4], alpha: .7 }] },
};
const paintCache = {};
function paintTile(kind) {
  if (paintCache[kind]) return paintCache[kind];
  const painted = texture(kind + '_detail', { srgb: false }); if (painted) return (paintCache[kind] = painted);
  const size = 256, c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d');
  g.fillStyle = '#808080'; g.fillRect(0, 0, size, size);
  let s = kind.length * 7919; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (const m of PAINT[kind].marks) for (let i = 0; i < m.n; i++) {
    const x = rnd() * size, y = rnd() * size, l = Math.round(128 + (rnd() - .5) * 2 * m.amp);
    g.fillStyle = `rgb(${l},${l},${l})`; g.globalAlpha = m.alpha ?? 1;
    const w = m.w[0] + rnd() * (m.w[1] - m.w[0]), h = m.h[0] + rnd() * (m.h[1] - m.h[0]), a = (m.tilt || 0) * (rnd() - .5);
    const ox = x < size / 2 ? size : -size, oy = y < size / 2 ? size : -size;   // wrapped copies keep the tile seamless
    for (const [dx, dy] of [[0, 0], [ox, 0], [0, oy], [ox, oy]]) { g.save(); g.translate(x + dx, y + dy); g.rotate(a); g.beginPath(); g.ellipse(0, 0, w, h, 0, 0, Math.PI * 2); g.fill(); g.restore(); }
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4; t.__shared = true;
  return (paintCache[kind] = t);
}
export function paintDetail(material, kind) {
  const P = PAINT[kind], prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey;
  const uv = P.mode === 'vertical' ? 'vec2(p.x * .7 + p.z * .7, p.y)' : P.mode === 'local' ? 'vec2(p.x + p.z * .35, p.y)' : 'p.xz';
  const grain = P.mode === 'leaf' ? `(texture2D(paintMap, puv).r + texture2D(paintMap, (p.xy + vec2(p.z * .4, 0.)) / ${P.tile.toFixed(3)}).r) * .5` : 'texture2D(paintMap, puv).r';
  material.onBeforeCompile = s => {
    prev.call(material, s);
    s.uniforms.paintMap = { value: paintTile(kind) }; s.uniforms.paintTime = windTime;
    s.vertexShader = 'varying vec3 vPaintPos;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      ${P.mode === 'local' ? 'vPaintPos = position; /* bind-pose coordinates follow skinning; no world-space swim */' : `#ifdef USE_INSTANCING
      vPaintPos = (modelMatrix * instanceMatrix * vec4(transformed, 1.)).xyz;
      #else
      vPaintPos = (modelMatrix * vec4(transformed, 1.)).xyz;
      #endif`}`);
    s.fragmentShader = 'uniform sampler2D paintMap;uniform float paintTime;varying vec3 vPaintPos;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 p = vPaintPos; vec2 puv = ${uv} / ${P.tile.toFixed(3)}${P.scroll ? ' + paintTime * vec2(.018, .011)' : ''};
        float grain = ${grain};
        float broad = texture2D(paintMap, ${uv} / ${(P.tile * 6.3).toFixed(3)} + .37).r;
        diffuseColor.rgb *= 1. + (grain - .5) * ${(2 * P.strength).toFixed(3)} + (broad - .5) * ${(0.7 * P.strength).toFixed(3)}; }`);
  };
  material.customProgramCacheKey = () => prevKey.call(material) + '|paint-' + kind;
  return material;
}

export function windMaterial(source, clock, grass=false) {
  const m=source.clone();m.__shared=false;
  m.onBeforeCompile=s=>{
    s.uniforms.windTime=clock;s.uniforms.windVec=windVec;
    s.vertexShader='uniform float windTime;uniform vec2 windVec;\n'+s.vertexShader;
    s.vertexShader=s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
      vec3 origin=vec3(0.);
      #ifdef USE_INSTANCING
      origin=instanceMatrix[3].xyz;
      #endif
      float bend=0.;
      #ifdef USE_INSTANCING
      bend=${grass?'clamp(position.y,0.,1.)':'smoothstep(1.8,8.,position.y)'};
      #endif
      float wave=sin(windTime*1.5+origin.x*.23+origin.z*.17+position.y*.4);
      float gust=.55+.45*sin(windTime*3.1+origin.x*.31-origin.z*.27);
      transformed.x+=wave*bend*${grass?'.15':'.18'}+windVec.x*bend*${grass?'.22':'.3'}*gust;
      transformed.z+=cos(windTime*1.1+origin.z*.2)*bend*.075+windVec.y*bend*${grass?'.22':'.3'}*gust;`);
    if(grass){   // blade cards darken toward the root (neighbouring blades shade it) so they sit in the turf instead of floating on it
      s.vertexShader='varying float vBladeY;\n'+s.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvBladeY=position.y;');
      s.fragmentShader='varying float vBladeY;\n'+s.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\ndiffuseColor.rgb*=mix(.4,1.,smoothstep(-.04,.45,vBladeY));');
    }
  };
  m.customProgramCacheKey=()=> 'chains-wind-'+grass;return m;
}

// ---------- jersey styles ----------
// Accent pattern from bind-pose position, so the skinned athlete and the Lite ellipsoid share one look
// without UVs. unit = metres per position unit (the Lite torso is a unit sphere: pass its radius and centre).
// 'pro': a sublimated tour shirt: side panels and sleeve undersides in a deep shade of the jersey colour (a tapered torso),
// the hem fading darker (the athlete's own hem halftone and chevrons live in body-material.js).
// side comes from the athlete material (chainsPanel: cloth that faces sideways off the torso, and the arm's underside) or,
// on the Lite ellipsoid, from the torso's width.
export const JERSEY_STYLES = ['solid', 'hoops', 'stripes', 'sash', 'sleeves', 'split', 'chevron', 'pro'];
const JERSEY_MASKS = ['m = 0.;', 'm = step(.5, fract((j.y - 1.31) / .15));', 'm = step(.5, fract((j.x + .055) / .11));', 'm = 1. - smoothstep(.045, .06, abs(j.x * .8 + (j.y - 1.24) * .6));',
  'm = step(.17, abs(j.x));', 'm = step(0., j.x);', 'm = 1. - smoothstep(.05, .065, abs(abs(j.x) * .7 + (j.y - 1.36)));',
  `side = max(chainsPanel >= 0. ? chainsPanel : smoothstep(.1, .14, abs(j.x)), .3 * (1. - smoothstep(.92, 1.2, j.y)));`];   // g18: its chest diamonds, growing upward, met the body's hem halftone (body-material.js) as one even tile, "a cheap repeating texture": gone
export function jerseyStyle(material, style, accent, unit = 1, center = [0, 0, 0], gate = '1.', pos = 'vJerseyPos') {   // pos: where the pattern is read (body-material.js vPatPos)
  const index = Math.max(0, JERSEY_STYLES.indexOf(style));
  const prev = material.onBeforeCompile, prevKey = material.customProgramCacheKey;
  material.userData.jerseyAccent = { value: new THREE.Color(accent) };
  material.onBeforeCompile = s => {
    prev.call(material, s);
    s.uniforms.jerseyAccent = material.userData.jerseyAccent;
    s.vertexShader = 'varying vec3 vJerseyPos;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vJerseyPos = position * ${unit.toFixed(4)} + vec3(${center.map(v => v.toFixed(3)).join(',')});`);
    s.fragmentShader = 'uniform vec3 jerseyAccent;varying vec3 vJerseyPos;float chainsPanel = -1., chainsStripe = 0.;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      { vec3 j = ${pos}; float m = 0., side = 0.; ${JERSEY_MASKS[index]}
        chainsStripe = m;   // the trim-coloured share here: a print over it takes the shirt colour (body-material.js)
        diffuseColor.rgb = mix(diffuseColor.rgb, jerseyAccent, m * (${gate})) * (1. - .64 * side * (${gate})); }`);
  };
  material.customProgramCacheKey = () => prevKey.call(material) + '|jersey-' + index;
  return material;
}
