// galli: see which cafés people are working from right now, walk there, pull up a chair.
// Streets/buildings: OpenStreetMap (public/areas/*.json). People: Supabase check-ins, or labelled examples.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AREAS, SHOW_EXAMPLES_BELOW } from './areas.js';
import { exampleCheckins, exampleComing, exampleVisitor } from './examples.js';
import { buildStreet, narrowDivided, planarUV, DRIVE as STREET_DRIVE } from './street.js';
import { loadSky, surface, facadeMaterials, setFacadeNight, PAINT, STOREY, leafMaterial, crownGeometry, trunkGeometry, groundMaterial } from './look.js';
import { connect } from './db.js';
import { AVATARS, LOOKS, LOCALS, createHuman, preload, thumbUrl, setPhoneNight } from './humans.js';
import { makeLaptop, setLaptopNight } from './laptop.js';
import { buildInterior } from './interior.js';
import { createMap } from './map2d.js';

const $ = s => document.querySelector(s);
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const LIMIT = 560;   // metres from an area's centre you can walk
const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- renderer, scene, light ---------- */
const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, innerWidth < 900 ? 1.5 : 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;

const scene = new THREE.Scene();
const SKY = new THREE.Color('#EFDCC2'); // warm haze at the horizon
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 120, 520);
const camera = new THREE.PerspectiveCamera(50, 1, 0.2, 900);
const hemi = new THREE.HemisphereLight('#DCEBFA', '#D2B48C', 0.95); scene.add(hemi); // a generous soft fill: shadows stay coloured, never black
const sun = new THREE.DirectionalLight('#FFE3BD', 2.5); // warm afternoon sun
sun.castShadow = true;
sun.shadow.mapSize.set(innerWidth > 900 ? 4096 : 2048, innerWidth > 900 ? 4096 : 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 260 });
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02;
scene.add(sun, sun.target);
const SUN_OFFSET = new THREE.Vector3(-95, 62, 70); // low sun from the west: long, warm shadows
loadSky(renderer, scene).then(() => applyTime(true));

/* ---------- day and night: the time in Bengaluru now (or ?hour=21.5 to see another time) ---------- */
const HOUR = parseFloat(new URLSearchParams(location.search).get('hour'));
function hourNow() {
  if (HOUR >= 0 && HOUR < 24) return HOUR;
  const d = new Date(); return ((d.getUTCHours() + d.getUTCMinutes() / 60 + 5.5) % 24); // IST is UTC+5:30, all year
}
// 0 in daylight, 1 at night: dusk from about 5:45 to 7 pm, dawn from 5:30 to 6:45 am
function nightAt(h) {
  const ramp = (a, b) => Math.min(1, Math.max(0, (h - a) / (b - a)));
  return h >= 12 ? ramp(17.75, 19) : 1 - ramp(5.5, 6.75);
}
const DAY = { sun: new THREE.Color('#FFD29A'), sky: hemi.color.clone(), ground: hemi.groundColor.clone(), fog: SKY.clone() };
const NIGHT = { sun: new THREE.Color('#A9BCE0'), sky: new THREE.Color('#5A6A8C'), ground: new THREE.Color('#3A2E24'), fog: new THREE.Color('#1E2738') };
let nightNow = -1;
function applyTime(force = false) {
  const k = nightAt(hourNow());
  if (!force && Math.abs(k - nightNow) < 0.005) return;
  nightNow = k;
  const e = k * k * (3 - 2 * k); // ease, so dusk doesn't fall off a cliff
  sun.intensity = 2.5 + (0.55 - 2.5) * e; sun.color.copy(DAY.sun).lerp(NIGHT.sun, e); // late sun, then moonlight
  hemi.intensity = 0.95 + (0.62 - 0.95) * e; hemi.color.copy(DAY.sky).lerp(NIGHT.sky, e); hemi.groundColor.copy(DAY.ground).lerp(NIGHT.ground, e);
  scene.fog.color.copy(DAY.fog).lerp(NIGHT.fog, e);
  if (scene.background?.isColor) scene.background.copy(scene.fog.color);
  scene.backgroundIntensity = 0.85 + (0.06 - 0.85) * e;
  scene.environmentIntensity = 0.75 + (0.2 - 0.75) * e;
  renderer.toneMappingExposure = 1 + 0.25 * e;
  street?.setNight(e);
  setFacadeNight(FACADE, e);
  setPhoneNight(e);
  setLaptopNight(e);
  indoor?.room.setNight(e);
}

/* ---------- spatial grids ---------- */
const CELL = 25;
const key = (cx, cz) => cx * 100003 + cz;
let bGrid = new Map(), rGrid = new Map();
function addToGrid(grid, minx, minz, maxx, maxz, item) {
  for (let cx = Math.floor(minx / CELL); cx <= Math.floor(maxx / CELL); cx++)
    for (let cz = Math.floor(minz / CELL); cz <= Math.floor(maxz / CELL); cz++) {
      const k = key(cx, cz); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(item);
    }
}
function near(grid, x, z, r = 1) {
  const out = [], cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) { const a = grid.get(key(cx + i, cz + j)); if (a) out.push(...a); }
  return out;
}
function pip(pts, x, z) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const buildingAt = (x, z) => {
  const a = bGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
  return a && a.find(b => x >= b.box[0] && x <= b.box[2] && z >= b.box[1] && z <= b.box[3] && pip(b.p, x, z));
};
const inBuilding = (x, z) => !!buildingAt(x, z);
function nearestRoad(x, z, filter) {
  let best = null, bd = Infinity;
  for (const s of near(rGrid, x, z, 2)) {
    if (filter && !filter(s.road)) continue;
    const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (z - s.az) * dz) / L2));
    const px = s.ax + t * dx, pz = s.az + t * dz, d = Math.hypot(x - px, z - pz);
    if (d < bd) { bd = d; best = { road: s.road, x: px, z: pz, d, dir: Math.atan2(dx, dz) }; }
  }
  return best;
}

/* ---------- shared materials ---------- */
const ROAD_STYLE = {
  motorway: ['#7E7A82', 0.055], trunk: ['#7E7A82', 0.055], motorway_link: ['#88848C', 0.05], trunk_link: ['#88848C', 0.05],
  primary: ['#85818A', 0.05], primary_link: ['#8C8890', 0.05], secondary: ['#8A868E', 0.05], tertiary: ['#938E96', 0.045],
  secondary_link: ['#938E96', 0.045], tertiary_link: ['#938E96', 0.045], unclassified: ['#9D979E', 0.04],
  residential: ['#9D979E', 0.04], living_street: ['#A29CA2', 0.04], service: ['#ABA5A8', 0.035], pedestrian: ['#D9C8A8', 0.06],
  footway: ['#DCCBAB', 0.06], path: ['#D4C29F', 0.06], steps: ['#D4C29F', 0.06]
};
const PATH_W = 2.4; // footpath width, as in street.js
const DRIVE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified']);
const FACADE = facadeMaterials();
const asphalt = surface('asphalt_02', 5);
const asphaltLane = surface('asphalt_02', 5, { color: '#E6E2DC' });
const leaves = leafMaterial();
const mats = {};
const lambert = c => (mats[c] ||= new THREE.MeshStandardMaterial({ color: c, roughness: 0.95 }));

/* ---------- world building (per area) ---------- */
let world = null, MAP = null, area = null, street = null;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), groundMaterial());
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);

function flatShape(pts, y) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); g.deleteAttribute('uv'); return g;
}
function ribbon(pts, w, y) {
  const pos = [], idx = [], hw = w / 2;
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
    const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1, nx = -dz / L * hw, nz = dx / L * hw;
    const b = pos.length / 3;
    pos.push(ax + nx, y, az + nz, ax - nx, y, az - nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz);
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g.toNonIndexed();
}
const joints = (pts, w, y) => pts.slice(1, -1).map(([x, z]) => { const c = new THREE.CircleGeometry(w / 2, 10); c.rotateX(-Math.PI / 2); c.translate(x, y, z); c.deleteAttribute('uv'); return c.toNonIndexed(); });

// One slab of a building between two heights, with UVs in metres along each wall so the facade
// texture lines up storey by storey. Paint goes in the vertex colour.
function walls(pts, y0, y1, paint) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  let g;
  try { g = new THREE.ExtrudeGeometry(shape, { depth: y1 - y0, bevelEnabled: false, steps: 1 }); } catch { return null; }
  g.rotateX(-Math.PI / 2); g.translate(0, y0, 0);
  g = g.index ? g.toNonIndexed() : g;
  const pos = g.attributes.position, n = g.attributes.normal, uv = g.attributes.uv, cols = new Float32Array(pos.count * 3);
  for (let v = 0; v < pos.count; v++) {
    const nx = n.getX(v), nz = n.getZ(v);
    if (Math.abs(n.getY(v)) < 0.5) uv.setXY(v, pos.getX(v) * -nz + pos.getZ(v) * nx, pos.getY(v));
    else uv.setXY(v, 0.02, 0.5); // caps sit under the roof slab
    cols[v * 3] = paint.r; cols[v * 3 + 1] = paint.g; cols[v * 3 + 2] = paint.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return g;
}
const paintOf = seed => new THREE.Color(PAINT[Math.floor(hash(seed) * PAINT.length)]);

/* ---- what sits on and against a Bengaluru building: parapets, the stair room on the roof, solar water heaters, AC units ---- */
/** Outward normal of each edge of a footprint (whichever way it is wound). */
function edgesOut(pts) {
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length];
    if (ax === bx && az === bz) continue;
    const L = Math.hypot(bx - ax, bz - az); if (L < 0.3) continue;
    let nx = (bz - az) / L, nz = -(bx - ax) / L;
    if (pip(pts, (ax + bx) / 2 + nx * 0.2, (az + bz) / 2 + nz * 0.2)) { nx = -nx; nz = -nz; }
    out.push({ ax, az, bx, bz, L, ux: (bx - ax) / L, uz: (bz - az) / L, nx, nz });
  }
  return out;
}
/** Vertical and flat quads with metre UVs and one paint colour, as a non-indexed geometry. */
function quadsGeo(quads, paint) {
  const pos = [], uv = [], col = [];
  for (const q of quads) { // q: four corners [x,y,z], in order round the quad, and their uvs
    const [a, b, c, d] = q.p, [ta, tb, tc, td] = q.uv;
    pos.push(...a, ...b, ...c, ...a, ...c, ...d); uv.push(...ta, ...tb, ...tc, ...ta, ...tc, ...td);
    for (let k = 0; k < 6; k++) col.push(paint.r, paint.g, paint.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals(); return g;
}
/** A low wall round the edge of a flat roof, as on nearly every building here: outer face, inner face, coping. */
function parapet(pts, y, ht, paint) {
  const t = 0.14, quads = [];
  for (const e of edgesOut(pts)) {
    // run each piece a little past the corner so neighbours overlap instead of leaving a slit
    const ax = e.ax - e.ux * t, az = e.az - e.uz * t, bx = e.bx + e.ux * t, bz = e.bz + e.uz * t, L = e.L + 2 * t;
    const ix = -e.nx * t, iz = -e.nz * t, o = 0.02; // sits a hair proud of the wall below
    const A = [ax + e.nx * o, y, az + e.nz * o], B = [bx + e.nx * o, y, bz + e.nz * o], B1 = [bx + e.nx * o, y + ht, bz + e.nz * o], A1 = [ax + e.nx * o, y + ht, az + e.nz * o];
    const a = [ax + ix, y, az + iz], b = [bx + ix, y, bz + iz], b1 = [bx + ix, y + ht, bz + iz], a1 = [ax + ix, y + ht, az + iz];
    quads.push({ p: [A, B, B1, A1], uv: [[0, y], [L, y], [L, y + ht], [0, y + ht]] });   // outside
    quads.push({ p: [b, a, a1, b1], uv: [[L, y], [0, y], [0, y + ht], [L, y + ht]] });   // inside, facing the roof
    quads.push({ p: [A1, B1, b1, a1], uv: [[0, 0], [L, 0], [L, t], [0, t]] });           // coping
  }
  return quadsGeo(quads, paint);
}
/** A box from its footprint centre, size and heading (for the stair room on the roof). */
function boxQuads(cx, y, cz, w, d, h, a, paint) {
  const ux = Math.cos(a), uz = -Math.sin(a), corners = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([p, q]) => [cx + ux * p - uz * q, cz + uz * p + ux * q]);
  const quads = [];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i], [bx, bz] = corners[(i + 1) % 4], L = Math.hypot(bx - ax, bz - az);
    quads.push({ p: [[bx, y, bz], [ax, y, az], [ax, y + h, az], [bx, y + h, bz]], uv: [[L, y], [0, y], [0, y + h], [L, y + h]] });
  }
  quads.push({ p: [[corners[0][0], y + h, corners[0][1]], [corners[3][0], y + h, corners[3][1]], [corners[2][0], y + h, corners[2][1]], [corners[1][0], y + h, corners[1][1]]], uv: [[0, 0], [0, d], [w, d], [w, 0]] });
  return quadsGeo(quads, paint);
}
/** Paint each part of a little model its own colour, so a whole instanced thing needs one material. */
function painted(parts) {
  return mergeGeometries(parts.map(([g, c]) => {
    g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
    const col = new THREE.Color(c), a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
  }));
}
// an AC outdoor unit on a bracket: white box, dark round fan grille on the front (+z)
const AC_GEO = painted([
  [new THREE.BoxGeometry(0.82, 0.56, 0.3).translate(0, 0, 0.17), '#e6e4df'],
  [new THREE.CylinderGeometry(0.2, 0.2, 0.02, 16).rotateX(Math.PI / 2).translate(-0.12, 0, 0.33), '#3a3b3d'],
  [new THREE.BoxGeometry(0.04, 0.04, 0.36).translate(-0.33, -0.3, 0.18), '#4b4d50'],
  [new THREE.BoxGeometry(0.04, 0.04, 0.36).translate(0.33, -0.3, 0.18), '#4b4d50']
]);
// a solar water heater: tilted dark-blue panels on a steel frame, a white tank along the top (heads +z)
const SOLAR_GEO = painted([
  [new THREE.BoxGeometry(2.0, 0.06, 1.8).rotateX(0.45).translate(0, 0.75, 0), '#22324a'],
  [new THREE.CylinderGeometry(0.26, 0.26, 2.1, 12).rotateZ(Math.PI / 2).translate(0, 1.35, -0.85), '#dcdcd8'],
  [new THREE.BoxGeometry(0.05, 1.3, 0.05).translate(-0.95, 0.65, -0.85), '#8e9399'],
  [new THREE.BoxGeometry(0.05, 1.3, 0.05).translate(0.95, 0.65, -0.85), '#8e9399'],
  [new THREE.BoxGeometry(0.05, 0.4, 0.05).translate(-0.95, 0.2, 0.8), '#8e9399'],
  [new THREE.BoxGeometry(0.05, 0.4, 0.05).translate(0.95, 0.2, 0.8), '#8e9399']
]);
// the MS gate in a compound wall: a frame and vertical bars, painted dark (3 m wide, along +x)
const GATE_GEO = painted([
  [new THREE.BoxGeometry(3.0, 0.07, 0.06).translate(0, 1.45, 0), '#2F3336'],
  [new THREE.BoxGeometry(3.0, 0.07, 0.06).translate(0, 0.12, 0), '#2F3336'],
  [new THREE.BoxGeometry(3.0, 0.05, 0.05).translate(0, 0.8, 0), '#2F3336'],
  ...Array.from({ length: 19 }, (_, i) => [new THREE.BoxGeometry(0.035, 1.36, 0.035).translate(-1.44 + i * 0.16, 0.78, 0), '#2F3336']),
  [new THREE.BoxGeometry(0.03, 1.44, 0.07).translate(0, 0.78, 0), '#2F3336']
]);
// a clothes line on the terrace: two steel poles, a line, and the day's washing (along +x)
const CLOTHES_GEO = painted([
  [new THREE.CylinderGeometry(0.025, 0.025, 1.8, 5).translate(-1.6, 0.9, 0), '#8E9399'],
  [new THREE.CylinderGeometry(0.025, 0.025, 1.8, 5).translate(1.6, 0.9, 0), '#8E9399'],
  [new THREE.BoxGeometry(3.2, 0.012, 0.012).translate(0, 1.75, 0), '#d0d0d0'],
  ...[['#C0392B', -1.15, 0.7, 0.55], ['#F1C40F', -0.55, 0.5, 0.75], ['#2E86C1', 0.05, 0.6, 0.6], ['#FFFFFF', 0.6, 0.45, 0.5], ['#8E44AD', 1.1, 0.5, 0.95]]
    .map(([c, x, w, h]) => [new THREE.BoxGeometry(w, h, 0.02).translate(x, 1.75 - h / 2, 0), c])
]);
// a terracotta pot with a plant in it, as lines every Bengaluru terrace and balcony ledge
const POT_GEO = painted([
  [new THREE.CylinderGeometry(0.2, 0.14, 0.3, 8).translate(0, 0.15, 0), '#B5562F'],
  [new THREE.IcosahedronGeometry(0.3, 0).translate(0, 0.5, 0), '#5E9B45']
]);
/** A hipped roof of Mangalore tiles over an oriented rectangle (centre, size, heading), with eaves. */
function hipRoof(cx, y, cz, w, d, a, over = 0.45) {
  const W = w / 2 + over, D = d / 2 + over, rise = Math.min(w, d) * 0.32, ridge = Math.max(0, W - D);
  const ux = Math.cos(a), uz = -Math.sin(a), P = (p, h, q) => [cx + ux * p - uz * q, y + h, cz + uz * p + ux * q];
  const A = P(-W, 0, -D), B = P(W, 0, -D), C = P(W, 0, D), E = P(-W, 0, D), R1 = P(-ridge, rise, 0), R2 = P(ridge, rise, 0);
  const sl = Math.hypot(D, rise), sw = Math.hypot(W - ridge, rise);
  const quads = [
    { p: [A, R1, R2, B], uv: [[0, 0], [W - ridge, sl], [W + ridge, sl], [2 * W, 0]] },
    { p: [C, R2, R1, E], uv: [[0, 0], [W - ridge, sl], [W + ridge, sl], [2 * W, 0]] },
    { p: [B, R2, R2, C], uv: [[0, 0], [D, sw], [D, sw], [2 * D, 0]] },
    { p: [E, R1, R1, A], uv: [[0, 0], [D, sw], [D, sw], [2 * D, 0]] }
  ];
  const g = quadsGeo(quads, new THREE.Color('#ffffff'));
  // quadsGeo winds a,b,c / a,c,d: make sure the slopes face up and out (double-sided anyway)
  return g;
}
/** Oriented size of a footprint along its first long edge: centre, w, d, heading. */
function orientedBox(pts) {
  let best = null;
  for (let i = 0; i < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % pts.length], L = Math.hypot(bx - ax, bz - az); if (!best || L > best.L) best = { L, ux: (bx - ax) / L, uz: (bz - az) / L }; }
  const { ux, uz } = best; let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
  for (const [x, z] of pts) { const p = x * ux + z * uz, q = -x * uz + z * ux; p0 = Math.min(p0, p); p1 = Math.max(p1, p); q0 = Math.min(q0, q); q1 = Math.max(q1, q); }
  const pc = (p0 + p1) / 2, qc = (q0 + q1) / 2;
  return { cx: pc * ux - qc * uz, cz: pc * uz + qc * ux, w: p1 - p0, d: q1 - q0, a: Math.atan2(-uz, ux) };
}
// a dish antenna on a short stand
const DISH_GEO = painted([
  [new THREE.SphereGeometry(0.38, 14, 8, 0, Math.PI * 2, 0, 0.9).rotateX(-1.2).translate(0, 1.0, 0), '#ecebe7'],
  [new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6).translate(0, 0.5, 0), '#5d6064']
]);

