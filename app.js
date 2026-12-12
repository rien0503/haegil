{
const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);
const DEMO = Q.has('demo');
// ?at=lat,lng&date=YYYY-MM-DD&time=HH:MM&name=..  opens a given place/time; &shot hides the UI (report screenshots)
const SHOT = Q.has('shot');
const AT = (() => { const a = (Q.get('at') || '').split(',').map(Number); return a.length === 2 && a.every(isFinite) ? { lat: a[0], lng: a[1], name: Q.get('name') || '선택한 지점' } : null; })();
if (SHOT) document.documentElement.classList.add('shot');
const STYLE = 'https://tiles.openfreemap.org/styles/liberty';
const DEFAULT = { lng: 126.9779, lat: 37.5663, name: '서울시청' };

let saved = null;
try { saved = JSON.parse(localStorage.getItem('haegil.loc')); } catch (e) {}

const state = {
  loc: AT || saved || DEFAULT,
  day: startOfDay(new Date()),
  minutes: minutesOf(new Date()),
  times: null,
  buildings: [],
  weather: null,
  wxKey: '',
  playing: null,
  followNow: true, // stay on today's date when the app is reopened
};

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function minutesOf(d) { return d.getHours() * 60 + d.getMinutes(); }
function selDate() { const d = new Date(state.day); d.setMinutes(state.minutes); return d; }
// manual HH:MM: Safari can print "24:05" or add 오전/오후 with toLocaleTimeString
const fmt = (d) => d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : '--:--';
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dirName = (az) => ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'][Math.round(az / 22.5) % 16];

function toast(msg, ms = 2500) {
  const t = $('toast'); t.textContent = msg; t.style.display = 'block';
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.display = 'none'), ms);
}

// ---------- colour by sun altitude ----------
// [altitude, r, g, b, alpha] for the multiply overlay
const TINT = [
  [90, 255, 255, 255, 0], [12, 255, 248, 235, 0], [6, 255, 214, 150, 0.2], [2, 255, 172, 70, 0.42],
  [-1, 250, 130, 80, 0.45], [-4, 150, 110, 200, 0.45], [-5, 70, 100, 230, 0.52],
  [-8, 35, 55, 160, 0.62], [-12, 18, 26, 90, 0.72], [-90, 10, 14, 50, 0.78],
];
function tintFor(alt, cloud) {
  let i = 0; while (i < TINT.length - 2 && alt < TINT[i + 1][0]) i++;
  const a = TINT[i], b = TINT[i + 1], f = (a[0] - alt) / (a[0] - b[0]);
  let [r, g, bl, al] = [1, 2, 3, 4].map((k) => a[k] + (b[k] - a[k]) * Math.max(0, Math.min(1, f)));
  if (cloud != null) { // overcast washes colour toward grey
    const c = Math.min(1, cloud / 100) * 0.75;
    const grey = alt > -6 ? 175 : 60;
    r += (grey - r) * c; g += (grey - g) * c; bl += (grey + 10 - bl) * c;
    if (alt > 6) al = Math.max(al, 0.18 * c);
  }
  return [r, g, bl, al];
}
const rgba = ([r, g, b, a]) => `rgba(${r | 0},${g | 0},${b | 0},${a.toFixed(3)})`;
const PHASE = {
  day: { label: '낮', bg: '#cfe3ff', fg: '#13203f' },
  golden: { label: '골든아워', bg: '#ffb23e', fg: '#2b1600' },
  blue: { label: '블루아워', bg: '#5b82ff', fg: '#fff' },
  night: { label: '밤', bg: '#262b52', fg: '#cfd4ff' },
};
const TRACK = { day: '#9cc4ee', golden: '#ffb23e', blue: '#4a6fe8', night: '#1b2048' };

// ---------- map ----------
const demoStyle = () => {
  const c = state.loc, feats = [];
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    if ((i * 7 + j * 3) % 4 === 0) continue;
    const x = c.lng + i * 0.0009, y = c.lat + j * 0.0007, w = 0.00045, h = 0.0003;
    feats.push({ type: 'Feature', properties: { render_height: 8 + ((i * 31 + j * 17) % 9 + 9) % 9 * 9, render_min_height: 0 },
      geometry: { type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]] } });
  }
  return { version: 8, glyphs: 'https://demotiles.maplibre.org/font/{fontstack}/{range}.pbf',
    sources: { demo: { type: 'geojson', data: { type: 'FeatureCollection', features: feats } } },
    layers: [{ id: 'bg', type: 'background', paint: { 'background-color': '#ece7de' } },
      { id: 'bld-2d', type: 'fill', source: 'demo', paint: { 'fill-color': '#ddd' } }] };
};

const map = new maplibregl.Map({
  container: 'map', style: DEMO ? demoStyle() : STYLE,
  center: [state.loc.lng, state.loc.lat], zoom: 16.2, pitch: 55, bearing: -20,
  maxPitch: 75, attributionControl: false, localIdeographFontFamily: '"Apple SD Gothic Neo","Noto Sans KR",sans-serif',
});
map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showZoom: false }), 'top-right');
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');

const pinEl = document.createElement('div'); pinEl.className = 'pin';
const pin = new maplibregl.Marker({ element: pinEl, draggable: true }).setLngLat([state.loc.lng, state.loc.lat]).addTo(map);
pin.on('dragend', () => { const p = pin.getLngLat(); setLoc({ lng: p.lng, lat: p.lat, name: '선택한 지점' }, false); });

