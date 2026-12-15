// Realistic people: Microsoft Rocketbox avatars (MIT licence), animated with Rocketbox motion capture.
// Each avatar loads once; every person on the map is a cheap clone sharing its mesh and textures.
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

export const AVATARS = {
  f1: { g: 'f', h: 1.64, label: 'Casual, pink jacket' }, f2: { g: 'f', h: 1.62, label: 'Brown top, jeans' },
  f3: { g: 'f', h: 1.63, label: 'Dress and boots' }, f4: { g: 'f', h: 1.60, label: 'Hoodie and shorts' },
  f5: { g: 'f', h: 1.66, label: 'Office suit' },
  m1: { g: 'm', h: 1.75, label: 'Hoodie' }, m2: { g: 'm', h: 1.76, label: 'Red tee' },
  m3: { g: 'm', h: 1.74, label: 'Black tee' }, m4: { g: 'm', h: 1.77, label: 'Track jacket' },
  m5: { g: 'm', h: 1.78, label: 'Office suit' },
  // added so a Bengaluru café crowd looks like Bengaluru
  f6: { g: 'f', h: 1.58, label: 'Purple top' }, f7: { g: 'f', h: 1.60, label: 'Grey tee' },
  f8: { g: 'f', h: 1.59, label: 'Curly hair, print top' }, f9: { g: 'f', h: 1.62, label: 'Blazer' },
  f10: { g: 'f', h: 1.58, label: 'Hijab' },
  m6: { g: 'm', h: 1.72, label: 'White kurta' }, m7: { g: 'm', h: 1.74, label: 'White shirt' },
  m8: { g: 'm', h: 1.71, label: 'Striped polo' }, m9: { g: 'm', h: 1.73, label: 'Shirt and jacket' },
  m10: { g: 'm', h: 1.72, label: 'Brown hoodie' }, m11: { g: 'm', h: 1.70, label: 'Curly hair, hoodie' },
  m12: { g: 'm', h: 1.74, label: 'Checked shirt' }
};
/** Who to put in a crowd: mostly the people who look like they live here. */
export const LOCALS = { f: ['f6', 'f7', 'f8', 'f9', 'f10', 'f4', 'f2'], m: ['m6', 'm7', 'm8', 'm9', 'm10', 'm11', 'm12', 'm1', 'm5'] };
export const thumbUrl = id => `humans/${id}/thumb.png`;

