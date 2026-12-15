// Vehicles you'd actually see on an east Bengaluru road: white and silver hatchbacks and SUVs,
// green-and-yellow autos, BMTC buses, and scooters parked outside every shop.
// Shapes are side profiles extruded across the width with rounded edges, painted with clear-coat
// so they pick up the sky like real paint does. Forward is +z, ground is y = 0.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// A side profile (z, y) pushed out to `width`, centred on x = 0, with soft edges.
function profile(pts, width, bevel = 0.07) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: width - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 6 });
  g.rotateY(-Math.PI / 2); g.translate((width - bevel * 2) / 2, 0, 0); // shape x -> world z
  g.computeVertexNormals();
  return g;
}
const mesh = (g, m) => { const x = new THREE.Mesh(g, m); x.castShadow = true; return x; };

const PAINTS = ['#F4F4F2', '#F4F4F2', '#F4F4F2', '#C7CACE', '#C7CACE', '#9EA3A8', '#2A2C30', '#7D1C24', '#1F3B63', '#5B6B5A', '#E9E2D2', '#B8452F'];
const paintCache = new Map();
const paint = hex => {
  if (!paintCache.has(hex)) paintCache.set(hex, new THREE.MeshPhysicalMaterial({ color: hex, metalness: 0.45, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.08 }));
  return paintCache.get(hex);
};
const GLASS = new THREE.MeshPhysicalMaterial({ color: '#1b232b', metalness: 0.1, roughness: 0.05, clearcoat: 1 });
const TYRE = new THREE.MeshStandardMaterial({ color: '#1a1a1a', roughness: 0.9 });
const RIM = new THREE.MeshStandardMaterial({ color: '#c9cdd2', metalness: 1, roughness: 0.3 });
const BLACK = new THREE.MeshStandardMaterial({ color: '#1c1d1f', roughness: 0.6 });
const CHROME = new THREE.MeshStandardMaterial({ color: '#e8e8e8', metalness: 1, roughness: 0.15 });
const HEAD = new THREE.MeshStandardMaterial({ color: '#f4f1e8', emissive: '#fff6dc', emissiveIntensity: 0.25, roughness: 0.1 });
const TAIL = new THREE.MeshStandardMaterial({ color: '#8e1414', emissive: '#ff2a1a', emissiveIntensity: 0.35, roughness: 0.2 });
// after dark: the throw of the headlights on the road ahead (a soft additive wash, not a real light per vehicle)
const BEAM = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, map: (() => {
  const c = document.createElement('canvas'); c.width = 64; c.height = 128; const g = c.getContext('2d');
  // a fan that's brightest just ahead of the bumper and fades with distance and to the sides
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++) for (let x = 0; x < 64; x++) {
    const along = y / 127, half = 0.28 + 0.72 * along, across = Math.abs(x / 63 - 0.5) * 2 / half;
    const v = across > 1 ? 0 : (1 - across * across) * Math.pow(1 - along, 1.6) * Math.min(1, along * 8);
    const i = (y * 64 + x) * 4; img.data[i] = 255; img.data[i + 1] = 240; img.data[i + 2] = 205; img.data[i + 3] = Math.round(255 * v);
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})() });
function addBeam(g, front, width, reach = 11) {
  const p = new THREE.Mesh(new THREE.PlaneGeometry(width, reach).rotateX(-Math.PI / 2), BEAM);
  p.position.set(0, 0.09, front + reach / 2); p.renderOrder = 3; g.add(p); // (the texture's near end is at the bumper)
}
/** 0 in daylight .. 1 at night: headlights and tail lights on, and the road lit ahead. */
export function setVehicleNight(k) {
  HEAD.emissiveIntensity = 0.25 + 3.2 * k;
  TAIL.emissiveIntensity = 0.35 + 2.4 * k;
  BEAM.opacity = 0.55 * k;
  BEAM.visible = k > 0.01;
}

