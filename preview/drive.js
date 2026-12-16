/* 가족노트 – 성진 전용 '대리운전 입력' (2026-12-16, PC 입력 기준)
 * 엑셀 DATA(일일 수입)·지급기록(송금)을 웹에서 입력합니다. 저장하면 Firestore 에 '엑셀 반영 대기'로 남고,
 * PC 자동반영(tools/drive-sync.js + drive-excel.ps1, 10분 주기)이 엑셀이 닫혀 있을 때 엑셀에 적은 뒤 '반영됨'으로 바꿉니다.
 * 엑셀에서 직접 고친 값도 PC가 이 화면으로 다시 올립니다(반영된 칸만, 대기 중인 칸은 건드리지 않음).
 *   drive/d-YYYY-MM-DD : { date, point, cash, account, supplies, other, charge, toll, kind, st, at, by }
 *   drivepay/<id>      : { paid, month, ar, sj, memo, st, row, at, by }
 *   owner/year-YYYY    : 월정산 월별 값(dash-sync.js) → 그 달 '대리운전으로 벌어야 할 돈'·필요 근무일
 * 읽기·쓰기는 Firestore 규칙에서 성진 이메일만 허용합니다. */
import { initFamily, onFamily } from './family.js';

let host = null, started = false, uid = null, api = null;
const un = [];
const D = { days: {}, pays: {}, year: {}, ready: 0, err: '', month: null, tab: 'day', saving: 0 };
const COLS = [['point', '포인트'], ['cash', '현금'], ['account', '계좌'], ['supplies', '용품'], ['other', '기타지출']];
const INCOME = ['point', 'cash', 'account'], COST = ['supplies', 'other'];
const DAILY = 70000;

const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => ymd(new Date());
const thisMonth = () => today().slice(0, 7);
const ymTxt = k => { const [y, m] = k.split('-'); return y + '년 ' + (+m) + '월'; };
const daysOf = m => { const [y, mm] = m.split('-').map(Number); const n = new Date(y, mm, 0).getDate(); return Array.from({ length: n }, (_, i) => m + '-' + pad(i + 1)); };
const WD = ['일', '월', '화', '수', '목', '금', '토'];
const wd = s => WD[new Date(s + 'T00:00:00').getDay()];
const num = v => { if (v == null) return null; const t = String(v).replace(/[^\d.-]/g, ''); if (t === '' || t === '-') return null; const x = Math.round(Number(t)); return isFinite(x) ? x : null; };
const fmt = v => v == null || v === '' ? '' : won(v);
const shiftMonth = (m, k) => { const [y, mm] = m.split('-').map(Number); const d = new Date(y, mm - 1 + k, 1); return d.getFullYear() + '-' + pad(d.getMonth() + 1); };

