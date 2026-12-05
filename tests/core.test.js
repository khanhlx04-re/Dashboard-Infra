/* Tests for src/core.js. Run: tools/test.ps1 (headless Edge renders tests/run.html). */
(function () {
  const C = window.Core, results = [];
  const test = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name + ' :: ' + e.message]); } };
  const eq = (a, b, m) => { const x = JSON.stringify(a), y = JSON.stringify(b); if (x !== y) throw new Error((m || '') + ' expected ' + y + ' got ' + x); };
  const near = (a, b, tol, m) => { if (!(Math.abs(a - b) <= tol)) throw new Error((m || '') + ' expected ~' + b + ' got ' + a); };

  // --- geometry
  test('haversine: 1 degree latitude ≈ 111.2 km', () => near(C.haversine([21, 105.8], [22, 105.8]), 111.2, 0.3));
  test('haversine: same point is 0', () => eq(C.haversine([21, 105], [21, 105]), 0));
  test('distToLine: point on segment is 0', () => near(C.distToLine([21.0, 105.85], [[21.0, 105.8], [21.0, 105.9]]), 0, 0.01));
  test('distToLine: perpendicular offset 0.01° lat ≈ 1.11 km', () => near(C.distToLine([21.01, 105.85], [[21.0, 105.8], [21.0, 105.9]]), 1.11, 0.03));
  test('distToLine: beyond endpoint measures to endpoint', () => near(C.distToLine([21.0, 106.0], [[21.0, 105.8], [21.0, 105.9]]), C.haversine([21, 106], [21, 105.9]), 0.01));
  test('distToLine: single point line', () => near(C.distToLine([21.01, 105.8], [[21.0, 105.8]]), 1.11, 0.03));

  // --- RE ↔ infra distance (RE radius from area, metro measured to stations when given)
  test('reRadius: 100 ha → ~0.564 km', () => near(C.reRadius({ areaHa: 100 }), 0.564, 0.002));
  test('reRadius: no area → 0', () => eq(C.reRadius({}), 0));
  test('reDistance: subtracts radius, floored at 0', () => {
    const geo = { lines: [[[21.0, 105.8], [21.0, 105.9]]] };
    near(C.reDistance({ pt: [21.01, 105.85], areaHa: 100 }, geo), 1.11 - 0.564, 0.03);
    eq(C.reDistance({ pt: [21.001, 105.85], areaHa: 400 }, geo), 0);
  });
  test('reDistance: uses stations instead of lines when present', () => {
    const geo = { lines: [[[21.0, 105.8], [21.0, 105.9]]], stations: [[21.0, 105.8]] };
    near(C.reDistance({ pt: [21.0, 105.85] }, geo), C.haversine([21, 105.85], [21, 105.8]), 0.01);
  });
  test('reDistance: point infra', () => near(C.reDistance({ pt: [21.01, 105.8] }, { points: [[21.0, 105.8]] }), 1.11, 0.03));
  test('reDistance: empty geometry → Infinity', () => eq(C.reDistance({ pt: [21, 105] }, {}), Infinity));
  test('linkTier', () => {
    eq(C.linkTier(0.4, 1, 3), 'direct'); eq(C.linkTier(1, 1, 3), 'direct');
    eq(C.linkTier(2.5, 1, 3), 'indirect'); eq(C.linkTier(3.2, 1, 3), null);
  });

  // --- dates
  test('ym parsing and month diff', () => {
    eq(C.ymNum('2027-06'), 2027 * 12 + 5);
    eq(C.ymNum('2027'), 2027 * 12 + 11);
    eq(C.ymNum(''), null); eq(C.ymNum(undefined), null);
  });
  test('delayMonths: current vs original completion', () => {
    eq(C.delayMonths({ endOrig: '2015-12', end: '2027-12' }), 144);
    eq(C.delayMonths({ endOrig: '2026-12', end: '2026-06' }), -6);
    eq(C.delayMonths({ end: '2026-06' }), null);
  });
  test('isLate: flag when delay > 12 months', () => {
    eq(C.isLate({ endOrig: '2026-12', end: '2027-12' }), false);
    eq(C.isLate({ endOrig: '2026-12', end: '2028-01' }), true);
  });
  test('fmtYm', () => { eq(C.fmtYm('2027-06'), '06/2027'); eq(C.fmtYm('2030'), '2030'); eq(C.fmtYm(''), '—'); });

  // --- overlay of DB updates over baseline
  test('applyOverlay: newer DB values replace baseline, untouched fields kept', () => {
    const base = [{ id: 'a', pBuild: 50, end: '2027-06', name: 'A' }, { id: 'b', pBuild: 10 }];
    const out = C.applyOverlay(base, { a: { pBuild: 60, updatedAt: '2026-12-10', updatedBy: 'u1' } });
    eq(out[0].pBuild, 60); eq(out[0].end, '2027-06'); eq(out[0].name, 'A'); eq(out[0].updatedBy, 'u1'); eq(out[1].pBuild, 10);
    eq(base[0].pBuild, 50, 'baseline not mutated');
  });
  test('applyOverlay: end change keeps first endOrig and records milestone history', () => {
    const base = [{ id: 'a', end: '2027-06' }];
    const out = C.applyOverlay(base, { a: { end: '2028-03' } });
    eq(out[0].endOrig, '2027-06'); eq(out[0].end, '2028-03');
  });
  test('applyOverlay: explicit null clears a field', () => {
    const out = C.applyOverlay([{ id: 'a', note: 'x', benefit: 'cao', pBuild: 5 }], { a: { note: null, benefit: '' } });
    eq(out[0].note, undefined); eq(out[0].benefit, undefined); eq(out[0].pBuild, 5);
  });
  test('diffFields: clearing a field is a change, blank→blank is not', () => {
    eq(C.diffFields({ note: 'x', pDisb: null }, { note: null, pDisb: null }), [{ f: 'note', from: 'x', to: null }]);
  });
  test('cleanValue: numbers clamped, junk rejected, blanks → null', () => {
    eq(C.cleanValue('pBuild', '45'), 45); eq(C.cleanValue('pBuild', '145'), 100); eq(C.cleanValue('pBuild', '45%'), undefined);
    eq(C.cleanValue('capital', '12000.5'), 12000.5); eq(C.cleanValue('note', '  '), null); eq(C.cleanValue('end', '2027-06'), '2027-06');
    eq(C.cleanValue('end', '06/2027'), undefined);
  });
  test('diffFields: lists changed editable fields only', () => {
    eq(C.diffFields({ pBuild: 50, end: '2027-06', name: 'x' }, { pBuild: 55, end: '2027-06', name: 'y' }), [{ f: 'pBuild', from: 50, to: 55 }]);
  });

  // --- filters
  const P = [
    { id: 1, city: 'hn', layer: 'trong_diem', type: 'cau', status: 'thi_cong', name: 'Cầu Tứ Liên' },
    { id: 2, city: 'hn', layer: 'nho', type: 'khac', status: 'thi_cong', name: 'Hồ Phú Đô' },
    { id: 3, city: 'hcm', layer: 'trong_diem', type: 'vanh_dai', status: 'quy_hoach', name: 'Vành đai 4' }
  ];
  test('filterInfra: by city, layer, type, status, text (accent-insensitive)', () => {
    eq(C.filterInfra(P, { city: 'hn' }).map(p => p.id), [1, 2]);
    eq(C.filterInfra(P, { layers: ['trong_diem'] }).map(p => p.id), [1, 3]);
    eq(C.filterInfra(P, { types: ['cau', 'vanh_dai'], statuses: ['thi_cong'] }).map(p => p.id), [1]);
    eq(C.filterInfra(P, { q: 'tu lien' }).map(p => p.id), [1]);
    eq(C.filterInfra(P, { city: 'all' }).length, 3);
  });
  test('fold: strips Vietnamese diacritics', () => eq(C.fold('Vành Đai Ứng Hòa'), 'vanh dai ung hoa'));

  // --- aggregations
  const A = [
    { city: 'hn', type: 'cau', end: '2027-06', capital: 100 },
    { city: 'hn', type: 'cau', end: '2027-12', capital: null },
    { city: 'hcm', type: 'vanh_dai', end: '2026-12', capital: 300 },
    { city: 'hcm', type: 'vanh_dai' }
  ];
  test('completionsByYear: counts per year and type, skips no-end', () => {
    eq(C.completionsByYear(A), { 2026: { vanh_dai: 1 }, 2027: { cau: 2 } });
  });
  test('capitalBy: sums capital by key, ignoring blanks', () => {
    eq(C.capitalBy(A, 'type'), { cau: 100, vanh_dai: 300 });
    eq(C.capitalBy(A, 'city'), { hn: 100, hcm: 300 });
  });
  test('fmtCap: tỷ đồng formatting', () => {
    eq(C.fmtCap(336630), '336.630 tỷ'); eq(C.fmtCap(null), '—'); eq(C.fmtCap(82.5), '82,5 tỷ');
  });

  window.__results = results;
  const ok = results.every(r => r[0] === 'PASS');
  document.getElementById('out').textContent = results.map(r => r.join(' ')).join('\n') + '\n' + (ok ? 'ALL PASS' : 'FAILURES') + ' (' + results.length + ')';
})();
