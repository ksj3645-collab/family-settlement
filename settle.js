/* 가족노트 – 대리운전 정산 (2026-12-17 새 정산 파일 기준, 한 달 단위)
 * 값은 PC(tools/home-sync.js)가 엑셀에서 읽어 Firestore settle/data 에 올립니다. 부모(성진·아라) 계정만 읽을 수 있습니다.
 *   settle/data : { months:[한 달 한 줄], items:[사람별 고정비 항목·달별 금액], memo:{월:메모}, daily:[일일 수입], syncedAt }
 * 배분: 번 돈 → 톨비 → 성진 비용(국민카드 청구액·용품·기타) → 아라 고정비 → 성진 고정비 → 남은 돈 성진 6 : 아라 4. 못 채운 고정비는 이월 없음.
 * 가계 숫자(수입·지출)는 이 자료에 없습니다. */
import { initFamily, onFamily } from './family.js';

let host = null, started = false, unsub = null, uid = null;
const D = { data: null, ready: false, err: '', month: null, tab: 'month', who: 'all' };
const NAME = { sj: '김성진', ar: '강아라' };

const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
const ymTxt = k => { const [y, m] = k.split('-'); return y + '년 ' + (+m) + '월'; };
const pct = (a, b) => b > 0 ? Math.max(0, Math.min(100, a / b * 100)) : (a > 0 ? 100 : 0);
const stamp = iso => { if (!iso) return ''; const d = new Date(iso); return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const dayInc = d => (d.point || 0) + (d.cash || 0) + (d.account || 0);

function css() {
  if (document.getElementById('settle-css')) return;
  const st = document.createElement('style'); st.id = 'settle-css';
  st.textContent = `
.st-cost{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.st-cost>div{background:var(--chip);border-radius:12px;padding:9px 10px}
.st-cost span{display:block;font-size:11px;color:var(--muted);margin-bottom:2px}
.st-cost b{font-size:15px;font-weight:800}
.st-cost .wait{color:var(--warn);font-size:12.5px}
.st-p .kv{padding:3px 0;font-size:13px}
.st-p .kv span{color:var(--muted);font-size:12.5px}
.st-left{margin-top:8px;font-size:14px;font-weight:900}
.st-yr{display:grid;grid-template-columns:44px 1fr 1fr 1fr 1fr;gap:4px;font-size:12.5px;padding:8px 0;border-top:1px solid var(--line2);align-items:center}
.st-yr.h{border-top:0;font-size:11px;color:var(--muted);font-weight:700;padding-top:0}
.st-yr>:not(:first-child){text-align:right}
.st-yr.now{background:var(--pri-soft);border-radius:10px;padding:8px 6px;margin:0 -6px;border-top-color:transparent}
.st-yr .bad{color:var(--bad)} .st-yr .ok{color:var(--ok)}
.st-foot{font-size:11.5px;color:var(--muted);text-align:center;line-height:1.7;padding:6px 0 4px}`;
  document.head.appendChild(st);
}

function subscribe(api) {
  if (unsub) { unsub(); unsub = null; }
  D.ready = false; D.err = ''; D.data = null;
  if (api.demo) seedDemo(api);
  unsub = api.watch('settle', rows => {
    const r = rows.find(([id]) => id === 'data'); D.data = r ? r[1] : null; D.ready = true; draw();
  }, e => { D.err = e.code === 'permission-denied' ? '이 계정에서는 볼 수 없는 화면입니다.' : '자료를 읽지 못했습니다: ' + (e.code || e.message); draw(); });
}

// 시험 화면용 예시 자료(실제 금액 아님)
function seedDemo(api) {
  if (api.mem.settle) return;
  const base = thisMonth(), [y0, m0] = base.split('-').map(Number);
  const mk = k => { const d = new Date(y0, m0 - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };
  const items = [
    { who: 'ar', kind: '고정비', name: '침대(예시)', a: {} }, { who: 'ar', kind: '고정비', name: '학원 교재(예시)', a: {} }, { who: 'ar', kind: '고정비', name: '여행비 · 예시 산행', a: {} },
    { who: 'sj', kind: '카드할부', name: '주방가전(예시)', a: {} }, { who: 'sj', kind: '카드할부', name: '게임기(예시)', a: {} }, { who: 'sj', kind: '고정비', name: '타이어(예시)', a: {} }
  ];
  const plan = [[50000, 30], [40000, 8], [150000, 1], [20000, 14], [55000, 5], [25000, 30]];
  items.forEach((it, i) => { for (let k = -2; k < plan[i][1]; k++) it.a[mk(k)] = plan[i][0]; });
  const months = [];
  for (let k = -2; k < 14; k++) {
    const m = mk(k), sum = w => items.filter(x => x.who === w).reduce((a, x) => a + (x.a[m] || 0), 0);
    const ar = sum('ar'), sj = sum('sj'), past = k < 0, cur = k === 0;
    const charge = past || cur ? 180000 : null, toll = past ? 42000 : null, supply = past ? 15000 : cur ? 8000 : 0;
    const earned = past ? [820000, 610000][k + 2] : cur ? 340000 : 0;
    const arNeed = ar + (toll || 0), sjNeed = sj + (charge || 0) + supply, need = arNeed + sjNeed;
    const surplus = Math.max(0, earned - need), sj6 = Math.round(surplus * 0.6), ar4 = surplus - sj6;
    const sjPaid = past ? Math.min(earned, sjNeed + sj6) - (k === -1 ? 30000 : 0) : cur ? 150000 : 0, arPaid = past ? Math.max(0, Math.min(earned - sjNeed - sj6, arNeed + ar4)) : cur ? 100000 : 0;
    months.push({ m, earned, earnedAll: cur ? 520000 : earned, charge, toll, supply, arFixed: ar, sjFixed: sj, arNeed, sjNeed, need, more: Math.max(0, need - earned), surplus, sj6, ar4, sjPaid, arPaid, sjLeft: sjNeed + sj6 - sjPaid, arLeft: arNeed + ar4 - arPaid, status: past ? '확정' : '미확정' });
  }
  const daily = [];
  [2, 3, 6, 9, 10].forEach((d, i) => daily.push({ d: base + '-' + pad(d), point: [42000, 61000, 38000, 77000, 55000][i], cash: 20000, account: 0, supplies: i === 1 ? 8000 : 0, other: 0, kind: '실적' }));
  [20, 21].forEach(d => daily.push({ d: base + '-' + pad(d), point: 70000, cash: 0, account: 0, supplies: 0, other: 0, kind: '예상' }));
  api.set('settle/data', { schema: 2, months, items, memo: { [mk(-1)]: '예시 메모: 남은 3만 원은 다음 주에 보냄' }, daily, syncedAt: new Date().toISOString() });
}

const rowOf = m => ((D.data && D.data.months) || []).find(x => x.m === m) || null;
function months() { return ((D.data && D.data.months) || []).map(x => x.m); }
function pick() {
  const ms = months(); if (!ms.length) return null;
  if (D.month && ms.includes(D.month)) return D.month;
  const t = thisMonth(); return ms.includes(t) ? t : ms[0];
}
// 그 달 사람별 항목 + 남은 회차(그다음 달부터 금액이 있는 달 수)
function itemsOf(m, who) {
  return ((D.data && D.data.items) || []).filter(it => it.who === who && it.a && it.a[m]).map(it => {
    const later = Object.keys(it.a).filter(k => k > m && it.a[k] > 0).sort();
    return { name: it.name, kind: it.kind, amt: it.a[m], left: later.length, last: later.length ? later[later.length - 1] : m };
  });
}

// ---------- 이번 달 ----------
function viewMonth(r) {
  const m = r.m, daily = ((D.data && D.data.daily) || []).filter(d => d.d.slice(0, 7) === m);
  const real = daily.filter(d => d.kind !== '예상' && dayInc(d) > 0), fc = daily.some(d => d.kind === '예상' && dayInc(d) > 0);
  const best = real.length ? Math.max(...real.map(dayInc)) : 0;
  const hero = `<section class="hero">
    <div class="eyebrow">${ymTxt(m)} 대리운전으로 더 벌 돈 <span class="badge ${r.status === '확정' ? 'ok' : 'warn'}">${esc(r.status || '미확정')}</span></div>
    <div class="big num">${won(r.more)}<small>원</small></div>
    <div class="sub">${r.more ? `벌어야 할 돈 ${won(r.need)}원 중 ${won(r.earned)}원 벌었어요` : `벌어야 할 돈 ${won(r.need)}원 다 채움 ✓`}</div>
    <div class="bar"><i style="width:${pct(r.earned, r.need).toFixed(1)}%"></i></div>
    <div class="grid3">
      <div><span>번 돈(실적)</span><b class="num">${won(r.earned)}</b></div>
      <div><span>예상 포함</span><b class="num">${won(r.earnedAll)}</b></div>
      <div><span>운행일 · 최고일</span><b class="num">${real.length}일 · ${best ? Math.round(best / 1000) + '천' : '—'}</b></div>
    </div></section>`;
  const people = ['sj', 'ar'].map(w => {
    const need = r[w + 'Need'] || 0, share = r[w === 'sj' ? 'sj6' : 'ar4'] || 0, paid = r[w + 'Paid'] || 0, left = r[w + 'Left'] || 0;
    return `<div class="card st-p" style="margin:0"><div style="display:flex;gap:6px;align-items:center;font-weight:800"><span class="av ${w}">${NAME[w][1]}</span>${NAME[w]}</div>
      <div class="kv"><span>벌어야 할 돈</span><b class="num">${won(need)}</b></div>
      <div class="kv"><span>초과수익 ${w === 'sj' ? '6' : '4'}</span><b class="num">${won(share)}</b></div>
      <div class="kv"><span>지급한 돈</span><b class="num">${won(paid)}</b></div>
      <div class="mini ${w}"><i style="width:${pct(paid, need + share).toFixed(1)}%"></i></div>
      <div class="st-left" style="color:var(--${w})">${left > 0 ? '남은 돈 ' + won(left) + '원' : left < 0 ? won(-left) + '원 더 받음' : '모두 받음 ✓'}</div></div>`;
  }).join('');
  const wait = x => x === null || x === undefined ? '<b class="wait">미확정</b>' : `<b class="num">${won(x)}</b>`;
  const cost = `<section class="card"><div class="ch"><h3>이번 달 비용</h3><small>번 돈에서 먼저 빠짐</small></div>
    <div class="st-cost"><div><span>국민카드 청구액(성진)</span>${wait(r.charge)}</div><div><span>톨비(아라)</span>${wait(r.toll)}</div><div><span>용품·기타(성진)</span><b class="num">${won(r.supply)}</b></div></div>
    <p class="note">국민카드 청구액과 톨비는 명세서가 나오는 4주차에 넣습니다. 넣기 전에는 0원으로 계산합니다.</p></section>`;
  const fixed = `<section class="card"><div class="ch"><h3>이번 달 고정비</h3><small>대리운전으로 내는 할부·고정비</small></div>
    <div class="legend">
      <div class="lg"><span class="k"><i style="background:var(--ar)"></i>강아라 고정비</span><b class="num">${won(r.arFixed)}</b></div>
      <div class="lg"><span class="k"><i style="background:var(--sj)"></i>김성진 고정비</span><b class="num">${won(r.sjFixed)}</b></div>
      ${r.surplus ? `<div class="lg"><span class="k"><i style="background:var(--ok)"></i>초과수익(6:4)</span><b class="num">${won(r.surplus)}</b></div>` : ''}
    </div><p class="note">순서: 톨비 → 성진 비용 → 아라 고정비 → 성진 고정비 → 남은 돈 6:4. 못 채운 고정비는 다음 달로 넘기지 않습니다.</p></section>`;
  const days = daily.length ? `<section class="card"><div class="ch"><h3>일일 수입</h3><small>${fc ? '예상 포함' : ''}</small></div>
    ${daily.slice().sort((a, b) => a.d < b.d ? 1 : -1).map(d => `<div class="kv" style="padding:6px 0;border-top:1px solid var(--line2)"><span>${+d.d.slice(5, 7)}.${+d.d.slice(8)}${d.kind === '예상' ? ' <span class="badge warn">예상</span>' : ''}</span><b class="num">${won(dayInc(d))}${d.supplies || d.other ? ` <small style="color:var(--muted);font-weight:600">비용 ${won((d.supplies || 0) + (d.other || 0))}</small>` : ''}</b></div>`).join('')}</section>` : '';
  return hero + `<div class="sec">각자 받을 돈</div><div class="people">${people}</div>` + cost + fixed + days;
}

// ---------- 고정비 ----------
function viewFixed(r) {
  const whos = D.who === 'all' ? ['ar', 'sj'] : [D.who];
  const lists = whos.map(w => {
    const list = itemsOf(r.m, w), sum = list.reduce((a, x) => a + x.amt, 0), xl = r[w + 'Fixed'] || 0;
    return `<section class="card"><div class="ch"><h3>${NAME[w]} 고정비</h3><small>${list.length}개 · ${won(sum)}원</small></div>
      ${list.map(it => `<div class="item"><span class="nm">${esc(it.name)}</span><span class="am num">${won(it.amt)}</span>
        <span class="meta">${it.kind} · ${it.left ? `${it.left}회 남음 · ${it.last.replace('-', '.')}까지` : '<b style="color:var(--pri)">이번 달 마지막</b>'}</span><span class="st"></span></div>`).join('') || '<div class="empty">이번 달 고정비가 없습니다.</div>'}
      ${sum !== xl ? `<div class="callout">항목 합계 ${won(sum)}원과 엑셀 ${won(xl)}원이 다릅니다. 엑셀을 확인하세요.</div>` : ''}</section>`;
  }).join('');
  return `<div class="seg">${[['all', '모두'], ['ar', '강아라'], ['sj', '김성진']].map(([k, t]) => `<button data-who="${k}" aria-pressed="${D.who === k}">${t}</button>`).join('')}</div>${lists}`;
}

// ---------- 송금 ----------
function viewPay(r) {
  const memo = (D.data.memo || {})[r.m];
  return `<div class="people" style="margin-bottom:12px">${['ar', 'sj'].map(w => {
    const total = (r[w + 'Need'] || 0) + (r[w === 'sj' ? 'sj6' : 'ar4'] || 0), paid = r[w + 'Paid'] || 0;
    return `<div class="card" style="margin:0"><span class="badge ${w}">${NAME[w]}</span>
      <div style="font-size:22px;font-weight:900;margin:10px 0 2px" class="num">${won(paid)}<small class="u">원</small></div>
      <div style="font-size:11.5px;color:var(--muted)">보낸 돈 / 받을 돈 ${won(total)}</div>
      <div class="mini ${w}"><i style="width:${pct(paid, total).toFixed(1)}%"></i></div>
      <div class="st-left" style="color:var(--${w})">${r[w + 'Left'] > 0 ? '남은 ' + won(r[w + 'Left']) + '원' : '모두 받음 ✓'}</div></div>`;
  }).join('')}</div>
  ${memo ? `<section class="card"><div class="ch"><h3>메모</h3></div><p style="margin:0;font-size:14px;line-height:1.6">${esc(memo)}</p></section>` : ''}
  <p class="note">받을 돈 = 벌어야 할 돈 + 초과수익 몫. 송금은 성진 계정 '입력' 메뉴나 엑셀 대리운전 탭 입력표에 넣으면 여기 합계로 반영됩니다.</p>`;
}

// ---------- 연간 ----------
function viewYear(r) {
  const y = r.m.slice(0, 4), rows = D.data.months.filter(x => x.m.startsWith(y));
  const tot = k => rows.reduce((a, x) => a + (x[k] || 0), 0);
  return `<section class="card"><div class="ch"><h3>${y}년 월별</h3><small>원</small></div>
    <div class="st-yr h"><span>월</span><span>벌어야 할 돈</span><span>번 돈</span><span>더 벌 돈</span><span>남은 돈</span></div>
    ${rows.map(x => `<div class="st-yr num ${x.m === r.m ? 'now' : ''}" data-go="${x.m}"><span>${+x.m.slice(5)}월</span><span>${won(x.need)}</span><span>${won(x.earned)}</span><span class="${x.more ? 'bad' : 'ok'}">${won(x.more)}</span><span>${won((x.sjLeft || 0) + (x.arLeft || 0))}</span></div>`).join('')}
    <div class="st-yr num" style="font-weight:800"><span>합계</span><span>${won(tot('need'))}</span><span>${won(tot('earned'))}</span><span>${won(tot('more'))}</span><span>${won(tot('sjLeft') + tot('arLeft'))}</span></div></section>
    <section class="card"><div class="ch"><h3>${y}년 사람별</h3></div>
    <div class="legend">
      <div class="lg"><span class="k"><i style="background:var(--sj)"></i>김성진 벌어야 할 돈</span><b class="num">${won(tot('sjNeed'))}</b></div>
      <div class="lg"><span class="k"><i style="background:var(--ar)"></i>강아라 벌어야 할 돈</span><b class="num">${won(tot('arNeed'))}</b></div>
      <div class="lg"><span class="k"><i style="background:var(--ok)"></i>지급 합계</span><b class="num">${won(tot('sjPaid') + tot('arPaid'))}</b></div></div></section>`;
}

const TABS = [['month', '이번 달', '<rect x="4" y="5" width="16" height="15" rx="3" stroke="currentColor" stroke-width="2" fill="none"/><path d="M4 10h16M9 3v4M15 3v4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'],
  ['fixed', '고정비', '<path d="M5 7h14v12H5zM9 7V5h6v2" stroke="currentColor" stroke-width="2" stroke-linejoin="round" fill="none"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/>'],
  ['pay', '송금', '<path d="M4 12h13M13 7l5 5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'],
  ['year', '연간', '<path d="M5 19V11M10 19V6M15 19v-5M20 19V9" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/>']];
function tabbar(show) {
  let tb = document.getElementById('stabbar');
  if (!tb) { tb = document.createElement('nav'); tb.id = 'stabbar'; tb.className = 'tabbar'; document.body.appendChild(tb); }
  tb.hidden = !show;
  if (!show) return;
  tb.innerHTML = '<div class="in">' + TABS.map(([k, t, ic]) => `<button data-tab="${k}" aria-selected="${D.tab === k}"><svg viewBox="0 0 24 24">${ic}</svg>${t}</button>`).join('') + '</div>';
  tb.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { D.tab = b.dataset.tab; draw(); window.scrollTo({ top: 0 }); });
}

function draw() {
  if (!host) return;
  if (D.err) { tabbar(false); host.innerHTML = `<div class="empty">${esc(D.err)}</div>`; return; }
  if (!D.ready) { tabbar(false); host.innerHTML = '<div class="empty">불러오는 중입니다…</div>'; return; }
  const m = D.month = pick();
  if (!m) { tabbar(false); host.innerHTML = `<div class="card"><h3>아직 올라온 자료가 없습니다</h3><p class="note">PC에서 수입정산 엑셀을 저장하면 10분 안에 이 화면에 나타납니다.</p></div>`; return; }
  const r = rowOf(m), ms = months(), i = ms.indexOf(m);
  const step = D.tab === 'year' ? 12 : 1;
  const body = D.tab === 'fixed' ? viewFixed(r) : D.tab === 'pay' ? viewPay(r) : D.tab === 'year' ? viewYear(r) : viewMonth(r);
  host.innerHTML = `<div class="mnav"><h2>${D.tab === 'year' ? m.slice(0, 4) + '년' : ymTxt(m)}</h2><div class="arrows"><button data-mv="-${step}" ${i - step < 0 && !(D.tab === 'year' && i > 0) ? 'disabled' : ''} aria-label="이전">‹</button><button data-mv="${step}" ${i + step > ms.length - 1 ? 'disabled' : ''} aria-label="다음">›</button></div></div>
    ${body}<div class="st-foot">엑셀 '대리운전' 탭 기준 · ${stamp(D.data.syncedAt)} 반영</div>`;
  tabbar(true);
  host.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const j = Math.max(0, Math.min(ms.length - 1, i + (+b.dataset.mv))); D.month = ms[j]; draw(); window.scrollTo({ top: 0 }); });
  host.querySelectorAll('[data-who]').forEach(b => b.onclick = () => { D.who = b.dataset.who; draw(); });
  host.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { D.month = b.dataset.go; D.tab = 'month'; draw(); window.scrollTo({ top: 0 }); });
}

export function mount(el) {
  host = el; css();
  if (!started) {
    started = true;
    initFamily().then(() => onFamily(f => {
      const now = f.state === 'in' && f.role === 'parent' ? f.user.uid : null;
      if (now === uid) return; uid = now;
      if (!now) { if (unsub) { unsub(); unsub = null; } D.ready = false; D.err = '이 계정에서는 볼 수 없는 화면입니다.'; return draw(); }
      subscribe(f.api);
    })).catch(e => { D.err = '연결하지 못했습니다: ' + e.message; draw(); });
  }
  draw();
}
export function unmount() { host = null; tabbar(false); }
