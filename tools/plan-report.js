#!/usr/bin/env node
// 촬영 계획서 → 해길 리포트 (지도 캡처 + 해 이동 범위 그림 + 가져오기 코드)
//
// 사용법:  node tools/plan-report.js plans.json [출력폴더]
// plans.json 예시:
// [
//   { "name": "반포대교 남단", "date": "2026-12-20", "time": "16:58", "memo": "24-70, 삼각대" },
//   { "name": "남산 팔각정", "place": "남산 팔각정 서울", "date": "2026-12-21", "time": "07:25" },
//   { "name": "호평동", "lat": 37.651, "lng": 127.243, "date": "2026-12-25", "time": "17:30" }
// ]
// lat/lng 가 없으면 place(없으면 name)로 장소를 검색합니다 (photon.komoot.io).
// 결과: 출력폴더/report.html, report.pdf, code.txt, img/*.png
process.env.TZ = process.env.TZ || 'Asia/Seoul';
// 이 작업 환경에서는 NODE_USE_ENV_PROXY=1 을 붙여 실행 (Node fetch 가 프록시를 쓰도록)
const fs = require('fs');
const path = require('path');
const http = require('http');
const Sun = require('../sun.js');

const ROOT = path.resolve(__dirname, '..');
const [, , input, outArg] = process.argv;
if (!input) { console.error('사용법: node tools/plan-report.js plans.json [출력폴더]'); process.exit(1); }
const OUT = path.resolve(outArg || 'haegil-report');
fs.mkdirSync(path.join(OUT, 'img'), { recursive: true });

const pad = (n) => String(n).padStart(2, '0');
const hm = (d) => d ? `${pad(d.getHours())}:${pad(d.getMinutes())}` : '--:--';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DIRS = ['북', '북북동', '북동', '동북동', '동', '동남동', '남동', '남남동', '남', '남남서', '남서', '서남서', '서', '서북서', '북서', '북북서'];
const dirName = (az) => DIRS[Math.round(az / 22.5) % 16];
const PH = { day: ['낮', '#cfe3ff', '#13203f'], golden: ['골든아워', '#ffb23e', '#2b1600'], blue: ['블루아워', '#5b82ff', '#fff'], night: ['밤', '#262b52', '#cfd4ff'] };
const WD = ['일', '월', '화', '수', '목', '금', '토'];

async function geocode(q) {
  const u = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=1&lat=37.55&lon=127.0`;
  let r = null;
  for (let k = 0; k < 4; k++) { // the public server drops connections now and then
    try { r = await fetch(u, { headers: { 'User-Agent': 'haegil-report' }, signal: AbortSignal.timeout(15000) }); if (r.ok) break; } catch (e) { r = null; }
    await new Promise((ok) => setTimeout(ok, 1500 * (k + 1)));
  }
  if (!r || !r.ok) throw new Error(`장소 검색 실패: ${q} (lat/lng 를 직접 적어 주세요)`);
  const f = (await r.json()).features[0];
  if (!f) throw new Error(`장소를 찾지 못함: ${q}`);
  const p = f.properties;
  return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], found: [p.name, p.district, p.city, p.state].filter(Boolean).join(', ') };
}

async function clouds(lat, lng, date, hour) {
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(3)}&longitude=${lng.toFixed(3)}&hourly=cloud_cover,cloud_cover_low,cloud_cover_mid,cloud_cover_high&timezone=auto&start_date=${date}&end_date=${date}`;
    const r = await fetch(u); if (!r.ok) return null;
    const h = (await r.json()).hourly;
    return { tot: h.cloud_cover[hour], lo: h.cloud_cover_low[hour], mid: h.cloud_cover_mid[hour], hi: h.cloud_cover_high[hour] };
  } catch (e) { return null; }
}

