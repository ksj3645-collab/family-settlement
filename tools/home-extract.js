// 수입지출정산 엑셀(2026-12-17 새 파일) → 가족노트 자료 추출 (PC 전용, home-sync.js 가 부름)
//   대리운전(부모 둘 다 봄)  : 숨김 대리운전정산(한 달 한 줄) + 월별일정(대리운전 연결 성진/아라 항목) + 대리운전 탭 입력표(지급·메모) + 숨김 대리운전입력(일일 수입)
//   가계(성진만 봄)          : 숨김 월별정산(전 기간 월수입·지출) + 대시보드 통장별 이체금액(엑셀에서 고른 달) + 설정 B9 출생연도
// 대리운전 자료에는 가계 숫자(대리운전정산 U열 '수입-지출(성진 기준)' 등)를 넣지 않습니다.
'use strict';

const ym = n => typeof n === 'number' && isFinite(n) ? new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 7) : null;
const ymd = n => typeof n === 'number' && isFinite(n) ? new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10) : null;

function reader(XLSX, wb, name) {
  const ws = wb.Sheets[name];
  if (!ws) throw new Error("'" + name + "' 시트가 없습니다.");
  const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
  const v = (r, c) => { const x = ws[XLSX.utils.encode_cell({ r: r - 1, c })]; return x ? x.v : null; }; // r 1부터, c 0부터(A=0)
  return {
    maxRow: range.e.r + 1, maxCol: range.e.c, v,
    n: (r, c) => { const x = v(r, c); return typeof x === 'number' && isFinite(x) ? Math.round(x) : null; },
    s: (r, c) => { const x = v(r, c); return x === null || x === undefined ? '' : String(x).trim(); }
  };
}

// ---------- 대리운전(부모 공용) ----------
function extractSettle(XLSX, wb) {
  const st = reader(XLSX, wb, '대리운전정산');
  const K = ['m', 'earned', 'earnedAll', 'charge', 'toll', 'supply', 'arFixed', 'sjFixed', 'arNeed', 'sjNeed', 'need', 'more', 'surplus', 'sj6', 'ar4', 'sjPaid', 'arPaid', 'sjLeft', 'arLeft', 'status'];
  if (st.s(1, 0) !== '월' || st.s(1, 3) !== '충전비' && st.s(1, 3) !== '국민카드 청구액') throw new Error('대리운전정산 시트 머리글이 예상과 다릅니다.');
  const months = [];
  for (let r = 2; r <= st.maxRow; r++) {
    const m = ym(st.v(r, 0)); if (!m) continue;
    const o = { m };
    for (let c = 1; c < 19; c++) o[K[c]] = st.n(r, c);   // 빈칸(미확정)은 null 그대로
    o.status = st.s(r, 19);                               // '확정'/'미확정'
    months.push(o);                                       // U열(20, 가계 수입-지출)은 읽지 않음
  }

  // 사람별 고정비 항목: 월별일정 E열 '대리운전 연결'이 성진/아라인 줄, 달마다 금액
  const sc = reader(XLSX, wb, '월별일정');
  const cols = [];
  for (let c = 5; c <= sc.maxCol; c++) { const m = ym(sc.v(1, c)); if (m) cols.push([c, m]); }
  const items = [];
  for (let r = 2; r <= sc.maxRow; r++) {
    const who = sc.s(r, 4); if (who !== '성진' && who !== '아라') continue;
    const name = sc.s(r, 2); if (!name) continue;
    const a = {};
    cols.forEach(([c, m]) => { const x = sc.n(r, c); if (x) a[m] = x; });
    if (!Object.keys(a).length) continue;
    items.push({ who: who === '성진' ? 'sj' : 'ar', kind: sc.s(r, 0) === '카드할부' ? '카드할부' : '고정비', name, a });
  }

  // 대리운전 탭 입력표(36행 머리글, 37행부터 한 달 한 줄): 메모
  const dv = reader(XLSX, wb, '대리운전');
  let hdr = 0; for (let r = 30; r <= 60; r++) if (dv.s(r, 1) === '월' && dv.s(r, 4) === '성진 지급') { hdr = r; break; }
  const memo = {};
  if (hdr) for (let r = hdr + 1; r <= dv.maxRow; r++) { const m = ym(dv.v(r, 1)); if (!m) continue; const t = dv.s(r, 6); if (t) memo[m] = t; }

  // 일일 수입(숨김 대리운전입력): 날짜·포인트·현금·계좌·용품·기타지출·실적/예상
  const di = reader(XLSX, wb, '대리운전입력');
  const daily = [];
  for (let r = 2; r <= di.maxRow; r++) {
    const d = ymd(di.v(r, 0)); if (!d) continue;
    const o = { d, point: di.n(r, 1) || 0, cash: di.n(r, 2) || 0, account: di.n(r, 3) || 0, supplies: di.n(r, 4) || 0, other: di.n(r, 5) || 0, kind: di.s(r, 6) || '실적' };
    if (o.point || o.cash || o.account || o.supplies || o.other) daily.push(o);
  }
  return { schema: 2, months, items, memo, daily };
}

// ---------- 가계(성진만) ----------
function extractHouse(XLSX, wb) {
  const ms = reader(XLSX, wb, '월별정산');
  if (ms.s(1, 0) !== '월' || ms.s(1, 7) !== '지출 합계') throw new Error('월별정산 시트 머리글이 예상과 다릅니다.');
  const months = [];
  for (let r = 2; r <= ms.maxRow; r++) {
    const m = ym(ms.v(r, 0)); if (!m) continue;
    months.push({ m, salary: ms.n(r, 1), extra: ms.n(r, 2), income: ms.n(r, 3), loan: ms.n(r, 4), card: ms.n(r, 5), fixed: ms.n(r, 6), expense: ms.n(r, 7), balance: ms.n(r, 8), driveNeed: ms.n(r, 9) });
  }
  const set = reader(XLSX, wb, '설정');
  let birth = null; for (let r = 1; r <= 40; r++) if (/출생/.test(set.s(r, 0))) { birth = set.n(r, 1); break; }

  // 대시보드 통장별 이체금액: 엑셀에서 고른 달(D5)만 계산되어 있음
  const db = reader(XLSX, wb, '대시보드');
  const tm = ym(db.v(5, 3));
  let transfer = null;
  if (tm) {
    const find = (label, from) => { for (let r = from; r <= db.maxRow; r++) if (db.s(r, 1) === label) return r; return 0; };
    const cH = find('카드', 40), bH = find('통장', cH || 40);
    const cards = [], banks = [];
    if (cH) for (let r = cH + 1; r <= db.maxRow; r++) { const k = db.s(r, 1); if (!k || k === '합계') break; cards.push({ name: k, bank: db.s(r, 2), inst: db.n(r, 3) || 0, fixed: db.n(r, 4) || 0, drive: db.n(r, 5) || 0, total: db.n(r, 6) || 0 }); }
    if (bH) for (let r = bH + 1; r <= db.maxRow; r++) { const k = db.s(r, 1); if (k === '합계' || k === '검산') break; if (!k) continue; const t = db.n(r, 5) || 0; if (t) banks.push({ name: k, loan: db.n(r, 2) || 0, fixed: db.n(r, 3) || 0, card: db.n(r, 4) || 0, total: t }); }
    const ck = find('검산', bH || 40);
    transfer = { m: tm, cards, banks, check: ck ? db.s(ck, 2) : '' };
  }
  return { schema: 2, months, birth, transfer };
}

module.exports = { extractSettle, extractHouse };
