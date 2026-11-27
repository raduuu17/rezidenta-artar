// editorial.js — the presentation sections around the 3D demo (hero, architecture, neighbourhood, numbers,
// interior, ending). Works without WebGL: the hero photograph is in the HTML and shows at once; the numbers come
// from data/bloc.json; the 3D sections are tracked here so the page knows when the canvas is visible at all.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const area = (x) => x.toLocaleString('ro-RO', { minimumFractionDigits: x % 1 ? 1 : 0, maximumFractionDigits: 1 });
const money = new Intl.NumberFormat('ro-RO', { style: 'currency', currency: 'EUR', currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0 });

/** runs at once, before data or WebGL: title reveal, images, bar state, 3D visibility */
export function initEditorial() {
  heroTitle();
  images();
  barOverHero();
  track3D();
}

function heroTitle() {
  const t = $('.titlu-anim');
  if (!t || t.dataset.gata) return;
  t.dataset.gata = '1';
  t.setAttribute('aria-label', t.textContent.trim());
  t.innerHTML = t.textContent.trim().split(/\s+/).map((w, i) => `<span class="cuv" aria-hidden="true"><span style="--d:${140 + i * 120}ms">${esc(w)}</span></span>`).join(' ');
  // the one orchestrated moment of the page: the title rises once the hero photograph is there
  const img = $('.erou-img img');
  const go = () => requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.add('pornit')));
  if (!img || img.complete) go();
  else { img.addEventListener('load', go, { once: true }); img.addEventListener('error', go, { once: true }); setTimeout(go, 1500); }
}

/**
 * Editorial images come from img/editorial/lista.json (generated illustrations). Any image that is missing from
 * the list or fails to load falls back to a render from img/randari/ (data-rezerva), so the page never shows a hole.
 */
function images() {
  const fallback = (img) => {
    const r = img.dataset.rezerva;
    if (!r || img.dataset.cazut) return;
    img.dataset.cazut = '1';
    img.removeAttribute('srcset');
    img.src = r;
  };
  for (const img of $$('img[data-ed]')) {
    img.addEventListener('error', () => fallback(img));
    if (img.complete && img.naturalWidth === 0 && img.currentSrc) fallback(img);
  }
  fetch('img/editorial/lista.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).catch(() => []).then((list) => {
    const known = new Map((Array.isArray(list) ? list : []).map((e) => [e.nume, e]));
    for (const img of $$('img[data-ed]')) {
      const e = known.get(img.dataset.ed);
      if (!e) { if (list.length) fallback(img); continue; }
      if (e.alt && !img.dataset.altFix) img.alt = e.alt;
    }
  });
  // slow reveal of each photograph when it first comes into view (opacity + scale only: compositor work)
  const figs = $$('.ed-fig, .final-img');
  if (reduced || !('IntersectionObserver' in window)) { figs.forEach((f) => f.classList.add('vazut')); return; }
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('vazut'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -12% 0px' });
  figs.forEach((f) => { f.classList.add('ascunsa'); io.observe(f); });
}

/** transparent top bar while the hero photograph is under it */
function barOverHero() {
  const hero = $('#s-acasa');
  if (!hero || !('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(([e]) => document.body.classList.toggle('pe-erou', e.isIntersecting), { rootMargin: '0px 0px -100% 0px' });
  io.observe(hero);
}

/**
 * body.vede-3d while any 3D section (.etapa) is on screen. Outside them the canvas is hidden and the viewer
 * does not render, so the editorial part scrolls like a plain page. Fires "vede3d" on changes.
 */
function track3D() {
  // (phone mode: the in-flow 3D stage .scena-tel takes the place of the hidden scroll sections)
  const secs = $$('.etapa, .scena-tel');
  if (!('IntersectionObserver' in window)) { document.body.classList.add('vede-3d'); return; }
  const on = new Set();
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) { if (e.isIntersecting) on.add(e.target); else on.delete(e.target); }
    const v = on.size > 0;
    if (v !== document.body.classList.contains('vede-3d')) {
      document.body.classList.toggle('vede-3d', v);
      dispatchEvent(new CustomEvent('vede3d', { detail: v }));
    }
  });
  secs.forEach((s) => io.observe(s));
}
export const sees3D = () => document.body.classList.contains('vede-3d');

