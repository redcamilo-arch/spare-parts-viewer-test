/*
 * Search with picture: find a part from 1-5 photos of it.
 * Everything runs in this browser: the photos are never stored or sent, and they are only compared with the
 * part pictures of the products this user may open (app.js hands those over).
 * Background removal and features (scan...) are the portal's own "photo scan", see its public/app.js. The comparison
 * itself is new here (turnMap, likeness): it finds the part also when it lies turned at any angle in the photo.
 *
 * PhotoSearch.open({ parts, where, open, basket })
 *   parts()        -> [{ partNo, desc, image }]   what to compare with
 *   where(partNo)  -> [text]                      the drawings that show the part, best one first
 *   open(partNo, k)                               go to drawing k of that list
 *   basket         -> null, or { has(partNo), add(partNo) }
 */
(function () {
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const touch = matchMedia('(pointer: coarse)').matches, MAX = 5;

/* ================= comparison (from the portal) ================= */
const SCAN_SIDE = 220;

function scanLoadImage(src) {
  return new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error('Picture could not be read')); im.src = src; });
}
// image (optionally a box [x0,y0,x1,y1] in 0..1) → ImageData, longest side SCAN_SIDE
function scanPixels(im, box) {
  const W = im.naturalWidth, H = im.naturalHeight, b = box || [0, 0, 1, 1];
  const sx = b[0] * W, sy = b[1] * H, sw = Math.max(4, (b[2] - b[0]) * W), sh = Math.max(4, (b[3] - b[1]) * H);
  const k = SCAN_SIDE / Math.max(sw, sh), c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(sw * k)); c.height = Math.max(8, Math.round(sh * k));
  const g = c.getContext('2d', { willReadFrequently: true }); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.drawImage(im, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}
