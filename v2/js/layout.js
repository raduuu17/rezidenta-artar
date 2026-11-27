// layout.js — pure plan geometry computed from bloc.json (no three.js here).
// Everything visible (3D model, 2D plans, walk collisions, table) is derived
// from the data through these functions, so a new building = a new bloc.json.

const EPS = 0.02;

/* ---------------------------------------------------------------- utils */
export const rectToPoly = ([x, y, w, h]) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];

export function polyArea(poly) {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    a += x1 * y2 - x2 * y1;
  }
  return a / 2;
}
export function polyCentroid(poly) {
  let a = 0, cx = 0, cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    const f = x1 * y2 - x2 * y1;
    a += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(a) < 1e-9) return poly[0];
  return [cx / (3 * a), cy / (3 * a)];
}
export function polyBounds(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) {
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function isRectPoly(p) {
  if (p.length !== 4) return false;
  const b = polyBounds([p]);
  return p.every(([x, y]) => (Math.abs(x - b.x0) < 1e-6 || Math.abs(x - b.x1) < 1e-6) && (Math.abs(y - b.y0) < 1e-6 || Math.abs(y - b.y1) < 1e-6));
}

/** Outline (union) of axis-aligned rectangles; convex hull fallback for polygons. */
export function outlineOf(polys) {
  if (!polys.every(isRectPoly)) return convexHull(polys.flat());
  const xs = [...new Set(polys.flatMap((p) => p.map((q) => +q[0].toFixed(4))))].sort((a, b) => a - b);
  const ys = [...new Set(polys.flatMap((p) => p.map((q) => +q[1].toFixed(4))))].sort((a, b) => a - b);
  const bounds = polys.map((p) => polyBounds([p]));
  const cov = (i, j) => {
    if (i < 0 || j < 0 || i >= xs.length - 1 || j >= ys.length - 1) return false;
    const cx = (xs[i] + xs[i + 1]) / 2, cy = (ys[j] + ys[j + 1]) / 2;
    return bounds.some((b) => cx > b.x0 && cx < b.x1 && cy > b.y0 && cy < b.y1);
  };
  const next = new Map();
  const k = (x, y) => x.toFixed(4) + ',' + y.toFixed(4);
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    if (!cov(i, j)) continue;
    const [a, b, c, d] = [[xs[i], ys[j]], [xs[i + 1], ys[j]], [xs[i + 1], ys[j + 1]], [xs[i], ys[j + 1]]];
    if (!cov(i, j - 1)) next.set(k(...a), b);
    if (!cov(i + 1, j)) next.set(k(...b), c);
    if (!cov(i, j + 1)) next.set(k(...c), d);
    if (!cov(i - 1, j)) next.set(k(...d), a);
  }
  let best = [];
  const seen = new Set();
  for (const startKey of next.keys()) {
    if (seen.has(startKey)) continue;
    const loop = [];
    let key = startKey, guard = 0;
    while (!seen.has(key) && guard++ < 10000) {
      seen.add(key);
      const [x, y] = key.split(',').map(Number);
      loop.push([x, y]);
      const n = next.get(key);
      if (!n) break;
      key = k(...n);
    }
    if (loop.length > best.length) best = loop;
  }
  // drop collinear vertices
  return best.filter((p, i) => {
    const a = best[(i - 1 + best.length) % best.length], c = best[(i + 1) % best.length];
    return Math.abs((p[0] - a[0]) * (c[1] - p[1]) - (p[1] - a[1]) * (c[0] - p[0])) > 1e-6;
  });
}
function convexHull(pts) {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}


/* ------------------------------------------------------------- seeding */
export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Small deterministic PRNG (mulberry32): same data => same furniture and landscape. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

/* -------------------------------------------------------- normalisation */
const TYPE_LABEL = { 1: 'Garsonieră', 2: '2 camere', 3: '3 camere', 4: '4 camere' };
export const STATUS = {
  disponibil: { label: 'Disponibil', color: '#2e8a64' },
  rezervat: { label: 'Rezervat', color: '#c98d22' },
  vandut: { label: 'Vândut', color: '#9a4f52' },
};
export const OUTDOOR_LABEL = { consola: 'Balcon', terasa: 'Terasă', gradina: 'Grădină' };
const DEFAULT_WINDOWS = {
  living: { latime: 2.2, parapet: 0.3 }, garsoniera: { latime: 2.0, parapet: 0.3 },
  dormitor: { latime: 1.5, parapet: 0.6 }, bucatarie: { latime: 1.2, parapet: 0.95 },
  baie: { latime: 0.6, parapet: 1.5 }, dressing: { latime: 0.9, parapet: 1.4 }, birou: { latime: 1.4, parapet: 0.8 },
};
const DEFAULT_COLORS = { tencuiala: '#eceae4', metal: '#2c3034', lemn: '#b07f52', soclu: '#8d918f', sticla: '#9fb4bd', rame: '#25292c' };

