/* Dashboard UI: map (Leaflet, no tiles), list, Gantt timeline, analysis, edit form, approval queue.
   Baseline data comes from data/*.json; live edits come from the artifact db (updates/, reupdates/, history/, proposals/). */
{
const C = window.Core;
const TYPES = {
  duong_sat_do_thi: ['Đường sắt đô thị', '#ff5c8a'], duong_sat_quoc_gia: ['Đường sắt quốc gia/liên vùng', '#c084fc'],
  vanh_dai: ['Vành đai', '#ffb020'], cao_toc: ['Cao tốc & trục hướng tâm', '#f97316'], cau: ['Cầu', '#22d3ee'],
  nut_giao: ['Nút giao, cầu vượt, hầm chui', '#a3e635'], duong_noi_do: ['Đường nội đô', '#facc15'], san_bay: ['Sân bay', '#60a5fa'],
  cang: ['Cảng, đường thủy', '#2dd4bf'], ben_xe_tod: ['Bến xe, đầu mối TOD', '#f472b6'], khac: ['Khác (thoát nước, chống ngập…)', '#94a3b8']
};
const STATUS = { hoan_thanh: 'Hoàn thành', thi_cong: 'Đang thi công', chu_truong: 'Đã duyệt chủ trương / chuẩn bị', quy_hoach: 'Quy hoạch / đề xuất' };
const LAYERS = { trong_diem: 'Trọng điểm', nho: 'Dự án nhỏ' };
const GROUPS = { vin: ['Vingroup / Vinhomes', '#ef4444'], masterise: ['Masterise', '#d4af37'], sun: ['Sun Group', '#fb923c'], dqm: ['Đại Quang Minh (THACO)', '#38bdf8'] };
const RESTATUS = { ban_giao: 'Đã bàn giao', dang_ban: 'Đang bán', thi_cong: 'Đang xây dựng', chuan_bi: 'Chuẩn bị / quy hoạch' };
const BENEFIT = { cao: 'Cao', trung_binh: 'Trung bình', thap: 'Thấp' };
const CITY = { hn: 'Hà Nội', hcm: 'TP.HCM' };
const FIELD = { status: 'Trạng thái', pBuild: '% thi công', pDisb: '% giải ngân', pGpmb: '% GPMB', start: 'Khởi công', end: 'Hoàn thành', capital: 'Tổng vốn (tỷ)', note: 'Ghi chú', srcUrl: 'Link nguồn', benefit: 'Mức hưởng lợi', benefitNote: 'Nhận định' };

const S = { city: 'hn', tab: 'map', layers: new Set(Object.keys(LAYERS)), types: new Set(Object.keys(TYPES)), statuses: new Set(Object.keys(STATUS)),
  groups: new Set(Object.keys(GROUPS)), q: '', lateOnly: false, t1: 1, t2: 3, sel: null, sort: { k: 'end', d: 1 } };
const base = { infra: [], re: [], src: {}, geo: {} };
let overlay = {}, reOverlay = {}, history = [], proposals = [];
let infra = [], re = [], geoOf = {}, dist = {};
let db = null, user = null, canWrite = null, myId = null, liveNote = '';

const $ = id => document.getElementById(id);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pctTxt = v => typeof v === 'number' ? C.fmtNum(v) + '%' : '—';
const safeUrl = u => /^https:\/\//.test(u || '') ? u : '';
const unv = (p, f) => (p.chk || []).includes(f) && ((overlay[p.id] || reOverlay[p.id] || {})[f] == null) ? '<span class="unv" title="Giá trị nền chưa xác minh từ nguồn">•</span>' : '';
const todayYm = () => { const d = new Date(); return d.getFullYear() * 12 + d.getMonth(); };

/* ---------- data ---------- */
function geomFor(p) {
  const g = base.geo[p.city], lines = [], points = [];
  if (p.osm) { const set = new Set(p.osm); g.roads.concat(g.rails).forEach(r => { if (set.has(r.n)) lines.push(r.c); }); }
  if (p.path) lines.push(p.path);
  if (p.pt) points.push(p.pt);
  let stations = null;
  if (p.type === 'duong_sat_do_thi' && p.osm && lines.length) {
    stations = g.stations.filter(s => lines.some(l => C.distToLine(s.p, l) < 0.25)).map(s => s.p);
    if (!stations.length) stations = null;
  }
  return { lines, points, stations };
}
function recompute() {
  infra = C.applyOverlay(base.infra, overlay);
  re = C.applyOverlay(base.re, reOverlay);
  dist = {};
  re.forEach(r => {
    dist[r.id] = infra.filter(p => p.city === r.city).map(p => ({ id: p.id, d: C.reDistance(r, geoOf[p.id]) }))
      .filter(x => x.d < 10).sort((a, b) => a.d - b.d);
  });
}
const byId = id => infra.find(p => p.id === id);
const reById = id => re.find(r => r.id === id);
const visInfra = (city = S.city) => C.filterInfra(infra, { city, layers: [...S.layers], types: [...S.types], statuses: [...S.statuses], q: S.q, lateOnly: S.lateOnly });
const visRe = (city = S.city) => re.filter(r => (city === 'all' || r.city === city) && S.groups.has(r.group));
const linksOfRe = r => (dist[r.id] || []).map(x => ({ ...x, tier: C.linkTier(x.d, S.t1, S.t2) })).filter(x => x.tier);
const linksOfInfra = p => re.filter(r => r.city === p.city).map(r => { const x = (dist[r.id] || []).find(y => y.id === p.id); return x ? { id: r.id, d: x.d, tier: C.linkTier(x.d, S.t1, S.t2) } : null; })
  .filter(x => x && x.tier).sort((a, b) => a.d - b.d);

/* ---------- map ----------
   MapLibre GL + a Protomaps (OpenStreetMap) vector basemap cut to each city and served as the artifact's own files
   (tiles/, assets/fonts.json, assets/sprites): the artifact cannot load tiles from other hosts.
   Project data is [lat, lng]; MapLibre wants [lng, lat]. */
const CITY_BOX = { hn: [[105.25, 20.53], [106.06, 21.42]], hcm: [[106.3, 10.3], [107.62, 11.55]] };
const NIGHT = { // dashboard palette over Protomaps' dark flavour
  background: '#081624', earth: '#0f253b', water: '#16507f', ocean_label: '#3d6a96',
  park_a: '#0f2a30', park_b: '#11302f', wood_a: '#0f2930', wood_b: '#0f2930', scrub_a: '#0f2832', scrub_b: '#0f2832', zoo: '#0f2a30',
  industrial: '#112539', hospital: '#13263a', school: '#13263a', military: '#112539', pedestrian: '#112539', sand: '#13283a', beach: '#13283a', glacier: '#13283a',
  aerodrome: '#122a40', runway: '#1d3a57', buildings: '#1a3550', pier: '#1b3550',
  highway: '#3a6890', highway_casing_early: '#0b1d2f', highway_casing_late: '#0b1d2f', major: '#2e5577', major_casing_early: '#0b1d2f', major_casing_late: '#0b1d2f',
  link: '#2e5577', link_casing: '#0b1d2f', minor_a: '#22405d', minor_b: '#22405d', minor_casing: '#0b1d2f', minor_service: '#162d45', minor_service_casing: '#0b1d2f', other: '#152b42',
  bridges_highway: '#3a6890', bridges_major: '#2e5577', bridges_link: '#2e5577', bridges_minor: '#22405d', bridges_other: '#152b42',
  bridges_highway_casing: '#0b1d2f', bridges_major_casing: '#0b1d2f', bridges_link_casing: '#0b1d2f', bridges_minor_casing: '#0b1d2f', bridges_other_casing: '#0b1d2f',
  tunnel_highway: '#1c3550', tunnel_major: '#1a3149', tunnel_link: '#1a3149', tunnel_minor: '#152b42', tunnel_other: '#132840',
  tunnel_highway_casing: '#0b1d2f', tunnel_major_casing: '#0b1d2f', tunnel_link_casing: '#0b1d2f', tunnel_minor_casing: '#0b1d2f', tunnel_other_casing: '#0b1d2f',
  railway: '#35506c', boundaries: '#3a5a7a',
  roads_label_minor: '#58738f', roads_label_minor_halo: '#0e2236', roads_label_major: '#7f9bb8', roads_label_major_halo: '#0e2236',
  city_label: '#c9dbec', city_label_halo: '#081624', subplace_label: '#7f9bb8', subplace_label_halo: '#081624',
  state_label: '#4f6c88', state_label_halo: '#081624', country_label: '#6f8aa5', address_label: '#4f6c88', address_label_halo: '#0e2236'
};
const ll = p => [p[1], p[0]];
const asset = f => new URL(f, location.href).href;
const tilesUrl = city => asset('tiles/' + city + '.pmtiles');
let map = null, mapReady = false, popup = null;

/** The artifact serves no binary tile files, so each city's .pmtiles comes as base64 text slices (tools/pack-tiles.ps1),
    fetched in parallel, decoded once and kept in memory; only the city on screen is loaded. */
const b64bytes = s => { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(s); const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
let tileIndex = null;
function pmSource(city) {
  let whole = null;
  async function load() {
    tileIndex = tileIndex || fetch(asset('tiles/tiles.json')).then(r => { if (!r.ok) throw new Error('tiles.json ' + r.status); return r.json(); });
    const m = (await tileIndex)[city], got = new Array(m.parts).fill(0), total = m.bytes * 4 / 3;
    const show = () => mapMsg('Đang tải bản đồ nền ' + CITY[city] + '… ' + Math.min(99, Math.round(got.reduce((a, b) => a + b, 0) / total * 100)) + '%');
    show();
    const parts = await Promise.all(got.map(async (_, i) => {
      const r = await fetch(asset('tiles/' + city + '-' + i + '.txt'));
      if (!r.ok) throw new Error('tiles ' + r.status);
      if (!r.body) return b64bytes(await r.text());
      const rd = r.body.getReader(), dec = new TextDecoder(); let txt = '';
      for (;;) { const { done, value } = await rd.read(); if (done) break; got[i] += value.length; txt += dec.decode(value, { stream: true }); show(); }
      return b64bytes(txt + dec.decode());
    }));
    const out = new Uint8Array(m.bytes); let at = 0; parts.forEach(p => { out.set(p, at); at += p.length; });
    return out.buffer;
  }
  return {
    getKey: () => tilesUrl(city),
    async getBytes(o, n) { whole = whole || load(); const b = await whole; return { data: b.slice(o, o + n) }; }
  };
}
/** Glyphs come from one JSON bundle (assets/fonts.json) through the glyphs:// protocol; a missing range is drawn locally by MapLibre. */
let fontBundle = null;
async function glyphs(params) {
  fontBundle = fontBundle || fetch(asset('assets/fonts.json')).then(r => r.json());
  const m = params.url.match(/^glyphs:\/\/([^/]+)\/(\d+-\d+)\.pbf/), key = decodeURIComponent(m[1]).split(',')[0].toLowerCase().replace(/ /g, '-') + '/' + m[2];
  const b = (await fontBundle)[key];
  if (!b) throw new Error('no glyphs ' + key);
  return { data: b64bytes(b).buffer };
}
function mapMsg(t) { const m = $('map-msg'); if (!m) return; m.textContent = t || ''; m.hidden = !t; }

function baseStyle(city) {
  const flavor = Object.assign({}, basemaps.namedFlavor('dark'), NIGHT);
  return {
    version: 8, glyphs: 'glyphs://{fontstack}/{range}.pbf', sprite: asset('assets/sprites/dark'),
    sources: { protomaps: { type: 'vector', url: 'pmtiles://' + tilesUrl(city), attribution: '<a href="https://www.openstreetmap.org/copyright">© OpenStreetMap</a> · <a href="https://protomaps.com">Protomaps</a>' } },
    layers: basemaps.layers('protomaps', flavor, { lang: 'vi' }).filter(l => !/^pois/.test(l.id))
  };
}
function initMap() {
  const protocol = new pmtiles.Protocol();
  maplibregl.addProtocol('pmtiles', protocol.tile);
  maplibregl.addProtocol('glyphs', glyphs);
  Object.keys(CITY).forEach(c => protocol.add(new pmtiles.PMTiles(pmSource(c))));
  map = new maplibregl.Map({
    container: 'map', style: baseStyle(S.city), bounds: CITY_BOX[S.city], fitBoundsOptions: { padding: 10 },
    minZoom: 7.5, maxZoom: 17, dragRotate: false, pitchWithRotate: false, attributionControl: { compact: false }
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 140, unit: 'metric' }), 'bottom-left');
  popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'tip', offset: 12, maxWidth: '300px' });
  map.on('style.load', () => { addOverlay(); mapReady = true; drawMap(); });
  map.once('idle', () => mapMsg(''));
  map.on('error', e => { if (/tiles|pmtiles/.test(String(e.error && e.error.message))) mapMsg('Không tải được bản đồ nền (' + e.error.message + ').'); });
  const HIT = ['infra-hit', 'infra-pt', 're-pt', 're-fill'];
  const pick = pt => { const f = map.queryRenderedFeatures(pt, { layers: HIT }); return f.find(x => x.layer.id !== 're-fill' && x.layer.id !== 're-pt') || f.find(x => x.layer.id === 're-pt') || f[0]; };
  map.on('mousemove', e => {
    if (!mapReady) return;
    const f = pick(e.point);
    map.getCanvas().style.cursor = f ? 'pointer' : '';
    if (!f) { popup.remove(); return; }
    const p = f.properties.k === 're' ? reById(f.properties.id) : byId(f.properties.id);
    if (!p) return;
    popup.setLngLat(e.lngLat).setHTML(f.properties.k === 're' ? tipRe(p) : tipInfra(p)).addTo(map);
  });
  map.on('mouseout', () => popup.remove());
  map.on('click', e => {
    const f = mapReady && pick(e.point);
    if (f) return select(f.properties.k === 're' ? 're' : 'infra', f.properties.id);
    if (S.sel) { S.sel = null; closeDrawer(); drawMap(); drawSide(); }
  });
}
function drawBase() {
  if (!map) return;
  mapReady = false; popup && popup.remove();
  map.setStyle(baseStyle(S.city), { diff: false });
  map.fitBounds(CITY_BOX[S.city], { padding: 10, duration: 0 });
}

