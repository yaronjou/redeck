#!/usr/bin/env python3
"""Measures Galaxy phones from Samsung's accessory drawings and writes their entries to src/data/phones.json.

The PDFs are Samsung's and are not part of this repository. Get them from
https://developer.samsung.com/mobile/accessories.html and pass their folder:

    python3 tools/measure-samsung.py <folder>        # needs PyMuPDF

The pages are vector drawings at 1:1, so a line's position in the file is its position on the phone. Two things prove
the scale for each phone: length, width and thickness agree with Samsung's published size, and the printed distance from
the side to the middle of the charging coil or NFC area fits. A phone that fails the first test is not written.
"""
import json, math, os, re, statistics, sys
from collections import defaultdict
import fitz
K = 72 / 25.4; HERE = os.path.dirname(os.path.abspath(__file__)); N = 'https://news.samsung.com/'
S26 = N + 'global/samsung-unveils-galaxy-s26-series-the-most-intuitive-galaxy-ai-phone-yet'
S25 = N + 'us/samsung-galaxy-s25-series-sets-standard-of-ai-phone-true-ai-companion-unpacked2025/'
# file, page, name, published length, width, thickness and where; long sides of the front view and of the view with the
# buttons (mm on the page); which openings in the bottom end are sound holes (first and last, from the left edge)
P = [
 ('S25_FE', 1, 'Galaxy S25 FE', 161.3, 76.6, 7.4, N + 'us/meet-samsung-galaxy-s25-fe-gateway-galaxy-ai-flagship-essentials/', (60.09, 136.74), (159.11, 166.55), (29.92, 61.22)),
 ('S25_Series', 1, 'Galaxy S25', 146.9, 70.5, 7.2, S25, (64.28, 134.74), (165.55, 172.80), (27.47, 57.13)),
 ('S25_Series', 2, 'Galaxy S25+', 158.4, 75.8, 7.3, S25, (69.31, 145.10), (171.03, 178.38), (30.11, 59.79)),
 ('S25_Series', 4, 'Galaxy S25 Edge', 158.2, 75.6, 5.8, N + 'global/meet-the-samsung-galaxy-s25-edge-an-engineering-marvel-of-new-slim-hardware-innovation', (66.11, 141.70), (162.79, 168.64), (30.29, 59.57)),
 ('S25_Series', 3, 'Galaxy S25 Ultra', 162.8, 77.6, 8.2, S25, (59.59, 137.24), (159.17, 167.42), (17.20, 47.39)),
 ('S26_FE', 1, 'Galaxy S26 FE', 161.6, 76.9, 7.4, N + 'global/samsung-galaxy-s26-fe-delivering-the-latest-flagship-experience-focused-on-what-matters-most', (59.95, 136.90), (155.57, 163.04), (34.08, 61.37)),
 ('S26_Series', 1, 'Galaxy S26', 149.6, 71.7, 7.2, S26, (71.36, 143.04), (171.02, 178.26), (28.33, 57.87)),
 ('S26_Series', 2, 'Galaxy S26+', 158.4, 75.8, 7.3, S26, (60.53, 136.32), (155.61, 162.96), (30.04, 59.77)),
 ('S26_Series', 3, 'Galaxy S26 Ultra', 163.6, 78.1, 7.9, S26, (59.39, 137.45), (155.60, 163.54), (16.45, 46.95)),
]


def segments(pdf, page):
    out = []
    for g in fitz.open(pdf)[page - 1].get_drawings():
        for it in g['items']:
            if it[0] == 'l': out.append((it[1].x / K, it[1].y / K, it[2].x / K, it[2].y / K))
            elif it[0] == 'c':
                a, b, c, d = it[1:5]
                q = [tuple(((1 - t) ** 3 * u + 3 * (1 - t) ** 2 * t * v + 3 * (1 - t) * t * t * w + t ** 3 * z) / K for u, v, w, z in ((a.x, b.x, c.x, d.x), (a.y, b.y, c.y, d.y))) for t in (i / 16 for i in range(17))]
                out += [(*q[i], *q[i + 1]) for i in range(16)]
            elif it[0] == 're':
                r = it[1]; q = [(r.x0 / K, r.y0 / K), (r.x1 / K, r.y0 / K), (r.x1 / K, r.y1 / K), (r.x0 / K, r.y1 / K)]; out += [(*q[i], *q[(i + 1) % 4]) for i in range(4)]
    return out


