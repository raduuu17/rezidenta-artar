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
const NO_PLANES = []; // materials that nothing cuts render without clipping (no fragment discard)
// touch devices (phones, tablets): the page scroll is already smooth (native momentum), so the model follows it
// almost directly instead of easing behind it like it does for mouse-wheel steps on desktop
const TOUCH_BUILD_RATE = 40; // 1/s, time constant 25 ms (desktop: 4.5, ~220 ms)
const TOUCH_CAM_RATE = 14; // 1/s per smoothing pole while the construction camera path runs (desktop: 3.2)
const SHADOW_SETTLE = 0.2; // s without build changes before a deferred shadow-map update
// phone mode ("timed"): nothing follows the scroll; every change is a tween with a fixed duration
const CAM_TWEEN = 0.75; // s, camera move between two views
const SCALAR_TWEEN = 0.8; // s, explode / cut / lift of the upper floors
const USER_RATE = 22; // 1/s, how closely the orbit follows the finger (time constant ~45 ms)
const IDLE_STOP_MS = 2500; // phone mode: the frame loop stops after this long without drawing, any change restarts it
export const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
export const easeOut = (t) => 1 - Math.pow(1 - t, 3);
export const easeSine = (t) => -(Math.cos(Math.PI * t) - 1) / 2;
const snapRig = (r) => ({ target: r.target.clone(), az: r.az, el: r.el, dist: r.dist, ox: r.ox, oy: r.oy });
const sameRig = (a, b) => Math.abs(a.az - b.az) < 1e-6 && Math.abs(a.el - b.el) < 1e-6 && Math.abs(a.dist - b.dist) < 1e-6 * Math.max(1, b.dist) &&
  Math.abs(a.ox - b.ox) < 0.01 && Math.abs(a.oy - b.oy) < 0.01 && a.target.distanceToSquared(b.target) < 1e-10;
const DYN = { step: 0.25, min: 0.75, max: 1.5, window: 20, budgetMs: 20 }; // adaptive resolution on touch devices