function buildWorld() {
  const grp = new THREE.Group();
  bGrid = new Map(); rGrid = new Map();
  const inside = (x, z, m = 80) => Math.abs(x) < LIMIT + m && Math.abs(z) < LIMIT + m;

  // parks, water
  if (MAP.parks.length) { const m = new THREE.Mesh(mergeGeometries(MAP.parks.map(p => flatShape(p.p, 0.015))), lambert('#A3C287')); m.receiveShadow = true; grp.add(m); }
  if (MAP.water?.length) grp.add(new THREE.Mesh(mergeGeometries(MAP.water.map(p => flatShape(p.p, 0.02))), new THREE.MeshStandardMaterial({ color: '#6E97A3', roughness: 0.15 })));

  // roads (the two halves of a divided road narrowed first, so a median fits between them)
  narrowDivided(MAP);
  const byColor = {}, dashes = [];
  for (const road of MAP.roads) {
    const [color, y] = ROAD_STYLE[road.t] || ROAD_STYLE.residential;
    (byColor[color + '|' + y] ||= []).push(ribbon(road.p, road.w, y), ...joints(road.p, road.w, y));
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, az] = road.p[i], [bx, bz] = road.p[i + 1];
      addToGrid(rGrid, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), { road, ax, az, bx, bz });
    }
  }
  for (const [k, geos] of Object.entries(byColor)) {
    const [color] = k.split('|'), paved = !['#D9C8A8', '#DCCBAB', '#D4C29F'].includes(color);
    const g = mergeGeometries(geos); if (paved) planarUV(g, 1);
    const lane = ['#9D979E', '#A29CA2', '#ABA5A8'].includes(color); // side lanes are dustier than main roads
    const m = new THREE.Mesh(g, paved ? (lane ? asphaltLane : asphalt) : lambert(color));
    m.receiveShadow = true; grp.add(m);
  }

  // buildings: painted plaster with sunshades and grilles, shops at street level on busy roads,
  // glass on the tall tech-park blocks, a flat roof with a black water tank on most
  const byStyle = { house: [], house2: [], balcony: [], shop: [], office: [] }, roofs = [], tanks = [];
  const plain = [], acs = [], solars = [], dishes = [], tiles = [], gates = [], clothes = [], pots = [];
  const WHITE = new THREE.Color('#F4F1EA');
  /** The compound wall along a house's street side, with an MS gate (and gate pillars) in it. */
  function compoundWall(b, seed, paint) {
    for (const e of edgesOut(b.p)) {
      if (e.L < 4.5) continue;
      const mx = (e.ax + e.bx) / 2, mz = (e.az + e.bz) / 2;
      const r = nearestRoad(mx, mz, rd => DRIVE.has(rd.t) || rd.t === 'living_street'); if (!r) continue;
      const gap = r.d - (r.road.w / 2 + PATH_W); if (gap < 1.4 || gap > 7) continue;
      // the edge must face the road: a step outward from it gets nearer the road
      const r2 = nearestRoad(mx + e.nx, mz + e.nz, rd => rd === r.road); if (!r2 || r2.d > r.d - 0.8) continue;
      const off = gap - 0.3, wx = e.nx * off, wz = e.nz * off;
      const A = [e.ax + wx - e.ux * 0.2, e.az + wz - e.uz * 0.2], L = e.L + 0.4;
      const at = t => [A[0] + e.ux * t, A[1] + e.uz * t];
      let clear = true;
      for (let t = 0; t <= L; t += 1) { const [x, z] = at(t); if (inBuilding(x, z) || (() => { const q = nearestRoad(x, z); return q && q.d < q.road.w / 2 + PATH_W; })()) { clear = false; break; } }
      if (!clear) continue;
      const a = Math.atan2(-e.uz, e.ux), gw = 3.0, g0 = Math.max(0.6, Math.min(L - gw - 0.6, L * (0.25 + hash(seed * 43) * 0.5) - gw / 2));
      const seg = (t0, t1) => { if (t1 - t0 < 0.1) return; const [x, z] = at((t0 + t1) / 2); plain.push(boxQuads(x, 0, z, t1 - t0, 0.2, 1.3, a, paint)); const [x2, z2] = [x, z]; plain.push(boxQuads(x2, 1.3, z2, t1 - t0 + 0.06, 0.28, 0.06, a, WHITE)); };
      seg(0, g0 - 0.2); seg(g0 + gw + 0.2, L);
      for (const t of [g0 - 0.2, g0 + gw + 0.2]) { const [x, z] = at(t); plain.push(boxQuads(x, 0, z, 0.4, 0.4, 1.65, a, paint)); plain.push(boxQuads(x, 1.65, z, 0.5, 0.5, 0.1, a, WHITE)); }
      const [gx, gz] = at(g0 + gw / 2); gates.push([gx, 0, gz, a]);
      return; // one street side is enough
    }
  }
  function addBuilding(b, seed) {
    const paint = paintOf(seed), h = b.h, s = hash(seed * 1.7);
    const cx = (b.box[0] + b.box[2]) / 2, cz = (b.box[1] + b.box[3]) / 2;
    const tall = h >= 19;
    const upper = tall && s < 0.75 ? 'office' : s < 0.22 ? 'balcony' : s < 0.5 ? 'house2' : 'house';
    const tiled = b.tiled || (!b.filler && h <= 4.6 && !tall);
    const main = nearestRoad(cx, cz, rd => rd.w >= 9 && DRIVE.has(rd.t));
    const shopFront = !tall && h >= 5.5 && main && main.d < 22;
    // ground floor: a shop on a busy road, otherwise plain windows (never a balcony at street level)
    const groundStyle = shopFront ? 'shop' : upper === 'office' ? 'office' : 'house';
    const g0 = walls(b.p, 0, Math.min(STOREY, h), paint); if (g0) byStyle[groundStyle].push(g0);
    if (h > STOREY + 0.5) { const g = walls(b.p, STOREY, h, paint); if (g) byStyle[upper].push(g); }
    const area = (b.box[2] - b.box[0]) * (b.box[3] - b.box[1]);
    if (!shopFront && !tall) compoundWall(b, seed, paint);
    if (tiled) { // an older house: a hipped roof of red Mangalore tiles, no terrace
      const o = orientedBox(b.p); if (o.w < 30 && o.d < 30) { tiles.push(hipRoof(o.cx, h > STOREY + 0.5 ? h : Math.min(h, STOREY), o.cz, o.w, o.d, o.a)); return; }
    }
    const r = flatShape(b.p, h + 0.03); planarUV(r, 1); roofs.push(r);
    // the parapet round the roof (glass towers get a slim one), and on most houses the stair room that opens onto the roof
    try { plain.push(parapet(b.p, h, tall ? 0.6 : 0.95, paint)); } catch {}
    if (!tall && area > 70 && hash(seed * 13.7) < 0.55) {
      const w = 2.6, d = 3.1, a = Math.atan2(-(b.p[1][1] - b.p[0][1]), b.p[1][0] - b.p[0][0]);
      const sx = cx + (hash(seed * 17) - 0.5) * (b.box[2] - b.box[0]) * 0.35, sz = cz + (hash(seed * 19) - 0.5) * (b.box[3] - b.box[1]) * 0.35;
      const ux = Math.cos(a), uz = -Math.sin(a);
      if ([[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([p, q]) => pip(b.p, sx + ux * p * (w / 2 + 0.3) - uz * q * (d / 2 + 0.3), sz + uz * p * (w / 2 + 0.3) + ux * q * (d / 2 + 0.3))))
      { plain.push(boxQuads(sx, h, sz, w, d, 2.5, a, paint)); if (hash(seed * 47) < 0.45) tiles.push(hipRoof(sx, h + 2.5, sz, w, d, a, 0.35)); }
    }
    // the terrace: a clothes line, and pots along the parapet
    if (!tall && area > 60) {
      const o = orientedBox(b.p), ux = Math.cos(o.a), uz = -Math.sin(o.a);
      if (hash(seed * 53) < 0.35 && o.w > 5 && o.d > 3) { const q = (hash(seed * 59) - 0.5) * o.d * 0.4, x = o.cx - uz * q, z = o.cz + ux * q; if (pip(b.p, x, z)) clothes.push([x, h, z, o.a]); }
      if (hash(seed * 61) < 0.45) for (let k = 0; k < 4; k++) {
        const p = (k / 3 - 0.5) * (o.w - 1.4), q = o.d / 2 - 0.45, x = o.cx + ux * p - uz * q, z = o.cz + uz * p + ux * q;
        if (pip(b.p, x, z) && hash(seed * 67 + k) < 0.75) pots.push([x, h, z, k]);
      }
    }
    if (!tall && area > 60) {
      const k = hash(seed * 23.3);
      const spot = f => { const x = cx + (hash(seed * f) - 0.5) * (b.box[2] - b.box[0]) * 0.6, z = cz + (hash(seed * f * 1.3) - 0.5) * (b.box[3] - b.box[1]) * 0.6; return pip(b.p, x, z) ? [x, z] : null; };
      if (k < 0.35) { const q = spot(29); if (q) solars.push([q[0], h, q[1], Math.PI]); } // panels face south
      if (hash(seed * 31.1) < 0.3) { const q = spot(37); if (q) dishes.push([q[0], h + 0.95, q[1], hash(seed * 41) * 6]); }
    }
    // AC units on the upper floors, on the wall between two windows (where every bay's pier is)
    if (upper !== 'office' && h > STOREY * 1.5) for (const e of edgesOut(b.p)) {
      if (e.L < 4) continue;
      const u0 = e.ax * -e.nz + e.az * e.nx, du = e.ux * -e.nz + e.uz * e.nx; // the facade's u along this edge (see walls())
      for (let t = 0.8; t < e.L - 0.8; t += 0.25) {
        const u = u0 + du * t; if (Math.abs(((u % 3.2) + 3.2) % 3.2) > 0.13) continue; // a pier, between windows
        for (let f = 1; (f + 1) * STOREY <= h + 0.1; f++) {
          if (hash(seed * 3 + t * 7.7 + f * 13.1) > 0.14) continue;
          acs.push([e.ax + e.ux * t + e.nx * 0.02, f * STOREY + 1.0, e.az + e.uz * t + e.nz * 0.02, Math.atan2(e.nx, e.nz)]);
        }
        t += 2.6;
      }
    }
    if (!tall && area > 50 && hash(seed * 3.1) < 0.7) {
      const tx = cx + (hash(seed * 5) - 0.5) * (b.box[2] - b.box[0]) * 0.4, tz = cz + (hash(seed * 7) - 0.5) * (b.box[3] - b.box[1]) * 0.4;
      if (pip(b.p, tx, tz)) tanks.push([tx, h, tz, hash(seed * 11)]);
    }
  }
  MAP.buildings.forEach((b, i) => {
    let minx = Infinity, minz = Infinity, maxx = -Infinity, maxz = -Infinity;
    for (const [x, z] of b.p) { minx = Math.min(minx, x); minz = Math.min(minz, z); maxx = Math.max(maxx, x); maxz = Math.max(maxz, z); }
    if (!inside(minx, minz, 200)) return;
    b.box = [minx, minz, maxx, maxz];
    addToGrid(bGrid, minx, minz, maxx, maxz, b);
  });
  MAP.buildings.forEach((b, i) => { if (b.box && inside(b.box[0], b.box[1], 200)) addBuilding(b, i); });

  // OpenStreetMap is patchy out east: line empty street frontage with plausible buildings
  // so a street with three mapped buildings doesn't look like a car park.
  let filled = 0;
  for (const road of MAP.roads) {
    if (!['residential', 'tertiary', 'secondary', 'primary', 'unclassified', 'living_street', 'trunk'].includes(road.t)) continue;
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, az] = road.p[i], [bx, bz] = road.p[i + 1];
      const L = Math.hypot(bx - ax, bz - az); if (L < 12) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
      for (let d = 7; d < L - 7; d += 13) {
        for (const side of [1, -1]) {
          const s = hash(ax * 13.1 + az * 7.7 + d * side);
          if (s < 0.12) continue; // the odd gap reads as a plot or a gate
          const main = road.w >= 9, yard = main ? 0 : 1.6 + hash(s * 9) * 1.6; // side-street houses stand back behind a compound wall
          const wid = 9 + s * 4, dep = 10 + hash(s) * 6 - yard, setback = road.w / 2 + 2.2 + yard;
          const cx = ax + ux * d + nx * side * (setback + dep / 2), cz = az + uz * d + nz * side * (setback + dep / 2);
          if (!inside(cx, cz, 120)) continue;
          const corners = [[-wid / 2, -dep / 2], [wid / 2, -dep / 2], [wid / 2, dep / 2], [-wid / 2, dep / 2]]
            .map(([a, b]) => [cx + ux * a + nx * side * b, cz + uz * a + nz * side * b]);
          const probe = [...corners, [cx, cz]];
          if (probe.some(([x, z]) => inBuilding(x, z))) continue;
          if (probe.some(([x, z]) => { const r = nearestRoad(x, z); return r && r.d < r.road.w / 2 + 1.2; })) continue;
          if (MAP.parks.some(p => pip(p.p, cx, cz))) continue;
          const old = !main && hash(s * 5) < 0.14; // an old single-storey house with a tiled roof
          const h = old ? 3.2 : 6.5 + Math.floor(hash(s * 3) * 3) * 3.3 + (road.w >= 10 ? 3.3 : 0);
          const b = { p: corners, h, tiled: old, box: [Math.min(...corners.map(c => c[0])), Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[0])), Math.max(...corners.map(c => c[1]))], filler: true };
          addToGrid(bGrid, b.box[0], b.box[1], b.box[2], b.box[3], b);
          addBuilding(b, s * 1000); filled++;
        }
      }
    }
  }
  for (const [style, list] of Object.entries(byStyle)) for (let i = 0; i < list.length; i += 600) {
    const m = new THREE.Mesh(mergeGeometries(list.slice(i, i + 600)), FACADE[style]);
    m.castShadow = m.receiveShadow = true; grp.add(m);
  }
  const plainM = surface('painted_plaster_wall', 2.5, { normalScale: 0.6 }); plainM.vertexColors = true;
  plainM.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb = mix( vec3( 0.86 ), diffuseColor.rgb, 0.55 ) * 1.05;'); };
  for (let i = 0; i < plain.length; i += 800) { const m = new THREE.Mesh(mergeGeometries(plain.slice(i, i + 800)), plainM); m.castShadow = m.receiveShadow = true; grp.add(m); }
  const things = (geo, list, scale = 1) => {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }), list.length), o = new THREE.Object3D();
    list.forEach(([x, y, z, a], i) => { o.position.set(x, y, z); o.rotation.set(0, a, 0); o.scale.setScalar(scale); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.castShadow = true; grp.add(im);
  };
  things(AC_GEO, acs); things(SOLAR_GEO, solars); things(DISH_GEO, dishes); things(GATE_GEO, gates); things(CLOTHES_GEO, clothes); things(POT_GEO, pots);
  if (tiles.length) { const tm = surface('mangalore_tile', 1.6); tm.side = THREE.DoubleSide; for (let i = 0; i < tiles.length; i += 800) { const m = new THREE.Mesh(mergeGeometries(tiles.slice(i, i + 800)), tm); m.castShadow = m.receiveShadow = true; grp.add(m); } }
  console.info(`[galli] Bengaluru houses: ${tiles.length} tiled roofs, ${gates.length} gates, ${clothes.length} clothes lines, ${pots.length} pots`);
  console.info(`[galli] buildings: ${plain.length} parapets and stair rooms, ${acs.length} AC units, ${solars.length} solar heaters, ${dishes.length} dishes`);
  for (let i = 0; i < roofs.length; i += 800) { const m = new THREE.Mesh(mergeGeometries(roofs.slice(i, i + 800)), FACADE.roof); m.receiveShadow = true; m.castShadow = true; grp.add(m); }
  if (tanks.length) { // the black plastic water tank on nearly every Bengaluru roof
    const tank = new THREE.InstancedMesh(mergeGeometries([new THREE.CylinderGeometry(0.62, 0.66, 1.15, 16).translate(0, 0.58, 0), new THREE.CylinderGeometry(0.3, 0.62, 0.22, 16).translate(0, 1.26, 0)]),
      new THREE.MeshStandardMaterial({ color: '#1d1e20', roughness: 0.55 }), tanks.length);
    const o = new THREE.Object3D();
    tanks.forEach(([x, y, z, k], i) => { o.position.set(x, y, z); o.scale.setScalar(0.85 + k * 0.4); o.updateMatrix(); tank.setMatrixAt(i, o.matrix); });
    tank.castShadow = true; grp.add(tank);
  }

  // trees
  const spots = [];
  MAP.roads.forEach((road, ri) => {
    if (!['residential', 'tertiary', 'secondary', 'primary', 'living_street', 'unclassified', 'trunk'].includes(road.t)) return;
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, az] = road.p[i], [bx, bz] = road.p[i + 1];
      const L = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / L, nz = (bx - ax) / L;
      for (let d = 6; d < L - 4; d += 12) {
        const side = (Math.floor(d / 12) + ri) % 2 ? 1 : -1, off = road.w / 2 + 1.2;
        const x = ax + (bx - ax) * d / L + nx * off * side, z = az + (bz - az) * d / L + nz * off * side;
        // (not on another road, or the median of a divided one: the inner side of each half is the middle of the road)
        const other = nearestRoad(x, z, rd => rd !== road && DRIVE.has(rd.t) && rd.w >= 4);
        if (other && other.d < other.road.w / 2 + 2.5) continue;
        if (inside(x, z) && !inBuilding(x, z) && hash(x * 7 + z) > 0.3) spots.push([x, z, 0.8 + hash(x + z * 3) * 0.7]);
      }
    }
  });
  MAP.parks.forEach((p, k) => {
    let [minx, minz, maxx, maxz] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of p.p) { minx = Math.min(minx, x); minz = Math.min(minz, z); maxx = Math.max(maxx, x); maxz = Math.max(maxz, z); }
    const n = Math.min(70, ((maxx - minx) * (maxz - minz)) / 160);
    for (let i = 0; i < n; i++) { const x = minx + hash(k * 999 + i) * (maxx - minx), z = minz + hash(k * 777 + i * 3.1) * (maxz - minz); if (pip(p.p, x, z)) spots.push([x, z, 0.9 + hash(i) * 0.8]); }
  });
  const trunk = new THREE.InstancedMesh(trunkGeometry(), new THREE.MeshStandardMaterial({ color: '#5e4a3a', roughness: 1 }), spots.length);
  const crown = new THREE.InstancedMesh(crownGeometry(3), leaves.m, spots.length);
  crown.customDepthMaterial = leaves.depth;
  const greens = ['#ffffff', '#e6f0d8', '#d4e4c4', '#f2f6e8', '#c8d8b4'].map(c => new THREE.Color(c));
  const o = new THREE.Object3D();
  spots.forEach(([x, z, s], i) => {
    o.position.set(x, 0, z); o.rotation.set(0, hash(i) * 6.28, 0); o.scale.set(s * (0.9 + hash(i * 3) * 0.3), s, s * (0.9 + hash(i * 5) * 0.3)); o.updateMatrix();
    trunk.setMatrixAt(i, o.matrix); crown.setMatrixAt(i, o.matrix); crown.setColorAt(i, greens[i % greens.length]);
  });
  trunk.castShadow = crown.castShadow = true;
  grp.add(trunk, crown);

  // footpaths, markings, signals, lamps, signboards, café fronts, traffic
  street = buildStreet(MAP, { nearestRoad, inBuilding, buildingsNear: (x, z) => near(bGrid, x, z, 1), hash, LIMIT }, grp);
  applyTime(true); // the new street's lamps and signs, lit or not

  console.info(`[galli] ${area.name}: ${MAP.buildings.length} mapped + ${filled} filled buildings, ${spots.length} trees`);
  return grp;
}
function disposeWorld() {
  if (!world) return;
  scene.remove(world);
  world.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  world = null;
}

