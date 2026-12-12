// node --test test/
const test = require('node:test');
const assert = require('node:assert');
const Sun = require('../sun.js');

const SEOUL = { lat: 37.5665, lng: 126.978 };
const KST = 9 * 60; // minutes
// Make a Date for a KST wall-clock time
const kst = (y, m, d, hh = 0, mm = 0) => new Date(Date.UTC(y, m - 1, d, hh, mm) - KST * 60000);
const kstHM = (date) => {
  const t = new Date(date.getTime() + KST * 60000);
  return t.getUTCHours() * 60 + t.getUTCMinutes() + t.getUTCSeconds() / 60;
};
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('summer solstice Seoul sunrise/sunset (KASI: 05:11 / 19:57)', () => {
  const t = Sun.times(kst(2026, 6, 21), SEOUL.lat, SEOUL.lng);
  near(kstHM(t.sunrise), 5 * 60 + 11, 2, 'sunrise');
  near(kstHM(t.sunset), 19 * 60 + 57, 2, 'sunset');
});

test('winter solstice Seoul sunrise/sunset (KASI: 07:43 / 17:17)', () => {
  const t = Sun.times(kst(2026, 12, 21), SEOUL.lat, SEOUL.lng);
  near(kstHM(t.sunrise), 7 * 60 + 43, 2, 'sunrise');
  near(kstHM(t.sunset), 17 * 60 + 17, 2, 'sunset');
});

test('sunset azimuth: ~302° in June, ~242° in December', () => {
  const j = Sun.times(kst(2026, 6, 21), SEOUL.lat, SEOUL.lng);
  const d = Sun.times(kst(2026, 12, 21), SEOUL.lat, SEOUL.lng);
  near(Sun.position(j.sunset, SEOUL.lat, SEOUL.lng).azimuth, 302, 1.5, 'june');
  near(Sun.position(d.sunset, SEOUL.lat, SEOUL.lng).azimuth, 242, 1.5, 'dec');
  near(Sun.position(d.sunrise, SEOUL.lat, SEOUL.lng).azimuth, 118, 1.5, 'dec rise');
});

test('noon altitude at equinox ≈ 90 - lat', () => {
  const t = Sun.times(kst(2026, 3, 20), SEOUL.lat, SEOUL.lng);
  near(kstHM(t.solarNoon), 12 * 60 + 39.5, 1.5, 'solar noon ~12:39 (EoT -7.5min)');
  const p = Sun.position(t.solarNoon, SEOUL.lat, SEOUL.lng);
  near(p.altitude, 90 - SEOUL.lat, 1, 'alt');
  near(p.azimuth, 180, 2, 'az');
});

test('golden hour and blue hour are ordered around sunset', () => {
  const t = Sun.times(kst(2026, 12, 21), SEOUL.lat, SEOUL.lng);
  assert.ok(t.goldenEveningStart < t.sunset);
  assert.ok(t.sunset < t.goldenEveningEnd);
  assert.ok(t.goldenEveningEnd <= t.blueEveningEnd);
  assert.ok(t.blueMorningStart < t.goldenMorningStart);
  assert.ok(t.goldenMorningStart < t.sunrise && t.sunrise < t.goldenMorningEnd);
});

test('phase classification', () => {
  assert.strictEqual(Sun.phase(30), 'day');
  assert.strictEqual(Sun.phase(3), 'golden');
  assert.strictEqual(Sun.phase(-5), 'blue');
  assert.strictEqual(Sun.phase(-15), 'night');
});

test('shadow polygon points away from the sun with length h/tan(alt)', () => {
  // 10m x 10m square at Seoul, 20m tall, sun from south at 45°
  const dLat = 10 / 110540, dLng = 10 / (111320 * Math.cos(SEOUL.lat * Math.PI / 180));
  const ring = [[0, 0], [dLng, 0], [dLng, dLat], [0, dLat]].map(([x, y]) => [SEOUL.lng + x, SEOUL.lat + y]);
  const poly = Sun.shadow(ring, 20, 0, 180, 45);
  const maxLat = Math.max(...poly.map(p => p[1]));
  near((maxLat - SEOUL.lat) * 110540, 30, 0.5, 'shadow reaches 20m beyond north edge');
  assert.strictEqual(Sun.shadow(ring, 20, 0, 180, -1), null);
});