// FBX files point at the original 4K .tga textures, which we don't ship. Hand the loader a blank
// texture instead (no network request) and put our shrunk textures on afterwards.
const manager = new THREE.LoadingManager();
manager.addHandler(/\.tga$/i, { load: () => new THREE.Texture(), setPath() { return this; }, setCrossOrigin() { return this; } });
const fbx = new FBXLoader(manager);
const texLoader = new THREE.TextureLoader();
const tex = (url, srgb = true) => { const t = texLoader.load(url); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

const models = new Map(), clipSets = new Map();

/* ---- how each part of a person catches the light ----
   The avatars ship with a colour texture only, so we work out the rest from it: skin has a soft sheen,
   eye whites and teeth are wet and glossy, hair a little shiny, cloth matt. The colour texture also
   serves as a fine bump map, so seams, folds and creases catch the light. */
const isSkinPx = (r, g, b) => r > 80 && r > g && g > b && r - b > 28 && r - g > 8 && r - g < 90;
/** Rocketbox's specular map, turned into the roughness three.js wants: shiny where it says shiny.
 *  Skin and eyes keep the floor/ceiling worked out from the colour texture, so faces never go plasticky. */
function roughnessFromSpec(specUrl, colorUrl, head) {
  const t = new THREE.Texture(); t.flipY = true; t.anisotropy = 4;
  const sp = new Image(), co = new Image(); let n = 0;
  const done = () => {
    if (++n < 2) return;
    const W = 512, H = 512, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(co, 0, 0, W, H); const col = g.getImageData(0, 0, W, H).data;
    g.drawImage(sp, 0, 0, W, H); const d = g.getImageData(0, 0, W, H), px = d.data;
    for (let i = 0; i < px.length; i += 4) {
      const s = (px[i] + px[i + 1] + px[i + 2]) / 765, r = col[i], gg = col[i + 1], b = col[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      let v = 0.95 - s * 0.85;
      if (head && mx > 200 && mx - mn < 30) v = Math.min(v, 0.2);              // eye whites, teeth: wet
      else if (isSkinPx(r, gg, b)) v = Math.max(0.38, Math.min(0.62, v));      // skin: soft sheen, never glassy
      px[i] = px[i + 1] = px[i + 2] = Math.max(0.12, Math.min(1, v)) * 255; px[i + 3] = 255;
    }
    g.putImageData(d, 0, 0); t.image = c; t.needsUpdate = true;
  };
  sp.onload = co.onload = done;
  sp.onerror = () => { t.image = null; }; // no specular map: stays matt via the material's own roughness
  sp.src = specUrl; co.src = colorUrl;
  return t;
}
function roughnessFrom(url, head) {
  const t = new THREE.Texture(); t.flipY = true; t.anisotropy = 4;
  const img = new Image();
  img.onload = () => {
    const W = Math.min(512, img.width), H = Math.min(512, img.height), c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0, W, H);
    const d = g.getImageData(0, 0, W, H), px = d.data;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i], gg = px[i + 1], b = px[i + 2], mx = Math.max(r, gg, b), mn = Math.min(r, gg, b);
      let v;
      if (head && mx > 200 && mx - mn < 30) v = 0.18;                      // eye whites, teeth
      else if (isSkinPx(r, gg, b)) v = head ? 0.5 : 0.55;                   // skin
      else if (head && mx < 70) v = 0.5;                                     // hair, brows
      else v = head ? 0.62 : 0.9;                                            // cloth
      px[i] = px[i + 1] = px[i + 2] = v * 255; px[i + 3] = 255;
    }
    g.putImageData(d, 0, 0); t.image = c; t.needsUpdate = true;
  };
  img.src = url;
  return t;
}
const SKIN_SHEEN = new THREE.Color('#ffb59c');
const NORMAL_SCALE = new THREE.Vector2(0.45, 0.45); // a light touch: enough for folds and features, not noisy under cel shading
// cel shading in four soft bands, so people look painted like the rest of the city
const TOON_RAMP = (() => {
  const t = new THREE.DataTexture(new Uint8Array([120, 120, 120, 255, 175, 175, 175, 255, 225, 225, 225, 255, 255, 255, 255, 255]), 4, 1, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t;
})();
// a soft dark patch on the ground under each person, so nobody floats
const CONTACT_MAT = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -2, map: (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(0,0,0,.75)'); r.addColorStop(0.5, 'rgba(0,0,0,.35)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
})() });
const CONTACT_GEO = new THREE.PlaneGeometry(0.75, 0.75).rotateX(-Math.PI / 2);

