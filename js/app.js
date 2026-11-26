// app.js — scroll story, apartment sheet, offer form, availability table.
// Everything shown is read from data/bloc.json (see README.md).
import * as THREE from 'three';
import { normalize, STATUS, polyBounds } from './layout.js';
import { Viewer } from './scene.js';
import { Walk } from './walk.js';
import { planSVG, fmtArea } from './plan2d.js';
import { icon, hydrateIcons } from './icons.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const money = new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'EUR', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
const isPhone = () => innerWidth < 760;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function boot() {
  hydrateIcons();
  let raw;
  try {
    const res = await fetch('data/bloc.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    raw = await res.json();
  } catch (err) {
    fail(`Nu am putut citi data/bloc.json (${err.message}). Pornește site-ul printr-un server local, vezi README.md.`);
    return;
  }
  const model = normalize(raw);
  let viewer;
  try {
    viewer = new Viewer($('#scena'), model, { reducedMotion: reduced, mobile: coarse || innerWidth < 760 });
  } catch (err) {
    console.error(err);
    fail('Browserul nu a putut porni WebGL, deci modelul 3D nu se poate afișa. Încearcă alt browser.');
    return;
  }
  window.__demo = { model, viewer, THREE };
  new App(model, viewer).init();
}
function fail(msg) {
  const el = $('#incarcare');
  el.classList.add('eroare');
  el.querySelector('p').textContent = msg;
}

class App {
  constructor(model, viewer) {
    this.m = model; this.v = viewer;
    this.N = model.floors.length;
    this.stage = 'intro'; this.p = 0;
    const firstUpper = model.floors.find((f) => f.level === 1) ?? model.floors[0];
    this.selFloor = firstUpper.level;
    this.selApt = null;
    this.sheetOpen = false;
    this.filters = { rooms: 'toate', floor: 'toate', status: 'toate' };
    this.snap = 0.52; // phone drawer: visible fraction of the viewport
  }
  apt(id) { return this.m.apartments.find((a) => a.id === id); }
  floorName(level) { return this.m.floors.find((f) => f.level === level)?.name ?? `Etajul ${level}`; }
  floorShort(level) { return this.m.floors.find((f) => f.level === level)?.short ?? String(level); }

  init() {
    this.fillTexts();
    this.buildProgress();
    this.buildFloorButtons();
    this.buildLabels();
    this.buildFilters();
    this.renderTable();
    this.bindSheet();
    this.bindOffer();
    this.bindRenders();
    this.walk = new Walk(this.v, this.m, this.hud());
    this.bindCanvas();
    $('#btn-plimbare').addEventListener('click', () => this.enterWalk());
    $('#fisa-plimbare').addEventListener('click', () => this.enterWalk(this.selApt));
    addEventListener('resize', () => this.onResize());
    addEventListener('scroll', () => this.queue(), { passive: true });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.sheetOpen && !this.walk.active && !$('#dialog-oferta').open && !$('#vizor').open) this.closeSheet(); });
    this.v.onFrame = () => { this.placeLabels(); this.updateStageUI(); };
    this.bindStory();
    this.onResize();
    this.selectFloor(this.selFloor, { silent: true });
    this.readScroll();
    this.apply(true);
    this.v.snapCamera();
    // compile every shader variant behind the loading screen, then start the opening shot
    this.v.warmUp().finally(() => {
      if (this.stage === 'intro' && scrollY < 40) this.v.flyIn();
      this.v.start();
      requestAnimationFrame(() => requestAnimationFrame(() => { $('#incarcare').classList.add('gata'); document.body.classList.add('pornit'); }));
    });
  }

  /* ---------------------------------------------------------- content */
  fillTexts() {
    const p = this.m.project;
    $$('[data-proiect]').forEach((el) => { const v = p[el.dataset.proiect]; if (v) el.textContent = v; });
    document.title = `${p.nume}, demo 3D`;
    const apts = this.m.apartments;
    const avail = apts.filter((a) => a.status === 'disponibil');
    const minPrice = Math.min(...avail.map((a) => a.price).filter(Boolean));
    const top = this.m.floors[this.m.floors.length - 1];
    const setBack = polyBounds([top.footprint]).w < this.m.footBounds.w - 0.5;
    const fields = [
      ['Locuințe', `${apts.length}, din care ${avail.length} disponibile`],
      ['Regim de înălțime', `P+${this.N - 1}${setBack ? ' retras' : ''}`],
      ['Finalizare', p.finalizare ?? '—'],
      ['Prețuri de la', Number.isFinite(minPrice) ? money.format(minPrice) : '—'],
    ];
    $('#campuri-intro').innerHTML = fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    // big title: every word slides up from its own mask, staggered (CSS, once, on load)
    const t = $('.titlu-anim');
    t.setAttribute('aria-label', t.textContent);
    t.innerHTML = t.textContent.trim().split(/\s+/).map((w, i) => `<span class="cuv" aria-hidden="true"><span style="--d:${180 + i * 110}ms">${esc(w)}</span></span>`).join(' ');
    $('#final-titlu').textContent = p.finalizare ? `Locuința ta, gata în ${p.finalizare}.` : 'Locuința ta te așteaptă.';
    $('#final-text').textContent = `${avail.length} ${avail.length === 1 ? 'locuință disponibilă' : 'locuințe disponibile'}${Number.isFinite(minPrice) ? `, de la ${money.format(minPrice)}` : ''}. Alege din plan sau din tabel.`;
  }
  buildProgress() {
    this.stages = this.v.stageInfo().stages;
    $('#progres-segmente').innerHTML = this.stages.map((s) => `<span style="flex-grow:${s.pondere}"><i></i></span>`).join('');
    // the construction section is as long as the stages need (native scrolling, no scroll-jacking)
    const total = this.stages.reduce((a, s) => a + s.pondere, 0);
    $('#s-constructie').style.height = `${Math.round(100 + total * (reduced ? 40 : 52))}svh`;
    this.stageIdx = -1;
  }
  /** stage label + per-stage progress, driven by the displayed (smoothed) build progress */
  updateStageUI() {
    const info = this.v.stageInfo();
    const segs = this.segEls ?? (this.segEls = $$('#progres-segmente i'));
    const u = info.u;
    this.stages.forEach((s, i) => {
      const f = clamp((u - s.a) / (s.b - s.a), 0, 1).toFixed(3);
      const el = segs[i];
      if (el && el.dataset.p !== f) { el.style.setProperty('--p', f); el.dataset.p = f; }
    });
    const idx = u >= 0.9999 ? this.stages.length - 1 : info.stage.index;
    if (idx === this.stageIdx) return;
    this.stageIdx = idx;
    const s = this.stages[idx];
    const h = $('#etapa-nume');
    h.classList.remove('intra');
    void h.offsetWidth; // restart the reveal
    h.textContent = s.nume;
    h.classList.add('intra');
    $('#etapa-text').textContent = s.descriere ?? '';
    $('#progres-text').textContent = `Etapa ${idx + 1} din ${this.stages.length}`;
  }
  /** skip-intro, quality toggle, instant jumps for long distances */
  bindStory() {
    const jump = (id) => {
      const sec = document.getElementById(id);
      if (sec) scrollTo({ top: sec.offsetTop + 4, behavior: 'instant' });
    };
    $$('[data-sari]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); jump(b.dataset.sari); }));
    $$('a[href^="#s-"]').forEach((a) => a.addEventListener('click', (e) => {
      const sec = $(a.getAttribute('href'));
      if (!sec) return;
      e.preventDefault();
      const far = Math.abs(sec.offsetTop - scrollY) > innerHeight * 2.5;
      scrollTo({ top: sec.offsetTop + 4, behavior: far || reduced ? 'instant' : 'smooth' });
    }));
    const qb = $('#calitate');
    const order = ['auto', 0, 1, 2];
    const label = (i) => (isPhone() ? `Calitate: ${i.mode === 'auto' ? 'auto' : i.name}` : `Calitate: ${i.mode === 'auto' ? `auto (${i.name})` : i.name}`);
    this.v.onQuality = (i) => { qb.textContent = label(i); qb.title = i.avgMs ? `Timp median pe cadru: ${i.avgMs} ms` : ''; };
    this.v.onQuality(this.v.qualityInfo());
    qb.addEventListener('click', () => {
      const next = order[(order.indexOf(this.v.quality.mode) + 1) % order.length];
      this.v.setQualityMode(next);
    });
  }
  buildFloorButtons() {
    const free = (lvl) => this.m.apartments.filter((a) => a.floor === lvl && a.status === 'disponibil').length;
    $('#etaje-lista').innerHTML = this.m.floors.map((f) => `<button class="btn btn-contur btn-mic" data-etaj="${f.level}">${esc(f.name)}</button>`).join('');
    $('#comutator').innerHTML = this.m.floors.map((f) => `<button role="tab" data-etaj="${f.level}" aria-label="${esc(f.name)}">${esc(f.short)}</button>`).join('');
    $$('#etaje-lista [data-etaj]').forEach((b) => b.addEventListener('click', () => this.goToFloor(+b.dataset.etaj)));
    $$('#comutator [data-etaj]').forEach((b) => b.addEventListener('click', () => this.selectFloor(+b.dataset.etaj)));
    this.free = free;
  }
  buildLabels() {
    const layer = $('#etichete');
    this.floorLabels = this.m.floors.map((f) => {
      const b = document.createElement('button');
      b.className = 'eticheta-etaj ascuns';
      const n = this.free(f.level);
      b.innerHTML = `<strong>${esc(f.name)}</strong><span>${n === 1 ? '1 disponibil' : `${n} disponibile`}</span>`;
      b.addEventListener('click', () => this.goToFloor(f.level));
      b.addEventListener('pointerenter', () => this.v.setHover(f.level));
      b.addEventListener('pointerleave', () => this.v.setHover(null));
      layer.appendChild(b);
      return b;
    });
    this.aptLabels = this.m.apartments.map((a) => {
      const b = document.createElement('button');
      b.className = 'eticheta-ap ascuns';
      b.style.setProperty('--c', STATUS[a.status]?.color);
      b.textContent = a.id;
      b.setAttribute('aria-label', `Apartamentul ${a.id}, ${a.type}, ${STATUS[a.status]?.label}`);
      b.addEventListener('click', () => this.selectApt(a.id, { open: true }));
      layer.appendChild(b);
      return { el: b, apt: a };
    });
  }

  /* ---------------------------------------------------------- scroll story */
  queue() { if (!this.q) { this.q = requestAnimationFrame(() => { this.q = 0; this.readScroll(); this.apply(); }); } }
  readScroll() {
    const H = innerHeight;
    let stage = 'intro', p = 0;
    for (const s of $$('[data-stage]')) {
      const r = s.getBoundingClientRect();
      if (r.top <= H * 0.5) {
        stage = s.dataset.stage;
        p = clamp(-r.top / Math.max(1, r.height - H), 0, 1);
      }
    }
    if (stage !== this.stage) {
      const was = this.stage;
      this.stage = stage;
      if (this.sheetOpen && !['plan', 'walk', 'table'].includes(stage)) this.closeSheet(true);
      document.body.dataset.etapa = stage;
      if (stage === 'walk' && !this.selApt) this.updateWalkButton();
      void was;
    }
    this.p = p;
  }
  apply(snap = false) {
    const m = this.m, v = this.v, N = this.N;
    const fb = m.footBounds;
    const R = Math.hypot(fb.w, fb.h) / 2;
    const H = m.floorH, topH = m.base + N * H + 2.5;
    const V = (x, y, z) => new THREE.Vector3(x, y, z);
    let st, cam = null;
    const p = this.p;
    const reg = this.region();
    v.setRegion(reg);
    switch (this.stage) {
      case 'intro':
        st = { build: 0, explode: 0, cutLevel: null, hideAbove: null };
        // looking north over the empty plot, the neighbouring blocks stay at the sides of the frame
        cam = { target: V(0, 1.5, 0), az: 0.14 + p * 0.3, el: 0.6 - p * 0.12, R: R * (isPhone() ? 1.75 : 1.5) };
        break;
      case 'build': {
        const u = clamp(p * 1.03, 0, 1);
        st = { build: reduced ? this.stageEnd(u) : u, explode: 0, cutLevel: null, hideAbove: null };
        // smooth camera path, evaluated every frame from the displayed build progress
        v.setCameraPath((uu) => {
          const built = topH * smooth(0.3, 0.72, uu);
          return {
            target: V(0, 0.5 + built * 0.42, 0),
            az: 0.95 - 1.45 * uu + 0.1 * Math.sin(uu * Math.PI * 3),
            el: 0.78 - 0.4 * smooth(0.1, 0.42, uu) + 0.06 * smooth(0.82, 1, uu),
            R: Math.max(R * (1.5 - 0.3 * smooth(0.08, 0.42, uu) + 0.1 * smooth(0.85, 1, uu)), built * 0.95) * (isPhone() ? 0.94 : 1),
          };
        });
        break;
      }
      case 'explode': {
        const e = reduced ? (p > 0.05 ? 1 : 0) : smooth(0, 0.32, p);
        const stackH = topH + N * 4.4 * e;
        st = { build: 1, explode: e, cutLevel: null, hideAbove: null };
        // starts where the construction camera ends (matched move), then turns slowly towards the plan view
        cam = { target: V(0, stackH * 0.48, 0), az: -0.42 + p * 0.4, el: 0.24 + p * 0.06, R: Math.max(R * 0.9, stackH * 0.62) };
        break;
      }
      case 'final':
        st = { build: 1, explode: 0, cutLevel: null, hideAbove: null };
        cam = { target: V(0, topH * 0.34, 0), az: -0.42 + p * 0.55, el: 0.2 + p * 0.05, R: R * (isPhone() ? 1.0 : 1.12) };
        break;
      default: {
        // plan, walk, table: selected floor from above, upper floors and roof lifted away
        st = { build: 1, explode: 0, cutLevel: this.selFloor, hideAbove: this.selFloor };
        const y = m.base + this.selFloor * H + 1;
        cam = { target: V(0, y, 0), az: isPhone() ? 1.42 : 0.12, el: 1.02, R: R * (isPhone() ? 0.74 : this.stage === 'table' ? 1.12 : 0.95) };
        const focus = this.selApt ? this.apt(this.selApt) : this.stage === 'walk' ? this.walkCandidate() : null;
        if (focus && (this.sheetOpen || this.stage === 'walk')) {
          const ab = polyBounds([focus.contour, ...(focus.balcony ? [focus.balcony.poly] : [])]);
          const t = v.aptWorld(focus.floor, { centroid: [ab.cx, ab.cy] });
          cam = { target: t.setY(y), az: isPhone() ? 1.42 : 0.22, el: 0.98, R: Math.hypot(ab.w, ab.h) * 0.68 + 2.2 };
        }
      }
    }
    // jumping over the construction story (skip, anchors) must not fast-forward it
    if (this.stage !== 'build' && Math.abs(v.build.cur - st.build) > 0.15) st.snapBuild = true;
    v.setState(st);
    if (cam) {
      const dist = v.fitDistance(cam.R, reg.x1 - reg.x0, reg.y1 - reg.y0);
      v.setCamera({ target: cam.target, az: cam.az, el: cam.el, dist, ox: (reg.x0 + reg.x1) / 2 - v.w / 2, oy: (reg.y0 + reg.y1) / 2 - v.h / 2 });
    }
    if (snap || reduced) v.snapCamera();
    const planLike = ['plan', 'walk', 'table'].includes(this.stage);
    v.setOverlay(planLike ? this.selFloor : null, this.selApt, this.matches());
    this.labelMode = this.stage === 'explode' && st.explode > 0.6 ? 'floors' : planLike ? 'apts' : null;
    if (this.stage !== 'explode') v.setHover(null);
    this.placeLabels();
  }
  /** reduced motion: show each construction stage complete, without the in-between animation */
  stageEnd(u) {
    const s = this.v.tl.stageAt(u);
    return u <= 0.001 ? 0 : s.b;
  }
  /** free screen area for the model, excluding the story card and the sheet */
  region() {
    const W = this.v.w, H = this.v.h;
    const top = $('.bara').getBoundingClientRect().bottom;
    const r = { x0: 0, y0: top, x1: W, y1: H };
    const obstacles = [];
    const sec = $(`[data-stage="${this.stage}"]`);
    // the big titles sit over the lower part of the picture (with a soft scrim): frame the model above them
    if (this.stage === 'intro') return { x0: 0, y0: top, x1: W, y1: H * (isPhone() ? 0.58 : 0.7) };
    // ending frame: building on the right of the big headline on wide screens, above it on phones
    if (this.stage === 'final') return W < 900 ? { x0: 0, y0: top, x1: W, y1: H * 0.52 } : { x0: W * 0.42, y0: top, x1: W, y1: H };
    const card = sec?.querySelector('.cartus, .panou-tabel');
    if (card) obstacles.push(card.getBoundingClientRect());
    if (this.sheetOpen) {
      if (isPhone()) obstacles.push({ left: 0, right: W, top: H - this.snap * H, bottom: H, width: W, height: this.snap * H });
      else { const sw = Math.min(430, W - 24); obstacles.push({ left: W - 12 - sw, right: W - 12, top: 0, bottom: H, width: sw, height: H }); }
    }
    for (const o of obstacles) {
      if (o.bottom < top + 40 || o.top > H - 40) continue;
      const spansCentre = o.left < W * 0.42 && o.right > W * 0.58;
      if (!spansCentre && o.width < W * 0.62) {
        if (o.left + o.width / 2 < W / 2) r.x0 = Math.max(r.x0, o.right + 12);
        else r.x1 = Math.min(r.x1, o.left - 12);
      } else if (o.top > H * 0.28) r.y1 = Math.min(r.y1, o.top - 8);
      else if (o.bottom < H * 0.72) r.y0 = Math.max(r.y0, o.bottom + 8);
    }
    if (r.x1 - r.x0 < 180 || r.y1 - r.y0 < 140) return { x0: 0, y0: top, x1: W, y1: H };
    return r;
  }
  placeLabels() {
    const v = this.v, m = this.m;
    const fb = m.footBounds;
    const W = v.w, H = v.h;
    const showFloors = this.labelMode === 'floors' && !this.walk?.active;
    this.floorLabels.forEach((el, i) => {
      if (!showFloors) { el.classList.add('ascuns'); return; }
      const pt = v.project(v.planToWorld(i, fb.x1 + 1.2, fb.cy, m.floorH * 0.55));
      el.classList.toggle('ascuns', pt.behind);
      el.classList.toggle('activ', i === this.selFloor);
      const x = clamp(pt.x + 8, 8, W - el.offsetWidth - 8), y = clamp(pt.y - el.offsetHeight / 2, 64, H - el.offsetHeight - 8);
      el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    });
    const showApts = this.labelMode === 'apts' && !this.walk?.active;
    const match = this.matches();
    const cutTop = 2.3;
    for (const { el, apt } of this.aptLabels) {
      if (!showApts || apt.floor !== this.selFloor) { el.classList.add('ascuns'); continue; }
      const pt = v.project(v.planToWorld(apt.floor, apt.centroid[0], apt.centroid[1], cutTop));
      el.classList.toggle('ascuns', pt.behind);
      el.classList.toggle('sel', apt.id === this.selApt);
      el.classList.toggle('stins', !match.has(apt.id));
      el.style.transform = `translate(${(pt.x - el.offsetWidth / 2).toFixed(1)}px, ${(pt.y - el.offsetHeight / 2).toFixed(1)}px)`;
    }
  }

  /* ---------------------------------------------------------- selection */
  goToFloor(level) {
    this.selectFloor(level);
    const sec = $('#s-plan');
    scrollTo({ top: sec.offsetTop + 4, behavior: reduced ? 'auto' : 'smooth' });
  }
  selectFloor(level, { silent = false } = {}) {
    this.selFloor = level;
    $$('#comutator [data-etaj]').forEach((b) => b.setAttribute('aria-selected', String(+b.dataset.etaj === level)));
    const n = this.free(level);
    const total = this.m.apartments.filter((a) => a.floor === level).length;
    $('#plan-titlu').textContent = this.floorName(level);
    const counts = {};
    for (const a of this.m.apartments.filter((x) => x.floor === level)) counts[a.status] = (counts[a.status] ?? 0) + 1;
    $('#legenda').innerHTML = Object.entries(STATUS).map(([k, s]) => `<li><span class="punct" style="background:${s.color}"></span>${s.label} <b>${counts[k] ?? 0}</b></li>`).join('');
    $('#plan-text').textContent = `${total} ${total === 1 ? 'locuință' : 'locuințe'}, ${n} ${n === 1 ? 'disponibilă' : 'disponibile'}. Atinge un apartament ca să-i vezi fișa.`;
    if (this.selApt && this.apt(this.selApt)?.floor !== level) { this.selApt = null; if (this.sheetOpen) this.closeSheet(true); }
    this.updateWalkButton();
    if (!silent) this.apply();
  }
  walkCandidate() {
    return (this.selApt && this.apt(this.selApt)) ||
      this.m.apartments.find((a) => a.floor === this.selFloor && a.status === 'disponibil') ||
      this.m.apartments.find((a) => a.floor === this.selFloor) || this.m.apartments[0];
  }
  updateWalkButton() {
    const a = this.walkCandidate();
    const b = $('#btn-plimbare');
    b.lastChild.textContent = `Intră în apartamentul ${a.id}`;
    $('#plimbare-nota').textContent = `${a.type}, ${this.floorName(a.floor).toLowerCase()}. Poți alege alt apartament din plan sau din tabel.`;
  }
  selectApt(id, { open = false } = {}) {
    const a = this.apt(id);
    if (!a) return;
    if (a.floor !== this.selFloor) this.selectFloor(a.floor, { silent: true });
    this.selApt = id;
    $$('#tabel tbody tr').forEach((tr) => tr.setAttribute('aria-selected', String(tr.dataset.id === id)));
    this.updateWalkButton();
    if (open) this.openSheet(a);
    this.apply();
  }

  /* ---------------------------------------------------------- canvas input */
  bindCanvas() {
    const c = this.v.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    c.addEventListener('pointerup', (e) => {
      if (!down || this.walk.active) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const quick = performance.now() - down.t < 600;
      down = null;
      if (moved > 8 || !quick) return;
      if (this.stage === 'explode') {
        const lvl = this.v.pickFloor(e.clientX, e.clientY);
        if (lvl != null) this.goToFloor(lvl);
      } else if (['plan', 'walk', 'table'].includes(this.stage)) {
        const id = this.v.pickApt(e.clientX, e.clientY, this.selFloor);
        if (id) this.selectApt(id, { open: true });
      }
    });
    let hoverQ = 0;
    c.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse' || this.stage !== 'explode' || this.walk.active || hoverQ) return;
      hoverQ = requestAnimationFrame(() => {
        hoverQ = 0;
        const lvl = this.v.pickFloor(e.clientX, e.clientY);
        this.v.setHover(lvl);
        c.style.cursor = lvl != null ? 'pointer' : '';
      });
    });
    c.addEventListener('pointerleave', () => { if (!this.walk.active) { this.v.setHover(null); c.style.cursor = ''; } });
  }
  onResize() {
    const c = this.v.canvas;
    this.v.resize(c.clientWidth || innerWidth, c.clientHeight || innerHeight);
    if (this.sheetOpen && isPhone()) this.setSnap(this.snap, false);
    this.readScroll();
    this.apply();
  }

  /* ---------------------------------------------------------- sheet */
  bindSheet() {
    const sheet = $('#fisa');
    $('#fisa-inchide').addEventListener('click', () => this.closeSheet());
    $('#fisa-prev').addEventListener('click', () => this.step(-1));
    $('#fisa-next').addEventListener('click', () => this.step(1));
    // Vaul-style drawer on phones: drag the handle/header, snap to half or full, flick down to close
    const grab = [$('#fisa-maner'), $('.fisa-cap', sheet)];
    let drag = null;
    const H = () => innerHeight;
    const sheetH = () => sheet.offsetHeight;
    const yFor = (vis) => sheetH() - vis * H();
    grab.forEach((el) => el.addEventListener('pointerdown', (e) => {
      if (!isPhone() || drag || e.target.closest('button')) return;
      drag = { id: e.pointerId, y0: e.clientY, t0: performance.now(), base: yFor(this.snap), last: e.clientY, lt: performance.now(), vy: 0 };
      el.setPointerCapture(e.pointerId);
      sheet.classList.add('trage');
    }));
    grab.forEach((el) => el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      let y = drag.base + (e.clientY - drag.y0);
      const minY = yFor(0.92);
      if (y < minY) y = minY - Math.pow(minY - y, 0.7); // friction past the top
      sheet.style.transform = `translateY(${y}px)`;
      const now = performance.now();
      drag.vy = (e.clientY - drag.last) / Math.max(1, now - drag.lt);
      drag.last = e.clientY; drag.lt = now;
    }));
    const release = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.y0;
      const tapped = Math.abs(dy) < 5 && performance.now() - drag.t0 < 300;
      const vis = (sheetH() - (drag.base + dy)) / H();
      const vy = drag.vy;
      drag = null;
      sheet.classList.remove('trage');
      sheet.style.transform = '';
      if (tapped) { this.setSnap(this.snap > 0.7 ? 0.52 : 0.92); return; }
      if (vy > 0.45) { if (this.snap > 0.7 && vis > 0.4) this.setSnap(0.52); else this.closeSheet(); return; }
      if (vy < -0.45) { this.setSnap(0.92); return; }
      if (vis < 0.3) { this.closeSheet(); return; }
      this.setSnap(vis > 0.72 ? 0.92 : 0.52);
    };
    grab.forEach((el) => { el.addEventListener('pointerup', release); el.addEventListener('pointercancel', release); });
  }
  setSnap(vis, applyCam = true) {
    this.snap = vis;
    const sheet = $('#fisa');
    sheet.style.setProperty('--snap', `${Math.max(0, sheet.offsetHeight - vis * innerHeight)}px`);
    if (applyCam) this.apply();
  }
  openSheet(a) {
    const sheet = $('#fisa');
    const s = STATUS[a.status];
    const fl = this.floorName(a.floor);
    $('#fisa-titlu').textContent = `Apartamentul ${a.id}`;
    $('#fisa-sub').textContent = `${a.type}, ${fl.charAt(0).toLowerCase() + fl.slice(1)}`;
    const st = $('#fisa-stare'); st.dataset.s = a.status; st.textContent = s.label;
    const sold = a.status === 'vandut';
    $('#fisa-pret').textContent = sold ? 'Vândut' : a.price ? money.format(a.price) : 'Preț la cerere';
    $('#fisa-pretm2').textContent = !sold && a.price ? `${money.format(Math.round(a.price / a.usable))} / m² util${this.m.project.notaPret?.includes('fără TVA') ? ', fără TVA' : ''}` : 'Îți putem propune o locuință asemănătoare.';
    const fields = [
      ['Suprafață utilă', `${fmtArea(a.usable)} m²`],
      ['Camere', a.nRooms === 1 ? '1 (garsonieră)' : String(a.nRooms)],
      [a.balcony?.label ?? 'Balcon', a.balcony ? `${fmtArea(a.balcony.area)} m²` : 'nu are'],
      ['Orientare', a.orientation],
      ['Etaj', fl],
      ['Plan', a.plan ? `tip ${a.plan}` : '—'],
    ];
    this.fillRenders(a);
    $('#fisa-campuri').innerHTML = fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    $('#fisa-plan').innerHTML = planSVG(this.m, this.v.floors[a.floor].layout, a);
    const rows = a.rooms.map((r) => `<tr><td>${esc(r.nume)}</td><td>${fmtArea(r.area)} m²</td></tr>`).join('');
    $('#fisa-camere').innerHTML = `<tbody>${rows}<tr class="total"><td>Total util</td><td>${fmtArea(a.usable)} m²</td></tr></tbody>`;
    $('.fisa-actiuni [data-oferta]', sheet).lastChild.textContent = sold ? 'Cere o ofertă similară' : 'Cere ofertă';
    const list = this.m.apartments;
    const i = list.indexOf(a);
    $('#fisa-pozitie').textContent = `${i + 1} din ${list.length}`;
    $('#fisa-prev').disabled = i === 0;
    $('#fisa-next').disabled = i === list.length - 1;
    $('#fisa-corp').scrollTop = 0;
    const wasOpen = this.sheetOpen;
    this.sheetOpen = true;
    sheet.setAttribute('aria-hidden', 'false');
    if (isPhone()) this.setSnap(wasOpen ? this.snap : 0.52, false);
    sheet.classList.add('deschisa');
    if (!wasOpen) setTimeout(() => sheet.focus({ preventScroll: true }), 50);
  }
  closeSheet(silent = false) {
    const sheet = $('#fisa');
    this.sheetOpen = false;
    sheet.classList.remove('deschisa');
    sheet.setAttribute('aria-hidden', 'true');
    if (!silent) this.apply();
  }
  step(d) {
    const list = this.m.apartments;
    const i = list.findIndex((a) => a.id === this.selApt);
    const next = list[clamp(i + d, 0, list.length - 1)];
    if (next) this.selectApt(next.id, { open: true });
  }

  /* ------------------------------------------------- renders (gallery) */
  // Photoreal images of the apartment, made by render/randeaza.py from the same bloc.json
  // (field "randari" on the apartment). No renders: the section stays hidden.
  fillRenders(a) {
    const list = a.renders ?? [];
    const sec = $('#fisa-randari');
    sec.hidden = !list.length;
    this.renders = list;
    $('#randari-numar').textContent = list.length ? String(list.length) : '';
    $('#randari-lista').innerHTML = list.map((r, k) => `
      <li><button type="button" class="randare" data-k="${k}" aria-label="Mărește randarea: ${esc(r.title)}">
        <img src="${esc(r.thumb)}" alt="${esc(r.title)}" width="640" height="400" loading="lazy" decoding="async">
      </button></li>`).join('');
    $('#randari-lista').scrollLeft = 0;
  }
  bindRenders() {
    const dlg = $('#vizor');
    $('#randari-lista').addEventListener('click', (e) => {
      const b = e.target.closest('.randare');
      if (b) this.showRender(+b.dataset.k);
    });
    $('#vizor-prev').addEventListener('click', () => this.showRender(this.renderIdx - 1));
    $('#vizor-next').addEventListener('click', () => this.showRender(this.renderIdx + 1));
    $('#vizor-inchide').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft') this.showRender(this.renderIdx - 1);
      if (e.key === 'ArrowRight') this.showRender(this.renderIdx + 1);
    });
    dlg.addEventListener('close', () => {
      const b = $(`#randari-lista .randare[data-k="${this.renderIdx}"]`);
      if (b) b.focus({ preventScroll: true });
    });
  }
  showRender(k) {
    const list = this.renders ?? [];
    if (!list.length) return;
    this.renderIdx = (k + list.length) % list.length;
    const r = list[this.renderIdx];
    const img = $('#vizor-img');
    img.src = r.src;
    img.alt = r.title;
    $('#vizor-titlu').textContent = r.title;
    $('#vizor-pozitie').textContent = `${this.renderIdx + 1} / ${list.length}`;
    const many = list.length > 1;
    $('#vizor-prev').hidden = !many;
    $('#vizor-next').hidden = !many;
    const dlg = $('#vizor');
    if (!dlg.open) dlg.showModal();
  }

  /* ---------------------------------------------------------- offer form */
  bindOffer() {
    const dlg = $('#dialog-oferta'), form = $('#form-oferta');
    $$('[data-oferta]').forEach((b) => b.addEventListener('click', () => {
      const a = this.selApt && this.sheetOpen ? this.apt(this.selApt) : null;
      $('#oferta-sub').textContent = a ? `Pentru apartamentul ${a.id}, ${this.floorName(a.floor).toLowerCase()}.` : `Pentru ${this.m.project.nume}.`;
      $('#oferta-mesaj').value = a ? `Bună ziua, aș dori o ofertă pentru apartamentul ${a.id} (${a.type.toLowerCase()}).` : '';
      $('#oferta-eroare').hidden = true;
      form.querySelectorAll('[aria-invalid]').forEach((el) => el.removeAttribute('aria-invalid'));
      this.offerApt = a;
      dlg.showModal();
    }));
    $('#oferta-inchide').addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    form.addEventListener('submit', (e) => {
      // Demo only: there is no backend. Nothing is sent anywhere; we only validate and confirm on screen.
      e.preventDefault();
      const f = new FormData(form);
      const bad = [];
      if (!String(f.get('nume') ?? '').trim()) bad.push('nume');
      if (String(f.get('telefon') ?? '').replace(/\D/g, '').length < 9) bad.push('telefon');
      const email = String(f.get('email') ?? '').trim();
      if (email && !/^\S+@\S+\.\S+$/.test(email)) bad.push('email');
      if (!f.get('acord')) bad.push('acord');
      form.querySelectorAll('input').forEach((el) => el.toggleAttribute('aria-invalid', bad.includes(el.name)));
      if (bad.length) {
        const msg = { nume: 'numele', telefon: 'un număr de telefon valid', email: 'o adresă de e-mail validă', acord: 'bifa de acord' };
        const err = $('#oferta-eroare');
        err.textContent = `Mai lipsește ${bad.map((b) => msg[b]).join(', ')}.`;
        err.hidden = false;
        form.querySelector(`[name="${bad[0]}"]`)?.focus();
        return;
      }
      dlg.close();
      form.reset();
      const a = this.offerApt;
      toast(a ? `Cerere înregistrată pentru apartamentul ${a.id}` : 'Cerere înregistrată', 'Demo: nimic nu a plecat din browser. Într-un proiect real, aici ajunge la echipa de vânzări.');
    });
  }

  /* ---------------------------------------------------------- availability table */
  buildFilters() {
    const nRooms = [...new Set(this.m.apartments.map((a) => a.nRooms))].sort();
    const groups = [
      { key: 'rooms', name: 'Camere', opts: [['toate', 'Toate'], ...nRooms.map((n) => [String(n), n === 1 ? 'Garsonieră' : `${n} camere`])] },
      { key: 'floor', name: 'Etaj', opts: [['toate', 'Toate'], ...this.m.floors.map((f) => [String(f.level), f.short === 'P' ? 'Parter' : `Etajul ${f.short}`])] },
      { key: 'status', name: 'Stare', opts: [['toate', 'Toate'], ...Object.entries(STATUS).map(([k, s]) => [k, s.label])] },
    ];
    $('#filtre').innerHTML = groups.map((g) => `<div class="filtru" role="group" aria-label="${g.name}"><span class="filtru-nume">${g.name}</span>${g.opts.map(([v, l]) => `<button class="cip" data-f="${g.key}" data-v="${v}" aria-pressed="${v === 'toate'}">${esc(l)}</button>`).join('')}</div>`).join('');
    $$('#filtre .cip').forEach((b) => b.addEventListener('click', () => {
      this.filters[b.dataset.f] = b.dataset.v;
      $$(`#filtre .cip[data-f="${b.dataset.f}"]`).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (b.dataset.f === 'floor' && b.dataset.v !== 'toate') this.selectFloor(+b.dataset.v, { silent: true });
      this.renderTable();
      this.apply();
    }));
    $('#reset-filtre').addEventListener('click', () => {
      this.filters = { rooms: 'toate', floor: 'toate', status: 'toate' };
      $$('#filtre .cip').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.v === 'toate')));
      this.renderTable(); this.apply();
    });
  }
  matches() {
    const f = this.filters;
    return new Set(this.m.apartments.filter((a) =>
      (f.rooms === 'toate' || String(a.nRooms) === f.rooms) &&
      (f.floor === 'toate' || String(a.floor) === f.floor) &&
      (f.status === 'toate' || a.status === f.status)).map((a) => a.id));
  }
  renderTable() {
    const ok = this.matches();
    const list = this.m.apartments.filter((a) => ok.has(a.id));
    const avail = list.filter((a) => a.status === 'disponibil').length;
    $('#tabel-sumar').textContent = `${list.length} ${list.length === 1 ? 'locuință' : 'locuințe'}, ${avail} ${avail === 1 ? 'disponibilă' : 'disponibile'}`;
    $('#tabel-gol').hidden = list.length > 0;
    $('#tabel tbody').innerHTML = list.map((a) => `
      <tr data-id="${esc(a.id)}" tabindex="0" aria-selected="${a.id === this.selApt}">
        <td>${esc(a.id)}</td><td>${esc(this.floorShort(a.floor))}</td><td>${esc(a.type)}</td>
        <td class="num">${fmtArea(a.usable)} m²</td>
        <td class="num ascuns-mic">${a.balcony ? `${fmtArea(a.balcony.area)} m²` : '—'}</td>
        <td class="ascuns-mic">${esc(a.orientation)}</td>
        <td class="num">${a.status === 'vandut' ? '—' : a.price ? money.format(a.price) : 'la cerere'}</td>
        <td><span class="stare" data-s="${a.status}">${STATUS[a.status]?.label}</span></td>
      </tr>`).join('');
    $$('#tabel tbody tr').forEach((tr) => {
      const go = () => {
        const id = tr.dataset.id;
        if (isPhone()) {
          // on phones the table covers the model: jump back to the plan view first
          scrollTo({ top: $('#s-plan').offsetTop + 4, behavior: reduced ? 'auto' : 'smooth' });
          setTimeout(() => this.selectApt(id, { open: true }), reduced ? 0 : 450);
        } else this.selectApt(id, { open: true });
      };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
  }

  /* ---------------------------------------------------------- walk */
  hud() {
    const hud = $('#hud');
    const hint = $('#hud-indiciu');
    const app = this;
    let t = 0;
    $('#hud-iesi').addEventListener('click', () => this.walk.exit());
    if (coarse) hud.classList.add('atingere');
    return {
      show(a) {
        document.body.classList.add('plimbare');
        document.documentElement.style.overflow = 'hidden';
        hud.hidden = false;
        $('#hud-titlu').textContent = `Apartamentul ${a.id}, ${a.type.toLowerCase()}`;
        hint.textContent = coarse ? 'Trage pe ecran ca să privești. Joystick-ul din stânga te mută.' : 'Click în imagine ca să privești cu mouse-ul. W A S D sau săgețile pentru mers, Esc ca să ieși.';
        hint.style.opacity = '1';
        clearTimeout(t);
        t = setTimeout(() => { hint.style.opacity = '0'; }, 7000);
      },
      hide() {
        document.body.classList.remove('plimbare');
        document.documentElement.style.overflow = '';
        hud.hidden = true;
        app.apply(true);
      },
      locked(on) {
        if (!coarse) { hint.textContent = on ? 'W A S D pentru mers. Esc eliberează mouse-ul, apoi Ieși.' : 'Click în imagine ca să privești cu mouse-ul. W A S D sau săgețile pentru mers, Esc ca să ieși.'; hint.style.opacity = '1'; }
      },
    };
  }
  enterWalk(id) {
    const a = (id && this.apt(id)) || this.walkCandidate();
    if (this.sheetOpen) this.closeSheet(true);
    this.walk.enter(a);
  }
}

/* ---------------------------------------------------------- toasts */
const toasts = [];
function toast(title, desc) {
  const box = $('#toasturi');
  const el = document.createElement('div');
  el.className = 'toast';
  el.setAttribute('role', 'status');
  el.innerHTML = `${icon('check', 20)}<strong>${esc(title)}</strong><span>${esc(desc)}</span>`;
  const dir = isPhone() ? 1 : -1; // phones: stack from the top so the sheet buttons stay free
  el.style.transform = `translateY(${-dir * 110}%)`; el.style.opacity = '0';
  box.appendChild(el);
  toasts.unshift(el);
  const layout = () => toasts.forEach((t, i) => {
    t.style.zIndex = String(10 - i);
    t.style.transform = `translateY(${dir * i * 12}px) scale(${1 - i * 0.05})`;
    t.style.opacity = i > 2 ? '0' : '1';
  });
  requestAnimationFrame(() => requestAnimationFrame(layout));
  let left = 5200, started = performance.now(), timer;
  const arm = () => { started = performance.now(); timer = setTimeout(remove, left); };
  const remove = () => {
    const i = toasts.indexOf(el);
    if (i >= 0) toasts.splice(i, 1);
    el.style.transform = `translateY(${-dir * 110}%)`; el.style.opacity = '0';
    setTimeout(() => el.remove(), 420);
    layout();
  };
  el.addEventListener('pointerenter', () => { clearTimeout(timer); left -= performance.now() - started; });
  el.addEventListener('pointerleave', arm);
  arm();
}

boot();