/* ---------- places: what each kind of shop is called, its icon, and its label style ---------- */
const PLACE_KIND = {
  pg: ['🛏️', 'PG', 'stay'], hotel: ['🏨', 'Hotel', 'stay'], stay: ['🏢', 'Serviced apartments', 'stay'],
  mobile_phone: ['📱', 'Mobiles & repairs', 'shop'], electronics: ['🔌', 'Electronics', 'shop'], computer: ['💻', 'Computers', 'shop'],
  supermarket: ['🛒', 'Supermarket', 'shop'], convenience: ['🛒', 'Store', 'shop'], greengrocer: ['🥬', 'Vegetables & fruit', 'shop'], department_store: ['🛍️', 'Store', 'shop'],
  bakery: ['🥐', 'Bakery', 'food'], tea: ['🫖', 'Chai', 'food'], kiosk: ['🫖', 'Stall', 'food'], restaurant: ['🍽️', 'Restaurant', 'food'], fast_food: ['🍔', 'Quick bites', 'food'],
  ice_cream: ['🍦', 'Ice cream', 'food'], pub: ['🍺', 'Pub', 'food'], bar: ['🍸', 'Bar', 'food'], confectionery: ['🍬', 'Sweets', 'food'], pastry: ['🧁', 'Pastries', 'food'],
  pharmacy: ['💊', 'Pharmacy', 'shop'], chemist: ['💊', 'Chemist', 'shop'], hairdresser: ['💇', 'Salon', 'shop'], beauty: ['💅', 'Beauty', 'shop'], laundry: ['🧺', 'Laundry', 'shop'], dry_cleaning: ['🧺', 'Dry cleaning', 'shop'],
  clothes: ['👕', 'Clothes', 'shop'], optician: ['👓', 'Optician', 'shop'], mall: ['🏬', 'Mall', 'shop'], atm: ['🏧', 'ATM', 'shop'], bank: ['🏦', 'Bank', 'shop'], hospital: ['🏥', 'Hospital', 'shop'], clinic: ['🩺', 'Clinic', 'shop'],
};
const pgFor = n => /ladies|women|girls/i.test(n) ? ' · ladies' : /gents|men\b|boys/i.test(n) ? ' · gents' : '';

/* ---------- labels ---------- */
const labelsEl = $('#labels');
let labels = [];
function addLabel(html, cls, getPos, maxD) { const el = document.createElement('div'); el.className = 'tag ' + cls; el.innerHTML = html; labelsEl.append(el); const l = { el, getPos, maxD }; labels.push(l); return l; }
function removeLabel(l) { l.el.remove(); labels = labels.filter(x => x !== l); }
const v3 = new THREE.Vector3();
let labelFrame = 0;
const labelRank = l => { const c = l.el.classList; return c.contains('me') ? 0 : c.contains('near') ? 1 : c.contains('cafe-pin') ? 2 : c.contains('place') ? 4 : 3; };
// labels never pile on top of each other: the most useful one wins, the rest hide until there's room
function updateLabels() {
  const w = innerWidth, h = innerHeight, shown = [];
  labelFrame++;
  for (const l of labels) {
    const p = l.getPos(); const d = camera.position.distanceTo(p);
    v3.copy(p).project(camera);
    const vis = d < l.maxD + 8 && v3.z < 1 && Math.abs(v3.x) < 1.1 && Math.abs(v3.y) < 1.1;
    if (!vis) { if (l.el.style.display !== 'none') l.el.style.display = 'none'; continue; }
    if (l.el.style.display === 'none') { l.el.style.display = ''; l.w = 0; }
    l.d = d; l.sx = (v3.x + 1) / 2 * w; l.sy = (1 - v3.y) / 2 * h;
    shown.push(l);
  }
  for (const l of shown) if (!l.w || labelFrame - l.mt > 20) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; l.mt = labelFrame; }
  shown.sort((a, b) => labelRank(a) - labelRank(b) || a.d - b.d);
  const placed = [], pad = 4;
  for (const l of shown) {
    const r = [l.sx - l.w / 2 - pad, l.sy - l.h - pad, l.sx + l.w / 2 + pad, l.sy + pad];
    const clash = placed.some(q => r[0] < q[2] && r[2] > q[0] && r[1] < q[3] && r[3] > q[1]);
    if (clash) { if (l.el.style.visibility !== 'hidden') l.el.style.visibility = 'hidden'; continue; }
    placed.push(r);
    l.el.style.visibility = '';
    l.el.style.opacity = Math.max(0, Math.min(1, (l.maxD + 8 - l.d) / 10));
    l.el.style.transform = `translate(${l.sx}px, ${l.sy}px) translate(-50%, -100%)`;
  }
}

/* ---------- people ---------- */
let people = [];
let poiByName = new Map();
// footpaths are raised: stand on top of them, not inside them
function groundY(x, z) {
  if (!street || Math.abs(x) > 1500) return 0; // café rooms sit far from the street, on flat floor
  if (street.onMedian(x, z)) return street.kerb; // the island between the two halves of a divided road
  const r = nearestRoad(x, z, rd => STREET_DRIVE.has(rd.t) && rd.w >= 6);
  return r && r.d > r.road.w / 2 + 0.05 && r.d < r.road.w / 2 + street.pathW ? street.kerb : 0;
}
function standOutside(px, pz, seed) {
  const r = nearestRoad(px, pz, rd => rd.w >= 4) || nearestRoad(px, pz);
  if (!r) return [px, pz];
  const vx = px - r.x, vz = pz - r.z, L = Math.hypot(vx, vz) || 1;
  const off = r.road.w / 2 + 1.1;
  for (const k of [1, 0.7, 0.4, 0]) {
    const x = r.x + vx / L * off * k + (hash(seed) - 0.5) * 2, z = r.z + vz / L * off * k + (hash(seed + 1) - 0.5) * 2;
    if (!inBuilding(x, z)) return [x, z];
  }
  return [r.x, r.z];
}
const until = iso => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
function tagHtml(d, { isMe, example, checkin, heading, arrived, leaving, say }) {
  const bubble = say ? esc(say) : leaving ? '👋 Heading out' : arrived ? '☕ Just got here' : heading ? `🚶 On the way to ${esc(heading)}` : checkin?.topic ? `💬 ${esc(checkin.topic)}` : d.note ? `${esc(d.emoji || '💬')} ${esc(d.note)}` : '';
  return `${example ? '<span class="ex">EXAMPLE</span>' : ''}${bubble ? `<span class="bubble">${bubble}</span>` : ''}<span class="nm">${esc(d.name)}${isMe ? ' (you)' : ''}</span>${d.role ? `<span class="rl">${esc(d.role)}${d.company ? ' · ' + esc(d.company) : ''}</span>` : ''}${d.open_to_work ? '<span class="open">OPEN TO WORK</span>' : ''}`;
}
function addPerson(d, x, z, { isMe = false, example = false, checkin = null, face = null, heading = null } = {}) {
  const p = { data: d, isMe, example, checkin, root: new THREE.Group(), human: null, loading: false, phase: hash(d.name) * 10, next: 2 + hash(d.name) * 8, fixedFace: face !== null,
    tagOpts: { isMe, example, checkin, heading }, sitW: 0, lean: 0, animSpeed: 0, greetT: 0 };
  p.root.position.set(x, groundY(x, z), z);
  p.root.rotation.y = face ?? hash(d.name + 'r') * 6.28;
  scene.add(p.root);
  const head = new THREE.Vector3();
  p.label = addLabel(tagHtml(d, p.tagOpts), isMe ? 'me' : (example ? 'person example' : 'person'), () => isMe && player ? head.set(player.position.x, player.position.y + 2.15, player.position.z) : head.set(p.root.position.x, p.root.position.y + 2.15 - 0.5 * p.sitW, p.root.position.z), checkin && !isMe ? 9 : 30);
  people.push(p);
  return p;
}
// Only people near you get a full 3D body; the rest are a dot on the map and a count on the café.
function lodPeople() {
  for (const p of people) {
    const d = Math.hypot(p.root.position.x - me.x, p.root.position.z - me.z);
    if (p.isMe) continue; // you are already on screen as the person you walk
    if (d < 110 && !p.human && !p.loading) {
      p.loading = true;
      createHuman(p.data.avatar, 1 + Math.floor(hash((p.data.id || '') + p.data.name) * (LOOKS - 1))).then(h => { p.loading = false; if (!people.includes(p)) return h.dispose(); p.human = h; p.root.add(h.root); h.setSit(p.sitW, p.lean); })
        .catch(e => { p.loading = false; console.warn('[galli] could not load avatar', p.data.avatar, e); });
    } else if (d > 160 && p.human) { p.root.remove(p.human.root); p.human.dispose(); p.human = null; }
  }
}
function removePerson(p) {
  scene.remove(p.root); removeLabel(p.label); p.human?.dispose();
  people = people.filter(x => x !== p);
}
function clearPeople() { [...people].forEach(removePerson); }

