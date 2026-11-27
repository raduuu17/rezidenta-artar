// interior.js — the walk-through version of one floor: PBR materials with small CC0 textures
// (Poly Haven, see render/ATRIBUIRI.md), skirting boards, door frames and leaves, tiled bathrooms,
// a plastered ceiling, soft contact shadows under furniture and warm daylight through the windows.
// Built on demand when the visitor enters the walk mode and disposed on exit.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Bucket, Sorter, box, segBox, prism, pointInPoly, buildFurniture, offsetPoly } from './kit.js';
import { polyBounds, edgesOf } from './layout.js';

const TEX = 'img/tex/';
const cache = new Map();
const loader = new THREE.TextureLoader();
function fallback(t, name) {
  // a texture that fails to load must not render black: use a neutral 1x1 image instead
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d');
  g.fillStyle = name.endsWith('normala') ? '#8080ff' : name.endsWith('rugozitate') ? '#d0d0d0' : '#ffffff';
  g.fillRect(0, 0, 1, 1);
  t.image = c;
  t.needsUpdate = true;
  cache.delete(name); // try again next time
}
function tex(name, srgb = false, onLoad) {
  if (cache.has(name)) return cache.get(name);
  const t = loader.load(TEX + name + '.jpg', onLoad, undefined, () => fallback(t, name));
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  cache.set(name, t);
  return t;
}
let warmEnv = null;
function makeWarmEnv(renderer) {
  if (warmEnv) return warmEnv;
  // soft sky: cool zenith, warm horizon, earthy ground, plus a bright warm patch where the sun is
  const sc = new THREE.Scene();
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uSun: { value: new THREE.Vector3(-0.55, 0.42, 0.72).normalize() } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `varying vec3 vD; uniform vec3 uSun;
      void main(){
        float h = vD.y;
        vec3 sky = mix(vec3(0.98,0.90,0.78), vec3(0.62,0.74,0.88), smoothstep(0.0, 0.6, h));
        vec3 gnd = mix(vec3(0.55,0.50,0.43), vec3(0.80,0.74,0.64), smoothstep(-0.5, 0.0, h));
        vec3 c = h > 0.0 ? sky : gnd;
        float s = pow(max(dot(vD, uSun), 0.0), 64.0);
        c += vec3(6.0, 4.6, 3.2) * s;
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  sc.add(new THREE.Mesh(new THREE.SphereGeometry(10, 32, 16), mat));
  const pm = new THREE.PMREMGenerator(renderer);
  warmEnv = pm.fromScene(sc, 0).texture;
  pm.dispose();
  return warmEnv;
}
function shadowBlob() {
  if (cache.has('blob')) return cache.get('blob');
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)');
  gr.addColorStop(0.6, 'rgba(0,0,0,0.22)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  cache.set('blob', t);
  return t;
}

const WOOD = new Set(['#b48a62', '#c9a57d', '#8f6a4d', '#d1b48f', '#9b7350', '#a98463', '#a8805c', '#d9d2c4', '#b8957a']);
const FABRIC = new Set(['#8c9a92', '#b5aa98', '#6f7e8c', '#a3887a', '#7d8471', '#c2b8a8', '#ece8e0', '#dfe3e6', '#e9dfd2', '#d9ded5', '#5f7470', '#b98d64', '#8e7b9b', '#c9a35f', '#6c7a8c', '#cfc6b8', '#a9b2ad', '#d8cdbf', '#9ea6ae', '#c4b49c', '#e6e1d6', '#faf8f4']);
const CERAMIC = new Set(['#f5f4f1', '#f3f3f1', '#efefed', '#f7f7f5', '#e1e3e2', '#c9d4d8', '#e9e6df']);
const METAL = new Set(['#33383c', '#3a3e41', '#2a2d30', '#16191b', '#1b1d1f', '#3c4246', '#2f3437', '#a3a9ac', '#9aa0a3']);
function classify(c) {
  const h = String(c).toLowerCase();
  if (WOOD.has(h)) return 'wood';
  if (FABRIC.has(h)) return 'fabric';
  if (CERAMIC.has(h)) return 'ceramic';
  if (METAL.has(h)) return 'metal';
  // light-tinted fabrics generated with a lerp (sofa cushions)
  if (/^rgb/.test(h)) return 'fabric';
  return 'gen';
}

export function buildInterior(model, floor, apt, viewer) {
  const L = floor.layout, m = model, H = m.floorH, sT = m.slabT, C = m.facade.colors;
  const fp = L.floor.footprint;
  const group = new THREE.Group();
  group.position.y = floor.baseY;
  const ceilY = H; // underside of the slab above
  const mk = (uv) => new Bucket(sT, { uv, ceil: ceilY });
  const B = {
    wall: mk(2.2), skin: new Bucket(sT), wood: mk(1.6), tile: mk(1.1), bathFloor: mk(0.7), bathWall: mk(0.9), ceil: mk(2.6),
    trim: new Bucket(sT), frames: new Bucket(sT), glass: new Bucket(sT), deck: mk(1.4), conc: new Bucket(sT),
    fwood: mk(0.8), fabric: mk(0.45), ceramic: new Bucket(sT), metal: new Bucket(sT), gen: new Bucket(sT), fglass: new Bucket(sT),
  };
  const isMine = (id) => id === apt.id;
  const inside = (p, n) => (pointInPoly([p[0] + n[0] * 0.4, p[1] + n[1] * 0.4], fp) ? 1 : -1);

  // ---- walls of the whole floor (plaster inside, facade skin outside)
  for (const w of L.walls) {
    const h = w.zt - w.zb;
    if (w.ext && w.th > 0.2) {
      const mid = [(w.a[0] + w.b[0]) / 2, (w.a[1] + w.b[1]) / 2];
      const sg = -inside(mid, w.n);
      segBox(B.skin, floor.extColor, w.a, w.b, sT + w.zb, 0.07, h, sg * (w.th / 2 - 0.035));
      segBox(B.wall, '#f4f2ed', w.a, w.b, sT + w.zb, w.th - 0.07, h, -sg * 0.035);
    } else segBox(B.wall, '#f4f2ed', w.a, w.b, sT + w.zb, w.th, h);
  }
  // ---- floors: wood in rooms, tiles in kitchen/corridor, small tiles in the bathroom
  const flat = (bk, poly, color) => { const b = polyBounds([poly]); if (poly.length === 4) box(bk, color, b.cx, b.cy, sT, b.w, b.h, 0.015, 0, 0, 0); else prism(bk, color, poly, sT, 0.015, 0); };
  for (const r of apt.rooms) flat(r.tip === 'baie' ? B.bathFloor : r.tip === 'bucatarie' ? B.tile : B.wood, r.poly, r.tip === 'baie' ? '#d8d4cc' : r.tip === 'bucatarie' ? '#efece6' : '#ffffff');
  for (const s of L.floor.common) flat(B.tile, s.poly, '#cfccc5');
  for (const a of L.apts) if (!isMine(a.id)) for (const r of a.rooms) flat(B.wood, r.poly, '#e6e1d8');
  // ---- ceiling over the whole floor footprint (slab underside), plastered
  {
    const s = new THREE.Shape(fp.map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ShapeGeometry(s).rotateX(-Math.PI / 2);
    // face downwards: reverse the winding and point the normals down (a mirror scale would not do it on a flat shape)
    const idx = g.index.array;
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    const nr = g.attributes.normal;
    for (let i = 0; i < nr.count; i++) nr.setXYZ(i, 0, -1, 0);
    g.translate(0, ceilY - 0.002, 0);
    B.ceil.push(g, '#fbfaf7', 0);
  }

  // ---- openings: frames, glass, sills, doors with architraves
  const colliders = [];
  for (const o of L.openings) {
    const a = [o.p[0] - o.dir[0] * o.w / 2, o.p[1] - o.dir[1] * o.w / 2];
    const b = [o.p[0] + o.dir[0] * o.w / 2, o.p[1] + o.dir[1] * o.w / 2];
    const th = o.th ?? 0.12, n = o.line.n;
    if (['fereastra', 'vitrina', 'balcon', 'intrareBloc', 'usaSticla'].includes(o.kind)) {
      const z0 = sT + o.sill, h = o.head - o.sill;
      segBox(B.glass, '#ffffff', a, b, z0, 0.02, h);
      const fr = 0.055, depth = Math.min(0.1, th * 0.5);
      segBox(B.frames, C.rame, a, b, z0, depth, fr);
      segBox(B.frames, C.rame, a, b, z0 + h - fr, depth, fr);
      const nn = Math.max(1, Math.round(o.w / 1.3));
      for (let i = 0; i <= nn; i++) {
        const t = i / nn, p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
        segBox(B.frames, C.rame, [p[0] - o.dir[0] * fr / 2, p[1] - o.dir[1] * fr / 2], [p[0] + o.dir[0] * fr / 2, p[1] + o.dir[1] * fr / 2], z0, depth, h);
      }
      if (o.kind === 'fereastra' && o.ext && o.sill > 0.3) {
        const sg = inside(o.p, n); // towards the room
        segBox(B.trim, '#f6f5f2', a, b, z0 - 0.03, 0.22, 0.03, sg * (th / 2 - 0.02));
      }
      continue;
    }
    if (o.kind !== 'usa' && o.kind !== 'intrare') continue;
    // architraves on both faces
    for (const sg of [-1, 1]) {
      const off = sg * (th / 2 + 0.008);
      const ja = [a[0] - o.dir[0] * 0.035, a[1] - o.dir[1] * 0.035], jb = [b[0] + o.dir[0] * 0.035, b[1] + o.dir[1] * 0.035];
      segBox(B.trim, '#f1efe9', [ja[0] - o.dir[0] * 0.035, ja[1] - o.dir[1] * 0.035], [ja[0] + o.dir[0] * 0.035, ja[1] + o.dir[1] * 0.035], sT, 0.016, o.head + 0.07, off);
      segBox(B.trim, '#f1efe9', [jb[0] - o.dir[0] * 0.035, jb[1] - o.dir[1] * 0.035], [jb[0] + o.dir[0] * 0.035, jb[1] + o.dir[1] * 0.035], sT, 0.016, o.head + 0.07, off);
      segBox(B.trim, '#f1efe9', ja, jb, sT + o.head, 0.016, 0.07, off);
    }
    // the leaf: open into the room for this flat, closed for the neighbours
    const mine = isMine(o.apt);
    const leafCol = o.kind === 'intrare' ? '#6f5a48' : '#f3f1ec';
    if (!mine) { segBox(B.gen, leafCol, a, b, sT, 0.045, o.head - 0.01); continue; }
    let poly = apt.contour;
    if (o.kind === 'usa') poly = (apt.rooms.find((r) => r.id === o.room) ?? apt.rooms[0]).poly;
    const sg = pointInPoly([o.p[0] + n[0] * 0.3, o.p[1] + n[1] * 0.3], poly) ? 1 : -1;
    const ang = 1.62; // ~93 degrees open
    const ca = Math.cos(ang), sa = Math.sin(ang);
    const d = [o.dir[0] * ca + n[0] * sg * sa, o.dir[1] * ca + n[1] * sg * sa];
    const hinge = [a[0] + n[0] * sg * (th / 2), a[1] + n[1] * sg * (th / 2)];
    const tip = [hinge[0] + d[0] * o.w, hinge[1] + d[1] * o.w];
    segBox(B.gen, leafCol, hinge, tip, sT + 0.01, 0.042, o.head - 0.02);
    const hp = [hinge[0] + d[0] * (o.w - 0.08), hinge[1] + d[1] * (o.w - 0.08)];
    box(B.metal, '#3a3e41', hp[0], hp[1], sT + 1.0, 0.04, 0.16, 0.03, Math.atan2(d[1], d[0]));
    colliders.push({ a: hinge, b: tip, r: 0.04 });
  }

  // ---- skirting boards and bathroom tiles along the rooms of this flat
  const openingsOn = (e) => L.openings.filter((o) => o.line.key === e.key && ['usa', 'intrare', 'gol', 'balcon', 'intrareBloc', 'usaSticla'].includes(o.kind)).map((o) => [o.t0 - 0.03, o.t1 + 0.03]);
  for (const r of apt.rooms) {
    const cen = polyBounds([r.poly]);
    for (const e of edgesOf(r.poly)) {
      const Lk = L.lines.get(e.key);
      const mid = (e.t0 + e.t1) / 2;
      const ext = Lk && Lk.ext.some(([x0, x1]) => mid >= x0 && mid <= x1);
      const th = ext ? m.tExt : m.tInt;
      const p0 = [e.n[0] * e.c + e.dir[0] * mid, e.n[1] * e.c + e.dir[1] * mid];
      const sg = (cen.cx - p0[0]) * e.n[0] + (cen.cy - p0[1]) * e.n[1] > 0 ? 1 : -1;
      let parts = [[e.t0 + th / 2, e.t1 - th / 2]];
      for (const [c0, c1] of openingsOn(e)) parts = parts.flatMap(([p, q]) => (c1 <= p || c0 >= q ? [[p, q]] : [[p, c0], [c1, q]].filter(([x, y]) => y - x > 0.05)));
      for (const [t0, t1] of parts) {
        const A = [e.n[0] * e.c + e.dir[0] * t0, e.n[1] * e.c + e.dir[1] * t0], Bp = [e.n[0] * e.c + e.dir[0] * t1, e.n[1] * e.c + e.dir[1] * t1];
        if (r.tip === 'baie') segBox(B.bathWall, '#ffffff', A, Bp, sT, 0.01, 2.1, sg * (th / 2 + 0.005));
        else if (r.tip === 'bucatarie') segBox(B.bathWall, '#f4f2ee', A, Bp, sT + 0.9, 0.008, 0.6, sg * (th / 2 + 0.004));
        if (r.tip !== 'baie') segBox(B.trim, '#f6f5f2', A, Bp, sT, 0.014, 0.075, sg * (th / 2 + 0.007));
      }
    }
  }

  // ---- stairs and lift in the core (concrete), balconies and railings of the floor
  for (const s of L.floor.common) {
    if (s.scara) {
      const [x, y, w, d] = s.scara;
      const fw = w / 2 - 0.05, steps = 9, run = (d - 1.3) / steps, rise = H / 2 / steps;
      for (let i = 0; i < steps; i++) {
        box(B.conc, '#cfccc5', x + fw / 2, y + run * (i + 0.5), sT, fw, run, rise * (i + 1));
        box(B.conc, '#cfccc5', x + w - fw / 2, y + d - 1.3 - run * (i + 0.5), sT + H / 2, fw, run, rise * (i + 1));
      }
    }
    if (s.lift) { const [x, y, w, d] = s.lift; box(B.conc, '#a9aaa6', x + w / 2, y + d / 2, sT, w, d, H - sT); box(B.metal, '#a3a9ac', x + w / 2, y - 0.01, sT, 0.9, 0.02, 2.1); }
  }
  for (const o of L.outdoor) {
    const b = polyBounds([o.poly]);
    if (o.type === 'consola') {
      box(B.conc, '#e3e1db', b.cx, b.cy, sT - 0.2, b.w, b.h, 0.2);
      box(B.deck, '#ffffff', b.cx, b.cy, sT, b.w - 0.04, b.h - 0.04, 0.02);
      for (const e of o.edges) railingHQ(B, C, e.a, e.b, o.railing, sT, colliders);
    } else if (o.type === 'terasa') box(B.deck, '#ffffff', b.cx, b.cy, sT, b.w, b.h, 0.015);
  }
  for (const t of L.floor.terraces) { const b = polyBounds([t.poly]); box(B.deck, '#ffffff', b.cx, b.cy, sT, b.w, b.h, 0.015); }
  for (const rl of L.railings) railingHQ(B, C, rl.a, rl.b, 'sticla', sT, colliders, rl.inset, m.footprint);
  // facade fins of this level are visible from inside
  for (const sl of m.facade.slats) {
    if (!(sl.etaje ?? []).includes(floor.level)) continue;
    const a = sl.de, b = sl.pana, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const dir = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    let nrm = [-dir[1], dir[0]];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (pointInPoly([mid[0] + nrm[0] * 0.5, mid[1] + nrm[1] * 0.5], m.footprint)) nrm = [-nrm[0], -nrm[1]];
    const off = (sl.distanta ?? 0.2) + (sl.adancime ?? 0.1) / 2;
    const n = Math.floor(len / (sl.pas ?? 0.25));
    for (let i = 0; i <= n; i++) {
      const t = (i / n) * len;
      box(B.fwood, '#c79a6c', a[0] + dir[0] * t + nrm[0] * off, a[1] + dir[1] * t + nrm[1] * off, 0, sl.latime ?? 0.05, sl.adancime ?? 0.1, H, Math.atan2(dir[1], dir[0]));
    }
  }
  // radiators under the windows of this flat
  for (const o of L.openings) {
    if (o.kind !== 'fereastra' || !o.ext || !isMine(o.apt)) continue;
    const room = apt.rooms.find((r) => r.id === o.room);
    if (!room || room.tip === 'bucatarie') continue;
    const sg = inside(o.p, o.line.n);
    const w = Math.min(1.2, o.w * 0.7);
    const a = [o.p[0] - o.dir[0] * w / 2, o.p[1] - o.dir[1] * w / 2], b = [o.p[0] + o.dir[0] * w / 2, o.p[1] + o.dir[1] * w / 2];
    if (room.tip === 'baie') segBox(B.ceramic, '#f3f3f1', a, b, sT + 0.45, 0.05, 0.9, sg * ((o.th ?? 0.3) / 2 + 0.06));
    else segBox(B.ceramic, '#f3f3f1', a, b, sT + 0.14, 0.08, Math.min(0.55, Math.max(0.3, o.sill - 0.2)), sg * ((o.th ?? 0.3) / 2 + 0.07));
  }

  // ---- furniture of this flat with PBR material groups
  const sorter = new Sorter({ wood: B.fwood, fabric: B.fabric, ceramic: B.ceramic, metal: B.metal, gen: B.gen }, classify);
  const blobs = [];
  for (const it of L.furniture) {
    if (it.apt !== apt.id) continue;
    buildFurniture(it, sorter, B.fglass, sorter, sT);
    if (it.type !== 'covor' && it.box) {
      const w = it.box.x1 - it.box.x0 + 0.45, d = it.box.y1 - it.box.y0 + 0.45;
      const g = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2);
      g.translate((it.box.x0 + it.box.x1) / 2, sT + 0.017, -(it.box.y0 + it.box.y1) / 2);
      blobs.push(g);
    }
  }

  // ---- materials
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const M = {
    // a little emissive stands in for light bounced around the room (no real global illumination)
    wall: std({ color: '#f1efea', roughness: 0.95, roughnessMap: tex('tencuiala_rugozitate'), normalMap: tex('tencuiala_normala'), normalScale: new THREE.Vector2(0.5, 0.5), vertexColors: true, emissive: '#f4efe6', emissiveIntensity: 0.1 }),
    skin: std({ vertexColors: true, roughness: 0.9 }),
    wood: std({ map: tex('parchet_culoare', true), roughnessMap: tex('parchet_rugozitate'), normalMap: tex('parchet_normala'), normalScale: new THREE.Vector2(0.6, 0.6), vertexColors: true }),
    tile: std({ map: tex('gresie_culoare', true), roughnessMap: tex('gresie_rugozitate'), normalMap: tex('gresie_normala'), vertexColors: true }),
    bathFloor: std({ map: tex('faianta_culoare', true), roughnessMap: tex('faianta_rugozitate'), normalMap: tex('faianta_normala'), vertexColors: true }),
    bathWall: std({ map: tex('faianta_culoare', true), roughnessMap: tex('faianta_rugozitate'), normalMap: tex('faianta_normala'), vertexColors: true }),
    ceil: std({ color: '#ffffff', roughness: 0.97, normalMap: tex('tencuiala_normala'), normalScale: new THREE.Vector2(0.3, 0.3), vertexColors: true, emissive: '#f6f2ea', emissiveIntensity: 0.42 }),
    trim: std({ vertexColors: true, roughness: 0.45 }),
    frames: std({ vertexColors: true, roughness: 0.4, metalness: 0.3 }),
    glass: std({ color: C.sticla, roughness: 0.02, metalness: 0.1, transparent: true, opacity: 0.18, depthWrite: false, envMapIntensity: 1.4 }),
    deck: std({ map: tex('deck_culoare', true), normalMap: tex('deck_normala'), roughness: 0.85, vertexColors: true }),
    conc: std({ vertexColors: true, roughness: 0.92 }),
    fwood: std({ map: tex('stejar_culoare', true), roughnessMap: tex('stejar_rugozitate'), vertexColors: true }),
    fabric: std({ map: tex('textil_culoare', true), normalMap: tex('textil_normala'), normalScale: new THREE.Vector2(0.7, 0.7), roughness: 1, vertexColors: true }),
    ceramic: std({ vertexColors: true, roughness: 0.16, metalness: 0 }),
    metal: std({ vertexColors: true, roughness: 0.35, metalness: 0.65 }),
    gen: std({ vertexColors: true, roughness: 0.7 }),
    fglass: std({ color: '#cfdde2', roughness: 0.02, transparent: true, opacity: 0.22, depthWrite: false }),
  };
  // the oak texture is mid-brown; vertex colours tint it per piece, lightened so it does not go muddy
  const meshes = [];
  for (const [k, bk] of Object.entries(B)) {
    const geo = bk.build();
    if (!geo) continue;
    const mesh = new THREE.Mesh(geo, M[k]);
    const transparent = k === 'glass' || k === 'fglass';
    mesh.castShadow = !transparent && k !== 'tile' && k !== 'wood' && k !== 'bathFloor';
    mesh.receiveShadow = !transparent;
    group.add(mesh);
    meshes.push(mesh);
  }
  if (blobs.length) {
    const bm = new THREE.MeshBasicMaterial({ map: shadowBlob(), transparent: true, depthWrite: false, color: '#000000', opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -1 });
    const mesh = new THREE.Mesh(mergeGeometries(blobs), bm);
    mesh.renderOrder = 1;
    group.add(mesh);
    meshes.push(mesh);
    M.blob = bm;
  }

  // ---- lighting for the interior
  const ab = polyBounds([apt.contour, ...(apt.balcony ? [apt.balcony.poly] : [])]);
  const saved = {};
  return {
    group, colliders,
    lightsOn(v) {
      const s = v.scene;
      saved.env = s.environment; saved.envI = s.environmentIntensity; saved.hemi = v.hemi.intensity;
      saved.hemiSky = v.hemi.color.clone(); saved.hemiGround = v.hemi.groundColor.clone();
      saved.sunCol = v.sun.color.clone(); saved.sunI = v.sun.intensity; saved.sunPos = v.sun.position.clone(); saved.tgt = v.sun.target.position.clone();
      saved.cam = { ...v.sun.shadow.camera }; saved.fog = s.fog; saved.exp = v.renderer.toneMappingExposure;
      saved.bias = v.sun.shadow.normalBias;
      s.environment = makeWarmEnv(v.renderer);
      s.environmentIntensity = 0.75;
      // light bouncing off the warm floor brightens the ceiling and the walls (cheap global illumination)
      v.hemi.color.set('#f4f6f8'); v.hemi.groundColor.set('#e2d2b8');
      v.hemi.intensity = 0.95;
      v.sun.color.set('#ffd9b3');
      v.sun.intensity = 3.3;
      const cx = ab.cx - v.fb.cx, cz = -(ab.cy - v.fb.cy), cy = floor.baseY + 1.5;
      v.sun.target.position.set(cx, cy, cz);
      v.sun.position.set(cx - 16, cy + 13, cz + 20);
      const c = v.sun.shadow.camera;
      const r = Math.max(ab.w, ab.h) * 0.75 + 4;
      c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 1; c.far = 70; c.updateProjectionMatrix();
      v.sun.shadow.normalBias = 0.02;
      s.fog = null;
      v.renderer.toneMappingExposure = 1.08;
      v.shadowDirty = true;
    },
    lightsOff(v) {
      const s = v.scene;
      s.environment = saved.env; s.environmentIntensity = saved.envI; v.hemi.intensity = saved.hemi;
      v.hemi.color.copy(saved.hemiSky); v.hemi.groundColor.copy(saved.hemiGround);
      v.sun.color.copy(saved.sunCol); v.sun.intensity = saved.sunI; v.sun.position.copy(saved.sunPos); v.sun.target.position.copy(saved.tgt);
      const c = v.sun.shadow.camera;
      c.left = saved.cam.left; c.right = saved.cam.right; c.top = saved.cam.top; c.bottom = saved.cam.bottom; c.near = saved.cam.near; c.far = saved.cam.far; c.updateProjectionMatrix();
      v.sun.shadow.normalBias = saved.bias;
      s.fog = saved.fog;
      v.renderer.toneMappingExposure = saved.exp;
      v.shadowDirty = true;
    },
    dispose() {
      for (const mesh of meshes) mesh.geometry.dispose();
      for (const mat of Object.values(M)) mat.dispose();
    },
  };
}

function railingHQ(B, C, a, b, kind, z0, colliders, inset = 0, footprint = null) {
  const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
  if (len < 0.05) return;
  let A = a, Bp = b;
  if (inset && footprint) {
    let nrm = [-dy / len, dx / len];
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (!pointInPoly([mid[0] + nrm[0] * 0.3, mid[1] + nrm[1] * 0.3], footprint)) nrm = [-nrm[0], -nrm[1]];
    A = [a[0] + nrm[0] * inset, a[1] + nrm[1] * inset]; Bp = [b[0] + nrm[0] * inset, b[1] + nrm[1] * inset];
  }
  if (kind === 'lemn') {
    for (let k = 0; k < 5; k++) segBox(B.fwood, '#b07f52', A, Bp, z0 + 0.12 + k * 0.2, 0.05, 0.12);
  } else if (kind === 'metal') {
    const n = Math.max(2, Math.round(len / 0.13));
    for (let i = 0; i <= n; i++) box(B.metal, '#2c3034', A[0] + (Bp[0] - A[0]) * i / n, A[1] + (Bp[1] - A[1]) * i / n, z0, 0.025, 0.025, 1.0);
  } else segBox(B.glass, '#ffffff', A, Bp, z0 + 0.05, 0.02, 0.95);
  segBox(B.metal, '#2c3034', A, Bp, z0 + 1.0, 0.06, 0.05);
  colliders.push({ a: A, b: Bp, r: 0.1 });
}
export { offsetPoly };