function plateTexture(yellow) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 32;
  const g = c.getContext('2d'); g.fillStyle = yellow ? '#F3C623' : '#F7F7F2'; g.fillRect(0, 0, 128, 32);
  g.strokeStyle = '#111'; g.lineWidth = 2; g.strokeRect(1, 1, 126, 30);
  g.fillStyle = '#111'; g.font = 'bold 19px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(`KA ${String(1 + Math.floor(Math.random() * 53)).padStart(2, '0')} ${'ABCDEMNP'[Math.floor(Math.random() * 8)]}${'ABCDEMNP'[Math.floor(Math.random() * 8)]} ${1000 + Math.floor(Math.random() * 8999)}`, 64, 17);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const PLATE = { w: new THREE.MeshStandardMaterial({ map: plateTexture(false), roughness: 0.4 }), y: new THREE.MeshStandardMaterial({ map: plateTexture(true), roughness: 0.4 }) };
const plateGeo = new THREE.PlaneGeometry(0.5, 0.12);

function wheel(r = 0.31, w = 0.2) {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(r, r, w, 20).rotateZ(Math.PI / 2), TYRE));
  const rim = mesh(new THREE.CylinderGeometry(r * 0.62, r * 0.62, w + 0.01, 14).rotateZ(Math.PI / 2), RIM); g.add(rim);
  return g;
}
function addWheels(g, pts, r, w) { for (const [x, z] of pts) { const wh = wheel(r, w); wh.position.set(x, r, z); g.add(wh); } }
function addPlates(g, z, y, yellow) {
  for (const s of [1, -1]) { const p = new THREE.Mesh(plateGeo, yellow ? PLATE.y : PLATE.w); p.position.set(0, y, z * s + 0.01 * s); p.rotation.y = s > 0 ? 0 : Math.PI; g.add(p); }
}