function loadModel(id) {
  if (models.has(id)) return models.get(id);
  const p = fbx.loadAsync(`humans/${id}/model.fbx`).then(obj => {
    // the files carry their own ambient light: drop it, or every person on screen brightens the whole scene (and night never gets dark)
    const lights = []; obj.traverse(c => { if (c.isLight) lights.push(c); }); lights.forEach(l => l.removeFromParent());
    const body = tex(`humans/${id}/body.jpg`), head = tex(`humans/${id}/head.jpg`);
    // Rocketbox's own detail maps: surface normals (pores, wrinkles, weave, folds) and shininess
    const bodyN = tex(`humans/${id}/body_n.jpg`, false), headN = tex(`humans/${id}/head_n.jpg`, false);
    let o; const opac = () => (o ||= tex(`humans/${id}/opacity.png`)); // only some avatars have hair cards
    const mats = new Map();
    const swap = m => {
      if (mats.has(m)) return mats.get(m);
      const n = (m.name || '').toLowerCase();
      let out;
      // physically based, so people pick up the same sky light and reflections as the street
      // hair cards: soft edges (alpha to coverage blends the strands with the multisampled edge) and a little shine
      if (/opacity|hair|lash|brow/.test(n)) out = new THREE.MeshToonMaterial({ map: opac(), gradientMap: TOON_RAMP, alphaTest: 0.3, alphaToCoverage: true, side: THREE.DoubleSide });
      else if (/head|face|eye|teeth|tongue/.test(n)) out = new THREE.MeshToonMaterial({ map: head, gradientMap: TOON_RAMP, normalMap: headN, normalScale: NORMAL_SCALE });
      else { out = new THREE.MeshToonMaterial({ map: body, gradientMap: TOON_RAMP, normalMap: bodyN, normalScale: NORMAL_SCALE }); out.userData.body = true; }
      out.name = m.name; mats.set(m, out); return out;
    };
    obj.traverse(o => {
      if (!o.isMesh) return;
      o.material = Array.isArray(o.material) ? o.material.map(swap) : swap(o.material);
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
    });
    // real-world height
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj, true), size = box.getSize(new THREE.Vector3());
    obj.userData.unit = AVATARS[id].h / size.y;
    obj.userData.floor = box.min.y;
    return obj;
  });
  models.set(id, p);
  p.catch(() => models.delete(id));
  return p;
}

// Animation clips per body type (f/m). Walk and run come with the hips moving forward; we take
// that forward travel out (the game moves the person) and remember its speed to sync the feet.
function loadClips(g) {
  if (clipSets.has(g)) return clipSets.get(g);
  const names = ['idle', 'walk', 'run', 'wave', 'talk', 'look'];
  const p = Promise.all(names.map(n => fbx.loadAsync(`humans/anims/${g}_${n}.fbx`).then(o => {
    const clip = o.animations[0]; clip.name = n;
    clip.tracks = clip.tracks.filter(t => !t.name.startsWith('MotionExtractionHelper'));
    let speed = 0;
    const root = clip.tracks.find(t => t.name.endsWith('.position') && /bip01(\.|$)|hips|pelvis/i.test(t.name.split('.')[0])) || clip.tracks.find(t => t.name.endsWith('.position'));
    if (root) {
      const v = root.values, k = v.length / 3;
      // which axis travels the most from first to last frame = forward
      const net = [0, 1, 2].map(a => Math.abs(v[(k - 1) * 3 + a] - v[a]));
      const fwd = net.indexOf(Math.max(...net));
      if (n === 'walk' || n === 'run') {
        speed = net[fwd] / clip.duration; // in model units per second
        for (let i = 0; i < k; i++) v[i * 3 + fwd] = v[fwd];
      }
    }
    clip.userData = { speed };
    return clip;
  }))).then(list => Object.fromEntries(list.map(c => [c.name, c])));
  clipSets.set(g, p);
  p.catch(() => clipSets.delete(g));
  return p;
}

/* ---------- outfits: the same avatar in different clothes ----------
   Rocketbox body textures put trousers in the top corners, the top garment down the middle,
   and sleeves at the sides. We repaint those areas (skipping skin) so two people sharing a
   model don't look like twins. Look 0 is the original outfit. */
