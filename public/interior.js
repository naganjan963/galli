// Inside a café: walk in through the door and you're in a room with a counter, an espresso machine,
// a chalk menu, pendant lights, tables with laptops, plants, and a board of who's working here now.
// The room is built away from the street (the street can't be seen through the walls anyway) and you
// walk back out through the same door.
import * as THREE from 'three';
import { leafMaterial, crownGeometry, patternTexture } from './look.js';
import { makeLaptop } from './laptop.js';
import { cafeKind, CAFE_LOOK } from './cafekind.js';

const W = 11, D = 9, H = 3.4;           // room: width (x), depth (z), height (m). The glass front is at +z.
const DOOR_X = W / 2 - 1.5, DOOR_W = 1.1;

const hash = s => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return (h >>> 0) / 4294967295; };
function rng(seed) { let s = Math.floor(seed * 2 ** 31) || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

function canvasTex(w, h, draw, { repeat = null, srgb = true } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
// stretch a plane's UVs to metres, so a texture that is "1 m" repeats every metre
function metres(geo, w, h) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w, uv.getY(i) * h); return geo; }

/* ---- textures, made once and shared by every café ---- */
let T = null;
function textures() {
  if (T) return T;
  const r = rng(0.37);
  T = {
    // white subway tiles for the counter front
    tile: canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = '#9aa0a3'; g.fillRect(0, 0, w, h);
      const th = h / 10, tl = w / 4;
      for (let row = 0; row < 10; row++) for (let x = -(row % 2) * tl / 2; x < w; x += tl) {
        const gr = g.createLinearGradient(0, row * th, 0, row * th + th);
        gr.addColorStop(0, '#fbfbf8'); gr.addColorStop(1, '#e4e6e3');
        g.fillStyle = gr; g.fillRect(x + 3, row * th + 3, tl - 6, th - 6);
      }
    }, { repeat: [1, 1] }),
    // what you see through the glass: the footpath and the shops across the road, softly out of focus
    street: canvasTex(1024, 512, (g, w, h) => {
      const sky = g.createLinearGradient(0, 0, 0, h * 0.45); sky.addColorStop(0, '#9cc3dc'); sky.addColorStop(1, '#dfe8e6');
      g.fillStyle = sky; g.fillRect(0, 0, w, h);
      g.filter = 'blur(6px)';
      for (let x = -20; x < w; x += 90 + r() * 80) { // buildings across the road
        const bw = 80 + r() * 120, top = h * (0.08 + r() * 0.25);
        g.fillStyle = `hsl(${20 + r() * 40}, ${20 + r() * 30}%, ${68 + r() * 16}%)`; g.fillRect(x, top, bw, h * 0.62 - top);
        g.fillStyle = `hsl(${r() * 360}, 55%, 42%)`; g.fillRect(x + 6, h * 0.42, bw - 12, 16); // a signboard
        g.fillStyle = 'rgba(60,70,80,.55)'; for (let y = top + 20; y < h * 0.38; y += 40) for (let wx = x + 12; wx < x + bw - 20; wx += 34) g.fillRect(wx, y, 18, 22);
      }
      g.fillStyle = '#6d6f70'; g.fillRect(0, h * 0.62, w, h * 0.2);                 // road
      g.fillStyle = '#b5ada0'; g.fillRect(0, h * 0.82, w, h * 0.18);                 // footpath
      for (let x = 0; x < w; x += 120) { g.fillStyle = '#e8e4d8'; g.fillRect(x, h * 0.71, 60, 4); }
      for (let i = 0; i < 4; i++) { g.fillStyle = ['#c0392b', '#f1c40f', '#2c3e50', '#ecf0f1'][i]; g.fillRect(r() * w, h * (0.64 + r() * 0.1), 90, 34); } // traffic
      g.filter = 'none';
    }),
  };
  return T;
}

