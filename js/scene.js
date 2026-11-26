// scene.js — the 3D viewer: renderer, lights, camera rig, construction timeline, exploded view,
// cut-away floor plan, picking, walk-through hand-off and the automatic quality ladder.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { polyBounds } from './layout.js';
import { setCap, smooth } from './kit.js';
import { buildLandscape, buildLevel, buildRoof, BRICK } from './model3d.js';
import { buildConstruction } from './santier.js';
import { buildTimeline, levelProgress } from './etape.js';
import { buildInterior } from './interior.js';

const GAP = 4.4; // exploded view spacing (m)
const BIG = 1e4;
const CUT_H = 2.05; // plan cut height above the floor slab (m)
const POCHE = '#2b3135';
const QUALITY = [
  { name: 'înaltă', shadow: 2048, shadows: true, particles: 1, lines: true },
  { name: 'medie', shadow: 1024, shadows: true, particles: 0.5, lines: true },
  { name: 'scăzută', shadow: 512, shadows: false, particles: 0, lines: false },
];

export class Viewer {
  constructor(canvas, model, { reducedMotion = false, mobile = false } = {}) {
    this.model = model;
    this.reduced = reducedMotion;
    this.mobile = mobile;
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.localClippingEnabled = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.scene = new THREE.Scene();
    this.bg = new THREE.Color('#e4e7e3');
    this.scene.background = this.bg;
    this.scene.fog = new THREE.Fog(this.bg, 95, 230);
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.envAerial = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.envAerial;
    this.scene.environmentIntensity = 0.55;
    this.pmrem = pmrem;

    const sun = new THREE.DirectionalLight('#fff3e2', 2.4);
    sun.position.set(-26, 42, 30);
    sun.castShadow = true;
    const sc = sun.shadow.camera;
    sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 5; sc.far = 150;
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.05;
    this.scene.add(sun, sun.target);
    this.hemi = new THREE.HemisphereLight('#f2f5f7', '#a9a597', 0.6);
    this.scene.add(this.hemi);
    this.sun = sun;

    this.camera = new THREE.PerspectiveCamera(30, 1, 0.8, 700);
    const fb = model.footBounds;
    this.fb = fb;
    this.center = new THREE.Vector3(fb.cx, 0, -fb.cy);
    this.root = new THREE.Group();
    this.root.position.set(-fb.cx, 0, fb.cy);
    this.scene.add(this.root);

    // ---------------------------------------------------------------- model
    this.tl = buildTimeline(model.raw.etape);
    this.revealers = [];
    this.revealMats = new Set();
    this.landscape = buildLandscape(model);
    this.root.add(this.landscape.group);
    this.cons = buildConstruction(model);
    this.root.add(this.cons.ground);
    for (const p of this.cons.parts) if (!p.obj.parent) this.root.add(p.obj);
    const landMat = this.landscape.parts[0].mat;
    this.floors = model.floors.map((f) => buildLevel(model, f.level, { color: model.facade.colors.sticla }, landMat));
    for (const f of this.floors) this.root.add(f.group);
    this.roof = buildRoof(model);
    this.root.add(this.roof.group);
    this.N = this.floors.length;
    this.registerReveals();
    this.root.traverse((o) => {
      const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (m.clippingPlanes && m.clippingPlanes.length === 2) this.revealMats.add(m);
    });

    // ---------------------------------------------------------------- state
    this.build = { cur: 1, goal: 1 };
    this.cur = { explode: 0, cut: 0, hide: new Array(this.N + 1).fill(0) };
    this.goal = { explode: 0, cut: 0, hide: new Array(this.N + 1).fill(0) };
    this.cutLevel = null;
    this.hoverFloor = null;
    const r0 = () => ({ target: new THREE.Vector3(0, 6, 0), az: 0.5, el: 0.4, dist: 70, ox: 0, oy: 0 });
    this.rig = r0(); this.rig1 = r0(); this.rigGoal = r0();
    this.camPath = null;
    this.region = null;
    this.walking = false;
    this.dirty = true;
    this.shadowDirty = true;
    this.lastApplied = null;
    this.time = 0;
    this.flight = 0;
    this.raycaster = new THREE.Raycaster();
    this.onFrame = null;
    this.capState = new Map();

    // ---------------------------------------------------------------- quality
    this.quality = { mode: 'auto', level: mobile ? 1 : 0, samples: [], checks: 0, lastStep: 0, avgMs: null, history: [] };
    this.applyQuality(this.quality.level);
  }