/** Resolves plan templates and per-floor overrides, computes missing areas/outlines. */
export function normalize(raw) {
  const c = raw.cladire;
  const fat = c.fatada ?? {};
  const toCommon = (list) => (list ?? []).map((s) => ({ ...s, poly: s.poligon ?? rectToPoly(s.dreptunghi) }));
  const model = {
    raw,
    project: raw.proiect,
    footprint: c.amprenta,
    floorH: c.inaltimeEtaj ?? 3,
    slabT: c.grosimePlaca ?? 0.25,
    tExt: c.grosimePereteExterior ?? 0.3,
    tInt: c.grosimePereteInterior ?? 0.12,
    base: c.cotaParter ?? 0.4,
    north: c.nord ?? 0,
    roof: c.acoperis ?? { tip: 'terasa' },
    entrance: c.intrareBloc ?? null,
    facade: {
      colors: { ...DEFAULT_COLORS, ...(fat.culori ?? {}) },
      windows: { ...DEFAULT_WINDOWS, ...(fat.ferestre ?? {}) },
      slats: fat.lamele ?? [],
    },
    floors: raw.etaje.map((e) => ({
      level: e.nivel, name: e.nume, short: e.scurt ?? String(e.nivel),
      footprint: e.amprenta ?? c.amprenta,
      common: toCommon(e.spatiiComune ?? c.spatiiComune),
      pillars: e.stalpi ?? [],
      material: e.material ?? 'tencuiala',
      terraces: (e.terase ?? []).map((t) => ({ ...t, poly: t.poligon ?? rectToPoly(t.dreptunghi) })),
    })).sort((a, b) => a.level - b.level),
    site: raw.amplasament ?? {},
    apartments: [],
  };
  model.footBounds = polyBounds([model.footprint]);
  for (const a of raw.apartamente) {
    const tpl = a.plan ? raw.planuri?.[a.plan] : null;
    if (a.plan && !tpl) console.warn('Plan inexistent:', a.plan);
    const m = { ...(tpl ?? {}), ...a };
    const rooms = (m.camere ?? []).map((r) => {
      const poly = r.poligon ?? rectToPoly(r.dreptunghi);
      return { ...r, poly, area: r.suprafata ?? +Math.abs(polyArea(poly)).toFixed(1) };
    });
    let balcony = null;
    if (m.balcon) {
      const poly = m.balcon.poligon ?? rectToPoly(m.balcon.dreptunghi);
      const type = m.balcon.tip ?? 'consola';
      balcony = {
        ...m.balcon, poly, type, label: OUTDOOR_LABEL[type] ?? 'Balcon', railing: m.balcon.parapet ?? 'sticla',
        area: m.balcon.suprafata ?? +Math.abs(polyArea(poly)).toFixed(1),
      };
    }
    const contour = m.contur ?? outlineOf(rooms.map((r) => r.poly));
    const usable = m.suprafataUtila ?? +rooms.reduce((s, r) => s + r.area, 0).toFixed(1);
    const nRooms = m.numarCamere ?? rooms.filter((r) => ['living', 'dormitor', 'garsoniera'].includes(r.tip)).length;
    model.apartments.push({
      id: String(m.id), floor: m.etaj, plan: m.plan ?? null,
      type: m.tip ?? TYPE_LABEL[nRooms] ?? `${nRooms} camere`, nRooms,
      orientation: m.orientare ?? '—', price: m.pret ?? null, status: m.status ?? 'disponibil',
      usable, rooms, balcony, contour, entry: m.intrare ?? null, note: m.nota ?? '',
      centroid: polyCentroid(contour),
      // photoreal renders of this exact apartment (render/randeaza.py); taken from the apartment itself,
      // never from its plan, because the furniture differs from one apartment to another
      renders: (a.randari ?? []).filter((r) => r && r.src).map((r) => ({
        src: r.src, thumb: r.mic ?? r.src.replace(/([^/]+)$/, 'mic/$1'), title: r.titlu ?? '',
      })),
    });
  }
  model.apartments.sort((a, b) => a.floor - b.floor || a.id.localeCompare(b.id, 'ro', { numeric: true }));
  return model;
}

/* ----------------------------------------------------------- wall lines */
function edgeLine(a, b) {
  let dx = b[0] - a[0], dy = b[1] - a[1];
  const L = Math.hypot(dx, dy);
  if (L < 1e-6) return null;
  dx /= L; dy /= L;
  if (dx < -1e-6 || (Math.abs(dx) < 1e-6 && dy < 0)) { dx = -dx; dy = -dy; }
  const nx = -dy, ny = dx, c = nx * a[0] + ny * a[1];
  const ta = dx * a[0] + dy * a[1], tb = dx * b[0] + dy * b[1];
  const key = Math.round(Math.atan2(dy, dx) * 1000) + '|' + Math.round(c * 100);
  return { key, dir: [dx, dy], n: [nx, ny], c, t0: Math.min(ta, tb), t1: Math.max(ta, tb) };
}
export const edgesOf = (poly) => poly.map((p, i) => edgeLine(p, poly[(i + 1) % poly.length])).filter(Boolean);
function unionIntervals(list) {
  const s = [...list].sort((a, b) => a[0] - b[0]);
  const out = [];
  for (const [a, b] of s) {
    if (out.length && a <= out[out.length - 1][1] + 0.01) out[out.length - 1][1] = Math.max(out[out.length - 1][1], b);
    else out.push([a, b]);
  }
  return out;
}
function subtractIntervals([a, b], cuts) {
  let parts = [[a, b]];
  for (const [c0, c1] of cuts) {
    const next = [];
    for (const [p0, p1] of parts) {
      if (c1 <= p0 || c0 >= p1) { next.push([p0, p1]); continue; }
      if (c0 > p0) next.push([p0, c0]);
      if (c1 < p1) next.push([c1, p1]);
    }
    parts = next;
  }
  return parts.filter(([p0, p1]) => p1 - p0 > 1e-3);
}
export const pointAt = (line, t) => [line.n[0] * line.c + line.dir[0] * t, line.n[1] * line.c + line.dir[1] * t];

