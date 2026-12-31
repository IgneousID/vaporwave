"""Cut one chart's heights and depths from NOAA NCEI topobathy grids (1/9 and 1/3 arc-second).

  pip install numpy scipy rasterio
  python sail/tools/dem.py <cache-dir> <id> <lat> <lon>     writes <cache-dir>/<id>.f32
"""
import math, os, re, sys, urllib.request
import numpy as np
import rasterio
from rasterio.transform import from_origin
from rasterio.warp import Resampling, reproject
from scipy.ndimage import gaussian_filter

BUCKET = "https://noaa-nos-coastal-lidar-pds.s3.amazonaws.com"
SETS = ["NCEI_ninth_Topobathy_2014_8483", "NCEI_third_Topobathy_2014_8580"]
os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
W, N, R = 256 * 2 ** 13, 1024, 6378137 * math.pi

cache, cid, lat, lon = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
s = math.sin(math.radians(lat))
x0 = math.floor((lon + 180) / 360 * W) - N // 2
y0 = math.floor((0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * W) - N // 2
at = lambda x, y: (math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * y / W)))), x / W * 360 - 180)
(north, west), (south, east), px = at(x0, y0), at(x0 + N, y0 + N), 2 * R / W
out = np.full((N, N), np.nan, "f4")
for name in SETS:
    listing = os.path.join(cache, name + ".xml")
    if not os.path.exists(listing):
        urllib.request.urlretrieve(f"{BUCKET}/?list-type=2&prefix=dem/{name}/&max-keys=1000", listing)
    for key in sorted(re.findall(r"<Key>([^<]*\.tif)<", open(listing).read())):
        m = re.search(r"_n(\d+)x(\d+)_w0*(\d+)x(\d+)", key, re.I)
        if not m or not np.isnan(out).any():
            continue
        top, left = float(f"{m[1]}.{m[2]}"), -float(f"{m[3]}.{m[4]}")
        if not (top > south and top - 0.25 < north and left < east and left + 0.25 > west):
            continue
        url = f"/vsicurl/{BUCKET}/{key}"
        with rasterio.open(url) as d:
            lv = [i for i, o in enumerate(d.overviews(1)) if o <= 4]
        with rasterio.open(url, **({"overview_level": lv[-1]} if lv else {})) as d:
            t = np.full((N, N), np.nan, "f4")
            reproject(rasterio.band(d, 1), t, dst_transform=from_origin(x0 * px - R, R - y0 * px, px, px), dst_crs="EPSG:3857",
                      src_nodata=d.nodata, dst_nodata=np.nan, resampling=Resampling.average)
            out = np.where(np.isnan(out), t, out)
assert not np.isnan(out).any(), "NOAA grids do not cover this chart"
gaussian_filter(out, 0.8).astype("<f4").tofile(os.path.join(cache, cid + ".f32"))
print(cid, out.min(), out.max())