/** Hatchback, sedan or SUV. */
export function makeCar(seed) {
  const r = (k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
  const type = r(1) < 0.45 ? 'hatch' : r(1) < 0.75 ? 'sedan' : 'suv';
  const taxi = r(2) < 0.12; // yellow-plate cab
  const body = paint(taxi ? '#F4F4F2' : PAINTS[Math.floor(r(3) * PAINTS.length)]);
  const g = new THREE.Group();
  const L = type === 'hatch' ? 3.85 : type === 'sedan' ? 4.4 : 4.5, W = type === 'suv' ? 1.82 : 1.7, H = type === 'suv' ? 1.72 : 1.5;
  const f = L / 2, b = -L / 2, belt = type === 'suv' ? 1.05 : 0.92, sill = type === 'suv' ? 0.42 : 0.36;
  // lower body to the window line
  g.add(mesh(profile([[b, sill], [f, sill], [f + 0.02, 0.55], [f - 0.12, belt - 0.12], [f - 1.0, belt], [b + 0.25, belt + 0.03], [b, belt - 0.12], [b - 0.02, 0.5]], W), body));
  // the glasshouse, a little narrower than the body
  const ws = type === 'sedan' ? f - 1.0 : f - 0.95, rear = type === 'sedan' ? b + 0.95 : b + 0.12;
  const roofF = ws - (H - belt) * 0.95, roofB = type === 'sedan' ? rear + 0.55 : rear + 0.12;
  g.add(mesh(profile([[ws, belt], [roofF, H - 0.04], [roofB, H - 0.03], [rear, belt]], W - 0.16, 0.05), GLASS));
  // roof panel and pillars in body colour, so it reads as a car and not a box of glass
  g.add(mesh(profile([[roofF + 0.05, H - 0.06], [roofB - 0.02, H - 0.05], [roofB - 0.02, H + 0.02], [roofF + 0.05, H + 0.02]], W - 0.12, 0.04), body));
  const pillar = new THREE.BoxGeometry(0.06, 0.05, 0.05);
  for (const s of [1, -1]) {
    const b2 = mesh(new THREE.BoxGeometry(0.05, H - belt, 0.09), body); b2.position.set(s * (W / 2 - 0.09), (H + belt) / 2, (roofF + roofB) / 2 + 0.15); g.add(b2); // B-pillar
    const mirror = mesh(new THREE.BoxGeometry(0.16, 0.1, 0.08), body); mirror.position.set(s * (W / 2 + 0.05), belt + 0.06, ws - 0.15); g.add(mirror);
    const hl = mesh(new THREE.BoxGeometry(0.34, 0.1, 0.04), HEAD); hl.position.set(s * (W / 2 - 0.3), 0.72, f + 0.005); g.add(hl);
    const tl = mesh(new THREE.BoxGeometry(0.3, 0.12, 0.04), TAIL); tl.position.set(s * (W / 2 - 0.25), belt - 0.18, b - 0.01); g.add(tl);
  }
  pillar.dispose();
  const grille = mesh(new THREE.BoxGeometry(W * 0.5, 0.14, 0.03), BLACK); grille.position.set(0, 0.6, f + 0.01); g.add(grille);
  const bumper = mesh(new THREE.BoxGeometry(W - 0.05, 0.16, 0.08), BLACK); bumper.position.set(0, 0.36, f - 0.02); g.add(bumper);
  const rb = bumper.clone(); rb.position.z = b + 0.02; g.add(rb);
  addPlates(g, L / 2 + 0.03, 0.5, taxi);
  const wr = type === 'suv' ? 0.36 : 0.31, wz = L / 2 - 0.75;
  addWheels(g, [[-W / 2 + 0.06, wz], [W / 2 - 0.06, wz], [-W / 2 + 0.06, -wz], [W / 2 - 0.06, -wz]], wr, 0.22);
  // a dark underbody so you never see daylight under the car
  const under = mesh(new THREE.BoxGeometry(W - 0.2, 0.18, L - 0.4), BLACK); under.position.y = 0.26; g.add(under);
  addBeam(g, f, 3.4);
  return { g, len: L + 0.4 };
}

/** The Bengaluru auto: green body, yellow hood, three wheels. */
const AUTO_GREEN = new THREE.MeshPhysicalMaterial({ color: '#1E7D45', roughness: 0.4, clearcoat: 0.6 });
const AUTO_YELLOW = new THREE.MeshStandardMaterial({ color: '#F2C21B', roughness: 0.55 });
const CANVAS = new THREE.MeshStandardMaterial({ color: '#191a1c', roughness: 0.9, side: THREE.DoubleSide });
export function makeAuto() {
  const g = new THREE.Group();
  // passenger tub at the back
  g.add(mesh(profile([[-1.25, 0.32], [0.35, 0.32], [0.55, 0.55], [0.5, 0.9], [-1.2, 0.95], [-1.3, 0.6]], 1.32), AUTO_GREEN));
  // driver's nose: narrow, rounded, headlight on the front
  g.add(mesh(profile([[0.35, 0.3], [1.25, 0.32], [1.32, 0.62], [1.2, 1.02], [0.55, 1.0]], 0.72, 0.1), AUTO_GREEN));
  const hl = mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 14).rotateX(Math.PI / 2), HEAD); hl.position.set(0, 0.95, 1.29); g.add(hl);
  addBeam(g, 1.32, 2.6, 8); // one dim headlamp
  for (const s of [1, -1]) { const tl = mesh(new THREE.BoxGeometry(0.12, 0.08, 0.04), TAIL); tl.position.set(s * 0.5, 0.5, -1.33); g.add(tl); }
  // yellow hood on top, black rexine wrapped round the back seat, two thin front posts
  g.add(mesh(profile([[-1.32, 1.7], [0.92, 1.7], [0.8, 1.9], [-1.3, 1.94]], 1.44, 0.12), AUTO_YELLOW));
  g.add(mesh(profile([[-1.3, 0.93], [-0.5, 0.93], [-0.5, 1.7], [-1.3, 1.7]], 1.4, 0.05), CANVAS));
  for (const s of [1, -1]) {
    const pole = mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.75, 6), BLACK); pole.position.set(s * 0.6, 1.33, 0.8); g.add(pole);
  }
  const screen = mesh(new THREE.PlaneGeometry(1.1, 0.6), GLASS); screen.position.set(0, 1.35, 0.82); screen.rotation.x = -0.15; g.add(screen);
  addPlates(g, 1.33, 0.48, true);
  addWheels(g, [[0, 1.0], [-0.6, -0.85], [0.6, -0.85]], 0.24, 0.13);
  return { g, len: 3.0 };
}

