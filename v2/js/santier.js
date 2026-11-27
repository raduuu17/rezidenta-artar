// santier.js — construction site and foundations, generated from bloc.json ("santier" + building footprint).
// Pit, blinding concrete, rebar, raft, foundation walls, waterproofing, backfill, site fence, containers,
// material stacks, a tower crane and scaffolding. Each part is returned with the layer it belongs to.
import * as THREE from 'three';
import { Bucket, box, segBox, offsetPoly, revealMaterial } from './kit.js';
import { edgesOf, polyBounds } from './layout.js';

const tmp = new THREE.Vector3();

/** box between two 3D points (plan x, plan y, height z) */
function beam(bk, color, a, b, th, ao = 0) {
  const A = new THREE.Vector3(a[0], a[2], -a[1]), B = new THREE.Vector3(b[0], b[2], -b[1]);
  const len = A.distanceTo(B);
  if (len < 1e-4) return;
  const g = new THREE.BoxGeometry(th, len, th);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tmp.subVectors(B, A).normalize());
  g.applyQuaternion(q);
  g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
  bk.push(g, color, ao);
}
function shapeWithHole(outer, hole) {
  const s = new THREE.Shape(outer.map(([x, y]) => new THREE.Vector2(x, y)));
  if (hole) s.holes.push(new THREE.Path(hole.map(([x, y]) => new THREE.Vector2(x, y)).reverse()));
  return new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
}
const rect = (b, d = 0) => [[b.x0 - d, b.y0 - d], [b.x1 + d, b.y0 - d], [b.x1 + d, b.y1 + d], [b.x0 - d, b.y1 + d]];