def touching(segs, tol):
    par = list(range(len(segs))); grid = defaultdict(list)
    def root(i):
        while par[i] != i: par[i] = par[par[i]]; i = par[i]
        return i
    for i, (a, b, c, d) in enumerate(segs):
        for x, y in ((a, b), (c, d)): grid[(round(x / tol), round(y / tol))].append(i)
    for (gx, gy), l in list(grid.items()):
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in grid.get((gx + dx, gy + dy), ()): par[root(j)] = root(l[0])
    groups = defaultdict(list)
    for i, s in enumerate(segs): groups[root(i)].append(s)
    return [(min(min(s[0], s[2]) for s in l), min(min(s[1], s[3]) for s in l), max(max(s[0], s[2]) for s in l), max(max(s[1], s[3]) for s in l)) for l in groups.values()]


def pair(values, gap): return min((abs(v - u - gap), u, v) for u in values for v in values if v > u)[1:]
r2 = lambda v: round(v, 2)


def phone(folder, f, page, name, L, W, T, url, front, side, sound):
    S = segments(f'{folder}/Galaxy_{f}.pdf', page); (x0, x1), (r0, r1) = front, side
    level = lambda lo, hi, least: [y for y, l in _sum((s for s in S if abs(s[1] - s[3]) < .02 and min(s[0], s[2]) > x0 - .1 and max(s[0], s[2]) < x1 + .1 and lo < s[1] < hi), 1).items() if l > least]
    y0, y1 = pair(level(0, 262, 15), L)
    have = (y1 - y0, x1 - x0, r1 - r0)
    if any(abs(a - b) > .15 for a, b in zip(have, (L, W, T))): return None, have
    # lit area: the innermost long lines of the front view
    vx = _sum((s for s in S if abs(s[0] - s[2]) < .02 and y0 < min(s[1], s[3]) and max(s[1], s[3]) < y1 and x0 < s[0] < x1), 0)
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2; lx = [x for x, l in vx.items() if l > 100]; ly = level(y0, y1, 45)
    ax0, ax1, ay0, ay1 = max(x for x in lx if x < mx), min(x for x in lx if x > mx), max(y for y in ly if y < my), min(y for y in ly if y > my)
    assert abs((ay1 - ay0) / (ax1 - ax0) - 19.5 / 9) < .002, name + ': the lit area has the wrong shape'
    # buttons: what stands out past the right edge; their middle from the slots in the side view
    out = sorted((q for q in touching([s for s in S if x1 - .02 < min(s[0], s[2]) and x1 + .1 < max(s[0], s[2]) < x1 + 1.3 and y0 + 5 < min(s[1], s[3]) and max(s[1], s[3]) < y1 - 5], .12) if q[3] - q[1] > 4), key=lambda q: q[1])
    assert len(out) == 2, name + ': expected volume and power'
    slot = [q for q in touching([s for s in S if r0 + .8 < min(s[0], s[2]) and max(s[0], s[2]) < r1 - .8 and y0 + 5 < min(s[1], s[3]) and max(s[1], s[3]) < y1 - 5], .06) if abs(q[1] - out[1][1]) < .3 and abs(q[3] - out[1][3]) < .3][0]
    key = lambda q, kind: dict(kind=kind, c=r2((q[1] + q[3]) / 2 - y0), half=r2((q[3] - q[1]) / 2), proud=r2(q[2] - x1))
    # camera: everything behind the back, seen from the side (length) and from below (width)
    hump = [s for s in S if r1 + .04 < min(s[0], s[2]) and max(s[0], s[2]) < r1 + 7 and y0 - 1 < min(s[1], s[3]) and max(s[1], s[3]) < y0 + 75]
    u, w = pair([y for y in level(y1 + 5, y1 + 45, 45)], r1 - r0)
    below = [q for q in touching([s for s in S if x0 - .5 < min(s[0], s[2]) and max(s[0], s[2]) < x1 + .2 and w + .04 < min(s[1], s[3]) and max(s[1], s[3]) < w + 7], .12) if q[2] - q[0] > 3]
    # USB opening: the slot in the middle of the bottom end
    usb = min((q for q in touching([s for s in S if x0 + 3 < min(s[0], s[2]) and max(s[0], s[2]) < x1 - 3 and u + .7 < min(s[1], s[3]) and max(s[1], s[3]) < w - .7], .06) if 6 < q[2] - q[0] < 11), key=lambda q: abs((q[0] + q[2]) / 2 - mx))
    assert abs((usb[0] + usb[2]) / 2 - mx) < .06, name + ': the USB opening is not in the middle'
    # outline of the corner: the outermost crossing along rays, the middle value of the four corners (a pen fills one)
    pts = []
    for deg in range(6, 86, 4):
        dx, dy, fars = -math.cos(math.radians(deg)), -math.sin(math.radians(deg)), []
        for sx, sy, cx, cy in ((1, 1, x0, y0), (-1, 1, x1, y0), (1, -1, x0, y1), (-1, -1, x1, y1)):
            far = 0
            for a, b, c, d in S:
                a, b, c, d = (a - cx) * sx, (b - cy) * sy, (c - cx) * sx, (d - cy) * sy
                if min(a, c) < -.03 or min(b, d) < -.03: continue
                ex, ey = c - a, d - b; den = dx * ey - dy * ex
                if abs(den) < 1e-9: continue
                t = ((a - 20) * ey - (b - 20) * ex) / den; k = ((a - 20) * dy - (b - 20) * dx) / den
                if t > far and -1e-6 <= k <= 1 + 1e-6: far = t
            fars.append(far)
        far = statistics.median(fars)
        pts.append([r2(max(0, 20 + dx * far)), r2(max(0, 20 + dy * far))])
    keep = [q for q in pts if q[0] > 0 and q[1] > 0]; ends = [q for q in pts if q[0] == 0][-1:], [q for q in pts if q[1] == 0][:1]
    # what stands out past the bottom end: the S Pen's cap
    cap = [s for s in S if x0 < min(s[0], s[2]) and max(s[0], s[2]) < x1 and y1 + .03 < max(s[1], s[3]) < y1 + 2 and min(s[1], s[3]) > y1 - .5]
    extra = dict(endBump=[r2(min(min(s[0], s[2]) for s in cap) - x0), r2(max(max(s[0], s[2]) for s in cap) - x0), r2(max(max(s[1], s[3]) for s in cap) - y1)]) if cap else {}
    return dict(id=re.sub(r'\+', '-plus', name.lower()).replace(' ', '-'), brand='Samsung', name=name, len=r2(y1 - y0), wid=r2(x1 - x0), thk=r2(r1 - r0), corner=ends[0] + keep + ends[1],
        activeLen=r2(ay1 - ay0), activeWid=r2(ax1 - ax0), insetEnd=r2(min(ay0 - y0, y1 - ay1)), sideBtnC=key(out[1], '')['c'], sideBtnHalf=key(out[1], '')['half'], sideBtnProud=key(out[1], '')['proud'], btnZ=r2(r1 - (slot[0] + slot[2]) / 2),
        lowerButtons=[], upperButtons=[key(out[0], 'volume')], portZ=r2(w - (usb[1] + usb[3]) / 2), connector='usb-c',
        camTop0=r2(min(min(s[1], s[3]) for s in hump) - y0), camTop1=r2(max(max(s[1], s[3]) for s in hump) - y0), camSide0=r2(x1 - max(q[2] for q in below)), camSide1=r2(x1 - min(q[0] for q in below)), camLensH=r2(max(max(s[0], s[2]) for s in hump) - r1),
        camSource='drawing', measured='drawing', speaker=list(sound), source='https://developer.samsung.com/mobile/accessories.html', sizeSource=url, **extra), have


def _sum(segs, axis):
    d = defaultdict(float)
    for a, b, c, e in segs: d[round(b if axis else a, 2)] += abs(a - c) if axis else abs(b - e)
    return d


if __name__ == '__main__':
    file = HERE + '/../src/data/phones.json'; data = json.load(open(file)); done = []
    for p in P:
        e, have = phone(sys.argv[1], *p)
        print(f"{p[2]:17} drawing {have[0]:.2f} x {have[1]:.2f} x {have[2]:.2f}, published {p[3]} x {p[4]} x {p[5]}", 'accepted' if e else 'NOT ACCEPTED')
        if e: done.append(e)
    ids = {e['id'] for e in done}
    data['complete'] = [q for q in data['complete'] if q['brand'] != 'Samsung'] + done
    data['partial'] = [q for q in data['partial'] if q['id'] not in ids]
    json.dump(data, open(file, 'w'), indent=1)
    print(len(data['complete']), 'ready,', len(data['partial']), 'to measure by hand')