export class Viewer {
  constructor(canvas, model, { reducedMotion = false, mobile = false, touch = false, timed = false } = {}) {
    this.model = model;
    this.reduced = reducedMotion;
    this.mobile = mobile;
    this.touch = touch;
    // phone mode: the canvas sits in the page flow; build, camera and floors move by timed tweens, never by scroll,
    // and the frame loop runs only while something moves (see wake())
    this.timed = timed;
    this.started = false; this.running = false;
    this.canvas = canvas;
    const dpr = window.devicePixelRatio || 1;
    // on dense phone screens MSAA costs a lot of GPU bandwidth and the pixels are too small to need it
    this.antialias = !(touch && dpr >= 2);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: this.antialias, powerPreference: 'high-performance' });
    this.renderer.localClippingEnabled = true;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;

    this.scene = new THREE.Scene();
    this.bg = new THREE.Color('#e2dfd9'); // warm stone, the page's palette (one constant daylight look)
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
    // keep each material's two planes; the array is swapped for an empty one whenever nothing is cut
    for (const m of this.revealMats) m.userData.planes = m.clippingPlanes;

    // ---------------------------------------------------------------- state
    this.build = { cur: 1, goal: 1, queue: [], seg: null }; // (queue/seg: phone mode, timed build segments)
    this.user = { az: 0, zoom: 1 }; this.userGoal = { az: 0, zoom: 1 }; this.userTw = null; // phone mode: finger orbit / pinch
    this.camTween = null; this.sTw = {}; this.scalarBusy = false; this.camBusy = false;
    this.buildChangedAt = -1;
    this.camSince = 10;
    this.beforeUpdate = null;
    this.stats = { t: new Float64Array(240), d: new Float32Array(240), r: new Uint8Array(240), i: 0, renders: 0, shadows: 0, calls: 0, tris: 0 };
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
    // touch devices in auto mode: adaptive resolution between 0.75x and 1.5x instead of fixed pixel ratios
    this.dyn = { max: Math.min(dpr, DYN.max), min: Math.min(dpr, DYN.min), pr: Math.min(dpr, DYN.max), samples: [], idle: [], baseMs: 1000 / 60, lastChange: -1e9, lastRender: 0, failed: new Map(), good: 0 };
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
    const brick = new THREE.Color(BRICK), white = new THREE.Color('#ffffff');
    // site + foundations
    const site = this.model.site;
    const S = this.cons;
    const pitX0 = X(S.pit.x0), pitX1 = X(S.pit.x1);
    const zone = S.zone;
    const sx0 = X(Math.min(zone.x0, ...(site.gazon ?? []).map((g) => g[0])) - 2);
    const sx1 = X(Math.max(zone.x1, ...(site.gazon ?? []).map((g) => g[0] + g[2])) + 2);
    const groundCol = new THREE.Color('#d9d5cd'), earthCol = new THREE.Color('#ad9473'), dugCol = new THREE.Color('#8f775b');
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
        M.masonry.color.copy(brick).lerp(white, smooth(0, 0.6, vn));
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
    for (const m of this.revealMats) { const p = m.userData.planes; m.clippingPlanes = p; p[0].constant = BIG; p[1].constant = BIG; }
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
    // and materials nothing cuts drop their clipping planes: no per-fragment discard, which keeps the early depth
    // test / hidden-surface removal of tile-based phone GPUs working (same picture, the planes were at infinity)
    for (const m of this.revealMats) {
      const p = m.userData.planes;
      const cut = p[0].constant < BIG || p[1].constant < BIG;
      if (!cut && this.touch) m.clippingPlanes = NO_PLANES; // (desktop keeps its exact original shaders and pixels)
      if (!m.userData.capSide) continue;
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
  /** touch device in auto mode: resolution follows the measured frame time */
  dynOn() { return this.touch && this.quality.mode === 'auto'; }
  /** touch devices: the shadow map is redrawn when the construction stops moving, not on every frame of it
   *  (except in the manually chosen "înaltă" mode, which keeps live shadows) */
  deferShadows() { return this.touch && this.quality.mode !== 0; }
  applyQuality(level) {
    const q = QUALITY[level];
    this.quality.level = level;
    const dpr = window.devicePixelRatio || 1;
    const pr = this.dynOn() ? this.dyn.pr : [Math.min(dpr, this.mobile ? 2 : 1.75), Math.min(dpr, 1.5), Math.min(dpr, 1)][level];
    if (this.touch) {
      // setPixelRatio reallocates the drawing buffer: only when the value really changes
      if (this.renderer.getPixelRatio() !== pr) this.renderer.setPixelRatio(pr);
    } else {
      this.renderer.setPixelRatio(pr);
      if (this.w) this.renderer.setSize(this.w, this.h, false);
    }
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
  qualityInfo() {
    return {
      mode: this.quality.mode, level: this.quality.level, name: QUALITY[this.quality.level].name, avgMs: this.quality.avgMs,
      pr: this.renderer.getPixelRatio(), dynamic: this.dynOn(), dynMin: this.dyn.min, dynMax: this.dyn.max,
      shadows: QUALITY[this.quality.level].shadows ? (this.deferShadows() ? 'la oprire' : 'live') : 'fără', touch: this.touch,
    };
  }
  setQualityMode(mode) {
    this.quality.mode = mode;
    this.pendingLevel = null;
    if (mode !== 'auto') this.applyQuality(mode);
    else {
      this.quality.samples = []; this.quality.checks = 0;
      const d = this.dyn; d.pr = d.max; d.samples = []; d.failed.clear(); d.good = 0;
      this.applyQuality(this.mobile ? 1 : 0);
    }
    // touch: compile the shader variants of the new setting now (a button press), not later in the middle of a scroll
    if (this.touch && !this.walking) { this.warmVariants(); this.lastApplied = null; }
  }
  /** touch, auto: one step of the adaptive resolution (reallocates the drawing buffer, so only on a threshold) */
  setDynPR(pr) {
    const d = this.dyn;
    d.pr = Math.round(pr * 1000) / 1000;
    d.lastChange = performance.now();
    d.samples = [];
    if (this.renderer.getPixelRatio() !== d.pr) this.renderer.setPixelRatio(d.pr);
    this.dirty = true;
    this.onQuality?.(this.qualityInfo());
  }
  /**
   * Touch, auto mode. Frame time is the rAF interval while frames are rendered back to back, in windows of 20.
   * Too slow (median over max(20 ms, 1.2 x the display interval)): resolution down one step, at once.
   * Hitting the display rate: counted as headroom; the step back up happens later, while the scene is idle.
   * At the lowest resolution and still too slow: the usual quality ladder (shadows, particles, outlines off).
   */
  measureDyn(dtMs, continuous) {
    const d = this.dyn, q = this.quality;
    if (!continuous || dtMs > 250) return;
    d.samples.push(dtMs);
    if (d.samples.length < DYN.window) return;
    const s = [...d.samples].sort((a, b) => a - b);
    const med = s[Math.floor(s.length / 2)];
    d.samples = [];
    q.avgMs = Math.round(med * 10) / 10;
    q.history.push({ t: Math.round(performance.now()), level: q.level, pr: d.pr, medianMs: q.avgMs });
    if (q.history.length > 60) q.history.shift();
    const now = performance.now();
    if (med > Math.max(DYN.budgetMs, d.baseMs * 1.2)) {
      d.good = 0;
      if (now - d.lastChange < 400) return;
      if (d.pr > d.min + 1e-3) { d.failed.set(Math.round(d.pr * 1000) / 1000, now); this.setDynPR(Math.max(d.min, d.pr - DYN.step)); return; }
      // turning shadows off changes every shader: wait until the construction stands still, then compile all at once
      if (q.level < 2 && now - q.lastStep > 2500 && this.pendingLevel == null) { q.lastStep = now; this.pendingLevel = q.level + 1; return; }
    } else if (med <= d.baseMs * 1.15) d.good++;
    this.onQuality?.(this.qualityInfo());
  }
  /** touch, auto: frames where nothing is drawn give the display interval (60 Hz, 30 Hz in low-power mode ...)
   *  and, after a quiet moment, allow one step back up in resolution */
  idleTick(dtMs, now) {
    const d = this.dyn;
    if (dtMs > 4 && dtMs < 120) { d.idle.push(dtMs); if (d.idle.length > 30) d.idle.shift(); }
    if (d.idle.length >= 10) { const s = [...d.idle].sort((a, b) => a - b); d.baseMs = s[Math.floor(s.length / 2)]; }
    if (!this.dynOn() || d.good < 3 || d.pr >= d.max - 1e-3) return;
    if (now - d.lastRender < 1500 || now - d.lastChange < 3000) return;
    const next = Math.min(d.max, d.pr + DYN.step);
    const failedAt = d.failed.get(Math.round(next * 1000) / 1000);
    if (failedAt && now - failedAt < 60000) return;
    d.good = 0;
    this.setDynPR(next);
  }
  /** measures frame time while frames are rendered back to back and steps quality down if needed */
  measure(dtMs, continuous) {
    if (this.dynOn()) { this.measureDyn(dtMs, continuous); return; }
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
    // setSize reallocates (and clears) the drawing buffer even for the same size: skip when nothing changed
    if (w === this.w && h === this.h) return;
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
    const wasPath = !!this.camPath;
    const before = this.timed ? snapRig(this.rigGoal) : null;
    if (this.camPath) this.camSince = 0;
    this.camPath = null;
    Object.assign(this.rigGoal, goal);
    if (goal.target) this.rigGoal.target = goal.target.clone();
    if (this.timed && (wasPath || !sameRig(before, this.rigGoal))) this.camTweenTo();
    this.dirty = true;
  }
  /** camera driven every frame by a function of the displayed build progress (smooth path) */
  setCameraPath(fn) {
    if (!this.camPath) { this.camSince = 0; if (this.timed) this.camTweenTo(); }
    this.camPath = fn; this.dirty = true;
  }
  /** phone mode: the camera moves from where it is now to the (new) goal in a fixed time, eased */
  camTweenTo(dur = CAM_TWEEN) {
    const moving = !!this.camTween;
    this.camTween = { from: snapRig(this.rig), t: 0, dur: this.reduced ? 0 : dur, ease: moving ? easeOut : easeInOut };
  }
  /** the story moved to another scene: the camera glides there before it follows the scroll tightly again */
  camSwitch() { this.camSince = 0; }
  snapCamera() {
    if (this.camPath) this.goalFromPath();
    for (const r of [this.rig, this.rig1]) { Object.assign(r, this.rigGoal); r.target = this.rigGoal.target.clone(); }
    this.camTween = null;
    this.dirty = true;
  }
  /* ---------------------------------------------------------------- phone mode: finger orbit and pinch */
  orbitBy(daz) { this.userTw = null; this.userGoal.az += daz; this.dirty = true; }
  zoomTo(z) { this.userTw = null; this.userGoal.zoom = Math.min(1.7, Math.max(0.6, z)); this.dirty = true; }
  /** a new view: the finger offsets go back to zero together with the camera move (shortest way round) */
  resetOrbit() {
    const u = this.user;
    const TAU = Math.PI * 2;
    u.az = ((u.az % TAU) + TAU + Math.PI) % TAU - Math.PI;
    this.userGoal.az = 0; this.userGoal.zoom = 1;
    if (Math.abs(u.az) < 1e-6 && Math.abs(u.zoom - 1) < 1e-6) { u.az = 0; u.zoom = 1; this.userTw = null; return; }
    this.userTw = { from: { az: u.az, zoom: u.zoom }, t: 0, dur: this.reduced ? 0 : CAM_TWEEN };
    this.dirty = true;
  }
  /** phone mode: plays the build through the given points one after the other, eased, from wherever it is now */
  playBuild(segs) {
    const b = this.build;
    b.queue = segs.map((s) => ({ ...s })); b.seg = null;
    b.goal = segs.length ? segs[segs.length - 1].to : b.cur;
    this.dirty = true;
  }
  tweenBuild(dt) {
    const b = this.build;
    if (!b.seg && b.queue.length) {
      const s = b.queue.shift();
      b.seg = { from: b.cur, to: s.to, t: 0, dur: this.reduced ? 0 : s.sec, ease: s.ease ?? easeInOut };
    }
    const s = b.seg;
    if (!s) return;
    s.t += dt;
    const k = s.dur > 0 ? Math.min(1, s.t / s.dur) : 1;
    b.cur = s.from + (s.to - s.from) * s.ease(k);
    if (k >= 1) { b.cur = s.to; b.seg = null; }
  }
  buildMoving() { return !!this.build.seg || this.build.queue.length > 0; }
  /** phone mode: explode, cut and the lift of the upper floors as timed tweens towards their goals */
  tweenScalars(dt) {
    const c = this.cur, g = this.goal, T = this.sTw;
    const run = (key, cur, goal, set) => {
      let tw = T[key];
      if (goal !== (tw ? tw.to : cur)) tw = T[key] = { from: cur, to: goal, t: 0, dur: this.reduced ? 0 : SCALAR_TWEEN, ease: tw ? easeOut : easeInOut };
      if (!tw) return false;
      tw.t += dt;
      const k = tw.dur > 0 ? Math.min(1, tw.t / tw.dur) : 1;
      set(k >= 1 ? tw.to : tw.from + (tw.to - tw.from) * tw.ease(k));
      if (k >= 1) delete T[key];
      return true;
    };
    let busy = run('explode', c.explode, g.explode, (v) => { c.explode = v; });
    busy = run('cut', c.cut, g.cut, (v) => { c.cut = v; }) || busy;
    for (let i = 0; i <= this.N; i++) busy = run('h' + i, c.hide[i], g.hide[i], (v) => { c.hide[i] = v; }) || busy;
    this.scalarBusy = busy;
  }
  /** phone mode camera: timed tween between views, the construction path otherwise, plus the finger orbit */
  timedCamera(dt) {
    if (this.camPath) this.goalFromPath();
    const r = this.rig, q = this.rigGoal, tw = this.camTween;
    let moved = false;
    if (tw) {
      tw.t += dt;
      const k = tw.dur > 0 ? Math.min(1, tw.t / tw.dur) : 1, e = tw.ease(k), f = tw.from;
      r.target.lerpVectors(f.target, q.target, e);
      r.az = f.az + (q.az - f.az) * e; r.el = f.el + (q.el - f.el) * e; r.dist = f.dist + (q.dist - f.dist) * e;
      r.ox = f.ox + (q.ox - f.ox) * e; r.oy = f.oy + (q.oy - f.oy) * e;
      if (k >= 1) this.camTween = null;
      moved = true;
    } else if (!sameRig(r, q)) {
      r.target.copy(q.target); r.az = q.az; r.el = q.el; r.dist = q.dist; r.ox = q.ox; r.oy = q.oy;
      moved = true;
    }
    const u = this.user, ug = this.userGoal, ut = this.userTw;
    if (ut) {
      ut.t += dt;
      const k = ut.dur > 0 ? Math.min(1, ut.t / ut.dur) : 1, e = easeInOut(k);
      u.az = ut.from.az * (1 - e); u.zoom = ut.from.zoom + (1 - ut.from.zoom) * e;
      if (k >= 1) { u.az = 0; u.zoom = 1; this.userTw = null; }
      moved = true;
    } else if (u.az !== ug.az || u.zoom !== ug.zoom) {
      const k = 1 - Math.exp(-dt * USER_RATE);
      u.az += (ug.az - u.az) * k; u.zoom += (ug.zoom - u.zoom) * k;
      if (Math.abs(ug.az - u.az) < 1e-4 && Math.abs(ug.zoom - u.zoom) < 1e-4) { u.az = ug.az; u.zoom = ug.zoom; }
      moved = true;
    }
    this.camBusy = !!this.camTween || !!this.userTw || u.az !== ug.az || u.zoom !== ug.zoom;
    if (moved) this.dirty = true;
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
    const b = this.build;
    if (s.build != null) {
      if (!this.timed) b.goal = s.build;
      // phone mode: a jump is instant, any other change of the build is a short timed move
      else if (s.snapBuild) { b.queue = []; b.seg = null; b.cur = b.goal = s.build; }
      else if (Math.abs(s.build - b.goal) > 1e-6 || (!this.buildMoving() && Math.abs(s.build - b.cur) > 1e-6)) this.playBuild([{ to: s.build, sec: s.buildSec ?? 0.8 }]);
    }
    if (s.explode != null) this.goal.explode = s.explode;
    if ('cutLevel' in s) this.cutLevel = s.cutLevel;
    if (s.hideAbove !== undefined) for (let i = 0; i <= this.N; i++) this.goal.hide[i] = s.hideAbove != null && i > s.hideAbove ? 1 : 0;
    this.goal.cut = this.cutLevel != null ? 1 : 0;
    if (s.snapBuild && !this.timed) b.cur = b.goal;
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
    this.camSince += dt;
    // build progress follows the scroll with damping (continuous, reversible); all damping is time-based
    // (1 - e^(-rate*dt)), so it looks the same at 30, 60 or 120 frames per second
    const b = this.build;
    if (this.timed) this.tweenBuild(dt);
    else {
      const kb = red ? 1 : 1 - Math.exp(-dt * (this.touch ? TOUCH_BUILD_RATE : 4.5));
      b.cur += (b.goal - b.cur) * kb;
      if (Math.abs(b.goal - b.cur) < 1e-4) b.cur = b.goal;
    }
    // touch, auto: a quality step decided during a scroll is applied once the build has been still for 0.5 s
    if (this.pendingLevel != null && this.time - this.buildChangedAt > 0.5) {
      const lvl = this.pendingLevel;
      this.pendingLevel = null;
      if (this.dynOn()) { this.applyQuality(lvl); this.warmVariants(); this.lastApplied = null; }
    }
    const c = this.cur, g = this.goal;
    if (this.timed) this.tweenScalars(dt);
    else {
      const k = red ? 1 : 1 - Math.exp(-dt * 4.2);
      const step = (a, z) => { const v = a + (z - a) * k; return Math.abs(z - v) < 1e-4 ? z : v; };
      c.explode = step(c.explode, g.explode);
      c.cut = step(c.cut, g.cut);
      for (let i = 0; i <= this.N; i++) c.hide[i] = step(c.hide[i], g.hide[i]);
    }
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
      this.buildChangedAt = this.time;
    }
    // deferred shadows (touch): one redraw of the shadow map once the construction has stopped moving
    if (this.shadowDirty && this.deferShadows() && this.time - this.buildChangedAt >= SHADOW_SETTLE) this.dirty = true;
    if (this.dustOn) { this.cons.dust.material.userData.time.value = this.time; this.dirty = true; }
    const r = this.rig;
    if (this.timed) this.timedCamera(dt);
    else {
      // camera: two-pole smoothing gives eased starts and stops (no jumps between scenes)
      if (this.camPath) this.goalFromPath();
      const r1 = this.rig1, q = this.rigGoal;
      let rate = 3.2;
      if (this.flight > 0) { this.flight -= dt; rate = 1.25; }
      // touch: along the construction path the camera follows the scroll closely, after a short glide into the scene
      else if (this.touch && this.camPath) rate = 3.2 + (TOUCH_CAM_RATE - 3.2) * smooth(0.25, 1.4, this.camSince);
      const kc = red ? 1 : 1 - Math.exp(-dt * rate);
      const before = r.az + r.el + r.dist + r.ox + r.oy + r.target.x + r.target.y + r.target.z;
      for (const [a, z] of [[r1, q], [r, r1]]) {
        a.target.lerp(z.target, kc);
        a.az += (z.az - a.az) * kc; a.el += (z.el - a.el) * kc; a.dist += (z.dist - a.dist) * kc;
        a.ox += (z.ox - a.ox) * kc; a.oy += (z.oy - a.oy) * kc;
      }
      // the last sub-pixel creep of the smoothing is not drawn: settle exactly, so rendering stops when nothing moves
      const near = (a) => Math.abs(a.az - q.az) < 1e-4 && Math.abs(a.el - q.el) < 1e-4 && Math.abs(a.dist - q.dist) < 1e-4 * q.dist &&
        Math.abs(a.ox - q.ox) < 0.05 && Math.abs(a.oy - q.oy) < 0.05 && a.target.distanceToSquared(q.target) < 1e-6;
      // (touch only: on desktop the original behaviour is kept, it stops drawing a hair before the goal)
      let snapped = false;
      if (this.touch && near(r1) && near(r)) {
        for (const a of [r1, r]) {
          if (a.az !== q.az || a.el !== q.el || a.dist !== q.dist || a.ox !== q.ox || a.oy !== q.oy || !a.target.equals(q.target)) snapped = true;
          a.az = q.az; a.el = q.el; a.dist = q.dist; a.ox = q.ox; a.oy = q.oy; a.target.copy(q.target);
        }
      }
      const after = r.az + r.el + r.dist + r.ox + r.oy + r.target.x + r.target.y + r.target.z;
      if (snapped || Math.abs(after - before) > 1e-5) this.dirty = true; // one last frame exactly at the goal
    }
    const cam = this.camera;
    // (the finger orbit offsets are 0 and 1 outside phone mode)
    const az = r.az + this.user.az, dist = r.dist * this.user.zoom;
    cam.position.set(
      r.target.x + dist * Math.cos(r.el) * Math.sin(az),
      r.target.y + dist * Math.sin(r.el),
      r.target.z + dist * Math.cos(r.el) * Math.cos(az),
    );
    cam.lookAt(r.target);
    this.scene.fog.near = dist * 0.9 + 25; this.scene.fog.far = dist * 2.4 + 90;
    if (this.w) cam.setViewOffset(this.w, this.h, -r.ox, -r.oy, this.w, this.h);
  }
  render() {
    const st = this.stats;
    if (this.shadowDirty && !(this.deferShadows() && this.time - this.buildChangedAt < SHADOW_SETTLE)) {
      this.renderer.shadowMap.needsUpdate = true; this.shadowDirty = false;
      if (this.sun.castShadow) st.shadows++;
    }
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
    st.renders++; st.calls = this.renderer.info.render.calls; st.tris = this.renderer.info.render.triangles;
    this.dyn.lastRender = performance.now();
  }
  /** any change that needs a new picture sets dirty; in phone mode that also restarts a stopped frame loop */
  get dirty() { return this._dirty; }
  set dirty(v) { this._dirty = v; if (v && !this.running && this.started) this.wake(); }
  start() {
    const st = this.stats;
    this.loop = (now) => {
      const dtMs = this.timed ? Math.max(0, now - this.lastT) : now - this.lastT;
      this.lastT = now;
      this.beforeUpdate?.(); // touch (scroll story): the page scroll is read here, in the same frame that draws it
      this.update(Math.min(dtMs / 1000, 0.1));
      // paused (canvas off screen / behind editorial sections): nothing is drawn; "dirty" stays set for the return
      const rendered = this.dirty && !this.paused;
      if (rendered) {
        this.render();
        this.onFrame?.();
        this.measure(dtMs, this.renderedLast);
        this.lastBusy = now;
      } else if (this.touch && !this.renderedLast) this.idleTick(dtMs, now);
      const k = st.i++ % st.t.length;
      st.t[k] = now; st.d[k] = dtMs; st.r[k] = rendered && this.renderedLast ? 2 : rendered ? 1 : 0;
      this.renderedLast = rendered;
      // phone mode: no frame loop while the stage is off screen or nothing has moved for a while (wake() restarts it)
      if (this.timed && ((this.paused && !this.walking) || now - this.lastBusy > IDLE_STOP_MS)) { this.running = false; this.loopStops = (this.loopStops ?? 0) + 1; return; }
      requestAnimationFrame(this.loop);
    };
    this.started = true;
    this.wake();
  }
  wake() {
    if (!this.started || this.running) return;
    this.running = true;
    this.lastT = performance.now(); this.lastBusy = this.lastT; this.renderedLast = false;
    requestAnimationFrame(this.loop);
  }
  /** numbers for the ?debug=1 overlay */
  debugStats() {
    const st = this.stats, now = performance.now(), n = Math.min(st.i, st.t.length);
    let frames = 0, renders = 0;
    const ms = [];
    for (let j = 0; j < n; j++) {
      if (now - st.t[j] > 1000) continue;
      frames++;
      if (st.r[j]) renders++;
      if (st.r[j] === 2) ms.push(st.d[j]);
    }
    ms.sort((a, b) => a - b);
    const gl = this.renderer.getContext();
    return {
      fps: frames, renderFps: renders, frameMs: ms.length ? ms[Math.floor(ms.length / 2)] : null, frameMax: ms.length ? ms[ms.length - 1] : null,
      pr: this.renderer.getPixelRatio(), buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight], antialias: this.antialias,
      calls: st.calls, tris: st.tris, renders: st.renders, shadowUpdates: st.shadows, quality: this.qualityInfo(), baseMs: this.dyn.baseMs,
      u: this.build.cur, goal: this.build.goal, timed: this.timed, running: this.running, loopStops: this.loopStops ?? 0,
    };
  }

  /**
   * Compiles every shader variant once, right after load (in parallel where the browser supports it),
   * so the first reveal of a layer or the first cut does not stutter on a shader compile.
   */
  async warmUp() {
    const r = this.renderer;
    if (!r.compile) return;
    const mats = [...this.revealMats].filter((m) => m.userData.capSide);
    const before = mats.map((m) => m.side);
    try {
      for (const side of [THREE.DoubleSide, THREE.FrontSide]) {
        for (const m of mats) { m.side = side; m.needsUpdate = true; }
        // parallel compile where the GPU driver offers it, a plain synchronous compile otherwise
        if (r.extensions.has('KHR_parallel_shader_compile')) await r.compileAsync(this.scene, this.camera);
        else r.compile(this.scene, this.camera);
      }
    } catch (e) { /* warm-up is only an optimisation */ }
    mats.forEach((m, i) => { m.side = before[i]; m.needsUpdate = true; });
    this.warmVariants();
    this.lastApplied = null;
    this.dirty = true;
  }
  /**
   * Hidden frames that build every shader variant the story uses with the current lights and shadow setting:
   * something cut (two clipping planes, both faces) and nothing cut (no planes, front faces), shadow pass included.
   * compile() alone is not enough (it ignores per-material clipping) and frustum culling would skip whatever is
   * outside the current view, which then compiled later, in the middle of a scroll.
   * The caller re-applies the build state afterwards (lastApplied = null).
   */
  warmVariants() {
    const r = this.renderer;
    if (!this.w) return;
    const hidden = [], culled = [];
    this.root.traverse((o) => {
      if (!o.visible) { hidden.push(o); o.visible = true; }
      if (o.frustumCulled) { culled.push(o); o.frustumCulled = false; }
    });
    const mats = [...this.revealMats].filter((m) => m.userData.capSide);
    const before = mats.map((m) => m.side);
    const setSide = (side) => { for (const m of mats) if (m.side !== side) { m.side = side; m.needsUpdate = true; } };
    try {
      if (this.touch) {
        setSide(THREE.DoubleSide);
        for (const m of this.revealMats) { const p = m.userData.planes; m.clippingPlanes = p; p[0].constant = 50; p[1].constant = 500; }
        r.shadowMap.needsUpdate = true; r.render(this.scene, this.camera);
        setSide(THREE.FrontSide);
        for (const m of this.revealMats) m.clippingPlanes = NO_PLANES; // touch: nothing cut = no planes
        r.shadowMap.needsUpdate = true; r.render(this.scene, this.camera);
      } else {
        // desktop: the original single hidden frame (front faces, planes active), now without frustum culling
        setSide(THREE.FrontSide);
        for (const m of this.revealMats) { const p = m.userData.planes; m.clippingPlanes = p; p[0].constant = 50; p[1].constant = 500; }
        r.shadowMap.needsUpdate = true; r.render(this.scene, this.camera);
      }
    } catch (e) { /* only an optimisation */ }
    for (const m of this.revealMats) m.clippingPlanes = m.userData.planes;
    mats.forEach((m, i) => { if (m.side !== before[i]) { m.side = before[i]; m.needsUpdate = true; } });
    for (const o of hidden) o.visible = false;
    for (const o of culled) o.frustumCulled = true;
    this.shadowDirty = true;
    this.dirty = true;
  }

  /* ============================================================ walk-through */
  enterWalk(level, apt) {
    this.walking = true;
    // finished building, no cut, no explode
    this.build.cur = this.build.goal = 1; this.build.queue = []; this.build.seg = null;
    this.sTw = {}; this.camTween = null;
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