export const floorOf = (model, level) => model.floors.find((f) => f.level === level);

/* ---------------------------------------------------------- floor layout */
/**
 * Computes walls (pieces with heights), openings (doors, windows, balcony doors),
 * railings, balconies/gardens and furniture for one floor level.
 */
export function computeFloor(model, level) {
  const floor = floorOf(model, level);
  const wallH = model.floorH - model.slabT;
  const apts = model.apartments.filter((a) => a.floor === level);
  const fp = floor.footprint;
  const lines = new Map();
  const getLine = (e) => {
    let L = lines.get(e.key);
    if (!L) { L = { ...e, ints: [], ext: [], openings: [] }; lines.set(e.key, L); }
    return L;
  };
  const addPoly = (poly) => { for (const e of edgesOf(poly)) getLine(e).ints.push([e.t0, e.t1]); };
  for (const e of edgesOf(fp)) { const L = getLine(e); L.ints.push([e.t0, e.t1]); L.ext.push([e.t0, e.t1]); }
  for (const a of apts) for (const r of a.rooms) addPoly(r.poly);
  for (const s of floor.common) addPoly(s.poly);

  const isExtEdge = (e) => {
    const L = lines.get(e.key);
    return !!L && L.ext.some(([a, b]) => e.t0 >= a - EPS && e.t1 <= b + EPS);
  };
  const openings = [];
  const addOpening = (p, w, kind, sill, head, meta = {}) => {
    const o = { p, w, kind, sill, head: Math.min(head, wallH - 0.05), ...meta };
    for (const L of lines.values()) {
      const d = Math.abs(L.n[0] * p[0] + L.n[1] * p[1] - L.c);
      const t = L.dir[0] * p[0] + L.dir[1] * p[1];
      if (d < 0.05 && L.ints.some(([a, b]) => t >= a - EPS && t <= b + EPS)) {
        o.line = L; o.t0 = t - w / 2; o.t1 = t + w / 2; o.dir = L.dir;
        o.ext = L.ext.some(([a, b]) => t >= a - EPS && t <= b + EPS);
        L.openings.push(o); openings.push(o);
        return o;
      }
    }
    console.warn('Deschidere fără perete', kind, p);
    return null;
  };
  const sharedEdge = (polyA, polyB) => {
    let best = null;
    for (const e1 of edgesOf(polyA)) for (const e2 of edgesOf(polyB)) {
      if (e1.key !== e2.key) continue;
      const o0 = Math.max(e1.t0, e2.t0), o1 = Math.min(e1.t1, e2.t1);
      if (o1 - o0 > (best ? best.len : 0.3)) best = { line: e1, o0, o1, len: o1 - o0 };
    }
    return best;
  };
  /** free stretches of an edge after the openings already placed on its line */
  const freeStretches = (e, margin = 0.35) => {
    const L = lines.get(e.key);
    const taken = (L?.openings ?? []).map((o) => [o.t0 - 0.3, o.t1 + 0.3]);
    return subtractIntervals([e.t0 + margin, e.t1 - margin], taken);
  };
  const glaze = (e, cfg, kind, meta) => {
    for (const [s0, s1] of freeStretches(e)) {
      const len = s1 - s0;
      if (kind === 'vitrina') {
        if (len < 0.8) continue;
        addOpening(pointAt(e, (s0 + s1) / 2), len - 0.1, 'vitrina', 0.05, wallH - 0.15, meta);
        continue;
      }
      const ww = cfg.latime;
      const two = len >= 2 * ww + 1.6;
      const n = two ? 2 : 1;
      const w = Math.min(ww, two ? len / 2 - 0.6 : len - 0.1);
      if (w < 0.5) continue;
      const head = cfg.parapet < 0.4 ? 2.45 : 2.3;
      for (let i = 0; i < n; i++) {
        const t = n === 1 ? (s0 + s1) / 2 : s0 + (len * (2 * i + 1)) / 4;
        addOpening(pointAt(e, t), w, 'fereastra', cfg.parapet, cfg.inaltime ? cfg.parapet + cfg.inaltime : head, meta);
      }
    }
  };

  // 1) doors, entrances, balcony doors
  for (const a of apts) {
    const byId = Object.fromEntries(a.rooms.map((r) => [r.id, r]));
    for (const r of a.rooms) {
      if (!r.legatura || !byId[r.legatura]) continue;
      const s = sharedEdge(r.poly, byId[r.legatura].poly);
      if (!s) { console.warn('Camere fără perete comun', a.id, r.id, r.legatura); continue; }
      if (r.deschisa) {
        addOpening(pointAt(s.line, (s.o0 + s.o1) / 2), Math.max(0.9, s.len - 0.5), 'gol', 0, 2.3, { apt: a.id });
      } else {
        const w = Math.min(0.9, s.len - 0.3);
        const t = s.len > 1.7 ? s.o0 + 0.2 + w / 2 : (s.o0 + s.o1) / 2;
        addOpening(pointAt(s.line, t), w, 'usa', 0, 2.1, { apt: a.id, room: r.id, to: r.legatura });
      }
    }
    if (a.entry) addOpening(a.entry, 0.95, 'intrare', 0, 2.15, { apt: a.id });
    if (a.balcony) {
      const r = byId[a.balcony.camera] ?? a.rooms[0];
      const s = sharedEdge(r.poly, a.balcony.poly);
      if (s) addOpening(pointAt(s.line, (s.o0 + s.o1) / 2), Math.min(2.2, s.len - 0.4), 'balcon', 0, 2.4, { apt: a.id, room: r.id });
      else console.warn('Balconul nu atinge camera', a.id);
    }
  }
  for (const s of floor.common) {
    for (const d of s.deschideri ?? (s.deschidere ? [s.deschidere] : [])) {
      const kind = (d.tip ?? 'gol') === 'gol' ? 'gol' : 'usaSticla';
      addOpening(d.punct, d.latime ?? 1.6, kind, 0, kind === 'gol' ? 2.4 : 2.35, { common: s.id });
    }
  }
  const ent = model.entrance;
  if (ent && ent.etaj === level) addOpening(ent.punct, ent.latime ?? 1.4, 'intrareBloc', 0, 2.45, { common: 'intrare' });

  // 2) windows on the free parts of facade edges
  for (const a of apts) for (const r of a.rooms) {
    const cfg = model.facade.windows[r.tip];
    if (!cfg) continue;
    for (const e of edgesOf(r.poly)) if (isExtEdge(e)) glaze(e, cfg, 'fereastra', { apt: a.id, room: r.id });
  }
  for (const s of floor.common) {
    for (const e of edgesOf(s.poly)) {
      if (!isExtEdge(e)) continue;
      if (s.vitrat) glaze(e, null, 'vitrina', { common: s.id });
      else glaze(e, { latime: 1.4, parapet: s.tip === 'scara' ? 0.5 : 0.9 }, 'fereastra', { common: s.id });
    }
  }

  // 3) wall pieces
  const walls = [];
  for (const L of lines.values()) {
    const runs = unionIntervals(L.ints);
    const ext = unionIntervals(L.ext);
    for (const [a, b] of runs) {
      const cuts = [a, b];
      for (const [e0, e1] of ext) { if (e0 > a && e0 < b) cuts.push(e0); if (e1 > a && e1 < b) cuts.push(e1); }
      cuts.sort((x, y) => x - y);
      for (let i = 0; i < cuts.length - 1; i++) {
        if (cuts[i + 1] - cuts[i] < 1e-4) continue;
        const m = (cuts[i] + cuts[i + 1]) / 2;
        const isExt = ext.some(([e0, e1]) => m >= e0 && m <= e1);
        const th = isExt ? model.tExt : model.tInt;
        const t0 = cuts[i], t1 = cuts[i + 1];
        const ops = L.openings.filter((o) => o.t1 > t0 + EPS && o.t0 < t1 - EPS).sort((x, y) => x.t0 - y.t0);
        for (const o of ops) o.th = th;
        let cur = t0 - th / 2;
        const push = (p0, p1, zb, zt, kind) => {
          if (p1 - p0 > 1e-3 && zt - zb > 1e-3) walls.push({ a: pointAt(L, p0), b: pointAt(L, p1), len: p1 - p0, dir: L.dir, n: L.n, th, ext: isExt, zb, zt, kind, lineKey: L.key, t0: p0, t1: p1 });
        };
        for (const o of ops) {
          push(cur, o.t0, 0, wallH, 'plin');
          if (o.sill > 0) push(o.t0, o.t1, 0, o.sill, 'parapet');
          if (o.head < wallH) push(o.t0, o.t1, o.head, wallH, 'buiandrug');
          cur = o.t1;
        }
        push(cur, t1 + th / 2, 0, wallH, 'plin');
      }
    }
  }

  // 4) railings along slab edges not covered by this floor's walls (set-back terraces)
  const railings = [];
  if (level > 0) {
    const fpLines = new Map();
    for (const e of edgesOf(fp)) { if (!fpLines.has(e.key)) fpLines.set(e.key, []); fpLines.get(e.key).push([e.t0, e.t1]); }
    for (const e of edgesOf(model.footprint)) {
      for (const [s0, s1] of subtractIntervals([e.t0, e.t1], unionIntervals(fpLines.get(e.key) ?? []))) {
        railings.push({ a: pointAt(e, s0), b: pointAt(e, s1), kind: 'sticla', inset: 0.12 });
      }
    }
  }
  // 5) balconies, terraces and gardens
  const outdoor = [];
  for (const a of apts) {
    if (!a.balcony) continue;
    const b = a.balcony;
    const item = { apt: a.id, type: b.type, poly: b.poly, railing: b.railing, edges: [] };
    for (const e of edgesOf(b.poly)) {
      const L = lines.get(e.key);
      const covered = L && unionIntervals(L.ints).some(([x0, x1]) => e.t0 >= x0 - EPS && e.t1 <= x1 + EPS);
      const onSlab = level > 0 && edgesOf(model.footprint).some((f) => f.key === e.key);
      if (!covered && !(b.type === 'terasa' && onSlab)) item.edges.push({ a: pointAt(e, e.t0), b: pointAt(e, e.t1) });
    }
    outdoor.push(item);
  }

  const furniture = [];
  for (const a of apts) for (const r of a.rooms) furniture.push(...furnishRoom(model, r, a.id, lines));
  for (const s of floor.common) if (s.tip === 'comercial') furniture.push(...furnishRoom(model, { ...s, tip: 'comercial', id: s.id }, null, lines));
  for (const a of apts) if (a.balcony && a.balcony.type !== 'gradina') furniture.push(...furnishBalcony(a));

  return { level, floor, wallH, apts, walls, openings, lines, furniture, railings, outdoor, tExt: model.tExt, tInt: model.tInt };
}

