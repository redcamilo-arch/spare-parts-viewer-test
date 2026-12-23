/*
 * Backend for the viewer: accounts, catalogue data and basket requests.
 *
 *  - Supabase mode (config has supabaseUrl): real accounts (email + password,
 *    e-mail confirmation, admin approval), drawings in a private bucket,
 *    requests saved in a table and e-mailed by the "notify" edge function.
 *  - Static mode (config.static, built by tools/build-site.js for GitHub Pages):
 *    encrypted files; the administrator gives out logins and rights with tools/admin.js.
 *    Requests go out as an email from the user.
 *  - Local test mode: fake accounts in localStorage, data from ./data/.
 */
(function () {
  const C = window.VIEWER_CONFIG || {};
  const LOCAL = !C.supabaseUrl && !C.static;
  const listeners = new Set();
  const emit = (ev) => listeners.forEach(f => f(ev));
  const cache = new Map();

  /* ---------------- Static mode (encrypted files, see tools/store.js) ---------------- */
  function staticBackend() {
    const K_SES = 'viewer.static.session';
    const enc = new TextEncoder(), dec = new TextDecoder();
    const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
    let S = null;   // { profile, products, keys: Map(product id -> { aes, hmac }) }
    const urls = new Map();
    const userList = () => fetch('users.json', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('Could not reach the site. Please try again.'); return r.json(); });
    const unseal = async (key, x) => JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(x.i) }, key, b64(x.c))));

    // the user key opens the grant: rights and the keys of the products this user may see
    async function open(id, uk, entry) {
      const key = await crypto.subtle.importKey('raw', b64(uk), 'AES-GCM', false, ['decrypt']);
      const g = await unseal(key, entry.g), keys = new Map();
      for (const p of g.products) {
        const raw = b64(p.k); delete p.k;
        keys.set(p.id, { aes: await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']), hmac: await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']) });
      }
      S = { keys, products: g.products, profile: { id, email: g.email, name: g.name, company: g.company, rights: g.rights, status: 'approved', is_admin: false } };
      sessionStorage.setItem(K_SES, JSON.stringify({ id, uk }));
      emit({ type: 'session', profile: S.profile });
    }
    async function fileBytes(path) {
      const k = S?.keys.get(path.match(/^(?:p|photos|pages)\/(\w+)/)?.[1]);
      if (!k) throw new Error('This content is not available to your account.');
      const name = hex(await crypto.subtle.sign('HMAC', k.hmac, enc.encode(path))).slice(0, 32);
      const r = await fetch(`d/${name}.bin`);
      if (!r.ok) throw new Error('Could not load this content. Please try again.');
      const buf = new Uint8Array(await r.arrayBuffer());
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, k.aes, buf.subarray(12)));
    }

    return {
      mode: 'static',
      caps: { accounts: false, admin: false, serverRequests: false },
      async init() {
        const s = JSON.parse(sessionStorage.getItem(K_SES) || 'null');
        // rights are read again on every load, so changes and blocks apply at once
        if (s) { const entry = (await userList()).users[s.id]; try { if (entry) return await open(s.id, s.uk, entry); } catch {} sessionStorage.removeItem(K_SES); }
        emit({ type: 'session', profile: null });
      },
      async signIn(email, password) {
        const list = await userList(), wrong = new Error('Wrong email or password.');
        const id = hex(await crypto.subtle.digest('SHA-256', enc.encode(email.trim().toLowerCase()))), u = list.users[id];
        if (!u) { await new Promise(r => setTimeout(r, 900)); throw wrong; }
        const base = await crypto.subtle.importKey('raw', enc.encode(password.trim()), 'PBKDF2', false, ['deriveKey']);
        const kek = await crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(u.s), iterations: list.iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
        let inner; try { inner = await unseal(kek, u); } catch { throw wrong; }
        await open(id, inner.uk, u);
      },
      async signOut() { S = null; sessionStorage.removeItem(K_SES); urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); cache.clear(); emit({ type: 'session', profile: null }); },
      async refreshProfile() { return S?.profile || null; },
      async json(path) {
        if (path === 'products.json') return { products: S.products };
        if (!cache.has(path)) cache.set(path, fileBytes(path).then(b => JSON.parse(dec.decode(b))).catch(e => { cache.delete(path); throw e; }));
        return cache.get(path);
      },
      async imageUrls(paths) {
        await Promise.all(paths.filter(p => !urls.has(p)).map(async p => urls.set(p, URL.createObjectURL(new Blob([await fileBytes(p)], { type: p.endsWith('.png') ? 'image/png' : 'image/jpeg' })))));
        return Object.fromEntries(paths.map(p => [p, urls.get(p)]));
      },
    };
  }

  /* ---------------- Local test mode ---------------- */
  function localBackend() {
    const K_USERS = 'viewer.local.users', K_SES = 'viewer.local.session', K_REQ = 'viewer.local.requests';
    const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
    const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
    const users = () => {
      const u = read(K_USERS, null);
      if (u) return u;
      const seed = [{ id: 'admin', email: 'admin@test.local', password: 'test', name: 'Test administrator', company: '', status: 'approved', is_admin: true, created_at: new Date().toISOString() }];
      write(K_USERS, seed); return seed;
    };
    const current = () => { const id = read(K_SES, null); return users().find(u => u.id === id) || null; };
    const profileOf = u => u && ({ id: u.id, email: u.email, name: u.name, company: u.company, phone: u.phone, status: u.status, is_admin: !!u.is_admin, created_at: u.created_at });
    return {
      mode: 'local',
      async init() { emit({ type: 'session', profile: profileOf(current()) }); },
      async signIn(email, password) {
        const u = users().find(x => x.email.toLowerCase() === email.trim().toLowerCase());
        if (!u || u.password !== password) throw new Error('Wrong email or password.');
        write(K_SES, u.id); emit({ type: 'session', profile: profileOf(u) });
      },
      async signUp({ email, password, name, company, phone }) {
        const all = users();
        if (all.some(x => x.email.toLowerCase() === email.toLowerCase())) throw new Error('There is already an account with this email.');
        all.push({ id: 'u' + Date.now(), email: email.trim(), password, name, company, phone, status: 'pending', is_admin: false, created_at: new Date().toISOString() });
        write(K_USERS, all);
        return { needsConfirmation: false };
      },
      async resetPassword() { return true; },
      async setNewPassword() { return true; },
      async signOut() { localStorage.removeItem(K_SES); emit({ type: 'session', profile: null }); },
      async refreshProfile() { return profileOf(current()); },
      async json(path) { if (!cache.has(path)) cache.set(path, fetch('data/' + path).then(r => { if (!r.ok) throw new Error('Could not load ' + path); return r.json(); })); return cache.get(path); },
      async imageUrls(paths) { return Object.fromEntries(paths.map(p => [p, 'data/' + p])); },
      async sendRequest(req) {
        const me = current(), all = read(K_REQ, []);
        const r = { id: all.length + 1, user_email: me?.email, ...req, created_at: new Date().toISOString() };
        all.push(r); write(K_REQ, all); return r;
      },
      async listProfiles() { return users().map(profileOf).sort((a, b) => b.created_at.localeCompare(a.created_at)); },
      async setStatus(id, status) { const all = users(); const u = all.find(x => x.id === id); if (u) u.status = status; write(K_USERS, all); },
      async listRequests() { return read(K_REQ, []).slice().reverse(); },
    };
  }

  /* ---------------- Supabase mode ---------------- */
  function supabaseBackend() {
    const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true, flowType: 'pkce' } });
    const bucket = C.bucket || 'catalog';
    const urlCache = new Map();   // path -> { url, until }
    const fail = (error) => { if (error) throw new Error(niceError(error.message || String(error))); };
    async function loadProfile(user) {
      if (!user) return null;
      const { data, error } = await sb.from('profiles').select('*').eq('id', user.id).maybeSingle();
      fail(error);
      return data || { id: user.id, email: user.email, status: 'pending', is_admin: false };
    }
    return {
      mode: 'supabase',
      async init() {
        sb.auth.onAuthStateChange((event, session) => {
          if (event === 'PASSWORD_RECOVERY') return emit({ type: 'recovery' });
          if (event === 'SIGNED_OUT') { cache.clear(); urlCache.clear(); return emit({ type: 'session', profile: null }); }
          if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
            // do not call supabase inside the callback (it can deadlock): defer
            setTimeout(async () => { try { emit({ type: 'session', profile: await loadProfile(session?.user) }); } catch (e) { emit({ type: 'error', message: e.message }); } }, 0);
          }
        });
      },
      async signIn(email, password) { const { error } = await sb.auth.signInWithPassword({ email: email.trim(), password }); fail(error); },
      async signUp({ email, password, name, company, phone }) {
        const { data, error } = await sb.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: location.origin + location.pathname, data: { name, company, phone } } });
        fail(error);
        // tell the administrator there is someone to approve (the function checks the account exists and is pending)
        sb.functions.invoke('notify', { body: { type: 'signup', email: email.trim() } }).catch(() => {});
        return { needsConfirmation: !data.session };
      },
      async resetPassword(email) { const { error } = await sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname }); fail(error); },
      async setNewPassword(password) { const { error } = await sb.auth.updateUser({ password }); fail(error); },
      async signOut() { await sb.auth.signOut(); },
      async refreshProfile() { const { data } = await sb.auth.getUser(); return loadProfile(data.user); },
      async json(path) {
        if (!cache.has(path)) cache.set(path, (async () => {
          const { data, error } = await sb.storage.from(bucket).download(path);
          if (error) { cache.delete(path); fail(error); }
          return JSON.parse(await data.text());
        })());
        return cache.get(path);
      },
      async imageUrls(paths) {
        const now = Date.now(), need = paths.filter(p => !(urlCache.get(p)?.until > now));
        if (need.length) {
          const { data, error } = await sb.storage.from(bucket).createSignedUrls(need, 3600);
          fail(error);
          for (const d of data) if (d.signedUrl) urlCache.set(d.path, { url: d.signedUrl, until: now + 50 * 60 * 1000 });
        }
        return Object.fromEntries(paths.map(p => [p, urlCache.get(p)?.url || '']));
      },
      async sendRequest(req) {
        const { data, error } = await sb.from('requests').insert({ items: req.items, note: req.note, reference: req.reference }).select().single();
        fail(error);
        const { error: e2 } = await sb.functions.invoke('notify', { body: { type: 'request', id: data.id } });
        if (e2) data.mailError = true;
        return data;
      },
      async listProfiles() { const { data, error } = await sb.from('profiles').select('*').order('created_at', { ascending: false }); fail(error); return data; },
      async setStatus(id, status) {
        const { error } = await sb.from('profiles').update({ status }).eq('id', id); fail(error);
        if (status === 'approved') sb.functions.invoke('notify', { body: { type: 'approved', id } }).catch(() => {});
      },
      async listRequests() { const { data, error } = await sb.from('requests').select('*, profiles(email, name, company)').order('created_at', { ascending: false }).limit(200); fail(error); return data; },
    };
  }

  function niceError(m) {
    if (/Invalid login credentials/i.test(m)) return 'Wrong email or password.';
    if (/Email not confirmed/i.test(m)) return 'Please confirm your email first: open the link we sent you.';
    if (/User already registered/i.test(m)) return 'There is already an account with this email.';
    if (/Password should be at least/i.test(m)) return 'The password is too short (at least 8 characters).';
    if (/rate limit/i.test(m)) return 'Too many attempts. Please wait a few minutes and try again.';
    if (/not found|Object not found/i.test(m)) return 'This content is not available to your account.';
    return m;
  }

  const api = C.static ? staticBackend() : LOCAL ? localBackend() : supabaseBackend();
  api.caps ||= { accounts: true, admin: true, serverRequests: true };
  api.on = (f) => listeners.add(f);
  window.Backend = api;
})();
