/* 가족노트 – 성진 전용 'Monthly · 월 운용' (2026-12-17 새 정산 파일 기준)
 * 엑셀 '대시보드' 시트를 휴대폰에서 보는 화면. 값은 PC(tools/home-sync.js)가 Firestore owner/house 에 올림
 *   owner/house : { months:[월별정산 전 기간: 월급·변동수입·월수입·대출·카드할부·고정비·지출·수입-지출·대리운전으로 벌어야 할 금액],
 *                   transfer:{m, cards, banks, check} (엑셀 대시보드에서 고른 달의 통장별 이체금액), birth(출생연도), syncedAt }
 * 읽기는 Firestore 규칙에서 성진 이메일만 허용합니다. 메뉴도 성진 계정에만 보입니다(app.js allowed). */
import { initFamily, onFamily } from './family.js';

let host = null, started = false, unsub = null, uid = null;
const D = { house: null, ready: false, err: '', month: null };

const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const sgn = n => (n < 0 ? '−' : '') + won(Math.abs(n || 0));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ymTxt = k => { const [y, m] = k.split('-'); return y + '년 ' + (+m) + '월'; };
const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const stamp = iso => { if (!iso) return ''; const d = new Date(iso); return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };

function css() {
  if (document.getElementById('dash-css')) return;
  const st = document.createElement('style'); st.id = 'dash-css';
  st.textContent = `
.db .hero .big small{font-size:17px}
.db-txt{color:var(--warn);font-weight:800;font-size:.8em}
.hero .db-txt{color:#fff3c4}
.db-warn{background:var(--warn-soft);color:var(--warn);border-radius:14px;padding:11px 14px;font-size:13px;font-weight:700;margin:0 0 12px;line-height:1.5}
.db-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.db-grid>div{background:var(--chip);border-radius:14px;padding:11px 12px}
.db-grid span{display:block;font-size:11.5px;color:var(--muted);margin-bottom:3px}
.db-grid b{font-size:18px;font-weight:800;letter-spacing:-.02em}
.db-grid b small{font-size:12px;font-weight:600;margin-left:2px}
.db-grid .hl{background:var(--pri-soft)} .db-grid .hl b{color:var(--pri)}
.db-note{font-size:11.5px;color:var(--muted);line-height:1.6;margin-top:10px}
.db-wk{display:grid;grid-template-columns:1.25fr 1fr 1fr 1fr;gap:4px;font-size:12.5px;padding:8px 0;border-top:1px solid var(--line2);align-items:center}
.db-wk.h{border-top:0;font-size:11px;color:var(--muted);font-weight:700;padding-top:0}
.db-wk>:not(:first-child){text-align:right}
.db-wk .sj{color:var(--sj)} .db-wk .ar{color:var(--ar)}
.db-wk.now{background:var(--pri-soft);border-radius:10px;padding:8px 6px;margin:0 -6px;border-top-color:transparent}
.db-stack{display:flex;height:14px;border-radius:8px;overflow:hidden;background:var(--chip);margin:4px 0 12px}
.db-stack i{display:block;height:100%}
.db-leg{display:flex;justify-content:space-between;align-items:center;padding:6px 0;font-size:13.5px}
.db-leg em{display:inline-block;width:9px;height:9px;border-radius:3px;margin-right:7px;vertical-align:0}
.db-leg small{color:var(--muted);font-size:11.5px;margin-left:6px}
.db-bank{display:grid;grid-template-columns:76px 1fr auto;gap:10px;align-items:center;padding:7px 0;font-size:13.5px}
.db-bank .t{height:10px;border-radius:6px;background:var(--chip);overflow:hidden}
.db-bank .t i{display:block;height:100%;background:linear-gradient(90deg,#8cc8f0,#4b9fe0);border-radius:6px}
.db-bank b{font-weight:700;min-width:84px;text-align:right}
.db-sub{font-size:12px;color:var(--muted);display:flex;justify-content:space-between;padding:4px 0 2px}
.db-chart{display:flex;align-items:flex-end;gap:10px;height:150px;padding:18px 2px 0;border-bottom:1px solid var(--line)}
.db-chart .m{flex:1;display:flex;flex-direction:column;align-items:center;height:100%;justify-content:flex-end}
.db-chart .bs{display:flex;gap:3px;align-items:flex-end;height:100%;width:100%;justify-content:center}
.db-chart .bs i{display:block;width:40%;max-width:22px;border-radius:5px 5px 0 0;position:relative}
.db-chart .bs i.in{background:var(--sj)} .db-chart .bs i.out{background:var(--pri)}
.db-chart .m.sel .bs{outline:2px solid var(--pri-soft);outline-offset:3px;border-radius:6px}
.db-xl{display:flex;gap:10px;padding:6px 2px 0}
.db-xl span{flex:1;text-align:center;font-size:11.5px;color:var(--muted)}
.db-xl span.sel{color:var(--text);font-weight:800}
.db-legend{display:flex;gap:12px;font-size:11.5px;color:var(--muted)}
.db-legend em{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px}
.db-tbl{display:grid;grid-template-columns:1fr auto;gap:2px 10px;font-size:13.5px}
.db-tbl span{color:var(--muted)} .db-tbl b{text-align:right;font-weight:700}
.db-tbl .sum{border-top:1px solid var(--line);padding-top:6px;margin-top:4px;color:var(--text);font-weight:800}
.db-yr{display:grid;grid-template-columns:52px 1fr 44px 52px;gap:6px;font-size:12.5px;padding:7px 0;border-top:1px solid var(--line2);align-items:center}
.db-yr.h{border-top:0;font-size:11px;color:var(--muted);font-weight:700;padding-top:0}
.db-yr>:not(:first-child){text-align:right}
.db-yr.now{background:var(--pri-soft);border-radius:10px;padding:7px 6px;margin:0 -6px;border-top-color:transparent}
.db-chart .bs i.neg{background:var(--bad)}
.db-foot{font-size:11.5px;color:var(--muted);text-align:center;line-height:1.7;padding:6px 0 4px}`;
  document.head.appendChild(st);
}

