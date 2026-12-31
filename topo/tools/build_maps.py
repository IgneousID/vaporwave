"""Build the map packs in topo/data from public USGS data.

  pip install numpy scipy pillow pyshp shapely
  python topo/tools/build_maps.py <cache-dir> [map-id ...]

Elevation : AWS Terrain Tiles, terrarium z13 (USGS 3DEP / NED in the US)
Vectors   : USGS National Map, TopoMapVector 7.5-minute sheets
Summits   : USGS GNIS domestic names

Each map is 1024 x 1024 samples in Web Mercator. One sample = one world unit.
<id>.bin  : gzip of int16 heights (0.25 m steps above zmin), row-delta coded
<id>.json : metadata, water, woods, roads, trails and names
"""
import collections, gzip, io, json, math, os, re, sys, urllib.request, zipfile
import numpy as np
import shapefile
from PIL import Image
from scipy.ndimage import gaussian_filter
from shapely.geometry import Point, box, shape
from shapely.ops import linemerge, unary_union

CACHE = sys.argv[1]
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "data")
S3 = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium"
TNM = "https://prd-tnm.s3.amazonaws.com/StagedProducts"
Z, N = 13, 1024
WORLD = 256 * 2 ** Z

MAPS = [
    dict(id="teton", title="Grand Teton", state="WY", place="Wyoming", c=(43.745, -110.770), start=(560, 500, 48),
         quads=["Grand_Teton", "Moose", "Mount_Moran", "Jenny_Lake"]),
    dict(id="yosemite", title="Yosemite Valley", state="CA", place="California", c=(37.745, -119.590), start=(470, 480, 52),
         quads=["El_Capitan", "Half_Dome", "Yosemite_Falls", "Tamarack_Flat"]),
    dict(id="chisos", title="Chisos Mountains", state="TX", place="Big Bend, Texas", c=(29.262, -103.285), start=(500, 500, 45),
         quads=["Emory_Peak", "The_Basin", "Panther_Junction", "Glenn_Spring"]),
    dict(id="sthelens", title="Mount St. Helens", state="WA", place="Washington", c=(46.205, -122.188), start=(400, 640, 50),
         quads=["Mount_Saint_Helens", "Goat_Mountain", "Smith_Creek_Butte", "Spirit_Lake_West", "Spirit_Lake_East", "Elk_Rock"]),
]


def fetch(url, name):
    p = os.path.join(CACHE, name)
    if not os.path.exists(p):
        os.makedirs(os.path.dirname(p), exist_ok=True)
        data = urllib.request.urlopen(url, timeout=120).read()
        with open(p, "wb") as f:
            f.write(data)
    return p


def merc(lat, lon):
    s = math.sin(math.radians(lat))
    return ((lon + 180) / 360 * WORLD, (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * WORLD)


def unmerc(x, y):
    return (math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / WORLD)))), x / WORLD * 360 - 180)