function css() {
  if (document.getElementById('drive-css')) return;
  const st = document.createElement('style'); st.id = 'drive-css';
  st.textContent = `
body.wide .wrap{max-width:1040px}
.dv-sum{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-bottom:12px}
.dv-sum>div{background:var(--card);border-radius:16px;padding:13px 14px;box-shadow:var(--shadow)}
.dv-sum span{display:block;font-size:12px;color:var(--muted);margin-bottom:4px}
.dv-sum b{font-size:21px;font-weight:800;letter-spacing:-.02em}
.dv-sum b small{font-size:12px;font-weight:600;margin-left:2px}
.dv-sum .hl{background:var(--pri);color:var(--pri-ink)} .dv-sum .hl span{color:inherit;opacity:.85}
.dv-bar{height:8px;border-radius:6px;background:var(--chip);overflow:hidden;margin-top:8px}
.dv-bar i{display:block;height:100%;background:var(--pri);border-radius:6px}
.dv-tbl{width:100%;border-collapse:collapse;font-size:13.5px}
.dv-tbl th{font-size:12px;color:var(--muted);font-weight:700;text-align:right;padding:6px 6px;border-bottom:1px solid var(--line);white-space:nowrap}
.dv-tbl th:first-child,.dv-tbl td:first-child{text-align:left}
.dv-tbl td{padding:2px 4px;border-bottom:1px solid var(--line2);text-align:right;white-space:nowrap}
.dv-tbl tr.we td:first-child{color:var(--ar)}
.dv-tbl tr.today td{background:var(--pri-soft)}
.dv-tbl tr.tot td{font-weight:800;border-top:2px solid var(--line);border-bottom:0;padding:8px 6px}
.dv-tbl input,.dv-tbl select{width:100%;min-width:78px;box-sizing:border-box;border:1px solid transparent;background:var(--chip);border-radius:8px;padding:6px 8px;font:inherit;text-align:right;color:var(--text)}
.dv-tbl select{text-align:left;min-width:64px}
.dv-tbl input:focus,.dv-tbl select:focus{outline:0;border-color:var(--pri);background:var(--card)}
.dv-tbl input.dirty{border-color:var(--warn)}
.dv-st{font-size:11px;font-weight:700;border-radius:8px;padding:2px 7px;display:inline-block}
.dv-st.wait{background:var(--warn-soft);color:var(--warn)} .dv-st.ok{color:var(--faint)} .dv-st.del{background:var(--bad-soft);color:var(--bad)}
.dv-net.neg{color:var(--bad)}
.dv-end{display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-top:14px;font-size:13.5px}
.dv-end label{display:flex;gap:8px;align-items:center}
.dv-end input{width:120px;border:1px solid var(--line);border-radius:8px;padding:7px 9px;font:inherit;text-align:right;background:var(--chip)}
.dv-note{font-size:12px;color:var(--muted);line-height:1.7;margin-top:10px}
.dv-form{display:grid;grid-template-columns:150px 130px 1fr 1fr 2fr auto;gap:8px;align-items:end;margin-bottom:14px}
.dv-form label{font-size:11.5px;color:var(--muted);display:flex;flex-direction:column;gap:4px}
.dv-form input{border:1px solid var(--line);border-radius:8px;padding:8px 9px;font:inherit;background:var(--chip);color:var(--text)}
.dv-form button,.dv-x{white-space:nowrap;border:0;border-radius:10px;padding:9px 16px;font-weight:800;background:var(--pri);color:var(--pri-ink);cursor:pointer}
.dv-x{background:var(--chip);color:var(--muted);padding:4px 10px;font-weight:700}
.dv-saving{font-size:12px;color:var(--warn);font-weight:700;margin-left:8px}
@media (max-width:760px){.dv-sum{grid-template-columns:1fr 1fr}.dv-form{grid-template-columns:1fr 1fr}.dv-wide{overflow-x:auto}}`;
  document.head.appendChild(st);
}

function subscribe() {
  un.splice(0).forEach(f => f());
  D.ready = 0; D.err = ''; D.days = {}; D.pays = {}; D.year = {};
  if (api.demo) seedDemo();
  const fail = e => { D.err = e.code === 'permission-denied' ? '이 계정에서는 볼 수 없는 화면입니다. (Firestore 규칙 게시가 필요할 수 있습니다)' : '자료를 읽지 못했습니다: ' + (e.code || e.message); draw(); };
  un.push(api.watch('drive', rows => { D.days = {}; rows.forEach(([id, d]) => { if (id.startsWith('d-')) D.days[d.date || id.slice(2)] = d; }); D.ready |= 1; draw(true); }, fail));
  un.push(api.watch('drivepay', rows => { D.pays = Object.fromEntries(rows); D.ready |= 2; draw(true); }, fail));
  un.push(api.watch('owner', rows => { D.year = {}; rows.forEach(([id, d]) => { if (id.startsWith('year-')) D.year[id.slice(5)] = d; }); D.ready |= 4; draw(true); }, () => { D.ready |= 4; draw(true); }));
}