/** texts and numbers from data/bloc.json (normalized model) */
export function fillEditorial(model) {
  const p = model.project;
  const apts = model.apartments;
  const avail = apts.filter((a) => a.status === 'disponibil');
  const priced = avail.map((a) => a.price).filter(Boolean);
  const minPrice = priced.length ? Math.min(...priced) : null;
  const areas = apts.map((a) => a.usable);
  const amin = Math.min(...areas), amax = Math.max(...areas);
  const levels = model.floors.length;
  const fin = p.finalizare ?? '';
  const finShort = fin.replace(/^trimestrul\s+/i, 'T').replace(/\s+/, ' ');
  const addr = (p.adresa ?? '').replace(/\s*\(adresă fictivă\)/i, '');

  const hero = $('#erou-date');
  if (hero) hero.innerHTML = [
    ['Predare', fin],
    ['Adresă', addr ? `${addr} (fictivă)` : '—'],
  ].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  const ad = $('[data-proiect-adresa]');
  if (ad && addr) ad.textContent = `${addr}. Adresa și cartierul sunt inventate.`;

  const cif = $('#cifre');
  if (cif) {
    const items = [
      [String(apts.length), `locuințe, din care ${avail.length} disponibile acum`],
      [`${area(amin)}–${area(amax)}`, 'metri pătrați utili, de la garsonieră la penthouse'],
      [`P+${levels - 1}`, levels === 4 ? 'parter, două etaje și un etaj retras cu terase' : `parter și ${levels - 1} etaje`],
      [minPrice ? money.format(minPrice) : '—', `prețul de pornire${p.notaPret?.includes('fără TVA') ? ', fără TVA' : ''}`],
      [finShort || '—', 'predarea cheilor'],
    ];
    cif.innerHTML = items.map(([n, c]) => `<div class="cifra"><p class="cifra-n">${esc(n)}</p><p class="cifra-c">${esc(c)}</p></div>`).join('');
  }

  // one row per apartment type; the dimension line (cotă) is as long as the largest flat of that type
  const tip = $('#tipuri');
  if (tip) {
    const groups = new Map();
    for (const a of apts) {
      const g = groups.get(a.type) ?? { type: a.type, n: 0, free: 0, min: Infinity, max: 0, price: Infinity, rooms: a.nRooms };
      g.n++; if (a.status === 'disponibil') { g.free++; if (a.price) g.price = Math.min(g.price, a.price); }
      g.min = Math.min(g.min, a.usable); g.max = Math.max(g.max, a.usable);
      groups.set(a.type, g);
    }
    const list = [...groups.values()].sort((a, b) => a.max - b.max);
    tip.innerHTML = `<p class="tipuri-cap">Linia fiecărui tip e la scară: cu cât e mai lungă, cu atât e mai mare apartamentul.</p>` + list.map((g) => {
      const range = g.min === g.max ? `${area(g.max)} m²` : `${area(g.min)}–${area(g.max)} m²`;
      const from = Number.isFinite(g.price) ? `de la ${money.format(g.price)}` : 'toate rezervate sau vândute';
      return `<div class="tip" style="--l:${(g.max / amax).toFixed(3)}">
        <p class="tip-nume">${esc(g.type)}</p>
        <div class="tip-cota" aria-hidden="true"><span class="cota"></span></div>
        <p class="tip-mp">${esc(range)}</p>
        <p class="tip-n">${g.n} ${g.n === 1 ? 'locuință' : 'locuințe'}, ${g.free} ${g.free === 1 ? 'disponibilă' : 'disponibile'}; ${esc(from)}</p>
      </div>`;
    }).join('');
  }

  // a few renders made from the real plans (img/randari), next to the atmosphere images
  const dp = $('#din-plan-lista');
  if (dp) {
    const pick = [];
    for (const a of apts) for (const r of a.renders ?? []) pick.push({ a, r });
    const chosen = ['ph16-zi', 'ph16-terasa', 'ap11-zi'].map((k) => pick.find((x) => x.r.src.includes(k))).filter(Boolean);
    const use = chosen.length ? chosen : pick.slice(0, 3);
    dp.innerHTML = use.map(({ a, r }) => `<li><button type="button" class="din-plan-btn" data-ap="${esc(a.id)}">
      <img src="${esc(r.thumb)}" width="640" height="400" alt="${esc(r.title)}, apartamentul ${esc(a.id)}" loading="lazy" decoding="async">
      <span>${esc(r.title)}<small>Apartamentul ${esc(a.id)}</small></span></button></li>`).join('');
  }
}

// the availability panel has no inner scrollbar on desktop; CSS needs its height to know where to pin it
{
  const panou = document.querySelector('.panou-tabel');
  if (panou && 'ResizeObserver' in window) new ResizeObserver(() => panou.style.setProperty('--panou-h', panou.offsetHeight + 'px')).observe(panou);
}