/* ---------- you ---------- */
const me = { x: 0, z: 0, yaw: 0, speed: 0, avatar: localStorage.getItem('galli.avatar') || ['m7', 'm8', 'm9', 'm10', 'f6', 'f7', 'f8'][Math.floor(Math.random() * 7)] };
let player = null, playerHuman = null;
async function setPlayerAvatar(id) {
  me.avatar = AVATARS[id] ? id : 'm1';
  localStorage.setItem('galli.avatar', me.avatar);
  const h = await createHuman(me.avatar);
  if (player) { scene.remove(player); playerHuman?.dispose(); }
  playerHuman = h; player = h.root; scene.add(player);
}

/* ---------- data: profiles + café check-ins ---------- */
let db = null, myProfile = null, myPin = null, myCheckin = null, myComing = null;
const live = new Map(); // profile id -> person
let cafes = [];          // café spots in this area, with who is there
let cafeLabels = [];

function seatsFor(cafe) {
  const seats = [];
  for (const t of cafe.tables) for (let k = 0; k < 4; k++) {
    const a = k * Math.PI / 2 + 0.4, ux = Math.sin(a), uz = Math.cos(a), tx = Math.cos(a), tz = -Math.sin(a), side = k % 2 ? 1 : -1;
    const at = (r, l) => [t.x + ux * r + tx * l * side, t.z + uz * r + tz * l * side];
    const [x, z] = at(0.75, 0);
    // near: where you stand beside the stool before sitting; out: a step back from the table, clear of the stools
    seats.push({ x, z, face: a + Math.PI, stool: true, table: t, near: at(0.75, 0.5), out: at(1.35, 0.55) });
  }
  // more people than stools: they stand along the café front, chatting
  const fx = Math.sin(cafe.face ?? 0), fz = Math.cos(cafe.face ?? 0);
  for (let k = 0; k < 12; k++) {
    const side = (k % 2 ? 1 : -1) * (1 + Math.floor(k / 2)) * 0.9;
    seats.push({ x: cafe.x + fx * 0.3 - fz * side, z: cafe.z + fz * 0.3 + fx * side, face: (cafe.face ?? 0) + (k % 2 ? -0.6 : 0.6), stool: false });
  }
  return seats;
}
function takeSeat(cafe) { for (let i = 0; i < cafe.seats.length; i++) if (!cafe.used[i]) { cafe.used[i] = true; return i; } return -1; }
function freeSeat(p) { if (p.cafe && p.seat >= 0) p.cafe.used[p.seat] = false; p.seat = -1; }

async function loadPeople() {
  clearPeople(); live.clear(); myPin = null;
  cafeLabels.forEach(removeLabel); cafeLabels = [];
  let rows = [], cks = [], coming = [];
  try { [rows, cks, coming] = await Promise.all([db.listProfiles(area.id), db.listCheckins(area.id), db.listComing(area.id).catch(() => [])]); }
  catch (e) { toast('Could not load people: ' + e.message); }
  const myId = db.user()?.id;
  myCheckin = cks.find(c => c.user_id === myId) || null;
  myComing = coming.find(c => c.user_id === myId) || null;
  cafes = [...street.cafeSpots.values()].map(c => ({ ...c, here: [], coming: [] }));
  const byId = new Map(cafes.map(c => [c.id, c]));
  const showExamples = db.mode === 'demo' || cks.length < SHOW_EXAMPLES_BELOW;
  const withTables = cafes.filter(c => c.tables.length).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  const all = [...cks, ...(showExamples ? exampleCheckins(area.id, withTables) : [])];
  for (const ck of all) byId.get(ck.cafe_id)?.here.push(ck);
  for (const cm of [...coming, ...(showExamples ? exampleComing(area.id, withTables) : [])]) byId.get(cm.cafe_id)?.coming.push(cm);
  const seated = new Set();
  for (const cafe of cafes) {
    cafe.seats = seatsFor(cafe); cafe.used = [];
    cafe.here.forEach((ck, i) => {
      const idx = takeSeat(cafe), s = idx >= 0 ? cafe.seats[idx] : cafe.seats[i % cafe.seats.length];
      const isMe = ck.user_id === myId;
      const p = addPerson({ ...ck.profile, place: cafe.n }, s.x, s.z, { isMe, example: !!ck.example, checkin: { ...ck, cafe }, face: s.face });
      Object.assign(p, { cafe, seat: idx, spot: s, ck, sitW: s.stool ? 1 : 0, st: { name: s.stool ? 'seated' : 'stand', t: 0 },
        stayUntil: isMe ? Infinity : (Date.parse(ck.ends_at) || Infinity), walk: { speed: STROLL * (0.9 + hash(ck.user_id + 's') * 0.25) } });
      if (!ck.example) { live.set(ck.user_id, p); seated.add(ck.user_id); }
      if (isMe) myPin = p;
    });
  }
  // people on their way: walking along the footpath towards the café, as far out as their arrival time puts them
  for (const cafe of cafes) for (const cm of cafe.coming) {
    if (cm.user_id === myId) continue; // that's you: you're already on the street
    const walker = addWalker(cafe, cm);
    if (walker && !cm.example) { live.set(cm.user_id, walker); seated.add(cm.user_id); }
  }
  // people on the map who aren't at a café right now stand where they left their pin
  for (const r of rows) if (!seated.has(r.id)) placeProfile(r);
  // café pins: how many are working there right now
  for (const cafe of cafes) {
    const pos = new THREE.Vector3(cafe.x, 5.4, cafe.z);
    const l = addLabel('', 'cafe-pin', () => pos, 160);
    l.el.addEventListener('click', () => openCafe(cafe));
    cafe.label = l; cafeLabels.push(l);
    refreshPin(cafe);
  }
  showingExamples = showExamples; visitorT = 20 + Math.random() * 20;
  updateCount();
}
function refreshPin(cafe) {
  const l = cafe.label; if (!l) return;
  const n = cafe.here.length, cos = new Set(cafe.here.map(c => c.profile.company).filter(Boolean)).size;
  const ex = n && cafe.here.every(c => c.example);
  const otw = cafe.coming.length ? `<span class="otw">🚶 ${cafe.coming.length} on the way</span>` : '';
  l.el.innerHTML = `<span class="cn">☕ ${esc(cafe.n)}</span><span class="cc">${n ? `<b>${n}</b> working${cos > 1 ? ` · ${cos} companies` : ''}${ex ? ' · example' : ''}` : 'nobody yet · be first'}</span>${otw}`;
  l.el.className = 'tag cafe-pin' + (n >= 4 ? ' busy' : n ? ' some' : ' empty') + (l.el.classList.contains('near') ? ' near' : '');
  l.maxD = n ? 160 : 70;
}
const STROLL = 1.3; // m/s, an unhurried walk
const ACCEL = 1.0, BRAKE = 1.6; // m/s², so nobody starts or stops dead
const clamp01 = x => Math.min(1, Math.max(0, x));
const ease = (a, b, t) => { const x = clamp01((t - a) / (b - a)); return x * x * (3 - 2 * x); };
const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
function mkRoute(pts) { const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return { pts, cum, L: cum.at(-1) }; }
function routeAt(r, s) {
  s = Math.max(0, Math.min(r.L, s));
  let lo = 1, hi = r.cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (r.cum[m] < s) lo = m + 1; else hi = m; }
  const a = r.pts[lo - 1], b = r.pts[lo], t = (s - r.cum[lo - 1]) / ((r.cum[lo] - r.cum[lo - 1]) || 1);
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
// turn towards a heading at a natural rate: quick for small corrections, at most `rate` rad/s
function turnTo(p, yaw, dt, rate = 3) {
  const d = angDiff(yaw, p.root.rotation.y);
  const step = Math.sign(d) * Math.min(Math.abs(d), Math.min(rate, 0.5 + Math.abs(d) * 4) * dt);
  p.root.rotation.y = angDiff(p.root.rotation.y + step, 0);
  return Math.abs(d - step);
}
const doorOf = cafe => [cafe.x + Math.sin(cafe.face ?? 0) * 3.2, cafe.z + Math.cos(cafe.face ?? 0) * 3.2];
function relabel(p) { p.label.el.innerHTML = tagHtml(p.data, { ...p.tagOpts, say: p.say }); }
function say(p, text, secs) { p.say = text; p.sayUntil = Date.now() + secs * 1000; relabel(p); }

