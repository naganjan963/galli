// How the city looks: real sky light, photographed surfaces (Poly Haven, CC0), and facades
// drawn the way east Bengaluru buildings actually are: painted plaster, concrete sunshades over
// every window, MS grilles, balconies, rolling shutters at street level, glass tech parks.
import * as THREE from 'three';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new THREE.TextureLoader();

/** The sky: lights the whole scene and is what glass and car paint reflect. */
export function loadSky(renderer, scene) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  return new RGBELoader().loadAsync('tex/sky.hdr').then(hdr => {
    hdr.mapping = THREE.EquirectangularReflectionMapping;
    scene.environment = pmrem.fromEquirectangular(hdr).texture;
    scene.background = hdr;
    scene.backgroundIntensity = 0.85;
    scene.environmentIntensity = 0.75;
    pmrem.dispose();
  }).catch(e => console.warn('[galli] sky failed, using plain light', e));
}

/** A photographed surface: colour + bump + roughness, tiled every `metres`. */
export function surface(name, metres, { color = '#ffffff', normalScale = 1 } = {}) {
  const t = (m, srgb) => {
    const x = loader.load(`tex/${name}_${m}.jpg`);
    x.wrapS = x.wrapT = THREE.RepeatWrapping; x.anisotropy = 8; x.repeat.set(1 / metres, 1 / metres);
    if (srgb) x.colorSpace = THREE.SRGBColorSpace;
    return x;
  };
  return new THREE.MeshStandardMaterial({ map: t('diff', true), normalMap: t('nor_gl'), roughnessMap: t('rough'), color, normalScale: new THREE.Vector2(normalScale, normalScale) });
}

/* ---------- facades ---------- */
// Each facade texture is one bay (CELL m wide) by one storey (STOREY m). Alpha marks paintable wall,
// so the building's paint colour tints the plaster but never the glass, grilles or shutters.
export const CELL = 3.2, STOREY = 3.2;
const PX = 256;
function canvas() { const c = document.createElement('canvas'); c.width = c.height = PX; return c; }
const m2p = m => m / CELL * PX;

