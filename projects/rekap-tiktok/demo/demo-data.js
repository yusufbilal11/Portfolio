/*
 * demo-data.js: DATA SIMULASI untuk versi demo Rekap Video TikTok.
 *
 * Semua nama toko, tutor, akun TikTok, link, kompetitor, dan angka di sini BUATAN.
 * Data dibuat ulang setiap halaman dibuka, mengikuti tanggal hari ini, dengan
 * generator acak ber-seed: minggu yang sama selalu menghasilkan angka yang sama.
 *
 * Bentuk datanya sama persis dengan yang disimpan extension aslinya
 * (tarikan, hasil per akun, Sheet master), jadi dashboard memakai kode yang sama.
 */
(function (root) {
  'use strict';
  const R = root.RVT || (typeof require === 'function' ? require('./lib.js') : null);
  const DAY = R.DAY;
  const HOUR = 3600;

  /* ---------- Acak ber-seed ---------- */
  function hash(str) {
    let h = 2166136261 >>> 0;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  function rng(seed) {
    let a = hash(String(seed));
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function normal(r) { let u = 0; let v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  function poisson(r, lam) {
    if (!(lam > 0)) return 0;
    if (lam > 30) return Math.max(0, Math.round(lam + Math.sqrt(lam) * normal(r)));
    const L = Math.exp(-lam);
    let k = 0; let p = 1;
    do { k++; p *= r(); } while (p > L);
    return k - 1;
  }
  const between = (r, a, b) => a + (b - a) * r();
  const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 18);

  /* ---------- Toko, tutor, area (fiktif) ---------- */
  const AREAS = [
    { area: 'AREA A', tutors: ['Andi Saputra', 'Bella Anggraini', 'Cahyo Nugroho', 'Dina Marlina', 'Eko Prasetyo'],
      places: 'Kemang,Tebet,Cikini,Menteng,Senen,Matraman,Rawamangun,Pulogadung,Cakung,Duren Sawit,Klender,Jatinegara,Kramat Jati,Cililitan,Condet,Pasar Rebo,Cijantung,Ciracas,Cipayung,Cibubur,Pondok Gede,Halim,Kalibata,Pancoran,Mampang,Pejaten,Ragunan,Jagakarsa,Lenteng Agung,Cilandak,Fatmawati,Pondok Indah,Kebayoran Lama,Kebayoran Baru,Blok M,Senayan,Palmerah,Slipi,Tanah Abang,Grogol,Tomang,Kebon Jeruk,Meruya,Kembangan,Puri Indah,Cengkareng,Kalideres,Daan Mogot,Tanjung Duren,Kemayoran,Sunter,Kelapa Gading,Cempaka Putih,Pademangan,Ancol,Penjaringan,Pluit,Muara Karang,Koja,Tanjung Priok,Cilincing,Marunda,Pulomas,Utan Kayu,Salemba,Johar Baru,Gunung Sahari,Mangga Besar,Glodok,Kota Tua,Kuningan,Setiabudi,Karet,Bendungan Hilir,Petamburan,Duri Kepa,Pesanggrahan,Bintaro,Ulujami,Bekasi Timur,Bekasi Barat,Bekasi Utara,Bekasi Selatan,Harapan Indah,Summarecon Bekasi,Galaxy,Jatiasih,Jatibening,Jatiwaringin,Pondok Kelapa,Mustika Jaya,Bantar Gebang,Tambun,Cibitung,Cikarang,Jababeka,Setu,Babelan,Narogong,Rawalumbu,Margonda,Beji,Sawangan,Cinere,Cimanggis,Tapos,Sukmajaya,Cilodong,Pancoran Mas,Limo,Kukusan,Kelapa Dua,Bogor Tengah,Bogor Baru,Tajur,Sukasari,Cibinong,Citeureup,Cileungsi,Gunung Putri,Sentul,Parung,Ciomas,Dramaga,Ciawi,Cisarua,Leuwiliang,Jonggol,Bojonggede,Cilebut,Semplak,Karawaci,Lippo Karawaci,Cimone,Cikokol,Ciledug,Cipondoh,Batuceper,Benda,Periuk,Jatiuwung,Cibodas,BSD,Serpong,Gading Serpong,Alam Sutera,Pamulang,Ciputat,Pondok Aren,Cisauk,Legok,Curug,Cikupa,Balaraja,Tigaraksa,Pasar Kemis,Rajeg,Teluknaga,Kosambi,Sepatan,Serang,Cilegon,Pandeglang,Rangkasbitung,Anyer,Kramatwatu,Ciruas,Merak,Cawang,Kampung Melayu,Bidara Cina,Pasar Minggu,Tanjung Barat,Kalisari,Pondok Labu,Gandaria,Cipete,Radio Dalam,Joglo,Srengseng,Kedoya,Rawa Buaya,Semanan,Tegal Alur,Kapuk,Jelambar,Angke,Tambora,Krukut,Harmoni,Pasar Baru,Cideng' },
    { area: 'AREA B', tutors: ['Fitri Handayani', 'Galih Permana', 'Hana Rahmawati', 'Irfan Hakim', 'Jessica Wulandari'],
      places: 'Dago,Buah Batu,Antapani,Arcamanik,Cicaheum,Cibiru,Ujungberung,Kiaracondong,Soekarno Hatta,Kopo,Margahayu,Batununggal,Cijerah,Setiabudhi,Gegerkalong,Sukajadi,Pasteur,Turangga,Cigadung,Sarijadi,Cipadung,Andir,Astana Anyar,Bojongsoang,Baleendah,Dayeuhkolot,Katapang,Cicalengka,Pangalengan,Ciwidey,Cimahi,Cimahi Utara,Lembang,Padalarang,Ngamprah,Soreang,Banjaran,Majalaya,Rancaekek,Jatinangor,Cileunyi,Sumedang,Subang,Purwakarta,Karawang Barat,Karawang Timur,Cikampek,Rengasdengklok,Sukabumi,Cibadak,Cianjur,Cipanas,Garut,Tasikmalaya,Ciamis,Banjar,Pangandaran,Majalengka,Indramayu,Jatibarang,Cirebon,Sumber,Plered,Brebes,Bumiayu,Tegal,Slawi,Pemalang,Comal,Pekalongan,Wiradesa,Batang,Kendal,Weleri,Kaliwungu,Semarang Tengah,Tembalang,Banyumanik,Ngaliyan,Mranggen,Ungaran,Salatiga,Ambarawa,Demak,Kudus,Jepara,Pati,Juwana,Rembang,Blora,Purwodadi,Sragen,Gemolong,Karanganyar,Tawangmangu,Palur,Solo Baru,Laweyan,Banjarsari,Jebres,Kartasura,Sukoharjo,Klaten,Delanggu,Boyolali,Wonogiri,Magelang,Mertoyudan,Muntilan,Secang,Temanggung,Parakan,Wonosobo,Purworejo,Kutoarjo,Kebumen,Gombong,Banjarnegara,Purbalingga,Purwokerto,Sokaraja,Ajibarang,Cilacap,Kroya,Majenang,Malioboro,Kaliurang,Seturan,Babarsari,Condongcatur,Gejayan,Godean,Bantul,Sleman,Wates,Wonosari,Kotagede,Jombor,Maguwoharjo,Kalasan,Prambanan,Sedayu,Berbah,Cibeureum,Cicadas,Gedebage,Sukamiskin,Pagarsih,Leuwipanjang,Cikutra,Ciumbuleuit,Kebon Kawung,Sadang Serang,Pedurungan,Genuk,Gayamsari,Candisari,Gajahmungkur,Mijen' },
    { area: 'AREA C', tutors: ['Kevin Wijaya', 'Laras Puspita', 'Maya Sari', 'Nico Hartono', 'Okta Ramadhan'],
      places: 'Gubeng,Rungkut,Wonokromo,Tegalsari,Darmo,Kenjeran,Mulyorejo,Sukolilo,Wiyung,Lakarsantri,Benowo,Sidoarjo,Waru,Krian,Gresik,Driyorejo,Lamongan,Tuban,Bojonegoro,Ngawi,Madiun,Magetan,Ponorogo,Pacitan,Trenggalek,Tulungagung,Blitar,Kediri,Pare,Nganjuk,Jombang,Mojokerto,Mojosari,Pasuruan,Bangil,Pandaan,Malang Kota,Lowokwaru,Dinoyo,Batu,Kepanjen,Singosari,Probolinggo,Lumajang,Jember,Bondowoso,Situbondo,Banyuwangi,Genteng,Bangkalan,Sampang,Pamekasan,Sumenep,Denpasar,Renon,Sanur,Kuta,Legian,Seminyak,Canggu,Jimbaran,Nusa Dua,Ubud,Gianyar,Tabanan,Singaraja,Klungkung,Mataram,Cakranegara,Praya,Selong,Sumbawa Besar,Bima,Medan Kota,Medan Baru,Medan Johor,Binjai,Tebing Tinggi,Pematangsiantar,Kisaran,Rantau Prapat,Sibolga,Banda Aceh,Lhokseumawe,Bireuen,Padang,Bukittinggi,Payakumbuh,Solok,Pariaman,Pekanbaru,Duri,Dumai,Bangkinang,Batam Center,Nagoya Batam,Tanjung Pinang,Jambi,Muara Bungo,Palembang,Prabumulih,Lubuklinggau,Baturaja,Bengkulu,Bandar Lampung,Metro,Kotabumi,Pringsewu,Pangkal Pinang,Pontianak,Singkawang,Ketapang,Palangka Raya,Sampit,Banjarmasin,Banjarbaru,Martapura,Balikpapan,Samarinda,Bontang,Tarakan,Makassar,Panakkukang,Gowa,Maros,Parepare,Palopo,Watampone,Kendari,Palu,Manado,Bitung,Gorontalo,Mamuju,Ketintang,Jemursari,Manyar,Kertajaya,Ngagel,Karang Pilang,Menganti,Tanggulangin,Porong,Kalianak' },
  ];

  const CAPTIONS = [
    'Es krim cone dingin buat siang yang panas', 'Menu baru minggu ini, sudah coba?', 'Promo beli 2 lebih hemat, cek di toko terdekat',
    'Boba milk tea favorit pelanggan kami', 'Sundae stroberi, seger banget', 'Pagi-pagi buka toko, siap melayani',
    'Tim toko lagi seru-seruan', 'Cara kami bikin lemon tea', 'Rekomendasi minuman untuk nongkrong sore',
    'Review jujur pelanggan', 'Jam buka libur panjang', 'Giveaway kecil-kecilan buat followers',
    'Tantangan habisin sundae 1 menit', 'Paket hemat berdua', 'Hujan-hujan tetap enak es krim', 'Behind the scene racik minuman',
  ];
  const BRAND_CAPTIONS = [
    'Kampanye menu musiman', 'Kolaborasi kreator', 'Promo akhir pekan', 'Peluncuran rasa baru', 'Konten edukasi produk',
    'Tantangan TikTok berhadiah', 'Video lucu maskot', 'Promo hari gajian', 'Highlight event toko baru', 'Testimoni pelanggan',
  ];

  // Tanggal-tanggal penting dihitung dari "sekarang" (WIB)
  function anchors(NOW) {
    const t = R.wibParts(NOW);
    const todayMid = R.wibMidnight(t.y, t.m, t.d);
    const monday = todayMid - ((t.dow + 6) % 7) * DAY;
    return { todayMid, monday };
  }

  function buildMaster(nowMs) {
    const rows = [['No', 'No. Kontrak', 'Nama Toko', 'Tutor', 'AREA', 'Link TikTok', 'Google Maps']];
    const seen = new Set();
    const stores = [];
    for (const A of AREAS) {
      const places = A.places.split(',').map((s) => s.trim()).filter((p) => p && !seen.has(p) && seen.add(p));
      const per = Math.ceil(places.length / A.tutors.length);
      places.forEach((p, i) => stores.push({ place: p, area: A.area, tutor: A.tutors[Math.min(A.tutors.length - 1, Math.floor(i / per))] }));
    }
    stores.forEach((s, i) => {
      const r = rng('store|' + s.place);
      const name = 'Bingxue ' + s.place;
      const hasTikTok = r() > 0.045; // ±4,5% toko belum punya akun TikTok
      const hasMaps = r() > 0.02;
      const user = 'bxdemo.' + slug(s.place);
      const kontrak = 'BX' + String(1001 + i);
      rows.push([String(i + 1), kontrak, name, s.tutor, s.area, hasTikTok ? 'https://www.tiktok.com/@' + user : '',
        hasMaps ? 'https://maps.app.goo.gl/DEMO' + (100000 + i * 7919).toString(36).toUpperCase() : '']);
    });
    const csv = rows.map((row) => row.map((c) => (/[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c)).join(',')).join('\n');
    const master = R.parseMaster(csv);
    master.fetchedAt = nowMs - 3 * 3600 * 1000;
    master.url = DEMO_CSV_URL;
    return { master, csv };
  }

  const DEMO_CSV_URL = 'https://docs.google.com/spreadsheets/d/e/CONTOH-DEMO/pub?output=csv';
  // Akun utama (Bingxue) dibuat unggul di semua metrik: followers, jumlah video, views, engagement, ER
  const MIX_MAIN = { c: [0.04, 0.07], s: [0.06, 0.1], v: [0.07, 0.11] };
  const MIX_COMP = { c: [0.015, 0.04], s: [0.02, 0.05], v: [0.025, 0.06] };
  const BRANDS = [
    { username: 'bingxue.demo', label: 'Bingxue', f0: 2450000, g: 4200, p: 12, med: 36000, er: [0.045, 0.065], mix: MIX_MAIN, viral: { p: 0.05, lo: 3, hi: 10 } },
    { username: 'kompetitor.a', label: 'Kompetitor A', f0: 1380000, g: 1900, p: 8, med: 26000, er: [0.02, 0.038], mix: MIX_COMP, viral: { p: 0.02, lo: 2, hi: 5 } },
    { username: 'kompetitor.b', label: 'Kompetitor B', f0: 312000, g: 600, p: 6, med: 17000, er: [0.025, 0.04], mix: MIX_COMP, viral: { p: 0.02, lo: 2, hi: 5 } },
    { username: 'kompetitor.c', label: 'Kompetitor C', f0: 86000, g: 170, p: 5, med: 9000, er: [0.02, 0.038], mix: MIX_COMP, viral: { p: 0.02, lo: 2, hi: 5 } },
  ];

  /* ---------- Profil tiap toko ---------- */
  function storeProfiles(master) {
    const tutorMult = new Map();
    for (const s of master.stores) {
      if (!tutorMult.has(s.tutor)) { const r = rng('tutor|' + s.tutor); tutorMult.set(s.tutor, between(r, 0.7, 1.25)); }
    }
    const fixedBad = new Map();
    const withUser = master.stores.filter((s) => s.username);
    [7, 131, 288].forEach((i) => { if (withUser[i]) fixedBad.set(withUser[i].username, 'notfound'); });
    if (withUser[402]) fixedBad.set(withUser[402].username, 'private');
    return master.stores.map((s, i) => {
      const r = rng('prof|' + s.name);
      const u = r();
      // Sebagian toko jarang posting, sebagian rajin
      const p = u < 0.1 ? between(r, 0, 0.35) : u < 0.32 ? between(r, 0.8, 2) : u < 0.78 ? between(r, 2.9, 4.3) : between(r, 4.5, 7);
      return {
        s, i, p: p * tutorMult.get(s.tutor),
        med: Math.exp(between(r, Math.log(180), Math.log(1600))),
        er: [between(r, 0.025, 0.05), between(r, 0.06, 0.11)],
        f0: Math.round(Math.exp(between(r, Math.log(250), Math.log(9000)))),
        g: between(r, 0.002, 0.02),
        fixed: s.username ? fixedBad.get(s.username) || null : null,
      };
    });
  }

  // Video satu akun dalam satu minggu (angka akhir; angka saat ditarik dihitung terpisah)
  function videosFor(key, weekStart, count, prof, captions, viral) {
    const mix = prof.mix || { c: [0.015, 0.06], s: [0.02, 0.08], v: [0.025, 0.09] };
    const out = [];
    for (let j = 0; j < count; j++) {
      const r = rng('v|' + key + '|' + weekStart + '|' + j);
      const createTime = weekStart + Math.floor(r() * 7) * DAY + Math.floor(between(r, 8.5, 21.5) * HOUR) + Math.floor(r() * 60);
      let views = Math.exp(Math.log(prof.med) + 0.85 * normal(r));
      if (r() < viral.p) views *= between(r, viral.lo, viral.hi);
      views = Math.max(60, Math.round(views));
      const er = between(r, prof.er[0], prof.er[1]);
      const likes = Math.round(views * er * 0.86);
      const foto = r() < 0.1;
      out.push({
        id: '73' + String(createTime).padStart(10, '0') + String(Math.floor(r() * 1e7)).padStart(7, '0'),
        createTime, type: foto ? 'foto' : 'video', pinned: false,
        views, likes, comments: Math.round(likes * between(r, mix.c[0], mix.c[1])), shares: Math.round(likes * between(r, mix.s[0], mix.s[1])), saves: Math.round(likes * between(r, mix.v[0], mix.v[1])),
        desc: pick(r, captions), duration: foto ? 0 : Math.round(between(r, 8, 48)),
      });
    }
    return out;
  }
  // Angka saat ditarik: video baru belum mencapai views akhirnya
  function observed(v, atSec) {
    const f = 1 - Math.exp(-Math.max(0, atSec - v.createTime) / (1.3 * DAY));
    const k = (x) => Math.max(0, Math.round(x * f));
    return Object.assign({}, v, { views: Math.max(1, k(v.views)), likes: k(v.likes), comments: k(v.comments), shares: k(v.shares), saves: k(v.saves) });
  }

  function countsOf(results, group) {
    const c = { done: results.length, ok: 0, posting: 0, notPosting: 0, videos: 0, views: 0, error: 0, needlogin: 0, notfound: 0, private: 0, search: 0, mapsnotfound: 0 };
    for (const r of results) {
      if (r.state === 'ok') {
        c.ok++;
        if (r.totals && r.totals.videos) { c.posting++; c.videos += r.totals.videos; c.views += r.totals.views; } else c.notPosting++;
      } else if (c[r.state] != null) c[r.state]++;
      else c.error++;
    }
    if (group === 'maps') {
      const rs = results.map((r) => R.mapsRatingOf(r)).filter((x) => x != null);
      c.avgRating = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
      c.reviews = results.reduce((n, r) => n + (r.state === 'ok' ? r.reviews || 0 : 0), 0);
    }
    return c;
  }

  function build(nowMs) {
    const NOW = Math.floor(nowMs / 1000);
    const { monday } = anchors(NOW);
    const { master, csv } = buildMaster(nowMs);
    const roster = master.stores.map((x) => ({ name: x.name, tutor: x.tutor, area: x.area, username: x.username, maps: x.maps || '', kontrak: x.kontrak || '' }));
    const profiles = storeProfiles(master);
    const storeAcc = R.storeAccounts(master);
    const profBy = new Map(profiles.filter((p) => p.s.username).map((p) => [p.s.username, p]));
    const pulls = [];
    const results = new Map();
    const addPull = (pull, res) => {
      pull.counts = countsOf(res, pull.group);
      pull.total = (pull.accounts || []).length;
      pulls.push(pull);
      results.set(pull.id, res);
    };
    const WEEKS = 13;

    /* --- Video toko per minggu (Minggu–Sabtu), termasuk riwayat sebelum tarikan pertama --- */
    const firstSun = monday - WEEKS * 7 * DAY - 8 * DAY - 4 * 7 * DAY;
    const vids = new Map();
    for (const pf of profiles) {
      if (!pf.s.username) continue;
      const list = [];
      for (let ws = firstSun; ws < NOW; ws += 7 * DAY) {
        const ago = (monday - ws) / (7 * DAY);
        const wr = rng('week|' + ws);
        const lam = pf.p * between(wr, 0.85, 1.15) * (0.82 + 0.18 * Math.max(0, 1 - ago / WEEKS));
        const n = poisson(rng('n|' + pf.s.username + '|' + ws), lam);
        for (const v of videosFor(pf.s.username, ws, n, pf, CAPTIONS, { p: 0.012, lo: 8, hi: 40 })) if (v.createTime < NOW) list.push(v);
      }
      list.sort((a, b) => a.createTime - b.createTime);
      vids.set(pf.s.username, list);
    }
    function tokoResult(pull, acc, idx, atSec) {
      const pf = profBy.get(acc.username);
      const r = rng('res|' + pull.id + '|' + acc.username);
      const base = { pullId: pull.id, username: acc.username, label: acc.label, tutor: acc.tutor, area: acc.area, group: 'toko', order: acc.order,
        error: '', partial: false, attempt: 1, checkedAt: pull.createdAt + idx * 9000, nickname: acc.label, diag: {} };
      let state = pf.fixed || (r() < 0.0025 ? 'error' : 'ok');
      if (state !== 'ok') {
        const err = { notfound: 'Akun tidak ditemukan di TikTok', private: 'Akun ini privat', error: 'Halaman TikTok tidak memuat daftar video' }[state];
        return Object.assign(base, { state, error: err, followers: null, videoCountTotal: null, items: [], totals: R.totalsOf([]), lastPostBefore: null });
      }
      const all = vids.get(acc.username) || [];
      const seenNow = all.filter((v) => v.createTime < atSec).map((v) => observed(v, atSec));
      const sum = R.summarizeItems(seenNow, pull.startSec, pull.endSec);
      const weeksIn = (atSec - firstSun) / (7 * DAY);
      return Object.assign(base, {
        state: 'ok', followers: Math.round(pf.f0 * (1 + pf.g * weeksIn)), videoCountTotal: 40 + seenNow.length,
        items: sum.items.map((v) => ({ id: v.id, createTime: v.createTime, type: v.type, pinned: v.pinned, views: v.views, likes: v.likes, comments: v.comments, shares: v.shares, saves: v.saves, desc: v.desc, duration: v.duration })),
        totals: sum.totals, lastPostBefore: sum.lastPostBefore,
      });
    }

    /* --- Tarikan "Mingguan toko" setiap Senin ±09.00 --- */
    for (let k = WEEKS - 1; k >= 0; k--) {
      const M = monday - k * 7 * DAY;
      const r = rng('pull|toko|' + M);
      const created = (M + 9 * HOUR + Math.floor(r() * 1200)) * 1000;
      if (created > nowMs) continue;
      const pull = { id: created, kind: 'toko-mingguan', group: 'toko', inDashboard: true, startSec: M - 8 * DAY, endSec: M - DAY, endIsNow: false,
        createdAt: created, status: 'done', accounts: storeAcc, roster };
      const dur = Math.round(between(r, 62, 88) * 60000);
      pull.finishedAt = created + dur; pull.durationMs = dur;
      addPull(pull, storeAcc.map((a, i) => tokoResult(pull, a, i, Math.floor(created / 1000) + Math.floor(i * dur / 1000 / storeAcc.length))));
    }
    /* --- Follow-up Kamis (hanya yang terbaru disimpan, seperti aslinya) --- */
    {
      let Th = monday + 3 * DAY;
      let created = (Th + 9 * HOUR + 600) * 1000;
      if (created > nowMs) { Th -= 7 * DAY; created -= 7 * DAY * 1000; }
      const ws = Th - 3 * DAY;
      const pull = { id: created, kind: 'toko-followup', group: 'toko', inDashboard: false, startSec: ws, endSec: Math.floor(created / 1000), endIsNow: true,
        createdAt: created, status: 'done', accounts: storeAcc, roster };
      const dur = 71 * 60000;
      pull.finishedAt = created + dur; pull.durationMs = dur;
      addPull(pull, storeAcc.map((a, i) => tokoResult(pull, a, i, Math.floor(created / 1000))));
    }

    /* --- Brand & kompetitor: tarikan Rabu, periode Rabu–Selasa --- */
    const brandsText = BRANDS.map((b) => b.username + ' | ' + b.label).join('\n');
    const brandAcc = R.parseBrands(brandsText);
    const bvids = new Map();
    const firstWed = monday + 2 * DAY - (WEEKS + 1) * 7 * DAY;
    for (const b of BRANDS) bvids.set(b.username, []);
    const scaleV = (v, f) => Object.assign({}, v, { views: Math.round(v.views * f), likes: Math.round(v.likes * f), comments: Math.round(v.comments * f), shares: Math.round(v.shares * f), saves: Math.round(v.saves * f) });
    for (let ws = firstWed; ws < NOW; ws += 7 * DAY) {
      const wk = between(rng('bw|' + ws), 0.85, 1.15);
      const counts = BRANDS.map((b) => poisson(rng('bn|' + b.username + '|' + ws), b.p * wk));
      // Bingxue selalu posting paling banyak minggu itu
      const maxComp = Math.max(...counts.slice(1));
      if (counts[0] <= maxComp) counts[0] = maxComp + 1 + Math.floor(rng('bx|' + ws)() * 3);
      const lists = BRANDS.map((b, i) => videosFor(b.username, ws, counts[i], b, BRAND_CAPTIONS, b.viral));
      // ...dan views-nya (angka saat ditarik Rabu berikutnya) minimal 1,6× kompetitor terbesar
      const at = ws + 7 * DAY + 10 * HOUR + 300;
      const sumObs = (l) => l.reduce((n, v) => n + observed(v, at).views, 0);
      const mainV = sumObs(lists[0]);
      const compV = Math.max(...lists.slice(1).map(sumObs));
      const need = 1.6 * compV * between(rng('bxv|' + ws), 1, 1.35);
      if (mainV > 0 && mainV < need) lists[0] = lists[0].map((v) => scaleV(v, need / mainV));
      lists.forEach((l, i) => { for (const v of l) if (v.createTime < NOW) bvids.get(BRANDS[i].username).push(v); });
    }
    for (let k = WEEKS - 1; k >= 0; k--) {
      const W = monday + 2 * DAY - k * 7 * DAY;
      const created = (W + 10 * HOUR + 300) * 1000;
      if (created > nowMs) continue;
      const at = Math.floor(created / 1000);
      const pull = { id: created, kind: 'brand-mingguan', group: 'brand', inDashboard: true, startSec: W - 7 * DAY, endSec: W, endIsNow: false,
        createdAt: created, status: 'done', accounts: brandAcc, finishedAt: created + 70000, durationMs: 70000 };
      addPull(pull, brandAcc.map((a, i) => {
        const b = BRANDS[i];
        const fr = rng('bf|' + b.username + '|' + W);
        const weeksIn = (at - firstWed) / (7 * DAY);
        const seenNow = bvids.get(b.username).filter((v) => v.createTime < at).map((v) => observed(v, at));
        const sum = R.summarizeItems(seenNow, pull.startSec, pull.endSec);
        return { pullId: pull.id, username: a.username, label: a.label, tutor: '', area: '', group: 'brand', order: a.order, state: 'ok', error: '', partial: false, attempt: 1,
          checkedAt: created + i * 15000, followers: Math.round(b.f0 + b.g * weeksIn + 0.4 * b.g * normal(fr)), nickname: a.label, videoCountTotal: 300 + seenNow.length,
          items: sum.items, totals: sum.totals, lastPostBefore: sum.lastPostBefore, diag: {} };
      }));
    }

    /* --- Rating Google Maps: Senin & Kamis setelah TikTok --- */
    const mapsAcc = R.mapsAccounts(master);
    const mprof = new Map();
    mapsAcc.forEach((a, i) => {
      const r = rng('maps|' + a.label);
      const n0 = Math.max(3, Math.min(1400, Math.round(Math.exp(Math.log(110) + 0.95 * normal(r)))));
      const p5 = between(r, 0.6, 0.9);
      const rest = 1 - p5;
      const p4 = rest * between(r, 0.35, 0.55);
      const p3 = (rest - p4) * between(r, 0.3, 0.5);
      const p2 = (rest - p4 - p3) * between(r, 0.3, 0.5);
      const probs = [rest - p4 - p3 - p2, p2, p3, p4, p5]; // 1★..5★
      const dist = probs.map((p) => Math.round(n0 * p));
      const declining = r() < 0.06;
      const state = [17, 205].includes(i) ? 'mapsnotfound' : [44, 160, 371].includes(i) ? 'search' : 'ok';
      const placeName = [88, 299].includes(i) ? 'Kedai Es Krim ' + a.label.replace('Bingxue ', '') : a.label;
      mprof.set(a.username, { dist, rate: n0 / between(r, 260, 700), declining, state, placeName });
    });
    const mapsTimes = [];
    for (let k = 7; k >= 0; k--) for (const d of [0, 3]) {
      const created = (monday - k * 7 * DAY + d * DAY + 10 * HOUR + 2400) * 1000;
      if (created <= nowMs) mapsTimes.push(created);
    }
    let prevAt = null;
    for (const created of mapsTimes) {
      const at = Math.floor(created / 1000);
      const pull = { id: created + 1, kind: 'maps-toko', group: 'maps', inDashboard: true, startSec: at, endSec: at, endIsNow: true,
        createdAt: created + 1, status: 'done', accounts: mapsAcc, roster, finishedAt: created + 9 * 60000, durationMs: 9 * 60000 };
      addPull(pull, mapsAcc.map((a, i) => {
        const m = mprof.get(a.username);
        if (prevAt != null) {
          const r = rng('mrev|' + a.username + '|' + at);
          const n = poisson(r, m.rate * (at - prevAt) / DAY);
          for (let j = 0; j < n; j++) {
            const u = r();
            const star = m.declining ? (u < 0.35 ? 1 : u < 0.45 ? 2 : u < 0.55 ? 3 : u < 0.7 ? 4 : 5) : (u < 0.04 ? 1 : u < 0.06 ? 2 : u < 0.1 ? 3 : u < 0.22 ? 4 : 5);
            m.dist[star - 1]++;
          }
        }
        const base = { pullId: pull.id, username: a.username, label: a.label, tutor: a.tutor, area: a.area, group: 'maps', order: a.order, attempt: 1,
          checkedAt: pull.createdAt + i * 1100, mapsUrl: a.mapsUrl, closed: '', unclaimed: false, totals: { videos: 0, views: 0 }, diag: { method: 'langsung' } };
        if (m.state === 'search') return Object.assign(base, { state: 'search', error: 'Link membuka hasil pencarian, bukan satu tempat', placeName: '', address: '', rating: null, ratingPrecise: null, reviews: null, dist: null, url: '' });
        if (m.state === 'mapsnotfound') return Object.assign(base, { state: 'mapsnotfound', error: 'Google tidak menampilkan detail tempat lewat link ini (biasanya link lama).', placeName: '', address: '', rating: null, ratingPrecise: null, reviews: null, dist: null, url: '' });
        const total = m.dist.reduce((x, y) => x + y, 0);
        const avg = total ? m.dist.reduce((s, c, k) => s + c * (k + 1), 0) / total : null;
        return Object.assign(base, {
          state: 'ok', error: '', placeName: m.placeName, address: a.label.replace('Bingxue ', 'Jl. Contoh No. ' + (i % 90 + 1) + ', '),
          rating: avg == null ? null : Math.round(avg * 10) / 10, ratingPrecise: avg, reviews: total,
          dist: { 1: m.dist[0], 2: m.dist[1], 3: m.dist[2], 4: m.dist[3], 5: m.dist[4] }, url: '',
        });
      }));
      prevAt = at;
    }

    const settings = { csvUrl: DEMO_CSV_URL, delay: 6, mode: 'window', brandsText, tokoBucket: '', tutorWeeks: {}, chainMaps: true };
    return { master, csv, settings, pulls, results, csvUrl: DEMO_CSV_URL };
  }

  const api = { build, DEMO_CSV_URL };
  root.DEMO_DATA = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
