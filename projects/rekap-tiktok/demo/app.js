/*
 * app.js: halaman utama Rekap Video TikTok.
 *   #toko  → dashboard toko Bingxue (dari tarikan "Mingguan toko")
 *   #tutor → performa tutor bulanan (target video per toko per minggu)
 *   #maps  → rating & total ulasan Google Maps per toko, per tarikan
 *   #brand → dashboard brand & kompetitor (dari tarikan "Mingguan brand")
 *   #tarik → tarik data, sumber Sheet, daftar brand, riwayat, backup
 */
(function () {
  'use strict';
  // Versi demo: API extension & fetch diganti (lihat demo-shim.js)
  const chrome = window.DEMO_CHROME;
  const fetch = window.DEMO_FETCH;

  const DEFAULT_CSV = 'https://docs.google.com/spreadsheets/d/e/CONTOH-DEMO/pub?output=csv';
  const DEFAULT_BRANDS = 'bingxue.demo | Bingxue\nkompetitor.a | Kompetitor A\nkompetitor.b | Kompetitor B\nkompetitor.c | Kompetitor C';
  const RUN_KEY = 'rvt2_run';
  const BEAT_KEY = 'rvt2_heartbeat';
  const STALE_MS = 75000;
  const DAY = RVT.DAY;

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const IC = {
    copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/></svg>',
    down: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
    img: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M20.5 16l-5-5-8 8.5"/></svg>',
    search: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M20 20l-4.2-4.2"/></svg>',
  };

  const S = {
    settings: { csvUrl: DEFAULT_CSV, delay: 6, mode: 'window', brandsText: DEFAULT_BRANDS, tokoBucket: '', tutorWeeks: {}, chainMaps: true },
    master: null,
    sheetNote: '',
    pulls: [],
    cache: new Map(),
    run: null,
    beat: 0,
    tab: null,
    charts: {},
    toko: { preset: 'last', rs: null, re: null, tutor: '', topMode: 'views', npSearch: '', search: '', sort: { key: 'views', dir: -1 }, showAll: false, expanded: null, last: null },
    brand: { preset: 'last', rs: null, re: null, last: null },
    tutor: { month: null, pweek: null, expanded: null, last: null },
    maps: { preset: 'last8', from: null, to: null, tutor: '', area: '', search: '', sort: 'order', last: null },
    tarik: null,
  };

  /* ================= Util ================= */

  let toastTimer = null;
  function toast(msg, ms) {
    const t = $('toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || 3500);
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch (e) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (e2) { ok = false; }
      ta.remove();
      return ok;
    }
  }
  function download(data, filename, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type: type || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError) resolve({ ok: false, error: chrome.runtime.lastError.message });
          else resolve(res || { ok: false });
        });
      } catch (e) { resolve({ ok: false, error: String(e) }); }
    });
  }
  const fileSafe = (s) => String(s).replace(/[\u2013\u2014]/g, '-').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
  const periodText = (p) => (p.group === 'maps' ? 'Rating per ' + RVT.fmtDateTime(Math.floor(p.createdAt / 1000)) : RVT.fmtPeriod(p.startSec, p.endSec, p.endIsNow));
  const chipFor = (state, videos) => {
    if (state === 'ok') return videos ? '<span class="chip chip-ok">Posting</span>' : '<span class="chip">Tidak posting</span>';
    if (state === 'needlogin' || state === 'private') return '<span class="chip chip-warn">' + esc(RVT.STATE_LABEL[state]) + '</span>';
    return '<span class="chip chip-bad">' + esc(RVT.STATE_LABEL[state] || state || 'Gagal') + '</span>';
  };
  function lastPostText(sec, rs) {
    if (sec == null) return 'Belum ada / lebih lama';
    const days = Math.floor((rs - sec) / DAY);
    return 'Terakhir ' + RVT.fmtShortDate(sec) + (days > 60 ? ' (' + days + ' hari)' : '');
  }
  function pngBtn(id) {
    return '<button class="btn icon-btn" data-act="png" data-id="' + id + '" title="Simpan grafik sebagai gambar" aria-label="Simpan grafik sebagai gambar">' + IC.img + '</button>';
  }
  // Grafik digambar setelah kotaknya ada di halaman, selebar kotaknya
  function chartBox(id, build, meta) {
    S.charts[id] = Object.assign({ build }, meta);
    return '<div class="chart" data-chart="' + id + '" id="ch-' + id + '"></div>';
  }
  function drawCharts(root) {
    (root || document).querySelectorAll('[data-chart]').forEach((el) => {
      const c = S.charts[el.dataset.chart];
      if (!c) return;
      const w = Math.max(300, Math.round(el.clientWidth || 640));
      c.svg = c.build(w);
      el.innerHTML = c.svg;
    });
  }

  /* ================= Data ================= */

  async function loadSettings() {
    const s = await DB.kvGet('settings');
    if (s) Object.assign(S.settings, s);
    S.master = (await DB.kvGet('master')) || null;
  }
  // Sheet yang tersimpan dari versi lama (belum membaca kolom AREA) perlu dibaca ulang
  const masterStale = () => !S.master || S.master.version !== RVT.MASTER_VERSION;
  async function saveSettings() { await DB.kvSet('settings', S.settings); }

  async function loadPulls() {
    S.pulls = ((await DB.allPulls()) || []).sort((a, b) => b.createdAt - a.createdAt);
  }
  const pullsOf = (kind) => S.pulls.filter((p) => p.kind === kind);
  async function ensureResults(pulls) {
    for (const p of pulls) {
      if (!S.cache.has(p.id) || p.status === 'running' || p.status === 'paused') S.cache.set(p.id, (await DB.resultsOf(p.id)) || []);
    }
    return S.cache;
  }
  function brandsList() { return RVT.parseBrands(S.settings.brandsText); }
  const isRunning = () => S.run && (S.run.status === 'running' || S.run.status === 'paused');

  async function readSheet(silent) {
    const url = (S.settings.csvUrl || '').trim();
    if (!url) throw new Error('Link CSV Google Sheet belum diisi');
    const resp = await fetch(url, { cache: 'no-store', credentials: 'omit' });
    if (!resp.ok) throw new Error('Sheet tidak bisa dibaca (HTTP ' + resp.status + ')');
    const text = await resp.text();
    if (/^\s*<!doctype html|<html/i.test(text)) throw new Error('Link ini bukan CSV. Pastikan dipublikasikan dengan format "Comma-separated values (.csv)".');
    const m = RVT.parseMaster(text);
    m.fetchedAt = Date.now();
    m.url = url;
    // Perubahan dibanding Sheet sebelumnya
    const old = S.master;
    if (old && old.stores) {
      const oldBy = new Map(old.stores.map((s) => [s.name, s.username]));
      let added = 0;
      let changed = 0;
      for (const s of m.stores) {
        if (!oldBy.has(s.name)) added++;
        else if (oldBy.get(s.name) !== s.username) changed++;
      }
      const removed = old.stores.filter((s) => !m.stores.some((x) => x.name === s.name)).length;
      const parts = [];
      if (added) parts.push(added + ' toko baru');
      if (removed) parts.push(removed + ' toko hilang dari Sheet');
      if (changed) parts.push(changed + ' username berubah');
      S.sheetNote = parts.length ? 'Sejak dibaca sebelumnya: ' + parts.join(', ') + '.' : '';
    }
    S.master = m;
    await DB.kvSet('master', m);
    if (!silent) toast('Sheet terbaca: ' + m.stats.uniqueAccounts + ' akun TikTok toko.');
    return m;
  }

  /* ================= Routing ================= */

  function currentTab() {
    const h = location.hash.replace('#', '');
    return ['toko', 'tutor', 'maps', 'brand', 'tarik'].includes(h) ? h : null;
  }
  async function show(tab) {
    S.tab = tab;
    document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
    ['toko', 'tutor', 'maps', 'brand', 'tarik'].forEach((t) => { $('view-' + t).hidden = t !== tab; });
    renderTopActions();
    if (tab === 'toko') await renderToko();
    else if (tab === 'tutor') await renderTutor();
    else if (tab === 'maps') await renderMaps();
    else if (tab === 'brand') await renderBrand();
    else renderTarik();
  }
  function renderTopActions() {
    const el = $('topActions');
    if (S.tab === 'toko' && pullsOf('toko-mingguan').length) {
      el.innerHTML = '<button class="btn" data-act="toko-copy">' + IC.copy + 'Salin ke Sheet</button>'
        + '<button class="btn btn-primary" data-act="toko-xlsx">' + IC.down + 'Unduh Excel</button>';
    } else if (S.tab === 'tutor' && pullsOf('toko-mingguan').length) {
      el.innerHTML = '<button class="btn" data-act="tutor-copy">' + IC.copy + 'Salin ke Sheet</button>'
        + '<button class="btn btn-primary" data-act="tutor-xlsx">' + IC.down + 'Unduh Excel</button>';
    } else if (S.tab === 'maps' && pullsOf('maps-toko').length) {
      el.innerHTML = '<button class="btn" data-act="maps-copy">' + IC.copy + 'Salin ke Sheet</button>'
        + '<button class="btn btn-primary" data-act="maps-xlsx">' + IC.down + 'Unduh Excel</button>';
    } else if (S.tab === 'brand' && pullsOf('brand-mingguan').length) {
      el.innerHTML = '<button class="btn" data-act="brand-copy">' + IC.copy + 'Salin ringkasan</button>'
        + '<button class="btn btn-primary" data-act="brand-xlsx">' + IC.down + 'Unduh Excel</button>';
    } else el.innerHTML = '';
  }

  /* ================= Rentang tanggal dashboard ================= */

  function rangeFor(kind, st) {
    const pulls = pullsOf(kind);
    const latest = pulls[0];
    const now = RVT.nowSec();
    if (st.preset === 'custom' && st.rs != null && st.re != null) return { rs: st.rs, re: st.re };
    if (st.preset === '4w' && latest) return { rs: latest.endSec - 28 * DAY, re: latest.endSec };
    if (st.preset === 'month') { const r = RVT.rangeMonth(now, 0); return { rs: r.startSec, re: r.endSec }; }
    if (st.preset === 'prevmonth') { const r = RVT.rangeMonth(now, -1); return { rs: r.startSec, re: r.endSec }; }
    if (latest) return { rs: latest.startSec, re: latest.endIsNow ? latest.endSec : latest.endSec };
    return null;
  }
  function filterBar(prefix, st, r, presets, extra, agg) {
    const pill = (k, t) => '<button class="' + (st.preset === k ? 'on' : '') + '" data-act="' + prefix + '-preset" data-v="' + k + '">' + t + '</button>';
    const used = agg.pulls.length
      ? 'Angka per tarikan ' + agg.pulls.slice(-3).map((p) => '<b>' + esc(RVT.fmtDateTime(Math.floor(p.createdAt / 1000))) + '</b>').join(', ') + (agg.pulls.length > 3 ? ' +' + (agg.pulls.length - 3) : '')
      : 'Tidak ada tarikan di rentang ini';
    return '<div class="card filter">'
      + '<span class="lbl">Tanggal posting</span>'
      + '<label class="sr" for="' + prefix + 'From">Dari</label><input type="date" id="' + prefix + 'From" data-act="' + prefix + '-date" value="' + RVT.secToDateInput(r.rs) + '">'
      + '<span class="muted">–</span>'
      + '<label class="sr" for="' + prefix + 'To">Sampai</label><input type="date" id="' + prefix + 'To" data-act="' + prefix + '-date" value="' + RVT.secToDateInput(r.re - 1) + '">'
      + '<div class="seg" role="group" aria-label="Pilihan cepat">' + presets.map((p) => pill(p[0], p[1])).join('') + '</div>'
      + (extra || '')
      + '<span class="spacer"></span><span class="info">' + used + '</span></div>';
  }
  function emptyState(title, text) {
    return '<div class="card empty"><h2>' + esc(title) + '</h2><p>' + esc(text) + '</p><a class="btn btn-primary" href="#tarik">Ke halaman Tarik data</a></div>';
  }

  /* ================= Dashboard toko ================= */

  async function renderToko() {
    const el = $('view-toko');
    const pulls = pullsOf('toko-mingguan');
    if (!pulls.length) { el.innerHTML = emptyState('Belum ada data toko', 'Jalankan tarikan "Mingguan toko" di halaman Tarik data. Hasilnya otomatis muncul di sini.'); return; }
    const st = S.toko;
    const r = rangeFor('toko-mingguan', st);
    await ensureResults(pulls);
    const agg = RVT.aggregateAccounts(pulls, S.cache, r.rs, r.re);
    const d = RVT.storeDashboard(agg, r.rs, r.re, { tutor: st.tutor, bucket: S.settings.tokoBucket || '' });
    st.last = { agg, d, r };
    const tutors = [...new Set(agg.accounts.map((a) => a.tutor).filter(Boolean))].sort();
    const tutorSel = '<label class="sr" for="tokoTutor">Tutor</label><select id="tokoTutor" data-act="toko-tutor"><option value="">Semua tutor</option>'
      + tutors.map((t) => '<option' + (t === st.tutor ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>';
    const presets = [['last', 'Tarikan terakhir'], ['4w', '4 minggu'], ['month', 'Bulan ini'], ['prevmonth', 'Bulan lalu']];
    const running = agg.pulls.some((p) => p.status === 'running' || p.status === 'paused');
    const subTitle = 'Posting ' + RVT.fmtPeriod(r.rs, r.re, false) + (st.tutor ? ' · tutor ' + st.tutor : '');
    S.charts = {};

    let h = filterBar('toko', st, r, presets, tutorSel, agg);
    if (running) h += '<div class="banner info">Tarikan untuk periode ini masih berjalan, jadi angkanya belum lengkap.</div>';
    if (!agg.pulls.length) h += '<div class="banner">Belum ada tarikan "Mingguan toko" yang mencakup tanggal ini.</div>';

    const t = d.totals;
    const noTT = S.master ? S.master.stats.noTikTok : 0;
    const okN = d.ok.length;
    const pct = okN ? Math.round((d.posting.length / okN) * 100) : 0;
    h += '<div class="kpis">'
      + kpi('Video diposting', RVT.fmtNum(t.videos), d.posting.length ? 'Rata-rata ' + (t.videos / d.posting.length).toFixed(1).replace('.', ',') + ' per toko yang posting' : '')
      + kpi('Total views', RVT.fmtShort(t.views), t.videos ? 'Rata-rata ' + RVT.fmtNum(t.views / t.videos) + ' per video' : '', RVT.fmtNum(t.views))
      + kpi('Total engagement', RVT.fmtShort(t.engagement), 'Likes ' + RVT.fmtShort(t.likes) + ' · komen ' + RVT.fmtShort(t.comments) + ' · share ' + RVT.fmtShort(t.shares) + ' · save ' + RVT.fmtShort(t.saves), RVT.fmtNum(t.engagement))
      + kpi('Engagement rate', RVT.fmtPct(t.er, 2), 'Total engagement ÷ total views')
      + '<div class="kpi"><div class="k">Toko yang posting</div><div class="v">' + RVT.fmtNum(d.posting.length) + ' <small>/ ' + RVT.fmtNum(okN) + '</small></div>'
      + '<div class="meter"><div style="width:' + pct + '%"></div></div><div class="d">' + pct + '% toko aktif di periode ini</div></div>'
      + '<div class="kpi"><div class="k">Toko tidak posting</div><div class="v bad">' + RVT.fmtNum(d.notPosting.length) + '</div><div class="d">'
      + (d.failed.length ? d.failed.length + ' akun gagal/perlu dicek' : 'Semua akun terbaca') + (noTT && !st.tutor ? ' · ' + noTT + ' toko tanpa TikTok' : '') + '</div></div>'
      + '</div>';

    const unit = d.bucketMode === 'week' ? 'minggu' : 'hari';
    const vidSvg = (w) => Charts.line({ width: w, points: d.series.map((s) => ({ label: s.label, long: s.long, value: s.videos })), fmt: RVT.fmtNum, tickFmt: RVT.fmtAxis, integer: true, label: 'Video diposting per ' + unit });
    const viewSvg = (w) => Charts.line({ width: w, points: d.series.map((s) => ({ label: s.label, long: s.long, value: s.views })), fmt: RVT.fmtShort, tickFmt: RVT.fmtAxis, label: 'Views per ' + unit });
    const bucketSeg = '<div class="seg" role="group" aria-label="Tampilkan per">' + [['day', 'Per hari'], ['week', 'Per minggu']].map((m) => '<button class="' + (d.bucketMode === m[0] ? 'on' : '') + '" data-act="toko-bucket" data-v="' + m[0] + '">' + m[1] + '</button>').join('') + '</div>';
    const weekNote = unit === 'minggu' ? '. Minggu = Minggu–Sabtu' : '';
    h += '<div class="row">'
      + chartCard('toko-vid', 'Video diposting per ' + unit, 'Jumlah video semua toko, menurut tanggal posting' + weekNote, vidSvg, subTitle, bucketSeg)
      + chartCard('toko-views', 'Views per ' + (unit === 'hari' ? 'tanggal posting' : 'minggu posting'), 'Total views video yang diposting di ' + unit + ' itu' + weekNote, viewSvg, subTitle, bucketSeg)
      + '</div>';

    // 10 toko teratas + tidak posting
    const mode = st.topMode;
    const top = d.top[mode];
    const topRows = top.map((a) => ({
      label: a.label, sub: a.tutor, value: mode === 'er' ? a.totals.er : mode === 'videos' ? a.totals.videos : a.totals.views,
      text: mode === 'er' ? RVT.fmtPct(a.totals.er, 2) : mode === 'videos' ? RVT.fmtNum(a.totals.videos) : RVT.fmtShort(a.totals.views),
    }));
    const topSvg = (w) => Charts.hbar({ width: w, rows: topRows, label: '10 toko teratas' });
    const topSub = mode === 'er' ? 'Menurut engagement rate (hanya toko dengan minimal ' + RVT.fmtNum(RVT.ER_MIN_VIEWS) + ' views)' : mode === 'videos' ? 'Menurut jumlah video' : 'Menurut total views';
    h += '<div class="row"><div class="card grow2"><div class="card-head"><div class="ttl"><h2>10 toko teratas</h2><div class="sub">' + topSub + '</div></div>'
      + '<div class="seg">' + [['views', 'Views'], ['er', 'ER'], ['videos', 'Jumlah video']].map((m) => '<button class="' + (mode === m[0] ? 'on' : '') + '" data-act="toko-top" data-v="' + m[0] + '">' + m[1] + '</button>').join('') + '</div>'
      + pngBtn('toko-top') + '</div>' + chartBox('toko-top', topSvg, { title: '10 toko teratas · ' + ({ views: 'views', er: 'engagement rate', videos: 'jumlah video' })[mode], subtitle: subTitle, filename: 'top10-toko-' + mode }) + '</div>';

    h += '<div class="card grow1" id="npCard">' + notPostingHtml(d) + '</div></div>';

    // per tutor
    const tutorRows = d.tutors.map((x) => ({ label: x.tutor, sub: x.posting + '/' + x.ok + ' toko posting', value: x.videos, text: RVT.fmtNum(x.videos) }));
    const tutorSvg = (w) => Charts.hbar({ width: w, rows: tutorRows, label: 'Total video per tutor', labelMax: 320 });
    h += '<div class="card"><div class="card-head"><div class="ttl"><h2>Total video per tutor</h2><div class="sub">Semua tutor, diurutkan dari video terbanyak. Angka di samping nama = toko yang posting / toko yang terbaca.</div></div>'
      + pngBtn('toko-tutor') + '</div>' + chartBox('toko-tutor', tutorSvg, { title: 'Total video per tutor', subtitle: subTitle, filename: 'video-per-tutor', pngWidth: 900 }) + '</div>';

    // 10 video teratas
    h += '<div class="card flush"><div class="card-head"><div class="ttl"><h2>10 video teratas</h2><div class="sub">Diurutkan menurut views. ER = (likes + komen + share + save) ÷ views</div></div></div>'
      + '<div class="table-wrap"><table><thead><tr><th>#</th><th>Toko</th><th>Tutor</th><th>Diposting</th><th>Tipe</th><th class="num">Views</th><th class="num">Likes</th><th class="num">Komen</th><th class="num">Share</th><th class="num">Save</th><th class="num">ER</th><th>Video</th></tr></thead><tbody>'
      + (d.topVideos.length ? d.topVideos.map((v, i) => videoRow(v, i + 1, true)).join('') : '<tr><td colspan="12" class="muted">Belum ada video di periode ini.</td></tr>')
      + '</tbody></table></div></div>';

    h += '<div class="card flush" id="allCard">' + allStoresHtml(d) + '</div>';
    el.innerHTML = h;
    drawCharts(el);
  }

  function kpi(k, v, d, title) {
    return '<div class="kpi"' + (title ? ' title="' + esc(title) + '"' : '') + '><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + '</div><div class="d">' + esc(d || '') + '</div></div>';
  }
  function chartCard(id, title, sub, svg, subtitle, extra) {
    return '<div class="card grow"><div class="card-head"><div class="ttl"><h2>' + esc(title) + '</h2><div class="sub">' + esc(sub) + '</div></div>' + (extra || '') + pngBtn(id) + '</div>'
      + chartBox(id, svg, { title, subtitle, filename: fileSafe(title.toLowerCase()) }) + '</div>';
  }
  function videoRow(v, rank, withTutor) {
    const eng = RVT.engagementOf(v);
    return '<tr><td class="muted">' + rank + '</td><td>' + esc(v.label) + '</td>' + (withTutor ? '<td>' + esc(v.tutor || '') + '</td>' : '')
      + '<td class="nowrap">' + esc(RVT.fmtDateTime(v.createTime)) + '</td><td>' + (v.type === 'foto' ? 'Foto' : 'Video') + (v.pinned ? ' · dipin' : '') + '</td>'
      + '<td class="num"><b>' + RVT.fmtNum(v.views) + '</b></td><td class="num">' + RVT.fmtNum(v.likes) + '</td><td class="num">' + RVT.fmtNum(v.comments) + '</td>'
      + '<td class="num">' + RVT.fmtNum(v.shares) + '</td><td class="num">' + RVT.fmtNum(v.saves) + '</td><td class="num">' + (v.views ? RVT.fmtPct(RVT.erOf(eng, v.views), 2) : '') + '</td>'
      + '<td><a href="' + esc(RVT.videoUrl(v.username, v)) + '" target="_blank" rel="noopener">Buka</a></td></tr>';
  }

  function notPostingHtml(d) {
    const q = S.toko.npSearch.trim().toLowerCase();
    const list = d.notPosting.filter((a) => !q || a.label.toLowerCase().includes(q) || (a.tutor || '').toLowerCase().includes(q));
    return '<div class="card-head"><div class="ttl"><h2>Toko tidak posting <span style="color:var(--bad)">· ' + d.notPosting.length + '</span></h2>'
      + '<div class="sub">Tidak ada video di periode ini, mulai dari yang paling lama tidak posting</div></div>'
      + '<button class="btn btn-sm" data-act="np-copy">' + IC.copy + 'Salin daftar</button></div>'
      + '<label class="search" style="width:100%;margin-bottom:8px">' + IC.search + '<span class="sr">Cari toko atau tutor</span><input type="search" data-act="np-search" placeholder="Cari toko / tutor" value="' + esc(S.toko.npSearch) + '" style="width:100%"></label>'
      + '<div class="list">' + (list.length ? list.map((a) => '<div class="it"><span>' + esc(a.label) + ' <span class="muted small">' + esc(a.tutor || '') + '</span></span><span class="r' + (a.lastPostBefore == null || d.rs - a.lastPostBefore > 30 * DAY ? ' bad' : '') + '">' + esc(lastPostText(a.lastPostBefore, d.rs)) + '</span></div>').join('')
        : '<div class="muted small" style="padding:8px 2px">' + (d.notPosting.length ? 'Tidak ada yang cocok.' : 'Semua toko posting di periode ini.') + '</div>') + '</div>';
  }

  const SORTS = {
    label: (a) => a.label.toLowerCase(), tutor: (a) => (a.tutor || '').toLowerCase(),
    videos: (a) => a.totals.videos, views: (a) => a.totals.views, likes: (a) => a.totals.likes, comments: (a) => a.totals.comments,
    shares: (a) => a.totals.shares, saves: (a) => a.totals.saves, engagement: (a) => a.totals.engagement, er: (a) => a.totals.er,
    last: (a) => a.lastPostBefore || 0, order: (a) => a.order || 0,
  };
  function allStoresHtml(d) {
    const st = S.toko;
    const q = st.search.trim().toLowerCase();
    let rows = d.accounts.filter((a) => !q || a.label.toLowerCase().includes(q) || a.username.includes(q) || (a.tutor || '').toLowerCase().includes(q));
    const f = SORTS[st.sort.key] || SORTS.views;
    rows = rows.slice().sort((a, b) => {
      if ((a.state === 'ok') !== (b.state === 'ok')) return a.state === 'ok' ? -1 : 1;
      const x = f(a);
      const y = f(b);
      return (x < y ? -1 : x > y ? 1 : 0) * st.sort.dir || (a.order || 0) - (b.order || 0);
    });
    const total = rows.length;
    if (!st.showAll) rows = rows.slice(0, 50);
    const th = (k, t, num) => '<th class="sortable' + (num ? ' num' : '') + '" data-act="sort" data-v="' + k + '">' + t + (st.sort.key === k ? ' <span class="arrow">' + (st.sort.dir < 0 ? '↓' : '↑') + '</span>' : '') + '</th>';
    let h = '<div class="card-head"><div class="ttl"><h2>Semua toko</h2><div class="sub">Klik judul kolom untuk mengurutkan, klik nama toko untuk melihat videonya</div></div>'
      + '<label class="search">' + IC.search + '<span class="sr">Cari</span><input type="search" data-act="all-search" placeholder="Cari toko / username / tutor" value="' + esc(st.search) + '"></label></div>'
      + '<div class="table-wrap"><table><thead><tr>' + th('order', 'No') + th('label', 'Toko') + th('tutor', 'Tutor') + '<th>Username</th><th>Status</th>'
      + th('videos', 'Video', 1) + th('views', 'Views', 1) + th('likes', 'Likes', 1) + th('comments', 'Komen', 1) + th('shares', 'Share', 1) + th('saves', 'Save', 1)
      + th('engagement', 'Engagement', 1) + th('er', 'ER', 1) + th('last', 'Posting terakhir sebelumnya') + '</tr></thead><tbody>';
    rows.forEach((a, i) => {
      const ok = a.state === 'ok';
      const t = a.totals;
      h += '<tr><td class="muted">' + (i + 1) + '</td><td><button class="linkbtn" data-act="expand" data-v="' + esc(a.username) + '">' + esc(a.label) + '</button></td><td>' + esc(a.tutor || '') + '</td>'
        + '<td><a href="https://www.tiktok.com/@' + esc(a.username) + '" target="_blank" rel="noopener" class="muted">@' + esc(a.username) + '</a></td>'
        + '<td>' + chipFor(a.state, t.videos) + (a.partial ? ' <span class="chip chip-warn">sebagian</span>' : '') + '</td>'
        + (ok ? '<td class="num">' + RVT.fmtNum(t.videos) + '</td><td class="num"><b>' + RVT.fmtNum(t.views) + '</b></td><td class="num">' + RVT.fmtNum(t.likes) + '</td><td class="num">' + RVT.fmtNum(t.comments) + '</td><td class="num">' + RVT.fmtNum(t.shares) + '</td><td class="num">' + RVT.fmtNum(t.saves) + '</td><td class="num">' + RVT.fmtNum(t.engagement) + '</td><td class="num">' + (t.views ? RVT.fmtPct(t.er, 2) : '') + '</td>'
          : '<td colspan="8" class="muted small">' + esc(a.error || '') + '</td>')
        + '<td class="nowrap muted">' + (ok && !t.videos ? esc(lastPostText(a.lastPostBefore, d.rs).replace('Terakhir ', '')) : '') + '</td></tr>';
      if (st.expanded === a.username) {
        h += '<tr class="expand"><td></td><td colspan="13">' + (a.items.length
          ? '<table><thead><tr><th>Diposting</th><th>Tipe</th><th class="num">Views</th><th class="num">Likes</th><th class="num">Komen</th><th class="num">Share</th><th class="num">Save</th><th class="num">ER</th><th>Caption</th><th>Video</th></tr></thead><tbody>'
            + a.items.map((v) => '<tr><td class="nowrap">' + esc(RVT.fmtDateTime(v.createTime)) + '</td><td>' + (v.type === 'foto' ? 'Foto' : 'Video') + (v.pinned ? ' · dipin' : '') + '</td><td class="num">' + RVT.fmtNum(v.views) + '</td><td class="num">' + RVT.fmtNum(v.likes) + '</td><td class="num">' + RVT.fmtNum(v.comments) + '</td><td class="num">' + RVT.fmtNum(v.shares) + '</td><td class="num">' + RVT.fmtNum(v.saves) + '</td><td class="num">' + (v.views ? RVT.fmtPct(RVT.erOf(RVT.engagementOf(v), v.views), 2) : '') + '</td><td class="desc">' + esc((v.desc || '').slice(0, 100)) + '</td><td><a href="' + esc(RVT.videoUrl(a.username, v)) + '" target="_blank" rel="noopener">Buka</a></td></tr>').join('')
            + '</tbody></table>'
          : '<span class="muted small">Tidak ada video di periode ini.</span>') + '</td></tr>';
      }
    });
    h += '</tbody></table></div><div class="table-foot"><span>Menampilkan ' + rows.length + ' dari ' + total + ' toko</span><span class="spacer"></span>'
      + (total > 50 ? '<button class="btn btn-sm" data-act="all-toggle">' + (st.showAll ? 'Tampilkan 50 saja' : 'Tampilkan semua') + '</button>' : '') + '</div>';
    return h;
  }

  /* ================= Dashboard brand ================= */

  async function renderBrand() {
    const el = $('view-brand');
    const pulls = pullsOf('brand-mingguan');
    if (!pulls.length) { el.innerHTML = emptyState('Belum ada data brand & kompetitor', 'Jalankan tarikan "Mingguan brand" di halaman Tarik data (biasanya hari Rabu).'); return; }
    const st = S.brand;
    const r = rangeFor('brand-mingguan', st);
    await ensureResults(pulls);
    const brands = brandsList();
    const bd = RVT.brandDashboard(pulls, S.cache, r.rs, r.re, brands);
    st.last = { bd, r };
    S.charts = {};
    const subTitle = 'Posting ' + RVT.fmtPeriod(r.rs, r.re, false);
    const presets = [['last', 'Tarikan terakhir'], ['4w', '4 minggu'], ['month', 'Bulan ini'], ['prevmonth', 'Bulan lalu']];
    let h = filterBar('brand', st, r, presets, '', { pulls: bd.pulls });
    const colorOf = (i) => (i === 0 ? Charts.colors.accent : Charts.colors.gray);

    h += '<div class="bcards">' + bd.brands.map((b, i) => {
      const t = b.totals;
      const ok = b.state === 'ok';
      const delta = b.followersDelta;
      return '<div class="bcard' + (i === 0 ? ' main' : '') + '"><div class="nm"><span class="dot" style="background:' + colorOf(i) + '"></span>' + esc(b.label)
        + (i === 0 ? ' <span class="chip chip-accent">Akun utama</span>' : '') + (b.state && !ok ? ' ' + chipFor(b.state) : '') + '</div>'
        + '<div class="sub"><a href="https://www.tiktok.com/@' + esc(b.username) + '" target="_blank" rel="noopener" class="muted">@' + esc(b.username) + '</a></div>'
        + '<div class="sub" style="margin-top:10px;color:var(--ink-2)">Followers</div>'
        + '<div style="display:flex;align-items:baseline;gap:10px;flex-wrap:wrap"><span class="fl" title="' + (b.followers != null ? RVT.fmtNum(b.followers) : '') + '">' + (b.followers != null ? RVT.fmtShort(b.followers) : '–') + '</span>'
        + (delta != null ? '<span class="delta ' + (delta >= 0 ? 'up' : 'down') + '">' + (delta >= 0 ? '▲ ' : '▼ ') + RVT.fmtNum(Math.abs(delta)) + ' sejak ' + esc(RVT.fmtShortDate(Math.floor(b.prevPullAt / 1000))) + '</span>' : '') + '</div>'
        + '<div class="bgrid"><div><div class="k">Video</div><div class="v">' + (ok ? RVT.fmtNum(t.videos) : '–') + '</div></div>'
        + '<div><div class="k">Views</div><div class="v">' + (ok ? RVT.fmtShort(t.views) : '–') + '</div></div>'
        + '<div><div class="k">ER</div><div class="v">' + (ok && t.views ? RVT.fmtPct(t.er, 2) : '–') + '</div></div></div></div>';
    }).join('') + '</div>';

    const main = bd.history[0];
    const folSvg = (w) => Charts.line({ width: w, points: main ? main.points.map((p) => ({ label: p.label, value: p.followers })) : [], fmt: RVT.fmtNum, tickFmt: RVT.fmtAxis, zoom: true, label: 'Followers akun utama' });
    const cmp = (title, fn, txt) => ({
      title, rows: bd.brands.map((b, i) => ({ label: b.label, value: b.state === 'ok' ? fn(b) : 0, text: b.state === 'ok' ? txt(b) : '–', bold: i === 0, color: colorOf(i) })),
    });
    const cmpSvg = (w) => Charts.sections({ width: w, sections: [
      cmp('Views', (b) => b.totals.views, (b) => RVT.fmtShort(b.totals.views)),
      cmp('Jumlah video', (b) => b.totals.videos, (b) => RVT.fmtNum(b.totals.videos)),
      cmp('Engagement', (b) => b.totals.engagement, (b) => RVT.fmtShort(b.totals.engagement)),
      cmp('Engagement rate', (b) => b.totals.er, (b) => RVT.fmtPct(b.totals.er, 2)),
    ], label: 'Perbandingan brand' });
    // Followers akun utama: sendiri, selebar halaman
    h += chartCard('brand-fol', 'Followers ' + (main ? main.label : 'akun utama'), 'Dicatat setiap tarikan brand (maks. 12 tarikan terakhir)', folSvg, 'Per tanggal tarik');

    // Engagement per brand: likes, komen, share, save
    const engRows = (b, i) => [['Likes', 'likes'], ['Komen', 'comments'], ['Share', 'shares'], ['Save', 'saves']].map(([l, k]) => ({
      label: l, value: b.state === 'ok' ? b.totals[k] : 0, text: b.state === 'ok' ? RVT.fmtNum(b.totals[k]) : '–', color: colorOf(i), bold: i === 0,
    }));
    const engGroups = bd.brands.map((b, i) => ({
      title: b.label, color: colorOf(i), bold: i === 0, rows: engRows(b, i),
      sub: b.state === 'ok' ? 'Total ' + RVT.fmtNum(b.totals.engagement) + (b.totals.views ? ' · ER ' + RVT.fmtPct(b.totals.er, 2) : '') : (RVT.STATE_LABEL[b.state] || 'Belum ditarik'),
    }));
    const engMax = Math.max(1, ...bd.brands.filter((b) => b.state === 'ok').flatMap((b) => [b.totals.likes, b.totals.comments, b.totals.shares, b.totals.saves]));
    const engSvg = (w) => Charts.groups({ width: w, groups: engGroups, max: engMax, cols: w >= 960 ? 4 : w >= 420 ? 2 : 1, rowH: 28, label: 'Engagement per brand' });
    // Perbandingan & Engagement berdampingan
    h += '<div class="row">'
      + '<div class="card grow"><div class="card-head"><div class="ttl"><h2>Perbandingan ' + esc(RVT.fmtPeriod(r.rs, r.re, false)) + '</h2><div class="sub">Akun utama hijau, kompetitor abu-abu</div></div>' + pngBtn('brand-cmp') + '</div>'
      + chartBox('brand-cmp', cmpSvg, { title: 'Perbandingan brand & kompetitor', subtitle: subTitle, filename: 'perbandingan-brand' }) + '</div>'
      + '<div class="card grow"><div class="card-head"><div class="ttl"><h2>Engagement</h2><div class="sub">Likes, komen, share, dan save per brand, posting ' + esc(RVT.fmtPeriod(r.rs, r.re, false)) + '. Total = likes + komen + share + save. Skala sama untuk semua brand.</div></div>' + pngBtn('brand-eng') + '</div>'
      + chartBox('brand-eng', engSvg, { title: 'Engagement per brand', subtitle: subTitle, filename: 'engagement-brand' }) + '</div>'
      + '</div>';

    h += '<div class="card" id="bwCard">' + brandWeeklyHtml(bd, r) + '</div>';

    h += '<div class="card flush"><div class="card-head"><div class="ttl"><h2>Video teratas, semua brand</h2><div class="sub">Diurutkan menurut views</div></div></div>'
      + '<div class="table-wrap"><table><thead><tr><th>#</th><th>Brand</th><th>Diposting</th><th>Tipe</th><th class="num">Views</th><th class="num">Likes</th><th class="num">Komen</th><th class="num">Share</th><th class="num">Save</th><th class="num">ER</th><th>Video</th></tr></thead><tbody>'
      + (bd.topVideos.length ? bd.topVideos.map((v, i) => videoRow(v, i + 1, false)).join('') : '<tr><td colspan="11" class="muted">Belum ada video di periode ini.</td></tr>')
      + '</tbody></table></div></div>';
    el.innerHTML = h;
    drawCharts(el);
  }

  // Views mingguan per brand: pilih brand (bisa lebih dari satu / semua) dan skala sumbu
  function brandWeeklyHtml(bd, r) {
    const wk = bd.weekly;
    const colorOf = (i) => (i === 0 ? Charts.colors.accent : Charts.colors.gray);
    const hide = new Set(S.settings.bwHide || []);
    let shown = wk.rows.map((x, i) => ({ x, i })).filter((o) => !hide.has(o.x.username));
    if (!shown.length) shown = wk.rows.map((x, i) => ({ x, i }));
    const allOn = shown.length === wk.rows.length;
    const own = S.settings.bwScale === 'own';
    const allViews = shown.flatMap((o) => o.x.points.map((p) => p.views || 0));
    const wkRange = wk.weeks.length ? RVT.fmtPeriod(wk.weeks[0].start, wk.weeks[wk.weeks.length - 1].end, false) : '';
    const panelsSvg = (w) => {
      const cols = w >= 560 && shown.length > 1 ? 2 : 1;
      return Charts.panels({
        cols, panelW: Math.floor((w - (cols - 1) * 18) / cols), panelH: 240, fmt: RVT.fmtShort, tickFmt: RVT.fmtAxis,
        max: Math.max(1, ...allViews),
        panels: shown.map(({ x, i }) => ({ title: x.label, color: colorOf(i), max: own && x.points.some((p) => p.views) ? null : undefined, points: x.points.map((p) => ({ label: p.label, long: 'Posting ' + p.long + (p.videos != null ? ' · ' + p.videos + ' video' : ''), value: p.views })) })),
        label: 'Views per minggu per brand',
      });
    };
    const wkWhich = wk.mode === 'last'
      ? 'Rentang tanggal di atas hanya 1 minggu, jadi ditampilkan ' + RVT.BRAND_WEEKS + ' minggu terakhir sampai ' + RVT.fmtDate(r.re - 1) + '. Pilih rentang 2 minggu atau lebih untuk mengatur periodenya.'
      : 'Mengikuti rentang tanggal di atas' + (wk.capped ? ' (' + RVT.BRAND_WEEKS_MAX + ' minggu terakhir)' : '') + '.' + (wk.partial ? ' Minggu yang terpotong tanggal pilihan hanya menghitung tanggal di dalam rentang.' : '');
    const scaleTxt = shown.length === 1 ? 'Skala mengikuti brand ini.'
      : own ? 'Skala per brand: tiap grafik memakai skalanya sendiri, jadi naik-turunnya terlihat jelas, tapi tinggi garis antar brand tidak bisa dibandingkan langsung.'
      : 'Skala sama untuk brand yang dipilih, jadi tinggi garis bisa dibandingkan antar brand.';
    const chip = (v, on, label, dot) => '<label class="wchip' + (on ? ' on' : '') + '"><input type="checkbox" data-act="bw-brand" data-v="' + esc(v) + '"' + (on ? ' checked' : '') + '>'
      + (dot ? '<span class="dot" style="background:' + dot + '"></span>' : '') + esc(label) + '</label>';
    const chips = chip('*', allOn, 'Semua brand') + wk.rows.map((x, i) => chip(x.username, allOn ? false : !hide.has(x.username), x.label, colorOf(i))).join('');
    const scaleSeg = '<div class="seg" role="group" aria-label="Skala sumbu">' + [['same', 'Skala sama'], ['own', 'Skala per brand']].map((m) => '<button class="' + ((own ? 'own' : 'same') === m[0] ? 'on' : '') + '" data-act="bw-scale" data-v="' + m[0] + '"' + (shown.length === 1 ? ' disabled' : '') + '>' + m[1] + '</button>').join('') + '</div>';
    const names = allOn ? 'semua brand' : shown.map((o) => o.x.label).join(', ');
    return '<div class="card-head"><div class="ttl"><h2>Views mingguan per brand</h2><div class="sub">Views video menurut minggu posting (Rabu–Selasa). ' + esc(wkWhich) + ' Angka saat ditarik. Minggu yang belum ditarik dibiarkan kosong.</div></div>'
      + pngBtn('brand-weekly') + '</div>'
      + '<div class="bw-ctrl"><div class="wchips" role="group" aria-label="Brand yang ditampilkan">' + chips + '</div>' + scaleSeg + '</div>'
      + '<div class="sub bw-note">' + esc(scaleTxt) + '</div>'
      + chartBox('brand-weekly', panelsSvg, { title: 'Views mingguan per brand', subtitle: 'Per minggu posting (Rabu–Selasa) · ' + wkRange + ' · ' + names + (own && shown.length > 1 ? ' · skala per brand' : ''), filename: 'views-mingguan-brand', pngWidth: 980 });
  }
  function rerenderBrandWeekly(focusV) {
    const card = $('bwCard');
    if (!card || !S.brand.last) return;
    card.innerHTML = brandWeeklyHtml(S.brand.last.bd, S.brand.last.r);
    drawCharts(card);
    if (focusV) { const f = card.querySelector('[data-act="bw-brand"][data-v="' + CSS.escape(focusV) + '"]'); if (f) f.focus(); }
  }

  /* ================= Performa tutor ================= */

  const PCT_CLS = (x) => (x >= 1 ? 'p-ok' : x >= 0.5 ? 'p-mid' : 'p-low');
  const PCT_SVG = { 'p-ok': ['#e2f3e8', '#1d6f40'], 'p-mid': ['#fbf0db', '#7a5010'], 'p-low': ['#fae7e3', '#a8331f'] };
  const pctPill = (x) => '<span class="pill ' + PCT_CLS(x) + '">' + RVT.fmtPct(x, 2) + '</span>';
  // Untuk ditempel ke Google Sheet (format angka Sheet-mu memakai titik desimal)
  const pctDot = (x) => (x * 100).toFixed(2) + '%';

  function tutorMonths(pulls) {
    const now = RVT.nowSec();
    const first = Math.min(now, ...pulls.map((p) => RVT.weekStartOf(p.startSec, 0)));
    return RVT.monthsBetween(first, now).reverse();
  }
  function defaultTutorMonth(pulls) {
    const latest = pulls[0];
    return latest ? RVT.monthOfWeek(RVT.weekStartOf(latest.endSec - 1, 0)) : null;
  }
  function tutorWeeksFor(key) {
    const all = RVT.monthWeeks(key);
    const saved = (S.settings.tutorWeeks || {})[key];
    const pick = new Set(saved && saved.length ? saved : all.filter((w) => w.inMonth).map((w) => w.key));
    return { all, sel: all.filter((w) => pick.has(w.key)) };
  }
  const weekTitle = (w, i) => 'Week ' + (i + 1) + ' (' + w.label + ')';

  async function renderTutor() {
    const el = $('view-tutor');
    const pulls = pullsOf('toko-mingguan');
    if (!pulls.length) { el.innerHTML = emptyState('Belum ada data toko', 'Jalankan tarikan "Mingguan toko" di halaman Tarik data. Tabel tutor dihitung dari tarikan itu.'); return; }
    const st = S.tutor;
    const months = tutorMonths(pulls);
    if (!st.month || !months.includes(st.month)) {
      const d = defaultTutorMonth(pulls);
      st.month = months.includes(d) ? d : months[0];
    }
    const { all, sel } = tutorWeeksFor(st.month);
    await ensureResults(pulls);
    const ros = RVT.pickRoster(pulls, S.master, st.month);
    const rep = RVT.tutorReport(pulls, S.cache, sel.map((w) => ({ key: w.key, start: w.start, end: w.end, label: w.label })), ros.stores);
    let pwi = sel.findIndex((w) => w.key === st.pweek);
    if (pwi < 0) { pwi = rep.weeks.map((w) => w.has).lastIndexOf(true); if (pwi < 0) pwi = 0; }
    st.pweek = sel[pwi] ? sel[pwi].key : null;
    const post = sel.length ? RVT.tutorWeekPosting(rep, pwi) : null;
    st.last = { rep, ros, sel, post, pwi, month: st.month };
    S.charts = {};
    const mLabel = RVT.monthLabel(st.month);

    // Filter: bulan + minggu yang dihitung
    let h = '<div class="card filter">'
      + '<label class="lbl" for="tutorMonth">Bulan</label><select id="tutorMonth" data-act="tutor-month">'
      + months.map((k) => '<option value="' + k + '"' + (k === st.month ? ' selected' : '') + '>' + esc(RVT.monthLabel(k)) + '</option>').join('') + '</select>'
      + '<span class="lbl">Minggu yang dihitung</span><div class="wchips" role="group" aria-label="Minggu yang dihitung">'
      + all.map((w) => '<label class="wchip' + (sel.includes(w) ? ' on' : '') + '"><input type="checkbox" data-act="tutor-week" data-v="' + w.key + '"' + (sel.includes(w) ? ' checked' : '') + '>' + esc(w.label) + '</label>').join('')
      + '</div><span class="spacer"></span><span class="info">Target <b>' + rep.target + ' video</b> per toko per minggu · <b>' + sel.length + '</b> minggu</span></div>';

    const rosText = ros.source === 'pull' ? 'tarikan ' + RVT.fmtDateTime(Math.floor(ros.at / 1000)) : ros.source === 'master' ? 'Sheet master (dibaca ' + RVT.fmtDateTime(Math.floor(ros.at / 1000)) + ')' : 'belum ada';
    const missing = rep.weeks.filter((w) => !w.has);
    const partial = rep.weeks.filter((w) => w.has && !w.full);
    if (pulls.some((p) => p.status === 'running' || p.status === 'paused')) h += '<div class="banner info">Ada tarikan "Mingguan toko" yang masih berjalan, jadi angkanya belum lengkap.</div>';
    if (partial.length) h += '<div class="banner">Baru tertarik sebagian: ' + partial.map((w) => esc(w.label) + ' (' + w.coveredDays + ' dari 7 hari)').join(', ') + '. Tarik "Mingguan toko" untuk tanggal yang kurang.</div>';

    const T = rep.total;
    const areas = new Set(rep.tutors.map((t) => t.area).filter(Boolean));
    h += '<div class="kpis">'
      + kpi('Total toko', RVT.fmtNum(T.stores), rep.tutors.length + ' tutor' + (areas.size ? ' · ' + areas.size + ' area' : ''))
      + kpi('Target video ' + mLabel, RVT.fmtNum(T.monthTarget), rep.target + ' video × ' + RVT.fmtNum(T.stores) + ' toko × ' + sel.length + ' minggu')
      + kpi('Video terkumpul', RVT.fmtNum(T.total), missing.length ? missing.length + ' minggu belum ditarik' : 'Semua minggu sudah ditarik')
      + '<div class="kpi"><div class="k">Persentase keberhasilan</div><div class="v">' + esc(RVT.fmtPct(T.pct, 2)) + '</div>'
      + '<div class="meter"><div style="width:' + Math.min(100, Math.round(T.pct * 100)) + '%"></div></div><div class="d">Video terkumpul ÷ target bulan</div></div>'
      + '</div>';

    // Tabel performa bulanan
    S.charts['tutor-table'] = { build: () => tutorTableSvg(rep), title: 'Performa Tutor · ' + mLabel, subtitle: 'Target ' + rep.target + ' video per toko per minggu · ' + sel.map((w, i) => 'W' + (i + 1) + ' ' + w.label).join(', '), filename: fileSafe('performa-tutor-' + st.month) };
    h += '<div class="card flush"><div class="card-head"><div class="ttl"><h2>Performa tutor · ' + esc(mLabel) + '</h2>'
      + '<div class="sub">Performa = video ÷ (toko × ' + rep.target + '). Keberhasilan = total video ÷ target bulan. Hijau ≥100%, kuning 50–99%, merah &lt;50%. Daftar toko &amp; tutor dari ' + esc(rosText) + '.'
      + (missing.length ? ' Tanda – = minggu belum ditarik.' : '') + '</div></div>' + pngBtn('tutor-table') + '</div>'
      + '<div class="table-wrap">' + tutorTableHtml(rep) + '</div></div>';

    // Toko posting per tutor (per minggu)
    h += '<div class="card flush" id="tpCard">' + tutorPostHtml() + '</div>';
    el.innerHTML = h;
  }

  function tutorTableHtml(rep) {
    let h = '<table class="ttable"><thead><tr><th rowspan="2">Area</th><th rowspan="2">Tutor</th><th rowspan="2" class="num">Total toko</th><th rowspan="2" class="num">Target / minggu</th>'
      + rep.weeks.map((w, i) => '<th colspan="2" class="wk">Week ' + (i + 1) + '<span>' + esc(w.label) + '</span></th>').join('')
      + '<th rowspan="2" class="num gl">Target / bulan</th><th rowspan="2" class="num">Total video</th><th rowspan="2" class="num">Keberhasilan</th></tr><tr>'
      + rep.weeks.map(() => '<th class="num gl">Video</th><th class="num">Performa</th>').join('') + '</tr></thead><tbody>';
    const cells = (t) => t.cells.map((c) => (c.v == null ? '<td class="num gl muted">–</td><td class="num muted">–</td>'
      : '<td class="num gl">' + RVT.fmtNum(c.v) + '</td><td class="num">' + RVT.fmtPct(c.perf, 2) + '</td>')).join('');
    const groups = [];
    for (const t of rep.tutors) {
      const g = groups[groups.length - 1];
      if (g && g.area === t.area) g.list.push(t); else groups.push({ area: t.area, list: [t] });
    }
    for (const g of groups) {
      g.list.forEach((t, i) => {
        h += '<tr' + (i === 0 ? ' class="area-start"' : '') + '>' + (i === 0 ? '<td class="area" rowspan="' + g.list.length + '">' + esc(g.area || '(tanpa area)') + '</td>' : '')
          + '<td class="nowrap tut">' + esc(t.tutor) + '</td><td class="num">' + RVT.fmtNum(t.stores) + '</td><td class="num">' + RVT.fmtNum(t.weekTarget) + '</td>' + cells(t)
          + '<td class="num gl">' + RVT.fmtNum(t.monthTarget) + '</td><td class="num"><b>' + RVT.fmtNum(t.total) + '</b></td><td class="num">' + pctPill(t.pct) + '</td></tr>';
      });
    }
    const T = rep.total;
    h += '<tr class="total"><td colspan="2">Total Pencapaian</td><td class="num">' + RVT.fmtNum(T.stores) + '</td><td class="num">' + RVT.fmtNum(T.weekTarget) + '</td>' + cells(T)
      + '<td class="num gl">' + RVT.fmtNum(T.monthTarget) + '</td><td class="num">' + RVT.fmtNum(T.total) + '</td><td class="num">' + pctPill(T.pct) + '</td></tr>';
    return h + '</tbody></table>';
  }

  function tutorTableSvg(rep) {
    const cols = [{ w: 82, align: 'center' }, { w: 170 }, { w: 88, align: 'right' }, { w: 104, align: 'right' }];
    rep.weeks.forEach(() => cols.push({ w: 66, align: 'right' }, { w: 88, align: 'right' }));
    cols.push({ w: 96, align: 'right' }, { w: 88, align: 'right' }, { w: 104, align: 'right' });
    const head = [
      [{ text: 'Area', rowspan: 2 }, { text: 'Tutor', rowspan: 2, align: 'left' }, { text: 'Total toko', rowspan: 2 }, { text: 'Target/minggu', rowspan: 2 }]
        .concat(rep.weeks.map((w, i) => ({ text: 'Week ' + (i + 1) + ' · ' + w.label, span: 2 })))
        .concat([{ text: 'Target/bulan', rowspan: 2 }, { text: 'Total video', rowspan: 2 }, { text: 'Keberhasilan', rowspan: 2 }]),
      [].concat(...rep.weeks.map(() => [{ text: 'Video' }, { text: 'Performa' }])),
    ];
    const pc = (x) => { const c = PCT_SVG[PCT_CLS(x)]; return { text: RVT.fmtPct(x, 2), fill: c[0], color: c[1], bold: true }; };
    const rowOf = (t, areaText, last) => ({
      sepAfter: last,
      cells: [{ text: areaText, bold: true, align: 'center' }, { text: t.tutor }, { text: RVT.fmtNum(t.stores) }, { text: RVT.fmtNum(t.weekTarget) }]
        .concat(...t.cells.map((c) => (c.v == null ? [{ text: '–', color: Charts.colors.muted }, { text: '–', color: Charts.colors.muted }] : [{ text: RVT.fmtNum(c.v) }, { text: RVT.fmtPct(c.perf, 2) }])))
        .concat([{ text: RVT.fmtNum(t.monthTarget) }, { text: RVT.fmtNum(t.total), bold: true }, pc(t.pct)]),
    });
    const rows = [];
    rep.tutors.forEach((t, i) => {
      const prev = rep.tutors[i - 1];
      const next = rep.tutors[i + 1];
      rows.push(rowOf(t, !prev || prev.area !== t.area ? (t.area || '(tanpa area)') : '', !next || next.area !== t.area));
    });
    const tot = rowOf(rep.total, '', false);
    tot.bold = true;
    tot.fill = '#e2f0ec';
    tot.cells[1] = { text: 'Total Pencapaian', bold: true };
    rows.push(tot);
    return Charts.table({ cols, head, rows, label: 'Performa tutor' });
  }

  function tutorPostHtml() {
    const L = S.tutor.last;
    if (!L || !L.sel.length) return '<div class="card-head"><div class="ttl"><h2>Toko posting per tutor</h2><div class="sub">Pilih minimal satu minggu.</div></div></div>';
    const { post, sel, pwi } = L;
    const wk = sel[pwi];
    S.charts['tutor-post'] = { build: () => tutorPostSvg(post), title: 'Toko posting per tutor · ' + RVT.fmtPeriod(wk.start, wk.end, false), subtitle: 'Posting ≥' + post.min + ' video = memenuhi target · % = toko posting ≥' + post.min + ' ÷ total toko', filename: fileSafe('posting-per-tutor-' + wk.key) };
    let h = '<div class="card-head"><div class="ttl"><h2>Toko posting per tutor</h2>'
      + '<div class="sub">Minggu <b>' + esc(RVT.fmtPeriod(wk.start, wk.end, false)) + '</b>. Posting ≥' + post.min + ' = toko yang memenuhi target ' + post.min + ' video. % = toko posting ≥' + post.min + ' ÷ total toko. Klik nama tutor untuk melihat tokonya.</div></div>'
      + '<div class="seg" role="group" aria-label="Minggu">' + sel.map((w, i) => '<button class="' + (i === pwi ? 'on' : '') + '" data-act="tutor-pweek" data-v="' + w.key + '">' + esc(w.label) + '</button>').join('') + '</div>'
      + '<button class="btn btn-sm" data-act="tutor-pcopy">' + IC.copy + 'Salin tabel</button>' + pngBtn('tutor-post') + '</div>';
    if (!post.has) return h + '<div class="muted small" style="padding:0 20px 18px">Minggu ini belum ditarik. Jalankan tarikan "Mingguan toko" untuk tanggal ini.</div>';
    h += '<div class="table-wrap"><table><thead><tr><th>Tutor</th><th>Area</th><th class="num">Total toko</th><th class="num">Toko posting ≥' + post.min + '</th><th class="num">Toko tidak posting</th><th class="num">%</th></tr></thead><tbody>';
    for (const r of post.rows) {
      const open = S.tutor.expanded === r.tutor;
      h += '<tr><td><button class="linkbtn" data-act="tutor-expand" data-v="' + esc(r.tutor) + '" aria-expanded="' + open + '">' + esc(r.tutor) + '</button></td><td class="nowrap">' + esc(r.area || '') + '</td>'
        + '<td class="num">' + RVT.fmtNum(r.stores) + '</td><td class="num">' + RVT.fmtNum(r.ge) + '</td><td class="num"' + (r.zero ? ' style="color:var(--bad);font-weight:600"' : '') + '>' + RVT.fmtNum(r.zero) + '</td><td class="num">' + pctPill(r.pct) + '</td></tr>';
      if (open) h += '<tr class="expand"><td colspan="6">' + tutorStoresHtml(r, post.min, wk) + '</td></tr>';
    }
    const t = post.total;
    h += '<tr class="total"><td>Total</td><td></td><td class="num">' + RVT.fmtNum(t.stores) + '</td><td class="num">' + RVT.fmtNum(t.ge) + '</td><td class="num">' + RVT.fmtNum(t.zero) + '</td><td class="num">' + pctPill(t.pct) + '</td></tr>';
    return h + '</tbody></table></div>';
  }

  function tutorStoresHtml(r, min, wk) {
    const wi = S.tutor.last.pwi;
    const grp = (title, list, txt) => (list.length ? '<div class="tgrp"><div class="tg-t">' + esc(title) + ' · ' + list.length + '</div><div class="tg-l">'
      + list.map((s) => '<span>' + esc(s.name) + ' <span class="muted">' + esc(txt(s)) + '</span></span>').join('') + '</div></div>' : '');
    const lastTxt = (s) => (s.cells[wi].last ? 'terakhir ' + RVT.fmtShortDate(s.cells[wi].last) : 'belum ada / lebih lama');
    const otherTxt = (s) => ({ nott: 'tidak ada TikTok', dup: 'akun dipakai toko lain', pending: 'belum ditarik' })[s.cells[wi].state] || RVT.STATE_LABEL[s.cells[wi].state] || s.cells[wi].state;
    const h = grp('Tidak posting', r.zeroList, lastTxt) + grp('Posting kurang dari ' + min + ' video', r.lowList, (s) => s.cells[wi].v + ' video') + grp('Tidak terbaca', r.otherList, otherTxt);
    return h || '<span class="muted small">Semua toko memenuhi target di minggu ' + esc(wk.label) + '.</span>';
  }

  function tutorPostSvg(post) {
    const cols = [{ w: 200 }, { w: 84 }, { w: 90, align: 'right' }, { w: 130, align: 'right' }, { w: 140, align: 'right' }, { w: 96, align: 'right' }];
    const head = [[{ text: 'Tutor', align: 'left' }, { text: 'Area', align: 'left' }, { text: 'Total toko' }, { text: 'Posting ≥' + post.min }, { text: 'Tidak posting' }, { text: '%' }]];
    const pc = (x) => { const c = PCT_SVG[PCT_CLS(x)]; return { text: RVT.fmtPct(x, 2), fill: c[0], color: c[1], bold: true }; };
    const rows = post.rows.map((r) => ({ cells: [{ text: r.tutor }, { text: r.area || '' }, { text: RVT.fmtNum(r.stores) }, { text: RVT.fmtNum(r.ge) }, { text: RVT.fmtNum(r.zero), color: r.zero ? '#a8331f' : undefined }, pc(r.pct)] }));
    const t = post.total;
    rows.push({ bold: true, fill: '#e2f0ec', cells: [{ text: 'Total' }, { text: '' }, { text: RVT.fmtNum(t.stores) }, { text: RVT.fmtNum(t.ge) }, { text: RVT.fmtNum(t.zero) }, pc(t.pct)] });
    return Charts.table({ cols, head, rows, label: 'Toko posting per tutor' });
  }

  function tutorTSV(rep) {
    const h1 = ['AREA', 'Tutor', 'Total Toko', 'Target Video Per Minggu'];
    const h2 = ['', '', '', ''];
    rep.weeks.forEach((w, i) => { h1.push(weekTitle(w, i), ''); h2.push('Video', 'Performa Per Minggu'); });
    h1.push('Target Video Per Bulan', 'Total Video Terkumpul', 'Persentase Keberhasilan');
    h2.push('', '', '');
    const row = (t, area, name) => {
      const r = [area, name || t.tutor, t.stores, t.weekTarget];
      t.cells.forEach((c) => r.push(c.v == null ? 0 : c.v, pctDot(c.v == null ? 0 : c.perf)));
      return r.concat([t.monthTarget, t.total, pctDot(t.pct)]);
    };
    return RVT.tsv([h1, h2].concat(rep.tutors.map((t) => row(t, t.area)), [row(rep.total, '', 'Total Pencapaian')]));
  }

  function tutorWorkbook(L) {
    const { rep, sel } = L;
    const cols = [{ header: 'Area', width: 12 }, { header: 'Tutor', width: 24 }, { header: 'Total Toko', type: 'int', width: 11 }, { header: 'Target Video Per Minggu', type: 'int', width: 13 }];
    rep.weeks.forEach((w, i) => cols.push({ header: weekTitle(w, i) + ' Video', type: 'int', width: 13 }, { header: weekTitle(w, i) + ' Performa', type: 'pct', width: 13 }));
    cols.push({ header: 'Target Video Per Bulan', type: 'int', width: 13 }, { header: 'Total Video Terkumpul', type: 'int', width: 13 }, { header: 'Persentase Keberhasilan', type: 'pct', width: 13 });
    const row = (t, area, name) => [area, name || t.tutor, t.stores, t.weekTarget].concat(...t.cells.map((c) => [c.v, c.v == null ? null : c.perf])).concat([t.monthTarget, t.total, t.pct]);
    const perf = rep.tutors.map((t) => row(t, t.area)).concat([row(rep.total, '', 'Total Pencapaian')]);

    const post = [];
    rep.weeks.forEach((w, i) => {
      if (!w.has) return;
      const p = RVT.tutorWeekPosting(rep, i);
      for (const r of p.rows.concat([p.total])) post.push([weekTitle(w, i), r.tutor, r.area || '', r.stores, r.ge, r.zero, r.pct]);
    });
    const stateTxt = (c) => ({ ok: '', none: 'Belum ditarik', nott: 'Tidak ada TikTok', dup: 'Akun dipakai toko lain', pending: 'Belum ditarik' })[c.state] ?? (RVT.STATE_LABEL[c.state] || c.state);
    const det = rep.stores.map((s) => {
      const notes = [...new Set(s.cells.map(stateTxt).filter((x) => x && x !== 'Belum ditarik'))];
      return [s.area, s.tutor, s.name, s.username ? '@' + s.username : ''].concat(s.cells.map((c) => c.v)).concat([s.total, s.target, s.target ? s.total / s.target : null, notes.join(', ')]);
    }).sort((a, b) => String(a[0]).localeCompare(String(b[0])) || String(a[1]).localeCompare(String(b[1])) || String(a[2]).localeCompare(String(b[2])));
    const dcols = [{ header: 'Area', width: 12 }, { header: 'Tutor', width: 22 }, { header: 'Nama Toko', width: 34 }, { header: 'Username', width: 26 }]
      .concat(rep.weeks.map((w, i) => ({ header: weekTitle(w, i), type: 'int', width: 14 })))
      .concat([{ header: 'Total Video', type: 'int', width: 11 }, { header: 'Target', type: 'int', width: 9 }, { header: 'Persentase', type: 'pct', width: 11 }, { header: 'Keterangan', width: 24 }]);
    const missing = rep.weeks.filter((w) => !w.has).map((w) => w.label);
    return XLSX.build([
      { name: 'Performa tutor', columns: cols, rows: perf },
      { name: 'Posting per tutor', columns: [{ header: 'Minggu', width: 22 }, { header: 'Tutor', width: 24 }, { header: 'Area', width: 12 }, { header: 'Total Toko', type: 'int', width: 11 }, { header: 'Toko Posting ≥' + rep.target, type: 'int', width: 16 }, { header: 'Toko Tidak Posting', type: 'int', width: 17 }, { header: '%', type: 'pct', width: 10 }], rows: post },
      { name: 'Detail per toko', columns: dcols, rows: det },
      { name: 'Info', columns: [{ header: 'Keterangan', width: 32 }, { header: 'Isi', width: 80 }], rows: [
        ['Bulan', RVT.monthLabel(L.month)], ['Minggu dihitung', sel.map((w, i) => weekTitle(w, i)).join(', ')], ['Minggu belum ditarik', missing.join(', ') || '-'],
        ['Target', rep.target + ' video per toko per minggu'], ['Target per bulan', 'Target per minggu × jumlah minggu'],
        ['Performa per minggu', 'Video ÷ (total toko × ' + rep.target + ')'], ['Persentase keberhasilan', 'Total video ÷ target per bulan'],
        ['Total toko', 'Semua toko di daftar, termasuk yang tidak punya TikTok (dihitung 0 video)'],
        ['Daftar toko & tutor', L.ros.source === 'pull' ? 'Tarikan ' + RVT.fmtDateTime(Math.floor(L.ros.at / 1000)) : 'Sheet master ' + RVT.fmtDateTime(Math.floor(L.ros.at / 1000))],
        ['Dihitung dari', 'Tarikan "Mingguan toko" (follow-up Kamis tidak dihitung). Semua postingan dihitung, termasuk foto/carousel.'],
        ['Dibuat', RVT.fmtDateTime(RVT.nowSec())],
      ] },
    ]);
  }

  /* ================= Google Maps ================= */

  function mapsRows() {
    const m = S.master;
    if (m && m.stores && m.version === RVT.MASTER_VERSION) {
      const keys = RVT.mapsKeys(m);
      return m.stores.map((x, i) => ({ key: keys[i], name: x.name, tutor: x.tutor || '', area: x.area || '', maps: x.maps || '', order: x.row }));
    }
    const p = pullsOf('maps-toko')[0];
    return p ? (p.accounts || []).map((a) => ({ key: a.username, name: a.label, tutor: a.tutor || '', area: a.area || '', maps: a.mapsUrl || '', order: a.order })) : [];
  }
  function mapsShown(st) {
    const asc = pullsOf('maps-toko').slice().reverse();
    const at = (p) => p.createdAt / 1000;
    if (st.preset === 'all') return asc;
    if (st.preset === 'month' || st.preset === 'prevmonth') {
      const r = RVT.rangeMonth(RVT.nowSec(), st.preset === 'month' ? 0 : -1);
      return asc.filter((p) => at(p) >= r.startSec && at(p) < r.endSec);
    }
    if (st.preset === 'custom' && st.from != null && st.to != null) return asc.filter((p) => at(p) >= st.from && at(p) < st.to);
    return asc.slice(-8);
  }
  // Data tab Maps: semua tarikan Maps dipakai sebagai pembanding, yang tampil = shownIds
  async function mapsData(shownIds) {
    const pulls = pullsOf('maps-toko');
    await ensureResults(pulls);
    const rep = RVT.mapsReport(pulls, S.cache, shownIds, mapsRows());
    const seen = new Map();
    const cols = rep.pulls.map((p) => {
      const sec = Math.floor(p.createdAt / 1000);
      const dm = RVT.fmtDayMonth(sec);
      const n = (seen.get(dm) || 0) + 1;
      seen.set(dm, n);
      return { pull: p, dm, label: dm + (n > 1 ? ' (' + n + ')' : ''), sub: RVT.HARI[RVT.wibParts(sec).dow] + ' ' + RVT.fmtTime(sec) };
    });
    return { rep, cols, rows: rep.rows };
  }
  const MAPS_ISSUE = { nolink: 'Tidak ada link Maps', search: 'Link membuka hasil pencarian', mapsnotfound: 'Detail tidak tampil di Google (link lama?)', error: 'Gagal dibaca', pending: 'Belum ditarik' };
  function mapsIssues(row) {
    const L = row.last;
    const out = [];
    if (!row.maps) out.push(MAPS_ISSUE.nolink);
    else if (L && L.state !== 'ok') out.push(MAPS_ISSUE[L.state] || RVT.STATE_LABEL[L.state] || L.state);
    if (L && L.state === 'ok' && RVT.mapsNameMismatch(row.name, L.placeName)) out.push('Nama di Maps berbeda');
    if (L && L.closed === 'permanen') out.push('Tutup permanen di Maps');
    return out;
  }
  const pctSigned = (x) => (x > 0 ? '+' : '') + RVT.fmtPct(x, 2);
  function mapsPctHtml(c) {
    if (!c || c.pct == null) return '<span class="muted">–</span>';
    if (Math.abs(c.pct) < 1e-9) return '<span class="muted">0,00%</span>';
    return '<span class="pill ' + (c.pct < 0 ? 'p-low' : 'p-ok') + '">' + esc(pctSigned(c.pct)) + '</span>';
  }

  async function renderMaps() {
    const el = $('view-maps');
    const pulls = pullsOf('maps-toko');
    if (!pulls.length) { el.innerHTML = emptyState('Belum ada data Google Maps', 'Jalankan tarikan "Rating Google Maps" di halaman Tarik data, atau centang "Lanjut tarik rating Google Maps" saat menarik data toko.'); return; }
    const st = S.maps;
    const shown = mapsShown(st);
    const L = await mapsData(shown.map((p) => p.id));
    st.last = L;
    const all = L.rows;
    const tutors = [...new Set(all.map((r) => r.tutor).filter(Boolean))].sort();
    const areas = [...new Set(all.map((r) => r.area).filter(Boolean))].sort();
    const filtered = all.filter((r) => (!st.tutor || r.tutor === st.tutor) && (!st.area || r.area === st.area));
    L.filtered = filtered;

    const pill = (k, t) => '<button class="' + (st.preset === k ? 'on' : '') + '" data-act="maps-preset" data-v="' + k + '">' + t + '</button>';
    const first = shown[0];
    const lastP = shown[shown.length - 1];
    let h = '<div class="card filter"><span class="lbl">Tanggal tarik</span>'
      + '<label class="sr" for="mapsFrom">Dari</label><input type="date" id="mapsFrom" data-act="maps-date" value="' + (first ? RVT.secToDateInput(Math.floor(first.createdAt / 1000)) : '') + '">'
      + '<span class="muted">–</span><label class="sr" for="mapsTo">Sampai</label><input type="date" id="mapsTo" data-act="maps-date" value="' + (lastP ? RVT.secToDateInput(Math.floor(lastP.createdAt / 1000)) : '') + '">'
      + '<div class="seg" role="group" aria-label="Pilihan cepat">' + pill('last8', '8 tarikan terakhir') + pill('month', 'Bulan ini') + pill('prevmonth', 'Bulan lalu') + pill('all', 'Semua') + '</div>'
      + '<label class="sr" for="mapsTutor">Tutor</label><select id="mapsTutor" data-act="maps-tutor"><option value="">Semua tutor</option>' + tutors.map((t) => '<option' + (t === st.tutor ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select>'
      + '<label class="sr" for="mapsArea">Area</label><select id="mapsArea" data-act="maps-area"><option value="">Semua area</option>' + areas.map((a) => '<option' + (a === st.area ? ' selected' : '') + '>' + esc(a) + '</option>').join('') + '</select>'
      + '<span class="spacer"></span><span class="info">' + (shown.length ? '<b>' + shown.length + '</b> tarikan ditampilkan · terakhir <b>' + esc(RVT.fmtDateTime(Math.floor(lastP.createdAt / 1000))) + '</b>' : 'Tidak ada tarikan di rentang ini') + '</span></div>';
    if (pulls.some((p) => p.status === 'running' || p.status === 'paused')) h += '<div class="banner info">Tarikan Google Maps masih berjalan, jadi angka tarikan terakhir belum lengkap.</div>';

    const ok = filtered.filter((r) => r.last && r.last.rating != null);
    const avg = ok.length ? ok.reduce((n, r) => n + r.last.rating, 0) / ok.length : null;
    const reviews = ok.reduce((n, r) => n + (r.last.reviews || 0), 0);
    const newRev = ok.reduce((n, r) => n + Math.max(0, r.last.newReviews || 0), 0);
    const down = ok.filter((r) => r.last.pct != null && r.last.pct < -1e-9).length;
    const up = ok.filter((r) => r.last.pct != null && r.last.pct > 1e-9).length;
    const low = ok.filter((r) => r.last.rating < 4.5).length;
    const issues = filtered.map((r) => ({ r, list: mapsIssues(r) })).filter((x) => x.list.length);
    h += '<div class="kpis">'
      + kpi('Rata-rata rating', avg != null ? RVT.fmtRating(avg) : '–', 'Dari ' + RVT.fmtNum(ok.length) + ' toko' + (lastP ? ' · tarikan ' + RVT.fmtDayMonth(Math.floor(lastP.createdAt / 1000)) : ''))
      + kpi('Total ulasan', RVT.fmtNum(reviews), shown.length && L.rows.some((r) => r.last && r.last.newReviews != null) ? '+' + RVT.fmtNum(newRev) + ' ulasan baru sejak tarikan sebelumnya' : 'Belum ada tarikan pembanding')
      + '<div class="kpi"><div class="k">Rating turun</div><div class="v' + (down ? ' bad' : '') + '">' + RVT.fmtNum(down) + ' <small>toko</small></div><div class="d">Naik ' + RVT.fmtNum(up) + ' toko, dibanding tarikan sebelumnya</div></div>'
      + kpi('Rating di bawah 4,50', RVT.fmtNum(low) + ' toko', 'Dari ' + RVT.fmtNum(ok.length) + ' toko yang terbaca')
      + kpi('Perlu dicek', RVT.fmtNum(issues.length) + ' toko', 'Link kosong/salah atau gagal dibaca')
      + '</div>';

    h += '<div class="card flush" id="mapsCard">' + mapsTableHtml() + '</div>';

    h += '<div class="card flush"><div class="card-head"><div class="ttl"><h2>Perlu dicek <span style="color:var(--bad)">· ' + issues.length + '</span></h2><div class="sub">Berdasarkan tarikan terakhir yang ditampilkan. Perbaiki link di kolom Google Maps Sheet master, lalu tarik ulang.</div></div></div>';
    if (issues.length) {
      h += '<div class="table-wrap"><table><thead><tr><th>Nama toko</th><th>Tutor</th><th>Area</th><th>Masalah</th><th>Nama di Maps</th><th>Link</th></tr></thead><tbody>'
        + issues.map(({ r, list }) => '<tr><td>' + esc(r.name) + '</td><td>' + esc(r.tutor) + '</td><td class="nowrap">' + esc(r.area) + '</td><td>' + list.map((x) => '<span class="chip chip-warn">' + esc(x) + '</span>').join(' ') + '</td>'
          + '<td class="muted">' + esc((r.last && r.last.placeName) || '') + '</td><td>' + (r.maps ? '<a href="' + esc(r.maps) + '" target="_blank" rel="noopener">Buka</a>' : '') + '</td></tr>').join('')
        + '</tbody></table></div>';
    } else h += '<div class="muted small" style="padding:0 20px 18px">Tidak ada. Semua toko terbaca dengan benar.</div>';
    h += '</div>';
    el.innerHTML = h;
  }

  function mapsTableHtml() {
    const st = S.maps;
    const L = st.last;
    const q = st.search.trim().toLowerCase();
    let rows = L.filtered.filter((r) => !q || r.name.toLowerCase().includes(q) || r.tutor.toLowerCase().includes(q));
    const lastPct = (r) => (r.last && r.last.pct != null ? r.last.pct : 9);
    const lastRating = (r) => (r.last && r.last.rating != null ? r.last.rating : 9);
    if (st.sort === 'pct') rows = rows.slice().sort((a, b) => lastPct(a) - lastPct(b) || (a.order || 0) - (b.order || 0));
    else if (st.sort === 'rating') rows = rows.slice().sort((a, b) => lastRating(a) - lastRating(b) || (a.order || 0) - (b.order || 0));
    const seg = '<div class="seg" role="group" aria-label="Urutkan">' + [['order', 'Urutan Sheet'], ['pct', 'Paling turun'], ['rating', 'Rating terendah']].map((m) => '<button class="' + (st.sort === m[0] ? 'on' : '') + '" data-act="maps-sort" data-v="' + m[0] + '">' + m[1] + '</button>').join('') + '</div>';
    let h = '<div class="card-head"><div class="ttl"><h2>Rating Google Maps per toko</h2><div class="sub">Rating = rata-rata dari jumlah ulasan per bintang (2 desimal; Google menampilkan 1 desimal). % = perubahan rating dibanding tarikan sebelumnya. Angka kecil di samping review = ulasan baru.</div></div>'
      + seg + '<label class="search">' + IC.search + '<span class="sr">Cari toko</span><input type="search" data-act="maps-search" placeholder="Cari toko / tutor" value="' + esc(st.search) + '"></label></div>';
    if (!L.cols.length) return h + '<div class="muted small" style="padding:0 20px 18px">Tidak ada tarikan di rentang ini.</div>';
    h += '<div class="table-wrap"><table class="mtable"><thead><tr><th rowspan="2" class="s1">Nama toko</th><th rowspan="2" class="s2">Tutor</th><th rowspan="2" class="s3">Area</th>'
      + L.cols.map((c) => '<th colspan="3" class="wk">' + esc(c.label) + '<span>' + esc(c.sub) + '</span></th>').join('') + '</tr><tr>'
      + L.cols.map(() => '<th class="num gl">Rating</th><th class="num">Review</th><th class="num">%</th>').join('') + '</tr></thead><tbody>';
    for (const r of rows) {
      h += '<tr><td class="s1">' + esc(r.name) + '</td><td class="s2">' + esc(r.tutor) + '</td><td class="s3">' + esc(r.area) + '</td>';
      for (const c of r.cells) {
        if (c.state !== 'ok') {
          const why = MAPS_ISSUE[c.state] || RVT.STATE_LABEL[c.state] || c.state;
          h += '<td class="num gl muted" title="' + esc(why) + '">–</td><td class="num muted">–</td><td class="num muted">–</td>';
          continue;
        }
        h += '<td class="num gl"><b>' + (c.rating != null ? esc(RVT.fmtRating(c.rating)) : '<span class="muted" title="Belum ada ulasan">–</span>') + '</b></td>'
          + '<td class="num">' + RVT.fmtNum(c.reviews || 0) + (c.newReviews > 0 ? '<span class="plus">+' + RVT.fmtNum(c.newReviews) + '</span>' : '') + '</td>'
          + '<td class="num">' + mapsPctHtml(c) + '</td>';
      }
      h += '</tr>';
    }
    return h + '</tbody></table></div><div class="table-foot"><span>' + rows.length + ' toko</span></div>';
  }

  // Salin ke Sheet: tarikan terakhir yang ditampilkan, semua toko urut Sheet master
  function mapsTSV(L) {
    const out = [['Nama Toko', 'Rating', 'Total Review', '%']];
    for (const r of L.rows) {
      const c = r.last;
      if (!r.maps) { out.push([r.name, 'Tidak ada link Maps', '', '']); continue; }
      if (!c || c.state !== 'ok') { out.push([r.name, MAPS_ISSUE[c ? c.state : 'pending'] || 'Gagal dibaca', '', '']); continue; }
      out.push([r.name, c.rating != null ? c.rating.toFixed(2) : 'Belum ada ulasan', c.reviews || 0, c.pct != null ? pctDot(c.pct) : '']);
    }
    return RVT.tsv(out);
  }

  function mapsWorkbook(L, filtered) {
    const rows = filtered && L.filtered ? L.filtered : L.rows;
    const latest = rows.map((r) => {
      const c = r.last;
      if (!r.maps) return [r.name, 'Tidak ada link Maps', null, null];
      if (!c || c.state !== 'ok') return [r.name, MAPS_ISSUE[c ? c.state : 'pending'] || 'Gagal dibaca', null, null];
      return [r.name, c.rating != null ? c.rating : 'Belum ada ulasan', c.reviews || 0, c.pct];
    });
    const hcols = [{ header: 'Nama Toko', width: 34 }, { header: 'Tutor', width: 20 }, { header: 'Area', width: 10 }];
    for (const c of L.cols) hcols.push({ header: 'Rating ' + c.label, type: 'dec2', width: 12 }, { header: 'Total Review ' + c.label, type: 'int', width: 16 }, { header: '% ' + c.label, type: 'pct', width: 11 });
    const hist = rows.map((r) => [r.name, r.tutor, r.area].concat(...r.cells.map((c) => (c.state === 'ok' ? [c.rating, c.reviews || 0, c.pct] : [null, null, null]))));
    const iss = rows.map((r) => ({ r, list: mapsIssues(r) })).filter((x) => x.list.length)
      .map(({ r, list }) => [r.name, r.tutor, r.area, list.join(', '), (r.last && r.last.placeName) || '', r.maps || '']);
    const lastCol = L.cols[L.cols.length - 1];
    const st = S.maps;
    return XLSX.build([
      { name: 'Rating terbaru', columns: [{ header: 'Nama Toko', width: 34 }, { header: 'Rating', type: 'dec2', width: 10 }, { header: 'Total Review', type: 'int', width: 13 }, { header: '%', type: 'pct', width: 10 }], rows: latest },
      { name: 'Riwayat rating', columns: hcols, rows: hist },
      { name: 'Perlu dicek', columns: [{ header: 'Nama Toko', width: 34 }, { header: 'Tutor', width: 20 }, { header: 'Area', width: 10 }, { header: 'Masalah', width: 34 }, { header: 'Nama di Maps', width: 30 }, { header: 'Link Maps', type: 'link', width: 50 }], rows: iss },
      { name: 'Info', columns: [{ header: 'Keterangan', width: 30 }, { header: 'Isi', width: 80 }], rows: [
        ['Tarikan terbaru', lastCol ? RVT.fmtDateTime(Math.floor(lastCol.pull.createdAt / 1000)) : '-'],
        ['Tarikan di sheet Riwayat', L.cols.map((c) => c.label).join(', ')],
        ['Rating', 'Rata-rata dari jumlah ulasan per bintang (2 desimal). Google sendiri menampilkan 1 desimal.'],
        ['%', 'Perubahan rating dibanding tarikan berhasil sebelumnya untuk toko itu'],
        ['Filter', filtered ? ((st.tutor ? 'Tutor ' + st.tutor + ' ' : '') + (st.area ? 'Area ' + st.area : '') || 'Semua toko') : 'Semua toko'],
        ['Dibuat', RVT.fmtDateTime(RVT.nowSec())],
      ] },
    ]);
  }

  /* ================= Excel ================= */

  const COLS = {
    store: [
      { header: 'No', type: 'int', width: 6 }, { header: 'Nama Toko', width: 34 }, { header: 'Tutor', width: 20 }, { header: 'Username', width: 26 },
      { header: 'Status', width: 18 }, { header: 'Total Video', type: 'int', width: 11 }, { header: 'Total Views', type: 'int', width: 13 },
      { header: 'Likes', type: 'int', width: 10 }, { header: 'Komen', type: 'int', width: 10 }, { header: 'Share', type: 'int', width: 10 }, { header: 'Save', type: 'int', width: 10 },
      { header: 'Engagement', type: 'int', width: 12 }, { header: 'ER', type: 'pct', width: 9 }, { header: 'Posting terakhir sebelum periode', width: 22 }, { header: 'Link profil', type: 'link', width: 40 },
    ],
    video: [
      { header: 'Nama Toko', width: 34 }, { header: 'Tutor', width: 20 }, { header: 'Username', width: 24 }, { header: 'Tanggal', width: 12 }, { header: 'Jam (WIB)', width: 10 },
      { header: 'Tipe', width: 8 }, { header: 'Views', type: 'int', width: 11 }, { header: 'Likes', type: 'int', width: 10 }, { header: 'Komen', type: 'int', width: 10 },
      { header: 'Share', type: 'int', width: 10 }, { header: 'Save', type: 'int', width: 10 }, { header: 'Engagement', type: 'int', width: 12 }, { header: 'ER', type: 'pct', width: 9 },
      { header: 'Link video', type: 'link', width: 52 }, { header: 'Caption', width: 60 },
    ],
  };
  function videoRows(videos, withTutor) {
    return videos.slice().sort((a, b) => (a.label || '').localeCompare(b.label || '') || b.createTime - a.createTime).map((v) => {
      const eng = RVT.engagementOf(v);
      const row = [v.label, v.tutor || '', '@' + v.username, RVT.fmtIsoDate(v.createTime), RVT.fmtTime(v.createTime), v.type === 'foto' ? 'Foto' : 'Video',
        v.views, v.likes, v.comments, v.shares, v.saves, eng, v.views ? RVT.erOf(eng, v.views) : null, RVT.videoUrl(v.username, v), v.desc || ''];
      if (!withTutor) row.splice(1, 1);
      return row;
    });
  }
  function storeWorkbook(d, meta) {
    const by = new Map(d.accounts.map((a) => [a.username, a]));
    const masterStores = (S.master && S.master.stores ? S.master.stores : []).filter((s) => !meta.tutor || s.tutor === meta.tutor);
    const seen = new Set();
    const rows = [];
    let no = 0;
    for (const s of masterStores) {
      const a = s.username ? by.get(s.username) : null;
      if (a) seen.add(s.username);
      rows.push(storeRow(++no, s.name, s.tutor, s.username, a, d.rs));
    }
    for (const a of d.accounts) if (!seen.has(a.username)) rows.push(storeRow(++no, a.label, a.tutor, a.username, a, d.rs));
    const np = d.notPosting.slice().sort((a, b) => (a.tutor || '').localeCompare(b.tutor || '') || a.label.localeCompare(b.label))
      .map((a) => [a.label, a.tutor || '', '@' + a.username, a.lastPostBefore ? RVT.fmtIsoDate(a.lastPostBefore) : 'Belum ada / lebih lama', 'https://www.tiktok.com/@' + a.username]);
    const failed = d.failed.map((a) => [a.label, a.tutor || '', '@' + a.username, RVT.STATE_LABEL[a.state] || a.state, a.error || '', 'https://www.tiktok.com/@' + a.username]);
    const tut = d.tutors.map((t) => [t.tutor, t.stores, t.ok, t.posting, t.ok - t.posting, t.videos, t.views, t.engagement, t.views ? t.er : null]);
    const sheets = [
      { name: 'Ringkasan per toko', columns: COLS.store, rows },
      { name: 'Detail video', columns: COLS.video, rows: videoRows(d.videos, true) },
      { name: 'Toko tidak posting', columns: [{ header: 'Nama Toko', width: 34 }, { header: 'Tutor', width: 20 }, { header: 'Username', width: 26 }, { header: 'Posting terakhir', width: 22 }, { header: 'Link profil', type: 'link', width: 40 }], rows: np },
      { name: 'Per tutor', columns: [{ header: 'Tutor', width: 24 }, { header: 'Jumlah toko', type: 'int', width: 12 }, { header: 'Toko terbaca', type: 'int', width: 13 }, { header: 'Toko posting', type: 'int', width: 13 }, { header: 'Toko tidak posting', type: 'int', width: 17 }, { header: 'Total video', type: 'int', width: 12 }, { header: 'Total views', type: 'int', width: 13 }, { header: 'Engagement', type: 'int', width: 12 }, { header: 'ER', type: 'pct', width: 9 }], rows: tut },
    ];
    if (failed.length) sheets.push({ name: 'Perlu dicek', columns: [{ header: 'Nama Toko', width: 34 }, { header: 'Tutor', width: 20 }, { header: 'Username', width: 26 }, { header: 'Status', width: 20 }, { header: 'Keterangan', width: 50 }, { header: 'Link profil', type: 'link', width: 40 }], rows: failed });
    sheets.push(infoSheet(meta, [
      ['Toko terbaca', d.ok.length], ['Toko posting', d.posting.length], ['Toko tidak posting', d.notPosting.length], ['Akun gagal / perlu dicek', d.failed.length],
      ['Total video', d.totals.videos], ['Total views', d.totals.views], ['Total engagement', d.totals.engagement], ['Engagement rate', RVT.fmtPct(d.totals.er, 2)],
    ]));
    return XLSX.build(sheets);
  }
  function storeRow(no, name, tutor, username, a, rs) {
    if (!username) return [no, name, tutor || '', '', 'Tidak ada TikTok'];
    const link = 'https://www.tiktok.com/@' + username;
    if (!a) return [no, name, tutor || '', '@' + username, 'Belum ditarik', null, null, null, null, null, null, null, null, '', link];
    if (a.state !== 'ok') return [no, name, tutor || '', '@' + username, RVT.STATE_LABEL[a.state] || a.state, null, null, null, null, null, null, null, null, '', link];
    const t = a.totals;
    return [no, name, tutor || '', '@' + username, t.videos ? 'Posting' : 'Tidak posting', t.videos, t.views, t.likes, t.comments, t.shares, t.saves, t.engagement,
      t.views ? t.er : null, t.videos ? '' : (a.lastPostBefore ? RVT.fmtIsoDate(a.lastPostBefore) : 'Belum ada / lebih lama'), link];
  }
  function infoSheet(meta, extra) {
    const rows = [
      ['Jenis', meta.kind], ['Periode tanggal posting (WIB)', meta.period], ['Ditarik pada', meta.pulledAt || ''], ['Dibuat', RVT.fmtDateTime(RVT.nowSec())],
    ].concat(meta.tutor ? [['Filter tutor', meta.tutor]] : []).concat(extra || []).concat([
      ['Catatan', 'Angka views/likes/komen/share/save adalah angka saat data ditarik, bukan per tanggal akhir periode.'],
      ['ER', '(likes + komen + share + save) ÷ views'],
      ['Views', 'Untuk angka besar, TikTok sendiri membulatkan views (misalnya 334.800).'],
    ]);
    return { name: 'Info', columns: [{ header: 'Keterangan', width: 32 }, { header: 'Isi', width: 70 }], rows };
  }
  function brandWorkbook(bd, meta) {
    const rows = bd.brands.map((b) => {
      const t = b.totals;
      const ok = b.state === 'ok';
      return [b.label, '@' + b.username, ok ? 'Berhasil' : (RVT.STATE_LABEL[b.state] || 'Belum ditarik'), b.followers, b.followersDelta,
        ok ? t.videos : null, ok ? t.views : null, ok ? t.likes : null, ok ? t.comments : null, ok ? t.shares : null, ok ? t.saves : null, ok ? t.engagement : null, ok && t.views ? t.er : null];
    });
    const hist = [];
    for (const x of bd.history) for (const p of x.points) hist.push([x.label, p.label, p.period, p.followers]);
    const weekly = [];
    bd.weekly.rows.forEach((x) => x.points.forEach((p) => {
      const t = p.totals;
      weekly.push(t ? [x.label, p.long, t.videos, t.views, t.likes, t.comments, t.shares, t.saves, t.engagement, t.views ? t.er : null]
        : [x.label, p.long, null, null, null, null, null, null, null, null, 'Belum ditarik']);
    }));
    const vcols = COLS.video.filter((c) => c.header !== 'Tutor').map((c) => (c.header === 'Nama Toko' ? Object.assign({}, c, { header: 'Brand', width: 20 }) : c));
    return XLSX.build([
      { name: 'Ringkasan brand', columns: [{ header: 'Brand', width: 20 }, { header: 'Username', width: 24 }, { header: 'Status', width: 16 }, { header: 'Followers', type: 'int', width: 13 }, { header: 'Perubahan followers', type: 'int', width: 18 }, { header: 'Total Video', type: 'int', width: 11 }, { header: 'Total Views', type: 'int', width: 13 }, { header: 'Likes', type: 'int', width: 10 }, { header: 'Komen', type: 'int', width: 10 }, { header: 'Share', type: 'int', width: 10 }, { header: 'Save', type: 'int', width: 10 }, { header: 'Engagement', type: 'int', width: 12 }, { header: 'ER', type: 'pct', width: 9 }], rows },
      { name: 'Detail video', columns: vcols, rows: videoRows(bd.videos, false) },
      { name: 'Views per minggu', columns: [{ header: 'Brand', width: 20 }, { header: 'Minggu posting (Rabu–Selasa)', width: 30 }, { header: 'Video', type: 'int', width: 9 }, { header: 'Views', type: 'int', width: 13 }, { header: 'Likes', type: 'int', width: 10 }, { header: 'Komen', type: 'int', width: 10 }, { header: 'Share', type: 'int', width: 10 }, { header: 'Save', type: 'int', width: 10 }, { header: 'Engagement', type: 'int', width: 12 }, { header: 'ER', type: 'pct', width: 9 }, { header: 'Keterangan', width: 16 }], rows: weekly },
      { name: 'Followers per tarikan', columns: [{ header: 'Brand', width: 20 }, { header: 'Tanggal tarik', width: 14 }, { header: 'Periode tarikan', width: 16 }, { header: 'Followers', type: 'int', width: 13 }], rows: hist },
      infoSheet(meta),
    ]);
  }
  function pulledAtText(pulls) {
    return pulls.map((p) => RVT.fmtDateTime(Math.floor(p.createdAt / 1000))).join(', ');
  }
  function downloadXlsx(bytes, name) {
    download(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), fileSafe(name) + '.xlsx');
  }

  /* ================= Tarik data ================= */

  function initTarikForm() {
    if (S.tarik) return;
    const now = RVT.nowSec();
    const kind = RVT.kindForToday(now);
    S.tarik = { kind };
    applyKindPreset(kind);
  }
  function applyKindPreset(kind) {
    const p = RVT.KINDS[kind].preset(RVT.nowSec());
    S.tarik.kind = kind;
    S.tarik.from = RVT.secToDateInput(p.startSec);
    S.tarik.to = RVT.secToDateInput(p.endIsNow ? p.endSec : p.endSec - 1);
    S.tarik.now = p.endIsNow;
  }
  function tarikPeriod() {
    if (RVT.KINDS[S.tarik.kind].group === 'maps') { const now = RVT.nowSec(); return { startSec: now, endSec: now, endIsNow: true }; }
    const s = RVT.dateInputToSec(S.tarik.from);
    const e = RVT.dateInputToSec(S.tarik.to);
    if (s == null || e == null) return null;
    const endSec = S.tarik.now ? RVT.nowSec() : e + DAY;
    if (endSec <= s) return null;
    return { startSec: s, endSec, endIsNow: !!S.tarik.now };
  }

  function renderTarik() {
    initTarikForm();
    renderRunBox();
    renderFormBox();
    renderFollowupBox();
    renderSourceBox();
    renderBrandBox();
    renderBackupBox();
    renderHistoryBox();
  }

  function renderFormBox() {
    const t = S.tarik;
    const K = RVT.KINDS[t.kind];
    const per = tarikPeriod();
    const isMaps = K.group === 'maps';
    const nMaps = S.master && S.master.stats.withMaps != null ? S.master.stats.withMaps : 0;
    const chain = K.group === 'toko' && S.settings.chainMaps !== false && nMaps > 0;
    const n = K.group === 'toko' ? (S.master ? S.master.stats.uniqueAccounts : 0) : isMaps ? nMaps : brandsList().length;
    const mapsSec = nMaps * 4;
    const estMin = Math.max(1, Math.round(((isMaps ? 0 : n * (S.settings.delay + 3)) + (isMaps || chain ? mapsSec : 0)) / 60));
    const same = per && !isMaps ? S.pulls.find((p) => p.kind === t.kind && p.startSec === per.startSec && (t.now || p.endSec === per.endSec)) : null;
    const kindCard = (k, title, desc) => '<label class="kind' + (t.kind === k ? ' on' : '') + '"><input type="radio" name="kind" value="' + k + '" data-act="kind"' + (t.kind === k ? ' checked' : '') + '>'
      + '<span><span class="t">' + title + '</span><span class="d">' + desc + '</span></span></label>';
    $('formBox').innerHTML = '<div class="card"><div class="card-head"><div class="ttl"><h2>Tarik data baru</h2><div class="sub">Pilihan otomatis mengikuti hari ini. Tanggal bisa diubah.</div></div></div>'
      + '<div class="form-grid">'
      + '<fieldset><legend>Jenis tarikan</legend><div class="kinds">'
      + kindCard('toko-mingguan', 'Mingguan toko', 'Senin · Minggu–Sabtu minggu lalu · masuk dashboard')
      + kindCard('toko-followup', 'Follow-up toko', 'Kamis · Senin s.d. sekarang · hanya Excel, tidak masuk dashboard')
      + kindCard('brand-mingguan', 'Mingguan brand', 'Rabu · Rabu–Selasa lalu · 4 akun brand & kompetitor')
      + kindCard('maps-toko', 'Rating Google Maps', 'Kapan saja · rating & total ulasan semua toko saat ini')
      + '</div></fieldset>'
      + (isMaps ? '<div class="note">Rating dan total ulasan Google Maps <b>saat ini</b> untuk ' + RVT.fmtNum(nMaps) + ' toko yang punya link Maps di Sheet master. Tidak perlu tanggal, tidak membuka jendela, dan tidak perlu login Google.</div>'
        : '<div class="form-row"><label class="field">Dari<input type="date" data-act="tf-from" value="' + esc(t.from) + '"></label>'
        + '<label class="field">Sampai<input type="date" data-act="tf-to" value="' + esc(t.to) + '"' + (t.now ? ' disabled' : '') + '></label>'
        + '<label class="check" style="margin-bottom:8px"><input type="checkbox" data-act="tf-now"' + (t.now ? ' checked' : '') + '> sampai jam sekarang</label></div>'
        + '<div class="note">' + (per ? 'Video yang diposting <b>' + esc(RVT.fmtPeriod(per.startSec, per.endSec, per.endIsNow)) + '</b> (WIB)' : '<span style="color:var(--bad)">Tanggal belum benar.</span>') + '</div>')
      + (K.group === 'toko' ? '<label class="check"><input type="checkbox" data-act="tf-chain"' + (S.settings.chainMaps !== false ? ' checked' : '') + (nMaps ? '' : ' disabled') + '> Lanjut tarik rating Google Maps setelah TikTok selesai' + (nMaps ? ' (' + RVT.fmtNum(nMaps) + ' toko)' : ' (belum ada link Maps di Sheet)') + '</label>' : '')
      + (same ? '<div class="banner info">Periode ini sudah pernah ditarik pada ' + esc(RVT.fmtDateTime(Math.floor(same.createdAt / 1000))) + '. Tarikan baru akan memperbarui angkanya di dashboard.</div>' : '')
      + '<div class="form-row"><label class="field">Jeda antar akun<span style="display:flex;align-items:center;gap:8px;font-weight:400;color:var(--ink-3)"><input type="number" min="2" max="60" data-act="tf-delay" value="' + S.settings.delay + '"> detik</span></label>'
      + '<fieldset><legend>Tempat membuka halaman</legend>'
      + '<label class="check"><input type="radio" name="mode" value="window" data-act="tf-mode"' + (S.settings.mode !== 'tab' ? ' checked' : '') + '> Jendela kecil terpisah (disarankan)</label>'
      + '<label class="check"><input type="radio" name="mode" value="tab" data-act="tf-mode"' + (S.settings.mode === 'tab' ? ' checked' : '') + '> Tab di jendela ini</label></fieldset></div>'
      + '<div class="actions"><button class="btn btn-primary btn-lg" data-act="start"' + (isRunning() || !per ? ' disabled' : '') + '>Mulai tarik</button>'
      + '<span class="note">' + (K.group === 'toko' ? (n ? RVT.fmtNum(n) + ' akun toko dari Sheet (dibaca ulang saat mulai)' + (chain ? ' + rating Maps ' + RVT.fmtNum(nMaps) + ' toko' : '') : 'Sheet master belum dibaca') : isMaps ? RVT.fmtNum(n) + ' toko dari Sheet (dibaca ulang saat mulai)' : n + ' akun brand') + ' · perkiraan ±' + RVT.fmtDuration(estMin * 60000) + '</span></div>'
      + (isRunning() ? '<div class="note">Masih ada proses yang berjalan atau dijeda. Selesaikan atau hentikan dulu.</div>' : '')
      + '</div></div>';
  }

  function renderRunBox() {
    const run = S.run;
    const box = $('runBox');
    const navDot = $('navRun');
    if (!run) { box.innerHTML = ''; navDot.hidden = true; return; }
    const stale = run.status === 'running' && Date.now() - Math.max(S.beat, run.updatedAt || 0) > STALE_MS;
    const waiting = run.status === 'running' && !stale && run.waiting;
    const active = run.status === 'running' && !stale;
    navDot.hidden = !(active || run.status === 'paused' || stale);
    navDot.classList.toggle('warn', run.status === 'paused' || stale || !!waiting);
    if (!active && run.status !== 'paused' && !stale && run.finishedAt && Date.now() - run.finishedAt > 6 * 3600 * 1000) { box.innerHTML = ''; return; }

    const K = RVT.KINDS[run.kind] || { label: run.kind };
    const s = run.settings;
    const uniq = new Set(run.queue.map((a) => a.username));
    const total = uniq.size;
    const states = run.states || {};
    const doneN = Object.keys(states).length;
    let ok = 0; let posting = 0; let failed = 0;
    for (const u of Object.keys(states)) { if (states[u] === 'ok') ok++; else failed++; }
    for (const r of run.recent || []) if (r.state === 'ok' && r.videos) posting++;
    const pct = total ? Math.round((doneN / total) * 100) : 0;
    let chip = ['chip-accent', 'Berjalan'];
    if (stale) chip = ['chip-warn', 'Terputus'];
    else if (waiting) chip = ['chip-warn', 'Menunggu TikTok terlihat'];
    else if (run.status === 'paused') chip = ['chip-warn', 'Dijeda'];
    else if (run.status === 'done') chip = ['chip-ok', 'Selesai'];
    else if (run.status === 'stopped') chip = ['', 'Dihentikan'];
    let banner = '';
    const site = run.kind === 'maps-toko' ? 'Google Maps' : 'TikTok';
    if (waiting) banner = 'Halaman ' + site + ' tidak terlihat di layar sehingga datanya belum termuat. Tampilkan jendela ' + site + '-nya (jangan di-minimize). Proses lanjut otomatis begitu terlihat.';
    else if (stale) banner = 'Proses terputus (Chrome menghentikan proses latar belakang). Klik Lanjutkan untuk meneruskan dari akun terakhir.';
    else if (run.status === 'paused' && run.pause) banner = run.pause.msg;
    else if (run.status === 'stopped' && run.index < run.queue.length) banner = 'Dihentikan sebelum selesai. Klik Lanjutkan untuk meneruskan akun yang tersisa.';
    const elapsed = (run.finishedAt || Date.now()) - run.createdAt;
    const per = doneN ? elapsed / doneN : (s.delay + 3) * 1000;
    const eta = active && doneN ? 'Perkiraan selesai ±' + RVT.fmtDuration(per * Math.max(0, total - doneN)) + ' lagi' : run.finishedAt ? 'Durasi ' + RVT.fmtDuration(run.finishedAt - run.createdAt) : '';
    const canResume = (run.status === 'paused' || run.status === 'stopped' || stale) && run.index < run.queue.length;
    const isMapsRun = run.kind === 'maps-toko';
    let h = '<div class="card"><div class="card-head"><div class="ttl"><h2>' + esc(K.label) + (isMapsRun ? '' : ' · posting ' + esc(RVT.fmtPeriod(s.startSec, s.endSec, s.endIsNow))) + (run.completing ? ' (melengkapi)' : '') + '</h2>'
      + '<div class="sub">Dimulai ' + esc(RVT.fmtDateTime(Math.floor(run.createdAt / 1000))) + '</div></div>'
      + '<span class="chip ' + chip[0] + '">' + chip[1] + '</span>'
      + '<div class="actions">'
      + (run.worker && (active || run.status === 'paused') ? '<button class="btn btn-sm" data-act="focus">Lihat ' + site + '</button>' : '')
      + (canResume ? '<button class="btn btn-sm btn-primary" data-act="resume">Lanjutkan</button>' : '')
      + (active || run.status === 'paused' || stale ? '<button class="btn btn-sm btn-stop" data-act="stop">Berhenti</button>' : '')
      + '</div></div>'
      + (banner ? '<div class="banner' + (run.pause && run.pause.reason === 'error' ? ' bad' : '') + '">' + esc(banner) + '</div>' : '')
      + '<div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:13.5px;margin-bottom:6px"><span><b style="font-size:15px">' + doneN + '</b> dari ' + total + (isMapsRun ? ' toko' : ' akun') + '</span><span class="muted">' + esc(eta) + '</span></div>'
      + '<div class="progress" role="progressbar" aria-label="Kemajuan" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><div style="width:' + pct + '%"></div></div>'
      + '<div class="counts"><div><div class="k">Berhasil</div><div class="v">' + ok + '</div></div>'
      + '<div><div class="k">Gagal / perlu dicek</div><div class="v" style="color:' + (failed ? 'var(--bad)' : 'inherit') + '">' + failed + '</div><div class="d">Yang gagal dicoba ulang otomatis di akhir</div></div>'
      + '<div><div class="k">Sisa</div><div class="v">' + Math.max(0, total - doneN) + '</div></div></div>';
    if (active && run.current) h += '<div class="note" style="margin-top:10px">Sekarang: <b>' + esc(run.current.label) + '</b>' + (isMapsRun ? '' : ' (@' + esc(run.current.username) + ')') + (run.current.attempt > 1 ? ' · percobaan ulang' : '') + '</div>';
    if (isMapsRun && run.mapsMode === 'page') h += '<div class="banner info">Permintaan dari latar belakang ditolak Google (' + esc(run.mapsSwWhy || '-') + '), jadi sisa toko diambil lewat satu tab Google di jendela kecil. Jendela itu boleh tertutup jendela lain, tidak perlu ditampilkan.</div>';
    if (active && s.chainMaps && s.chainMaps.accounts) h += '<div class="note" style="margin-top:6px">Setelah ini otomatis lanjut rating Google Maps (' + RVT.fmtNum(s.chainMaps.accounts.length) + ' toko).</div>';
    else if (active && run.cooldownUntil && run.cooldownUntil > Date.now()) h += '<div class="note" style="margin-top:10px">' + esc(run.cooldownMsg || 'Jeda tambahan 30 detik: server TikTok sempat menolak.') + '</div>';
    if ((run.recent || []).length) {
      h += '<div class="table-wrap" style="margin-top:12px;border:1px solid var(--line-soft);border-radius:10px"><table><thead><tr><th>Waktu</th><th>' + (run.kind === 'maps-toko' ? 'Toko' : 'Akun') + '</th><th>Hasil</th></tr></thead><tbody>'
        + run.recent.map((r) => '<tr><td class="muted nowrap">' + esc(RVT.fmtTime(Math.floor(r.at / 1000))) + '</td><td>' + esc(r.label) + '</td><td>'
          + (r.state === 'ok' && r.maps ? (r.rating != null ? '★ ' + esc(RVT.fmtRating(r.rating)) + ' · ' + RVT.fmtNum(r.reviews || 0) + ' ulasan' : '<span class="muted">Belum ada ulasan</span>')
              + (r.method ? ' <span class="muted small">· ' + esc(r.method) + (r.why ? ' (' + esc(r.why) + ')' : '') + '</span>' : '')
            : r.state === 'ok' ? (r.videos ? RVT.fmtNum(r.videos) + ' video' : '<span class="muted">0 video' + (r.lastPostBefore ? ' · posting terakhir ' + esc(RVT.fmtShortDate(r.lastPostBefore)) : '') + '</span>')
            : chipFor(r.state) + (r.error ? ' <span class="muted small">' + esc(r.error) + '</span>' : '')) + '</td></tr>').join('')
        + '</tbody></table></div>';
    }
    if (run.status === 'done' || run.status === 'stopped') {
      h += '<div class="actions" style="margin-top:12px">' + pullActions(S.pulls.find((p) => p.id === run.pullId), true) + '</div>';
    }
    h += '</div>';
    box.innerHTML = h;
  }

  function pullActions(p, big) {
    if (!p) return '';
    const c = p.counts || {};
    const incomplete = (p.accounts || []).length - (c.done || 0) + (c.error || 0) + (p.group === 'maps' ? (c.search || 0) + (c.mapsnotfound || 0) : 0);
    const cls = big ? 'btn btn-sm' : 'btn btn-sm btn-ghost';
    let h = '';
    if (p.kind === 'toko-mingguan') h += '<a class="' + cls + '" href="#toko" data-act="view-pull" data-v="' + p.id + '">Lihat dashboard</a>';
    if (p.kind === 'brand-mingguan') h += '<a class="' + cls + '" href="#brand" data-act="view-pull" data-v="' + p.id + '">Lihat dashboard</a>';
    if (p.kind === 'maps-toko') h += '<a class="' + cls + '" href="#maps" data-act="view-pull" data-v="' + p.id + '">Lihat dashboard</a>';
    h += '<button class="' + cls + '" data-act="pull-xlsx" data-v="' + p.id + '">' + IC.down + 'Excel</button>';
    if (p.group === 'toko' || p.group === 'maps') h += '<button class="' + cls + '" data-act="pull-copy" data-v="' + p.id + '">' + IC.copy + 'Salin ke Sheet</button>';
    if ((incomplete > 0 || p.group === 'maps') && p.status !== 'running') h += '<button class="' + cls + '" data-act="pull-complete" data-v="' + p.id + '"' + (p.group === 'maps' ? ' title="Memakai link Maps terbaru dari Sheet"' : '') + '>Ambil ulang yang gagal/belum' + (incomplete > 0 ? ' (' + incomplete + ')' : '') + '</button>';
    return h;
  }

  function renderFollowupBox() {
    const p = pullsOf('toko-followup')[0];
    if (!p) { $('followupBox').innerHTML = ''; return; }
    const c = p.counts || {};
    $('followupBox').innerHTML = '<div class="card"><div class="card-head"><div class="ttl"><h2>Follow-up terakhir</h2>'
      + '<div class="sub">Posting ' + esc(periodText(p)) + ' · ditarik ' + esc(RVT.fmtDateTime(Math.floor(p.createdAt / 1000))) + ' · tidak masuk dashboard</div></div></div>'
      + '<div class="stats3"><div><div class="v">' + RVT.fmtNum(c.posting || 0) + '</div><div class="k">toko posting</div></div>'
      + '<div><div class="v" style="color:var(--bad)">' + RVT.fmtNum(c.notPosting || 0) + '</div><div class="k">toko belum posting</div></div>'
      + '<div><div class="v">' + RVT.fmtNum(c.videos || 0) + '</div><div class="k">video</div></div></div>'
      + '<div class="actions" style="margin-top:12px"><button class="btn btn-primary btn-sm" data-act="pull-xlsx" data-v="' + p.id + '">' + IC.down + 'Unduh Excel follow-up</button>'
      + '<button class="btn btn-sm" data-act="pull-copy" data-v="' + p.id + '">' + IC.copy + 'Salin ke Sheet</button></div>'
      + '<div class="note" style="margin-top:8px">Excel berisi kolom Tutor dan sheet "Toko tidak posting" untuk follow-up ke tim area. Hanya follow-up terbaru yang disimpan.</div></div>';
  }

  function renderSourceBox() {
    const m = S.master;
    let h = '<div class="card"><div class="card-head"><div class="ttl"><h2>Daftar toko: Google Sheet master</h2>'
      + '<div class="sub">Dibaca ulang otomatis setiap kali mulai tarik toko.</div></div>'
      + (m ? '<span class="chip chip-ok">Terhubung</span>' : '<span class="chip chip-warn">Belum dibaca</span>') + '</div>'
      + '<label class="field">Link CSV yang dipublikasikan<input type="url" data-act="csv-url" value="' + esc(S.settings.csvUrl) + '" spellcheck="false"></label>'
      + '<div class="actions" style="margin:10px 0"><button class="btn btn-sm" data-act="sheet-read">Baca ulang Sheet</button></div>';
    if (m) {
      const s = m.stats;
      h += '<div class="stats3"><div><div class="v">' + RVT.fmtNum(s.stores) + '</div><div class="k">baris toko</div></div>'
        + '<div><div class="v">' + RVT.fmtNum(s.uniqueAccounts) + '</div><div class="k">akun TikTok</div></div>'
        + '<div><div class="v">' + RVT.fmtNum(s.noTikTok) + '</div><div class="k">tanpa TikTok</div></div></div>'
        + '<div class="note" style="margin-top:8px">Dibaca ' + esc(RVT.fmtDateTime(Math.floor(m.fetchedAt / 1000))) + ' · ' + s.tutors + ' tutor · ' + RVT.fmtNum(s.withMaps || 0) + ' toko punya link Google Maps' + (m.cols && m.cols.maps ? ' (kolom "' + esc(m.cols.maps) + '")' : '') + '. ' + esc(S.sheetNote || '') + '</div>';
      if (s.duplicates.length) h += '<div class="banner">Akun dipakai lebih dari satu toko: ' + s.duplicates.map((d) => '@' + esc(d.username) + ' (' + esc(d.stores.join(', ')) + ')').join('; ') + '</div>';
      if (s.errorRows) h += '<div class="banner">' + s.errorRows + ' baris berisi error rumus (#REF!) dilewati.</div>';
      const no = m.stores.filter((x) => !x.username);
      if (no.length) h += '<details style="margin-top:8px"><summary>Lihat ' + no.length + ' toko tanpa TikTok</summary><div class="list" style="max-height:200px;margin-top:6px">'
        + no.map((x) => '<div class="it"><span>' + esc(x.name) + '</span><span class="r">' + esc(x.tutor || '') + '</span></div>').join('') + '</div></details>';
    }
    $('sourceBox').innerHTML = h + '</div>';
  }

  function renderBrandBox() {
    const list = brandsList();
    $('brandBox').innerHTML = '<div class="card"><div class="card-head"><div class="ttl"><h2>Brand &amp; kompetitor</h2><div class="sub">Format <code>username | nama</code>. Baris pertama = akun utama.</div></div></div>'
      + '<label class="sr" for="brandsText">Daftar brand</label><textarea id="brandsText" spellcheck="false">' + esc(S.settings.brandsText) + '</textarea>'
      + '<div class="actions" style="margin-top:8px"><button class="btn btn-sm" data-act="brands-save">Simpan daftar</button><span class="note">' + list.length + ' akun: ' + esc(list.map((b) => b.label).join(', ')) + '</span></div>'
      + '<div class="note" style="margin-top:6px">Akun dengan batas umur 18+ hanya terbaca kalau Chrome ini sudah login TikTok dengan akun berusia 18+.</div></div>';
  }

  function renderBackupBox() {
    $('backupBox').innerHTML = '<div class="card"><div class="card-head"><div class="ttl"><h2>Backup data</h2><div class="sub">Semua hasil hanya tersimpan di Chrome ini. Simpan backup sesekali, misalnya sebulan sekali.</div></div></div>'
      + '<div class="actions"><button class="btn btn-sm" data-act="backup">' + IC.down + 'Unduh backup</button><button class="btn btn-sm" data-act="restore">Pulihkan dari backup</button></div></div>';
  }

  function renderHistoryBox() {
    const list = S.pulls;
    let h = '<div class="card flush"><div class="card-head"><div class="ttl"><h2>Riwayat tarikan</h2><div class="sub">Tarikan mingguan dipakai dashboard. Kalau periodenya tumpang tindih, angka video memakai tarikan terbaru.</div></div></div>';
    if (!list.length) { $('historyBox').innerHTML = h + '<div class="muted small" style="padding:0 20px 18px">Belum ada tarikan.</div></div>'; return; }
    h += '<div class="table-wrap"><table><thead><tr><th>Waktu tarik</th><th>Jenis</th><th>Tanggal posting</th><th>Hasil</th><th class="num">Video</th><th>Durasi</th><th>Status</th><th>Aksi</th></tr></thead><tbody>';
    for (const p of list) {
      const c = p.counts || {};
      const total = (p.accounts || []).length || p.total || 0;
      const st = p.status === 'done' ? '<span class="chip chip-ok">Selesai</span>' : p.status === 'running' ? '<span class="chip chip-accent">Berjalan</span>' : p.status === 'paused' ? '<span class="chip chip-warn">Dijeda</span>' : '<span class="chip">Belum lengkap</span>';
      const bad = (c.error || 0) + (c.notfound || 0) + (c.needlogin || 0) + (c.private || 0);
      h += '<tr><td class="nowrap">' + esc(RVT.fmtDateTime(Math.floor(p.createdAt / 1000))) + '</td><td>' + esc((RVT.KINDS[p.kind] || {}).label || p.kind) + '</td>'
        + '<td class="nowrap">' + esc(periodText(p)) + '</td><td class="nowrap">' + RVT.fmtNum(c.ok || 0) + ' / ' + RVT.fmtNum(total) + ' berhasil' + (bad ? ' <span class="chip chip-warn">' + bad + ' perlu dicek</span>' : '') + '</td>'
        + '<td class="num">' + (p.group === 'maps' ? (c.avgRating != null ? '★ ' + RVT.fmtRating(c.avgRating) : '–') : RVT.fmtNum(c.videos || 0)) + '</td><td class="nowrap muted">' + (p.durationMs ? RVT.fmtDuration(p.durationMs) : '') + '</td><td>' + st + '</td>'
        + '<td><div class="actions">' + pullActions(p, false) + (p.status !== 'running' ? '<button class="btn btn-sm btn-ghost" data-act="pull-delete" data-v="' + p.id + '" style="color:var(--bad)">Hapus</button>' : '') + '</div></td></tr>';
    }
    $('historyBox').innerHTML = h + '</tbody></table></div></div>';
  }

  /* ================= Aksi ================= */

  async function pullData(id) {
    const p = S.pulls.find((x) => x.id === id);
    if (!p) throw new Error('Tarikan tidak ditemukan');
    S.cache.set(p.id, (await DB.resultsOf(p.id)) || []);
    return p;
  }
  async function exportPull(id) {
    const p = await pullData(id);
    const per = periodText(p);
    const meta = { kind: (RVT.KINDS[p.kind] || {}).label || p.kind, period: per, pulledAt: pulledAtText([p]) };
    if (p.group === 'maps') {
      const L = await mapsData([p.id]);
      downloadXlsx(mapsWorkbook(L, false), 'Rating Google Maps ' + RVT.fmtIsoDate(Math.floor(p.createdAt / 1000)));
      return;
    }
    if (p.group === 'brand') {
      const bd = RVT.brandDashboard(pullsOf('brand-mingguan'), await ensureResults(pullsOf('brand-mingguan')), p.startSec, p.endSec, brandsList());
      downloadXlsx(brandWorkbook(bd, meta), 'Rekap TikTok Brand ' + RVT.fmtPeriod(p.startSec, p.endSec, false));
      return;
    }
    const agg = RVT.aggregateAccounts([p], S.cache, p.startSec, p.endSec);
    const d = RVT.storeDashboard(agg, p.startSec, p.endSec);
    const name = (p.kind === 'toko-followup' ? 'Follow-up TikTok Toko ' : 'Rekap TikTok Toko ') + RVT.fmtPeriod(p.startSec, p.endSec, false);
    downloadXlsx(storeWorkbook(d, meta), name);
  }
  async function copyPull(id) {
    const p = await pullData(id);
    if (p.group === 'maps') {
      const L = await mapsData([p.id]);
      if (await copyText(mapsTSV(L))) toast('Tersalin: Nama Toko | Rating | Total Review | %. Tempel di Google Sheet dengan Ctrl+V.', 5000);
      return;
    }
    const agg = RVT.aggregateAccounts([p], S.cache, p.startSec, p.endSec);
    if (!S.master) await readSheet(true).catch(() => {});
    if (await copyText(RVT.sheetTSV(S.master, agg.accounts))) toast('Tersalin: Nama Toko | Total Video | Total Views. Tempel di Google Sheet dengan Ctrl+V.');
  }

  async function startPull() {
    if (isRunning()) { toast('Masih ada proses yang berjalan.'); return; }
    const per = tarikPeriod();
    if (!per) { toast('Tanggal belum benar.'); return; }
    const K = RVT.KINDS[S.tarik.kind];
    let accounts;
    const btn = document.querySelector('[data-act="start"]');
    if (btn) btn.disabled = true;
    try {
      if (K.group === 'toko' || K.group === 'maps') {
        toast('Membaca Sheet master…');
        try { await readSheet(true); } catch (e) {
          if (!S.master) throw e;
          toast('Sheet tidak bisa dibaca, memakai daftar terakhir: ' + e.message, 6000);
        }
        accounts = K.group === 'maps' ? RVT.mapsAccounts(S.master) : RVT.storeAccounts(S.master);
      } else accounts = brandsList();
      const roster = K.group === 'toko' || K.group === 'maps' ? S.master.stores.map((x) => ({ name: x.name, tutor: x.tutor, area: x.area, username: x.username, maps: x.maps || '', kontrak: x.kontrak || '' })) : undefined;
      const chainAcc = K.group === 'toko' && S.settings.chainMaps !== false ? RVT.mapsAccounts(S.master) : [];
      const chainMaps = chainAcc.length ? { accounts: chainAcc, roster } : undefined;
      if (!accounts.length) throw new Error('Belum ada akun untuk ditarik');
      await saveSettings();
      const res = await send({
        type: 'start', kind: S.tarik.kind, startSec: per.startSec, endSec: per.endIsNow ? RVT.nowSec() : per.endSec, endIsNow: per.endIsNow,
        accounts, roster, chainMaps, delay: S.settings.delay, mode: S.settings.mode,
        screen: { availLeft: screen.availLeft || 0, availTop: screen.availTop || 0, availWidth: screen.availWidth, availHeight: screen.availHeight },
      });
      if (!res.ok) throw new Error(res.error || 'Gagal memulai');
      await loadPulls();
      toast(K.group === 'maps' ? 'Mulai menarik rating Google Maps ' + accounts.length + ' toko.' : 'Mulai menarik ' + accounts.length + ' akun' + (chainMaps ? ', lalu rating Google Maps ' + chainAcc.length + ' toko.' : '.'));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      toast(String((e && e.message) || e), 6000);
    } finally {
      renderTarik();
    }
  }

  async function onClick(e) {
    const t = e.target.closest('[data-act]');
    if (!t) return;
    const act = t.dataset.act;
    const v = t.dataset.v;
    if (['tf-from', 'tf-to', 'tf-now', 'tf-delay', 'tf-mode', 'kind', 'toko-date', 'brand-date', 'toko-tutor', 'csv-url', 'np-search', 'all-search', 'tutor-month', 'tutor-week', 'tf-chain', 'maps-tutor', 'maps-area', 'maps-date', 'maps-search', 'bw-brand'].includes(act)) return;
    try {
      switch (act) {
        case 'png': {
          const c = S.charts[t.dataset.id];
          if (c) await Charts.savePng(c.build(c.pngWidth || 760), { title: c.title, subtitle: c.subtitle, filename: c.filename });
          break;
        }
        case 'toko-preset': S.toko.preset = v; S.toko.expanded = null; await renderToko(); break;
        case 'brand-preset': S.brand.preset = v; await renderBrand(); break;
        case 'bw-scale': S.settings.bwScale = v; await saveSettings(); rerenderBrandWeekly(); break;
        case 'toko-top': S.toko.topMode = v; await renderToko(); break;
        case 'toko-bucket': S.settings.tokoBucket = v; await saveSettings(); await renderToko(); break;
        case 'sort': {
          const st = S.toko.sort;
          if (st.key === v) st.dir = -st.dir; else { st.key = v; st.dir = ['label', 'tutor', 'order'].includes(v) ? 1 : -1; }
          $('allCard').innerHTML = allStoresHtml(S.toko.last.d);
          break;
        }
        case 'expand':
          S.toko.expanded = S.toko.expanded === v ? null : v;
          $('allCard').innerHTML = allStoresHtml(S.toko.last.d);
          break;
        case 'all-toggle':
          S.toko.showAll = !S.toko.showAll;
          $('allCard').innerHTML = allStoresHtml(S.toko.last.d);
          break;
        case 'np-copy': {
          const d = S.toko.last.d;
          const rows = [['Nama Toko', 'Tutor', 'Username', 'Posting terakhir']].concat(d.notPosting.map((a) => [a.label, a.tutor || '', '@' + a.username, a.lastPostBefore ? RVT.fmtIsoDate(a.lastPostBefore) : 'Belum ada / lebih lama']));
          if (await copyText(RVT.tsv(rows))) toast(d.notPosting.length + ' toko tersalin.');
          break;
        }
        case 'toko-copy': {
          if (!S.master) await readSheet(true).catch(() => {});
          const L = S.toko.last;
          if (L && await copyText(RVT.sheetTSV(S.master, L.agg.accounts))) toast('Tersalin: Nama Toko | Total Video | Total Views (' + RVT.fmtPeriod(L.r.rs, L.r.re, false) + '). Tempel di Google Sheet dengan Ctrl+V.', 5000);
          break;
        }
        case 'toko-xlsx': {
          const L = S.toko.last;
          if (!L) break;
          const meta = { kind: 'Mingguan toko (dashboard)', period: RVT.fmtPeriod(L.r.rs, L.r.re, false), pulledAt: pulledAtText(L.agg.pulls), tutor: S.toko.tutor };
          downloadXlsx(storeWorkbook(L.d, meta), 'Rekap TikTok Toko ' + RVT.fmtPeriod(L.r.rs, L.r.re, false) + (S.toko.tutor ? ' - ' + S.toko.tutor : ''));
          break;
        }
        case 'tutor-pweek': S.tutor.pweek = v; S.tutor.expanded = null; await renderTutor(); break;
        case 'tutor-expand':
          S.tutor.expanded = S.tutor.expanded === v ? null : v;
          $('tpCard').innerHTML = tutorPostHtml();
          break;
        case 'tutor-copy': {
          const L = S.tutor.last;
          if (L && await copyText(tutorTSV(L.rep))) toast('Tabel performa tutor ' + RVT.monthLabel(L.month) + ' tersalin. Tempel di Google Sheet dengan Ctrl+V.', 5000);
          break;
        }
        case 'tutor-pcopy': {
          const L = S.tutor.last;
          if (!L || !L.post) break;
          const k = L.post.min;
          const rows = [['Tutor', 'Area', 'Total Toko', 'Toko Posting ≥' + k, 'Toko Tidak Posting', '%']].concat(L.post.rows.concat([L.post.total]).map((r) => [r.tutor, r.area || '', r.stores, r.ge, r.zero, pctDot(r.pct)]));
          if (await copyText(RVT.tsv(rows))) toast('Tabel posting per tutor (' + L.sel[L.pwi].label + ') tersalin.');
          break;
        }
        case 'tutor-xlsx': {
          const L = S.tutor.last;
          if (L) downloadXlsx(tutorWorkbook(L), 'Performa Tutor ' + RVT.monthLabel(L.month));
          break;
        }
        case 'maps-preset': S.maps.preset = v; await renderMaps(); break;
        case 'maps-sort': S.maps.sort = v; $('mapsCard').innerHTML = mapsTableHtml(); break;
        case 'maps-copy': {
          const L = S.maps.last;
          if (L && L.cols.length && await copyText(mapsTSV(L))) toast('Tersalin: Nama Toko | Rating | Total Review | % (tarikan ' + L.cols[L.cols.length - 1].label + '). Tempel di Google Sheet dengan Ctrl+V.', 5000);
          break;
        }
        case 'maps-xlsx': {
          const L = S.maps.last;
          if (L && L.cols.length) downloadXlsx(mapsWorkbook(L, true), 'Rating Google Maps ' + RVT.fmtIsoDate(Math.floor(L.cols[L.cols.length - 1].pull.createdAt / 1000)) + (S.maps.tutor ? ' - ' + S.maps.tutor : '') + (S.maps.area ? ' - ' + S.maps.area : ''));
          break;
        }
        case 'brand-copy': {
          const L = S.brand.last;
          if (!L) break;
          const rows = [['Brand', 'Followers', 'Perubahan followers', 'Total Video', 'Total Views', 'Engagement', 'ER']].concat(L.bd.brands.map((b) => [b.label, b.followers != null ? b.followers : '', b.followersDelta != null ? b.followersDelta : '', b.state === 'ok' ? b.totals.videos : '', b.state === 'ok' ? b.totals.views : '', b.state === 'ok' ? b.totals.engagement : '', b.state === 'ok' && b.totals.views ? RVT.fmtPct(b.totals.er, 2) : '']));
          if (await copyText(RVT.tsv(rows))) toast('Ringkasan brand tersalin.');
          break;
        }
        case 'brand-xlsx': {
          const L = S.brand.last;
          if (!L) break;
          downloadXlsx(brandWorkbook(L.bd, { kind: 'Mingguan brand (dashboard)', period: RVT.fmtPeriod(L.r.rs, L.r.re, false), pulledAt: pulledAtText(L.bd.pulls) }), 'Rekap TikTok Brand ' + RVT.fmtPeriod(L.r.rs, L.r.re, false));
          break;
        }
        case 'start': await startPull(); break;
        case 'resume': {
          const res = await send({ type: 'resume' });
          if (!res.ok) toast(res.error || 'Gagal melanjutkan.');
          break;
        }
        case 'stop': await send({ type: 'stop' }); toast('Menghentikan setelah akun ini selesai…'); break;
        case 'focus': await send({ type: 'focusWorker' }); break;
        case 'view-pull': {
          e.preventDefault();
          const p = S.pulls.find((x) => String(x.id) === v);
          if (!p) break;
          if (p.kind === 'maps-toko') {
            const d0 = RVT.dayStart(Math.floor(p.createdAt / 1000));
            S.maps.preset = 'custom'; S.maps.from = d0; S.maps.to = d0 + DAY;
            location.hash = '#maps';
            break;
          }
          const st = p.kind === 'brand-mingguan' ? S.brand : S.toko;
          st.preset = 'custom'; st.rs = p.startSec; st.re = p.endSec;
          location.hash = p.kind === 'brand-mingguan' ? '#brand' : '#toko';
          break;
        }
        case 'pull-xlsx': await exportPull(Number(v)); break;
        case 'pull-copy': await copyPull(Number(v)); break;
        case 'pull-complete': {
          if (isRunning()) { toast('Masih ada proses yang berjalan.'); break; }
          const pc = S.pulls.find((x) => String(x.id) === v);
          let accounts;
          if (pc && pc.group === 'maps') {
            // Ambil ulang Maps memakai link terbaru di Sheet
            toast('Membaca Sheet master…');
            try { await readSheet(true); } catch (e2) { toast('Sheet tidak bisa dibaca, memakai link lama: ' + e2.message, 6000); }
            if (S.master) accounts = RVT.mapsAccounts(S.master);
          }
          const res = await send({ type: 'complete', pullId: Number(v), accounts, delay: S.settings.delay, mode: S.settings.mode, screen: { availLeft: screen.availLeft || 0, availTop: screen.availTop || 0, availWidth: screen.availWidth, availHeight: screen.availHeight } });
          if (!res.ok) toast(res.error || 'Gagal memulai.'); else { toast('Mengambil ulang ' + res.count + (pc && pc.group === 'maps' ? ' toko (link terbaru dari Sheet).' : ' akun.')); location.hash = '#tarik'; window.scrollTo({ top: 0, behavior: 'smooth' }); }
          break;
        }
        case 'pull-delete': {
          const p = S.pulls.find((x) => String(x.id) === v);
          if (!p || !window.confirm('Hapus tarikan ' + ((RVT.KINDS[p.kind] || {}).label || '') + ' (' + periodText(p) + ')? Datanya hilang dari dashboard dan tidak bisa dikembalikan, kecuali dari backup.')) break;
          await DB.deletePull(p.id);
          S.cache.delete(p.id);
          await loadPulls();
          renderTarik();
          toast('Tarikan dihapus.');
          break;
        }
        case 'sheet-read':
          S.settings.csvUrl = (document.querySelector('[data-act="csv-url"]') || {}).value || S.settings.csvUrl;
          await saveSettings();
          await readSheet(false);
          renderSourceBox(); renderFormBox();
          if (S.tab === 'tutor') await renderTutor();
          break;
        case 'brands-save': {
          const text = $('brandsText').value;
          if (!RVT.parseBrands(text).length) { toast('Daftar brand belum benar.'); break; }
          S.settings.brandsText = text;
          await saveSettings();
          renderBrandBox(); renderFormBox();
          toast('Daftar brand disimpan.');
          break;
        }
        case 'backup': {
          const data = await DB.exportAll();
          const p = RVT.wibParts(RVT.nowSec());
          const z = (n) => String(n).padStart(2, '0');
          download(JSON.stringify(data), 'backup-rekap-tiktok-' + p.y + z(p.m) + z(p.d) + '.json', 'application/json');
          break;
        }
        case 'restore': $('fileRestore').click(); break;
        default: break;
      }
    } catch (err) {
      console.error(err);
      toast(String((err && err.message) || err), 6000);
    }
  }

  async function onChange(e) {
    const t = e.target;
    const act = t.dataset && t.dataset.act;
    if (!act) return;
    try {
      switch (act) {
        case 'toko-date':
        case 'brand-date': {
          const pre = act === 'toko-date' ? 'toko' : 'brand';
          const st = S[pre];
          const s = RVT.dateInputToSec($(pre + 'From').value);
          const en = RVT.dateInputToSec($(pre + 'To').value);
          if (s == null || en == null || en < s) { toast('Tanggal belum benar.'); return; }
          st.preset = 'custom'; st.rs = s; st.re = en + DAY;
          if (pre === 'toko') await renderToko(); else await renderBrand();
          break;
        }
        case 'toko-tutor': S.toko.tutor = t.value; S.toko.expanded = null; await renderToko(); break;
        case 'tutor-month': S.tutor.month = t.value; S.tutor.pweek = null; S.tutor.expanded = null; await renderTutor(); break;
        case 'bw-brand': {
          const all = S.brand.last ? S.brand.last.bd.weekly.rows.map((x) => x.username) : [];
          const hide = new Set((S.settings.bwHide || []).filter((u) => all.includes(u)));
          const allOn = all.every((u) => !hide.has(u));
          if (t.dataset.v === '*') {
            if (!t.checked) { t.checked = true; break; }
            hide.clear();
          } else if (allOn) {
            // Dari "Semua": klik satu brand → tampilkan brand itu saja
            for (const u of all) if (u !== t.dataset.v) hide.add(u);
          } else if (t.checked) hide.delete(t.dataset.v);
          else {
            if (all.filter((u) => !hide.has(u)).length <= 1) { t.checked = true; toast('Pilih minimal satu brand.'); break; }
            hide.add(t.dataset.v);
          }
          S.settings.bwHide = [...hide];
          await saveSettings();
          rerenderBrandWeekly(t.dataset.v);
          break;
        }
        case 'tutor-week': {
          const key = S.tutor.month;
          const { all, sel } = tutorWeeksFor(key);
          const set = new Set(sel.map((w) => w.key));
          if (t.checked) set.add(t.dataset.v); else set.delete(t.dataset.v);
          if (!set.size) { t.checked = true; toast('Pilih minimal satu minggu.'); break; }
          S.settings.tutorWeeks = Object.assign({}, S.settings.tutorWeeks, { [key]: all.filter((w) => set.has(w.key)).map((w) => w.key) });
          await saveSettings();
          await renderTutor();
          break;
        }
        case 'kind': applyKindPreset(t.value); renderFormBox(); break;
        case 'tf-from': S.tarik.from = t.value; renderFormBox(); break;
        case 'tf-to': S.tarik.to = t.value; renderFormBox(); break;
        case 'tf-now': S.tarik.now = t.checked; renderFormBox(); break;
        case 'tf-delay': S.settings.delay = Math.max(2, Math.min(60, Number(t.value) || 6)); await saveSettings(); renderFormBox(); break;
        case 'tf-mode': S.settings.mode = t.value; await saveSettings(); break;
        case 'tf-chain': S.settings.chainMaps = t.checked; await saveSettings(); renderFormBox(); break;
        case 'maps-tutor': S.maps.tutor = t.value; await renderMaps(); break;
        case 'maps-area': S.maps.area = t.value; await renderMaps(); break;
        case 'maps-date': {
          const s = RVT.dateInputToSec($('mapsFrom').value);
          const en = RVT.dateInputToSec($('mapsTo').value);
          if (s == null || en == null || en < s) { toast('Tanggal belum benar.'); return; }
          S.maps.preset = 'custom'; S.maps.from = s; S.maps.to = en + DAY;
          await renderMaps();
          break;
        }
        case 'csv-url': S.settings.csvUrl = t.value.trim(); await saveSettings(); break;
        default: break;
      }
    } catch (err) { toast(String((err && err.message) || err), 6000); }
  }

  function onInput(e) {
    const t = e.target;
    const act = t.dataset && t.dataset.act;
    if (act === 'np-search') {
      S.toko.npSearch = t.value;
      const pos = t.selectionStart;
      $('npCard').innerHTML = notPostingHtml(S.toko.last.d);
      const inp = document.querySelector('[data-act="np-search"]');
      inp.focus(); inp.setSelectionRange(pos, pos);
    } else if (act === 'maps-search') {
      S.maps.search = t.value;
      const pos = t.selectionStart;
      $('mapsCard').innerHTML = mapsTableHtml();
      const inp = document.querySelector('[data-act="maps-search"]');
      inp.focus(); inp.setSelectionRange(pos, pos);
    } else if (act === 'all-search') {
      S.toko.search = t.value;
      const pos = t.selectionStart;
      $('allCard').innerHTML = allStoresHtml(S.toko.last.d);
      const inp = document.querySelector('[data-act="all-search"]');
      inp.focus(); inp.setSelectionRange(pos, pos);
    }
  }

  /* ================= Mulai ================= */

  async function init() {
    try { const v = chrome.runtime.getManifest().version; document.querySelector('.brand p').textContent = 'Bingxue Indonesia · versi ' + v; } catch (e) { /* abaikan */ }
    await loadSettings();
    await loadPulls();
    const st = await chrome.storage.local.get([RUN_KEY, BEAT_KEY]);
    S.run = st[RUN_KEY] || null;
    S.beat = st[BEAT_KEY] || 0;

    document.addEventListener('click', onClick);
    document.addEventListener('change', onChange);
    document.addEventListener('input', onInput);
    $('fileRestore').addEventListener('change', async (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const r = await DB.importAll(data);
        S.cache.clear();
        await loadSettings();
        await loadPulls();
        renderTarik();
        toast('Backup dipulihkan: ' + r.pulls + ' tarikan.');
      } catch (err) { toast('Gagal memulihkan: ' + ((err && err.message) || err), 6000); }
    });
    window.addEventListener('hashchange', () => show(currentTab() || 'toko'));

    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local') return;
      if (changes[BEAT_KEY]) S.beat = changes[BEAT_KEY].newValue || 0;
      if (changes[RUN_KEY]) {
        const prev = S.run;
        S.run = changes[RUN_KEY].newValue || null;
        const ended = prev && S.run && prev.status !== S.run.status;
        const newPull = S.run && (!prev || prev.pullId !== S.run.pullId);
        if (ended || newPull) {
          await loadPulls();
          if (S.run) S.cache.delete(S.run.pullId);
          if (S.tab === 'tarik') renderTarik();
          else renderTopActions();
        } else if (S.tab === 'tarik') renderRunBox();
        else $('navRun').hidden = !isRunning();
      }
    });
    setInterval(() => { if (S.tab === 'tarik' && S.run) renderRunBox(); }, 15000);
    let rz = null;
    window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (S.tab === 'toko' || S.tab === 'brand' || S.tab === 'tutor') drawCharts($('view-' + S.tab)); }, 200); });

    let tab = currentTab();
    if (!tab) tab = isRunning() || !pullsOf('toko-mingguan').length ? 'tarik' : 'toko';
    if (location.hash !== '#' + tab) history.replaceState(null, '', '#' + tab);
    await show(tab);
    if (masterStale()) {
      readSheet(true).then(() => {
        if (S.tab === 'tarik') { renderSourceBox(); renderFormBox(); } else if (S.tab === 'tutor') renderTutor(); else if (S.tab === 'maps') renderMaps();
      }).catch((e) => toast('Sheet belum bisa dibaca: ' + e.message, 6000));
    }
  }

  init().catch((e) => { console.error(e); toast('Gagal memuat halaman: ' + ((e && e.message) || e), 8000); });
})();
