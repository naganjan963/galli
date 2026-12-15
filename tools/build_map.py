"""Turn an OpenStreetMap Overpass export into a small map file the 3D page loads.

Usage:  python3 tools/build_map.py raw/<id>.json public/areas/<id>.json "<Area name>" [centre_lat centre_lon]
Coordinates become metres around the area's centre: +x is east, -z is north.
"""
import json, math, sys, hashlib

src, out = sys.argv[1], sys.argv[2]
AREA = sys.argv[3] if len(sys.argv) > 3 else 'Area'
data = json.load(open(src))
nodes = {e['id']: (e['lat'], e['lon']) for e in data['elements'] if e['type'] == 'node'}

lats = [p[0] for p in nodes.values()]; lons = [p[1] for p in nodes.values()]
LAT0 = (min(lats) + max(lats)) / 2; LON0 = (min(lons) + max(lons)) / 2
if len(sys.argv) > 5: LAT0, LON0 = float(sys.argv[4]), float(sys.argv[5])
KX = math.cos(math.radians(LAT0)) * 111320; KZ = 110540

def xz(lat, lon):
    return [round((lon - LON0) * KX, 1), round(-(lat - LAT0) * KZ, 1)]

ROAD_W = {'motorway': 22, 'trunk': 20, 'motorway_link': 9, 'trunk_link': 9, 'primary_link': 8, 'unclassified': 6, 'primary': 16, 'secondary': 13, 'tertiary': 10, 'secondary_link': 8, 'tertiary_link': 7,
          'residential': 7, 'living_street': 6, 'service': 4.5, 'pedestrian': 5,
          'footway': 2.2, 'path': 2, 'steps': 2}

roads, buildings, parks, pois, water = [], [], [], [], []
signals, crossings, lamps, bus_stops = [], [], [], []

import re
CAFE_NAME = re.compile(r'caf[eé]|coffee|kaapi|chai|tea\b|brew|roaster|bakery|bakers?\b|cowork|social', re.I)
def work_spot(k, t):
    # places you could open a laptop in: OSM rarely tags cafés out east, so bakeries, chai and tea shops count too
    return k in ('cafe', 'coworking_space', 'bakery', 'coffee', 'tea') or (k in ('restaurant', 'fast_food', 'pub') and CAFE_NAME.search(t['name']))
STAY = ('hotel', 'hostel', 'guest_house', 'apartment', 'motel')
PG_NAME = re.compile(r'\bPG\b|paying guest|co-?living|coliving|pro-?4|staying homes', re.I)
def placey(t):
    # a named shop, café, restaurant... or somewhere to stay: hotels, serviced apartments, PGs
    return bool(t.get('name')) and ('amenity' in t or 'shop' in t or t.get('tourism') in STAY or bool(PG_NAME.search(t.get('name', ''))))
def kind(t):
    if t.get('tourism') == 'hostel' or PG_NAME.search(t.get('name', '')): return 'pg'  # in Bengaluru a "hostel" is almost always a PG
    if t.get('tourism') in STAY: return 'hotel' if t['tourism'] in ('hotel', 'motel') else 'stay'
    return t.get('amenity') or t.get('shop')
def one_name(t):
    # "Sri Skanda Enterprises;Sri Balaji Ladies PG": OSM lists two names; show the one that says what it is
    parts = [x.strip() for x in t['name'].split(';') if x.strip()]
    return next((x for x in parts if PG_NAME.search(x)), parts[0]) if parts else t['name']
def poi(e, t, p):
    o = {'id': f"{e['type'][0]}{e['id']}", 'n': one_name(t), 'k': kind(t), 'p': p}
    if work_spot(o['k'], t):
        o['w'] = 1
        extra = {k: t[k] for k in ('internet_access', 'outdoor_seating', 'opening_hours', 'cuisine', 'brand') if k in t}
        if extra: o['t'] = extra
    return o

