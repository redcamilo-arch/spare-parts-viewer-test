/* Spare Parts Viewer: browse products → assemblies → drawings with balloons, and fill a basket. */
(function () {
  const B = window.Backend, CFG = window.VIEWER_CONFIG || {};
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');

  const S = { profile: undefined, authView: 'signin', authMsg: '', front: null, product: null, asm: null, sheet: 0, sel: null, open: new Set(), basket: [], recovery: false, tab: 'draw' };
  const can = r => S.profile?.rights?.[r] ?? true;   // rights set by the administrator; without a list everything is allowed
  const MAIL = CFG.contactEmail || '';
  const touch = matchMedia('(pointer: coarse)').matches;
  const mobile = () => matchMedia('(max-width: 720px)').matches;
  const mailto = (subject, body) => `mailto:${encodeURIComponent(MAIL)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  document.title = CFG.title || document.title; $('#brandName').textContent = CFG.title || 'Spare Parts Viewer';

  function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toast._t); toast._t = setTimeout(() => el.hidden = true, 2400); }

  /* ================= session ================= */
  B.on(ev => {
    if (ev.type === 'recovery') { S.recovery = true; S.authView = 'recovery'; return render(); }
    if (ev.type === 'error') { S.authMsg = ev.message; S.profile = null; return render(); }
    if (ev.type === 'session') {
      const changed = (S.profile?.id) !== (ev.profile?.id);
      S.profile = ev.profile;
      if (changed) { loadBasket(); S.front = null; S.product = null; S.catalog = null; $('#gq').value = ''; window.PhotoSearch?.reset(); }
      render();
    }
  });

  $('#signOutBtn').onclick = () => { closeBasket(); B.signOut(); };
  $('#basketBtn').onclick = () => openBasket();
  const closeBasket = () => { $('#basket').hidden = true; const s = $('.scrim'); if (s) s.hidden = true; };
  window.addEventListener('hashchange', () => { closeBasket(); window.PhotoSearch?.close(); render(); });
  $('#gsearch').onsubmit = e => { e.preventDefault(); const q = $('#gq').value.trim(); if (q) { $('#gq').blur(); location.hash = '#/search?q=' + encodeURIComponent(q); } };
  $('#scanbtn').onclick = () => photoSearch();

  function header() {
    const p = S.profile, inside = p && p.status === 'approved' && !S.recovery;
    $('#topNav').hidden = !p;
    document.body.classList.toggle('gate', !inside);
    $('#basketBtn').hidden = !inside || !can('basket');
    document.body.classList.toggle('nobasket', !can('basket'));
    $('#gsearch').hidden = !inside;
    $('#scanbtn').hidden = !can('photo') || !window.PhotoSearch;
    $('#adminLink').hidden = !(inside && p.is_admin && B.caps.admin);
    $('#userBox').textContent = p ? (p.name || p.email) : '';
    $('#userBox').title = p?.email || '';
    $('#basketCount').textContent = S.basket.reduce((s, l) => s + l.qty, 0);
  }

  async function render() {
    header();
    if (S.profile === undefined) return;               // still starting
    if (S.recovery) return authScreen();
    if (!S.profile) return authScreen();
    if (S.profile.status !== 'approved') return waitScreen();
    const parts = location.hash.replace(/^#\/?/, '').split('?')[0].split('/').filter(Boolean).map(decodeURIComponent);
    try {
      if (parts[0] === 'admin' && S.profile.is_admin) return await adminView(parts[1] || 'users');
      if (parts[0] === 'p' && parts[1]) return await productView(parts[1], parts[2]);
      if (parts[0] === 'c' && parts[1]) return await cardView(parts[1]);
      if (parts[0] === 'search') return await searchView(new URLSearchParams(location.hash.split('?')[1] || '').get('q') || '');
      return await homeView();
    } catch (e) { app.innerHTML = `<div class="page"><div class="err">${esc(e.message)}</div><p><a class="btn" href="#/">Back to products</a></p></div>`; }
  }

  /* ================= sign in / create account ================= */
  function authScreen() {
    const v = S.authView, msg = S.authMsg ? `<div class="${S.authOk ? 'ok' : 'err'}">${esc(S.authMsg)}</div>` : '';
    const noAcc = !B.caps.accounts;
    let body;
    if (v === 'signup') body = `
      <h1>Create account</h1><p class="lead">Your account is activated after we review it.</p>${msg}
      <form id="f" autocomplete="on">
        <label>Name<input name="name" required autocomplete="name"></label>
        <label>Company<input name="company" required autocomplete="organization"></label>
        <label>Email<input name="email" type="email" required autocomplete="email"></label>
        <label>Phone (optional)<input name="phone" type="tel" autocomplete="tel"></label>
        <div class="row2"><label>Password<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
        <label>Repeat password<input name="password2" type="password" minlength="8" required autocomplete="new-password"></label></div>
        <button class="btn primary" type="submit">Create account</button>
      </form><div class="links"><a data-v="signin">I already have an account</a></div>`;
    else if (v === 'forgot') body = `
      <h1>Forgot password</h1><p class="lead">We will email you a link to choose a new password.</p>${msg}
      <form id="f"><label>Email<input name="email" type="email" required autocomplete="email"></label>
        <button class="btn primary" type="submit">Send link</button></form>
      <div class="links"><a data-v="signin">Back to sign in</a></div>`;
    else if (v === 'recovery') body = `
      <h1>New password</h1><p class="lead">Choose a new password for your account.</p>${msg}
      <form id="f"><label>New password<input name="password" type="password" minlength="8" required autocomplete="new-password"></label>
        <label>Repeat password<input name="password2" type="password" minlength="8" required autocomplete="new-password"></label>
        <button class="btn primary" type="submit">Save password</button></form>`;
    else if (v === 'checkmail') body = `
      <div class="big">✉️</div><h1>Check your email</h1>
      <p class="lead">${esc(S.authMsg)}</p>
      <div class="links"><a data-v="signin">Back to sign in</a></div>`;
    else body = `
      <h1>Sign in</h1><p class="lead">Spare parts drawings and basket.</p>${msg}
      <form id="f" autocomplete="on">
        <label>Email<input name="email" type="email" required autocomplete="username"></label>
        <label>Password<input name="password" type="password" required autocomplete="current-password"></label>
        <button class="btn primary" type="submit">Sign in</button>
      </form>
      ${noAcc ? '<p class="small muted">No login or forgot your password? Ask the person who gave you this link.</p>' : '<div class="links"><a data-v="signup">Create account</a><a data-v="forgot">Forgot password?</a></div>'}`;
    app.innerHTML = `<div class="page"><div class="card auth">${body}</div></div>`;
    $$('[data-v]', app).forEach(a => a.onclick = () => { S.authView = a.dataset.v; S.authMsg = ''; S.authOk = false; authScreen(); });
    const f = $('#f'); if (!f) return;
    $('input', f)?.focus();
    f.onsubmit = async e => {
      e.preventDefault();
      const d = Object.fromEntries(new FormData(f)), btn = $('button[type=submit]', f);
      if ((v === 'signup' || v === 'recovery') && d.password !== d.password2) { S.authMsg = 'The two passwords are not the same.'; S.authOk = false; return authScreen(); }
      btn.disabled = true;
      try {
        if (v === 'signin') { await B.signIn(d.email, d.password); S.authMsg = ''; }
        else if (v === 'signup') {
          const r = await B.signUp(d);
          S.authView = 'checkmail';
          S.authMsg = r.needsConfirmation
            ? `We sent a confirmation link to ${d.email}. Open it to confirm your email. After that we review your account and let you know when it is active.`
            : 'Your account was created. We review it and let you know when it is active.';
        }
        else if (v === 'forgot') { await B.resetPassword(d.email); S.authMsg = 'If there is an account with this email, a link is on its way.'; S.authOk = true; }
        else if (v === 'recovery') { await B.setNewPassword(d.password); S.recovery = false; S.authView = 'signin'; toast('Password saved'); history.replaceState(null, '', location.pathname); S.profile = await B.refreshProfile(); }
      } catch (er) { S.authMsg = er.message; S.authOk = false; }
      render();
    };
  }

  function waitScreen() {
    const p = S.profile, blocked = p.status === 'blocked';
    app.innerHTML = `<div class="page"><div class="card auth">
      <div class="big">${blocked ? '⛔' : '⏳'}</div>
      <h1>${blocked ? 'Account not active' : 'Waiting for approval'}</h1>
      <p class="lead">${blocked ? 'This account does not have access. Please contact us if you think this is a mistake.'
        : `Thank you, ${esc(p.name || p.email)}. Your account is being reviewed. You will get an email when it is active.`}</p>
      ${blocked ? '' : '<button class="btn" id="again">Check again</button>'}
    </div></div>`;
    const a = $('#again'); if (a) a.onclick = async () => { S.profile = await B.refreshProfile(); render(); };
  }

  /* ================= front page: the same as in the portal, with this user's padlocks ================= */
  const FD = window.ForsideDesign, padlock = D => D.locked.note || D.locked.label || 'Locked';
  async function loadFront() { if (!S.front) S.front = await B.front(); return S.front; }
  const attrs = look => { const D = FD.get(look); return `class="forside${D.shadow ? '' : ' noshadow'}${D.upper ? ' tupper' : ''}${D.line ? ' tline' : ''}" style="${esc(FD.vars(look))}"`; };
  // pictures arrive after the page is shown
  const fillPics = (root, refs) => $$('img[data-pic]', root).forEach(im => B.picture(refs.get(im.dataset.pic)).then(u => { im.src = u; }).catch(() => im.remove()));

  function cardHtml(c, look, side) {
    const D = FD.get(look), E = FD.card(D, c.id, side), shut = !B.isOpen(c.id), tag = shut ? 'div' : 'a', top = E.titleTop && !E.side;
    const href = c.roots.length === 1 ? '#/p/' + encodeURIComponent(c.roots[0].unit) : '#/c/' + encodeURIComponent(c.id);
    return `<${tag} class="pcard${shut ? ' plocked' : ''}${E.side ? ' pside' : ''}${top ? ' ctop' : ''}${E.upper ? ' cupper' : ''}${E.line ? ' cline' : ''}" style="${esc(FD.cardVars(E))}" ${shut ? `title="${esc(padlock(D))}"` : `href="${esc(href)}" title="Open ${esc(c.name)}"`}>
      ${top ? `<div class="phead"><b>${esc(c.name)}</b></div>` : ''}<div class="pphoto">${c.photo ? `<img data-pic="${esc(c.photo.f)}" alt="">` : '<span class="pnone">⚙</span>'}${shut && D.locked.icon ? '<span class="plock">🔒</span>' : ''}</div>
      <div class="pbody">${c.series ? `<div class="pseries">${esc(c.series)}</div>` : ''}${top ? '' : `<b>${esc(c.name)}</b>`}${shut && D.locked.label ? ` <span class="lockb">${esc(D.locked.label)}</span>` : ''}
        ${c.description && E.showText ? `<p>${esc(c.description)}</p>` : ''}${shut && D.locked.note ? `<div class="pnote">${esc(D.locked.note)}</div>` : ''}</div></${tag}>`;
  }
  async function homeView() {
    const { look, cards } = await loadFront(), D = FD.get(look), fix = D.cardH ? ' ffix' : '';
    const grid = list => `<div class="pgrid${fix}">${list.map(c => cardHtml(c, look, false)).join('')}</div>`;
    let html;
    if (D.layout !== 'free') html = grid(cards);
    else {
      const A = FD.arrange(cards, look);
      html = `<div class="ffree" style="--rows:${A.rows.join(' ')}">${A.items.map(({ m, mod, box: [c, r, w, h] }) => `<div class="fslot${mod ? ' fmod f' + mod.type : ''}${h > 1 ? ' ftall' : ''}${D.cardH || Array.from({ length: h }, (_, i) => r + i).some(x => D.rowH[x]) ? ' ffix' : ''}" style="--a:${r + 1}/${c + 1}/span ${h}/span ${w}">${m ? cardHtml(m, look, D.colCard[c] === 'side') : mod.type === 'title' ? `<h3 class="fcolh"><span>${esc(mod.text) || '&nbsp;'}</span></h3>` : ''}</div>`).join('')}</div>
        ${A.rest.length ? `<div class="frest">${D.rest ? `<h3 class="fcolh"><span>${esc(D.rest)}</span></h3>` : ''}${grid(A.rest)}</div>` : ''}`;
    }
    app.innerHTML = `<div class="page"><div ${attrs(look)}>${cards.length ? html : '<p class="muted">No products yet.</p>'}</div></div>`;
    fillPics(app, new Map(cards.filter(c => c.photo).map(c => [c.photo.f, c.photo])));
  }

  /* a combined product: choose the version. A product without drawings: its photo and text */
  async function cardView(id) {
    const { look, cards } = await loadFront(), c = cards.find(x => x.id === id), D = FD.get(look), here = location.hash;
    if (!c) return void (location.hash = '#/');
    if (!B.isOpen(id)) return void (app.innerHTML = `<div class="page"><div class="card plockpage"><h2>🔒 ${esc(c.name)}</h2><p class="muted">${esc(padlock(D))}</p><a class="btn" href="#/">‹ All products</a></div></div>`);
    const refs = new Map(), head = sub => `<div class="fhead"><a class="btn sm" href="#/">‹ All products</a><h1>${esc(c.name)}</h1><span class="muted">${sub}</span></div>`;
    if (!c.roots.length) {
      if (c.photo) refs.set(c.photo.f, c.photo);
      app.innerHTML = `<div class="page">${head('')}<div class="card prodone">${c.photo ? `<img data-pic="${esc(c.photo.f)}" alt="">` : ''}<div>${c.description ? `<p>${esc(c.description)}</p>` : ''}<p class="muted">There are no interactive drawings of this product yet.</p></div></div></div>`;
      return fillPics(app, refs);
    }
    const units = await Promise.all(c.roots.map(r => B.isOpen(r.unit) ? B.unit(r.unit) : null)); if (location.hash !== here) return;
    app.innerHTML = `<div class="page">${head('Choose your version')}<div class="pkver">${c.roots.map((r, n) => {
      const u = units[n], name = esc(r.label || r.title), sub = `<small>${esc(r.number)} · ${esc(r.title)}</small>`, grp = r.group ? ` <span class="lockb">${esc(r.group)}</span>` : '';
      if (!u) return `<section class="pkv shut" title="${esc(padlock(D))}"><div class="pkvtop"><div class="pkvimg">🔒</div><div><b>${name}</b>${grp}${sub}<small>${esc(padlock(D))}</small></div></div></section>`;
      const a = u.assemblies.find(x => x.id === u.main), pic = a.sheets[0]?.pic, L = x => `#/p/${encodeURIComponent(r.unit)}/${encodeURIComponent(x)}`; if (pic) refs.set(pic.f, pic);
      const subs = [...new Map(a.items.filter(i => i.sub).map(i => [i.sub, i])).values()];
      return `<section class="pkv"><a class="pkvtop" href="${L(u.main)}"><div class="pkvimg">${pic ? `<img data-pic="${esc(pic.f)}" ${a.sheets[0].rotate === 90 ? 'class="r90"' : ''} alt="">` : '⚙'}</div><div><b>${name}</b>${grp}${sub}</div><span class="pkvgo">›</span></a>
        <div class="pkvidx"><h4>Contents</h4>${subs.map(i => `<a href="${L(i.sub)}"><span>${esc(i.desc)}</span><span class="muted">${esc(i.partNo)}</span></a>`).join('') || '<p class="muted small">No sub-assemblies</p>'}</div></section>`; }).join('')}</div></div>`;
    fillPics(app, refs);
  }

  /* ================= search over everything this user may open: by text and by photo ================= */
  // every part once, with its picture and all the places where it is used: Map(part no. -> { partNo, desc, image, at: [{ unit, asm, pos, ... }] })
  function loadCatalog() {
    const load = async () => {
      const { cards } = await loadFront(), map = new Map();
      const roots = cards.flatMap(c => c.roots.map(r => ({ c, r }))).filter(({ r }) => B.isOpen(r.unit));
      const units = await Promise.all(roots.map(async ({ c, r }) => { const u = await B.unit(r.unit); return { c, r, u, pics: u.thumbs ? await B.json(u.thumbs).catch(() => ({})) : {} }; }));
      const put = (partNo, desc, pics, at) => {
        let x = map.get(partNo); if (!x) map.set(partNo, x = { partNo, desc, image: '', at: [] });
        x.desc ||= desc; x.image ||= pics[partNo] || '';
        if (!x.at.some(y => y.unit === at.unit && y.asm === at.asm)) x.at.push(at);
      };
      for (const { c, r, u, pics } of units) {
        const productName = c.roots.length > 1 ? `${c.name} ${r.label || r.title}` : c.name;
        const at = (a, pos) => ({ unit: u.id, asm: a.id, pos, productName, number: a.number, title: a.title });
        for (const a of u.assemblies) for (const i of a.items) put(i.partNo, i.desc, pics, at(a, i.pos));
        const used = new Set(u.assemblies.flatMap(a => a.items.map(i => i.partNo)));
        for (const a of u.assemblies) if (!used.has(a.number)) put(a.number, a.title, pics, at(a, null));   // top levels: not a line of any list
      }
      return map;
    };
    return S.catalog ||= load().catch(e => { S.catalog = null; throw e; });
  }
  // the product that is open now comes first
  const placesOf = x => [...x.at].sort((a, b) => (b.unit === S.product?.id) - (a.unit === S.product?.id));
  const placeText = t => `${t.productName} › ${t.title}${t.pos != null ? ' · pos ' + t.pos : ''}`;
  function goTo(t) {
    S.pendingSel = t.pos; S.pendingPick = true; S.tab = 'draw';
    const h = `#/p/${encodeURIComponent(t.unit)}/${encodeURIComponent(t.asm)}`;
    if (location.hash === h) render(); else location.hash = h;
  }
  const canAdd = x => x.at.some(t => t.pos != null);
  function addFound(x) {
    const t = placesOf(x).find(y => y.pos != null); if (!t) return;
    addToBasket({ partNo: x.partNo, desc: x.desc, product: t.unit, productName: t.productName, assembly: t.number, assemblyTitle: t.title, pos: t.pos });
  }

  async function searchView(text) {
    const here = location.hash, words = text.toLowerCase().split(/\s+/).filter(Boolean), MAX = 100, FEW = 3;
    $('#gq').value = text;
    app.innerHTML = '<div class="loading">Searching…</div>';
    const all = words.length ? [...(await loadCatalog()).values()] : []; if (location.hash !== here) return;
    const t = words.join(' '), rank = x => { const n = x.partNo.toLowerCase(); return n === t ? 0 : n.startsWith(t) ? 1 : 2; };
    const hits = all.filter(x => { const s = `${x.partNo} ${x.desc}`.toLowerCase(); return words.every(w => s.includes(w)); }).sort((a, b) => rank(a) - rank(b));
    app.innerHTML = `<div class="page"><div class="found"><h1>Search</h1>
      <p class="muted">${hits.length ? `${hits.length} part${hits.length > 1 ? 's' : ''} for “${esc(text)}”${hits.length > MAX ? `, the first ${MAX} are shown` : ''}` : `No part found for “${esc(text)}” in the products you can open.`}</p>
      ${!hits.length && can('photo') && window.PhotoSearch ? '<p><button class="btn" id="tryphoto" type="button">Search with a picture instead</button></p>' : ''}
      ${hits.slice(0, MAX).map((x, k) => { const P = placesOf(x); return `<div class="card fpart"><div class="fpic">${x.image ? `<img src="${esc(x.image)}" alt="">` : '<span class="pnone">⚙</span>'}</div>
        <div class="ftext"><b>${esc(x.partNo)}</b> ${esc(x.desc)}<div class="fat">${P.map((y, n) => `<a data-go="${k}.${n}" ${n >= FEW ? 'hidden' : ''}>${esc(placeText(y))}</a>`).join('')}${P.length > FEW ? `<button type="button" class="fmore">+ ${P.length - FEW} more</button>` : ''}</div></div>
        ${canAdd(x) ? `<button class="add${inBasket(x.partNo) ? ' in' : ''}" data-fadd="${k}" data-pn="${esc(x.partNo)}" title="Add to basket">${inBasket(x.partNo) ? '✓ In basket' : '+ Basket'}</button>` : ''}</div>`; }).join('')}</div></div>`;
    const lists = hits.slice(0, MAX).map(placesOf);
    $$('[data-go]', app).forEach(a => { const [k, n] = a.dataset.go.split('.'), y = lists[k][n]; a.href = `#/p/${encodeURIComponent(y.unit)}/${encodeURIComponent(y.asm)}`; a.onclick = e => { if (e.ctrlKey || e.metaKey || e.shiftKey) return; e.preventDefault(); goTo(y); }; });
    $$('.fmore', app).forEach(b => b.onclick = () => { $$('a[hidden]', b.parentElement).forEach(a => a.hidden = false); b.remove(); });
    $$('[data-fadd]', app).forEach(b => b.onclick = () => { addFound(hits[b.dataset.fadd]); b.classList.add('in'); b.textContent = '✓ In basket'; });
    const tp = $('#tryphoto', app); if (tp) tp.onclick = photoSearch;
  }

  // the photo stays in the browser; it is compared with the part pictures of the open products only (photo-search.js)
  function photoSearch() {
    let map = null;
    PhotoSearch.open({
      parts: async () => { map = await loadCatalog(); return map.pictured ||= [...map.values()].filter(x => x.image); },
      where: pn => placesOf(map.get(pn)).map(placeText),
      open: (pn, k) => goTo(placesOf(map.get(pn))[k]),
      basket: can('basket') ? { has: inBasket, add: pn => addFound(map.get(pn)) } : null,
    });
  }

  /* ================= product: tree + drawing + parts list ================= */
  async function loadProduct(id) {
    if (S.product?.id === id) return S.product;
    const p = { ...await B.unit(id) }, c = (await loadFront()).cards.find(x => x.id === p.card), v = c?.roots.find(r => r.unit === id);
    p.cardName = c?.name || ''; p.versions = c?.roots.length || 1; p.label = p.versions > 1 ? v?.label || v?.title || '' : '';
    p.name = p.label ? `${p.cardName} ${p.label}` : p.cardName;
    p.photos = p.thumbs ? await B.json(p.thumbs).catch(() => ({})) : {};   // pictures of parts, by part number
    p.byNo = new Map(p.assemblies.map(a => [a.id, a]));
    // structure: parent of each assembly, walking from the main view
    p.parent = new Map(); p.children = new Map();
    const walk = (n, seen) => {
      const a = p.byNo.get(n); if (!a) return [];
      const kids = [...new Set(a.items.filter(i => i.sub && p.byNo.has(i.sub) && !seen.has(i.sub)).map(i => i.sub))];
      p.children.set(n, kids);
      for (const k of kids) { if (!p.parent.has(k)) p.parent.set(k, n); }
      for (const k of kids) if (!p.children.has(k)) walk(k, new Set([...seen, k]));
      return kids;
    };
    walk(p.main, new Set([p.main]));
    p.others = p.assemblies.filter(a => a.id !== p.main && !p.parent.has(a.id)).map(a => a.id);
    S.product = p; S.open = new Set([p.main]); S.asm = null;
    return p;
  }
  const pathTo = (p, n) => { const out = []; for (let x = n, g = 0; x && g < 30 && !out.includes(x); x = p.parent.get(x), g++) out.unshift(x); return out; };

  async function productView(id, asmNo) {
    const p = await loadProduct(id);
    const n = asmNo && p.byNo.has(asmNo) ? asmNo : p.main;
    if (S.asm !== n) { S.asm = n; S.sheet = 0; S.sel = S.pendingSel ?? null; }
    // coming from a search: select the part, on the sheet that has its balloon
    const found = S.pendingSel, pick = S.pendingPick;
    if (found != null) { S.sel = found; S.sheet = Math.max(0, p.byNo.get(n).sheets.findIndex(s => (s.hotspots || []).some(h => h.pos === found))); }
    S.pendingSel = null; S.pendingPick = false;
    pathTo(p, n).forEach(x => S.open.add(x));
    const a = p.byNo.get(n);
    const prodName = p.name;

    app.innerHTML = `<div class="pv" data-tab="${S.tab}">
      <nav class="mtabs"><button data-tab="tree">☰ Structure</button><button data-tab="draw">🖼 Drawing</button><button data-tab="parts">≡ Parts <b>${a.items.length}</b></button></nav>
      <div class="pane treepane"><div class="tree">
        <h3>${esc(prodName)}</h3>
        <div class="search"><input id="q" type="search" placeholder="Search part no. or description" autocomplete="off"></div>
        <div id="results"></div>
        <ul>${treeNode(p, p.main, new Set())}</ul>
        ${p.others.length ? `<div class="other">Other drawings</div><ul>${p.others.map(x => treeNode(p, x, new Set())).join('')}</ul>` : ''}
      </div></div>
      <div class="drawing">
        <div class="crumbs"><a href="#/">Products</a><span class="sep">›</span>${p.versions > 1 ? `<a href="#/c/${encodeURIComponent(p.card)}">${esc(p.cardName)}</a><span class="sep">›</span>` : ''}${pathTo(p, n).map((x, i, arr) => i === arr.length - 1
          ? `<b>${esc(p.byNo.get(x).title)}</b>` : `<a href="#/p/${encodeURIComponent(p.id)}/${x}">${esc(p.byNo.get(x).title)}</a><span class="sep">›</span>`).join('')}</div>
        ${a.sheets.length > 1 ? `<div class="sheettabs">${a.sheets.map((s, i) => `<button data-sheet="${i}" class="${i === S.sheet ? 'on' : ''}">Sheet ${i + 1}</button>`).join('')}</div>` : ''}
        <div class="svgwrap" id="draw"></div>
        <div class="pick" id="pick" hidden></div>
      </div>
      <div class="pane parts">
        <div class="ph"><b>${esc(a.title)}</b><span class="small muted">${esc(a.number)}${a.rev ? ' · Rev ' + esc(a.rev) : ''} · ${a.items.length} lines</span></div>
        <div class="tablewrap"><table class="bom"><thead><tr><th class="pos">Pos</th><th>Part no.</th><th>Description</th><th class="q">Qty</th><th class="act"></th></tr></thead>
        <tbody>${a.items.map((i, k) => `<tr data-pos="${i.pos}" data-k="${k}">
          <td class="pos">${esc(i.pos)}</td><td class="pn">${esc(i.partNo)}${i.rev ? `<br><span class="small muted">Rev ${esc(i.rev)}</span>` : ''}</td>
          <td>${p.photos[i.partNo] ? `<img class="thumb" src="${esc(p.photos[i.partNo])}" alt="">` : ''}${esc(i.desc)}${i.sub ? ` <a class="open" href="#/p/${encodeURIComponent(p.id)}/${encodeURIComponent(i.sub)}" title="Open the drawing of this assembly">📂 Open</a>` : ''}</td>
          <td class="q">${esc(i.qty)}</td>
          <td class="act"><button class="add${inBasket(i.partNo) ? ' in' : ''}" data-add="${k}" data-pn="${esc(i.partNo)}" title="Add to basket">${inBasket(i.partNo) ? '✓ In basket' : '+ Basket'}</button></td></tr>`).join('')}</tbody></table></div>
      </div></div>`;

    // tree
    $$('.tree li > span', app).forEach(sp => sp.onclick = e => {
      const li = sp.parentElement, num = li.dataset.n;
      if (e.target.classList.contains('tw') && li.querySelector('ul')) { li.classList.toggle('closed'); li.classList.contains('closed') ? S.open.delete(num) : S.open.add(num); return; }
      S.tab = 'draw';
      if (num === S.asm) return setTab('draw');
      location.hash = `#/p/${encodeURIComponent(p.id)}/${encodeURIComponent(num)}`;
    });
    $('.tree li > span.cur', app)?.scrollIntoView({ block: 'nearest' });
    // phone: one pane at a time
    $$('.mtabs [data-tab]', app).forEach(b => b.onclick = () => setTab(b.dataset.tab));
    // search
    const q = $('#q'), res = $('#results');
    q.oninput = () => searchProduct(p, q.value, res);
    q.onkeydown = e => { if (e.key === 'Escape') { q.value = ''; res.innerHTML = ''; } };
    // sheets
    $$('[data-sheet]', app).forEach(b => b.onclick = () => { S.sheet = +b.dataset.sheet; productView(id, n); });
    // parts list
    $$('table.bom tbody tr', app).forEach(tr => {
      tr.onclick = e => { if (e.target.closest('button, a')) return; select(+tr.dataset.pos, false); };
      tr.ondblclick = () => { const i = a.items[tr.dataset.k]; if (i.sub) location.hash = `#/p/${encodeURIComponent(p.id)}/${encodeURIComponent(i.sub)}`; };
    });
    $$('[data-add]', app).forEach(b => b.onclick = () => {
      const i = a.items[b.dataset.add];
      addToBasket({ partNo: i.partNo, desc: i.desc, product: p.id, productName: prodName, assembly: a.number, assemblyTitle: a.title, pos: i.pos });
      b.classList.add('in'); b.textContent = '✓ In basket';
    });
    // drawing
    const sheet = a.sheets[S.sheet];
    if (!sheet) { $('#draw').innerHTML = '<div class="nodraw">No drawing for this assembly.</div>'; }
    else {
      const url = await B.picture(sheet.pic);
      if (S.asm !== n || !$('#draw')) return;                           // user moved on meanwhile
      drawSheet($('#draw'), sheet, url, new Set(a.items.filter(i => i.sub).map(i => i.pos)), pos => {
        const at = a.items.filter(i => i.pos === pos);
        if (at.length && at.every(i => i.sub)) location.hash = `#/p/${encodeURIComponent(p.id)}/${encodeURIComponent(at[0].sub)}`;
        else { select(pos, !mobile()); pickCard(p, a, prodName, pos); }
      });
    }
    if (S.sel != null) select(S.sel, true);
    if (pick && found != null && mobile()) sheet ? pickCard(p, a, prodName, found) : setTab('parts');
  }

  function setTab(t) {
    S.tab = t; const pv = $('.pv', app); if (pv) pv.dataset.tab = t;
    if (t === 'parts' && S.sel != null) $(`table.bom tr[data-pos="${S.sel}"]`, app)?.scrollIntoView({ block: 'center' });
  }

  // card over the drawing for the tapped balloon: part number, text and "+ Basket" right there
  function pickCard(p, a, prodName, pos) {
    const box = $('#pick', app); if (!box) return;
    const at = a.items.map((i, k) => [i, k]).filter(([i]) => i.pos === pos);
    if (!at.length) { box.hidden = true; return; }
    box.innerHTML = `<div class="pk-h"><b>Pos ${esc(pos)}</b><button class="x" title="Close">×</button></div>
      ${at.map(([i, k]) => { const used = p.assemblies.filter(x => x.id !== a.id && x.items.some(y => y.partNo === i.partNo));
        return `<div class="pk-l">${p.photos[i.partNo] ? `<img class="pk-img" src="${esc(p.photos[i.partNo])}" alt="">` : ''}<div><b>${esc(i.partNo)}</b> <span class="muted">· ${esc(i.qty)} pcs in this drawing</span><br>${esc(i.desc)}
        ${used.length ? `<br><span class="small muted">Also in: ${used.slice(0, 3).map(x => `<a href="#/p/${encodeURIComponent(p.id)}/${encodeURIComponent(x.id)}">${esc(x.title)}</a>`).join(', ')}${used.length > 3 ? ` +${used.length - 3}` : ''}</span>` : ''}</div>
        ${i.sub ? `<a class="btn sm" href="#/p/${encodeURIComponent(p.id)}/${encodeURIComponent(i.sub)}">📂 Open</a>` : ''}
        <button class="add${inBasket(i.partNo) ? ' in' : ''}" data-padd="${k}" data-pn="${esc(i.partNo)}">${inBasket(i.partNo) ? '✓ In basket' : '+ Basket'}</button></div>`; }).join('')}
      <button class="pk-list" type="button">Show in parts list ›</button>`;
    box.hidden = false;
    $('.x', box).onclick = () => { box.hidden = true; };
    $('.pk-list', box).onclick = () => { box.hidden = true; mobile() ? setTab('parts') : select(pos, true); };
    $$('[data-padd]', box).forEach(b => b.onclick = () => {
      const i = a.items[b.dataset.padd];
      addToBasket({ partNo: i.partNo, desc: i.desc, product: p.id, productName: prodName, assembly: a.number, assemblyTitle: a.title, pos: i.pos });
      $$(`[data-pn="${CSS.escape(i.partNo)}"]`, app).forEach(x => { x.classList.add('in'); x.textContent = '✓ In basket'; });
    });
  }

  function treeNode(p, n, seen) {
    const a = p.byNo.get(n); if (!a || seen.has(n)) return '';
    const kids = (p.children.get(n) || []).filter(k => p.parent.get(k) === n);
    const s2 = new Set([...seen, n]);
    return `<li data-n="${esc(n)}" class="${kids.length && !S.open.has(n) ? 'closed' : ''}"><span class="${n === S.asm ? 'cur' : ''}" title="${esc(a.number)}${a.rev ? ' rev ' + esc(a.rev) : ''}">
      <span class="tw">${kids.length ? (S.open.has(n) ? '▾' : '▸') : '·'}</span><span>${esc(a.title)}</span></span>
      ${kids.length ? `<ul>${kids.map(k => treeNode(p, k, s2)).join('')}</ul>` : ''}</li>`;
  }

  function searchProduct(p, text, host) {
    const t = text.trim().toLowerCase();
    if (t.length < 2) { host.innerHTML = ''; return; }
    const hits = [];
    for (const a of p.assemblies) {
      if (a.title.toLowerCase().includes(t) || a.number.includes(t)) hits.push({ a, title: true });
      for (const i of a.items) if (i.partNo.toLowerCase().includes(t) || i.desc.toLowerCase().includes(t)) hits.push({ a, i });
      if (hits.length > 60) break;
    }
    host.innerHTML = hits.length ? `<div class="results">${hits.slice(0, 60).map((h, k) => `<div data-h="${k}">${h.i
      ? `<b>${esc(h.i.partNo)}</b> ${esc(h.i.desc)}<br><span class="small muted">Pos ${esc(h.i.pos)} in ${esc(h.a.title)}</span>`
      : `📂 <b>${esc(h.a.title)}</b><br><span class="small muted">${esc(h.a.number)}</span>`}</div>`).join('')}</div>` : '<div class="results"><div class="muted">No match</div></div>';
    $$('[data-h]', host).forEach(d => d.onclick = () => {
      const h = hits[d.dataset.h];
      S.tab = mobile() && h.i ? 'parts' : 'draw';
      if (h.a.id === S.asm && h.i) { setTab(S.tab); return select(h.i.pos, true); }
      S.pendingSel = h.i ? h.i.pos : null;
      location.hash = `#/p/${encodeURIComponent(p.id)}/${encodeURIComponent(h.a.id)}`;
    });
  }

  function select(pos, scrollRow) {
    S.sel = pos;
    $$('table.bom tbody tr', app).forEach(tr => tr.classList.toggle('on', +tr.dataset.pos === pos));
    $$('#draw .hs', app).forEach(g => g.classList.toggle('on', +g.dataset.pos === pos));
    if (scrollRow) $(`table.bom tr[data-pos="${pos}"]`, app)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  /* drawing with balloons: wheel / buttons zoom, drag to pan, click a balloon */
  function drawSheet(host, sheet, url, asmPos, onPick) {
    const W = 1000, H = Math.round(1000 * sheet.h / sheet.w);
    const img = sheet.rotate === 90
      ? `<image href="${esc(url)}" x="0" y="0" width="${H}" height="${W}" transform="translate(${W},0) rotate(90)"/>`
      : `<image href="${esc(url)}" x="0" y="0" width="${W}" height="${H}"/>`;
    const hs = (sheet.hotspots || []).map(h => `<g class="hs${asmPos.has(h.pos) ? ' asm' : ''}" data-pos="${h.pos}" transform="translate(${h.x * W},${h.y * H})"><circle r="11"><title>Pos ${h.pos}</title></circle></g>`).join('');
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg"><rect width="${W}" height="${H}" fill="#fff"/>${img}${hs}</svg>
      <div class="zoom"><button data-z="1.3" title="Zoom in">+</button><button data-z="0.77" title="Zoom out">−</button><button data-z="0" title="Fit">⤢</button></div>
      <div class="hint">${touch ? 'Pinch: zoom · Drag: move · Tap' : 'Scroll: zoom · Drag: move ·'} <span class="lg-part">●</span> part: show in list · <span class="lg-asm">●</span> assembly: open its drawing</div>`;
    const svg = $('svg', host); let vb = [0, 0, W, H];
    const setVB = () => svg.setAttribute('viewBox', vb.join(' '));
    const scale = () => { const r = svg.getBoundingClientRect(); return { r, s: Math.max(vb[2] / r.width, vb[3] / r.height) }; };
    const toSvg = (cx, cy) => { const { r, s } = scale(); const ox = (r.width * s - vb[2]) / 2, oy = (r.height * s - vb[3]) / 2; return [vb[0] + (cx - r.left) * s - ox, vb[1] + (cy - r.top) * s - oy]; };
    const zoom = (f, cx, cy) => {
      if (!f) { vb = [0, 0, W, H]; return setVB(); }
      const r = svg.getBoundingClientRect(), [px, py] = toSvg(cx ?? r.left + r.width / 2, cy ?? r.top + r.height / 2);
      const nw = Math.min(W * 1.5, Math.max(60, vb[2] / f)), k = nw / vb[2];
      vb = [px - (px - vb[0]) * k, py - (py - vb[1]) * k, nw, vb[3] * k]; setVB();
    };
    svg.addEventListener('wheel', e => { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.clientX, e.clientY); }, { passive: false });
    $$('.zoom button', host).forEach(b => b.onclick = () => zoom(+b.dataset.z));
    // pointers: one finger/mouse pans, two fingers pinch-zoom
    const pts = new Map(); let drag = null, moved = false, pinch = null;
    svg.addEventListener('pointerdown', e => {
      svg.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) { drag = { x: e.clientX, y: e.clientY, vb: [...vb] }; moved = false; }
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag = null; moved = true; }
    });
    svg.addEventListener('pointermove', e => {
      if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch && pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoom(d / pinch, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); pinch = d; return; }
      if (!drag) return;
      const { s } = scale(), dx = (e.clientX - drag.x) * s, dy = (e.clientY - drag.y) * s;
      if (Math.abs(e.clientX - drag.x) + Math.abs(e.clientY - drag.y) > 4) { moved = true; svg.classList.add('panning'); }
      if (moved) { vb = [drag.vb[0] - dx, drag.vb[1] - dy, vb[2], vb[3]]; setVB(); }
    });
    const up = e => {
      pts.delete(e.pointerId); svg.classList.remove('panning');
      if (pts.size < 2) pinch = null;
      if (pts.size === 0) {
        if (drag && !moved) {
          // exact hit, or the nearest balloon within a finger's reach (small balloons on a phone)
          let g = document.elementFromPoint(e.clientX, e.clientY)?.closest('.hs');
          if (!g) {
            let best = 24 * 24;
            for (const h of $$('.hs', svg)) { const r = h.getBoundingClientRect(), dx = r.x + r.width / 2 - e.clientX, dy = r.y + r.height / 2 - e.clientY, d = dx * dx + dy * dy; if (d < best) { best = d; g = h; } }
          }
          if (g) onPick(+g.dataset.pos);
        }
        drag = null;
      }
    };
    svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
    svg.addEventListener('mouseover', e => { const g = e.target.closest('.hs'); if (g) $$('table.bom tbody tr').forEach(tr => tr.style.outline = +tr.dataset.pos === +g.dataset.pos ? '2px solid #f5c400' : ''); });
    svg.addEventListener('mouseout', () => $$('table.bom tbody tr').forEach(tr => tr.style.outline = ''));
  }

  /* ================= basket ================= */
  const bKey = () => 'viewer.basket.' + (S.profile?.id || 'anon');
  function loadBasket() { try { S.basket = JSON.parse(localStorage.getItem(bKey())) || []; } catch { S.basket = []; } header(); }
  function saveBasket() { localStorage.setItem(bKey(), JSON.stringify(S.basket)); header(); }
  const inBasket = pn => S.basket.some(l => l.partNo === pn);
  function addToBasket(line) {
    const l = S.basket.find(x => x.partNo === line.partNo);
    if (l) l.qty += 1; else S.basket.push({ ...line, qty: 1 });
    saveBasket();
    const b = $('#basketBtn'); b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
    toast(`${line.partNo} added to the basket`);
  }

  function openBasket(sent) {
    const d = $('#basket');
    let scrim = $('.scrim'); if (!scrim) { scrim = document.createElement('div'); scrim.className = 'scrim'; document.body.appendChild(scrim); }
    scrim.hidden = false; d.hidden = false;
    const close = () => {
      d.hidden = true; scrim.hidden = true;
      $$('[data-pn]', app).forEach(b => { const on = inBasket(b.dataset.pn); b.classList.toggle('in', on); b.textContent = on ? '✓ In basket' : '+ Basket'; });
    };
    scrim.onclick = close;
    const L = S.basket;
    d.innerHTML = `<div class="dh"><h2>Basket</h2><button class="x" title="Close">×</button></div>
      <div class="db">${sent ? `<div class="ok" style="margin:12px 0">${esc(sent)}</div>` : ''}
      ${L.length ? L.map((l, k) => `<div class="bline">
          <div class="d"><b>${esc(l.partNo)}</b> ${esc(l.desc)}<br><span class="small muted">${esc(l.productName)} › ${esc(l.assemblyTitle)}${l.pos != null ? ' · pos ' + esc(l.pos) : ''}</span></div>
          <span class="qty"><button data-m="${k}">−</button><input data-q="${k}" value="${l.qty}" inputmode="numeric"><button data-p="${k}">+</button></span>
          <button class="rm" data-rm="${k}" title="Remove">🗑</button></div>`).join('')
        : `<div class="empty">The basket is empty.<br><span class="small">Use <b>+ Basket</b> in a parts list to add parts.</span></div>`}</div>
      ${L.length ? `<div class="df">
        <input id="bref" placeholder="Your reference / machine serial no. (optional)" maxlength="120">
        <textarea id="bnote" placeholder="Note (optional)" maxlength="2000"></textarea>
        <div style="display:flex;gap:8px;justify-content:space-between;align-items:center">
          <span><button class="btn sm" id="bclear">Empty basket</button>${can('download') ? ' <button class="btn sm" id="bcsv" title="Download the list for Excel">⬇ List</button>' : ''}</span>
          <button class="btn primary" id="bsend">Send request (${L.reduce((s, l) => s + l.qty, 0)} pcs)</button></div>
        <span class="small muted">We reply by email with price and delivery time.</span></div>` : ''}`;
    $('.x', d).onclick = close;
    const set = (k, q) => { q = Math.max(1, Math.min(9999, Math.round(+q || 1))); L[k].qty = q; saveBasket(); openBasket(); };
    $$('[data-m]', d).forEach(b => b.onclick = () => set(+b.dataset.m, L[b.dataset.m].qty - 1));
    $$('[data-p]', d).forEach(b => b.onclick = () => set(+b.dataset.p, L[b.dataset.p].qty + 1));
    $$('[data-q]', d).forEach(i => i.onchange = () => set(+i.dataset.q, i.value));
    $$('[data-rm]', d).forEach(b => b.onclick = () => { L.splice(+b.dataset.rm, 1); saveBasket(); openBasket(); });
    const clr = $('#bclear', d); if (clr) clr.onclick = () => { if (confirm('Remove all parts from the basket?')) { S.basket = []; saveBasket(); openBasket(); } };
    const csv = () => {
      const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
      const rows = [['Qty', 'Part no.', 'Description', 'Product', 'Assembly', 'Pos'], ...L.map(l => [l.qty, l.partNo, l.desc, l.productName, `${l.assembly} ${l.assemblyTitle}`, l.pos])];
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + rows.map(r => r.map(q).join(';')).join('\r\n')], { type: 'text/csv' }));
      a.download = `parts-request-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    };
    const bcsv = $('#bcsv', d); if (bcsv) bcsv.onclick = csv;
    const send = $('#bsend', d);
    if (send) send.onclick = async () => {
      if (!B.caps.serverRequests) {
        // TEST site: the request goes out as an email from the user's own mail program
        const ref = $('#bref', d).value.trim(), note = $('#bnote', d).value.trim(), me = S.profile;
        let body = `Hello,\n\nPlease send me price and delivery time for these parts:\n\n${L.map(l => `${l.qty} x ${l.partNo}  ${l.desc}  (${l.productName} > ${l.assemblyTitle}${l.pos != null ? ', pos ' + l.pos : ''})`).join('\n')}\n\n${ref ? 'Reference: ' + ref + '\n' : ''}${note ? 'Note: ' + note + '\n' : ''}\n${me.name || ''}\n${me.company || ''}\n${me.email}\n`;
        // mail links have a length limit: a long list goes out with quantities and part numbers only
        if (encodeURIComponent(body).length > 1900) body = `Hello,\n\nPlease send me price and delivery time for:\n\n${L.map(l => `${l.qty} x ${l.partNo}`).join('\n')}\n\n${ref ? 'Reference: ' + ref + '\n' : ''}${note ? 'Note: ' + note + '\n' : ''}\n${me.name || ''}\n${me.email}\n`;
        location.href = mailto(`Parts request${ref ? ' – ' + ref : ''}`, body);
        openBasket('Your email program opens with the request. Press Send there. When it is sent you can empty the basket.');
        return;
      }
      send.disabled = true; send.textContent = 'Sending…';
      try {
        const r = await B.sendRequest({
          reference: $('#bref', d).value.trim(), note: $('#bnote', d).value.trim(),
          items: L.map(l => ({ partNo: l.partNo, desc: l.desc, qty: l.qty, product: l.productName, assembly: l.assembly, assemblyTitle: l.assemblyTitle, pos: l.pos })),
        });
        S.basket = []; saveBasket();
        openBasket(`Request no. ${r.id} sent. ${r.mailError ? 'It is saved; the confirmation email could not be sent right now.' : 'You will receive a copy by email.'}`);
      } catch (e) { send.disabled = false; send.textContent = 'Send request'; toast(e.message); }
    };
  }

  /* ================= admin: approve users, see requests ================= */
  async function adminView(tab) {
    const tabs = `<div class="tabs"><a href="#/admin/users" class="${tab === 'users' ? 'on' : ''}">Users</a><a href="#/admin/requests" class="${tab === 'requests' ? 'on' : ''}">Requests</a></div>`;
    if (tab === 'requests') {
      const R = await B.listRequests();
      app.innerHTML = `<div class="page"><h1>Administration</h1>${tabs}
        ${R.length ? `<table class="list"><thead><tr><th>No.</th><th>Date</th><th>From</th><th>Reference / note</th><th>Parts</th></tr></thead><tbody>
        ${R.map(r => `<tr><td>${esc(r.id)}</td><td>${esc(new Date(r.created_at).toLocaleString())}</td>
          <td>${esc(r.profiles?.name || '')}<br><span class="muted">${esc(r.profiles?.company || '')} ${esc(r.profiles?.email || r.user_email || '')}</span></td>
          <td>${esc(r.reference || '')}<br><span class="muted">${esc(r.note || '')}</span></td>
          <td>${(r.items || []).map(i => `${esc(i.qty)} × <b>${esc(i.partNo)}</b> ${esc(i.desc)}`).join('<br>')}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">No requests yet.</p>'}</div>`;
      return;
    }
    const U = await B.listProfiles();
    const pending = U.filter(u => u.status === 'pending').length;
    app.innerHTML = `<div class="page"><h1>Administration</h1>${tabs}
      <p class="muted">${pending ? `<b>${pending}</b> account(s) waiting for approval.` : 'No accounts waiting.'} Users create their own account with their email and password; they can see the drawings once approved.</p>
      <table class="list"><thead><tr><th>Name</th><th>Company</th><th>Email</th><th>Phone</th><th>Created</th><th>Status</th><th></th></tr></thead><tbody>
      ${U.map(u => `<tr><td>${esc(u.name || '')}${u.is_admin ? ' <span class="small muted">(admin)</span>' : ''}</td><td>${esc(u.company || '')}</td><td>${esc(u.email)}</td><td>${esc(u.phone || '')}</td>
        <td>${esc(u.created_at ? new Date(u.created_at).toLocaleDateString() : '')}</td><td><span class="st ${esc(u.status)}">${esc(u.status)}</span></td>
        <td style="white-space:nowrap">${u.id === S.profile.id ? '' : `${u.status !== 'approved' ? `<button class="btn sm primary" data-st="approved" data-id="${esc(u.id)}">Approve</button>` : ''}
          ${u.status !== 'blocked' ? `<button class="btn sm" data-st="blocked" data-id="${esc(u.id)}">Block</button>` : ''}`}</td></tr>`).join('')}</tbody></table></div>`;
    $$('[data-st]', app).forEach(b => b.onclick = async () => {
      b.disabled = true;
      try { await B.setStatus(b.dataset.id, b.dataset.st); toast(b.dataset.st === 'approved' ? 'Approved: the user gets an email' : 'Blocked'); } catch (e) { toast(e.message); }
      adminView('users');
    });
  }

  B.init().catch(e => { app.innerHTML = `<div class="page"><div class="err">${esc(e.message)}</div></div>`; });
})();