def heights(x0, y0):
    tx0, ty0, tx1, ty1 = x0 // 256, y0 // 256, (x0 + N - 1) // 256, (y0 + N - 1) // 256
    big = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            im = np.asarray(Image.open(fetch(f"{S3}/{Z}/{tx}/{ty}.png", f"dem/{Z}_{tx}_{ty}.png")).convert("RGB")).astype(float)
            big[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = im[..., 0] * 256 + im[..., 1] + im[..., 2] / 256 - 32768
    big = gaussian_filter(big, 1.1)
    ox, oy = x0 - tx0 * 256, y0 - ty0 * 256
    return big[oy:oy + N, ox:ox + N]


def layer(zf, name):
    base = "Shape/" + name
    names = {n.lower(): n for n in zf.namelist()}
    if (base + ".shp").lower() not in names:
        return
    parts = {e: io.BytesIO(zf.read(names[(base + "." + e).lower()])) for e in ("shp", "shx", "dbf")}
    r = shapefile.Reader(**parts, encodingErrors="replace")
    for sr in r.iterShapeRecords():
        if sr.shape.shapeType and sr.shape.points:
            yield sr.shape, sr.record.as_dict()


def build(m):
    cx, cy = merc(*m["c"])
    x0, y0 = int(cx) - N // 2, int(cy) - N // 2
    frame = box(0, 0, N, N)

    def move(c):
        if isinstance(c[0], (int, float)):
            x, y = merc(c[1], c[0])
            return [x - x0, y - y0]
        return [move(v) for v in c]

    def geom(s):
        gi = s.__geo_interface__
        g = shape({"type": gi["type"], "coordinates": move(gi["coordinates"])})
        return g if g.is_valid else g.buffer(0)

    h = heights(x0, y0)
    zmin = math.floor(h.min())
    q = np.round((h - zmin) * 4).astype(np.int32)
    d = np.diff(q, axis=1, prepend=0).astype("<i2")
    raw = d.tobytes()
    b = np.frombuffer(raw, np.uint8)
    planar = np.concatenate([b[0::2], b[1::2]]).tobytes()     # low bytes, then high bytes
    with open(f"{OUT}/{m['id']}.bin", "wb") as f:
        f.write(gzip.compress(planar, 9, mtime=0))

    polys = collections.defaultdict(list)
    lines = collections.defaultdict(list)
    names, streams = {}, collections.defaultdict(list)
    for quad in m["quads"]:
        zf = zipfile.ZipFile(fetch(f"{TNM}/TopoMapVector/{m['state']}/Shape/VECTOR_{quad}_{m['state']}_7_5_Min_Shape.zip", f"quads/{quad}.zip"))
        for s, r in layer(zf, "LANDCOVER_WOODLAND"):
            polys["woods"].append(geom(s))
        for s, r in layer(zf, "NHDWaterbody"):
            kind = "ice" if r["FType"] == 378 else "water" if r["FType"] in (390, 436) else None
            if kind:
                g = geom(s)
                polys[kind].append(g)
                nm = (r["GNIS_Name"] or "").strip()
                if nm:
                    names.setdefault((nm, kind), []).append(g)
        for s, r in layer(zf, "NHDArea"):
            if r["FType"] == 460:
                polys["water"].append(geom(s))
        for s, r in layer(zf, "NHDFlowline"):
            if r["FType"] == 460:
                g = geom(s)
                lines["dry" if r["FCode"] in (46003, 46007) else "stream"].append(g)
                nm = (r["GNIS_Name"] or "").strip()
                if nm:
                    streams[nm].append(g)
        for s, r in layer(zf, "Trans_RoadSegment"):
            lines["road" if str(r["tnmfrc"]) in ("1", "2", "3") or (r["us_route"] or r["state_rout"] or "").strip() else "lane"].append(geom(s))
        for s, r in layer(zf, "Trans_TrailSegment"):
            lines["trail"].append(geom(s))

    out = {}
    enc = lambda cs: [int(v) for v in np.diff(np.round(np.asarray(cs)[:, :2] * 8).astype(int), axis=0, prepend=np.zeros((1, 2), int)).ravel()]
    for k, gs in polys.items():
        g = unary_union([x.buffer(0.15) for x in gs]).intersection(frame.buffer(4))
        if k == "woods":
            g = g.buffer(0.8).buffer(-0.8)
        g = g.simplify(0.45 if k == "woods" else 0.2)
        rings = []
        for p in getattr(g, "geoms", [g]):
            if p.area < (12 if k == "woods" else 1.2):
                continue
            rings.append(enc(p.exterior.coords))
            rings += [enc(i.coords) for i in p.interiors if i.length > 10]
        out[k] = rings
    for k, gs in lines.items():
        g = unary_union(gs).intersection(frame.buffer(4))
        ls = [x for x in getattr(g, "geoms", [g]) if x.geom_type == "LineString"]
        if not ls:
            continue
        g = linemerge(ls) if len(ls) > 1 else ls[0]
        out[k] = [enc(l.simplify(0.2).coords) for l in getattr(g, "geoms", [g]) if l.length > (6 if k == "dry" else 2)]

    inner = box(14, 14, N - 14, N - 14)
    labels = []
    for (nm, kind), gs in names.items():
        g = unary_union(gs).intersection(inner)
        if g.area > (60 if kind == "water" else 40):
            p = g.representative_point()
            labels.append(dict(t=nm, k=kind, x=round(p.x, 1), y=round(p.y, 1), w=round(g.area)))
    for nm, gs in streams.items():
        g = linemerge([l for x in gs for l in getattr(x, "geoms", [x])]).intersection(inner)
        l = max(getattr(g, "geoms", [g]), key=lambda v: v.length)
        if l.length > 70:
            l = l.simplify(3)
            cs = [l.interpolate(t, normalized=True) for t in np.linspace(0.05, 0.95, 40)]
            labels.append(dict(t=nm, k="stream", w=round(l.length), p=[[round(c.x, 1), round(c.y, 1)] for c in cs]))

    gz = zipfile.ZipFile(fetch(f"{TNM}/GeographicNames/DomesticNames/DomesticNames_{m['state']}_Text.zip", f"gnis/{m['state']}.zip"))
    txt = next(n for n in gz.namelist() if n.lower().endswith(".txt") and "domestic" in n.lower())
    rows = gz.read(txt).decode("utf-8-sig").splitlines()
    head = rows[0].split("|")
    cl = {"Summit": "peak", "Pillar": "peak", "Cliff": "peak", "Range": "area", "Valley": "valley", "Basin": "valley", "Flat": "valley", "Gap": "gap", "Falls": "falls", "Crater": "peak"}
    for row in rows[1:]:
        r = dict(zip(head, row.split("|")))
        if r["feature_class"] not in cl or "(historical)" in r["feature_name"] or not float(r["prim_lat_dec"] or 0):
            continue
        x, y = merc(float(r["prim_lat_dec"]), float(r["prim_long_dec"]))
        x, y = x - x0, y - y0
        if inner.contains(Point(x, y)):
            xi, yi = int(x), int(y)
            e = float(h[yi - 3:yi + 4, xi - 3:xi + 4].max()) if cl[r["feature_class"]] == "peak" else float(h[yi, xi])
            labels.append(dict(t=r["feature_name"], k=cl[r["feature_class"]], x=round(x, 1), y=round(y, 1), z=round(e * 3.28084)))

    lat0, lon0 = unmerc(x0, y0)
    lat1, lon1 = unmerc(x0 + N, y0 + N)
    out.update(id=m["id"], title=m["title"], place=m["place"], start=m["start"], n=N, zmin=zmin, zmax=round(float(h.max()), 1), q=0.25,
               mpu=round(40075016.686 * math.cos(math.radians(m["c"][0])) / WORLD, 4),
               west=lon0, east=lon1, north=lat0, south=lat1, sheets=[s.replace("_", " ") for s in m["quads"]], labels=labels)
    with open(f"{OUT}/{m['id']}.json", "w") as f:
        json.dump(out, f, separators=(",", ":"), ensure_ascii=False)
    print(m["id"], zmin, out["zmax"], "mpu", out["mpu"], {k: len(v) for k, v in out.items() if isinstance(v, list)},
          [os.path.getsize(f"{OUT}/{m['id']}.{e}") // 1024 for e in ("bin", "json")])
    print("  ", [(l["t"], l["k"]) for l in labels][:70])


for m in MAPS:
    if len(sys.argv) < 3 or m["id"] in sys.argv[2:]:
        build(m)
