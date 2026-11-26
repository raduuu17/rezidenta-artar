// plan2d.js — clean 2D apartment plan drawn as SVG from the same data as the 3D model.
import { apartmentPlan, polyBounds, polyCentroid } from './layout.js';

const ROOM_FILL = { living: '#efe7da', garsoniera: '#efe7da', dormitor: '#f2ece2', bucatarie: '#e7ebe8', baie: '#e3eaee', hol: '#ece8e1', dressing: '#f0ebe3' };
export const fmtArea = (v) => v.toLocaleString('ro-RO', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

function pointInPoly([x, y], poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function planSVG(model, layout, apt) {
  const polys = [apt.contour, ...(apt.balcony ? [apt.balcony.poly] : [])];
  const b = polyBounds(polys);
  const pad = 1.1;
  const W = b.w + pad * 2, H = b.h + pad * 2 + 0.6;
  const X = (x) => +(x - b.x0 + pad).toFixed(3);
  const Y = (y) => +(b.y1 - y + pad).toFixed(3);
  const pts = (poly) => poly.map(([x, y]) => `${X(x)},${Y(y)}`).join(' ');
  const out = [];
  out.push(`<svg viewBox="0 0 ${W.toFixed(2)} ${H.toFixed(2)}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Planul apartamentului ${esc(apt.id)}" class="plan-svg">`);
  out.push(`<defs><pattern id="hatch" width="0.25" height="0.25" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="0.25" stroke="#b9b1a4" stroke-width="0.03"/></pattern></defs>`);

  // outdoor space
  if (apt.balcony) {
    const bp = apt.balcony.poly;
    const fill = apt.balcony.type === 'gradina' ? '#dfe8d4' : 'url(#hatch)';
    out.push(`<polygon points="${pts(bp)}" fill="${fill}" stroke="#8d8579" stroke-width="0.03"/>`);
    const c = polyCentroid(bp);
    const bb = polyBounds([bp]);
    const vertical = bb.h > bb.w * 1.6;
    const fs = Math.min(0.3, Math.max(0.2, Math.min(bb.w, bb.h) / 4));
    const tr = vertical ? ` transform="rotate(-90 ${X(c[0])} ${Y(c[1])})"` : '';
    out.push(`<text x="${X(c[0])}" y="${Y(c[1])}" class="pl-out" font-size="${fs}" text-anchor="middle" dominant-baseline="middle"${tr}>${esc(apt.balcony.label)} ${fmtArea(apt.balcony.area)} m²</text>`);
  }
  // rooms
  for (const r of apt.rooms) out.push(`<polygon points="${pts(r.poly)}" fill="${ROOM_FILL[r.tip] ?? '#eee'}"/>`);
  // furniture (light outlines)
  for (const it of layout.furniture.filter((f) => f.apt === apt.id && f.box && f.type !== 'covor' && !f.balcony)) {
    if (['masaRotunda', 'masutaRotunda', 'masaCafe'].includes(it.type)) {
      out.push(`<circle cx="${X(it.x)}" cy="${Y(it.y)}" r="${(it.w / 2).toFixed(2)}" class="pl-furn"/>`);
    } else {
      const r = it.box;
      out.push(`<rect x="${X(r.x0)}" y="${Y(r.y1)}" width="${(r.x1 - r.x0).toFixed(2)}" height="${(r.y1 - r.y0).toFixed(2)}" rx="0.04" class="pl-furn"/>`);
    }
  }
  // walls
  const plan = apartmentPlan(layout, apt);
  for (const s of plan.segs) {
    const dx = s.b[0] - s.a[0], dy = s.b[1] - s.a[1], L = Math.hypot(dx, dy);
    if (L < 1e-3) continue;
    const nx = (-dy / L) * s.th / 2, ny = (dx / L) * s.th / 2;
    const q = [[s.a[0] + nx, s.a[1] + ny], [s.b[0] + nx, s.b[1] + ny], [s.b[0] - nx, s.b[1] - ny], [s.a[0] - nx, s.a[1] - ny]];
    out.push(`<polygon points="${pts(q)}" class="${s.ext ? 'pl-wall-ext' : 'pl-wall'}"/>`);
  }
  // openings
  for (const o of plan.ops) {
    const a = [o.p[0] - o.dir[0] * o.w / 2, o.p[1] - o.dir[1] * o.w / 2];
    const e = [o.p[0] + o.dir[0] * o.w / 2, o.p[1] + o.dir[1] * o.w / 2];
    const n = o.line.n;
    const th = o.th ?? 0.12;
    if (o.kind === 'fereastra' || o.kind === 'vitrina') {
      for (const off of [-th / 2, 0, th / 2]) {
        const k = off === 0 ? 'pl-glass' : 'pl-frame';
        out.push(`<line x1="${X(a[0] + n[0] * off)}" y1="${Y(a[1] + n[1] * off)}" x2="${X(e[0] + n[0] * off)}" y2="${Y(e[1] + n[1] * off)}" class="${k}"/>`);
      }
    } else if (o.kind === 'balcon') {
      for (const [off, s0, s1] of [[-th / 6, 0, 0.55], [th / 6, 0.45, 1]]) {
        const p0 = [a[0] + (e[0] - a[0]) * s0 + n[0] * off, a[1] + (e[1] - a[1]) * s0 + n[1] * off];
        const p1 = [a[0] + (e[0] - a[0]) * s1 + n[0] * off, a[1] + (e[1] - a[1]) * s1 + n[1] * off];
        out.push(`<line x1="${X(p0[0])}" y1="${Y(p0[1])}" x2="${X(p1[0])}" y2="${Y(p1[1])}" class="pl-glass-door"/>`);
      }
    } else if (o.kind === 'usa' || o.kind === 'intrare') {
      // swing into the room (interior doors) or into the apartment (entrance)
      let poly = apt.contour;
      if (o.kind === 'usa') poly = (apt.rooms.find((r) => r.id === o.room) ?? apt.rooms[0]).poly;
      const sg = pointInPoly([o.p[0] + n[0] * 0.3, o.p[1] + n[1] * 0.3], poly) ? 1 : -1;
      const hinge = a, tip = [a[0] + n[0] * sg * o.w, a[1] + n[1] * sg * o.w];
      out.push(`<line x1="${X(hinge[0])}" y1="${Y(hinge[1])}" x2="${X(tip[0])}" y2="${Y(tip[1])}" class="pl-door"/>`);
      const S = [X(e[0]) - X(hinge[0]), Y(e[1]) - Y(hinge[1])], E = [X(tip[0]) - X(hinge[0]), Y(tip[1]) - Y(hinge[1])];
      const sweep = S[0] * E[1] - S[1] * E[0] > 0 ? 1 : 0;
      out.push(`<path d="M ${X(e[0])} ${Y(e[1])} A ${o.w} ${o.w} 0 0 ${sweep} ${X(tip[0])} ${Y(tip[1])}" class="pl-swing"/>`);
      if (o.kind === 'intrare') {
        const inside = [o.p[0] + n[0] * sg * 0.55, o.p[1] + n[1] * sg * 0.55];
        out.push(`<text x="${X(o.p[0] - n[0] * sg * 0.45)}" y="${Y(o.p[1] - n[1] * sg * 0.45)}" font-size="0.22" class="pl-entry" text-anchor="middle" dominant-baseline="middle">intrare</text>`);
        void inside;
      }
    }
  }
  // room labels
  for (const r of apt.rooms) {
    const c = polyCentroid(r.poly);
    const rb = polyBounds([r.poly]);
    const fs = Math.max(0.2, Math.min(0.34, Math.min(rb.w, rb.h) / 5.5));
    const name = r.nume.length > 14 && rb.w < 3.4 ? r.nume.split(' ')[0] : r.nume;
    out.push(`<text x="${X(c[0])}" y="${Y(c[1]) - fs * 0.15}" font-size="${fs.toFixed(2)}" class="pl-room" text-anchor="middle">${esc(name)}</text>`);
    out.push(`<text x="${X(c[0])}" y="${Y(c[1]) + fs * 1.1}" font-size="${(fs * 0.86).toFixed(2)}" class="pl-area" text-anchor="middle">${fmtArea(r.area)} m²</text>`);
  }
  // north arrow + scale bar
  const nx = W - 0.65, ny = 0.75;
  out.push(`<g transform="translate(${nx} ${ny}) rotate(${-(model.north || 0)})" class="pl-north"><circle r="0.42" fill="none" stroke="#56606a" stroke-width="0.03"/><path d="M0 -0.32 L0.15 0.18 L0 0.08 L-0.15 0.18 Z" fill="#1b2124"/><text y="-0.5" font-size="0.24" text-anchor="middle" fill="#1b2124">N</text></g>`);
  const sx = 0.4, sy = H - 0.35;
  out.push(`<g class="pl-scale"><rect x="${sx}" y="${sy - 0.07}" width="1" height="0.07" fill="#1b2124"/><rect x="${sx + 1}" y="${sy - 0.07}" width="1" height="0.07" fill="none" stroke="#1b2124" stroke-width="0.02"/><text x="${sx}" y="${sy - 0.15}" font-size="0.2">0</text><text x="${sx + 2}" y="${sy - 0.15}" font-size="0.2" text-anchor="middle">2 m</text></g>`);
  out.push('</svg>');
  return out.join('');
}