  /* ============================================================ reveal registry */
  registerReveals() {
    const m = this.model, tl = this.tl, H = m.floorH, N = this.N, fb = this.fb;
    const X = (x) => x - fb.cx;
    const xw0 = X(fb.x0 - 2), xw1 = X(fb.x1 + 2);
    const up = (mat, v, y0, y1) => { if (v < 0.999) mat.clippingPlanes[0].constant = Math.min(mat.clippingPlanes[0].constant, y0 + (y1 - y0) * v); };
    const sweep = (mat, v, x0, x1) => { if (v < 0.999) mat.clippingPlanes[1].constant = Math.min(mat.clippingPlanes[1].constant, x0 + (x1 - x0) * v); };
    const vis = (o, on) => { if (o) o.visible = on; };
    const wet = (mat, v) => { const k = 0.62 + 0.38 * smooth(0.55, 1, v); mat.color.setRGB(k, k, k); };
    const R = this.revealers;
    // site + foundations
    const site = this.model.site;
    const S = this.cons;
    const pitX0 = X(S.pit.x0), pitX1 = X(S.pit.x1);
    const zone = S.zone;
    const sx0 = X(Math.min(zone.x0, ...(site.gazon ?? []).map((g) => g[0])) - 2);
    const sx1 = X(Math.max(zone.x1, ...(site.gazon ?? []).map((g) => g[0] + g[2])) + 2);
    const groundCol = new THREE.Color('#dcdfd7'), earthCol = new THREE.Color('#ad9473'), dugCol = new THREE.Color('#8f775b');
    for (const p of S.parts) {
      const mat = p.obj.material;
      switch (p.mode) {
        case 'pit': R.push((u) => {
          const e = tl.value('groapa', u);
          p.obj.scale.y = Math.max(e, 0.02); // keep the undug pit floor a few cm below the ground (no z-fighting)
          S.pit.floorMat.color.copy(groundCol).lerp(earthCol, Math.max(e, tl.inOut('pamant', u).vin)).lerp(dugCol, e);
        }); break;
        case 'backfill': R.push((u) => {
          const e = tl.value('umplutura', u);
          p.obj.position.y = -S.D + 0.02 + e * (S.D - 0.015);
          vis(p.obj, e > 0.001);
        }); break;
        case 'earth': mat.clippingPlanes[0].normal.set(1, 0, 0); R.push((u) => {
          const { vin } = tl.inOut('pamant', u);
          const land = smooth(0, 0.75, tl.value('amenajari', u));
          sweep(mat, vin, sx0, sx1);
          if (land > 0.001) mat.clippingPlanes[0].constant = -(sx0 + (sx1 - sx0) * land);
          vis(p.obj, vin > 0.001 && land < 0.999);
        }); break;
        case 'grass': R.push((u) => {
          const { vin } = tl.inOut('pamant', u);
          if (vin > 0.001) mat.clippingPlanes[0].constant = -(sx0 + (sx1 - sx0) * vin);
          vis(p.obj, vin < 0.999);
        }); break;
        case 'sweep': R.push((u) => {
          const v = tl.value(p.layer, u);
          sweep(mat, v, pitX0, pitX1);
          if (p.wet) wet(mat, v);
          vis(p.obj, v > 0.001);
        }); break;
        case 'up': R.push((u) => {
          const v = tl.value(p.layer, u);
          up(mat, v, p.y0, p.y1);
          vis(p.obj, v > 0.001);
        }); break;
        case 'dust': R.push((u) => {
          const v = tl.value('praf', u) * QUALITY[this.quality.level].particles;
          mat.opacity = v * 0.6;
          vis(p.obj, v > 0.01);
          this.dustOn = v > 0.01;
        }); break;
        default: break;
      }
    }
    // landscaping: a planting front sweeps across the site, trees grow behind it
    for (const p of this.landscape.parts) {
      R.push((u) => {
        const v = tl.value('amenajari', u);
        sweep(p.mat, smooth(0, 0.75, v), sx0, sx1);
        up(p.mat, smooth(0.12, 1, v), -0.1, 15);
        vis(p.obj, v > 0.001);
      });
    }
    // floors
    const nStruct = N + 1;
    this.floors.forEach((f, i) => {
      const y0 = f.baseY - (i === 0 ? m.base + 0.1 : 0.06), y1 = f.baseY + H + 0.45;
      const fx0 = X(fb.x0 - 1.5), fx1 = X(fb.x1 + 1.5);
      const M = f.mats, ME = f.meshes;
      R.push((u) => {
        const v = levelProgress(tl.value('structura', u), i, nStruct);
        const es = smooth(0, 0.45, v), ef = smooth(0.35, 1, v);
        sweep(M.slab, es, fx0, fx1); wet(M.slab, es);
        up(M.frame, ef, y0, f.baseY + H + 0.05);
        vis(ME.slab, es > 0.001); vis(ME.frame, ef > 0.001);
        const vz = levelProgress(tl.value('zidarie', u), i, N);
        up(M.masonry, vz, f.baseY, y1); vis(ME.masonry, vz > 0.001); vis(f.lines, vz > 0.001 && QUALITY[this.quality.level].lines);
        const vt = levelProgress(tl.value('tamplarie', u), i, N);
        if (M.joinery) { up(M.joinery, vt, f.baseY, y1); vis(ME.joinery, vt > 0.001); }
        if (M.glass) { up(M.glass, vt, f.baseY, y1); vis(ME.glass, vt > 0.001); }
        const vi = levelProgress(tl.value('instalatii', u), i, N);
        if (M.install) { up(M.install, vi, f.baseY, y1); vis(ME.install, vi > 0.001); }
        const vf = levelProgress(tl.value('fatada', u), i, N);
        if (M.facade) { up(M.facade, vf, f.baseY - 0.3, y1); vis(ME.facade, vf > 0.001); }
        const vn = levelProgress(tl.value('finisaje', u), i, N);
        if (M.finish) { sweep(M.finish, vn, fx0, fx1); vis(ME.finish, vn > 0.001); }
        if (M.finishGlass) { sweep(M.finishGlass, vn, fx0, fx1); vis(ME.finishGlass, vn > 0.001); }
        M.masonry.color.copy(new THREE.Color(BRICK)).lerp(new THREE.Color('#ffffff'), smooth(0, 0.6, vn));
      });
    });
    const rf = this.roof;
    R.push((u) => {
      const v = levelProgress(tl.value('structura', u), N, nStruct);
      const es = smooth(0, 0.45, v);
      sweep(rf.slab.mat, es, X(fb.x0 - 1.5), X(fb.x1 + 1.5)); wet(rf.slab.mat, es); vis(rf.slab.mesh, es > 0.001);
      const va = tl.value('acoperis', u);
      up(rf.build.mat, va, rf.baseY + 0.2, rf.baseY + 3.2); vis(rf.build.mesh, va > 0.001);
      const vg = tl.value('acoperisVerde', u);
      sweep(rf.green.mat, vg, X(fb.x0 - 1), X(fb.x1 + 1)); vis(rf.green.mesh, vg > 0.001);
    });
  }