// 시험 화면용 예시 자료(실제 금액 아님)
function seedDemo() {
  if (api.mem.drive) return;
  const m = thisMonth(), t = today();
  daysOf(m).forEach((d, i) => {
    const dow = new Date(d + 'T00:00:00').getDay();
    if (dow < 3 || dow > 5) return;
    const v = dow === 5 ? 150000 : 100000;
    api.set('drive/d-' + d, { date: d, point: 0, cash: v, account: 0, supplies: 0, other: 0, kind: d <= t ? '실적' : '예상', st: i % 7 === 3 ? '대기' : '반영', at: new Date().toISOString(), by: 'excel' });
  });
  api.set('drivepay/demo1', { paid: m + '-03', month: shiftMonth(m, -1), ar: 230000, sj: 370000, memo: '예시', st: '반영', row: 11 });
  api.set('owner/year-' + m.slice(0, 4), { year: m.slice(0, 4), months: [{ m, salary: 3200000, bonus: 0, drive: 450000, income: 3650000, expense: 3480000, shortfall: 280000, needGross: 1000000, workDays: 15 }] });
}

const editing = () => host && host.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName);
const rowOfMonth = m => ((D.year[m.slice(0, 4)] || {}).months || []).find(x => x.m === m) || null;
const dayDoc = d => D.days[d] || null;
const income = r => r ? INCOME.reduce((s, k) => s + (r[k] || 0), 0) : 0;
const cost = r => r ? COST.reduce((s, k) => s + (r[k] || 0), 0) : 0;

function summary(m) {
  const ds = daysOf(m), t = today();
  let got = 0, plan = 0, worked = 0;
  ds.forEach(d => { const r = dayDoc(d); const v = income(r); if (!v) return; if (r.kind === '실적') { got += v; worked++; } else plan += v; }); // 번 돈 = '실적'으로 표시한 날만(2026-12-16 성진님 결정)
  const row = rowOfMonth(m);
  const need = row && typeof row.needGross === 'number' ? row.needGross : null;
  const left = need == null ? null : Math.max(0, need - got);
  const avg = worked ? got / worked : DAILY;
  return { got, plan, need, left, worked, leftDays: left == null ? null : Math.ceil(left / Math.max(avg, 1)), avg, row };
}

function draw(fromData) {
  if (!host) return;
  // 자료가 바뀌어도 입력 중이면 다시 그리지 않음(커서가 튀지 않게). 포커스가 옮겨 간 뒤에 판단
  if (fromData) {
    clearTimeout(D.t);
    D.t = setTimeout(() => { if (!host) return; if (editing()) { D.pending = true; return; } draw(); }, 0);
    return;
  }
  D.pending = false;
  if (D.err) { host.innerHTML = `<div class="empty">${esc(D.err)}</div>`; return; }
  if ((D.ready & 3) !== 3) { host.innerHTML = '<div class="empty">불러오는 중입니다…</div>'; return; }
  const m = D.month = D.month || thisMonth();
  const s = summary(m);
  const pct = s.need ? Math.min(100, s.got / s.need * 100) : 0;
  const waitN = Object.values(D.days).filter(x => x.st === '대기').length + Object.values(D.pays).filter(x => x.st !== '반영').length;
  host.innerHTML = `<div class="dv">
    <div class="mnav"><h2>${ymTxt(m)} <span class="dv-saving" id="dv-saving">${D.saving ? '저장 중…' : ''}</span></h2><div class="arrows"><button data-mv="-1" aria-label="이전 달">‹</button><button data-mv="today">이번 달</button><button data-mv="1" aria-label="다음 달">›</button></div></div>
    <div class="dv-sum">
      <div class="hl"><span>대리운전으로 벌어야 할 돈</span><b class="num">${s.need == null ? '—' : won(s.need) + '<small>원</small>'}</b>${s.need ? `<div class="dv-bar" style="background:rgba(255,255,255,.3)"><i style="width:${pct.toFixed(1)}%;background:#fff"></i></div>` : ''}</div>
      <div><span>번 돈 (실적)</span><b class="num">${won(s.got)}<small>원</small></b></div>
      <div><span>앞으로 더 벌 돈</span><b class="num">${s.left == null ? '—' : won(s.left) + '<small>원</small>'}</b></div>
      <div><span>남은 근무일 (하루 ${won(Math.round(s.avg / 1000) * 1000)}원 기준)</span><b class="num">${s.leftDays == null ? '—' : s.leftDays + '<small>일</small>'}</b></div>
    </div>
    <div class="seg"><button data-tab="day" aria-pressed="${D.tab === 'day'}">일일 수입</button><button data-tab="pay" aria-pressed="${D.tab === 'pay'}">송금 기록</button></div>
    <div class="card dv-wide">${D.tab === 'day' ? dayTable(m) : payView(m)}</div>
    <div class="dv-note">${waitN ? `<b style="color:var(--warn)">엑셀 반영 대기 ${waitN}건</b> · ` : ''}PC가 10분마다 엑셀이 닫혀 있을 때 엑셀에 적습니다. 엑셀에서 직접 고친 값도 이 화면에 다시 올라옵니다.<br>
      입력: 숫자 입력 후 Enter(아래 칸) · Tab(오른쪽 칸) · 엑셀에서 여러 칸을 복사해 붙여넣기 가능 · 빈칸은 0으로 적습니다(월말 충전비·톨비는 빈칸 = 미확정).
      ${s.row ? '' : '<br>이 달의 \'벌어야 할 돈\'은 엑셀 월정산이 저장·반영되면 나타납니다.'}</div></div>`;
  bind(m);
}