/* ------------------------------------------------------------ furniture */
const PAL = {
  sofa: ['#8c9a92', '#b5aa98', '#6f7e8c', '#a3887a', '#7d8471', '#c2b8a8'],
  linen: ['#ece8e0', '#dfe3e6', '#e9dfd2', '#d9ded5'],
  throw: ['#5f7470', '#b98d64', '#8e7b9b', '#c9a35f', '#6c7a8c'],
  rug: ['#cfc6b8', '#a9b2ad', '#d8cdbf', '#9ea6ae', '#c4b49c'],
  wood: ['#b48a62', '#c9a57d', '#8f6a4d', '#d1b48f'],
};

function furnishRoom(model, room, aptId, lines) {
  if (!isRectPoly(room.poly)) return [];
  const rnd = rng(hashStr(`${aptId}:${room.id}`));
  const b = polyBounds([room.poly]);
  const sides = {
    S: { e: edgeLine([b.x0, b.y0], [b.x1, b.y0]) },
    N: { e: edgeLine([b.x0, b.y1], [b.x1, b.y1]) },
    W: { e: edgeLine([b.x0, b.y0], [b.x0, b.y1]) },
    E: { e: edgeLine([b.x1, b.y0], [b.x1, b.y1]) },
  };
  for (const s of Object.values(sides)) {
    const L = lines.get(s.e.key);
    const m = (s.e.t0 + s.e.t1) / 2;
    s.ext = !!L && L.ext.some(([a, c]) => m >= a && m <= c);
    s.inset = (s.ext ? model.tExt : model.tInt) / 2 + 0.03;
    s.ops = (L?.openings ?? []).filter((o) => o.t1 > s.e.t0 + EPS && o.t0 < s.e.t1 - EPS);
  }
  const ix0 = b.x0 + sides.W.inset, ix1 = b.x1 - sides.E.inset, iy0 = b.y0 + sides.S.inset, iy1 = b.y1 - sides.N.inset;
  const placed = [];
  const keep = [];
  for (const [name, s] of Object.entries(sides)) {
    for (const o of s.ops) {
      if (o.kind === 'fereastra' || o.kind === 'vitrina') continue;
      const depth = o.kind === 'gol' ? 0.8 : o.kind === 'balcon' ? 1.0 : Math.max(0.95, o.w + 0.1);
      const lo = Math.max(o.t0, s.e.t0) - 0.08, hi = Math.min(o.t1, s.e.t1) + 0.08;
      if (name === 'S') keep.push({ x0: lo, x1: hi, y0: iy0 - 1, y1: iy0 + depth });
      if (name === 'N') keep.push({ x0: lo, x1: hi, y0: iy1 - depth, y1: iy1 + 1 });
      if (name === 'W') keep.push({ y0: lo, y1: hi, x0: ix0 - 1, x1: ix0 + depth });
      if (name === 'E') keep.push({ y0: lo, y1: hi, x0: ix1 - depth, x1: ix1 + 1 });
    }
  }
  const hits = (r, m = 0.04) => [...placed, ...keep].some((q) => r.x0 < q.x1 + m && r.x1 > q.x0 - m && r.y0 < q.y1 + m && r.y1 > q.y0 - m);
  const inside = (r) => r.x0 >= ix0 - 1e-6 && r.x1 <= ix1 + 1e-6 && r.y0 >= iy0 - 1e-6 && r.y1 <= iy1 + 1e-6;
  const items = [];
  const rotOf = { S: 0, N: Math.PI, W: -Math.PI / 2, E: Math.PI / 2 };
  const base = { room: room.id, apt: aptId };

  function rectFor(side, along, w, d) {
    if (side === 'S') return { x0: along - w / 2, x1: along + w / 2, y0: iy0, y1: iy0 + d };
    if (side === 'N') return { x0: along - w / 2, x1: along + w / 2, y0: iy1 - d, y1: iy1 };
    if (side === 'W') return { y0: along - w / 2, y1: along + w / 2, x0: ix0, x1: ix0 + d };
    return { y0: along - w / 2, y1: along + w / 2, x0: ix1 - d, x1: ix1 };
  }
  function windowBlocks(side, r) {
    const horiz = side === 'S' || side === 'N';
    const lo = horiz ? r.x0 : r.y0, hi = horiz ? r.x1 : r.y1;
    return sides[side].ops.some((o) => (o.kind === 'fereastra' || o.kind === 'vitrina') && o.t1 > lo && o.t0 < hi);
  }
  function add(type, r, side, h, extra = {}) {
    const horiz = !side || side === 'S' || side === 'N';
    const it = {
      type, x: (r.x0 + r.x1) / 2, y: (r.y0 + r.y1) / 2, rot: side ? rotOf[side] : 0, h, solid: true, ...base, ...extra,
      w: horiz ? r.x1 - r.x0 : r.y1 - r.y0, d: horiz ? r.y1 - r.y0 : r.x1 - r.x0, box: r, side,
    };
    if (!extra.noBlock) placed.push(r);
    items.push(it);
    return it;
  }
  function tryWall(type, w, d, h, opt = {}) {
    const order = opt.sides ?? ['N', 'E', 'S', 'W'];
    const scored = order.map((sd) => {
      const s = sides[sd];
      let score = rnd() * 0.9;
      if (s.ops.some((o) => o.kind !== 'fereastra' && o.kind !== 'vitrina')) score += 2;
      if (s.ops.some((o) => o.kind === 'fereastra')) score += opt.tall ? 3 : opt.likeWindow ? -1 : 1;
      if (opt.avoidExt && s.ext) score += 1;
      return { sd, score };
    }).sort((p, q) => p.score - q.score);
    const prefs = opt.pref ? [opt.pref] : [pick(rnd, ['center', 'start', 'end'])];
    for (const { sd } of opt.keepOrder ? order.map((x) => ({ sd: x })) : scored) {
      const horiz = sd === 'S' || sd === 'N';
      const lo = (horiz ? ix0 : iy0) + w / 2, hi = (horiz ? ix1 : iy1) - w / 2;
      if (hi < lo - 1e-6) continue;
      const mid = (lo + hi) / 2;
      const cands = [];
      const pref = prefs[0];
      for (let k = 0; k <= Math.ceil((hi - lo) / 0.05); k++) {
        if (pref === 'center') cands.push(mid + k * 0.05, mid - k * 0.05);
        else if (pref === 'start') cands.push(lo + k * 0.05);
        else cands.push(hi - k * 0.05);
      }
      for (const c of cands) {
        if (c < lo - 1e-6 || c > hi + 1e-6) continue;
        const r = rectFor(sd, c, w, d);
        if (!inside(r) || hits(r)) continue;
        if (opt.tall && windowBlocks(sd, r)) continue;
        return add(type, r, sd, h, opt.extra);
      }
    }
    return null;
  }
  function tryFree(type, w, d, h, margin, extra = {}) {
    const cx = (ix0 + ix1) / 2 + (rnd() - 0.5) * 0.6, cy = (iy0 + iy1) / 2 + (rnd() - 0.5) * 0.6;
    const cands = [];
    for (let i = -25; i <= 25; i++) for (let j = -25; j <= 25; j++) cands.push([cx + i * 0.1, cy + j * 0.1, i * i + j * j]);
    cands.sort((p, q) => p[2] - q[2]);
    for (const [x, y] of cands) {
      const r = { x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2 };
      const rm = { x0: r.x0 - margin[0], x1: r.x1 + margin[0], y0: r.y0 - margin[1], y1: r.y1 + margin[1] };
      if (!inside(rm) || hits(rm, 0)) continue;
      const it = add(type, r, null, h, extra);
      placed.push(rm);
      return it;
    }
    return null;
  }
  function inFront(baseIt, type, w, d, gap, h, extra = {}) {
    const ang = baseIt.rot;
    const fx = -Math.sin(ang), fy = Math.cos(ang);
    const dist = baseIt.d / 2 + gap + d / 2;
    const x = baseIt.x + fx * dist, y = baseIt.y + fy * dist;
    const horiz = Math.abs(fy) > 0.5;
    const r = horiz ? { x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2 } : { x0: x - d / 2, x1: x + d / 2, y0: y - w / 2, y1: y + w / 2 };
    if (!inside(r) || (!extra.noBlock && hits(r))) return null;
    const it = { type, x, y, rot: ang, w, d, h, solid: !extra.noBlock, box: r, ...base, ...extra };
    if (!extra.noBlock) placed.push(r);
    items.push(it);
    return it;
  }
  function besideOf(baseIt, type, w, d, h, extra = {}) {
    const ang = baseIt.rot, ax = Math.cos(ang), ay = Math.sin(ang);
    const out = [];
    for (const sgn of [-1, 1]) {
      const off = baseIt.w / 2 + 0.04 + w / 2;
      const x = baseIt.x + ax * off * sgn + -Math.sin(ang) * (d / 2 - baseIt.d / 2);
      const y = baseIt.y + ay * off * sgn + Math.cos(ang) * (d / 2 - baseIt.d / 2);
      const horiz = Math.abs(ay) < 0.5;
      const r = horiz ? { x0: x - w / 2, x1: x + w / 2, y0: y - d / 2, y1: y + d / 2 } : { x0: x - d / 2, x1: x + d / 2, y0: y - w / 2, y1: y + w / 2 };
      if (!inside(r) || hits(r, 0.01)) continue;
      const it = { type, x, y, rot: ang, w, d, h, solid: true, box: r, ...base, ...extra };
      placed.push(r); items.push(it); out.push(it);
    }
    return out;
  }

  const area = (ix1 - ix0) * (iy1 - iy0);
  const minSide = Math.min(ix1 - ix0, iy1 - iy0);
  switch (room.tip) {
    case 'dormitor': {
      const size = area > 18 ? pick(rnd, [1.6, 1.8]) : area > 12 ? pick(rnd, [1.4, 1.6, 1.6]) : 1.4;
      const style = { linen: pick(rnd, PAL.linen), throw: pick(rnd, PAL.throw), wood: pick(rnd, PAL.wood), headboard: rnd() < 0.5 };
      const bed = tryWall('pat', size, 2.05, 0.95, { avoidExt: rnd() < 0.7, extra: style }) ?? tryWall('pat', 1.4, 2.0, 0.95, { extra: style });
      if (bed) besideOf(bed, 'noptiera', 0.45, 0.4, 0.5, { wood: style.wood });
      tryWall('dulap', Math.min(2.2, Math.max(1.2, minSide - 1.2)), 0.6, 1.85, { tall: true, extra: { wood: style.wood } });
      if (area > 12.5 && rnd() < 0.75) tryWall('birou', 1.2, 0.6, 0.75, { likeWindow: true, extra: { wood: style.wood } });
      if (area > 17 && rnd() < 0.6) tryWall('fotoliu', 0.8, 0.8, 0.8, { likeWindow: true, extra: { color: pick(rnd, PAL.sofa) } });
      break;
    }
    case 'garsoniera': {
      const style = { linen: pick(rnd, PAL.linen), throw: pick(rnd, PAL.throw), wood: pick(rnd, PAL.wood), color: pick(rnd, PAL.sofa) };
      const bed = tryWall('pat', 1.4, 2.0, 0.95, { avoidExt: true, extra: style });
      if (bed) besideOf(bed, 'noptiera', 0.42, 0.4, 0.5, { wood: style.wood }).slice(0, 1);
      const sofa = tryWall('canapea', 1.8, 0.88, 0.8, { extra: { ...style, variant: 'drept' } });
      if (sofa) { inFront(sofa, 'covor', 1.9, 1.3, 0.05, 0.012, { noBlock: true, color: pick(rnd, PAL.rug) }); inFront(sofa, 'masuta', 0.9, 0.5, 0.4, 0.4, { wood: style.wood }); }
      tryWall('dulap', 1.4, 0.6, 1.85, { tall: true, extra: { wood: style.wood } });
      break;
    }
    case 'living': {
      const style = { color: pick(rnd, PAL.sofa), wood: pick(rnd, PAL.wood) };
      const wantL = area > 16 && rnd() < 0.55;
      let sofa = wantL ? tryWall('canapea', 2.5, 1.65, 0.8, { extra: { ...style, variant: rnd() < 0.5 ? 'L-stanga' : 'L-dreapta' } }) : null;
      if (!sofa) sofa = tryWall('canapea', area > 20 ? 2.4 : 2.1, 0.92, 0.8, { extra: { ...style, variant: 'drept' } });
      if (!sofa) sofa = tryWall('canapea', 1.7, 0.88, 0.8, { extra: { ...style, variant: 'drept' } });
      if (sofa) {
        const deep = sofa.variant !== 'drept' ? 0.92 : sofa.d;
        const ref = { ...sofa, d: deep, x: sofa.x - (sofa.d - deep) / 2 * -Math.sin(sofa.rot), y: sofa.y - (sofa.d - deep) / 2 * Math.cos(sofa.rot) };
        inFront(ref, 'covor', 2.3, 1.7, 0.02, 0.012, { noBlock: true, color: pick(rnd, PAL.rug) });
        if (rnd() < 0.5) inFront(ref, 'masuta', 1.0, 0.55, 0.42, 0.4, { wood: style.wood });
        else inFront(ref, 'masutaRotunda', 0.75, 0.75, 0.4, 0.4, { wood: style.wood });
        const opp = { 0: 'N', [Math.PI]: 'S', [-Math.PI / 2]: 'E', [Math.PI / 2]: 'W' }[sofa.rot];
        tryWall('tv', area > 22 ? 2.0 : 1.6, 0.42, 0.5, { sides: [opp], keepOrder: true, pref: 'center', extra: { wood: style.wood } });
      }
      if (area > 14.5) {
        if (rnd() < 0.5) tryFree('masa', 1.4, 0.85, 0.75, [0.15, 0.62], { wood: style.wood });
        else tryFree('masaRotunda', 1.05, 1.05, 0.75, [0.55, 0.55], { wood: style.wood });
      }
      if (rnd() < 0.7) tryWall('planta', 0.45, 0.45, 1.25, { likeWindow: true, pref: rnd() < 0.5 ? 'start' : 'end', extra: { scale: 0.8 + rnd() * 0.5 } });
      if (area > 20 && rnd() < 0.6) tryWall('raft', 1.2, 0.35, 1.7, { tall: true, extra: { wood: style.wood } });
      break;
    }
    case 'bucatarie': {
      const lenOf = (s) => (s === 'N' || s === 'S' ? ix1 - ix0 : iy1 - iy0);
      const sidesByLen = ['N', 'S', 'E', 'W'].sort((p, q) => lenOf(q) - lenOf(p) + (rnd() - 0.5) * 0.4);
      const fronts = pick(rnd, ['#e8e4dc', '#c9ccc6', '#3b4045', '#d9cbb6', '#7f8c86']);
      let k = null;
      for (let L = Math.min(3.8, Math.max(ix1 - ix0, iy1 - iy0) - 0.6); L >= 1.4 && !k; L -= 0.2) {
        k = tryWall('bucatarie', L, 0.62, 0.9, { sides: sidesByLen, likeWindow: true, pref: rnd() < 0.5 ? 'start' : 'end', extra: { fronts } });
      }
      tryWall('frigider', 0.62, 0.65, 1.85, { tall: true, extra: { fronts } });
      if (area > 7 && rnd() < 0.7) tryFree('insula', 1.4, 0.85, 0.9, [0.75, 0.75], { fronts });
      else if (area > 5.2) tryFree('masa', 0.8, 0.8, 0.75, [0.5, 0.05], { wood: pick(rnd, PAL.wood), small: true });
      break;
    }
    case 'baie': {
      const lenMax = Math.max(ix1 - ix0, iy1 - iy0);
      if (lenMax >= 1.55 && rnd() < 0.65) tryWall('cada', Math.min(1.7, lenMax - 0.02), 0.72, 0.55, {});
      else tryWall('dus', 0.9, 0.9, 0.2, { pref: rnd() < 0.5 ? 'start' : 'end' });
      tryWall('lavoar', 0.6, 0.48, 0.85, {});
      tryWall('wc', 0.4, 0.62, 0.42, {});
      if (area > 4) tryWall('masina', 0.6, 0.58, 0.85, {});
      break;
    }
    case 'hol': {
      tryWall('dulap', Math.min(1.6, Math.max(ix1 - ix0, iy1 - iy0) - 1.4), 0.5, 1.85, { tall: true, extra: { wood: pick(rnd, PAL.wood) } }) ??
        tryWall('comoda', 0.9, 0.38, 0.9, { extra: { wood: pick(rnd, PAL.wood) } });
      if (area > 9) tryWall('banca', 1.0, 0.4, 0.45, { extra: { wood: pick(rnd, PAL.wood) } });
      break;
    }
    case 'dressing': {
      tryWall('dulap', Math.min(2.6, Math.max(ix1 - ix0, iy1 - iy0) - 0.3), 0.6, 1.85, { tall: true, extra: { wood: '#d9d2c4' } });
      tryWall('dulap', Math.min(1.6, minSide - 1.0), 0.6, 1.85, { tall: true, extra: { wood: '#d9d2c4' } });
      break;
    }
    case 'comercial': {
      tryWall('tejghea', Math.min(3.4, (ix1 - ix0) * 0.4), 0.7, 1.05, { sides: ['S', 'E'], pref: 'end' });
      for (let i = 0; i < 6; i++) tryFree('masaCafe', 0.7, 0.7, 0.75, [0.55, 0.55], { wood: '#b48a62' });
      break;
    }
    default: break;
  }
  return items;
}