const TOPS = ['#F2F0EA', '#7FA7D1', '#7B1E2B', '#5F6B3A', '#D9A33A', '#1E2B4A', '#1C1C1E', '#9EA3A8', '#1F7A73', '#E8B9A0', '#A23B3B', '#3F5E8C', '#C8C2B0', '#4B3A5E'];
const PANTS = [null, '#1C1C1E', '#B49B73', '#5A5E63', '#25324B', '#3B4A63'];
export const LOOKS = 24;
const outfitCache = new Map();
function isSkin(r, g, b) { return r > 80 && r > g && g > b && r - b > 28 && r - g > 8 && r - g < 90; }
function outfitTexture(id, look) {
  const key = id + ':' + look;
  if (outfitCache.has(key)) return outfitCache.get(key);
  const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; t.flipY = true;
  const img = new Image();
  img.onload = () => {
    const W = img.width, H = img.height, c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, W, H), px = d.data;
    const top = new THREE.Color(TOPS[look % TOPS.length]), pantsHex = PANTS[Math.floor(look / TOPS.length * 7) % PANTS.length];
    const pants = pantsHex && new THREE.Color(pantsHex);
    const tint = (i, col, gain) => {
      const L = (0.3 * px[i] + 0.59 * px[i + 1] + 0.11 * px[i + 2]) / 255;
      const k = Math.min(1.35, 0.35 + L * gain); // keep folds and seams, swap the dye
      px[i] = Math.min(255, col.r * 255 * k); px[i + 1] = Math.min(255, col.g * 255 * k); px[i + 2] = Math.min(255, col.b * 255 * k);
    };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4, u = x / W, v = y / H, r = px[i], gg = px[i + 1], b = px[i + 2];
      if (r + gg + b < 30 || isSkin(r, gg, b)) continue; // background and skin stay
      const centre = u > 0.31 && u < 0.69 && v < 0.95, sleeves = (u < 0.31 || u > 0.69) && v > 0.42 && v < 0.84, legs = (u < 0.31 || u > 0.69) && v < 0.42;
      if (centre || sleeves) tint(i, top, 1.25); else if (legs && pants) tint(i, pants, 1.5);
    }
    g.putImageData(d, 0, 0); t.image = c; t.needsUpdate = true;
  };
  img.src = `humans/${id}/body.jpg`;
  outfitCache.set(key, t);
  return t;
}
const outfitMats = new Map();
function outfitMaterial(id, look, base) {
  const key = id + ':' + look;
  if (!outfitMats.has(key)) { const m = base.clone(); m.map = outfitTexture(id, look); outfitMats.set(key, m); }
  return outfitMats.get(key);
}

export function preload(ids) { ids.forEach(id => { loadModel(id); loadClips(AVATARS[id].g); }); }

/* ---- phones: held in the right hand in front of the chest, screen towards the face; lit up after dark ---- */
const PHONE_BODY = new THREE.MeshStandardMaterial({ color: '#1a1b1e', roughness: 0.35, metalness: 0.4 });
const PHONE_SCREEN = new THREE.MeshBasicMaterial({ color: new THREE.Color('#4a5866'), toneMapped: false });
const PHONE_GLOW = new THREE.SpriteMaterial({ map: (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(220,235,255,1)'); r.addColorStop(0.15, 'rgba(200,220,255,.5)'), r.addColorStop(0.45, 'rgba(190,210,255,.12)'); r.addColorStop(1, 'rgba(200,220,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
const SCREEN_DAY = new THREE.Color('#4a5866'), SCREEN_NIGHT = new THREE.Color('#e4eeff').multiplyScalar(1.6);
/** 0 in daylight .. 1 at night: phone screens glow, and light a little round them. */
export function setPhoneNight(k) { PHONE_SCREEN.color.copy(SCREEN_DAY).lerp(SCREEN_NIGHT, k); PHONE_GLOW.opacity = 0.3 * k; PHONE_GLOW.visible = k > 0.01; }
function makePhone() {
  const g = new THREE.Group();
  g.add(new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.15, 0.009), PHONE_BODY));
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.064, 0.138), PHONE_SCREEN); scr.position.z = 0.0047; g.add(scr);
  const glow = new THREE.Sprite(PHONE_GLOW); glow.scale.setScalar(0.32); glow.position.z = 0.05; glow.renderOrder = 4; g.add(glow);
  g.visible = false;
  return g;
}