function addWalker(cafe, cm, { fresh = false } = {}) {
  const left = fresh ? 0 : Math.max(0, (arriveAt(cm) - Date.now()) / 1000);
  const door = doorOf(cafe);
  const metres = fresh ? 170 + hash(cm.user_id) * 70 : Math.min(900, Math.max(12, left * STROLL));
  const pts = street.walkRoute(door[0], door[1], metres, hash(cm.user_id));
  if (!pts || pts.length < 2) return null;
  const route = mkRoute(pts);
  // start where they'd be now: if the route is shorter than the time left, they're further back than we can show, so start at its far end
  const s0 = fresh ? 0 : Math.max(0, route.L - left * STROLL);
  const [x, z] = routeAt(route, s0), [ax, az] = routeAt(route, s0 + 1.5);
  const p = addPerson({ ...cm.profile, place: cafe.n }, x, z, { example: !!cm.example, heading: cafe.n, face: Math.atan2(ax - x, az - z) });
  const speed = STROLL * (0.9 + hash(cm.user_id + 's') * 0.25);
  Object.assign(p, { cafe, cm, seat: -1, walk: { route, s: s0, v: speed, speed }, st: { name: 'in', t: 0 } });
  return p;
}
// a few steps before the door: pick a free stool (or a spot along the front) and carry on to it without stopping
function pickSeat(p) {
  const c = p.cafe, idx = takeSeat(c);
  p.seat = idx;
  const door = doorOf(c);
  p.spot = idx >= 0 ? c.seats[idx] : { x: door[0], z: door[1], face: (c.face ?? 0) + Math.PI, stool: false };
  const extra = [];
  if (p.spot.stool) {
    // go round the table, not through it
    const t = p.spot.table, last = p.walk.route.pts.at(-1), o = p.spot.out;
    const mx = (last[0] + o[0]) / 2 - t.x, mz = (last[1] + o[1]) / 2 - t.z, ml = Math.hypot(mx, mz);
    if (ml < 1.3) { const ux = ml > 0.1 ? mx / ml : o[0] - t.x, uz = ml > 0.1 ? mz / ml : o[1] - t.z, ul = Math.hypot(ux, uz) || 1; extra.push([t.x + ux / ul * 1.6, t.z + uz / ul * 1.6]); }
    extra.push(o, p.spot.near);
  } else extra.push([p.spot.x, p.spot.z]);
  p.walk.route = mkRoute([...p.walk.route.pts, ...extra]);
  // they're here now, not on the way
  c.coming = c.coming.filter(x => x !== p.cm); refreshPin(c);
}
function stayFor(p) {
  if (p.cm?.visitor) return 80 + Math.random() * 120;   // drop-in example: a couple of minutes, so you see them go
  if (p.cm?.example) return 150 + Math.random() * 200;
  const end = Date.parse(p.cm?.ends_at || '');           // a real person who hasn't checked in: until their "on my way" runs out
  return end ? Math.max(60, (end - Date.now()) / 1000) : 1800;
}
function startLeaving(p) {
  freeSeat(p);
  const c = p.cafe, door = doorOf(c), here = [p.root.position.x, p.root.position.z];
  const away = (street.walkRoute(door[0], door[1], 200 + hash(p.data.name) * 80, hash(p.data.name + 'out')) || []).reverse();
  const pts = [here, ...(p.spot?.stool ? [p.spot.out] : []), ...(away.length ? away : [door])];
  p.walk.route = mkRoute(pts); p.walk.s = 0; p.walk.v = 0; p.walk.off = 0;
  p.st = { name: 'out', t: 0 };
  p.tagOpts = { ...p.tagOpts, arrived: false, leaving: true, checkin: null, heading: null }; relabel(p);
  if (p.ck) { c.here = c.here.filter(x => x !== p.ck); p.checkin = null; if (live.get(p.ck.user_id) === p) live.delete(p.ck.user_id); refreshPin(c); updateCount(); }
  if (p.cm && live.get(p.cm.user_id) === p) live.delete(p.cm.user_id);
}
// Not walking through people: look a few metres ahead along the route; anyone in the way, step to the side
// (keep left for someone coming towards you, as people do here) and slow down if there's no room yet.
const PERSONAL = 0.95; // how far apart two people passing keep their centres, metres
function avoid(p, x, z, hx, hz, dt) {
  const w = p.walk; let want = 0, slow = 1;
  const look = (ox, oz, oncoming, moving) => {
    const dx = ox - x, dz = oz - z, ahead = dx * hx + dz * hz;
    if (ahead < -0.2 || ahead > 4.5) return;
    const lat = dx * hz - dz * hx; // + = on my left
    if (Math.abs(lat) > PERSONAL + 0.2) return;
    const side = oncoming && Math.abs(lat) < 0.3 ? 1 : -Math.sign(lat || 1); // head-on: both go left; otherwise away from them
    const need = side * (PERSONAL - Math.abs(lat)) * (1 - Math.max(0, ahead - 1) / 3.5);
    if (Math.abs(w.off + need) > Math.abs(want)) want = Math.max(-0.9, Math.min(0.9, w.off + need));
    // too close to get past yet: ease off (they'll have stepped aside in a moment)
    // (someone walking the same way: fall in behind them rather than brush past)
    if (ahead < 1.6 && Math.abs(lat) < 0.65) slow = Math.min(slow, oncoming ? Math.max(0.2, (ahead - 0.5) / 0.9) : clamp01((ahead - 0.75) / 0.85));
  };
  for (const q of people) {
    if (q === p || q.isMe) continue;
    const qy = q.root.rotation.y, moving = q.animSpeed > 0.3;
    look(q.root.position.x, q.root.position.z, moving && Math.sin(qy) * hx + Math.cos(qy) * hz < -0.5, moving);
  }
  if (started) look(me.x, me.z, me.speed > 0.3 && Math.sin(me.yaw) * hx + Math.cos(me.yaw) * hz < -0.5, me.speed > 0.3);
  // never wait forever: after a few seconds of being held up, squeeze past
  w.held = slow < 0.5 ? (w.held || 0) + dt : 0;
  if (w.held > 6) slow = Math.max(slow, 0.5);
  w.off += Math.max(-0.9 * dt, Math.min(0.9 * dt, want - w.off)); // side-step at a walking pace, drift back to the middle when clear
  return slow;
}
// Where a route crosses a carriageway (a road cars use), found once per route by walking it in half-metre steps.
const onCarriageway = (x, z) => {
  const r = nearestRoad(x, z, rd => STREET_DRIVE.has(rd.t) && rd.w >= 4); if (r && r.d < r.road.w / 2 - 0.1) return r;
  const q = street?.onStripes(x, z); return q ? { road: { w: q.w } } : null; // where two roads overlap, the nearer centreline isn't always the road you're on
};
function crossingsOf(r) {
  if (r.cross) return r.cross;
  r.cross = []; let cur = null;
  const onAt = s => { const [x, z] = routeAt(r, s); return onCarriageway(x, z); };
  for (let s = 0; s <= r.L; s += 0.5) {
    const on = onAt(s);
    if (on && !cur) { let s0 = s; while (s0 - 0.1 > s - 0.5 && onAt(s0 - 0.1)) s0 -= 0.1; cur = { s0, s1: s, w: on.road.w }; } // the kerb's edge, to 10 cm
    else if (on) cur.s1 = s;
    else if (cur) { while (cur.s1 + 0.1 < s && onAt(cur.s1 + 0.1)) cur.s1 += 0.1; r.cross.push(cur); cur = null; }
  }
  if (cur) r.cross.push(cur);
  return r.cross;
}
// Is it safe to start across? Look at every vehicle that will pass the line we'd walk, and how soon.
function trafficClear(r, c, speed, onGreen = false) {
  const pts = [routeAt(r, c.s0), routeAt(r, (c.s0 + c.s1) / 2), routeAt(r, c.s1)];
  const needs = (c.s1 - c.s0 + 1) / speed + 1.5; // seconds to get across, plus a margin
  for (const v of street.vehicles) {
    for (const [px, pz] of pts) {
      const dx = px - v.x, dz = pz - v.z;
      if (dx * dx + dz * dz > 60 * 60) break;
      const ahead = dx * v.hx + dz * v.hz, lat = Math.abs(dx * v.hz - dz * v.hx);
      if (lat > 3.2 || ahead < -(v.len / 2 + 1)) continue;  // not on its way to our line, or already past it
      if (ahead < v.len / 2 + 2.5) return false;             // right there
      if (v.speed > 0.8 && ahead / v.speed < needs) return false; // would arrive while we're still in the road
      if (v.speed <= 0.8 && ahead < 9 && !onGreen) return false; // waiting close by: it could pull off any moment (not on your green: it's waiting for you)
    }
  }
  return true;
}
// walking along a route: ease off at the end, slow down to stop and turn if you say hi
function stepRoute(p, dt, { brakeAtEnd }) {
  const w = p.walk, r = w.route, toMe = Math.atan2(me.x - p.root.position.x, me.z - p.root.position.z);
  const hold = p.greetT > 0;
  const rem = r.L - w.s;
  w.off ??= 0;
  const [bx, bz] = routeAt(r, w.s - 0.6), [fx, fz] = routeAt(r, w.s + 0.6), tl = Math.hypot(fx - bx, fz - bz) || 1;
  const hx = (fx - bx) / tl, hz = (fz - bz) / tl;
  // the last few metres to a stool are between tables: no side-stepping there, just ease in
  const final = brakeAtEnd && rem < 3;
  const slow = final ? 1 : avoid(p, p.root.position.x, p.root.position.z, hx, hz, dt);
  if (final) w.off += Math.max(-0.9 * dt, Math.min(0.9 * dt, -w.off));
  let want = hold ? 0 : Math.min(w.speed * slow, brakeAtEnd ? Math.sqrt(2 * 0.8 * Math.max(0, rem)) + 0.06 : w.speed);
  // the road: once on it, walk briskly across; before stepping off the kerb, wait for a gap in the traffic
  p.onRoad = false; w.waiting = false;
  let stopAt = Infinity; // the kerb's edge, when it isn't our turn to cross yet: never step past it, however fast we came
  for (const c of crossingsOf(r)) {
    if (w.s >= c.s0 - 0.05 && w.s <= c.s1) {
      p.onRoad = true;
      // briskly across; and if the green man has gone, hurry (but never stop in the road)
      const late = c.sig && !street.walkSignal(c.dir[0], c.dir[1]).walk;
      if (!hold) want = Math.max(want, w.speed * (late ? 1.6 : 1.2) * Math.max(slow, late ? 0.7 : 0));
      break;
    }
    const to = c.s0 - 0.35 - w.s; // the kerb's edge
    if (to < -0.3 || to > 8) continue;
    if (w.cleared === c || c.s1 - c.s0 > 25) break; // (a long stretch along the road edge isn't a crossing: just walk it, cars go round)
    // at a signal: wait for your green (the cross traffic's red), and don't start with the lights about to change
    if (c.sig === undefined) {
      const [ax, az] = routeAt(r, c.s0), [bx, bz] = routeAt(r, c.s1), l = Math.hypot(bx - ax, bz - az) || 1;
      // on a zebra at a signal (a wide crossing may be over two, the halves of a divided road): go on the green man
      c.sig = null; for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) { const [mx, mz] = routeAt(r, c.s0 + (c.s1 - c.s0) * f); if ((c.sig = street.zebraAt(mx, mz))) break; }
      c.dir = [(bx - ax) / l, (bz - az) / l];
      if (c.sig) { const nx = -c.sig.uz, nz = c.sig.ux, sg = Math.sign(nx * c.dir[0] + nz * c.dir[1]) || 1; c.dir = [nx * sg, nz * sg]; } // the zebra's own direction says whose light it is
    }
    // halfway over a divided road, on its island: carry on while the green man's still up, with less to spare
    const cs = crossingsOf(r), prev = cs[cs.indexOf(c) - 1], fromIsland = prev && c.s0 - prev.s1 < 6;
    const go = c.sig
      ? (() => { const ph = street.walkSignal(c.dir[0], c.dir[1]); return ph.walk && ph.left > (Math.max(0, to) + c.s1 - c.s0) / w.speed + (fromIsland ? 1.2 : 3) && trafficClear(r, c, w.speed * 1.2, true); })() // time to reach the kerb and get all the way over, even slowed by others
      : trafficClear(r, c, w.speed * 1.2) || (w.kerbT || 0) > 40; // a gap (or, after a long wait, cars give way)
    if (go) { w.cleared = c; w.kerbT = 0; break; }
    want = Math.min(want, Math.sqrt(2 * BRAKE * 0.8 * Math.max(0, to)));
    if (to < 0.6) { w.waiting = true; w.kerbT = (w.kerbT || 0) + dt; }
    stopAt = c.s0 - 0.1;
    break;
  }
  w.v += Math.max(-BRAKE * dt, Math.min(ACCEL * dt, want - w.v));
  if (w.v < 0.02 && want === 0) w.v = 0;
  w.s = Math.min(r.L, w.s + w.v * dt);
  if (w.s > stopAt) { w.s = Math.max(stopAt, w.s - w.v * dt); w.v = 0; }
  if (Math.abs(w.off) > 0.3 && street.onMedian(...routeAt(r, w.s))) w.off = Math.sign(w.off) * Math.max(0.3, Math.abs(w.off) - 1.5 * dt); // a narrow island: no stepping aside into the road
  const [cx, cz] = routeAt(r, w.s), x = cx + hz * w.off, z = cz - hx * w.off; // off > 0: to the left of the route
  p.root.position.set(x, groundY(x, z), z);
  if (hold && w.v < 0.5) turnTo(p, toMe, dt, 2.4);
  else if (w.waiting && w.v < 0.3) { /* stand at the kerb facing the road */ }
  else { const [ax, az] = routeAt(r, w.s + 1.4), tx = ax + hz * w.off - x, tz = az - hx * w.off - z; if (Math.hypot(tx, tz) > 0.05) turnTo(p, Math.atan2(tx, tz), dt, 3); }
  p.animSpeed = w.v;
  return !hold && r.L - w.s < 0.02 && Math.abs(w.off) < 0.05;
}
function stepAgent(p, dt) {
  const st = p.st; st.t += dt;
  p.animSpeed = 0;
  const toMe = Math.atan2(me.x - p.root.position.x, me.z - p.root.position.z);
  switch (st.name) {
    case 'in': {
      if (!p.spot && p.walk.route.L - p.walk.s < 6) pickSeat(p);
      if (stepRoute(p, dt, { brakeAtEnd: !!p.spot }) && p.spot) p.st = { name: 'turn', t: 0 };
      break;
    }
    case 'turn': { // face the table, shuffling round on the spot
      const d = turnTo(p, p.spot.face, dt, 2.2);
      p.animSpeed = d > 0.25 ? 0.32 : 0;
      if (d < 0.03) {
        if (p.spot.stool) p.st = { name: 'sit', t: 0, from: [p.root.position.x, p.root.position.z] };
        else { p.st = { name: 'stand', t: 0 }; p.stayUntil = Date.now() + stayFor(p) * 1000; p.tagOpts = { ...p.tagOpts, heading: null, arrived: true }; relabel(p); }
      }
      break;
    }
    case 'sit': { // side-step onto the stool while lowering down, leaning forward and back up
      const k = st.t / 1.8, sl = ease(0, 0.5, k);
      const x = st.from[0] + (p.spot.x - st.from[0]) * sl, z = st.from[1] + (p.spot.z - st.from[1]) * sl;
      p.root.position.set(x, groundY(x, z), z);
      turnTo(p, p.spot.face, dt, 2);
      p.sitW = ease(0.2, 1, k); p.lean = Math.sin(Math.PI * ease(0.1, 1, k)) * 0.22;
      if (k >= 1) { p.sitW = 1; p.lean = 0; p.st = { name: 'seated', t: 0 }; p.stayUntil = Date.now() + stayFor(p) * 1000; p.tagOpts = { ...p.tagOpts, heading: null, arrived: true }; relabel(p); }
      break;
    }
    case 'seated':
      if (Date.now() > p.stayUntil && !(p.greetT > 0)) p.st = { name: 'rise', t: 0 };
      break;
    case 'stand':
      if (p.greetT > 0) { const d = turnTo(p, toMe, dt, 2.2); p.animSpeed = d > 0.3 ? 0.32 : 0; }
      else { const d = turnTo(p, p.spot.face, dt, 1.2); p.animSpeed = d > 0.3 ? 0.32 : 0; if (Date.now() > p.stayUntil) startLeaving(p); }
      break;
    case 'rise': { // lean forward, push up, step out from the table
      const k = st.t / 1.7;
      p.sitW = 1 - ease(0, 0.6, k); p.lean = Math.sin(Math.PI * ease(0, 0.72, k)) * 0.26;
      const sl = ease(0.45, 1, k), nx = p.spot.near[0], nz = p.spot.near[1];
      const x = p.spot.x + (nx - p.spot.x) * sl, z = p.spot.z + (nz - p.spot.z) * sl;
      p.root.position.set(x, groundY(x, z), z);
      if (k >= 1) { p.sitW = 0; p.lean = 0; startLeaving(p); }
      break;
    }
    case 'out': {
      if (stepRoute(p, dt, { brakeAtEnd: false })) {
        // still in sight: keep walking down the next street, rather than vanish in front of you
        const x = p.root.position.x, z = p.root.position.z;
        const more = Math.hypot(x - me.x, z - me.z) < 120 && (street.walkRoute(x, z, 160, hash(p.data.name) + st.t) || []).reverse();
        if (more && more.length > 2) { p.walk.route = mkRoute([[x, z], ...more]); p.walk.s = 0; p.walk.off = 0; }
        else return 'gone';
      }
      break;
    }
  }
}
// people standing where they left their pin: they turn to you when you say hi, then back
function stepIdle(p, dt) {
  p.animSpeed = 0;
  p.homeYaw ??= p.root.rotation.y;
  if (p.greetT > 0) { const d = turnTo(p, Math.atan2(me.x - p.root.position.x, me.z - p.root.position.z), dt, 2.4); p.animSpeed = d > 0.3 ? 0.32 : 0; }
  else { const d = turnTo(p, p.homeYaw, dt, 1.0); p.animSpeed = d > 0.3 ? 0.25 : 0; }
}
// now and then someone new walks over to a café near you, so the street keeps moving
let showingExamples = false, visitorT = 30, visitorN = 0;
function spawnVisitor() {
  const near = cafes.filter(c => c.tables.length && c.seats && c.used.filter(Boolean).length < c.tables.length * 4 && Math.hypot(c.x - me.x, c.z - me.z) < 260);
  if (!near.length) return;
  const cafe = near[Math.floor(Math.random() * near.length)];
  for (let tries = 0; tries < 5; tries++) {
    const cm = exampleVisitor(area.id, cafe, visitorN++);
    const p = addWalker(cafe, cm, { fresh: true });
    if (!p) continue;
    // start out of sight, so nobody pops into existence in front of you
    if (Math.hypot(p.root.position.x - me.x, p.root.position.z - me.z) < 115) { removePerson(p); continue; }
    cafe.coming.push(cm); refreshPin(cafe);
    return p;
  }
}
// say hi: you turn to them, they stop, turn to you and wave back; the camera swings round so you can see it
let greetCamT = 0;
function greet(p) {
  p.greetT = 3.6; p.waved = false;
  say(p, '👋 Hi!', 3.6);
  me.faceYaw = Math.atan2(p.root.position.x - me.x, p.root.position.z - me.z);
  greetCamT = 2.2;
  playerHuman?.gesture('wave');
}
function placeProfile(r) {
  const old = live.get(r.id);
  if (old) removePerson(old);
  const isMe = r.id === db.user()?.id;
  const p = addPerson(r, r.x, r.z, { isMe });
  live.set(r.id, p);
  if (isMe) myPin = p;
}
function updateCount() {
  const real = people.filter(p => !p.example && p.checkin).length;
  const busy = cafes.filter(c => c.here.length).length;
  $('#count').textContent = real ? `${real} working · ${busy} cafés` : `${busy} cafés · examples`;
}
let reloadT;
const reloadSoon = () => { clearTimeout(reloadT); reloadT = setTimeout(() => loadPeople(), 600); };

/* ---------- areas ---------- */
const areaCache = new Map();
async function goTo(id, { keepPos = false } = {}) {
  if (indoor) leaveCafe();
  const next = AREAS.find(a => a.id === id) || AREAS[0];
  $('#loading').hidden = false; $('#loading').textContent = `Walking to ${next.name}…`;
  if (!areaCache.has(next.id)) areaCache.set(next.id, fetch(`areas/${next.id}.json`).then(r => r.json()));
  MAP = await areaCache.get(next.id);
  area = next;
  history.replaceState(null, '', '#' + area.id);
  disposeWorld();
  labels.forEach(l => l.el.remove()); labels = []; cafeLabels = [];
  people.forEach(p => { scene.remove(p.root); p.human?.dispose(); }); people = [];
  world = buildWorld(); scene.add(world);
  poiByName = new Map();
  for (const p of MAP.pois) {
    if (!poiByName.has(p.n)) poiByName.set(p.n, p);
    const k = PLACE_KIND[p.k];
    if (k && !p.w && Math.abs(p.p[0]) < LIMIT + 40 && Math.abs(p.p[1]) < LIMIT + 40) {
      const pos = new THREE.Vector3(p.p[0], 7.5, p.p[1]);
      addLabel(`<span class="ic">${k[0]}</span>${esc(p.n)}<small>${k[1]}${p.k === 'pg' ? pgFor(p.n) : ''}</small>`, 'place ' + k[2], () => pos, k[2] === 'stay' ? 70 : 45);
    }
  }
  await loadPeople();
  // where you start: your café, your pin, or the busiest café in the area
  if (!keepPos) {
    const busiest = [...cafes].sort((a, b) => b.here.length - a.here.length)[0];
    const target = myPin ? myPin.root.position : busiest ? { x: busiest.x, z: busiest.z } : null;
    const anchor = target ? [target.x, target.z] : ((area.spawn && poiByName.get(area.spawn))?.p || [0, 0]);
    const r = nearestRoad(anchor[0], anchor[1], rd => rd.w >= 6) || nearestRoad(anchor[0], anchor[1], rd => rd.w >= 3);
    if (!r && busiest && !myPin) { // a café down a lane: stand right outside it
      const f = busiest.face ?? 0; me.x = busiest.x + Math.sin(f) * 5; me.z = busiest.z + Math.cos(f) * 5;
      if (blocked(me.x, me.z)) { me.x = busiest.x; me.z = busiest.z; }
      me.yaw = Math.atan2(busiest.x - me.x, busiest.z - me.z);
    } else if (r) {
      // stand on the footpath a few metres down the road, looking at the café
      const along = 9, px = r.x + Math.sin(r.dir) * along, pz = r.z + Math.cos(r.dir) * along;
      const side = Math.sign((anchor[0] - r.x) * Math.cos(r.dir) - (anchor[1] - r.z) * Math.sin(r.dir)) || 1;
      me.x = px + Math.cos(r.dir) * side * (r.road.w / 2 + 1.2); me.z = pz - Math.sin(r.dir) * side * (r.road.w / 2 + 1.2);
      if (blocked(me.x, me.z)) { me.x = r.x; me.z = r.z; }
      me.yaw = Math.atan2(anchor[0] - me.x, anchor[1] - me.z);
    }
  }
  camYaw = me.yaw + Math.PI; snapCam = true;
  drawMiniBase();
  $('#areaName').textContent = area.name;
  document.title = `galli · ${area.name}`;
  lodPeople();
  db.subscribe(area.id, {
    onProfile: () => reloadSoon(),
    onRemove: () => reloadSoon(),
    onCheckins: () => reloadSoon(),
    onWave: name => toast(`👋 ${name} waved at you`)
  });
  $('#loading').hidden = true;
}