const EMPTY = { type: 'FeatureCollection', features: [] };
const circle = (pt, km, n = 72) => { const k = Math.cos(pt[0] * Math.PI / 180), r = []; for (let i = 0; i <= n; i++) { const a = i / n * 2 * Math.PI; r.push([pt[1] + km / (111.32 * k) * Math.cos(a), pt[0] + km / 110.574 * Math.sin(a)]); } return r; };
const W = (base, z1) => ['interpolate', ['linear'], ['zoom'], 9, ['*', base, 0.75], 13, base, 16, ['*', base, z1]];
function addOverlay() {
  const g = base.geo[S.city], before = (map.getStyle().layers.find(l => l.type === 'symbol') || {}).id;
  const src = id => map.addSource(id, { type: 'geojson', data: EMPTY });
  ['re', 're-pt', 'infra', 'infra-pt', 'sel'].forEach(src);
  // dim everything outside the city boundary, then draw the boundary itself
  map.addSource('mask', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: [[[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]].concat(g.boundary.map(r => r.map(ll))) } } });
  map.addLayer({ id: 'mask', type: 'fill', source: 'mask', paint: { 'fill-color': '#050f1a', 'fill-opacity': 0.6 } }, before);
  map.addLayer({ id: 'bound', type: 'line', source: 'mask', paint: { 'line-color': '#4a7aa8', 'line-width': 1.4, 'line-opacity': 0.9 } }, before);
  map.addLayer({ id: 're-fill', type: 'fill', source: 're', paint: { 'fill-color': ['get', 'c'], 'fill-opacity': ['get', 'fo'] } }, before);
  map.addLayer({ id: 're-line', type: 'line', source: 're', paint: { 'line-color': ['get', 'c'], 'line-width': ['get', 'w'], 'line-opacity': ['get', 'o'] } }, before);
  const line = (id, filter, extra = {}) => map.addLayer({ id, type: 'line', source: 'infra', filter, layout: { 'line-cap': 'round', 'line-join': 'round' },
    paint: Object.assign({ 'line-color': ['get', 'c'], 'line-width': W(['get', 'w'], 2), 'line-opacity': ['get', 'o'] }, extra) });
  line('infra-glow', ['==', ['get', 'glow'], 1], { 'line-width': W(['+', ['get', 'w'], 9], 1.6), 'line-blur': 7, 'line-opacity': 0.38 });
  line('infra-solid', ['==', ['get', 'dash'], 0]);
  line('infra-dash', ['==', ['get', 'dash'], 1], { 'line-dasharray': [2.2, 1.6] });
  line('infra-dot', ['==', ['get', 'dash'], 2], { 'line-dasharray': [0.1, 2.2] });
  line('infra-hit', ['has', 'id'], { 'line-width': 16, 'line-opacity': 0 });
  [[3, 3], [0.5, 3]].forEach((d, i) => map.addLayer({ id: 'sel' + i, type: 'line', source: 'sel', filter: ['==', ['get', 'd'], i], paint: { 'line-color': '#ffffff', 'line-width': 1.2, 'line-opacity': 0.85, 'line-dasharray': d } }));
  map.addLayer({ id: 're-pt', type: 'circle', source: 're-pt', paint: { 'circle-radius': ['get', 'r'], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#081624', 'circle-stroke-width': 1.5, 'circle-opacity': ['get', 'o'], 'circle-stroke-opacity': ['get', 'o'] } });
  map.addLayer({ id: 'infra-pt', type: 'circle', source: 'infra-pt', paint: { 'circle-radius': ['get', 'r'], 'circle-color': ['get', 'c'], 'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5, 'circle-opacity': ['get', 'o'], 'circle-stroke-opacity': ['get', 'o'] } });
  map.addLayer({ id: 'infra-name', type: 'symbol', source: 'infra', minzoom: 11.5, filter: ['==', ['get', 'o'], 1],
    layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'symbol-spacing': 420, 'text-max-angle': 30 },
    paint: { 'text-color': ['get', 'c'], 'text-halo-color': '#081624', 'text-halo-width': 1.6 } });
  map.addLayer({ id: 're-name', type: 'symbol', source: 're-pt', minzoom: 11, filter: ['==', ['get', 'o'], 1],
    layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 12, 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-max-width': 9 },
    paint: { 'text-color': '#ffffff', 'text-halo-color': '#081624', 'text-halo-width': 1.6 } });
}
function tipInfra(p) {
  return '<b>' + esc(p.name) + '</b><span class="m">' + esc(TYPES[p.type][0]) + ' · ' + esc(STATUS[p.status]) + '</span><br>' +
    'Thi công: <b style="display:inline">' + pctTxt(p.pBuild) + '</b> · Hoàn thành: ' + esc(C.fmtYm(p.end)) + '<br>Tổng vốn: ' + esc(C.fmtCap(p.capital)) +
    (C.isLate(p) ? '<br><span style="color:#c0164f">Chậm ' + C.delayMonths(p) + ' tháng so với mốc ban đầu</span>' : '');
}
function tipRe(r) {
  const l = linksOfRe(r);
  return '<b>' + esc(r.name) + '</b><span class="m">' + esc(GROUPS[r.group][0]) + ' · ' + esc(RESTATUS[r.status] || '') + '</span><br>' +
    (r.areaHa ? 'Quy mô: ' + C.fmtNum(r.areaHa) + ' ha<br>' : '') + 'Hạ tầng liên kết: ' + l.filter(x => x.tier === 'direct').length + ' trực tiếp, ' + l.filter(x => x.tier === 'indirect').length + ' gián tiếp';
}
function drawMap() {
  if (!map || !mapReady) return;
  const vis = visInfra(), sel = S.sel;
  const hiInfra = new Set(), hiRe = new Set();
  if (sel && sel.kind === 'infra') { hiInfra.add(sel.id); const p = byId(sel.id); if (p) linksOfInfra(p).forEach(x => hiRe.add(x.id)); }
  if (sel && sel.kind === 're') { hiRe.add(sel.id); const r = reById(sel.id); if (r) linksOfRe(r).forEach(x => hiInfra.add(x.id)); }
  const fc = features => ({ type: 'FeatureCollection', features });
  const F = (geometry, properties) => ({ type: 'Feature', geometry, properties });
  const reF = [], rePt = [];
  visRe().forEach(r => {
    const c = GROUPS[r.group][1], hi = hiRe.has(r.id), dim = sel && !hi, base = { k: 're', id: r.id, c, name: r.name };
    reF.push(F({ type: 'Polygon', coordinates: [circle(r.pt, Math.max(0.25, C.reRadius(r)))] }, Object.assign({ fo: dim ? 0.04 : 0.16, w: hi ? 2.5 : 1.2, o: dim ? 0.3 : 0.9 }, base)));
    rePt.push(F({ type: 'Point', coordinates: ll(r.pt) }, Object.assign({ r: hi ? 6 : 4, o: dim ? 0.35 : 1 }, base)));
  });
  const inF = [], inPt = [];
  vis.forEach(p => {
    const g = geoOf[p.id], hi = hiInfra.has(p.id), dim = sel && !hi, c = TYPES[p.type][1], big = p.layer === 'trong_diem';
    const props = { k: 'infra', id: p.id, c, name: p.name, w: (big ? 3.5 : 2.2) + (hi ? 2.5 : 0), o: dim ? 0.18 : p.status === 'hoan_thanh' ? 0.6 : 1,
      dash: p.status === 'chu_truong' ? 1 : p.status === 'quy_hoach' ? 2 : 0, glow: p.status === 'thi_cong' && !dim ? 1 : 0 };
    if (g.lines.length) inF.push(F({ type: 'MultiLineString', coordinates: g.lines.map(l => l.map(ll)) }, props));
    g.points.forEach(pt => inPt.push(F({ type: 'Point', coordinates: ll(pt) }, Object.assign({}, props, { r: big ? (hi ? 10 : 7) : (hi ? 7 : 4.5) }))));
  });
  const selF = [];
  if (sel && sel.kind === 're') { const r = reById(sel.id); if (r) [S.t1, S.t2].forEach((t, i) => selF.push(F({ type: 'LineString', coordinates: circle(r.pt, t + C.reRadius(r)) }, { d: i }))); }
  map.getSource('re').setData(fc(reF)); map.getSource('re-pt').setData(fc(rePt));
  map.getSource('infra').setData(fc(inF)); map.getSource('infra-pt').setData(fc(inPt)); map.getSource('sel').setData(fc(selF));
}
function focusOn(kind, id) {
  if (!map) return;
  if (kind === 're') { const r = reById(id); if (r) map.flyTo({ center: ll(r.pt), zoom: Math.max(map.getZoom(), 13), duration: 700 }); return; }
  const g = geoOf[id]; const pts = g.lines.flat().concat(g.points).map(ll);
  if (!pts.length) return;
  const b = pts.reduce((b, p) => b.extend(p), new maplibregl.LngLatBounds(pts[0], pts[0]));
  map.fitBounds(b, { padding: 60, maxZoom: 14, duration: 700 });
}

/* ---------- filters rail + side list ---------- */
function buildRail() {
  const ck = (grp, k, label, sw) => '<label class="chk"><input type="checkbox" data-g="' + grp + '" value="' + k + '" checked>' + sw + esc(label) + '</label>';
  const hd = (t, grp) => '<h3 class="hd">' + t + (grp ? '<span class="all"><button type="button" data-all="' + grp + '" data-on="1" title="Chọn tất cả">Tất cả</button><button type="button" data-all="' + grp + '" data-on="" title="Bỏ chọn tất cả">Bỏ hết</button></span>' : '') + '</h3>';
  $('rail').innerHTML =
    '<input type="search" id="q" placeholder="Tìm dự án…" aria-label="Tìm dự án">' +
    '<h3>Layer</h3>' + Object.entries(LAYERS).map(([k, v]) => ck('layers', k, v, '')).join('') +
    hd('Loại hạ tầng', 'types') + Object.entries(TYPES).map(([k, v]) => ck('types', k, v[0], '<span class="sw" style="background:' + v[1] + '"></span>')).join('') +
    '<h3>Trạng thái</h3>' + Object.entries(STATUS).map(([k, v]) => ck('statuses', k, v, '')).join('') +
    '<label class="chk"><input type="checkbox" id="late"> Chỉ dự án chậm &gt; 12 tháng</label>' +
    '<div class="legend-dash"><i></i>đang thi công · <i style="border-top-style:dashed"></i>chủ trương · <i style="border-top-style:dotted"></i>quy hoạch</div>' +
    hd('Chủ đầu tư BĐS', 'groups') + Object.entries(GROUPS).map(([k, v]) => ck('groups', k, v[0], '<span class="sw ring" style="border-color:' + v[1] + '"></span>')).join('') +
    '<h3>Ngưỡng liên kết BĐS ↔ hạ tầng</h3><div class="rng"><span>Trực tiếp ≤</span><b id="t1v"></b><input type="range" id="t1" min="0.5" max="3" step="0.5" aria-label="Ngưỡng trực tiếp (km)"><span></span><span>Gián tiếp ≤</span><b id="t2v"></b><input type="range" id="t2" min="1" max="8" step="0.5" aria-label="Ngưỡng gián tiếp (km)"></div>' +
    '<p class="legend-dash">Khoảng cách tính từ mép dự án BĐS (quy đổi theo diện tích) đến tuyến, hoặc đến ga gần nhất với metro đã có ga trên OSM.</p>';
  $('t1').value = S.t1; $('t2').value = S.t2; $('t1v').textContent = S.t1 + ' km'; $('t2v').textContent = S.t2 + ' km';
  $('rail').addEventListener('click', e => {
    const b = e.target.closest('[data-all]'); if (!b) return;
    const g = b.dataset.all, on = !!b.dataset.on;
    $('rail').querySelectorAll('input[data-g="' + g + '"]').forEach(i => { i.checked = on; S[g][on ? 'add' : 'delete'](i.value); });
    renderAll();
  });
  $('rail').addEventListener('change', e => {
    const t = e.target;
    if (t.dataset.g) { S[t.dataset.g][t.checked ? 'add' : 'delete'](t.value); }
    else if (t.id === 'late') S.lateOnly = t.checked;
    renderAll();
  });
  $('rail').addEventListener('input', e => {
    const t = e.target;
    if (t.id === 'q') { S.q = t.value; $('list-q').value = t.value; renderAll(); }
    if (t.id === 't1' || t.id === 't2') {
      S[t.id] = +t.value; if (S.t2 < S.t1) { S.t2 = S.t1; $('t2').value = S.t2; }
      $('t1v').textContent = S.t1 + ' km'; $('t2v').textContent = S.t2 + ' km'; renderAll();
    }
  });
}
function drawSide() {
  const vis = visInfra().sort((a, b) => (a.layer > b.layer ? -1 : a.layer < b.layer ? 1 : 0) || a.type.localeCompare(b.type) || a.name.localeCompare(b.name, 'vi'));
  $('side-h').textContent = vis.length + ' dự án hạ tầng · ' + visRe().length + ' dự án BĐS';
  $('side').innerHTML = vis.map(p => '<button class="mini' + (S.sel && S.sel.id === p.id ? ' sel' : '') + '" data-id="' + esc(p.id) + '"><span class="t"><span class="dot" style="background:' + TYPES[p.type][1] + '"></span>' + esc(p.name) + '</span>' +
    '<span class="s">' + esc(STATUS[p.status]) + ' · ' + esc(C.fmtYm(p.end)) + (typeof p.pBuild === 'number' ? '<span class="bar"><i style="width:' + p.pBuild + '%"></i></span>' + pctTxt(p.pBuild) : '') + '</span></button>').join('') ||
    '<p class="msg" style="padding:14px">Không có dự án khớp bộ lọc.</p>';
}

/* ---------- KPIs ---------- */
function drawKpis() {
  const vis = visInfra(), cap = vis.reduce((s, p) => s + (typeof p.capital === 'number' ? p.capital : 0), 0);
  const prog = vis.filter(p => p.status === 'thi_cong' && typeof p.pBuild === 'number');
  const avg = prog.length ? prog.reduce((s, p) => s + p.pBuild, 0) / prog.length : null;
  const late = vis.filter(C.isLate).length;
  const direct = visRe().reduce((s, r) => s + linksOfRe(r).filter(x => x.tier === 'direct' && vis.some(p => p.id === x.id)).length, 0);
  const k = (v, l, cls) => '<div class="kpi' + (cls ? ' ' + cls : '') + '"><b>' + v + '</b><span>' + l + '</span></div>';
  $('kpis').innerHTML = k(vis.length, 'dự án hạ tầng') + k(cap ? C.fmtNum(Math.round(cap / 1000)) + '<small>nghìn tỷ</small>' : '—', 'tổng vốn công bố') +
    k(avg == null ? '—' : C.fmtNum(avg) + '%', 'thi công TB (' + prog.length + ' DA đang làm)') + k(late, 'chậm > 12 tháng', late ? 'alert' : '') + k(direct, 'liên kết BĐS trực tiếp');
}

/* ---------- list ---------- */
const COLS = [
  ['name', 'Dự án'], ['layer', 'Layer'], ['type', 'Loại'], ['status', 'Trạng thái'], ['pBuild', '% thi công', 1], ['pDisb', '% giải ngân', 1], ['pGpmb', '% GPMB', 1],
  ['start', 'Khởi công', 1], ['end', 'Hoàn thành', 1], ['delay', 'Trễ (tháng)', 1], ['capital', 'Tổng vốn (tỷ)', 1], ['links', 'BĐS liên kết', 1], ['asOf', 'Số liệu', 1]
];
function sortVal(p, k) {
  if (k === 'delay') return C.delayMonths(p);
  if (k === 'links') return linksOfInfra(p).length;
  if (k === 'asOf') return C.ymNum(p.updatedAt ? p.updatedAt.slice(0, 7) : p.asOf);
  if (k === 'start' || k === 'end') return C.ymNum(p[k]);
  return p[k];
}
function drawList() {
  const vis = visInfra(), { k, d } = S.sort;
  vis.sort((a, b) => { const x = sortVal(a, k), y = sortVal(b, k); if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return (typeof x === 'string' ? x.localeCompare(y, 'vi') : x - y) * d; });
  $('list-h').textContent = 'Danh sách dự án hạ tầng – ' + CITY[S.city] + ' (' + vis.length + ')';
  $('tbl').innerHTML = '<thead><tr>' + COLS.map(([key, l, n]) => '<th data-k="' + key + '"' + (n ? ' class="n"' : '') + '>' + l + (k === key ? (d > 0 ? ' ↑' : ' ↓') : '') + '</th>').join('') + '</tr></thead><tbody>' +
    vis.map(p => {
      const dl = C.delayMonths(p), l = linksOfInfra(p);
      return '<tr data-id="' + esc(p.id) + '"><td><span class="dot" style="display:inline-block;margin-right:6px;background:' + TYPES[p.type][1] + '"></span>' + esc(p.name) + '</td><td>' + esc(LAYERS[p.layer]) + '</td><td>' + esc(TYPES[p.type][0]) + '</td>' +
        '<td><span class="tag st-' + esc(p.status) + '">' + esc(STATUS[p.status]) + '</span></td><td class="n">' + pctTxt(p.pBuild) + '</td><td class="n">' + pctTxt(p.pDisb) + '</td><td class="n">' + pctTxt(p.pGpmb) + '</td>' +
        '<td class="n">' + esc(C.fmtYm(p.start)) + unv(p, 'start') + '</td><td class="n">' + esc(C.fmtYm(p.end)) + unv(p, 'end') + '</td><td class="n' + (C.isLate(p) ? ' late' : '') + '">' + (dl == null ? '—' : dl) + '</td>' +
        '<td class="n">' + (typeof p.capital === 'number' ? C.fmtNum(p.capital) : '—') + unv(p, 'capital') + '</td><td class="n">' + (l.length ? l.filter(x => x.tier === 'direct').length + ' / ' + l.length : '—') + '</td><td class="n">' + esc(C.fmtYm(p.updatedAt ? p.updatedAt.slice(0, 7) : p.asOf)) + '</td></tr>';
    }).join('') + '</tbody>';
  const rs = visRe();
  $('tbl-re').innerHTML = '<thead><tr><th>Dự án BĐS</th><th>Nhóm</th><th>Pháp nhân chủ đầu tư</th><th>Trạng thái</th><th class="n">Quy mô (ha)</th><th>Hạ tầng trực tiếp</th><th class="n">Gián tiếp</th><th>Hưởng lợi (analyst)</th></tr></thead><tbody>' +
    rs.map(r => { const l = linksOfRe(r); return '<tr data-re="' + esc(r.id) + '"><td><span class="dot" style="display:inline-block;margin-right:6px;background:' + GROUPS[r.group][1] + '"></span>' + esc(r.name) + '</td><td>' + esc(GROUPS[r.group][0]) + '</td><td>' + esc(r.entity) + '</td><td>' + esc(RESTATUS[r.status] || '') + '</td><td class="n">' + (r.areaHa ? C.fmtNum(r.areaHa) : '—') + unv(r, 'areaHa') + '</td>' +
      '<td>' + (l.filter(x => x.tier === 'direct').map(x => esc(byId(x.id).name)).join('; ') || '—') + '</td><td class="n">' + l.filter(x => x.tier === 'indirect').length + '</td><td>' + esc(BENEFIT[r.benefit] || 'Chưa đánh giá') + '</td></tr>'; }).join('') + '</tbody>';
  $('foot').textContent = 'Dữ liệu nền chốt 05/12/2026 từ nguồn Nhà nước và VnExpress, Dân trí, Tiền Phong, CafeF; mỗi dự án ghi nguồn trong phần chi tiết. Ô để trống là chưa có số liệu công bố, không ước tính. Tọa độ dự án BĐS và hướng tuyến quy hoạch là gần đúng. Bản đồ nền © OpenStreetMap contributors (ODbL).' + (liveNote ? ' ' + liveNote : '');
}

/* ---------- timeline ---------- */
function drawGantt() {
  const [y0, y1] = $('g-range').value.split('-').map(Number), span = (y1 - y0 + 1) * 12;
  const x = n => Math.max(0, Math.min(100, (n - y0 * 12) / span * 100));
  const grpBy = $('g-group').value, vis = visInfra();
  const groups = grpBy === 'type' ? Object.keys(TYPES) : Object.keys(STATUS);
  const label = k => grpBy === 'type' ? TYPES[k][0] : STATUS[k];
  const yrs = []; const step = span > 200 ? 4 : 2; for (let y = y0; y <= y1; y += step) yrs.push(y);
  const grid = yrs.map(y => '<span class="g-grid" style="left:' + x(y * 12) + '%"></span>').join('') + '<span class="g-today" style="left:' + x(todayYm()) + '%" title="Hôm nay"></span>';
  let html = '<div class="g-axis"><div class="g-name msg">' + vis.length + ' dự án</div><div class="yrs">' + yrs.map(y => '<span style="left:' + x(y * 12) + '%">' + y + '</span>').join('') + '</div></div>';
  groups.forEach(gk => {
    const rows = vis.filter(p => (grpBy === 'type' ? p.type : p.status) === gk).sort((a, b) => ((C.ymNum(a.end) ?? 1e9) - (C.ymNum(b.end) ?? 1e9)) || ((C.ymNum(a.start) ?? 1e9) - (C.ymNum(b.start) ?? 1e9)) || a.name.localeCompare(b.name, 'vi', { numeric: true }));
    if (!rows.length) return;
    html += '<div class="g-grp">' + esc(label(gk)) + ' (' + rows.length + ')</div>';
    rows.forEach(p => {
      const s = C.ymNum(p.start), e = C.ymNum(p.end), eo = C.ymNum(p.endOrig);
      let bar = '';
      if (s != null && e != null) {
        const planEnd = eo != null && eo < e ? eo : e;
        const l = x(s), w = Math.max(0.6, x(planEnd + 1) - l);
        bar += '<div class="g-bar' + (p.status === 'quy_hoach' ? ' dash' : '') + '" style="left:' + l + '%;width:' + w + '%"><i style="width:' + (p.pBuild || 0) + '%"></i></div>';
        if (eo != null && eo < e) bar += '<div class="g-delay" style="left:' + x(eo + 1) + '%;width:' + Math.max(0.4, x(e + 1) - x(eo + 1)) + '%" title="Trễ ' + (e - eo) + ' tháng"></div>';
        bar += '<span class="g-lbl" style="left:calc(' + x(e + 1) + '% + 6px)">' + esc(C.fmtYm(p.end)) + (typeof p.pBuild === 'number' && p.pBuild < 100 ? ' · ' + pctTxt(p.pBuild) : '') + '</span>';
      } else if (e != null) {
        bar += '<span class="g-ms" style="left:' + x(e + 1) + '%" title="Hoàn thành ' + esc(C.fmtYm(p.end)) + '"></span><span class="g-lbl" style="left:calc(' + x(e + 1) + '% + 10px)">' + esc(C.fmtYm(p.end)) + (s == null ? ' · chưa có mốc khởi công' : '') + '</span>';
      } else if (s != null) {
        bar += '<span class="g-ms" style="left:' + x(s) + '%;background:#9fb0c3" title="Khởi công ' + esc(C.fmtYm(p.start)) + '"></span><span class="g-lbl" style="left:calc(' + x(s) + '% + 10px)">Khởi công ' + esc(C.fmtYm(p.start)) + ' · chưa có mốc hoàn thành</span>';
      } else bar += '<span class="g-lbl" style="left:4px">Chưa có mốc công bố</span>';
      html += '<div class="g-row" data-id="' + esc(p.id) + '"><div class="g-name" title="' + esc(p.name) + '">' + esc(p.name) + '</div><div class="g-track">' + grid + bar + '</div></div>';
    });
  });
  $('gantt').innerHTML = html;
}

/* ---------- analysis ---------- */
function drawAnalysis() {
  const vis = visInfra();
  $('ana-sub').textContent = CITY[S.city] + ': ' + vis.length + ' dự án hạ tầng, ' + visRe().length + ' dự án BĐS theo bộ lọc hiện tại.';
  const cy = C.completionsByYear(vis), years = []; for (let y = 2024; y <= 2035; y++) years.push(y);
  const max = Math.max(1, ...years.map(y => Object.values(cy[y] || {}).reduce((a, b) => a + b, 0)));
  $('ch-year').innerHTML = '<div class="cols">' + years.map(y => { const t = cy[y] || {}, tot = Object.values(t).reduce((a, b) => a + b, 0);
    return '<div class="col" title="' + y + ': ' + tot + ' dự án">' + Object.keys(TYPES).filter(k => t[k]).map(k => '<span class="seg2" style="height:' + (t[k] / max * 100) + '%;background:' + TYPES[k][1] + '" title="' + esc(TYPES[k][0]) + ': ' + t[k] + '"></span>').join('') +
      (tot ? '<span class="v" style="bottom:calc(' + (tot / max * 100) + '% + 2px)">' + tot + '</span>' : '') + '</div>'; }).join('') + '</div><div class="col-x">' + years.map(y => '<span>' + (y % 2 ? '’' + String(y).slice(2) : y) + '</span>').join('') + '</div>' +
    '<div class="g-legend">' + Object.keys(TYPES).filter(k => years.some(y => (cy[y] || {})[k])).map(k => '<span><i style="background:' + TYPES[k][1] + '"></i>' + esc(TYPES[k][0]) + '</span>').join('') + '</div>';
  const both = visInfra('all'), hn = C.capitalBy(both.filter(p => p.city === 'hn'), 'type'), hc = C.capitalBy(both.filter(p => p.city === 'hcm'), 'type');
  const ks = Object.keys(TYPES).filter(k => hn[k] || hc[k]).sort((a, b) => ((hn[b] || 0) + (hc[b] || 0)) - ((hn[a] || 0) + (hc[a] || 0)));
  const mx = Math.max(1, ...ks.map(k => Math.max(hn[k] || 0, hc[k] || 0)));
  $('ch-cap').innerHTML = (ks.map(k => '<div class="hb"><span>' + esc(TYPES[k][0]) + '</span><span class="tr"><i style="width:' + ((hn[k] || 0) / mx * 100) + '%;background:#16406b"></i><i style="width:' + ((hc[k] || 0) / mx * 100) + '%;background:#c0164f"></i></span><span class="num">HN ' + C.fmtNum(hn[k] || 0) + '<br>HCM ' + C.fmtNum(hc[k] || 0) + '</span></div>').join('') || '<p class="msg">Chưa có số vốn công bố trong bộ lọc.</p>') +
    '<div class="g-legend"><span><i style="background:#16406b"></i>Hà Nội</span><span><i style="background:#c0164f"></i>TP.HCM</span></div>';
  const rs = visRe(), cols = vis.filter(p => rs.some(r => linksOfRe(r).some(x => x.id === p.id)));
  $('ch-mx').innerHTML = rs.length && cols.length ? '<table class="mx"><thead><tr><th class="rl">Dự án BĐS</th>' + cols.map(p => '<th class="vt" title="' + esc(p.name) + '">' + esc(p.name.length > 34 ? p.name.slice(0, 33) + '…' : p.name) + '</th>').join('') + '</tr></thead><tbody>' +
    rs.map(r => { const l = linksOfRe(r); return '<tr data-re="' + esc(r.id) + '"><td class="rl" title="' + esc(r.name) + '"><span class="dot" style="display:inline-block;margin-right:6px;background:' + GROUPS[r.group][1] + '"></span>' + esc(r.name) + '</td>' +
      cols.map(p => { const x = l.find(y => y.id === p.id); return x ? '<td class="' + (x.tier === 'direct' ? 'd1' : 'd2') + '" title="' + esc(p.name) + ': ' + C.fmtNum(x.d) + ' km">' + esc((p.end || '').slice(0, 4) || '·') + '</td>' : '<td></td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>'
    : '<p class="msg">Không có cặp liên kết nào trong ngưỡng hiện tại.</p>';
}

/* ---------- drawer ---------- */
function select(kind, id, opts = {}) {
  S.sel = { kind, id }; openDrawer(); drawMap(); drawSide();
  if (opts.fly !== false && S.tab === 'map') focusOn(kind, id);
}
function closeDrawer() { $('drawer').classList.remove('on'); $('drawer').setAttribute('aria-hidden', 'true'); }
function srcList(p) {
  const items = (p.src || []).map(k => base.src[k]).filter(Boolean).map(s => '<li><a href="' + esc(safeUrl(s.u)) + '" target="_blank" rel="noopener">' + esc(s.t) + '</a> · ' + (s.d ? esc(s.d.split('-').reverse().join('/')) : 'chưa rõ ngày') + (s.k === 'nn' ? ' · <b>nguồn Nhà nước</b>' : '') + '</li>');
  if (safeUrl(p.srcUrl)) items.push('<li><a href="' + esc(p.srcUrl) + '" target="_blank" rel="noopener">Nguồn cập nhật gần nhất</a></li>');
  return items.length ? '<ul class="links" style="padding-left:18px;margin:0">' + items.join('') + '</ul>' : '<p class="msg">Chưa có nguồn đã xác minh cho dự án này.</p>';
}
function pctRow(label, v) { return '<div class="pct"><span>' + label + '</span><span class="bar"><i style="width:' + (typeof v === 'number' ? v : 0) + '%"></i></span><span class="n">' + pctTxt(v) + '</span></div>'; }
function histFor(id) { return history.filter(h => h.pid === id); }
function sparkline(id, p) {
  const pts = histFor(id).filter(h => (h.changes || []).some(c => c.f === 'pBuild')).map(h => ({ t: Date.parse(h.at), v: +h.changes.find(c => c.f === 'pBuild').to })).filter(o => !isNaN(o.t) && !isNaN(o.v)).sort((a, b) => a.t - b.t);
  const b0 = base.infra.find(x => x.id === id);
  if (b0 && typeof b0.pBuild === 'number' && b0.asOf) pts.unshift({ t: Date.parse(b0.asOf + '-15'), v: b0.pBuild });
  if (pts.length < 2) return '<p class="msg">Lịch sử % thi công sẽ hiện ở đây sau lần cập nhật tiếp theo.</p>';
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t || t0 + 1, W = 400, H = 60;
  const d = pts.map((o, i) => (i ? 'L' : 'M') + ((o.t - t0) / Math.max(1, t1 - t0) * (W - 10) + 5).toFixed(1) + ' ' + (H - 5 - o.v / 100 * (H - 10)).toFixed(1)).join(' ');
  return '<svg class="spark" viewBox="0 0 ' + W + ' ' + H + '" preserveAspectRatio="none" role="img" aria-label="Lịch sử % thi công"><path d="' + d + '" fill="none" stroke="#16406b" stroke-width="2"/></svg>';
}
function histHtml(id) {
  const hs = histFor(id).slice(0, 12);
  if (!hs.length) return '<p class="msg">Chưa có thay đổi nào kể từ dữ liệu nền.</p>';
  return hs.map(h => '<div class="hist">' + esc(new Date(h.at).toLocaleString('vi-VN')) + ' · <span data-uid="' + esc(h.by) + '">…</span>' + (h.via === 'proposal' ? ' (duyệt đề xuất)' : '') + '<br>' +
    (h.changes || []).map(c => esc(FIELD[c.f] || c.f) + ': ' + esc(c.from ?? '—') + ' → <b>' + esc(c.to) + '</b>').join('; ') + '</div>').join('');
}
async function fillNames(root) {
  const els = [...root.querySelectorAll('[data-uid]')]; if (!els.length) return;
  const ids = [...new Set(els.map(e => e.dataset.uid).filter(Boolean))];
  let ps = {}; try { if (user && ids.length) ps = await user.profiles(ids) || {}; } catch (e) { ps = {}; }
  els.forEach(e => { const p = ps[e.dataset.uid]; e.textContent = (p && p.name) || (e.dataset.uid === 'claude' ? 'Claude' : 'Thành viên'); });
}
function editForm(kind, rec) {
  if (!db || canWrite === false) return '';
  const inp = (f, type, extra) => '<label' + (extra || '') + '>' + FIELD[f] + '<input name="' + f + '" type="' + type + '" value="' + esc(rec[f] ?? '') + '"' + (type === 'number' ? ' step="any" min="0"' : '') + '></label>';
  const body = kind === 'infra'
    ? '<label>Trạng thái<select name="status">' + Object.entries(STATUS).map(([k, v]) => '<option value="' + k + '"' + (rec.status === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      inp('pBuild', 'number') + inp('pDisb', 'number') + inp('pGpmb', 'number') + inp('start', 'month') + inp('end', 'month') + inp('capital', 'number') + inp('srcUrl', 'url', ' class="w"') +
      '<label class="w">Ghi chú<textarea name="note" rows="3">' + esc(rec.note || '') + '</textarea></label>'
    : '<label class="w">Mức hưởng lợi<select name="benefit"><option value="">Chưa đánh giá</option>' + Object.entries(BENEFIT).map(([k, v]) => '<option value="' + k + '"' + (rec.benefit === k ? ' selected' : '') + '>' + v + '</option>').join('') + '</select></label>' +
      '<label class="w">Nhận định<textarea name="benefitNote" rows="3">' + esc(rec.benefitNote || '') + '</textarea></label>';
  return '<details><summary class="btn pri" style="display:inline-block;margin-top:16px">' + (kind === 'infra' ? 'Cập nhật số liệu' : 'Đánh giá hưởng lợi') + '</summary>' +
    '<form class="ed" data-kind="' + kind + '" data-id="' + esc(rec.id) + '" style="margin-top:12px">' + body + '<div class="w" style="display:flex;gap:10px;align-items:center"><button class="btn pink" type="submit">Lưu</button><span class="msg" data-msg></span></div></form></details>';
}
function openDrawer() {
  const s = S.sel; if (!s) return;
  const body = $('dr-body');
  if (s.kind === 'infra') {
    const p = byId(s.id); if (!p) return;
    $('dr-tags').innerHTML = '<span class="tag" style="background:' + TYPES[p.type][1] + ';color:#071a2e">' + esc(TYPES[p.type][0]) + '</span> <span class="tag st-' + esc(p.status) + '">' + esc(STATUS[p.status]) + '</span> <span class="tag">' + esc(LAYERS[p.layer]) + ' · ' + CITY[p.city] + '</span>' + ((p.tags || []).map(t => ' <span class="tag">' + esc(t) + '</span>').join(''));
    $('dr-title').textContent = p.name;
    const dl = C.delayMonths(p), links = linksOfInfra(p);
    body.innerHTML =
      '<div class="kv"><div><span>Tổng vốn</span><b>' + esc(C.fmtCap(p.capital)) + '</b>' + unv(p, 'capital') + '</div><div><span>Khởi công</span><b>' + esc(C.fmtYm(p.start)) + '</b>' + unv(p, 'start') + '</div>' +
      '<div><span>Hoàn thành ban đầu</span><b>' + esc(C.fmtYm(p.endOrig)) + '</b>' + unv(p, 'endOrig') + '</div><div><span>Hoàn thành hiện tại</span><b>' + esc(C.fmtYm(p.end)) + '</b>' + unv(p, 'end') + '</div>' +
      '<div><span>Trễ so với ban đầu</span><b class="' + (C.isLate(p) ? 'late' : '') + '">' + (dl == null ? '—' : dl + ' tháng') + '</b></div><div><span>Số liệu tại</span><b>' + esc(p.updatedAt ? new Date(p.updatedAt).toLocaleDateString('vi-VN') : C.fmtYm(p.asOf)) + '</b></div>' +
      (p.investor ? '<div style="grid-column:1/-1"><span>Chủ đầu tư / cơ quan</span><b>' + esc(p.investor) + '</b></div>' : '') + (p.scope ? '<div style="grid-column:1/-1"><span>Quy mô</span><b>' + esc(p.scope) + '</b>' + unv(p, 'scope') + '</div>' : '') + '</div>' +
      '<h4>Tiến độ</h4>' + pctRow('Khối lượng thi công', p.pBuild) + pctRow('Giải ngân', p.pDisb) + pctRow('GPMB', p.pGpmb) + sparkline(p.id, p) +
      (p.note ? '<h4>Ghi chú</h4><div class="note">' + esc(p.note) + '</div>' : '') +
      '<h4>BĐS trên trục (' + links.length + ')</h4>' + (links.map(x => { const r = reById(x.id); return '<div class="linkrow" data-re="' + esc(r.id) + '"><span class="dot" style="background:' + GROUPS[r.group][1] + '"></span>' + esc(r.name) + '<span class="d">' + (x.tier === 'direct' ? '<b>trực tiếp</b>' : 'gián tiếp') + ' · ' + C.fmtNum(x.d) + ' km</span></div>'; }).join('') || '<p class="msg">Không có dự án BĐS theo dõi trong ' + S.t2 + ' km.</p>') +
      '<h4>Nguồn</h4>' + srcList(p) + ((p.chk || []).length ? '<p class="msg"><span class="unv">•</span> Giá trị nền chưa xác minh từ nguồn: ' + p.chk.map(f => esc(FIELD[f] || { endOrig: 'Hoàn thành ban đầu', scope: 'Quy mô' }[f] || f)).join(', ') + '.</p>' : '') + (p.approx ? '<p class="msg">Hướng tuyến / vị trí vẽ gần đúng.</p>' : '') +
      '<h4>Lịch sử cập nhật</h4>' + histHtml(p.id) + editForm('infra', p);
  } else {
    const r = reById(s.id); if (!r) return;
    $('dr-tags').innerHTML = '<span class="tag" style="background:' + GROUPS[r.group][1] + ';color:#071a2e">' + esc(GROUPS[r.group][0]) + '</span> <span class="tag">' + esc(RESTATUS[r.status] || '') + '</span> <span class="tag">' + CITY[r.city] + '</span>';
    $('dr-title').textContent = r.name;
    const links = linksOfRe(r);
    body.innerHTML = '<div class="kv"><div style="grid-column:1/-1"><span>Pháp nhân chủ đầu tư</span><b>' + esc(r.entity) + '</b>' + unv(r, 'entity') + '</div><div style="grid-column:1/-1"><span>Quan hệ với tập đoàn</span><b>' + esc(r.rel) + '</b></div>' +
      '<div><span>Quy mô</span><b>' + (r.areaHa ? C.fmtNum(r.areaHa) + ' ha' : '—') + '</b>' + unv(r, 'areaHa') + '</div><div><span>Loại hình</span><b>' + esc(r.type) + '</b></div>' +
      '<div><span>Mức hưởng lợi</span><b>' + esc(BENEFIT[r.benefit] || 'Chưa đánh giá') + '</b></div></div>' + (r.benefitNote ? '<div class="note" style="margin-top:10px">' + esc(r.benefitNote) + '</div>' : '') +
      (r.note ? '<h4>Ghi chú</h4><div class="note">' + esc(r.note) + '</div>' : '') +
      '<h4>Hạ tầng liên kết (' + links.length + ')</h4>' + (links.map(x => { const p = byId(x.id); return '<div class="linkrow" data-id="' + esc(p.id) + '"><span class="dot" style="background:' + TYPES[p.type][1] + '"></span>' + esc(p.name) + '<span class="d">' + (x.tier === 'direct' ? '<b>trực tiếp</b>' : 'gián tiếp') + ' · ' + C.fmtNum(x.d) + ' km · HT ' + esc(C.fmtYm(p.end)) + '</span></div>'; }).join('') || '<p class="msg">Không có hạ tầng trong ' + S.t2 + ' km.</p>') +
      '<h4>Nguồn</h4>' + srcList(r) + '<p class="msg">Tọa độ là điểm đại diện gần đúng; khoảng cách quy đổi theo diện tích.</p><h4>Lịch sử cập nhật</h4>' + histHtml(r.id) + editForm('re', r);
  }
  $('drawer').classList.add('on'); $('drawer').setAttribute('aria-hidden', 'false');
  fillNames(body);
}

/* ---------- saving + queue ---------- */
async function save(kind, id, vals, via) {
  const rec = kind === 'infra' ? byId(id) : reById(id), ov = kind === 'infra' ? overlay : reOverlay;
  const changes = C.diffFields(rec, vals);
  if (!changes.length) return 'Không có thay đổi.';
  const at = new Date().toISOString();
  // Only changed fields enter the overlay, so untouched baseline values keep their "unverified" flag; null = cleared.
  const doc = Object.assign({}, ov[id] || {}, { updatedAt: at, updatedBy: myId || '' });
  changes.forEach(c => { doc[c.f] = c.to === undefined ? null : c.to; });
  await db.doc((kind === 'infra' ? 'updates/' : 'reupdates/') + id).set(doc);
  await db.collection('history').add({ pid: id, kind, changes, by: myId || '', at, via: via || 'form' });
  return 'Đã lưu ' + changes.length + ' thay đổi.';
}
/** Form/proposal values → {field: value|null}; throws with the field label when a value is invalid. */
function cleanAll(entries) {
  const vals = {};
  entries.forEach(([k, v]) => {
    if (!C.EDITABLE.includes(k)) return;
    const c = C.cleanValue(k, v);
    if (c === undefined) throw { code: 'bad_value', field: FIELD[k] || k };
    vals[k] = c;
  });
  return vals;
}
const readForm = form => cleanAll([...new FormData(form).entries()]);
function drawQueue() {
  const pend = proposals.filter(p => p.state === 'pending');
  $('qtab').hidden = !db; $('qn').textContent = pend.length;
  $('queue').innerHTML = pend.length ? pend.map(pr => {
    const rec = pr.kind === 're' ? reById(pr.pid) : byId(pr.pid);
    const ch = Object.entries(pr.changes || {}).map(([f, v]) => '<tr><td>' + esc(FIELD[f] || f) + '</td><td>' + esc(rec ? rec[f] ?? '—' : '—') + '</td><td><b>' + esc(v) + '</b></td></tr>').join('');
    return '<div class="card" style="margin-bottom:12px"><h3>' + esc(rec ? rec.name : pr.pid) + '</h3><p>' + esc(pr.summary || '') + ' · đề xuất ' + esc(pr.at ? new Date(pr.at).toLocaleDateString('vi-VN') : '') + '</p>' +
      '<table><thead><tr><th>Trường</th><th>Hiện tại</th><th>Đề xuất</th></tr></thead><tbody>' + ch + '</tbody></table>' +
      (safeUrl(pr.srcUrl) ? '<p style="margin-top:8px"><a href="' + esc(pr.srcUrl) + '" target="_blank" rel="noopener">' + esc(pr.srcTitle || pr.srcUrl) + '</a></p>' : '') +
      (canWrite === false ? '' : '<div style="display:flex;gap:8px;margin-top:10px"><button class="btn pink" data-ok="' + esc(pr.id) + '">Duyệt</button><button class="btn" data-no="' + esc(pr.id) + '">Bỏ</button><span class="msg" data-qmsg="' + esc(pr.id) + '"></span></div>') + '</div>';
  }).join('') : '<p class="msg">Không có đề xuất nào đang chờ.</p>';
}
const deciding = new Set();
async function decide(id, ok) {
  if (deciding.has(id)) return;
  const pr = proposals.find(p => p.id === id), m = document.querySelector('[data-qmsg="' + CSS.escape(id) + '"]');
  if (!pr) return;
  deciding.add(id);
  document.querySelectorAll('[data-ok="' + CSS.escape(id) + '"],[data-no="' + CSS.escape(id) + '"]').forEach(b => { b.disabled = true; });
  try {
    if (ok) {
      const entries = Object.entries(pr.changes || {}).filter(([, v]) => v !== null && v !== '');
      if (pr.srcUrl && pr.kind !== 're') entries.push(['srcUrl', pr.srcUrl]);
      await save(pr.kind || 'infra', pr.pid, cleanAll(entries), 'proposal');
    }
    await db.doc('proposals/' + id).update({ state: ok ? 'approved' : 'rejected', decidedBy: myId || '', decidedAt: new Date().toISOString() });
  } catch (e) {
    if (m) m.textContent = e.code === 'bad_value' ? 'Giá trị đề xuất không hợp lệ ở trường ' + e.field + '; hãy bấm Bỏ.' : 'Không lưu được (' + (e.code || 'lỗi') + ').';
    if (e.code === 'invalid_argument') canWrite = false;
    document.querySelectorAll('[data-ok="' + CSS.escape(id) + '"],[data-no="' + CSS.escape(id) + '"]').forEach(b => { b.disabled = false; });
  } finally { deciding.delete(id); }
}

/* ---------- live data ---------- */
async function connect() {
  if (!(window.claude && window.claude.use)) { liveNote = 'Đang xem bản tĩnh: chưa kết nối dữ liệu cập nhật.'; renderAll(); return; }
  try { user = await window.claude.use('user'); } catch (e) { user = null; }
  try { db = await window.claude.use('db'); } catch (e) { db = null; }
  if (user) { try { myId = await user.id(); } catch (e) { myId = null; } try { canWrite = await user.can('data.write'); } catch (e) { canWrite = null; } }
  if (!db) { liveNote = 'Chưa kết nối được dữ liệu cập nhật (cần đăng nhập).'; renderAll(); return; }
  const timer = setTimeout(() => { liveNote = 'Dữ liệu cập nhật chưa phản hồi; đang hiển thị dữ liệu nền.'; drawList(); }, 10000);
  const done = snap => { if (!snap.metadata.fromCache) { clearTimeout(timer); liveNote = ''; } };
  const fail = e => { clearTimeout(timer); liveNote = 'Mất kết nối dữ liệu cập nhật (' + (e && e.code || 'lỗi') + ').'; drawList(); };
  const toMap = snap => Object.fromEntries(snap.docs.map(d => [d.id, d.data()]));
  db.collection('updates').onSnapshot(snap => { done(snap); overlay = toMap(snap); recompute(); renderAll(); }, fail);
  db.collection('reupdates').onSnapshot(snap => { done(snap); reOverlay = toMap(snap); recompute(); renderAll(); }, fail);
  db.collection('history').orderBy('at', 'desc').limit(800).onSnapshot(snap => { done(snap); history = snap.docs.map(d => d.data()); if (S.sel && !editing()) openDrawer(); }, fail);
  db.collection('proposals').orderBy('at', 'desc').limit(300).onSnapshot(snap => { done(snap); proposals = snap.docs.map(d => Object.assign({ id: d.id }, d.data())); drawQueue(); }, fail);
  drawQueue();
}

/* ---------- render + events ---------- */
function renderAll() {
  drawKpis(); drawSide(); drawMap();
  if (S.tab === 'list') drawList(); if (S.tab === 'time') drawGantt(); if (S.tab === 'ana') drawAnalysis(); if (S.tab === 'queue') drawQueue();
  if (S.sel && $('drawer').classList.contains('on') && !editing()) openDrawer();
}
/** True while the user has the drawer's edit form open or focused, so live refreshes must not rebuild it. */
function editing() {
  const d = $('drawer');
  return !!(d.querySelector('details[open] form') || (document.activeElement && document.activeElement.closest('#drawer form')));
}
function setTab(t, push) {
  S.tab = t;
  document.querySelectorAll('nav.tabs [role=tab]').forEach(b => b.setAttribute('aria-selected', String(b.dataset.v === t)));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('on', v.id === 'v-' + t));
  if (t === 'map' && map) setTimeout(() => map.resize(), 0);
  renderAll();
  if (push) { try { history_replace(t); } catch (e) { /* hash not available */ } }
}
function history_replace(t) { if (location.hash.slice(1) !== t) location.hash = t; }
function setCity(c) {
  S.city = c; S.sel = null; closeDrawer();
  $('c-hn').setAttribute('aria-pressed', String(c === 'hn')); $('c-hcm').setAttribute('aria-pressed', String(c === 'hcm'));
  drawBase(); renderAll();
}
function bind() {
  $('c-hn').onclick = () => setCity('hn'); $('c-hcm').onclick = () => setCity('hcm');
  document.querySelectorAll('nav.tabs [role=tab]').forEach(b => b.onclick = () => setTab(b.dataset.v, true));
  window.addEventListener('hashchange', () => { const t = location.hash.slice(1); if (['map', 'list', 'time', 'ana', 'queue'].includes(t) && t !== S.tab) setTab(t); });
  $('dr-x').onclick = () => { S.sel = null; closeDrawer(); drawMap(); drawSide(); };
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && S.sel) $('dr-x').onclick(); });
  document.body.addEventListener('click', e => {
    const t = e.target.closest('[data-id],[data-re],th[data-k],[data-ok],[data-no]');
    if (!t || t.closest('form')) return;
    if (t.dataset.ok) return decide(t.dataset.ok, true);
    if (t.dataset.no) return decide(t.dataset.no, false);
    if (t.dataset.k) { S.sort = { k: t.dataset.k, d: S.sort.k === t.dataset.k ? -S.sort.d : 1 }; drawList(); return; }
    if (t.dataset.re) return select('re', t.dataset.re);
    if (t.dataset.id && byId(t.dataset.id)) return select('infra', t.dataset.id);
  });
  $('drawer').addEventListener('submit', async e => {
    e.preventDefault();
    const f = e.target, m = f.querySelector('[data-msg]'), btn = f.querySelector('button[type=submit]');
    btn.disabled = true; m.textContent = 'Đang lưu…';
    try { m.textContent = await save(f.dataset.kind, f.dataset.id, readForm(f)); }
    catch (err) { m.textContent = err && err.code === 'bad_value' ? 'Giá trị không hợp lệ: ' + err.field + '.' : err && err.code === 'invalid_argument' ? 'Bạn chưa có quyền chỉnh sửa trang này.' : err && err.code === 'quota_exceeded' ? 'Kho dữ liệu đã đầy, cần dọn lịch sử cũ.' : 'Không lưu được, thử lại sau.'; if (err && err.code === 'invalid_argument') canWrite = false; }
    btn.disabled = false;
  });
  $('list-q').addEventListener('input', e => { S.q = e.target.value; const q = $('q'); if (q) q.value = S.q; renderAll(); });
  $('g-range').onchange = drawGantt; $('g-group').onchange = drawGantt;
  $('copy-json').onclick = async () => {
    try { await navigator.clipboard.writeText(JSON.stringify({ exportedAt: new Date().toISOString(), infra, re, sources: base.src }, null, 1)); $('copy-msg').textContent = 'Đã copy ' + (infra.length + re.length) + ' bản ghi.'; }
    catch (e) { $('copy-msg').textContent = 'Trình duyệt chặn clipboard.'; }
  };
}

async function load() {
  const files = ['data/infra.json', 'data/re.json', 'data/sources.json', 'data/geo-hn.json', 'data/geo-hcm.json'];
  let n = 0;
  const get = async f => { const r = await fetch(f); if (!r.ok) throw new Error(f + ' ' + r.status); const j = await r.json(); $('loading').textContent = 'Đang tải dữ liệu… ' + (++n) + '/' + files.length; return j; };
  try {
    const [i, r, s, gh, gc] = await Promise.all(files.map(get));
    Object.assign(base, { infra: i, re: r, src: s, geo: { hn: gh, hcm: gc } });
  } catch (e) { $('loading').textContent = 'Không tải được dữ liệu (' + e.message + ').'; return; }
  base.infra.forEach(p => { geoOf[p.id] = geomFor(p); });
  recompute(); buildRail(); bind();
  if (window.maplibregl && window.pmtiles && window.basemaps) initMap(); else $('map').innerHTML = '<p class="msg" style="padding:20px">Không tải được thư viện bản đồ.</p>';
  $('loading').remove();
  const h = location.hash.slice(1);
  setTab(['map', 'list', 'time', 'ana', 'queue'].includes(h) ? h : 'map');
  connect();
}
load();
}