// background removal → mask (1 = object)
function scanCutout(d) {
  const { width: W, height: H, data: px } = d, N = W * H, rgb = i => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // border ring → up to 3 background colours (small k-means)
  const ring = []; const r = 3;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (x < r || y < r || x >= W - r || y >= H - r) ring.push(y * W + x);
  let cent = [rgb(ring[0]), rgb(ring[Math.floor(ring.length / 3)]), rgb(ring[Math.floor(2 * ring.length / 3)])];
  let lab = new Uint8Array(ring.length);
  for (let it = 0; it < 6; it++) {
    const sum = cent.map(() => [0, 0, 0, 0]);
    ring.forEach((p, k) => { const c = rgb(p); let best = 0, bd = 1e9; cent.forEach((m, j) => { const dd = dist(c, m); if (dd < bd) { bd = dd; best = j; } }); lab[k] = best; const s = sum[best]; s[0] += c[0]; s[1] += c[1]; s[2] += c[2]; s[3]++; });
    cent = cent.map((m, j) => sum[j][3] ? [sum[j][0] / sum[j][3], sum[j][1] / sum[j][3], sum[j][2] / sum[j][3]] : m);
  }
  const bg = cent.map((m, j) => { let n = 0, v = 0; ring.forEach((p, k) => { if (lab[k] === j) { n++; v += dist(rgb(p), m) ** 2; } }); return { m, n, thr: Math.min(70, Math.max(24, 20 + 2.4 * Math.sqrt(v / Math.max(1, n)))) }; })
    .filter(b => b.n >= ring.length * 0.08);
  const isBg = c => bg.some(b => dist(c, b.m) < b.thr);
  // flood fill from the border through background-coloured pixels (also follows soft gradients)
  const seen = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0;
  for (const p of ring) if (isBg(rgb(p))) { seen[p] = 1; q[qt++] = p; }
  while (qh < qt) {
    const p = q[qh++], x = p % W, y = (p - x) / W, cp = rgb(p);
    for (const n of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) {
      if (n < 0 || seen[n]) continue; const cn = rgb(n);
      if (isBg(cn) || dist(cn, cp) < 9) { seen[n] = 1; q[qt++] = n; }
    }
  }
  // holes inside the object that have the background colour (e.g. the hole in a bracket)
  const mask = new Uint8Array(N); for (let i = 0; i < N; i++) mask[i] = seen[i] ? 0 : 1;
  const vis = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (!mask[i] || vis[i] || !isBg(rgb(i))) continue;
    const comp = [i]; vis[i] = 1;
    for (let h = 0; h < comp.length; h++) { const p = comp[h], x = p % W, y = (p - x) / W;
      for (const n of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (n >= 0 && !vis[n] && mask[n] && isBg(rgb(n))) { vis[n] = 1; comp.push(n); } }
    if (comp.length > N * 0.002) for (const p of comp) mask[p] = 0;
  }
  // keep the big object(s), drop specks
  const lbl = new Int32Array(N).fill(-1), sizes = [];
  for (let i = 0; i < N; i++) {
    if (!mask[i] || lbl[i] >= 0) continue; const id = sizes.length, st = [i]; lbl[i] = id; let n = 0;
    while (st.length) { const p = st.pop(); n++; const x = p % W, y = (p - x) / W;
      for (const m of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, y > 0 ? p - W : -1, y < H - 1 ? p + W : -1]) if (m >= 0 && mask[m] && lbl[m] < 0) { lbl[m] = id; st.push(m); } }
    sizes.push(n);
  }
  const big = Math.max(0, ...sizes);
  for (let i = 0; i < N; i++) if (mask[i] && sizes[lbl[i]] < Math.max(N * 0.004, big * 0.12)) mask[i] = 0;
  const fg = mask.reduce((s, v) => s + v, 0) / N;
  if (fg < 0.01 || fg > 0.985) mask.fill(1);           // nothing sensible found: use the whole (boxed) picture
  return mask;
}
function scanFeatures(d, mask) {
  const { width: W, height: H, data: px } = d;
  let x0 = W, y0 = H, x1 = -1, y1 = -1, area = 0, cx = 0, cy = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (mask[y * W + x]) { area++; cx += x; cy += y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1; cx /= area; cy /= area;
  // radial profile (turning the part does not change it)
  const radial = new Float32Array(12); let rmax = 1;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mask[y * W + x]) rmax = Math.max(rmax, Math.hypot(x - cx, y - cy));
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (mask[y * W + x]) radial[Math.min(11, Math.floor(Math.hypot(x - cx, y - cy) / rmax * 12))]++;
  // colour histogram: 4 grey levels + 12 hues × 2 saturations
  const color = new Float32Array(28);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x; if (!mask[i]) continue;
    const r = px[i * 4] / 255, g = px[i * 4 + 1] / 255, b = px[i * 4 + 2] / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, sat = mx ? (mx - mn) / mx : 0;
    if (sat < 0.2 || v < 0.15) color[Math.min(3, Math.floor(v * 4))]++;
    else { let h = mx === r ? (g - b) / (mx - mn) : mx === g ? 2 + (b - r) / (mx - mn) : 4 + (r - g) / (mx - mn); h = ((h * 60) + 360) % 360; color[4 + Math.floor(h / 30) * 2 + (sat > 0.55 ? 1 : 0)]++; }
  }
  const norm = a => { const t = a.reduce((s, v) => s + v, 0) || 1; return Array.from(a, v => +(v / t).toFixed(4)); };
  return { radial: norm(radial), color: norm(color), aspect: Math.min(bw, bh) / Math.max(bw, bh) };
}
/* the part seen from its centre: RINGS x ANGLES cells with outline (m) and light/dark (g). Turning the part only shifts the angles */
const RINGS = 10, ANGLES = 48;
function turnMap(d, mask) {
  const { width: W, height: H, data: px } = d, light = i => 0.299 * px[i * 4] + 0.587 * px[i * 4 + 1] + 0.114 * px[i * 4 + 2];
  let n = 0, cx = 0, cy = 0, mean = 0, r2 = 0, sd = 0;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { n++; cx += i % W; cy += Math.floor(i / W); mean += light(i); }
  cx /= n; cy /= n; mean /= n;
  for (let i = 0; i < mask.length; i++) if (mask[i]) { r2 += (i % W - cx) ** 2 + (Math.floor(i / W) - cy) ** 2; sd += (light(i) - mean) ** 2; }
  const size = Math.sqrt(r2 / n) * 2.3, m = new Float32Array(RINGS * ANGLES), g = new Float32Array(RINGS * ANGLES); sd = Math.sqrt(sd / n) + 6;
  for (let r = 0; r < RINGS; r++) for (let a = 0; a < ANGLES; a++) {
    let c = 0, l = 0;
    for (let u = 0; u < 3; u++) for (let v = 0; v < 3; v++) {
      const q = (r + (u + 0.5) / 3) / RINGS * size, t = (a + (v + 0.5) / 3) / ANGLES * 2 * Math.PI, x = Math.round(cx + q * Math.cos(t)), y = Math.round(cy + q * Math.sin(t));
      if (x < 0 || y < 0 || x >= W || y >= H || !mask[y * W + x]) continue;
      c++; l += (light(y * W + x) - mean) / sd;
    }
    m[r * ANGLES + a] = c / 9; g[r * ANGLES + a] = c ? Math.max(-2, Math.min(2, l / c)) : 0;
  }
  return { m, g };
}
// best agreement over all turns, also mirrored (the part lies on its other side)
function turnCompare(q, c) {
  let best = 0;
  for (let mirror = 0; mirror < 2; mirror++) for (let turn = 0; turn < ANGLES; turn++) {
    let mn = 0, mx = 0, ab = 0, aa = 0, bb = 0;
    for (let r = 0; r < RINGS; r++) for (let a = 0, w = r + 0.5; a < ANGLES; a++) {
      const i = r * ANGLES + ((mirror ? ANGLES - a : a) + turn) % ANGLES, j = r * ANGLES + a, x = q.m[i], y = c.m[j], u = q.g[i], v = c.g[j];
      mn += w * Math.min(x, y); mx += w * Math.max(x, y); ab += w * u * v; aa += w * u * u; bb += w * v * v;
    }
    best = Math.max(best, 0.65 * mn / (mx || 1) + 0.35 * Math.max(0, ab / Math.sqrt(aa * bb + 1e-6)));
  }
  return best;
}
// little weight on colour: the catalogue pictures are grey CAD pictures, a real part is painted, rusty or dirty
const overlap = (a, b) => { let s = 0; for (let i = 0; i < a.length; i++) s += Math.min(a[i], b[i]); return s; };
const likeness = (q, c) => 0.7 * turnCompare(q.turn, c.turn) + 0.12 * overlap(q.radial, c.radial) + 0.1 * overlap(q.color, c.color) + 0.08 * (1 - Math.abs(q.aspect - c.aspect));
const featuresOf = (d, mask) => { const { radial, color, aspect } = scanFeatures(d, mask); return { radial, color, aspect, turn: turnMap(d, mask) }; };
async function scanAnalyse(src, box) {
  const d = scanPixels(await scanLoadImage(src), box), mask = scanCutout(d), f = featuresOf(d, mask);
  // preview: object in colour, background light grey
  const c = document.createElement('canvas'); c.width = d.width; c.height = d.height; const g = c.getContext('2d'), out = g.createImageData(d.width, d.height);
  for (let i = 0; i < mask.length; i++) { const o = i * 4; if (mask[i]) { out.data[o] = d.data[o]; out.data[o + 1] = d.data[o + 1]; out.data[o + 2] = d.data[o + 2]; } else { out.data[o] = 236; out.data[o + 1] = 240; out.data[o + 2] = 245; } out.data[o + 3] = 255; }
  g.putImageData(out, 0, 0);
  return { f, preview: c.toDataURL('image/jpeg', 0.85) };
}
function scanRank(photos, idx) {
  return idx.map(p => {
    const s = photos.map(ph => likeness(ph.f, p.f)).sort((a, b) => b - a);
    const score = s.length > 1 ? 0.7 * s[0] + 0.3 * (s.reduce((t, v) => t + v, 0) / s.length) : s[0];   // the best photo counts most
    return { ...p, score };
  }).sort((a, b) => b.score - a.score).slice(0, 12);
}

