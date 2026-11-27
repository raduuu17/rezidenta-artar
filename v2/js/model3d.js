// model3d.js — builds the landscape, every floor and the roof from the data, split into the
// construction layers of the story (structure, masonry, joinery, services, facade, finishes...).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { computeFloor, polyBounds, edgesOf, rng, hashStr, STATUS } from './layout.js';
import { Bucket, box, cyl, blob, frame, segBox, offsetPoly, prism, pointInPoly, FLOORING, buildFurniture, revealMaterial } from './kit.js';
import { columnPoints } from './santier.js';

const tmpColor = new THREE.Color();
export const CONCRETE = '#b9b8b1';
export const BRICK = '#c4876a';

/* ===================================================================== landscape */
/**
 * Existing context (streets, sidewalks, neighbouring blocks) is always there.
 * Everything the project adds outside (lawns, paths, playground, trees, cars, lamps) is the
 * "amenajari" layer and is planted at the end of the story.
 */
export function buildLandscape(model) {
  const s = model.site;
  const g = new THREE.Group();
  const r = rng(s.seed ?? 1);
  const ctx = new Bucket(0);
  const land = new Bucket(0);
  const flat = (bk, rect, color, z0, h) => box(bk, color, rect[0] + rect[2] / 2, rect[1] + rect[3] / 2, z0, rect[2], rect[3], h, 0, 0, 0);
  for (const rc of s.asfalt ?? []) flat(ctx, rc, '#a2a6a6', 0, 0.025);
  for (const rc of s.trotuare ?? []) flat(ctx, rc, '#d9d6cf', 0, 0.12);
  for (const v of s.vecini ?? []) {
    const [x, y, w, d] = v.dreptunghi;
    box(ctx, '#d0d3d1', x + w / 2, y + d / 2, 0, w, d, v.inaltime, v.rotatie ?? 0, 0, 0.12);
    for (let z = 3; z < v.inaltime - 0.5; z += 3) box(ctx, '#dadddb', x + w / 2, y + d / 2, z, w + 0.08, d + 0.08, 0.18, v.rotatie ?? 0, 0, 0);
  }
  for (const rc of s.gazon ?? []) flat(land, rc, '#adbb92', 0, 0.02);
  for (const rc of s.pavaj ?? []) flat(land, rc, '#d7d3ca', 0, 0.05);
  for (const p of s.alei ?? []) {
    const curve = new THREE.CatmullRomCurve3(p.puncte.map(([x, y]) => new THREE.Vector3(x, 0, y)), false, 'centripetal');
    const pts = curve.getSpacedPoints(Math.max(12, Math.round(curve.getLength() / 0.6)));
    const pos = [];
    const w = (p.latime ?? 1.5) / 2;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dy = b.z - a.z, L = Math.hypot(dx, dy) || 1;
      const nx = (-dy / L) * w, ny = (dx / L) * w;
      const A = [a.x + nx, a.z + ny], B = [a.x - nx, a.z - ny], Cc = [b.x + nx, b.z + ny], D = [b.x - nx, b.z - ny];
      const y = 0.045;
      pos.push(A[0], y, -A[1], B[0], y, -B[1], Cc[0], y, -Cc[1], B[0], y, -B[1], D[0], y, -D[1], Cc[0], y, -Cc[1]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const nrm = new Float32Array(pos.length);
    for (let i = 0; i < nrm.length; i += 3) nrm[i + 1] = 1;
    geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    land.push(geo, '#e3dccd', 0);
  }
  const carSpots = [];
  for (const pk of s.parcare ?? []) {
    const lw = pk.latimeLoc ?? 2.5, ld = pk.adancimeLoc ?? 5;
    for (let i = 0; i <= pk.locuri; i++) box(land, '#f4f4f0', pk.x + i * lw, pk.y + ld / 2, 0.025, 0.1, ld, 0.012, 0, 0, 0);
    for (const k of pk.ocupate ?? []) carSpots.push([pk.x + k * lw + lw / 2, pk.y + ld / 2 + 0.1]);
  }
  if (s.locJoaca) {
    const [x, y, w, d] = s.locJoaca.dreptunghi;
    box(land, '#a37a52', x + w / 2, y + d / 2, 0, w + 0.2, d + 0.2, 0.12, 0, 0, 0);
    box(land, '#e3d3ad', x + w / 2, y + d / 2, 0.02, w - 0.1, d - 0.1, 0.11, 0, 0, 0);
    const sx = x + w * 0.3, sy = y + d * 0.62;
    for (const o of [-1.3, 1.3]) for (const k of [-0.6, 0.6]) segBox(land, '#4d5a63', [sx + o, sy + k], [sx + o, sy], 0, 0.08, 2.2);
    box(land, '#4d5a63', sx, sy, 2.15, 2.8, 0.1, 0.1);
    for (const o of [-0.55, 0.55]) { box(land, '#3a3f43', sx + o, sy, 0.45, 0.04, 0.04, 1.7); box(land, '#d96b4a', sx + o, sy, 0.42, 0.45, 0.2, 0.05); }
    const lx = x + w * 0.72, ly = y + d * 0.4;
    box(land, '#7d9a8c', lx, ly, 0, 1.2, 1.2, 1.5, 0, 0.05);
    box(land, '#e7b04d', lx, ly, 1.5, 1.3, 1.3, 0.12);
    const slide = new THREE.BoxGeometry(0.6, 0.06, 2.6); slide.rotateX(-0.6); slide.translate(lx, 0.8, -(ly - 1.75));
    land.push(slide, '#e7b04d', 0);
    box(land, '#b48a62', x + w * 0.2, y + d * 0.22, 0, 2.2, 2.2, 0.3);
    box(land, '#efe2c2', x + w * 0.2, y + d * 0.22, 0.05, 1.9, 1.9, 0.27);
  }
  for (const [x, y, rot] of s.banci ?? []) {
    const f = frame({ x, y, rot });
    box(land, '#9b7350', ...f(0, 0), 0.42, 1.7, 0.45, 0.06, rot);
    box(land, '#9b7350', ...f(0, -0.2), 0.48, 1.7, 0.06, 0.4, rot);
    for (const lx of [-0.7, 0.7]) box(land, '#33383c', ...f(lx, 0), 0, 0.06, 0.45, 0.42, rot);
  }
  for (const [x, y, rot, n] of s.rasteleBiciclete ?? []) {
    const f = frame({ x, y, rot });
    for (let i = 0; i < (n ?? 5); i++) {
      const hoop = new THREE.TorusGeometry(0.38, 0.025, 6, 16, Math.PI);
      hoop.rotateY(rot);
      const [px, py] = f((i - (n - 1) / 2) * 0.75, 0);
      hoop.translate(px, 0.05, -py);
      land.push(hoop, '#3b4246', 0);
    }
  }
  const ctxMesh = new THREE.Mesh(ctx.build(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
  ctxMesh.receiveShadow = true; ctxMesh.castShadow = true;
  g.add(ctxMesh);
  const landMat = revealMaterial({}, '#9fb08a');
  const landMesh = new THREE.Mesh(land.build(), landMat);
  landMesh.receiveShadow = true; landMesh.castShadow = true;
  g.add(landMesh);
  const parts = [{ obj: landMesh, mat: landMat }];

  // instanced vegetation, cars and lamps, all in the landscaping layer
  const inst = (geo, mat, list, cast = true) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    list.forEach((o, i) => {
      e.set(0, o.rot ?? 0, 0); q.setFromEuler(e);
      mtx.compose(new THREE.Vector3(o.x, o.z ?? 0, -o.y), q, new THREE.Vector3(...(o.s ?? [1, 1, 1])));
      im.setMatrixAt(i, mtx);
      if (o.c) im.setColorAt(i, tmpColor.set(o.c));
    });
    im.castShadow = cast; im.receiveShadow = true;
    g.add(im);
    parts.push({ obj: im, mat });
    return im;
  };
  const leafMat = revealMaterial({ vertexColors: false, color: '#ffffff', roughness: 0.95, flatShading: true }, '#6f8a5c');
  const barkMat = revealMaterial({ vertexColors: false, color: '#ffffff', roughness: 1 }, '#6d5a48');
  const trunkGeo = new THREE.CylinderGeometry(0.09, 0.16, 1, 7).translate(0, 0.5, 0);
  const shapes = {
    foios: { geo: new THREE.IcosahedronGeometry(1, 1), cols: ['#7c9465', '#6e895d', '#8aa06f', '#94a777', '#728f69'], trunk: 0.42, w: 0.31, bark: '#6d5a48' },
    conifer: { geo: mergeGeometries([new THREE.ConeGeometry(1, 1.4, 8).translate(0, 0.2, 0), new THREE.ConeGeometry(0.72, 1.1, 8).translate(0, 0.85, 0)]), cols: ['#4f6a55', '#5a735d', '#476253'], trunk: 0.18, w: 0.3, bark: '#5b4a3b' },
    columnar: { geo: new THREE.IcosahedronGeometry(1, 1), cols: ['#6c8a5c', '#7a9363', '#66805a'], trunk: 0.2, w: 0.2, bark: '#6d5a48', tall: true },
    mesteacan: { geo: new THREE.IcosahedronGeometry(1, 0), cols: ['#a4b47c', '#97ab70', '#b0bb83'], trunk: 0.45, w: 0.3, bark: '#e9e6df' },
  };
  const trees = { foios: [], conifer: [], columnar: [], mesteacan: [] };
  const trunks = [];
  for (const t of s.copaci ?? []) {
    const type = shapes[t.tip] ? t.tip : 'foios';
    const sh = shapes[type];
    const h = (t.h ?? 6) * (0.9 + r() * 0.2);
    const th = h * sh.trunk;
    const rad = sh.tall ? h * 0.17 : type === 'conifer' ? h * 0.26 : h * sh.w * (0.85 + r() * 0.3);
    const sy = sh.tall ? (h - th) / 2 : type === 'conifer' ? (h - th) / 1.8 : rad * (0.8 + r() * 0.35);
    trees[type].push({ x: t.x, y: t.y, z: type === 'conifer' ? th + 0.5 : th + sy * 0.92, rot: r() * 6.28, s: [rad, sy, rad * (0.85 + r() * 0.3)], c: sh.cols[Math.floor(r() * sh.cols.length)] });
    trunks.push({ x: t.x, y: t.y, z: 0, rot: r() * 6.28, s: [1 + h * 0.03, th + sy * 0.6, 1 + h * 0.03], c: sh.bark });
  }
  for (const [k, list] of Object.entries(trees)) if (list.length) inst(shapes[k].geo, leafMat, list);
  if (trunks.length) inst(trunkGeo, barkMat, trunks);
  const sh = s.arbusti;
  if (sh) {
    const avoid = sh.evita ?? [];
    const pathPts = (s.alei ?? []).flatMap((p) => new THREE.CatmullRomCurve3(p.puncte.map(([x, y]) => new THREE.Vector3(x, 0, y)), false, 'centripetal').getSpacedPoints(60));
    const fpb = polyBounds([model.footprint]);
    const list = [];
    let guard = 0;
    while (list.length < sh.numar && guard++ < sh.numar * 60) {
      const z = sh.zone[Math.floor(r() * sh.zone.length)];
      const x = z[0] + r() * z[2], y = z[1] + r() * z[3];
      if (avoid.some(([ax, ay, aw, ad]) => x > ax && x < ax + aw && y > ay && y < ay + ad)) continue;
      if (x > fpb.x0 - 6 && x < fpb.x1 + 6 && y > fpb.y0 - 6 && y < fpb.y1 + 3) continue;
      if (pathPts.some((p) => Math.hypot(p.x - x, p.z - y) < 1.6)) continue;
      if ((s.copaci ?? []).some((t) => Math.hypot(t.x - x, t.y - y) < 1.2)) continue;
      const sc = 0.35 + r() * 0.55;
      const n = r() < 0.35 ? 3 : 1;
      for (let i = 0; i < n; i++) {
        const ox = i ? (r() - 0.5) * 1.4 : 0, oy = i ? (r() - 0.5) * 1.4 : 0;
        const ss = sc * (i ? 0.6 + r() * 0.4 : 1);
        list.push({ x: x + ox, y: y + oy, z: ss * 0.45, rot: r() * 6.28, s: [ss * (1 + r() * 0.4), ss * (0.7 + r() * 0.3), ss], c: ['#80985f', '#6f8858', '#93a26c', '#a0a36a', '#7b8f6d'][Math.floor(r() * 5)] });
      }
    }
    inst(new THREE.IcosahedronGeometry(1, 1), leafMat, list, false);
  }
  const mk = (L, W, H, cabL, cabH, cabOff) => {
    const b = new Bucket(0);
    box(b, '#ffffff', 0, 0, 0.28, L, W, H * 0.55, 0, 0.18, 0);
    box(b, '#30363a', cabOff, 0, 0.28 + H * 0.5, cabL, W * 0.86, cabH, 0, 0.16, 0);
    for (const sx of [-L * 0.32, L * 0.32]) for (const sy of [-W / 2 + 0.12, W / 2 - 0.12]) {
      b.push(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 12).rotateX(Math.PI / 2).translate(sx, 0.33, -sy), '#202325', 0);
    }
    return b.build().rotateY(Math.PI / 2);
  };
  const carGeos = [mk(4.2, 1.8, 1.0, 2.2, 0.55, -0.15), mk(4.6, 1.85, 0.95, 2.4, 0.5, -0.1), mk(4.5, 1.95, 1.25, 2.9, 0.6, -0.35)];
  const carMat = revealMaterial({ roughness: 0.45, metalness: 0.25 }, '#8a9095');
  const paints = ['#e9e9e6', '#2e3236', '#8a9095', '#6b7f95', '#9c3f3a', '#c8c2b5', '#45604f'];
  const cars = [[], [], []];
  for (const [x, y] of carSpots) cars[Math.floor(r() * 3)].push({ x: x + (r() - 0.5) * 0.25, y, rot: (r() < 0.5 ? 0 : Math.PI) + (r() - 0.5) * 0.06, c: paints[Math.floor(r() * paints.length)] });
  cars.forEach((list, i) => list.length && inst(carGeos[i], carMat, list));
  const lamps = (s.stalpiIluminat ?? []).map(([x, y]) => ({ x, y, rot: r() * 6.28, c: '#3a4044' }));
  if (lamps.length) {
    const b = new Bucket(0);
    cyl(b, '#ffffff', 0, 0, 0, 0.06, 4.2, 8);
    box(b, '#ffffff', 0.25, 0, 4.15, 0.7, 0.18, 0.1);
    box(b, '#fff6df', 0.4, 0, 4.1, 0.34, 0.14, 0.05);
    inst(b.build(), revealMaterial({ roughness: 0.6 }, '#3a4044'), lamps);
  }
  return { group: g, parts };
}

/* ===================================================================== floors */
const LAYERS = ['slab', 'frame', 'masonry', 'facade', 'joinery', 'glass', 'install', 'finish', 'finishGlass'];

export function buildLevel(model, level, glassBase, landMat) {
  const m = model, C = m.facade.colors;
  const L = computeFloor(m, level);
  const floorDef = L.floor;
  const H = m.floorH, sT = m.slabT;
  const group = new THREE.Group();
  group.userData.level = level;
  const baseY = m.base + level * H;
  group.position.y = baseY;
  const extColor = C[floorDef.material] ?? C.tencuiala;
  const B = Object.fromEntries(LAYERS.map((k) => [k, new Bucket(sT)]));
  const garden = new Bucket(-m.base);
  const outSign = (a, b, poly, n) => {
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return pointInPoly([mid[0] + n[0] * 0.4, mid[1] + n[1] * 0.4], poly) ? -1 : 1;
  };

  // ---- structure: slab, columns, beams, core, stairs
  const slabPoly = offsetPoly(m.footprint, 0.18);
  prism(B.slab, CONCRETE, slabPoly, 0, sT, 0);
  for (const o of L.outdoor) if (o.type === 'consola') { const b = polyBounds([o.poly]); box(B.slab, CONCRETE, b.cx, b.cy, sT - 0.2, b.w, b.h, 0.2, 0, 0, 0); }
  const core = floorDef.common.find((s) => s.tip === 'scara');
  for (const [x, y] of columnPoints(m, floorDef.footprint, core)) box(B.frame, CONCRETE, x, y, sT, 0.26, 0.26, H - sT, 0, 0, 0.12);
  for (const e of edgesOf(floorDef.footprint)) {
    const a = [e.n[0] * e.c + e.dir[0] * e.t0, e.n[1] * e.c + e.dir[1] * e.t0];
    const b = [e.n[0] * e.c + e.dir[0] * e.t1, e.n[1] * e.c + e.dir[1] * e.t1];
    segBox(B.frame, CONCRETE, a, b, H - 0.45, 0.26, 0.45);
  }
  if (core) {
    const cb = polyBounds([core.poly]);
    for (const x of [cb.x0, cb.x1]) segBox(B.frame, '#b2b1aa', [x, cb.y0 + 0.4], [x, cb.y1], sT, 0.22, H - sT);
  }
  for (const s of floorDef.common) {
    if (s.scara) {
      const [x, y, w, d] = s.scara;
      const flightW = w / 2 - 0.05, steps = 9, run = (d - 1.3) / steps, rise = H / 2 / steps;
      for (let i = 0; i < steps; i++) {
        box(B.frame, '#c9c7c0', x + flightW / 2, y + run * (i + 0.5), sT, flightW, run, rise * (i + 1), 0, 0, 0.1);
        box(B.frame, '#c9c7c0', x + w - flightW / 2, y + d - 1.3 - run * (i + 0.5), sT + H / 2, flightW, run, rise * (i + 1), 0, 0, 0.1);
      }
      box(B.frame, '#c9c7c0', x + w / 2, y + d - 0.65, sT + H / 2 - 0.12, w, 1.3, 0.12, 0, 0, 0.1);
      box(B.finish, '#5c6266', x + w / 2, y + (d - 1.3) / 2, sT, 0.06, d - 1.3, H * 0.75);
    }
    if (s.lift) {
      const [x, y, w, d] = s.lift;
      box(B.frame, '#a9a8a1', x + w / 2, y + d / 2, sT, w, d, H - sT - 0.01, 0, 0, 0.1);
      box(B.joinery, '#b9bec2', x + w / 2, y - 0.01, sT, 0.9, 0.02, 2.1);
    }
  }
  for (const [px, py] of floorDef.pillars) cyl(B.frame, CONCRETE, px, py, -m.base, 0.17, H + m.base, 16);

  // ---- masonry (all walls) + facade skin on the outside of exterior walls
  for (const w of L.walls) {
    const h = w.zt - w.zb;
    if (w.ext && w.th > 0.2) {
      const sg = outSign(w.a, w.b, floorDef.footprint, w.n);
      const skin = 0.07;
      segBox(B.facade, extColor, w.a, w.b, sT + w.zb, skin, h, sg * (w.th / 2 - skin / 2));
      segBox(B.masonry, '#ffffff', w.a, w.b, sT + w.zb, w.th - skin, h, -sg * (skin / 2));
    } else segBox(B.masonry, '#ffffff', w.a, w.b, sT + w.zb, w.th, h);
  }
  // slab edge band (covers the concrete edge once the facade is done)
  for (const e of edgesOf(slabPoly)) {
    const a = [e.n[0] * e.c + e.dir[0] * e.t0, e.n[1] * e.c + e.dir[1] * e.t0];
    const b = [e.n[0] * e.c + e.dir[0] * e.t1, e.n[1] * e.c + e.dir[1] * e.t1];
    segBox(B.facade, extColor === C.metal ? '#3a3f43' : '#e8e6e0', a, b, -0.01, 0.05, sT + 0.02, outSign(a, b, slabPoly, e.n) * 0.03);
  }

  // ---- joinery: frames, glass, sills
  for (const o of L.openings) {
    if (!['fereastra', 'vitrina', 'balcon', 'intrareBloc', 'usaSticla'].includes(o.kind)) continue;
    const a = [o.p[0] - o.dir[0] * o.w / 2, o.p[1] - o.dir[1] * o.w / 2];
    const b = [o.p[0] + o.dir[0] * o.w / 2, o.p[1] + o.dir[1] * o.w / 2];
    const z0 = sT + o.sill, h = o.head - o.sill;
    segBox(B.glass, '#ffffff', a, b, z0, 0.03, h);
    const fr = 0.05, depth = Math.min(0.12, (o.th ?? 0.3) * 0.6);
    segBox(B.joinery, C.rame, a, b, z0, depth, fr);
    segBox(B.joinery, C.rame, a, b, z0 + h - fr, depth, fr);
    const n = Math.max(1, Math.round(o.w / (o.kind === 'vitrina' ? 1.6 : 1.3)));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      segBox(B.joinery, C.rame, [p[0] - o.dir[0] * fr / 2, p[1] - o.dir[1] * fr / 2], [p[0] + o.dir[0] * fr / 2, p[1] + o.dir[1] * fr / 2], z0, depth, h);
    }
    if (o.kind === 'fereastra' && o.ext && o.sill > 0.3) {
      const sg = outSign(o.p, o.p, floorDef.footprint, o.line.n);
      segBox(B.joinery, C.rame, a, b, z0 - 0.04, 0.08, 0.04, sg * ((o.th ?? 0.3) / 2 + 0.03));
    }
  }

  // ---- services: radiators under windows, risers in the core
  for (const o of L.openings) {
    if (o.kind !== 'fereastra' || !o.ext || !o.apt) continue;
    const apt = L.apts.find((a) => a.id === o.apt);
    const room = apt?.rooms.find((r) => r.id === o.room);
    if (!room || room.tip === 'bucatarie') continue;
    const sg = outSign(o.p, o.p, floorDef.footprint, o.line.n);
    const off = -sg * ((o.th ?? 0.3) / 2 + 0.07);
    const w = Math.min(1.2, o.w * 0.7);
    const a = [o.p[0] - o.dir[0] * w / 2, o.p[1] - o.dir[1] * w / 2], b = [o.p[0] + o.dir[0] * w / 2, o.p[1] + o.dir[1] * w / 2];
    if (room.tip === 'baie') segBox(B.install, '#f3f3f1', a, b, sT + 0.45, 0.05, 0.9, off);
    else segBox(B.install, '#f3f3f1', a, b, sT + 0.14, 0.08, Math.min(0.55, Math.max(0.3, o.sill - 0.2)), off);
  }
  if (core) {
    const cb = polyBounds([core.poly]);
    [['#b4473f', 0.25], ['#3f6fb4', 0.42], ['#8d9296', 0.6]].forEach(([col, dx]) => cyl(B.install, col, cb.x0 + dx, cb.y1 - 0.3, sT, 0.05, H - sT, 8));
  }

  // ---- facade: wood fins, railings, balcony decks, canopy, terraces
  for (const sl of m.facade.slats) {
    if (!(sl.etaje ?? []).includes(level)) continue;
    const a = sl.de, b = sl.pana;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let nrm = [-dir[1], dir[0]];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (pointInPoly([mid[0] + nrm[0] * 0.5, mid[1] + nrm[1] * 0.5], m.footprint)) nrm = [-nrm[0], -nrm[1]];
    const off = (sl.distanta ?? 0.2) + (sl.adancime ?? 0.1) / 2;
    const col = C[sl.material] ?? C.lemn;
    const n = Math.floor(len / (sl.pas ?? 0.25));
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * len;
      box(B.facade, col, a[0] + dir[0] * t + nrm[0] * off, a[1] + dir[1] * t + nrm[1] * off, 0, sl.latime ?? 0.05, sl.adancime ?? 0.1, H, Math.atan2(dir[1], dir[0]), 0, 0);
    }
    box(B.facade, C.metal, mid[0] + nrm[0] * off, mid[1] + nrm[1] * off, H - 0.08, len + 0.1, (sl.adancime ?? 0.1) + 0.04, 0.08, Math.atan2(dir[1], dir[0]));
  }
  const railing = (a, b, kind, z0, inset = 0) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    if (len < 0.05) return;
    let nrm = [-dy / len, dx / len];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!pointInPoly([mid[0] + nrm[0] * 0.3, mid[1] + nrm[1] * 0.3], m.footprint) && inset) nrm = [-nrm[0], -nrm[1]];
    const A = [a[0] + nrm[0] * inset, a[1] + nrm[1] * inset], Bp = [b[0] + nrm[0] * inset, b[1] + nrm[1] * inset];
    if (kind === 'sticla') {
      segBox(B.glass, '#ffffff', A, Bp, z0 + 0.05, 0.025, 0.95);
      segBox(B.facade, C.metal, A, Bp, z0 + 1.0, 0.07, 0.05);
      segBox(B.facade, C.metal, A, Bp, z0, 0.06, 0.06);
    } else if (kind === 'metal') {
      segBox(B.facade, C.metal, A, Bp, z0 + 1.0, 0.06, 0.05);
      segBox(B.facade, C.metal, A, Bp, z0 + 0.06, 0.05, 0.04);
      const n = Math.max(2, Math.round(len / 0.13));
      for (let i = 0; i <= n; i++) box(B.facade, C.metal, A[0] + (Bp[0] - A[0]) * i / n, A[1] + (Bp[1] - A[1]) * i / n, z0, 0.025, 0.025, 1.0, 0, 0, 0);
    } else {
      for (let k = 0; k < 5; k++) segBox(B.facade, C.lemn, A, Bp, z0 + 0.12 + k * 0.2, 0.05, 0.12);
      segBox(B.facade, C.metal, A, Bp, z0 + 1.02, 0.06, 0.04);
    }
  };
  for (const rl of L.railings) railing(rl.a, rl.b, rl.kind, sT, rl.inset);
  const flatFinish = (bk, poly, color, z0 = sT, h = 0.015) => {
    const b = polyBounds([poly]);
    if (poly.length === 4) box(bk, color, b.cx, b.cy, z0, b.w, b.h, h, 0, 0, 0);
    else prism(bk, color, poly, z0, h, 0);
  };
  for (const t of floorDef.terraces) flatFinish(B.facade, t.poly, '#a98463');
  for (const o of L.outdoor) {
    const b = polyBounds([o.poly]);
    if (o.type === 'consola') {
      box(B.facade, o.railing === 'lemn' ? '#a8805c' : '#c9c5bd', b.cx, b.cy, sT, b.w - 0.04, b.h - 0.04, 0.02, 0, 0, 0);
      box(B.facade, extColor === C.metal ? '#3a3f43' : '#e9e7e1', b.cx, b.cy, sT - 0.21, b.w + 0.04, b.h + 0.04, 0.02, 0, 0, 0);
      for (const e of o.edges) railing(e.a, e.b, o.railing, sT);
    } else if (o.type === 'terasa') flatFinish(B.facade, o.poly, '#a98463');
    else if (o.type === 'gradina') {
      box(garden, '#a7b98b', b.cx, b.cy, -m.base + 0.03, b.w, b.h, 0.03, 0, 0, 0);
      const near = edgesOf(floorDef.footprint).find((e) => edgesOf(o.poly).some((g2) => g2.key === e.key));
      if (near) {
        const patio = 1.7;
        if (Math.abs(near.dir[0]) > 0.5) {
          const toY = b.cy < near.n[1] * near.c ? 1 : -1;
          box(garden, '#cbc6bc', b.cx, toY > 0 ? b.y1 - patio / 2 : b.y0 + patio / 2, -m.base, b.w, patio, m.base + sT - 0.02, 0, 0, 0);
        } else {
          const toX = b.cx < near.n[0] * near.c ? 1 : -1;
          box(garden, '#cbc6bc', toX > 0 ? b.x1 - patio / 2 : b.x0 + patio / 2, b.cy, -m.base, patio, b.h, m.base + sT - 0.02, 0, 0, 0);
        }
      }
      for (const e of o.edges) {
        const dx = e.b[0] - e.a[0], dy = e.b[1] - e.a[1], len = Math.hypot(dx, dy), ang = Math.atan2(dy, dx);
        box(garden, '#6a8657', e.a[0] + dx / 2, e.a[1] + dy / 2, -m.base, len + 0.3, 0.6, 0.78, ang, 0.1, 0.15);
        const n = Math.max(1, Math.round(len / 1.7));
        for (let i = 0; i < n; i++) {
          const t = (i + 0.5) / n, hh = 0.14 + ((i * 37) % 5) * 0.035;
          box(garden, i % 2 ? '#738f5d' : '#6d8a59', e.a[0] + dx * t, e.a[1] + dy * t, -m.base + 0.7, (len / n) * 0.86, 0.5, hh, ang, 0.06, 0);
        }
      }
    }
  }
  if (m.entrance?.copertina && m.entrance.etaj === level) {
    const [x, y, w, d] = m.entrance.copertina.dreptunghi;
    const zc = sT + (m.entrance.copertina.inaltime ?? 2.8);
    box(B.facade, C.metal, x + w / 2, y + d / 2, zc, w, d, 0.16);
    box(B.facade, C.lemn, x + w / 2, y + d / 2, zc - 0.02, w - 0.2, d - 0.2, 0.02);
  }

  // ---- finishes: floors, furniture (incl. wall cabinets)
  for (const a of L.apts) for (const r of a.rooms) flatFinish(B.finish, r.poly, FLOORING[r.tip] ?? '#cbbfae');
  for (const s of floorDef.common) flatFinish(B.finish, s.poly, FLOORING[s.tip] ?? '#d2d0ca');
  for (const it of L.furniture) buildFurniture(it, B.finish, B.finishGlass, B.finish, sT);

  // ---- meshes + one material per layer (each with its own clipping planes)
  const mats = {};
  const caps = { slab: '#a6a59e', frame: '#a6a59e', masonry: BRICK, facade: extColor, joinery: C.rame, install: '#d8d8d4', finish: '#c9b48f' };
  const meshes = {};
  for (const k of LAYERS) {
    const geo = B[k].build();
    if (!geo) continue;
    const isGlass = k === 'glass' || k === 'finishGlass';
    const mat = isGlass ? revealMaterial({ glass: true, color: glassBase.color, roughness: 0.06, metalness: 0.2, transparent: true, opacity: k === 'finishGlass' ? 0.3 : 0.42, depthWrite: false }) : revealMaterial({}, caps[k]);
    if (k === 'masonry') mat.color.set(BRICK);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = !isGlass; mesh.receiveShadow = !isGlass;
    group.add(mesh);
    mats[k] = mat; meshes[k] = mesh;
  }
  // thin dark edges on the masonry make the model read like an architectural model
  const lineMat = new THREE.LineBasicMaterial({ color: '#2a3033', transparent: true, opacity: 0.16, depthWrite: false });
  lineMat.clippingPlanes = mats.masonry.clippingPlanes;
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(meshes.masonry.geometry, 30), lineMat);
  group.add(lines);
  let gardenMesh = null;
  if (!garden.empty) { gardenMesh = new THREE.Mesh(garden.build(), landMat); gardenMesh.castShadow = true; gardenMesh.receiveShadow = true; group.add(gardenMesh); }

  const fb = polyBounds([m.footprint]);
  const proxy = new THREE.Mesh(new THREE.BoxGeometry(fb.w + 3, H, fb.h + 3), new THREE.MeshBasicMaterial({ visible: false }));
  proxy.position.set(fb.cx, H / 2, -fb.cy);
  proxy.userData.level = level;
  group.add(proxy);

  // status overlays per apartment
  const overlay = new THREE.Group(), outlines = new THREE.Group();
  const apts = {};
  for (const a of L.apts) {
    const shape = new THREE.Shape(a.contour.map(([x, y]) => new THREE.Vector2(x, y)));
    const fillMat = new THREE.MeshBasicMaterial({ color: STATUS[a.status]?.color ?? '#888', transparent: true, opacity: 0.32, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), fillMat);
    fill.position.y = sT + 0.03;
    fill.userData.apt = a.id;
    fill.renderOrder = 2;
    overlay.add(fill);
    const ob = new Bucket(0);
    for (let i = 0; i < a.contour.length; i++) segBox(ob, '#ffffff', a.contour[i], a.contour[(i + 1) % a.contour.length], 0, 0.16, 0.06);
    const lm = new THREE.MeshBasicMaterial({ color: STATUS[a.status]?.color ?? '#888' });
    const outline = new THREE.Mesh(ob.build(), lm);
    outlines.add(outline);
    apts[a.id] = { fill, outline, fillMat, lineMat: lm, status: a.status };
  }
  overlay.visible = false; outlines.visible = false;
  group.add(overlay, outlines);
  return { level, group, meshes, mats, lines, lineMat, gardenMesh, proxy, overlay, outlines, apts, layout: L, baseY, extColor };
}