for e in data['elements']:
    t = e.get('tags', {})
    if e['type'] == 'node':
        if placey(t):
            pois.append(poi(e, t, xz(*nodes[e['id']])))
        hw = t.get('highway')
        if hw == 'traffic_signals' or t.get('crossing') == 'traffic_signals': signals.append(xz(*nodes[e['id']]))
        if hw == 'crossing' or 'crossing' in t: crossings.append(xz(*nodes[e['id']]))
        if hw == 'street_lamp': lamps.append(xz(*nodes[e['id']]))
        if hw == 'bus_stop': bus_stops.append({'p': xz(*nodes[e['id']]), 'n': t.get('name', '')})
        continue
    pts = [xz(*nodes[n]) for n in e.get('nodes', []) if n in nodes]
    if len(pts) < 2:
        continue
    if 'building' in t:
        if len(pts) < 4:
            continue
        if 'height' in t:
            try: h = float(str(t['height']).split()[0])
            except ValueError: h = 0
        elif 'building:levels' in t:
            try: h = float(t['building:levels']) * 3.3 + 1
            except ValueError: h = 0
        else:
            h = 0
        if not h:  # no height in OSM: a stable pseudo-random 2–4 floors
            r = int(hashlib.md5(str(e['id']).encode()).hexdigest()[:4], 16) / 65535
            h = 6 + r * 8
        b = {'p': pts[:-1] if pts[0] == pts[-1] else pts, 'h': round(min(h, 60), 1)}
        if t.get('name'):
            b['n'] = t['name']
            if placey(t):
                pois.append(poi(e, t, [round(sum(p[0] for p in pts) / len(pts), 1), round(sum(p[1] for p in pts) / len(pts), 1)]))
        buildings.append(b)
    elif t.get('highway') in ROAD_W:
        w = ROAD_W[t['highway']]
        lanes = None
        try: lanes = int(str(t.get('lanes', '')).split(';')[0])
        except ValueError: pass
        if lanes and t['highway'] not in ('footway', 'path', 'steps', 'pedestrian'):
            w = max(w * 0.6, min(lanes * 3.3 + 1, 24))  # real lane counts beat the default width
        r = {'t': t['highway'], 'w': round(w, 1), 'p': pts}
        if lanes: r['l'] = lanes
        ow = t.get('oneway')
        if ow == '-1': r['p'] = pts[::-1]  # one-way against the drawing direction: store it the way traffic flows
        if ow in ('yes', '1', '-1') or (ow != 'no' and (t.get('junction') in ('roundabout', 'circular') or t['highway'] in ('motorway', 'motorway_link'))): r['o'] = 1
        if t.get('name'): r['n'] = t['name']
        roads.append(r)
    elif t.get('natural') == 'water':
        if pts[0] == pts[-1] and len(pts) > 3:
            water.append({'p': pts[:-1]})
    elif placey(t):
        cx = sum(p[0] for p in pts) / len(pts); cz = sum(p[1] for p in pts) / len(pts)
        pois.append(poi(e, t, [round(cx, 1), round(cz, 1)]))
    elif t.get('leisure') in ('park', 'garden', 'playground', 'pitch') or t.get('landuse') in ('grass', 'recreation_ground'):
        if pts[0] == pts[-1] and len(pts) > 3:
            parks.append({'p': pts[:-1], 'n': t.get('name', '')})

xs = [p[0] for r in roads for p in r['p']]; zs = [p[1] for r in roads for p in r['p']]
result = {
    'name': AREA, 'center': [LAT0, LON0],
    'bounds': [min(xs), min(zs), max(xs), max(zs)],
    'roads': roads, 'buildings': buildings, 'parks': parks, 'pois': pois, 'water': water,
    'signals': signals, 'crossings': crossings, 'lamps': lamps, 'busStops': bus_stops,
    'credit': 'Map data © OpenStreetMap contributors (ODbL)'
}
with open(out, 'w') as f:
    json.dump(result, f, separators=(',', ':'), ensure_ascii=False)
cafes = sum(1 for p in pois if p.get('w'))
print(f'{len(roads)} roads, {len(buildings)} buildings, {len(pois)} places ({cafes} cafés), {len(signals)} signals, {len(crossings)} crossings -> {out}')