  /** applies the construction progress u, the plan cut and the crane animation */
  applyBuild(u) {
    for (const m of this.revealMats) { m.clippingPlanes[0].constant = BIG; m.clippingPlanes[1].constant = BIG; }
    for (const r of this.revealers) r(u);
    // plan view: cut the selected floor at ~2 m and paint the cut faces dark (poché)
    const H = this.model.floorH;
    this.floors.forEach((f, i) => {
      const cutOn = this.cutLevel === i ? this.cur.cut : 0;
      const c = f.group.position.y + this.model.slabT + (H + 0.8) + (CUT_H - H - 0.8) * cutOn;
      for (const [k, mat] of Object.entries(f.mats)) {
        if (k === 'slab') continue;
        if (cutOn > 0.001) mat.clippingPlanes[0].constant = Math.min(mat.clippingPlanes[0].constant, c);
        if (mat.userData.cap) {
          const want = cutOn > 0.02 ? 'cut' : 'own';
          if (this.capState.get(mat) !== want) { setCap(mat, want === 'cut' ? POCHE : '#' + mat.userData.capBase.getHexString()); this.capState.set(mat, want); }
        }
      }
      f.outlines.position.y = this.model.slabT + CUT_H + 0.02;
    });
    // back faces are only needed where something is actually cut (caps); elsewhere render front faces only
    for (const m of this.revealMats) {
      if (!m.userData.capSide) continue;
      const cut = m.clippingPlanes[0].constant < BIG || m.clippingPlanes[1].constant < BIG;
      const side = cut ? THREE.DoubleSide : THREE.FrontSide;
      if (m.side !== side) { m.side = side; m.needsUpdate = true; }
    }
    this.animateCrane(u);
  }
  animateCrane(u) {
    const k = this.cons.crane;
    if (!k || !k.slew.visible) return;
    const s = u * 70;
    k.slew.rotation.y = 0.5 + Math.sin(s * 0.19) * 1.25 + s * 0.045;
    const tx = k.jib * (0.32 + 0.24 * (1 + Math.sin(s * 0.33)));
    const len = 7 + 9 * (0.5 + 0.5 * Math.sin(s * 0.51 + 1.3));
    k.trolley.position.set(tx, 0.3, 0);
    k.rope.position.set(tx, 0.3, 0);
    k.rope.scale.y = len;
    k.hook.position.set(tx, 0.3 - len, 0);
    const st = this.tl.stageAt(u);
    k.loadBucket.visible = st.id === 'structura' || st.id === 'fundatie';
    k.loadBricks.visible = !k.loadBucket.visible;
  }

