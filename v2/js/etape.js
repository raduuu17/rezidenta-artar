// etape.js — the construction timeline read from bloc.json ("etape").
// Each stage names the scene layers that appear ("arata"), disappear ("ascunde")
// or are only there during the stage ("temporar", e.g. scaffolding).
// Everything is a continuous function of the global build progress u in [0, 1].

export const DEFAULT_ETAPE = [
  { id: 'organizare', nume: 'Organizare de șantier', descriere: 'Împrejmuire, containere, depozite de materiale și macaraua-turn.', arata: ['pamant', 'gard', 'containere', 'materiale', 'macara'] },
  { id: 'sapatura', nume: 'Trasare și săpătură generală', descriere: 'Se trasează axele clădirii și se sapă groapa de fundație.', arata: ['groapa', 'praf'] },
  { id: 'fundatie', nume: 'Beton de egalizare, armare și radier', descriere: 'Strat de egalizare, plase de armătură și turnarea radierului.', arata: ['egalizare', 'armatura', 'radier'], ascunde: ['praf'] },
  { id: 'elevatii', nume: 'Elevații, hidroizolație și umplutură', descriere: 'Pereții de fundație, membrana hidroizolantă, apoi umplutura compactată.', arata: ['elevatii', 'hidroizolatie', 'umplutura'] },
  { id: 'structura', nume: 'Structura de rezistență', descriere: 'Stâlpi, grinzi și planșee turnate etaj cu etaj, cu nucleul scării și al liftului.', arata: ['structura'], pondere: 2.4 },
  { id: 'zidarie', nume: 'Zidărie și compartimentări', descriere: 'Pereții de închidere și pereții dintre camere.', arata: ['zidarie'], pondere: 1.4 },
  { id: 'acoperis', nume: 'Acoperiș terasă și hidroizolație', descriere: 'Atic, pante și membrana hidroizolantă a terasei.', arata: ['acoperis'] },
  { id: 'tamplarie', nume: 'Tâmplărie', descriere: 'Ferestre, uși de balcon și vitrine; macaraua pleacă.', arata: ['tamplarie'], ascunde: ['macara'] },
  { id: 'instalatii', nume: 'Instalații', descriere: 'Coloane, calorifere, apă, canalizare și electrice.', arata: ['instalatii'], pondere: 0.7 },
  { id: 'fatada', nume: 'Termosistem și fațadă', descriere: 'Schelă, termoizolație, tencuială decorativă, lamele de lemn și metal.', arata: ['fatada'], temporar: ['schele'], pondere: 1.4 },
  { id: 'finisaje', nume: 'Finisaje interioare', descriere: 'Tencuieli, zugrăveli, pardoseli și mobilier.', arata: ['finisaje'], pondere: 1.2 },
  { id: 'amenajari', nume: 'Amenajări exterioare', descriere: 'Alei, gazon, copaci, loc de joacă, parcare și acoperișul verde.', arata: ['amenajari', 'acoperisVerde'], ascunde: ['gard', 'containere', 'materiale', 'pamant'], pondere: 1.3 },
];

const sm = (a, b, x) => {
  if (b <= a) return x >= b ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function buildTimeline(list) {
  const etape = (list && list.length ? list : DEFAULT_ETAPE).map((e) => ({ ...e, pondere: e.pondere ?? 1 }));
  const total = etape.reduce((s, e) => s + e.pondere, 0);
  let acc = 0;
  const stages = etape.map((e, i) => {
    const a = acc / total;
    acc += e.pondere;
    return { ...e, index: i, a, b: acc / total };
  });
  // events per layer
  const ev = new Map();
  const add = (key, type, a, b) => { if (!ev.has(key)) ev.set(key, []); ev.get(key).push({ type, a, b }); };
  for (const s of stages) {
    const L = s.b - s.a;
    const show = s.arata ?? [];
    const n = show.length;
    show.forEach((key, j) => {
      const a = s.a + L * 0.82 * (j / n);
      add(key, 'in', a, Math.min(s.b, a + L * (0.82 / n + 0.18)));
    });
    for (const key of s.ascunde ?? []) add(key, 'out', s.a + L * 0.15, s.a + L * 0.7);
    for (const key of s.temporar ?? []) { add(key, 'in', s.a, s.a + L * 0.28); add(key, 'out', s.b - L * 0.25, s.b); }
  }
  /** value of a layer at progress u: 0 = not built / removed, 1 = fully there */
  const value = (key, u) => {
    const list2 = ev.get(key);
    if (!list2) return sm(0.97, 1, u); // layers no stage mentions appear at the very end
    let vin = 1, vout = 0, hasIn = false;
    for (const e of list2) {
      if (e.type === 'in') { hasIn = true; vin = Math.min(vin, sm(e.a, e.b, u)); }
      else vout = Math.max(vout, sm(e.a, e.b, u));
    }
    return (hasIn ? vin : 1) * (1 - vout);
  };
  /** separate "built" and "removed" parts of a layer at u */
  const inOut = (key, u) => {
    const list2 = ev.get(key);
    if (!list2) return { vin: sm(0.97, 1, u), vout: 0 };
    let vin = 1, vout = 0, hasIn = false;
    for (const e of list2) {
      if (e.type === 'in') { hasIn = true; vin = Math.min(vin, sm(e.a, e.b, u)); } else vout = Math.max(vout, sm(e.a, e.b, u));
    }
    return { vin: hasIn ? vin : 1, vout };
  };
  const stageAt = (u) => {
    for (const s of stages) if (u < s.b - 1e-6) return s;
    return stages[stages.length - 1];
  };
  /** progress inside the stage that contains u */
  const local = (u) => { const s = stageAt(u); return Math.min(1, Math.max(0, (u - s.a) / (s.b - s.a))); };
  return { stages, total, value, inOut, stageAt, local, has: (key) => ev.has(key) };
}

/** distributes a layer value over levels bottom-up with some overlap */
export function levelProgress(v, i, n, overlap = 1.3) {
  return sm(0, 1, (v * (n - 1 + overlap) - i) / overlap);
}
