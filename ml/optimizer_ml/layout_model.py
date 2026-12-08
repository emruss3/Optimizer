"""Layout model v1: writes a subdivision's streets and the lots along each street.

Input  : the site outline, the lot module (width, depth), a yield bucket, the roads that already exist beside the site, and
         (format 5, holds_ctx) the land the engine holds out: flood hazard area and wetland.
Output : lots along the existing roads, then every new street as a line with the lots along each of its sides,
         each lot as (gap, width, depth). Lots written in order along one side of a street cannot overlap one another.

Sequence:
  BOS, yield, lot width, lot depth, outline points, SEP,
  then per road (existing roads first, then new streets, longest first):
      XSTREET or STREET, points, SIDE_L, front, (gap, width, depth)*, SIDE_R, front, (gap, width, depth)*
  EOS

Everything is in feet, relative to the site centre. The model is trained on recorded subdivisions. It does not decide
which lots count: resolve() turns its bands into lots that do not overlap, lie on the site and off the street, and
meet the lot standard. The database applies the same steps before a plan is shown.

Run:  python layout_model.py train <minutes> <export files...>
      python layout_model.py ref <export files...>      (how many built lots survive the format and the checks)
"""
import json, math, os, random, re, sys, time

import torch
import torch.nn as nn
import torch.nn.functional as F
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import substring, unary_union

DEV = torch.device('cuda' if torch.cuda.is_available() else 'cpu')

# ---- vocabulary -------------------------------------------------------------------------------------------------
PAD, BOS, SEP, EOS, STREET, XSTREET, SIDE_L, SIDE_R = range(8)
XSTUB = SIDE_R                      # format 4 has no lot sides, so this number marks a boundary run beside vacant land (a street may end there)
Y0, NY, YBIN = 8, 24, 0.05          # yield bucket: lots as a share of (site area / lot module area)
C0, NC, CBIN = Y0 + NY, 480, 10     # coordinates: 10 ft bins, +-2400 ft from the site centre
W0, NW, WBIN = C0 + NC, 400, 1      # lot width along the street: 1 ft bins
D0, ND, DBIN = W0 + NW, 120, 5      # lot depth: 5 ft bins
G0, NG, GBIN = D0 + ND, 240, 5      # gap before a lot along the street: 5 ft bins
F0, NF, FBIN = G0 + NG, 24, 5       # distance from the street line to the front of its lots: 5 ft bins
V1 = F0 + NF                        # vocabulary of format 1 (no engine labels)
CLEAN_Y, CLEAN_N, CLEAN_U = V1, V1 + 1, V1 + 2   # the engine's verdict on the built streets: code-clean, not, unknown
V2 = V1 + 3                         # vocabulary of format 2
# format 4, streets as paths: where the street starts (which line already on the plan), then turn and length for each
# straight piece, then how it ends (free, or on another line)
A0, NA = V2, 40                     # anchor: 0 = the site boundary, then the given roads, then the new streets in order
T0, NT, TBIN = A0 + NA, 72, 5.0     # turn from the anchor line's direction (first piece) or the previous piece: 5 degree bins
L0, NL, LBIN = T0 + NT, 200, 10.0   # length of a straight piece: 10 ft bins
END_FREE, END_ON = L0 + NL, L0 + NL + 1
V = END_ON + 1
# format 5 (holds_ctx): land the engine holds out of the plan (FEMA flood hazard area, mapped wetland) is given after the
# outline, each piece as HOLD then its points. The token sits past the format-4 vocabulary so older checkpoints still load.
HOLD = V
V_HOLDS = V + 1

# Settings. Model and training sizes are choices for this run. The lot standard is the one the rule engine is
# replayed with (module width and depth from the plat, minimum area = the smaller of the plat's small-lot area and
# 95% of the module), so the model and the engine are held to the same lots.
CFG = dict(
    ctx=640, max_boundary_pts=40, max_roads=16, max_street_pts=24, max_new_streets=12,
    d_model=192, heads=6, layers=6, dropout=0.1,
    batch=12, lr=3e-4, weight_decay=0.05, warmup=100, val_sites=100, eval_every=100,
    temp=0.8, topk=20, tries=4, yield_pcts=[0.75, 0.9, 0.95, 0.99],
    module_round_ft=5, min_area_module_share=0.95,   # as training.fn_ai_site_opts
    engine_labels=False,    # format 2: the yield bucket is the engine's lot count on the built streets, with its code-clean verdict
    lots=True,              # False = streets only: the model writes the new streets and the engine cuts every lot
    frontage_ctx=False,     # format 3: the given context is the engine's own reading of the site's access (the boundary runs
                            # that front a public street, and adjoining street stubs) instead of mapped roads outside the site
    max_ctx_lines=12,       # frontage runs and stubs given, longest first
    split_stubs=False,      # frontage runs and vacant-land runs are given as two kinds of line (a street may start on the first only)
    turtle=False,           # format 4: each new street is written as a path from a line already on the plan (see street_plan)
    patience=None,          # stop training when the validation loss has not improved for this many checks in a row (None = run the full time)
    plan_loss=False,        # train on the plan's tokens only: the site and its context are given, the model never writes them
    canon_frame=False,      # the site is shown long side across (four views: turned half round, mirrored) instead of at any angle
    frame_jitter_deg=8.0,   # training only: each view is turned by up to this much
    stay_inside=False,      # generation, format 4: a street's first piece heads into the site, and every piece is cut where it first leaves it
    enter_probe_ft=20.0,    # how far along its first piece a street must already be inside the site
    end_on_within_ft=None,  # generation, format 4: a street may end on a line only when it has come this close to it (None = any line)
    min_street_cover=None,  # generation, format 4: the layout is not finished until its new streets reach this share of
                            # site area / (two lot depths + right-of-way); built layouts: 0.50 at the 10th percentile, 0.71 at the 25th, 0.90 median
    attach_tol=30.0,        # a street end this close to a line counts as on it (mapped streets and plat lines do not meet to the foot)
    attach_far=200.0,       # a street that touches nothing is taken to enter at the boundary when it comes this close to it
    max_segments=14,        # straight pieces per street
    connect=False,          # generation: every new street starts on the frontage, a stub or an earlier street
    connect_end_ft=40.0,    # generation: a street end this close to another line is closed onto it
    scale_aug=0.0,          # training only: each example is also shown a little larger or smaller (0.15 = up to 15% either way)
    strict_width=True,      # model lots must be at least the module width (the engine's standard lot)
    inner_margin_row=0.5,   # a street counts as on the site when it is at least this many right-of-way widths inside the outline
    min_street_ft=30.0,     # shorter pieces of street are not kept
    existing_inside_share=0.5,   # a mapped street with less than this share of its length inside the site is an existing road
    min_band_depth=20.0, min_lot_w=10.0,   # numerical guards: thinner pieces are not lots
    match_min=50,           # a recorded lot is used when at least this % of it matched its street band
    reach_tol=3.0,          # a kept lot must still reach its street to within this many feet
    holds_ctx=False,        # format 5: the site's held land (flood hazard area, wetland) is given with the outline
    max_holds=6,            # held pieces given, largest first
    max_hold_pts=12,        # points per held piece
    hold_min_sf=2000.0,     # smaller held pieces are left out (the engine also ignores slivers)
)