// photo-scanned materials (Poly Haven, CC0): rx × ry repeats across the surface
const loader = new THREE.TextureLoader(), photoCache = new Map();
function photo(name, rx, ry, { color = '#ffffff', roughness } = {}) {
  // house style: the drawn pattern (planks, brick courses, marble veins), not a photo
  const t = patternTexture(name).clone(); t.repeat.set(rx, ry); t.needsUpdate = true;
  return new THREE.MeshStandardMaterial({ map: t, color, roughness: roughness ?? 0.85 });
}
const lam = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
function box(w, h, d, mat, x, y, z, grp, shadow = true) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z);
  m.castShadow = shadow; m.receiveShadow = true; grp.add(m); return m;
}
function cyl(rt, rb, h, mat, x, y, z, grp, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat); m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true; grp.add(m); return m;
}

const KN = "'Noto Sans Kannada', 'Kannada Sangam MN', 'Tunga', system-ui, sans-serif";
/** The printed board a darshini, bakery or chai spot hangs over its counter: Kannada, English, rupees. */
function printedMenu(name, look) {
  const [bg, ink] = look.board;
  return canvasTex(1024, 440, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = ink; g.fillRect(0, 0, w, 104);
    g.fillStyle = bg; g.textAlign = 'center';
    g.font = `700 30px ${KN}`; g.fillText(look.kannada, w / 2, 38);
    let s = 50; g.font = `900 ${s}px system-ui, sans-serif`; const t = name.toUpperCase();
    while (g.measureText(t).width > w - 60 && s > 26) { s -= 2; g.font = `900 ${s}px system-ui, sans-serif`; }
    g.fillText(t, w / 2, 88);
    g.fillStyle = ink; g.font = '800 28px system-ui, sans-serif'; g.fillText(look.menuTitle, w / 2, 146);
    g.font = '700 30px system-ui, sans-serif';
    look.menu.forEach(([item, price], i) => {
      const col = i < 4 ? 0 : 1, row = i % 4, x = 70 + col * (w / 2), y = 200 + row * 56;
      g.textAlign = 'left'; g.fillText(item, x, y); g.textAlign = 'right'; g.fillText('₹' + price, x + w / 2 - 140, y);
      g.fillStyle = 'rgba(0,0,0,.15)'; g.fillRect(x, y + 14, w / 2 - 140, 2); g.fillStyle = ink;
    });
  });
}
function chalkMenu(name, look) {
  return canvasTex(1024, 440, (g, w, h) => {
    g.fillStyle = '#1f2421'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8a6a48'; g.lineWidth = 18; g.strokeRect(9, 9, w - 18, h - 18);
    g.fillStyle = 'rgba(255,255,255,.04)'; for (let i = 0; i < 400; i++) g.fillRect(Math.random() * w, Math.random() * h, 3, 1);
    g.fillStyle = '#f4efe2'; g.textAlign = 'center';
    let s = 64; g.font = `700 ${s}px Georgia, serif`;
    while (g.measureText(name).width > w - 120 && s > 30) { s -= 2; g.font = `700 ${s}px Georgia, serif`; }
    g.fillText(name, w / 2, 92);
    g.font = '400 30px Georgia, serif'; g.fillStyle = '#d9cfb8';
    look.menu.forEach(([t, p], i) => { const x = i < 4 ? 110 : w / 2 + 70, y = 170 + (i % 4) * 58; g.textAlign = 'left'; g.fillText('·  ' + t, x, y); g.textAlign = 'right'; g.fillText('₹' + p, x + w / 2 - 190, y); });
    g.font = 'italic 26px Georgia, serif'; g.fillStyle = '#e7b96b'; g.textAlign = 'center'; g.fillText('wifi · plugs at every table', w / 2, h - 40);
  });
}
function whoBoard(name, who) {
  return canvasTex(512, 640, (g, w, h) => {
    g.fillStyle = '#f6f1e6'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3e2723'; g.fillRect(0, 0, w, 96);
    g.fillStyle = '#ffd43b'; g.font = '800 34px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('Working here now', w / 2, 60);
    g.textAlign = 'left';
    if (!who.length) { g.fillStyle = '#66727a'; g.font = '500 28px system-ui, sans-serif'; g.fillText('Nobody yet. Be the first:', 36, 170); g.fillText('tap "I\'m working here".', 36, 212); return; }
    who.slice(0, 8).forEach((p, i) => {
      const y = 150 + i * 62;
      g.fillStyle = '#22303a'; g.font = '800 28px system-ui, sans-serif'; g.fillText(String(p.name || 'Someone').slice(0, 24), 36, y);
      g.fillStyle = '#66727a'; g.font = '500 21px system-ui, sans-serif'; g.fillText([p.role, p.company].filter(Boolean).join(' · ').slice(0, 40), 36, y + 26);
    });
    if (who.length > 8) { g.fillStyle = '#1f8a7a'; g.font = '700 22px system-ui, sans-serif'; g.fillText(`+ ${who.length - 8} more`, 36, h - 30); }
  });
}
function artPrint(seed) {
  const r = rng(seed);
  return canvasTex(256, 320, (g, w, h) => {
    g.fillStyle = `hsl(${r() * 360}, 30%, 88%)`; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 5; i++) { g.fillStyle = `hsl(${(r() * 360) | 0}, ${40 + r() * 30}%, ${40 + r() * 25}%)`; g.globalAlpha = 0.8; g.beginPath(); g.arc(r() * w, r() * h, 30 + r() * 80, 0, Math.PI * 2); g.fill(); }
    g.globalAlpha = 1;
  });
}

