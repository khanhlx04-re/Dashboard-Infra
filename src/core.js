/* Pure logic for the infrastructure dashboard: geometry, dates, overlay, filters, aggregations.
   Classic script exposing window.Core (works from file:// tests and inside the artifact). */
(function (root) {
  const R = 6371;
  const rad = d => d * Math.PI / 180;

  /** Great-circle distance in km between [lat, lon] points. */
  function haversine(a, b) {
    const dLat = rad(b[0] - a[0]), dLon = rad(b[1] - a[1]);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /** Distance in km from point p to a polyline; local equirectangular projection (fine at city scale). */
  function distToLine(p, line) {
    if (!line || !line.length) return Infinity;
    if (line.length === 1) return haversine(p, line[0]);
    const ky = R * Math.PI / 180, kx = Math.cos(rad(p[0])) * ky; // same sphere as haversine
    let best = Infinity;
    for (let i = 0; i < line.length - 1; i++) {
      const ax = (line[i][1] - p[1]) * kx, ay = (line[i][0] - p[0]) * ky;
      const bx = (line[i + 1][1] - p[1]) * kx, by = (line[i + 1][0] - p[0]) * ky;
      const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
      let t = L ? -(ax * dx + ay * dy) / L : 0;
      t = Math.max(0, Math.min(1, t));
      const x = ax + t * dx, y = ay + t * dy;
      best = Math.min(best, Math.sqrt(x * x + y * y));
    }
    return best;
  }

  /** Effective radius (km) of a real-estate project treated as a disc of its area. */
  function reRadius(re) { return re.areaHa ? Math.sqrt(re.areaHa / 100 / Math.PI) : 0; }

  /** Distance (km) from a real-estate project to an infra geometry {lines, points, stations}.
      Metro-like geometry with stations is measured to the nearest station. */
  function reDistance(re, geo) {
    let d = Infinity;
    if (geo.stations && geo.stations.length) geo.stations.forEach(s => { d = Math.min(d, haversine(re.pt, s)); });
    else {
      (geo.lines || []).forEach(l => { d = Math.min(d, distToLine(re.pt, l)); });
      (geo.points || []).forEach(s => { d = Math.min(d, haversine(re.pt, s)); });
    }
    return d === Infinity ? d : Math.max(0, d - reRadius(re));
  }

  function linkTier(d, direct, indirect) { return d <= direct ? 'direct' : d <= indirect ? 'indirect' : null; }

  /** "YYYY-MM" or "YYYY" (end of year) → month index; blank → null. */
  function ymNum(s) {
    if (!s) return null;
    const m = /^(\d{4})(?:-(\d{1,2}))?$/.exec(String(s));
    if (!m) return null;
    return +m[1] * 12 + (m[2] ? +m[2] - 1 : 11);
  }
  function delayMonths(p) {
    const a = ymNum(p.endOrig), b = ymNum(p.end);
    return a == null || b == null ? null : b - a;
  }
  function isLate(p) { const d = delayMonths(p); return d != null && d > 12; }
  function fmtYm(s) {
    if (!s) return '—';
    const m = /^(\d{4})(?:-(\d{1,2}))?$/.exec(String(s));
    if (!m) return String(s);
    return m[2] ? String(m[2]).padStart(2, '0') + '/' + m[1] : m[1];
  }

  const EDITABLE = ['status', 'pBuild', 'pDisb', 'pGpmb', 'start', 'end', 'capital', 'note', 'srcUrl', 'benefit', 'benefitNote'];

  /** Merge DB overlay docs {id: {...fields, updatedAt, updatedBy}} over baseline records (no mutation).
      A changed completion date keeps the earliest known plan in endOrig. */
  function applyOverlay(base, overlay) {
    return base.map(p => {
      const u = overlay && overlay[p.id];
      if (!u) return p;
      const out = Object.assign({}, p);
      EDITABLE.forEach(f => {
        if (!Object.prototype.hasOwnProperty.call(u, f)) return;
        if (u[f] === null || u[f] === '') delete out[f]; else out[f] = u[f];
      });
      ['updatedAt', 'updatedBy'].forEach(f => { if (u[f]) out[f] = u[f]; });
      if (u.end && p.end && u.end !== p.end && !p.endOrig) out.endOrig = p.end;
      return out;
    });
  }

  function diffFields(before, after) {
    return EDITABLE.filter(f => after[f] !== undefined && String(after[f] ?? '') !== String(before[f] ?? ''))
      .map(f => ({ f, from: before[f], to: after[f] }));
  }

  const NUMERIC = { pBuild: 100, pDisb: 100, pGpmb: 100, capital: 1e9 };
  /** Normalise one user/proposal value: blank → null (clear), invalid → undefined (reject), numbers clamped. */
  function cleanValue(f, v) {
    const s = String(v ?? '').trim();
    if (s === '') return null;
    if (f in NUMERIC) { if (!/^-?\d+(\.\d+)?$/.test(s)) return undefined; return Math.min(NUMERIC[f], Math.max(0, +s)); }
    if (f === 'start' || f === 'end') return /^\d{4}(-\d{2})?$/.test(s) ? s : undefined;
    return s;
  }

  function fold(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
  }

  function filterInfra(list, f) {
    const q = f.q ? fold(f.q).trim() : '';
    return list.filter(p =>
      (!f.city || f.city === 'all' || p.city === f.city) &&
      (!f.layers || f.layers.includes(p.layer)) &&
      (!f.types || f.types.includes(p.type)) &&
      (!f.statuses || f.statuses.includes(p.status)) &&
      (!f.lateOnly || isLate(p)) &&
      (!q || fold(p.name + ' ' + (p.investor || '') + ' ' + (p.tags || []).join(' ')).includes(q)));
  }

  function completionsByYear(list) {
    const out = {};
    list.forEach(p => {
      const n = ymNum(p.end);
      if (n == null) return;
      const y = Math.floor(n / 12);
      out[y] = out[y] || {};
      out[y][p.type] = (out[y][p.type] || 0) + 1;
    });
    return out;
  }

  function capitalBy(list, key) {
    const out = {};
    list.forEach(p => { if (typeof p.capital === 'number') out[p[key]] = (out[p[key]] || 0) + p.capital; });
    return out;
  }

  function fmtNum(n) {
    const [i, d] = String(Math.round(n * 10) / 10).split('.');
    return i.replace(/\B(?=(\d{3})+(?!\d))/g, '.') + (d ? ',' + d : '');
  }
  function fmtCap(n) { return typeof n === 'number' ? fmtNum(n) + ' tỷ' : '—'; }

  root.Core = { haversine, distToLine, reRadius, reDistance, linkTier, ymNum, delayMonths, isLate, fmtYm,
    EDITABLE, applyOverlay, diffFields, cleanValue, fold, filterInfra, completionsByYear, capitalBy, fmtNum, fmtCap };
})(typeof window !== 'undefined' ? window : globalThis);
