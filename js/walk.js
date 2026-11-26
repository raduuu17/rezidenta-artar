// walk.js — first-person walk inside one apartment, with wall and furniture collisions.
import * as THREE from 'three';
import { polyBounds } from './layout.js';

const EYE = 1.6, RADIUS = 0.26, SPEED = 1.5;

export class Walk {
  constructor(viewer, model, hud) {
    this.v = viewer; this.m = model; this.hud = hud;
    this.active = false;
    this.keys = new Set();
    this.joy = { x: 0, y: 0 };
    this.yaw = 0; this.pitch = 0;
    this.pos = [0, 0];
    this.bind();
  }

  /* colliders from the same floor layout used to draw the model */
  colliders(layout, apt) {
    const segs = [], boxes = [];
    for (const w of layout.walls) if (w.zb < 0.05) segs.push({ a: w.a, b: w.b, r: w.th / 2 });
    for (const o of layout.openings) {
      if (o.kind === 'fereastra' || o.kind === 'vitrina') {
        segs.push({ a: [o.p[0] - o.dir[0] * o.w / 2, o.p[1] - o.dir[1] * o.w / 2], b: [o.p[0] + o.dir[0] * o.w / 2, o.p[1] + o.dir[1] * o.w / 2], r: 0.08 });
      }
    }
    for (const rl of layout.railings) segs.push({ a: rl.a, b: rl.b, r: 0.2 });
    for (const o of layout.outdoor) for (const e of o.edges) segs.push({ a: e.a, b: e.b, r: 0.08 });
    for (const it of layout.furniture) if (it.solid && it.box && !['covor'].includes(it.type)) boxes.push(it.box);
    // keep the visitor near the apartment: an invisible fence around its outline + outdoor space
    const polys = [apt.contour, ...(apt.balcony ? [apt.balcony.poly] : [])];
    const b = polyBounds(polys);
    const m = 0.6;
    const fence = [[b.x0 - m, b.y0 - m], [b.x1 + m, b.y0 - m], [b.x1 + m, b.y1 + m], [b.x0 - m, b.y1 + m]];
    for (let i = 0; i < 4; i++) segs.push({ a: fence[i], b: fence[(i + 1) % 4], r: 0.05 });
    return { segs, boxes };
  }

  enter(apt) {
    if (this.active) return;
    const floor = this.v.floors[apt.floor];
    this.apt = apt;
    this.layout = floor.layout;
    this.col = this.colliders(this.layout, apt);
    // start just inside the entrance, looking into the flat
    const entry = this.layout.openings.find((o) => o.kind === 'intrare' && o.apt === apt.id);
    const c = apt.centroid;
    let start = c, look = [c[0] + 1, c[1]];
    if (entry) {
      const n = entry.line.n;
      const toC = (c[0] - entry.p[0]) * n[0] + (c[1] - entry.p[1]) * n[1];
      const s = toC >= 0 ? 1 : -1;
      start = [entry.p[0] + n[0] * s * 0.8, entry.p[1] + n[1] * s * 0.8];
      // look towards the main room so the first view opens up into the flat
      const main = apt.rooms.find((r) => r.tip === 'living' || r.tip === 'garsoniera') ?? [...apt.rooms].sort((p, q) => q.area - p.area)[0];
      const mb = polyBounds([main.poly]);
      look = [mb.cx, mb.cy];
    }
    this.pos = this.resolve(start);
    this.yaw = Math.atan2(-(look[0] - start[0]), look[1] - start[1]);
    this.pitch = -0.08;
    this.active = true;
    this.v.enterWalk(apt.floor, apt);
    // open door leaves and balcony railings of the detailed interior also block the way
    for (const c of this.v.interior?.colliders ?? []) this.col.segs.push(c);
    this.v.walkUpdate = (dt) => this.update(dt);
    this.hud.show(apt);
    this.update(0);
  }
  exit() {
    if (!this.active) return;
    this.active = false;
    if (document.pointerLockElement) document.exitPointerLock();
    this.keys.clear(); this.joy = { x: 0, y: 0 };
    this.v.walkUpdate = null;
    this.v.exitWalk();
    this.hud.hide();
  }

