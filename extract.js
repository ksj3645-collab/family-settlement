/* 수입정산표(xlsx) → 앱 데이터(JSON) 추출기
 * 브라우저(window.SettleExtract)와 Node(require) 양쪽에서 동작합니다.
 * 엑셀에 "저장된 계산값"을 읽습니다. 엑셀에서 저장한 파일이면 최신 값입니다.
 */
(function (root) {
  'use strict';

  const SHEETS = {
    weekly: '주간정산', data: 'DATA', pay: '지급기록', fixed: '대리운전 고정비', settings: '설정'
  };

  function serialToISO(n) {
    if (typeof n !== 'number' || !isFinite(n)) return null;
    const ms = Math.round((n - 25569) * 86400000); // 1970-01-01 = 25569
    const d = new Date(ms);
    return d.toISOString().slice(0, 10);
  }
  function monthKey(n) { const s = serialToISO(n); return s ? s.slice(0, 7) : null; }

  function makeReader(XLSX, wb) {
    return function sheet(name) {
      const ws = wb.Sheets[name];
      if (!ws) throw new Error('시트를 찾을 수 없습니다: ' + name);
      const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
      return {
        maxRow: range.e.r + 1,
        // r: 1부터, c: 0부터(A=0)
        v(r, c) { const cell = ws[XLSX.utils.encode_cell({ r: r - 1, c })]; return cell ? cell.v : null; },
        n(r, c) { const x = this.v(r, c); return typeof x === 'number' && isFinite(x) ? x : null; },
        z(r, c) { const x = this.n(r, c); return x === null ? 0 : Math.round(x); },
        s(r, c) { const x = this.v(r, c); return x === null || x === undefined ? '' : String(x).trim(); }
      };
    };
  }

  function findLabel(sh, col, label, maxRow) {
    for (let r = 1; r <= (maxRow || sh.maxRow); r++) if (sh.s(r, col) === label) return r;
    return null;
  }

  function extract(XLSX, wb, opts) {
    opts = opts || {};
    const sheet = makeReader(XLSX, wb);
    const warnings = [];

    // ---- 기준일 ----
    const st = sheet(SHEETS.settings);
    const todayRow = findLabel(st, 0, '오늘 · 자동 갱신', 80);
    const excelToday = todayRow ? serialToISO(st.n(todayRow, 1)) : null;
    const baseDate = excelToday || new Date().toISOString().slice(0, 10);
    const cutoff = new Date(baseDate); cutoff.setDate(cutoff.getDate() + (opts.horizonDays || 120));
    const cutoffISO = cutoff.toISOString().slice(0, 10);

    // ---- 일별 DATA ----
    const ds = sheet(SHEETS.data);
    // 일 목표: DATA 머리글 '일 목표 대비 (7만원)'에서 금액을 읽음(없으면 null)
    let dailyGoal = null;
    for (let c = 0; c < 20; c++) {
      const h = ds.s(1, c);
      if (h.indexOf('일 목표') >= 0) { const m = h.match(/(\d+(?:\.\d+)?)\s*만\s*원/); if (m) dailyGoal = Math.round(parseFloat(m[1]) * 10000); break; }
    }
    const daily = [];
    for (let r = 2; r <= ds.maxRow; r++) {
      const date = serialToISO(ds.n(r, 0));
      if (!date) continue;
      if (date > cutoffISO) break;
      const row = {
        d: date,
        point: ds.z(r, 3), cash: ds.z(r, 4), acct: ds.z(r, 5),
        charge: ds.n(r, 6), toll: ds.n(r, 7),
        supply: ds.z(r, 8), etc: ds.z(r, 9),
        kind: ds.s(r, 17) || ''
      };
      const any = row.point || row.cash || row.acct || row.supply || row.etc || row.charge !== null || row.toll !== null;
      if (any) daily.push(row);
    }

    // ---- 주간정산(숨김) ----
    const ws = sheet(SHEETS.weekly);
    const weeks = [];
    for (let r = 6; r <= ws.maxRow; r++) {
      const start = serialToISO(ws.n(r, 1));
      if (!start) continue;
      if (start > cutoffISO) break;
      const w = {
        label: ws.s(r, 0), start, end: serialToISO(ws.n(r, 2)), type: ws.s(r, 3),
        month: monthKey(ws.n(r, 18)),
        inPoint: ws.z(r, 4), inCash: ws.z(r, 5), inAcct: ws.z(r, 6), income: ws.z(r, 7),
        supply: ws.z(r, 8), etc: ws.z(r, 9), costGeneral: ws.z(r, 10),
        charge: ws.z(r, 11), toll: ws.z(r, 12), net: ws.z(r, 13),
        sjShare: ws.z(r, 15), arShare: ws.z(r, 16),
        sjProfitCum: ws.z(r, 25), arProfitCum: ws.z(r, 26),
        sjFixed: ws.z(r, 28), arFixed: ws.z(r, 29),
        sjCarry: ws.z(r, 86), arCarry: ws.z(r, 87),
        chargeDone: ws.v(r, 34) === true, tollDone: ws.v(r, 35) === true,
        sjTotal: ws.z(r, 39), arTotal: ws.z(r, 40),
        isMonthEnd: ws.v(r, 41) === true, status: ws.s(r, 43), note: ws.s(r, 44),
        target: ws.z(r, 109), monthCum: ws.z(r, 110), remain: ws.z(r, 111), rate: ws.n(r, 112) || 0,
        targetNote: ws.s(r, 113),
        sjChargePay: ws.z(r, 159), arTollPay: ws.z(r, 160),
        sjUnpaid: ws.z(r, 170), arUnpaid: ws.z(r, 171),
        sjWeekAdd: ws.z(r, 131), arWeekAdd: ws.z(r, 132)
      };
      if (!w.month) continue;
      // 해당 주에 '예상' 입력이 있는지
      w.hasForecast = daily.some(x => x.d >= w.start && x.d <= w.end && x.kind === '예상' &&
        (x.point || x.cash || x.acct || x.supply || x.etc));
      weeks.push(w);
    }
    if (!weeks.length) warnings.push('주간정산 시트에서 정산주를 읽지 못했습니다.');

    // ---- 지급기록 ----
    const ps = sheet(SHEETS.pay);
    const hdr = findLabel(ps, 0, '지급일', 30) || 5;
    const payments = [];
    for (let r = hdr + 1; r <= ps.maxRow; r++) {
      const date = serialToISO(ps.n(r, 0));
      const month = monthKey(ps.n(r, 1));
      const ar = ps.z(r, 2), sj = ps.z(r, 3);
      if (!date && !month && !ar && !sj) continue;
      if (!date || !month) { warnings.push('지급기록 ' + r + '행: 날짜 또는 정산월이 비어 제외했습니다.'); continue; }
      let memo = ps.s(r, 4); const chk = ps.s(r, 5);
      if (memo === '정상' && !chk) memo = '';
      payments.push({ date, month, ar, sj, memo });
    }

    // ---- 대리운전 고정비 항목 ----
    const fs = sheet(SHEETS.fixed);
    const fHdr = findLabel(fs, 0, '비용명', 20) || 5;
    const fixedItems = [];
    for (let r = fHdr + 1; r <= Math.min(fs.maxRow, fHdr + 400); r++) {
      const name = fs.s(r, 0);
      const amt = fs.n(r, 1); const to = fs.s(r, 2);
      const start = serialToISO(fs.n(r, 3)), end = serialToISO(fs.n(r, 4));
      if (!name && amt === null && !to && !start && !end) continue;
      const who = (to === '성진' || to === '김성진') ? 'sj' : (to === '아라' || to === '강아라') ? 'ar' : null;
      const ok = !!(name && amt !== null && amt >= 0 && who && start && end && end >= start);
      if (!ok) { warnings.push('대리운전 고정비 ' + r + '행(' + (name || '이름 없음') + '): 입력 확인 필요로 제외했습니다.'); continue; }
      fixedItems.push({ name, amt: Math.round(amt), who, start, end });
    }

    return {
      schema: 1,
      generatedAt: new Date().toISOString(),
      excelToday: baseDate,
      excelSavedAt: opts.fileModified || (wb.Props && wb.Props.ModifiedDate ? new Date(wb.Props.ModifiedDate).toISOString() : null),
      excludeAraMonth: '2026-09',
      dailyGoal,
      weeks, daily, payments, fixedItems,
      warnings
    };
  }

  const api = { extract, serialToISO };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SettleExtract = api;
})(typeof self !== 'undefined' ? self : this);
