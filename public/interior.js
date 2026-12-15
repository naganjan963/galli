// Inside a café: walk in through the door and you're in a room with a counter, an espresso machine,
// a chalk menu, pendant lights, tables with laptops, plants, and a board of who's working here now.
// The room is built away from the street (the street can't be seen through the walls anyway) and you
// walk back out through the same door.
import * as THREE from 'three';
import { surface, leafMaterial, crownGeometry } from './look.js';
import { makeLaptop } from './laptop.js';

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
    // warm oak planks, 2 m square: eight boards, staggered joints, grain
    wood: canvasTex(1024, 1024, (g, w, h) => {
      const boards = 8, bw = w / boards;
      for (let i = 0; i < boards; i++) {
        let y = -r() * h;
        while (y < h) {
          const len = h * (0.35 + r() * 0.5), l = 52 + r() * 14;
          g.fillStyle = `hsl(${26 + r() * 8}, ${38 + r() * 12}%, ${l}%)`; g.fillRect(i * bw, y, bw, len);
          g.globalAlpha = 0.12;
          for (let k = 0; k < 14; k++) { g.strokeStyle = r() < 0.5 ? '#5a3a20' : '#e8c9a0'; g.lineWidth = 1 + r() * 2; g.beginPath(); const x = i * bw + r() * bw; g.moveTo(x, y); g.bezierCurveTo(x + (r() - 0.5) * 10, y + len / 3, x + (r() - 0.5) * 10, y + len * 2 / 3, x + (r() - 0.5) * 6, y + len); g.stroke(); }
          g.globalAlpha = 1; g.fillStyle = 'rgba(40,24,12,.55)'; g.fillRect(i * bw, y, bw, 2);
          y += len;
        }
        g.fillStyle = 'rgba(40,24,12,.5)'; g.fillRect(i * bw, 0, 2, h);
      }
    }, { repeat: [1, 1] }),
    // exposed red brick, 1 m wide by 0.5 m tall
    brick: canvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#b9ab98'; g.fillRect(0, 0, w, h);
      const bh = h / 7, bl = w / 4.4;
      for (let row = 0; row < 7; row++) for (let x = -(row % 2) * bl / 2; x < w; x += bl) {
        g.fillStyle = `hsl(${10 + r() * 10}, ${42 + r() * 18}%, ${30 + r() * 14}%)`;
        g.fillRect(x + 4, row * bh + 4, bl - 8, bh - 8);
        g.fillStyle = 'rgba(255,255,255,.06)'; g.fillRect(x + 4, row * bh + 4, bl - 8, 4);
      }
    }, { repeat: [1, 1] }),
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
    // white marble with grey veins
    marble: canvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#efede8'; g.fillRect(0, 0, w, h);
      for (let k = 0; k < 26; k++) {
        g.strokeStyle = `rgba(110,110,115,${0.08 + r() * 0.22})`; g.lineWidth = 0.6 + r() * 2.4; g.beginPath();
        let x = r() * w, y = r() * h; g.moveTo(x, y);
        for (let s = 0; s < 6; s++) { x += (r() - 0.3) * 180; y += (r() - 0.5) * 90; g.lineTo(x, y); }
        g.stroke();
      }
    }),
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
    plaster: surface('painted_plaster_wall', 2, { color: '#efe3cf' }),
  };
  return T;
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