/* ---------- input ---------- */
const keys = new Set();
let camYaw = 0, camPitch = 0.32, camDist = 6.5, snapCam = true;
const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
addEventListener('keydown', e => {
  if (typing()) { if (e.code === 'Escape') { document.activeElement.blur(); closeSheets(); } return; }
  keys.add(e.code);
  if (e.code === 'KeyE') interact();
  if (e.code === 'KeyQ' && doorCafe) enterCafe(doorCafe);
  if (e.code === 'KeyF') { e.preventDefault(); openFind(); }
  if (e.code === 'KeyM') { e.preventDefault(); openAreas(); }
  if (e.code === 'KeyN') { e.preventDefault(); $('#bigmap').hidden ? openBigMap() : ($('#bigmap').hidden = true); }
  if (e.code === 'Escape') closeSheets();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let drag = null;
canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, id: e.pointerId }; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', e => {
  if (!drag || drag.id !== e.pointerId) return;
  greetCamT = 0; camYaw -= (e.clientX - drag.x) * 0.006; camPitch = Math.max(0.05, Math.min(1.25, camPitch + (e.clientY - drag.y) * 0.004));
  drag.x = e.clientX; drag.y = e.clientY;
});
canvas.addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('wheel', e => { camDist = Math.max(3, Math.min(24, camDist + e.deltaY * 0.01)); }, { passive: true });
const stick = { x: 0, y: 0 };
{
  const el = $('#stick'), knob = $('#knob'); let id = null;
  const move = e => {
    const r = el.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = e.clientX - cx, dy = e.clientY - cy; const m = Math.hypot(dx, dy), max = r.width / 2;
    if (m > max) { dx *= max / m; dy *= max / m; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`; stick.x = dx / max; stick.y = dy / max;
  };
  el.addEventListener('pointerdown', e => { id = e.pointerId; el.setPointerCapture(id); move(e); });
  el.addEventListener('pointermove', e => { if (e.pointerId === id) move(e); });
  const end = () => { id = null; stick.x = stick.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

/* ---------- movement + camera ---------- */
const WALK = 1.45, RUN = 4.2; // m/s: a real walking pace and a jog
function blocked(x, z) {
  if (indoor) return indoor.room.solid(x, z);
  if (Math.abs(x) > LIMIT || Math.abs(z) > LIMIT) return true;
  for (const [ox, oz] of [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]]) if (inBuilding(x + ox, z + oz)) return true;
  return false;
}
// someone already standing (or sitting) here: you can walk right up to them, not into them
function personAt(x, z) {
  for (const p of people) {
    if (p.isMe) continue;
    const px = p.root.position.x, pz = p.root.position.z, d = Math.hypot(x - px, z - pz);
    if (d < 0.6 && d < Math.hypot(me.x - px, me.z - pz)) return true;
  }
  return false;
}
function stepPlayer(dt) {
  let fx = 0, fz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) fz += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) fz -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) fx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) fx += 1;
  fx += stick.x; fz -= stick.y;
  const mag = Math.min(1, Math.hypot(fx, fz));
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight') || Math.hypot(stick.x, stick.y) > 0.92;
  const target = mag > 0.05 ? (run ? RUN : WALK) * mag : 0;
  me.speed += (target - me.speed) * Math.min(1, dt * 6);
  if (me.speed < 0.02) me.speed = 0;
  if (mag <= 0.05 && me.faceYaw != null) me.yaw += angDiff(me.faceYaw, me.yaw) * Math.min(1, dt * 5);
  if (mag > 0.05) {
    me.faceYaw = null; greetCamT = 0;
    const ang = camYaw + Math.PI + Math.atan2(-fx, fz);
    const dyaw = ((ang - me.yaw + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    me.yaw += dyaw * Math.min(1, dt * 8);
  }
  if (me.speed > 0) {
    const vx = Math.sin(me.yaw) * me.speed * dt, vz = Math.cos(me.yaw) * me.speed * dt;
    const stop = (x, z) => blocked(x, z) || personAt(x, z);
    if (!indoor && stop(me.x + vx, me.z + vz)) { const c = doorAhead(vx, vz); if (c) { enterCafe(c); return; } }
    if (!stop(me.x + vx, me.z + vz)) { me.x += vx; me.z += vz; }
    else if (!stop(me.x + vx, me.z)) me.x += vx;
    else if (!stop(me.x, me.z + vz)) me.z += vz;
    else me.speed *= 0.5;
  }
  if (player) { player.position.set(me.x, groundY(me.x, me.z), me.z); player.rotation.y = me.yaw; }
  if (indoor && (indoor.room.outside(me.x, me.z) || Math.hypot(me.x - ROOM_AT.x, me.z - ROOM_AT.z) > 40)) leaveCafe(); // (or sent off somewhere else)
}
const camTarget = new THREE.Vector3(), want = new THREE.Vector3();
function stepCamera(dt) {
  if (window.__galli?.freeCam) return;
  const gy = player ? player.position.y : 0;
  camTarget.set(me.x, 1.45 + gy, me.z);
  if (greetCamT > 0 && me.faceYaw != null) { greetCamT -= dt; camYaw += angDiff(me.faceYaw + Math.PI + 0.55, camYaw) * Math.min(1, dt * 3); }
  const dx = Math.sin(camYaw) * Math.cos(camPitch), dy = Math.sin(camPitch), dz = Math.cos(camYaw) * Math.cos(camPitch);
  let dist = camDist;
  if (!indoor) for (let s = 0.6; s <= camDist; s += 0.35) {
    const x = me.x + dx * s, y = 1.45 + dy * s, z = me.z + dz * s;
    const b = buildingAt(x, z);
    if (b && y < b.h + 0.5) { dist = Math.max(1.0, s - 0.45); break; }
  }
  want.set(me.x + dx * dist, 1.45 + dy * dist, me.z + dz * dist);
  if (indoor) { const b = indoor.room.bounds; want.x = Math.max(b.minx + 0.25, Math.min(b.maxx - 0.25, want.x)); want.y = Math.max(0.5, Math.min(2.45, want.y)); want.z = Math.max(b.minz + 0.25, Math.min(b.maxz - 0.3, want.z)); }
  if (snapCam) { camera.position.copy(want); snapCam = false; }
  camera.position.lerp(want, REDUCED ? 1 : Math.min(1, dt * 7));
  camera.lookAt(camTarget);
  sun.position.set(me.x + SUN_OFFSET.x, SUN_OFFSET.y, me.z + SUN_OFFSET.z);
  sun.target.position.set(me.x, 0, me.z);
}

/* ---------- nearby person, street name ---------- */
let nearest = null;
const promptEl = $('#prompt');
let doorCafe = null, atExit = false;
function updateNearest() {
  let best = null, bd = 3.4;
  for (const p of people) { if (p.isMe) continue; const d = Math.hypot(p.root.position.x - me.x, p.root.position.z - me.z); if (d < bd) { bd = d; best = p; } }
  // a café door within a few steps, and nobody closer to talk to
  let door = null;
  if (!indoor) { let dd = 3.2; for (const c of cafes) { if (c.face == null) continue; const d = distTo(c.x, c.z); if (d < dd) { dd = d; door = c; } } }
  const exit = !!indoor && distTo(indoor.room.exit.x, indoor.room.exit.z) < 1.6;
  if (best !== nearest || door !== doorCafe || exit !== atExit) {
    nearest?.label.el.classList.remove('near');
    nearest = best; doorCafe = door; atExit = exit;
    const inside = door ? `<kbd>${best ? 'Q' : 'E'}</kbd> go inside ${esc(door.n)}` : '';
    if (best) { best.label.el.classList.add('near'); promptEl.innerHTML = `<kbd>E</kbd> say hi to ${esc(best.data.name.split(' ')[0])}` + (inside ? `<span class="sep">·</span>${inside}` : ''); promptEl.hidden = false; }
    else if (door) { promptEl.innerHTML = `<kbd>E</kbd> go inside ${esc(door.n)}`; promptEl.hidden = false; }
    else if (exit) { promptEl.innerHTML = `<kbd>E</kbd> go outside`; promptEl.hidden = false; }
    else promptEl.hidden = true;
  }
}
/* ---------- going into a café ---------- */
const ROOM_AT = { x: 3000, z: 3000 }; // rooms are built here, well away from any street
let indoor = null, barista = null;
const rooms = new Map();
// walking straight at a café's front (where its door is) takes you in
function doorAhead(vx, vz) {
  const L = Math.hypot(vx, vz) || 1;
  for (const c of cafes) {
    if (c.face == null || distTo(c.x, c.z) > 2.2) continue;
    if ((vx * -Math.sin(c.face) + vz * -Math.cos(c.face)) / L > 0.5) return c;
  }
  return null;
}
function enterCafe(c) {
  if (indoor) return;
  let room = rooms.get(c.id);
  if (!room) { room = buildInterior(c, ROOM_AT); rooms.set(c.id, room); }
  scene.add(room.group);
  room.setWho(c.here.map(ck => ck.profile || {}));
  indoor = { cafe: c, room, back: { camDist } };
  room.setNight(nightNow);
  me.x = room.entry.x; me.z = room.entry.z; me.yaw = room.entry.yaw; me.speed = 0; me.faceYaw = null;
  camYaw = me.yaw + Math.PI; camPitch = 0.22; camDist = 4.2; snapCam = true;
  street?.lightRoom(room.lights);
  if (c.label) c.label.el.hidden = true;
  $('#minimap').hidden = true; $('#street').innerHTML = `${esc(c.n)}<small>inside</small>`; lastStreet = null;
  addBarista(room);
  if (!room.crowd) fillRoom(room, c);
  updateNearest();
  toast(`☕ You're inside ${c.n}. Walk back out through the door to leave.`);
}
async function addBarista(room) {
  if (barista?.room === room) { room.group.add(barista.h.root); return; }
  if (barista) { barista.h.root.removeFromParent(); barista.h.dispose(); barista = null; }
  const ids = [...LOCALS.m.slice(0, 4), ...LOCALS.f.slice(0, 3)], id = ids[Math.floor(hash(indoor.cafe.id) * ids.length)];
  try {
    const h = await createHuman(id, 1 + Math.floor(hash(indoor.cafe.id + 'b') * (LOOKS - 1)));
    if (!indoor || indoor.room !== room) { h.dispose(); return; }
    h.root.position.set(room.counterSpot.x - ROOM_AT.x, 0, room.counterSpot.z - ROOM_AT.z); h.root.rotation.y = 0;
    room.group.add(h.root); barista = { h, room };
  } catch { /* no barista: the room still works */ }
}
/* People inside: whoever has checked in here works at a laptop; the rest are just out for coffee,
   in twos talking, or on their own with a phone or a drink, the way a café actually is */
function fillRoom(room, c) {
  room.crowd = [];
  const rnd = (() => { let k = hash(c.id + 'crowd') * 2147483646 + 1; return () => (k = (k * 16807) % 2147483647) / 2147483647; })();
  const tableSeats = room.seats.filter(s => s.table != null), bench = room.seats.filter(s => s.table == null);
  const free = new Set(room.seats);
  const plan = [];
  // checked-in people first, one per table, at a laptop
  const here = c.here.filter(ck => ck.user_id !== db.user()?.id).slice(0, room.tables.length); // (you walk in as yourself)
  here.forEach((ck, i) => { const s = tableSeats[i * 2 + (i % 2)]; plan.push({ seat: s, avatar: ck.profile?.avatar, kind: 'work' }); free.delete(s); });
  // the other tables: a pair chatting, someone alone on a phone, a laptop or two, or empty
  for (let t = 0; t < room.tables.length; t++) {
    const pair = tableSeats.filter(s => s.table === t && free.has(s)); if (pair.length < 2) continue;
    const r = rnd();
    if (r < 0.38) pair.forEach(s => { plan.push({ seat: s, kind: 'chat' }); free.delete(s); });
    else if (r < 0.58) { plan.push({ seat: pair[0], kind: 'phone' }); free.delete(pair[0]); }
    else if (r < 0.78) { plan.push({ seat: pair[1], kind: 'work' }); free.delete(pair[1]); }
  }
  bench.forEach(s => { const r = rnd(); if (r < 0.5) { plan.push({ seat: s, kind: r < 0.25 ? 'phone' : 'sip' }); free.delete(s); } });
  const ids = [...LOCALS.m, ...LOCALS.f];
  plan.forEach((p, i) => {
    room.furnish(p.seat, { laptop: p.kind === 'work', cup: p.kind !== 'work' || rnd() < 0.7 });
    const id = p.avatar && AVATARS[p.avatar] ? p.avatar : ids[Math.floor(rnd() * ids.length)], look = 1 + Math.floor(rnd() * (LOOKS - 1));
    const who = { kind: p.kind, seat: p.seat, h: null, next: 2 + rnd() * 6 };
    room.crowd.push(who);
    createHuman(id, look).then(h => {
      who.h = h;
      const fx = Math.sin(p.seat.face), fz = Math.cos(p.seat.face);
      h.root.position.set(p.seat.x - ROOM_AT.x - fx * 0.06, 0, p.seat.z - ROOM_AT.z - fz * 0.06); h.root.rotation.y = p.seat.face;
      h.setSit(1, p.kind === 'work' ? 0.18 : p.kind === 'chat' ? 0.06 : 0.1, p.seat.h);
      h.setPhone(p.kind === 'phone');
      room.group.add(h.root);
    }).catch(() => {});
  });
}
const _myHead = new THREE.Vector3();
function myHead() { return _myHead.set(me.x, (player ? player.position.y : 0) + 1.55, me.z); }
function stepCrowd(dt) {
  if (!indoor?.room.crowd) return;
  const hx = me.x - ROOM_AT.x, hz = me.z - ROOM_AT.z;
  barista?.h.lookAt(myHead());
  for (const w of indoor.room.crowd) {
    if (!w.h) continue;
    const near = Math.hypot(w.seat.x - me.x, w.seat.z - me.z) < 3.5;
    w.h.lookAt(near && w.kind !== 'phone' ? myHead() : null);
    w.h.setSpeed(0, dt); w.h.update(dt);
    if (REDUCED || (w.next -= dt) > 0) continue;
    w.next = w.kind === 'chat' ? 2.5 + Math.random() * 4 : 7 + Math.random() * 10;
    if (!w.h.busy && w.kind !== 'phone') w.h.gesture(w.kind === 'chat' ? (Math.random() < 0.8 ? 'talk' : 'look') : 'look');
  }
}
function leaveCafe() {
  if (!indoor) return;
  const { cafe: c, room, back } = indoor;
  scene.remove(room.group);
  indoor = null;
  street?.lightRoom(null);
  if (c.label) c.label.el.hidden = false;
  $('#minimap').hidden = false;
  // step out onto the footpath in front of the door, facing the street
  const f = c.face ?? 0;
  for (const k of [1.0, 1.6, 2.2, 0.4]) { me.x = c.x + Math.sin(f) * k; me.z = c.z + Math.cos(f) * k; if (!blocked(me.x, me.z) && !personAt(me.x, me.z)) break; }
  me.yaw = f; me.speed = 0; camYaw = f + Math.PI; camDist = back.camDist; snapCam = true;
  street?.placeCafeLights(me.x, me.z);
  updateStreet(); updateNearest();
}
promptEl.addEventListener('click', () => interact());
let lastStreet = null;
function updateStreet() {
  if (indoor) { if (lastStreet !== indoor.cafe.n) { lastStreet = indoor.cafe.n; $('#street').innerHTML = `${esc(indoor.cafe.n)}<small>inside</small>`; } return; }
  const r = nearestRoad(me.x, me.z, rd => rd.n && rd.w >= 4);
  const s = r && r.d < 40 ? r.road.n : '';
  if (s !== lastStreet) { lastStreet = s; $('#street').innerHTML = s ? `${esc(s)}<small>${esc(area.name)}</small>` : esc(area.name); }
}

/* ---------- sheets ---------- */
const SHEETS = ['#card', '#find', '#join', '#areas', '#cafe', '#checkin', '#bigmap'];
function closeSheets() { SHEETS.forEach(s => $(s).hidden = true); }
document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', closeSheets));
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 3600); }

