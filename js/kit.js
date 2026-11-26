// kit.js — geometry helpers shared by the aerial model, the construction site and the walk-through.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const tmpColor = new THREE.Color();
export const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Bucket {
  /**
   * Collects geometry with baked vertex colours and merges it into one BufferGeometry.
   * opts.uv: metres per texture tile -> world box-projected UVs (walk-through materials).
   * opts.ceil: height of the ceiling -> also darken vertices just below it (cheap AO).
   */
  constructor(aoBase = 0, opts = {}) { this.parts = []; this.aoBase = aoBase; this.uv = opts.uv ?? null; this.ceil = opts.ceil ?? null; }
  push(geo, color, ao = 0.24) {
    let g = geo.index ? geo.toNonIndexed() : geo;
    if (g.attributes.uv1) g.deleteAttribute('uv1');
    if (this.uv) boxUV(g, this.uv); else if (g.attributes.uv) g.deleteAttribute('uv');
    const pos = g.attributes.position;
    const col = new Float32Array(pos.count * 3);
    tmpColor.set(color);
    for (let i = 0; i < pos.count; i++) {
      // baked "ambient occlusion": darken towards the floor the object stands on (and under the ceiling)
      const y = pos.getY(i);
      let f = ao ? 1 - ao * (1 - smooth(0, 0.9, y - this.aoBase)) : 1;
      if (ao && this.ceil != null) f *= 1 - ao * 0.55 * (1 - smooth(0, 0.6, this.ceil - y));
      col[i * 3] = tmpColor.r * f; col[i * 3 + 1] = tmpColor.g * f; col[i * 3 + 2] = tmpColor.b * f;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.parts.push(g);
  }
  get empty() { return !this.parts.length; }
  build() {
    if (!this.parts.length) return null;
    const g = mergeGeometries(this.parts, false);
    this.parts.forEach((p) => p.dispose());
    this.parts = [];
    g.computeBoundingSphere();
    return g;
  }
}
/** World-space box projection UVs (per triangle, by dominant normal axis), in tiles of `size` metres. */
export function boxUV(g, size) {
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i); b.fromBufferAttribute(pos, i + 1); c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(a.clone().sub(b));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    for (let k = 0; k < 3; k++) {
      const v = k === 0 ? a : k === 1 ? b : c;
      let u, w;
      if (ay >= ax && ay >= az) { u = v.x; w = v.z; } else if (ax >= az) { u = v.z; w = v.y; } else { u = v.x; w = v.y; }
      uv[(i + k) * 2] = u / size; uv[(i + k) * 2 + 1] = w / size;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
/** Routes push() calls to one of several buckets by colour (used to give furniture parts PBR materials). */
export class Sorter {
  constructor(buckets, classify) { this.b = buckets; this.classify = classify; }
  push(geo, color, ao) { this.b[this.classify(color)].push(geo, color, ao); }
}
/**
 * Material used by every element that is revealed during the construction story.
 * Two world-space clipping planes do the reveal (a rising horizontal cut and a sweeping vertical one);
 * back faces exposed by the cut are painted with a flat "cap" colour so cut elements read as solid,
 * like a section drawing. Nothing is ever squashed to zero height.
 */
export function revealMaterial(opts = {}, cap = '#9a9a96') {
  const { glass, ...rest } = opts;
  const m = new THREE.MeshStandardMaterial({ vertexColors: !glass, roughness: 0.86, metalness: 0, side: glass ? THREE.FrontSide : THREE.DoubleSide, ...rest });
  m.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e4), new THREE.Plane(new THREE.Vector3(-1, 0, 0), 1e4)];
  m.clipShadows = true;
  m.userData.cap = { value: new THREE.Color(cap) };
  m.userData.capBase = new THREE.Color(cap);
  // only materials that start double-sided get caps; they go back to single-sided when nothing is cut
  m.userData.capSide = m.side === THREE.DoubleSide;
  if (!glass) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCap = m.userData.cap;
      sh.fragmentShader = 'uniform vec3 uCap;\n' + sh.fragmentShader.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n\tif (!gl_FrontFacing) gl_FragColor = vec4(uCap, 1.0);');
    };
    m.customProgramCacheKey = () => 'cap-v1';
  }
  setCap(m, cap);
  return m;
}
export function setCap(m, hex) {
  // the cap is written after tone mapping/colour conversion, so store it as sRGB values
  const c = new THREE.Color(hex);
  m.userData.cap.value.setRGB(...c.convertLinearToSRGB().toArray());
}
/** Box in plan coordinates: centre (px,py), bottom z0, size w (local x) × d (local y) × h, rotation rot. */
export function box(bk, color, px, py, z0, w, d, h, rot = 0, r = 0, ao) {
  const g = r > 0 ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 2, h / 2, d / 2)) : new THREE.BoxGeometry(w, h, d);
  g.translate(0, z0 + h / 2, 0);
  if (rot) g.rotateY(rot);
  g.translate(px, 0, -py);
  bk.push(g, color, ao);
}
export function cyl(bk, color, px, py, z0, r0, h, seg = 14, r1 = r0) {
  const g = new THREE.CylinderGeometry(r1, r0, h, seg);
  g.translate(px, z0 + h / 2, -py);
  bk.push(g, color);
}
export function blob(bk, color, px, py, z, r, sy = 1, detail = 1) {
  const g = new THREE.IcosahedronGeometry(r, detail);
  g.scale(1, sy, 1);
  g.translate(px, z, -py);
  bk.push(g, color, 0);
}
/** Local frame helper for composite furniture */
export function frame(it) {
  const c = Math.cos(it.rot), s = Math.sin(it.rot);
  return (lx, ly) => [it.x + lx * c - ly * s, it.y + lx * s + ly * c];
}
export function segBox(bk, color, a, b, z0, th, h, offset = 0, r = 0) {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  if (len < 1e-3) return;
  const ang = Math.atan2(dy, dx);
  const nx = -dy / len, ny = dx / len;
  box(bk, color, (a[0] + b[0]) / 2 + nx * offset, (a[1] + b[1]) / 2 + ny * offset, z0, len, th, h, ang, r);
}
export function offsetPoly(poly, d) {
  // miter offset of a simple polygon (outwards for d > 0)
  let area = 0;
  for (let i = 0; i < poly.length; i++) { const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length]; area += x1 * y2 - x2 * y1; }
  const p = area < 0 ? [...poly].reverse() : poly;
  const n = p.length;
  return p.map((pt, i) => {
    const a = p[(i - 1 + n) % n], b = p[(i + 1) % n];
    const e1 = [pt[0] - a[0], pt[1] - a[1]], e2 = [b[0] - pt[0], b[1] - pt[1]];
    const l1 = Math.hypot(...e1), l2 = Math.hypot(...e2);
    const n1 = [e1[1] / l1, -e1[0] / l1], n2 = [e2[1] / l2, -e2[0] / l2];
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    return [pt[0] + ((n1[0] + n2[0]) / k) * d, pt[1] + ((n1[1] + n2[1]) / k) * d];
  });
}
export function prism(bk, color, poly, z0, h, ao) {
  const shape = new THREE.Shape(poly.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2); // shape y -> world -z, extrusion -> +y
  g.translate(0, z0, 0);
  bk.push(g, color, ao);
}
export function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/* ---------------------------------------------------------------- palette */
export const FLOORING = { living: '#cdb390', garsoniera: '#cdb390', dormitor: '#d3bc9a', bucatarie: '#d8d5cf', baie: '#cfd6d8', hol: '#c6b293', dressing: '#d3bc9a', coridor: '#d4d2cc', scara: '#cfcdc7', comercial: '#bfb7aa' };
export const INNER_WALL = '#f2f0eb';