let bldSource = null, bldLayerArgs = null;
map.on('load', () => {
  const layers = map.getStyle().layers;
  const firstSymbol = (layers.find((l) => l.type === 'symbol') || {}).id;
  // swap the style's own buildings for ours
  let src = null;
  for (const l of layers) {
    if (l['source-layer'] === 'building' || l.id === 'bld-2d') { src = { source: l.source, sourceLayer: l['source-layer'] }; map.removeLayer(l.id); }
  }
  bldSource = src || { source: 'openmaptiles', sourceLayer: 'building' };
  map.addSource('shadows', { type: 'geojson', data: empty() });
  map.addSource('sun', { type: 'geojson', data: empty() });
  map.addSource('sun-text', { type: 'geojson', data: empty() }); // separate: a font failure must not hide the lines
  map.addLayer({ id: 'shadows', type: 'fill', source: 'shadows', paint: { 'fill-color': '#2a2346', 'fill-opacity': ['get', 'o'], 'fill-antialias': false } }, firstSymbol);
  bldLayerArgs = { id: 'bld-3d', type: 'fill-extrusion', source: bldSource.source, minzoom: 13,
    paint: {
      'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#efe9df', 60, '#e2dcd4', 200, '#d4d0cf'],
      'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
      'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
      'fill-extrusion-opacity': 0.94,
    } };
  if (bldSource.sourceLayer) bldLayerArgs['source-layer'] = bldSource.sourceLayer;
  map.addLayer(bldLayerArgs, firstSymbol);
  map.addSource('cone', { type: 'geojson', data: empty() });
  map.addLayer({ id: 'cone', type: 'fill', source: 'cone', paint: { 'fill-color': '#ffd23e', 'fill-opacity': 0.22 } }, firstSymbol);
  map.addLayer({ id: 'sun-lines', type: 'line', source: 'sun', filter: ['==', ['geometry-type'], 'LineString'],
    layout: { 'line-cap': 'round' },
    paint: { 'line-color': ['get', 'c'], 'line-width': ['get', 'w'], 'line-dasharray': [2, 1.5], 'line-opacity': ['get', 'o'] } });
  map.addLayer({ id: 'sun-dots', type: 'circle', source: 'sun', filter: ['==', ['get', 'k'], 'hour'],
    paint: { 'circle-radius': 4, 'circle-color': '#fff36b', 'circle-stroke-color': '#7a5a00', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'sun-ball', type: 'circle', source: 'sun', filter: ['==', ['get', 'k'], 'ball'],
    paint: { 'circle-radius': 13, 'circle-color': ['get', 'c'], 'circle-stroke-color': '#fff', 'circle-stroke-width': 3, 'circle-blur': 0.1 } });
  map.addLayer({ id: 'sun-labels', type: 'symbol', source: 'sun-text',
    layout: { 'text-field': ['get', 't'], 'text-size': ['get', 's'], 'text-font': DEMO ? ['Open Sans Semibold'] : ['Noto Sans Bold'],
      'text-offset': [0, 1.2], 'text-allow-overlap': true },
    paint: { 'text-color': '#fff', 'text-halo-color': 'rgba(20,20,40,.85)', 'text-halo-width': 1.6 } });
  map.on('idle', collectBuildings);
  map.on('moveend', () => { collectBuildings(); drawSun(); });
  map.on('zoomend', drawSun);
  layoutPadding();
  update();
});
function layoutPadding() {
  if (SHOT) { map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 }); drawSun(); return; }
  const top = $('top').getBoundingClientRect().bottom, bottom = innerHeight - $('sheet').getBoundingClientRect().top;
  for (const c of ['top-right', 'top-left']) document.querySelector(`.maplibregl-ctrl-${c}`).style.top = `${top}px`;
  map.setPadding({ top: top + 10, bottom: bottom + 10, left: 0, right: 0 });
  drawSun();
}
addEventListener('resize', () => setTimeout(layoutPadding, 100));
map.on('error', (e) => { if (!DEMO && /style|tiles/i.test(String(e.error && e.error.message))) toast('지도를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.'); });

const empty = () => ({ type: 'FeatureCollection', features: [] });

// ---------- buildings & shadows ----------
let collectTimer = null;
function collectBuildings() {
  clearTimeout(collectTimer);
  collectTimer = setTimeout(() => {
    if (!bldSource || map.getZoom() < 14) { state.buildings = []; drawShadows(); return; }
    const opts = bldSource.sourceLayer ? { sourceLayer: bldSource.sourceLayer } : {};
    const b = map.getBounds(), padX = (b.getEast() - b.getWest()) * 0.6, padY = (b.getNorth() - b.getSouth()) * 0.6;
    const W = b.getWest() - padX, E = b.getEast() + padX, S = b.getSouth() - padY, N = b.getNorth() + padY;
    const seen = new Set(), out = [];
    for (const f of map.querySourceFeatures(bldSource.source, opts)) {
      const h = f.properties.render_height ?? 8, mh = f.properties.render_min_height ?? 0;
      const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : [];
      for (const p of polys) {
        const ring = p[0]; if (!ring || ring.length < 3) continue;
        const [x, y] = ring[0]; if (x < W || x > E || y < S || y > N) continue;
        const key = `${x.toFixed(6)},${y.toFixed(6)},${h}`; if (seen.has(key)) continue;
        seen.add(key); out.push({ ring, h, mh });
        if (out.length > 6000) break;
      }
    }
    state.buildings = out;
    drawShadows();
  }, 120);
}

function drawShadows() {
  const src = map.getSource && map.getSource('shadows'); if (!src) return;
  const p = Sun.position(selDate(), state.loc.lat, state.loc.lng);
  const feats = [];
  if (p.altitude > 0.5) {
    const o = Math.min(0.42, 0.12 + p.altitude / 40) * (1 - Math.min(0.8, (cloudAt() ?? 0) / 125));
    for (const b of state.buildings) {
      const s = Sun.shadow(b.ring, b.h, b.mh, p.azimuth, p.altitude, 700);
      if (s) feats.push({ type: 'Feature', properties: { o }, geometry: { type: 'Polygon', coordinates: [s] } });
    }
  }
  src.setData({ type: 'FeatureCollection', features: feats });
}