function dayTable(m) {
  const t = today(), ds = daysOf(m), last = ds[ds.length - 1], L = dayDoc(last) || {};
  let tot = { point: 0, cash: 0, account: 0, supplies: 0, other: 0 };
  const rows = ds.map((d, i) => {
    const r = dayDoc(d) || {};
    COLS.forEach(([k]) => tot[k] += r[k] || 0);
    const net = income(r) - cost(r);
    const dow = new Date(d + 'T00:00:00').getDay();
    const st = r.st === '대기' ? '<span class="dv-st wait">반영 대기</span>' : r.st === '반영' ? '<span class="dv-st ok">반영됨</span>' : '';
    const kind = r.kind || (d > t ? '예상' : '실적');
    return `<tr class="${dow === 0 || dow === 6 ? 'we' : ''} ${d === t ? 'today' : ''}" data-d="${d}">
      <td>${+d.slice(8)}일 (${wd(d)})</td>
      ${COLS.map(([k], c) => `<td><input inputmode="numeric" data-r="${i}" data-c="${c}" data-k="${k}" value="${fmt(r[k])}"></td>`).join('')}
      <td><select data-k="kind" data-r="${i}"><option${kind === '실적' ? ' selected' : ''}>실적</option><option${kind === '예상' ? ' selected' : ''}>예상</option></select></td>
      <td class="dv-net num ${net < 0 ? 'neg' : ''}">${net ? won(net) : ''}</td><td>${st}</td></tr>`;
  }).join('');
  const tin = tot.point + tot.cash + tot.account, tco = tot.supplies + tot.other;
  return `<table class="dv-tbl"><thead><tr><th>날짜</th>${COLS.map(([, t]) => `<th>${t}</th>`).join('')}<th>구분</th><th>순수익</th><th>엑셀</th></tr></thead>
    <tbody>${rows}<tr class="tot"><td>합계</td>${COLS.map(([k]) => `<td class="num">${won(tot[k])}</td>`).join('')}<td></td><td class="num">${won(tin - tco)}</td><td></td></tr></tbody></table>
    <div class="dv-end"><b>월말 비용 (${+last.slice(5, 7)}/${+last.slice(8)} 칸)</b>
      <label>충전비 <input inputmode="numeric" data-end="charge" value="${fmt(L.charge)}" placeholder="미확정"></label>
      <label>톨게이트비 <input inputmode="numeric" data-end="toll" value="${fmt(L.toll)}" placeholder="미확정"></label></div>`;
}

