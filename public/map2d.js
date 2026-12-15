// The flat map, drawn in the familiar street-map style: pale ground, white side streets with grey edges,
// yellow main roads, green parks, blue water, grey building footprints, road names, coloured place pins,
// and a blue "you are here" dot with a beam showing which way you face. Everything comes from the area's
// OpenStreetMap data; nothing is fetched from any map service.

const ROAD_CLASS = t =>
  /motorway|trunk/.test(t) ? 'trunk' : /primary|secondary/.test(t) ? 'main' : /tertiary/.test(t) ? 'minor' : 'street';
const ROAD_STYLE = { // fill, casing (edge), width multiplier
  trunk: ['#F8C66B', '#E0A33C', 1.25], main: ['#FDE293', '#F0C24F', 1.15], minor: ['#FFFFFF', '#D9D6D0', 1.1], street: ['#FFFFFF', '#DEDBD6', 1.05]
};
// pin colour and glyph by kind of place (food orange, shops blue, stays pink, health red, money green)
const PIN = {
  food: ['#E37400', '🍴'], cafe: ['#B5651D', '☕'], tea: ['#A0522D', '🫖'], shop: ['#1A73E8', '🛍'], phone: ['#1A73E8', '📱'],
  grocery: ['#1A73E8', '🛒'], stay: ['#D93876', '🛏'], health: ['#D93025', '✚'], money: ['#188038', '₹'], fun: ['#12B5CB', '★']
};
const pinOf = k =>
  /^(restaurant|fast_food|food_court|ice_cream|bakery|pastry|confectionery|pub|bar)$/.test(k) ? PIN.food :
  /^(tea|kiosk)$/.test(k) ? PIN.tea :
  /^(mobile_phone|electronics|computer)$/.test(k) ? PIN.phone :
  /^(supermarket|convenience|greengrocer)$/.test(k) ? PIN.grocery :
  /^(pg|hotel|stay|hostel|guest_house|apartment)$/.test(k) ? PIN.stay :
  /^(pharmacy|chemist|hospital|clinic|doctors|dentist)$/.test(k) ? PIN.health :
  /^(atm|bank)$/.test(k) ? PIN.money :
  /^(cinema|gym|fitness_centre|park)$/.test(k) ? PIN.fun : PIN.shop;