// ---------- sun lines ----------
function drawSun() {
  const src = map.getSource && map.getSource('sun'); if (!src) return;
  const { lng, lat } = state.loc, t = state.times;
  const mpp = 156543.03 * Math.cos(lat * Math.PI / 180) / 2 ** map.getZoom();
  const pad = map.getPadding(), visH = innerHeight - pad.top - pad.bottom;
  const r = mpp * Math.min(innerWidth, visH) * 0.4, L = r * 1.5;
  const F = [];
  const line = (az, c, w, o, label) => {
    const end = Sun.destination(lng, lat, az, L);
    F.push({ type: 'Feature', properties: { c, w, o }, geometry: { type: 'LineString', coordinates: [[lng, lat], end] } });
    if (label) F.push({ type: 'Feature', properties: { t: label, s: 13 }, geometry: { type: 'Point', coordinates: end } });
  };
  if (t && t.sunrise) line(Sun.position(t.sunrise, lat, lng).azimuth, '#ffb23e', 4, 0.95, `일출 ${fmt(t.sunrise)}`);
  if (t && t.sunset) line(Sun.position(t.sunset, lat, lng).azimuth, '#ff6a3d', 4, 0.95, `일몰 ${fmt(t.sunset)}`);
  // hourly sun path while above the horizon
  for (let h = 0; h < 24; h++) {
    const d = new Date(state.day); d.setHours(h);
    const p = Sun.position(d, lat, lng);
    if (p.altitude <= 0) continue;
    const pt = Sun.destination(lng, lat, p.azimuth, r * (0.45 + 0.55 * Math.cos(p.altitude * Math.PI / 180)));
    F.push({ type: 'Feature', properties: { k: 'hour', t: `${h}시`, s: 11 }, geometry: { type: 'Point', coordinates: pt } });
  }
  const p = Sun.position(selDate(), lat, lng);
  const up = p.altitude > 0;
  line(p.azimuth, up ? '#fff36b' : '#8f94b8', up ? 5 : 3, up ? 1 : 0.6);
  const ball = Sun.destination(lng, lat, p.azimuth, up ? r * (0.45 + 0.55 * Math.cos(p.altitude * Math.PI / 180)) : r * 1.05);
  F.push({ type: 'Feature', properties: { k: 'ball', c: up ? '#ffd23e' : '#6a6f94' }, geometry: { type: 'Point', coordinates: ball } });
  src.setData({ type: 'FeatureCollection', features: F.filter((f) => !f.properties.t || f.properties.k) });
  map.getSource('sun-text').setData({ type: 'FeatureCollection', features: F.filter((f) => f.properties.t) });
}