// Sky dial: azimuth around the circle (north up), altitude toward the centre.
function skyDial(pl) {
  const S = 520, C = S / 2, R = 200, rad = Math.PI / 180;
  const xy = (az, alt) => { const r = R * (1 - Math.max(-12, alt) / 90); return [C + r * Math.sin(az * rad), C - r * Math.cos(az * rad)]; };
  const day = new Date(pl.dt); day.setHours(0, 0, 0, 0);
  let path = '', dots = '';
  for (let m = 0; m <= 1440; m += 5) {
    const d = new Date(day.getTime() + m * 60000), p = Sun.position(d, pl.lat, pl.lng);
    if (p.altitude < -8) continue;
    const [x, y] = xy(p.azimuth, p.altitude);
    path += `${path && !path.endsWith('|') ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`;
    if (m % 60 === 0 && p.altitude > -6) {
      dots += `<circle cx="${x}" cy="${y}" r="5" fill="${p.altitude > 0 ? '#ffd23e' : '#8f9bd6'}" stroke="#333" stroke-width="1"/><text x="${x}" y="${y - 10}" font-size="13" text-anchor="middle" fill="#222">${m / 60}시</text>`;
    }
  }
  const ring = (alt, label) => `<circle cx="${C}" cy="${C}" r="${R * (1 - alt / 90)}" fill="none" stroke="#c9c4ba" stroke-dasharray="${alt ? '3 4' : '0'}"/>${label ? `<text x="${C + 4}" y="${C - R * (1 - alt / 90) - 4}" font-size="11" fill="#8a857c">${label}</text>` : ''}`;
  const ray = (az, color, label) => { const [x, y] = xy(az, -12); return `<line x1="${C}" y1="${C}" x2="${x}" y2="${y}" stroke="${color}" stroke-width="3" stroke-dasharray="8 5"/><text x="${C + (R + 40) * Math.sin(az * rad)}" y="${C - (R + 40) * Math.cos(az * rad) + 5}" font-size="14" font-weight="700" text-anchor="middle" fill="${color}">${label}</text>`; };
  const t = pl.times, sel = Sun.position(pl.dt, pl.lat, pl.lng), [sx, sy] = xy(sel.azimuth, sel.altitude);
  const card = ['북', '동', '남', '서'].map((n, i) => { const [x, y] = xy(i * 90, -22); return `<text x="${x}" y="${y + 5}" font-size="15" font-weight="700" text-anchor="middle" fill="#555">${n}</text>`; }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}" font-family="Apple SD Gothic Neo, Noto Sans KR, sans-serif">
  <rect width="${S}" height="${S}" fill="#fbf8f2"/>
  <circle cx="${C}" cy="${C}" r="${R * (1 + 12 / 90)}" fill="#e7ecf7"/><circle cx="${C}" cy="${C}" r="${R}" fill="#fff7e6"/>
  ${ring(0, '지평선')}${ring(30, '30°')}${ring(60, '60°')}${card}
  ${t.sunrise ? ray(Sun.position(t.sunrise, pl.lat, pl.lng).azimuth, '#e8901a', `일출 ${hm(t.sunrise)}`) : ''}
  ${t.sunset ? ray(Sun.position(t.sunset, pl.lat, pl.lng).azimuth, '#e2512b', `일몰 ${hm(t.sunset)}`) : ''}
  <path d="${path}" fill="none" stroke="#f0a500" stroke-width="3"/>${dots}
  <circle cx="${sx}" cy="${sy}" r="13" fill="${sel.altitude > 0 ? '#ffb23e' : '#6a6f94'}" stroke="#fff" stroke-width="3"/>
  <text x="${sx}" y="${sy + 30}" font-size="14" font-weight="700" text-anchor="middle" fill="#111">촬영 ${pl.time}</text>
</svg>`;
}

// Altitude through the day with golden/blue bands.
function altChart(pl) {
  const W = 760, H = 220, L = 40, B = 30, T = 14, rad = 0;
  const day = new Date(pl.dt); day.setHours(0, 0, 0, 0);
  const pts = []; for (let m = 0; m <= 1440; m += 10) pts.push([m, Sun.position(new Date(day.getTime() + m * 60000), pl.lat, pl.lng).altitude]);
  const max = Math.max(20, ...pts.map((p) => p[1])) + 5, min = -18;
  const X = (m) => L + (W - L - 10) * m / 1440, Y = (a) => T + (H - T - B) * (max - a) / (max - min);
  const band = (a0, a1, c) => `<rect x="${L}" y="${Y(a1)}" width="${W - L - 10}" height="${Y(a0) - Y(a1)}" fill="${c}"/>`;
  const line = pts.map(([m, a], i) => `${i ? 'L' : 'M'}${X(m).toFixed(1)},${Y(a).toFixed(1)}`).join('');
  const tm = pl.dt.getHours() * 60 + pl.dt.getMinutes();
  let ticks = ''; for (let h = 0; h <= 24; h += 3) ticks += `<line x1="${X(h * 60)}" x2="${X(h * 60)}" y1="${T}" y2="${H - B}" stroke="#ddd"/><text x="${X(h * 60)}" y="${H - 10}" font-size="12" text-anchor="middle" fill="#666">${h}시</text>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Apple SD Gothic Neo, Noto Sans KR, sans-serif">
  <rect width="${W}" height="${H}" fill="#fbf8f2"/>
  ${band(-18, -6, '#dfe3f3')}${band(-6, -4, '#bccbff')}${band(-4, 6, '#ffe2b0')}${band(6, max, '#f3f6fb')}
  ${ticks}<line x1="${L}" x2="${W - 10}" y1="${Y(0)}" y2="${Y(0)}" stroke="#999"/>
  <text x="${L - 6}" y="${Y(0) + 4}" font-size="11" text-anchor="end" fill="#666">0°</text>
  <text x="${L + 6}" y="${Y(1) - 2}" font-size="11" fill="#b06b00">골든 -4°~6°</text><text x="${L + 6}" y="${Y(-4.2) + 10}" font-size="11" fill="#3550c8">블루 -6°~-4°</text>
  <path d="${line}" fill="none" stroke="#e08a00" stroke-width="3"/>
  <line x1="${X(tm)}" x2="${X(tm)}" y1="${T}" y2="${H - B}" stroke="#d0342c" stroke-width="2"/>
  <text x="${X(tm) + 5}" y="${T + 12}" font-size="12" font-weight="700" fill="#d0342c">촬영 ${pl.time}</text>
</svg>`;
}

function serve() {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const srv = http.createServer((req, res) => {
    const f = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
    if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': types[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  return new Promise((ok) => srv.listen(0, () => ok(srv)));
}

(async () => {
  const raw = JSON.parse(fs.readFileSync(input, 'utf8'));
  const plans = [];
  for (const r of raw) {
    let { lat, lng } = r, found = '';
    if (lat == null || lng == null) ({ lat, lng, found } = await geocode(r.place || r.name));
    const [y, m, d] = r.date.split('-').map(Number), [hh, mm] = r.time.split(':').map(Number);
    const dt = new Date(y, m - 1, d, hh, mm), day = new Date(y, m - 1, d);
    plans.push({ ...r, lat, lng, found, dt, times: Sun.times(day, lat, lng) });
    console.log(`· ${r.date} ${r.time} ${r.name} → ${lat.toFixed(5)}, ${lng.toFixed(5)} ${found ? `(${found})` : ''}`);
  }
  plans.sort((a, b) => a.dt - b.dt);

  const srv = await serve(), port = srv.address().port;
  const { chromium } = require('playwright');
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 900, height: 640 }, deviceScaleFactor: 2, timezoneId: process.env.TZ, locale: 'ko-KR' });
  for (const [i, pl] of plans.entries()) {
    const page = await ctx.newPage();
    const q = new URLSearchParams({ at: `${pl.lat},${pl.lng}`, date: pl.date, time: pl.time, name: pl.name, zoom: String(pl.zoom || 15.6), pitch: String(pl.pitch ?? 45), bearing: String(pl.bearing ?? Math.round(Sun.position(pl.dt, pl.lat, pl.lng).azimuth)), shot: '' });
    await page.goto(`http://localhost:${port}/index.html?${q}`);
    await page.waitForFunction(() => window.__ready === true, null, { timeout: 60000 }).catch(() => console.warn(`  (지도 로딩 시간 초과: ${pl.name})`));
    pl.mapImg = `img/${i + 1}-map.png`;
    await page.screenshot({ path: path.join(OUT, pl.mapImg) });
    await page.close();
    pl.dialImg = `img/${i + 1}-sky.png`; pl.altImg = `img/${i + 1}-alt.png`;
    for (const [svg, file, w, h] of [[skyDial(pl), pl.dialImg, 520, 520], [altChart(pl), pl.altImg, 760, 220]]) {
      const p2 = await ctx.newPage(); await p2.setViewportSize({ width: w, height: h });
      await p2.setContent(`<style>body{margin:0}</style>${svg}`); await p2.screenshot({ path: path.join(OUT, file) }); await p2.close();
    }
    const diff = Math.round((pl.dt - Date.now()) / 86400000);
    pl.cloud = diff >= -1 && diff <= 15 ? await clouds(pl.lat, pl.lng, pl.date, pl.dt.getHours()) : null;
  }

  const code = 'HAEGIL1.' + Buffer.from(JSON.stringify(plans.map((p) => [p.name, +p.lat.toFixed(6), +p.lng.toFixed(6), p.date, p.time, p.memo || '']))).toString('base64url');
  fs.writeFileSync(path.join(OUT, 'code.txt'), code + '\n');

  const sec = plans.map((pl) => {
    const t = pl.times, p = Sun.position(pl.dt, pl.lat, pl.lng), ph = PH[Sun.phase(p.altitude)];
    const az = (d) => d ? `${Math.round(Sun.position(d, pl.lat, pl.lng).azimuth)}° ${dirName(Sun.position(d, pl.lat, pl.lng).azimuth)}` : '';
    const rows = [
      ['촬영 시각 해', `고도 ${p.altitude.toFixed(1)}° · 방위 ${Math.round(p.azimuth)}° (${dirName(p.azimuth)})`],
      ['그림자', p.altitude > 0.5 ? `건물 높이의 ${(1 / Math.tan(p.altitude * Math.PI / 180)).toFixed(1)}배, ${dirName((p.azimuth + 180) % 360)}쪽으로` : '없음 (해가 지평선 아래)'],
      ['일출 / 일몰', `${hm(t.sunrise)} (${az(t.sunrise)}) / ${hm(t.sunset)} (${az(t.sunset)})`],
      ['아침 블루 · 골든', `${hm(t.blueMorningStart)}–${hm(t.goldenMorningStart)} · ${hm(t.goldenMorningStart)}–${hm(t.goldenMorningEnd)}`],
      ['저녁 골든 · 블루', `${hm(t.goldenEveningStart)}–${hm(t.goldenEveningEnd)} · ${hm(t.goldenEveningEnd)}–${hm(t.blueEveningEnd)}`],
      ['위치', `${pl.lat.toFixed(5)}, ${pl.lng.toFixed(5)}${pl.found ? ` · 검색 결과: ${pl.found}` : ''}`],
    ];
    if (pl.cloud) rows.push(['구름 예보', `${pl.dt.getHours()}시 전체 ${pl.cloud.tot}% · 낮은 ${pl.cloud.lo}% · 중간 ${pl.cloud.mid}% · 높은 ${pl.cloud.hi}%`]);
    return `<section>
      <h2><span class="d">${pl.dt.getMonth() + 1}월 ${pl.dt.getDate()}일 (${WD[pl.dt.getDay()]}) ${esc(pl.time)}</span> ${esc(pl.name)} <span class="tag" style="background:${ph[1]};color:${ph[2]}">${ph[0]}</span></h2>
      ${pl.memo ? `<p class="memo">${esc(pl.memo)}</p>` : ''}
      <table>${rows.map(([k, v]) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`).join('')}</table>
      <figure><img src="${pl.mapImg}"><figcaption>지도는 촬영 시각에 해를 바라보는 방향(화면 위쪽)으로 돌려져 있어요. 주황 선 일출 방향, 빨강 선 일몰 방향, 노랑 선 촬영 시각의 해, 노란 점 시간별 해 위치, 어두운 면 건물 그림자 (지도 © OpenFreeMap · OpenStreetMap)</figcaption></figure>
      <div class="two"><figure><img src="${pl.dialImg}"><figcaption>하늘에서 본 해의 길: 가운데가 머리 위, 바깥 원이 지평선</figcaption></figure>
      <figure><img src="${pl.altImg}"><figcaption>하루 동안 해의 높이와 골든·블루 구간</figcaption></figure></div>
    </section>`;
  }).join('');

  const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>해길 촬영 계획서</title><style>
  @page{size:A4;margin:14mm}body{font:13px/1.55 "Apple SD Gothic Neo","Noto Sans KR",sans-serif;color:#1d1d1f;margin:0}
  h1{font-size:26px;margin:0 0 4px}.sub{color:#666;margin:0 0 18px}
  section{break-inside:avoid;page-break-after:always;padding-top:4px}h2{font-size:18px;margin:0 0 8px}.d{color:#b35a00}
  .tag{font-size:12px;padding:2px 8px;border-radius:999px;vertical-align:middle}.memo{background:#fff6e3;padding:6px 10px;border-radius:8px;white-space:pre-wrap;margin:0 0 8px}
  table{border-collapse:collapse;width:100%;margin-bottom:8px}th{text-align:left;width:110px;color:#666;font-weight:500;padding:3px 0;vertical-align:top}td{padding:3px 0}
  figure{margin:6px 0}img{width:100%;border-radius:8px;display:block}figcaption{font-size:11px;color:#777;margin-top:3px}
  .two{display:grid;grid-template-columns:38% 1fr;gap:10px;align-items:start}
  .code{break-inside:avoid}.code pre{white-space:pre-wrap;word-break:break-all;background:#f2f2f5;padding:10px;border-radius:8px;font-size:11px}
  </style></head><body>
  <h1>해길 촬영 계획서</h1><p class="sub">${plans.length}곳 · 시각은 ${esc(process.env.TZ)} 기준 · 해 위치는 NOAA 태양 공식으로 계산</p>
  ${sec}
  <div class="code"><h2>해길 앱에 추가하기</h2><p>아래 코드를 전부 복사 → 해길 메뉴(☰) → <b>가져오기</b> → 붙여넣기 → 확인</p><pre>${esc(code)}</pre></div>
  </body></html>`;
  fs.writeFileSync(path.join(OUT, 'report.html'), html);
  const rp = await ctx.newPage();
  await rp.goto('file://' + path.join(OUT, 'report.html'));
  await rp.pdf({ path: path.join(OUT, 'report.pdf'), format: 'A4', printBackground: true, margin: { top: '14mm', bottom: '14mm', left: '14mm', right: '14mm' } });
  await browser.close(); srv.close();
  console.log(`\n완료: ${OUT}/report.pdf\n가져오기 코드: ${OUT}/code.txt`);
})().catch((e) => { console.error(e); process.exit(1); });
