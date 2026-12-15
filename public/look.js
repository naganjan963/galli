// How the city looks: galli's own hand-made style. One warm palette, flat colour, clean shapes and
// soft light, like a painted model of east Bengaluru: pastel houses with sunshades over every window,
// balconies, shutters at street level, glass tech parks, round trees, a warm sky.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const loader = new THREE.TextureLoader();

/** The sky: a painted gradient (deep blue overhead, warm haze at the horizon). It also lights the scene. */
export function loadSky(renderer, scene) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 512;
  const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#5E9BD6'); gr.addColorStop(0.32, '#8DBEE6'); gr.addColorStop(0.48, '#F4E2C6'); gr.addColorStop(0.52, '#E9CFAE'); gr.addColorStop(1, '#C9A983');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 512);
  const t = new THREE.CanvasTexture(c); t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromEquirectangular(t).texture; pmrem.dispose();
  scene.background = t; scene.backgroundIntensity = 0.85; scene.environmentIntensity = 0.75;
  return Promise.resolve();
}

/** A surface in the house style: flat colour with a simple drawn pattern where the real thing has one
 *  (paving joints, planks, brick courses), tiled every `metres`. Same names as before, so callers don't change. */
const PATTERNS = {
  asphalt_02: (g, n) => { g.fillStyle = '#6F6B6C'; g.fillRect(0, 0, n, n); for (let i = 0; i < 90; i++) { g.fillStyle = `rgba(255,255,255,${Math.random() * 0.05})`; g.fillRect(Math.random() * n, Math.random() * n, 2, 2); } },
  floor_pavement: (g, n) => { g.fillStyle = '#D9CDBB'; g.fillRect(0, 0, n, n); g.strokeStyle = 'rgba(120,100,80,.35)'; g.lineWidth = 3; for (let k = 0; k <= 4; k++) { g.beginPath(); g.moveTo(0, k * n / 4); g.lineTo(n, k * n / 4); g.moveTo(k * n / 4, 0); g.lineTo(k * n / 4, n); g.stroke(); } },
  painted_plaster_wall: (g, n) => { g.fillStyle = '#F2EEE8'; g.fillRect(0, 0, n, n); },
  concrete_floor_worn_001: (g, n) => { g.fillStyle = '#EBE2D3'; g.fillRect(0, 0, n, n); },
  plastered_wall_04: (g, n) => { g.fillStyle = '#F3EADB'; g.fillRect(0, 0, n, n); },
  wood_floor: (g, n) => { const cols = ['#C68B59', '#BA7F4F', '#CF9564', '#B47A4C']; for (let k = 0; k < 6; k++) { g.fillStyle = cols[k % 4]; g.fillRect(0, k * n / 6, n, n / 6); g.fillStyle = 'rgba(80,45,20,.35)'; g.fillRect(0, k * n / 6, n, 2); g.fillRect(((k * 37) % 6) * n / 6, k * n / 6, 2, n / 6); } },
  red_brick_03: (g, n) => { g.fillStyle = '#E4D6C4'; g.fillRect(0, 0, n, n); const h = n / 8; for (let r = 0; r < 8; r++) for (let c = -1; c < 4; c++) { g.fillStyle = ['#B9573A', '#C2623F', '#AE5034'][(r + c + 3) % 3]; g.fillRect(c * n / 4 + (r % 2) * n / 8 + 2, r * h + 2, n / 4 - 4, h - 4); } },
  marble_01: (g, n) => { g.fillStyle = '#F1EEE9'; g.fillRect(0, 0, n, n); g.strokeStyle = 'rgba(150,150,160,.25)'; g.lineWidth = 2; for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(0, Math.random() * n); g.bezierCurveTo(n / 3, Math.random() * n, 2 * n / 3, Math.random() * n, n, Math.random() * n); g.stroke(); } },
  mangalore_tile: (g, n) => { g.fillStyle = '#B4532F'; g.fillRect(0, 0, n, n); const rows = 8, cols = 6; for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { const x = c * n / cols, y = r * n / rows; g.fillStyle = ['#C8643A', '#BF5C34', '#CE6C41'][(r * 7 + c * 3) % 3]; g.beginPath(); g.moveTo(x + 2, y); g.lineTo(x + n / cols - 2, y); g.lineTo(x + n / cols - 2, y + n / rows * 0.7); g.quadraticCurveTo(x + n / cols / 2, y + n / rows + 3, x + 2, y + n / rows * 0.7); g.closePath(); g.fill(); g.fillStyle = 'rgba(90,30,10,.35)'; g.fillRect(x, y + n / rows - 3, n / cols, 3); } },
  painted_metal_shutter: (g, n) => { g.fillStyle = '#9AA3AB'; g.fillRect(0, 0, n, n); g.fillStyle = 'rgba(40,50,60,.25)'; for (let y = 0; y < n; y += 10) g.fillRect(0, y, n, 3); }
};
const patternCache = new Map();
export function patternTexture(name) {
  if (!patternCache.has(name)) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    (PATTERNS[name] || PATTERNS.painted_plaster_wall)(c.getContext('2d'), 256);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    patternCache.set(name, t);
  }
  return patternCache.get(name);
}
export function surface(name, metres, { color = '#ffffff' } = {}) {
  const t = patternTexture(name).clone(); t.repeat.set(1 / metres, 1 / metres); t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, color, roughness: 0.92, metalness: 0 });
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
    g.fillStyle = '#F7F5F2'; g.fillRect(0, 0, PX, PX); // flat wall: the building's paint shows true
    r.fillStyle = '#ebebeb'; r.fillRect(0, 0, PX, PX);
    // floor slab: a band in the accent shade at each floor level, a thin white line above it
    accent(g, r, 0, PX - 14, PX, 14);
    solid(g, r, 0, PX - 17, PX, 3, 'rgba(250,248,244,1)', '#e0e0e0');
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
/** A band in the building's accent: a deeper shade of its own paint (as most Bengaluru houses do their slabs, frames and pillars). */
function accent(g, r, x, y, w, h) {
  g.save(); g.clearRect(x, y, w, h); g.globalAlpha = 0.8; g.fillStyle = '#ffffff'; g.fillRect(x, y, w, h); g.restore();
  r.fillStyle = '#e0e0e0'; r.fillRect(x, y, w, h);
}
function solid(g, r, x, y, w, h, fill, roughness) {
  // alpha 0.9 = "not wall": the shader won't tint it with the building's paint
  g.save(); g.clearRect(x, y, w, h); g.globalAlpha = 0.9; g.fillStyle = fill; g.fillRect(x, y, w, h); g.restore();
  r.fillStyle = roughness; r.fillRect(x, y, w, h);
}
function glass(g, r, x, y, w, h) {
  const gr = g.createLinearGradient(0, y, 0, y + h); gr.addColorStop(0, '#6F93B0'); gr.addColorStop(0.5, '#3F5F7C'); gr.addColorStop(1, '#2E4862');
  solid(g, r, x, y, w, h, gr, '#2a2a2a');
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); // a painted glint across the pane
  g.fillStyle = 'rgba(255,255,255,.2)'; g.beginPath(); g.moveTo(x + w * 0.2, y); g.lineTo(x + w * 0.45, y); g.lineTo(x + w * 0.15, y + h); g.lineTo(x - w * 0.1, y + h); g.closePath(); g.fill(); g.restore();
}
function windowBay(g, r, { w = 1.6, h = 1.35, sill = 0.95, grille = true, chajja = true, frame = '#FFFFFF', box = false }) {
  const x = m2p((CELL - w) / 2), W = m2p(w), H = m2p(h), y = PX - 10 - m2p(sill) - H;
  if (box) accent(g, r, x - 18, y - 16, W + 36, H + 34); // the chunky "box elevation" frame newer houses wear
  solid(g, r, x - 5, y - 5, W + 10, H + 10, frame, '#a0a0a0');
  glass(g, r, x, y, W, H);
  solid(g, r, x + W / 2 - 2, y, 4, H, frame, '#a0a0a0'); // mullion
  if (grille) { // MS grille: plain verticals, two rails and a diamond in each half, painted dark green
    g.save(); g.globalAlpha = 0.95; g.strokeStyle = '#2E4A3C'; g.lineWidth = 2.5;
    for (let i = 1; i < 8; i++) { g.beginPath(); g.moveTo(x + i * W / 8, y); g.lineTo(x + i * W / 8, y + H); g.stroke(); }
    for (const fy of [0.33, 0.66]) { g.beginPath(); g.moveTo(x, y + H * fy); g.lineTo(x + W, y + H * fy); g.stroke(); }
    for (const fx of [0.25, 0.75]) { const cx = x + W * fx, cy = y + H / 2, dx = W * 0.16, dy = H * 0.15; g.beginPath(); g.moveTo(cx, cy - dy); g.lineTo(cx + dx, cy); g.lineTo(cx, cy + dy); g.lineTo(cx - dx, cy); g.closePath(); g.stroke(); }
    g.restore();
  }
  if (chajja) { // the concrete sunshade over every Indian window, and its shadow
    solid(g, r, x - 22, y - 30, W + 44, 12, 'rgba(250,248,244,1)', '#e0e0e0');
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(x - 22, y - 18, W + 44, 8); // its crisp shadow
  }
}