// ---------- weather ----------
function cloudAt() {
  const w = state.weather; if (!w) return null;
  const k = `${ymd(state.day)}T${String(Math.floor(state.minutes / 60)).padStart(2, '0')}:00`;
  const i = w.hourly.time.indexOf(k); return i < 0 ? null : w.hourly.cloud_cover[i];
}
async function loadWeather() {
  const key = `${state.loc.lat.toFixed(2)},${state.loc.lng.toFixed(2)},${ymd(state.day)}`;
  if (key === state.wxKey) return; state.wxKey = key; state.weather = null; renderWeather('불러오는 중…');
  const diff = Math.round((state.day - startOfDay(new Date())) / 86400000);
  if (diff > 15 || diff < -60) { renderWeather('이 날짜는 구름 예보가 없어요 (오늘부터 15일 뒤까지 가능).'); return; }
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${state.loc.lat.toFixed(4)}&longitude=${state.loc.lng.toFixed(4)}`
    + `&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high,precipitation_probability&timezone=auto`
    + `&start_date=${ymd(state.day)}&end_date=${ymd(state.day)}`;
  try {
    const r = await fetch(u); if (!r.ok) throw new Error(r.status);
    const j = await r.json(); if (key !== state.wxKey) return;
    state.weather = j; renderWeather(); update(true);
  } catch (e) { if (key === state.wxKey) renderWeather('날씨를 불러오지 못했어요.'); }
}
function renderWeather(msg) {
  $('wxDay').textContent = state.day.toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
  const w = state.weather, box = $('wx');
  if (!w) { box.innerHTML = ''; $('wxNote').textContent = msg || ''; return; }
  const h = w.hourly, selH = Math.floor(state.minutes / 60);
  box.innerHTML = h.cloud_cover.map((v, i) => `<div class="${i === selH ? 'sel' : ''}" style="height:${Math.max(3, v)}%" title="${i}시 ${v}%"></div>`).join('');
  const t = state.times, sh = t && t.sunset ? t.sunset.getHours() : 18;
  const lo = h.cloud_cover_low[sh], mid = h.cloud_cover_mid[sh], hi = h.cloud_cover_high[sh], tot = h.cloud_cover[sh], rain = h.precipitation_probability?.[sh];
  let v = '보통';
  if (lo > 70 || tot > 90 || rain > 60) v = '낮음 (하늘이 막힘)';
  else if (lo < 35 && mid + hi >= 25 && mid + hi <= 140) v = '높음 (높은 구름이 물들 가능성)';
  else if (tot < 15) v = '맑음 (깨끗한 해넘이, 노을 색은 약할 수 있음)';
  $('wxNote').innerHTML = `일몰 무렵(${sh}시) 구름 ${tot}% · 낮은 ${lo}% · 중간 ${mid}% · 높은 ${hi}%${rain != null ? ` · 강수 ${rain}%` : ''}<br>노을 기대: <b>${esc(v)}</b> <span>(구름 예보로 낸 대략적인 추정)</span>`;
}
function renderLinks() {
  const { lat, lng } = state.loc;
  const L = [
    ['기상청 날씨누리', 'https://www.weather.go.kr/w/index.do'],
    ['Windy 구름 지도', `https://www.windy.com/-Clouds-clouds?clouds,${lat.toFixed(3)},${lng.toFixed(3)},11`],
    ['Sunsethue 노을 예보', 'https://sunsethue.com/'],
    ['Ventusky 구름', `https://www.ventusky.com/?p=${lat.toFixed(3)};${lng.toFixed(3)};9&l=clouds-total`],
  ];
  $('links').innerHTML = L.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)} ↗</a>`).join('');
}

// ---------- UI update ----------
let raf = 0;
function update(skipWx) {
  cancelAnimationFrame(raf);
  raf = requestAnimationFrame(() => {
    const { lat, lng } = state.loc;
    const dayKey = `${ymd(state.day)},${lat},${lng}`;
    if (update.key !== dayKey) { update.key = dayKey; state.times = Sun.times(state.day, lat, lng); renderSummary(); paintTrack(); renderLinks(); }
    if (!skipWx) loadWeather();
    const d = selDate(), p = Sun.position(d, lat, lng), ph = Sun.phase(p.altitude), P = PHASE[ph];
    $('clock').textContent = fmt(d);
    $('peek').textContent = `${fmt(d)} · ${P.label}  ⌃`;
    $('phase').textContent = P.label; $('phase').style.background = P.bg; $('phase').style.color = P.fg;
    const shadowX = p.altitude > 0.5 ? `그림자 길이 = 높이 × ${(1 / Math.tan(p.altitude * Math.PI / 180)).toFixed(1)}` : '그림자 없음 (해가 지평선 아래)';
    $('pos').textContent = `해 고도 ${p.altitude.toFixed(1)}° · 방위 ${Math.round(p.azimuth)}° (${dirName(p.azimuth)}) · ${shadowX}`;
    $('slider').value = state.minutes;
    if ($('date').value !== ymd(state.day)) $('date').value = ymd(state.day);
    $('tint').style.backgroundColor = rgba(tintFor(p.altitude, cloudAt()));
    if (map.getLayer && map.getLayer('bld-3d')) {
      const up = Math.max(0, p.altitude);
      const [r, g, b] = tintFor(p.altitude, null);
      map.setLight({ anchor: 'map', position: [1.5, p.azimuth, Math.min(88, Math.max(10, 90 - up))], color: `rgb(${r | 0},${g | 0},${b | 0})`, intensity: p.altitude > 0 ? 0.55 : 0.2 });
    }
    drawShadows(); drawSun(); if (cmp.on) compassHud();
    if (state.weather) renderWeather();
  });
}

function renderSummary() {
  const t = state.times, { lat, lng } = state.loc;
  $('tRise').textContent = fmt(t.sunrise); $('tSet').textContent = fmt(t.sunset);
  $('aRise').textContent = t.sunrise ? `${Math.round(Sun.position(t.sunrise, lat, lng).azimuth)}°` : '';
  $('aSet').textContent = t.sunset ? `${Math.round(Sun.position(t.sunset, lat, lng).azimuth)}°` : '';
  const chip = (cls, n, a, b) => a && b ? `<button class="chip ${cls}" data-t="${a.getTime()}">${n} ${fmt(a)}–${fmt(b)}</button>` : '';
  $('chips').innerHTML = chip('b', '아침 블루', t.blueMorningStart, t.goldenMorningStart) + chip('g', '아침 골든', t.goldenMorningStart, t.goldenMorningEnd)
    + chip('g', '저녁 골든', t.goldenEveningStart, t.goldenEveningEnd) + chip('b', '저녁 블루', t.goldenEveningEnd, t.blueEveningEnd);
  renderNext();
}
function renderNext() {
  const t = state.times; if (!t) return;
  const now = new Date();
  if (ymd(state.day) !== ymd(now)) { $('next').textContent = ''; return; }
  const ev = [['아침 블루아워', t.blueMorningStart], ['일출', t.sunrise], ['저녁 골든아워', t.goldenEveningStart], ['일몰', t.sunset], ['블루아워 끝', t.blueEveningEnd]]
    .filter(([, d]) => d && d > now).sort((a, b) => a[1] - b[1])[0];
  if (!ev) { $('next').textContent = '오늘 일정 끝'; return; }
  const m = Math.round((ev[1] - now) / 60000);
  $('next').textContent = `${ev[0]}까지 ${m >= 60 ? `${Math.floor(m / 60)}시간 ` : ''}${m % 60}분`;
}
function paintTrack() {
  const stops = [];
  for (let m = 0; m <= 1440; m += 10) {
    const d = new Date(state.day); d.setMinutes(m);
    const ph = Sun.phase(Sun.position(d, state.loc.lat, state.loc.lng).altitude);
    stops.push(`${TRACK[ph]} ${(m / 14.4).toFixed(2)}%`);
  }
  $('slider').style.background = `linear-gradient(90deg,${stops.join(',')})`;
}

function setLoc(loc, fly = true) {
  state.loc = loc;
  if (!SHOT && !AT) { try { localStorage.setItem('haegil.loc', JSON.stringify(loc)); } catch (e) {} }
  pin.setLngLat([loc.lng, loc.lat]);
  if (fly) map.flyTo({ center: [loc.lng, loc.lat], zoom: Math.max(map.getZoom(), 16), essential: true });
  update();
}

// ---------- controls ----------
$('slider').addEventListener('input', (e) => { state.minutes = +e.target.value; update(true); });
const onDate = (e) => { if (!e.target.value || e.target.value === ymd(state.day)) return; const [y, m, d] = e.target.value.split('-').map(Number); state.day = new Date(y, m - 1, d); state.followNow = false; update(); };
// iOS fires input while the wheel spins and change when it closes
$('date').addEventListener('input', onDate);
$('date').addEventListener('change', onDate);
const shiftDay = (n) => { const d = new Date(state.day); d.setDate(d.getDate() + n); state.day = startOfDay(d); state.followNow = false; update(); };
$('prev').addEventListener('click', () => shiftDay(-1));
$('nextd').addEventListener('click', () => shiftDay(1));
const goNow = () => { const n = new Date(); state.day = startOfDay(n); state.minutes = minutesOf(n); state.followNow = true; update(); };
$('nowBtn').addEventListener('click', goNow);
$('play').addEventListener('click', () => {
  if (state.playing) { clearInterval(state.playing); state.playing = null; $('play').textContent = '▶'; return; }
  $('play').textContent = '❚❚';
  state.playing = setInterval(() => { state.minutes = (state.minutes + 4) % 1440; update(true); }, 50);
});
$('chips').addEventListener('click', (e) => {
  const b = e.target.closest('[data-t]'); if (!b) return;
  state.minutes = minutesOf(new Date(+b.dataset.t)); update(true);
});
$('grab').addEventListener('click', () => { $('sheet').classList.toggle('open'); layoutPadding(); });

function locate(silent) {
  if (!navigator.geolocation) { if (!silent) toast('이 기기에서는 위치를 쓸 수 없어요.'); return; }
  navigator.geolocation.getCurrentPosition(
    (p) => setLoc({ lng: p.coords.longitude, lat: p.coords.latitude, name: '내 위치' }),
    () => { if (!silent) toast('위치 권한이 필요해요. 설정 > Safari > 위치에서 허용해 주세요.', 4000); },
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
}
$('locate').addEventListener('click', () => locate(false));

// long-press on the map moves the reference point
let lp = null;
map.on('touchstart', (e) => { if (e.originalEvent.touches.length !== 1) return; const ll = e.lngLat; lp = setTimeout(() => { suppressTap = true; setTimeout(() => (suppressTap = false), 900); setLoc({ lng: ll.lng, lat: ll.lat, name: '선택한 지점' }, false); toast('기준점을 옮겼어요'); }, 650); });
['touchend', 'touchmove', 'movestart'].forEach((ev) => map.on(ev, () => clearTimeout(lp)));
map.on('contextmenu', (e) => setLoc({ lng: e.lngLat.lng, lat: e.lngLat.lat, name: '선택한 지점' }, false));

// place search (Photon / OpenStreetMap)
let sq = null;
$('q').addEventListener('input', () => {
  clearTimeout(sq); const q = $('q').value.trim();
  if (q.length < 2) { $('results').style.display = 'none'; return; }
  sq = setTimeout(async () => {
    try {
      const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=${state.loc.lat}&lon=${state.loc.lng}`);
      const j = await r.json();
      const box = $('results');
      box.innerHTML = j.features.length ? j.features.map((f, i) => {
        const p = f.properties, sub = [p.city, p.county, p.state, p.country].filter(Boolean).join(' · ');
        return `<button data-i="${i}">${esc(p.name || sub)}<small>${esc(sub)}</small></button>`;
      }).join('') : '<div style="padding:10px;color:var(--dim)">결과 없음</div>';
      box.style.display = 'block'; box._f = j.features;
    } catch (e) { toast('검색에 실패했어요.'); }
  }, 350);
});
$('results').addEventListener('click', (e) => {
  const b = e.target.closest('[data-i]'); if (!b) return;
  const f = $('results')._f[+b.dataset.i];
  $('results').style.display = 'none'; $('q').value = f.properties.name || ''; $('q').blur();
  setLoc({ lng: f.geometry.coordinates[0], lat: f.geometry.coordinates[1], name: f.properties.name });
});

