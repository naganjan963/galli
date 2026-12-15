// A laptop on a café table, open in front of whoever is working there. Its screen is a small
// made-up window (an editor, a doc, a dashboard); after dark it glows and lights the table.
// Built in the sitter's own frame: forward +z, the table edge at `reach` ahead, y up from the floor.
import * as THREE from 'three';

const W = 0.31, D = 0.21, LID = 0.2;
const SHELL = new THREE.MeshStandardMaterial({ color: '#b9bcc1', roughness: 0.35, metalness: 0.6 });
const KEYS = new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.8 });

// a few kinds of screen, so a table of four doesn't look like a showroom
function screenTexture(kind) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 84; const g = c.getContext('2d');
  const dark = kind === 0;
  g.fillStyle = dark ? '#1e2230' : '#f3f4f6'; g.fillRect(0, 0, 128, 84);
  g.fillStyle = dark ? '#2b3042' : '#dfe3e8'; g.fillRect(0, 0, 128, 7); // title bar
  if (kind === 0) { // code
    const cols = ['#7fb4ff', '#e6c07b', '#98c379', '#c678dd', '#abb2bf'];
    for (let y = 11, i = 0; y < 82; y += 5, i++) { let x = 6 + (i * 37 % 4) * 6; for (let w = 0; w < 3; w++) { const l = 8 + (i * 13 + w * 29) % 26; g.fillStyle = cols[(i + w) % 5]; g.fillRect(x, y, l, 2.5); x += l + 4; if (x > 118) break; } }
  } else if (kind === 1) { // a doc
    g.fillStyle = '#ffffff'; g.fillRect(24, 10, 80, 74);
    g.fillStyle = '#9aa3ad'; for (let y = 18, i = 0; y < 80; y += 5, i++) g.fillRect(30, y, i % 6 === 5 ? 38 : 66, 2);
    g.fillStyle = '#3b4a5c'; g.fillRect(30, 12, 44, 3.5);
  } else { // a dashboard
    g.fillStyle = '#ffffff'; for (const [x, y, w, h] of [[6, 11, 56, 32], [66, 11, 56, 32], [6, 47, 116, 34]]) g.fillRect(x, y, w, h);
    g.fillStyle = '#3b82c4'; for (let i = 0; i < 8; i++) { const h = 6 + (i * 17 % 20); g.fillRect(10 + i * 6.4, 41 - h, 4, h); }
    g.strokeStyle = '#e07a3f'; g.lineWidth = 1.6; g.beginPath(); for (let i = 0; i <= 10; i++) g.lineTo(70 + i * 4.8, 36 - Math.abs(Math.sin(i * 0.9)) * 18); g.stroke();
    g.fillStyle = '#c8ced6'; for (let y = 52; y < 80; y += 5) g.fillRect(12, y, 104, 2);
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const DAY = new THREE.Color('#8a8f96'), NIGHT = new THREE.Color('#ffffff').multiplyScalar(1.25);
const SCREENS = [0, 1, 2].map(k => new THREE.MeshBasicMaterial({ map: screenTexture(k), color: DAY.clone(), toneMapped: false }));
// the screen's light on the table top
const POOL = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, map: (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(205,220,255,1)'); r.addColorStop(0.5, 'rgba(190,210,255,.3)'); r.addColorStop(1, 'rgba(190,210,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})() });

/** 0 in daylight .. 1 at night. */
export function setLaptopNight(k) {
  for (const m of SCREENS) m.color.copy(DAY).lerp(NIGHT, k);
  POOL.opacity = 0.55 * k; POOL.visible = k > 0.01;
}

const baseGeo = new THREE.BoxGeometry(W, 0.014, D), keysGeo = new THREE.PlaneGeometry(W - 0.04, D * 0.5).rotateX(-Math.PI / 2);
const lidGeo = new THREE.BoxGeometry(W, LID, 0.008).translate(0, LID / 2, 0), screenGeo = new THREE.PlaneGeometry(W - 0.025, LID - 0.025).translate(0, LID / 2, 0);
const poolGeo = new THREE.PlaneGeometry(0.5, 0.34).rotateX(-Math.PI / 2); // small enough to stay on the table top

/** reach: distance ahead to the laptop's front edge; top: table-top height. Returns { g, open(t) }. */
export function makeLaptop(seed, reach, top) {
  const g = new THREE.Group();
  g.position.set(0, top, reach + D / 2);
  const base = new THREE.Mesh(baseGeo, SHELL); base.position.y = 0.007; base.castShadow = true; g.add(base);
  const keys = new THREE.Mesh(keysGeo, KEYS); keys.position.set(0, 0.0145, -0.02); g.add(keys);
  // the lid hinges at the back edge (away from the sitter) and opens towards them, past upright
  const hinge = new THREE.Group(); hinge.position.set(0, 0.014, D / 2); g.add(hinge);
  const lid = new THREE.Mesh(lidGeo, SHELL); lid.castShadow = true; hinge.add(lid);
  const scr = new THREE.Mesh(screenGeo, SCREENS[Math.floor(seed * 3) % 3]); scr.position.z = -0.0045; scr.rotation.y = Math.PI; hinge.add(scr);
  const pool = new THREE.Mesh(poolGeo, POOL); pool.position.set(0, 0.016, -0.02); pool.renderOrder = 3; g.add(pool);
  const set = t => { // 0 shut (lid down over the keys) .. 1 open, tipped a little back
    hinge.rotation.x = -(1 - t) * Math.PI / 2 * 0.97 + t * 0.28;
    scr.visible = pool.visible = t > 0.3;
  };
  set(0);
  return { g, open: set };
}
