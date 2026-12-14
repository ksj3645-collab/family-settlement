/* 가족노트 – 독서 '우리집 책장'
 * books/<자동ID>   {uid, name, title, stars(1~5), note, date:'YYYY-MM-DD', at}
 * rewards/<배지ID> {item, amount, by}   부모가 거는 보상 (예: 문화상품권 10000)
 * payouts/<uid>__<연도>__<배지ID> {paid:true, at, by}   부모가 지급 완료 표시
 * users/<uid>.title  고른 칭호
 * 배지는 매년 새로 시작하고, 책 기록을 날짜순으로 다시 돌려 계산합니다(따로 저장하지 않음). */
import { initFamily, onFamily, fam, PARENTS, KIDS } from './family.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const md = iso => { const [, m, d] = String(iso).split('-'); return `${+m}.${+d}`; };
const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const norm = s => String(s || '').replace(/[\s·:,.!?'"()\[\]-]/g, '').toLowerCase();
const FAMILY = [...PARENTS, ...KIDS];
const SHORT = { '김성진': '성진', '강아라': '아라', '김소화': '소화', '김대건': '대건' };
const TIER = { b: ['브론즈', 'br'], s: ['실버', 'sv'], g: ['골드', 'gd'], p: ['플래티넘', 'pt'] };

// ---------- 배지 정의: test(나의 올해 책들, 가족 올해 책들) ----------
const months = bs => new Set(bs.map(b => b.date.slice(5, 7)));
function streak(bs) { const m = months(bs); let best = 0, cur = 0; for (let i = 1; i <= 12; i++) { if (m.has(String(i).padStart(2, '0'))) { cur++; best = Math.max(best, cur); } else cur = 0; } return best; }
const maxInMonth = bs => Math.max(0, ...[...months(bs)].map(m => bs.filter(b => b.date.slice(5, 7) === m).length));
const notes = bs => bs.filter(b => (b.note || '').trim().length >= 5).length;
const sameAsOther = (bs, all, uid) => bs.some(b => all.some(o => o.uid !== uid && norm(o.title) === norm(b.title)));
const allFourSame = all => { const g = {}; all.forEach(b => { (g[norm(b.title)] = g[norm(b.title)] || new Set()).add(b.name); }); return Object.values(g).some(s => s.size >= 4); };
export const BADGES = [
  { id: 'first', icon: '📖', t: 'b', name: '첫 페이지', cond: '올해 첫 책 기록', test: bs => bs.length >= 1 },
  { id: 'c5', icon: '5', t: 'b', name: '책장 채우기', cond: '올해 5권', test: bs => bs.length >= 5 },
  { id: 'c10', icon: '10', t: 's', name: '열 권의 문', cond: '올해 10권', test: bs => bs.length >= 10 },
  { id: 'c25', icon: '25', t: 'g', name: '책벌레', cond: '올해 25권', title: '책벌레', test: bs => bs.length >= 25 },
  { id: 'c50', icon: '50', t: 'p', name: '살아있는 도서관', cond: '올해 50권', title: '살아있는 도서관', test: bs => bs.length >= 50 },
  { id: 's3', icon: '🔥', t: 'b', name: '불씨', cond: '3달 연속 매달 1권 이상', test: bs => streak(bs) >= 3 },
  { id: 's6', icon: '🔥', t: 's', name: '꺼지지 않는 불', cond: '6달 연속', test: bs => streak(bs) >= 6 },
  { id: 's9', icon: '🔥', t: 'g', name: '끊지 않는 자', cond: '9달 연속', title: '끊지 않는 자', test: bs => streak(bs) >= 9 },
  { id: 's12', icon: '🏅', t: 'p', name: '1년 완주', cond: '1월부터 12월까지 매달', title: '1년 완주자', test: bs => streak(bs) >= 12 },
  { id: 'lv15', icon: '👑', t: 'p', name: '왕관', cond: '올해 Lv.15 달성 (15권)', title: '왕관의 독서가', test: bs => bs.length >= CROWN },
  { id: 'r5', icon: '✍', t: 'b', name: '한 줄 평론가', cond: '후기 쓴 책 5권', test: bs => notes(bs) >= 5 },
  { id: 'r15', icon: '✍', t: 's', name: '날카로운 눈', cond: '후기 쓴 책 15권', test: bs => notes(bs) >= 15 },
  { id: 'r30', icon: '🖋', t: 'g', name: '평론가', cond: '후기 쓴 책 30권', title: '평론가', test: bs => notes(bs) >= 30 },
  { id: 'h_dawn', icon: '🌙', t: 's', name: '새벽의 독서가', hidden: true, cond: '새벽 4~6시에 기록', title: '새벽의 독서가', test: bs => bs.some(b => { const h = new Date(b.at).getHours(); return h >= 4 && h < 6; }) },
  { id: 'h_month5', icon: '⚡', t: 'g', name: '폭풍 독서', hidden: true, cond: '한 달에 5권', title: '폭풍 독서가', test: bs => maxInMonth(bs) >= 5 },
  { id: 'h_star', icon: '⭐', t: 's', name: '인생 책 수집가', hidden: true, cond: '별 5개 준 책 5권', test: bs => bs.filter(b => b.stars === 5).length >= 5 },
  { id: 'h_same', icon: '🤝', t: 'b', name: '같은 책 다른 생각', hidden: true, cond: '다른 가족이 읽은 책을 나도 읽기', test: (bs, all, uid) => sameAsOther(bs, all, uid) },
  { id: 'fam50', icon: '🏠', t: 'g', fam: true, name: '책 읽는 집', cond: '가족 합계 50권', test: (bs, all) => all.length >= 50 },
  { id: 'fam100', icon: '🏰', t: 'p', fam: true, name: '우리집 도서관', cond: '가족 합계 100권', test: (bs, all) => all.length >= 100 },
  { id: 'fam4', icon: '👨‍👩‍👧‍👦', t: 'p', fam: true, name: '네 명의 한 권', hidden: true, cond: '가족 4명이 같은 책 읽기', test: (bs, all) => allFourSame(all) }
];

// 날짜순으로 한 권씩 더해 가며 처음 조건을 채운 날을 찾음 → {배지ID: 날짜}
function earnedOf(uid, yearBooks) {
  const all = [...yearBooks].sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at));
  const out = {}, mine = [], seen = [];
  for (const b of all) {
    seen.push(b); if (b.uid === uid) mine.push(b);
    for (const g of BADGES) if (!out[g.id] && g.test(mine, seen, uid)) out[g.id] = b.date;
  }
  return out;
}

