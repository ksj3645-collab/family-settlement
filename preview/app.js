/* 대리운전 정산 v2 – 가족 공유 앱
 * 화면 구성(목적 중심): 이번 주(얼마 더 벌어야 하나·누구에게 얼마 보내나) / 이번 달(돈의 흐름·각자 받을 돈) / 고정비(지급·남은 회차) / 송금 기록 */
(function () {
  'use strict';
  const DATA_URL = 'data.enc.json';
  const LS = { pw: 'preview.settle.pw', env: 'preview.settle.env', gh: 'preview.settle.gh', view: 'preview.settle.view', section: 'preview.section' };
  const $ = (s, el) => (el || document).querySelector(s);
  const main = $('#main');
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  const S = { env: null, data: null, pw: null, month: null, weekIdx: 0, tab: 'week', fxWho: 'all', section: 'settle' };
  S.section = store.get(LS.section) || 'books';
  // 가족 로그인(family.js) → 부모: 정산·여행·독서 / 아이: 여행·독서. 정산은 가족 비밀번호로 한 번 더 잠김
  let famMod = null, famState = null, famKey = '';
  const loadFamily = () => famMod ? Promise.resolve(famMod) : import('./family.js').then(m => m.initFamily().then(() => (famMod = m)));
  const signedIn = () => famState && famState.state === 'in' && famState.name;
  // 여행·독서 메뉴는 처음 열 때만 불러옴
  let travelMod = null, booksMod = null;
  const loadTravel = () => travelMod ? Promise.resolve(travelMod) : import('./travel.js').then(m => (travelMod = m));
  const loadBooks = () => booksMod ? Promise.resolve(booksMod) : import('./books.js').then(m => (booksMod = m));
  // 성진 전용 'Monthly · 월 운용'(2026-12-15): roles/owner 가 읽히는 계정에만 메뉴가 보이고, 값은 Firestore owner 컬렉션(성진만 읽기)
  let dashMod = null;
  const loadDash = () => dashMod ? Promise.resolve(dashMod) : import('./dash.js').then(m => (dashMod = m));
  // 대리운전 정산(2026-12-17 새 정산 파일, 한 달 단위): Firestore settle/data, 부모만 읽기. 가족 비밀번호 화면은 쓰지 않음
  let settleMod = null;
  const loadSettle = () => settleMod ? Promise.resolve(settleMod) : import('./settle.js').then(m => (settleMod = m));
  // 성진 전용 '대리운전 입력'(2026-12-16): PC에서 일일 수입·송금 기록 입력 → PC 자동반영이 엑셀에 적음
  let driveMod = null;
  const loadDrive = () => driveMod ? Promise.resolve(driveMod) : import('./drive.js').then(m => (driveMod = m));
  const SECTIONS = [['dash', 'Monthly'], ['drive', '입력'], ['settle', '대리운전 정산'], ['travel', '여행'], ['books', '독서']];
  const TITLES = { settle: '대리운전 정산', dash: '월 운용', drive: '대리운전 입력', travel: '우리 가족 여행', books: '우리집 책장' };
  const allowed = () => famState && famState.role === 'parent' ? (famState.owner ? ['dash', 'drive', 'settle', 'travel', 'books'] : ['settle', 'travel', 'books']) : ['travel', 'books'];
  function renderSections() {
    const el = $('#sections'); if (!el) return;
    el.hidden = !signedIn();
    el.innerHTML = SECTIONS.filter(([k]) => allowed().includes(k)).map(([k, t]) => `<button data-sec="${k}" aria-pressed="${S.section === k}">${k === 'settle' && allowed().length > 3 ? '대리운전' : t}</button>`).join('');
    el.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => {
      if (S.section === b.dataset.sec) { if (travelMod && S.section === 'travel') { travelMod.backToList(); render(); } if (booksMod && S.section === 'books') { booksMod.backToTop(); render(); } return; }
      S.section = b.dataset.sec; store.set(LS.section, S.section); render(); window.scrollTo({ top: 0 });
    });
    $('.brand h1').textContent = TITLES[S.section] || '가족노트';
    $('#stamp').hidden = true;
    const foot = $('.foot'); if (foot) foot.hidden = true;
  }
  try { const v = JSON.parse(store.get(LS.view) || '{}'); if (v.tab) S.tab = v.tab; } catch (e) { }

  // 스킨: ?skin= 으로 미리보기, 없으면 저장값 → 기본값
  const DEFAULT_SKIN = 'sky';
  (function () {
    const q = new URLSearchParams(location.search).get('skin');
    const skin = q || store.get('settle.skin') || DEFAULT_SKIN;
    document.documentElement.dataset.skin = skin;
  })();

  // ---------- 형식 ----------
  const won = n => (Math.round(n || 0)).toLocaleString('ko-KR');
  const man = n => { const v = Math.round((n || 0) / 1000); return v ? (v / 10).toFixed(v % 10 ? 1 : 0) : '0'; }; // 만원 단위(소수 1자리)
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = iso => { const [, m, d] = iso.split('-'); return (+m) + '.' + (+d); };
  const ym = k => { const [y, m] = k.split('-'); return y + '년 ' + (+m) + '월'; };
  const DOW = '일월화수목금토';
  const pct = (a, b) => b > 0 ? Math.max(0, Math.min(100, a / b * 100)) : (a > 0 ? 100 : 0);
  function stampTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function todayISO() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function addDays(iso, n) { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function weekNo(w) { const [y, m, d] = w.start.split('-').map(Number); return Math.ceil((d + new Date(y, m - 1, 1).getDay()) / 7); }
  function nextMonthFirst(k) { let [y, m] = k.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return y + '-' + String(m).padStart(2, '0') + '-01'; }
  function monthsBetween(a, b) { const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number); return (y2 - y1) * 12 + (m2 - m1); }
  const NAME = { ar: '강아라', sj: '김성진' };

  // ---------- 데이터 파생 ----------
  const months = () => [...new Set(S.data.weeks.map(w => w.month))];
  const weeksOf = m => S.data.weeks.filter(w => w.month === m);
  const dayIncome = d => d.point + d.cash + d.acct;
  function paid(month, until) {
    let ar = 0, sj = 0;
    for (const p of S.data.payments) if (p.month === month && (!until || p.date <= until)) { ar += p.ar; sj += p.sj; }
    return { ar, sj };
  }
  // 주 목표(앱 계산): 이번 주 시작 전 남은 필요액 ÷ 이달 남은 주 수, 천원 올림
  function weekPlan(ws, i) {
    const w = ws[i];
    const before = w.monthCum - w.income;
    const remainBefore = Math.max(w.target - before, 0);
    const left = ws.length - i;
    const need = Math.ceil(remainBefore / left / 1000) * 1000;
    const got = w.income;
    const t = todayISO();
    let daysLeft = 0;
    if (t < w.start) daysLeft = 7; else if (t <= w.end) daysLeft = Math.round((new Date(w.end) - new Date(t)) / 864e5) + 1;
    const short = Math.max(need - got, 0);
    const state = t > w.end ? (got >= need ? 'ok' : 'miss') : (t >= w.start ? 'now' : 'next');
    return { need, got, short, daysLeft, perDay: daysLeft ? Math.ceil(short / daysLeft / 1000) * 1000 : 0, state, remainBefore, left };
  }
  function fixedItemsFor(month) {
    const first = month + '-01', next = nextMonthFirst(month);
    return S.data.fixedItems.filter(it => it.start < next && it.end >= first && it.amt > 0 && !(it.who === 'ar' && month === S.data.excludeAraMonth));
  }
  function fixedStatus(month, w, until) {
    const p = paid(month, until), out = {};
    for (const who of ['ar', 'sj']) {
      const carry = w[who + 'Carry'] || 0;
      const list = [];
      if (carry > 0) list.push({ name: '이전 달 미송금', amt: carry, who, carry: true });
      fixedItemsFor(month).filter(i => i.who === who).forEach(i => list.push(Object.assign({}, i)));
      let left = p[who];
      for (const it of list) {
        it.paid = Math.min(it.amt, Math.max(left, 0)); left -= it.paid; it.remain = it.amt - it.paid;
        if (!it.carry) { it.left = monthsBetween(month, it.end.slice(0, 7)); it.total = monthsBetween(it.start.slice(0, 7), it.end.slice(0, 7)) + 1; }
      }
      const need = w[who + 'Fixed'] + carry;
      out[who] = { list, need, paid: Math.min(p[who], need), itemSum: list.reduce((a, b) => a + b.amt, 0) };
    }
    return out;
  }
  // 이달 돈의 흐름: 수입 → 운영비 → 아라 고정비 → 성진 고정비 → 남은 돈 6:4
  function monthFlow(m) {
    const ws = weeksOf(m), lw = ws[ws.length - 1];
    const income = lw.monthCum;
    const general = ws.reduce((a, w) => a + w.costGeneral, 0);
    const endCost = lw.sjChargePay + lw.arTollPay;
    const arNeed = lw.arFixed + (ws[0].arCarry || 0), sjNeed = lw.sjFixed + (ws[0].sjCarry || 0);
    let avail = income - general - endCost;
    const arGot = Math.max(Math.min(avail, arNeed), 0); avail -= arGot;
    const sjGot = Math.max(Math.min(avail, sjNeed), 0); avail -= sjGot;
    const rest = Math.max(avail, 0);
    const excelSplit = lw.sjProfitCum + lw.arProfitCum > 0;
    const sjP = excelSplit ? lw.sjProfitCum : Math.round(rest * 0.6), arP = excelSplit ? lw.arProfitCum : rest - Math.round(rest * 0.6);
    const shortage = Math.max(general + endCost + arNeed + sjNeed - income, 0);
    return { ws, lw, income, general, endCost, arNeed, sjNeed, arGot, sjGot, rest, sjP, arP, excelSplit, shortage };
  }
  function statusBadge(p, need) {
    if (need <= 0) return '<span class="badge">해당 없음</span>';
    if (p >= need) return '<span class="badge ok">✓ 완료</span>';
    if (p > 0) return '<span class="badge warn">일부</span>';
    return '<span class="badge bad">미지급</span>';
  }

  // ---------- 공통 상단 ----------
  function renderStamp() {
    const d = S.data;
    $('#stamp').innerHTML = d ? `<span class="dot"></span>엑셀 저장 ${stampTime(d.excelSavedAt)} · 앱 반영 ${stampTime(d.generatedAt)}` : '';
  }
  function monthNav() {
    const ms = months(), i = ms.indexOf(S.month);
    return `<div class="mnav"><h2>${ym(S.month)}</h2><div class="arrows">
      <button data-mv="-1" ${i <= 0 ? 'disabled' : ''} aria-label="이전 달">‹</button>
      <button data-mv="today" aria-label="오늘">오늘</button>
      <button data-mv="1" ${i >= ms.length - 1 ? 'disabled' : ''} aria-label="다음 달">›</button></div></div>`;
  }
  function weekChips(ws) {
    return `<div class="chips">${ws.map((w, i) => {
      const p = weekPlan(ws, i);
      const dot = p.state === 'ok' ? 'ok' : p.state === 'miss' ? 'miss' : p.state === 'now' ? 'now' : '';
      return `<button class="chip" data-wk="${i}" aria-pressed="${i === S.weekIdx}"><b><i class="${dot}"></i>${weekNo(w)}주차</b><span>${md(w.start)}~${md(w.end)}</span></button>`;
    }).join('')}</div>`;
  }

  function render() {
    renderStamp();
    if (!signedIn()) return;
    if (!allowed().includes(S.section)) S.section = allowed()[0];
    renderSections();
    renderTabbar();
    if (S.section !== 'travel' && travelMod) travelMod.unmount();
    if (S.section !== 'books' && booksMod) booksMod.unmount();
    if (S.section !== 'dash' && dashMod) dashMod.unmount();
    if (S.section !== 'drive' && driveMod) driveMod.unmount();
    if (S.section !== 'settle' && settleMod) settleMod.unmount();
    if (['travel', 'books', 'dash', 'drive', 'settle'].includes(S.section)) {
      main.innerHTML = '<div class="empty">여는 중입니다…</div>';
      const sec = S.section;
      (sec === 'travel' ? loadTravel() : sec === 'books' ? loadBooks() : sec === 'drive' ? loadDrive() : sec === 'settle' ? loadSettle() : loadDash()).then(m => { if (S.section === sec) m.mount(main); }).catch(e => { main.innerHTML = `<div class="empty">메뉴를 열지 못했습니다. 인터넷 연결을 확인하세요.<br>${esc(e.message)}</div>`; });
      return;
    }
    if (!S.data) { if (!S.loading) { S.loading = true; load(true).finally(() => { S.loading = false; }); } return; }
    if (!S.month || !months().includes(S.month)) pickDefault();
    const ws = weeksOf(S.month);
    if (S.weekIdx >= ws.length) S.weekIdx = ws.length - 1;
    let html = monthNav();
    if (S.tab === 'week') html += weekChips(ws) + viewWeek(ws, S.weekIdx);
    else if (S.tab === 'month') html += viewMonth(S.month);
    else if (S.tab === 'fixed') html += viewFixed(S.month);
    else html += viewPay(S.month);
    main.innerHTML = html;
    renderTabbar();
    bind();
  }

  // ---------- 이번 주 ----------
  function viewWeek(ws, i) {
    const w = ws[i], p = weekPlan(ws, i);
    const fc = w.hasForecast ? '<span class="badge warn">예상 포함</span>' : '';
    const monthDone = w.remain <= 0 && w.target > 0;
    let hero;
    if (p.state === 'ok' || p.state === 'miss') {
      hero = `<div class="eyebrow">${weekNo(w)}주차 결과 ${fc}</div>
        <div class="big num">${won(p.got)}<small>원</small></div>
        <div class="sub">주 목표 ${won(p.need)}원 · ${p.got >= p.need ? '달성 ✓' : won(p.need - p.got) + '원 부족'}</div>`;
    } else if (monthDone) {
      hero = `<div class="eyebrow">이번 달 필요한 돈은 다 모였어요</div>
        <div class="big num">+${won(w.monthCum - w.target)}<small>원</small></div>
        <div class="sub">지금부터 버는 돈은 김성진 60% · 강아라 40%로 나눕니다</div>`;
    } else {
      hero = `<div class="eyebrow">${weekNo(w)}주차에 더 벌어야 할 돈 ${fc}</div>
        <div class="big num">${won(p.short)}<small>원</small></div>
        <div class="sub">${p.daysLeft ? `남은 ${p.daysLeft}일 · 하루 ${won(p.perDay)}원씩` : '이번 주 마감'}</div>`;
    }
    const days = [];
    for (let k = 0; k < 7; k++) {
      const d = addDays(w.start, k);
      const r = S.data.daily.find(x => x.d === d);
      days.push({ d, v: r ? dayIncome(r) : 0, fc: r && r.kind === '예상' && dayIncome(r) > 0 });
    }
    const goal = S.data.dailyGoal;
    const maxV = Math.max(goal || 0, ...days.map(x => x.v), 1);
    const t = todayISO();
    const bars = `<div class="days">${goal ? `<div class="goal-line" style="bottom:${(goal / maxV * 100 * 0.78 + 14).toFixed(1)}%"><span>일 목표 ${man(goal)}만</span></div>` : ''}
      ${days.map(x => `<div class="day ${x.d === t ? 'today' : ''}"><span class="v">${x.v ? man(x.v) : ''}</span><div class="b ${x.v ? (x.fc ? 'fc' : '') : 'zero'}" style="height:${(x.v / maxV * 78).toFixed(1)}%"></div><span class="l">${DOW[new Date(x.d + 'T00:00:00').getDay()]}</span></div>`).join('')}</div>`;
    const sendAr = w.arUnpaid, sendSj = w.sjUnpaid;
    return `
      <section class="hero">
        ${hero}
        <div class="bar"><i style="width:${pct(p.got, p.need).toFixed(1)}%"></i></div>
        <div class="row"><span>이번 주 번 돈 <b class="num">${won(p.got)}</b></span><span>주 목표 <b class="num">${won(p.need)}</b></span></div>
        <div class="grid3">
          <div><span>이달 누적</span><b class="num">${won(w.monthCum)}</b></div>
          <div><span>이달 필요</span><b class="num">${won(w.target)}</b></div>
          <div><span>이달 남은 돈</span><b class="num">${won(w.remain)}</b></div>
        </div>
      </section>

      <section class="card">
        <div class="ch"><h3>요일별 운행 수입</h3><small>단위 만원${days.some(x => x.fc) ? ' · 빗금 = 예상' : ''}</small></div>
        ${bars}
        <div class="note">용품·기타 ${won(w.costGeneral)}원${w.charge + w.toll ? ` · 월말 충전·톨비 ${won(w.charge + w.toll)}원` : ''} 차감 → 정산 대상 <b>${won(w.net)}원</b></div>
      </section>

      <div class="sec">이번 주 보낼 돈 <span style="font-weight:500">· ${md(w.end)}까지 송금 기준</span></div>
      <div class="people">${personCard('ar', sendAr, w)}${personCard('sj', sendSj, w)}</div>
      <p class="note">아직 안 보낸 고정비·충전비·톨비·배분금을 모두 포함한 금액입니다. 누르면 구성을 볼 수 있어요.</p>
      <details class="order"><summary>주 목표는 이렇게 계산해요</summary><ol>
        <li>이번 주 시작 전까지 이달에 더 필요했던 돈: ${won(p.remainBefore)}원</li>
        <li>이달 남은 주 수(이번 주 포함): ${p.left}주</li>
        <li>나눈 값을 천원 단위로 올림 → 주 목표 ${won(p.need)}원</li>
        <li>이달 필요한 돈 = 마이너스 안 나게 대리운전으로 벌어야 할 돈 (엑셀 월정산 기준)</li></ol></details>`;
  }
  function personCard(who, amt, w) {
    const total = w[who + 'Total'], p = total - amt;
    return `<button class="person ${who}" data-person="${who}"><div class="who"><span class="av ${who}">${NAME[who][1]}</span>${NAME[who]}</div>
      <div class="amt num">${won(amt)}<small class="u">원</small></div>
      <div class="hint">${amt > 0 ? '보낼 돈' : '모두 보냄 ✓'}</div>
      <div class="mini ${who}"><i style="width:${pct(Math.max(p, 0), total).toFixed(1)}%"></i></div></button>`;
  }

  // ---------- 이번 달 ----------
  function viewMonth(m) {
    const f = monthFlow(m), lw = f.lw, p = paid(m, null);
    const md0 = S.data.daily.filter(d => d.d.slice(0, 7) === m);
    const workDays = md0.filter(d => dayIncome(d) > 0);
    const calInc = workDays.reduce((a, d) => a + dayIncome(d), 0);
    const parts = [
      ['운영비(용품·기타)', f.general, 'var(--faint)'], ['충전·톨비', f.endCost, 'var(--warn)'],
      ['강아라 고정비', f.arGot, 'var(--ar)'], ['김성진 고정비', f.sjGot, 'var(--sj)'], ['남은 돈(6:4)', f.rest, 'var(--ok)']
    ];
    const base = Math.max(f.income, f.general + f.endCost + f.arNeed + f.sjNeed, 1);
    const flowBar = `<div class="flow">${parts.map(([, v, c]) => v > 0 ? `<i style="width:${(v / base * 100).toFixed(2)}%;background:${c}"></i>` : '').join('')}</div>`;
    const people = ['ar', 'sj'].map(who => {
      const total = lw[who + 'Total'], pp = p[who], left = Math.max(total - pp, 0);
      return `<div class="card" style="margin:0"><div class="who" style="display:flex;gap:6px;align-items:center;font-weight:800"><span class="av ${who}">${NAME[who][1]}</span>${NAME[who]}</div>
        <div class="kv" style="padding:8px 0 2px"><span style="color:var(--muted);font-size:12.5px">받을 돈</span><b class="num">${won(total)}</b></div>
        <div class="kv" style="padding:2px 0"><span style="color:var(--muted);font-size:12.5px">보낸 돈</span><b class="num">${won(pp)}</b></div>
        <div class="mini ${who}"><i style="width:${pct(pp, total).toFixed(1)}%"></i></div>
        <div style="margin-top:8px;font-size:13px;font-weight:800;color:var(--${who})">${left ? '남은 ' + won(left) + '원' : '모두 보냄 ✓'}</div></div>`;
    }).join('');
    // 달력
    const first = new Date(m + '-01T00:00:00'), dim = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const goal = S.data.dailyGoal, t = todayISO();
    let cal = '<div class="cal">' + [...DOW].map(x => `<div class="h">${x}</div>`).join('');
    for (let k = 0; k < first.getDay(); k++) cal += '<div class="cell blank"></div>';
    for (let d = 1; d <= dim; d++) {
      const iso = m + '-' + String(d).padStart(2, '0');
      const r = S.data.daily.find(x => x.d === iso); const v = r ? dayIncome(r) : 0;
      const a = goal ? Math.min(v / goal, 1.4) / 1.4 : (v ? 0.7 : 0);
      const bg = v ? `background:color-mix(in srgb, var(--pri) ${Math.round(18 + a * 62)}%, var(--card))` : '';
      cal += `<div class="cell ${r && r.kind === '예상' && v ? 'fc' : ''} ${iso === t ? 'today' : ''}" style="${bg}"><span>${d}</span><b>${v ? man(v) : ''}</b></div>`;
    }
    cal += '</div>';
    const wkRows = f.ws.map((w, i) => { const pl = weekPlan(f.ws, i);
      return `<div class="wk" data-gowk="${i}"><span class="n">${weekNo(w)}주</span><span style="color:var(--muted)">${md(w.start)}~${md(w.end)}${w.hasForecast ? ' · 예상' : ''}</span>
        <span class="r num"><b>${won(w.income)}</b><small>목표 ${won(pl.need)} ${w.income >= pl.need && pl.need ? '✓' : ''}</small></span></div>`; }).join('');
    return `
      <section class="hero">
        <div class="eyebrow">${ym(m)} 운행 수입 ${f.ws.some(w => w.hasForecast) ? '· 예상 포함' : ''}</div>
        <div class="big num">${won(f.income)}<small>원</small></div>
        <div class="sub">${f.shortage ? `필요한 돈까지 ${won(f.shortage)}원 부족` : `필요한 돈 ${won(lw.target)}원 달성 ✓`}</div>
        <div class="bar"><i style="width:${pct(f.income, lw.target).toFixed(1)}%"></i></div>
        <div class="grid3">
          <div><span>운행일</span><b class="num">${workDays.length}일</b></div>
          <div><span>하루 평균</span><b class="num">${workDays.length ? won(calInc / workDays.length) : 0}</b></div>
          <div><span>최고일</span><b class="num">${workDays.length ? won(Math.max(...workDays.map(dayIncome))) : 0}</b></div>
        </div>
      </section>

      <section class="card">
        <div class="ch"><h3>이달 번 돈은 이렇게 나뉘어요</h3>${f.excelSplit ? '<span class="badge ok">월말 확정</span>' : '<span class="badge warn">진행 중</span>'}</div>
        ${flowBar}
        <div class="legend">
          ${parts.map(([k, v, c]) => `<div class="lg"><span class="k"><i style="background:${c}"></i>${k}</span><b class="num">${won(v)}</b></div>`).join('')}
          ${f.rest ? `<div class="lg sub"><span>→ 김성진 60%</span><span class="num">${won(f.sjP)}</span></div><div class="lg sub"><span>→ 강아라 40%</span><span class="num">${won(f.arP)}</span></div>` : ''}
          ${f.shortage ? `<div class="lg"><span class="k" style="color:var(--bad)"><i style="background:var(--bad)"></i>아직 못 채운 돈</span><b class="num" style="color:var(--bad)">${won(f.shortage)}</b></div>` : ''}
        </div>
        <p class="note">순서: 운영비 → 강아라 고정비 → 김성진 고정비 → 남은 돈 6:4. ${f.excelSplit ? '' : '배분은 월말에 확정되며, 지금 값은 현재 입력 기준 예상입니다.'}</p>
      </section>

      <div class="sec">각자 받을 돈</div>
      <div class="people">${people}</div>

      <section class="card" style="margin-top:12px">
        <div class="ch"><h3>운행 달력</h3><small>만원${goal ? ` · 진할수록 일 목표(${man(goal)}만) 이상` : ''}</small></div>
        ${cal}
      </section>
      <section class="card"><div class="ch"><h3>주별 수입</h3><small>목표는 앱 계산</small></div>${wkRows}</section>`;
  }

  // ---------- 고정비 ----------
  function viewFixed(m) {
    const ws = weeksOf(m), lw = ws[ws.length - 1];
    const fx = fixedStatus(m, Object.assign({}, lw, { arCarry: ws[0].arCarry, sjCarry: ws[0].sjCarry }), null);
    const sum = ['ar', 'sj'].map(who => { const f = fx[who];
      return `<div class="card" style="margin:0"><div style="display:flex;justify-content:space-between;align-items:center"><span class="badge ${who}">${NAME[who]}</span>${statusBadge(f.paid, f.need)}</div>
        <div style="font-size:22px;font-weight:900;margin:10px 0 2px" class="num">${won(f.need - f.paid)}<small class="u">원</small></div>
        <div style="font-size:11.5px;color:var(--muted)">남음 · 필요 ${won(f.need)} 중 ${won(f.paid)} 지급</div>
        <div class="mini ${who}"><i style="width:${pct(f.paid, f.need).toFixed(1)}%"></i></div></div>`; }).join('');
    const whos = S.fxWho === 'all' ? ['ar', 'sj'] : [S.fxWho];
    const lists = whos.map(who => `<section class="card"><div class="ch"><h3>${NAME[who]} 고정비</h3><small>${fx[who].list.length}개 · 위에서부터 지급</small></div>
      ${fx[who].list.map(it => `<div class="item"><span class="nm">${esc(it.name)}</span><span class="am num">${won(it.amt)}</span>
        <span class="meta">${it.carry ? '전월에서 넘어온 금액' : (it.left === 0 ? '<b style="color:var(--pri)">이번 달 마지막</b>' : `${it.left}회 남음 · ${it.end.slice(0, 7).replace('-', '.')}까지`)}</span>
        <span class="st">${it.remain <= 0 ? '<span class="badge ok">✓ 지급</span>' : it.paid ? `<span class="badge warn">${won(it.remain)} 남음</span>` : '<span class="badge bad">미지급</span>'}</span></div>`).join('') || '<div class="empty">이번 달 고정비가 없습니다.</div>'}
      ${fx[who].itemSum !== fx[who].need ? `<div class="callout">항목 합계 ${won(fx[who].itemSum)}원과 엑셀 필요액 ${won(fx[who].need)}원이 다릅니다. 엑셀 '대리운전 고정비' 탭을 확인하세요.</div>` : ''}</section>`).join('');
    return `<div class="fx-sum">${sum}</div>
      <div class="seg">${[['all', '모두'], ['ar', '강아라'], ['sj', '김성진']].map(([k, t]) => `<button data-fx="${k}" aria-pressed="${S.fxWho === k}">${t}</button>`).join('')}</div>
      ${lists}<p class="note">송금 기록의 금액을 이월금 → 고정비 목록 순서로 채워서 지급 여부를 표시합니다.</p>`;
  }

  // ---------- 송금 ----------
  function viewPay(m) {
    const list = S.data.payments.filter(p => p.month === m).sort((a, b) => a.date < b.date ? 1 : -1);
    const ws = weeksOf(m), lw = ws[ws.length - 1], tot = paid(m, null);
    const all = S.data.payments.slice().sort((a, b) => a.date < b.date ? 1 : -1).slice(0, 3);
    return `<div class="people" style="margin-bottom:12px">${['ar', 'sj'].map(who => `<div class="card" style="margin:0"><span class="badge ${who}">${NAME[who]}</span>
        <div style="font-size:22px;font-weight:900;margin:10px 0 2px" class="num">${won(tot[who])}<small class="u">원</small></div>
        <div style="font-size:11.5px;color:var(--muted)">${ym(m)} 정산분 송금 / 받을 돈 ${won(lw[who + 'Total'])}</div>
        <div class="mini ${who}"><i style="width:${pct(tot[who], lw[who + 'Total']).toFixed(1)}%"></i></div></div>`).join('')}</div>
      <section class="card"><div class="ch"><h3>${ym(m)} 정산분 송금 기록</h3><small>${list.length}건</small></div>
        ${list.length ? list.map(p => `<div class="pay"><span class="d">${md(p.date)}</span><span class="amts num">${p.ar ? `<span class="badge ar">아라 ${won(p.ar)}</span> ` : ''}${p.sj ? `<span class="badge sj">성진 ${won(p.sj)}</span>` : ''}</span>${p.memo ? `<span class="memo">${esc(p.memo)}</span>` : ''}</div>`).join('') : '<div class="empty">아직 이 달 정산분 송금 기록이 없습니다.</div>'}
      </section>
      ${!list.length && all.length ? `<section class="card"><div class="ch"><h3>최근 송금</h3></div>${all.map(p => `<div class="pay"><span class="d">${md(p.date)}</span><span class="amts num">${p.ar ? `<span class="badge ar">아라 ${won(p.ar)}</span> ` : ''}${p.sj ? `<span class="badge sj">성진 ${won(p.sj)}</span>` : ''}</span><span class="memo">${ym(p.month)} 정산분${p.memo ? ' · ' + esc(p.memo) : ''}</span></div>`).join('')}</section>` : ''}
      <p class="note">엑셀 '지급기록' 탭에 입력한 실제 송금입니다. 정산월 기준으로 묶어 보여줍니다.</p>`;
  }

  function personSheet(who) {
    const ws = weeksOf(S.month), w = ws[S.weekIdx];
    const p = paid(S.month, w.end)[who];
    const fixed = w[who + 'Fixed'], carry = w[who + 'Carry'] || 0;
    const cost = who === 'sj' ? w.sjChargePay : w.arTollPay, profit = who === 'sj' ? w.sjProfitCum : w.arProfitCum;
    openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div>
      <h3>${NAME[who]}에게 보낼 돈</h3><p class="note" style="margin:0 0 10px">${ym(S.month)} · ${md(w.end)}까지 송금 기준</p>
      ${carry ? `<div class="kv"><span>전월 미송금</span><b class="num">${won(carry)}</b></div>` : ''}
      <div class="kv"><span>고정비</span><b class="num">${won(fixed)}</b></div>
      <div class="kv"><span>${who === 'sj' ? '충전비' : '톨비'} ${w.chargeDone && w.tollDone ? '' : '(예상)'}</span><b class="num">${won(cost)}</b></div>
      <div class="kv"><span>남은 돈 배분 ${who === 'sj' ? '60%' : '40%'}</span><b class="num">${won(profit)}</b></div>
      <div class="kv total"><span>이달 받을 돈</span><b class="num">${won(w[who + 'Total'])}</b></div>
      <div class="kv"><span>이미 보낸 돈</span><b class="num">−${won(p)}</b></div>
      <div class="kv total"><span>지금 보낼 돈</span><b class="num" style="color:var(--${who})">${won(w[who + 'Unpaid'])}원</b></div>
      ${w.hasForecast ? '<div class="callout">예상 입력이 포함되어 실제 운행 후 달라질 수 있습니다.</div>' : ''}`);
    $('#sheet').querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheet);
  }

  function pickDefault() {
    const t = todayISO(), all = S.data.weeks;
    const w = all.find(x => x.start <= t && x.end >= t) || [...all].reverse().find(x => x.start <= t) || all[0];
    S.month = w.month; S.weekIdx = weeksOf(w.month).indexOf(w);
  }

  const TABS = [['week', '이번 주', '<path d="M4 6h16M4 12h10M4 18h7" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>'],
    ['month', '이번 달', '<rect x="4" y="5" width="16" height="15" rx="3" stroke="currentColor" stroke-width="2" fill="none"/><path d="M4 10h16M9 3v4M15 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'],
    ['fixed', '고정비', '<path d="M5 7h14v12H5zM9 7V5h6v2" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'],
    ['pay', '송금', '<path d="M4 12h13M13 7l5 5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>']];
  function renderTabbar() {
    let tb = $('#tabbar');
    if (!tb) { tb = document.createElement('nav'); tb.id = 'tabbar'; tb.className = 'tabbar'; document.body.appendChild(tb); }
    tb.hidden = true; // 예전 주 단위 정산 탭(새 정산은 settle.js 가 자체 탭을 씀)
    tb.innerHTML = '<div class="in">' + TABS.map(([k, t, ic]) => `<button data-tab="${k}" aria-selected="${S.tab === k}"><svg viewBox="0 0 24 24">${ic}</svg>${t}</button>`).join('') + '</div>';
    tb.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; store.set(LS.view, JSON.stringify({ tab: S.tab })); render(); window.scrollTo({ top: 0 }); });
  }

  function bind() {
    main.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => {
      if (b.dataset.mv === 'today') { pickDefault(); return render(); }
      const ms = months(), i = ms.indexOf(S.month) + (+b.dataset.mv);
      if (ms[i]) { S.month = ms[i]; const ws = weeksOf(S.month), t = todayISO(); const k = ws.findIndex(x => x.start <= t && x.end >= t); S.weekIdx = k >= 0 ? k : 0; render(); }
    });
    main.querySelectorAll('[data-wk]').forEach(b => b.onclick = () => { S.weekIdx = +b.dataset.wk; render(); });
    main.querySelectorAll('[data-gowk]').forEach(b => b.onclick = () => { S.weekIdx = +b.dataset.gowk; S.tab = 'week'; render(); window.scrollTo({ top: 0 }); });
    main.querySelectorAll('[data-person]').forEach(b => b.onclick = () => personSheet(b.dataset.person));
    main.querySelectorAll('[data-fx]').forEach(b => b.onclick = () => { S.fxWho = b.dataset.fx; render(); });
  }

  // ---------- 시트(하단 패널) ----------
  function openSheet(html) {
    const sh = $('#sheet'); sh.innerHTML = html; sh.hidden = false; $('#sheetBg').hidden = false;
    sh.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheet);
    return sh;
  }
  function closeSheet() { $('#sheet').hidden = true; $('#sheetBg').hidden = true; $('#sheet').innerHTML = ''; }
  $('#sheetBg').onclick = closeSheet;
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheet(); });

  // ---------- 잠금/불러오기 ----------
  async function fetchEnv() {
    try {
      const r = await fetch(DATA_URL + '?t=' + Date.now(), { cache: 'no-store' });
      if (r.status === 404) return { missing: true };
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const env = await r.json(); store.set(LS.env, JSON.stringify(env)); return { env };
    } catch (e) {
      const cached = store.get(LS.env);
      if (cached) return { env: JSON.parse(cached), offline: true };
      return { error: e };
    }
  }

  function lockView(msg) {
    renderStamp();
    main.innerHTML = `<div class="lock">
      <h2>가족 비밀번호</h2>
      <p>정산 자료는 암호화되어 있습니다. 가족 비밀번호를 입력하세요.</p>
      <input class="input" id="pw" type="password" autocomplete="current-password" placeholder="비밀번호" enterkeyhint="go">
      <label class="check"><input type="checkbox" id="remember" checked> 이 기기에서 기억하기</label>
      <div class="err" id="err">${esc(msg || '')}</div>
      <button class="btn" id="unlock">열기</button>
    </div>`;
    const go = async () => {
      const pw = $('#pw').value; if (!pw) return;
      $('#unlock').disabled = true; $('#err').textContent = '확인 중…';
      try {
        S.data = await SettleCrypto.decryptJSON(S.env, pw); S.pw = pw;
        if ($('#remember').checked) store.set(LS.pw, pw); else store.del(LS.pw);
        render();
      } catch (e) { $('#err').textContent = '비밀번호가 맞지 않습니다.'; $('#unlock').disabled = false; }
    };
    $('#unlock').onclick = go; $('#pw').onkeydown = e => { if (e.key === 'Enter') go(); };
    setTimeout(() => $('#pw') && $('#pw').focus(), 50);
  }

  function emptyView(text) {
    renderStamp();
    main.innerHTML = `<div class="lock"><h2>아직 올린 자료가 없습니다</h2><p>${esc(text || '관리자가 메뉴 → 데이터 업데이트에서 엑셀을 올리면 표시됩니다.')}</p><button class="btn" id="goAdmin">데이터 업데이트</button></div>`;
    $('#goAdmin').onclick = adminSheet;
  }

  async function load(silent) {
    const res = await fetchEnv();
    if (res.missing) { S.env = null; S.data = null; return emptyView(); }
    if (res.error) { if (!S.data) emptyView('자료를 불러오지 못했습니다. 인터넷 연결을 확인하세요.'); return; }
    const changed = !S.env || S.env.ct !== res.env.ct;
    S.env = res.env;
    if (!changed && S.data) { if (!silent) toast('최신 자료입니다'); return; }
    const pw = S.pw || store.get(LS.pw);
    if (pw) {
      try { S.data = await SettleCrypto.decryptJSON(S.env, pw); S.pw = pw; render(); if (!silent && changed) toast('새 자료를 불러왔습니다'); return; }
      catch (e) { store.del(LS.pw); S.pw = null; S.data = null; return lockView('비밀번호가 바뀌었습니다. 새 비밀번호를 입력하세요.'); }
    }
    lockView();
  }

  function toast(t) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.style.cssText = 'position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--text);color:var(--bg);padding:10px 16px;border-radius:20px;font-size:13.5px;z-index:20;transition:opacity .3s'; document.body.appendChild(el); }
    el.textContent = t; el.style.opacity = 1; clearTimeout(el._t); el._t = setTimeout(() => el.style.opacity = 0, 1800);
  }

  // ---------- 메뉴 ----------
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
  $('#btnRefresh').onclick = () => load(false);
  $('#btnMenu').onclick = () => {
    const sh = openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div><h3>메뉴</h3>
      <div class="menu-list" style="margin-top:10px">
        <button data-act="install">홈 화면에 설치하기</button>
        ${famState && famState.role === 'parent' ? `<button data-act="admin">데이터 업데이트 (관리자)</button>
        <button data-act="plan">여행 계획 올리기 (엑셀)</button>
        <button data-act="lock">정산 잠그기 (이 기기)</button>` : ''}
        ${signedIn() ? `<button data-act="logout">가족 로그아웃 (${esc(famState.name)})</button>` : ''}
      </div>`);
    const on = (a, f) => { const b = sh.querySelector(`[data-act=${a}]`); if (b) b.onclick = f; };
    on('install', installSheet); on('admin', adminSheet); on('plan', planSheet);
    on('logout', async () => { closeSheet(); await famMod.fam.api.signOut(); toast('로그아웃했습니다'); });
    on('lock', () => { store.del(LS.pw); S.pw = null; S.data = null; closeSheet(); if (S.section === 'settle') S.env ? lockView() : emptyView(); });
  };

  // 여행 계획 엑셀(앱정보 시트)·명산100 CSV를 읽어 여행 저장소에 올림
  function planSheet() {
    const sh = openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div><h3>여행 계획 올리기</h3>
      <p class="note" style="margin:6px 0 0">'앱정보' 시트가 있는 여행계획 엑셀을 고르세요. 같은 여행ID는 새 파일로 바뀝니다. BAC 명산100 현황 CSV도 올릴 수 있습니다.</p>
      <div class="field"><input class="input" type="file" id="pf" accept=".xlsx,.csv" multiple></div>
      <div class="err" id="perr"></div><div class="log" id="plog" hidden></div>`);
    sh.querySelector('#pf').onchange = async e => {
      const files = [...e.target.files]; if (!files.length) return;
      const log = sh.querySelector('#plog'); log.hidden = false; log.textContent = '읽는 중…'; sh.querySelector('#perr').textContent = '';
      try {
        await loadScript('vendor/xlsx.full.min.js');
        const m = await loadTravel();
        if (!m.isSignedIn()) throw new Error('여행 메뉴에 먼저 로그인해 주세요.');
        log.textContent = (await m.importPlanFiles(files, window.XLSX)).join('\n') + '\n올렸습니다.';
      } catch (err) { log.hidden = true; sh.querySelector('#perr').textContent = err.message; }
    };
  }

  function installSheet() {
    const sh = openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div><h3>홈 화면에 설치하기</h3>
      ${installEvt ? '<button class="btn" id="doInstall" style="margin:12px 0">지금 설치</button>' : ''}
      <div class="kv"><b style="font-size:15px">아이폰 (Safari)</b></div>
      <p class="note" style="margin-top:0">아래쪽 공유 버튼 ⬆︎ → <b>홈 화면에 추가</b> → 추가</p>
      <div class="kv"><b style="font-size:15px">안드로이드 (Chrome · 삼성 인터넷)</b></div>
      <p class="note" style="margin-top:0">오른쪽 위 ⋮ 메뉴 → <b>홈 화면에 추가</b> 또는 <b>앱 설치</b></p>
      <div class="kv"><b style="font-size:15px">PC (Chrome · Edge)</b></div>
      <p class="note" style="margin-top:0">주소창 오른쪽 설치 아이콘 → 설치</p>
      <div class="callout">설치 후에는 앱처럼 열리고, 인터넷이 없어도 마지막으로 받은 자료를 볼 수 있습니다.</div>`);
    const b = sh.querySelector('#doInstall'); if (b) b.onclick = async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; closeSheet(); };
  }

  // ---------- 관리자: 엑셀 → 암호화 → GitHub 반영 ----------
  function ghConf() {
    let c = {}; try { c = JSON.parse(store.get(LS.gh) || '{}'); } catch (e) { }
    if (!c.owner || !c.repo) {
      const m = location.hostname.match(/^([^.]+)\.github\.io$/);
      if (m) { c.owner = c.owner || m[1]; c.repo = c.repo || (location.pathname.split('/').filter(Boolean)[0] || ''); }
    }
    c.branch = c.branch || 'main'; c.path = c.path || DATA_URL;
    return c;
  }
  function loadScript(src) { return new Promise((res, rej) => { if (window.XLSX) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('엑셀 읽기 도구를 불러오지 못했습니다.')); document.head.appendChild(s); }); }

  function adminSheet() {
    const g = ghConf();
    const sh = openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div><h3>데이터 업데이트</h3>
      <p class="note" style="margin-top:2px">엑셀은 이 기기 안에서만 읽고, 금액은 암호화된 상태로만 올라갑니다. 엑셀 원본은 올라가지 않습니다.</p>
      <div class="field"><label>1. 수입정산표 엑셀 선택 (엑셀에서 저장한 파일)</label><input class="input" type="file" id="xf" accept=".xlsx,.xlsm"></div>
      <div class="log" id="xlog" hidden></div>
      <div class="field"><label>2. 가족 비밀번호 (8자 이상 · 바꾸면 가족 모두 새 비밀번호로 다시 열어야 합니다)</label>
        <input class="input" type="password" id="npw" autocomplete="new-password" value="${esc(S.pw || '')}" placeholder="가족 비밀번호"></div>
      <details class="order"><summary>3. GitHub 반영 설정 (이 기기에만 저장)</summary>
        <div class="row2"><div class="field"><label>소유자</label><input class="input" id="gOwner" value="${esc(g.owner || '')}"></div>
        <div class="field"><label>저장소</label><input class="input" id="gRepo" value="${esc(g.repo || '')}"></div></div>
        <div class="field"><label>토큰 (Fine-grained · 이 저장소 Contents 읽기/쓰기만)</label><input class="input" type="password" id="gTok" value="${esc(g.token || '')}" autocomplete="off"></div>
        <div class="row2"><div class="field"><label>브랜치</label><input class="input" id="gBr" value="${esc(g.branch)}"></div>
        <div class="field"><label>파일</label><input class="input" id="gPath" value="${esc(g.path)}"></div></div>
      </details>
      <div class="err" id="aerr"></div>
      <div class="row2" style="margin-top:8px"><button class="btn ghost" id="dl" disabled>파일로 저장</button><button class="btn" id="pub" disabled>가족 앱에 반영</button></div>`);
    let built = null;
    const log = t => { const l = sh.querySelector('#xlog'); l.hidden = false; l.textContent = t; };
    const err = t => { sh.querySelector('#aerr').textContent = t || ''; };
    sh.querySelector('#xf').onchange = async e => {
      const f = e.target.files[0]; if (!f) return; err(''); built = null;
      sh.querySelector('#pub').disabled = sh.querySelector('#dl').disabled = true;
      try {
        log('엑셀 읽는 중… (몇 초 걸립니다)');
        await loadScript('vendor/xlsx.full.min.js');
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        built = SettleExtract.extract(XLSX, wb, { fileModified: new Date(f.lastModified).toISOString() });
        log(`정산주 ${built.weeks.length}개 · 지급기록 ${built.payments.length}건 · 고정비 ${built.fixedItems.length}개\n엑셀 기준일 ${built.excelToday} · 엑셀 저장 ${stampTime(built.excelSavedAt)}` +
          (built.warnings.length ? '\n\n확인 필요:\n- ' + built.warnings.join('\n- ') : ''));
        sh.querySelector('#pub').disabled = sh.querySelector('#dl').disabled = false;
      } catch (ex) { log(''); err('엑셀을 읽지 못했습니다: ' + ex.message); }
    };
    async function encryptBuilt() {
      const pw = sh.querySelector('#npw').value;
      if (!pw || pw.length < 8) throw new Error('가족 비밀번호는 8자 이상으로 정해 주세요.');
      built.generatedAt = new Date().toISOString();
      return { pw, env: await SettleCrypto.encryptJSON(built, pw) };
    }
    function applyLocal(pw, env) {
      S.env = env; S.data = built; S.pw = pw; store.set(LS.env, JSON.stringify(env)); store.set(LS.pw, pw);
    }
    sh.querySelector('#dl').onclick = async () => {
      try {
        err(''); const { pw, env } = await encryptBuilt();
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(env)], { type: 'application/json' }));
        a.download = 'data.enc.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        applyLocal(pw, env); log('data.enc.json을 저장했습니다. GitHub 저장소에 이 파일을 올리면(같은 이름으로 덮어쓰기) 가족 앱에 반영됩니다.'); render();
      } catch (ex) { err(ex.message); }
    };
    sh.querySelector('#pub').onclick = async () => {
      const c = { owner: sh.querySelector('#gOwner').value.trim(), repo: sh.querySelector('#gRepo').value.trim(), token: sh.querySelector('#gTok').value.trim(), branch: sh.querySelector('#gBr').value.trim() || 'main', path: sh.querySelector('#gPath').value.trim() || DATA_URL };
      if (!c.owner || !c.repo || !c.token) { err('GitHub 반영 설정(소유자·저장소·토큰)을 입력해 주세요.'); sh.querySelector('details').open = true; return; }
      store.set(LS.gh, JSON.stringify(c));
      const btn = sh.querySelector('#pub'); btn.disabled = true; err('');
      try {
        log('암호화 중…');
        const { pw, env } = await encryptBuilt();
        const api = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${c.path.split('/').map(encodeURIComponent).join('/')}`;
        const hdr = { Authorization: 'Bearer ' + c.token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };
        log('GitHub에 올리는 중…');
        let sha;
        const cur = await fetch(api + '?ref=' + encodeURIComponent(c.branch), { headers: hdr, cache: 'no-store' });
        if (cur.ok) sha = (await cur.json()).sha; else if (cur.status !== 404) throw new Error('GitHub 확인 실패 (' + cur.status + '). 토큰 권한을 확인하세요.');
        const body = { message: '정산 자료 갱신 ' + new Date().toLocaleString('ko-KR'), content: btoa(JSON.stringify(env)), branch: c.branch };
        if (sha) body.sha = sha;
        const put = await fetch(api, { method: 'PUT', headers: Object.assign({ 'Content-Type': 'application/json' }, hdr), body: JSON.stringify(body) });
        if (!put.ok) throw new Error('GitHub 반영 실패 (' + put.status + '): ' + ((await put.json().catch(() => ({}))).message || ''));
        applyLocal(pw, env);
        log('반영했습니다. 가족 앱에는 보통 1~2분 뒤에 나타납니다.');
        render();
      } catch (ex) { err(ex.message); log(''); }
      btn.disabled = false;
    };
  }

  // ---------- 시작 ----------
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.env && S.data) load(true); });
  /* 시험 화면: 서비스워커 등록 안 함 */
  boot();

  // ---------- 가족 로그인 ----------
  function boot() {
    main.innerHTML = '<div class="empty">가족노트를 여는 중입니다…</div>';
    loadFamily().then(m => m.onFamily(f => {
      famState = f;
      const k = [f.state, f.user && f.user.uid, f.name, f.role, f.owner].join('|');
      if (k === famKey) return; famKey = k;
      if (f.state === 'out') { S.data = null; return famLogin(); }
      if (f.state === 'in' && !f.name) return pickName();
      render();
    })).catch(e => { main.innerHTML = `<div class="lock"><h2>연결하지 못했습니다</h2><p>인터넷 연결을 확인하고 다시 열어 주세요.<br>${esc(e.message)}</p><button class="btn" onclick="location.reload()">다시 시도</button></div>`; });
  }
  function famLogin() {
    renderStamp(); renderSections(); renderTabbar();
    $('.brand h1').textContent = '가족노트';
    main.innerHTML = `<div class="lock"><h2>가족 로그인</h2><p>가족 계정으로 로그인해 주세요. 한 번 하면 이 기기에서 계속 유지됩니다.</p>
      <input class="input" id="fEmail" type="email" autocomplete="username" placeholder="이메일">
      <input class="input" id="fPw" type="password" autocomplete="current-password" placeholder="비밀번호" enterkeyhint="go">
      <div class="err" id="fErr"></div><button class="btn" id="fGo">로그인</button></div>`;
    const go = async () => {
      const e = $('#fEmail').value.trim(), p = $('#fPw').value; if (!e || !p) return;
      $('#fGo').disabled = true; $('#fErr').textContent = '확인 중…';
      try { await famMod.fam.api.signIn(e, p); }
      catch (x) { $('#fErr').textContent = /invalid|wrong|user-not-found/.test(x.code || '') ? '이메일이나 비밀번호가 맞지 않습니다.' : '로그인하지 못했습니다: ' + (x.code || x.message); $('#fGo').disabled = false; }
    };
    $('#fGo').onclick = go; $('#fPw').onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  function pickName() {
    renderSections();
    const names = famState.role === 'parent' ? famMod.PARENTS : famMod.KIDS;
    main.innerHTML = `<div class="lock"><h2>누구세요?</h2><p>기록에 표시할 이름을 한 번만 골라 주세요.</p><div class="row2">${names.map(n => `<button class="btn" data-me="${n}">${n}</button>`).join('')}</div></div>`;
    main.querySelectorAll('[data-me]').forEach(b => b.onclick = () => famMod.fam.api.merge('users/' + famState.user.uid, { name: b.dataset.me }).catch(e => toast('저장하지 못했습니다: ' + (e.code || e.message))));
  }
})();

// 휴대폰 키보드가 아래에서 올라오는 입력 창(.sheet)을 가리지 않게: 키보드 높이만큼 창을 올리고, 누른 칸을 보이는 곳으로 스크롤
(function () {
  const vv = window.visualViewport; if (!vv) return;
  const root = document.documentElement;
  const fit = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--vvh', vv.height + 'px');
  };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
  document.addEventListener('focusin', e => {
    const t = e.target;
    if (!t.matches || !t.matches('input:not([type=checkbox]):not([type=file]), textarea, select') || !t.closest('.sheet')) return;
    setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
  });
})();