def ctok(v): return C0 + max(0, min(NC - 1, round(v / CBIN) + NC // 2))
def unc(t): return (t - C0 - NC // 2) * CBIN
def wtok(v): return W0 + max(1, min(NW - 1, round(v / WBIN)))
def dtok(v): return D0 + max(1, min(ND - 1, round(v / DBIN)))
def ytok(v): return Y0 + NY - 1 if v is None else Y0 + max(0, min(NY - 2, round(v / YBIN)))   # the last bucket means "not known"
def ftok(v): return F0 + max(0, min(NF - 1, round(v / FBIN)))


# ---- geometry helpers -------------------------------------------------------------------------------------------
def signed_area(b):
    return sum(b[i][0] * b[(i + 1) % len(b)][1] - b[(i + 1) % len(b)][0] * b[i][1] for i in range(len(b))) / 2


def line_len(line):
    return sum(math.dist(line[i], line[i + 1]) for i in range(len(line) - 1))


def xf(pt, th, mir):
    x, y = pt
    if mir:
        x = -x
    c, s = math.cos(th), math.sin(th)
    return x * c - y * s, x * s + y * c


def xf_inv(pt, th, mir):
    x, y = pt
    c, s = math.cos(-th), math.sin(-th)
    x, y = x * c - y * s, x * s + y * c
    return (-x if mir else x), y


def frame_angle(s):
    """Direction of the long side of the smallest rectangle around the site's outline (radians)."""
    if 'th0' not in s:
        try:
            c = list(Polygon(s['b']).minimum_rotated_rectangle.exterior.coords)
            e1, e2 = (c[1][0] - c[0][0], c[1][1] - c[0][1]), (c[2][0] - c[1][0], c[2][1] - c[1][1])
            e = e1 if math.hypot(*e1) >= math.hypot(*e2) else e2
            s['th0'] = math.atan2(e[1], e[0])
        except Exception:
            s['th0'] = 0.0
    return s['th0']


def view_of(s, cfg, view=0, jitter=0.0):
    """Rotation and mirror of one of the four standard views of a site (canon_frame); otherwise the site as given."""
    if not cfg.get('canon_frame'):
        return 0.0, False
    mir = view % 4 >= 2
    th0 = frame_angle(s)
    return (th0 if mir else -th0) + (math.pi if view % 2 else 0.0) + jitter, mir


def poly_of(b):
    P = Polygon(b).buffer(0)
    if P.geom_type != 'Polygon':
        P = max(getattr(P, 'geoms', [P]), key=lambda g: g.area) if not P.is_empty else P
    return P


def lines_of(g):
    if g.is_empty:
        return []
    if g.geom_type == 'LineString':
        return [g]
    return [x for x in getattr(g, 'geoms', []) if x.geom_type == 'LineString']


def simplify_to(g, n, tols=(0, 20, 30, 45, 70, 100, 150)):
    for t in tols:
        h = g.simplify(t) if t else g
        pts = list(h.exterior.coords)[:-1] if h.geom_type == 'Polygon' else list(h.coords)
        if len(pts) <= n:
            return pts
    return None


def parse_polys_field(txt):
    """Polygons written as 'x y,x y,...;x y,...' (one ring each)."""
    out = []
    for part in (txt or '').split(';'):
        pts = [tuple(map(float, q.split())) for q in part.split(',') if q.strip()]
        if len(pts) >= 3:
            out.append(pts)
    return out


def holds_of(rings, P, cfg):
    """Held pieces inside the site outline P, largest first, each simplified to at most max_hold_pts points."""
    out = []
    for r in rings:
        try:
            g = Polygon(r).buffer(0).intersection(P)
        except Exception:
            continue
        for q in getattr(g, 'geoms', [g]):
            if q.geom_type == 'Polygon' and q.area >= cfg['hold_min_sf']:
                pts = simplify_to(q, cfg['max_hold_pts'], tols=(0, 10, 20, 30, 45, 70, 100, 150, 250))
                if pts:
                    out.append((q.area, pts))
    out.sort(key=lambda t: -t[0])
    return [pts for _, pts in out[:cfg['max_holds']]]


def hold_frame(s, th=0.0, mir=False, sc=1.0):
    return [[xf((x * sc, y * sc), th, mir) for x, y in h] for h in (s.get('holds') or [])]


def context_lines(geoms, cfg, rw, front=None, kind=None):
    """Frontage runs and stubs as context roads: joined where they touch, simplified, longest first. Each carries
    its kind: 'front' (a public street runs along it) or 'stub' (vacant land beside it). front = the frontage lines,
    to tell the kind of a joined line by what most of it lies on."""
    from shapely.ops import linemerge
    lines = [g for g in geoms if g is not None and not g.is_empty and g.length > 1]
    if not lines:
        return []
    near_front = unary_union([g for g in (front or []) if g is not None and not g.is_empty]).buffer(3) if front else None
    try:
        merged = linemerge(unary_union(lines))
    except Exception:
        merged = unary_union(lines)
    out = []
    for g in sorted(lines_of(merged), key=lambda q: -q.length)[:cfg['max_ctx_lines']]:
        c = simplify_to(g.simplify(5), cfg['max_street_pts'])
        if c and len(c) >= 2:
            k = kind or ('front' if near_front is None or g.intersection(near_front).length >= 0.5 * g.length else 'stub')
            out.append({'ctx': True, 'kind': k, 'line': c, 'len': LineString(c).length, 'lots': {1: [], -1: []}, 'front': {1: rw / 2, -1: rw / 2}})
    return out


def access_context(front, stubs, cfg, rw):
    if cfg.get('split_stubs'):
        return context_lines(front, cfg, rw, kind='front') + context_lines(stubs, cfg, rw, kind='stub')
    return context_lines(front + stubs, cfg, rw, front=front)


def parse_lines_field(txt):
    out = []
    for part in (txt or '').split(';'):
        pts = [tuple(map(float, q.split())) for q in part.split(',') if q.strip()]
        if len(pts) >= 2:
            out.append(LineString(pts))
    return out


def canon(s, th=0.0, mir=False, sc=1.0):
    """The site in a standard form: outline counter-clockwise from its top point; existing roads first, then new
    streets, longest first; each line runs from its upper end; lots keyed by side (1 = left of the line's direction).
    sc scales every length (training only)."""
    if sc != 1.0:
        s = dict(s, b=[(x * sc, y * sc) for x, y in s['b']],
                 roads=[dict(r, line=[(x * sc, y * sc) for x, y in r['line']], len=r['len'] * sc,
                             lots={sd: [(a * sc, bb * sc, dep * sc) for a, bb, dep in r['lots'][sd]] for sd in (1, -1)},
                             front={sd: r['front'][sd] * sc for sd in (1, -1)}) for r in s['roads']])
    b = [xf(p, th, mir) for p in s['b']]
    if signed_area(b) < 0:
        b.reverse()
    i0 = max(range(len(b)), key=lambda i: (b[i][1], -b[i][0]))
    b = b[i0:] + b[:i0]
    items = []
    for r in s['roads']:
        ln = [xf(p, th, mir) for p in r['line']]
        L = r['len']
        flip = (ln[-1][1], -ln[-1][0]) > (ln[0][1], -ln[0][0])
        if flip:
            ln.reverse()
        lots, front = {}, {}
        for side in (1, -1):
            ns = side * (-1 if mir else 1) * (-1 if flip else 1)
            lots[ns] = sorted(((L - bb, L - a, dep) if flip else (a, bb, dep)) for a, bb, dep in r['lots'][side])
            front[ns] = r['front'][side]
        items.append({'ctx': r['ctx'], 'line': ln, 'len': L, 'lots': lots, 'front': front})
    items.sort(key=lambda t: (not t['ctx'], -t['len']))
    return b, items


# ---- encoding ---------------------------------------------------------------------------------------------------
def prefix_tokens(s, b, y, cfg=None, clean=None, sc=1.0, holds=None):
    seq = [BOS]
    if cfg and cfg.get('engine_labels'):
        seq.append(CLEAN_U if clean is None else CLEAN_Y if clean else CLEAN_N)
    seq += [ytok(y), wtok(s['w'] * sc), dtok(s['d'] * sc)]
    for x, yy in b:
        seq += [ctok(x), ctok(yy)]
    if cfg and cfg.get('holds_ctx'):
        for h in holds or []:
            seq.append(HOLD)
            for x, yy in h:
                seq += [ctok(x), ctok(yy)]
    seq.append(SEP)
    return seq


def road_tokens(ctx, line):
    out = [XSTREET if ctx else STREET]
    for x, y in line:
        out += [ctok(x), ctok(y)]
    return out


def encode(s, cfg, th=0.0, mir=False, sc=1.0):
    if cfg.get('turtle'):
        return turtle_encode(s, cfg, th, mir, sc)[0]
    b, roads = canon(s, th, mir, sc)
    seq = prefix_tokens(s, b, s['yield'], cfg, s.get('clean'), sc, hold_frame(s, th, mir, sc))
    for r in roads:
        seq += road_tokens(r['ctx'], r['line'])
        if not cfg.get('lots', True):
            continue                                 # streets only
        for side, tok in ((1, SIDE_L), (-1, SIDE_R)):
            seq += [tok, ftok(r['front'][side])]
            pos = 0.0                               # where the previous lot ends once decoded: rounding cannot build up
            for a, bb, dep in r['lots'][side]:
                g = min(NG - 1, max(0, round((a - pos) / GBIN)))
                a_dec = pos + g * GBIN
                w = min(NW - 1, round((bb - a_dec) / WBIN))
                if w * WBIN < cfg['min_lot_w']:
                    continue
                seq += [G0 + g, W0 + w, dtok(dep)]
                pos = a_dec + w * WBIN
    seq.append(EOS)
    return seq


def decode(seq):
    """Tokens back to roads and lots. Tolerates a sequence that stops early."""
    i = seq.index(SEP) + 1
    roads = []
    while i < len(seq) and seq[i] in (STREET, XSTREET):
        r = {'ctx': seq[i] == XSTREET, 'line': [], 'lots': {1: [], -1: []}, 'front': {1: 0.0, -1: 0.0}}
        i += 1
        while i + 1 < len(seq) and C0 <= seq[i] < C0 + NC and C0 <= seq[i + 1] < C0 + NC:
            if not r['line'] or r['line'][-1] != (unc(seq[i]), unc(seq[i + 1])):
                r['line'].append((unc(seq[i]), unc(seq[i + 1])))
            i += 2
        for side, tok in ((1, SIDE_L), (-1, SIDE_R)):
            if i + 1 < len(seq) and seq[i] == tok and F0 <= seq[i + 1] < F0 + NF:
                r['front'][side] = (seq[i + 1] - F0) * FBIN
                i += 2
                pos = 0.0
                while i + 2 < len(seq) and G0 <= seq[i] < G0 + NG:
                    a = pos + (seq[i] - G0) * GBIN
                    pos = a + (seq[i + 1] - W0) * WBIN
                    r['lots'][side].append((a, pos, (seq[i + 2] - D0) * DBIN))
                    i += 3
        r['len'] = line_len(r['line']) if len(r['line']) >= 2 else 0.0
        roads.append(r)
    return roads


# ---- data -------------------------------------------------------------------------------------------------------
def read_export(path):
    raw = open(path).read()
    m = re.search(r'\[\{.*\}\]', raw, re.S)          # a saved query result wraps the text in JSON
    if m:
        try:
            return json.loads(m.group(0).encode().decode('unicode_escape'))[0]['txt'].split('\n')
        except Exception:
            pass
    return raw.split('\n')


def parse_site(p, cfg):
    """One plat: split|key|w|d|row_w|area_p10|outline|streets|lots|n_total  (training.fn_layout_export_v2)."""
    b = [tuple(map(float, q.split())) for q in p[6].split(';')]
    if b[0] == b[-1]:
        b = b[:-1]
    if len(b) < 3:
        return 'outline'
    P = poly_of(b)
    if P.is_empty or P.area < 1:
        return 'outline'
    b = simplify_to(P, cfg['max_boundary_pts'])
    if b is None:
        return 'outline_points'
    if max(math.hypot(*pt) for pt in b) > CBIN * (NC // 2 - 5):
        return 'too_large'
    P_s = poly_of(b)                              # the outline as the model sees it
    rw = float(p[4] or 50)
    raw = {}
    for q in p[8].split(';'):
        v = q.split()
        if len(v) == 7:
            raw.setdefault(int(v[0]), []).append((int(v[1]),) + tuple(float(x) for x in v[2:]))
    n_all = sum(len(v) for v in raw.values())
    inner = P.buffer(-cfg['inner_margin_row'] * rw)
    roads, n_fmt, widths, depths = [], 0, [], []
    for k, item in enumerate(p[7].split(';'), 1):
        tl, _, pts = item.partition('@')
        pts = [tuple(map(float, q.split())) for q in pts.split(',')]
        if len(pts) < 2:
            continue
        ln = LineString(pts)
        if ln.length < 1:
            continue
        sc = ln.length / float(tl) if float(tl or 0) > 0 else 1.0     # lot positions were measured on the unsimplified street
        parts = []
        if ln.length >= cfg['min_street_ft']:
            # a mapped street that lies mostly outside the site is an existing road (given to the model); one that lies
            # mostly inside is a street of the subdivision (the model must write it, entrance included)
            ctx = ln.intersection(inner).length < cfg['existing_inside_share'] * ln.length
            c = simplify_to(ln, cfg['max_street_pts'])
            if c is None:
                return 'street_points'
            parts.append({'ctx': ctx, 'line': c, 'g': LineString(c), 'lots': {1: [], -1: []}, 'f': {1: [], -1: []}})
        for side, c, cd, f, area, match in raw.get(k, []):
            if not parts or match < cfg['match_min']:
                continue
            dep = 2 * (cd - f)                    # a band of the lot's own area, centred where the lot is
            if dep < cfg['min_band_depth']:
                continue
            w = area / dep
            if not cfg['min_lot_w'] <= w < NW * WBIN:
                continue
            pt = ln.interpolate(min(c * sc, ln.length))
            part = min(parts, key=lambda q: q['g'].distance(pt))
            pos = part['g'].project(pt)
            part['lots'][side].append((pos - w / 2, pos + w / 2, dep))
            part['f'][side].append(f)
            n_fmt += 1
            widths.append(w)
            depths.append(dep)
        for q in parts:
            if q['ctx'] or q['lots'][1] or q['lots'][-1] or q['g'].length >= rw:
                med = lambda v: sorted(v)[len(v) // 2] if v else rw / 2
                roads.append({'ctx': q['ctx'], 'line': q['line'], 'len': q['g'].length,
                              'lots': {sd: sorted(q['lots'][sd]) for sd in (1, -1)}, 'front': {sd: med(q['f'][sd]) for sd in (1, -1)}})
    holds = holds_of(parse_polys_field(p[14]), P_s, cfg) if cfg.get('holds_ctx') and len(p) >= 15 else []
    if cfg.get('frontage_ctx'):
        if len(p) < 14 or not (p[12] or p[13]):
            return 'no_frontage'
        roads = [r for r in roads if not r['ctx']] + access_context(parse_lines_field(p[12]), parse_lines_field(p[13]), cfg, rw)
        if not any(not r['ctx'] for r in roads):
            return 'no_new_street'
    if not roads or not n_fmt:
        return 'no_lots'
    plan, dropped_ft = None, 0.0
    if cfg.get('turtle'):
        ctx_roads = [r for r in roads if r['ctx']][:NA - 1 - cfg['max_new_streets']]
        plan, dropped_ft = street_plan(P_s, [r['line'] for r in ctx_roads], [r['line'] for r in roads if not r['ctx']], cfg)
        plan = plan[:cfg['max_new_streets']]
        if not plan:
            return 'no_new_street'
        roads = ctx_roads + [{'ctx': False, 'line': it['line'], 'len': LineString(it['line']).length, 'lots': {1: [], -1: []},
                              'front': {1: rw / 2, -1: rw / 2}} for it in plan]
    if len(roads) > cfg['max_roads']:
        return 'roads'
    w, d = float(p[2] or 0), float(p[3] or 0)
    if w < 10 or d < 10:                          # no module on record: take it from the lots themselves
        w, d = sorted(widths)[len(widths) // 2], sorted(depths)[len(depths) // 2]
    mr = cfg['module_round_ft']
    w, d = round(w / mr) * mr, round(d / mr) * mr
    amin = float(p[5] or 0) or cfg['min_area_module_share'] * w * d
    s = {'split': p[0], 'key': p[1], 'w': w, 'd': d, 'rw': rw, 'min_sf': round(min(amin, cfg['min_area_module_share'] * w * d)),
         'b': b, 'roads': roads, 'n_fmt': n_fmt, 'n_total': int(p[9] or n_all), 'area': P.area, 'radius': max(math.hypot(*pt) for pt in b),
         'plan': plan, 'dropped_ft': dropped_ft, 'holds': holds}
    s['yield'] = n_fmt / max(1.0, P.area / (w * d))
    if cfg.get('engine_labels'):
        if len(p) >= 12 and p[10] != '':
            s['yield'], s['clean'] = float(p[10]) / max(1.0, P.area / (w * d)), p[11] == '1'
        else:
            s['clean'], s['yield'] = None, None     # no engine run for this site: the model is told verdict and yield are unknown
    if len(encode(s, cfg)) > cfg['ctx']:
        return 'too_long'
    return s


def parse_lines(lines, cfg):
    sites, drop = [], {}
    for line in lines:
        p = line.strip().split('|')
        if len(p) not in (10, 12, 14, 15) or not p[6] or not p[7] or not p[8]:
            if line.strip():
                drop['fields'] = drop.get('fields', 0) + 1
            continue
        try:
            s = parse_site(p, cfg)
        except Exception as e:
            s = 'error:' + type(e).__name__
        if isinstance(s, str):
            drop[s] = drop.get(s, 0) + 1
            if p[0] != 'train':
                drop[p[0] + '_dropped'] = drop.get(p[0] + '_dropped', 0) + 1
        else:
            sites.append(s)
    return sites, drop


# ---- streets as paths from an anchor ----------------------------------------------------------------------------
def street_plan(P, ctx, new, cfg):
    """The order in which a layout's streets can be drawn so that each starts on something already there.
    Lines already there: the site boundary (anchor 0), the given roads (1..m), then each street as it is placed.
    A street is cut to the site; it is placed when one of its ends lies on a line already there (a road or street
    before the bare boundary), starting from that end; a street that only crosses a placed line is split there;
    a street that touches nothing is taken to enter at the nearest boundary point, or left out when too far.
    Returns the placed streets as {'line', 'a0' (start anchor), 'a1' (end anchor or None)} and the length left out."""
    from shapely.ops import nearest_points
    tol = cfg['attach_tol']
    ring = LineString(list(P.exterior.coords))
    placed = [ring] + [LineString(c) for c in ctx]
    site = P.buffer(2)
    todo = []
    for ln in new:
        try:
            pieces = lines_of(LineString(ln).intersection(site))
        except Exception:
            pieces = []
        todo += [list(g.coords) for g in pieces if g.length >= cfg['min_street_ft']]
    items, dropped, guard = [], 0.0, 0

    def nearest(pt):
        best = None
        for j, l in enumerate(placed):
            d = l.distance(pt)
            if d <= tol and (best is None or (j == 0, d) < best[0]):
                best = ((j == 0, d), j)
        return None if best is None else best[1]

    while todo and guard < 300:
        guard += 1
        cands = []
        for i, u in enumerate(todo):
            a0, a1 = nearest(Point(u[0])), nearest(Point(u[-1]))
            if a0 is None and a1 is None:
                continue
            if a0 is None or (a1 is not None and a1 > 0 and a0 == 0):
                u, a0, a1 = u[::-1], a1, a0
            cands.append((LineString(u).length, i, u, a0, a1))
        if cands:
            _, i, u, a0, a1 = max(cands, key=lambda c: c[0])
            todo.pop(i)
            items.append({'line': u, 'a0': a0, 'a1': a1})
            placed.append(LineString(u))
            continue
        done = False
        for i, u in enumerate(todo):                 # split a street where it crosses or touches a placed road or street
            lu = LineString(u)
            for j in range(1, len(placed)):
                if lu.distance(placed[j]) <= tol / 2:
                    t = lu.project(nearest_points(lu, placed[j])[0])
                    if cfg['min_street_ft'] < t < lu.length - cfg['min_street_ft']:
                        todo.pop(i)
                        todo += [list(substring(lu, 0, t).coords)[::-1], list(substring(lu, t, lu.length).coords)]
                        done = True
                        break
            if done:
                break
        if done:
            continue
        best = None                                  # nothing touches: the end nearest the boundary is taken as the way in
        for i, u in enumerate(todo):
            for v in (u, u[::-1]):
                d = ring.distance(Point(v[0]))
                if best is None or d < best[0]:
                    best = (d, i, v)
        if best is not None and best[0] <= cfg['attach_far']:
            _, i, v = best
            todo.pop(i)
            items.append({'line': v, 'a0': 0, 'a1': nearest(Point(v[-1]))})
            placed.append(LineString(v))
        else:
            dropped += sum(LineString(u).length for u in todo)
            todo = []
    return items, dropped


def tangent(line, t):
    a, b = line.interpolate(max(0.0, t - 1.0)), line.interpolate(min(line.length, t + 1.0))
    return math.atan2(b.y - a.y, b.x - a.x)


def turtle_frame(s, th=0.0, mir=False, sc=1.0):
    """Outline (counter-clockwise from its top point), given roads and planned streets in one frame."""
    f = lambda pt: xf((pt[0] * sc, pt[1] * sc), th, mir)
    b = [f(p) for p in s['b']]
    if signed_area(b) < 0:
        b.reverse()
    i0 = max(range(len(b)), key=lambda i: (b[i][1], -b[i][0]))
    b = b[i0:] + b[:i0]
    ctx = [[f(p) for p in r['line']] for r in s['roads'] if r['ctx']]
    plan = [dict(it, line=[f(p) for p in it['line']]) for it in (s.get('plan') or [])]
    return b, ctx, plan


def ctx_kinds(s):
    return [r.get('kind', 'front') for r in s['roads'] if r['ctx']]


def ctx_tokens(cfg, kind, line):
    out = road_tokens(True, line)
    if cfg.get('split_stubs') and kind == 'stub':
        out[0] = XSTUB
    return out


def turtle_street(line, a0, a1, placed):
    """Tokens of one street and the line a reader of those tokens rebuilds. Each piece is aimed from where the
    rebuilt street has got to at the true next corner, so rounding never builds up along the street."""
    A = placed[a0]
    t = A.project(Point(unc(ctok(line[0][0])), unc(ctok(line[0][1]))))
    st = A.interpolate(t)
    cur, head = (st.x, st.y), tangent(A, t)
    toks, dec = [STREET, A0 + a0, ctok(line[0][0]), ctok(line[0][1])], [cur]
    for v in line[1:]:
        dx, dy = v[0] - cur[0], v[1] - cur[1]
        dist = math.hypot(dx, dy)
        if dist < LBIN / 2:
            continue
        k = round(((math.degrees(math.atan2(dy, dx) - head) + 180) % 360 - 180) / TBIN)
        k = -NT // 2 if k == NT // 2 else k
        head += math.radians(k * TBIN)
        n = max(1, min(NL - 1, round(dist / LBIN)))
        cur = (cur[0] + n * LBIN * math.cos(head), cur[1] + n * LBIN * math.sin(head))
        toks += [T0 + k + NT // 2, L0 + n]
        dec.append(cur)
    if len(dec) < 2:
        return None, None
    if a1 is not None:
        q = placed[a1].interpolate(placed[a1].project(Point(dec[-1])))
        dec[-1] = (q.x, q.y)
        toks += [END_ON, A0 + a1]
    else:
        toks.append(END_FREE)
    if LineString(dec).length < 1:
        return None, None
    return toks, dec


def turtle_encode(s, cfg, th=0.0, mir=False, sc=1.0):
    """Tokens of a site in format 4, and the streets a reader of the tokens rebuilds."""
    b, ctx, plan = turtle_frame(s, th, mir, sc)
    seq = prefix_tokens(s, b, s['yield'], cfg, s.get('clean'), sc, hold_frame(s, th, mir, sc))
    placed = [LineString(b + [b[0]])]
    for c, k in zip(ctx, ctx_kinds(s)):
        seq += ctx_tokens(cfg, k, c)
        placed.append(LineString(c))
    rebuilt, m = [], len(placed)
    remap = {j: j for j in range(m)}                 # anchors of streets left out shift down
    for i, it in enumerate(plan):
        a0, a1 = remap.get(it['a0']), remap.get(it['a1']) if it['a1'] is not None else None
        if a0 is None:
            continue
        toks, dec = turtle_street(it['line'], a0, a1, placed)
        if toks is None:
            continue
        seq += toks
        remap[m + i] = len(placed)
        placed.append(LineString(dec))
        rebuilt.append((it['line'], dec))
    seq.append(EOS)
    return seq, rebuilt


@torch.no_grad()
def turtle_generate(model, s, cfg, y, view=0):
    """One layout in format 4: every street the model writes starts on a line already on the plan. With canon_frame
    the model sees the site in one of its four standard views; the layout comes back in the site's own frame."""
    th, mir = view_of(s, cfg, view)
    b, ctx, _ = turtle_frame(s, th, mir)
    P = poly_of(b)
    inside = P.buffer(5)
    ring = LineString(b + [b[0]])
    placed = [ring] + [LineString(c) for c in ctx]
    toks = prefix_tokens(s, b, y, cfg, True, holds=hold_frame(s, th, mir))
    kinds = ctx_kinds(s)
    for c, k in zip(ctx, kinds):
        toks += ctx_tokens(cfg, k, c)
    g = Gen(model, cfg, toks)
    fronts = [A0 + 1 + i for i, k in enumerate(kinds) if k == 'front']
    m = len(placed)
    f = (ftok(s['rw'] / 2) - F0) * FBIN
    out = [{'ctx': True, 'line': c, 'len': line_len(c), 'lots': {1: [], -1: []}, 'front': {1: f, -1: f}} for c in ctx]
    n_new, total = 0, 0.0
    need = (cfg.get('min_street_cover') or 0.0) * P.area / (2 * s['d'] + s['rw'])
    while n_new < cfg['max_new_streets'] and len(placed) < NA and g.room(12):
        if total >= need and g.pick([STREET, EOS]) == EOS:      # below the cover asked for, the layout goes on
            break
        g.push(STREET)
        # a street starts on a public frontage or an earlier street; on the bare boundary only when the site has no frontage on record
        a = g.pick((fronts + list(range(A0 + m, A0 + len(placed)))) or list(range(A0, A0 + len(placed))))
        g.push(a)
        tx = g.pick(COORDS)
        g.push(tx)
        ty = g.pick(COORDS)
        g.push(ty)
        A = placed[a - A0]
        t = A.project(Point(unc(tx), unc(ty)))
        st = A.interpolate(t)
        cur, head, dec = (st.x, st.y), tangent(A, t), [(st.x, st.y)]
        while True:
            full = len(dec) > cfg['max_segments'] or not g.room(6)
            turns = [] if full else list(range(T0, T0 + NT))
            if turns and len(dec) == 1 and cfg.get('stay_inside'):       # the first piece heads into the site
                pr = cfg['enter_probe_ft']
                turns = [tk for tk in turns if P.contains(Point(cur[0] + pr * math.cos(head + math.radians((tk - T0 - NT // 2) * TBIN)),
                                                                cur[1] + pr * math.sin(head + math.radians((tk - T0 - NT // 2) * TBIN))))] or turns
            near = list(range(len(placed)))
            if cfg.get('end_on_within_ft') is not None and len(dec) >= 2:
                near = [j for j, l in enumerate(placed) if l.distance(Point(cur)) <= cfg['end_on_within_ft']]
            opts = turns + ([END_FREE] + ([END_ON] if near else []) if len(dec) >= 2 else [])
            if not opts:
                break
            tk = g.pick(opts)
            if tk == END_FREE:
                g.push(tk)
                break
            if tk == END_ON:
                g.push(tk)
                a1 = g.pick([A0 + j for j in near])
                g.push(a1)
                q = placed[a1 - A0].interpolate(placed[a1 - A0].project(Point(dec[-1])))
                dec[-1] = (q.x, q.y)
                break
            g.push(tk)
            lt = g.pick(range(L0 + 1, L0 + NL))
            g.push(lt)
            head += math.radians((tk - T0 - NT // 2) * TBIN)
            prev = cur
            cur = (cur[0] + (lt - L0) * LBIN * math.cos(head), cur[1] + (lt - L0) * LBIN * math.sin(head))
            if not inside.contains(LineString([prev, cur]) if cfg.get('stay_inside') else Point(cur)):      # a street ends where it leaves the site
                hit = LineString([prev, cur]).intersection(ring)
                pts = [q for q in getattr(hit, 'geoms', [hit]) if q.geom_type == 'Point'] if not hit.is_empty else []
                if cfg.get('stay_inside'):           # the first crossing past the start (a street that starts on the boundary touches it there)
                    pts = [q for q in pts if q.distance(Point(prev)) > 1.0]
                if pts:
                    q = min(pts, key=lambda q: q.distance(Point(prev)))
                    cur = (q.x, q.y)
                elif cfg.get('stay_inside'):
                    cur = prev
                dec.append(cur)
                if g.room(2):
                    g.push([END_ON, A0])
                break
            dec.append(cur)
        dec = [dec[i] for i in range(len(dec)) if i == 0 or math.dist(dec[i], dec[i - 1]) > 0.5]
        if len(dec) < 2:
            break
        placed.append(LineString(dec))
        out.append({'ctx': False, 'line': dec, 'len': line_len(dec), 'lots': {1: [], -1: []}, 'front': {1: f, -1: f}})
        n_new += 1
        total += line_len(dec)
    if th or mir:
        for r in out:
            r['line'] = [xf_inv(q, th, mir) for q in r['line']]
    return out


def turtle_roundtrip(sites, cfg):
    """How much of the built street length the format reproduces: share rebuilt within 20 ft, and share left out."""
    tot = ok = left = 0.0
    for s in sites:
        _, rebuilt = turtle_encode(s, cfg)
        left += s.get('dropped_ft') or 0.0
        placed = sum(LineString(it['line']).length for it in s['plan'])
        got = 0.0
        for true, dec in rebuilt:
            L = LineString(true).length
            got += L
            if LineString(true).hausdorff_distance(LineString(dec)) <= 20:
                ok += L
        left += placed - got
        tot += placed + (s.get('dropped_ft') or 0.0)
    return {'street_ft': round(tot), 'rebuilt_within_20ft': round(ok / max(1.0, tot), 3), 'left_out': round(left / max(1.0, tot), 3)}


# ---- model ------------------------------------------------------------------------------------------------------
class Block(nn.Module):
    def __init__(self, d, h, drop):
        super().__init__()
        self.h, self.p = h, drop
        self.ln1 = nn.LayerNorm(d)
        self.qkv = nn.Linear(d, 3 * d)
        self.proj = nn.Linear(d, d)
        self.ln2 = nn.LayerNorm(d)
        self.mlp = nn.Sequential(nn.Linear(d, 4 * d), nn.GELU(), nn.Linear(4 * d, d))
        self.drop = nn.Dropout(drop)

    def forward(self, x, cache=None):
        B, T, D = x.shape
        q, k, v = self.qkv(self.ln1(x)).view(B, T, 3, self.h, D // self.h).permute(2, 0, 3, 1, 4)
        if cache is None:
            y = F.scaled_dot_product_attention(q, k, v, is_causal=True, dropout_p=self.p if self.training else 0.0)
        else:                                       # generation: keys and values of earlier tokens are kept
            if 'k' in cache:
                k = torch.cat([cache['k'], k], 2)
                v = torch.cat([cache['v'], v], 2)
            cache['k'], cache['v'] = k, v
            Tc = k.shape[2] - T
            mask = None if T == 1 else torch.ones(T, Tc + T, dtype=torch.bool, device=x.device).tril(Tc)
            y = F.scaled_dot_product_attention(q, k, v, attn_mask=mask)
        x = x + self.drop(self.proj(y.transpose(1, 2).reshape(B, T, D)))
        return x + self.drop(self.mlp(self.ln2(x)))


class LayoutModel(nn.Module):
    def __init__(self, cfg):
        super().__init__()
        d, v = cfg['d_model'], cfg.get('vocab', V)
        self.tok = nn.Embedding(v, d)
        self.pos = nn.Embedding(cfg['ctx'], d)
        self.blocks = nn.ModuleList([Block(d, cfg['heads'], cfg['dropout']) for _ in range(cfg['layers'])])
        self.ln = nn.LayerNorm(d)
        self.head = nn.Linear(d, v, bias=False)

    def forward(self, idx, caches=None, pos0=0):
        T = idx.shape[1]
        x = self.tok(idx) + self.pos(torch.arange(pos0, pos0 + T, device=idx.device))
        for i, b in enumerate(self.blocks):
            x = b(x, None if caches is None else caches[i])
        return self.head(self.ln(x))


def plan_start(q, cfg):
    """Index of the first token the model writes. Format 4: the first new street (or the end mark of a plan with
    none); other formats: whatever follows the site's outline."""
    for i, t in enumerate(q):
        if (t == STREET or t == EOS) if cfg.get('turtle') else t == SEP:
            return i if cfg.get('turtle') else i + 1
    return len(q)


def loss_of(model, seqs, cfg=None):
    T = max(len(q) for q in seqs)
    x = torch.full((len(seqs), T), PAD, dtype=torch.long)
    for i, q in enumerate(seqs):
        x[i, :len(q)] = torch.tensor(q)
    tgt = x[:, 1:].clone()
    if cfg and cfg.get('plan_loss'):
        for i, q in enumerate(seqs):
            tgt[i, :max(0, plan_start(q, cfg) - 1)] = PAD
    x, tgt = x.to(DEV), tgt.to(DEV)
    lg = model(x[:, :-1])
    return F.cross_entropy(lg.reshape(-1, lg.shape[-1]), tgt.reshape(-1), ignore_index=PAD)


# ---- generation -------------------------------------------------------------------------------------------------
class Gen:
    """Feeds tokens to the model one step at a time and keeps the next-token scores."""

    def __init__(self, model, cfg, toks):
        self.m, self.cfg = model, cfg
        self.caches = [dict() for _ in model.blocks]
        self.n, self.seq = 0, []
        self.push(toks)

    def room(self, k):
        return self.n + k <= self.cfg['ctx']

    def push(self, toks):
        toks = [toks] if isinstance(toks, int) else list(toks)
        self.logits = self.m(torch.tensor([toks], device=DEV), self.caches, self.n)[0, -1].float().cpu()
        self.n += len(toks)
        self.seq += toks

    def pick(self, allowed):
        allowed = list(allowed)
        lg = self.logits[allowed] / self.cfg['temp']
        if self.cfg['topk'] < len(allowed):
            kth = torch.topk(lg, self.cfg['topk']).values[-1]
            lg = lg.masked_fill(lg < kth, float('-inf'))
        return allowed[int(torch.multinomial(F.softmax(lg, -1), 1))]


COORDS = range(C0, C0 + NC)
DEPTHS = range(D0 + 1, D0 + ND)


def gen_side(g, L, stop, min_w):
    """Lots along one side of a road of length L. Only lots that fit on the road and meet the width can be written."""
    lots, pos = [], 0.0
    wmin = math.ceil(max(min_w, g.cfg['min_lot_w']) / WBIN)
    while g.room(5):
        gmax = int((L - wmin * WBIN - pos) // GBIN)
        t = g.pick(list(stop) + (list(range(G0, G0 + min(NG, gmax + 1))) if gmax >= 0 else []))
        if t in stop:
            break
        a = pos + (t - G0) * GBIN
        wmax = min(NW - 1, int((L - a) // WBIN))
        if wmax < wmin:
            break
        g.push(t)
        wt = g.pick(range(W0 + wmin, W0 + wmax + 1))
        g.push(wt)
        dt = g.pick(DEPTHS)
        g.push(dt)
        pos = a + (wt - W0) * WBIN
        lots.append((a, pos, (dt - D0) * DBIN))
    return lots


@torch.no_grad()
def generate(model, s, cfg, y, new_streets=None, view=0):
    """One layout for site s. Existing roads are given. new_streets = lines to use for the new streets (the model
    then writes only the lots); None = the model writes the new streets too. Returns roads as decode() does."""
    if cfg.get('turtle'):
        return turtle_generate(model, s, cfg, y, view)
    b, roads = canon(s)
    P = poly_of(b)
    min_w = s['w'] if cfg['strict_width'] else 0.0
    g = Gen(model, cfg, prefix_tokens(s, b, y, cfg, True, holds=hold_frame(s)))
    out = []

    def sides(r):
        for side, tok, stop in ((1, SIDE_L, (SIDE_R,)), (-1, SIDE_R, (XSTREET, STREET, EOS))):
            if not g.room(2):
                break
            g.push([tok, ftok(r['front'][side])])
            r['lots'][side] = gen_side(g, r['len'], stop, min_w)
        out.append(r)

    def road(ctx, line):
        f = (ftok(max(0.0, P.distance(LineString(line))) if ctx else s['rw'] / 2) - F0) * FBIN
        return {'ctx': ctx, 'line': line, 'len': line_len(line), 'lots': {1: [], -1: []}, 'front': {1: f, -1: f}}

    given = [(True, r['line']) for r in roads if r['ctx']] + [(False, l) for l in (new_streets or [])]
    with_lots = cfg.get('lots', True)
    for ctx, line in given:
        toks = road_tokens(ctx, line)
        if not g.room(len(toks) + 6):
            break
        g.push(toks)
        if with_lots:
            sides(road(ctx, line))
        else:
            out.append(road(ctx, line))
    if new_streets is None and not with_lots:
        # streets only: STREET, points, then the next STREET or the end
        while len([r for r in out if not r['ctx']]) < cfg['max_new_streets'] and g.room(8):
            if g.pick([STREET, EOS]) == EOS:
                break
            g.push(STREET)
            line = []
            while len(line) < cfg['max_street_pts'] and g.room(6):
                t = g.pick(list(COORDS) + ([STREET, EOS] if len(line) >= 2 else []))
                if t in (STREET, EOS):
                    break
                g.push(t)
                yy = g.pick(COORDS)
                g.push(yy)
                if not line or line[-1] != (unc(t), unc(yy)):
                    line.append((unc(t), unc(yy)))
            if len(line) < 2:
                break
            if cfg.get('connect'):
                line = attach(line, [LineString(r['line']) for r in out if len(r['line']) >= 2], cfg)
            out.append(road(False, line))
    elif new_streets is None:
        n_new = 0
        while n_new < cfg['max_new_streets'] and g.room(14):
            if g.pick([STREET, EOS]) == EOS:
                break
            g.push(STREET)
            line = []
            while True:
                full = len(line) >= cfg['max_street_pts'] or not g.room(10)
                if full and len(line) < 2:
                    break
                t = SIDE_L if full else g.pick(list(COORDS) + ([SIDE_L] if len(line) >= 2 else []))
                if t == SIDE_L:
                    break
                g.push(t)
                yy = g.pick(COORDS)
                g.push(yy)
                if not line or line[-1] != (unc(t), unc(yy)):      # a repeated point adds nothing and breaks the geometry library
                    line.append((unc(t), unc(yy)))
            if len(line) < 2:
                break
            n_new += 1
            sides(road(False, line))
    return out


def attach(line, others, cfg):
    """A new street starts on the nearest line already there (frontage, stub or earlier street), and an end that
    comes close to another line is closed onto it. Points are added at the ends only; the street is not re-routed."""
    if not others:
        return line
    for end in (0, -1):
        p = Point(line[end])
        near = min(others, key=lambda q: q.distance(p))
        d = near.distance(p)
        if d > 0.5 and (end == 0 or d <= cfg['connect_end_ft']):
            q = near.interpolate(near.project(p))
            line = [(q.x, q.y)] + line if end == 0 else line + [(q.x, q.y)]
    return line


def pack(s, cfg, roads, P):
    """Control with no model: lots of the module width and depth packed along both sides of every road given."""
    out = []
    for r in roads:
        f = (ftok(max(0.0, P.distance(LineString(r['line']))) if r['ctx'] else s['rw'] / 2) - F0) * FBIN
        n = int(r['len'] // s['w'])
        lots = [(k * s['w'], (k + 1) * s['w'], s['d']) for k in range(n)]
        out.append({'ctx': r['ctx'], 'line': r['line'], 'len': r['len'], 'lots': {1: lots, -1: list(lots)}, 'front': {1: f, -1: f}})
    return out


# ---- resolve: bands to lots that count --------------------------------------------------------------------------
def resolve(s, b, roads, cfg, min_w):
    """Turns the written bands into lots and counts those that meet the standard. In order: a lot is cut to the
    site, cut clear of street right-of-way and of lots already kept, and then must still have the minimum area,
    the minimum width along its street, and reach its street. Lots on a new street that does not connect to an
    existing road (directly or through other streets) do not count. Returns (lots that count, lots written)."""
    P = poly_of(b)
    if P.is_empty:
        return 0, 0
    lines = [LineString(r['line']) if len(r['line']) >= 2 else None for r in roads]
    lines = [l if l is not None and l.length > 1 else None for l in lines]
    tol = s['rw']
    anchored = {i for i, r in enumerate(roads) if r['ctx'] and lines[i] is not None}
    if not anchored:                               # no existing road on record: a street reaching the edge is taken as the way in
        anchored = {i for i, l in enumerate(lines) if l is not None and l.distance(P.exterior) <= tol}
    grew = True
    while grew:
        grew = False
        for i, l in enumerate(lines):
            if l is not None and i not in anchored and any(l.distance(lines[j]) <= tol for j in anchored):
                anchored.add(i)
                grew = True
    row = []
    for i, r in enumerate(roads):
        if not r['ctx'] and lines[i] is not None:
            for sd in (1, -1):
                if r['front'][sd] > 0.5:
                    try:
                        row.append(lines[i].buffer(sd * r['front'][sd], single_sided=True, cap_style='flat').buffer(0))
                    except Exception:
                        row.append(lines[i].buffer(r['front'][sd]))      # a two-sided strip when the one-sided one cannot be built
    try:
        build = P.difference(unary_union(row)) if row else P
    except Exception:
        build = P
        for q in row:
            try:
                build = build.difference(q)
            except Exception:
                pass
    kept, written = [], 0
    for i, r in enumerate(roads):
        for sd in (1, -1):
            for a, bb, dep in r['lots'][sd]:
                written += 1
                if i not in anchored or dep < 5 or lines[i] is None:
                    continue
                sub = substring(lines[i], max(0.0, a), min(lines[i].length, bb))
                if sub.geom_type != 'LineString' or sub.length < max(min_w - 0.5, 5.0):
                    continue
                f = r['front'][sd]
                try:
                    band = sub.buffer(sd * (f + dep), single_sided=True, cap_style='flat', join_style='mitre', mitre_limit=2)
                    if f > 0.5:
                        band = band.difference(sub.buffer(sd * f, single_sided=True, cap_style='flat', join_style='mitre', mitre_limit=2))
                    piece = band.intersection(build)
                    reach = piece.distance(sub) if not piece.is_empty else 0.0      # how near the street the land itself comes
                    x0, y0, x1, y1 = piece.bounds if not piece.is_empty else (0, 0, 0, 0)
                    for k in kept:
                        kb = k.bounds
                        if not (kb[2] < x0 or kb[0] > x1 or kb[3] < y0 or kb[1] > y1):
                            piece = piece.difference(k)
                    if piece.geom_type != 'Polygon':
                        polys = [q for q in getattr(piece, 'geoms', []) if q.geom_type == 'Polygon']
                        piece = max(polys, key=lambda q: q.area) if polys else None
                except Exception:
                    continue
                if piece is None or piece.is_empty or piece.area < s['min_sf'] or piece.distance(sub) > reach + cfg['reach_tol']:
                    continue
                kept.append(piece)
    return len(kept), written


def evaluate(model, sites, cfg, ytargets, per_site=False):
    rows, t0, failed = [], time.time(), 0

    def safe(fn):
        nonlocal failed
        try:
            return fn()
        except Exception:
            failed += 1
            return 0

    for s in sites:
        b, roads = canon(s)
        P = poly_of(b)
        r = {'key': s['key'], 'built': s['n_total'], 'in_format': s['n_fmt']}
        ref = decode(encode(s, cfg)) if not cfg.get('turtle') else roads
        r['ref_area'] = safe(lambda: resolve(s, b, ref, cfg, 0.0)[0])
        r['ref_strict'] = safe(lambda: resolve(s, b, ref, cfg, s['w'])[0])
        r['packed'] = safe(lambda: resolve(s, b, pack(s, cfg, roads, P), cfg, s['w'])[0])
        r['packed_existing_only'] = safe(lambda: resolve(s, b, pack(s, cfg, [q for q in roads if q['ctx']], P), cfg, s['w'])[0])
        if model is not None:
            mw = s['w'] if cfg['strict_width'] else 0.0
            yy = ytargets[min(1, len(ytargets) - 1)]
            r['model_lots'] = safe(lambda: resolve(s, b, generate(model, s, cfg, yy, [q['line'] for q in roads if not q['ctx']]), cfg, mw)[0]) if cfg.get('lots', True) else 0
            tries, packed = [], []
            for t in range(cfg['tries']):
                roads_t = safe(lambda: generate(model, s, cfg, ytargets[t % len(ytargets)], None, t)) or []
                tries.append(safe(lambda: resolve(s, b, roads_t, cfg, mw)[0]))
                packed.append(safe(lambda: resolve(s, b, pack(s, cfg, roads_t, P), cfg, s['w'])[0]))      # the model's streets, lots packed by rule
            r['model_all_1'], r['model_all_best'] = tries[0], max(tries)
            r['model_streets_packed_best'] = max(packed)
            r['model_either_best'] = max(max(a, c) for a, c in zip(tries, packed))
        rows.append(r)
    built = max(1, sum(r['built'] for r in rows))
    tot = lambda k: sum(r.get(k, 0) for r in rows)
    sh = lambda k: round(tot(k) / built, 3)
    out = {'sites': len(rows), 'built_lots': tot('built'), 'seconds': round(time.time() - t0), 'scores_that_failed_and_count_zero': failed,
           'built_lots_in_format': sh('in_format'),
           'built_layout_resolved_area_standard': sh('ref_area'),
           'built_layout_resolved_module_width': sh('ref_strict'),
           'control_packed_on_built_streets': sh('packed'),
           'control_packed_on_existing_roads_only': sh('packed_existing_only')}
    if model is not None:
        out.update({'model_lots_on_built_streets': sh('model_lots'),
                    'model_streets_and_lots_one_try': sh('model_all_1'),
                    'model_streets_and_lots_best_of_%d' % cfg['tries']: sh('model_all_best'),
                    'model_streets_rule_packed_best_of_%d' % cfg['tries']: sh('model_streets_packed_best'),
                    'model_streets_either_best_of_%d' % cfg['tries']: sh('model_either_best'),
                    'sites_model_lots_beat_packed': sum(1 for r in rows if r['model_lots'] > r['packed']),
                    'sites_model_all_beat_existing_only': sum(1 for r in rows if r['model_all_best'] > r['packed_existing_only'])})
    if per_site:
        out['rows'] = rows
    return out


# ---- training ---------------------------------------------------------------------------------------------------
def split_sites(sites, cfg):
    tr = sorted((s for s in sites if s['split'] == 'train'), key=lambda s: s['key'])
    va, tr = tr[:cfg['val_sites']], tr[cfg['val_sites']:]          # keys are hashes, so this slice is arbitrary
    return tr, va, [s for s in sites if s['split'] == 'dev'], [s for s in sites if s['split'] == 'holdout']


def train(minutes, lines, out_dir='.', cfg=None, log=print, eval_holdout=True):
    cfg = dict(CFG, **(cfg or {}))
    cfg['vocab'] = V_HOLDS if cfg.get('holds_ctx') else V
    torch.manual_seed(0)
    random.seed(0)
    sites, drop = parse_lines(lines, cfg)
    tr, va, dv, ho = split_sites(sites, cfg)
    ys = sorted(s['yield'] for s in tr if s['yield'] is not None and (not cfg.get('engine_labels') or s.get('clean'))) or sorted(s['yield'] for s in tr if s['yield'] is not None)
    ytargets = [ys[min(len(ys) - 1, int(p * len(ys)))] for p in cfg['yield_pcts']]
    log(json.dumps({'device': str(DEV), 'sites': len(sites), 'dropped': drop, 'train': len(tr), 'val': len(va), 'dev': len(dv),
                    'holdout': len(ho), 'vocab': cfg['vocab'], 'sites_with_holds': sum(1 for s in sites if s.get('holds')), 'yield_targets': [round(y, 2) for y in ytargets]}))
    model = LayoutModel(cfg).to(DEV)
    opt = torch.optim.AdamW(model.parameters(), lr=cfg['lr'], weight_decay=cfg['weight_decay'])
    path = os.path.join(out_dir, 'layout_model_v1.pt')
    val_seqs = [encode(s, cfg, *view_of(s, cfg)) for s in va]

    def val_loss(plan_only=False):
        model.eval()
        c = dict(cfg, plan_loss=True) if plan_only else cfg
        with torch.no_grad():
            parts = [float(loss_of(model, val_seqs[i:i + 16], c)) for i in range(0, len(val_seqs), 16)]
        return sum(parts) / max(1, len(parts))

    def save():
        torch.save({'state': model.state_dict(), 'cfg': cfg, 'ytargets': ytargets, 'vocab': cfg['vocab']}, path)

    best = val_loss()
    save()                                           # a checkpoint always exists, however short the run
    t0, step, hist = time.time(), 0, []
    stale = 0
    while time.time() - t0 < minutes * 60:
        model.train()
        batch = []
        for _ in range(cfg['batch']):
            ex = random.choice(tr)
            hi = min(1 + cfg['scale_aug'], CBIN * (NC // 2 - 5) / max(1.0, ex['radius']))
            if cfg.get('canon_frame'):
                th, mir = view_of(ex, cfg, random.randrange(4), math.radians(random.uniform(-cfg['frame_jitter_deg'], cfg['frame_jitter_deg'])))
            else:
                th, mir = random.uniform(0, 2 * math.pi), random.random() < 0.5
            batch.append(encode(ex, cfg, th, mir, random.uniform(min(1 - cfg['scale_aug'], hi), hi) if cfg['scale_aug'] > 0 else 1.0))
        frac = (time.time() - t0) / (minutes * 60)
        for gr in opt.param_groups:
            gr['lr'] = cfg['lr'] * min(1.0, (step + 1) / cfg['warmup']) * (0.1 + 0.9 * 0.5 * (1 + math.cos(math.pi * frac)))
        loss = loss_of(model, [q[:cfg['ctx']] for q in batch], cfg)
        opt.zero_grad()
        loss.backward()
        nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        opt.step()
        step += 1
        if step % cfg['eval_every'] == 0:
            vl = val_loss()
            hist.append({'step': step, 'min': round((time.time() - t0) / 60, 1), 'train': round(float(loss.detach()), 3), 'val': round(vl, 3),
                         'val_plan': round(vl if cfg.get('plan_loss') else val_loss(True), 3)})      # val_plan: the plan's tokens only, comparable between runs
            log(json.dumps(hist[-1]))
            if vl < best:
                best = vl
                save()
                stale = 0
            else:
                stale += 1
                if cfg.get('patience') and stale >= cfg['patience']:
                    log('stopped early: the validation loss has not improved for %d checks' % stale)
                    break
    vl = val_loss()
    if vl < best:
        best = vl
        save()
    ck = torch.load(path, map_location=DEV)
    model.load_state_dict(ck['state'])
    model.eval()
    cap = cfg.get('eval_cap')                        # smoke tests only: score the first few sites of each group
    res = {'steps': step, 'best_val_loss': round(best, 3), 'train_sites': len(tr), 'params': sum(p.numel() for p in model.parameters()),
           'dropped': drop, 'history': hist[-5:], 'val': evaluate(model, va[:cap or 30], cfg, ytargets), 'dev': evaluate(model, dv[:cap], cfg, ytargets, per_site=True)}
    if eval_holdout:
        res['holdout'] = evaluate(model, ho[:cap], cfg, ytargets)    # aggregate only
    json.dump(dict(res, cfg=cfg), open(os.path.join(out_dir, 'layout_model_v1_results.json'), 'w'))
    log('RESULT_V1 ' + json.dumps(dict(res, dev={k: v for k, v in res['dev'].items() if k != 'rows'})))
    return res


def site_from_request(d, cfg):
    """A site sent by the database: outline and nearby existing roads in map feet, lot module and minimum area.
    Returns the site in the model's frame (feet from the outline's centre) or a text reason it cannot be handled."""
    P0 = poly_of([tuple(p) for p in d['outline']])
    if P0.is_empty or P0.area < 1:
        return 'outline'
    ox, oy = P0.centroid.x, P0.centroid.y
    P = poly_of([(x - ox, y - oy) for x, y in d['outline']])
    b = simplify_to(P, cfg['max_boundary_pts'])
    if b is None:
        return 'outline_points'
    if max(math.hypot(*pt) for pt in b) > CBIN * (NC // 2 - 5):
        return 'too_large'
    rw = float(d.get('rw') or 50)
    inner = P.buffer(-cfg['inner_margin_row'] * rw)
    roads = []
    for line in d.get('roads') or []:
        if len(line) < 2:
            continue
        g = LineString([(x - ox, y - oy) for x, y in line])
        if g.length < cfg['min_street_ft'] or g.intersection(inner).length >= cfg['existing_inside_share'] * g.length:
            continue                              # too short, or a street inside the site (not an existing road)
        c = simplify_to(g, cfg['max_street_pts'])
        if c:
            roads.append({'ctx': True, 'line': c, 'len': LineString(c).length, 'lots': {1: [], -1: []}, 'front': {1: rw / 2, -1: rw / 2}})
    roads = sorted(roads, key=lambda r: -r['len'])[:max(0, cfg['max_roads'] - cfg['max_new_streets'])]
    if cfg.get('frontage_ctx'):
        to_lines = lambda key: [LineString([(x - ox, y - oy) for x, y in line]) for line in (d.get(key) or []) if len(line) >= 2]
        roads = access_context(to_lines('frontage'), to_lines('stubs'), cfg, rw)
    holds = holds_of([[(x - ox, y - oy) for x, y in r] for r in (d.get('holds') or [])], poly_of(b), cfg) if cfg.get('holds_ctx') else []
    return {'key': d.get('key'), 'split': 'request', 'holds': holds, 'w': float(d['w']), 'd': float(d['d']), 'rw': rw, 'min_sf': float(d['min_sf']),
            'b': b, 'roads': roads, 'n_fmt': 0, 'n_total': 0, 'area': P.area, 'yield': 0.0, 'origin': (ox, oy)}


def roads_to_json(roads, s):
    """A layout for the database: lines back in map feet; lots as [from, to, depth] along each line, left then right."""
    ox, oy = s.get('origin', (0.0, 0.0))
    return [{'existing': r['ctx'], 'line': [[round(x + ox, 1), round(y + oy, 1)] for x, y in r['line']],
             'front': [r['front'][1], r['front'][-1]], 'left': [list(l) for l in r['lots'][1]], 'right': [list(l) for l in r['lots'][-1]]}
            for r in roads if len(r['line']) >= 2]


def load_model(path):
    ck = torch.load(path, map_location=DEV)
    ck['cfg'] = dict(CFG, **ck['cfg'])               # settings added after the checkpoint was written take their defaults
    ck['cfg'].setdefault('vocab', ck.get('vocab', V1))
    if 'vocab' in ck:
        ck['cfg']['vocab'] = ck['vocab']
    model = LayoutModel(ck['cfg']).to(DEV)
    model.load_state_dict(ck['state'])
    model.eval()
    return model, ck['cfg'], ck['ytargets']


if __name__ == '__main__':
    mode = sys.argv[1]
    over = json.loads(os.environ.get('CFG', '{}'))
    if mode == 'ref':
        cfg = dict(CFG, **over)
        sites, drop = parse_lines([l for f in sys.argv[2:] for l in read_export(f)], cfg)
        tr, va, dv, ho = split_sites(sites, cfg)
        print(json.dumps({'sites': len(sites), 'train': len(tr), 'val': len(va), 'dev': len(dv), 'holdout': len(ho), 'dropped': drop,
                          'max_seq': max(len(encode(s, cfg)) for s in sites)}))
        for name, group in (('val', va), ('dev', dv)):
            print(name, json.dumps(evaluate(None, group, cfg, None)))
    else:
        train(float(sys.argv[2]), [l for f in sys.argv[3:] for l in read_export(f)], cfg=over,
              eval_holdout=os.environ.get('HOLDOUT', '1') == '1')
