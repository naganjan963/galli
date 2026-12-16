// Street detail that makes a map read as a real Bengaluru road: textured asphalt, raised footpaths
// with kerbs, lane markings, zebra crossings, working traffic lights, mixed traffic that stops on red,
// street lamps, real shop signboards, and café fronts with outdoor tables.
import { cafeKind, CAFE_LOOK } from './cafekind.js';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { surface, leafMaterial, crownGeometry, trunkGeometry } from './look.js';
import { makeCar, makeAuto, makeBus, scooterParts, setVehicleNight } from './vehicles.js';

export const DRIVE = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'primary_link', 'secondary_link', 'tertiary_link', 'trunk_link', 'living_street']);
const KERB = 0.15;        // footpath height (m)
const PATH_W = 2.4;       // footpath width (m)
const MEDIAN = 1.6;       // the raised strip between the two halves of a divided road (m)

/** Divided roads: OSM maps each half as its own one-way road, and the widths we guess for them overlap, so the
 *  two halves merge into one sheet of asphalt. Narrow each half so a median fits between them, and remember where
 *  the pairs run side by side (MAP.medianAt), so the street can build the median and its islands. Once per map. */
export function narrowDivided(MAP) {
  if (MAP.medianAt) return;
  const one = MAP.roads.filter(r => r.o && DRIVE.has(r.t) && r.w >= 6), idx = new Map(MAP.roads.map((r, i) => [r, i]));
  const segs = [];
  for (const r of one) for (let i = 0; i < r.p.length - 1; i++) {
    const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], L = Math.hypot(bx - ax, bz - az);
    if (L > 0.5) segs.push({ r, ax, az, ux: (bx - ax) / L, uz: (bz - az) / L, L });
  }
  const samples = [], want = new Map();
  for (const s of segs) for (let t = 0; t < s.L - 0.2; t += 2) {
    const x = s.ax + s.ux * t, z = s.az + s.uz * t;
    let best = null;
    for (const o of segs) {
      if (o.r === s.r || o.ux * s.ux + o.uz * s.uz > -0.85) continue; // the other half runs the other way
      const k = Math.max(0, Math.min(o.L, (x - o.ax) * o.ux + (z - o.az) * o.uz)), px = o.ax + o.ux * k, pz = o.az + o.uz * k;
      const d = Math.hypot(x - px, z - pz), ahead = Math.abs((px - x) * s.ux + (pz - z) * s.uz);
      if (ahead < 1 && d > 3 && d < (s.r.w + o.r.w) / 2 + 1.5 && (!best || d < best.d)) best = { d, o: o.r, px, pz };
    }
    if (!best) continue;
    // share what room there is half and half (more, if the other half is narrower than its share); never widening either
    const room = 2 * (best.d - MEDIAN);
    (want.get(s.r) || want.set(s.r, []).get(s.r)).push(Math.max(room / 2, room - best.o.w));
    if (idx.get(s.r) < idx.get(best.o)) samples.push({ a: s.r, b: best.o, x, z, ux: s.ux, uz: s.uz, nx: (best.px - x) / best.d, nz: (best.pz - z) / best.d, d: best.d, L: Math.min(2, s.L - t) });
  }
  for (const [r, ws] of want) {
    if (ws.length < 3) continue; // just touching at a junction, not running side by side
    ws.sort((a, b) => a - b);
    r.w = Math.max(6, Math.min(r.w, ws[Math.floor(ws.length / 4)])); // where they run closest, not on average
  }
  MAP.medianAt = samples;
}

/* ---------- procedural textures ---------- */
function canvasTex(w, h, draw, repeat = 1) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
const kerbTex = canvasTex(64, 16, (g, w, h) => { for (let x = 0; x < w; x += 16) { g.fillStyle = (x / 16) % 2 ? '#F7F3EA' : '#3A3D44'; g.fillRect(x, 0, 16, h); } });

/** Give a flat XZ geometry world-planar UVs (metres / scale). */
export function planarUV(g, scale) {
  const p = g.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) / scale; uv[i * 2 + 1] = p.getZ(i) / scale; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/* ---------- small geometry helpers ---------- */
function quad(pos, a, b, c, d) { pos.push(...a, ...b, ...c, ...b, ...d, ...c); }
function geoFrom(pos, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals(); return g;
}
const lam = c => new THREE.MeshStandardMaterial({ color: c });
/** Paint a geometry one colour (as vertex colours), ready to merge with differently painted parts. */
function tint(g, c) {
  g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv');
  const col = new THREE.Color(c), a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = col.r; a[i + 1] = col.g; a[i + 2] = col.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3)); return g;
}
const POLE = '#9a9fa3', HEAD = '#3a3d41', LENS = '#e9ecef', PLINTH = '#bdb7ad';
/** A street light the way Bengaluru's are now: a tapered galvanised octagonal pole on a painted concrete plinth,
 *  a swan-neck arm, and a flat LED head angled slightly up. Arms reach along +z; `arms` = [+1] or [+1, -1]. */
function streetLightGeometry(height, reach, arms) {
  const parts = [
    tint(new THREE.BoxGeometry(0.42, 0.55, 0.42).translate(0, 0.275 - 0.15, 0), PLINTH),
    tint(new THREE.BoxGeometry(0.44, 0.06, 0.44).translate(0, 0.3, 0), '#2a2a2a'),           // its black band
    tint(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 8).translate(0, 0.42, 0), POLE),        // base flange
    tint(new THREE.CylinderGeometry(0.055, 0.1, height, 8).translate(0, height / 2 + 0.4, 0), POLE),
    tint(new THREE.BoxGeometry(0.16, 0.26, 0.1).translate(0, 2.3, 0.08), '#7c8186'),          // the junction box
  ];
  for (const sd of arms) {
    const top = height + 0.4;
    const curve = new THREE.CubicBezierCurve3(new THREE.Vector3(0, top - 0.7, 0), new THREE.Vector3(0, top + 0.15, 0),
      new THREE.Vector3(0, top + 0.35, sd * reach * 0.45), new THREE.Vector3(0, top + 0.3, sd * reach));
    parts.push(tint(new THREE.TubeGeometry(curve, 12, 0.038, 6), POLE));
    const head = new THREE.Group();
    const body = new THREE.BoxGeometry(0.3, 0.08, 0.68), lens = new THREE.BoxGeometry(0.24, 0.01, 0.5);
    lens.translate(0, -0.045, 0.04);
    for (const [g, c] of [[body, HEAD], [lens, LENS]]) {
      g.rotateX(sd * -0.08); g.translate(0, top + 0.28, sd * (reach + 0.3)); parts.push(tint(g, c));
    }
  }
  return mergeGeometries(parts);
}