/* ================= the window ================= */
const S = { host: null, index: null, indexOf: null, photos: [], results: [], run: 0 };

// part pictures -> features, kept until the user changes
async function buildIndex(progress) {
  const list = await S.host.parts();
  if (S.index && S.indexOf === list) return S.index;
  const run = S.run, idx = [];
  for (let k = 0; k < list.length; k++) {
    try { const d = scanPixels(await scanLoadImage(list[k].image)); idx.push({ ...list[k], f: featuresOf(d, scanCutout(d)) }); } catch {}
    if (k % 4 === 0) { progress?.(k / list.length); await new Promise(r => setTimeout(r)); }
    if (run !== S.run) return [];                       // signed out meanwhile
  }
  S.index = idx; S.indexOf = list; return idx;
}

// photo file -> small JPEG in memory (the browser turns it the right way up)
async function readPhoto(file, max = 1200) {
  const url = URL.createObjectURL(file);
  try {
    const im = await scanLoadImage(url), k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas');
    c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  } finally { URL.revokeObjectURL(url); }
}
async function refresh(p) { const r = await scanAnalyse(p.src, p.box); p.f = r.f; p.preview = r.preview; }

function open(host) {
  S.host = host;
  let el = $('#scanapp');
  if (!el) { el = document.createElement('div'); el.id = 'scanapp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Search with picture'); document.body.append(el); }
  el.hidden = false; draw();
}
function close() { const el = $('#scanapp'); if (el) el.hidden = true; }
// another user or signed out: forget photos and pictures
function reset() { close(); S.run++; Object.assign(S, { host: null, index: null, indexOf: null, photos: [], results: [] }); const el = $('#scanapp'); if (el) el.innerHTML = ''; }
addEventListener('keydown', e => { if (e.key === 'Escape') close(); });