// ---------- 레벨: 책 1권 = 1레벨, 매년 1월 Lv.0 부터 ----------
// Lv.15 를 달성하면 번쩍이는 왕관이 이름 옆에 붙고, 기본 보상 10만 원(부모가 바꿀 수 있음)
const CROWN = 15;
const LVNAME = [[0, '시작'], [1, '첫 장'], [5, '독서가'], [10, '탐독가'], [15, '왕관의 독서가'], [25, '책의 달인'], [50, '전설의 독서가']];
function levelOf(uid, yb) { const lv = yb.filter(b => b.uid === uid).length; return { lv, name: LVNAME.filter(x => x[0] <= lv).pop()[1], crown: lv >= CROWN }; }
const crown = on => on ? '<span class="bk-crown" title="Lv.15 왕관">👑</span>' : '';
const DEF_REWARD = { lv15: { item: '보상', amount: 100000 } };
const rw = id => D.rewards[id] || DEF_REWARD[id];

// ---------- 상태 ----------
const D = { books: {}, rewards: {}, payouts: {}, users: {}, ready: false, err: '' };
let api = null, user = null, host = null, view = 'shelf', year = String(new Date().getFullYear()), stars = 0, listeners = [];
const yearBooks = y => Object.entries(D.books).map(([id, b]) => ({ id, ...b })).filter(b => String(b.date).startsWith(y));
const people = () => { const u = Object.entries(D.users).map(([uid, v]) => ({ uid, name: v.name, title: v.title })).filter(p => FAMILY.includes(p.name)); return u.sort((a, b) => FAMILY.indexOf(a.name) - FAMILY.indexOf(b.name)); };
const isParent = () => fam.role === 'parent';
const fail = e => toast('저장하지 못했습니다' + (e && e.code === 'permission-denied' ? ' (권한 없음)' : ''));
function toast(t, big) { let el = document.getElementById('bkToast'); if (!el) { el = document.createElement('div'); el.id = 'bkToast'; el.className = 'tv-toast'; document.body.appendChild(el); } el.innerHTML = t; el.classList.toggle('bk-big', !!big); el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), big ? 3200 : 1800); }