function facadeTexture(draw, plaster, extra = []) {
  const col = canvas(), rough = canvas(), glow = canvas();
  const paint = () => {
    const g = col.getContext('2d'), r = rough.getContext('2d');
    g.clearRect(0, 0, PX, PX);
    if (plaster.complete && plaster.naturalWidth) g.drawImage(plaster, 0, 0, plaster.naturalWidth / 3, plaster.naturalHeight / 3, 0, 0, PX, PX);
    else { g.fillStyle = '#cfcac4'; g.fillRect(0, 0, PX, PX); }
    // lift the plaster to a light neutral so the paint colour reads true
    g.globalCompositeOperation = 'screen'; g.fillStyle = 'rgba(120,120,120,1)'; g.fillRect(0, 0, PX, PX); g.globalCompositeOperation = 'source-over';
    r.fillStyle = '#e6e6e6'; r.fillRect(0, 0, PX, PX); // plaster is matt
    // floor slab: a slightly proud band at each floor level, with rain streaks below
    g.fillStyle = 'rgba(0,0,0,.10)'; g.fillRect(0, PX - 10, PX, 10);
    const st = g.createLinearGradient(0, PX - 10, 0, PX - 60); st.addColorStop(0, 'rgba(60,55,50,.12)'); st.addColorStop(1, 'rgba(60,55,50,0)');
    g.fillStyle = st; g.fillRect(0, PX - 60, PX, 50);
    draw(g, r);
    // what lights up at night: the glass (dark, and not wall), not the frames, grilles or plaster
    const src = g.getImageData(0, 0, PX, PX).data, gl = glow.getContext('2d'), out = gl.createImageData(PX, PX);
    for (let i = 0; i < src.length; i += 4) {
      const a = src[i + 3], lum = (src[i] * 0.3 + src[i + 1] * 0.55 + src[i + 2] * 0.15) / 255;
      const v = a > 200 && a < 245 && lum < 0.5 ? 255 : 0;
      out.data[i] = out.data[i + 1] = out.data[i + 2] = v; out.data[i + 3] = 255;
    }
    gl.putImageData(out, 0, 0);
    col.tex.needsUpdate = true; rough.tex.needsUpdate = true; glow.tex.needsUpdate = true;
  };
  col.tex = new THREE.CanvasTexture(col); rough.tex = new THREE.CanvasTexture(rough); glow.tex = new THREE.CanvasTexture(glow);
  for (const t of [col.tex, rough.tex, glow.tex]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1 / CELL, 1 / STOREY); t.anisotropy = 8; }
  col.tex.colorSpace = THREE.SRGBColorSpace;
  paint(); plaster.addEventListener('load', paint); extra.forEach(im => im.addEventListener('load', paint));
  return { map: col.tex, roughnessMap: rough.tex, emissiveMap: glow.tex };
}
// cut a hole in the "paintable" alpha and fill it
function solid(g, r, x, y, w, h, fill, roughness) {
  // alpha 0.9 = "not wall": the shader won't tint it with the building's paint
  g.save(); g.clearRect(x, y, w, h); g.globalAlpha = 0.9; g.fillStyle = fill; g.fillRect(x, y, w, h); g.restore();
  r.fillStyle = roughness; r.fillRect(x, y, w, h);
}
function glass(g, r, x, y, w, h) {
  const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#5d6f7c'); gr.addColorStop(0.55, '#2c3640'); gr.addColorStop(1, '#3d4852');
  solid(g, r, x, y, w, h, gr, '#202020'); // glass is glossy: it mirrors the sky
}
function windowBay(g, r, { w = 1.6, h = 1.35, sill = 0.95, grille = true, chajja = true, frame = '#e9e4da' }) {
  const x = m2p((CELL - w) / 2), W = m2p(w), H = m2p(h), y = PX - 10 - m2p(sill) - H;
  solid(g, r, x - 5, y - 5, W + 10, H + 10, frame, '#a0a0a0');
  glass(g, r, x, y, W, H);
  solid(g, r, x + W / 2 - 2, y, 4, H, frame, '#a0a0a0'); // mullion
  if (grille) { g.fillStyle = 'rgba(25,25,28,.92)'; for (let i = 1; i < 7; i++) g.fillRect(x + i * W / 7 - 1.5, y, 3, H); r.fillStyle = '#707070'; for (let i = 1; i < 7; i++) r.fillRect(x + i * W / 7 - 1.5, y, 3, H); }
  if (chajja) { // the concrete sunshade over every Indian window, and its shadow
    solid(g, r, x - 22, y - 30, W + 44, 12, 'rgba(205,200,192,1)', '#e0e0e0');
    const sh = g.createLinearGradient(0, y - 18, 0, y + 30); sh.addColorStop(0, 'rgba(0,0,0,.45)'); sh.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = sh; g.fillRect(x - 22, y - 18, W + 44, 48);
  }
}

