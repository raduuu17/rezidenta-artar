// app.js — scroll story, apartment sheet, offer form, availability table.
// Everything shown is read from data/bloc.json (see README.md).
import * as THREE from 'three';
import { normalize, STATUS, polyBounds } from './layout.js';
import { Viewer, easeSine, easeInOut } from './scene.js';
import { Walk } from './walk.js';
import { planSVG, fmtArea } from './plan2d.js';
import { icon, hydrateIcons } from './icons.js';
import { initEditorial, fillEditorial, sees3D } from './editorial.js';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(pointer: coarse)').matches;
const money = new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'EUR', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });
const isPhone = () => innerWidth < 760;
const params = new URLSearchParams(location.search);
const DEBUG = params.get('debug') === '1'; // ?debug=1: small performance overlay (fps, resolution, draw calls ...)
// Phone mode (touch screens or windows under 760 px; ?telefon=1 forces it, ?telefon=0 turns it off; decided by the
// inline script in index.html before the first paint). Nothing 3D is tied to the scroll there: the canvas is an
// in-flow block, tabs / chips / floor buttons start timed animations, the page scrolls natively like any page.
const TEL = document.documentElement.classList.contains('tel');
const BUILD_SECONDS = 7; // phone: the whole construction plays in about 7 s, the first time the stage comes into view
const STAGE_FRACTION = 0.68; // phone: stage height as a share of 100svh (fixed in px once)
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