  resolve(p) {
    let [x, y] = p;
    for (let iter = 0; iter < 4; iter++) {
      for (const s of this.col.segs) {
        const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1];
        const L2 = dx * dx + dy * dy || 1;
        let t = ((x - s.a[0]) * dx + (y - s.a[1]) * dy) / L2;
        t = Math.max(0, Math.min(1, t));
        const qx = s.a[0] + dx * t, qy = s.a[1] + dy * t;
        const ex = x - qx, ey = y - qy, d = Math.hypot(ex, ey);
        const min = RADIUS + s.r;
        if (d < min) {
          if (d < 1e-6) { x += (-dy / Math.sqrt(L2)) * min; y += (dx / Math.sqrt(L2)) * min; }
          else { x = qx + (ex / d) * min; y = qy + (ey / d) * min; }
        }
      }
      for (const b of this.col.boxes) {
        const qx = Math.max(b.x0, Math.min(x, b.x1)), qy = Math.max(b.y0, Math.min(y, b.y1));
        const ex = x - qx, ey = y - qy, d = Math.hypot(ex, ey);
        if (d < RADIUS) {
          if (d < 1e-6) {
            // inside: push out through the nearest side
            const opts = [[x - b.x0, -1, 0], [b.x1 - x, 1, 0], [y - b.y0, 0, -1], [b.y1 - y, 0, 1]].sort((a, c) => a[0] - c[0])[0];
            x += opts[1] * (opts[0] + RADIUS); y += opts[2] * (opts[0] + RADIUS);
          } else { x = qx + (ex / d) * RADIUS; y = qy + (ey / d) * RADIUS; }
        }
      }
    }
    return [x, y];
  }

  update(dt) {
    let f = 0, s = 0;
    const k = this.keys;
    if (k.has('KeyW') || k.has('ArrowUp')) f += 1;
    if (k.has('KeyS') || k.has('ArrowDown')) f -= 1;
    if (k.has('KeyD')) s += 1;
    if (k.has('KeyA')) s -= 1;
    if (k.has('ArrowLeft')) this.yaw += 1.8 * dt;
    if (k.has('ArrowRight')) this.yaw -= 1.8 * dt;
    f += -this.joy.y; s += this.joy.x;
    const len = Math.hypot(f, s);
    if (len > 1) { f /= len; s /= len; }
    const sp = SPEED * (k.has('ShiftLeft') || k.has('ShiftRight') ? 1.8 : 1) * dt;
    if (len > 0.01) {
      const fx = -Math.sin(this.yaw), fy = Math.cos(this.yaw);
      const rx = Math.cos(this.yaw), ry = Math.sin(this.yaw);
      // sub-steps so fast movement never tunnels through thin walls
      const steps = Math.ceil((sp * len) / 0.08) || 1;
      for (let i = 0; i < steps; i++) {
        this.pos = this.resolve([this.pos[0] + ((fx * f + rx * s) * sp) / steps, this.pos[1] + ((fy * f + ry * s) * sp) / steps]);
      }
    }
    const cam = this.v.camera;
    const baseY = this.m.base + this.apt.floor * this.m.floorH + this.m.slabT;
    cam.position.set(this.pos[0], baseY + EYE, -this.pos[1]).sub(this.v.center);
    cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
  }

  look(dx, dy, sens = 0.0026) {
    this.yaw -= dx * sens;
    this.pitch = Math.max(-1.2, Math.min(1.2, this.pitch - dy * sens));
  }

  bind() {
    const canvas = this.v.canvas;
    addEventListener('keydown', (e) => {
      if (!this.active) return;
      if (e.code === 'Escape') { this.exit(); return; }
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ShiftLeft', 'ShiftRight'].includes(e.code)) {
        this.keys.add(e.code); e.preventDefault();
      }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    document.addEventListener('pointerlockchange', () => {
      if (this.active) this.hud.locked(!!document.pointerLockElement);
    });
    // look: pointer lock on mouse, drag on touch (or when lock is unavailable)
    let drag = null;
    canvas.addEventListener('pointerdown', (e) => {
      if (!this.active) return;
      if (e.pointerType === 'mouse' && canvas.requestPointerLock && !document.pointerLockElement) {
        try { const p = canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch { /* not available */ }
      }
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture?.(e.pointerId);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      if (document.pointerLockElement === canvas) { this.look(e.movementX, e.movementY); return; }
      if (drag && drag.id === e.pointerId) {
        const sens = e.pointerType === 'touch' ? 0.0048 : 0.0032;
        this.look(e.clientX - drag.x, e.clientY - drag.y, sens);
        drag.x = e.clientX; drag.y = e.clientY;
      }
    });
    const end = (e) => { if (drag && drag.id === e.pointerId) drag = null; };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    // on-screen joystick (touch)
    const joy = document.getElementById('joystick');
    const knob = joy.firstElementChild;
    let jid = null;
    const setJoy = (e) => {
      const r = joy.getBoundingClientRect();
      let x = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      let y = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      const l = Math.hypot(x, y);
      if (l > 1) { x /= l; y /= l; }
      this.joy = { x, y };
      knob.style.transform = `translate(${x * 34}px, ${y * 34}px)`;
    };
    joy.addEventListener('pointerdown', (e) => { if (jid !== null) return; jid = e.pointerId; joy.setPointerCapture(e.pointerId); setJoy(e); e.stopPropagation(); });
    joy.addEventListener('pointermove', (e) => { if (e.pointerId === jid) setJoy(e); });
    const jEnd = (e) => { if (e.pointerId !== jid) return; jid = null; this.joy = { x: 0, y: 0 }; knob.style.transform = ''; };
    joy.addEventListener('pointerup', jEnd);
    joy.addEventListener('pointercancel', jEnd);
  }
}
export { THREE };
