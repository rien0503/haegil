// Sun position & events (NOAA solar equations), shadow geometry.
// Azimuth: degrees from north, clockwise. Altitude: geometric degrees above horizon.
(function (root) {
  const rad = Math.PI / 180, deg = 180 / Math.PI;
  const M_PER_DEG_LAT = 110540;
  const mPerDegLng = (lat) => 111320 * Math.cos(lat * rad);

  function position(date, lat, lng) {
    const jd = date.getTime() / 86400000 + 2440587.5;
    const T = (jd - 2451545) / 36525;
    const L0 = (280.46646 + T * (36000.76983 + T * 0.0003032)) % 360;
    const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
    const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
    const C = Math.sin(M * rad) * (1.914602 - T * (0.004817 + 0.000014 * T))
      + Math.sin(2 * M * rad) * (0.019993 - 0.000101 * T)
      + Math.sin(3 * M * rad) * 0.000289;
    const omega = 125.04 - 1934.136 * T;
    const lambda = L0 + C - 0.00569 - 0.00478 * Math.sin(omega * rad);
    const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
    const eps = eps0 + 0.00256 * Math.cos(omega * rad);
    const decl = Math.asin(Math.sin(eps * rad) * Math.sin(lambda * rad));
    const y = Math.tan(eps * rad / 2) ** 2;
    const eot = 4 * deg * (y * Math.sin(2 * L0 * rad) - 2 * e * Math.sin(M * rad)
      + 4 * e * y * Math.sin(M * rad) * Math.cos(2 * L0 * rad)
      - 0.5 * y * y * Math.sin(4 * L0 * rad) - 1.25 * e * e * Math.sin(2 * M * rad));
    const utcMin = ((date.getTime() / 60000) % 1440 + 1440) % 1440;
    const tst = ((utcMin + eot + 4 * lng) % 1440 + 1440) % 1440;
    const ha = (tst / 4 - 180) * rad;
    const phi = lat * rad;
    const cosZ = Math.sin(phi) * Math.sin(decl) + Math.cos(phi) * Math.cos(decl) * Math.cos(ha);
    const zen = Math.acos(Math.max(-1, Math.min(1, cosZ)));
    let az = Math.atan2(Math.sin(ha), Math.cos(ha) * Math.sin(phi) - Math.tan(decl) * Math.cos(phi)) * deg + 180;
    az = (az + 360) % 360;
    return { altitude: 90 - zen * deg, azimuth: az };
  }

  // Scan 24h from `start` and find threshold crossings.
  function times(start, lat, lng) {
    const t0 = start.getTime(), STEP = 10 * 60000, N = 144;
    const alt = (t) => position(new Date(t), lat, lng).altitude;
    const samples = [];
    for (let i = 0; i <= N; i++) samples.push(alt(t0 + i * STEP));
    const cross = (h, rising) => {
      for (let i = 0; i < N; i++) {
        const a = samples[i] - h, b = samples[i + 1] - h;
        if (rising ? (a < 0 && b >= 0) : (a >= 0 && b < 0)) {
          let lo = t0 + i * STEP, hi = lo + STEP;
          for (let k = 0; k < 20; k++) {
            const mid = (lo + hi) / 2, v = alt(mid) - h;
            if ((v >= 0) === rising) hi = mid; else lo = mid;
          }
          return new Date((lo + hi) / 2);
        }
      }
      return null;
    };
    let best = 0;
    for (let i = 1; i <= N; i++) if (samples[i] > samples[best]) best = i;
    let lo = t0 + Math.max(0, best - 1) * STEP, hi = t0 + Math.min(N, best + 1) * STEP;
    for (let k = 0; k < 30; k++) {
      const m1 = lo + (hi - lo) / 3, m2 = hi - (hi - lo) / 3;
      if (alt(m1) < alt(m2)) lo = m1; else hi = m2;
    }
    return {
      blueMorningStart: cross(-6, true),
      goldenMorningStart: cross(-4, true),
      sunrise: cross(-0.833, true),
      goldenMorningEnd: cross(6, true),
      solarNoon: new Date((lo + hi) / 2),
      goldenEveningStart: cross(6, false),
      sunset: cross(-0.833, false),
      goldenEveningEnd: cross(-4, false),
      blueEveningEnd: cross(-6, false),
    };
  }

  function phase(altitude) {
    if (altitude > 6) return 'day';
    if (altitude > -4) return 'golden';
    if (altitude > -6) return 'blue';
    return 'night';
  }

  function hull(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [], upper = [];
    for (const p of pts) { while (lower.length >= 2 && cr(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop(); lower.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (upper.length >= 2 && cr(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop(); upper.push(p); }
    const h = lower.slice(0, -1).concat(upper.slice(0, -1));
    h.push(h[0]);
    return h;
  }

  // ring: [[lng,lat],...]; returns closed ring of the ground shadow or null
  function shadow(ring, height, minHeight, sunAz, sunAlt, maxLen = 600) {
    if (sunAlt <= 0.5 || height <= 0) return null;
    const len = Math.min(maxLen, height / Math.tan(sunAlt * rad));
    const startLen = Math.min(maxLen, (minHeight || 0) / Math.tan(sunAlt * rad));
    const dir = (sunAz + 180) * rad;
    const lat = ring[0][1];
    const ux = Math.sin(dir) / mPerDegLng(lat), uy = Math.cos(dir) / M_PER_DEG_LAT;
    const pts = [];
    for (const [x, y] of ring) {
      pts.push([x + ux * startLen, y + uy * startLen]);
      pts.push([x + ux * len, y + uy * len]);
    }
    return hull(pts);
  }

  function destination(lng, lat, az, meters) {
    return [lng + Math.sin(az * rad) * meters / mPerDegLng(lat), lat + Math.cos(az * rad) * meters / M_PER_DEG_LAT];
  }

  const api = { position, times, phase, shadow, destination };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Sun = api;
})(typeof self !== 'undefined' ? self : this);
