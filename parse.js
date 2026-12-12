// Turns free-form shooting-plan text into plan items (no AI).
// One plan per line: a date (or an earlier date heading), a time (or 일출/일몰), a place, then an optional memo.
// Put a comma, " - " or " / " after the place to separate it from the memo.
(function (root) {
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const H = '가-힣';
  const BULLET = /^\s*(?:[-*•·▶◦]|\d{1,2}[.)])\s+/;
  const SEP = /\s*(?:,|\||\t|\s[-–—]\s|\s\/\s|\s·\s)\s*/;
  const PM = /오후|저녁|밤/, AM = /오전|새벽|아침/;

  function parsePlanText(text, today = new Date()) {
    const t0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const items = [], skipped = [];
    let ctxDate = null;
    const mkDate = (y, m, d) => {
      if (m < 1 || m > 12 || d < 1 || d > 31) return null;
      let dt = new Date(y ?? t0.getFullYear(), m - 1, d);
      if (y == null && dt < new Date(t0.getTime() - 3 * 86400000)) dt = new Date(t0.getFullYear() + 1, m - 1, d);
      return dt.getMonth() === m - 1 ? ymd(dt) : null;
    };

    for (const raw of String(text).split(/\r?\n/)) {
      let s = raw.replace(BULLET, '').trim();
      if (!s) continue;
      let date = null, time = null, timeKey = null;
      const cut = (re, fn) => { const m = s.match(re); if (!m) return false; const v = fn(m); if (v === null) return false; s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return true; };

      // dates: full dates and "12월 20일" anywhere; short "12/20" or "12.20" only at the start (so 1/30초, f2.8 stay in the memo)
      cut(/(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})\s*일?/, (m) => (date = mkDate(+m[1], +m[2], +m[3])))
        || cut(/(\d{1,2})\s*월\s*(\d{1,2})\s*일?/, (m) => (date = mkDate(null, +m[1], +m[2])))
        || cut(/^(\d{1,2})\s*[/.]\s*(\d{1,2})(?![\d:])\.?/, (m) => (date = mkDate(null, +m[1], +m[2])))
        || cut(new RegExp(`(?<![${H}])(오늘|내일|모레)(?![${H}])`), (m) => { const d = new Date(t0); d.setDate(d.getDate() + { 오늘: 0, 내일: 1, 모레: 2 }[m[1]]); return (date = ymd(d)); });
      s = s.replace(/\(\s*[월화수목금토일]\s*\)|[월화수목금토일]요일/g, ' ');

      const hour = (ap, h) => { h = +h; if (ap && PM.test(ap) && h < 12) h += 12; if (ap && AM.test(ap) && h === 12) h = 0; return h; };
      cut(/(오전|오후|새벽|아침|저녁|밤)?\s*(\d{1,2})\s*:\s*(\d{2})(?!\d)/, (m) => { const h = hour(m[1], m[2]); return h < 24 && +m[3] < 60 ? (time = `${pad(h)}:${m[3]}`) : null; })
        || cut(/(오전|오후|새벽|아침|저녁|밤)?\s*(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?/, (m) => { const h = hour(m[1], m[2]); const mi = m[4] ? 30 : +(m[3] || 0); return h < 24 && mi < 60 ? (time = `${pad(h)}:${pad(mi)}`) : null; });
      if (!time) {
        cut(new RegExp(`(?<![${H}])(일출|해돋이)(?![${H}])`), () => (timeKey = 'sunrise'))
          || cut(new RegExp(`(?<![${H}])(일몰|해넘이)(?![${H}])`), () => (timeKey = 'sunset'));
      }

      let rest = s.replace(/\s+/g, ' ').replace(/^[\s,|\-–—·/]+|[\s,|\-–—·/]+$/g, '');
      const hasWhen = time || timeKey;
      if (date && !hasWhen && !rest) { ctxDate = date; continue; } // date heading
      if (!date && !hasWhen) continue; // title, header row, plain note
      if (date) ctxDate = date; else date = ctxDate;
      if (!date) { skipped.push({ line: raw.trim(), reason: '날짜를 찾지 못했어요' }); continue; }
      if (!hasWhen) { skipped.push({ line: raw.trim(), reason: '시간을 찾지 못했어요 (예: 16:58, 오후 5시, 일몰)' }); continue; }
      if (!rest) { skipped.push({ line: raw.trim(), reason: '장소를 찾지 못했어요' }); continue; }

      let place = rest, memo = '', placeGuess = false;
      const m = rest.match(SEP);
      if (m) { place = rest.slice(0, m.index).trim(); memo = rest.slice(m.index + m[0].length).replace(/^[\s,|\-–—·/]+/, '').trim(); }
      else placeGuess = rest.includes(' ');
      items.push({ line: raw.trim(), date, time, timeKey, place, memo, placeGuess });
    }
    return { items, skipped };
  }

  const api = { parsePlanText };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.PlanText = api;
})(typeof self !== 'undefined' ? self : this);