export function buildConstruction(model) {
  const S = model.raw.santier ?? {};
  const fb = model.footBounds;
  const D = S.adancimeSapatura ?? 2.0;
  const zone = S.zonaLucru ?? 9;
  const pit = { x0: fb.x0 - 1.6, y0: fb.y0 - 1.6, x1: fb.x1 + 1.6, y1: fb.y1 + 1.6 };
  const out = { parts: [], D, pit, zone: { x0: fb.x0 - zone, y0: fb.y0 - zone, x1: fb.x1 + zone, y1: fb.y1 + zone } };
  const add = (layer, obj, extra = {}) => { out.parts.push({ layer, obj, ...extra }); return obj; };
  const C = model.facade.colors;

  // ---- ground with the pit cut out (context, always visible)
  const groundGeo = (() => {
    const s = new THREE.Shape();
    s.absarc(fb.cx, fb.cy, 260, 0, Math.PI * 2, false);
    s.holes.push(new THREE.Path(rect(pit).map(([x, y]) => new THREE.Vector2(x, y)).reverse()));
    return new THREE.ShapeGeometry(s, 48).rotateX(-Math.PI / 2);
  })();
  const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ color: '#d9d5cd', roughness: 1 }) /* warm stone, matches the page */);
  ground.position.y = -0.02;
  ground.receiveShadow = true;
  out.ground = ground;

  // ---- earth over the work zone (site setup), removed when the landscaping arrives
  const earthMat = revealMaterial({ vertexColors: false, color: '#ad9473', roughness: 1, side: THREE.FrontSide });
  const earth = new THREE.Mesh(shapeWithHole(rect(out.zone, 1.5), rect(pit)), earthMat);
  earth.position.y = 0.0;
  earth.receiveShadow = true;
  add('pamant', earth, { mode: 'earth' });

  // ---- the empty plot before works start (wild grass), replaced by bare earth as the site is set up
  const grassMat = revealMaterial({ vertexColors: false, color: '#b4bf96', roughness: 1, side: THREE.FrontSide });
  grassMat.clippingPlanes[0].normal.set(1, 0, 0);
  const grass = new THREE.Mesh(shapeWithHole(rect(out.zone, 1.5), null), grassMat);
  grass.position.y = 0.004;
  grass.receiveShadow = true;
  add('teren', grass, { mode: 'grass' });
  // the future footprint marked out on the grass (dashed white line), a hint of what is coming
  const mark = new Bucket(0);
  for (const e of edgesOf(model.footprint)) {
    for (let t = e.t0; t < e.t1 - 0.05; t += 1.1) {
      const t1 = Math.min(t + 0.7, e.t1);
      const a = [e.n[0] * e.c + e.dir[0] * t, e.n[1] * e.c + e.dir[1] * t], b = [e.n[0] * e.c + e.dir[0] * t1, e.n[1] * e.c + e.dir[1] * t1];
      segBox(mark, '#ffffff', a, b, 0.006, 0.16, 0.012);
    }
  }
  const markMat = revealMaterial({ side: THREE.FrontSide }, '#f7f6f1');
  markMat.clippingPlanes[0].normal.set(1, 0, 0);
  add('teren', new THREE.Mesh(mark.build(), markMat), { mode: 'grass' });

  // ---- excavated pit: walls + floor, scaled in depth while digging
  const pitGroup = new THREE.Group();
  const pitMat = new THREE.MeshStandardMaterial({ color: '#9b8264', roughness: 1 });
  const wallMat = new THREE.MeshStandardMaterial({ color: '#8a7257', roughness: 1 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(pit.x1 - pit.x0, pit.y1 - pit.y0).rotateX(-Math.PI / 2), pitMat);
  floor.position.set((pit.x0 + pit.x1) / 2, -D, -(pit.y0 + pit.y1) / 2);
  floor.receiveShadow = true;
  pitGroup.add(floor);
  const pw = (len, x, y, rotY) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, D), wallMat);
    m.position.set(x, -D / 2, -y); m.rotation.y = rotY; m.receiveShadow = true;
    pitGroup.add(m);
  };
  const W = pit.x1 - pit.x0, H = pit.y1 - pit.y0;
  pw(W, (pit.x0 + pit.x1) / 2, pit.y0, Math.PI); // south wall looks north, into the pit (-z)
  pw(W, (pit.x0 + pit.x1) / 2, pit.y1, 0);
  pw(H, pit.x0, (pit.y0 + pit.y1) / 2, Math.PI / 2);
  pw(H, pit.x1, (pit.y0 + pit.y1) / 2, -Math.PI / 2);
  out.pit = Object.assign(pit, { group: pitGroup, floorMat: pitMat });
  add('groapa', pitGroup, { mode: 'pit' });

  // ---- backfill ring around the foundation walls
  const fill = new THREE.Mesh(shapeWithHole(rect(pit), offsetPoly(model.footprint, 0.2)), new THREE.MeshStandardMaterial({ color: '#9b8264', roughness: 1 }));
  fill.receiveShadow = true;
  add('umplutura', fill, { mode: 'backfill' });

  // ---- blinding concrete, rebar mesh, raft
  const bl = new Bucket(-D);
  box(bl, '#8e8e88', fb.cx, fb.cy, -D, fb.w + 1.2, fb.h + 1.2, 0.1, 0, 0, 0);
  add('egalizare', new THREE.Mesh(bl.build(), revealMaterial({}, '#8e8e88')), { mode: 'sweep' });

  const rb = new Bucket(-D);
  const step = 0.4, rx0 = fb.x0 - 0.25, rx1 = fb.x1 + 0.25, ry0 = fb.y0 - 0.25, ry1 = fb.y1 + 0.25;
  for (const z of [-D + 0.22, -D + 0.58]) {
    for (let x = rx0; x <= rx1 + 1e-6; x += step) box(rb, '#7b4c33', x, (ry0 + ry1) / 2, z, 0.025, ry1 - ry0, 0.025, 0, 0, 0);
    for (let y = ry0; y <= ry1 + 1e-6; y += step) box(rb, '#7b4c33', (rx0 + rx1) / 2, y, z + 0.03, rx1 - rx0, 0.025, 0.025, 0, 0, 0);
  }
  // starter bars where the columns will stand
  for (const [x, y] of columnPoints(model)) for (const [dx, dy] of [[-0.08, -0.08], [0.08, -0.08], [-0.08, 0.08], [0.08, 0.08]]) box(rb, '#7b4c33', x + dx, y + dy, -D + 0.2, 0.025, 0.025, 1.6, 0, 0, 0);
  add('armatura', new THREE.Mesh(rb.build(), revealMaterial({ roughness: 0.6 }, '#7b4c33')), { mode: 'sweep' });

  const raft = new Bucket(-D);
  box(raft, '#b4b4ad', fb.cx, fb.cy, -D + 0.1, fb.w + 0.7, fb.h + 0.7, 0.6, 0, 0, 0);
  add('radier', new THREE.Mesh(raft.build(), revealMaterial({}, '#a9a9a2')), { mode: 'sweep', wet: true });

  // ---- foundation walls (elevations) and waterproofing membrane
  const el = new Bucket(-D);
  const mem = new Bucket(-D);
  const top = model.base;
  const outward = (e) => {
    const mid = [e.n[0] * e.c + e.dir[0] * (e.t0 + e.t1) / 2, e.n[1] * e.c + e.dir[1] * (e.t0 + e.t1) / 2];
    return pointIn([mid[0] + e.n[0] * 0.5, mid[1] + e.n[1] * 0.5], model.footprint) ? -1 : 1;
  };
  for (const e of edgesOf(model.footprint)) {
    const a = [e.n[0] * e.c + e.dir[0] * (e.t0 - 0.15), e.n[1] * e.c + e.dir[1] * (e.t0 - 0.15)];
    const b = [e.n[0] * e.c + e.dir[0] * (e.t1 + 0.15), e.n[1] * e.c + e.dir[1] * (e.t1 + 0.15)];
    segBox(el, '#a8a8a1', a, b, -D + 0.7, 0.3, top + D - 0.7);
    segBox(mem, '#1f2326', a, b, -D + 0.7, 0.025, D - 0.7 + 0.02, outward(e) * 0.165);
  }
  const core = model.floors[0].common.find((s) => s.tip === 'scara');
  if (core) {
    const cb = polyBounds([core.poly]);
    for (const x of [cb.x0, cb.x1]) segBox(el, '#a8a8a1', [x, cb.y0], [x, cb.y1], -D + 0.7, 0.25, top + D - 0.7);
  }
  add('elevatii', new THREE.Mesh(el.build(), revealMaterial({}, '#9e9e97')), { mode: 'up', y0: -D + 0.65, y1: top + 0.05 });
  add('hidroizolatie', new THREE.Mesh(mem.build(), revealMaterial({ roughness: 0.5 }, '#1f2326')), { mode: 'up', y0: -D + 0.65, y1: 0.05 });

  // ---- site fence with a gate on the access side
  const fz = out.zone;
  const fence = new Bucket(0);
  const gateX = S.poarta?.x ?? fb.cx, gateW = S.poarta?.latime ?? 7;
  const fenceSide = (a, b, gate) => {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / 2.5));
    for (let i = 0; i < n; i++) {
      const p0 = [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n];
      const p1 = [a[0] + (b[0] - a[0]) * (i + 1) / n, a[1] + (b[1] - a[1]) * (i + 1) / n];
      const mx = (p0[0] + p1[0]) / 2;
      if (gate && Math.abs(mx - gateX) < gateW / 2) continue;
      segBox(fence, '#5b7768', p0, p1, 0.12, 0.04, 1.85);
      segBox(fence, '#e6e8e3', p0, p1, 1.97, 0.05, 0.08);
      box(fence, '#3a4044', p0[0], p0[1], 0, 0.08, 0.08, 2.05, 0, 0, 0);
    }
  };
  fenceSide([fz.x0, fz.y0], [fz.x1, fz.y0]);
  fenceSide([fz.x1, fz.y0], [fz.x1, fz.y1]);
  fenceSide([fz.x1, fz.y1], [fz.x0, fz.y1], true);
  fenceSide([fz.x0, fz.y1], [fz.x0, fz.y0]);
  add('gard', new THREE.Mesh(fence.build(), revealMaterial({}, '#5b7768')), { mode: 'up', y0: -0.05, y1: 2.2 });

  // ---- site containers
  const cont = new Bucket(0);
  for (const c of S.containere ?? []) {
    const z = (c.etaj ?? 0) * 2.62;
    box(cont, c.culoare ?? '#e9ebe7', c.x, c.y, z, 6.05, 2.44, 2.6, c.rot ?? 0, 0.03);
    box(cont, '#3a4f6b', c.x, c.y, z + 0.05, 6.1, 2.5, 0.14, c.rot ?? 0);
    box(cont, '#3a4f6b', c.x, c.y, z + 2.46, 6.1, 2.5, 0.14, c.rot ?? 0);
    for (const k of [-1.6, 0.4, 1.9]) {
      const ca = Math.cos(c.rot ?? 0), sa = Math.sin(c.rot ?? 0);
      box(cont, '#9fb4bd', c.x + k * ca + 1.23 * -sa, c.y + k * sa + 1.23 * ca, z + 1.1, 0.9, 0.04, 0.8, c.rot ?? 0);
    }
  }
  if (!cont.empty) add('containere', new THREE.Mesh(cont.build(), revealMaterial({}, '#e9ebe7')), { mode: 'up', y0: -0.05, y1: 5.6 });

  // ---- material stacks
  const mat = new Bucket(0);
  for (const m of S.materiale ?? []) {
    const r = m.rot ?? 0, ca = Math.cos(r), sa = Math.sin(r);
    const at = (lx, ly) => [m.x + lx * ca - ly * sa, m.y + lx * sa + ly * ca];
    if (m.tip === 'caramizi') {
      for (let i = 0; i < (m.paleti ?? 4); i++) {
        const [px, py] = at((i % 2) * 1.3, Math.floor(i / 2) * 1.3);
        box(mat, '#a9855f', px, py, 0, 1.1, 1.1, 0.14, r);
        box(mat, '#c27a59', px, py, 0.14, 1.0, 1.0, 0.85 + (i % 3) * 0.1, r);
      }
    } else if (m.tip === 'armatura') {
      for (let i = 0; i < 9; i++) { const [px, py] = at(0, i * 0.09); box(mat, '#6e4a36', px, py, 0.12 + (i % 3) * 0.06, 6, 0.05, 0.05, r); }
      for (const lx of [-2.2, 0, 2.2]) { const [px, py] = at(lx, 0.36); box(mat, '#8a6a4a', px, py, 0, 0.12, 1.0, 0.12, r); }
    } else if (m.tip === 'cofraje') {
      for (let i = 0; i < 6; i++) { const [px, py] = at(0, 0); box(mat, i % 2 ? '#e2b13b' : '#d7a632', px, py, i * 0.09, 2.5, 1.25, 0.08, r); }
    } else if (m.tip === 'nisip') {
      const g = new THREE.ConeGeometry(1.8, 1.3, 14); g.translate(m.x, 0.65, -m.y); mat.push(g, '#cdb488', 0);
    }
  }
  if (!mat.empty) add('materiale', new THREE.Mesh(mat.build(), revealMaterial({}, '#c27a59')), { mode: 'up', y0: -0.05, y1: 2.0 });

  // ---- tower crane: mast (static) + slewing jib with trolley, rope and hook
  const K = S.macara;
  if (K) {
    const hgt = K.inaltime ?? 30, jib = K.brat ?? 36, cj = K.contraBrat ?? 11;
    const yellow = K.culoare ?? '#e3b53c';
    const mast = new Bucket(0);
    const m = 0.8;
    box(mast, '#8b8f8c', K.x, K.y, 0, 4, 4, 0.8, 0, 0, 0); // foundation block
    for (const [sx, sy] of [[-m, -m], [m, -m], [m, m], [-m, m]]) box(mast, yellow, K.x + sx, K.y + sy, 0.8, 0.14, 0.14, hgt - 0.8, 0, 0, 0);
    for (let z = 0.8; z < hgt - 0.5; z += 2.2) {
      const P = (sx, sy, zz) => [K.x + sx, K.y + sy, zz];
      beam(mast, yellow, P(-m, -m, z), P(m, -m, z + 2.2), 0.07); beam(mast, yellow, P(m, -m, z), P(m, m, z + 2.2), 0.07);
      beam(mast, yellow, P(m, m, z), P(-m, m, z + 2.2), 0.07); beam(mast, yellow, P(-m, m, z), P(-m, -m, z + 2.2), 0.07);
      beam(mast, yellow, P(-m, -m, z), P(m, -m, z), 0.06); beam(mast, yellow, P(m, -m, z), P(m, m, z), 0.06);
      beam(mast, yellow, P(m, m, z), P(-m, m, z), 0.06); beam(mast, yellow, P(-m, m, z), P(-m, -m, z), 0.06);
    }
    const mastMesh = new THREE.Mesh(mast.build(), revealMaterial({ roughness: 0.6 }, yellow));
    add('macara', mastMesh, { mode: 'up', y0: -0.1, y1: hgt + 9 });
    // slewing part, built around the mast axis (local origin = top of mast)
    const sl = new Bucket(0);
    box(sl, '#5a5e60', 0, 0, 0, 2.4, 2.4, 0.5, 0, 0, 0); // slewing ring
    box(sl, '#f2f2ee', 1.1, -1.0, 0.5, 1.8, 1.6, 2.0, 0, 0.08, 0); // cab
    box(sl, '#2c3e4a', 1.1, -1.85, 1.1, 1.6, 0.06, 1.2, 0, 0, 0);
    beam(sl, yellow, [0, -m, 0.5], [0, 0, 6.5], 0.16); beam(sl, yellow, [0, m, 0.5], [0, 0, 6.5], 0.16); // tower head
    const jt = 1.4; // jib lattice: triangle section
    for (const [ly, lz] of [[-0.6, 0.5], [0.6, 0.5], [0, 0.5 + jt]]) beam(sl, yellow, [-cj, ly, lz], [jib, ly * 0.4, lz - (lz > 1 ? 0.6 : 0)], 0.12);
    for (let x = -cj; x < jib; x += 2) {
      beam(sl, yellow, [x, -0.6, 0.5], [x + 1, 0, 0.5 + jt], 0.06); beam(sl, yellow, [x + 1, 0, 0.5 + jt], [x + 2, 0.6, 0.5], 0.06);
      beam(sl, yellow, [x, -0.6, 0.5], [x, 0.6, 0.5], 0.05);
    }
    beam(sl, '#3a4044', [0, 0, 6.5], [jib * 0.7, 0, 0.5 + jt], 0.05); beam(sl, '#3a4044', [0, 0, 6.5], [-cj, 0, 0.5 + jt], 0.05);
    for (let i = 0; i < 4; i++) box(sl, '#9a9d9a', -cj + 1.2 + i * 1.1, 0, 0, 1.0, 1.8, 1.4, 0, 0, 0); // counterweights
    const slew = new THREE.Mesh(sl.build(), revealMaterial({ roughness: 0.6 }, yellow));
    slew.position.set(K.x, hgt, -K.y);
    add('macara', slew, { mode: 'up', y0: -0.1, y1: hgt + 9 });
    // trolley + rope + hook + load, moved every frame
    const tr = new Bucket(0);
    box(tr, '#3a4044', 0, 0, 0.1, 1.2, 1.4, 0.4, 0, 0, 0);
    const trolley = new THREE.Mesh(tr.build(), revealMaterial({}, '#3a4044'));
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1, 5).translate(0, -0.5, 0), revealMaterial({ vertexColors: false, color: '#2a2d30' }, '#2a2d30'));
    const hk = new Bucket(0);
    box(hk, '#e3b53c', 0, 0, -0.5, 0.5, 0.35, 0.5, 0, 0, 0);
    const hook = new THREE.Mesh(hk.build(), revealMaterial({}, '#e3b53c'));
    const pal = new Bucket(0);
    box(pal, '#a9855f', 0, 0, -1.7, 1.1, 1.1, 0.14, 0, 0, 0); box(pal, '#c27a59', 0, 0, -1.56, 1.0, 1.0, 0.7, 0, 0, 0);
    beam(pal, '#2a2d30', [-0.5, -0.5, -0.86], [0, 0, -0.25], 0.02); beam(pal, '#2a2d30', [0.5, 0.5, -0.86], [0, 0, -0.25], 0.02);
    const loadBricks = new THREE.Mesh(pal.build(), revealMaterial({}, '#c27a59'));
    const bk2 = new Bucket(0);
    const cone = new THREE.CylinderGeometry(0.7, 0.35, 1.3, 12); cone.translate(0, -1.2, 0); bk2.push(cone, '#7e8287', 0);
    beam(bk2, '#2a2d30', [0, 0, -0.55], [0, 0, -0.2], 0.04);
    const loadBucket = new THREE.Mesh(bk2.build(), revealMaterial({}, '#7e8287'));
    hook.add(loadBricks, loadBucket);
    slew.add(trolley, rope, hook);
    for (const o of [trolley, rope, hook, loadBricks, loadBucket]) { o.castShadow = true; add('macara', o, { mode: 'up', y0: -0.1, y1: hgt + 9 }); }
    out.crane = { slew, trolley, rope, hook, loadBricks, loadBucket, height: hgt, jib, x: K.x, y: K.y };
  }

  // ---- scaffolding around the main volume (facade stage)
  const sc = new Bucket(0);
  const dist = S.schele?.distanta ?? 0.35;
  const topZ = model.base + (model.floors.length - 1) * model.floorH + 1.2;
  const ring = offsetPoly(model.footprint, 0.15 + dist);
  const ringOut = offsetPoly(model.footprint, 0.15 + dist + 0.75);
  for (let k = 0; k < ring.length; k++) {
    const a = ring[k], b = ring[(k + 1) % ring.length], a2 = ringOut[k], b2 = ringOut[(k + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(len / 2.4));
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], q = [a2[0] + (b2[0] - a2[0]) * t, a2[1] + (b2[1] - a2[1]) * t];
      box(sc, '#a7adb0', p[0], p[1], 0, 0.05, 0.05, topZ, 0, 0, 0);
      box(sc, '#a7adb0', q[0], q[1], 0, 0.05, 0.05, topZ, 0, 0, 0);
    }
    for (let z = 2; z <= topZ; z += 2) {
      segBox(sc, '#a7adb0', a2, b2, z + 1.0, 0.04, 0.04);
      segBox(sc, '#a7adb0', a2, b2, z, 0.05, 0.05);
      segBox(sc, '#a7adb0', a, b, z, 0.05, 0.05);
      const mid = [(a[0] + a2[0]) / 2, (a[1] + a2[1]) / 2], mid2 = [(b[0] + b2[0]) / 2, (b[1] + b2[1]) / 2];
      segBox(sc, '#b9935e', mid, mid2, z + 0.05, 0.7, 0.04); // planks
    }
    // a diagonal brace in every other bay
    for (let i = 0; i < n; i += 2) {
      const t0 = i / n, t1 = (i + 1) / n;
      for (let z = 0; z < topZ - 2; z += 4) {
        beam(sc, '#a7adb0', [a2[0] + (b2[0] - a2[0]) * t0, a2[1] + (b2[1] - a2[1]) * t0, z], [a2[0] + (b2[0] - a2[0]) * t1, a2[1] + (b2[1] - a2[1]) * t1, z + 4], 0.04);
      }
    }
  }
  const scaff = new THREE.Mesh(sc.build(), revealMaterial({ roughness: 0.55, metalness: 0.2 }, '#a7adb0'));
  add('schele', scaff, { mode: 'up', y0: -0.1, y1: topZ + 1.2 });

  // ---- dust: a few slow particles over the pit (only while digging and pouring)
  const N = 260;
  const pos = new Float32Array(N * 3);
  const rnd = mulberry(7);
  for (let i = 0; i < N; i++) {
    pos[i * 3] = pit.x0 - 3 + rnd() * (pit.x1 - pit.x0 + 6);
    pos[i * 3 + 1] = -D + rnd() * 5;
    pos[i * 3 + 2] = -(pit.y0 - 3 + rnd() * (pit.y1 - pit.y0 + 6));
  }
  const dg = new THREE.BufferGeometry();
  dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const dm = new THREE.PointsMaterial({ color: '#c8b08c', size: 0.32, transparent: true, opacity: 0, depthWrite: false, sizeAttenuation: true });
  dm.userData.time = { value: 0 };
  dm.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = dm.userData.time;
    sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float ph = position.x * 0.37 + position.z * 0.21;
      transformed.y = ${(-D).toFixed(2)} + mod(position.y + ${D.toFixed(2)} + uTime * 0.35, 6.0);
      transformed.x += sin(uTime * 0.4 + ph) * 0.6;
      transformed.z += cos(uTime * 0.3 + ph) * 0.6;`);
  };
  const dust = new THREE.Points(dg, dm);
  dust.frustumCulled = false;
  out.dust = dust;
  add('praf', dust, { mode: 'dust' });
  return out;
}

/** columns of the concrete frame: footprint corners, along facades every <= 5.5 m, and the core corners */
export function columnPoints(model, footprint = model.footprint, core = null) {
  const pts = [];
  const key = new Set();
  const push = (x, y) => { const k = `${x.toFixed(2)},${y.toFixed(2)}`; if (!key.has(k)) { key.add(k); pts.push([x, y]); } };
  for (let i = 0; i < footprint.length; i++) {
    const a = footprint[i], b = footprint[(i + 1) % footprint.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / 5.5));
    for (let k = 0; k < n; k++) push(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n);
  }
  const c = core ?? model.floors[0].common.find((s) => s.tip === 'scara');
  if (c) { const cb = polyBounds([c.poly]); for (const [x, y] of [[cb.x0, cb.y0], [cb.x1, cb.y0]]) push(x, y); }
  return pts;
}

function pointIn([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function mulberry(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export { beam };
