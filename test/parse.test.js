const test = require('node:test');
const assert = require('node:assert');
const { parsePlanText } = require('../parse.js');

const TODAY = new Date(2026, 11, 12); // 2026-12-12
const P = (t) => parsePlanText(t, TODAY);

test('one line with date, time, place, memo', () => {
  const r = P('12/20 16:58 반포한강공원, 24-70 삼각대');
  assert.deepStrictEqual(r.items.map(({ date, time, place, memo }) => ({ date, time, place, memo })),
    [{ date: '2026-12-20', time: '16:58', place: '반포한강공원', memo: '24-70 삼각대' }]);
});

test('Korean dates and times, 오후 conversion', () => {
  const r = P('12월 21일 오전 7시 40분 남산타워\n2026.12.25 오후 5시 반 평내호평역 - 블루아워 야경');
  assert.strictEqual(r.items[0].date, '2026-12-21'); assert.strictEqual(r.items[0].time, '07:40'); assert.strictEqual(r.items[0].place, '남산타워');
  assert.strictEqual(r.items[1].date, '2026-12-25'); assert.strictEqual(r.items[1].time, '17:30');
  assert.strictEqual(r.items[1].place, '평내호평역'); assert.strictEqual(r.items[1].memo, '블루아워 야경');
});

test('date heading line applies to following lines', () => {
  const r = P('12월 20일 (일)\n- 07:30 남산타워\n- 17:00 반포한강공원\n\n1월 3일\n16:50 정동진');
  assert.deepStrictEqual(r.items.map((i) => i.date + ' ' + i.time + ' ' + i.place),
    ['2026-12-20 07:30 남산타워', '2026-12-20 17:00 반포한강공원', '2027-01-03 16:50 정동진']);
});

test('sunrise / sunset keywords instead of a clock time', () => {
  const r = P('12/31 일몰 정동진 해변\n1/1 해돋이 성산일출봉');
  assert.strictEqual(r.items[0].timeKey, 'sunset'); assert.strictEqual(r.items[0].time, null);
  assert.strictEqual(r.items[0].place, '정동진 해변');
  assert.strictEqual(r.items[1].timeKey, 'sunrise'); assert.strictEqual(r.items[1].date, '2027-01-01');
  assert.strictEqual(r.items[1].place, '성산일출봉');
});

test('no separator: whole rest is a place guess', () => {
  const r = P('12/20 16:58 반포한강공원 24-70 삼각대');
  assert.strictEqual(r.items[0].place, '반포한강공원 24-70 삼각대');
  assert.strictEqual(r.items[0].placeGuess, true);
});

test('camera settings are not mistaken for dates or times', () => {
  const r = P('12/20 17:10 반포한강공원, 1/30초 f2.8 ISO 100');
  assert.strictEqual(r.items.length, 1);
  assert.strictEqual(r.items[0].date, '2026-12-20'); assert.strictEqual(r.items[0].time, '17:10');
  assert.strictEqual(r.items[0].memo, '1/30초 f2.8 ISO 100');
});

test('relative days and missing pieces', () => {
  const r = P('17:00 어디든\n내일 07:20 북악스카이웨이 팔각정\n12/24 광안대교\n18:10 같은 날 다른 곳');
  assert.strictEqual(r.items[0].date, '2026-12-13');
  assert.strictEqual(r.items[1].date, '2026-12-24'); // takes the date from the line above
  assert.strictEqual(r.skipped.length, 2);
  assert.match(r.skipped[0].reason, /날짜/);
  assert.match(r.skipped[1].reason, /시간/);
});

test('past month/day rolls to next year; csv lines work', () => {
  const r = P('날짜,시간,장소,메모\n2026-12-28,16:40,오이도 빨간등대,썰물 확인\n3/2,06:50,두물머리,물안개');
  assert.deepStrictEqual(r.items.map((i) => [i.date, i.time, i.place, i.memo]),
    [['2026-12-28', '16:40', '오이도 빨간등대', '썰물 확인'], ['2027-03-02', '06:50', '두물머리', '물안개']]);
});