const CAM = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 8h3l2-2.5h6L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.6"/></svg>';
function draw(view = S.results.length ? 'results' : 'photos', at = 0, error = '') {
  const el = $('#scanapp'), P = S.photos, H = S.host;
  const head = t => `<div class="sc-head"><span class="sc-icon">${CAM}</span><span>${t}</span><span class="spacer"></span><button type="button" class="sc-x" data-sc="close" title="Close" aria-label="Close">✕</button></div>`;
  if (view === 'photos') {
    const input = (cls, text, more) => `<label class="${cls}">${text}<input type="file" accept="image/*" ${more} class="sc-file" data-add></label>`;
    el.innerHTML = `<div class="sc-panel">${head('Search with picture')}
      <div class="sc-body">
        <p class="sc-hint">Add <b>1–5 photos of the same part</b>, from different sides. One clean part on a plain background of another colour works best (wood is better than white). Tap a photo to mark the part with a box.</p>
        ${error ? `<div class="err sc-err">${esc(error)}</div>` : ''}
        ${touch && P.length < MAX ? input('sc-shoot', `${CAM} Take a photo`, 'capture="environment"') : ''}
        <div class="sc-photos">${P.map((p, i) => `<div class="sc-ph"><img src="${p.preview || p.src}" alt="Photo ${i + 1}" data-sc="box" data-i="${i}" title="Mark the part"><button type="button" class="sc-rm" data-sc="rm" data-i="${i}" title="Remove" aria-label="Remove photo ${i + 1}">✕</button>${p.box ? '<span class="sc-tag">box</span>' : ''}</div>`).join('')}
          ${P.length < MAX ? input('sc-add', `＋<span>${touch ? 'From gallery' : P.length ? 'Add photo' : 'Add photos'}</span>`, 'multiple') : ''}</div>
        <div class="sc-note">${P.length ? 'Grey = background that is ignored. ' : ''}Your photos stay on this device: nothing is uploaded.</div>
      </div>
      <div class="sc-foot"><button type="button" class="sc-go" data-sc="find" ${P.length ? '' : 'disabled'}>Find part</button></div></div>`;
  } else if (view === 'box') {
    const p = P[at];
    el.innerHTML = `<div class="sc-panel">${head('Mark the part')}
      <div class="sc-body"><p class="sc-hint">Drag a box around the part. Only what is inside the box is compared.</p>
        <div class="sc-boxwrap"><img src="${p.src}" alt="" id="scboximg" draggable="false"><div id="scbox" ${p.box ? '' : 'hidden'}></div></div></div>
      <div class="sc-foot"><button type="button" class="sc-sec" data-sc="clearbox" data-i="${at}">No box</button><button type="button" class="sc-go" data-sc="donebox" data-i="${at}">Done</button></div></div>`;
    scanBoxEditor(p);
  } else {
    const R = S.results, cur = R[at], places = cur ? H.where(cur.partNo) : [], pct = r => `<span class="sc-pct" title="How much the pictures look alike">${Math.round(r.score * 100)}%</span>`;
    el.innerHTML = `<div class="sc-panel">${head('Parts that look alike')}
      <div class="sc-body">
        ${cur ? `<p class="sc-hint">The % says how much the pictures look alike, not how sure the match is. A picture does not show the size: <b>check bolts, nuts and similar parts in the drawing before you order.</b></p>
          <div class="sc-car"><button type="button" class="sc-nav" data-sc="prev" aria-label="Previous" ${at ? '' : 'disabled'}>‹</button>
            <span class="sc-big"><img src="${esc(cur.image)}" alt="${esc(cur.desc)}" data-sc="open" title="Open the drawing"><img class="sc-mine" src="${P[0]?.src || ''}" alt="Your photo" title="Your photo"></span>
            <button type="button" class="sc-nav" data-sc="next" aria-label="Next" ${at < R.length - 1 ? '' : 'disabled'}>›</button></div>
          <div class="sc-dots">${R.map((_, k) => `<i class="${k === at ? 'on' : ''}" data-sc="dot" data-i="${k}"></i>`).join('')}</div>
          <div class="sc-main"><b>${esc(cur.partNo)}</b> ${esc(cur.desc)}${pct(cur)}</div>
          <div class="sc-acts"><button type="button" class="sc-open" data-sc="open">Open in drawing ›</button>${H.basket ? `<button type="button" class="add${H.basket.has(cur.partNo) ? ' in' : ''}" data-sc="basket">${H.basket.has(cur.partNo) ? '✓ In basket' : '+ Basket'}</button>` : ''}</div>
          ${places.length > 1 ? `<div class="sc-where"><span class="muted">Shown in ${places.length} drawings:</span>${places.slice(0, 6).map((t, k) => `<a data-sc="open" data-k="${k}">${esc(t)}</a>`).join('')}</div>` : ''}
          <div class="sc-list">${R.map((r, k) => `<div class="sc-row ${k === at ? 'on' : ''}" data-sc="row" data-i="${k}"><img src="${esc(r.image)}" alt=""><span><b>${esc(r.partNo)}</b><br><span class="small muted">${esc(r.desc)}</span></span>${pct(r)}</div>`).join('')}</div>`
        : '<p class="muted">There are no part pictures yet in the products you can open.</p>'}
      </div>
      <div class="sc-foot"><button type="button" class="sc-sec" data-sc="edit">Change photos</button><button type="button" class="sc-go" data-sc="new">New search</button></div></div>`;
  }
  el.onclick = async e => {
    const b = e.target.closest('[data-sc]'); if (!b) { if (e.target === el) close(); return; }
    const a = b.dataset.sc, i = +b.dataset.i;
    if (a === 'close') close();
    else if (a === 'rm') { P.splice(i, 1); S.results = []; draw('photos'); }
    else if (a === 'box') draw('box', i);
    else if (a === 'clearbox' || a === 'donebox') { if (a === 'clearbox') P[i].box = null; S.results = []; await refresh(P[i]); draw('photos'); }
    else if (a === 'find') {
      const run = S.run; b.disabled = true; b.textContent = 'Reading part pictures…';
      try {
        const idx = await buildIndex(f => b.textContent = `Reading part pictures… ${Math.round(f * 100)}%`); if (run !== S.run) return;
        S.results = scanRank(P.filter(p => p.f), idx); draw('results');
      } catch (er) { if (run === S.run) draw('photos', 0, er.message); }
    }
    else if (a === 'prev' || a === 'next') draw('results', at + (a === 'next' ? 1 : -1));
    else if (a === 'dot') draw('results', i);
    else if (a === 'edit') { S.results = []; draw('photos'); }
    else if (a === 'new') { S.photos = []; S.results = []; draw('photos'); }
    else if (a === 'open' || a === 'row') { const pn = S.results[a === 'row' ? i : at].partNo; close(); H.open(pn, +(b.dataset.k || 0)); }
    else if (a === 'basket') { H.basket.add(S.results[at].partNo); b.classList.add('in'); b.textContent = '✓ In basket'; }
  };
  el.querySelectorAll('[data-add]').forEach(add => add.onchange = async () => {
    const run = S.run, files = [...add.files]; let bad = '';
    for (const file of files) {
      if (P.length >= MAX) { bad = `Only ${MAX} photos at a time.`; break; }
      try { const p = { src: await readPhoto(file), box: null }; await refresh(p); if (run !== S.run) return; P.push(p); } catch { bad = `${file.name}: this file could not be read as a picture.`; }
    }
    S.results = []; draw('photos', 0, bad);
  });
}
function scanBoxEditor(p) {
  const img = $('#scboximg'), box = $('#scbox');
  const show = b => { if (!b) { box.hidden = true; return; } box.hidden = false; Object.assign(box.style, { left: b[0] * 100 + '%', top: b[1] * 100 + '%', width: (b[2] - b[0]) * 100 + '%', height: (b[3] - b[1]) * 100 + '%' }); };
  show(p.box);
  const pt = e => { const r = img.getBoundingClientRect(); return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))]; };
  let start = null;
  img.parentElement.onpointerdown = e => { e.preventDefault(); img.parentElement.setPointerCapture(e.pointerId); start = pt(e); };
  img.parentElement.onpointermove = e => { if (!start) return; const q = pt(e); show([Math.min(start[0], q[0]), Math.min(start[1], q[1]), Math.max(start[0], q[0]), Math.max(start[1], q[1])]); };
  img.parentElement.onpointerup = e => { if (!start) return; const q = pt(e), b = [Math.min(start[0], q[0]), Math.min(start[1], q[1]), Math.max(start[0], q[0]), Math.max(start[1], q[1])]; start = null;
    if (b[2] - b[0] > 0.04 && b[3] - b[1] > 0.04) p.box = b; show(p.box); };
}

window.PhotoSearch = { open, close, reset, compare: { scanLoadImage, scanPixels, scanCutout, featuresOf, scanAnalyse, scanRank } };
})();