/** BMTC city bus with the blue-and-white livery. */
function busTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#f2f1ec'; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#1d5fa8'; g.fillRect(0, 150, 1024, 106);
  g.fillStyle = '#e8a01b'; g.fillRect(0, 146, 1024, 8);
  g.fillStyle = '#1b2026'; for (let x = 20; x < 1000; x += 92) g.fillRect(x, 40, 84, 92);
  g.fillStyle = '#ffffff'; g.font = 'bold 44px system-ui'; g.fillText('BMTC', 420, 222);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
let BUS_MAT = null;
export function makeBus() {
  BUS_MAT ||= new THREE.MeshPhysicalMaterial({ map: busTexture(), roughness: 0.35, clearcoat: 0.8 });
  const g = new THREE.Group();
  const body = mesh(new THREE.BoxGeometry(2.55, 2.75, 11.2), [BUS_MAT, BUS_MAT, new THREE.MeshStandardMaterial({ color: '#f2f1ec' }), BLACK, GLASS, GLASS]);
  body.position.y = 1.85; g.add(body);
  const wind = mesh(new THREE.PlaneGeometry(2.3, 1.3), GLASS); wind.position.set(0, 2.35, 5.61); g.add(wind);
  for (const s of [1, -1]) { const hl = mesh(new THREE.BoxGeometry(0.3, 0.15, 0.04), HEAD); hl.position.set(s * 0.95, 0.85, 5.61); g.add(hl); }
  for (const s of [1, -1]) { const tl = mesh(new THREE.BoxGeometry(0.28, 0.22, 0.04), TAIL); tl.position.set(s * 1.0, 0.95, -5.61); g.add(tl); }
  addBeam(g, 5.62, 4, 13);
  addPlates(g, 5.62, 0.6, true);
  addWheels(g, [[-1.12, 3.7], [1.12, 3.7], [-1.12, -3.3], [1.12, -3.3]], 0.5, 0.32);
  return { g, len: 11.8 };
}

/** One parked scooter (Activa-style), as a single merged geometry per material for instancing. */
export function scooterParts() {
  const bodyG = mergeGeometries([
    profile([[-0.75, 0.3], [0.2, 0.28], [0.45, 0.55], [0.55, 1.05], [0.38, 1.1], [0.2, 0.55], [-0.2, 0.6], [-0.75, 0.72], [-0.85, 0.5]], 0.36, 0.06)
  ]);
  const darkG = mergeGeometries([
    new THREE.BoxGeometry(0.32, 0.1, 0.62).translate(0, 0.78, -0.42),      // seat
    new THREE.CylinderGeometry(0.02, 0.02, 0.62, 6).rotateZ(Math.PI / 2).translate(0, 1.12, 0.42), // handlebar
    new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14).rotateZ(Math.PI / 2).translate(0, 0.22, 0.48),
    new THREE.CylinderGeometry(0.22, 0.22, 0.1, 14).rotateZ(Math.PI / 2).translate(0, 0.22, -0.6)
  ].map(x => x.index ? x.toNonIndexed() : x).map(x => { x.deleteAttribute('uv'); return x; }));
  return { bodyG, darkG, dark: BLACK, paints: ['#1d1d1f', '#d9d9d6', '#8c1c1c', '#2b4b7a', '#5e6266', '#efefea'].map(c => paint(c)) };
}
