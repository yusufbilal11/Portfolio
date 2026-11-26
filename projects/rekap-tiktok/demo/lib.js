/*
 * lib.js: fungsi-fungsi "murni" untuk Rekap Video TikTok.
 * Dipakai halaman extension dan service worker, dan bisa diuji di Node.
 *  1. Membaca CSV Google Sheet master
 *  2. Periode tanggal (semua dihitung dalam WIB)
 *  3. Rangkuman per akun & agregasi dashboard
 *  4. Format angka/tanggal & teks untuk ditempel ke Sheet
 */
(function (root) {
  'use strict';

  /* ------------------------------------------------------------------ */
  /* 1. CSV & sheet master                                               */
  /* ------------------------------------------------------------------ */

  function parseCSV(text) {
    text = String(text == null ? '' : text).replace(/^﻿/, '');
    const rows = [];
    let row = [];
    let cell = '';
    let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') {
          if (text[i + 1] === '"') { cell += '"'; i++; } else q = false;
        } else cell += c;
        continue;
      }
      if (c === '"') { q = true; continue; }
      if (c === ',') { row.push(cell); cell = ''; continue; }
      if (c === '\r') continue;
      if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; continue; }
      cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }

  const USER_RE = /^[A-Za-z0-9._]{2,30}$/;
  const MASTER_VERSION = 3;
  // Link Google Maps: google.com/maps…, maps.app.goo.gl/…, goo.gl/maps/…, g.co/kgs/…
  const MAPS_RE = /^https?:\/\/((www\.)?google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps|g\.co\/kgs)\b\S*$/i;
  function mapsLinkFrom(cell) {
    const s = String(cell == null ? '' : cell).trim();
    return MAPS_RE.test(s) ? s : '';
  }

  // Ambil username dari link profil TikTok / "@username" / "username".
  // "https://www.tiktok.com/@" tanpa nama dianggap kosong.
  function usernameFrom(cell, allowBare) {
    const s = String(cell == null ? '' : cell).trim();
    if (!s) return '';
    const m = s.match(/tiktok\.com\/@([A-Za-z0-9._]+)/i);
    if (m) return USER_RE.test(m[1]) ? m[1].toLowerCase() : '';
    if (/tiktok\.com/i.test(s)) return '';
    const h = s.match(/^@([A-Za-z0-9._]+)$/);
    if (h && USER_RE.test(h[1])) return h[1].toLowerCase();
    if (allowBare && USER_RE.test(s) && /[a-z]/i.test(s)) return s.toLowerCase();
    return '';
  }

  // Membaca CSV master → { header, cols, stores:[{row,name,tutor,area,username}], stats }
  function parseMaster(text) {
    const grid = parseCSV(text);
    while (grid.length && grid[grid.length - 1].every((c) => !String(c).trim())) grid.pop();
    if (!grid.length) throw new Error('Sheet kosong');

    let h = grid.findIndex((r, i) => i < 10 && r.some((c) => /nama\s*toko|tutor|tiktok/i.test(String(c))));
    if (h < 0) h = 0;
    const header = grid[h].map((c) => String(c).trim());
    const body = grid.slice(h + 1);
    const width = Math.max(header.length, ...body.map((r) => r.length));

    let linkCol = -1;
    let best = 0;
    for (let c = 0; c < width; c++) {
      let n = 0;
      for (const r of body) if (usernameFrom(r[c], false)) n++;
      if (n > best) { best = n; linkCol = c; }
    }
    const find = (re, not) => header.findIndex((x, i) => re.test(x) && i !== linkCol && !(not && not.test(x)));
    let nameCol = find(/nama\s*toko/i);
    if (nameCol < 0) nameCol = find(/toko|store|outlet|cabang/i, /tiktok|link|user/i);
    if (nameCol < 0) nameCol = find(/nama|name/i, /tiktok|link|user|google|tutor/i);
    const tutorCol = find(/tutor/i);
    // Kolom link Google Maps: kolom yang paling banyak berisi link Maps
    let mapsCol = -1;
    let bestMaps = 0;
    for (let c = 0; c < width; c++) {
      let n = 0;
      for (const r of body) if (mapsLinkFrom(r[c])) n++;
      if (n > bestMaps) { bestMaps = n; mapsCol = c; }
    }
    const kontrakCol = find(/kontrak/i, /nama/i);
    // Kolom "AREA" (Area A/B/C). "Kode Area" (BX01 dst.) tidak dipakai.
    let areaCol = find(/^area$/i);
    if (areaCol < 0) areaCol = find(/^(area|wilayah|region)\b/i, /kode/i);
    if (nameCol < 0) throw new Error('Kolom nama toko tidak ditemukan');
    if (linkCol < 0) throw new Error('Kolom link TikTok tidak ditemukan');

    const clean = (v) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
    const stores = [];
    let errorRows = 0;
    body.forEach((r, i) => {
      const name = clean(r[nameCol]);
      if (!name) return;
      if (/^#(REF|N\/A|VALUE|NAME|DIV\/0|ERROR|NULL|NUM)/i.test(name)) { errorRows++; return; }
      stores.push({
        row: h + i + 2,
        name,
        tutor: tutorCol >= 0 ? clean(r[tutorCol]) : '',
        area: areaCol >= 0 ? clean(r[areaCol]) : '',
        username: usernameFrom(r[linkCol], false),
        maps: mapsCol >= 0 ? mapsLinkFrom(r[mapsCol]) : '',
        kontrak: kontrakCol >= 0 ? clean(r[kontrakCol]) : '',
      });
    });

    const byUser = new Map();
    for (const s of stores) {
      if (!s.username) continue;
      if (!byUser.has(s.username)) byUser.set(s.username, []);
      byUser.get(s.username).push(s);
    }
    const duplicates = [...byUser.entries()].filter(([, a]) => a.length > 1)
      .map(([u, a]) => ({ username: u, stores: a.map((s) => s.name + ' (baris ' + s.row + ')') }));
    const tutors = new Set(stores.map((s) => s.tutor).filter(Boolean));
    return {
      version: MASTER_VERSION,
      header,
      cols: { name: header[nameCol] || '', tutor: tutorCol >= 0 ? header[tutorCol] : '', area: areaCol >= 0 ? header[areaCol] : '', link: header[linkCol] || '', maps: mapsCol >= 0 ? header[mapsCol] : '' },
      stores,
      stats: {
        stores: stores.length,
        withTikTok: stores.filter((s) => s.username).length,
        uniqueAccounts: byUser.size,
        noTikTok: stores.filter((s) => !s.username).length,
        withMaps: stores.filter((s) => s.maps).length,
        tutors: tutors.size,
        errorRows,
        duplicates,
      },
    };
  }

  // Daftar akun toko yang ditarik (satu per username, urut sesuai Sheet)
  function storeAccounts(master) {
    const seen = new Set();
    const out = [];
    for (const s of (master && master.stores) || []) {
      if (!s.username || seen.has(s.username)) continue;
      seen.add(s.username);
      out.push({ username: s.username, label: s.name, tutor: s.tutor, area: s.area, group: 'toko', order: s.row });
    }
    return out;
  }

  // Kunci toko untuk Google Maps (sama di setiap tarikan): No. Kontrak kalau unik, selain itu nama
  function mapsKeys(master) {
    const stores = (master && master.stores) || [];
    const cnt = new Map();
    for (const s of stores) if (s.kontrak) cnt.set(s.kontrak, (cnt.get(s.kontrak) || 0) + 1);
    const used = new Set();
    return stores.map((s) => {
      let k = s.kontrak && cnt.get(s.kontrak) === 1 ? 'k:' + s.kontrak : 'n:' + s.name.toLowerCase();
      if (used.has(k)) k += '#' + s.row;
      used.add(k);
      return k;
    });
  }
  // Toko yang ditarik ratingnya (yang punya link Maps), urut sesuai Sheet
  function mapsAccounts(master) {
    const keys = mapsKeys(master);
    const out = [];
    ((master && master.stores) || []).forEach((s, i) => {
      if (!s.maps) return;
      out.push({ username: keys[i], label: s.name, tutor: s.tutor, area: s.area, group: 'maps', order: s.row, mapsUrl: s.maps });
    });
    return out;
  }

  // "username | nama" per baris → akun brand (baris pertama = akun utama)
  function parseBrands(text) {
    const out = [];
    const seen = new Set();
    for (const raw of String(text || '').split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      const parts = line.split('|');
      const u = usernameFrom(parts[0], true);
      if (!u || seen.has(u)) continue;
      seen.add(u);
      out.push({ username: u, label: (parts[1] || '').trim() || u, group: 'brand', order: out.length, tutor: '', area: '' });
    }
    return out;
  }

  /* ------------------------------------------------------------------ */
  /* 2. Periode (WIB = UTC+7, tanpa daylight saving)                     */
  /* ------------------------------------------------------------------ */

  const WIB = 7 * 3600;
  const DAY = 86400;
  const HARI = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab'];
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  function wibParts(sec) {
    const d = new Date((sec + WIB) * 1000);
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), dow: d.getUTCDay(), hh: d.getUTCHours(), mi: d.getUTCMinutes() };
  }
  function wibMidnight(y, m, d) { return Date.UTC(y, m - 1, d) / 1000 - WIB; }
  function dayStart(sec) { const p = wibParts(sec); return wibMidnight(p.y, p.m, p.d); }
  function nowSec() { return Math.floor(Date.now() / 1000); }

  // Senin: Minggu–Sabtu minggu lalu
  function presetStoreWeekly(now) {
    const p = wibParts(now);
    let back = (p.dow + 1) % 7;
    if (back === 0) back = 7;
    const sat = wibMidnight(p.y, p.m, p.d - back);
    return { key: 'senin', startSec: sat - 6 * DAY, endSec: sat + DAY, endIsNow: false };
  }
  // Kamis: Senin minggu ini sampai saat menarik
  function presetStoreMidweek(now) {
    const p = wibParts(now);
    const back = (p.dow + 6) % 7;
    return { key: 'kamis', startSec: wibMidnight(p.y, p.m, p.d - back), endSec: now, endIsNow: true };
  }
  // Rabu (brand): Rabu minggu lalu–Selasa kemarin
  function presetBrandWeekly(now) {
    const p = wibParts(now);
    let back = (p.dow - 2 + 7) % 7;
    if (back === 0) back = 7;
    const tue = wibMidnight(p.y, p.m, p.d - back);
    return { key: 'rabu', startSec: tue - 6 * DAY, endSec: tue + DAY, endIsNow: false };
  }
  function presetForToday(now) {
    const dow = wibParts(now).dow;
    if (dow === 3) return presetBrandWeekly(now);
    if (dow === 4) return presetStoreMidweek(now);
    return presetStoreWeekly(now);
  }

  // Jenis tarikan
  const KINDS = {
    'toko-mingguan': { group: 'toko', inDashboard: true, label: 'Mingguan toko', preset: presetStoreWeekly },
    'toko-followup': { group: 'toko', inDashboard: false, label: 'Follow-up toko', preset: presetStoreMidweek },
    'brand-mingguan': { group: 'brand', inDashboard: true, label: 'Mingguan brand & kompetitor', preset: presetBrandWeekly },
    'maps-toko': { group: 'maps', inDashboard: true, label: 'Rating Google Maps', preset: (now) => ({ key: 'maps', startSec: now, endSec: now, endIsNow: true }) },
  };
  function kindForToday(now) {
    const dow = wibParts(now).dow;
    if (dow === 3) return 'brand-mingguan';
    if (dow === 4) return 'toko-followup';
    return 'toko-mingguan';
  }

  function dateInputToSec(v) {
    const m = String(v || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? wibMidnight(+m[1], +m[2], +m[3]) : null;
  }
  function secToDateInput(sec) {
    const p = wibParts(sec);
    const z = (n) => String(n).padStart(2, '0');
    return p.y + '-' + z(p.m) + '-' + z(p.d);
  }

  // Rentang dashboard: bulan ini / bulan lalu / N minggu terakhir
  function rangeMonth(now, offset) {
    const p = wibParts(now);
    const start = wibMidnight(p.y, p.m + (offset || 0), 1);
    const end = wibMidnight(p.y, p.m + (offset || 0) + 1, 1);
    return { startSec: start, endSec: offset ? end : Math.min(end, dayStart(now) + DAY) };
  }
  function rangeLastDays(now, days) {
    const end = dayStart(now) + DAY;
    return { startSec: end - days * DAY, endSec: end };
  }

  // Ember (bucket) untuk grafik. mode 'day' / 'week', atau otomatis:
  // per hari kalau ≤ 14 hari, selain itu per minggu.
  // weekStartDow: 0 = Minggu (toko), 3 = Rabu (brand)
  function buckets(rs, re, weekStartDow, mode) {
    const days = Math.ceil((re - rs) / DAY);
    const out = [];
    if (mode === 'day' || (mode !== 'week' && days <= 14)) {
      for (let t = dayStart(rs); t < re; t += DAY) {
        const p = wibParts(t);
        out.push({ start: t, end: t + DAY, label: days > 14 ? p.d + ' ' + BULAN[p.m - 1] : HARI[p.dow] + ' ' + p.d, long: fmtDate(t, true) });
      }
      return { mode: 'day', list: out };
    }
    const p0 = wibParts(rs);
    let t = wibMidnight(p0.y, p0.m, p0.d - ((p0.dow - weekStartDow + 7) % 7));
    for (; t < re; t += 7 * DAY) {
      const s = Math.max(t, rs);
      const e = Math.min(t + 7 * DAY, re);
      out.push({ start: s, end: e, label: shortRange(s, e), long: fmtPeriod(s, e, false) });
    }
    return { mode: 'week', list: out };
  }
  function shortRange(s, e) {
    const a = wibParts(s);
    const b = wibParts(e - 1);
    if (a.m === b.m && a.d === b.d && a.y === b.y) return a.d + ' ' + BULAN[b.m - 1];
    if (a.m === b.m) return a.d + '–' + b.d + ' ' + BULAN[b.m - 1];
    return a.d + ' ' + BULAN[a.m - 1] + '–' + b.d + ' ' + BULAN[b.m - 1];
  }

  /* ------------------------------------------------------------------ */
  /* 3. Rangkuman & agregasi                                             */
  /* ------------------------------------------------------------------ */

  function engagementOf(v) { return (v.likes || 0) + (v.comments || 0) + (v.shares || 0) + (v.saves || 0); }
  function erOf(eng, views) { return views > 0 ? eng / views : 0; }

  function totalsOf(items) {
    const t = { videos: items.length, views: 0, likes: 0, comments: 0, shares: 0, saves: 0 };
    for (const v of items) {
      t.views += v.views || 0; t.likes += v.likes || 0; t.comments += v.comments || 0;
      t.shares += v.shares || 0; t.saves += v.saves || 0;
    }
    t.engagement = t.likes + t.comments + t.shares + t.saves;
    t.er = erOf(t.engagement, t.views);
    return t;
  }

  // items: video yang terbaca saat menarik. Periode [startSec, endSec)
  function summarizeItems(items, startSec, endSec) {
    const inPeriod = items.filter((v) => v.createTime >= startSec && v.createTime < endSec)
      .sort((a, b) => b.createTime - a.createTime);
    const before = items.filter((v) => v.createTime < startSec).map((v) => v.createTime);
    return { items: inPeriod, totals: totalsOf(inPeriod), lastPostBefore: before.length ? Math.max(...before) : null };
  }

  // Gabungkan hasil beberapa tarikan untuk rentang [rs, re).
  // pulls: daftar tarikan (meta), resultsByPull: Map pullId → hasil per akun.
  // Video yang muncul di beberapa tarikan memakai angka dari tarikan terbaru.
  function aggregateAccounts(pulls, resultsByPull, rs, re) {
    const rel = pulls.filter((p) => p.startSec < re && p.endSec > rs).sort((a, b) => a.createdAt - b.createdAt);
    const acc = new Map();
    for (const p of rel) {
      for (const r of resultsByPull.get(p.id) || []) {
        let a = acc.get(r.username);
        if (!a) {
          a = { username: r.username, label: r.label, tutor: r.tutor || '', area: r.area || '', group: r.group, order: r.order,
            okAny: false, lastState: null, lastError: '', partial: false, followers: null, items: new Map(), before: [], checkedAt: 0 };
          acc.set(r.username, a);
        }
        a.label = r.label || a.label;
        a.tutor = r.tutor || a.tutor;
        a.order = r.order != null ? r.order : a.order;
        a.lastState = r.state;
        a.lastError = r.error || '';
        a.checkedAt = r.checkedAt || a.checkedAt;
        if (r.state === 'ok') {
          a.okAny = true;
          if (r.followers != null) a.followers = r.followers;
          for (const v of r.items || []) a.items.set(v.id, v);
          if (r.lastPostBefore != null) a.before.push(r.lastPostBefore);
          if (r.partial) a.partial = true;
        }
      }
    }
    const accounts = [];
    for (const a of acc.values()) {
      const all = [...a.items.values()];
      const inR = all.filter((v) => v.createTime >= rs && v.createTime < re).sort((x, y) => y.createTime - x.createTime);
      const cands = a.before.filter((x) => x < rs).concat(all.filter((v) => v.createTime < rs).map((v) => v.createTime));
      accounts.push({
        username: a.username, label: a.label, tutor: a.tutor, area: a.area, group: a.group, order: a.order,
        state: a.okAny ? 'ok' : a.lastState, error: a.okAny ? '' : a.lastError, partial: a.partial,
        followers: a.followers, checkedAt: a.checkedAt,
        items: inR, totals: totalsOf(inR), lastPostBefore: cands.length ? Math.max(...cands) : null,
      });
    }
    accounts.sort((x, y) => (x.order || 0) - (y.order || 0));
    // Hari yang benar-benar tercakup tarikan
    const coverage = rel.map((p) => [Math.max(p.startSec, rs), Math.min(p.endSec, re)]);
    return { pulls: rel, accounts, coverage };
  }

  function covered(coverage, s, e) { return coverage.some(([a, b]) => a < e && b > s); }

  function seriesOf(items, bk, coverage) {
    return bk.list.map((b) => {
      if (!covered(coverage, b.start, b.end)) return { label: b.label, long: b.long, videos: null, views: null };
      const inB = items.filter((v) => v.createTime >= b.start && v.createTime < b.end);
      return { label: b.label, long: b.long, videos: inB.length, views: inB.reduce((n, v) => n + (v.views || 0), 0) };
    });
  }

  const ER_MIN_VIEWS = 500;

  // Dashboard toko untuk rentang [rs, re); filter.tutor opsional
  function storeDashboard(agg, rs, re, filter) {
    const f = filter || {};
    const accts = agg.accounts.filter((a) => !f.tutor || a.tutor === f.tutor);
    const ok = accts.filter((a) => a.state === 'ok');
    const posting = ok.filter((a) => a.totals.videos > 0);
    const notPosting = ok.filter((a) => a.totals.videos === 0)
      .sort((a, b) => (a.lastPostBefore == null ? -1 : a.lastPostBefore) - (b.lastPostBefore == null ? -1 : b.lastPostBefore));
    const failed = accts.filter((a) => a.state !== 'ok');
    const videos = [];
    for (const a of ok) for (const v of a.items) videos.push(Object.assign({}, v, { username: a.username, label: a.label, tutor: a.tutor }));
    const totals = totalsOf(videos);
    const bk = buckets(rs, re, 0, f.bucket);
    const series = seriesOf(videos, bk, agg.coverage);

    const tutorMap = new Map();
    for (const a of accts) {
      const key = a.tutor || '(tanpa tutor)';
      if (!tutorMap.has(key)) tutorMap.set(key, { tutor: key, stores: 0, ok: 0, posting: 0, videos: 0, views: 0, engagement: 0 });
      const t = tutorMap.get(key);
      t.stores++;
      if (a.state === 'ok') {
        t.ok++;
        if (a.totals.videos) t.posting++;
        t.videos += a.totals.videos;
        t.views += a.totals.views;
        t.engagement += a.totals.engagement;
      }
    }
    const tutors = [...tutorMap.values()].map((t) => Object.assign(t, { er: erOf(t.engagement, t.views) }))
      .sort((a, b) => b.videos - a.videos || b.views - a.views || a.tutor.localeCompare(b.tutor));

    const byViews = posting.slice().sort((a, b) => b.totals.views - a.totals.views);
    const byVideos = posting.slice().sort((a, b) => b.totals.videos - a.totals.videos || b.totals.views - a.totals.views);
    const byEr = posting.filter((a) => a.totals.views >= ER_MIN_VIEWS).sort((a, b) => b.totals.er - a.totals.er);
    const topVideos = videos.slice().sort((a, b) => b.views - a.views).slice(0, 10);
    return {
      rs, re, accounts: accts, ok, posting, notPosting, failed, videos, totals,
      bucketMode: bk.mode, series, tutors,
      top: { views: byViews.slice(0, 10), videos: byVideos.slice(0, 10), er: byEr.slice(0, 10) },
      topVideos,
    };
  }

  // Dashboard brand: brandPulls semua tarikan brand (meta), brands daftar akun brand
  function brandDashboard(brandPulls, resultsByPull, rs, re, brands) {
    const agg = aggregateAccounts(brandPulls, resultsByPull, rs, re);
    const asc = brandPulls.slice().sort((a, b) => a.createdAt - b.createdAt);
    const upto = asc.filter((p) => p.startSec < re);
    const latest = agg.pulls.length ? agg.pulls[agg.pulls.length - 1] : upto[upto.length - 1] || null;
    const latestIdx = latest ? asc.findIndex((p) => p.id === latest.id) : -1;
    const prev = latestIdx > 0 ? asc[latestIdx - 1] : null;
    const resOf = (pull, u) => (pull ? (resultsByPull.get(pull.id) || []).find((r) => r.username === u && r.state === 'ok') : null);
    const order = brands.map((b) => b.username);
    const list = brands.map((b, i) => {
      const a = agg.accounts.find((x) => x.username === b.username);
      const cur = resOf(latest, b.username);
      const before = resOf(prev, b.username);
      return {
        username: b.username, label: b.label, main: i === 0,
        state: a ? a.state : (cur ? 'ok' : null), error: a ? a.error : '',
        followers: cur ? cur.followers : (a ? a.followers : null),
        followersDelta: cur && before && cur.followers != null && before.followers != null ? cur.followers - before.followers : null,
        prevPullAt: prev ? prev.createdAt : null,
        items: a ? a.items : [], totals: a ? a.totals : totalsOf([]),
      };
    });
    // Riwayat followers & views per tarikan (maks. 12 tarikan terakhir sampai rentang ini)
    // Satu titik per periode (kalau periode yang sama ditarik ulang, pakai yang terbaru)
    const byPeriod = new Map();
    for (const p of upto) byPeriod.set(p.startSec + '-' + p.endSec, p);
    const hist = [...byPeriod.values()].sort((a, b) => a.createdAt - b.createdAt).slice(-12);
    const history = brands.map((b) => ({
      username: b.username,
      label: b.label,
      points: hist.map((p) => {
        const r = resOf(p, b.username);
        return { label: fmtShortDate(p.createdAt / 1000), period: p.endIsNow ? fmtShortDate(p.startSec) + '–' : shortRange(p.startSec, p.endSec), pullEnd: p.endSec, followers: r ? r.followers : null, views: r ? r.totals.views : null, videos: r ? r.totals.videos : null };
      }),
    }));
    const videos = [];
    for (const b of list) for (const v of b.items) videos.push(Object.assign({}, v, { username: b.username, label: b.label }));
    videos.sort((a, b) => b.views - a.views);
    const weekly = brandWeekly(brandPulls, resultsByPull, rs, re, brands);
    return { rs, re, pulls: agg.pulls, latest, prev, brands: list, history, weekly, topVideos: videos.slice(0, 10), videos, order };
  }

  // Views per minggu (Rabu–Selasa) menurut TANGGAL POSTING, dari semua tarikan brand.
  // Mengikuti rentang tanggal [rs, re): minggu pertama/terakhir dipotong sesuai tanggal
  // yang dipilih, maksimal BRAND_WEEKS_MAX minggu terakhir. Kalau rentangnya hanya
  // 1 minggu (mis. "Tarikan terakhir"), ditampilkan BRAND_WEEKS minggu terakhir sampai `re`
  // supaya tetap terlihat tren. Minggu yang belum dimulai (masa depan) tidak ditampilkan.
  // Video yang ada di beberapa tarikan memakai angka tarikan terbaru.
  // Minggu yang belum pernah ditarik (untuk brand itu) = null.
  const BRAND_WEEKS = 8;
  const BRAND_WEEKS_MAX = 26;
  function brandWeekly(brandPulls, resultsByPull, rs, re, brands, now) {
    const t0 = now == null ? nowSec() : now;
    const lastStart = weekStartOf(re - 1, 3);
    const firstStart = weekStartOf(rs, 3);
    const span = Math.round((lastStart - firstStart) / (7 * DAY)) + 1;
    const mode = span <= 1 ? 'last' : 'range';
    const n = mode === 'last' ? BRAND_WEEKS : Math.min(span, BRAND_WEEKS_MAX);
    const capped = mode === 'range' && span > BRAND_WEEKS_MAX;
    let weeks = [];
    for (let i = n - 1; i >= 0; i--) {
      const s0 = lastStart - i * 7 * DAY;
      const s = mode === 'range' ? Math.max(s0, rs) : s0;
      const e = Math.min(s0 + 7 * DAY, re);
      if (e <= s) continue;
      weeks.push({ start: s, end: e, partial: e - s < 7 * DAY, label: shortRange(s, e), long: fmtPeriod(s, e, false) });
    }
    const future = weeks.filter((w) => w.start < t0);
    if (future.length) weeks = future;
    const asc = brandPulls.slice().sort((a, b) => a.createdAt - b.createdAt);
    const per = new Map(brands.map((b) => [b.username, { items: new Map(), cover: [] }]));
    for (const p of asc) {
      for (const r of resultsByPull.get(p.id) || []) {
        const x = per.get(r.username);
        if (!x || r.state !== 'ok') continue;
        x.cover.push([p.startSec, p.endSec]);
        for (const v of r.items || []) x.items.set(v.id, v);
      }
    }
    const rows = brands.map((b) => {
      const x = per.get(b.username);
      const items = [...x.items.values()];
      return {
        username: b.username,
        label: b.label,
        points: weeks.map((w) => {
          if (!covered(x.cover, w.start, w.end)) return { label: w.label, long: w.long, start: w.start, end: w.end, views: null, videos: null, totals: null };
          const inW = items.filter((v) => v.createTime >= w.start && v.createTime < w.end);
          const t = totalsOf(inW);
          return { label: w.label, long: w.long, start: w.start, end: w.end, views: t.views, videos: t.videos, totals: t };
        }),
      };
    });
    // Buang minggu kosong di depan (sebelum data pertama)
    let first = weeks.findIndex((w, i) => rows.some((r) => r.points[i].views != null));
    if (first < 0) first = Math.max(0, weeks.length - 1);
    for (const r of rows) r.points = r.points.slice(first);
    const shown = weeks.slice(first);
    return { weeks: shown, rows, mode, capped, partial: shown.some((w) => w.partial) };
  }

  // Awal minggu (00:00 WIB) yang memuat detik `sec`; dow 0 = Minggu, 3 = Rabu
  function weekStartOf(sec, dow) {
    const p = wibParts(sec);
    return wibMidnight(p.y, p.m, p.d - ((p.dow - dow + 7) % 7));
  }

  /* ------------------------------------------------------------------ */
  /* 3b. Performa tutor (bulanan, target video per toko per minggu)      */
  /* ------------------------------------------------------------------ */

  const TARGET_PER_WEEK = 3;
  const BULAN_PANJANG = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  function monthKey(y, m) { return y + '-' + String(m).padStart(2, '0'); }
  function monthLabel(key) { const [y, m] = key.split('-').map(Number); return BULAN_PANJANG[m - 1] + ' ' + y; }
  function monthOfWeek(start) { const p = wibParts(start); return monthKey(p.y, p.m); }

  // Semua minggu Minggu–Sabtu yang menyentuh bulan itu.
  // Bawaan dipilih: minggu yang hari Minggu-nya jatuh di bulan itu.
  function monthWeeks(key) {
    const [y, m] = key.split('-').map(Number);
    const first = wibMidnight(y, m, 1);
    const next = wibMidnight(y, m + 1, 1);
    const out = [];
    for (let s = weekStartOf(first, 0); s < next; s += 7 * DAY) {
      const p = wibParts(s);
      out.push({ key: secToDateInput(s), start: s, end: s + 7 * DAY, label: shortRange(s, s + 7 * DAY), inMonth: p.y === y && p.m === m });
    }
    return out;
  }

  // Bulan untuk tab Tutor: dari tarikan pertama sampai bulan ini
  function monthsBetween(fromSec, toSec) {
    const a = wibParts(fromSec);
    const b = wibParts(toSec);
    const out = [];
    let y = a.y;
    let m = a.m;
    while (y < b.y || (y === b.y && m <= b.m)) {
      out.push(monthKey(y, m));
      m++;
      if (m > 12) { m = 1; y++; }
    }
    return out;
  }

  // Daftar toko & tutor yang dipakai untuk satu bulan:
  // tarikan "Mingguan toko" terakhir yang DIBUAT di bulan itu (atau Sheet master
  // kalau dibaca lebih baru di bulan itu). Kalau tidak ada: tarikan terakhir
  // sebelum akhir bulan, lalu Sheet master.
  function pickRoster(pulls, master, key) {
    const [y, m] = key.split('-').map(Number);
    const ms = wibMidnight(y, m, 1) * 1000;
    const me = wibMidnight(y, m + 1, 1) * 1000;
    const cands = pulls.filter((p) => Array.isArray(p.roster) && p.roster.length)
      .map((p) => ({ at: p.createdAt, stores: p.roster, source: 'pull', pull: p }));
    if (master && master.stores && master.fetchedAt) cands.push({ at: master.fetchedAt, stores: master.stores, source: 'master' });
    cands.sort((a, b) => b.at - a.at);
    const inMonth = cands.find((c) => c.at >= ms && c.at < me);
    if (inMonth) return inMonth;
    const before = cands.find((c) => c.at < me && c.source === 'pull');
    if (before) return before;
    if (master && master.stores) return { at: master.fetchedAt || 0, stores: master.stores, source: 'master' };
    return { at: 0, stores: [], source: 'none' };
  }

  // Laporan tutor untuk minggu-minggu terpilih.
  // weeks: [{start,end,label}], roster: [{name,tutor,area,username}]
  function tutorReport(pulls, resultsByPull, weeks, roster, target) {
    const T = target || TARGET_PER_WEEK;
    const wk = weeks.map((w) => {
      const agg = aggregateAccounts(pulls, resultsByPull, w.start, w.end);
      const days = Math.round((w.end - w.start) / DAY);
      let cov = 0;
      for (let t = w.start; t < w.end; t += DAY) if (covered(agg.coverage, t, t + DAY)) cov++;
      return Object.assign({}, w, { has: agg.pulls.length > 0, full: cov >= days, coveredDays: cov, by: new Map(agg.accounts.map((a) => [a.username, a])) });
    });
    const usedUser = new Set();
    const stores = (roster || []).map((s, i) => {
      const own = s.username && !usedUser.has(s.username);
      if (own) usedUser.add(s.username);
      const cells = wk.map((w) => {
        if (!w.has) return { v: null, state: 'none' };
        if (!s.username) return { v: 0, state: 'nott' };
        if (!own) return { v: 0, state: 'dup' };
        const a = w.by.get(s.username);
        if (!a) return { v: 0, state: 'pending' };
        if (a.state !== 'ok') return { v: 0, state: a.state };
        return { v: a.totals.videos, state: 'ok', last: a.lastPostBefore };
      });
      const total = cells.reduce((n, c) => n + (c.v || 0), 0);
      return { order: i, name: s.name, tutor: s.tutor || '', area: s.area || '', username: s.username || '', cells, total, target: T * weeks.length };
    });
    const tmap = new Map();
    for (const s of stores) {
      const key = s.tutor || '(tanpa tutor)';
      if (!tmap.has(key)) tmap.set(key, { tutor: key, areas: new Map(), stores: [] });
      const t = tmap.get(key);
      t.stores.push(s);
      const ar = s.area || '';
      t.areas.set(ar, (t.areas.get(ar) || 0) + 1);
    }
    const mkRow = (label, area, list) => {
      const n = list.length;
      const weekTarget = n * T;
      const cells = wk.map((w, i) => {
        if (!w.has) return { v: null, perf: null };
        const v = list.reduce((x, s) => x + (s.cells[i].v || 0), 0);
        return { v, perf: weekTarget ? v / weekTarget : 0 };
      });
      const total = cells.reduce((x, c) => x + (c.v || 0), 0);
      const monthTarget = weekTarget * wk.length;
      return { tutor: label, area, stores: n, weekTarget, cells, monthTarget, total, pct: monthTarget ? total / monthTarget : 0 };
    };
    const tutors = [...tmap.values()].map((t) => {
      const area = [...t.areas.entries()].sort((a, b) => b[1] - a[1])[0][0];
      return Object.assign(mkRow(t.tutor, area, t.stores), { list: t.stores });
    });
    const areaName = (a) => a || '(tanpa area)';
    tutors.sort((a, b) => areaName(a.area).localeCompare(areaName(b.area)) || a.tutor.localeCompare(b.tutor));
    const total = mkRow('Total Pencapaian', '', stores);
    return { weeks: wk.map(({ by, ...w }) => w), stores, tutors, total, target: T };
  }

  // Ringkasan posting per tutor untuk satu minggu (indeks minggu di laporan)
  function tutorWeekPosting(rep, wi, min) {
    const k = min || rep.target;
    const one = (label, area, list) => {
      const ge = list.filter((s) => s.cells[wi].v != null && s.cells[wi].v >= k);
      const zero = list.filter((s) => s.cells[wi].state === 'ok' && s.cells[wi].v === 0);
      const low = list.filter((s) => s.cells[wi].state === 'ok' && s.cells[wi].v > 0 && s.cells[wi].v < k);
      const other = list.filter((s) => s.cells[wi].state !== 'ok' && s.cells[wi].state !== 'none');
      return { tutor: label, area, stores: list.length, ge: ge.length, zero: zero.length, pct: list.length ? ge.length / list.length : 0, zeroList: zero, lowList: low, otherList: other };
    };
    return {
      has: rep.weeks[wi] ? rep.weeks[wi].has : false,
      rows: rep.tutors.map((t) => one(t.tutor, t.area, t.list)),
      total: one('Total', '', rep.stores),
      min: k,
    };
  }

  /* ------------------------------------------------------------------ */
  /* 3c. Rating Google Maps                                              */
  /* ------------------------------------------------------------------ */

  // Rating yang ditampilkan: hitungan dari jumlah ulasan per bintang (2 desimal),
  // kalau tidak ada pakai rating Google (1 desimal)
  function mapsRatingOf(r) {
    if (!r || r.state !== 'ok') return null;
    const x = r.ratingPrecise != null ? r.ratingPrecise : r.rating;
    return x == null ? null : Math.round(x * 100) / 100;
  }

  // pulls: SEMUA tarikan Maps (untuk pembanding), shown: id tarikan yang ditampilkan.
  // rows: daftar toko {key,name,tutor,area,maps}. % = perubahan rating dibanding
  // tarikan berhasil sebelumnya untuk toko itu (boleh di luar rentang yang ditampilkan).
  function mapsReport(pulls, resultsByPull, shownIds, rows) {
    const asc = pulls.slice().sort((a, b) => a.createdAt - b.createdAt);
    const shown = new Set(shownIds);
    const cols = asc.filter((p) => shown.has(p.id));
    const by = new Map(asc.map((p) => [p.id, new Map((resultsByPull.get(p.id) || []).map((r) => [r.username, r]))]));
    const out = rows.map((st) => {
      let prevRating = null;
      let prevReviews = null;
      const cells = [];
      for (const p of asc) {
        const r = by.get(p.id).get(st.key);
        const rating = mapsRatingOf(r);
        const reviews = r && r.state === 'ok' ? (r.reviews != null ? r.reviews : 0) : null;
        const cell = {
          pullId: p.id, state: r ? r.state : (st.maps ? 'pending' : 'nolink'), rating, reviews,
          pct: rating != null && prevRating ? (rating - prevRating) / prevRating : null,
          newReviews: reviews != null && prevReviews != null ? reviews - prevReviews : null,
          placeName: r ? r.placeName || '' : '', closed: r ? r.closed || '' : '', error: r ? r.error || '' : '',
        };
        if (rating != null) prevRating = rating;
        if (reviews != null) prevReviews = reviews;
        if (shown.has(p.id)) cells.push(cell);
      }
      const last = cells.length ? cells[cells.length - 1] : null;
      return Object.assign({}, st, { cells, last });
    });
    // KPI dari tarikan terakhir yang ditampilkan
    const okLast = out.filter((x) => x.last && x.last.rating != null);
    const avg = okLast.length ? okLast.reduce((n, x) => n + x.last.rating, 0) / okLast.length : null;
    const kpi = {
      stores: out.length, ok: okLast.length, avg,
      reviews: okLast.reduce((n, x) => n + (x.last.reviews || 0), 0),
      newReviews: okLast.reduce((n, x) => n + Math.max(0, x.last.newReviews || 0), 0),
      down: okLast.filter((x) => x.last.pct != null && x.last.pct < 0).length,
      up: okLast.filter((x) => x.last.pct != null && x.last.pct > 0).length,
      below45: okLast.filter((x) => x.last.rating < 4.5).length,
    };
    return { pulls: cols, rows: out, kpi };
  }

  // Nama di Maps sangat berbeda dengan nama toko? (tidak ada kata ≥4 huruf yang sama)
  function mapsNameMismatch(storeName, placeName) {
    if (!placeName) return false;
    const words = (x) => String(x).toLowerCase().replace(/bingxue|bing xue|indonesia|official/g, ' ').split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    const a = words(storeName);
    const b = words(placeName);
    if (!a.length || !b.length) return false;
    return !a.some((w) => b.some((v) => v.includes(w) || w.includes(v)));
  }

  function fmtRating(x) { return x == null ? '' : x.toFixed(2).replace('.', ','); }
  function fmtDayMonth(sec) { const p = wibParts(sec); return String(p.d).padStart(2, '0') + '/' + String(p.m).padStart(2, '0'); }

  /* ------------------------------------------------------------------ */
  /* 4. Format & teks untuk Sheet                                        */
  /* ------------------------------------------------------------------ */

  function fmtNum(n) {
    n = Math.round(Number(n) || 0);
    const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
    return (n < 0 ? '-' : '') + s;
  }
  // Ringkas: 1.234 → "1.234", 12.345 → "12,3 rb", 1.234.567 → "1,23 jt"
  function fmtShort(n) {
    n = Number(n) || 0;
    const a = Math.abs(n);
    if (a >= 1e6) return (n / 1e6).toFixed(a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2).replace('.', ',') + ' jt';
    if (a >= 1e4) return (n / 1e3).toFixed(a >= 1e5 ? 0 : 1).replace('.', ',') + ' rb';
    return fmtNum(n);
  }
  // Untuk sumbu grafik: 3.000.000 → "3 jt", 2.500 → "2,5 rb"
  function fmtAxis(n) {
    n = Number(n) || 0;
    const a = Math.abs(n);
    const trim = (x, d) => x.toFixed(d).replace(/\.?0+$/, '').replace('.', ',');
    if (a >= 1e6) return trim(n / 1e6, 2) + ' jt';
    if (a >= 1e4) return trim(n / 1e3, 1) + ' rb';
    return fmtNum(n);
  }
  function fmtPct(x, digits) {
    if (!Number.isFinite(x)) return '';
    return (x * 100).toFixed(digits == null ? 1 : digits).replace('.', ',') + '%';
  }
  function fmtDate(sec, withDay) {
    if (sec == null) return '';
    const p = wibParts(sec);
    return (withDay ? HARI[p.dow] + ', ' : '') + p.d + ' ' + BULAN[p.m - 1] + ' ' + p.y;
  }
  function fmtShortDate(sec) {
    const p = wibParts(sec);
    return p.d + ' ' + BULAN[p.m - 1];
  }
  function fmtTime(sec) {
    const p = wibParts(sec);
    const z = (n) => String(n).padStart(2, '0');
    return z(p.hh) + '.' + z(p.mi);
  }
  function fmtDateTime(sec) {
    if (sec == null) return '';
    const p = wibParts(sec);
    return HARI[p.dow] + ' ' + p.d + ' ' + BULAN[p.m - 1] + ' ' + p.y + ' ' + fmtTime(sec);
  }
  function fmtIsoDate(sec) { return secToDateInput(sec); }
  function fmtPeriod(startSec, endSec, endIsNow) {
    const s = wibParts(startSec);
    const lastDay = endIsNow ? endSec : endSec - 1;
    const e = wibParts(lastDay);
    const left = s.y === e.y ? (s.m === e.m ? String(s.d) : s.d + ' ' + BULAN[s.m - 1]) : fmtDate(startSec);
    if (!endIsNow && s.y === e.y && s.m === e.m && s.d === e.d) return fmtDate(startSec);
    return left + ' – ' + (endIsNow ? fmtDateTime(endSec) + ' WIB' : fmtDate(lastDay));
  }
  function fmtDuration(ms) {
    const m = Math.round(ms / 60000);
    if (m < 1) return '< 1 mnt';
    if (m < 60) return m + ' mnt';
    return Math.floor(m / 60) + ' j ' + (m % 60) + ' mnt';
  }

  function tsvCell(v) { return String(v == null ? '' : v).replace(/[\t\r\n]+/g, ' '); }
  function tsv(rows) { return rows.map((r) => r.map(tsvCell).join('\t')).join('\n'); }

  function videoUrl(username, v) {
    return 'https://www.tiktok.com/@' + username + '/' + (v.type === 'foto' ? 'photo' : 'video') + '/' + v.id;
  }

  const STATE_LABEL = {
    ok: 'Berhasil', needlogin: 'Perlu login (18+)', notfound: 'Akun tidak ditemukan', private: 'Akun privat',
    error: 'Gagal diambil', hidden: 'Tidak terlihat', pending: 'Belum ditarik',
    search: 'Link membuka hasil pencarian', nolink: 'Tidak ada link Maps', mapsnotfound: 'Detail tidak tampil (link lama?)',
  };
  function stateLabel(a) {
    if (!a) return STATE_LABEL.pending;
    if (a.state === 'ok') return a.partial ? 'Sebagian terbaca' : (a.totals && a.totals.videos ? 'Posting' : 'Tidak posting');
    return STATE_LABEL[a.state] || a.state || '';
  }

  // "Salin ke Sheet": satu baris per toko di Sheet master (urutan sama), 3 kolom
  function sheetTSV(master, accounts) {
    const by = new Map(accounts.map((a) => [a.username, a]));
    const rows = [['Nama Toko', 'Total Video', 'Total Views']];
    for (const s of (master && master.stores) || []) {
      if (!s.username) { rows.push([s.name, 'Tidak ada TikTok', '']); continue; }
      const a = by.get(s.username);
      if (a && a.state === 'ok') rows.push([s.name, a.totals.videos, a.totals.views]);
      else rows.push([s.name, a ? STATE_LABEL[a.state] || a.state : STATE_LABEL.pending, '']);
    }
    return tsv(rows);
  }

  const api = {
    parseCSV, usernameFrom, parseMaster, storeAccounts, parseBrands,
    WIB, DAY, HARI, BULAN, wibParts, wibMidnight, dayStart, nowSec,
    presetStoreWeekly, presetStoreMidweek, presetBrandWeekly, presetForToday, KINDS, kindForToday,
    dateInputToSec, secToDateInput, rangeMonth, rangeLastDays, buckets, shortRange,
    engagementOf, erOf, totalsOf, summarizeItems, aggregateAccounts, storeDashboard, brandDashboard, brandWeekly, BRAND_WEEKS, BRAND_WEEKS_MAX, ER_MIN_VIEWS,
    MAPS_RE, mapsLinkFrom, mapsKeys, mapsAccounts, mapsRatingOf, mapsReport, mapsNameMismatch, fmtRating, fmtDayMonth,
    weekStartOf, TARGET_PER_WEEK, BULAN_PANJANG, monthKey, monthLabel, monthOfWeek, monthWeeks, monthsBetween, pickRoster, tutorReport, tutorWeekPosting, MASTER_VERSION,
    fmtNum, fmtShort, fmtAxis, fmtPct, fmtDate, fmtShortDate, fmtTime, fmtDateTime, fmtIsoDate, fmtPeriod, fmtDuration,
    tsv, videoUrl, STATE_LABEL, stateLabel, sheetTSV,
  };
  root.RVT = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