const WEATHER_GLSL = `
float h21( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float vnoise( vec2 p ) { vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( h21( i ), h21( i + vec2( 1, 0 ) ), f.x ), mix( h21( i + vec2( 0, 1 ) ), h21( i + vec2( 1, 1 ) ), f.x ), f.y ); }
`;
export function facadeMaterials() {
  const plaster = new Image(); // (no photo plaster in this style: the facades are flat paint)
  // lit: the share of windows with a light on after dark (each window decides for itself, the same every night)
  // a real painted rolling shutter (Poly Haven, CC0) for shops that are shut
  const shutter = new Image();
  const make = (draw, lit = 0.45, warm = '#ffd08a', extra = []) => {
    const t = facadeTexture(draw, plaster, extra);
    const m = new THREE.MeshStandardMaterial({ ...t, vertexColors: true, metalness: 0, emissive: new THREE.Color(warm), emissiveIntensity: 0 });
    m.userData.lit = { value: lit };
    m.onBeforeCompile = sh => { // paint colour only where the texture says "wall"
      sh.uniforms.uLit = m.userData.lit;
      // where the wall is in the world, for the weathering
      sh.vertexShader = 'varying vec3 vWPos;\n' + sh.vertexShader.replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n vWPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
      sh.fragmentShader = 'uniform float uLit;\nvarying vec3 vWPos;\n' + WEATHER_GLSL + sh.fragmentShader.replace('#include <color_fragment>',
        `#if defined( USE_COLOR ) && defined( USE_MAP )
  float wall = step( 0.95, sampledDiffuseColor.a );
  float acc = step( 0.75, sampledDiffuseColor.a ) * ( 1.0 - wall ) * step( sampledDiffuseColor.a, 0.85 );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb, wall );
  diffuseColor.rgb *= mix( vec3( 1.0 ), vColor.rgb * vColor.rgb * 0.82, acc ); // the deeper shade
  // weathering: blotchy damp and sun-fade over the plaster, rain streaks down from each floor slab,
  // splash grime near the ground, and the dark painted plinth every house stands on
  float blot = vnoise( vWPos.xz * 0.35 + vWPos.y * 0.21 ) * 0.6 + vnoise( vWPos.xz * 1.7 + vWPos.y * 0.9 ) * 0.4;
  float along = vWPos.x * 0.71 + vWPos.z * 0.69;
  float col = vnoise( vec2( along * 2.3, 0.0 ) );
  float below = fract( vWPos.y / ${STOREY.toFixed(1)} );
  float streak = smoothstep( 0.55, 0.9, col ) * smoothstep( 0.35, 0.95, below ) * 0.22;
  float grime = 1.0 - smoothstep( 0.0, 1.1, vWPos.y ) ;
  // (house style: clean walls; just a painted plinth, a darker shade of the wall)
  diffuseColor.rgb *= 1.0 - wall * step( vWPos.y, 0.45 ) * 0.38;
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
    // a newer house: a wider window in an accent box frame, no grille showing (it's behind the glass)
    house2: make((g, r) => windowBay(g, r, { w: 1.9, h: 1.45, grille: false, chajja: false, box: true }), 0.45),
    balcony: make((g, r) => {
      windowBay(g, r, { w: 0.9, h: 2.1, sill: 0.05, grille: false, frame: '#8a5a3c' }); // balcony door
      const y = PX - 10 - m2p(1.0);
      solid(g, r, 0, PX - 10 - 6, PX, 8, 'rgba(190,185,178,1)', '#d0d0d0'); // balcony slab edge
      accent(g, r, 0, y - 2, PX, 7); // the parapet-style balcony: a painted top rail...
      g.save(); g.globalAlpha = 0.95; g.fillStyle = '#3A3F44'; for (let x = 4; x < PX; x += 12) g.fillRect(x, y + 5, 3, m2p(1.0) - 12); g.restore(); // ...and steel balusters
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
    roof: surface('concrete_floor_worn_001', 4)
  };
}
/** After dark (k: 0 day .. 1 night), the windows with a light on glow. */
export function setFacadeNight(F, k) { for (const [m, b] of [[F.house, 1.6], [F.balcony, 1.6], [F.shop, 1.8], [F.office, 0.45]]) m.emissiveIntensity = b * k; } // a whole office panel is glass: dimmer, or it reads as a white block
/** Paint that real buildings out here wear. */
export const PAINT = ['#E9A27C', '#F2D27A', '#9CCFB6', '#9DC3E0', '#EFA59A', '#C3B3DE', '#F3E6CC', '#B5CE9F', '#F6BE8E', '#78B8AE', '#D98366', '#EBDDA5', '#F5EFE4', '#E6C3D3'];

/* ---------- trees: round, chunky, flat-shaded crowns ---------- */
export function leafMaterial(greens = ['#6BA84F']) {
  const m = new THREE.MeshStandardMaterial({ color: greens[0], roughness: 0.85, flatShading: true });
  const depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  return { m, depth };
}
/** A canopy of a few overlapping low-poly balls, in the same place the old leaf-card crowns sat (y 4–7 m). */
export function crownGeometry(seed = 1) {
  let s = seed * 9301 + 49297; const rnd = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const parts = [new THREE.IcosahedronGeometry(2.3, 1).translate(0, 5.4, 0)];
  for (let i = 0; i < 4; i++) {
    const a = rnd() * 6.28, rr = 1.3 + rnd() * 0.9;
    parts.push(new THREE.IcosahedronGeometry(1.25 + rnd() * 0.6, 1).translate(Math.cos(a) * rr, 4.8 + rnd() * 1.4, Math.sin(a) * rr));
  }
  return mergeGeometries(parts.map(g => g.index ? g.toNonIndexed() : g));
}
export function trunkGeometry() {
  const parts = [new THREE.CylinderGeometry(0.18, 0.3, 4.4, 6).translate(0, 2.2, 0)];
  for (const [a, t] of [[0.6, 0.5], [2.4, 0.6], [4.3, 0.45]]) {
    const b = new THREE.CylinderGeometry(0.06, 0.12, 2.2, 6); b.translate(0, 1.1, 0); b.rotateZ(t); b.rotateY(a); b.translate(0, 3.6, 0); parts.push(b);
  }
  return mergeGeometries(parts.map(g => g.toNonIndexed()));
}

/** Red-brown Deccan soil with dry grass, for everything between plots. */
export function groundMaterial() {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#C9AE86'; g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = Math.random() < 0.5 ? 'rgba(170,190,120,.25)' : 'rgba(190,150,110,.18)';
    g.beginPath(); g.ellipse(Math.random() * 512, Math.random() * 512, 30 + Math.random() * 70, 20 + Math.random() * 40, Math.random() * 3, 0, 7); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3000 / 14, 3000 / 14); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, roughness: 1 });
}