  /* ============================================================ quality ladder */
  applyQuality(level) {
    const q = QUALITY[level];
    this.quality.level = level;
    const dpr = window.devicePixelRatio || 1;
    const pr = [Math.min(dpr, this.mobile ? 2 : 1.75), Math.min(dpr, 1.5), Math.min(dpr, 1)][level];
    this.renderer.setPixelRatio(pr);
    if (this.w) this.renderer.setSize(this.w, this.h, false);
    if (this.sun.castShadow !== q.shadows) this.sun.castShadow = q.shadows;
    if (this.sun.shadow.mapSize.x !== q.shadow) {
      this.sun.shadow.mapSize.set(q.shadow, q.shadow);
      if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    }
    for (const f of this.floors) f.lines.visible = q.lines && f.meshes.masonry.visible;
    const d = this.cons.dust;
    if (d) d.geometry.setDrawRange(0, Math.round(d.geometry.attributes.position.count * q.particles));
    this.lastApplied = null;
    this.shadowDirty = true; this.dirty = true;
    this.onQuality?.(this.qualityInfo());
  }
  qualityInfo() { return { mode: this.quality.mode, level: this.quality.level, name: QUALITY[this.quality.level].name, avgMs: this.quality.avgMs }; }
  setQualityMode(mode) {
    this.quality.mode = mode;
    if (mode !== 'auto') this.applyQuality(mode);
    else { this.quality.samples = []; this.quality.checks = 0; this.applyQuality(this.mobile ? 1 : 0); }
  }
  /** measures frame time while frames are rendered back to back and steps quality down if needed */
  measure(dtMs, continuous) {
    const q = this.quality;
    if (!continuous || dtMs > 250) return;
    q.samples.push(dtMs);
    if (q.samples.length < 75) return;
    const s = [...q.samples].sort((a, b) => a - b);
    const med = s[Math.floor(s.length / 2)];
    q.avgMs = Math.round(med * 10) / 10;
    q.history.push({ t: Math.round(performance.now()), level: q.level, medianMs: q.avgMs });
    q.samples = [];
    q.checks++;
    if (q.mode === 'auto' && med > 24 && q.level < 2 && performance.now() - q.lastStep > 2500) {
      q.lastStep = performance.now();
      this.applyQuality(q.level + 1);
    } else this.onQuality?.(this.qualityInfo());
  }