function safeLink(d) {
  const out = [];
  if (d.linkedin && /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(d.linkedin)) out.push(`<a href="${esc(d.linkedin)}" target="_blank" rel="noopener noreferrer">LinkedIn</a>`);
  if (d.x_handle && /^[A-Za-z0-9_]{1,15}$/.test(d.x_handle)) out.push(`<a href="https://x.com/${esc(d.x_handle)}" target="_blank" rel="noopener noreferrer">@${esc(d.x_handle)}</a>`);
  return out.join(' · ');
}
function openCard(p) {
  closeSheets();
  const d = p.data;
  $('#cPic').src = thumbUrl(d.avatar || 'm1');
  $('#cName').textContent = d.name;
  $('#cRole').textContent = [d.role, d.company].filter(Boolean).join(' · ');
  $('#cEx').hidden = !p.example;
  const ck = p.checkin;
  $('#cNote').textContent = ck?.topic ? '💬 ' + ck.topic : (d.emoji ? d.emoji + ' ' : '') + (d.note || 'Just walking around.');
  $('#cWhere').innerHTML = [ck ? `☕ Working from <b>${esc(ck.cafe.n)}</b> until ${until(ck.ends_at)}${ck.open_to_chat ? ' · happy to chat' : ' · heads-down'}` : (d.place ? `Usually around ${esc(d.place)}` : ''), safeLink(d)].filter(Boolean).join(' · ');
  $('#hiBtn').onclick = async () => {
    closeSheets(); greet(p);
    if (p.example || db.mode === 'demo') return toast(`You waved at ${d.name.split(' ')[0]}. Example profiles can't wave back.`);
    try { await db.wave(d.id); toast(`👋 Sent. ${d.name.split(' ')[0]} will see it.`); }
    catch (e) { toast(e.message); if (/log in/i.test(e.message)) openJoin(); }
  };
  $('#card').hidden = false;
}
function interact() {
  if (indoor && atExit) return leaveCafe();
  if (doorCafe && !nearest) return enterCafe(doorCafe);
  const p = nearest; if (!p) return; greet(p); clearTimeout(interact.t); interact.t = setTimeout(() => { if (people.includes(p)) openCard(p); }, 1100); }

function openFind() { closeSheets(); $('#find').hidden = false; $('#findQ').value = ''; renderFind(''); setTimeout(() => $('#findQ').focus(), 30); }
const distTo = (x, z) => Math.hypot(x - me.x, z - me.z);
const fmtD = d => d < 950 ? `${Math.round(d / 10) * 10} m` : `${(d / 1000).toFixed(1)} km`;
function renderFind(q) {
  q = q.toLowerCase();
  const total = cafes.reduce((n, c) => n + c.here.length, 0);
  $('#findSub').textContent = `${total} people across ${cafes.filter(c => c.here.length).length} cafés in ${area.name}. Busiest first.`;
  const match = c => !q || [c.n, ...c.here.flatMap(k => [k.topic, k.profile.name, k.profile.company, k.profile.role])].join(' ').toLowerCase().includes(q);
  const list = cafes.filter(match).sort((a, b) => b.here.length - a.here.length || distTo(a.x, a.z) - distTo(b.x, b.z));
  $('#findList').innerHTML = list.map(c => {
    const cos = [...new Set(c.here.map(k => k.profile.company).filter(Boolean))];
    const topic = c.here.find(k => k.topic)?.topic;
    const ex = c.here.length && c.here.every(k => k.example);
    return `<li data-c="${esc(c.id)}"><span class="sw" style="background:${c.here.length >= 4 ? '#B23A2E' : c.here.length ? '#3E2723' : '#D8CBB8'};color:#fff">${c.here.length || '·'}</span><span><b>${esc(c.n)}${ex ? '<span class="expill">EXAMPLE</span>' : ''}</b><small>${c.here.length ? `${c.here.length} working · ${cos.length} ${cos.length === 1 ? 'company' : 'companies'}` : 'nobody checked in'} · ${fmtD(distTo(c.x, c.z))}${c.coming.length ? ` · ${c.coming.length} on the way` : ''}</small>${topic ? `<small>💬 ${esc(topic)}</small>` : ''}</span></li>`;
  }).join('') || '<li><small>No café matches.</small></li>';
}
$('#findQ').addEventListener('input', e => renderFind(e.target.value));
$('#findList').addEventListener('click', e => { const li = e.target.closest('li[data-c]'); if (li) openCafe(cafes.find(c => c.id === li.dataset.c)); });

function walkTo(x, z, lookX, lookZ) {
  if (indoor) leaveCafe(); // anywhere you're sent is out on the street
  const r = nearestRoad(x, z, rd => rd.w >= 4);
  let px = x, pz = z;
  if (r) { const L = Math.hypot(x - r.x, z - r.z) || 1; px = r.x + (x - r.x) / L * Math.min(L, r.road.w / 2 + 1.2); pz = r.z + (z - r.z) / L * Math.min(L, r.road.w / 2 + 1.2); }
  if (blocked(px, pz)) { px = r?.x ?? x; pz = r?.z ?? z; }
  me.x = px; me.z = pz; me.speed = 0; me.yaw = Math.atan2(lookX - px, lookZ - pz); camYaw = me.yaw + Math.PI; snapCam = true;
  lodPeople();
}
let openedCafe = null;
function openCafe(c) {
  if (!c) return;
  closeSheets(); openedCafe = c;
  $('#kInside').hidden = c.face == null || !!indoor;
  $('#kInside').onclick = () => { closeSheets(); enterCafe(c); };
  const ex = c.here.length && c.here.every(k => k.example);
  $('#kName').textContent = '☕ ' + c.n;
  const t = c.tags || {};
  const KIND = { cafe: 'café', coworking_space: 'coworking', bakery: 'bakery', tea: 'tea shop', coffee: 'coffee shop', restaurant: 'restaurant', fast_food: 'quick bites', pub: 'brewpub' };
  $('#kMeta').innerHTML = [KIND[c.kind] || 'café', fmtD(distTo(c.x, c.z)) + ' away', ['wlan', 'yes', 'wifi'].includes(t.internet_access) ? 'Wi-Fi' : t.internet_access === 'no' ? 'no Wi-Fi' : '', t.outdoor_seating === 'yes' ? 'outdoor seating' : '', t.opening_hours ? esc(t.opening_hours) : '', ex ? '<span class="expill">EXAMPLE CROWD</span>' : ''].filter(Boolean).join(' · ');
  const cos = [...new Set(c.here.map(k => k.profile.company).filter(Boolean))];
  const chat = c.here.filter(k => k.open_to_chat).length;
  $('#kStats').innerHTML = `<div><b>${c.here.length}</b><small>working now</small></div><div><b>${cos.length}</b><small>companies</small></div><div><b>${chat}</b><small>open to chat</small></div><div><b>${c.coming.length}</b><small>on the way</small></div>`;
  const topics = [...new Set(c.here.map(k => k.topic).filter(Boolean))].slice(0, 3);
  $('#kTopics').innerHTML = topics.map(tp => `<div class="topic">💬 ${esc(tp)}</div>`).join('');
  $('#kPeople').innerHTML = c.here.map(k => `<li><img src="${thumbUrl(k.profile.avatar || 'm1')}" alt=""><span><b>${esc(k.profile.name)}</b>${k.example ? '<span class="expill">EXAMPLE</span>' : ''}<small>${esc([k.profile.role, k.profile.company].filter(Boolean).join(' · '))} · until ${until(k.ends_at)}</small></span></li>`).join('')
    || '<li><small>Nobody has checked in here yet. Be the first, and others will see one person working.</small></li>';
  const soon = [...c.coming].sort((a, b) => arriveAt(a) - arriveAt(b));
  $('#kComingH').hidden = !soon.length;
  $('#kComing').innerHTML = soon.map(k => `<li><img src="${thumbUrl(k.profile.avatar || 'm1')}" alt=""><span><b>${esc(k.profile.name)}</b>${k.example ? '<span class="expill">EXAMPLE</span>' : ''}${k.user_id === db.user()?.id && !k.example ? ' <small class="you">you</small>' : ''}<small>${esc([k.profile.role, k.profile.company].filter(Boolean).join(' · '))}</small></span><span class="eta">${etaText(k)}</span></li>`).join('');
  // "On my way": not shown for the café you're already sitting in
  const mineHere = myComing?.cafe_id === c.id, sittingHere = myCheckin?.cafe_id === c.id;
  $('#kComingBtn').hidden = sittingHere;
  $('#kComingBtn').textContent = mineHere ? 'Not coming' : 'On my way';
  $('#kComingBtn').classList.toggle('on', mineHere);
  $('#kEta').hidden = true;
  $('#kComingBtn').onclick = async () => {
    if (mineHere) {
      try { await db.notComing(); await loadPeople(); openCafe(cafes.find(x => x.id === c.id)); toast('Okay, the table won\'t expect you.'); } catch (err) { toast(err.message); }
      return;
    }
    if (!readyToShare(c)) return;
    $('#kEta').hidden = !$('#kEta').hidden;
  };
  $('#kEta').onclick = async e => {
    const b = e.target.closest('button[data-eta]'); if (!b) return;
    const other = myComing && myComing.cafe_id !== c.id ? myComing.cafe_name : null;
    try {
      await db.comingTo({ area: area.id, cafe_id: c.id, cafe_name: c.n, eta: +b.dataset.eta });
      await loadPeople(); openCafe(cafes.find(x => x.id === c.id));
      toast(db.mode === 'demo'
        ? `On your way to ${c.n} (this device only until Supabase is connected).`
        : `${c.n} can see you're coming in about ${b.dataset.eta} min.${other ? ` No longer heading to ${other}.` : ''} It clears when you check in.`);
    } catch (err) { toast(err.message); }
  };
  $('#kWalk').onclick = () => { closeSheets(); walkTo(c.x + Math.sin(c.face ?? 0) * 6, c.z + Math.cos(c.face ?? 0) * 6, c.x, c.z); };
  $('#kJoin').onclick = () => openCheckin(c);
  $('#cafe').hidden = false;
}

const arriveAt = k => new Date(k.started_at).getTime() + (k.eta_min || 10) * 60e3;
function etaText(k) { const m = Math.round((arriveAt(k) - Date.now()) / 60e3); return m >= 1 ? `in ~${m} min` : 'arriving now'; }
let pendingComing = null; // the café you wanted to head to before we asked who you are
function readyToShare(c) {
  if (db.mode === 'supabase' && !db.user()) { pendingComing = c; openJoin(); toast('Log in first, so the table knows it\'s really you.'); return false; }
  if (!myProfile) { pendingComing = c; openJoin(); toast('Add your name and what you do first, so the table knows who\'s coming.'); return false; }
  return true;
}

/* ---------- check in ---------- */
let pendingCafe = null; // the café you picked before we asked who you are
function openCheckin(preferred) {
  closeSheets();
  if (preferred) pendingCafe = preferred; else preferred = pendingCafe;
  if (db.mode === 'supabase' && !db.user()) { openJoin(); return toast('Log in first, so your check-in is really you.'); }
  if (!myProfile) { openJoin(); return toast('Add your name and what you do first. Then check in.'); }
  pendingCafe = null;
  const near = preferred || [...cafes].sort((a, b) => distTo(a.x, a.z) - distTo(b.x, b.z))[0];
  const sorted = [...cafes].sort((a, b) => distTo(a.x, a.z) - distTo(b.x, b.z));
  const cur = myCheckin?.cafe_id;
  $('#ckCafe').innerHTML = sorted.map(c => `<option value="${esc(c.id)}" ${c.id === (preferred?.id || cur || near?.id) ? 'selected' : ''}>${esc(c.n)} · ${fmtD(distTo(c.x, c.z))}</option>`).join('');
  const f = $('#checkinForm');
  f.topic.value = myCheckin?.topic || ''; f.open_to_chat.checked = myCheckin ? !!myCheckin.open_to_chat : true;
  $('#ckOut').hidden = !myCheckin;
  $('#ckSub').textContent = myCheckin ? `You're at ${myCheckin.cafe_name} until ${until(myCheckin.ends_at)}.` : 'Your check-in ends by itself, so café counts are always right now.';
  $('#ckSave').textContent = myCheckin ? 'Update' : 'Check in';
  $('#checkin').hidden = false;
}
$('#checkinBtn').addEventListener('click', () => openCheckin(null));
$('#checkinForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target, c = cafes.find(x => x.id === f.cafe.value); if (!c) return;
  const btn = $('#ckSave'); btn.disabled = true;
  try {
    await db.checkIn({ area: area.id, cafe_id: c.id, cafe_name: c.n, topic: f.topic.value, open_to_chat: f.open_to_chat.checked, hours: +f.hours.value });
    closeSheets();
    await loadPeople();
    if (indoor && indoor.cafe.id === c.id) indoor.room.setWho(c.here.map(ck => ck.profile || {})); // already here: stay inside
    else walkTo(c.x + Math.sin(c.face ?? 0) * 5, c.z + Math.cos(c.face ?? 0) * 5, c.x, c.z);
    toast(db.mode === 'demo' ? `Checked in at ${c.n} (this device only until Supabase is connected).` : `You're working from ${c.n}. Anyone in ${area.name} can see you there.`);
  } catch (err) { toast(err.message); }
  btn.disabled = false;
});
$('#ckOut').addEventListener('click', async () => { try { await db.checkOut(); closeSheets(); await loadPeople(); toast('Checked out. See you at the next table.'); } catch (err) { toast(err.message); } });
$('#findBtn').addEventListener('click', openFind);

function openAreas() {
  closeSheets();
  $('#areaList').innerHTML = AREAS.map(a => `<li data-a="${a.id}" class="${a.id === area?.id ? 'on' : ''}"><b>${esc(a.name)}</b><small>${esc(a.blurb)}</small></li>`).join('');
  $('#areas').hidden = false;
}
$('#areaBtn').addEventListener('click', openAreas);
$('#areaList').addEventListener('click', e => { const li = e.target.closest('li[data-a]'); if (li) { closeSheets(); goTo(li.dataset.a); } });