function chalkMenu(name) {
  return canvasTex(1024, 440, (g, w, h) => {
    g.fillStyle = '#1f2421'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#8a6a48'; g.lineWidth = 18; g.strokeRect(9, 9, w - 18, h - 18);
    g.fillStyle = 'rgba(255,255,255,.04)'; for (let i = 0; i < 400; i++) g.fillRect(Math.random() * w, Math.random() * h, 3, 1);
    g.fillStyle = '#f4efe2'; g.textAlign = 'center';
    let s = 64; g.font = `700 ${s}px Georgia, serif`;
    while (g.measureText(name).width > w - 120 && s > 30) { s -= 2; g.font = `700 ${s}px Georgia, serif`; }
    g.fillText(name, w / 2, 92);
    g.font = '400 30px Georgia, serif'; g.fillStyle = '#d9cfb8';
    const left = ['Filter coffee', 'Cappuccino', 'Cold brew', 'Masala chai'], right = ['Croissant', 'Banana bread', 'Veg puff', 'Cookies'];
    g.textAlign = 'left'; left.forEach((t, i) => g.fillText('·  ' + t, 110, 170 + i * 58));
    right.forEach((t, i) => g.fillText('·  ' + t, w / 2 + 70, 170 + i * 58));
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
  const accent = ['#1E6B52', '#9C3D2E', '#2F4858', '#7A5C3E'][Math.floor(seed * 4)];

  /* shell: walls face inwards only, so the camera can look in from behind a wall */
  const wood = tx.wood.clone(); wood.needsUpdate = true; wood.repeat.set(W / 2, D / 2);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshStandardMaterial({ map: wood, roughness: 0.55 }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; grp.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), lam('#2d2f31', { roughness: 0.9 }));
  ceil.rotation.x = Math.PI / 2; ceil.position.y = H; ceil.castShadow = true; grp.add(ceil);
  const wall = (w, mat, x, z, ry) => { const m = new THREE.Mesh(metres(new THREE.PlaneGeometry(w, H), w, H), mat); m.position.set(x, H / 2, z); m.rotation.y = ry; m.castShadow = true; m.receiveShadow = true; grp.add(m); return m; };
  const brick = new THREE.MeshStandardMaterial({ map: tx.brick, roughness: 0.92 });
  const brickM = new THREE.Mesh(metres(new THREE.PlaneGeometry(D, H), D, H * 2), brick); brickM.position.set(-W / 2, H / 2, 0); brickM.rotation.y = Math.PI / 2; brickM.receiveShadow = true; brickM.castShadow = true; grp.add(brickM);
  wall(W, tx.plaster, 0, -D / 2, 0);                 // back wall, behind the counter
  wall(D, tx.plaster, W / 2, 0, -Math.PI / 2);       // right wall
  // a painted band along the back wall in the café's colour
  box(W, 1.0, 0.02, lam(accent, { roughness: 0.8 }), 0, 0.5, -D / 2 + 0.011, grp, false);
  // exposed ducts
  const metal = lam('#9aa1a6', { metalness: 0.85, roughness: 0.35 });
  for (const z of [-1.2, 2.2]) { const d = cyl(0.22, 0.22, W - 0.2, metal, 0, H - 0.35, z, grp, 20); d.rotation.z = Math.PI / 2; }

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
  const counter = new THREE.Mesh(new THREE.BoxGeometry(cw, 1.05, 0.7), [darkWood, darkWood, darkWood, darkWood, new THREE.MeshStandardMaterial({ map: tile, roughness: 0.35 }), darkWood]);
  counter.position.set(cx, 0.525, cz); counter.castShadow = counter.receiveShadow = true; grp.add(counter);
  const top = new THREE.Mesh(new THREE.BoxGeometry(cw + 0.12, 0.05, 0.82), new THREE.MeshStandardMaterial({ map: tx.marble, roughness: 0.25 }));
  top.position.set(cx, 1.075, cz); top.castShadow = top.receiveShadow = true; grp.add(top);
  // espresso machine
  const chrome = lam('#d6d8da', { metalness: 1, roughness: 0.18 });
  const em = new THREE.Group(); em.position.set(cx - 1.2, 1.1, cz - 0.1); grp.add(em);
  box(0.8, 0.46, 0.5, chrome, 0, 0.23, 0, em); box(0.82, 0.04, 0.52, lam('#151515'), 0, 0.48, 0, em);
  box(0.8, 0.12, 0.08, lam('#a3271f', { metalness: 0.3, roughness: 0.4 }), 0, 0.34, 0.26, em, false);
  for (const x of [-0.2, 0.2]) { cyl(0.05, 0.06, 0.08, chrome, x, 0.2, 0.3, em); const h = box(0.03, 0.03, 0.18, lam('#111'), x, 0.15, 0.42, em); h.rotation.x = 0.1; }
  box(0.7, 0.02, 0.16, lam('#2a2a2a', { metalness: 0.7 }), 0, 0.02, 0.32, em);
  for (const x of [-0.25, 0.25]) { const c = cyl(0.04, 0.03, 0.08, lam('#ffffff', { roughness: 0.3 }), x, 0.53, 0, em); }
  // grinder
  cyl(0.09, 0.11, 0.38, lam('#202020', { metalness: 0.5 }), cx - 0.45, 1.29, cz - 0.15, grp);
  cyl(0.13, 0.05, 0.22, new THREE.MeshStandardMaterial({ color: '#5a3415', transparent: true, opacity: 0.7, roughness: 0.1 }), cx - 0.45, 1.59, cz - 0.15, grp);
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
  // till
  box(0.32, 0.22, 0.04, lam('#111', { roughness: 0.3 }), cx + 2.25, 1.24, cz + 0.12, grp).rotation.x = -0.35;
  // back bar: cabinet, shelves of cups, jars and plants, and the chalk menu above
  box(W - 1.5, 0.9, 0.55, darkWood, -0.5, 0.45, -D / 2 + 0.3, grp);
  box(W - 1.5, 0.04, 0.6, new THREE.MeshStandardMaterial({ map: tx.marble, roughness: 0.25 }), -0.5, 0.92, -D / 2 + 0.3, grp);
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
  const menu = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 1.46), new THREE.MeshStandardMaterial({ map: chalkMenu(cafe.n), roughness: 0.9 }));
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
  const tableM = lam('#9a6f4b', { roughness: 0.5 }), legM = lam('#1e1e1e', { metalness: 0.6, roughness: 0.4 }), seatM = lam('#6b4a33', { roughness: 0.6 });
  const solids = [[cx - cw / 2 - 0.1, cz - 0.45, cx + cw / 2 + 0.1, cz + 0.5], [-W / 2, -D / 2, W / 2 - 0.9, -D / 2 + 0.62]];
  const seats = [], laptops = [];
  const chair = (x, z, face) => {
    const c = new THREE.Group(); c.position.set(x, 0, z); c.rotation.y = face; grp.add(c);
    box(0.44, 0.04, 0.42, seatM, 0, 0.46, 0, c);
    for (const [lx, lz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) box(0.03, 0.46, 0.03, legM, lx, 0.23, lz, c);
    box(0.44, 0.42, 0.03, seatM, 0, 0.7, -0.2, c);
    seats.push({ x: at.x + x, z: at.z + z, face });
  };
  for (const [x, z] of [[-3.6, 0.6], [-1.0, 0.6], [1.6, 0.6], [-3.6, 2.8], [-1.0, 2.8], [1.6, 2.8]]) {
    box(0.8, 0.04, 0.8, tableM, x, 0.75, z, grp);
    cyl(0.04, 0.04, 0.73, legM, x, 0.37, z, grp, 8); cyl(0.25, 0.28, 0.03, legM, x, 0.015, z, grp, 20);
    chair(x - 0.62, z, Math.PI / 2); chair(x + 0.62, z, -Math.PI / 2);
    solids.push([x - 0.95, z - 0.5, x + 0.95, z + 0.5]);
    const n = r();
    if (n < 0.6) { const l = makeLaptop(r(), 0, 0.77); l.g.position.set(x - 0.05, 0.77, z); l.g.rotation.y = -Math.PI / 2; l.open(1); grp.add(l.g); laptops.push(l); }
    if (n > 0.25) { cyl(0.04, 0.032, 0.09, cupM, x + 0.2, 0.815, z + 0.2, grp); cyl(0.075, 0.075, 0.01, cupM, x + 0.2, 0.775, z + 0.2, grp); }
  }
  // a long bench of window seats along the brick wall
  box(0.5, 0.45, D - 3.2, lam('#3d4a3f', { roughness: 0.8 }), -W / 2 + 0.3, 0.225, 1.2, grp);
  solids.push([-W / 2, -1.6, -W / 2 + 0.6, 4.0]);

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
    seats,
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
