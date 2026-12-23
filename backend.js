/*
 * Backend for the viewer: accounts, catalogue data and basket requests.
 *
 *  - Supabase mode (config has supabaseUrl): real accounts (email + password,
 *    e-mail confirmation, admin approval), drawings in a private bucket,
 *    requests saved in a table and e-mailed by the "notify" edge function.
 *  - Static mode (config.static, built by tools/build-site.js for GitHub Pages):
 *    encrypted files; the administrator gives out logins and rights with tools/admin.js.
 *    Requests go out as an email from the user.
 *  The Supabase mode is not in use yet: its catalogue part still has to be adapted to front() / unit() / picture().
 */
(function () {
  const C = window.VIEWER_CONFIG || {};
  const listeners = new Set();
  const emit = (ev) => listeners.forEach(f => f(ev));
  const cache = new Map();

  /* ---------------- Static mode (encrypted files, see tools/store.js) ---------------- */
  function staticBackend() {
    const K_SES = 'viewer.static.session';
    const enc = new TextEncoder(), dec = new TextDecoder();
    const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
    const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
    let S = null;   // { profile, grant }
    const urls = new Map();
    const userList = () => fetch('users.json', { cache: 'no-store' }).then(r => { if (!r.ok) throw new Error('Could not reach the site. Please try again.'); return r.json(); });
    const unseal = async (key, x) => JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(x.i) }, key, b64(x.c))));

    // the user key opens the grant: rights and the keys of the units this user may see
    async function open(id, uk, entry) {
      const key = await crypto.subtle.importKey('raw', b64(uk), 'AES-GCM', false, ['decrypt']);
      const g = await unseal(key, entry.g);
      cache.clear();
      S = { grant: g, profile: { id, email: g.email, name: g.name, company: g.company, rights: g.rights, status: 'approved', is_admin: false } };
      sessionStorage.setItem(K_SES, JSON.stringify({ id, uk }));
      emit({ type: 'session', profile: S.profile });
    }
    // ref = { f: file, k: its key }
    async function bytes(ref, fresh) {
      const r = await fetch(`d/${ref.f}.bin`, fresh ? { cache: 'no-cache' } : {});
      if (!r.ok) throw new Error('Could not load this content. Please try again.');
      const buf = new Uint8Array(await r.arrayBuffer()), k = await crypto.subtle.importKey('raw', b64(ref.k), 'AES-GCM', false, ['decrypt']);
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, k, buf.subarray(12)));
    }
    const json = ref => {
      if (!cache.has(ref.f)) cache.set(ref.f, bytes(ref, true).then(b => JSON.parse(dec.decode(b))).catch(e => { cache.delete(ref.f); throw e; }));
      return cache.get(ref.f);
    };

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
      async signOut() { S = null; sessionStorage.removeItem(K_SES); urls.forEach(p => p.then(u => URL.revokeObjectURL(u), () => {})); urls.clear(); cache.clear(); emit({ type: 'session', profile: null }); },
      async refreshProfile() { return S?.profile || null; },
      front: () => json(S.grant.front),                       // the portal's front page: { look, cards }
      isOpen: id => S.grant.cards.includes(id) || !!S.grant.units[id],   // a card or a version this user may open
      async unit(id) { const r = S.grant.units[id]; if (!r) throw new Error('This content is not available to your account.'); return json(r); },
      json,
      async picture(ref) {
        if (!ref) return '';
        if (!urls.has(ref.f)) urls.set(ref.f, bytes(ref).then(b => URL.createObjectURL(new Blob([b], { type: 'image/' + ref.t }))).catch(e => { urls.delete(ref.f); throw e; }));
        return urls.get(ref.f);
      },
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

  const api = C.supabaseUrl ? supabaseBackend() : staticBackend();
  api.caps ||= { accounts: true, admin: true, serverRequests: true };
  api.on = (f) => listeners.add(f);
  window.Backend = api;
})();