/* ---------- log in + your profile ---------- */
const AV_IDS = [...new Set([...LOCALS.m.slice(0, 7), ...LOCALS.f.slice(0, 5), ...Object.keys(AVATARS)])];
let pickedAvatar = me.avatar;
$('#avatars').innerHTML = AV_IDS.map(id => `<button type="button" data-av="${id}" title="${esc(AVATARS[id].label)}"><img src="${thumbUrl(id)}" alt="${esc(AVATARS[id].label)}"></button>`).join('');
const markAvatar = () => document.querySelectorAll('#avatars button').forEach(b => b.setAttribute('aria-pressed', b.dataset.av === pickedAvatar));
$('#avatars').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { pickedAvatar = b.dataset.av; markAvatar(); setPlayerAvatar(pickedAvatar); } });

function openJoin() {
  closeSheets();
  const needLogin = db.mode === 'supabase' && !db.user();
  $('#loginView').hidden = !needLogin; $('#profileView').hidden = needLogin;
  $('#demoNote').hidden = db.mode !== 'demo';
  if (!needLogin) {
    const f = $('#joinForm'), p = myProfile || {};
    for (const k of ['name', 'role', 'company', 'note', 'linkedin', 'x_handle']) f[k].value = p[k] || '';
    if (!myProfile && !f.name.value) f.name.value = db.identity().name; // from Google or LinkedIn sign-in
    f.open_to_work.checked = !!p.open_to_work;
    pickedAvatar = p.avatar || me.avatar; markAvatar();
    $('#removeBtn').hidden = !myProfile;
    $('#logoutBtn').hidden = db.mode !== 'supabase';
    $('#joinTitle').textContent = myProfile ? 'Your profile' : 'Who are you?';
    $('#saveBtn').textContent = myProfile ? 'Save' : 'Save and check in';
  }
  $('#join').hidden = false;
}
$('#joinBtn').addEventListener('click', openJoin);
$('#loginForm').addEventListener('submit', async e => {
  e.preventDefault();
  const email = e.target.email.value.trim(); if (!email) return;
  const btn = e.target.querySelector('button'); btn.disabled = true;
  try { await db.signInEmail(email); $('#loginMsg').textContent = `Check ${email} for a login link. Open it on this device.`; }
  catch (err) { $('#loginMsg').textContent = err.message; }
  btn.disabled = false;
});
$('#googleBtn').addEventListener('click', async () => { try { await db.signInGoogle(); } catch (err) { $('#loginMsg').textContent = err.message; } });
$('#linkedinBtn').addEventListener('click', async () => { try { await db.signInLinkedIn(); } catch (err) { $('#loginMsg').textContent = err.message; } });
$('#joinForm').addEventListener('submit', async e => {
  e.preventDefault();
  const f = e.target;
  const data = { name: f.name.value, role: f.role.value, company: f.company.value, note: f.note.value, linkedin: f.linkedin.value, x_handle: f.x_handle.value,
    open_to_work: f.open_to_work.checked, emoji: '👋', avatar: pickedAvatar, area: area.id, x: me.x + 1.1 * Math.cos(me.yaw), z: me.z - 1.1 * Math.sin(me.yaw) }; // a step to your right
  if (blocked(data.x, data.z)) { data.x = me.x; data.z = me.z; }
  const btn = $('#saveBtn'); btn.disabled = true;
  try {
    myProfile = await db.saveProfile(data);
    placeProfile(myProfile); updateCount();
    closeSheets(); setLoginButton();
    if (pendingComing) { const c = cafes.find(x => x.id === pendingComing.id); pendingComing = null; if (c) { openCafe(c); $('#kEta').hidden = false; } }
    else if (!myCheckin) openCheckin(null); else toast('Saved.');
  } catch (err) { toast(err.message); }
  btn.disabled = false;
});
$('#removeBtn').addEventListener('click', async () => {
  if (!confirm('Remove yourself from the map? Your profile will be deleted.')) return;
  try { await db.deleteProfile(); if (myPin) { removePerson(myPin); live.delete(myPin.data.id); myPin = null; } myProfile = null; closeSheets(); setLoginButton(); updateCount(); toast('Removed. You\'re invisible again.'); }
  catch (err) { toast(err.message); }
});
$('#logoutBtn').addEventListener('click', async () => { await db.signOut(); myProfile = null; closeSheets(); setLoginButton(); goTo(area.id, { keepPos: true }); });
function setLoginButton() {
  const b = $('#joinBtn');
  if (myProfile) b.textContent = 'Me';
  else if (db.mode === 'supabase' && !db.user()) b.textContent = 'Log in';
  else b.textContent = 'Make a profile';
}

/* ---------- minimap, and the big map it opens ---------- */
const mini = $('#minimap'), mctx = mini.getContext('2d');
let flat = null;
function drawMiniBase() { flat = createMap(MAP, LIMIT); flat.drawBase(); bigView = null; }
const mapPeople = () => people.filter(p => !p.isMe && !p.checkin).map(p => ({ x: p.root.position.x, z: p.root.position.z, color: p.example ? '#E9B872' : '#E8743B' }));
function drawMini() {
  if (!flat || mini.hidden) return;
  flat.render(mctx, 180, 180, me.x, me.z, 0.85, { me, cafes, people: mapPeople(), dpr: mini.width / 180 });
  if (!$('#bigmap').hidden) drawBig();
}
// the big map: drag to move, wheel or +/− to zoom, tap a café to open it
const bigC = $('#bigCanvas'), bctx = bigC.getContext('2d');
let bigView = null, bigDrag = null;
function openBigMap() {
  if (indoor) return;
  closeSheets(); $('#bigmap').hidden = false;
  bigView = { x: me.x, z: me.z, mpp: 0.6 }; sizeBig(); drawBig();
}
function sizeBig() { const r = bigC.getBoundingClientRect(), d = Math.min(2, devicePixelRatio || 1); bigC.width = Math.round(r.width * d); bigC.height = Math.round(r.height * d); bigC.dpr = d; }
let bigT = 0;
function drawBig() {
  if (!flat || !bigView) return;
  const now = performance.now(); if (now - bigT < 60 && !bigDrag) return; bigT = now; // a few times a second is plenty
  const w = bigC.width / bigC.dpr, h = bigC.height / bigC.dpr;
  flat.render(bctx, w, h, bigView.x, bigView.z, bigView.mpp, { me, cafes, people: mapPeople(), dpr: bigC.dpr, big: true });
}
const zoomBig = (f, ax, az) => {
  const m = Math.max(0.12, Math.min(2.2, bigView.mpp * f)), k = m / bigView.mpp;
  if (ax != null) { bigView.x = ax + (bigView.x - ax) * k; bigView.z = az + (bigView.z - az) * k; }
  bigView.mpp = m; bigT = 0; drawBig();
};
const bigAt = e => { const r = bigC.getBoundingClientRect(); return [bigView.x + (e.clientX - r.left - r.width / 2) * bigView.mpp, bigView.z + (e.clientY - r.top - r.height / 2) * bigView.mpp]; };
bigC.addEventListener('pointerdown', e => { bigDrag = { x: e.clientX, y: e.clientY, vx: bigView.x, vz: bigView.z, moved: 0 }; bigC.setPointerCapture(e.pointerId); });
bigC.addEventListener('pointermove', e => {
  if (!bigDrag) return;
  bigDrag.moved = Math.max(bigDrag.moved, Math.hypot(e.clientX - bigDrag.x, e.clientY - bigDrag.y));
  bigView.x = bigDrag.vx - (e.clientX - bigDrag.x) * bigView.mpp; bigView.z = bigDrag.vz - (e.clientY - bigDrag.y) * bigView.mpp; drawBig();
});
bigC.addEventListener('pointerup', e => {
  const tap = bigDrag && bigDrag.moved < 5; bigDrag = null;
  if (!tap) return;
  const [x, z] = bigAt(e), hit = cafes.map(c => [Math.hypot(c.x - x, c.z - (z + 10 * bigView.mpp)), c]).filter(([d]) => d < 16 * bigView.mpp).sort((a, b) => a[0] - b[0])[0];
  if (hit) { $('#bigmap').hidden = true; openCafe(hit[1]); }
});
bigC.addEventListener('wheel', e => { e.preventDefault(); const [x, z] = bigAt(e); zoomBig(Math.exp(e.deltaY * 0.0015), x, z); }, { passive: false });
$('#bigIn').addEventListener('click', () => zoomBig(0.7));
$('#bigOut').addEventListener('click', () => zoomBig(1.4));
$('#bigMe').addEventListener('click', () => { bigView.x = me.x; bigView.z = me.z; bigT = 0; drawBig(); });
$('#bigClose').addEventListener('click', () => { $('#bigmap').hidden = true; });
addEventListener('resize', () => { if (!$('#bigmap').hidden) { sizeBig(); bigT = 0; drawBig(); } });
mini.addEventListener('click', openBigMap);

function stepPeople(dt) {
  const now = Date.now();
  for (const p of [...people]) {
    if (p.isMe) continue;
    if (p.greetT > 0) p.greetT -= dt;
    if (p.sayUntil && now > p.sayUntil) { p.sayUntil = 0; p.say = null; relabel(p); }
    if (p.st ? stepAgent(p, dt) === 'gone' : (stepIdle(p, dt), false)) { removePerson(p); continue; }
    if (!p.human) continue;
    // about a third of people are on their phone when they're on their feet (not while saying hi, or sitting down)
    p.phoneUser ??= hash(String(p.data.id || p.data.name) + 'phone') < 0.35;
    // at a café, everyone picks their phone up now and then: a spell of 10-30 s every minute or two, each on their own clock
    p.phoneClock ??= { at: hash(String(p.data.id || p.data.name) + 'pc') * 90, every: 60 + hash(String(p.data.id || p.data.name) + 'pe') * 60, spell: 10 + hash(String(p.data.id || p.data.name) + 'ps') * 20 };
    const atCafe = p.st?.name === 'seated' || p.st?.name === 'stand';
    p.onPhone = atCafe
      ? ((performance.now() / 1000 + p.phoneClock.at) % p.phoneClock.every) < p.phoneClock.spell * (p.phoneUser ? 1.8 : 1)
      : p.phoneUser && !['sit', 'seated'].includes(p.st?.name) && !(p.sitW > 0.05);
    p.human.setPhone(p.onPhone && !(p.greetT > 0));
    // most people at a café table are working: a laptop opens in front of them once they're sat down, and shuts when they get up
    const seatedAt = p.st?.name === 'seated' && p.spot?.table;
    if (seatedAt && !p.laptop && hash(String(p.data.id || p.data.name) + 'laptop') < 0.7) {
      const t = p.spot.table;
      p.laptop = makeLaptop(hash(String(p.data.id || p.data.name) + 'screen'), 0.75 - 0.42 + 0.05, t.y + 0.785 - p.root.position.y);
      p.laptop.t = 0; p.root.add(p.laptop.g);
    }
    if (p.laptop) {
      p.laptop.t = Math.max(0, Math.min(1, p.laptop.t + (seatedAt ? dt : -dt * 1.5) / 1.2));
      p.laptop.open(p.laptop.t * p.laptop.t * (3 - 2 * p.laptop.t));
      if (!seatedAt && p.laptop.t === 0) { p.root.remove(p.laptop.g); p.laptop = null; } // packed away
    }
    p.human.setSit(p.sitW, p.lean);
    p.human.setSpeed(p.animSpeed, dt);
    // someone close by, not hurrying past, glances over at you
    { const d = Math.hypot(p.root.position.x - me.x, p.root.position.z - me.z); p.human.lookAt(!indoor && d < 6 && p.animSpeed < 1.0 && !p.onPhone ? myHead() : null); }
    p.human.update(dt);
    // wave back once they've stopped and are facing you (seated people just wave)
    if (p.greetT > 0 && !p.waved && p.animSpeed < 0.35 && (p.sitW > 0.5 || Math.abs(angDiff(Math.atan2(me.x - p.root.position.x, me.z - p.root.position.z), p.root.rotation.y)) < 0.5)) { p.human.gesture('wave'); p.waved = true; }
    // settled people chat with their hands and look around now and then
    const settled = !p.st || p.st.name === 'seated' || p.st.name === 'stand';
    if (!REDUCED && settled && !(p.greetT > 0) && (p.next -= dt) < 0) { p.next = 5 + Math.random() * 9; if (!p.human.busy && !p.onPhone) p.human.gesture(Math.random() < 0.7 ? 'talk' : 'look'); } // (no chatting with your head in your phone)
  }
}
/* ---------- loop ---------- */
function resize() { renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); }
addEventListener('resize', resize); resize();
const clock = new THREE.Clock();
let slow = 0, started = false, lodT = 0, meOnRoad = false;
const peds = [];
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
  if (!area) return;
  if (started) stepPlayer(dt); else { camYaw += dt * 0.06; if (player) { player.position.set(me.x, groundY(me.x, me.z), me.z); player.rotation.y = me.yaw; } }
  if (playerHuman) { playerHuman.setSpeed(me.speed, dt); playerHuman.update(dt); }
  if (barista && indoor) { barista.h.setSpeed(0, dt); barista.h.update(dt); }
  stepCrowd(dt);
  stepPeople(dt);
  if (showingExamples && (visitorT -= dt) < 0) { visitorT = 35 + Math.random() * 40; spawnVisitor(); }
  if (street) {
    peds.length = 0;
    for (const p of people) if (p.onRoad) peds.push(p.root.position);
    if (meOnRoad) peds.push(player ? player.position : { x: me.x, z: me.z });
    street.update(dt, t, peds);
  }
  stepCamera(dt);
  if ((slow += dt) > 0.2) { slow = 0; applyTime(); if (!indoor) street?.placeCafeLights(me.x, me.z); meOnRoad = started && !!onCarriageway(me.x, me.z); updateStreet(); updateNearest(); if ((lodT += 1) % 5 === 0) lodPeople(); }
  renderer.render(scene, camera);
  updateLabels();
  drawMini();
}
requestAnimationFrame(frame);

/* ---------- start ---------- */
(async () => {
  db = await connect();
  $('#mode').textContent = db.mode === 'supabase' ? 'live' : 'demo';
  $('#mode').className = 'mode ' + db.mode;
  try { myProfile = await db.myProfile(); } catch { myProfile = null; }
  if (myProfile && !myProfile.area) myProfile = null; // old prototype data
  if (myProfile?.avatar) me.avatar = myProfile.avatar;
  db.onAuth(async () => { try { myProfile = await db.myProfile(); } catch { myProfile = null; } setLoginButton(); if (db.user() && !myProfile) openJoin(); });
  setLoginButton();
  await setPlayerAvatar(me.avatar);
  const fromHash = location.hash.slice(1);
  await goTo(AREAS.some(a => a.id === fromHash) ? fromHash : (myProfile?.area || AREAS[0].id));
  const enter = $('#enter'); enter.disabled = false; enter.textContent = 'Walk in ▸';
  enter.addEventListener('click', () => { started = true; $('#intro').classList.add('gone'); toast('Walk up to anyone and press E to say hi.'); });
  if (db.mode === 'supabase' && db.user() && !myProfile) { started = true; $('#intro').classList.add('gone'); openJoin(); }
})();
addEventListener('hashchange', () => { const id = location.hash.slice(1); if (area && id !== area.id && AREAS.some(a => a.id === id)) goTo(id); });
window.__galli = { me, get indoor() { return indoor; }, get map() { return MAP; }, mkRoute: pts => mkRoute(pts), routeAt: (r, s) => routeAt(r, s), get people() { return people; }, get area() { return area; }, get db() { return db; }, get street() { return street; }, snap() { snapCam = true; }, camera, renderer, freeCam: false, set camYaw(v) { camYaw = v; }, spawnVisitor: () => spawnVisitor(), addWalker: (c, cm, o) => addWalker(c, cm, o), get cafes() { return cafes; }, stepPeople: dt => stepPeople(dt), trafficClear: (r, c, sp) => trafficClear(r, c, sp), crossingsOf: r => crossingsOf(r), get visitorT() { return visitorT; }, get showingExamples() { return showingExamples; } };