async function boot() {
  // phone mode: canvas and labels move into the in-flow stage before WebGL starts (no layout change afterwards)
  if (TEL) $('#scena-bloc').append($('#scena'), $('#etichete'));
  hydrateIcons();
  initEditorial(); // hero photograph and title first: nothing here waits for data or WebGL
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
  fillEditorial(model);
  // building the 3D model blocks the main thread for a moment: do it after the page (hero image) has loaded,
  // unless the visitor arrived directly in a 3D section
  if (!sees3D() && !/^#s-(constructie|etaje|plan|plimbare|disponibilitate)/.test(location.hash)) {
    await new Promise((r) => (document.readyState === 'complete' ? r() : addEventListener('load', r, { once: true })));
    await new Promise((r) => setTimeout(r, 120));
  }
  let viewer;
  try {
    viewer = new Viewer($('#scena'), model, { reducedMotion: reduced, mobile: coarse || innerWidth < 760, touch: coarse, timed: TEL });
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
    // Touch devices (iOS Safari above all): the address bar hides and shows while scrolling, which changes
    // innerHeight and fires "resize". The story math uses a stable viewport height instead (100svh, the same unit
    // as the sticky panels), section offsets are cached, and height-only resizes are ignored.
    this.touch = coarse;
    this.vp = { w: innerWidth, h: innerHeight, storyH: innerHeight, svh: innerHeight, lvh: innerHeight };
    this.secs = null;
    this.resizeStats = { handled: 0, ignored: 0 };
    this.lastScrollT = 0;
    this.lastY = null;
    this.labelSize = new WeakMap();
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
    addEventListener('resize', () => this.onResizeEvent());
    if (TEL) this.initTel();
    else {
      addEventListener('scroll', () => { this.lastScrollT = performance.now(); if (!this.touch) this.queue(); }, { passive: true });
      // touch: no separate rAF for the scroll; the render loop reads scrollY at the start of each frame (one frame, no lag)
      if (this.touch) this.v.beforeUpdate = () => this.pollScroll();
      // section offsets are cached; anything that changes a section's size (table filters, fonts) drops the cache
      const ro = new ResizeObserver(() => { this.secs = null; this.scrollStale = true; });
      $$('[data-stage]').forEach((s) => ro.observe(s));
    }
    document.fonts?.ready.then(() => { this.labelSize = new WeakMap(); });
    addEventListener('keydown', (e) => { if (e.key === 'Escape' && this.sheetOpen && !this.walk.active && !$('#dialog-oferta').open && !$('#vizor').open) this.closeSheet(); });
    this.v.onFrame = () => { this.placeLabels(); this.updateStageUI(); };
    if (!TEL) {
      // the canvas is hidden and not drawn while only editorial sections are on screen
      this.v.paused = !sees3D();
      addEventListener('vede3d', (e) => { this.v.paused = !e.detail; if (e.detail) { this.v.dirty = true; this.queue(); } });
    }
    this.bindStory();
    this.realResize();
    this.resizeStats.handled = 0;
    this.selectFloor(this.selFloor, { silent: true });
    if (TEL) {
      // the model waits at the start of the construction until the stage comes into view
      this.v.setState({ build: 0, snapBuild: true });
      this.telHash();
    } else this.readScroll();
    this.apply(true);
    this.v.snapCamera();
    if (DEBUG) this.debugOverlay();
    // compile every shader variant while the visitor reads the first sections, then start drawing
    this.v.warmUp().finally(() => {
      this.v.start();
      this.ready = true;
      if (TEL) this.maybeAutoplay();
      requestAnimationFrame(() => requestAnimationFrame(() => { $('#incarcare').classList.add('gata'); document.body.classList.add('model-gata'); }));
    });
  }

  /* ---------------------------------------------------------- phone mode: the in-flow 3D stage */
  initTel() {
    this.stage = 'build';
    this.played = false;
    document.body.dataset.etapa = 'build';
    // the cards of the hidden scroll sections become the panels under the stage (same elements, same ids)
    $('#panou-build').append($('#s-constructie .cartus-etapa'));
    $('#panou-explode').append($('#s-etaje .cartus'));
    const plan = $('#s-plan .cartus-plan');
    plan.append($('#btn-plimbare'), $('#plimbare-nota'));
    $('#panou-plan').append(plan);
    // construction: replay + one chip per stage
    const rand = $('#panou-build .progres-rand');
    rand.insertAdjacentHTML('beforeend', `<button type="button" class="btn-reia" id="btn-reia">${icon('reload', 16)}Reia construcția</button>`);
    $('#btn-reia').addEventListener('click', () => this.playAll());
    const chips = document.createElement('div');
    chips.className = 'etape-cipuri';
    chips.setAttribute('role', 'group');
    chips.setAttribute('aria-label', 'Etapele construcției');
    chips.innerHTML = this.stages.map((s, i) => `<button type="button" class="cip" data-etapa="${i}">${i + 1}. ${esc(s.nume)}</button>`).join('');
    $('#panou-build .cartus-etapa').append(chips);
    this.chipEls = $$('.cip', chips);
    this.chipEls.forEach((b) => b.addEventListener('click', () => this.playStage(+b.dataset.etapa)));
    $$('.scena-file [data-mod]').forEach((b) => b.addEventListener('click', () => this.setMode(b.dataset.mod)));
    // the copy before the stage no longer says "scroll"
    const lead = $('#s-locuinte .ed-trecere .ed-lead');
    if (lead) lead.textContent = 'Mai jos, blocul se ridică în fața ta, în ordinea reală de pe șantier: de la gardul de împrejmuire la acoperișul verde.';
    // draw only while the stage is on screen; the construction plays by itself the first time it is really seen
    const bloc = $('#scena-bloc');
    this.stageOn = false; this.stageSeen = false;
    new IntersectionObserver(([e]) => {
      this.stageOn = e.isIntersecting;
      this.v.paused = !this.stageOn && !this.walk.active;
      // back on screen: the canvas still shows its last picture; draw only if something changed meanwhile
      if (this.stageOn && this.v.dirty) this.v.wake();
    }).observe(bloc);
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { this.stageSeen = true; this.maybeAutoplay(); }
    }, { threshold: 0.4 }).observe(bloc);
    this.v.paused = true;
  }
  /** opened with #s-etaje, #s-plan ... in the address: the matching tab, then the stage */
  telHash() {
    const mod = this.telModeFor(location.hash);
    if (!mod) return;
    this.setMode(mod, { silent: true });
    requestAnimationFrame(() => this.showStage('instant'));
  }
  telModeFor(hash) {
    return { '#s-constructie': 'build', '#s-etaje': 'explode', '#s-plan': 'plan', '#s-plimbare': 'plan' }[hash] ?? null;
  }
  /** scrolls the page so the stage sits under the top bar (tabs first, or the canvas itself) */
  showStage(behavior = reduced ? 'instant' : 'smooth', what = 'tabs') {
    const el = what === 'canvas' ? $('#scena-bloc') : $('#s-scena');
    const y = Math.max(0, Math.round(el.getBoundingClientRect().top + scrollY - $('.bara').offsetHeight));
    if (Math.abs(y - scrollY) > 2) scrollTo({ top: y, behavior });
  }
  setMode(mod, { silent = false } = {}) {
    if (mod === this.stage) return;
    this.stage = mod;
    document.body.dataset.etapa = mod;
    $$('.scena-file [data-mod]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mod === mod)));
    $$('.scena-panou').forEach((p) => { p.hidden = p.dataset.panou !== mod; });
    if (mod !== 'build') this.played = true; // left the construction before it played: no surprise replay later
    if (this.sheetOpen && mod !== 'plan') this.closeSheet(true);
    this.v.resetOrbit();
    if (!silent) this.apply();
  }
  maybeAutoplay() {
    if (!TEL || this.played || !this.ready || !this.stageSeen || this.stage !== 'build') return;
    this.played = true;
    this.playAll();
  }
  /** the whole construction, time-based, eased */
  playAll() {
    this.played = true;
    if (this.stage !== 'build') this.setMode('build');
    this.v.setState({ build: 0, snapBuild: true });
    this.v.playBuild([{ to: 1, sec: BUILD_SECONDS, ease: easeSine }]);
  }
  /** chip: play stage i to its end (going back: first rewind quickly to its start) */
  playStage(i) {
    const s = this.stages[i], v = this.v;
    this.played = true;
    const cur = v.build.cur;
    const crossed = (a, b) => this.stages.filter((x) => x.b > Math.min(a, b) + 1e-6 && x.a < Math.max(a, b) - 1e-6).length;
    if (cur >= s.b - 1e-4) {
      // already past this stage: rewind to its start, then play it
      v.playBuild([{ to: s.a, sec: Math.min(1.2, 0.35 + 0.12 * crossed(cur, s.a)), ease: easeInOut }, { to: s.b, sec: 1.3, ease: easeInOut }]);
    } else {
      v.playBuild([{ to: s.b, sec: Math.min(2.4, 0.9 + 0.22 * Math.max(0, crossed(cur, s.b) - 1)), ease: easeInOut }]);
    }
  }
  /** phone: the stage's height in px, from 100svh, fixed (the address bar never changes it) */
  telStageSize() {
    const { svh, lvh } = this.measureVh();
    this.vp.svh = svh; this.vp.lvh = lvh; this.vp.storyH = svh;
    const bloc = $('#scena-bloc');
    const h = Math.round(clamp(svh * STAGE_FRACTION, 300, 680));
    bloc.style.height = `${h}px`;
    return { w: bloc.clientWidth || innerWidth, h };
  }
  /** phone walk-through: the canvas covers the screen while it lasts, then goes back into the stage */
  telWalkSize(on) {
    if (on) { const { lvh } = this.measureVh(); this.v.canvas.style.height = `${lvh}px`; this.v.resize(innerWidth, lvh); this.v.paused = false; }
    else { this.v.canvas.style.height = ''; const s = this.telStageSize(); this.v.resize(s.w, s.h); this.v.paused = !this.stageOn; }
  }

  /* ---------------------------------------------------------- content */
  fillTexts() {
    const p = this.m.project;
    $$('[data-proiect]').forEach((el) => { const v = p[el.dataset.proiect]; if (v && !el.dataset.gata) el.textContent = v; });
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
    const ci = $('#campuri-intro');
    if (ci) ci.innerHTML = fields.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
    // (the hero title reveal lives in editorial.js: it must not wait for the 3D model)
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
      if (el && el.p !== f) { el.style.transform = `scaleX(${f})`; el.p = f; } // transform only: no layout, no inherited custom property
    });
    // (phone: a stage played to its end by its chip keeps its own name, the end point belongs to it)
    const idx = u >= 0.9999 ? this.stages.length - 1 : TEL ? Math.max(0, this.stages.findIndex((s) => u <= s.b + 1e-7)) : info.stage.index;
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
    if (this.chipEls) {
      // phone: highlight the stage's chip and bring it into the chip row (horizontally only, never the page)
      this.chipEls.forEach((c, i) => { if (i === idx) c.setAttribute('aria-current', 'step'); else c.removeAttribute('aria-current'); });
      const c = this.chipEls[idx], row = c.parentElement;
      const left = c.offsetLeft - (row.clientWidth - c.offsetWidth) / 2;
      if (row.scrollWidth > row.clientWidth) row.scrollTo({ left: Math.max(0, left), behavior: reduced ? 'instant' : 'smooth' });
    }
  }
  /** skip-intro, quality toggle, instant jumps for long distances */
  bindStory() {
    // phone mode: links to the (hidden) 3D scroll sections open the matching tab and bring the stage into view
    const telLink = (hash) => {
      const mod = TEL && this.telModeFor(hash);
      if (!mod) return false;
      this.setMode(mod);
      this.showStage(Math.abs($('#s-scena').getBoundingClientRect().top) > innerHeight * 2.5 || reduced ? 'instant' : 'smooth');
      return true;
    };
    const jump = (id) => {
      if (telLink(`#${id}`)) return;
      const sec = document.getElementById(id);
      if (sec) scrollTo({ top: sec.offsetTop + 4, behavior: 'instant' });
    };
    $$('[data-sari]').forEach((b) => b.addEventListener('click', (e) => { e.preventDefault(); jump(b.dataset.sari); }));
    $$('a[href^="#s-"]').forEach((a) => a.addEventListener('click', (e) => {
      const sec = $(a.getAttribute('href'));
      if (!sec) return;
      e.preventDefault();
      if (telLink(a.getAttribute('href'))) return;
      const top = TEL ? Math.round(sec.getBoundingClientRect().top + scrollY) : sec.offsetTop;
      const far = Math.abs(top - scrollY) > innerHeight * 2.5;
      scrollTo({ top: top + 4, behavior: far || reduced ? 'instant' : 'smooth' });
    }));
    // interior section: "open this apartment" goes to the floor plan and opens its sheet (renders from the real plan)
    $$('[data-ap]').forEach((b) => b.addEventListener('click', () => {
      const a = this.apt(b.dataset.ap);
      if (!a) return;
      this.selectFloor(a.floor, { silent: true });
      if (TEL) { this.setMode('plan', { silent: true }); this.selectApt(a.id, { open: true }); return; }
      scrollTo({ top: $('#s-plan').offsetTop + 4, behavior: 'instant' });
      setTimeout(() => this.selectApt(a.id, { open: true }), reduced ? 0 : 350);
    }));
    const qb = $('#calitate');
    const order = ['auto', 0, 1, 2];
    const label = (i) => (isPhone() ? `Calitate: ${i.mode === 'auto' ? 'auto' : i.name}` : `Calitate: ${i.mode === 'auto' ? `auto (${i.name})` : i.name}`);
    const num = (x) => String(Math.round(x * 100) / 100).replace('.', ',');
    const title = (i) => [
      i.dynamic ? `Rezoluție adaptivă: ${num(i.pr)}× acum (între ${num(i.dynMin)}× și ${num(i.dynMax)}×)` : `Rezoluție: ${num(i.pr)}×`,
      i.shadows === 'la oprire' ? 'umbrele se recalculează când construcția se oprește' : i.shadows === 'live' ? 'umbre în timp real' : 'fără umbre',
      i.avgMs ? `timp median pe cadru: ${i.avgMs} ms` : '',
    ].filter(Boolean).join('; ');
    this.v.onQuality = (i) => { qb.textContent = label(i); qb.title = i.touch ? title(i) : i.avgMs ? `Timp median pe cadru: ${i.avgMs} ms` : ''; };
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
  queue() { if (!this.q) { this.q = requestAnimationFrame(() => { this.q = 0; this.readAndApply(); }); } }
  /** touch: called by the render loop at the start of every frame; does work only when the scroll moved */
  pollScroll() {
    const y = scrollY;
    if (y === this.lastY && !this.scrollStale) return;
    this.lastY = y; this.scrollStale = false;
    this.readAndApply();
  }
  /** inside the editorial sections the 3D state does not depend on the scroll: no work per frame there */
  readAndApply() {
    const was = this.stage;
    this.readScroll();
    if (this.stage === was && (was === 'ed-pre' || was === 'ed-post')) return;
    this.apply();
  }
  /** section offsets in the page, measured once (no getBoundingClientRect per section per frame) */
  sections() {
    if (!this.secs) {
      const y = scrollY;
      this.secs = $$('[data-stage]').map((el) => { const r = el.getBoundingClientRect(); return { stage: el.dataset.stage, top: r.top + y, h: r.height }; });
    }
    return this.secs;
  }
  /** viewport height used by the scroll story: stable 100svh on touch devices (does not move with the address bar) */
  storyH() { return this.touch ? this.vp.storyH : innerHeight; }
  readScroll() {
    const H = this.storyH();
    const y = scrollY;
    let stage = 'intro', p = 0;
    for (const s of this.sections()) {
      const top = s.top - y;
      if (top <= H * 0.5) {
        stage = s.stage;
        p = clamp(-top / Math.max(1, s.h - H), 0, 1);
      }
    }
    if (stage !== this.stage) {
      const was = this.stage;
      this.stage = stage;
      this.v.camSwitch();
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
    // editorial sections after the 3D part: the canvas is hidden there, the 3D state stays as it was
    if (this.stage === 'ed-post') { this.labelMode = null; v.setHover(null); this.placeLabels(); return; }
    // editorial sections before it: the model waits at the start of the construction, ready to be revealed
    const stageKey = this.stage === 'ed-pre' || this.stage === 'intro' ? 'build' : this.stage;
    let p = stageKey === this.stage ? this.p : 0;
    const reg = this.region();
    v.setRegion(reg);
    switch (stageKey) {
      case 'build': {
        const u = clamp(p * 1.03, 0, 1);
        // reduced motion: each stage appears complete
        st = { build: reduced ? this.stageEnd(u) : u, explode: 0, cutLevel: null, hideAbove: null };
        if (TEL) delete st.build; // phone: the build is played by time (playAll / playStage), not set from here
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
        if (TEL) p = 0.5; // phone: the fully opened stack, seen from the middle of the desktop camera move
        const e = TEL ? 1 : reduced ? (p > 0.05 ? 1 : 0) : smooth(0, 0.32, p);
        const stackH = topH + N * 4.4 * e;
        st = { build: 1, explode: e, cutLevel: null, hideAbove: null };
        // starts where the construction camera ends (matched move), then turns slowly towards the plan view
        cam = { target: V(0, stackH * 0.48, 0), az: -0.42 + p * 0.4, el: 0.24 + p * 0.06, R: Math.max(R * 0.9, stackH * 0.62) };
        break;
      }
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
    // (phone: leaving an unfinished construction for the floors finishes it in a short timed move instead)
    if (!TEL && (stageKey !== 'build' || this.stage !== 'build')) { if (Math.abs(v.build.cur - st.build) > 0.15) st.snapBuild = true; }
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
    if (TEL) {
      // phone: the whole stage, except what the open sheet covers. With a sheet open the stage is scrolled so the
      // canvas starts right under the top bar (openSheet), so this does not depend on the current scroll position.
      // (open floors: the stack sits a little to the left, so the floor labels on its right cover less of it)
      if (!this.sheetOpen) return { x0: 0, y0: 0, x1: this.stage === 'explode' && W < 700 ? Math.round(W * 0.84) : W, y1: H };
      if (isPhone()) return { x0: 0, y0: 0, x1: W, y1: clamp(Math.round(innerHeight * (1 - this.snap) - $('.bara').offsetHeight - 8), Math.min(H, 160), H) };
      const sw = Math.min(430, W - 24);
      return { x0: 0, y0: 0, x1: Math.max(W * 0.4, W - sw - 24), y1: H };
    }
    const top = $('.bara').getBoundingClientRect().bottom;
    const r = { x0: 0, y0: top, x1: W, y1: H };
    const obstacles = [];
    const pre = this.stage === 'ed-pre' || this.stage === 'intro';
    const sec = $(`[data-stage="${pre ? 'build' : this.stage}"]`);
    const card = sec?.querySelector('.cartus, .panou-tabel');
    if (card) {
      const c = card.getBoundingClientRect();
      // before the construction section arrives, frame the model as it will be once its card is pinned
      const dy = pre ? sec.getBoundingClientRect().top : 0;
      obstacles.push({ left: c.left, right: c.right, width: c.width, height: c.height, top: c.top - dy, bottom: c.bottom - dy });
    }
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
    // label sizes are measured once (reading offsetWidth after writing transforms would force a layout per label)
    const size = (el) => { let s = this.labelSize.get(el); if (!s) { s = [el.offsetWidth, el.offsetHeight]; this.labelSize.set(el, s); } return s; };
    this.floorLabels.forEach((el, i) => {
      if (!showFloors) { el.classList.add('ascuns'); return; }
      const pt = v.project(v.planToWorld(i, fb.x1 + 1.2, fb.cy, m.floorH * 0.55));
      el.classList.toggle('ascuns', pt.behind);
      el.classList.toggle('activ', i === this.selFloor);
      const [ew, eh] = size(el);
      const x = clamp(pt.x + 8, 8, W - ew - 8), y = clamp(pt.y - eh / 2, TEL ? 8 : 64, H - eh - 8);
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
      const [ew, eh] = size(el);
      const lx = pt.x - ew / 2, ly = pt.y - eh / 2;
      // phone: a label that would stick out of the stage is not shown (the layer is clipped to the stage anyway)
      if (TEL && (lx < 2 || ly < 2 || lx + ew > W - 2 || ly + eh > H - 2)) { el.classList.add('ascuns'); continue; }
      el.style.transform = `translate(${lx.toFixed(1)}px, ${ly.toFixed(1)}px)`;
    }
  }

  /* ---------------------------------------------------------- selection */
  goToFloor(level) {
    if (TEL) { this.selectFloor(level, { silent: true }); if (this.stage === 'plan') this.apply(); else this.setMode('plan'); return; }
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
    if (TEL && this.stage !== 'plan') this.setMode('plan', { silent: true });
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
    if (TEL) this.bindOrbit(c);
  }
  /**
   * Phone: a horizontal drag turns the building, two fingers zoom. Vertical swipes are left to the browser
   * (touch-action: pan-y on the canvas), so they scroll the page; the browser then cancels the pointer.
   */
  bindOrbit(c) {
    const ptrs = new Map();
    let pinch = null;
    const gap = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    c.addEventListener('pointerdown', (e) => {
      if (this.walk.active) return;
      ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY, orbit: false });
      if (ptrs.size === 2) pinch = { d0: Math.max(20, gap()), z0: this.v.userGoal.zoom };
    });
    c.addEventListener('pointermove', (e) => {
      const p = ptrs.get(e.pointerId);
      if (!p || this.walk.active) return;
      const dx = e.clientX - p.x;
      p.x = e.clientX; p.y = e.clientY;
      if (ptrs.size >= 2 && pinch) { this.v.zoomTo(pinch.z0 * (pinch.d0 / Math.max(20, gap()))); return; }
      if (!p.orbit && Math.abs(e.clientX - p.x0) > 6 && Math.abs(e.clientX - p.x0) > Math.abs(e.clientY - p.y0)) p.orbit = true;
      if (p.orbit) this.v.orbitBy(-dx * 0.0085);
    });
    const end = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; };
    c.addEventListener('pointerup', end);
    c.addEventListener('pointercancel', end);
  }
  /**
   * Desktop: every resize is real. Touch: a width change (rotation, split view) is handled at once; a height-only
   * change is the address bar (or a keyboard): ignored when it stays between 100svh and 100lvh or is under 150 px,
   * otherwise handled once the scrolling has stopped.
   */
  onResizeEvent() {
    // phone mode: the stage has a fixed px height; only a width change (rotation, split view) resizes it
    if (TEL) { if (innerWidth !== this.vp.w) this.realResize(); else this.resizeStats.ignored++; return; }
    if (!this.touch) { this.realResize(); return; }
    if (innerWidth !== this.vp.w) { clearTimeout(this.resizeT); this.realResize(); return; }
    const h = innerHeight;
    const toolbar = h >= this.vp.svh - 2 && h <= this.vp.lvh + 2;
    if (toolbar || Math.abs(h - this.vp.h) < 150) { this.resizeStats.ignored++; return; }
    clearTimeout(this.resizeT);
    const later = () => {
      if (performance.now() - this.lastScrollT < 250) this.resizeT = setTimeout(later, 150);
      else this.realResize();
    };
    this.resizeT = setTimeout(later, 150);
  }
  /** 100svh / 100lvh in px (iOS 15.4+, Chrome 108+; older browsers: innerHeight) */
  measureVh() {
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;left:0;top:0;width:1px;visibility:hidden;pointer-events:none;height:100vh;height:100svh';
    document.body.appendChild(probe);
    const svh = probe.offsetHeight;
    probe.style.height = '100vh'; probe.style.height = '100lvh';
    const lvh = probe.offsetHeight;
    probe.remove();
    return { svh: svh || innerHeight, lvh: Math.max(lvh || innerHeight, svh || 0) };
  }
  realResize() {
    this.resizeStats.handled++;
    this.vp.w = innerWidth; this.vp.h = innerHeight;
    const c = this.v.canvas;
    if (TEL) {
      this.labelSize = new WeakMap();
      if (this.walk?.active) this.telWalkSize(true);
      else { const s = this.telStageSize(); this.v.resize(s.w, s.h); }
      if (this.sheetOpen && isPhone()) this.setSnap(this.snap, false);
      this.apply();
      return;
    }
    if (this.touch) {
      const { svh, lvh } = this.measureVh();
      this.vp.svh = svh; this.vp.lvh = lvh; this.vp.storyH = svh;
      // pin the canvas to the large viewport in px: whatever the toolbar does, the drawing buffer keeps its size
      c.style.height = `${lvh}px`;
    }
    this.secs = null;
    this.labelSize = new WeakMap();
    this.v.resize(c.clientWidth || innerWidth, c.clientHeight || innerHeight);
    if (this.sheetOpen && isPhone()) this.setSnap(this.snap, false);
    this.readScroll();
    this.apply();
  }

  /* ---------------------------------------------------------- ?debug=1 */
  // A small overlay for measuring on a real phone. It exists only with ?debug=1 in the address.
  debugOverlay() {
    const el = document.createElement('div');
    el.id = 'depanare';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = 'position:fixed;left:6px;top:calc(var(--bar-h) + 6px);z-index:90;pointer-events:none;margin:0;' +
      'font:11px/1.4 ui-monospace,Menlo,Consolas,monospace;background:rgba(27,33,36,.84);color:#eef1ef;padding:6px 8px;border-radius:6px;white-space:pre';
    document.body.appendChild(el);
    const f1 = (x) => (x == null ? '-' : x.toFixed(1));
    const tick = () => {
      const d = this.v.debugStats(), q = d.quality;
      el.textContent = [
        `fps ${d.fps}  randari/s ${d.renderFps}`,
        `cadru ${f1(d.frameMs)} ms (max ${f1(d.frameMax)})  ecran ${f1(d.baseMs)} ms`,
        `pixel ratio ${d.pr}  buffer ${d.buffer[0]}x${d.buffer[1]}  AA ${d.antialias ? 'da' : 'nu'}`,
        `calitate ${q.mode === 'auto' ? 'auto' : 'fix'} / ${q.name}${q.dynamic ? `  rez. ${q.dynMin}-${q.dynMax}` : ''}`,
        `umbre ${q.shadows}  recalculari ${d.shadowUpdates}`,
        `draw calls ${d.calls}  triunghiuri ${d.tris}`,
        `resize tratate ${this.resizeStats.handled}  ignorate ${this.resizeStats.ignored}`,
        `viewport ${innerWidth}x${innerHeight}  svh ${this.vp.svh}  lvh ${this.vp.lvh}`,
        TEL ? `mod telefon: ${this.stage}  scena ${this.stageOn ? 'pe ecran' : 'ascunsa'}  bucla ${d.running ? 'activa' : 'oprita'} (${d.loopStops} opriri)  u ${d.u.toFixed(3)}`
          : `scroll ${this.touch ? 'in bucla (atingere)' : 'rAF separat'}  u ${d.u.toFixed(3)}`,
      ].join('\n');
    };
    tick();
    setInterval(tick, 250);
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
    // phone: the canvas goes right under the top bar, the apartment is framed in the part the sheet leaves free
    if (TEL) this.showStage(Math.abs($('#scena-bloc').getBoundingClientRect().top) > innerHeight * 2.5 || reduced ? 'instant' : 'smooth', 'canvas');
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
        if (TEL) this.selectApt(id, { open: true }); // phone: the sheet opens and the stage scrolls into view above it
        else if (isPhone()) {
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
        if (TEL) app.telWalkSize(true);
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
        if (TEL) app.telWalkSize(false);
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
