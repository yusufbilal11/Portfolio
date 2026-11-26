/*
 * charts.js: grafik SVG (tanpa library) + simpan sebagai PNG.
 *   Charts.line(opts)     → grafik garis, label angka di setiap titik
 *   Charts.hbar(opts)     → bar horizontal, angka di ujung bar
 *   Charts.panels(opts)   → beberapa grafik kecil berdampingan (small multiples)
 *   Charts.groups(opts)   → blok bar horizontal berdampingan (mis. likes/komen/share/save per brand)
 *   Charts.sections(opts) → beberapa bar horizontal bertumpuk dengan judul
 *   Charts.table(opts)    → tabel (untuk disimpan sebagai PNG)
 *   Charts.savePng(svg, {title, subtitle, filename})
 * Semua warna ditulis langsung di SVG supaya PNG-nya sama persis.
 */
(function (root) {
  'use strict';
  const C = {
    accent: '#0e6b59', gray: '#8a877f', ink: '#1c1c1a', muted: '#6f6c65', grid: '#e8e6e0', base: '#d6d3cb',
    font: "system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif",
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const textW = (s, size) => String(s).length * size * 0.56;
  const fit = (s, size, maxW) => {
    s = String(s);
    if (textW(s, size) <= maxW) return s;
    let n = Math.max(1, Math.floor(maxW / (size * 0.56)) - 1);
    return s.slice(0, n) + '…';
  };

  function niceMax(v, ticks) {
    if (!(v > 0)) return { max: 1, step: 1 };
    const raw = v / ticks;
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    const step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
    return { max: Math.ceil(v / step) * step, step };
  }

  function svgOpen(w, h, label) {
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + w + ' ' + h + '" width="' + w + '" height="' + h + '" '
      + 'font-family="' + C.font + '" role="img" aria-label="' + esc(label || '') + '">';
  }

  // points: [{label, value|null, long?}], fmt: angka → teks label
  function lineInner(o, x0, y0, w, h) {
    const pts = o.points;
    const n = pts.length;
    const vals = pts.map((p) => p.value).filter((v) => v != null);
    const vmax = o.max != null ? o.max : Math.max(0, ...vals);
    const fmt = o.fmt || String;
    const tickFmt = o.tickFmt || fmt;
    const fs = o.fontSize || (n > 16 ? 10 : 12);
    // zoom: sumbu tidak mulai dari 0 (untuk angka yang berubah sedikit, mis. followers)
    let lo = 0;
    let nm;
    if (o.zoom && vals.length) {
      const vmin = Math.min(...vals);
      const span = Math.max(vmax - vmin, Math.max(1, vmax * 0.01));
      const st = niceMax(span * 1.6, o.ticks || 4).step;
      lo = Math.max(0, Math.floor((vmin - span * 0.3) / st) * st);
      nm = { step: st, max: Math.ceil((vmax + span * 0.25) / st) * st };
    } else nm = niceMax(vmax * 1.08, o.ticks || 4);
    if (o.integer && nm.step < 1) nm = { step: 1, max: Math.max(1, Math.ceil(nm.max)) };
    else if (o.integer && nm.step % 1) { const st = Math.ceil(nm.step); nm = { step: st, max: Math.ceil(nm.max / st) * st }; }
    const tickLabels = [];
    for (let t = lo; t <= nm.max + 1e-9; t += nm.step) tickLabels.push(t);
    const left = Math.max(28, ...tickLabels.map((t) => textW(tickFmt(t), 11))) + 14;
    const right = 12;
    const top = 26;
    const bottom = 30;
    const pw = w - left - right;
    const ph = h - top - bottom;
    // Jarak tepi supaya label titik pertama/terakhir tidak menabrak sumbu atau terpotong
    const edge = (p) => (p ? Math.max(textW(p.label, 11), p.value != null ? textW(fmt(p.value), fs) : 0) / 2 + 4 : 0);
    const padX = n > 1 ? Math.min(46, Math.max(10, edge(pts[0]), edge(pts[n - 1]))) : 0;
    const xAt = (i) => x0 + left + (n === 1 ? pw / 2 : padX + (i * (pw - 2 * padX)) / (n - 1));
    const yAt = (v) => y0 + top + ph - ((v - lo) / (nm.max - lo || 1)) * ph;
    let s = '';
    for (const t of tickLabels) {
      const y = yAt(t);
      s += '<line x1="' + (x0 + left - 6) + '" y1="' + y.toFixed(1) + '" x2="' + (x0 + w - right + 6) + '" y2="' + y.toFixed(1) + '" stroke="' + (t === lo ? C.base : C.grid) + '" stroke-width="1"/>';
      s += '<text x="' + (x0 + left - 12) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="end" font-size="11" fill="' + C.muted + '">' + esc(tickFmt(t)) + '</text>';
    }
    // area & garis (putus di titik kosong)
    const color = o.color || C.accent;
    let seg = [];
    const segs = [];
    pts.forEach((p, i) => {
      if (p.value == null) { if (seg.length) segs.push(seg); seg = []; return; }
      seg.push([xAt(i), yAt(p.value)]);
    });
    if (seg.length) segs.push(seg);
    for (const sg of segs) {
      const line = sg.map((q) => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
      if (o.area !== false && sg.length > 1) {
        s += '<polygon points="' + sg[0][0].toFixed(1) + ',' + yAt(lo).toFixed(1) + ' ' + line + ' ' + sg[sg.length - 1][0].toFixed(1) + ',' + yAt(lo).toFixed(1) + '" fill="' + color + '" fill-opacity="0.08"/>';
      }
      if (sg.length > 1) s += '<polyline points="' + line + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>';
    }
    pts.forEach((p, i) => {
      if (p.value == null) return;
      s += '<circle cx="' + xAt(i).toFixed(1) + '" cy="' + yAt(p.value).toFixed(1) + '" r="' + (n > 24 ? 3 : 4.5) + '" fill="' + color + '" stroke="#ffffff" stroke-width="2"><title>' + esc((p.long || p.label) + ': ' + fmt(p.value)) + '</title></circle>';
    });
    // label angka di setiap titik (dijarangkan kalau titiknya terlalu rapat)
    const gapX = n > 1 ? (pw - 2 * padX) / (n - 1) : pw;
    const maxVal = Math.max(...pts.map((p) => (p.value != null ? textW(fmt(p.value), fs) : 0)), 1);
    const vEvery = Math.max(1, Math.ceil((maxVal + 6) / Math.max(1, gapX)));
    pts.forEach((p, i) => {
      if (p.value == null) return;
      if (vEvery > 1 && i !== n - 1 && (i % vEvery || n - 1 - i < vEvery)) return;
      const y = Math.max(y0 + 12, yAt(p.value) - 11);
      s += '<text x="' + xAt(i).toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="middle" font-size="' + fs + '" font-weight="600" fill="' + C.ink + '" stroke="#ffffff" stroke-width="3" paint-order="stroke">' + esc(fmt(p.value)) + '</text>';
    });
    // label sumbu x (dijarangkan kalau terlalu rapat)
    const maxLbl = Math.max(...pts.map((p) => textW(p.label, 11)), 10);
    const every = Math.max(1, Math.ceil((maxLbl + 8) / Math.max(1, pw / Math.max(1, n - 1))));
    pts.forEach((p, i) => {
      if (i !== n - 1 && (i % every || n - 1 - i < every)) return;
      s += '<text x="' + xAt(i).toFixed(1) + '" y="' + (y0 + h - 8) + '" text-anchor="middle" font-size="11" fill="' + C.muted + '">' + esc(p.label) + '</text>';
    });
    if (!vals.length) s += '<text x="' + (x0 + w / 2) + '" y="' + (y0 + h / 2) + '" text-anchor="middle" font-size="13" fill="' + C.muted + '">Belum ada data</text>';
    return s;
  }

  function line(o) {
    const w = o.width || 640;
    const h = o.height || 250;
    return svgOpen(w, h, o.label) + lineInner(o, 0, 0, w, h) + '</svg>';
  }

  // rows: [{label, sub?, value, text?, color?, bold?}]
  function hbarInner(o, x0, y0, w) {
    const rows = o.rows;
    const rowH = o.rowH || 26;
    const fs = 12.5;
    const valW = Math.max(40, ...rows.map((r) => textW(r.text != null ? r.text : (o.fmt || String)(r.value), 12))) + 10;
    const labelW = Math.min(o.labelMax || 240, Math.max(60, ...rows.map((r) => textW(r.label + (r.sub ? '  ' + r.sub : ''), fs))) + 12);
    const barMaxW = Math.max(40, w - labelW - valW);
    const vmax = Math.max(1e-9, o.max != null ? o.max : Math.max(0, ...rows.map((r) => r.value || 0)));
    let s = '';
    rows.forEach((r, i) => {
      const y = y0 + i * rowH;
      const cy = y + rowH / 2;
      const name = fit(r.label, fs, labelW - 12 - (r.sub ? textW('  ' + r.sub, 11.5) : 0));
      s += '<text x="' + x0 + '" y="' + (cy + 4.5).toFixed(1) + '" font-size="' + fs + '" fill="' + C.ink + '"' + (r.bold ? ' font-weight="600"' : '') + '>' + esc(name)
        + (r.sub ? '<tspan fill="' + C.muted + '" font-size="11.5">  ' + esc(r.sub) + '</tspan>' : '') + '</text>';
      const bw = Math.max(r.value > 0 ? 2 : 0, ((r.value || 0) / vmax) * barMaxW);
      const bx = x0 + labelW;
      const bh = Math.min(16, rowH - 8);
      if (bw > 0) {
        const rr = Math.min(4, bw / 2);
        s += '<path d="M' + bx + ',' + (cy - bh / 2).toFixed(1) + ' h' + (bw - rr).toFixed(1) + ' a' + rr + ',' + rr + ' 0 0 1 ' + rr + ',' + rr + ' v' + (bh - 2 * rr).toFixed(1) + ' a' + rr + ',' + rr + ' 0 0 1 -' + rr + ',' + rr + ' h-' + (bw - rr).toFixed(1) + ' z" fill="' + (r.color || o.color || C.accent) + '"/>';
      }
      s += '<text x="' + (bx + bw + 8).toFixed(1) + '" y="' + (cy + 4.5).toFixed(1) + '" font-size="12" font-weight="600" fill="' + C.ink + '">' + esc(r.text != null ? r.text : (o.fmt || String)(r.value)) + '</text>';
    });
    if (!rows.length) s += '<text x="' + x0 + '" y="' + (y0 + 18) + '" font-size="13" fill="' + C.muted + '">Belum ada data</text>';
    return { svg: s, height: Math.max(rowH, rows.length * rowH) };
  }

  function hbar(o) {
    const w = o.width || 640;
    const inner = hbarInner(o, 0, 4, w);
    const h = inner.height + 8;
    return svgOpen(w, h, o.label) + inner.svg + '</svg>';
  }

  // sections: [{title, rows, fmt}]
  function sections(o) {
    const w = o.width || 640;
    let y = 0;
    let s = '';
    for (const sec of o.sections) {
      s += '<text x="0" y="' + (y + 14) + '" font-size="12.5" font-weight="600" fill="' + C.muted + '">' + esc(sec.title) + '</text>';
      y += 22;
      const inner = hbarInner({ rows: sec.rows, fmt: sec.fmt, rowH: 24, labelMax: 140 }, 0, y, w);
      s += inner.svg;
      y += inner.height + 14;
    }
    return svgOpen(w, y, o.label) + s + '</svg>';
  }

  // groups: [{title, sub, color, bold, rows}] → blok berdampingan (mis. per brand),
  // tiap blok berisi bar horizontal. o.max = skala sama untuk semua blok.
  function groups(o) {
    const w = o.width || 640;
    const n = o.groups.length;
    const cols = Math.max(1, Math.min(n || 1, o.cols || (w >= 960 ? 4 : w >= 560 ? 2 : 1)));
    const gap = 26;
    const gw = (w - (cols - 1) * gap) / cols;
    const rowH = o.rowH || 25;
    let s = '';
    let y = 0;
    for (let r = 0; r < Math.ceil(n / cols); r++) {
      let hMax = 0;
      for (let c = 0; c < cols; c++) {
        const g = o.groups[r * cols + c];
        if (!g) continue;
        const x = c * (gw + gap);
        s += '<circle cx="' + (x + 5) + '" cy="' + (y + 9.5) + '" r="5" fill="' + (g.color || C.accent) + '"/>';
        s += '<text x="' + (x + 16) + '" y="' + (y + 14) + '" font-size="13.5" font-weight="' + (g.bold ? 700 : 600) + '" fill="' + C.ink + '">' + esc(fit(g.title, 13.5, gw - 16)) + '</text>';
        if (g.sub) s += '<text x="' + x + '" y="' + (y + 33) + '" font-size="12" fill="' + C.muted + '">' + esc(fit(g.sub, 12, gw)) + '</text>';
        const inner = hbarInner({ rows: g.rows, rowH, labelMax: o.labelMax || 70, max: o.max, fmt: o.fmt }, x, y + 42, gw);
        s += inner.svg;
        hMax = Math.max(hMax, 42 + inner.height);
      }
      y += hMax + 20;
    }
    if (!n) { s += '<text x="0" y="18" font-size="13" fill="' + C.muted + '">Belum ada data</text>'; y = 48; }
    return svgOpen(w, Math.max(30, y - 14), o.label) + s + '</svg>';
  }

  // panels: [{title, color, points, max?}], cols, panelW, panelH, shared max
  // (p.max null = skala sendiri untuk panel itu; undefined = pakai o.max)
  function panels(o) {
    const cols = o.cols || 2;
    const pw = o.panelW || 320;
    const ph = o.panelH || 200;
    const gap = 18;
    const rows = Math.ceil(o.panels.length / cols);
    const w = cols * pw + (cols - 1) * gap;
    const h = rows * (ph + 28) + (rows - 1) * gap;
    let s = '';
    o.panels.forEach((p, i) => {
      const cx = (i % cols) * (pw + gap);
      const cy = Math.floor(i / cols) * (ph + 28 + gap);
      s += '<rect x="' + (cx + 0.5) + '" y="' + (cy + 0.5) + '" width="' + (pw - 1) + '" height="' + (ph + 27) + '" rx="10" fill="#ffffff" stroke="#efeee9"/>';
      s += '<circle cx="' + (cx + 16) + '" cy="' + (cy + 18) + '" r="5" fill="' + (p.color || C.accent) + '"/>';
      s += '<text x="' + (cx + 28) + '" y="' + (cy + 22.5) + '" font-size="13" font-weight="600" fill="' + C.ink + '">' + esc(p.title) + '</text>';
      s += lineInner({ points: p.points, fmt: o.fmt, tickFmt: o.tickFmt, max: p.max !== undefined ? p.max : o.max, color: p.color, area: false, fontSize: 10.5, ticks: 3 }, cx + 4, cy + 28, pw - 8, ph);
    });
    return svgOpen(w, h, o.label) + s + '</svg>';
  }

  // Tabel sebagai SVG (untuk disimpan jadi PNG).
  // cols: [{w, align}], head: baris-baris header [{text, span, rowspan}],
  // rows: [{cells:[{text, fill, color, bold}], sep, bold, fill}]
  function table(o) {
    const cols = o.cols;
    const xs = [0];
    for (const c of cols) xs.push(xs[xs.length - 1] + c.w);
    const W = xs[xs.length - 1];
    const hh = o.headH || 30;
    const rh = o.rowH || 27;
    const fs = o.fontSize || 12;
    const head = o.head || [];
    const H = head.length * hh + o.rows.length * rh;
    const tx = (ci, span, align, text, size, weight) => {
      const x0 = xs[ci];
      const x1 = xs[ci + span];
      const maxW = x1 - x0 - 12;
      const t = fit(text, size, maxW);
      const x = align === 'right' ? x1 - 7 : align === 'center' ? (x0 + x1) / 2 : x0 + 7;
      const anchor = align === 'right' ? 'end' : align === 'center' ? 'middle' : 'start';
      return { x, anchor, t, weight };
    };
    let s = '<rect x="0" y="0" width="' + W + '" height="' + (head.length * hh) + '" fill="' + (o.headFill || C.accent) + '"/>';
    // header (dengan rowspan/colspan)
    const occ = head.map(() => new Array(cols.length).fill(false));
    head.forEach((row, ri) => {
      let ci = 0;
      for (const cell of row) {
        while (ci < cols.length && occ[ri][ci]) ci++;
        if (ci >= cols.length) break;
        const span = cell.span || 1;
        const rs = cell.rowspan || 1;
        for (let r = ri; r < ri + rs && r < head.length; r++) for (let c = ci; c < ci + span; c++) occ[r][c] = true;
        const y0 = ri * hh;
        const hgt = rs * hh;
        const q = tx(ci, span, cell.align || 'center', cell.text || '', fs - 0.5, 600);
        s += '<text x="' + q.x.toFixed(1) + '" y="' + (y0 + hgt / 2 + 4).toFixed(1) + '" text-anchor="' + q.anchor + '" font-size="' + (fs - 0.5) + '" font-weight="600" fill="#ffffff">' + esc(q.t) + '</text>';
        if (ci > 0) s += '<line x1="' + xs[ci] + '" y1="' + (y0 + 5) + '" x2="' + xs[ci] + '" y2="' + (y0 + hgt - 5) + '" stroke="#ffffff" stroke-opacity="0.25"/>';
        if (ri + rs < head.length) s += '<line x1="' + (xs[ci] + 6) + '" y1="' + (y0 + hgt) + '" x2="' + (xs[ci + span] - 6) + '" y2="' + (y0 + hgt) + '" stroke="#ffffff" stroke-opacity="0.35"/>';
        ci += span;
      }
    });
    // baris
    o.rows.forEach((row, ri) => {
      const y0 = head.length * hh + ri * rh;
      if (row.fill) s += '<rect x="0" y="' + y0 + '" width="' + W + '" height="' + rh + '" fill="' + row.fill + '"/>';
      row.cells.forEach((cell, ci) => {
        if (!cell) return;
        if (cell.fill) s += '<rect x="' + (xs[ci] + 1) + '" y="' + (y0 + 1) + '" width="' + (cols[ci].w - 2) + '" height="' + (rh - 2) + '" rx="3" fill="' + cell.fill + '"/>';
        if (cell.text == null || cell.text === '') return;
        const q = tx(ci, 1, cell.align || cols[ci].align || 'left', cell.text, fs, cell.bold || row.bold ? 600 : 400);
        s += '<text x="' + q.x.toFixed(1) + '" y="' + (y0 + rh / 2 + 4.2).toFixed(1) + '" text-anchor="' + q.anchor + '" font-size="' + fs + '"' + (q.weight === 600 ? ' font-weight="600"' : '') + ' fill="' + (cell.color || C.ink) + '">' + esc(q.t) + '</text>';
      });
      s += '<line x1="0" y1="' + (y0 + rh) + '" x2="' + W + '" y2="' + (y0 + rh) + '" stroke="' + (row.sepAfter ? C.base : C.grid) + '" stroke-width="' + (row.sepAfter ? 1.5 : 1) + '"/>';
    });
    return svgOpen(W, H, o.label) + s + '</svg>';
  }

  // Simpan SVG sebagai PNG (2x), dengan judul di atasnya
  function savePng(svg, opts) {
    opts = opts || {};
    const m = svg.match(/viewBox="0 0 ([\d.]+) ([\d.]+)"/);
    const w = m ? Number(m[1]) : 640;
    const h = m ? Number(m[2]) : 250;
    const pad = 24;
    const head = (opts.title ? 30 : 0) + (opts.subtitle ? 20 : 0) + (opts.title || opts.subtitle ? 10 : 0);
    const W = w + pad * 2;
    const H = h + pad * 2 + head;
    const inner = svg.replace(/<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    let wrap = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" font-family="' + C.font + '">'
      + '<rect width="100%" height="100%" fill="#ffffff"/>';
    if (opts.title) wrap += '<text x="' + pad + '" y="' + (pad + 18) + '" font-size="18" font-weight="650" fill="' + C.ink + '">' + esc(opts.title) + '</text>';
    if (opts.subtitle) wrap += '<text x="' + pad + '" y="' + (pad + (opts.title ? 40 : 14)) + '" font-size="13" fill="' + C.muted + '">' + esc(opts.subtitle) + '</text>';
    wrap += '<g transform="translate(' + pad + ',' + (pad + head) + ')">' + inner + '</g></svg>';
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const scale = 2;
        const cv = document.createElement('canvas');
        cv.width = W * scale;
        cv.height = H * scale;
        const ctx = cv.getContext('2d');
        ctx.scale(scale, scale);
        ctx.drawImage(img, 0, 0, W, H);
        cv.toBlob((blob) => {
          if (!blob) { reject(new Error('Gagal membuat gambar')); return; }
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = (opts.filename || 'grafik') + '.png';
          document.body.appendChild(a);
          a.click();
          setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
          resolve();
        }, 'image/png');
      };
      img.onerror = () => reject(new Error('Gagal membuat gambar'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(wrap);
    });
  }

  const api = { line, hbar, sections, panels, groups, table, savePng, colors: C, niceMax };
  root.Charts = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof self !== 'undefined' ? self : this);