async function init() {
  await initFamily();
  onFamily(f => {
    api = f.api; const was = user && user.uid; user = f.state === 'in' ? f.user : null;
    if (user && was !== user.uid) {
      listeners.splice(0).forEach(x => x());
      const put = k => rows => { D[k] = Object.fromEntries(rows); D.ready = true; draw(true); };
      const err = e => { D.err = '자료를 읽지 못했습니다: ' + (e.code || e.message); draw(); };
      listeners.push(api.watch('books', put('books'), err), api.watch('rewards', put('rewards'), err), api.watch('payouts', put('payouts'), err), api.watch('users', put('users'), err));
      if (api.demo && !Object.keys(api.mem.users || {}).length) seedDemo();
    }
    draw(true);
  });
}
function seedDemo() {
  const names = ['김성진', '강아라', '김소화', '김대건'], uid = n => n === fam.name ? 'demo' : 'u' + names.indexOf(n);
  names.forEach(n => api.set('users/' + uid(n), { name: n }));
  const T = ['데미안', '아몬드', '불편한 편의점', '어린 왕자', '나미야 잡화점의 기적', '코스모스', '사피엔스', '총, 균, 쇠', '모순', '파친코', '채식주의자', '82년생 김지영'];
  const y = new Date().getFullYear();
  [[2, 14], [3, 9], [0, 6], [1, 4]].forEach(([ui, n]) => { for (let i = 0; i < n; i++) { const m = 1 + (i * 11 / Math.max(n - 1, 1) | 0); api.add('books', { uid: uid(names[ui]), name: names[ui], title: T[(i + ui) % T.length], stars: 3 + (i % 3), note: i % 2 ? '생각보다 훨씬 재미있었다' : '', date: `${y}-${String(m).padStart(2, '0')}-${String(3 + i).padStart(2, '0')}`, at: new Date(y, m - 1, 3 + i, ui === 2 && i === 2 ? 5 : 21).toISOString() }); } });
  api.set('rewards/c10', { item: '문화상품권', amount: 10000 }); api.set('rewards/c25', { item: '치킨', amount: 0 });
}

