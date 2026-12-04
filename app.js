/* 대리운전 정산 – 가족 공유 앱 */
(function () {
  'use strict';
  const DATA_URL = 'data.enc.json';
  const LS = { pw: 'settle.pw', env: 'settle.env', gh: 'settle.gh', view: 'settle.view' };
  const $ = (s, el) => (el || document).querySelector(s);
  const main = $('#main');

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };

  const S = { env: null, data: null, pw: null, month: null, weekIdx: null, mode: 'week', tab: 'summary', fOwner: 'all', fStatus: 'all' };
  try { const v = JSON.parse(store.get(LS.view) || '{}'); if (v.mode) S.mode = v.mode; } catch (e) { }

  // ---------- 형식 ----------
  const won = n => (Math.round(n || 0)).toLocaleString('ko-KR');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const md = iso => { const [, m, d] = iso.split('-'); return (+m) + '.' + (+d); };
  const ym = k => { const [y, m] = k.split('-'); return y + '년 ' + (+m) + '월'; };
  function stampTime(iso) {
    if (!iso) return '-';
    const d = new Date(iso);
    return (d.getMonth() + 1) + '. ' + d.getDate() + '. ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
  }
  function todayISO() { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function weekNo(w) {
    const [y, m, d] = w.start.split('-').map(Number);
    const first = new Date(y, m - 1, 1).getDay();
    return Math.ceil((d + first) / 7);
  }
  function nextMonthFirst(k) { let [y, m] = k.split('-').map(Number); m++; if (m > 12) { m = 1; y++; } return y + '-' + String(m).padStart(2, '0') + '-01'; }

  // ---------- 데이터 파생 ----------
  function monthsList() { return [...new Set(S.data.weeks.map(w => w.month))]; }
  function weeksOf(m) { return S.data.weeks.filter(w => w.month === m); }
  function paid(month, until) {
    let ar = 0, sj = 0;
    for (const p of S.data.payments) if (p.month === month && (!until || p.date <= until)) { ar += p.ar; sj += p.sj; }
    return { ar, sj };
  }
  function current() {
    const ws = weeksOf(S.month);
    if (S.mode === 'month') return { w: ws[ws.length - 1], until: null, ws };
    const w = ws[Math.min(S.weekIdx, ws.length - 1)] || ws[ws.length - 1];
    return { w, until: w.end, ws };
  }
  function fixedItemsFor(month) {
    const first = month + '-01', next = nextMonthFirst(month);
    return S.data.fixedItems.filter(it => it.start < next && it.end >= first && it.amt > 0 &&
      !(it.who === 'ar' && month === S.data.excludeAraMonth));
  }
  function fixedStatus(month, w, until) {
    const p = paid(month, until);
    const out = {};
    for (const who of ['ar', 'sj']) {
      const carry = w[who + 'Carry'] || 0;
      const items = fixedItemsFor(month).filter(i => i.who === who);
      const list = [];
      if (carry > 0) list.push({ name: '이전 달 미송금', amt: carry, who, carry: true });
      list.push(...items);
      let left = p[who];
      for (const it of list) { it.paid = Math.min(it.amt, Math.max(left, 0)); left -= it.paid; it.remain = it.amt - it.paid; }
      const need = w[who + 'Fixed'] + carry;
      const itemSum = list.reduce((a, b) => a + b.amt, 0);
      const fixedPaid = Math.min(p[who], need);
      out[who] = { list, need, paid: fixedPaid, remain: need - fixedPaid, itemSum, mismatch: itemSum !== need, totalPaid: p[who] };
    }
    return out;
  }
  function statusBadge(paidAmt, need) {
    if (need <= 0) return '<span class="badge">해당 없음</span>';
    if (paidAmt >= need) return '<span class="badge ok">지급 완료</span>';
    if (paidAmt > 0) return '<span class="badge warn">일부 지급</span>';
    return '<span class="badge bad">미지급</span>';
  }

  // ---------- 화면 ----------
  function renderStamp() {
    const d = S.data;
    $('#stamp').innerHTML = d ? `<div><span class="dot"></span>엑셀 저장 ${stampTime(d.excelSavedAt)}<br><span style="margin-left:12px">앱 반영 ${stampTime(d.generatedAt)} · 마지막으로 올린 자료입니다.</span></div><span class="badge out">조회 전용</span>` : '';
  }

  function render() {
    renderStamp();
    if (!S.data) return;
    const months = monthsList();
    if (!S.month || !months.includes(S.month)) pickDefault();
    const { w, until, ws } = current();
    const basisTxt = S.mode === 'week'
      ? `${ym(S.month)} ${weekNo(w)}주차 · ${md(w.end)}까지 기준`
      : `${ym(S.month)} 전체 · ${md(ws[0].start)}~${md(ws[ws.length - 1].end)}`;
    const fc = (S.mode === 'week' ? w.hasForecast : ws.some(x => x.hasForecast));
    main.innerHTML = `
      <div class="period">
        <div class="month-sel"><select id="selMonth" aria-label="조회 월">${months.map(m => `<option value="${m}" ${m === S.month ? 'selected' : ''}>${ym(m)}</option>`).join('')}</select></div>
        <div class="seg" role="group" aria-label="보기 단위">
          <button data-mode="week" aria-pressed="${S.mode === 'week'}">주간</button>
          <button data-mode="month" aria-pressed="${S.mode === 'month'}">월간</button>
        </div>
      </div>
      ${S.mode === 'week' ? `<div class="week-row"><label for="selWeek">조회 주차</label>
        <select class="select" id="selWeek">${ws.map((x, i) => `<option value="${i}" ${x === w ? 'selected' : ''}>${weekNo(x)}주차 · ${md(x.start)}–${md(x.end)}${x.hasForecast ? ' (예상 포함)' : ''}</option>`).join('')}</select></div>` : ''}
      <div class="tabs" role="tablist">
        ${[['summary', '정산 요약'], ['fixed', '고정비 현황'], ['pay', '지급 기록']].map(([k, t]) => `<button role="tab" data-tab="${k}" aria-selected="${S.tab === k}">${t}</button>`).join('')}
      </div>
      <div class="basis">${basisTxt} ${fc ? '<span class="badge warn">예상 입력 포함</span>' : '<span class="badge">입력된 수입 기준</span>'}</div>
      <div id="tabBody"></div>`;
    const body = $('#tabBody');
    if (S.tab === 'summary') body.innerHTML = viewSummary(w, until, ws);
    else if (S.tab === 'fixed') body.innerHTML = viewFixed(w, until);
    else body.innerHTML = viewPay(w);
    bind();
  }

  function viewSummary(w, until, ws) {
    const done = w.remain <= 0;
    const pct = Math.max(0, Math.min(100, w.target ? (w.monthCum / w.target) * 100 : 100));
    const p = paid(S.month, until);
    const fx = fixedStatus(S.month, w, until);
    const isWeek = S.mode === 'week';
    const arSend = isWeek ? w.arUnpaid : Math.max(w.arTotal - p.ar, 0);
    const sjSend = isWeek ? w.sjUnpaid : Math.max(w.sjTotal - p.sj, 0);
    const monthEndBadge = (w.chargeDone && w.tollDone) ? '<span class="badge ok">실비 반영</span>' : '<span class="badge">예상액</span>';

    let html = `
      <section class="card hero ${done ? 'done' : ''}">
        <div class="eyebrow">이번 달 목표</div>
        <div class="title">${done ? '필요한 금액을 모두 벌었습니다' : '앞으로 더 벌면 되는 금액'}</div>
        <div class="big num">${done ? '+' + won(w.monthCum - w.target) : won(w.remain)}<small>원</small></div>
        ${done ? '<div class="eyebrow">필요 금액을 넘은 수입 · 6:4로 나눕니다</div>' : ''}
        <div class="bar"><i style="width:${pct.toFixed(1)}%"></i></div>
        <div class="pair">
          <div><span>이번 달 수입</span><b class="num">${won(w.monthCum)}<small>원</small></b></div>
          <div><span>필요한 총금액</span><b class="num">${won(w.target)}<small>원</small></b></div>
        </div>
        <div class="foot-note">전월 이월금 + 고정비 + 충전비 + 톨비 기준 · 달성률 ${(w.rate * 100).toFixed(1)}%</div>
      </section>

      <div class="section-title"><h2>${isWeek ? '이번 주 보내면 되는 금액' : '이번 달 남은 지급액'}</h2><small>금액을 누르면 상세 확인</small></div>
      <div class="people">
        ${personCard('ar', '강아라', arSend, isWeek ? '배분 항목 보기' : `받을 돈 ${won(w.arTotal)}원 중`)}
        ${personCard('sj', '김성진', sjSend, isWeek ? '배분 항목 보기' : `받을 돈 ${won(w.sjTotal)}원 중`)}
      </div>
      <p class="note">${isWeek ? '이전에 배분됐지만 아직 보내지 않은 금액도 포함합니다.' : '이번 달 받을 돈에서 지급기록에 입력한 송금액을 뺀 금액입니다.'}</p>

      <section class="card" style="margin-top:18px">
        <div class="card-head"><h3>이번 달 고정비 지급 현황</h3><button class="link" data-goto="fixed">항목 보기 ›</button></div>
        ${['ar', 'sj'].map(who => {
          const f = fx[who]; const pc = f.need ? Math.min(100, f.paid / f.need * 100) : 100;
          return `<div class="prog-row"><div class="h"><span>${who === 'ar' ? '강아라' : '김성진'}</span>${statusBadge(f.paid, f.need)}</div>
          <div class="track ${who}"><i style="width:${pc.toFixed(1)}%"></i></div>
          <div class="f"><span>지급 ${won(f.paid)}원 / 필요 ${won(f.need)}원</span><span>${won(f.remain)}원 남음</span></div></div>`;
        }).join('')}
      </section>

      <section class="card">
        <div class="card-head"><h3>월말 비용과 수입 배분</h3>${monthEndBadge}</div>
        <div class="kv"><span>충전비 → 김성진</span><b class="num">${won(w.sjChargePay)}<small>원</small></b></div>
        <div class="kv"><span>톨비 → 강아라</span><b class="num">${won(w.arTollPay)}<small>원</small></b></div>
        <div class="kv"><span>남은 수입 6:4 · 김성진</span><b class="num">${won(w.sjProfitCum)}<small>원</small></b></div>
        <div class="kv"><span>남은 수입 6:4 · 강아라</span><b class="num">${won(w.arProfitCum)}<small>원</small></b></div>
        <div class="callout">고정비 지급 후 충전비·톨비를 정산하고, 최종 남은 수입을 김성진 60% · 강아라 40%로 나눕니다.${w.note ? '<br>' + esc(w.note) : ''}</div>
        <p class="note">실제 송금 여부는 지급기록을 기준으로 표시합니다.</p>
      </section>`;

    if (isWeek) {
      const days = S.data.daily.filter(d => d.d >= w.start && d.d <= w.end && (d.point || d.cash || d.acct || d.supply || d.etc));
      html += `
      <section class="card">
        <div class="card-head"><h3>이번 주 수입과 비용</h3>${w.hasForecast ? '<span class="badge warn">예상 포함</span>' : '<span class="badge">실적</span>'}</div>
        <div class="kv"><span>주간 총수입</span><b class="num">${won(w.income)}<small>원</small></b></div>
        <div class="kv sub"><span>포인트 · 현금 · 계좌</span><b class="num">${won(w.inPoint)} · ${won(w.inCash)} · ${won(w.inAcct)}</b></div>
        <div class="kv sub"><span>용품 · 기타지출</span><b class="num">−${won(w.costGeneral)}</b></div>
        ${(w.charge || w.toll) ? `<div class="kv sub"><span>월말 충전비 · 톨비 차감</span><b class="num">−${won(w.charge + w.toll)}</b></div>` : ''}
        <div class="kv total"><span>정산 대상 금액</span><b class="num">${won(w.net)}<small>원</small></b></div>
        ${days.length ? `<details class="order"><summary>일별 보기 (${days.length}일)</summary><div class="days">${days.map(d => {
          const inc = d.point + d.cash + d.acct; const cost = d.supply + d.etc;
          return `<div class="day"><span class="d">${md(d.d)} (${'일월화수목금토'[new Date(d.d + 'T00:00:00').getDay()]})${d.kind === '예상' ? ' <span class="badge warn">예상</span>' : ''}</span><span class="num">${won(inc)}원${cost ? ` <small style="color:var(--muted)">비용 ${won(cost)}</small>` : ''}</span></div>`;
        }).join('')}</div></details>` : ''}
      </section>`;
    } else {
      html += `
      <section class="card">
        <div class="card-head"><h3>주별 흐름</h3></div>
        <table class="tbl num"><thead><tr><th>기간</th><th>주간 수입</th><th>월 누적</th><th>아라 남음</th><th>성진 남음</th></tr></thead>
        <tbody>${ws.map(x => `<tr><td>${md(x.start)}~${md(x.end)}${x.hasForecast ? '<span style="color:var(--warn)">*</span>' : ''}</td><td>${won(x.income)}</td><td>${won(x.monthCum)}</td><td class="t-ar">${won(x.arUnpaid)}</td><td class="t-sj">${won(x.sjUnpaid)}</td></tr>`).join('')}</tbody></table>
        <p class="note">남음 = 각 정산주 종료일 기준 아직 보내지 않은 금액입니다. <span style="color:var(--warn)">*</span> 예상 입력 포함 주.</p>
      </section>`;
    }
    html += `<details class="order"><summary>정산 순서 확인</summary><ol>
      <li>주간 수입에서 용품·기타지출을 바로 빼고, 충전비·톨비는 월말 주에 한 번 뺍니다.</li>
      <li>강아라 이월금 + 고정비를 먼저 채웁니다.</li>
      <li>김성진 이월금 + 고정비를 채웁니다.</li>
      <li>충전비는 김성진, 톨비는 강아라에게 지급합니다.</li>
      <li>남은 수입을 김성진 60% · 강아라 40%로 나눕니다.</li></ol></details>`;
    return html;
  }

  function personCard(who, name, amt, hint) {
    return `<button class="person ${who}" data-person="${who}"><div class="who"><span class="av ${who}">${name[1]}</span>${name}<span class="chev">›</span></div>
      <div class="amt num">${won(amt)}<small>원</small></div><div class="hint">${esc(hint)}</div></button>`;
  }

  function personSheet(who) {
    const { w, until } = current();
    const p = paid(S.month, until)[who];
    const fixed = w[who + 'Fixed'], carry = w[who + 'Carry'] || 0;
    const cost = who === 'sj' ? w.sjChargePay : w.arTollPay;
    const profit = who === 'sj' ? w.sjProfitCum : w.arProfitCum;
    const total = w[who + 'Total'];
    const calc = fixed + cost + profit;
    const name = who === 'sj' ? '김성진' : '강아라';
    const excel = S.mode === 'week' ? w[who + 'Unpaid'] : Math.max(total - p, 0);
    openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div>
      <h3>${name} 받을 돈</h3><p class="note" style="margin:0 0 12px">${ym(S.month)} · ${S.mode === 'week' ? md(w.end) + '까지 기준' : '월 전체'}</p>
      ${carry ? `<div class="kv"><span>전월 이월금</span><b class="num">${won(carry)}<small>원</small></b></div>` : ''}
      <div class="kv"><span>고정비</span><b class="num">${won(fixed)}<small>원</small></b></div>
      <div class="kv"><span>${who === 'sj' ? '충전비' : '톨비'}</span><b class="num">${won(cost)}<small>원</small></b></div>
      <div class="kv"><span>남은 수입 배분 (${who === 'sj' ? '60%' : '40%'})</span><b class="num">${won(profit)}<small>원</small></b></div>
      <div class="kv total"><span>이번 달 받을 돈</span><b class="num">${won(total)}<small>원</small></b></div>
      <div class="kv"><span>이미 보낸 금액</span><b class="num">−${won(p)}<small>원</small></b></div>
      <div class="kv total"><span><b>보내면 되는 금액</b></span><b class="num" style="color:var(--${who})">${won(excel)}<small>원</small></b></div>
      ${calc + carry !== total ? `<div class="callout">항목 합계(${won(calc + carry)}원)와 엑셀 받을 돈(${won(total)}원)이 다릅니다. 엑셀 값을 우선 표시합니다.</div>` : ''}
      ${S.mode === 'week' && total - p !== excel ? `<div class="callout">보내면 되는 금액은 엑셀 주간정산의 누적 배정·지급 기준 값입니다.</div>` : ''}
      <div class="callout">${esc(w.status || '')}${w.hasForecast ? ' · 예상 입력이 포함되어 실제 운행 후 달라질 수 있습니다.' : ''}</div>`);
  }

  function viewFixed(w, until) {
    const fx = fixedStatus(S.month, w, until);
    let rows = [...fx.ar.list, ...fx.sj.list];
    const total = rows.length;
    if (S.fOwner !== 'all') rows = rows.filter(r => r.who === S.fOwner);
    if (S.fStatus === 'unpaid') rows = rows.filter(r => r.remain > 0);
    if (S.fStatus === 'done') rows = rows.filter(r => r.remain <= 0);
    const mismatch = ['ar', 'sj'].filter(k => fx[k].mismatch);
    return `
      <div class="section-title" style="margin-top:6px"><h2>어떤 고정비가 지급됐나요?</h2><small>${total}개 항목</small></div>
      <p class="note" style="margin:-4px 2px 12px">지급기록의 송금액을 이월금부터, 고정비 목록 위쪽 항목부터 차례로 채워 표시합니다.</p>
      <div class="filters">
        <select class="select" id="fOwner"><option value="all">두 사람 모두</option><option value="ar" ${S.fOwner === 'ar' ? 'selected' : ''}>강아라</option><option value="sj" ${S.fOwner === 'sj' ? 'selected' : ''}>김성진</option></select>
        <select class="select" id="fStatus"><option value="all">전체</option><option value="unpaid" ${S.fStatus === 'unpaid' ? 'selected' : ''}>남은 항목</option><option value="done" ${S.fStatus === 'done' ? 'selected' : ''}>지급 완료</option></select>
      </div>
      <section class="card">${rows.length ? rows.map(r => `
        <div class="item"><div class="t"><div><div class="owner">${r.who === 'ar' ? '강아라' : '김성진'}${r.carry ? ' · 이월' : ''}</div><div class="name">${esc(r.name)}</div></div>${statusBadge(r.paid, r.amt)}</div>
        <div class="m"><span>필요 ${won(r.amt)}원</span><span>지급 ${won(r.paid)}원</span></div>
        <div class="m"><b>${r.remain > 0 ? won(r.remain) + '원 남음' : '완료'}</b><span>${r.carry ? '' : esc(md(r.start)) + ' ~ ' + esc(r.end.slice(0, 7).replace('-', '.'))}</span></div></div>`).join('') : '<div class="empty">조건에 맞는 항목이 없습니다.</div>'}
      </section>
      <section class="card">
        <div class="kv"><span>강아라 고정비</span><b class="num">${won(fx.ar.paid)} / ${won(fx.ar.need)}<small>원</small></b></div>
        <div class="kv"><span>김성진 고정비</span><b class="num">${won(fx.sj.paid)} / ${won(fx.sj.need)}<small>원</small></b></div>
        ${mismatch.length ? `<div class="callout">항목 합계가 엑셀 필요액과 다릅니다(${mismatch.map(k => k === 'ar' ? '강아라' : '김성진').join(', ')}). 엑셀의 대리운전 고정비 탭을 확인해 주세요.</div>` : ''}
      </section>`;
  }

  function viewPay(w) {
    const list = S.data.payments.filter(p => p.month === S.month).sort((a, b) => a.date < b.date ? 1 : -1);
    const tot = paid(S.month, null);
    return `
      <div class="section-title" style="margin-top:6px"><h2>실제로 보낸 금액</h2><small>${ym(S.month)} 정산분</small></div>
      <section class="card">
        <div class="kv"><span>강아라 지급 합계</span><b class="num">${won(tot.ar)}<small>원</small></b></div>
        <div class="kv"><span>김성진 지급 합계</span><b class="num">${won(tot.sj)}<small>원</small></b></div>
      </section>
      <p class="note" style="margin-top:-4px;margin-bottom:12px">엑셀 지급기록에 입력한 내역입니다. 이번 달 정산분 전체를 표시하며, 위 주간 지급액은 선택 주차까지의 기록만 반영합니다.</p>
      <section class="card">${list.length ? `<table class="tbl num"><thead><tr><th>송금일</th><th>강아라</th><th>김성진</th></tr></thead><tbody>
        ${list.map(p => `<tr><td>${md(p.date)}${p.memo ? `<br><small style="color:var(--muted)">${esc(p.memo)}</small>` : ''}</td><td class="t-ar">${won(p.ar)}</td><td class="t-sj">${won(p.sj)}</td></tr>`).join('')}
        </tbody></table>` : '<div class="empty">이번 달 정산분의 지급기록이 없습니다.</div>'}</section>`;
  }

  function pickDefault() {
    const t = todayISO();
    const ws = S.data.weeks;
    let w = ws.find(x => x.start <= t && x.end >= t) || [...ws].reverse().find(x => x.start <= t) || ws[0];
    S.month = w.month;
    S.weekIdx = weeksOf(w.month).indexOf(w);
  }

  function bind() {
    $('#selMonth').onchange = e => { S.month = e.target.value; const ws = weeksOf(S.month); const t = todayISO(); const i = ws.findIndex(x => x.start <= t && x.end >= t); S.weekIdx = i >= 0 ? i : 0; render(); };
    const sw = $('#selWeek'); if (sw) sw.onchange = e => { S.weekIdx = +e.target.value; render(); };
    main.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { S.mode = b.dataset.mode; store.set(LS.view, JSON.stringify({ mode: S.mode })); render(); });
    main.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; render(); });
    main.querySelectorAll('[data-goto]').forEach(b => b.onclick = () => { S.tab = b.dataset.goto; render(); window.scrollTo({ top: 0, behavior: 'smooth' }); });
    main.querySelectorAll('[data-person]').forEach(b => b.onclick = () => personSheet(b.dataset.person));
    const fo = $('#fOwner'); if (fo) fo.onchange = e => { S.fOwner = e.target.value; render(); };
    const fs = $('#fStatus'); if (fs) fs.onchange = e => { S.fStatus = e.target.value; render(); };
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
        <button data-act="admin">데이터 업데이트 (관리자)</button>
        <button data-act="lock">이 기기에서 잠그기</button>
      </div>`);
    sh.querySelector('[data-act=install]').onclick = installSheet;
    sh.querySelector('[data-act=admin]').onclick = adminSheet;
    sh.querySelector('[data-act=lock]').onclick = () => { store.del(LS.pw); S.pw = null; S.data = null; closeSheet(); S.env ? lockView() : emptyView(); };
  };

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
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.env) load(true); });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
  load(true);
})();