if (DEMO) window._map = map;
setInterval(() => { renderNext(); }, 30000);
// iOS freezes home-screen apps in the background; refresh when coming back
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible') return;
  if (state.followNow && ymd(state.day) !== ymd(new Date())) goNow();
  if (typeof prunePlans === 'function') { prunePlans(); if (document.body.classList.contains('drawer')) renderPlans(); }
  renderNext(); map.resize(); map.triggerRepaint();
});
addEventListener('pageshow', (e) => { if (e.persisted) { renderNext(); map.resize(); } });
if (Q.get('date')) { const [y, m, d] = Q.get('date').split('-').map(Number); if (d) { state.day = new Date(y, m - 1, d); state.followNow = false; } }
if (/^\d{1,2}:\d{2}$/.test(Q.get('time') || '')) { const [h, mi] = Q.get('time').split(':').map(Number); state.minutes = h * 60 + mi; }
if (Q.get('zoom')) map.setZoom(+Q.get('zoom'));
if (Q.get('bearing')) map.setBearing(+Q.get('bearing'));
if (Q.get('pitch')) map.setPitch(+Q.get('pitch'));
if (SHOT) { // signal readiness to the report tool once tiles and shadows are drawn
  map.once('load', () => setTimeout(() => map.once('idle', () => setTimeout(() => { window.__ready = true; }, 600)), 400));
}
if (!saved && !DEMO && !AT && !SHOT) locate(true);
if ('serviceWorker' in navigator && !DEMO && !SHOT) navigator.serviceWorker.register('sw.js').catch(() => {});

// ---------- tap the map to hide / show the bottom panel ----------
let suppressTap = false, tapT = null;
function toggleSheet(hide) {
  $('sheet').classList.toggle('hide', hide);
}
map.on('click', () => {
  if (suppressTap) { suppressTap = false; return; }
  if ($('results').style.display === 'block') { $('results').style.display = 'none'; return; }
  if (tapT) { clearTimeout(tapT); tapT = null; return; } // second tap of a double-tap zoom
  tapT = setTimeout(() => { tapT = null; toggleSheet(); }, 280);
});
$('peek').addEventListener('click', () => toggleSheet(false));

// ---------- shooting plans (saved on this device) ----------
const PKEY = 'haegil.plans';
let plans = [];
try { plans = JSON.parse(localStorage.getItem(PKEY)) || []; } catch (e) { plans = []; }
// a plan disappears 48 hours after the midnight that ends its date
const KEEP_MS = 48 * 3600000;
const planExpiry = (pl) => { const [y, m, d] = pl.date.split('-').map(Number); return new Date(y, m - 1, d + 1).getTime() + KEEP_MS; };
const planTime = (pl) => { const [y, m, d] = pl.date.split('-').map(Number), [hh, mm] = pl.time.split(':').map(Number); return new Date(y, m - 1, d, hh, mm).getTime(); };
function prunePlans() {
  const now = Date.now(), keep = plans.filter((pl) => planExpiry(pl) > now);
  if (keep.length !== plans.length) { plans = keep; savePlans(); }
}
const savePlans = () => { try { localStorage.setItem(PKEY, JSON.stringify(plans)); } catch (e) { toast('저장 공간에 쓸 수 없어요.'); } };
const hm = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
const WD = ['일', '월', '화', '수', '목', '금', '토'];

function openDrawer(open) {
  document.body.classList.toggle('drawer', open);
  if (open) {
    prunePlans();
    $('addInfo').textContent = `${state.loc.name || '선택한 지점'} · ${ymd(state.day).replace(/-/g, '.')} ${hm(state.minutes)}`;
    renderPlans();
  }
}
$('menu').addEventListener('click', () => openDrawer(true));
$('dClose').addEventListener('click', () => openDrawer(false));
$('scrim').addEventListener('click', () => openDrawer(false));