/* ===================================================================== roof */
export function buildRoof(model) {
  const m = model, C = m.facade.colors;
  const top = m.floors[m.floors.length - 1];
  const fp = top.footprint;
  const group = new THREE.Group();
  const baseY = m.base + m.floors.length * m.floorH;
  group.position.y = baseY;
  const R = m.roof ?? {};
  const topColor = C[top.material] ?? C.tencuiala;
  const slab = new Bucket(0.3), build = new Bucket(0.3), green = new Bucket(0.3);
  prism(slab, CONCRETE, offsetPoly(fp, 0.18), 0, 0.3, 0);
  const parH = R.inaltimeAtic ?? 0.6;
  for (const e of edgesOf(offsetPoly(fp, 0.05))) {
    const a = [e.n[0] * e.c + e.dir[0] * e.t0, e.n[1] * e.c + e.dir[1] * e.t0];
    const b = [e.n[0] * e.c + e.dir[0] * e.t1, e.n[1] * e.c + e.dir[1] * e.t1];
    segBox(build, topColor, a, b, 0.3, 0.26, parH);
  }
  prism(build, '#45494c', offsetPoly(fp, -0.12), 0.3, 0.06, 0); // waterproofing membrane
  if (R.iesireScara) {
    const core = top.common.find((s) => s.tip === 'scara');
    if (core) {
      const [x, y, w, d] = core.dreptunghi;
      box(build, topColor === C.metal ? '#3c4246' : C.metal, x + w / 2, y + d / 2 + 0.6, 0.3, w - 0.3, d - 1.6, 2.6, 0, 0, 0.1);
      box(build, '#b8c3c7', x + w / 2, y + 1.38, 0.4, 1.0, 0.04, 2.1);
      box(build, C.metal, x + w / 2, y + d / 2 + 0.6, 2.9, w + 0.1, d - 1.3, 0.12);
    }
  }
  prism(green, R.tip === 'verde' ? '#8fa173' : '#b9b6ae', offsetPoly(fp, -0.3), 0.36, 0.08, 0);
  if (R.tip === 'verde') {
    const r = rng(hashStr('acoperis'));
    const fb = polyBounds([fp]);
    const inner = offsetPoly(fp, -0.6);
    for (let i = 0; i < 70; i++) {
      const x = fb.x0 + 0.8 + r() * (fb.w - 1.6), y = fb.y0 + 0.8 + r() * (fb.h - 1.6);
      if (!pointInPoly([x, y], inner)) continue;
      blob(green, ['#9caf7d', '#83996a', '#a7a676'][i % 3], x, y, 0.46, 0.25 + r() * 0.3, 0.35, 0);
    }
  }
  if (R.terasa) {
    const [x, y, w, d] = R.terasa;
    box(green, '#a98463', x + w / 2, y + d / 2, 0.44, w, d, 0.06, 0, 0, 0);
    for (const [px, py] of [[x + 0.6, y + 0.6], [x + w - 0.6, y + d - 0.6]]) { box(green, '#4b5155', px, py, 0.5, 0.7, 0.7, 0.5, 0, 0.04); blob(green, '#6e895d', px, py, 1.2, 0.45, 1.1); }
    box(green, '#9b7350', x + w * 0.5, y + d * 0.35, 0.5, 1.8, 0.5, 0.42);
  }
  if (R.panouriSolare) {
    const [x, y, w, d] = R.panouriSolare.dreptunghi;
    const rows = R.panouriSolare.randuri ?? 2, cols = R.panouriSolare.coloane ?? 4;
    const pw = w / cols - 0.15, pd = d / rows - 0.6;
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const g = new THREE.BoxGeometry(pw, 0.05, pd);
      g.rotateX(0.32);
      g.translate(x + (j + 0.5) * (w / cols), 0.95, -(y + (i + 0.5) * (d / rows)));
      green.push(g, '#2f3d4f', 0);
      box(green, '#8d9296', x + (j + 0.5) * (w / cols), y + (i + 0.5) * (d / rows) - pd * 0.3, 0.44, 0.06, 0.06, 0.45);
    }
  }
  const mk = (bk, cap) => {
    const mat = revealMaterial({}, cap);
    const mesh = new THREE.Mesh(bk.build(), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh);
    return { mesh, mat };
  };
  return { group, baseY, slab: mk(slab, '#a6a59e'), build: mk(build, topColor), green: mk(green, '#8fa173') };
}