  /* ============================================================ frame update */
  resize(w, h) {
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }
  fitDistance(R, rw, rh) {
    const t = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const av = Math.atan(t * (rh / this.h)), ah = Math.atan(t * (rw / this.h));
    return R / Math.sin(Math.min(av, ah));
  }
  aptWorld(level, apt) {
    const baseY = this.model.base + level * this.model.floorH;
    return new THREE.Vector3(apt.centroid[0], baseY + this.model.slabT, -apt.centroid[1]).sub(this.center);
  }
  setRegion(reg) { this.region = reg; }
  setCamera(goal) {
    this.camPath = null;
    Object.assign(this.rigGoal, goal);
    if (goal.target) this.rigGoal.target = goal.target.clone();
    this.dirty = true;
  }
  /** camera driven every frame by a function of the displayed build progress (smooth path) */
  setCameraPath(fn) { this.camPath = fn; this.dirty = true; }
  snapCamera() {
    if (this.camPath) this.goalFromPath();
    for (const r of [this.rig, this.rig1]) { Object.assign(r, this.rigGoal); r.target = this.rigGoal.target.clone(); }
    this.dirty = true;
  }
  /** cinematic opening: start far and high, glide to the first framing */
  flyIn() {
    if (this.reduced) return;
    const g = this.rigGoal;
    for (const r of [this.rig, this.rig1]) {
      r.target = g.target.clone().add(new THREE.Vector3(0, -2, 0));
      r.dist = g.dist * 2.6; r.el = 1.2; r.az = g.az - 1.35; r.ox = g.ox; r.oy = g.oy;
    }
    this.flight = 4.2;
    this.dirty = true;
  }
  goalFromPath() {
    const p = this.camPath(this.build.cur);
    const reg = this.region ?? { x0: 0, y0: 0, x1: this.w, y1: this.h };
    const g = this.rigGoal;
    g.target = p.target; g.az = p.az; g.el = p.el;
    g.dist = this.fitDistance(p.R, reg.x1 - reg.x0, reg.y1 - reg.y0);
    g.ox = (reg.x0 + reg.x1) / 2 - this.w / 2; g.oy = (reg.y0 + reg.y1) / 2 - this.h / 2;
  }
  setState(s) {
    if (s.build != null) this.build.goal = s.build;
    if (s.explode != null) this.goal.explode = s.explode;
    if ('cutLevel' in s) this.cutLevel = s.cutLevel;
    if (s.hideAbove !== undefined) for (let i = 0; i <= this.N; i++) this.goal.hide[i] = s.hideAbove != null && i > s.hideAbove ? 1 : 0;
    this.goal.cut = this.cutLevel != null ? 1 : 0;
    if (s.snapBuild) this.build.cur = this.build.goal;
    this.dirty = true;
  }
  setHover(level) {
    if (this.hoverFloor === level) return;
    this.hoverFloor = level;
    this.floors.forEach((f, i) => {
      const on = i === level;
      for (const k of ['masonry', 'facade', 'slab']) {
        const mm = f.mats[k];
        if (!mm) continue;
        mm.emissive.set(on ? '#2c6b57' : '#000000');
        mm.emissiveIntensity = on ? 0.22 : 0;
      }
    });
    this.dirty = true;
  }
  setOverlay(level, selectedId, matches) {
    this.floors.forEach((f) => {
      const on = f.level === level;
      f.overlay.visible = on; f.outlines.visible = on;
      for (const [id, o] of Object.entries(f.apts)) {
        const sel = id === selectedId;
        const ok = !matches || matches.has(id);
        o.fillMat.opacity = sel ? 0.62 : ok ? 0.34 : 0.06;
        o.lineMat.color.set(ok || sel ? (o.status === 'disponibil' ? '#2e8a64' : o.status === 'rezervat' ? '#c98d22' : '#9a4f52') : '#b9bcbc');
        o.outline.scale.set(1, sel ? 2.2 : 1, 1);
      }
    });
    this.dirty = true;
  }
  update(dt) {
    this.time += dt;
    if (this.walking) { this.walkUpdate?.(dt); this.dirty = true; return; }
    const red = this.reduced;
    // build progress follows the scroll with damping (continuous, reversible)
    const b = this.build;
    const kb = red ? 1 : 1 - Math.exp(-dt * 4.5);
    b.cur += (b.goal - b.cur) * kb;
    if (Math.abs(b.goal - b.cur) < 1e-4) b.cur = b.goal;
    const k = red ? 1 : 1 - Math.exp(-dt * 4.2);
    const c = this.cur, g = this.goal;
    const step = (a, z) => { const v = a + (z - a) * k; return Math.abs(z - v) < 1e-4 ? z : v; };
    c.explode = step(c.explode, g.explode);
    c.cut = step(c.cut, g.cut);
    for (let i = 0; i <= this.N; i++) c.hide[i] = step(c.hide[i], g.hide[i]);
    const items = [...this.floors, this.roof];
    items.forEach((f, i) => {
      f.group.position.y = f.baseY + c.explode * i * GAP + c.hide[i] * 9;
      f.group.visible = c.hide[i] < 0.55;
    });
    const sig = `${b.cur.toFixed(5)}|${c.explode.toFixed(4)}|${c.cut.toFixed(4)}|${c.hide.map((h) => h.toFixed(3)).join(',')}|${this.cutLevel}|${this.quality.level}`;
    if (sig !== this.lastApplied) {
      this.applyBuild(b.cur);
      this.lastApplied = sig;
      this.dirty = true;
      this.shadowDirty = true;
    }
    if (this.dustOn) { this.cons.dust.material.userData.time.value = this.time; this.dirty = true; }
    // camera: two-pole smoothing gives eased starts and stops (no jumps between scenes)
    if (this.camPath) this.goalFromPath();
    const r1 = this.rig1, r = this.rig, q = this.rigGoal;
    let rate = 3.2;
    if (this.flight > 0) { this.flight -= dt; rate = 1.25; }
    const kc = red ? 1 : 1 - Math.exp(-dt * rate);
    const before = r.az + r.el + r.dist + r.ox + r.oy + r.target.x + r.target.y + r.target.z;
    for (const [a, z] of [[r1, q], [r, r1]]) {
      a.target.lerp(z.target, kc);
      a.az += (z.az - a.az) * kc; a.el += (z.el - a.el) * kc; a.dist += (z.dist - a.dist) * kc;
      a.ox += (z.ox - a.ox) * kc; a.oy += (z.oy - a.oy) * kc;
    }
    const after = r.az + r.el + r.dist + r.ox + r.oy + r.target.x + r.target.y + r.target.z;
    if (Math.abs(after - before) > 1e-5) this.dirty = true;
    const cam = this.camera;
    cam.position.set(
      r.target.x + r.dist * Math.cos(r.el) * Math.sin(r.az),
      r.target.y + r.dist * Math.sin(r.el),
      r.target.z + r.dist * Math.cos(r.el) * Math.cos(r.az),
    );
    cam.lookAt(r.target);
    this.scene.fog.near = r.dist * 0.9 + 25; this.scene.fog.far = r.dist * 2.4 + 90;
    if (this.w) cam.setViewOffset(this.w, this.h, -r.ox, -r.oy, this.w, this.h);
  }
  render() {
    if (this.shadowDirty) { this.renderer.shadowMap.needsUpdate = true; this.shadowDirty = false; }
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
  }
  start() {
    let last = performance.now(), renderedLast = false;
    const loop = (now) => {
      const dtMs = now - last;
      last = now;
      this.update(Math.min(dtMs / 1000, 0.1));
      if (this.dirty) {
        this.render();
        this.onFrame?.();
        this.measure(dtMs, renderedLast);
        renderedLast = true;
      } else renderedLast = false;
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  /**
   * Compiles every shader variant once, right after load (in parallel where the browser supports it),
   * so the first reveal of a layer or the first cut does not stutter on a shader compile.
   */
  async warmUp() {
    const r = this.renderer;
    if (!r.compile) return;
    const hidden = [];
    this.root.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    const mats = [...this.revealMats].filter((m) => m.userData.capSide);
    const before = mats.map((m) => m.side);
    try {
      for (const side of [THREE.DoubleSide, THREE.FrontSide]) {
        for (const m of mats) { m.side = side; m.needsUpdate = true; }
        // parallel compile where the GPU driver offers it, a plain synchronous compile otherwise
        if (r.extensions.has('KHR_parallel_shader_compile')) await r.compileAsync(this.scene, this.camera);
        else r.compile(this.scene, this.camera);
      }
      // one hidden frame with clipping active everywhere also builds the shadow-pass variants
      for (const m of this.revealMats) { m.clippingPlanes[0].constant = 50; m.clippingPlanes[1].constant = 500; }
      if (this.w) { r.shadowMap.needsUpdate = true; r.render(this.scene, this.camera); }
    } catch (e) { /* warm-up is only an optimisation */ }
    mats.forEach((m, i) => { m.side = before[i]; m.needsUpdate = true; });
    for (const o of hidden) o.visible = false;
    this.lastApplied = null;
    this.dirty = true;
  }

  /* ============================================================ walk-through */
  enterWalk(level, apt) {
    this.walking = true;
    // finished building, no cut, no explode
    this.build.cur = this.build.goal = 1;
    this.cur.explode = this.goal.explode = 0; this.cur.cut = 0; this.cutLevel = null;
    [...this.floors, this.roof].forEach((f) => { f.group.position.y = f.baseY; f.group.visible = true; });
    this.applyBuild(1);
    this.lastApplied = null;
    for (const f of this.floors) { f.overlay.visible = false; f.outlines.visible = false; }
    this.floors[level].group.visible = false;
    this.interior = buildInterior(this.model, this.floors[level], apt, this);
    this.root.add(this.interior.group);
    this.camera.fov = 72; this.camera.near = 0.05;
    this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.interior.lightsOn(this);
    this.setHover(null);
    this.shadowDirty = true; this.dirty = true;
  }
  exitWalk() {
    this.walking = false;
    if (this.interior) { this.interior.lightsOff(this); this.root.remove(this.interior.group); this.interior.dispose(); this.interior = null; }
    for (const f of this.floors) f.group.visible = true;
    this.camera.fov = 30; this.camera.near = 0.8;
    this.camera.updateProjectionMatrix();
    this.lastApplied = null;
    this.shadowDirty = true; this.dirty = true;
  }

  /* ============================================================ picking etc. */
  ndc(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    return new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
  }
  pickFloor(x, y) {
    this.raycaster.setFromCamera(this.ndc(x, y), this.camera);
    const hits = this.raycaster.intersectObjects(this.floors.filter((f) => f.group.visible).map((f) => f.proxy), false);
    return hits.length ? hits[0].object.userData.level : null;
  }
  pickApt(x, y, level) {
    const f = this.floors[level];
    if (!f) return null;
    this.raycaster.setFromCamera(this.ndc(x, y), this.camera);
    const hits = this.raycaster.intersectObjects(f.overlay.children, false);
    return hits.length ? hits[0].object.userData.apt : null;
  }
  project(v) {
    const p = v.clone().project(this.camera);
    return { x: (p.x * 0.5 + 0.5) * this.w, y: (-p.y * 0.5 + 0.5) * this.h, behind: p.z > 1 };
  }
  planToWorld(level, x, y, z = 0) {
    const f = level === this.N ? this.roof : this.floors[level];
    return new THREE.Vector3(x, f.group.position.y + z, -y).sub(this.center);
  }
  stageInfo() { const u = this.build.cur; return { u, stage: this.tl.stageAt(u), local: this.tl.local(u), stages: this.tl.stages }; }
}
export { polyBounds };