function planPhase(pl) {
  const [y, m, d] = pl.date.split('-').map(Number), [hh, mm] = pl.time.split(':').map(Number);
  const ph = Sun.phase(Sun.position(new Date(y, m - 1, d, hh, mm), pl.lat, pl.lng).altitude);
  return PHASE[ph];
}
prunePlans();
setInterval(prunePlans, 3600000);
function renderPlans() {
  const box = $('plans');
  if (!plans.length) {
    box.innerHTML = '<div class="empty">아직 저장한 계획이 없어요.<br>지도에서 장소와 시간을 맞춘 뒤 위의 저장 버튼을 누르세요.</div>';
    return;
  }
  const today = ymd(new Date()), tmr = ymd(new Date(Date.now() + 86400000));
  const sorted = plans.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  const groups = [];
  for (const p of sorted) { const g = groups[groups.length - 1]; if (g && g.date === p.date) g.items.push(p); else groups.push({ date: p.date, items: [p] }); }
  box.innerHTML = groups.map((g) => {
    const [y, m, d] = g.date.split('-').map(Number), dt = new Date(y, m - 1, d);
    const days = Math.round((dt - startOfDay(new Date())) / 86400000);
    const tag = g.date === today ? '오늘' : g.date === tmr ? '내일' : days > 0 ? `D-${days}` : '';
    const yr = y !== new Date().getFullYear() ? `${y}년 ` : '';
    return `<section class="day${g.date < today ? ' past' : ''}"><h3>${yr}${m}월 ${d}일 (${WD[dt.getDay()]})${tag ? `<em>${tag}</em>` : ''}</h3>`
      + g.items.map((p) => {
        const P = planPhase(p), left = planExpiry(p) - Date.now();
        const gone = planTime(p) < Date.now() ? `<span class="tag" style="background:rgba(255,255,255,.1);color:var(--dim)">${left >= 48 * 3600000 ? `${Math.floor(left / 86400000)}일` : `${Math.max(1, Math.ceil(left / 3600000))}시간`} 뒤 자동 삭제</span>` : '';
        return `<div class="item" data-id="${esc(p.id)}">
          <button class="go"><b>${esc(p.name)}</b><span>${esc(p.time)}</span><span class="tag" style="background:${P.bg};color:${P.fg}">${P.label}</span>${gone}${p.memo ? `<p>${esc(p.memo)}</p>` : ''}</button>
          <button class="ic more" aria-label="메모·수정"><svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg></button>
          <button class="ic del" aria-label="삭제"><svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6"/></svg></button>
        </div>`;
      }).join('') + '</section>';
  }).join('');
}
$('plans').addEventListener('click', (e) => {
  const it = e.target.closest('.item'); if (!it) return;
  const p = plans.find((x) => x.id === it.dataset.id); if (!p) return;
  if (e.target.closest('.del')) {
    const idx = plans.indexOf(p); plans.splice(idx, 1); savePlans(); renderPlans();
    undoToast(`'${p.name}' 삭제됨`, () => { plans.splice(idx, 0, p); savePlans(); renderPlans(); });
  } else if (e.target.closest('.more')) {
    openDlg(p);
  } else {
    const [y, m, d] = p.date.split('-').map(Number), [hh, mm] = p.time.split(':').map(Number);
    state.day = new Date(y, m - 1, d); state.minutes = hh * 60 + mm; state.followNow = false;
    openDrawer(false); toggleSheet(false);
    setLoc({ lng: p.lng, lat: p.lat, name: p.name });
  }
});

function undoToast(msg, undo) {
  const t = $('toast');
  t.innerHTML = `${esc(msg)}<button type="button">되돌리기</button>`;
  t.style.display = 'block';
  t.querySelector('button').onclick = () => { undo(); t.style.display = 'none'; };
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.style.display = 'none'), 5000);
}

let editing = null;
function openDlg(p) {
  editing = p || null;
  $('dlgTitle').textContent = p ? '계획 수정 · 메모' : '계획 저장';
  $('fName').value = p ? p.name : (state.loc.name && state.loc.name !== '선택한 지점' && state.loc.name !== '내 위치' ? state.loc.name : '');
  $('fDate').value = p ? p.date : ymd(state.day);
  $('fTime').value = p ? p.time : hm(state.minutes);
  $('fMemo').value = p ? p.memo || '' : '';
  $('dlg').classList.add('on');
  setTimeout(() => (p ? $('fMemo') : $('fName')).focus(), 50);
}
const closeDlg = () => { $('dlg').classList.remove('on'); editing = null; };
$('addPlan').addEventListener('click', () => openDlg(null));
$('fCancel').addEventListener('click', closeDlg);
$('dlg').addEventListener('click', (e) => { if (e.target === $('dlg')) closeDlg(); });
$('dlgForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const v = { name: $('fName').value.trim() || '이름 없는 장소', date: $('fDate').value, time: $('fTime').value.slice(0, 5), memo: $('fMemo').value.trim() };
  if (!v.date || !v.time) return;
  if (editing) Object.assign(editing, v);
  else plans.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), lng: state.loc.lng, lat: state.loc.lat, ...v });
  const was = !!editing;
  savePlans(); closeDlg(); renderPlans();
  toast(was ? '수정했어요' : '계획에 저장했어요', 1500);
});

// ---------- compass (phone heading) ----------
// iOS gives webkitCompassHeading; we assume magnetic north and correct by an offset.
// "해에 맞추기" lets the user point the phone at the real sun once to fix any error.
const OKEY = 'haegil.compassOffset';
const cmp = { on: false, heading: null, raw: null, pending: false, gotAny: false };
const defaultOffset = () => (state.loc.lat > 33 && state.loc.lat < 39.5 && state.loc.lng > 124 && state.loc.lng < 132 ? -8.5 : 0);
const getOffset = () => { try { const v = localStorage.getItem(OKEY); return v == null ? defaultOffset() : +v; } catch (e) { return defaultOffset(); } };
const setOffset = (v) => { try { localStorage.setItem(OKEY, String(v)); } catch (e) {} };
const norm = (a) => ((a % 360) + 360) % 360;
const diff = (a, b) => ((a - b + 540) % 360) - 180; // signed shortest a-b