function payView(m) {
  const list = Object.entries(D.pays).filter(([, p]) => p.st !== '삭제').sort((a, b) => (b[1].paid || '').localeCompare(a[1].paid || ''));
  const st = p => p.st === '대기' ? '<span class="dv-st wait">반영 대기</span>' : p.st === '삭제대기' ? '<span class="dv-st del">삭제 대기</span>' : '<span class="dv-st ok">반영됨</span>';
  return `<div class="dv-form">
      <label>송금한 날<input type="date" id="pf-paid" value="${today()}"></label>
      <label>정산월<input type="month" id="pf-month" value="${m}"></label>
      <label>강아라에게<input inputmode="numeric" id="pf-ar" placeholder="0"></label>
      <label>김성진에게<input inputmode="numeric" id="pf-sj" placeholder="0"></label>
      <label>메모<input id="pf-memo"></label>
      <button id="pf-add">추가</button></div>
    <table class="dv-tbl"><thead><tr><th>송금한 날</th><th>정산월</th><th>강아라</th><th>김성진</th><th style="text-align:left">메모</th><th>엑셀</th><th></th></tr></thead><tbody>
    ${list.map(([id, p]) => `<tr><td>${esc(p.paid)}</td><td style="text-align:right">${esc((p.month || '').slice(0, 7))}</td><td class="num">${won(p.ar)}</td><td class="num">${won(p.sj)}</td><td style="text-align:left">${esc(p.memo || '')}</td><td>${st(p)}</td>
      <td>${p.st === '삭제대기' ? '' : `<button class="dv-x" data-del="${esc(id)}">삭제</button>`}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">송금 기록이 없습니다</td></tr>'}
    </tbody></table>`;
}

// ---------- 저장 ----------
function saveDay(d, patch) {
  const cur = dayDoc(d) || { date: d };
  const next = Object.assign({}, cur, patch);
  const same = Object.keys(patch).every(k => (cur[k] ?? null) === (patch[k] ?? null));
  if (same) return;
  next.date = d; next.st = '대기'; next.by = 'web'; next.at = new Date().toISOString();
  if (!next.kind) next.kind = d > today() ? '예상' : '실적';
  // 오늘까지 날짜에 금액을 적으면 실제 번 돈 → '실적'으로 바꿈(계획은 앞날에 '예상'으로)
  if (!('kind' in patch) && d <= today() && next.kind !== '실적') { next.kind = '실적'; const sel = host && host.querySelector(`tr[data-d="${d}"] select[data-k="kind"]`); if (sel) sel.value = '실적'; }
  COLS.forEach(([k]) => { if (next[k] === undefined) next[k] = null; });
  D.days[d] = next;
  const tr = host && host.querySelector(`tr[data-d="${d}"]`);
  if (tr) { const net = income(next) - cost(next), tds = tr.children, n = tds.length; tds[n - 2].textContent = net ? won(net) : ''; tds[n - 2].classList.toggle('neg', net < 0); tds[n - 1].innerHTML = '<span class="dv-st wait">반영 대기</span>'; }
  D.saving++; mark();
  api.set('drive/d-' + d, next).catch(e => alert('저장하지 못했습니다: ' + (e.code || e.message))).finally(() => { D.saving--; mark(); });
}
function mark() { const el = document.getElementById('dv-saving'); if (el) el.textContent = D.saving ? '저장 중…' : ''; }

function bind(m) {
  host.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { D.month = b.dataset.mv === 'today' ? thisMonth() : shiftMonth(m, +b.dataset.mv); draw(); });
  host.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { D.tab = b.dataset.tab; draw(); });
  const ds = daysOf(m);
  const cell = (r, c) => host.querySelector(`input[data-r="${r}"][data-c="${c}"]`);
  host.querySelectorAll('input[data-k]').forEach(inp => {
    inp.onfocus = () => { inp.value = inp.value.replace(/,/g, ''); inp.select(); };
    inp.oninput = () => inp.classList.add('dirty');
    inp.onblur = () => {
      const v = num(inp.value); inp.value = fmt(v); inp.classList.remove('dirty');
      saveDay(ds[+inp.dataset.r], { [inp.dataset.k]: v });
      setTimeout(() => { if (D.pending && !editing()) draw(); }, 0);
    };
    inp.onkeydown = e => {
      const r = +inp.dataset.r, c = +inp.dataset.c;
      const go = (rr, cc) => { const x = cell(rr, cc); if (x) { e.preventDefault(); x.focus(); } };
      if (e.key === 'Enter' || e.key === 'ArrowDown') go(r + (e.shiftKey ? -1 : 1), c);
      else if (e.key === 'ArrowUp') go(r - 1, c);
    };
    inp.onpaste = e => {
      const txt = (e.clipboardData || window.clipboardData).getData('text');
      if (!/[\t\n]/.test(txt.trim())) return;
      e.preventDefault();
      const lines = txt.replace(/\r/g, '').replace(/\n$/, '').split('\n');
      const r0 = +inp.dataset.r, c0 = +inp.dataset.c;
      lines.forEach((ln, i) => {
        const d = ds[r0 + i]; if (!d) return;
        const patch = {};
        ln.split('\t').forEach((v, j) => { const col = COLS[c0 + j]; if (col) patch[col[0]] = num(v); });
        saveDay(d, patch);
      });
      inp.blur(); draw();
    };
  });
  host.querySelectorAll('select[data-k="kind"]').forEach(sel => sel.onchange = () => saveDay(ds[+sel.dataset.r], { kind: sel.value }));
  host.querySelectorAll('input[data-end]').forEach(inp => {
    inp.onfocus = () => { inp.value = inp.value.replace(/,/g, ''); };
    inp.onblur = () => { const v = num(inp.value); inp.value = fmt(v); saveDay(ds[ds.length - 1], { [inp.dataset.end]: v }); };
    inp.onkeydown = e => { if (e.key === 'Enter') inp.blur(); };
  });
  const add = host.querySelector('#pf-add');
  if (add) add.onclick = () => {
    const v = id => host.querySelector(id).value;
    const paid = v('#pf-paid'), month = v('#pf-month');
    const ar = num(v('#pf-ar')) || 0, sj = num(v('#pf-sj')) || 0;
    if (!paid || !month) return alert('송금한 날과 정산월을 넣어 주세요.');
    if (!ar && !sj) return alert('보낸 금액을 넣어 주세요.');
    const id = 'w' + Date.now();
    api.set('drivepay/' + id, { paid, month: month + '-01', ar, sj, memo: v('#pf-memo').trim(), st: '대기', row: null, by: 'web', at: new Date().toISOString() })
      .catch(e => alert('저장하지 못했습니다: ' + (e.code || e.message)));
  };
  host.querySelectorAll('[data-del]').forEach(b => b.onclick = () => {
    const id = b.dataset.del, p = D.pays[id]; if (!p) return;
    if (!confirm(`${p.paid} 송금 기록을 지울까요?`)) return;
    if (p.st === '대기' || !p.row) api.del('drivepay/' + id);
    else api.merge('drivepay/' + id, { st: '삭제대기', at: new Date().toISOString() });
  });
}

export function mount(el) {
  host = el; css(); document.body.classList.add('wide');
  if (!started) {
    started = true;
    initFamily().then(() => onFamily(f => {
      const now = f.state === 'in' && f.owner ? f.user.uid : null;
      if (now === uid) return; uid = now; api = f.api;
      if (!now) { un.splice(0).forEach(x => x()); D.ready = 0; D.err = '이 계정에서는 볼 수 없는 화면입니다.'; return draw(); }
      subscribe();
    })).catch(e => { D.err = '연결하지 못했습니다: ' + e.message; draw(); });
  }
  draw();
}
export function unmount() { host = null; document.body.classList.remove('wide'); }
