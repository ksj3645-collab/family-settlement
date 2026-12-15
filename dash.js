/* 가족노트 – 성진 전용 '내 대시보드' (2026-12-15)
 * 엑셀 '대시보드' 시트를 휴대폰에서 보는 화면. 값은 PC(tools/dash-sync.js)가 Firestore owner 컬렉션에 올림
 *   owner/dash-YYYY-MM : 엑셀에서 그 달을 선택해 저장했을 때의 대시보드 값(스냅샷)
 *   owner/year-YYYY    : 연간 월별 월급·대리운전 배분·보너스·수입·지출(월정산 시트)
 * 운용 목적(12/16): 그 달 지출 − 본업(월급+보너스) = 마이너스가 안 나려면 필요한 대리운전 배분
 * 읽기는 Firestore 규칙에서 성진 이메일만 허용합니다. 메뉴도 성진 계정에만 보입니다(app.js allowed). */
import { initFamily, onFamily, fam } from './family.js';

let host = null, started = false, unsub = null, uid = null;
const D = { dash: {}, year: {}, ready: false, err: '', month: null };

const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const isNum = x => typeof x === 'number' && isFinite(x);
// 숫자면 금액, '입력 확인' 같은 글자면 그대로(주황), 비면 —
const amt = (x, unit) => isNum(x) ? won(x) + (unit ? `<small>${unit}</small>` : '') : x ? `<span class="db-txt">${esc(x)}</span>` : '—';
const pctTxt = (x, label) => isNum(x) ? `${label} ${x > 0 ? '+' : ''}${(x * 100).toFixed(1)}%` : x ? `${label} ${esc(x)}` : '';
const ymTxt = k => { const [y, m] = k.split('-'); return y + '년 ' + (+m) + '월'; };
const thisMonth = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
const stamp = iso => { if (!iso) return ''; const d = new Date(iso); return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };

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
.db-foot{font-size:11.5px;color:var(--muted);text-align:center;line-height:1.7;padding:6px 0 4px}`;
  document.head.appendChild(st);
}

function subscribe(api) {
  if (unsub) { unsub(); unsub = null; }
  D.ready = false; D.err = ''; D.dash = {}; D.year = {};
  if (api.demo) seedDemo(api);
  unsub = api.watch('owner', rows => {
    D.dash = {}; D.year = {};
    rows.forEach(([id, d]) => { if (id.startsWith('dash-')) D.dash[id.slice(5)] = d; else if (id.startsWith('year-')) D.year[id.slice(5)] = d; });
    D.ready = true; draw();
  }, e => { D.err = e.code === 'permission-denied' ? '이 계정에서는 볼 수 없는 화면입니다.' : '자료를 읽지 못했습니다: ' + (e.code || e.message); draw(); });
}

// 시험 화면용 예시 자료(실제 금액 아님)
function seedDemo(api) {
  if (api.mem.owner) return;
  const m = thisMonth(), [y, mm] = m.split('-').map(Number);
  const prev = k => { const d = new Date(y, mm - 1 - k, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  api.set('owner/dash-' + m, {
    month: m, income: 4200000, expense: 3650000, balance: 550000, incomeMoM: -0.081, expenseMoM: 0.034, surplusRate: 0.131,
    drive: { more: 120000, sjUnpaid: 0, arUnpaid: 300000, split: '비용 확정 대기', note: '월말까지 남은 돈은 보관합니다. (예시 문구)' },
    check: '입력 확인: 예시 카드 금액 공란 · 비용이 없으면 0 입력', driveActual: 780000, driveForecast: 800000, syncedAt: new Date().toISOString()
  });
  api.set('owner/year-' + y, { year: String(y), months: [3, 2, 1, 0].map(k => { const sal = 3200000, dv = [700000, 820000, 900000, 600000][3 - k], bo = [900000, 0, 400000, 0][3 - k], ex = [3700000, 3800000, 3530000, 3650000][3 - k]; return { m: prev(k), salary: sal, drive: dv, bonus: bo, income: sal + dv + bo, expense: ex, surplus: sal + dv + bo - ex }; }).filter(x => x.m.startsWith(String(y))) });
}

// 그 달의 월별 행(월정산): 월급·배분·보너스·지출
const rowOf = m => ((D.year[m.slice(0, 4)] || {}).months || []).find(x => x.m === m) || null;
function months() {
  const set = new Set(Object.keys(D.dash));
  Object.values(D.year).forEach(y => (y.months || []).forEach(x => set.add(x.m)));
  return [...set].sort();
}
function pick() {
  const ms = months(); if (!ms.length) return null;
  if (D.month && ms.includes(D.month)) return D.month;
  const t = thisMonth(); return ms.includes(t) ? t : ms[ms.length - 1];
}

function draw() {
  if (!host) return;
  if (D.err) { host.innerHTML = `<div class="empty">${esc(D.err)}</div>`; return; }
  if (!D.ready) { host.innerHTML = '<div class="empty">불러오는 중입니다…</div>'; return; }
  const m = D.month = pick();
  if (!m) { host.innerHTML = `<div class="card"><h3>아직 올라온 자료가 없습니다</h3><p class="db-note">PC에서 수입정산 엑셀을 저장하면 10분 안에 이 화면에 나타납니다.</p></div>`; return; }
  const d = D.dash[m] || null, r = rowOf(m), ms = months(), i = ms.indexOf(m);
  const warn = d && d.check && /입력 확인/.test(d.check) ? `<div class="db-warn">${esc(d.check)}</div>` : '';

  // 운용 목적: 지출 − 본업(월급+보너스) = 마이너스가 안 나려면 필요한 대리운전 배분
  let hero = '';
  if (r) {
    const base = (r.salary || 0) + (r.bonus || 0);
    const need = Math.max(0, r.expense - base);
    const gap = (r.drive || 0) - need; // + 여유, − 부족
    hero = `<section class="hero">
      <div class="eyebrow">이번 달 마이너스 안 나려면 필요한 대리운전</div>
      <div class="big num">${won(need)}<small>원</small></div>
      <div class="sub">${need ? `지출 ${won(r.expense)} − 월급 ${won(r.salary)}${r.bonus ? ' − 보너스 ' + won(r.bonus) : ''}` : '본업 수입만으로 지출을 다 덮는 달입니다'}</div>
      <div class="grid3">
        <div><span>대리운전 배분</span><b class="num">${won(r.drive)}</b></div>
        <div><span>${gap >= 0 ? '여유' : '부족'}</span><b class="num">${gap >= 0 ? '+' : '−'}${won(Math.abs(gap))}</b></div>
        <div><span>달성률</span><b class="num">${need ? Math.round((r.drive || 0) / need * 100) + '%' : '—'}</b></div>
      </div>
      ${need ? `<div class="bar"><i style="width:${Math.min(100, (r.drive || 0) / need * 100).toFixed(1)}%"></i></div>` : ''}
      <div class="row"><span>${gap >= 0 ? '이번 달 마이너스 없음' : '이대로면 ' + won(-gap) + '원 마이너스'}</span><span>예상 잔액 <b>${won(r.income - r.expense)}</b></span></div></section>`;
  }

  const dr = (d && d.drive) || null;
  const drive = dr ? `<section class="card"><div class="ch"><h3>대리운전 월간 배분</h3></div>
      <div class="db-grid">
        <div class="hl"><span>더 벌 금액</span><b class="num">${amt(dr.more, '원')}</b></div>
        <div><span>6:4 배분금 합계</span><b class="num">${amt(dr.split, isNum(dr.split) ? '원' : '')}</b></div>
        <div><span>김성진 미지급</span><b class="num" style="color:var(--sj)">${amt(dr.sjUnpaid, '원')}</b></div>
        <div><span>강아라 미지급</span><b class="num" style="color:var(--ar)">${amt(dr.arUnpaid, '원')}</b></div>
      </div>${dr.note ? `<div class="db-note">${esc(dr.note)}</div>` : ''}</section>` : '';

  const yr = (D.year[m.slice(0, 4)] || {}).months || [];
  const yMax = Math.max(1, ...yr.flatMap(x => [x.income, x.expense].filter(isNum)));
  const h = x => isNum(x) ? Math.max(2, x / yMax * 100).toFixed(1) : 0;
  const needOf = x => Math.max(0, x.expense - (x.salary || 0) - (x.bonus || 0));
  const trend = yr.length ? `<section class="card"><div class="ch"><h3>월별 수입·지출</h3><div class="db-legend"><span><em style="background:var(--sj)"></em>수입</span><span><em style="background:var(--pri)"></em>지출</span></div></div>
      <div class="db-chart">${yr.map(x => `<div class="m ${x.m === m ? 'sel' : ''}"><div class="bs"><i class="in" style="height:${h(x.income)}%"></i><i class="out" style="height:${h(x.expense)}%"></i></div></div>`).join('')}</div>
      <div class="db-xl">${yr.map(x => `<span class="${x.m === m ? 'sel' : ''}">${+x.m.slice(5)}월</span>`).join('')}</div>
      <div class="db-wk h" style="margin-top:12px"><span>월</span><span>필요 대리운전</span><span>배분</span><span>잔액</span></div>
      ${yr.map(x => `<div class="db-wk num ${x.m === m ? 'now' : ''}"><span>${+x.m.slice(5)}월</span><span>${won(needOf(x))}</span><span>${won(x.drive)}</span><span style="color:${x.income - x.expense < 0 ? 'var(--bad)' : 'var(--ok)'}">${won(x.income - x.expense)}</span></div>`).join('')}</section>` : '';

  const syncedAt = (d && d.syncedAt) || (D.year[m.slice(0, 4)] || {}).syncedAt;
  host.innerHTML = `<div class="db">
    <div class="mnav"><h2>${ymTxt(m)}</h2><div class="arrows"><button data-mv="-1" ${i <= 0 ? 'disabled' : ''} aria-label="이전 달">‹</button><button data-mv="1" ${i >= ms.length - 1 ? 'disabled' : ''} aria-label="다음 달">›</button></div></div>
    ${warn}${hero}${drive}${trend}
    <div class="db-foot">성진님 계정에서만 보이는 화면입니다.<br>필요 대리운전 = 지출 − 월급 − 보너스 (엑셀 월정산 기준) · ${stamp(syncedAt)} 반영<br>${d ? '' : '대리운전 월간 배분은 엑셀에서 이 달을 고르고 저장하면 생깁니다.'}</div></div>`;
  host.querySelectorAll('[data-mv]').forEach(b => b.onclick = () => { const j = i + (+b.dataset.mv); if (ms[j]) { D.month = ms[j]; draw(); window.scrollTo({ top: 0 }); } });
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
