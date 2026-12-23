/* Opened by the "Usuarios del viewer" page (tools/admin.html). Reads the portal's current data from THIS browser
   (same site address as the portal) and gives it only to that page on this PC. Nothing is changed in the portal.
   Prices, stock, customers, users and orders are never read out. */
(async () => {
  const ADMIN = 'http://localhost:8098', say = t => { document.getElementById('t').textContent = t; };
  const send = m => window.opener && window.opener.postMessage({ type: 'portal', ...m }, ADMIN);
  const want = new URLSearchParams(location.search).get('site') || 'spare-parts-portal-test';
  const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined && o[k] !== null).map(k => [k, o[k]]));
  try {
    if (!window.opener) return say('Esta página la abre «Usuarios del viewer».');
    const none = 'En este navegador no hay datos del portal. Abre «Usuarios del viewer» en el mismo navegador donde editas el portal.';
    if (!(await indexedDB.databases()).some(d => d.name === 'spare-parts-portal')) throw new Error(none);   // never create an empty one
    const rec = await new Promise((ok, no) => { const r = indexedDB.open('spare-parts-portal'); r.onerror = () => no(r.error);
      r.onsuccess = () => { const d = r.result, q = d.transaction('kv', 'readonly').objectStore('kv').get('sp-demo-db-v1:' + want); q.onsuccess = () => { d.close(); ok(q.result); }; q.onerror = () => no(q.error); }; });
    const db = rec?.db; if (!db) throw new Error(none);
    const data = {
      site: want, readAt: new Date().toISOString(), look: db.settings.forside || null,
      keys: Object.values(db.settings.pdfKeys || {}).map(k => ({ ...pick(k, ['id', 'key', 'name', 'title', 'text', 'photo', 'order', 'place', 'hidden', 'card', 'locked', 'coverFrom', 'products']), roots: (k.roots || []).map(r => pick(r, ['asm', 'label', 'group'])) })),
      machines: db.machines.map(m => pick(m, ['id', 'name', 'series', 'description', 'photo', 'order', 'hidden', 'locked', 'overviewId', 'assemblyIds'])),
      assemblies: db.assemblies.filter(a => !a.deleted).map(a => ({ ...pick(a, ['id', 'number', 'rev', 'title', 'machineId']),
        sheets: (a.sheets || []).map(s => ({ ...pick(s, ['image', 'rotate', 'w', 'h']), hotspots: (s.hotspots || []).map(h => pick(h, ['pos', 'x', 'y'])) })),
        items: (a.items || []).map(i => pick(i, ['pos', 'partNo', 'rev', 'qty', 'assemblyId'])) })),
      parts: Object.fromEntries(Object.entries(db.parts).map(([n, p]) => [n, pick(p, ['description', 'image'])])),
    };
    send({ data }); say('Listo.'); setTimeout(() => window.close(), 400);
  } catch (e) { say(e.message); send({ error: e.message }); }
})();