function furnishBalcony(apt) {
  const b = polyBounds([apt.balcony.poly]);
  const rnd = rng(hashStr('balcon' + apt.id));
  const out = [];
  const horiz = b.w >= b.h;
  const big = apt.balcony.type === 'terasa';
  const f = big ? 0.35 + rnd() * 0.2 : 0.2 + rnd() * 0.5;
  const cx = horiz ? b.x0 + Math.max(0.8, b.w * f) : b.cx;
  const cy = horiz ? b.cy : b.y0 + Math.max(0.8, b.h * f);
  const base = { apt: apt.id, solid: true, balcony: true };
  out.push({ type: 'masaRotunda', x: cx, y: cy, w: 0.6, d: 0.6, h: 0.72, rot: 0, ...base, box: { x0: cx - 0.3, x1: cx + 0.3, y0: cy - 0.3, y1: cy + 0.3 }, wood: '#8f6a4d' });
  for (const s of [-1, 1]) {
    const x = horiz ? cx + s * 0.6 : cx, y = horiz ? cy : cy + s * 0.6;
    out.push({ type: 'scaun', x, y, w: 0.44, d: 0.44, h: 0.85, rot: horiz ? (s < 0 ? Math.PI / 2 : -Math.PI / 2) : (s < 0 ? Math.PI : 0), ...base, box: { x0: x - 0.22, x1: x + 0.22, y0: y - 0.22, y1: y + 0.22 } });
  }
  if (big) {
    const ly = horiz ? b.cy : b.y0 + b.h * (0.72 + rnd() * 0.1);
    const lx = horiz ? b.x0 + b.w * 0.75 : b.cx;
    out.push({ type: 'sezlong', x: lx, y: ly, w: 0.7, d: 1.9, h: 0.4, rot: horiz ? Math.PI / 2 : 0, ...base, box: horiz ? { x0: lx - 0.95, x1: lx + 0.95, y0: ly - 0.35, y1: ly + 0.35 } : { x0: lx - 0.35, x1: lx + 0.35, y0: ly - 0.95, y1: ly + 0.95 } });
    out.push({ type: 'planta', x: b.x0 + 0.45, y: b.y1 - 0.5, w: 0.5, d: 0.5, h: 1.4, rot: 0, ...base, scale: 1.2, box: { x0: b.x0 + 0.2, x1: b.x0 + 0.7, y0: b.y1 - 0.75, y1: b.y1 - 0.25 } });
  }
  return out;
}