export function buildStreet(MAP, H, grp) {
  const { nearestRoad, inBuilding, buildingsNear, hash, LIMIT } = H;
  const inside = (x, z, m = 60) => Math.abs(x) < LIMIT + m && Math.abs(z) < LIMIT + m;
  const otherRoadAt = (x, z, self) => { const r = nearestRoad(x, z, rd => rd !== self && rd.w >= 3.5); return r && r.d < r.road.w / 2 + 0.6; };

  /* ---- footpaths with kerbs, broken at side roads ---- */
  const top = [], face = [], faceUV = [];
  let pathPieces = 0;
  for (const road of MAP.roads) {
    if (!DRIVE.has(road.t) || road.w < 6) continue;
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, az] = road.p[i], [bx, bz] = road.p[i + 1];
      if (!inside(ax, az) && !inside(bx, bz)) continue;
      const L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux;
      const step = 2;
      for (const side of [1, -1]) {
        const o1 = road.w / 2, o2 = road.w / 2 + PATH_W;
        for (let d = 0; d < L; d += step) {
          const e = Math.min(L, d + step), m = (d + e) / 2;
          const mx = ax + ux * m + nx * side * (o1 + PATH_W / 2), mz = az + uz * m + nz * side * (o1 + PATH_W / 2);
          if (otherRoadAt(mx, mz, road)) continue; // a side road joins here: leave a gap
          const p = (t, o, y) => [ax + ux * t + nx * side * o, y, az + uz * t + nz * side * o];
          const A = p(d, o1, KERB), B = p(e, o1, KERB), C = p(d, o2, KERB), D = p(e, o2, KERB);
          side > 0 ? quad(top, A, C, B, D) : quad(top, A, B, C, D);
          const A0 = p(d, o1, 0), B0 = p(e, o1, 0);
          side > 0 ? quad(face, A0, A, B0, B) : quad(face, A0, B0, A, B);
          const u0 = d / 1, u1 = e / 1;
          faceUV.push(u0, 0, u0, 1, u1, 0, u0, 1, u1, 1, u1, 0);
          pathPieces++;
        }
      }
    }
  }
  if (top.length) {
    const g = planarUV(geoFrom(top), 1);
    const m = new THREE.Mesh(g, surface('floor_pavement', 3.2, { color: '#e2d9cc' })); m.receiveShadow = true; grp.add(m);
    const f = new THREE.Mesh(geoFrom(face, faceUV.length ? faceUV : null), new THREE.MeshStandardMaterial({ map: kerbTex })); grp.add(f);
  }

  /* ---- markings ---- */
  const white = [], yellow = [];
  const stripe = (arr, x, z, ang, len, wid, y = 0.07) => arr.push([x, z, ang, len, wid, y]);
  for (const road of MAP.roads) {
    if (!DRIVE.has(road.t) || road.w < 7) continue;
    const lanes = road.l || (road.w >= 13 ? 4 : road.w >= 9.5 ? 2 : 0);
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, az] = road.p[i], [bx, bz] = road.p[i + 1];
      if (!inside(ax, az, 0) && !inside(bx, bz, 0)) continue;
      const L = Math.hypot(bx - ax, bz - az); if (L < 4) continue;
      const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz, nz = ux, ang = Math.atan2(ux, uz);
      for (let d = 1.5; d < L - 1.5; d += 3) {
        const cx = ax + ux * (d + 1.5), cz = az + uz * (d + 1.5);
        if (otherRoadAt(cx, cz, road)) continue; // no paint inside junctions
        // edge lines
        if (road.w >= 9) for (const s of [1, -1]) stripe(white, cx + nx * s * (road.w / 2 - 0.35), cz + nz * s * (road.w / 2 - 0.35), ang, 3, 0.14);
        // centre: solid double yellow on big two-way roads, dashed white otherwise
        if (!road.o && road.w >= 13) for (const s of [1, -1]) stripe(yellow, cx + nx * s * 0.12, cz + nz * s * 0.12, ang, 3, 0.1);
        else if (!road.o && (Math.floor(d / 3) % 3 === 0)) stripe(white, cx, cz, ang, 2.4, 0.13);
        // lane dividers
        if (lanes >= 3 && Math.floor(d / 3) % 3 === 0) {
          const perSide = road.o ? lanes : lanes / 2, lw = (road.o ? road.w : road.w / 2) / perSide;
          for (let k = 1; k < perSide; k++) for (const s of (road.o ? [0] : [1, -1])) {
            const off = road.o ? -road.w / 2 + k * lw : s * k * lw;
            stripe(white, cx + nx * off, cz + nz * off, ang, 2.4, 0.12);
          }
        }
      }
    }
  }
  // zebra crossings mapped in OSM, across the road they sit on (signals get theirs on every arm, further down)
  const osmZebras = MAP.crossings || [];
  const zebraDone = [];
  for (const [x, z] of osmZebras) {
    if (!inside(x, z, 0) || zebraDone.some(([a, b]) => Math.hypot(a - x, b - z) < 6)) continue;
    if ((MAP.signals || []).some(([a, b]) => Math.hypot(a - x, b - z) < 22)) continue;
    const r = nearestRoad(x, z, rd => DRIVE.has(rd.t) && rd.w >= 6); if (!r || r.d > 4) continue;
    zebraDone.push([x, z]);
    const ux = Math.sin(r.dir), uz = Math.cos(r.dir), nx = -uz, nz = ux;
    for (let o = -r.road.w / 2 + 0.6; o <= r.road.w / 2 - 0.4; o += 0.9) stripe(white, r.x + nx * o, r.z + nz * o, r.dir, 3, 0.45, 0.075);
  }
  const paint = (arr, color) => {
    if (!arr.length) return;
    const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color }), arr.length);
    const o = new THREE.Object3D();
    arr.forEach(([x, z, a, len, wid, y], i) => { o.position.set(x, y, z); o.rotation.set(0, a, 0); o.scale.set(wid, 1, len); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
    im.receiveShadow = true; grp.add(im);
  };
  paint(white, '#ECE8DF'); paint(yellow, '#E8C14A');

  /* ---- road wear: tar patches over old digging, oil stains where traffic waits, and manhole covers ---- */
  {
    const rnd = (a, b) => hash(a * 12.9898 + b * 78.233);
    const blob = (g, w, h, fill, edge, seed) => { // an irregular patch with a soft edge
      g.fillStyle = fill; g.beginPath();
      for (let k = 0; k <= 24; k++) { const t = k / 24 * Math.PI * 2, rr = 0.36 + 0.1 * Math.sin(t * 3 + seed) + 0.05 * Math.sin(t * 7 + seed * 2); const px = w / 2 + Math.cos(t) * w * rr, py = h / 2 + Math.sin(t) * h * rr; k ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.fill(); if (edge) { g.strokeStyle = edge; g.lineWidth = 3; g.stroke(); }
    };
    const patchTex = canvasTex(128, 128, (g, w, h) => { g.filter = 'blur(1.5px)'; blob(g, w, h, 'rgba(38,36,36,.75)', 'rgba(20,20,20,.5)', 1.3); g.filter = 'none'; for (let i = 0; i < 400; i++) { g.fillStyle = `rgba(${90 + Math.random() * 60 | 0},${90 + Math.random() * 60 | 0},${90 + Math.random() * 60 | 0},.35)`; g.fillRect(20 + Math.random() * 88, 20 + Math.random() * 88, 1.5, 1.5); } });
    const oilTex = canvasTex(128, 128, (g, w, h) => { g.filter = 'blur(8px)'; blob(g, w, h, 'rgba(10,10,12,.45)', null, 4.1); });
    const holeTex = canvasTex(128, 128, (g, w, h) => {
      g.fillStyle = '#3d3b39'; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill();
      g.fillStyle = '#56524d'; g.beginPath(); g.arc(64, 64, 52, 0, 7); g.fill();
      g.strokeStyle = 'rgba(25,25,25,.8)'; g.lineWidth = 3; for (let r = 14; r < 52; r += 9) { g.beginPath(); g.arc(64, 64, r, 0, 7); g.stroke(); }
      for (let a = 0; a < 8; a++) { g.beginPath(); g.moveTo(64, 64); g.lineTo(64 + Math.cos(a * Math.PI / 4) * 52, 64 + Math.sin(a * Math.PI / 4) * 52); g.stroke(); }
      g.fillStyle = 'rgba(120,80,50,.25)'; g.beginPath(); g.arc(50, 74, 30, 0, 7); g.fill(); // rust
    });
    const decal = (tex, rough) => new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: rough, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const sets = { patch: [], oil: [], hole: [] };
    for (const road of MAP.roads) {
      if (!DRIVE.has(road.t) || road.w < 5) continue;
      for (let i = 0; i < road.p.length - 1; i++) {
        const [ax, az] = road.p[i], [bx, bz] = road.p[i + 1];
        if (!inside(ax, az, 0) && !inside(bx, bz, 0)) continue;
        const L = Math.hypot(bx - ax, bz - az); if (L < 6) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L, ang = Math.atan2(ux, uz);
        for (let d = 3; d < L - 3; d += 9) {
          const h1 = rnd(ax + d, az), h2 = rnd(az + d, ax), off = (h2 - 0.5) * (road.w - 1.6);
          const x = ax + ux * d - uz * off, z = az + uz * d + ux * off;
          if (otherRoadAt(x, z, road) && h1 > 0.3) continue;
          // (house style: clean roads, so no tar patches or oil stains; just the odd manhole cover)
          if (h1 > 0.36 && h1 < 0.41 && road.w >= 7) sets.hole.push([x, z, h2 * 6, 0.75, 0.75]);
        }
      }
    }
    for (const [k, mat] of [['patch', decal(patchTex, 0.95)], ['oil', decal(oilTex, 0.35)], ['hole', decal(holeTex, 0.55)]]) {
      const arr = sets[k]; if (!arr.length) continue;
      const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, arr.length), o = new THREE.Object3D();
      arr.forEach(([x, z, a, w, l], i) => { o.position.set(x, 0.062, z); o.rotation.set(0, a, 0); o.scale.set(w, 1, l); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
      im.receiveShadow = true; im.renderOrder = 1; grp.add(im);
    }
    console.info(`[galli] road wear: ${sets.patch.length} patches, ${sets.oil.length} oil stains, ${sets.hole.length} manholes`);
  }

  /* ---- traffic lights ---- */
  // OSM rarely maps every signal out east, so big junctions (two roads ≥ 10 m wide) get one too.
  const junctions = [];
  const addJ = (x, z, gap = 70) => { if (inside(x, z, 0) && !junctions.some(j => Math.hypot(j.x - x, j.z - z) < gap)) junctions.push({ x, z }); };
  (MAP.signals || []).forEach(([x, z]) => addJ(x, z, 25));
  const sameStreet = (a, b) => a === b || (a.n && a.n === b.n);
  const MAJOR = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary']);
  for (const road of MAP.roads) {
    if (!MAJOR.has(road.t)) continue;
    for (const [x, z] of road.p) {
      // two main roads crossing get a signal (dual carriageways are two one-way ways with one name, so skip those)
      const o = nearestRoad(x, z, rd => !sameStreet(rd, road) && MAJOR.has(rd.t) && !(road.o && rd.o && !rd.n));
      if (o && o.d < 3) addJ(x, z);
    }
  }
  const signalMats = { ns: {}, ew: {} };
  for (const ax of ['ns', 'ew']) for (const [c, col] of [['r', '#ff3b30'], ['a', '#ffb020'], ['g', '#2ee06a']]) signalMats[ax][c] = new THREE.MeshStandardMaterial({ color: '#333', emissive: new THREE.Color(col), emissiveIntensity: 0 });
  const poleM = lam('#3b3f44'), headM = lam('#1d1f22'), stripeM = lam('#e9e4da');
  const poleGeo = new THREE.CylinderGeometry(0.09, 0.11, 4.2, 8).translate(0, 2.1, 0);
  const bandGeo = new THREE.CylinderGeometry(0.115, 0.115, 0.3, 8);
  const headGeo = new THREE.BoxGeometry(0.42, 1.15, 0.32), lensGeo = new THREE.CircleGeometry(0.12, 14), visorGeo = new THREE.BoxGeometry(0.34, 0.04, 0.2);
  const signals = [];
  const crossAt = w => Math.max(6.5, w / 2 + 2.2); // distance from the junction centre to the middle of an arm's zebra
  const ZEBRA = 3;                                  // how wide the zebra is, along the road
  const armPaint = [], zebras = [];
  /* pedestrian lights: a red standing man and a green walking man, drawn once */
  const manIcon = (col, walking) => {
    const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
    x.fillStyle = '#050505'; x.fillRect(0, 0, 128, 128);
    x.fillStyle = x.strokeStyle = col; x.lineCap = 'round'; x.lineJoin = 'round';
    x.beginPath(); x.arc(64, 24, 11, 0, 7); x.fill();
    x.lineWidth = 15;
    const ln = (...p) => { x.beginPath(); x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.stroke(); };
    if (walking) {
      ln(66, 42, 60, 74);                 // body, leaning into the stride
      ln(64, 48, 44, 64, 38, 80); ln(64, 48, 82, 62, 92, 74); // arms swinging
      ln(60, 74, 46, 96, 34, 114); ln(60, 74, 78, 94, 86, 116); // legs apart
    } else {
      ln(64, 42, 64, 76);                 // standing straight
      ln(64, 48, 50, 76); ln(64, 48, 78, 76);
      ln(58, 76, 56, 116); ln(70, 76, 72, 116);
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  };
  const DIM = new THREE.Color('#1c1c1c'), LIT = new THREE.Color('#ffffff');
  const pedMats = {}, redMan = manIcon('#ff3b30', false), greenMan = manIcon('#38e07a', true);
  for (const ax of ['ns', 'ew']) pedMats[ax] = { red: new THREE.MeshBasicMaterial({ map: redMan, color: DIM.clone() }), green: new THREE.MeshBasicMaterial({ map: greenMan, color: DIM.clone() }) };
  const pedPoleGeo = new THREE.CylinderGeometry(0.07, 0.08, 2.75, 8).translate(0, 1.375, 0);
  const pedHeadGeo = new THREE.BoxGeometry(0.36, 0.7, 0.24), pedLensGeo = new THREE.PlaneGeometry(0.27, 0.27), pedHoodGeo = new THREE.BoxGeometry(0.33, 0.03, 0.14);
  const pedLights = [];
  function addPedLight(x, z, faceYaw, axis) {
    if (inBuilding(x, z)) return;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(pedPoleGeo, poleM));
    const b = new THREE.Mesh(bandGeo, stripeM); b.position.y = 0.6; g.add(b);
    const head = new THREE.Group(); head.position.set(0, 2.45, 0.17);
    head.add(new THREE.Mesh(pedHeadGeo, headM));
    [['red', 0.17], ['green', -0.17]].forEach(([c, y]) => {
      const l = new THREE.Mesh(pedLensGeo, pedMats[axis][c]); l.position.set(0, y, 0.121); head.add(l);
      const h = new THREE.Mesh(pedHoodGeo, headM); h.position.set(0, y + 0.15, 0.19); head.add(h);
    });
    g.add(head);
    g.position.set(x, KERB, z); g.rotation.y = faceYaw;
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    grp.add(g); pedLights.push({ x, z, axis });
  }
  for (const j of junctions) {
    // a light on each corner, facing the traffic that approaches it
    const roads = []; // distinct directions through this junction
    for (const a of [0, Math.PI / 2]) {
      const probe = nearestRoad(j.x + Math.sin(a) * 10, j.z + Math.cos(a) * 10, rd => DRIVE.has(rd.t) && rd.w >= 6);
      if (probe && probe.d < 9) roads.push(probe);
    }
    const r0 = nearestRoad(j.x, j.z, rd => DRIVE.has(rd.t) && rd.w >= 6); if (!r0) continue;
    const dirs = [r0.dir, r0.dir + Math.PI, r0.dir + Math.PI / 2, r0.dir - Math.PI / 2];
    dirs.forEach((dir, k) => {
      const ux = Math.sin(dir), uz = Math.cos(dir);
      const along = nearestRoad(j.x + ux * 12, j.z + uz * 12, rd => DRIVE.has(rd.t)); if (!along || along.d > 6) return;
      const w = along.road.w;
      // stand on the kerb to the right of the approaching traffic, a few metres before the junction
      const px = j.x + ux * (w / 2 + 3) - uz * (w / 2 + 0.9), pz = j.z + uz * (w / 2 + 3) + ux * (w / 2 + 0.9);
      if (inBuilding(px, pz)) return;
      const axis = Math.abs(Math.sin(dir)) > 0.7 ? 'ew' : 'ns';
      const g = new THREE.Group();
      g.add(new THREE.Mesh(poleGeo, poleM));
      for (const y of [0.6, 1.2]) { const b = new THREE.Mesh(bandGeo, stripeM); b.position.y = y; g.add(b); }
      const head = new THREE.Group(); head.position.set(0, 3.55, 0.25);
      head.add(new THREE.Mesh(headGeo, headM));
      [['r', 0.36], ['a', 0], ['g', -0.36]].forEach(([c, y]) => {
        const l = new THREE.Mesh(lensGeo, signalMats[axis][c]); l.position.set(0, y, 0.161); head.add(l);
        const v = new THREE.Mesh(visorGeo, headM); v.position.set(0, y + 0.15, 0.24); head.add(v);
      });
      g.add(head);
      g.position.set(px, KERB, pz); g.rotation.y = dir; // lenses face along +dir, toward oncoming traffic
      g.traverse(m => { if (m.isMesh) m.castShadow = true; });
      grp.add(g);
      signals.push({ x: j.x, z: j.z, axis });
    });
    j.used = true;
  }
  // signal timing: 14s green, 3s amber, then the other axis
  const CYCLE = 34;
  const phase = (axis, t) => { const s = (t + (axis === 'ew' ? CYCLE / 2 : 0)) % CYCLE; return s < 14 ? 'g' : s < 17 ? 'a' : 'r'; };

  /* ---- street lamps ---- */
  const lampSpots = [];
  const lampHeads = []; // [x, y, z] of every lamp's light, roadside and median: they glow, and light the ground, after dark
  const divided = new Set((MAP.medianAt || []).flatMap(m => [m.a, m.b])); // each half of a divided road: narrower, but just as main a road
  for (const road of MAP.roads) {
    if (!DRIVE.has(road.t) || road.w < (divided.has(road) ? 6 : 9)) continue;
    for (let i = 0; i < road.p.length - 1; i++) {
      const [ax, az] = road.p[i], [bx, bz] = road.p[i + 1]; const L = Math.hypot(bx - ax, bz - az);
      const ux = (bx - ax) / L, uz = (bz - az) / L;
      for (let d = 8; d < L - 4; d += 28) for (const s of [1, -1]) {
        const off = road.w / 2 + 0.45, x = ax + ux * d - uz * s * off, z = az + uz * d + ux * s * off;
        // (a divided road's inner side is the median, which has lamps of its own down the middle)
        const twin = divided.has(road) && nearestRoad(x, z, rd => rd !== road && divided.has(rd));
        if (twin && twin.d < twin.road.w / 2 + 3) continue;
        if (inside(x, z, 0) && !inBuilding(x, z) && !otherRoadAt(x, z, road)) lampSpots.push([x, z, Math.atan2(ux, uz) + (s > 0 ? -Math.PI / 2 : Math.PI / 2), road, s, i * 1e4 + d]);
      }
    }
  }
  if (lampSpots.length) {
    const lampGeo = streetLightGeometry(7.6, 1.7, [1]);
    const im = new THREE.InstancedMesh(lampGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }), lampSpots.length);
    const o = new THREE.Object3D();
    lampSpots.forEach(([x, z, a], i) => { o.position.set(x, KERB, z); o.rotation.set(0, a, 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix); lampHeads.push([x + Math.sin(a) * 2.0, KERB + 8.23, z + Math.cos(a) * 2.0]); });
    im.castShadow = true; grp.add(im);
    // overhead cables: a few sagging lines from pole to pole down each side of the road, as on every Bengaluru street
    const cable = [], key = l => l[3].id ?? MAP.roads.indexOf(l[3]);
    const runs = new Map();
    for (const l of lampSpots) { const k = key(l) + '|' + l[4]; (runs.get(k) || runs.set(k, []).get(k)).push(l); }
    for (const run of runs.values()) {
      run.sort((p, q) => p[5] - q[5]);
      for (let i = 0; i < run.length - 1; i++) {
        const [ax, az] = run[i], [bx, bz] = run[i + 1], L = Math.hypot(bx - ax, bz - az);
        if (L > 40 || L < 5) continue;
        for (const [h, sag, side] of [[7.1, 0.7, 0.06], [6.8, 0.9, -0.06], [6.3, 1.2, 0]]) {
          const n = 10, px = -(bz - az) / L * side, pz = (bx - ax) / L * side;
          for (let k = 0; k < n; k++) for (const t of [k / n, (k + 1) / n]) cable.push(ax + (bx - ax) * t + px, KERB + h - sag * 4 * t * (1 - t), az + (bz - az) * t + pz);
        }
      }
    }
    if (cable.length) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(cable, 3)); grp.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: '#1b1c1e' }))); }
  }

  /* ---- bus stops ---- */
  for (const b of (MAP.busStops || [])) {
    const [x, z] = b.p; if (!inside(x, z, 0)) continue;
    const r = nearestRoad(x, z, rd => DRIVE.has(rd.t)); if (!r || r.d > 15) continue;
    const s = Math.sign((x - r.x) * Math.cos(r.dir) - (z - r.z) * Math.sin(r.dir)) || 1;
    const off = r.road.w / 2 + 1.4, px = r.x + Math.cos(r.dir) * off * s, pz = r.z - Math.sin(r.dir) * off * s;
    if (inBuilding(px, pz)) continue;
    const g = new THREE.Group();
    const roof = new THREE.Mesh(new THREE.BoxGeometry(4, 0.1, 1.6), lam('#2f7d6d')); roof.position.y = 2.5;
    const back = new THREE.Mesh(new THREE.BoxGeometry(4, 1.8, 0.06), new THREE.MeshStandardMaterial({ color: '#cfe3e6', transparent: true, opacity: 0.55 })); back.position.set(0, 1.4, -0.75);
    const bench = new THREE.Mesh(new THREE.BoxGeometry(3, 0.08, 0.45), lam('#8a6a4e')); bench.position.set(0, 0.48, -0.45);
    for (const px2 of [-1.9, 1.9]) { const p = new THREE.Mesh(new THREE.BoxGeometry(0.08, 2.5, 0.08), poleM); p.position.set(px2, 1.25, -0.7); g.add(p); }
    g.add(roof, back, bench);
    g.position.set(px, KERB, pz); g.rotation.y = r.dir + (s > 0 ? -Math.PI / 2 : Math.PI / 2);
    g.traverse(m => { if (m.isMesh) m.castShadow = true; });
    grp.add(g);
  }

  /* ---- facades: where a place meets the street ---- */
  function facadeFor(px, pz) {
    let best = null;
    for (const b of buildingsNear(px, pz)) {
      if (px < b.box[0] - 18 || px > b.box[2] + 18 || pz < b.box[1] - 18 || pz > b.box[3] + 18) continue;
      const pts = b.p;
      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i], [x2, z2] = pts[(i + 1) % pts.length];
        const L = Math.hypot(x2 - x1, z2 - z1); if (L < 3) continue;
        const mx = (x1 + x2) / 2, mz = (z1 + z2) / 2;
        const r = nearestRoad(mx, mz, rd => rd.w >= 4 && rd.t !== 'footway'); if (!r || r.d > 22) continue;
        let nx = -(z2 - z1) / L, nz = (x2 - x1) / L;
        if ((r.x - mx) * nx + (r.z - mz) * nz < 0) { nx = -nx; nz = -nz; }
        const facing = ((r.x - mx) * nx + (r.z - mz) * nz) / (r.d || 1); // 1 = faces the road squarely
        if (facing < 0.6) continue;
        const score = Math.hypot(mx - px, mz - pz) + r.d * 0.6;
        if (!best || score < best.score) best = { score, x: mx, z: mz, nx, nz, len: L, h: b.h, road: r };
      }
    }
    return best;
  }

  /* ---- shop signboards with real names ---- */
  const SIGN_STYLE = {
    pg: ['#F5C518', '#8B1A1A', '🛏 '], hotel: ['#1B2A41', '#E8C77B', ''], stay: ['#1B2A41', '#E8C77B', ''],
    mobile_phone: ['#C62828', '#FFFFFF', '📱 '], electronics: ['#0D47A1', '#FFFFFF', ''], computer: ['#0D47A1', '#FFFFFF', ''],
    supermarket: ['#1B5E20', '#FFFFFF', ''], convenience: ['#1B5E20', '#FFFFFF', ''], greengrocer: ['#33691E', '#FFFFFF', ''],
    pharmacy: ['#00796B', '#FFFFFF', '✚ '], chemist: ['#00796B', '#FFFFFF', '✚ '], tea: ['#6D4C41', '#FFE0B2', ''], kiosk: ['#6D4C41', '#FFE0B2', ''],
  };
  const SIGN_COLORS = ['#B23A48', '#1F6F8B', '#2E7D32', '#6A1B9A', '#E65100', '#37474F', '#00796B', '#AD1457', '#283593', '#5D4037'];
  const signs = [], signMats = [];
  const placed = [];
  const named = MAP.pois.filter(p => inside(p.p[0], p.p[1], 0));
  const pri = p => p.w ? 3 : SIGN_STYLE[p.k] ? 2 : 1;
  named.sort((a, b) => pri(b) - pri(a));
  for (const p of named.slice(0, 220)) {
    const f = facadeFor(p.p[0], p.p[1]); if (!f) continue;
    if (placed.some(q => Math.hypot(q[0] - f.x, q[1] - f.z) < 4)) continue;
    placed.push([f.x, f.z]);
    const cafe = !!p.w;
    const c = document.createElement('canvas'); c.width = 512; c.height = 96;
    const g = c.getContext('2d');
    // the board looks like the kind of place it is: a yellow PG board, a navy hotel fascia, a red phone-shop sign
    const look = cafe ? CAFE_LOOK[cafeKind(p.n, p.k)] : null;
    const style = cafe ? [look.board[0], look.board[1], ''] : SIGN_STYLE[p.k] || [SIGN_COLORS[Math.floor(hash(p.n) * SIGN_COLORS.length)], '#FFFFFF', ''];
    const bg = style[0];
    g.fillStyle = bg; g.fillRect(0, 0, 512, 96);
    g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(0, 0, 512, 10);
    g.fillStyle = 'rgba(0,0,0,.18)'; g.fillRect(0, 88, 512, 8);
    g.fillStyle = style[1];
    const label = style[2] + p.n.toUpperCase();
    if (cafe) { // Kannada above, English below, as Bengaluru boards are
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `700 24px 'Noto Sans Kannada', 'Kannada Sangam MN', 'Tunga', system-ui, sans-serif`; g.fillText(look.kannada, 256, 22);
      let size = 46; g.font = `900 ${size}px system-ui, sans-serif`;
      while (g.measureText(label).width > 470 && size > 20) { size -= 2; g.font = `900 ${size}px system-ui, sans-serif`; }
      g.fillText(label, 256, 62);
      if (look === CAFE_LOOK.bakery) { g.fillStyle = '#FFF8E1'; for (let x = 8; x < 512; x += 16) { g.beginPath(); g.arc(x, 5, 3, 0, 7); g.arc(x, 91, 3, 0, 7); g.fill(); } } // the bulb border
    } else {
      let size = 54; g.font = `800 ${size}px system-ui, sans-serif`;
      while (g.measureText(label).width > 480 && size > 22) { size -= 2; g.font = `800 ${size}px system-ui, sans-serif`; }
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 256, 52);
    }
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const w = Math.min(f.len * 0.85, 7.5), hgt = w * 96 / 512;
    const sm = new THREE.MeshStandardMaterial({ map: tex, emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.25 }); signMats.push(sm);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hgt), sm);
    m.position.set(f.x + f.nx * 0.12, Math.min(3.9, f.h - 0.4), f.z + f.nz * 0.12);
    m.rotation.y = Math.atan2(f.nx, f.nz);
    grp.add(m);
    signs.push({ p, f });
  }

  /* ---- chai stalls: a tapri on the footpath, kettle on the stove, glasses, a stool or two ---- */
  const tapris = [];
  {
    const tarpCols = ['#1565C0', '#2E7D32', '#C62828', '#F9A825'];
    const woodT = lam('#8D6E63'), steel = new THREE.MeshStandardMaterial({ color: '#cfd4d8', metalness: 0.9, roughness: 0.28 }), glassT = new THREE.MeshStandardMaterial({ color: '#f3e3c3', transparent: true, opacity: 0.75, roughness: 0.1 });
    const stoolT = lam('#1565C0');
    const isChai = p => p.k === 'tea' || (p.k === 'kiosk' && /chai|tea|coffee|kaapi/i.test(p.n)) || (!p.w && /\bchai\b|tapri/i.test(p.n));
    // real chai shops from the map first, then the unnamed tapris every bus stop and busy corner has
    const spots = MAP.pois.filter(isChai).map(p => ({ x: p.p[0], z: p.p[1], n: p.n }));
    for (const b of MAP.busStops || []) spots.push({ x: b.p[0], z: b.p[1], n: '' });
    junctions.slice(0, 6).forEach(j => spots.push({ x: j.x + 14, z: j.z + 9, n: '' }));
    for (const p of spots) {
      if (!inside(p.x, p.z, 0)) continue;
      const f = facadeFor(p.x, p.z); if (!f || Math.hypot(f.x - p.x, f.z - p.z) > 30) continue;
      const tx = -f.nz, tz = f.nx, x = f.x + f.nx * 1.1 + tx * 1.2, z = f.z + f.nz * 1.1 + tz * 1.2;
      const r = nearestRoad(x, z, rd => DRIVE.has(rd.t)); if (r && r.d < r.road.w / 2 + 0.5) continue;
      if (inBuilding(x, z) || tapris.some(t => Math.hypot(t[0] - x, t[1] - z) < 6)) continue;
      const y = r && r.d < r.road.w / 2 + PATH_W ? KERB : 0;
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = Math.atan2(f.nx, f.nz);
      const bx = (w, h, d, m, px, py, pz) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(px, py, pz); o.castShadow = true; g.add(o); return o; };
      bx(1.5, 0.95, 0.75, woodT, 0, 0.475, 0);                                  // the stall
      bx(1.56, 0.04, 0.8, lam('#5D4037'), 0, 0.97, 0);                          // its counter top
      for (const sx of [-0.72, 0.72]) for (const sz of [-0.34, 0.34]) bx(0.04, 1.2, 0.04, lam('#455A64'), sx, 1.57, sz); // poles
      const tarp = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 1.2), new THREE.MeshStandardMaterial({ color: tarpCols[Math.floor(hash(p.x + ',' + p.z) * 4)], side: THREE.DoubleSide, roughness: 0.8 }));
      tarp.position.set(0, 2.2, 0.15); tarp.rotation.x = -Math.PI / 2 + 0.22; tarp.castShadow = true; g.add(tarp);
      const stove = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.12, 14), lam('#263238')); stove.position.set(-0.4, 1.05, -0.1); g.add(stove);
      const kettle = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.24, 16), steel); kettle.position.set(-0.4, 1.23, -0.1); kettle.castShadow = true; g.add(kettle);
      for (let i = 0; i < 6; i++) { const gl = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.025, 0.08, 10), glassT); gl.position.set(0.1 + (i % 3) * 0.1, 1.03, 0.1 - Math.floor(i / 3) * 0.1); g.add(gl); }
      const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.26, 12), new THREE.MeshStandardMaterial({ color: '#e8d9b0', transparent: true, opacity: 0.6, roughness: 0.1 })); jar.position.set(0.55, 1.12, -0.15); g.add(jar);
      for (const sx of [-0.6, 0.5]) { const st = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.42, 12), stoolT); st.position.set(sx, 0.21, 0.95); st.castShadow = true; g.add(st); }
      // a small board with the stall's name
      const c = document.createElement('canvas'); c.width = 256; c.height = 64; const cg = c.getContext('2d');
      cg.fillStyle = '#FFF3E0'; cg.fillRect(0, 0, 256, 64); cg.fillStyle = '#B71C1C'; cg.textAlign = 'center'; cg.textBaseline = 'middle';
      let fs = 34; cg.font = `800 ${fs}px system-ui, sans-serif`; while (cg.measureText((p.n || 'TEA · COFFEE').toUpperCase()).width > 240 && fs > 14) { fs -= 2; cg.font = `800 ${fs}px system-ui, sans-serif`; }
      cg.fillText((p.n || 'TEA · COFFEE').toUpperCase(), 128, 34);
      const bt = new THREE.CanvasTexture(c); bt.colorSpace = THREE.SRGBColorSpace;
      const board = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 0.32), new THREE.MeshStandardMaterial({ map: bt, emissive: '#ffffff', emissiveMap: bt, emissiveIntensity: 0.2 }));
      board.position.set(0, 1.86, 0.39); g.add(board); signMats.push(board.material);
      grp.add(g); tapris.push([x, z]);
    }
  }

  /* ---- cafés: awning + outdoor tables; returns where people sit ---- */
  const cafeSpots = new Map();
  const cafeBulbs = [], cafeWires = [], cafeGlow = []; // festoon bulbs along each awning, their wire, and the warm light on the tables
  const tableTop = new THREE.CylinderGeometry(0.42, 0.42, 0.05, 16), tableLeg = new THREE.CylinderGeometry(0.05, 0.05, 0.74, 6), stoolGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.46, 10);
  const woodM = lam('#7B5539'), metalM = lam('#45484c'), stoolM = lam('#C2412D');
  // a café's glass shopfront: what you see through it is a warm room with pendant lights and a counter
  const shopGlass = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    const bg = g.createLinearGradient(0, 0, 0, 256); bg.addColorStop(0, '#5a3a24'); bg.addColorStop(0.55, '#9c6b45'); bg.addColorStop(1, '#3b2618');
    g.fillStyle = bg; g.fillRect(0, 0, 512, 256);
    g.filter = 'blur(3px)';
    g.fillStyle = '#2a1a10'; g.fillRect(40, 150, 300, 70);                    // counter
    g.fillStyle = '#e9e2d4'; g.fillRect(40, 146, 300, 8);                     // its marble top
    g.fillStyle = '#1d1d1d'; g.fillRect(380, 40, 110, 60);                    // menu board
    for (const x of [90, 200, 310, 420]) { g.fillStyle = '#111'; g.fillRect(x - 1, 0, 2, 50); g.beginPath(); g.moveTo(x - 22, 72); g.lineTo(x + 22, 72); g.lineTo(x + 8, 50); g.lineTo(x - 8, 50); g.fill();
      const l = g.createRadialGradient(x, 78, 2, x, 78, 46); l.addColorStop(0, 'rgba(255,214,150,.95)'); l.addColorStop(1, 'rgba(255,214,150,0)'); g.fillStyle = l; g.fillRect(x - 50, 40, 100, 90); }
    for (const x of [120, 260, 400]) { g.fillStyle = 'rgba(30,20,14,.85)'; g.beginPath(); g.ellipse(x, 222, 40, 9, 0, 0, 7); g.fill(); g.fillRect(x - 3, 222, 6, 30); } // tables
    g.filter = 'none';
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  // a darshini is open to the street: steel counter, green tiles, a yellow menu board, tube lights
  const openFront = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#d9ead7'; g.fillRect(0, 0, 512, 256);
    g.fillStyle = '#7fbf9c'; g.fillRect(0, 120, 512, 136);                       // tiled dado
    g.strokeStyle = 'rgba(255,255,255,.5)'; g.lineWidth = 2; for (let x = 0; x < 512; x += 22) { g.beginPath(); g.moveTo(x, 120); g.lineTo(x, 256); g.stroke(); } for (let y = 120; y < 256; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
    g.fillStyle = '#F6C324'; g.fillRect(150, 26, 212, 64); g.fillStyle = '#B3261E'; g.font = '900 20px system-ui'; g.textAlign = 'center'; g.fillText('IDLI · VADA · DOSA', 256, 52); g.fillText('FILTER COFFEE ₹25', 256, 78);
    g.fillStyle = '#ffffff'; for (const x of [40, 400]) g.fillRect(x, 10, 80, 6);    // tube lights
    const st = g.createLinearGradient(0, 150, 0, 256); st.addColorStop(0, '#eef1f3'); st.addColorStop(1, '#9aa1a6');
    g.fillStyle = st; g.fillRect(20, 150, 472, 106);                               // steel counter
    g.fillStyle = '#c4cacf'; for (let x = 60; x < 480; x += 46) { g.beginPath(); g.ellipse(x, 146, 16, 5, 0, 0, 7); g.fill(); g.fillRect(x - 10, 124, 20, 22); } // tumblers and big steel vessels
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  // an Iyengar-style bakery's glass: lit cases of puffs, buns and cakes, shelves of biscuit jars behind
  const bakeryGlass = (() => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#fbe9c6'; g.fillRect(0, 0, 512, 256);
    for (const y of [30, 70]) { g.fillStyle = '#a97c50'; g.fillRect(10, y + 26, 492, 5); for (let x = 20; x < 500; x += 34) { g.fillStyle = 'rgba(220,235,240,.9)'; g.fillRect(x, y, 24, 26); g.fillStyle = ['#e0a95a', '#f2d48d', '#c06a3a'][(x + y) % 3]; g.fillRect(x + 3, y + 10, 18, 14); } }
    for (let k = 0; k < 3; k++) { const x = 16 + k * 166;
      g.fillStyle = '#7A1E12'; g.fillRect(x, 190, 150, 66);
      g.fillStyle = 'rgba(235,245,248,.85)'; g.fillRect(x, 120, 150, 70);
      for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) { g.fillStyle = ['#d99b45', '#f0cf86', '#a3522a', '#f3e2c0', '#e48aa0'][(i + j + k) % 5]; g.beginPath(); g.ellipse(x + 15 + i * 24, 140 + j * 30, 10, 7, 0, 0, 7); g.fill(); }
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const frontMat = map => { const m = new THREE.MeshStandardMaterial({ map, emissive: new THREE.Color('#ffffff'), emissiveMap: map, emissiveIntensity: 0.35, roughness: 0.6 }); signMats.push(m); return m; };
  const openFrontM = frontMat(openFront), bakeryFrontM = frontMat(bakeryGlass);
  // the toran over the door: mango leaves and marigolds on a string
  const leafGeo = new THREE.PlaneGeometry(0.07, 0.2).translate(0, -0.1, 0), marigoldGeo = new THREE.IcosahedronGeometry(0.045, 0);
  const toranLeaves = [], toranFlowers = [];
  const kindMats = {};
  const matsFor = look => kindMats[look.table + look.stool] ||= { top: look.table === '#C9CED2' ? new THREE.MeshStandardMaterial({ color: look.table, metalness: 0.8, roughness: 0.3 }) : lam(look.table), stool: lam(look.stool) };
  const shopFrontM = new THREE.MeshStandardMaterial({ map: shopGlass, emissive: new THREE.Color('#ffffff'), emissiveMap: shopGlass, emissiveIntensity: 0.35, roughness: 0.08, metalness: 0.2 });
  signMats.push(shopFrontM); // brighter after dark, like the signboards
  const frameM = new THREE.MeshStandardMaterial({ color: '#1f1b18', metalness: 0.5, roughness: 0.45 });
  for (const p of MAP.pois) {
    if (!p.w) continue;
    if (!inside(p.p[0], p.p[1], 0)) continue;
    const f = facadeFor(p.p[0], p.p[1]);
    const kind = cafeKind(p.n, p.k), look = CAFE_LOOK[kind];
    const spot = { id: p.id, n: p.n, kind: p.k, cafeKind: kind, tags: p.t || {}, x: p.p[0], z: p.p[1], tables: [] };
    if (f) {
      spot.x = f.x + f.nx * 1.2; spot.z = f.z + f.nz * 1.2; spot.face = Math.atan2(f.nx, f.nz);
      // glass shopfront on the ground floor, with a dark frame and a door: a café, not a house
      {
        const sw = Math.min(f.len * 0.8, 6), a = Math.atan2(f.nx, f.nz), ox = f.x + f.nx * 0.06, oz = f.z + f.nz * 0.06;
        const front = new THREE.Mesh(new THREE.PlaneGeometry(sw, 2.55), kind === 'darshini' ? openFrontM : kind === 'bakery' ? bakeryFrontM : shopFrontM); front.position.set(ox, 1.42, oz); front.rotation.y = a; grp.add(front);
        const bar = (w, h, ux, y) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), frameM); b.position.set(ox - f.nz * ux + f.nx * 0.03, y, oz + f.nx * ux + f.nz * 0.03); b.rotation.y = a; b.castShadow = true; grp.add(b); };
        bar(sw + 0.1, 0.1, 0, 2.72); bar(sw + 0.1, 0.16, 0, 0.16);
        if (look.glassFront) { for (const u of [-sw / 2, -sw / 6, sw / 6, sw / 2]) bar(0.07, 2.6, u, 1.42); bar(0.05, 2.4, sw / 6 + 0.9, 1.32); } // mullions and the door's edge
        else for (const u of [-sw / 2, sw / 2]) bar(0.12, 2.6, u, 1.42);           // open front: just the rolled-up shutter's side rails
        if (look.toran) for (let u = -sw / 2 + 0.06; u <= sw / 2 - 0.06; u += 0.11) {  // the toran, sagging a little
          const k = (u / (sw / 2)), y = 2.64 - 0.06 * (1 - k * k), px = ox - f.nz * u + f.nx * 0.14, pz = oz + f.nx * u + f.nz * 0.14;
          (Math.round(u / 0.11) % 3 === 0 ? toranFlowers : toranLeaves).push([px, y, pz, a]);
        }
      }
      // striped awning over the door
      const aw = document.createElement('canvas'); aw.width = 64; aw.height = 8;
      const ac = look.awning || [hash(p.n) < 0.5 ? '#1E6B52' : '#9C3D2E', '#F4EDE1'];
      const ag = aw.getContext('2d'); for (let x = 0; x < 64; x += 8) { ag.fillStyle = (x / 8) % 2 ? ac[1] : ac[0]; ag.fillRect(x, 0, 8, 8); }
      const at = new THREE.CanvasTexture(aw); at.colorSpace = THREE.SRGBColorSpace; at.magFilter = THREE.NearestFilter;
      const aww = Math.min(f.len * 0.8, 6);
      const awn = new THREE.Mesh(new THREE.PlaneGeometry(aww, 1.6), new THREE.MeshStandardMaterial({ map: at, side: THREE.DoubleSide }));
      awn.position.set(f.x + f.nx * 0.75, 3.05, f.z + f.nz * 0.75);
      awn.rotation.set(0, Math.atan2(f.nx, f.nz), 0); awn.rotateX(-Math.PI / 2 + 0.45);
      awn.castShadow = true; grp.add(awn);
      // a string of festoon bulbs sagging along the awning's front edge
      {
        const ex = f.x + f.nx * 1.5, ez = f.z + f.nz * 1.5, half = aww / 2 - 0.1, n = Math.max(6, Math.round(aww / 0.38));
        const wire = [];
        for (let i = 0; i <= n * 3; i++) {
          const u = i / (n * 3) * 2 - 1, y = 2.66 - 0.32 * (1 - u * u);
          wire.push(new THREE.Vector3(ex - f.nz * u * half, y, ez + f.nx * u * half));
        }
        if (kind === 'roaster' || kind === 'chai') { cafeWires.push(wire); for (let i = 0; i <= n; i++) { const w = wire[i * 3]; cafeBulbs.push([w.x, w.y - 0.07, w.z]); } } // darshinis and bakeries go by tube light
        cafeGlow.push({ x: f.x + f.nx * 1.9, z: f.z + f.nz * 1.9, w: aww + 3, d: 4.2, a: Math.atan2(f.nx, f.nz) });
      }
      // tables in front, on the footpath, never in the road
      const tx = -f.nz, tz = f.nx;
      for (const k of [-1, 1, 0]) {
        const x = f.x + f.nx * 1.9 + tx * k * 2.1, z = f.z + f.nz * 1.9 + tz * k * 2.1;
        const r = nearestRoad(x, z, rd => DRIVE.has(rd.t)); if (r && r.d < r.road.w / 2 + 0.7) continue;
        if (inBuilding(x, z)) continue;
        const y = r && r.d < r.road.w / 2 + PATH_W ? KERB : 0;
        const t = new THREE.Group();
        const km = matsFor(look);
        const top = new THREE.Mesh(tableTop, km.top); top.position.y = 0.76; const leg = new THREE.Mesh(tableLeg, metalM); leg.position.y = 0.37;
        t.add(top, leg);
        if (kind === 'darshini' || kind === 'bakery') { // a steel tumbler and davara of filter coffee on each table
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.028, 0.1, 12), kindMats.steel ||= new THREE.MeshStandardMaterial({ color: '#d6dadd', metalness: 0.9, roughness: 0.25 })); cup.position.set(0.1, 0.84, 0.05);
          const dav = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.05, 0.045, 14), kindMats.steel); dav.position.set(0.1, 0.81, 0.05); t.add(cup, dav);
        }
        for (let s = 0; s < 4; s++) { const st = new THREE.Mesh(stoolGeo, km.stool); const a = s * Math.PI / 2 + 0.4; st.position.set(Math.sin(a) * 0.75, 0.23, Math.cos(a) * 0.75); t.add(st); }
        t.position.set(x, y, z); t.traverse(m => { if (m.isMesh) m.castShadow = true; });
        grp.add(t);
        spot.tables.push({ x, z, y });
      }
    }
    cafeSpots.set(p.id, spot);
  }

  if (toranLeaves.length) {
    const o = new THREE.Object3D();
    const im = (geo, mat, list, tilt) => { const m = new THREE.InstancedMesh(geo, mat, list.length); list.forEach(([x, y, z, a], i) => { o.position.set(x, y, z); o.rotation.set(tilt * ((i % 2) * 2 - 1), a, 0); o.updateMatrix(); m.setMatrixAt(i, o.matrix); }); grp.add(m); };
    im(leafGeo, new THREE.MeshStandardMaterial({ color: '#3F8A2E', side: THREE.DoubleSide, roughness: 0.7 }), toranLeaves, 0.12);
    im(marigoldGeo, new THREE.MeshStandardMaterial({ color: '#FF9800', roughness: 0.8, flatShading: true }), toranFlowers, 0);
  }

  /* ---- traffic ---- */
  // the road network: ways meet where they share an OpenStreetMap node, so split them there
  const K = (x, z) => x.toFixed(1) + ',' + z.toFixed(1);
  const driveRoads = MAP.roads.filter(r => DRIVE.has(r.t) && r.w >= 5.5);
  const touches = new Map(), nodePos = new Map();
  for (const r of driveRoads) r.p.forEach((p, i) => {
    const k = K(p[0], p[1]); nodePos.set(k, p);
    touches.set(k, (touches.get(k) || 0) + (i === 0 || i === r.p.length - 1 ? 2 : 1));
  });
  const edges = [], adj = new Map();
  const link = (k, o) => { if (!adj.has(k)) adj.set(k, []); adj.get(k).push(o); };
  function addEdge(r, pts) {
    const segs = []; let L = 0;
    for (let i = 0; i < pts.length - 1; i++) { const d = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); segs.push(d); L += d; }
    if (L < 0.5) return;
    const e = { r, pts, segs, L, a: K(pts[0][0], pts[0][1]), b: K(pts.at(-1)[0], pts.at(-1)[1]), id: edges.length };
    edges.push(e);
    link(e.a, { e, dir: 1 });              // leave the start node going forward
    if (!r.o) link(e.b, { e, dir: -1 });   // two-way roads can also be driven backwards
  }
  for (const r of driveRoads) {
    let cur = [r.p[0]];
    for (let i = 1; i < r.p.length; i++) {
      cur.push(r.p[i]);
      if (i === r.p.length - 1 || touches.get(K(r.p[i][0], r.p[i][1])) >= 2) { addEdge(r, cur); cur = [r.p[i]]; }
    }
  }
  // which signalled junction each road node belongs to (a big junction can hold several nodes)
  const nodeJ = new Map();
  for (const j of junctions) if (j.used) for (const k of adj.keys()) { const p = nodePos.get(k); if (Math.hypot(p[0] - j.x, p[1] - j.z) < 14) nodeJ.set(k, j); }
  // every crossroads gets a "box": its centre and how far it reaches. Signalled ones use the signal's spot.
  const boxes = new Map();
  { const deg = new Map(), wid = new Map();
    for (const e of edges) for (const k of [e.a, e.b]) { deg.set(k, (deg.get(k) || 0) + 1); wid.set(k, Math.max(wid.get(k) || 0, e.r.w)); }
    for (const [k, n] of deg) {
      const j = nodeJ.get(k);
      if (j) boxes.set(k, { x: j.x, z: j.z, R: Math.max(9, crossAt(wid.get(k)) + ZEBRA / 2 + 0.4), j }); // reaches out past the zebras
      else if (n >= 3) { const p = nodePos.get(k); boxes.set(k, { x: p[0], z: p[1], R: wid.get(k) / 2 + 2.5, j: null }); }
    } }
  /* ---- zebras, stop lines and pedestrian lights: on every road that leaves a signalled junction ----
     OSM often maps one big junction as several signals, one on each approach (Whitefield's is four, ~20 m out).
     Signals that close together are one junction: one centre, and a zebra on every carriageway at the same
     distance from it, so both halves of a divided road line up across the median. */
  const zebraIn = new Map(); // "edge id:direction" -> the zebra a vehicle driving that way comes to
  const rings = [];          // per junction: its centre and the zebra ends, in order round it (the footpath ring people walk)
  {
    const sig = junctions.filter(jj => jj.used), seen = new Set(), groups = [];
    for (const a of sig) {
      if (seen.has(a)) continue;
      const g = [a]; seen.add(a);
      for (let q = 0; q < g.length; q++) for (const b of sig) if (!seen.has(b) && Math.hypot(b.x - g[q].x, b.z - g[q].z) < 45) { seen.add(b); g.push(b); }
      groups.push(g);
    }
    for (const g of groups) {
      const C = g.length === 1 ? { x: g[0].x, z: g[0].z } : { x: g.reduce((s, q) => s + q.x, 0) / g.length, z: g.reduce((s, q) => s + q.z, 0) / g.length };
      const spread = g.length === 1 ? 0 : Math.min(...g.map(q => Math.hypot(q.x - C.x, q.z - C.z)));
      const wantFor = w => g.length === 1 ? crossAt(w) : 0.6 * spread + 2;
      const K = g.length === 1 ? new Set([...nodeJ].filter(([, jj]) => jj === g[0]).map(([k]) => k))
        : new Set([...nodePos.keys()].filter(k => adj.has(k) || edges.some(e => e.b === k)).filter(k => { const p = nodePos.get(k); return Math.hypot(p[0] - C.x, p[1] - C.z) < wantFor(0) - 2; }));
      const near = (x, z) => g.reduce((b, q) => Math.hypot(q.x - x, q.z - z) < Math.hypot(b.x - x, b.z - z) ? q : b, g[0]);
      g.forEach(q => { q.centre = C; q.grouped = g.length > 1; });
      const arms = [], ring = { C, R: 0, ends: [] };
      rings.push(ring);
      for (const e of edges) {
        const inA = K.has(e.a), inB = K.has(e.b);
        if (inA === inB) continue; // inside the junction, or nothing to do with it
        const w = e.r.w, want = wantFor(w);
        // the road outwards from the junction, piece by piece (remembering which piece each stretch is, and which way we're reading it)
        const P = inA ? [...e.pts] : [...e.pts].reverse(), seg = P.slice(1).map(() => ({ e, out: inA }));
        for (let hop = 0, cur = e, end = inA ? e.b : e.a; hop < 3 && Math.hypot(P.at(-1)[0] - C.x, P.at(-1)[1] - C.z) < want; hop++) {
          const hx = P.at(-1)[0] - P.at(-2)[0], hz = P.at(-1)[1] - P.at(-2)[1], hl = Math.hypot(hx, hz) || 1;
          let nxt = null, best = 0.3;
          for (const o of edges) {
            if (o === cur || (o.a !== end && o.b !== end)) continue;
            const Q = o.a === end ? o.pts : [...o.pts].reverse(), qx = Q[1][0] - Q[0][0], qz = Q[1][1] - Q[0][1];
            const al = (qx * hx + qz * hz) / ((Math.hypot(qx, qz) || 1) * hl);
            if (al > best) { best = al; nxt = { o, Q, out: o.a === end }; }
          }
          if (!nxt) break;
          P.push(...nxt.Q.slice(1)); seg.push(...nxt.Q.slice(1).map(() => ({ e: nxt.o, out: nxt.out })));
          cur = nxt.o; end = nxt.o.a === end ? nxt.o.b : nxt.o.a;
        }
        // walk out along the road until we're the zebra's distance from the junction centre
        const placeAt = D => {
          for (let i = 1; i < P.length; i++) {
            const [ax, az] = P[i - 1], [bx, bz] = P[i], da = Math.hypot(ax - C.x, az - C.z), db = Math.hypot(bx - C.x, bz - C.z);
            if (db < D) continue;
            const f = db > da ? Math.max(0, Math.min(1, (D - da) / (db - da))) : 0, L = Math.hypot(bx - ax, bz - az) || 1;
            return { cx: ax + (bx - ax) * f, cz: az + (bz - az) * f, ux: (bx - ax) / L, uz: (bz - az) / L, on: seg[i - 1] };
          }
          return null;
        };
        // where OSM's carriageways overlap as they merge, move the zebra out until no other road's traffic drives over its stripes
        const own = new Set(seg.map(q => q.e.r));
        const overlaps = q => { for (const sa of [-1, 1]) for (const sc of [-1, -0.5, 0, 0.5, 1]) {
          const nx = -q.uz, nz = q.ux, x = q.cx + q.ux * sa * ZEBRA / 2 + nx * sc * (w / 2 - 0.5), z = q.cz + q.uz * sa * ZEBRA / 2 + nz * sc * (w / 2 - 0.5);
          const r = nearestRoad(x, z, rd => !own.has(rd) && DRIVE.has(rd.t) && rd.w >= 4); if (r && r.d < r.road.w / 2 - 0.3) return true; } return false; };
        let pl = placeAt(want);
        if (g.length > 1) for (let extra = 1; pl && overlaps(pl) && extra <= 10; extra++) pl = placeAt(want + extra) || pl;
        let cx = null, cz, ux, uz, on;
        if (pl) ({ cx, cz, ux, uz, on } = pl);
        if (cx === null || arms.some(a => Math.hypot(a.x - cx, a.z - cz) < 3)) continue;
        arms.push({ x: cx, z: cz });
        const nx = -uz, nz = ux, dir = Math.atan2(ux, uz), axis = Math.abs(ux) > 0.7 ? 'ew' : 'ns';
        const zb = { x: cx, z: cz, ux, uz, w, j: near(cx, cz), axis };
        zebras.push(zb);
        ring.R = Math.max(ring.R, Math.hypot(cx - C.x, cz - C.z));
        // each end on the kerb: past this road and any carriageway that overlaps it (OSM's two halves of a divided road often do)
        for (const sd of [1, -1]) {
          let o = w / 2 + 0.5; const at = () => [cx + nx * sd * o, cz + nz * sd * o];
          while (o < w / 2 + 9 && (() => { const [x, z] = at(), r = nearestRoad(x, z, rd => DRIVE.has(rd.t) && rd.w >= 4); return r && r.d < r.road.w / 2 + 0.3; })()) o += 0.5;
          ring.ends.push({ p: at(), zb });
        }
        // traffic driving in towards the junction on this piece of road stops behind this zebra
        const inDir = on.out ? -1 : 1, canIn = !on.e.r.o || inDir === 1;
        if (canIn) zebraIn.set(on.e.id + ':' + inDir, zb);
        for (let o = -w / 2 + 0.55; o <= w / 2 - 0.4; o += 0.9) stripe(armPaint, cx + nx * o, cz + nz * o, dir, ZEBRA, 0.45, 0.075);
        // a stop line just before it, across the lanes coming in (on the left, as traffic drives here; all of a one-way coming in)
        const sl = ZEBRA / 2 + 1;
        if (!on.e.r.o) stripe(armPaint, cx + ux * sl + nx * w / 4, cz + uz * sl + nz * w / 4, dir, 0.32, w / 2 - 0.4, 0.075);
        else if (canIn) stripe(armPaint, cx + ux * sl, cz + uz * sl, dir, 0.32, w - 0.8, 0.075);
        // a pedestrian light on each kerb, facing the people waiting opposite
        const half = w / 2 + 0.7;
        addPedLight(cx + nx * half, cz + nz * half, Math.atan2(-nx, -nz), axis);
        addPedLight(cx - nx * half, cz - nz * half, Math.atan2(nx, nz), axis);
      }
    }
  }
  paint(armPaint, '#ECE8DF');
  // a big junction is one box: centred in its middle, reaching just past its zebras; every node inside it shares it
  for (const r of rings) {
    if (!r.ends.length || !r.ends[0].zb.j.grouped) continue;
    const big = { x: r.C.x, z: r.C.z, R: r.R + ZEBRA / 2 + 0.4, j: r.ends[0].zb.j };
    for (const [k, p] of nodePos) if (Math.hypot(p[0] - r.C.x, p[1] - r.C.z) < big.R && (boxes.has(k) || nodeJ.has(k))) boxes.set(k, big);
  }
  for (const r of rings) r.ends.sort((a, b) => Math.atan2(a.p[0] - r.C.x, a.p[1] - r.C.z) - Math.atan2(b.p[0] - r.C.x, b.p[1] - r.C.z));
  const medianGrid = new Map(); // 4 m cells -> the median pieces near them
  /** On a median (raised, so people stand on top of it)? */
  function onMedian(x, z) {
    for (const { m, o1, o2, o2e = o2 } of medianGrid.get(`${Math.floor(x / 4)},${Math.floor(z / 4)}`) || []) {
      const dx = x - m.x, dz = z - m.z, t = dx * m.ux + dz * m.uz, o = dx * m.nx + dz * m.nz;
      if (t >= -0.1 && t <= m.L + 0.1 && o >= o1 - 0.05 && o <= o2 + (o2e - o2) * Math.max(0, Math.min(1, t / m.L)) + 0.05) return true;
    }
    return false;
  }
  /* ---- medians: a raised, planted strip between the two halves of a divided road, paved where a zebra crosses it,
     so people crossing can wait there for the next green man. Broken where side roads cross, and stopping where
     a junction starts (just past its zebras, so the island is there but turning traffic has room). ---- */
  {
    const planted = [], paved = [], sides = [], greenery = [], lampCands = [];
    const addPiece = piece => { const { m, o1, o2 } = piece, mx = m.x + m.ux * m.L / 2 + m.nx * (o1 + o2) / 2, mz = m.z + m.uz * m.L / 2 + m.nz * (o1 + o2) / 2, r = Math.ceil((m.L / 2 + o2) / 4);
      for (let i = -r; i <= r; i++) for (let k = -r; k <= r; k++) { const kk = `${Math.floor(mx / 4) + i},${Math.floor(mz / 4) + k}`; (medianGrid.get(kk) || medianGrid.set(kk, []).get(kk)).push(piece); } };
    // a slab from o1 out to o2 at its start, o2e at its end (the far kerb needn't be parallel to the near one)
    const slab = (top, m, o1, o2, ends, y = KERB, o2e = o2) => {
      const P = (t, o, h) => [m.x + m.ux * t + m.nx * o, h, m.z + m.uz * t + m.nz * o];
      const t0 = ends ? 0 : -0.05, t1 = m.L + (ends ? 0 : 0.05); // strips overlap a touch so they join without cracks
      quad(top, P(t0, o1, y), P(t1, o1, y), P(t0, o2, y), P(t1, o2e, y));
      quad(sides, P(t0, o1, 0), P(t1, o1, 0), P(t0, o1, y), P(t1, o1, y));
      quad(sides, P(t0, o2, 0), P(t1, o2e, 0), P(t0, o2, y), P(t1, o2e, y));
      if (ends) { quad(sides, P(t0, o1, 0), P(t0, o2, 0), P(t0, o1, y), P(t0, o2, y)); quad(sides, P(t1, o1, 0), P(t1, o2e, 0), P(t1, o1, y), P(t1, o2e, y)); }
    };
    // the islands: where both halves of a divided road have a zebra, the strip between them, a little past both
    const islands = [];
    for (const r of rings) {
      const zs = [...new Set(r.ends.map(e => e.zb))];
      for (let i = 0; i < zs.length; i++) for (let k = i + 1; k < zs.length; k++) {
        const a = zs[i], b = zs[k];
        if (Math.abs(a.ux * b.ux + a.uz * b.uz) < 0.8) continue;
        const dx = b.x - a.x, dz = b.z - a.z, al = dx * a.ux + dz * a.uz, la = -dx * a.uz + dz * a.ux, sg = Math.sign(la) || 1;
        const o1 = a.w / 2, o2c = Math.abs(la) - b.w / 2;
        if (Math.abs(al) > 8 || o2c - o1 < 0.6 || o2c - o1 > 6) continue;
        const inward = Math.sign((r.C.x - a.x) * a.ux + (r.C.z - a.z) * a.uz); // which way along a's road the junction is
        const t0 = Math.min(0, al) - ZEBRA / 2 - (inward < 0 ? 0.2 : 0.8), t1 = Math.max(0, al) + ZEBRA / 2 + (inward > 0 ? 0.2 : 0.8); // only just past the stripes on the junction side, where traffic turns
        const m = { x: a.x + a.ux * t0, z: a.z + a.uz * t0, ux: a.ux, uz: a.uz, nx: -a.uz * sg, nz: a.ux * sg, L: t1 - t0 };
        // b's near kerb, followed along b's own direction, where it passes the island's two ends
        const sb = Math.sign(a.ux * b.ux + a.uz * b.uz), bux = b.ux * sb, buz = b.uz * sb, cos = a.ux * bux + a.uz * buz;
        const ex = b.x - m.nx * b.w / 2, ez = b.z - m.nz * b.w / 2; // a point on that kerb
        const kerbAt = t => { const k = (t - ((ex - m.x) * m.ux + (ez - m.z) * m.uz)) / cos; return (ex + bux * k - m.x) * m.nx + (ez + buz * k - m.z) * m.nz; };
        const o2 = kerbAt(0), o2e = kerbAt(m.L);
        if (Math.min(o2, o2e) - o1 < 0.4) continue;
        const isl = { m, o1, o2, o2e }; islands.push(isl); addPiece(isl);
        a.island = b.island = isl;
        slab(paved, m, o1, o2, true, KERB + 0.004, o2e); // a hair higher than the strip it meets
      }
    }
    const inIsland = (x, z) => islands.some(({ m, o1, o2, o2e }) => { const dx = x - m.x, dz = z - m.z, t = dx * m.ux + dz * m.uz, o = dx * m.nx + dz * m.nz; return t > -0.3 && t < m.L + 0.3 && o > o1 - 0.3 && o < Math.max(o2, o2e) + 0.3; });
    // the planted strip along the rest of the road
    const boxList = [...new Set(boxes.values())];
    for (const m of MAP.medianAt || []) {
      if (!inside(m.x, m.z, 0)) continue;
      const o1 = m.a.w / 2, o2 = m.d - m.b.w / 2;
      if (o2 - o1 < 0.5) continue;
      const mid = (o1 + o2) / 2, Mx = m.x + m.ux * m.L / 2 + m.nx * mid, Mz = m.z + m.uz * m.L / 2 + m.nz * mid;
      if (inIsland(Mx, Mz)) continue;
      const other = nearestRoad(Mx, Mz, rd => rd !== m.a && rd !== m.b && DRIVE.has(rd.t) && rd.w >= 3.5);
      if (other && other.d < other.road.w / 2 + 0.3) continue; // a side road or a turn crosses here
      let blocked = false;
      for (const b of boxList) {
        const db = Math.hypot(Mx - b.x, Mz - b.z);
        if (!b.j) { if (db < b.R + 2.5) { blocked = true; break; } continue; } // a side road: a gap in the median, wide enough to turn through
        if (db >= b.R) continue;
        // a signalled junction: the median runs up to its island, no further in
        const c = b.j.grouped ? b.j.centre : b;
        let q = null, bd = 1e9; for (const z of zebras) { const d = Math.hypot(Mx - z.x, Mz - z.z); if (d < bd) { bd = d; q = z; } }
        if (!q || Math.hypot(Mx - c.x, Mz - c.z) < Math.hypot(q.x - c.x, q.z - c.z)) { blocked = true; break; }
      }
      if (blocked) continue;
      addPiece({ m, o1, o2 });
      slab(planted, m, o1, o2, false);
      // what grows on it: kept low near a zebra, so drivers and people waiting can see each other
      let dz = 1e9; for (const z of zebras) dz = Math.min(dz, Math.hypot(Mx - z.x, Mz - z.z));
      if (o2 - o1 >= 0.9 && dz > 7) greenery.push({ x: Mx, z: Mz, ux: m.ux, uz: m.uz, nx: m.nx, nz: m.nz, wid: o2 - o1, dz });
      if (o2 - o1 >= 0.7 && dz > 4) lampCands.push({ x: Mx, z: Mz, nx: m.nx, nz: m.nz });
    }
    // lamps down the middle, one arm over each half (the usual on Bengaluru's main roads): every 28 m or so,
    // lighting the crossings too, but not standing on an island
    const lamps = [];
    for (const g of lampCands) if (!lamps.some(l => Math.hypot(l.x - g.x, l.z - g.z) < 26)) lamps.push(g);
    if (lamps.length) {
      const reach = 1.9, geo = streetLightGeometry(8.0, reach, [1, -1]);
      const im = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }), lamps.length);
      const o = new THREE.Object3D();
      lamps.forEach((l, i) => {
        o.position.set(l.x, KERB, l.z); o.rotation.set(0, Math.atan2(l.nx, l.nz), 0); o.updateMatrix(); im.setMatrixAt(i, o.matrix);
        for (const sd of [1, -1]) lampHeads.push([l.x + l.nx * (reach + 0.3) * sd, KERB + 8.63, l.z + l.nz * (reach + 0.3) * sd]);
      });
      im.castShadow = true; grp.add(im);
    }
    // shrubs along it (some in flower, bougainvillea-pink), and now and then a slim young tree where there's room
    if (greenery.length) {
      const leaf = leafMaterial(), shrubs = [], trees = [];
      for (const g of greenery) {
        const h = hash(g.x * 1.31 + g.z * 7.7);
        if (lamps.some(l => Math.hypot(l.x - g.x, l.z - g.z) < 1.5)) continue; // the lamp's base
        if (g.wid >= 1.3 && g.dz > 14 && !trees.some(t => Math.hypot(t.x - g.x, t.z - g.z) < 13) && !lamps.some(l => Math.hypot(l.x - g.x, l.z - g.z) < 5)) { trees.push(g); continue; }
        for (const k of [-0.5, 0.5]) {
          if (hash(g.x * 3.7 + g.z + k) < 0.15) continue; // a gap here and there
          const side = (hash(g.z * 2.9 + g.x + k) - 0.5) * Math.max(0, g.wid - 0.9);
          shrubs.push({ x: g.x + g.ux * k + g.nx * side, z: g.z + g.uz * k + g.nz * side, s: 0.8 + hash(g.x + g.z * 5 + k) * 0.5, flower: h > 0.72, a: hash(g.x * 9 + k) * 6.28 });
        }
      }
      const o = new THREE.Object3D();
      const shrubG = crownGeometry(7); shrubG.translate(0, -3.4, 0); // the canopy, brought down to the ground and shrunk below
      const tints = [new THREE.Color('#ffffff'), new THREE.Color('#e3eed2'), new THREE.Color('#cfe0bc')];
      const bloom = leafMaterial(['#c2185b', '#d81b60', '#e0569a', '#b0306e', '#4d7c36', '#d6458a', '#5d8c3e']); // bougainvillea: magenta bracts through the leaves
      for (const [mat, set] of [[leaf, shrubs.filter(b => !b.flower)], [bloom, shrubs.filter(b => b.flower)]]) {
        if (!set.length) continue;
        const shrub = new THREE.InstancedMesh(shrubG, mat.m, set.length);
        set.forEach((b, i) => {
          o.position.set(b.x, KERB, b.z); o.rotation.set(0, b.a, 0); o.scale.set(0.17 * b.s, 0.26 * b.s, 0.17 * b.s); o.updateMatrix();
          shrub.setMatrixAt(i, o.matrix); shrub.setColorAt(i, tints[i % 3]);
        });
        shrub.customDepthMaterial = mat.depth; shrub.castShadow = true; shrub.receiveShadow = true; grp.add(shrub);
      }
      if (trees.length) {
        // narrow, so the canopy stays over the median and above the traffic
        const trunk = new THREE.InstancedMesh(trunkGeometry(), new THREE.MeshStandardMaterial({ color: '#5e4a3a', roughness: 1 }), trees.length);
        const crown = new THREE.InstancedMesh(crownGeometry(11), leaf.m, trees.length);
        trees.forEach((t, i) => {
          const s = 0.62 + hash(t.x * 5.1 + t.z) * 0.22, wide = Math.min(0.34, 0.2 + t.wid * 0.07);
          o.position.set(t.x, KERB, t.z); o.rotation.set(0, hash(t.z * 3.3) * 6.28, 0); o.scale.set(wide, s, wide); o.updateMatrix();
          trunk.setMatrixAt(i, o.matrix); crown.setMatrixAt(i, o.matrix); crown.setColorAt(i, tints[i % 3]);
        });
        crown.customDepthMaterial = leaf.depth; trunk.castShadow = crown.castShadow = true; grp.add(trunk, crown);
      }
    }
    const dbl = THREE.DoubleSide;
    if (paved.length) { const g = planarUV(geoFrom(paved), 1); const ms = new THREE.Mesh(g, surface('floor_pavement', 3.2, { color: '#e2d9cc' })); ms.material = ms.material.clone(); ms.material.side = dbl; ms.receiveShadow = true; grp.add(ms); }
    if (planted.length) { const ms = new THREE.Mesh(geoFrom(planted), new THREE.MeshStandardMaterial({ color: '#6f8a4c', roughness: 1, side: dbl })); ms.receiveShadow = true; grp.add(ms); }
    if (sides.length) {
      const uv = []; for (let i = 0; i < sides.length / 18; i++) uv.push(0, 0, 2, 0, 0, 1, 2, 0, 2, 1, 0, 1);
      grp.add(new THREE.Mesh(geoFrom(sides, uv), new THREE.MeshStandardMaterial({ map: kerbTex, side: dbl })));
    }
  }
  /* ---- night: every lamp's head lights up and throws a warm pool of light on the ground beneath it
     (a soft, additive disc rather than a real light each: there are a couple of hundred of them) ---- */
  const lampGlowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#d9d4c8'), side: THREE.DoubleSide, toneMapped: false });
  const poolTex = canvasTex(128, 128, (g, w, h) => {
    const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.35, 'rgba(255,255,255,0.55)'); r.addColorStop(0.7, 'rgba(255,255,255,0.15)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, w, h);
  });
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  // the haze round a bright lamp at night
  const haloTex = canvasTex(64, 64, (g, w, h) => { const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.15, 'rgba(255,255,255,.55)'); r.addColorStop(0.5, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, h); });
  const haloMat = new THREE.PointsMaterial({ map: haloTex, size: 3.2, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  if (lampHeads.length) {
    // most of the city's lamps are white LED now; here and there an old sodium lamp still burns orange
    const LED = new THREE.Color('#e4ebff'), SODIUM = new THREE.Color('#ffb35c'), POOL_LED = new THREE.Color('#cfd8ef'), POOL_NA = new THREE.Color('#ffb066');
    const glow = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.24, 0.5).rotateX(Math.PI / 2), lampGlowMat, lampHeads.length);
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(14, 14).rotateX(-Math.PI / 2), poolMat, lampHeads.length);
    const o = new THREE.Object3D(), hp = [], hc = [];
    lampHeads.forEach(([x, y, z], i) => {
      const na = hash(x * 0.37 + z * 1.13) < 0.2;
      o.position.set(x, y - 0.13, z); o.updateMatrix(); glow.setMatrixAt(i, o.matrix); glow.setColorAt(i, na ? SODIUM : LED);
      o.position.set(x, KERB + 0.02, z); o.updateMatrix(); pools.setMatrixAt(i, o.matrix); pools.setColorAt(i, na ? POOL_NA : POOL_LED);
      hp.push(x, y - 0.25, z); const c = na ? SODIUM : LED; hc.push(c.r, c.g, c.b);
    });
    const hg = new THREE.BufferGeometry(); hg.setAttribute('position', new THREE.Float32BufferAttribute(hp, 3)); hg.setAttribute('color', new THREE.Float32BufferAttribute(hc, 3));
    const halos = new THREE.Points(hg, haloMat); halos.renderOrder = 3; halos.frustumCulled = false;
    pools.renderOrder = 2; pools.frustumCulled = glow.frustumCulled = false;
    grp.add(glow, pools, halos);
  }
  // café lights: warm bulbs on a dark wire, and a warm wash over the tables and the footpath
  const bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#cfc6b4'), toneMapped: false });
  const cafePoolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: new THREE.Color('#ffc37a'), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  if (cafeBulbs.length) {
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), bulbMat, cafeBulbs.length);
    const o = new THREE.Object3D();
    cafeBulbs.forEach(([x, y, z], i) => { o.position.set(x, y, z); o.updateMatrix(); bulbs.setMatrixAt(i, o.matrix); });
    const wireGeo = mergeGeometries(cafeWires.map(w => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(w), w.length, 0.006, 3)));
    grp.add(bulbs, new THREE.Mesh(wireGeo, lam('#1c1c1e')));
    const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), cafePoolMat, cafeGlow.length);
    cafeGlow.forEach((c, i) => {
      const r = nearestRoad(c.x, c.z, rd => DRIVE.has(rd.t)), y = r && r.d < r.road.w / 2 + PATH_W ? KERB : 0;
      c.y = y; o.position.set(c.x, y + 0.025, c.z); o.rotation.set(0, c.a, 0); o.scale.set(c.w, 1, c.d); o.updateMatrix(); pools.setMatrixAt(i, o.matrix);
    });
    pools.renderOrder = 2; pools.frustumCulled = bulbs.frustumCulled = false;
    grp.add(pools);
  }
  // real light for the people at the tables: a few warm point lights, moved to whichever cafés are nearest you
  // (a fixed handful, so turning them on and off never recompiles every material in the scene)
  const cafeLights = Array.from({ length: 3 }, () => { const l = new THREE.PointLight('#ffbf78', 0, 11, 1.6); grp.add(l); return l; });
  let nightK = 0, lightAt = [0, 0];
  let room = null; // inside a café: its lamps, day and night
  function lightRoom(pts) { room = pts; if (!pts) cafeLights.forEach(l => { l.distance = 11; }); placeCafeLights(); }
  function placeCafeLights(x = lightAt[0], z = lightAt[1]) {
    if (room) { cafeLights.forEach((l, i) => { const q = room[i]; if (!q) { l.intensity = 0; return; } l.position.set(q[0], q[1], q[2]); l.intensity = q[3]; l.distance = q[4]; }); return; }
    lightAt = [x, z];
    const near = cafeGlow.map(c => [Math.hypot(c.x - x, c.z - z), c]).filter(([d]) => d < 80).sort((a, b) => a[0] - b[0]);
    cafeLights.forEach((l, i) => {
      const c = near[i]?.[1];
      if (!c || nightK < 0.01) { l.intensity = 0; return; }
      l.position.set(c.x, c.y + 2.5, c.z);
      l.intensity = 9 * nightK;
    });
  }
  const bulbDay = new THREE.Color('#cfc6b4'), bulbNight = new THREE.Color('#ffc96e').multiplyScalar(2.6);
  const dayGlow = new THREE.Color('#d9d4c8'), nightGlow = new THREE.Color('#ffffff').multiplyScalar(2.4);
  /** 0 = day, 1 = full night: lamps (and shop signs) come on as it gets dark. */
  function setNight(k) {
    lampGlowMat.color.copy(dayGlow).lerp(nightGlow, k);
    poolMat.opacity = 0.95 * k; haloMat.opacity = 0.75 * k;
    bulbMat.color.copy(bulbDay).lerp(bulbNight, k);
    cafePoolMat.opacity = 1.0 * k;
    nightK = k; placeCafeLights();
    for (const m of signMats) m.emissiveIntensity = 0.25 + 0.9 * k;
    setVehicleNight(k);
  }
  /** The zebra whose stripes a point is on (strictly: the painted part, which is road), if any. */
  function onStripes(x, z) {
    for (const q of zebras) { const dx = x - q.x, dz = z - q.z; if (Math.abs(dx * q.ux + dz * q.uz) <= ZEBRA / 2 && Math.abs(dx * q.uz - dz * q.ux) < q.w / 2 - 0.1) return q; }
    return null;
  }
  /** The zebra a point is on, if any. */
  function zebraAt(x, z) {
    for (const q of zebras) { const dx = x - q.x, dz = z - q.z; if (Math.abs(dx * q.ux + dz * q.uz) <= ZEBRA / 2 + 1 && Math.abs(dx * q.uz - dz * q.ux) <= q.w / 2 + 1) return q; }
    return null;
  }
  const onCarriage = (x, z) => { const r = nearestRoad(x, z, rd => DRIVE.has(rd.t) && rd.w >= 4); return r && r.d < r.road.w / 2 - 0.1; };
  const crossesRoad = (p, q) => { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); for (let t = 0.5; t < L; t += 1) if (onCarriage(p[0] + (q[0] - p[0]) * t / L, p[1] + (q[1] - p[1]) * t / L)) return true; return false; };
  // links round the ring between two different zebras that cross road anyway (OSM widths overlap): avoid them
  for (const r of rings) r.bad = r.ends.map((e, i) => { const f = r.ends[(i + 1) % r.ends.length]; return f.zb !== e.zb && crossesRoad(e.p, f.p); });
  /** Round a junction on foot from A to B: along the corners, over the zebras, whichever way crosses fewest roads. */
  function ringPath(r, A, B) {
    const n = r.ends.length, d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]);
    // join and leave the ring at the nearest zebra end you can reach without stepping into the road
    const entry = P => { const order = r.ends.map((e, i) => i).sort((a, b) => d(r.ends[a].p, P) - d(r.ends[b].p, P)); return order.find(i => !crossesRoad(P, r.ends[i].p)) ?? order[0]; };
    const ia = entry(A), ib = entry(B);
    let best = null;
    for (const step of [1, -1]) {
      const pts = [r.ends[ia].p]; let crossings = 0, len = 0;
      for (let i = ia; i !== ib; ) { const k = (i + step + n) % n; if (r.ends[k].zb === r.ends[i].zb) crossings++; if (r.bad[step > 0 ? i : k]) crossings += 5; len += d(r.ends[i].p, r.ends[k].p); pts.push(r.ends[k].p); i = k; }
      if (!best || crossings < best.crossings || (crossings === best.crossings && len < best.len)) best = { pts, crossings, len };
    }
    return best.pts;
  }
  /** A walking route along the footpaths that ends at (tx, tz): up to `metres` long, the same for the same seed.
   *  Returns points in walking order, already moved off the road onto the footpath. */
  function walkRoute(tx, tz, metres, seed = 1) {
    let rs = Math.floor(seed * 4294967296) >>> 0 || 1;
    const rnd = () => ((rs = (rs * 1664525 + 1013904223) >>> 0) / 4294967296);
    // start from the road node nearest the café
    let best = null, bd = 90;
    for (const [k, p] of nodePos) { if (!adj.has(k)) continue; const d = Math.hypot(p[0] - tx, p[1] - tz); if (d < bd) { bd = d; best = k; } }
    if (!best) return null;
    // wander away from the café along the streets; that path, reversed, is how they walk in
    const pts = [nodePos.get(best)], ws = [], sigAt = [];
    let k = best, len = 0, lastE = null, guard = 0;
    while (len < metres && guard++ < 40) {
      const opts = [];
      const here = Math.hypot(nodePos.get(k)[0] - tx, nodePos.get(k)[1] - tz);
      for (const e of edges) {
        if ((e.a !== k && e.b !== k) || e === lastE) continue;
        const q = nodePos.get(e.a === k ? e.b : e.a);
        // only streets that lead further from the café, so the walk in never doubles back
        if (inside(q[0], q[1], 10) && Math.hypot(q[0] - tx, q[1] - tz) > here + 2) opts.push(e);
      }
      if (!opts.length) break;
      // prefer streets that lead away from the café, so the walk in looks purposeful
      const sc = opts.map(e => { const q = nodePos.get(e.a === k ? e.b : e.a); return Math.max(0.05, Math.hypot(q[0] - tx, q[1] - tz) - Math.hypot(nodePos.get(k)[0] - tx, nodePos.get(k)[1] - tz) + 5) * (0.5 + rnd()); });
      const e = opts[sc.indexOf(Math.max(...sc))];
      const fwd = e.a === k, P = fwd ? e.pts.slice(1) : [...e.pts].reverse().slice(1);
      for (const q of P) { pts.push(q); ws.push(e.r.w); }
      len += e.L; lastE = e; k = fwd ? e.b : e.a;
      if (nodeJ.has(k)) sigAt.push([pts.length - 1, nodeJ.get(k)]); // a signalled junction along the way
    }
    pts.reverse(); ws.reverse();
    const sigJ = new Map(sigAt.map(([i, j]) => [pts.length - 1 - i, j]));
    const sigIdx = [...sigJ.keys()].filter(m => m > 0 && m < pts.length - 1);
    // walk on the footpath: the same side all the way, the side the café is on (so the last steps don't cross the road), mitred at corners
    let side = 1;
    if (pts.length >= 2) {
      const a = pts.at(-2), b = pts.at(-1), hx = b[0] - a[0], hz = b[1] - a[1];
      side = (tx - b[0]) * hz - (tz - b[1]) * hx >= 0 ? 1 : -1; // + = the café is on the left
    }
    // coming from the far side of a main road: cross it at a signal (the side changes there)
    const sideAt = pts.map(() => side), flips = [];
    // (only where the junction's footpath ring is, so the change of side happens over its zebras, further down)
    const inRing = ([x, z]) => rings.some(r => r.ends.length > 1 && Math.hypot(x - r.C.x, z - r.C.z) < r.R + 3);
    for (const m of sigIdx.sort((a, b) => b - a)) if (inRing(pts[m]) && rnd() < 0.6) { flips.push(m); for (let i = 0; i < m; i++) sideAt[i] = -sideAt[i]; }
    const out = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[i], c = pts[Math.min(pts.length - 1, i + 1)];
      let h1 = [b[0] - a[0], b[1] - a[1]], h2 = [c[0] - b[0], c[1] - b[1]];
      const l1 = Math.hypot(...h1), l2 = Math.hypot(...h2);
      h1 = l1 ? [h1[0] / l1, h1[1] / l1] : null; h2 = l2 ? [h2[0] / l2, h2[1] / l2] : null;
      const n1 = h1 && [h1[1], -h1[0]], n2 = h2 && [h2[1], -h2[0]];
      let n = n1 && n2 ? [n1[0] + n2[0], n1[1] + n2[1]] : (n1 || n2 || [0, 0]); // (a one-point route has no direction)
      const nl = Math.hypot(...n) || 1; n = [n[0] / nl * sideAt[i], n[1] / nl * sideAt[i]];
      const cosH = n1 && n2 ? Math.max(0.5, sideAt[i] * (n[0] * n1[0] + n[1] * n1[1])) : 1;
      const off = (Math.max(ws[i - 1] || 0, ws[i] || 0, 6) / 2 + PATH_W / 2) / cosH;
      out.push([b[0] + n[0] * off, b[1] + n[1] * off]);
    }
    // OpenStreetMap buildings sometimes sit right on the footpath: there, step out towards the kerb, or onto the road edge
    const fine = [];
    for (let i = 0; i < out.length - 1; i++) {
      const steps = Math.max(1, Math.ceil(Math.hypot(out[i + 1][0] - out[i][0], out[i + 1][1] - out[i][1]) / 2.5));
      for (let q = 0; q < steps; q++) {
        const t = q / steps;
        const cx = pts[i][0] + (pts[i + 1][0] - pts[i][0]) * t, cz = pts[i][1] + (pts[i + 1][1] - pts[i][1]) * t;
        const ox = out[i][0] + (out[i + 1][0] - out[i][0]) * t, oz = out[i][1] + (out[i + 1][1] - out[i][1]) * t;
        let f = 1;
        for (const k of [1, 0.85, 0.72, 0.6, 0.5, 0.38, 0.26]) { f = k; if (!inBuilding(cx + (ox - cx) * k, cz + (oz - cz) * k)) break; }
        fine.push([cx + (ox - cx) * f, cz + (oz - cz) * f]);
      }
    }
    fine.push(out.at(-1));
    fine.push([tx, tz]);
    const onRoad = ([x, z]) => { const r = nearestRoad(x, z, rd => DRIVE.has(rd.t) && rd.w >= 4); return r && r.d < r.road.w / 2 - 0.1; };
    // start on the footpath, not out in the road (a route can begin at a node in the middle of a junction)
    while (fine.length > 2 && onRoad(fine[0])) fine.shift();
    // through a signalled junction: round its corners and over its zebras, never across the middle
    for (const R of rings) {
      if (R.ends.length < 2) continue;
      const Rr = R.R + 6, inR = p => Math.hypot(p[0] - R.C.x, p[1] - R.C.z) < Rr;
      for (let from = 0; from < fine.length - 1; ) {
        let i0 = -1; for (let i = from; i < fine.length; i++) if (inR(fine[i])) { i0 = i; break; }
        if (i0 < 0) break;
        let i1 = i0; while (i1 + 1 < fine.length && inR(fine[i1 + 1])) i1++;
        let road = false; for (let i = i0; i <= i1 && !road; i++) road = onRoad(fine[i]);
        if (!road) { from = i1 + 1; continue; } // only rounding a corner: nothing to cross
        // join from the last point on the footpath (the path may already have drifted into the road on its way in);
        // a café on the junction itself: from its door
        let a = Math.max(0, i0 - 1), b = Math.min(fine.length - 1, i1 + 1);
        while (a > 0 && onRoad(fine[a])) a--;
        while (b < fine.length - 1 && onRoad(fine[b])) b++;
        const path = ringPath(R, fine[a], fine[b]);
        fine.splice(a + 1, b - a - 1, ...path);
        from = a + 1 + path.length;
      }
    }
    // near a signal, cross on its zebra: walk along the kerb to the stripes, straight over, and on
    for (let i = 1; i < fine.length - 1; i++) {
      if (!onRoad(fine[i])) continue;
      let i1 = i; while (i1 + 1 < fine.length - 1 && onRoad(fine[i1 + 1])) i1++;
      const A = fine[i - 1], B = fine[i1 + 1], M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2], cl = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
      let best = null, bd = 16;
      for (const q of zebras) {
        const nx = -q.uz, nz = q.ux, dx = M[0] - q.x, dz = M[1] - q.z;
        const along = Math.abs(dx * q.ux + dz * q.uz), across = Math.abs(dx * nx + dz * nz);
        const goesAcross = Math.abs(((B[0] - A[0]) * q.ux + (B[1] - A[1]) * q.uz) / cl) < 0.75; // this crossing is over q's road
        if (goesAcross && across < q.w / 2 + 2.5 && along < bd) { bd = along; best = q; }
      }
      if (!best || bd < 1.2) { i = i1 + 1; continue; } // no zebra here, or already on it
      const nx = -best.uz, nz = best.ux, sA = Math.sign((A[0] - best.x) * nx + (A[1] - best.z) * nz) || 1, k = best.w / 2 + 0.8;
      const A2 = [best.x + nx * sA * k, best.z + nz * sA * k], B2 = [best.x - nx * sA * k, best.z - nz * sA * k];
      fine.splice(i, i1 - i + 1, A2, B2);
      i += 2;
    }
    // round the corners (two passes of corner cutting) so people curve round them instead of pivoting,
    // but keep road crossings straight right up to the kerb: pin each end of a stretch over the road
    for (let i = fine.length - 2; i >= 0; i--) {
      const a = fine[i], b = fine[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (L < 2.5 || !onRoad([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2])) continue;
      const f = 0.5 / L;
      fine.splice(i + 1, 0, [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], [b[0] - (b[0] - a[0]) * f, b[1] - (b[1] - a[1]) * f]);
    }
    let sm = fine;
    for (let it = 0; it < 2; it++) {
      const o = [sm[0]];
      for (let i = 0; i < sm.length - 1; i++) {
        const a = sm[i], b = sm[i + 1];
        o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
      }
      o.push(sm.at(-1)); sm = o;
    }
    return sm;
  }
  const nodeInside = k => { const p = nodePos.get(k); return p && inside(p[0], p[1], 30); };
  const scoot = scooterParts(), parked = [];
  for (const { f } of signs) {
    if (Math.random() < 0.35) continue;
    const tx = -f.nz, tz = f.nx, n = 2 + Math.floor(Math.random() * 4);
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * 0.85, x = f.x + f.nx * 3.2 + tx * off, z = f.z + f.nz * 3.2 + tz * off;
      const r = nearestRoad(x, z, rd => DRIVE.has(rd.t)); if (r && r.d < r.road.w / 2 + 0.4) continue;
      if (inBuilding(x, z)) continue;
      const y = r && r.d < r.road.w / 2 + PATH_W ? KERB : 0;
      parked.push([x, y, z, Math.atan2(f.nx, f.nz) + Math.PI + (Math.random() - 0.5) * 0.25, Math.floor(Math.random() * scoot.paints.length)]);
    }
  }
  if (parked.length) {
    const o = new THREE.Object3D();
    const dark = new THREE.InstancedMesh(scoot.darkG, scoot.dark, parked.length);
    scoot.paints.forEach((m, pi) => {
      const mine = parked.filter(p => p[4] === pi); if (!mine.length) return;
      const im = new THREE.InstancedMesh(scoot.bodyG, m, mine.length);
      mine.forEach(([x, y, z, a], i) => { o.position.set(x, y, z); o.rotation.set(0, a, 0.06); o.updateMatrix(); im.setMatrixAt(i, o.matrix); });
      im.castShadow = true; grp.add(im);
    });
    parked.forEach(([x, y, z, a], i) => { o.position.set(x, y, z); o.rotation.set(0, a, 0.06); o.updateMatrix(); dark.setMatrixAt(i, o.matrix); });
    dark.castShadow = true; grp.add(dark);
  }
  /* moving traffic: each vehicle drives one stretch of road, then picks its next street at the junction */
  const MAJOR_T = new Set(['motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link']);
  // where along an edge (distance d in the direction of travel): centre point and heading
  function poseOn(e, dir, d) {
    let s = dir > 0 ? d : e.L - d, i = 0;
    s = Math.max(0, Math.min(e.L, s));
    while (i < e.segs.length - 1 && s > e.segs[i]) { s -= e.segs[i]; i++; }
    const [ax, az] = e.pts[i], [bx, bz] = e.pts[i + 1], L = e.segs[i] || 1, t = Math.min(1, s / L);
    const dx = (bx - ax) / L, dz = (bz - az) / L;
    return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, hx: dx * dir, hz: dz * dir };
  }
  const startHeading = (e, dir) => poseOn(e, dir, Math.min(4, e.L / 2));
  const endNode = v => v.dir > 0 ? v.e.b : v.e.a;
  function chooseNext(v) {
    const here = poseOn(v.e, v.dir, v.e.L - 0.5);
    const opts = (adj.get(endNode(v)) || []).filter(o => o.e !== v.e
      && (v.kind !== 'bus' || MAJOR_T.has(o.e.r.t) || o.e.r.w >= 9));
    if (!opts.length) return v.e.r.o ? null : { e: v.e, dir: -v.dir, turn: Math.PI }; // dead end: turn round
    let total = 0;
    const scored = opts.map(o => {
      const h = startHeading(o.e, o.dir);
      const turn = Math.atan2(here.hx * h.hz - here.hz * h.hx, here.hx * h.hx + here.hz * h.hz);
      const w = (Math.abs(turn) < 0.45 ? 4 : Math.abs(turn) < 2.4 ? 1.3 : 0.05) * (MAJOR_T.has(o.e.r.t) ? 2.2 : 1) * (0.6 + o.e.r.w / 12);
      total += w; return { ...o, turn, w };
    });
    let x = Math.random() * total;
    for (const o of scored) { x -= o.w; if (x <= 0) return o; }
    return scored[0];
  }
  function laneOff(r, lane) {
    if (r.o) { const lanes = Math.max(1, r.l || 2), lw = r.w / lanes; return r.w / 2 - lw * ((lane % lanes) + 0.5); }
    const lanes = Math.max(1, Math.floor((r.l || 2) / 2)), lw = r.w / 2 / lanes;
    return lw * ((lane % lanes) + 0.5); // keep left: India drives on the left
  }
  // an edge's points and segment lengths in the order it is driven
  function track(e, dir) {
    const key = dir > 0 ? '_f' : '_r';
    if (!e[key]) { const P = dir > 0 ? e.pts : [...e.pts].reverse(); e[key] = { P, S: dir > 0 ? e.segs : [...e.segs].reverse() }; }
    return e[key];
  }
  // segment k of a driven edge, as {a, h (unit heading), L, off}
  const seg = (e, dir, k, lane) => {
    const { P, S } = track(e, dir), L = S[k] || 1;
    return { a: P[k], h: [(P[k + 1][0] - P[k][0]) / L, (P[k + 1][1] - P[k][1]) / L], L, off: laneOff(e.r, lane) };
  };
  // the curve a lane takes round the corner where segment s1 meets s2: starts R before the corner, ends R after,
  // bending through the point where the two lane lines cross, so inner and outer lanes keep their own side
  function corner(s1, s2, u) {
    const V = [s1.a[0] + s1.h[0] * s1.L, s1.a[1] + s1.h[1] * s1.L];
    const R = Math.min(6, s1.L / 2, s2.L / 2);
    const n1 = [s1.h[1], -s1.h[0]], n2 = [s2.h[1], -s2.h[0]];
    const P0 = [V[0] - s1.h[0] * R + n1[0] * s1.off, V[1] - s1.h[1] * R + n1[1] * s1.off];
    const P2 = [V[0] + s2.h[0] * R + n2[0] * s2.off, V[1] + s2.h[1] * R + n2[1] * s2.off];
    // control points of a cubic curve. Where the lane lines cross between start and end, bend through that point;
    // otherwise (hairpins, turning round) leave along the road's direction and arrive along the next one's
    let C1, C2;
    const cr = s1.h[0] * s2.h[1] - s1.h[1] * s2.h[0];
    const t1 = Math.abs(cr) > 0.05 ? ((P2[0] - P0[0]) * s2.h[1] - (P2[1] - P0[1]) * s2.h[0]) / cr : -1;
    const M = [P0[0] + s1.h[0] * t1, P0[1] + s1.h[1] * t1];
    const t2 = (P2[0] - M[0]) * s2.h[0] + (P2[1] - M[1]) * s2.h[1];
    if (t1 > 0.05 && t2 > 0.05 && t1 < 3 * R && t2 < 3 * R) {
      C1 = [P0[0] + (M[0] - P0[0]) * 2 / 3, P0[1] + (M[1] - P0[1]) * 2 / 3];
      C2 = [P2[0] + (M[0] - P2[0]) * 2 / 3, P2[1] + (M[1] - P2[1]) * 2 / 3];
    } else {
      const k = Math.max(Math.hypot(P2[0] - P0[0], P2[1] - P0[1]) * 0.5, R * (s1.h[0] * s2.h[0] + s1.h[1] * s2.h[1] < -0.5 ? 1.33 : 0.8));
      C1 = [P0[0] + s1.h[0] * k, P0[1] + s1.h[1] * k]; C2 = [P2[0] - s2.h[0] * k, P2[1] - s2.h[1] * k];
    }
    const a = (1 - u) ** 3, b = 3 * u * (1 - u) ** 2, c = 3 * u * u * (1 - u), d = u ** 3;
    const hx = 3 * (1 - u) ** 2 * (C1[0] - P0[0]) + 6 * u * (1 - u) * (C2[0] - C1[0]) + 3 * u * u * (P2[0] - C2[0]);
    const hz = 3 * (1 - u) ** 2 * (C1[1] - P0[1]) + 6 * u * (1 - u) * (C2[1] - C1[1]) + 3 * u * u * (P2[1] - C2[1]);
    const hl = Math.hypot(hx, hz) || 1;
    return { x: a * P0[0] + b * C1[0] + c * C2[0] + d * P2[0], z: a * P0[1] + b * C1[1] + c * C2[1] + d * P2[1], hx: hx / hl, hz: hz / hl, R };
  }
  // where a vehicle is in its lane. One lane line runs through the last street, this one and the next, each
  // corner joined where the lane lines meet (so lanes keep their spacing), and it is then smoothed over a few metres,
  // so a 2 m stub in the map can't make a car snap round
  function laneLine(v) {
    const key = v.e.id + ':' + v.dir + ':' + v.lane + ':' + (v.prev ? v.prev.e.id + ':' + v.prev.dir : '') + ':' + (v.next ? v.next.e.id + ':' + v.next.dir : '');
    if (v._ll && v._ll.key === key) return v._ll;
    const segs = [];
    const add = (e, dir, from, to) => { for (let k = from; k < to; k++) segs.push(seg(e, dir, k, v.lane)); };
    if (v.prev) { const n = track(v.prev.e, v.prev.dir).S.length; let k = n, got = 0; while (k > 0 && got < 10) { k--; got += track(v.prev.e, v.prev.dir).S[k]; } add(v.prev.e, v.prev.dir, k, n); }
    const before = segs.reduce((t, g) => t + g.L, 0);
    add(v.e, v.dir, 0, track(v.e, v.dir).S.length);
    if (v.next) { const S = track(v.next.e, v.next.dir).S; let k = 0, got = 0; while (k < S.length && got < 10) { got += S[k]; k++; } add(v.next.e, v.next.dir, 0, k); }
    const P = [], C = [];
    let cum = -before;
    const off = (g, end) => { const x = end ? g.a[0] + g.h[0] * g.L : g.a[0], z = end ? g.a[1] + g.h[1] * g.L : g.a[1]; return [x + g.h[1] * g.off, z - g.h[0] * g.off]; };
    P.push(off(segs[0], false)); C.push(cum);
    for (let i = 0; i < segs.length; i++) {
      const g = segs[i], n = segs[i + 1]; cum += g.L;
      if (!n) { P.push(off(g, true)); C.push(cum); break; }
      const dot = g.h[0] * n.h[0] + g.h[1] * n.h[1];
      if (dot < -0.5) { // hairpin or turning round: sweep a loop instead of a corner point
        const R = Math.min(6, g.L / 2, n.L / 2);
        for (let q = 0; q <= 6; q++) { const c = corner(g, n, q / 6); P.push([c.x, c.z]); C.push(cum - R + (2 * R * q) / 6); }
        continue;
      }
      // pin the lane line where it really is a few metres either side, so the corner only bends those few metres
      const pre = Math.min(6, g.L / 2), post = Math.min(6, n.L / 2);
      const A = off(g, true), B = off(n, false), cr = g.h[0] * n.h[1] - g.h[1] * n.h[0];
      P.push([A[0] - g.h[0] * pre, A[1] - g.h[1] * pre]); C.push(cum - pre);
      let M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2];
      if (Math.abs(cr) > 0.02) { // where the two lane lines meet
        const t = ((B[0] - A[0]) * n.h[1] - (B[1] - A[1]) * n.h[0]) / cr, X = [A[0] + g.h[0] * t, A[1] + g.h[1] * t];
        const t2 = (B[0] - X[0]) * n.h[0] + (B[1] - X[1]) * n.h[1];
        // only if it lies within the pinned few metres; nearly straight joins between lanes of different widths
        // cross far away, and there the line simply bridges the step
        if (t > -pre * 0.9 && t < post * 0.9 && t2 > -post * 0.9 && t2 < pre * 0.9) M = X;
      }
      P.push(M); C.push(cum); // pass the corner point at the corner: inside lanes, being shorter, just go a little slower
      P.push([B[0] + n.h[0] * post, B[1] + n.h[1] * post]); C.push(cum + post);
    }
    return (v._ll = { key, P, C });
  }
  function lineAt(ll, s) {
    const { P, C } = ll, n = C.length;
    if (s <= C[0]) { const d = Math.hypot(P[1][0] - P[0][0], P[1][1] - P[0][1]) || 1, k = (s - C[0]) / Math.max(1e-6, C[1] - C[0]); return [P[0][0] + (P[1][0] - P[0][0]) * k, P[0][1] + (P[1][1] - P[0][1]) * k]; }
    if (s >= C[n - 1]) { const k = (s - C[n - 2]) / Math.max(1e-6, C[n - 1] - C[n - 2]); return [P[n - 2][0] + (P[n - 1][0] - P[n - 2][0]) * k, P[n - 2][1] + (P[n - 1][1] - P[n - 2][1]) * k]; }
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (C[m] <= s) lo = m; else hi = m; }
    const k = (s - C[lo]) / Math.max(1e-6, C[hi] - C[lo]);
    return [P[lo][0] + (P[hi][0] - P[lo][0]) * k, P[lo][1] + (P[hi][1] - P[lo][1]) * k];
  }
  function lanePose(v) {
    const ll = laneLine(v), s = Math.max(0, Math.min(v.e.L, v.d));
    const a = lineAt(ll, s - 3), b = lineAt(ll, s - 1.5), c = lineAt(ll, s), d = lineAt(ll, s + 1.5), e = lineAt(ll, s + 3);
    let hx = e[0] - a[0], hz = e[1] - a[1]; const hl = Math.hypot(hx, hz);
    if (hl < 1e-3) { const g = poseOn(v.e, v.dir, s); hx = g.hx; hz = g.hz; } else { hx /= hl; hz /= hl; }
    return { x: (a[0] + 2 * b[0] + 3 * c[0] + 2 * d[0] + e[0]) / 9, z: (a[1] + 2 * b[1] + 3 * c[1] + 2 * d[1] + e[1]) / 9, hx, hz };
  }
  function place(v, dt) {
    const p = lanePose(v);
    v.x = p.x; v.z = p.z; v.hx = p.hx; v.hz = p.hz;
    v.g.position.set(v.x, 0, v.z);
    const yaw = Math.atan2(p.hx, p.hz);
    if (!dt) { v.g.rotation.y = yaw; return; }
    let dy = yaw - v.g.rotation.y; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    v.g.rotation.y += dy * Math.min(1, dt * 12); // the path is smooth now; this only softens the odd snap
  }
  const spawnEdges = edges.filter(e => inside(e.pts[0][0], e.pts[0][1], 0) && inside(e.pts.at(-1)[0], e.pts.at(-1)[1], 0) && e.L > 12);
  const spawnWeight = e => e.L * (MAJOR_T.has(e.r.t) ? 3 : 1);
  const spawnTotal = spawnEdges.reduce((n, e) => n + spawnWeight(e), 0);
  function spawnOn(v, i) {
    let x = hash(i * 7.31 + 0.5) * spawnTotal, e = spawnEdges[0];
    for (const c of spawnEdges) { x -= spawnWeight(c); if (x <= 0) { e = c; break; } }
    v.e = e; v.dir = e.r.o ? 1 : (hash(i * 3.7) < 0.5 ? 1 : -1); v.d = hash(i * 1.9) * e.L; v.next = null; v.prev = null; v.decided = false; v.speed = 0; v.held = 0;
  }
  const vehicles = [];
  const nVeh = spawnEdges.length ? Math.min(60, Math.round(spawnEdges.length / 3) + 10) : 0;
  for (let i = 0; i < nVeh; i++) {
    const kind = i % 9 === 0 ? 'bus' : i % 3 === 0 ? 'auto' : 'car';
    const m = kind === 'bus' ? makeBus() : kind === 'auto' ? makeAuto() : makeCar(i + 1);
    m.g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    grp.add(m.g);
    const v = { ...m, kind, lane: i, max: kind === 'bus' ? 7 : kind === 'auto' ? 8 : 9 + hash(i) * 4 };
    spawnOn(v, i);
    if (kind === 'bus' && !MAJOR_T.has(v.e.r.t)) { const major = spawnEdges.find((e, k) => MAJOR_T.has(e.r.t) && k >= i % 7); if (major) { v.e = major; v.dir = 1; v.d = 0; } }
    place(v, 0);
    vehicles.push(v);
  }

  let lastT = 0;
  const signalled = junctions.filter(j => j.used);
  /** The signalled junction a crossing at (x, z) belongs to, if any. */
  function signalAt(x, z) { let best = null, bd = 24; for (const j of signalled) { const d = Math.hypot(j.x - x, j.z - z); if (d < bd) { bd = d; best = j; } } return best; }
  /** Walking across in direction (cx, cz): can you go, and for how many more seconds? */
  function walkSignal(cx, cz) {
    const axis = Math.abs(cz) > 0.7 ? 'ew' : 'ns'; // the road you cross runs at right angles to you; drivers on it judge by the same rule
    const s = (lastT + (axis === 'ew' ? CYCLE / 2 : 0)) % CYCLE;
    return s >= 17 ? { walk: true, left: CYCLE - s } : { walk: false, left: 0, wait: 17 - s };
  }
  function update(dt, t, peds = []) {
    lastT = t;
    for (const ax of ['ns', 'ew']) {
      const ph = walkSignal(ax === 'ew' ? 0 : 1, ax === 'ew' ? 1 : 0); // a crossing over a road whose traffic runs on this axis
      const flashing = ph.walk && ph.left < 5, on = ph.walk && (!flashing || t % 0.8 < 0.45);
      pedMats[ax].green.color.copy(on ? LIT : DIM);
      pedMats[ax].red.color.copy(ph.walk ? DIM : LIT);
    }
    // lights
    for (const ax of ['ns', 'ew']) {
      const ph = phase(ax, t);
      for (const c of ['r', 'a', 'g']) signalMats[ax][c].emissiveIntensity = ph === c ? 2.2 : 0.04;
    }
    dt = Math.min(dt, 0.1);
    for (const v of vehicles) {
      const roadMax = v.max * (MAJOR_T.has(v.e.r.t) || v.e.r.w >= 9 ? 1 : 0.65); // crawl down the side lanes
      let target = roadMax;
      const left = v.e.L - v.d;
      // decide the next street early, and slow down for a turn
      if (left < 18 && !v.decided) { v.next = chooseNext(v); v.decided = true; }
      if (v.next && left < 16) { const sharp = Math.abs(v.next.turn); if (sharp > 0.45) target = Math.min(target, sharp > 2.4 ? 2 : 3.5 + left * 0.35); }
      // signals: only the junction this stretch leads into, judged by the way we drove up to it
      const zz = zebraIn.get(v.e.id + ':' + v.dir) || (v.next && left < 30 ? zebraIn.get(v.next.e.id + ':' + v.next.dir) : null);
      if (!zz) v.clearedZ = null; // through the junction: ready for the next one
      if (zz && zz !== v.clearedZ) {
        const ahead = (zz.x - v.x) * v.hx + (zz.z - v.z) * v.hz, line = ZEBRA / 2 + 2 + v.len / 2; // middle of the vehicle when its front is at the stop line (with room to brake into)
        const green = phase(zz.axis, t) === 'g';
        const freeLeft = zebraIn.get(v.e.id + ':' + v.dir) === zz && v.next && v.next.turn < -0.45; // left turns go on red
        if (ahead < -ZEBRA) v.clearedZ = zz;                                   // past it
        else if (freeLeft || (ahead < line - 0.5 && (green || v.speed > 4))) v.clearedZ = zz; // over the line on green, or too late to stop on amber
        else if (!green && ahead > 0) target = Math.min(target, Math.max(0, (ahead - line) * 0.9)); // wait behind the stop line, off the zebra
      }
      const j0 = !zz && left < 40 ? nodeJ.get(endNode(v)) : null, j = j0 && !j0.grouped ? j0 : null; // a big junction's own zebras have stopped them already
      if (j !== v.cleared) v.cleared = null;
      if (j && j !== v.cleared) {
        const app = poseOn(v.e, v.dir, v.e.L - 0.5);
        const ahead = (j.x - v.x) * app.hx + (j.z - v.z) * app.hz;
        const freeLeft = v.next && v.next.turn < -0.45; // left turns go on red, as at most Bengaluru junctions
        const green = phase(Math.abs(app.hx) > 0.7 ? 'ew' : 'ns', t) === 'g';
        if (freeLeft) v.cleared = j;                                      // turning left: carry on
        const line = crossAt(v.e.r.w) + ZEBRA / 2 + 1.2 + v.len / 2;        // where this vehicle's middle is when its front is at the stop line
        if (ahead < line - 0.5 && (green || v.speed > 4)) v.cleared = j;     // over the line on green, or too late to stop on amber
        else if (!green) target = Math.min(target, Math.max(0, (ahead - line) * 0.9)); // wait behind the stop line, off the zebra
      }
      // give way: don't drive into a junction while someone is crossing it
      let yielding = false;
      const box = left < 30 ? boxes.get(endNode(v)) : null;
      if (box) {
        const app = poseOn(v.e, v.dir, v.e.L - 0.5);
        const ahead = (box.x - v.x) * app.hx + (box.z - v.z) * app.hz;
        const rightTurn = v.next && v.next.turn > 0.45; // across oncoming traffic (India drives on the left)
        // still outside the box (inside it we always keep going); after 6 s of giving way, edge out anyway
        if (ahead > box.R - 0.5 && !(v.held > 6)) {
          for (const o of vehicles) {
            if (o === v || o.e === v.e || o.speed < 0.3 && Math.hypot(o.x - box.x, o.z - box.z) > box.R) continue; // our own stretch is the queue, not cross traffic
            const dx = o.x - box.x, dz = o.z - box.z, dist = Math.hypot(dx, dz);
            const dot = o.hx * app.hx + o.hz * app.hz;
            const crossing = Math.abs(dot) < 0.6 && dist < box.R;
            // oncoming and heading into the box, not turning across us themselves
            const oncoming = rightTurn && dot < -0.6 && dist < box.R + 16 && o.speed > 1 && !(o.next && o.next.turn > 0.45)
              && (dx * o.hx + dz * o.hz) < box.R * 0.3; // not yet past the middle
            // two arriving together from crossing streets: whoever is nearer goes first (ties: the older vehicle)
            let first = false;
            if (!crossing && Math.abs(dot) < 0.6 && o.speed > 1.5 && ahead - box.R < 8 && boxes.get(endNode(o)) === box) {
              const oa = poseOn(o.e, o.dir, o.e.L - 0.5), oAhead = (box.x - o.x) * oa.hx + (box.z - o.z) * oa.hz;
              first = oAhead > box.R - 0.5 && (oAhead < ahead - 0.3 || (Math.abs(oAhead - ahead) <= 0.3 && o.lane < v.lane));
            }
            if (crossing || oncoming || first) { yielding = true; target = Math.min(target, Math.max(0, (ahead - v.len / 2 - box.R - 0.3) * 0.9)); break; } // wait with the front bumper outside the box (off the zebra)
          }
        }
      }
      // keep a gap to whoever is in front, on this stretch or just round the corner
      for (const o of vehicles) {
        if (o === v) continue;
        let gap = -1;
        if (o.e === v.e && o.dir === v.dir) gap = o.d - v.d;
        else if (v.next && o.e === v.next.e && o.dir === v.next.dir) gap = left + o.d;
        else continue;
        const per = v.e.r.o ? Math.max(1, v.e.r.l || 2) : Math.max(1, Math.floor((v.e.r.l || 2) / 2));
        if (per > 1 && o.lane % per !== v.lane % per) continue; // different lane: overtake freely
        if (gap > 0 && gap < 16) target = Math.min(target, Math.max(0, (gap - (o.len + v.len) / 2 - 1.5) * 1.2));
      }
      // someone on foot in the road ahead: slow down and stop short of them, however long they take
      for (const q of peds) {
        const dx = q.x - v.x, dz = q.z - v.z, ahead = dx * v.hx + dz * v.hz;
        if (ahead < 0 || ahead > 28) continue;
        if (Math.abs(dx * v.hz - dz * v.hx) > 2.3) continue; // not in this vehicle's path
        target = Math.min(target, Math.max(0, (ahead - v.len / 2 - 2.2) * 0.8));
      }
      // a zebra on the way with anyone on it, anywhere across: wait short of it, green or not (turning in, too)
      if (peds.length) for (const zb of zebras) {
        if (Math.hypot(zb.x - v.x, zb.z - v.z) > 26) continue;
        const someone = peds.some(q => { const ex = q.x - zb.x, ez = q.z - zb.z; return Math.abs(ex * zb.ux + ez * zb.uz) < ZEBRA / 2 + 0.8 && Math.abs(ex * zb.uz - ez * zb.ux) < zb.w / 2 + 0.4; });
        if (!someone) continue;
        // where this vehicle's path (straight on, or bending into its turn) first touches the stripes
        const inStripes = (x, z) => { const ex = x - zb.x, ez = z - zb.z; return Math.abs(ex * zb.ux + ez * zb.uz) < ZEBRA / 2 + 0.3 && Math.abs(ex * zb.uz - ez * zb.ux) < zb.w / 2; };
        if (inStripes(v.x + v.hx * v.len / 2, v.z + v.hz * v.len / 2)) continue; // already on it: the check for people right ahead covers that
        const turn = v.next ? v.next.turn : 0;
        let hx = v.hx, hz = v.hz, x = v.x, z = v.z;
        for (let d = 1; d <= 18; d++) {
          if (d > left - 4 && turn) { const a = turn * 0.12, c = Math.cos(a), s2 = Math.sin(a); [hx, hz] = [hx * c - hz * s2, hx * s2 + hz * c]; }
          x += hx; z += hz;
          if (d >= v.len / 2 && inStripes(x, z)) { target = Math.min(target, Math.max(0, (d - v.len / 2 - 1) * 0.9)); break; }
        }
      }
      v.held = v.held > 6 ? v.held : yielding && v.speed < 0.5 ? (v.held || 0) + dt : 0; // once it goes, it keeps going
      v.speed += (target - v.speed) * Math.min(1, dt * (target < v.speed ? 3 : 1.2));
      v.d += v.speed * dt;
      if (v.d >= v.e.L && !nodeInside(endNode(v))) { spawnOn(v, Math.random() * 1000); place(v, 0); continue; } // drove off the map into the haze: come back in elsewhere
      if (v.d >= v.e.L) {
        const n = v.next ?? chooseNext(v);
        if (n) { v.d -= v.e.L; v.prev = { e: v.e, dir: v.dir }; v.e = n.e; v.dir = n.dir; v.held = 0; }
        else spawnOn(v, Math.random() * 1000); // a one-way leading off the map: come back in somewhere else
        v.next = null; v.decided = false;
        if (v.d > v.e.L) v.d = 0;
      }
      place(v, dt);
    }
  }
  console.info(`[galli] street: ${parked.length} parked scooters, ${pathPieces} footpath pieces, ${junctions.length} signalled junctions, ${lampSpots.length} lamps, ${signs.length} signboards, ${cafeSpots.size} cafés, ${tapris.length} chai stalls, ${vehicles.length} vehicles`);
  return { update, walkRoute, signalAt, zebraAt, onStripes, onMedian, setNight, placeCafeLights, lightRoom, walkSignal, pedLights, pedMats, zebras, cafeSpots, vehicles, junctions, boxes, kerb: KERB, pathW: PATH_W };
}