function onOrient(e) {
  let h = null;
  if (typeof e.webkitCompassHeading === 'number' && !isNaN(e.webkitCompassHeading)) h = e.webkitCompassHeading;
  else if (e.absolute && e.alpha != null) h = 360 - e.alpha;
  if (h == null) return;
  const scr = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
  h = norm(h + scr);
  cmp.gotAny = true;
  cmp.raw = cmp.raw == null ? h : norm(cmp.raw + diff(h, cmp.raw) * 0.25); // smooth
  cmp.heading = norm(cmp.raw + getOffset());
  if (!cmp.pending) { cmp.pending = true; requestAnimationFrame(() => { cmp.pending = false; applyCompass(); }); }
}
function applyCompass() {
  if (!cmp.on || cmp.heading == null) return;
  if (Math.abs(diff(map.getBearing(), cmp.heading)) > 0.7) map.jumpTo({ bearing: cmp.heading });
  const { lng, lat } = state.loc, mpp = 156543.03 * Math.cos(lat * Math.PI / 180) / 2 ** map.getZoom();
  const r = mpp * Math.min(innerWidth, innerHeight) * 0.42, pts = [[lng, lat]];
  for (let a = -22; a <= 22; a += 4) pts.push(Sun.destination(lng, lat, cmp.heading + a, r));
  pts.push([lng, lat]);
  const src = map.getSource('cone'); if (src) src.setData({ type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [pts] } });
  compassHud();
}
function compassHud() {
  if (cmp.heading == null) return;
  const { lat, lng } = state.loc, t = selDate(), p = Sun.position(t, lat, lng);
  const d = diff(p.azimuth, cmp.heading), ad = Math.abs(d);
  $('cTo').textContent = ad <= 2 ? `해(${fmt(t)}) 방향 정면` : `해(${fmt(t)}) 방향까지 ${d > 0 ? '오른쪽' : '왼쪽'} ${Math.round(ad)}°`;
  $('cMe').textContent = `보는 방향 ${Math.round(cmp.heading)}° ${dirName(cmp.heading)} · 해 ${Math.round(p.azimuth)}°`;
  $('chud').classList.toggle('hit', ad <= 2);
}
async function compassOn() {
  try {
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      const r = await DeviceOrientationEvent.requestPermission();
      if (r !== 'granted') { toast('나침반을 쓰려면 방향 접근을 허용해 주세요. 앱을 지웠다 다시 추가하면 다시 물어봐요.', 4500); return; }
    }
  } catch (e) { toast('나침반 권한을 받지 못했어요.'); return; }
  cmp.on = true; cmp.gotAny = false; cmp.raw = null;
  addEventListener('deviceorientation', onOrient, true);
  addEventListener('deviceorientationabsolute', onOrient, true);
  map.touchZoomRotate.disableRotation(); map.dragRotate.disable();
  $('compass').setAttribute('aria-pressed', 'true'); $('chud').classList.add('on'); layoutPadding();
  $('cTo').textContent = '—'; $('cMe').textContent = '방향 읽는 중… 폰을 8자로 한 번 흔들면 정확해져요';
  setTimeout(() => { if (cmp.on && !cmp.gotAny) { toast('이 기기에서는 나침반을 읽을 수 없어요.'); compassOff(); } }, 2500);
}
function compassOff() {
  cmp.on = false; cmp.heading = null;
  removeEventListener('deviceorientation', onOrient, true);
  removeEventListener('deviceorientationabsolute', onOrient, true);
  map.touchZoomRotate.enableRotation(); map.dragRotate.enable();
  $('compass').setAttribute('aria-pressed', 'false'); $('chud').classList.remove('on', 'hit'); layoutPadding();
  const src = map.getSource('cone'); if (src) src.setData(empty());
  map.easeTo({ bearing: -20, duration: 500 });
}
$('compass').addEventListener('click', () => (cmp.on ? compassOff() : compassOn()));
$('cCal').addEventListener('click', () => {
  if (cmp.raw == null) return;
  const now = new Date(), p = Sun.position(now, state.loc.lat, state.loc.lng);
  if (p.altitude < 1) { toast('지금은 해가 떠 있지 않아 맞출 수 없어요. 해가 보일 때 해 쪽으로 폰 위쪽 끝을 향하고 눌러 주세요.', 4500); return; }
  const off = Math.round(diff(p.azimuth, cmp.raw) * 10) / 10;
  setOffset(off); cmp.heading = norm(cmp.raw + off); applyCompass();
  toast(`실제 해 기준으로 나침반을 맞췄어요 (보정 ${off > 0 ? '+' : ''}${off}°)`, 3000);
});

// ---------- import plans from a code (made by the report tool) ----------
// format: HAEGIL1.<base64url(utf-8 JSON [[name, lat, lng, 'YYYY-MM-DD', 'HH:MM', memo], ...])>
function decodePlans(text) {
  const m = String(text).match(/HAEGIL1\.([A-Za-z0-9_-]+)/);
  if (!m) throw new Error('코드를 찾지 못했어요.');
  const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64 + '='.repeat((4 - b64.length % 4) % 4));
  const arr = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
  if (!Array.isArray(arr)) throw new Error('형식이 맞지 않아요.');
  return arr.map((r) => ({ name: String(r[0] || '이름 없는 장소').slice(0, 60), lat: +r[1], lng: +r[2], date: String(r[3]), time: String(r[4]).slice(0, 5), memo: String(r[5] || '').slice(0, 1000) }))
    .filter((p) => isFinite(p.lat) && isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && /^\d{2}:\d{2}$/.test(p.time));
}
let pending = null; // plans waiting for confirmation
const impOpen = (on) => $('imp').classList.toggle('on', on);
$('importBtn').addEventListener('click', () => { $('impText').value = ''; $('impMsg').textContent = ''; $('impOk').textContent = '읽기'; pending = null; impOpen(true); setTimeout(() => $('impText').focus(), 50); });
$('impCancel').addEventListener('click', () => impOpen(false));
$('imp').addEventListener('click', (e) => { if (e.target === $('imp')) impOpen(false); });
$('impText').addEventListener('input', () => { if (pending) { pending = null; $('impOk').textContent = '읽기'; $('impMsg').textContent = ''; } });
$('impFile').addEventListener('change', async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const buf = await f.arrayBuffer();
  let txt = new TextDecoder('utf-8').decode(buf);
  if (txt.includes('�')) { try { txt = new TextDecoder('euc-kr').decode(buf); } catch (err) {} } // Korean Excel CSV
  $('impText').value = txt.replace(/^﻿/, ''); e.target.value = '';
  pending = null; $('impForm').requestSubmit();
});