const WEATHER_GLSL = `
float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float vnoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
`;
export function facadeMaterials() {
  const plaster = new Image(); plaster.src = 'tex/painted_plaster_wall_diff.jpg';
  const plasterNormal = loader.load('tex/painted_plaster_wall_nor_gl.jpg');
  plasterNormal.wrapS = plasterNormal.wrapT = THREE.RepeatWrapping; plasterNormal.repeat.set(1 / 2.5, 1 / 2.5);
  // lit: the share of windows with a light on after dark (each window decides for itself, the same every night)
  // a real painted rolling shutter (Poly Haven, CC0) for shops that are shut
  const shutter = new Image(); shutter.src = 'tex/painted_metal_shutter_diff.jpg';
  const make = (draw, lit = 0.45, warm = '#ffd08a', extra = []) => {
    const t = facadeTexture(draw, plaster, extra);
    const m = new THREE.MeshStandardMaterial({ ...t, normalMap: plasterNormal, normalScale: new THREE.Vector2(0.6, 0.6), vertexColors: true, metalness: 0, emissive: new THREE.Color(warm), emissiveIntensity: 0 });
    m.userData.lit = { value: lit };
    m.onBeforeCompile = sh => { // paint colour only where the texture says "wall"
      sh.uniforms.uLit = m.userData.lit;
      // where the wall is in the world, for the weathering
      sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      sh.fragmentShader = 'uniform float uLit;\nvarying vec3 vWPos;\n' + WEATHER_GLSL + sh.fragmentShader.replace('#include <color_fragment>',
        `#if defined( USE_COLOR ) && defined( USE_MAP )
  float wall = step( 0.95, sampledDiffuseColor.a );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, wall );
  // weathering: blotchy damp and sun-fade over the plaster, rain streaks down from each floor slab,
  // splash grime near the ground, and the dark painted plinth every house stands on
  float blot = vnoise( vWPos.xz * 0.35 + vWPos.y * 0.21 ) * 0.6 + vnoise( vWPos.xz * 1.7 + vWPos.y * 0.9 ) * 0.4;
  float along = vWPos.x * 0.71 + vWPos.z * 0.69;
  float col = vnoise( vec2( along * 2.3, 0.0 ) );
  float below = fract( vWPos.y / ${STOREY.toFixed(1)} );
  float streak = smoothstep( 0.55, 0.9, col ) * smoothstep( 0.35, 0.95, below ) * 0.22;
  float grime = 1.0 - smoothstep( 0.0, 1.1, vWPos.y ) ;
  float k = 1.0 - wall * ( ( blot - 0.5 ) * 0.16 + streak + grime * 0.28 );
  diffuseColor.rgb *= k;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.28, 0.27, 0.26 ), wall * step( vWPos.y, 0.5 ) * 0.85 );
#endif`)
        // one window per tile: lit or not by a hash of which tile it is (and the building's paint, so neighbours differ)
        .replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
  vec2 cellId = floor( vEmissiveMapUv );
  float hh = fract( sin( dot( cellId + vColor.rg * 131.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
  totalEmissiveRadiance *= texture2D( emissiveMap, vEmissiveMapUv ).rgb * step( hh, uLit ) * ( 0.6 + 0.8 * fract( hh * 7.13 ) );
#endif`);
    };
    m.customProgramCacheKey = () => 'facade';
    return m;
  };
  return {
    house: make((g, r) => windowBay(g, r, {}), 0.45),
    balcony: make((g, r) => {
      windowBay(g, r, { w: 0.9, h: 2.1, sill: 0.05, grille: false, frame: '#8a5a3c' }); // balcony door
      const y = PX - 10 - m2p(1.0);
      solid(g, r, 0, PX - 10 - 6, PX, 8, 'rgba(190,185,178,1)', '#d0d0d0'); // balcony slab edge
      g.fillStyle = 'rgba(30,30,32,.95)'; g.fillRect(0, y, PX, 5); for (let x = 4; x < PX; x += 14) g.fillRect(x, y, 3, m2p(1.0) - 6); // railing
    }, 0.5),
    shop: make((g, r) => { // rolling shutter or a lit shopfront, with a fascia above
      const fy = 18, bottom = PX - 4;
      solid(g, r, 6, fy, PX - 12, 34, '#3b3f45', '#b0b0b0');
      const open = Math.random() < 0.6;
      if (open) {
        const gr = g.createLinearGradient(0, fy + 34, 0, bottom); gr.addColorStop(0, '#3a2f26'); gr.addColorStop(1, '#a88f6e');
        solid(g, r, 10, fy + 34, PX - 20, bottom - fy - 34, gr, '#303030');
        g.fillStyle = 'rgba(255,236,200,.35)'; g.fillRect(10, fy + 34, PX - 20, 8); // tube lights
      } else {
        solid(g, r, 10, fy + 34, PX - 20, bottom - fy - 34, '#9aa0a6', '#808080');
        if (shutter.complete && shutter.naturalWidth) { // the photo, a little greyed, as a rolled-down shutter
          g.save(); g.globalAlpha = 0.9; g.drawImage(shutter, 0, 0, shutter.naturalWidth / 2, shutter.naturalHeight / 2, 10, fy + 34, PX - 20, bottom - fy - 34); g.restore();
          r.fillStyle = '#909090'; r.fillRect(10, fy + 34, PX - 20, bottom - fy - 34);
        } else { g.fillStyle = 'rgba(40,44,50,.35)'; for (let y = fy + 38; y < bottom; y += 7) g.fillRect(10, y, PX - 20, 2); }
        g.fillStyle = 'rgba(20,20,20,.55)'; g.fillRect(10, bottom - 6, PX - 20, 4); // the bottom bar and its lock
      }
    }, 0.85, '#fff0d0', [shutter]),
    office: make((g, r) => { // curtain-wall glass, the Whitefield tech-park look
      const gr = g.createLinearGradient(0, 0, PX, PX); gr.addColorStop(0, '#4f7186'); gr.addColorStop(1, '#2a4253');
      solid(g, r, 0, 0, PX, PX - 26, gr, '#181818');
      solid(g, r, 0, PX - 26, PX, 26, '#c9ccd0', '#909090');
      g.fillStyle = '#b9bec4'; g.fillRect(PX / 2 - 3, 0, 6, PX - 26); g.fillRect(0, 0, 6, PX - 26);
    }, 0.3, '#f4e6c8'),
    // flat concrete terraces, weathered (Poly Haven, CC0)
    roof: surface('concrete_floor_worn_001', 4, { color: '#c9c3ba' })
  };
}
/** After dark (k: 0 day .. 1 night), the windows with a light on glow. */
export function setFacadeNight(F, k) { for (const [m, b] of [[F.house, 1.6], [F.balcony, 1.6], [F.shop, 1.8], [F.office, 0.45]]) m.emissiveIntensity = b * k; } // a whole office panel is glass: dimmer, or it reads as a white block
/** Paint that real buildings out here wear. */
export const PAINT = ['#F4EFE6', '#EFE6D2', '#F2E3B8', '#F3D3B5', '#EDC3B0', '#D9E4C8', '#CFE0E6', '#E2D8EA', '#E9CFCF', '#D8D2C8', '#F5F2EC', '#E8DCC4', '#C9D6DF', '#F0C98E'];

/* ---------- trees: leafy crowns instead of blobs ---------- */
export function leafMaterial(greens = ['#3f6b2f', '#4d7c36', '#5d8c3e', '#2f5a28', '#6b9a48', '#456f30']) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  for (let i = 0; i < 520; i++) {
    const x = 20 + Math.random() * 216, y = 20 + Math.random() * 216;
    if (Math.hypot(x - 128, y - 128) > 112) continue;
    g.save(); g.translate(x, y); g.rotate(Math.random() * 6.28);
    g.fillStyle = greens[(Math.random() * greens.length) | 0];
    g.beginPath(); g.ellipse(0, 0, 4 + Math.random() * 5, 2 + Math.random() * 2.5, 0, 0, 7); g.fill();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, color: '#ffffff' });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: t, alphaTest: 0.5 });
  return { m, depth };
}
/** A rain-tree-style canopy: many leaf cards in a wide dome. */
export function crownGeometry(seed = 1) {
  let s = seed * 9301 + 49297; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const cards = [];
  for (let i = 0; i < 46; i++) {
    const a = rnd() * 6.28, rr = Math.sqrt(rnd()) * 3.1, y = 4.2 + rnd() * 2.4 - rr * 0.35;
    const p = new THREE.PlaneGeometry(2.3, 2.3);
    p.rotateX(rnd() * 3.14); p.rotateY(rnd() * 3.14); p.rotateZ(rnd() * 3.14);
    p.translate(Math.cos(a) * rr, y, Math.sin(a) * rr);
    cards.push(p);
  }
  return mergeGeometries(cards);
}
export function trunkGeometry() {
  const parts = [new THREE.CylinderGeometry(0.16, 0.32, 4.4, 8).translate(0, 2.2, 0)];
  for (const [a, t] of [[0.6, 0.5], [2.4, 0.6], [4.3, 0.45]]) {
    const b = new THREE.CylinderGeometry(0.06, 0.12, 2.2, 6); b.translate(0, 1.1, 0); b.rotateZ(t); b.rotateY(a); b.translate(0, 3.6, 0); parts.push(b);
  }
  return mergeGeometries(parts.map(g => g.toNonIndexed()));
}

/** Red-brown Deccan soil with dry grass, for everything between plots. */
export function groundMaterial() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#9c8164'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 260; i++) {
    g.fillStyle = Math.random() < 0.5 ? `rgba(140,100,70,${Math.random() * 0.25})` : `rgba(110,125,70,${Math.random() * 0.22})`;
    g.beginPath(); g.ellipse(Math.random() * 512, Math.random() * 512, 10 + Math.random() * 60, 6 + Math.random() * 30, Math.random() * 3, 0, 7); g.fill();
  }
  const img = g.getImageData(0, 0, 512, 512), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 26; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3000 / 14, 3000 / 14); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 1 });
}