// ---------- 화면 ----------
function draw(keep) {
  if (!host) return;
  const y = scrollY;
  if (!user) host.innerHTML = '<div class="empty">가족 로그인 후 볼 수 있습니다.</div>';
  else if (!D.ready) host.innerHTML = '<div class="empty">책장을 불러오는 중입니다…</div>';
  else host.innerHTML = `<div class="seg bk-tabs"><button data-bv="shelf" aria-pressed="${view === 'shelf'}">책장</button><button data-bv="year" aria-pressed="${view === 'year'}">한 해 돌아보기</button></div>` + (view === 'year' ? yearView() : shelfView());
  bind();
  if (keep) scrollTo(0, y);
}
const rewardTxt = r => r ? `${esc(r.item)}${r.amount ? ' ' + won(r.amount) + '원' : ''}` : '';
function badgeTile(g, at, firstName, me) {
  const show = at || !g.hidden, [, cls] = TIER[g.t];
  return `<button class="bk-b ${at ? cls : 'off'}" data-badge="${g.id}" data-who="${esc(me)}"><i><span>${show ? g.icon : '?'}</span></i><b>${show ? esc(g.name) : '숨은 배지'}</b>${at && firstName === me ? '<em>최초</em>' : ''}${!at && rw(g.id) ? '<u>🎁</u>' : ''}</button>`;
}
function firstOf(yb) { // 배지별 가족 중 처음 딴 사람
  const f = {};
  people().forEach(p => { const e = earnedOf(p.uid, yb); for (const k in e) if (!f[k] || e[k] < f[k].d) f[k] = { d: e[k], n: p.name }; });
  return f;
}
function shelfView() {
  const yb = yearBooks(year), me = fam.name, mine = yb.filter(b => b.uid === user.uid);
  const earned = earnedOf(user.uid, yb), first = firstOf(yb);
  const cnt = Object.keys(earned).length, title = (D.users[user.uid] || {}).title;
  const nextCount = [5, 10, 25, 50].find(n => n > mine.length);
  const due = isParent() ? dueRewards(yb) : [];
  const feed = [...yb].sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at)).slice(0, 30);
  return `
  <section class="card bk-me"><div class="ch"><h3>${esc(me)}${crown(levelOf(user.uid, yb).crown)} ${title ? `<span class="bk-ttl">${esc(title)}</span>` : ''}</h3><span class="badge">${year}년 ${mine.length}권</span></div>
    ${(() => { const L = levelOf(user.uid, yb), R = rw('lv15'); return `<div class="bk-lv ${L.crown ? 'on' : ''}"><b>Lv.${L.lv}</b><span>${L.name}</span><small>${L.crown ? '👑 왕관 달성!' : `왕관까지 ${CROWN - L.lv}권${R ? ` · 🎁 ${rewardTxt(R)}` : ''}`}</small></div><div class="bk-prog bk-xp"><i style="width:${Math.min(L.lv / CROWN, 1) * 100}%"></i></div>`; })()}
    <div class="tv-sub">배지 ${cnt} / ${BADGES.length}${nextCount ? ` · 다음 권수 배지까지 ${nextCount - mine.length}권` : ''}</div>
    <div class="bk-prog"><i style="width:${cnt / BADGES.length * 100}%"></i></div>
    <div class="bk-grid">${BADGES.map(g => badgeTile(g, earned[g.id], first[g.id] && first[g.id].n, me)).join('')}</div>
    ${titlesOf(earned).length ? `<button class="tv-link" data-act="title">칭호 고르기</button>` : ''}
  </section>
  ${due.length ? `<div class="card bk-due"><h3>🎁 지급할 보상</h3>${due.map(d => `<div class="item"><span class="nm">${esc(SHORT[d.name] || d.name)} · ${esc(d.g.name)}</span><span class="st"><button class="tv-pill" data-pay="${esc(d.key)}">지급 완료</button></span><span class="meta">${rewardTxt(d.r)}</span></div>`).join('')}</div>` : ''}
  <div class="card bk-add"><h3>책 기록하기</h3>
    <input class="input" id="bkTitle" maxlength="80" placeholder="책 제목">
    <div class="bk-stars">${[1, 2, 3, 4, 5].map(i => `<button data-star="${i}" class="${i <= stars ? 'on' : ''}" aria-label="별 ${i}개">★</button>`).join('')}</div>
    <input class="input" id="bkNote" maxlength="200" placeholder="한 줄 후기 (선택)">
    <div class="bk-row"><label class="tv-sub" for="bkDate">읽은 날</label><input class="input bk-date" id="bkDate" type="date" value="${today()}"><button class="btn" data-act="save">저장</button></div>
  </div>
  <div class="sec">가족 책장</div>
  <div class="card">${feed.map(b => `<div class="bk-it"><div><b>${esc(b.title)}</b> <span class="bk-st">${'★'.repeat(b.stars || 0)}</span>
      <div class="tv-sub"><span class="bk-who w-${FAMILY.indexOf(b.name)}">${esc(SHORT[b.name] || b.name)}${yb.filter(x => x.uid === b.uid).length >= CROWN ? ' 👑' : ''}</span> ${md(b.date)}${b.note ? ' · ' + esc(b.note) : ''}</div></div>
      ${b.uid === user.uid ? `<button class="tv-link" data-del="${esc(b.id)}">지우기</button>` : ''}</div>`).join('') || '<div class="tv-sub">아직 기록이 없습니다. 첫 책을 기록해 보세요!</div>'}</div>
  ${D.err ? `<div class="note err">${esc(D.err)}</div>` : ''}
  <p class="note">책 1권을 기록할 때마다 1레벨씩 오르고, Lv.15를 달성하면 왕관이 붙습니다. 레벨과 배지는 매년 1월에 새로 시작합니다. 지난해 기록은 '한 해 돌아보기'에서 볼 수 있습니다.${api.demo ? ' (미리보기: 저장되지 않음)' : ''}</p>`;
}
const titlesOf = earned => BADGES.filter(g => g.title && earned[g.id] && (g.t === 'g' || g.t === 'p')).map(g => g.title);
function dueRewards(yb) {
  const out = [];
  people().filter(p => KIDS.includes(p.name)).forEach(p => { const e = earnedOf(p.uid, yb);
    BADGES.forEach(g => { const r = rw(g.id), key = `${p.uid}__${year}__${g.id}`; if (e[g.id] && r && !(D.payouts[key] || {}).paid) out.push({ name: p.name, g, r, key }); }); });
  return out;
}
function yearView() {
  const all = Object.values(D.books), years = [...new Set([String(new Date().getFullYear()), ...all.map(b => String(b.date).slice(0, 4))])].sort().reverse();
  const yb = yearBooks(year), P = people(), max = Math.max(1, ...P.map(p => yb.filter(b => b.uid === p.uid).length));
  const mon = Array.from({ length: 12 }, (_, i) => yb.filter(b => +b.date.slice(5, 7) === i + 1).length), mm = Math.max(1, ...mon);
  return `
  ${years.length > 1 ? `<div class="seg">${years.map(y => `<button data-yr="${y}" aria-pressed="${y === year}">${y}</button>`).join('')}</div>` : ''}
  <section class="hero tv-hero"><div class="eyebrow">${year}년 우리집 독서</div><div class="big num">${yb.length}<small>권</small></div><div class="sub">가족 합계 · ${P.length}명</div></section>
  <div class="card"><h3>사람별</h3>${P.map(p => { const n = yb.filter(b => b.uid === p.uid).length, e = earnedOf(p.uid, yb), paid = Object.entries(D.payouts).filter(([k, v]) => v.paid && k.startsWith(p.uid + '__' + year + '__')).map(([k]) => rw(k.split('__')[2])).filter(Boolean);
      const gc = paid.reduce((a, r) => a + (r.amount || 0), 0);
      return `<div class="bk-bar"><div class="ch"><b>${esc(SHORT[p.name] || p.name)}${crown(n >= CROWN)}${p.title ? ` <span class="bk-ttl">${esc(p.title)}</span>` : ''}</b><span class="num">Lv.${n} · ${n}권 · 배지 ${Object.keys(e).length}</span></div><div class="bk-prog w-${FAMILY.indexOf(p.name)}"><i style="width:${n / max * 100}%"></i></div>${paid.length ? `<div class="tv-sub">받은 보상 ${paid.length}개${gc ? ` · 합계 ${won(gc)}원` : ''}</div>` : ''}</div>`; }).join('')}</div>
  <div class="card"><h3>월별</h3><div class="bk-mon">${mon.map((n, i) => `<div><i style="height:${n / mm * 100}%"></i><b>${n || ''}</b><span>${i + 1}</span></div>`).join('')}</div></div>
  <div class="card"><h3>각자 별 5개 준 책</h3>${P.map(p => { const f = yb.filter(b => b.uid === p.uid && b.stars === 5); return f.length ? `<div class="bk-it"><div><b>${esc(SHORT[p.name] || p.name)}</b><div class="tv-sub">${f.map(b => esc(b.title)).join(' · ')}</div></div></div>` : ''; }).join('') || '<div class="tv-sub">아직 없습니다.</div>'}</div>`;
}