/* -------------------------------------------- per-apartment plan geometry */
/** Wall solid intervals + openings restricted to one apartment's room edges (for 2D plans). */
export function apartmentPlan(floorLayout, apt) {
  const segs = [];
  const ops = [];
  const byKey = new Map();
  for (const e of apt.rooms.flatMap((r) => edgesOf(r.poly))) {
    if (!byKey.has(e.key)) byKey.set(e.key, []);
    byKey.get(e.key).push([e.t0, e.t1]);
  }
  for (const [key, ints] of byKey) {
    const L = floorLayout.lines.get(key);
    if (!L) continue;
    const extInts = unionIntervals(L.ext);
    for (const [a, b] of unionIntervals(ints)) {
      const m = (a + b) / 2;
      const ext = extInts.some(([e0, e1]) => m >= e0 && m <= e1);
      const th = ext ? floorLayout.tExt : floorLayout.tInt;
      const myOps = L.openings.filter((o) => o.t1 > a - EPS && o.t0 < b + EPS).sort((x, y) => x.t0 - y.t0);
      let cur = a - th / 2;
      for (const o of myOps) {
        if (o.t0 > cur) segs.push({ a: pointAt(L, cur), b: pointAt(L, o.t0), th, ext });
        cur = Math.max(cur, o.t1);
        if (!ops.includes(o)) ops.push(o);
      }
      if (b + th / 2 > cur) segs.push({ a: pointAt(L, cur), b: pointAt(L, b + th / 2), th, ext });
    }
  }
  return { segs, ops };
}