function subscribe(api) {
  if (unsub) { unsub(); unsub = null; }
  D.ready = false; D.err = ''; D.house = null;
  if (api.demo) seedDemo(api);
  unsub = api.watch('owner', rows => {
    const r = rows.find(([id]) => id === 'house'); D.house = r ? r[1] : null; D.ready = true; draw();
  }, e => { D.err = e.code === 'permission-denied' ? '이 계정에서는 볼 수 없는 화면입니다.' : '자료를 읽지 못했습니다: ' + (e.code || e.message); draw(); });
}

// 시험 화면용 예시 자료(실제 금액 아님)
function seedDemo(api) {
  if (api.mem.owner) return;
  const [y0, m0] = thisMonth().split('-').map(Number), months = [];
  for (let k = 0; k < 60; k++) {
    const d = new Date(y0, m0 - 1 + k, 1), m = d.getFullYear() + '-' + pad(d.getMonth() + 1);
    const salary = 3000000 + Math.floor(k / 12) * 100000, extra = k === 2 ? 1500000 : k === 0 ? 500000 : 0;
    const loan = 1500000 - k * 8000, card = Math.max(200000, 650000 - k * 15000), fixed = 950000;
    const income = salary + extra, expense = loan + card + fixed;
    months.push({ m, salary, extra, income, loan, card, fixed, expense, balance: income - expense, driveNeed: Math.max(300000, 900000 - k * 20000) });
  }
  api.set('owner/house', { schema: 2, months, birth: 1980, syncedAt: new Date().toISOString(), transfer: { m: thisMonth(),
    cards: [{ name: 'A카드(예시)', bank: '월급통장', inst: 400000, fixed: 200000, drive: 0, total: 600000 }, { name: 'B카드(예시)', bank: '월급통장', inst: 0, fixed: 0, drive: 180000, total: 180000 }],
    banks: [{ name: '월급통장(예시)', loan: 300000, fixed: 700000, card: 780000, total: 1780000 }, { name: '대출통장(예시)', loan: 1200000, fixed: 0, card: 0, total: 1200000 }],
    check: '이체 합계 = 지출 합계 + 대리운전 충당 (일치)' } });
}

const all = () => (D.house && D.house.months) || [];
function pick() {
  const ms = all().map(x => x.m); if (!ms.length) return null;
  if (D.month && ms.includes(D.month)) return D.month;
  const t = thisMonth(); return ms.includes(t) ? t : ms[0];
}