// ---------- 시트 ----------
function sheet(html) {
  let bg = document.getElementById('bkBg'), sh = document.getElementById('bkSheet');
  if (!bg) { bg = document.createElement('div'); bg.id = 'bkBg'; bg.className = 'sheet-bg'; document.body.appendChild(bg); sh = document.createElement('div'); sh.id = 'bkSheet'; sh.className = 'sheet'; document.body.appendChild(sh); bg.onclick = close; }
  sh.innerHTML = `<button class="close" data-x aria-label="닫기">✕</button><div class="grab"></div>` + html; bg.hidden = sh.hidden = false;
  sh.querySelector('[data-x]').onclick = close; return sh;
}
function close() { const bg = document.getElementById('bkBg'), sh = document.getElementById('bkSheet'); if (bg) bg.hidden = sh.hidden = true; }
function badgeSheet(id) {
  const g = BADGES.find(x => x.id === id), yb = yearBooks(year), e = earnedOf(user.uid, yb), at = e[id], first = firstOf(yb)[id], r = rw(id);
  const show = at || !g.hidden, [tn, cls] = TIER[g.t];
  const key = `${user.uid}__${year}__${id}`, got = (D.payouts[key] || {}).paid;
  const sh = sheet(`<div class="bk-big-b ${at ? cls : 'off'}"><i><span>${show ? g.icon : '?'}</span></i></div>
    <h2 class="bk-c">${show ? esc(g.name) : '숨은 배지'}</h2><p class="bk-c tv-sub">${tn}${g.fam ? ' · 가족 배지' : ''}</p>
    <p class="bk-c">${show ? esc(g.cond) : '조건은 비밀입니다. 따면 공개돼요.'}</p>
    ${at ? `<p class="bk-c tv-sub">${md(at)} 획득${first && first.n === fam.name ? ' · <b>가족 중 최초!</b>' : first ? ` · 최초: ${esc(SHORT[first.n] || first.n)}` : ''}${g.title && (g.t === 'g' || g.t === 'p') ? ` · 칭호 '${esc(g.title)}' 해금` : ''}</p>` : ''}
    ${r ? `<p class="bk-c">🎁 보상: <b>${rewardTxt(r)}</b>${at && !isParent() ? (got ? ' · 받음' : ' · 지급 대기') : ''}</p>` : ''}
    ${isParent() ? `<div class="card"><h3>보상 걸기 (부모만)</h3><div class="bk-row"><select class="input" id="bkRi">${['문화상품권', '치킨', '원하는 책', '용돈', '기타'].map(x => `<option ${r && r.item === x ? 'selected' : ''}>${x}</option>`).join('')}</select><input class="input num" id="bkRa" inputmode="numeric" placeholder="금액(원)" value="${r && r.amount ? r.amount : ''}"></div>
      <div class="bk-row"><button class="btn" data-rw="save">저장</button>${r ? '<button class="btn ghost" data-rw="del">보상 없애기</button>' : ''}</div><div class="tv-sub">아이들 화면에 목표로 보입니다. 아이가 따면 책장 위 '지급할 보상'에 뜹니다.</div></div>` : ''}`);
  const sv = sh.querySelector('[data-rw=save]'); if (sv) sv.onclick = () => { const a = +(sh.querySelector('#bkRa').value.replace(/[^\d]/g, '') || 0); api.set('rewards/' + id, { item: sh.querySelector('#bkRi').value, amount: a, by: fam.name }).then(() => { close(); toast('보상을 걸었습니다'); }).catch(fail); };
  const dl = sh.querySelector('[data-rw=del]'); if (dl) dl.onclick = () => api.del('rewards/' + id).then(close).catch(fail);
}
function titleSheet() {
  const e = earnedOf(user.uid, yearBooks(year)), cur = (D.users[user.uid] || {}).title || '';
  const sh = sheet(`<h2 class="bk-c">칭호 고르기</h2><p class="bk-c tv-sub">골드·플래티넘 배지로 해금한 칭호를 이름 옆에 달 수 있어요.</p>
    <div class="bk-titles">${['', ...titlesOf(e)].map(t => `<button class="tv-pill ${t === cur ? '' : 'on'}" data-t="${esc(t)}">${t ? esc(t) : '칭호 없음'}</button>`).join('')}</div>`);
  sh.querySelectorAll('[data-t]').forEach(b => b.onclick = () => api.merge('users/' + user.uid, { title: b.dataset.t }).then(close).catch(fail));
}

