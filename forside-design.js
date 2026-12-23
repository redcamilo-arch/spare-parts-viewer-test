/* =========================================================
   FORSIDE DESIGN: how the product cards of the front page look (size, space, text, transparency)
   and how a HIDDEN or LOCKED product is shown. Used by the server (clean) and the browser (css).
   ========================================================= */
(function (root, make) { const m = make(); if (typeof module === 'object' && module.exports) module.exports = m; else root.ForsideDesign = m; })(this, () => {
  const STD = {
    cardW: 148, photoH: 111, gap: 12, radius: 10, pad: 8,
    seriesSize: 10.5, titleSize: 13.5, textSize: 11.5, lines: 3, showText: true,
    opacity: 100, fit: 'contain', shadow: true, align: 'left',
    titleTop: false, upper: false, line: false, lineColor: '#dc2626',
    cardH: 0, photoW: 58, cards: {},   // cardH 0 = as high as the content; cards = own settings of single cards, on top of the settings for all
    layout: 'auto', cols: 3, headSize: 20, colCard: ['', '', '', '', ''], rest: '', places: {}, mods: {}, rowH: {},   // free places, like a table: id → [column, row, columns wide, rows high]; mods = titles and spaces; rowH = fixed row heights in px
    hidden: { opacity: 55, gray: false, blur: 0, label: 'hidden', show: true },
    locked: { opacity: 70, gray: true, blur: 0, label: 'Locked', icon: true, note: 'Contact us for access' },
  };
  const num = (v, lo, hi, d) => { v = Math.round(+v * 2) / 2; return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
  const txt = (v, n, d) => typeof v === 'string' ? v.trim().slice(0, n) : d;
  const look = (b, d) => ({ opacity: num(b?.opacity, 10, 100, d.opacity), gray: b?.gray !== undefined ? !!b.gray : d.gray, blur: num(b?.blur, 0, 12, d.blur), label: txt(b?.label, 40, d.label), ...('show' in d ? { show: b?.show !== undefined ? !!b.show : d.show } : {}), ...('icon' in d ? { icon: b?.icon !== undefined ? !!b.icon : d.icon, note: txt(b?.note, 80, d.note) } : {}) });
  const five = f => [0, 1, 2, 3, 4].map(f);
  const MAXR = 80, hit = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  function mods(m) {
    const out = {}; for (const [id, v] of Object.entries(m && typeof m === 'object' ? m : {}).slice(0, 200)) if (/^zz_\w{1,40}$/.test(id)) out[id] = v?.type === 'title' ? { type: 'title', text: txt(v.text, 80, '') } : { type: 'space' };
    return out;
  }
  function places(p, cols, md) {   // nothing on top of something else; cards without a place go to the part below
    const out = {};
    for (const [id, v] of Object.entries(p && typeof p === 'object' ? p : {}).slice(0, 700)) {
      if (!/^\w{1,60}$/.test(id) || !Array.isArray(v) || (id.startsWith('zz_') && !md[id])) continue;
      const b = [+v[0], +v[1], +(v[2] ?? 1), +(v[3] ?? 1)]; if (!b.every(Number.isInteger) || b[0] < 0 || b[0] >= cols || b[1] < 0 || b[2] < 1 || b[3] < 1) continue;
      b[2] = Math.min(b[2], cols - b[0]); if (b[1] + b[3] > MAXR || Object.values(out).some(o => hit(o, b))) continue; out[id] = b;
    }
    return out;
  }
  function rowH(x) { const out = {}; for (const [r, v] of Object.entries(x && typeof x === 'object' ? x : {}).slice(0, MAXR)) if (/^\d{1,2}$/.test(r) && +r < MAXR && +v > 0) out[r] = num(v, 10, 800, 100); return out; }
  /* what one card can have on its own: key → how the value is checked. The first ones are the same as for all cards */
  const list = (...v) => x => v.includes(x) ? x : undefined, bool = x => typeof x === 'boolean' ? x : undefined, range = (lo, hi) => x => { const n = num(x, lo, hi, NaN); return Number.isFinite(n) ? n : undefined; };
  const OWN = { photoH: range(60, 600), pad: range(0, 40), radius: range(0, 40), opacity: range(10, 100), photoW: range(20, 80), fit: list('contain', 'cover'), align: list('left', 'center'),
    seriesSize: range(8, 30), titleSize: range(9, 48), textSize: range(8, 30), lines: range(1, 12), showText: bool, titleTop: bool, upper: bool, line: bool, lineColor: x => /^#[0-9a-f]{6}$/i.test(x) ? x : undefined,
    kind: list('top', 'side'), low: bool, zoom: range(30, 300), px: range(0, 100), py: range(0, 100) };
  function cards(o) {
    const out = {}; for (const [id, v] of Object.entries(o && typeof o === 'object' ? o : {}).slice(0, 500)) { if (!/^\w{1,60}$/.test(id) || !v || typeof v !== 'object') continue;
      const c = {}; for (const [k, ok] of Object.entries(OWN)) if (v[k] !== undefined && v[k] !== null) { const x = ok(v[k]); if (x !== undefined) c[k] = x; } if (Object.keys(c).length) out[id] = c; }
    return out;
  }
  /* one card: the settings for all, with its own on top. side = its column asks for text left, photo right */
  function card(c, id, side = false) { const o = c.cards?.[id] || {}, s = o.kind ? o.kind === 'side' : side; return { ...c, zoom: 100, px: 50, py: 50, low: false, ...(s ? { fit: 'cover' } : {}), ...o, side: s, own: o }; }
  function cardVars(e) {
    const V = { photoH: ['--fd-h', 'px'], radius: ['--fd-r', 'px'], pad: ['--fd-pad', 'px'], seriesSize: ['--fd-ser', 'px'], titleSize: ['--fd-tit', 'px'], textSize: ['--fd-txt', 'px'], lines: ['--fd-lines', ''], fit: ['--fd-fit', ''], align: ['--fd-align', ''], lineColor: ['--fd-line', ''], photoW: ['--fd-pw', '%'] };
    let s = ''; for (const [k, [v, u]] of Object.entries(V)) if (e.own[k] !== undefined || (k === 'fit' && e.side)) s += `${v}:${e[k]}${u};`;
    if (e.own.opacity !== undefined) s += `--fd-op:${e.opacity / 100};`; if (e.zoom !== 100) s += `--fd-z:${e.zoom / 100};`; if (e.px !== 50 || e.py !== 50) s += `--fd-pos:${e.px}% ${e.py}%;`; if (e.low) s += 'align-self:start;'; return s;
  }
  function clean(b) {
    if (!b || typeof b !== 'object') return null;
    const s = STD, cols = Math.round(num(b.cols, 1, 5, s.cols)), md = mods(b.mods), pl = places(b.places, cols, md);
    return {
      cardW: num(b.cardW, 100, 600, s.cardW), photoH: num(b.photoH, 60, 600, s.photoH), gap: num(b.gap, 0, 80, s.gap), radius: num(b.radius, 0, 40, s.radius), pad: num(b.pad, 0, 40, s.pad),
      seriesSize: num(b.seriesSize, 8, 30, s.seriesSize), titleSize: num(b.titleSize, 9, 48, s.titleSize), textSize: num(b.textSize, 8, 30, s.textSize), lines: num(b.lines, 1, 12, s.lines), showText: b.showText !== false,
      opacity: num(b.opacity, 10, 100, s.opacity), fit: b.fit === 'contain' ? 'contain' : 'cover', shadow: b.shadow !== false, align: ['left', 'center'].includes(b.align) ? b.align : 'left',
      titleTop: !!b.titleTop, upper: !!b.upper, line: !!b.line, lineColor: /^#[0-9a-f]{6}$/i.test(b.lineColor) ? b.lineColor : s.lineColor,
      cardH: +b.cardH > 0 ? num(b.cardH, 60, 800, 0) : 0, photoW: num(b.photoW, 20, 80, s.photoW), cards: cards(b.cards),
      layout: b.layout === 'free' ? 'free' : 'auto', cols, headSize: num(b.headSize, 10, 60, s.headSize), colCard: five(i => b.colCard?.[i] === 'side' ? 'side' : ''), rest: txt(b.rest, 60, ''), places: pl, mods: Object.fromEntries(Object.entries(md).filter(([id]) => pl[id])), rowH: rowH(b.rowH),
      hidden: look(b.hidden, s.hidden), locked: look(b.locked, s.locked),
    };
  }
  const get = cfg => clean({ ...STD, ...(cfg || {}), hidden: { ...STD.hidden, ...(cfg?.hidden || {}) }, locked: { ...STD.locked, ...(cfg?.locked || {}) } });
  const filt = l => [l.gray ? 'grayscale(1)' : '', l.blur ? `blur(${l.blur}px)` : ''].filter(Boolean).join(' ') || 'none';
  function vars(cfg) {   // CSS variables for .forside
    const c = get(cfg);
    return `--fd-w:${c.cardW}px;--fd-h:${c.photoH}px;--fd-gap:${c.gap}px;--fd-r:${c.radius}px;--fd-pad:${c.pad}px;--fd-ser:${c.seriesSize}px;--fd-tit:${c.titleSize}px;--fd-txt:${c.textSize}px;--fd-lines:${c.lines};--fd-op:${c.opacity / 100};--fd-fit:${c.fit};--fd-align:${c.align};--fd-line:${c.lineColor};--fd-cols:${c.cols};--fd-head:${c.headSize}px;--fd-pw:${c.photoW}%;${c.cardH ? `--fd-ch:${c.cardH}px;` : ''}`
      + `--fd-hop:${c.hidden.opacity / 100};--fd-hf:${filt(c.hidden)};--fd-lop:${c.locked.opacity / 100};--fd-lf:${filt(c.locked)};`;
  }
  /* free places → { items: [{ id, m or mod, box }], rows: [css height], rest: [cards without a place], n: number of rows } */
  function arrange(list, cfg, extra = 0) {
    const c = get(cfg), items = [], by = new Map(list.map(m => [m.id, m]));
    for (const [id, box] of Object.entries(c.places)) { const m = by.get(id), mod = c.mods[id]; if (m || mod) items.push({ id, m, mod, box }); }
    const n = Math.max(0, ...items.map(i => i.box[1] + i.box[3])) + extra, on = r => items.filter(i => i.box[1] <= r && r < i.box[1] + i.box[3]);
    const rows = Array.from({ length: n }, (_, r) => { const a = on(r); return c.rowH[r] ? c.rowH[r] + 'px' : !a.some(i => i.m) && a.some(i => i.mod?.type === 'title') ? 'auto' : c.cardH ? c.cardH + 'px' : 'minmax(40px,1fr)'; });   // a row with only a title is as low as the title
    const cuts = items.filter(i => i.box[2] === c.cols).map(i => i.box[1]), sec = i => cuts.filter(r => r <= i.box[1]).length * 2 - (cuts.includes(i.box[1]) ? 1 : 0);
    items.sort((a, b) => sec(a) - sec(b) || a.box[0] - b.box[0] || a.box[1] - b.box[1]);   // reading order on a phone: column by column, between the full-width titles
    return { items, rows, n, rest: list.filter(m => !c.places[m.id]) };
  }
  /* the operations of the designer; each returns { places, rowH } or null when the table would be too long */
  const shiftH = (h, from, by) => Object.fromEntries(Object.entries(h).map(([r, v]) => [+r >= from ? +r + by : r, v]));
  function place(cfg, id, to) {   // to = [column, row, wide, high], or null: out of the table
    const c = get(cfg), p = { ...c.places }, from = p[id]; delete p[id]; if (!to) return { places: p, rowH: c.rowH };
    const w = Math.min(c.cols, to[2] ?? from?.[2] ?? 1), box = [Math.min(to[0], c.cols - w), to[1], w, to[3] ?? from?.[3] ?? 1];
    const over = Object.entries(p).filter(([, b]) => hit(b, box)); let h = c.rowH;
    if (over.length === 1 && from && over[0][1].join() === box.join() && !hit(from, box)) p[over[0][0]] = from;   // same size: they change places
    else if (over.length) {   // no room: this row and the rows below move down
      const low = Object.entries(p).filter(([, b]) => b[1] + b[3] > box[1]), top = Math.min(...low.map(([, b]) => b[1])), by = box[1] + box[3] - top;
      for (const [k, b] of low) p[k] = [b[0], b[1] + by, b[2], b[3]]; h = shiftH(h, top, by);
    }
    p[id] = box; return Object.values(p).some(b => b[1] + b[3] > MAXR) ? null : { places: p, rowH: h };
  }
  function addRow(cfg, r) {
    const c = get(cfg), p = {}; for (const [k, b] of Object.entries(c.places)) p[k] = b[1] >= r ? [b[0], b[1] + 1, b[2], b[3]] : b[1] + b[3] > r ? [b[0], b[1], b[2], b[3] + 1] : b;
    return Object.values(p).some(b => b[1] + b[3] > MAXR) ? null : { places: p, rowH: shiftH(c.rowH, r, 1) };
  }
  function delRow(cfg, r) {   // what stands only in this row leaves the table (cards go to the part below)
    const c = get(cfg), p = {}; for (const [k, b] of Object.entries(c.places)) { if (b[1] === r && b[3] === 1) continue; p[k] = b[1] > r ? [b[0], b[1] - 1, b[2], b[3]] : b[1] + b[3] > r ? [b[0], b[1], b[2], b[3] - 1] : b; }
    const h = {}; for (const [k, v] of Object.entries(c.rowH)) if (+k !== r) h[+k > r ? +k - 1 : k] = v; return { places: p, rowH: h };
  }
  return { STD, OWN, clean, get, vars, card, cardVars, arrange, place, addRow, delRow, hit };
});