export function createMap(MAP, LIMIT) {
  const O = LIMIT + 60, SPAN = O * 2, S = Math.min(3, 3200 / SPAN); // base pixels per metre
  const base = document.createElement('canvas'); base.width = base.height = Math.round(SPAN * S);
  const X = x => (x + O) * S;

  function drawBase() {
    const b = base.getContext('2d');
    b.fillStyle = '#F5F3EF'; b.fillRect(0, 0, base.width, base.height);
    const poly = pts => { b.beginPath(); pts.forEach(([x, z], i) => b[i ? 'lineTo' : 'moveTo'](X(x), X(z))); b.closePath(); };
    b.fillStyle = '#C8E6C0'; for (const p of MAP.parks) { poly(p.p); b.fill(); }
    b.fillStyle = '#AAD3DF'; for (const p of MAP.water || []) { poly(p.p); b.fill(); }
    b.fillStyle = '#E8E5E0'; b.strokeStyle = '#D9D5CF'; b.lineWidth = 1;
    for (const bl of MAP.buildings) { poly(bl.p); b.fill(); b.stroke(); }
    b.lineCap = b.lineJoin = 'round';
    const roads = MAP.roads.filter(r => r.w >= 3.5).map(r => ({ r, c: ROAD_CLASS(r.t) }));
    const order = ['street', 'minor', 'main', 'trunk'];
    const line = r => { b.beginPath(); r.p.forEach(([x, z], i) => b[i ? 'lineTo' : 'moveTo'](X(x), X(z))); };
    // casings first, all of them, then fills: junctions join cleanly
    for (const cls of order) for (const { r, c } of roads) if (c === cls) { const [, edge, k] = ROAD_STYLE[c]; b.strokeStyle = edge; b.lineWidth = r.w * S * k + 2.2; line(r); b.stroke(); }
    for (const cls of order) for (const { r, c } of roads) if (c === cls) { const [fill, , k] = ROAD_STYLE[c]; b.strokeStyle = fill; b.lineWidth = r.w * S * k; line(r); b.stroke(); }
    // footpaths and lanes: thin dotted grey
    b.setLineDash([3, 3]); b.strokeStyle = '#C9C4BC'; b.lineWidth = 1.2;
    for (const r of MAP.roads) if (r.w < 3.5) { line(r); b.stroke(); }
    b.setLineDash([]);
  }

  // one label per named road, on its longest straight stretch
  const roadLabels = [];
  {
    const best = new Map();
    for (const r of MAP.roads) {
      if (!r.n || r.w < 5) continue;
      for (let i = 0; i < r.p.length - 1; i++) {
        const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1], L = Math.hypot(bx - ax, bz - az);
        const k = r.n, cur = best.get(k);
        if (!cur || L > cur.L) best.set(k, { n: r.n, L, x: (ax + bx) / 2, z: (az + bz) / 2, a: Math.atan2(bz - az, bx - ax), main: ROAD_CLASS(r.t) !== 'street' });
      }
    }
    roadLabels.push(...[...best.values()].filter(l => l.L > 30).sort((a, b) => b.main - a.main || b.L - a.L));
  }
  const places = (MAP.pois || []).filter(p => p.n && p.p && p.k).map(p => ({ x: p.p[0], z: p.p[1], n: p.n, pin: pinOf(p.k) }));

  /** Draw the map centred on (cx, cz), `mpp` metres per pixel, into ctx (w × h CSS pixels at `dpr`). */
  function render(ctx, w, h, cx, cz, mpp, { me, cafes = [], people = [], dpr = 1, big = false, labels = true } = {}) {
    ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#F5F3EF'; ctx.fillRect(0, 0, w, h);
    const sw = w * mpp * S, sh = h * mpp * S;
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(base, X(cx) - sw / 2, X(cz) - sh / 2, sw, sh, 0, 0, w, h);
    const sx = x => w / 2 + (x - cx) / mpp, sy = z => h / 2 + (z - cz) / mpp;
    const onScreen = (x, y, m = 20) => x > -m && y > -m && x < w + m && y < h + m;
    const taken = []; // label boxes already drawn: nothing overlaps
    const free = (x, y, bw, bh) => { if (taken.some(t => x < t[0] + t[2] && x + bw > t[0] && y < t[1] + t[3] && y + bh > t[1])) return false; taken.push([x, y, bw, bh]); return true; };

    // road names along the road, in grey with a white halo
    if (labels && mpp < 1.6) {
      ctx.font = `${big ? 600 : 600} ${big ? 12 : 11}px system-ui, -apple-system, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (const l of roadLabels) {
        const x = sx(l.x), y = sy(l.z); if (!onScreen(x, y, -10)) continue;
        if (!l.main && mpp > 0.9) continue;
        const tw = ctx.measureText(l.n).width; if (tw / 1 > l.L / mpp * 0.95) continue; // doesn't fit along the road
        let a = l.a; if (a > Math.PI / 2) a -= Math.PI; if (a < -Math.PI / 2) a += Math.PI;
        if (!free(x - tw / 2 - 2, y - 8, tw + 4, 16)) continue;
        ctx.save(); ctx.translate(x, y); ctx.rotate(a);
        ctx.lineWidth = 3.5; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.strokeText(l.n, 0, 0);
        ctx.fillStyle = '#5F6368'; ctx.fillText(l.n, 0, 0); ctx.restore();
      }
    }
    // place pins: a coloured disc with a glyph; their names when zoomed in
    const pin = (x, y, color, glyph, r) => {
      ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `${Math.round(r * 1.1)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(glyph, x, y + 0.5);
    };
    const name = (x, y, text, color, r) => {
      ctx.font = `600 ${big ? 12 : 10.5}px system-ui, -apple-system, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      const t = text.length > 26 ? text.slice(0, 25) + '…' : text, tw = ctx.measureText(t).width;
      if (!free(x + r + 2, y - 7, tw + 2, 14)) return;
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(255,255,255,.95)'; ctx.strokeText(t, x + r + 3, y);
      ctx.fillStyle = color; ctx.fillText(t, x + r + 3, y);
    };
    if (mpp < 1.3) for (const p of places) {
      const x = sx(p.x), y = sy(p.z); if (!onScreen(x, y)) continue;
      const r = big ? 8 : 6.5; pin(x, y, p.pin[0], p.pin[1], r);
      if (mpp < (big ? 0.75 : 0.45)) name(x, y, p.n, p.pin[0], r);
    }
    // cafés on top, bigger, with how many are working there
    for (const c of cafes) {
      const x = sx(c.x), y = sy(c.z); if (!onScreen(x, y)) continue;
      const n = c.here?.length || 0, r = (big ? 11 : 9) + Math.min(n, 6) * 0.8;
      // the teardrop pin
      ctx.fillStyle = n ? '#C5221F' : '#B5651D'; ctx.beginPath(); ctx.arc(x, y - r, r, Math.PI * 0.8, Math.PI * 2.2); ctx.lineTo(x, y + 1); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(r * 0.95)}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(n ? String(n) : '☕', x, y - r + 0.5);
      if (labels && (big || mpp < 0.8)) {
        ctx.font = `700 ${big ? 13 : 11}px system-ui, -apple-system, sans-serif`; ctx.textAlign = 'left';
        const t = c.n, tw = ctx.measureText(t).width;
        if (free(x + r + 1, y - r - 8, tw + 4, 16)) { ctx.lineWidth = 3.5; ctx.strokeStyle = '#fff'; ctx.strokeText(t, x + r + 3, y - r); ctx.fillStyle = n ? '#C5221F' : '#8A4B12'; ctx.fillText(t, x + r + 3, y - r); }
      }
    }
    for (const p of people) {
      const x = sx(p.x), y = sy(p.z); if (!onScreen(x, y)) continue;
      ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(x, y, big ? 5 : 4.5, 0, 7); ctx.fill(); ctx.lineWidth = 1.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    // you: a blue dot in a pale ring, with a beam the way you're facing
    if (me) {
      const x = sx(me.x), y = sy(me.z), a = Math.atan2(Math.cos(me.yaw), Math.sin(me.yaw)); // map angle of where you face
      const g = ctx.createRadialGradient(x, y, 4, x, y, 34); g.addColorStop(0, 'rgba(66,133,244,.45)'); g.addColorStop(1, 'rgba(66,133,244,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 34, a - 0.5, a + 0.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = 'rgba(66,133,244,.18)'; ctx.beginPath(); ctx.arc(x, y, 13, 0, 7); ctx.fill();
      ctx.fillStyle = '#4285F4'; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill();
      ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
    // scale bar
    if (big) {
      const steps = [10, 20, 50, 100, 200, 500], m = steps.find(s => s / mpp > 60) || 500, px = m / mpp;
      ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.fillRect(w - px - 30, h - 30, px + 20, 20);
      ctx.strokeStyle = '#5F6368'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(w - px - 20, h - 18); ctx.lineTo(w - px - 20, h - 14); ctx.lineTo(w - 20, h - 14); ctx.lineTo(w - 20, h - 18); ctx.stroke();
      ctx.fillStyle = '#3C4043'; ctx.font = '600 11px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText(`${m} m`, w - 20 - px / 2, h - 22);
    }
    ctx.restore();
  }
  return { drawBase, render, base };
}
