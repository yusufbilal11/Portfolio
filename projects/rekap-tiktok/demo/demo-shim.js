/*
 * demo-shim.js: menjalankan dashboard Rekap Video TikTok di browser biasa (tanpa extension).
 *   - DB      : penyimpanan di memori, diisi data simulasi dari demo-data.js
 *   - chrome  : pengganti API extension; menarik data dinonaktifkan
 *   - fetch   : "Baca ulang Sheet" membaca Sheet master contoh
 *   - link    : link ke TikTok / Google Maps (semuanya fiktif) tidak dibuka
 * Tidak ada permintaan ke TikTok atau Google dari halaman demo ini.
 */
(function () {
  'use strict';
  const data = window.DEMO_DATA.build(Date.now());
  const DEMO_MSG = 'Ini versi demo: menarik data dari TikTok dan Google Maps hanya berjalan di Chrome extension aslinya.';

  /* ---------- DB di memori (API sama dengan db.js) ---------- */
  const pulls = new Map(data.pulls.map((p) => [p.id, p]));
  const results = new Map();
  for (const [id, list] of data.results) results.set(id, new Map(list.map((r) => [r.username, r])));
  const kv = new Map([['master', data.master], ['settings', data.settings]]);
  // Preferensi tampilan (tab, skala grafik, dll.) diingat di browser ini saja
  const PREF_KEY = 'rvt-demo-settings-v1';
  try {
    const saved = JSON.parse(localStorage.getItem(PREF_KEY) || 'null');
    if (saved && typeof saved === 'object') {
      // Sumber data selalu dari demo, sisanya (pilihan tampilan) boleh diingat
      kv.set('settings', Object.assign({}, data.settings, saved, { csvUrl: data.settings.csvUrl, brandsText: data.settings.brandsText }));
    }
  } catch (e) { /* abaikan */ }

  const ok = (v) => Promise.resolve(v);
  window.DB = {
    putPull: (p) => { pulls.set(p.id, p); return ok(); },
    getPull: (id) => ok(pulls.get(id)),
    allPulls: () => ok([...pulls.values()]),
    putResult: (r) => { if (!results.has(r.pullId)) results.set(r.pullId, new Map()); results.get(r.pullId).set(r.username, r); return ok(); },
    getResult: (pullId, username) => ok(results.has(pullId) ? results.get(pullId).get(username) : undefined),
    resultsOf: (pullId) => ok(results.has(pullId) ? [...results.get(pullId).values()] : []),
    deletePull: (id) => { pulls.delete(id); results.delete(id); return ok(); },
    kvGet: (k) => ok(kv.has(k) ? kv.get(k) : undefined),
    kvSet: (k, v) => {
      kv.set(k, v);
      if (k === 'settings') { try { localStorage.setItem(PREF_KEY, JSON.stringify(v)); } catch (e) { /* abaikan */ } }
      return ok();
    },
    exportAll: () => ok({
      app: 'rekap-video-tiktok', backupVersion: 1, exportedAt: new Date().toISOString(), demo: true,
      pulls: [...pulls.values()], results: [...results.values()].flatMap((m) => [...m.values()]), kv: Object.fromEntries(kv),
    }),
    importAll: (d) => {
      if (!d || d.app !== 'rekap-video-tiktok' || !Array.isArray(d.pulls) || !Array.isArray(d.results)) return Promise.reject(new Error('File ini bukan backup Rekap Video TikTok'));
      for (const p of d.pulls) pulls.set(p.id, p);
      for (const r of d.results) window.DB.putResult(r);
      for (const k of Object.keys(d.kv || {})) kv.set(k, d.kv[k]);
      return ok({ pulls: d.pulls.length, results: d.results.length });
    },
  };

  /* ---------- Pengganti API extension ---------- */
  window.DEMO_CHROME = {
    runtime: {
      lastError: undefined,
      getManifest: () => ({ version: window.DEMO_VERSION || '1.3.6' }),
      sendMessage: (msg, cb) => { setTimeout(() => cb && cb({ ok: false, error: DEMO_MSG }), 150); },
    },
    storage: {
      local: { get: () => Promise.resolve({}), set: () => Promise.resolve() },
      onChanged: { addListener: () => {} },
    },
  };

  /* ---------- Sheet master contoh ---------- */
  window.DEMO_FETCH = (url, opts) => {
    if (String(url) === data.csvUrl) {
      return new Promise((resolve) => setTimeout(() => resolve(new Response(data.csv, { status: 200, headers: { 'Content-Type': 'text/csv' } })), 300));
    }
    return Promise.reject(new Error('Versi demo tidak mengakses internet'));
  };

  /* ---------- Link fiktif tidak dibuka ---------- */
  function notice(msg) {
    const t = document.getElementById('toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(notice.timer);
    notice.timer = setTimeout(() => { t.hidden = true; }, 3500);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    const href = a.getAttribute('href') || '';
    if (/^https?:\/\/([^/]*\.)?(tiktok\.com|google\.[a-z.]+|goo\.gl|maps\.app\.goo\.gl)\b/i.test(href)) {
      e.preventDefault();
      e.stopPropagation();
      notice('Link ini fiktif (data simulasi), jadi tidak dibuka. Di versi asli, link membuka video/profil TikTok atau Google Maps toko.');
    }
  }, true);

  window.DEMO_INFO = { stores: data.master.stats.stores, pulls: data.pulls.length };
})();