function draw() {
  if (!host) return;
  if (D.err) { host.innerHTML = `<div class="empty">${esc(D.err)}</div>`; return; }
  if (!D.ready) { host.innerHTML = '<div class="empty">불러오는 중입니다…</div>'; return; }
  const m = D.month = pick();
  if (!m) { host.innerHTML = `<div class="card"><h3>아직 올라온 자료가 없습니다</h3><p class="db-note">PC에서 수입정산 엑셀을 저장하면 10분 안에 이 화면에 나타납니다.</p></div>`; return; }
  const ms = all().map(x => x.m), i = ms.indexOf(m), r = all()[i], h = D.house;
  const bad = r.balance < 0;

  const hero = `<section class="hero">
    <div class="eyebrow">${ymTxt(m)} 수입 − 지출</div>
    <div class="big num">${sgn(r.balance)}<small>원</small></div>
    <div class="sub">${bad ? '이 달은 마이너스입니다' : '월수입으로 지출을 다 덮는 달입니다'}</div>
    <div class="grid3">
      <div><span>월수입 합계</span><b class="num">${won(r.income)}</b></div>
      <div><span>지출 합계</span><b class="num">${won(r.expense)}</b></div>
      <div><span>대리운전 필요</span><b class="num">${won(Math.max(0, -(r.balance || 0)))}</b></div>
    </div>
    </section>`;

  const items = `<section class="card"><div class="ch"><h3>항목별</h3><small>원</small></div><div class="db-tbl">
    <span>수입 · 월급</span><b class="num">${won(r.salary)}</b>
    <span>수입 · 변동수입</span><b class="num">${won(r.extra)}</b>
    <span>지출 · 대출</span><b class="num">${won(r.loan)}</b>
    <span>지출 · 카드할부</span><b class="num">${won(r.card)}</b>
    <span>지출 · 고정비</span><b class="num">${won(r.fixed)}</b>
    <span class="sum">수입 − 지출</span><b class="num sum" style="color:${bad ? 'var(--bad)' : 'var(--ok)'}">${sgn(r.balance)}</b></div></section>`;

  const t = h.transfer;
  const tr = t && t.m === m ? `<section class="card"><div class="ch"><h3>통장별 이체금액</h3><small>원</small></div>
    ${(() => { const mx = Math.max(1, ...t.banks.map(b => b.total)); return t.banks.map(b => `<div class="db-bank"><span>${esc(b.name)}</span><div class="t"><i style="width:${(b.total / mx * 100).toFixed(1)}%"></i></div><b class="num">${won(b.total)}</b></div>`).join(''); })()}
    <div class="db-sub" style="margin-top:8px"><span>카드 대금</span><span></span></div>
    <div class="db-tbl">${t.cards.map(c => `<span>${esc(c.name)} <small>(${esc(c.bank)})</small></span><b class="num">${won(c.total)}${c.drive ? ' <small style="color:var(--muted);font-weight:600">대리운전 충당</small>' : ''}</b>`).join('')}</div>
    ${t.check ? `<div class="db-note">검산: ${esc(t.check)}</div>` : ''}</section>`
    : `<section class="card"><div class="ch"><h3>통장별 이체금액</h3></div><p class="db-note" style="margin:0">엑셀 대시보드에서 ${ymTxt(m)}을 고르고 저장하면 이 달 이체금액이 보입니다.${t ? ` (지금은 ${ymTxt(t.m)} 자료만 있음)` : ''}</p></section>`;

  const y = m.slice(0, 4), yr = all().filter(x => x.m.startsWith(y));
  const mx = Math.max(1, ...yr.map(x => Math.abs(x.balance || 0)));
  const chart = `<section class="card"><div class="ch"><h3>${y}년 월별 수입 − 지출</h3></div>
    <div class="db-chart">${yr.map(x => `<div class="m ${x.m === m ? 'sel' : ''}" data-go="${x.m}"><div class="bs"><i class="${x.balance < 0 ? 'neg' : 'in'}" style="height:${Math.max(2, Math.abs(x.balance || 0) / mx * 100).toFixed(1)}%"></i></div></div>`).join('')}</div>
    <div class="db-xl">${yr.map(x => `<span class="${x.m === m ? 'sel' : ''}">${+x.m.slice(5)}</span>`).join('')}</div></section>`;

  const years = [...new Set(all().map(x => x.m.slice(0, 4)))];
  const yt = `<section class="card"><div class="ch"><h3>연도별</h3><small>연간 합계 · 나이(만)</small></div>
    <div class="db-yr h"><span>연도</span><span>연간 수입 − 지출</span><span>나이</span><span>마이너스</span></div>
    ${years.map(yy => { const rs = all().filter(x => x.m.startsWith(yy)), s = rs.reduce((a, x) => a + (x.balance || 0), 0), neg = rs.filter(x => x.balance < 0).length;
      return `<div class="db-yr num ${yy === y ? 'now' : ''}" data-go="${yy === y ? m : rs[0].m}"><span>${yy}</span><span style="color:${s < 0 ? 'var(--bad)' : 'inherit'}">${sgn(s)}</span><span>${h.birth ? (+yy - h.birth) : '—'}</span><span>${neg ? neg + '달' : '—'}</span></div>`; }).join('')}</section>`;

  host.innerHTML = `<div class="db">
    <div class="mnav"><h2>${ymTxt(m)}</h2><div class="arrows"><button data-mv="-1" ${i <= 0 ? 'disabled' : ''} aria-label="이전 달">‹</button><button data-mv="1" ${i >= ms.length - 1 ? 'disabled' : ''} aria-label="다음 달">›</button></div></div>
    ${hero}${items}${tr}${chart}${yt}
    <div class="db-foot">성진님 계정에서만 보이는 화면입니다.<br>대리운전 필요 = 수입 − 지출이 마이너스인 금액(플러스인 달은 0)<br>엑셀 대시보드·월별정산 기준 · ${stamp(h.syncedAt)} 반영</div></div>`;
  host.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const j = i + (+b.dataset.mv); if (ms[j]) { D.month = ms[j]; draw(); window.scrollTo({ top: 0 }); } });
  host.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { D.month = b.dataset.go; draw(); window.scrollTo({ top: 0 }); });
}

export function mount(el) {
  host = el; css();
  if (!started) {
    started = true;
    initFamily().then(() => onFamily(f => {
      const now = f.state === 'in' && f.owner ? f.user.uid : null;
      if (now === uid) return; uid = now;
      if (!now) { if (unsub) { unsub(); unsub = null; } D.ready = false; D.err = '이 계정에서는 볼 수 없는 화면입니다.'; return draw(); }
      subscribe(f.api);
    })).catch(e => { D.err = '연결하지 못했습니다: ' + e.message; draw(); });
  }
  draw();
}
export function unmount() { host = null; }