/* ============================================================ furniture */
export function buildFurniture(it, bk, glass, upper, sT) {
  const f = frame(it);
  const P = (lx, ly, z0, w, d, h, color, r = 0, target = bk) => box(target, color, ...f(lx, ly), sT + z0, w, d, h, it.rot, r);
  const { w, d } = it;
  const wood = it.wood ?? '#b48a62';
  const white = '#f5f4f1';
  switch (it.type) {
    case 'pat': {
      P(0, 0, 0.05, w + 0.06, d, 0.25, wood, 0.02);
      P(0, 0.03, 0.3, w - 0.04, d - 0.1, 0.22, it.linen ?? '#ece8e0', 0.07);
      if (it.headboard) P(0, -d / 2 + 0.05, 0, w + 0.14, 0.1, 1.05, it.throw ?? '#7d8a86', 0.04);
      else P(0, -d / 2 + 0.04, 0, w + 0.06, 0.08, 0.8, wood, 0.02);
      const np = w > 1.5 ? 2 : 1;
      for (let i = 0; i < np; i++) P(np === 1 ? 0 : (i ? 1 : -1) * w / 4, -d / 2 + 0.32, 0.5, w / np - 0.16, 0.36, 0.13, '#faf8f4', 0.06);
      P(0, d / 2 - 0.5, 0.51, w + 0.04, 0.7, 0.04, it.throw ?? '#7d8a86', 0.02);
      break;
    }
    case 'noptiera': P(0, 0, 0, w, d, 0.48, wood, 0.02); cyl(bk, '#efe7d6', ...f(0.05, -0.05), sT + 0.48, 0.07, 0.3, 10, 0.11); break;
    case 'dulap': P(0, 0, 0, w, d, it.h, wood, 0.015); P(0, d / 2, 0, w - 0.02, 0.01, 0.06, '#3a3e41'); break;
    case 'comoda': P(0, 0, 0.1, w, d, 0.8, wood, 0.02); break;
    case 'banca': P(0, 0, 0.38, w, d, 0.06, wood, 0.02); P(-w / 2 + 0.05, 0, 0, 0.05, d, 0.38, '#33383c'); P(w / 2 - 0.05, 0, 0, 0.05, d, 0.38, '#33383c'); break;
    case 'birou': {
      P(0, 0, 0.72, w, d, 0.04, wood, 0.01);
      for (const s of [-1, 1]) P(s * (w / 2 - 0.03), 0, 0, 0.04, d - 0.04, 0.72, '#33383c');
      P(0, d / 2 + 0.3, 0.42, 0.46, 0.44, 0.07, '#3c4246', 0.03);
      P(0, d / 2 + 0.5, 0.45, 0.44, 0.06, 0.45, '#3c4246', 0.03);
      cyl(bk, '#3c4246', ...f(0, d / 2 + 0.3), sT, 0.03, 0.42, 6);
      break;
    }
    case 'fotoliu': {
      const c = it.color ?? '#a3887a';
      P(0, 0, 0.12, w, d, 0.3, c, 0.08); P(0, -d / 2 + 0.12, 0.3, w, 0.22, 0.5, c, 0.08);
      for (const s of [-1, 1]) P(s * (w / 2 - 0.08), 0, 0.3, 0.16, d, 0.24, c, 0.06);
      break;
    }
    case 'canapea': {
      const c = it.color ?? '#8c9a92';
      const light = new THREE.Color(c).lerp(new THREE.Color('#ffffff'), 0.12).getStyle();
      const dd = it.variant === 'drept' ? d : 0.92;
      const by = -d / 2 + dd / 2;
      P(0, by, 0.08, w, dd, 0.3, c, 0.05);
      P(0, by + 0.1, 0.38, w - 0.34, dd - 0.3, 0.13, light, 0.06);
      P(0, -d / 2 + 0.12, 0.36, w, 0.24, 0.44, c, 0.07);
      for (const s of [-1, 1]) P(s * (w / 2 - 0.09), by, 0.36, 0.18, dd, 0.22, c, 0.06);
      if (it.variant !== 'drept') {
        const sx = (it.variant === 'L-stanga' ? -1 : 1) * (w / 2 - 0.45);
        const cy = (-d / 2 + dd + d / 2) / 2;
        P(sx, cy, 0.08, 0.9, d - dd + 0.02, 0.3, c, 0.05);
        P(sx, cy, 0.38, 0.8, d - dd - 0.06, 0.13, light, 0.06);
      }
      for (const s of [-1, 1]) cyl(bk, '#2a2d30', ...f(s * (w / 2 - 0.1), by), sT, 0.025, 0.08, 6);
      break;
    }
    case 'covor': P(0, 0, 0, w, d, 0.012, it.color ?? '#cfc6b8'); break;
    case 'masuta': P(0, 0, 0.36, w, d, 0.04, wood, 0.01); P(0, 0, 0, w - 0.12, d - 0.12, 0.36, '#3a3e41'); P(0, 0, 0.01, w - 0.16, d - 0.16, 0.34, it.wood ?? '#b48a62'); break;
    case 'masutaRotunda': cyl(bk, wood, it.x, it.y, sT + 0.36, w / 2, 0.04, 20); cyl(bk, '#3a3e41', it.x, it.y, sT, 0.05, 0.36, 8); break;
    case 'tv': {
      P(0, 0, 0.1, w, d, 0.4, wood, 0.02);
      P(0, -d / 2 + 0.12, 0.62, Math.min(1.45, w * 0.82), 0.05, 0.76, '#16191b', 0.01);
      break;
    }
    case 'masa': {
      P(0, 0, 0.72, w, d, 0.04, wood, 0.01);
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) P(sx * (w / 2 - 0.08), sy * (d / 2 - 0.08), 0, 0.05, 0.05, 0.72, '#33383c');
      const chairs = it.small ? [[0, d / 2 + 0.28, 0], [0, -d / 2 - 0.28, Math.PI]] : [[-w / 4, d / 2 + 0.28, 0], [w / 4, d / 2 + 0.28, 0], [-w / 4, -d / 2 - 0.28, Math.PI], [w / 4, -d / 2 - 0.28, Math.PI]];
      for (const [cx, cy, r] of chairs) chair(bk, ...f(cx, cy), it.rot + r, sT, wood);
      break;
    }
    case 'masaRotunda': {
      cyl(bk, wood, it.x, it.y, sT + 0.72, w / 2, 0.04, 24); cyl(bk, '#33383c', it.x, it.y, sT, 0.05, 0.72, 8); cyl(bk, '#33383c', it.x, it.y, sT, 0.25, 0.03, 12);
      if (!it.balcony) for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; chair(bk, it.x + Math.cos(a) * (w / 2 + 0.28), it.y + Math.sin(a) * (w / 2 + 0.28), a - Math.PI / 2, sT, wood); }
      break;
    }
    case 'masaCafe': cyl(bk, wood, it.x, it.y, sT + 0.72, 0.36, 0.04, 18); cyl(bk, '#33383c', it.x, it.y, sT, 0.04, 0.72, 6); chair(bk, it.x + 0.6, it.y, -Math.PI / 2, sT, '#33383c'); chair(bk, it.x - 0.6, it.y, Math.PI / 2, sT, '#33383c'); break;
    case 'scaun': chair(bk, it.x, it.y, it.rot, sT, '#2f3437'); break;
    case 'sezlong': P(0, 0.2, 0.2, w, d - 0.5, 0.12, '#e6e1d6', 0.05); { const g = new THREE.BoxGeometry(w, 0.1, 0.6); g.rotateX(-0.7); g.translate(0, 0.45, 0.62); g.rotateY(it.rot); const [px, py] = [it.x, it.y]; g.translate(px, sT, -py); bk.push(g, '#e6e1d6'); } P(0, 0.2, 0, w - 0.1, d - 0.6, 0.2, '#8f6a4d'); break;
    case 'planta': {
      const s = it.scale ?? 1;
      cyl(bk, '#cfc8bb', it.x, it.y, sT, 0.17 * s, 0.38 * s, 12, 0.2 * s);
      blob(bk, '#6d8a5b', it.x, it.y, sT + 0.38 * s + 0.4 * s, 0.32 * s, 1.35, 1);
      blob(bk, '#7f9a66', it.x + 0.1 * s, it.y - 0.05 * s, sT + 0.38 * s + 0.75 * s, 0.22 * s, 1.2, 0);
      break;
    }
    case 'raft': {
      P(0, 0, 0, w, d, it.h, wood, 0.01);
      const books = ['#7d8a86', '#b98d64', '#c9b9a0', '#5f6b75', '#a35d4f'];
      for (let k = 0; k < 4; k++) for (let j = 0; j < 3; j++) P(-w / 2 + 0.2 + j * 0.38, d / 2 - 0.02, 0.15 + k * 0.4, 0.3, 0.02, 0.26, books[(k + j) % 5]);
      break;
    }
    case 'bucatarie': {
      const fr = it.fronts ?? '#e8e4dc';
      P(0, 0.02, 0, w, d - 0.06, 0.1, '#2a2d30');
      P(0, 0, 0.1, w, d, 0.76, fr, 0.01);
      P(0, 0.01, 0.86, w + 0.02, d + 0.02, 0.04, fr === '#3b4045' ? '#cfc9be' : '#b8957a', 0.005);
      P(-w / 4, 0.05, 0.9, 0.5, 0.38, 0.006, '#a3a9ac');
      P(w / 5, 0.05, 0.9, 0.56, 0.46, 0.006, '#1b1d1f');
      P(0, -d / 2 + 0.18, 1.48, w, 0.35, 0.72, fr, 0.01, upper);
      break;
    }
    case 'frigider': P(0, 0, 0, w, d, it.h, it.fronts === '#3b4045' ? '#3b4045' : '#e1e3e2', 0.02); P(w / 2 - 0.08, d / 2, 0.9, 0.03, 0.02, 0.5, '#9aa0a3'); break;
    case 'insula': {
      const fr = it.fronts ?? '#e8e4dc';
      P(0, 0, 0.1, w - 0.1, d - 0.25, 0.8, fr, 0.01); P(0, 0, 0.9, w, d, 0.04, '#e9e6df', 0.005);
      for (const sx of [-0.45, 0, 0.45]) { cyl(bk, '#33383c', ...f(sx, d / 2 + 0.3), sT, 0.025, 0.62, 6); cyl(bk, wood ?? '#b48a62', ...f(sx, d / 2 + 0.3), sT + 0.62, 0.17, 0.05, 14); }
      break;
    }
    case 'cada': P(0, 0, 0, w, d, 0.55, white, 0.06); P(0, 0, 0.5, w - 0.16, d - 0.16, 0.06, '#c9d4d8', 0.04); break;
    case 'dus': P(0, 0, 0, w, d, 0.05, white, 0.02); box(glass, '#ffffff', ...f(0, d / 2), sT, w, 0.02, 1.95, it.rot); box(glass, '#ffffff', ...f(w / 2, 0), sT, 0.02, d, 1.95, it.rot); break;
    case 'lavoar': P(0, 0, 0.3, w, d, 0.5, '#d9d2c4', 0.02); P(0, 0.02, 0.8, w - 0.06, d - 0.08, 0.08, white, 0.035); break;
    case 'wc': P(0, -d / 2 + 0.09, 0, 0.38, 0.18, 0.82, white, 0.04); P(0, 0.06, 0, 0.36, 0.46, 0.4, white, 0.13); break;
    case 'masina': P(0, 0, 0, w, d, it.h, '#efefed', 0.03); break;
    case 'tejghea': P(0, 0, 0, w, d, 1.0, '#3b4045', 0.01); P(0, 0, 1.0, w + 0.06, d + 0.06, 0.05, '#b48a62', 0.01); break;
    default: break;
  }
}
export function chair(bk, x, y, rot, sT, wood) {
  const it = { x, y, rot };
  const f = frame(it);
  box(bk, wood, ...f(0, 0), sT + 0.44, 0.42, 0.42, 0.05, rot, 0.02);
  box(bk, wood, ...f(0, 0.19), sT + 0.48, 0.42, 0.04, 0.4, rot, 0.015);
  for (const sx of [-0.17, 0.17]) for (const sy of [-0.17, 0.17]) box(bk, '#33383c', ...f(sx, sy), sT, 0.03, 0.03, 0.44, rot);
}