// ---------- 동작 ----------
function bind() {
  const $ = s => host.querySelector(s), $$ = s => host.querySelectorAll(s);
  $$('[data-bv]').forEach(b => b.onclick = () => { view = b.dataset.bv; draw(); scrollTo(0, 0); });
  $$('[data-yr]').forEach(b => b.onclick = () => { year = b.dataset.yr; draw(true); });
  $$('[data-star]').forEach(b => b.onclick = () => { stars = +b.dataset.star; $$('[data-star]').forEach(x => x.classList.toggle('on', +x.dataset.star <= stars)); });
  $$('[data-badge]').forEach(b => b.onclick = () => badgeSheet(b.dataset.badge));
  $$('[data-pay]').forEach(b => b.onclick = () => api.set('payouts/' + b.dataset.pay, { paid: true, at: new Date().toISOString(), by: fam.name }).then(() => toast('지급 완료로 표시했습니다')).catch(fail));
  $$('[data-del]').forEach(b => b.onclick = () => { if (confirm('이 기록을 지울까요?')) api.del('books/' + b.dataset.del).catch(fail); });
  const tl = $('[data-act=title]'); if (tl) tl.onclick = titleSheet;
  const sv = $('[data-act=save]');
  if (sv) sv.onclick = async () => {
    const title = $('#bkTitle').value.trim(), date = $('#bkDate').value || today();
    if (!title) return toast('책 제목을 적어 주세요');
    if (!stars) return toast('별점을 눌러 주세요');
    const y = date.slice(0, 4), before = earnedOf(user.uid, yearBooks(y));
    sv.disabled = true;
    try {
      const note = $('#bkNote').value.trim();
      await api.add('books', { uid: user.uid, name: fam.name, title, stars, note, date, at: new Date().toISOString() });
      stars = 0; year = y;
      const after = earnedOf(user.uid, yearBooks(y)), fresh = BADGES.filter(g => after[g.id] && !before[g.id]);
      const lv1 = levelOf(user.uid, yearBooks(y));
      if (lv1.lv === CROWN) { const R = rw('lv15'); toast(`<span class="bk-pop bk-crown">👑</span><b>Lv.15 왕관 달성!</b><small>${R ? '🎁 ' + rewardTxt(R) : '올해의 왕관'}</small>`, true); }
      else if (fresh.length) { const g = fresh[fresh.length - 1], r = rw(g.id); toast(`<span class="bk-pop">${g.icon}</span><b>새 배지! ${esc(g.name)}</b><small>${TIER[g.t][0]}${fresh.length > 1 ? ` 외 ${fresh.length - 1}개` : ''}${r ? ` · 🎁 ${rewardTxt(r)}` : ''}</small>`, true); }
      else toast(`<span class="bk-pop">⬆</span><b>레벨 업! Lv.${lv1.lv}</b><small>${lv1.lv < CROWN ? `왕관까지 ${CROWN - lv1.lv}권` : lv1.name}</small>`, true);
      draw();
    } catch (e) { fail(e); sv.disabled = false; }
  };
}

let started = false;
export function mount(el) {
  host = el;
  if (!started) { started = true; init().catch(e => { D.err = '책장에 연결하지 못했습니다: ' + e.message; D.ready = true; draw(); }); }
  draw();
}
export function unmount() { host = null; close(); }
export function backToTop() { view = 'shelf'; }