// how much of `want` shows up in `got` (shared 2-letter pieces), so "남산타워" accepts "남산서울타워" but not "청담동"
function nameMatch(want, got) {
  const norm = (x) => String(x || '').replace(/\s+/g, '').toLowerCase();
  want = norm(want); got = norm(got);
  if (!want || !got) return false;
  if (got.includes(want) || want.includes(got)) return true;
  const grams = (x) => { const g = new Set(); for (let i = 0; i < x.length - 1; i++) g.add(x.slice(i, i + 2)); return g; };
  const a = grams(want), bset = grams(got); let hit = 0; a.forEach((g) => bset.has(g) && hit++);
  return a.size > 0 && hit / a.size >= 0.5;
}
async function geocodeOne(q) {
  const u = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=5&lat=${state.loc.lat}&lon=${state.loc.lng}`;
  for (let k = 0; k < 3; k++) {
    try {
      const r = await fetch(u);
      if (r.ok) {
        const first = q.split(' ')[0];
        const f = (await r.json()).features.find((x) => nameMatch(first, x.properties.name));
        if (!f) return null;
        const p = f.properties;
        return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], found: [p.name, p.district || p.city, p.state].filter(Boolean).join(', ') };
      }
    } catch (e) {}
    await new Promise((ok) => setTimeout(ok, 800 * (k + 1)));
  }
  return null;
}
// "반포한강공원 24-70 삼각대": try the longest leading words that find a matching place.
// Without a separator the leftover words become memo; with one, the written place name is kept.
async function locate1(it) {
  const words = it.place.split(' '), n = Math.min(4, words.length);
  for (let k = n; k >= 1; k--) {
    const g = await geocodeOne(words.slice(0, k).join(' '));
    if (!g) continue;
    if (!it.placeGuess) return { ...g, place: it.place, memo: it.memo };
    return { ...g, place: words.slice(0, k).join(' '), memo: [words.slice(k).join(' '), it.memo].filter(Boolean).join(' ') };
  }
  return null;
}
function whenOf(p) {
  if (p.time || p.lat == null) return p.time;
  const [y, m, d] = p.date.split('-').map(Number), t = Sun.times(new Date(y, m - 1, d), p.lat, p.lng)[p.timeKey];
  return t ? fmt(t) : null;
}
function renderPending(skipped) {
  const ok = pending.filter((p) => p.lat != null && p.time);
  $('impMsg').innerHTML = pending.map((p, i) => {
    const bad = p.lat == null;
    const key = p.timeKey ? ` (${p.timeKey === 'sunset' ? '일몰' : '일출'})` : '';
    return `<div class="prow${bad ? ' bad' : ''}"><div><b>${esc(p.date.slice(5).replace('-', '/'))} ${esc(p.time || '--:--')}${key} ${esc(p.name)}</b>
      <small>${bad ? '위치를 찾지 못했어요 → 지도에서 지정해 주세요' : esc(p.found || '지도에서 지정한 위치')}${p.memo ? ` · 메모: ${esc(p.memo)}` : ''}</small></div>
      <button type="button" data-pick="${i}">${bad ? '지도에서 지정' : '위치 확인'}</button></div>`;
  }).join('') + (skipped || []).map((s) => `<div class="skip">건너뜀: ${esc(s.line)} — ${esc(s.reason)}</div>`).join('');
  $('impOk').textContent = ok.length ? `${ok.length}개 추가` : '읽기';
  $('impOk').disabled = !ok.length;
}
let lastSkipped = [];
$('impMsg').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pick]'); if (!b) return;
  const p = pending[+b.dataset.pick];
  impOpen(false); openDrawer(false); toggleSheet(false);
  document.body.classList.add('picking'); $('pickName').textContent = `${p.name} 위치`;
  map.jumpTo({ center: p.lat != null ? [p.lng, p.lat] : map.getCenter(), zoom: 16 });
  map.setPadding({ top: 0, bottom: 0, left: 0, right: 0 });
  const done = (save) => {
    document.body.classList.remove('picking');
    if (save) { const c = map.getCenter(); p.lat = c.lat; p.lng = c.lng; p.found = '지도에서 지정한 위치'; p.time = whenOf(p); }
    toggleSheet(false); layoutPadding(); openDrawer(true); impOpen(true); renderPending(lastSkipped);
  };
  $('pickOk').onclick = () => done(true); $('pickCancel').onclick = () => done(false);
});

$('impForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (pending) { // second press: add
    const ok = pending.filter((p) => p.lat != null && p.time);
    for (const p of ok) plans.push({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name: p.name, lat: p.lat, lng: p.lng, date: p.date, time: p.time, memo: p.memo || '' });
    savePlans(); prunePlans(); renderPlans();
    toast(`계획 ${ok.length}개를 추가했어요`, 2000);
    pending = null; $('impOk').disabled = false; impOpen(false);
    return;
  }
  const text = $('impText').value;
  const isDup = (p) => plans.some((q) => q.name === p.name && q.date === p.date && q.time === p.time && Math.abs(q.lat - p.lat) < 1e-4 && Math.abs(q.lng - p.lng) < 1e-4);
  if (/HAEGIL1\./.test(text)) { // code from Claude's report
    let list; try { list = decodePlans(text); } catch (err) { $('impMsg').textContent = '코드를 읽을 수 없어요. 처음부터 끝까지 다 복사했는지 확인해 주세요.'; return; }
    const fresh = list.filter((p) => !isDup(p));
    if (!fresh.length) { $('impMsg').textContent = list.length ? '이미 모두 저장된 계획이에요.' : '추가할 계획이 없어요.'; return; }
    pending = fresh.map((p) => ({ ...p, found: '계획서 코드' }));
    renderPending(lastSkipped = list.length > fresh.length ? [{ line: `이미 있는 계획 ${list.length - fresh.length}개`, reason: '중복' }] : []);
    return;
  }
  const { items, skipped } = PlanText.parsePlanText(text);
  if (!items.length) { $('impMsg').innerHTML = skipped.length ? skipped.map((s) => `<div class="skip">${esc(s.line)} — ${esc(s.reason)}</div>`).join('') : '읽을 수 있는 계획이 없어요. 한 줄에 날짜, 시간, 장소를 적어 주세요.'; return; }
  $('impOk').disabled = true; $('impMsg').textContent = `장소 찾는 중… 0/${items.length}`;
  const out = [];
  for (const [i, it] of items.entries()) {
    const g = await locate1(it);
    const p = { name: g ? g.place : it.place, date: it.date, time: it.time, timeKey: it.timeKey, memo: g ? g.memo : it.memo, lat: g ? g.lat : null, lng: g ? g.lng : null, found: g ? g.found : '' };
    p.time = whenOf(p); out.push(p);
    $('impMsg').textContent = `장소 찾는 중… ${i + 1}/${items.length}`;
  }
  pending = out.filter((p) => p.lat == null || !isDup(p));
  $('impOk').disabled = false; renderPending(lastSkipped = skipped);
});
}