export async function createHuman(id, look = 0) {
  if (!AVATARS[id]) id = 'm1';
  let model, clips;
  for (let attempt = 0; ; attempt++) {
    try { [model, clips] = await Promise.all([loadModel(id), loadClips(AVATARS[id].g)]); break; }
    catch (e) { if (attempt >= 2) throw e; await new Promise(r => setTimeout(r, 800 * (attempt + 1))); }
  }
  const body = SkeletonUtils.clone(model);
  if (look > 0 && !['f5', 'm5', 'm6', 'f9', 'f10'].includes(id)) body.traverse(o => { // office suits stay as they are
    if (!o.isMesh) return;
    const sw = m => m.userData.body ? outfitMaterial(id, look, m) : m;
    o.material = Array.isArray(o.material) ? o.material.map(sw) : sw(o.material);
  });
  // people aren't all the avatar's height: a few centimetres either way
  const u = model.userData.unit * (0.95 + Math.random() * 0.1);
  body.scale.setScalar(model.scale.x * u);
  body.position.y = -model.userData.floor * u;
  const root = new THREE.Group(); root.add(body);
  const contact = new THREE.Mesh(CONTACT_GEO, CONTACT_MAT); contact.position.y = 0.012; contact.renderOrder = 1; root.add(contact);
  const mixer = new THREE.AnimationMixer(body);
  const act = {};
  for (const [n, c] of Object.entries(clips)) {
    const a = mixer.clipAction(c);
    if (n === 'wave' || n === 'talk') { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = false; }
    act[n] = a;
  }
  for (const n of ['idle', 'walk', 'run']) { act[n].play(); act[n].setEffectiveWeight(n === 'idle' ? 1 : 0); }
  // stagger so a crowd doesn't breathe in sync
  mixer.setTime(Math.random() * 5);
  const walkSpeed = (clips.walk.userData.speed || 140) * body.scale.x; // metres per second at 1×
  const runSpeed = (clips.run.userData.speed || 380) * body.scale.x;
  let gesture = null;
  // sitting: there's no sitting clip, so the legs are posed on top of whatever the body is doing
  const bone = n => { let b = null; body.traverse(o => { if (!b && o.isBone && o.name === n) b = o; }); return b; };
  const legs = ['L', 'R'].map(sd => ({ thigh: bone(`Bip01_${sd}_Thigh`), calf: bone(`Bip01_${sd}_Calf`), foot: bone(`Bip01_${sd}_Foot`), side: sd === 'L' ? 1 : -1 }))
    .filter(l => l.thigh && l.calf && l.foot);
  const baseY = body.position.y;
  const spine = bone('Bip01_Spine');
  let sitW = 0, lean = 0, seatH = 0.46, hipH = null;
  const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _w = new THREE.Vector3(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion(), _bq = new THREE.Quaternion(), _rq = new THREE.Quaternion();
  // turn bone so the direction from it to its child points along want (world space), by amount w
  function aim(b, child, want, w) {
    b.getWorldPosition(_a); child.getWorldPosition(_b);
    _d.subVectors(_b, _a).normalize();
    _q.setFromUnitVectors(_d, want);
    if (w < 1) _q.slerp(_rq.identity(), 1 - w);
    b.getWorldQuaternion(_bq); b.parent.getWorldQuaternion(_pq);
    b.quaternion.copy(_pq.invert().multiply(_q.multiply(_bq)));
    b.updateMatrixWorld(true);
  }
  function poseSit(w) {
    root.updateMatrixWorld(true);
    if (hipH === null && legs.length) { legs[0].thigh.getWorldPosition(_a); root.getWorldPosition(_b); hipH = _a.y - _b.y; }
    root.getWorldQuaternion(_rq);
    const fwd = _w.set(0, 0, 1).applyQuaternion(_rq);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(_rq);
    for (const l of legs) {
      const thighDir = fwd.clone().multiplyScalar(0.97).addScaledVector(right, 0.12 * l.side).add(new THREE.Vector3(0, -0.12, 0)).normalize();
      aim(l.thigh, l.calf, thighDir, w);
      aim(l.calf, l.foot, new THREE.Vector3(0, -1, 0).addScaledVector(fwd, 0.18).normalize(), w);
    }
    // lean the upper body forward (people do, getting up and sitting down)
    if (spine && Math.abs(lean) > 0.001) {
      _q.setFromAxisAngle(right, lean);
      spine.getWorldQuaternion(_bq); spine.parent.getWorldQuaternion(_pq);
      spine.quaternion.copy(_pq.invert().multiply(_q.multiply(_bq)));
    }
    // lower the body so the hips rest on the seat
    body.position.y = baseY - (hipH !== null ? Math.max(0, hipH - seatH - 0.06) * w / root.scale.y : 0);
  }
  // turning to look at someone: the neck takes a little of the turn, the head the rest
  const neck = bone('Bip01_Neck'), headB = bone('Bip01_Head');
  let lookAt = null, lookW = 0, lookYaw = 0, lookPitch = 0;
  const _lq = new THREE.Quaternion(), _lp = new THREE.Quaternion(), _lb = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _hp = new THREE.Vector3(), _rx = new THREE.Vector3();
  function poseLook(dt) {
    let want = 0;
    if (lookAt && headB) {
      root.updateMatrixWorld(true); headB.getWorldPosition(_hp); root.getWorldQuaternion(_rootQ);
      _f.set(0, 0, 1).applyQuaternion(_rootQ);
      const dx = lookAt.x - _hp.x, dz = lookAt.z - _hp.z, flat = Math.hypot(dx, dz);
      let d = Math.atan2(dx, dz) - Math.atan2(_f.x, _f.z); d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 1.9 && flat > 0.3) { want = 1; lookYaw = THREE.MathUtils.clamp(d, -1.15, 1.15); lookPitch = THREE.MathUtils.clamp(Math.atan2(lookAt.y - _hp.y, flat), -0.45, 0.35); }
    }
    lookW += (want - lookW) * Math.min(1, dt * 3);
    if (lookW < 0.01 || !headB) return;
    root.getWorldQuaternion(_rootQ); _rx.set(1, 0, 0).applyQuaternion(_rootQ);
    for (const [b, share] of [[neck, 0.35], [headB, 0.65]]) {
      if (!b) continue;
      _lq.setFromAxisAngle(_up, lookYaw * share * lookW).multiply(_lp.setFromAxisAngle(_rx, -lookPitch * share * lookW));
      b.getWorldQuaternion(_lb); b.parent.getWorldQuaternion(_lp);
      b.quaternion.copy(_lp.invert().multiply(_lq.multiply(_lb)));
      b.updateMatrixWorld(true);
    }
  }
  mixer.addEventListener('finished', e => { if (e.action === gesture) { gesture.fadeOut(0.35); gesture = null; } });
  // looking at a phone: the right arm tucked in, forearm up in front of the chest, phone in the hand
  const arm = { up: bone('Bip01_R_UpperArm'), fore: bone('Bip01_R_Forearm'), hand: bone('Bip01_R_Hand') };
  let phone = null, phoneOn = false, phoneW = 0;
  const _u = new THREE.Vector3(), _f = new THREE.Vector3(), _r = new THREE.Vector3(), _h = new THREE.Vector3(), _n = new THREE.Vector3(), _want = new THREE.Vector3(), _rootQ = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);
  function posePhone(w) {
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(_rootQ);
    _f.set(0, 0, 1).applyQuaternion(_rootQ); _u.set(0, 1, 0); _r.set(1, 0, 0).applyQuaternion(_rootQ);
    root.getWorldPosition(_h); arm.up.getWorldPosition(_n);
    const side = Math.sign(_n.sub(_h).dot(_r)) || -1; // which way is out, for this arm
    // sitting at a table the elbow comes forward and the phone is held lower, over the table top
    const st = Math.min(1, sitW);
    aim(arm.up, arm.fore, _want.copy(_u).multiplyScalar(-0.93 + 0.25 * st).addScaledVector(_f, 0.3 + 0.35 * st).addScaledVector(_r, 0.08 * side).normalize(), w);
    aim(arm.fore, arm.hand, _want.copy(_f).multiplyScalar(0.72 + 0.15 * st).addScaledVector(_u, 0.5 - 0.25 * st).addScaledVector(_r, -0.42 * side).normalize(), w);
    // the phone sits just past the wrist, screen tipped up towards the face
    arm.hand.getWorldPosition(_h); arm.fore.getWorldPosition(_n);
    _want.subVectors(_h, _n).normalize();
    _h.addScaledVector(_want, 0.07);
    root.worldToLocal(phone.position.copy(_h));
    _n.set(0, 0.8 + 0.15 * st, -0.6 + 0.25 * st).normalize(); // root-local: up and back, towards the eyes (flatter over a table)
    phone.quaternion.setFromUnitVectors(_z, _n);
    phone.visible = w > 0.6;
  }

  return {
    root, id,
    gender: AVATARS[id].g,
    /** speed in m/s; 0 = standing */
    setSpeed(speed, dt) {
      const w = Math.min(1, speed / Math.max(0.1, walkSpeed * 0.9));
      const r = THREE.MathUtils.clamp((speed - walkSpeed * 1.4) / (runSpeed - walkSpeed * 1.4), 0, 1);
      const k = Math.min(1, dt * 8);
      const cur = n => act[n].getEffectiveWeight();
      const gestW = gesture ? 0.15 : 1;
      act.idle.setEffectiveWeight(THREE.MathUtils.lerp(cur('idle'), (1 - w) * gestW, k));
      act.walk.setEffectiveWeight(THREE.MathUtils.lerp(cur('walk'), w * (1 - r), k));
      act.run.setEffectiveWeight(THREE.MathUtils.lerp(cur('run'), w * r, k));
      // feet match the ground: play walk/run at the rate the body is actually moving
      act.walk.timeScale = speed > 0.05 ? THREE.MathUtils.clamp(speed / walkSpeed, 0.6, 2.2) : 1;
      act.run.timeScale = speed > 0.05 ? THREE.MathUtils.clamp(speed / runSpeed, 0.6, 1.8) : 1;
      if (act.walk.timeScale !== 1 && act.run.getEffectiveWeight() > 0.01) act.walk.syncWith(act.run);
    },
    gesture(name) {
      const a = act[name]; if (!a || gesture === a) return;
      if (gesture) gesture.fadeOut(0.2);
      gesture = a; a.reset().setEffectiveWeight(1).fadeIn(0.25).play();
    },
    get busy() { return !!gesture; },
    update(dt) {
      mixer.update(dt);
      if (sitW > 0.002 || Math.abs(lean) > 0.002) poseSit(Math.min(1, sitW)); else if (body.position.y !== baseY) body.position.y = baseY;
      poseLook(dt);
      const want = phoneOn && !gesture && (sitW < 0.05 || sitW > 0.95) ? 1 : 0; // not while sitting down or getting up
      phoneW += Math.max(-dt * 2.5, Math.min(dt * 2.5, want - phoneW));
      if (phone && phoneW < 0.01) phone.visible = false;
      if (phoneW > 0.01 && arm.up && arm.fore && arm.hand) {
        if (!phone) { phone = makePhone(); root.add(phone); }
        posePhone(phoneW * phoneW * (3 - 2 * phoneW));
      }
    },
    /** looking at a phone: walking, waiting, or sitting at a table */
    setPhone(on) { phoneOn = on; },
    /** turn the head towards a point in the world (a Vector3), or stop (null) */
    lookAt(v) { lookAt = v; },
    /** how far down onto a seat (0 standing … 1 sitting), how far the body leans forward (radians), seat height in metres */
    setSit(w, leanBy = 0, height = 0.46) { sitW = w; lean = leanBy; seatH = height; },
    get seated() { return sitW > 0.5; },
    walkSpeed, runSpeed,
    dispose() { mixer.stopAllAction(); mixer.uncacheRoot(body); }
  };
}