/** Build the inside of one café. `at` is where the room's centre goes in the world. */
export function buildInterior(cafe, at) {
  const tx = textures(), seed = hash(cafe.id || cafe.n), r = rng(seed);
  const grp = new THREE.Group(); grp.position.set(at.x, 0, at.z);
  const kind = cafeKind(cafe.n, cafe.kind), look = CAFE_LOOK[kind];
  const accent = look.dado || ['#1E6B52', '#9C3D2E', '#2F4858', '#7A5C3E'][Math.floor(seed * 4)];

  /* shell: walls face inwards only, so the camera can look in from behind a wall */
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), photo('wood_floor', W / 2.4, D / 2.4));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; grp.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), lam('#2d2f31', { roughness: 0.9 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = H; ceil.castShadow = true; grp.add(ceil);
  const brick = kind === 'roaster' ? photo('red_brick_03', D / 2, H / 2) : photo('plastered_wall_04', D / 2.5, H / 2.5, { color: look.walls });
  const brickM = new THREE.Mesh(new THREE.PlaneGeometry(D, H), brick); brickM.position.set(-W / 2, H / 2, 0); brickM.rotation.y = Math.PI / 2; brickM.receiveShadow = true; brickM.castShadow = true; grp.add(brickM);
  const plasterIn = (w) => photo('plastered_wall_04', w / 2.5, H / 2.5, { color: look.walls });
  const wall2 = (w, mat, x, z, ry) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, H), mat); m.position.set(x, H / 2, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; grp.add(m); return m; };
  wall2(W, plasterIn(W), 0, -D / 2, 0);                 // back wall, behind the counter
  wall2(D, plasterIn(D), W / 2, 0, -Math.PI / 2);       // right wall
  // a painted band along the back wall in the café's colour
  if (kind === 'darshini') { // glazed tiles to shoulder height round the room, as every darshini has
    const tl = tx.tile.clone(); tl.needsUpdate = true; tl.repeat.set(W / 1.2, 1);
    const tm = new THREE.MeshStandardMaterial({ map: tl, color: '#bfe3cf', roughness: 0.3 });
    box(W, 1.4, 0.02, tm, 0, 0.7, -D / 2 + 0.011, grp, false);
    const tl2 = tl.clone(); tl2.needsUpdate = true; tl2.repeat.set(D / 1.2, 1);
    const side = box(D, 1.4, 0.02, new THREE.MeshStandardMaterial({ map: tl2, color: '#bfe3cf', roughness: 0.3 }), W / 2 - 0.011, 0.7, 0, grp, false); side.rotation.y = -Math.PI / 2;
    box(W, 0.06, 0.03, lam(accent), 0, 1.42, -D / 2 + 0.02, grp, false);
  } else box(W, 1.0, 0.02, lam(accent, { roughness: 0.8 }), 0, 0.5, -D / 2 + 0.011, grp, false);
  // exposed ducts
  const metal = lam('#9aa1a6', { metalness: 0.85, roughness: 0.35 });
  if (kind === 'roaster') for (const z of [-1.2, 2.2]) { const d = cyl(0.22, 0.22, W - 0.2, metal, 0, H - 0.35, z, grp, 20); d.rotation.z = Math.PI / 2; }

  /* glass shopfront with a door, and the street beyond it */
  const frame = lam('#1d1f20', { metalness: 0.6, roughness: 0.4 });
  const glass = new THREE.MeshStandardMaterial({ color: '#cfe3e8', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const fz = D / 2;
  box(W, 0.5, 0.12, frame, 0, 0.25, fz, grp);                 // plinth
  box(W, 0.55, 0.12, frame, 0, H - 0.275, fz, grp);           // transom
  const pane = new THREE.Mesh(new THREE.PlaneGeometry(W, H - 1.05), glass); pane.position.set(0, 0.5 + (H - 1.05) / 2, fz); grp.add(pane);
  for (let x = -W / 2; x <= W / 2 + 0.01; x += W / 6) box(0.08, H, 0.14, frame, x, H / 2, fz, grp);
  box(0.08, H, 0.14, frame, DOOR_X - DOOR_W / 2, H / 2, fz, grp); box(0.08, H, 0.14, frame, DOOR_X + DOOR_W / 2, H / 2, fz, grp);
  box(0.03, 0.5, 0.06, lam('#c8a165', { metalness: 0.9, roughness: 0.25 }), DOOR_X - DOOR_W / 2 + 0.15, 1.1, fz - 0.06, grp); // door handle
  const outside = new THREE.MeshBasicMaterial({ map: tx.street, fog: false });
  const view = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.6, H * 1.25), outside); view.position.set(0, H * 0.5, fz + 3.2); view.rotation.y = Math.PI; grp.add(view);
  // the café's name on the glass
  const decal = canvasTex(1024, 160, (g, w, h) => { g.fillStyle = 'rgba(255,255,255,.92)'; g.textAlign = 'center'; g.font = '700 84px Georgia, serif'; g.fillText(cafe.n, w / 2, 112); });
  const dm = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.78), new THREE.MeshBasicMaterial({ map: decal, transparent: true, depthWrite: false }));
  dm.position.set(-1.4, 2.35, fz - 0.03); dm.rotation.y = Math.PI; grp.add(dm);
  // doormat
  box(1.2, 0.012, 0.7, lam('#3b3a36', { roughness: 1 }), DOOR_X, 0.006, fz - 0.5, grp, false);

  /* counter along the back */
  const cz = -D / 2 + 1.7, cx = -0.6, cw = 5.2;
  const tile = tx.tile.clone(); tile.needsUpdate = true; tile.repeat.set(cw / 1.2, 1.05 / 1.2);
  const darkWood = lam('#4a3324', { roughness: 0.6 });
  const steelM = lam('#c9ced2', { metalness: 0.85, roughness: 0.3 });
  const front = kind === 'darshini' ? steelM : kind === 'chai' ? lam('#8D6E63', { roughness: 0.6 }) : new THREE.MeshStandardMaterial({ map: tile, roughness: 0.35 });
  const body = kind === 'darshini' ? steelM : darkWood;
  const counter = new THREE.Mesh(new THREE.BoxGeometry(cw, 1.05, 0.7), [body, body, body, body, front, body]);
  counter.position.set(cx, 0.525, cz); counter.castShadow = counter.receiveShadow = true; grp.add(counter);
  const top = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.12, 0.05, 0.82), photo('marble_01', (cw + 0.12) / 1.5, 0.82 / 1.5, { roughness: 0.18 }));
  top.position.set(cx, 1.075, cz); top.castShadow = top.receiveShadow = true; grp.add(top);
  // the coffee: an espresso machine at a roaster; elsewhere the big steel decoction boiler and filters, or the chai kettle
  const chrome = lam('#d6d8da', { metalness: 1, roughness: 0.18 });
  if (kind !== 'roaster') {
    const bo = new THREE.Group(); bo.position.set(cx - 1.4, 1.1, cz - 0.1); grp.add(bo);
    cyl(0.26, 0.28, 0.62, chrome, 0, 0.31, 0, bo, 20); cyl(0.12, 0.26, 0.14, chrome, 0, 0.69, 0, bo, 20); cyl(0.03, 0.03, 0.12, lam('#111'), 0.27, 0.2, 0, bo, 8).rotation.z = Math.PI / 2;
    for (let i = 0; i < 3; i++) { cyl(0.07, 0.07, 0.2, chrome, 0.55 + i * 0.18, 0.1, 0.05, bo, 14); cyl(0.07, 0.06, 0.12, chrome, 0.55 + i * 0.18, 0.26, 0.05, bo, 14); } // coffee filters
    for (let i = 0; i < 6; i++) { cyl(0.035, 0.028, 0.1, chrome, 1.2 + (i % 3) * 0.1, 0.05, -0.1 + Math.floor(i / 3) * 0.12, bo, 12); cyl(0.06, 0.05, 0.04, chrome, 1.2 + (i % 3) * 0.1, 0.02, -0.1 + Math.floor(i / 3) * 0.12, bo, 12); } // tumblers and davaras
  }
  const em = new THREE.Group(); em.position.set(cx - 1.2, 1.1, cz - 0.1); if (kind === 'roaster') grp.add(em);
  box(0.8, 0.46, 0.5, chrome, 0, 0.23, 0, em); box(0.82, 0.04, 0.52, lam('#151515'), 0, 0.48, 0, em);
  box(0.8, 0.12, 0.08, lam('#a3271f', { metalness: 0.3, roughness: 0.4 }), 0, 0.34, 0.26, em, false);
  for (const x of [-0.2, 0.2]) { cyl(0.05, 0.06, 0.08, chrome, x, 0.2, 0.3, em); const h = box(0.03, 0.03, 0.18, lam('#111'), x, 0.15, 0.42, em); h.rotation.x = 0.1; }
  box(0.7, 0.02, 0.16, lam('#2a2a2a', { metalness: 0.7 }), 0, 0.02, 0.32, em);
  for (const x of [-0.25, 0.25]) { const c = cyl(0.04, 0.03, 0.08, lam('#ffffff', { roughness: 0.3 }), x, 0.53, 0, em); }
  // grinder
  if (kind === 'roaster') cyl(0.09, 0.11, 0.38, lam('#202020', { metalness: 0.5 }), cx - 0.45, 1.29, cz - 0.15, grp);
  if (kind === 'roaster') cyl(0.13, 0.05, 0.22, new THREE.MeshStandardMaterial({ color: '#5a3415', transparent: true, opacity: 0.7, roughness: 0.1 }), cx - 0.45, 1.59, cz - 0.15, grp);
  // pastry case
  const pc = new THREE.Group(); pc.position.set(cx + 1.3, 1.1, cz); grp.add(pc);
  box(1.3, 0.05, 0.6, lam('#e8e2d6'), 0, 0.025, 0, pc);
  const caseGlass = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.42, 0.6), new THREE.MeshStandardMaterial({ color: '#e9f3f5', transparent: true, opacity: 0.18, roughness: 0.03, depthWrite: false }));
  caseGlass.position.y = 0.26; pc.add(caseGlass);
  const pastry = [lam('#c98a3d', { roughness: 0.6 }), lam('#7a4a26'), lam('#e8c07a'), lam('#5b3a1e')];
  for (let i = 0; i < 9; i++) {
    const m = new THREE.Mesh(i % 3 === 0 ? new THREE.TorusGeometry(0.06, 0.03, 8, 14, Math.PI * 1.3) : new THREE.SphereGeometry(0.055, 12, 8), pastry[i % 4]);
    m.position.set(-0.5 + (i % 5) * 0.25, 0.09, -0.12 + Math.floor(i / 5) * 0.22); if (i % 3 === 0) m.rotation.x = -Math.PI / 2; m.scale.y = 0.75; pc.add(m);
  }
  const early = [];
  if (kind === 'bakery') { // the glass cases every Iyengar bakery is built round: puffs, buns, cakes, biscuits
    const cg = new THREE.MeshStandardMaterial({ color: '#e9f3f5', transparent: true, opacity: 0.2, roughness: 0.03, depthWrite: false });
    const goods = [lam('#d9a04f'), lam('#f0d08a'), lam('#a8582a'), lam('#f5e6c8'), lam('#e48aa0')];
    for (let k = 0; k < 3; k++) {
      const bx2 = cx - 1.8 + k * 1.8, bz2 = cz + 0.9;
      box(1.6, 0.8, 0.6, lam('#7A1E12', { roughness: 0.6 }), bx2, 0.4, bz2, grp);
      const gc = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.5, 0.6), cg); gc.position.set(bx2, 1.05, bz2); grp.add(gc);
      for (const sy of [0.84, 1.06]) for (let i = 0; i < 6; i++) { const m = new THREE.Mesh(i % 2 ? new THREE.BoxGeometry(0.16, 0.06, 0.12) : new THREE.SphereGeometry(0.07, 10, 6), goods[(i + k + (sy > 1 ? 2 : 0)) % 5]); m.position.set(bx2 - 0.62 + i * 0.25, sy + 0.04, bz2); if (!(i % 2)) m.scale.y = 0.6; grp.add(m); }
    }
    early.push([cx - 2.7, cz + 0.55, cx + 0.9, cz + 1.25]);
  }
  // till
  box(0.32, 0.22, 0.04, lam('#111', { roughness: 0.3 }), cx + 2.25, 1.24, cz + 0.12, grp).rotation.x = -0.35;
  // back bar: cabinet, shelves of cups, jars and plants, and the chalk menu above
  box(W - 1.5, 0.9, 0.55, darkWood, -0.5, 0.45, -D / 2 + 0.3, grp);
  box(W - 1.5, 0.04, 0.6, photo('marble_01', (W - 1.5) / 1.5, 0.4, { roughness: 0.18 }), -0.5, 0.92, -D / 2 + 0.3, grp);
  const shelfWood = lam('#8a6142', { roughness: 0.55 });
  const cupM = lam('#f6f4ef', { roughness: 0.35 }), jarM = new THREE.MeshStandardMaterial({ color: '#d6e4e6', transparent: true, opacity: 0.45, roughness: 0.05 }), beanM = lam('#4a2a14');
  for (const y of [1.55, 2.0]) {
    box(3.0, 0.05, 0.3, shelfWood, -3.2, y, -D / 2 + 0.17, grp);
    for (let i = 0; i < 9; i++) {
      const x = -4.5 + i * 0.32;
      if ((i + (y > 1.8 ? 1 : 0)) % 3 === 0) { cyl(0.07, 0.07, 0.22, jarM, x, y + 0.135, -D / 2 + 0.17, grp); cyl(0.065, 0.065, 0.12, beanM, x, y + 0.085, -D / 2 + 0.17, grp); }
      else { cyl(0.045, 0.035, 0.09, cupM, x, y + 0.07, -D / 2 + 0.17, grp); }
    }
  }
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.46), new THREE.MeshStandardMaterial({ map: kind === 'roaster' ? chalkMenu(cafe.n, look) : printedMenu(cafe.n, look), roughness: 0.9 }));
  menu.position.set(1.6, 2.35, -D / 2 + 0.03); grp.add(menu);

  /* pendant lights over the counter and the tables */
  const shadeM = lam('#151515', { metalness: 0.6, roughness: 0.45, side: THREE.DoubleSide });
  const bulbM = new THREE.MeshStandardMaterial({ color: '#fff2d6', emissive: '#ffcf8a', emissiveIntensity: 2.5 });
  const pendants = [[-2.0, cz + 0.1], [-0.6, cz + 0.1], [0.8, cz + 0.1], [-3.6, 0.6], [-1.0, 0.6], [1.6, 0.6], [-3.6, 2.8], [-1.0, 2.8], [1.6, 2.8]];
  for (const [x, z] of pendants) {
    const drop = z < -2 ? 0.95 : 0.55; // over the tables they hang high, clear of heads and the camera
    cyl(0.006, 0.006, drop, lam('#111'), x, H - drop / 2, z, grp, 4);
    const sh = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.24, 0.24, 20, 1, true), shadeM); sh.position.set(x, H - drop - 0.1, z); grp.add(sh);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), bulbM); b.position.set(x, H - drop - 0.16, z); grp.add(b);
  }

  /* tables, chairs, laptops and cups */
  const steelTop = kind === 'darshini' || kind === 'bakery';
  const tableM = steelTop ? lam('#c9ced2', { metalness: 0.8, roughness: 0.3 }) : lam(kind === 'chai' ? '#8D6E63' : '#9a6f4b', { roughness: 0.5 }), legM = lam('#1e1e1e', { metalness: 0.6, roughness: 0.4 }), seatM = steelTop ? lam(look.stool, { roughness: 0.45 }) : lam('#6b4a33', { roughness: 0.6 });
  const solids = [[cx - cw / 2 - 0.1, cz - 0.45, cx + cw / 2 + 0.1, cz + 0.5], [-W / 2, -D / 2, W / 2 - 0.9, -D / 2 + 0.62]];
  solids.push(...early);
  const seats = [], laptops = [], tables = [];
  const chair = (x, z, face) => {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = face; grp.add(c);
    box(0.44, 0.04, 0.42, seatM, 0, 0.46, 0, c);
    for (const [lx, lz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) box(0.03, 0.46, 0.03, legM, lx, 0.23, lz, c);
    box(0.44, 0.42, 0.03, seatM, 0, 0.7, -0.2, c);
    seats.push({ x: at.x + x, z: at.z + z, face, table: tables.length, h: 0.46 });
  };
  for (const [x, z] of [[-3.6, 0.6], [-1.0, 0.6], [1.6, 0.6], [-3.6, 2.8], [-1.0, 2.8], [1.6, 2.8]]) {
    tables.push({ x, z });
    box(0.8, 0.04, 0.8, tableM, x, 0.75, z, grp);
    cyl(0.04, 0.04, 0.73, legM, x, 0.37, z, grp, 8); cyl(0.25, 0.28, 0.03, legM, x, 0.015, z, grp, 20);
    chair(x - 0.62, z, Math.PI / 2); chair(x + 0.62, z, -Math.PI / 2);
    solids.push([x - 0.95, z - 0.5, x + 0.95, z + 0.5]);
  }
  // what's on a table goes in front of whoever sits there: a laptop if they're working, a cup either way
  const things = new THREE.Group(); grp.add(things);
  function furnish(seat, { laptop = false, cup = true } = {}) {
    const lx = seat.x - at.x, lz = seat.z - at.z, fx = Math.sin(seat.face), fz = Math.cos(seat.face), sx = fz, sz = -fx;
    if (seat.table == null) { // on the bench: the cup goes on the sill beside them
      if (cup) { cyl(0.04, 0.032, 0.09, cupM, lx - fx * 0.05 + sx * 0.32, 0.495, lz + sz * 0.32, things); }
      return;
    }
    if (laptop) { const l = makeLaptop(Math.random(), 0, 0.77); l.g.position.set(lx + fx * 0.36, 0.77, lz + fz * 0.36); l.g.rotation.y = seat.face; l.open(1); things.add(l.g); laptops.push(l); }
    if (cup) { const cx2 = lx + fx * (laptop ? 0.3 : 0.38) + sx * (laptop ? 0.24 : 0.08), cz2 = lz + fz * (laptop ? 0.3 : 0.38) + sz * (laptop ? 0.24 : 0.08);
      cyl(0.04, 0.032, 0.09, cupM, cx2, 0.815, cz2, things); cyl(0.075, 0.075, 0.01, cupM, cx2, 0.775, cz2, things); }
  }
  // a long bench of window seats along the brick wall
  box(0.5, 0.45, D - 3.2, lam('#3d4a3f', { roughness: 0.8 }), -W / 2 + 0.3, 0.225, 1.2, grp);
  solids.push([-W / 2, -1.6, -W / 2 + 0.6, 4.0]);
  for (const z of [-1.0, 0.2, 1.6, 3.0]) seats.push({ x: at.x - W / 2 + 0.34, z: at.z + z, face: Math.PI / 2, table: null, h: 0.45 });

  /* plants and pictures */
  const leaves = leafMaterial();
  for (const [x, z, s] of [[-W / 2 + 0.5, -D / 2 + 1.0, 1.1], [W / 2 - 0.5, -D / 2 + 0.8, 1.3], [W / 2 - 0.5, 1.4, 1.0], [-W / 2 + 0.5, D / 2 - 0.6, 0.9]]) {
    cyl(0.22, 0.17, 0.42, lam('#c4b9a6', { roughness: 0.9 }), x, 0.21, z, grp);
    const cg = crownGeometry(1 + r() * 100); cg.translate(0, -5.1, 0);
    const crown = new THREE.Mesh(cg, leaves.m); crown.customDepthMaterial = leaves.depth; crown.scale.set(0.2 * s, 0.32 * s, 0.2 * s); crown.position.set(x, 0.55 + 0.75 * s, z); crown.castShadow = true; grp.add(crown);
    cyl(0.025, 0.035, 0.7 * s, lam('#5b4632'), x, 0.42 + 0.35 * s, z, grp, 6);
    solids.push([x - 0.35, z - 0.35, x + 0.35, z + 0.35]);
  }
  for (let i = 0; i < 3; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.78), new THREE.MeshStandardMaterial({ map: artPrint(seed + i), roughness: 0.8 }));
    p.position.set(W / 2 - 0.035, 1.75, -2.6 + i * 1.0); p.rotation.y = -Math.PI / 2; grp.add(p);
    box(0.02, 0.86, 0.7, lam('#1a1a1a'), W / 2 - 0.012, 1.75, -2.6 + i * 1.0, grp, false);
  }
  // who's working here now: on the right wall, by the door
  const whoMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  const who = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.25), whoMat);
  who.position.set(W / 2 - 0.03, 1.6, 1.9); who.rotation.y = -Math.PI / 2; grp.add(who);

  const L = (x, z) => [x - at.x, z - at.z];
  const exit = { x: at.x + DOOR_X, z: at.z + D / 2 - 0.55 };
  return {
    group: grp,
    entry: { x: exit.x, z: exit.z - 0.6, yaw: Math.PI },
    exit,
    bounds: { minx: at.x - W / 2, maxx: at.x + W / 2, minz: at.z - D / 2, maxz: at.z + D / 2, h: H },
    counterSpot: { x: at.x + cx - 1.1, z: at.z + cz - 0.75 },
    // pendant positions for the café's three real lights: over the counter and the two rows of tables
    lights: [[at.x - 0.6, H - 1.2, at.z + cz + 0.4, 14, 10], [at.x - 1.0, H - 1.1, at.z + 0.6, 12, 9], [at.x - 1.0, H - 1.1, at.z + 2.8, 12, 9]],
    seats, tables, furnish,
    /** can't walk here (walls, counter, tables, plants)? */
    solid(x, z) {
      const [lx, lz] = L(x, z), m = 0.3;
      if (lx < -W / 2 + m || lx > W / 2 - m || lz < -D / 2 + m) return true;
      if (lz > D / 2 - 0.35 && Math.abs(lx - DOOR_X) > DOOR_W / 2 - 0.15) return true; // the glass, except the doorway
      if (lz > D / 2 + 0.2) return true;
      return solids.some(([a, b, c, d]) => lx > a - 0.22 && lx < c + 0.22 && lz > b - 0.22 && lz < d + 0.22);
    },
    /** walked out through the door? */
    outside(x, z) { const [lx, lz] = L(x, z); return lz > D / 2 - 0.15 && Math.abs(lx - DOOR_X) < DOOR_W / 2; },
    setWho(list) { whoMat.map?.dispose(); whoMat.map = whoBoard(cafe.n, list); whoMat.needsUpdate = true; },
    setNight(k) {
      // the street outside gets dark; the room's own lamps stay on
      outside.color.setScalar(1 - 0.82 * k);
      bulbM.emissiveIntensity = 2.5 + 1.5 * k;
    },
  };
}
