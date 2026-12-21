/* 가족노트 – 독서 '우리집 책장'
 * books/<자동ID>   {uid, name, title, stars(0.5~5, 반 개 단위), note, genre, author, series, seriesEnd, rec, date:'YYYY-MM-DD', at}
 * rewards/<배지단계ID> {item, amount, by}   부모가 거는 보상 (예: 문화상품권 10000)
 * payouts/<uid>__<연도>__<배지단계ID> {paid:true, at, by}   부모가 지급 완료 표시
 * custom/<자동ID>  {to, toName, name, icon, note, date, by}   부모가 주는 깜짝 배지
 * users/<uid>      {name, title(칭호), pins:[대표 배지 최대 3개]}
 * 배지·레벨은 매년 1월에 새로 시작하고, 책 기록을 날짜순으로 다시 돌려 계산합니다(따로 저장하지 않음).
 * 지난해 기록은 '한 해 돌아보기 → 명예의 전당'에 남습니다. */
import { initFamily, onFamily, fam, PARENTS, KIDS } from './family.js';

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// 글 속 인터넷 주소(유튜브 등)를 누르면 새 창으로 열리는 링크로
const linky = s => esc(s).replace(/(?:https?:\/\/|www\.)[^\s<]+/gi, m => {
  const u = m.replace(/(?:[.,!?)\]]|&quot;|&#39;|&gt;)+$/, ''), rest = m.slice(u.length), h = /^www\./i.test(u) ? 'https://' + u : u;
  return `<a class="bk-url" href="${h}" target="_blank" rel="noopener noreferrer">${u}</a>${rest}`; });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const md = iso => { const [, m, d] = String(iso).split('-'); return `${+m}.${+d}`; };
const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const norm = s => String(s || '').replace(/[\s·:,.!?'"()\[\]-]/g, '').toLowerCase();
const mm = b => +String(b.date).slice(5, 7);
const FAMILY = [...PARENTS, ...KIDS];
const SHORT = { '김성진': '성진', '강아라': '아라', '김소화': '소화', '김대건': '대건' };
const TIER = { b: ['브론즈', 'br'], s: ['실버', 'sv'], g: ['골드', 'gd'], r: ['무지개', 'rb'] };
const GENRES = ['소설', '과학', '역사', '시·에세이', '만화·웹툰', '자기계발', '인문·사회', '기타'];
const CROWN = 15;

// ---------- 계산 도우미 ----------
function streak(bs) { const m = new Set(bs.map(mm)); let best = 0, cur = 0; for (let i = 1; i <= 12; i++) { if (m.has(i)) best = Math.max(best, ++cur); else cur = 0; } return best; }
const notes = bs => bs.filter(b => (b.note || '').trim().length >= 5).length;
const sameAsOther = (b, all) => all.some(o => o.uid !== b.uid && norm(o.title) === norm(b.title));
const maxBy = (bs, k) => { const g = {}; bs.forEach(b => { const v = norm(b[k]); if (v) g[v] = (g[v] || 0) + 1; }); return Math.max(0, ...Object.values(g)); };
const recWins = (mine, all) => mine.filter(b => b.rec && all.some(o => o.uid !== b.uid && norm(o.title) === norm(b.title) && o.date >= b.date && o.stars >= 4)).length;
// 이달의 도전: 그 달에 기록한 내 책으로 판정
const CHALLENGES = [
  ['시·에세이 한 권 읽기', (m, bs) => m.some(b => b.genre === '시·에세이')],
  ['과학 책 한 권 읽기', (m, bs) => m.some(b => b.genre === '과학')],
  ['후기를 30자 넘게 쓰기', (m, bs) => m.some(b => (b.note || '').length >= 30)],
  ['역사 책 한 권 읽기', (m, bs) => m.some(b => b.genre === '역사')],
  ['가족이 읽은 책 따라 읽기', (m, bs, all) => m.some(b => sameAsOther(b, all))],
  ['소설 한 권 읽기', (m, bs) => m.some(b => b.genre === '소설')],
  ['한 달에 3권 읽기', (m, bs) => m.length >= 3],
  ['인문·사회 책 한 권 읽기', (m, bs) => m.some(b => b.genre === '인문·사회')],
  ['별 5개짜리 인생 책 찾기', (m, bs) => m.some(b => b.stars === 5)],
  ['자기계발 책 한 권 읽기', (m, bs) => m.some(b => b.genre === '자기계발')],
  ['가족에게 책 추천하기', (m, bs) => m.some(b => b.rec)],
  ['올해 안 읽은 분야 도전', (m, bs) => m.some(b => b.genre && !bs.some(x => mm(x) < 12 && x.genre === b.genre))]
];
// 이달의 미션: 부모가 rewards/mission-YYYY-MM {ci(미션 번호), item, amount, who, msg} 로 정함. 안 정한 달은 기본 미션(1~12월 순서)
const p2 = n => String(n).padStart(2, '0');
const msOf = (y, mo) => D.rewards[`mission-${y}-${p2(mo)}`] || null;
const chOf = (y, mo) => { const s = msOf(y, mo); return CHALLENGES[s && s.ci >= 0 && s.ci < CHALLENGES.length ? s.ci : mo - 1]; };
const mrw = (y, mo) => { const s = msOf(y, mo); return s && s.item ? s : rw('m' + p2(mo)); };
const missionDone = (mine, all, mo) => { const m = mine.filter(b => mm(b) === mo); return !!(m.length && chOf(String(m[0].date).slice(0, 4), mo)[1](m, mine, all)); };
const challengesDone = (mine, all) => CHALLENGES.filter((_, i) => missionDone(mine, all, i + 1)).length;
// 가족 대결: 끝난 달마다 부모 권수 vs 아이 권수
function teamWins(all, isKid, yr) {
  const now = new Date(), last = +yr < now.getFullYear() ? 12 : +yr === now.getFullYear() ? now.getMonth() : 0;
  let w = 0;
  for (let m = 1; m <= last; m++) { const k = all.filter(b => mm(b) === m && KIDS.includes(b.name)).length, p = all.filter(b => mm(b) === m && PARENTS.includes(b.name)).length; if (isKid ? k > p : p > k) w++; }
  return w;
}
// 기간 한정: 여름·겨울방학, 설·추석 연휴(앞뒤 하루 포함)
const HOLI = { 2026: [['02-14', '02-18'], ['09-23', '09-27']], 2027: [['02-05', '02-09'], ['09-13', '09-17']], 2028: [['01-24', '01-28'], ['10-01', '10-05']], 2029: [['02-11', '02-15'], ['09-20', '09-24']], 2030: [['02-01', '02-05'], ['09-10', '09-14']] };
const SEASONS = {
  summer: y => [['07-20', '08-31']], winter: y => [['01-01', '02-28'], ['12-20', '12-31']], holiday: y => HOLI[y] || []
};
const inSeason = (key, d) => (SEASONS[key](d.slice(0, 4)) || []).some(([a, b]) => d.slice(5) >= a && d.slice(5) <= b);

// ---------- 배지: 묶음마다 단계(브론즈→실버→골드→무지개)로 진화 ----------
// val(ctx) 값이 goals[i] 이상이면 i 단계 획득. ctx = {mine, all, uid, kid, year}
const GROUPS = [
  { id: 'first', icon: '📖', names: ['첫 페이지'], goals: [1], tiers: ['b'], unit: '권', cond: () => '올해 첫 책 기록', val: c => c.mine.length },
  { id: 'count', icon: '📚', names: ['책장 채우기', '열 권의 문', '책벌레', '살아있는 도서관'], goals: [5, 10, 25, 50], tiers: ['b', 's', 'g', 'r'], unit: '권', titles: { 2: '책벌레', 3: '살아있는 도서관' }, cond: g => `올해 ${g}권`, val: c => c.mine.length },
  { id: 'crown', icon: '👑', names: ['왕관'], goals: [CROWN], tiers: ['r'], unit: '권', titles: { 0: '왕관의 독서가' }, cond: () => `올해 Lv.${CROWN} 달성 (${CROWN}권)`, val: c => c.mine.length },
  { id: 'streak', icon: '🔥', names: ['불씨', '꺼지지 않는 불', '끊지 않는 자', '1년 완주'], goals: [3, 6, 9, 12], tiers: ['b', 's', 'g', 'r'], unit: '달', titles: { 2: '끊지 않는 자', 3: '1년 완주자' }, cond: g => `${g}달 연속 매달 1권 이상`, val: c => streak(c.mine) },
  { id: 'review', icon: '✍', names: ['한 줄 평론가', '날카로운 눈', '평론가'], goals: [5, 15, 30], tiers: ['b', 's', 'g'], unit: '권', titles: { 2: '평론가' }, cond: g => `후기 쓴 책 ${g}권`, val: c => notes(c.mine) },
  { id: 'genre', icon: '🧭', names: ['탐험가', '넓은 시야', '잡식 독서가'], goals: [3, 5, 8], tiers: ['s', 'g', 'r'], unit: '분야', titles: { 2: '잡식 독서가' }, cond: g => `서로 다른 분야 ${g}개 읽기 (전체 ${GENRES.length}개)`, val: c => new Set(c.mine.map(b => b.genre).filter(Boolean)).size },
  { id: 'challenge', icon: '🎯', names: ['도전자', '도전 수집가', '도전 마스터', '12달 정복'], goals: [1, 3, 6, 12], tiers: ['b', 's', 'g', 'r'], unit: '달', titles: { 2: '도전 마스터', 3: '12달 정복자' }, cond: g => `이달의 도전 ${g}번 성공`, val: c => challengesDone(c.mine, c.all) },
  { id: 'author', icon: '✒', names: ['작가 팬', '작가 덕후'], goals: [3, 5], tiers: ['s', 'g'], unit: '권', titles: { 1: '작가 덕후' }, cond: g => `같은 작가 책 ${g}권 (더보기 → 작가)`, val: c => maxBy(c.mine, 'author') },
  { id: 'series', icon: '📘', names: ['시리즈 완주', '시리즈 정복자'], goals: [1, 3], tiers: ['s', 'g'], unit: '개', titles: { 1: '시리즈 정복자' }, cond: g => `시리즈 ${g}개 끝까지 (더보기 → 시리즈 마지막 권)`, val: c => new Set(c.mine.filter(b => b.seriesEnd && b.series).map(b => norm(b.series))).size },
  { id: 'rec', icon: '💌', names: ['책 추천인', '책 추천왕', '북 큐레이터'], goals: [1, 3, 5], tiers: ['b', 'g', 'r'], unit: '번', titles: { 1: '책 추천왕', 2: '북 큐레이터' }, cond: g => `내가 추천한 책을 가족이 읽고 별 4개 이상 ${g}번`, val: c => recWins(c.mine, c.all) },
  { id: 'team', icon: '⚔', names: ['팀 승리', '연승 팀', '최강 팀'], goals: [1, 3, 6], tiers: ['b', 's', 'g'], unit: '달', cond: g => `가족 대결(부모 vs 아이) ${g}달 승리`, val: c => teamWins(c.all, c.kid, c.year) },
  { id: 'summer', icon: '🏖', names: ['여름방학 독서'], goals: [2], tiers: ['g'], unit: '권', season: '7.20~8.31', cond: () => '여름방학(7.20~8.31)에 2권', val: c => c.mine.filter(b => inSeason('summer', b.date)).length },
  { id: 'winter', icon: '⛄', names: ['겨울방학 독서'], goals: [2], tiers: ['g'], unit: '권', season: '12.20~2.28', cond: () => '겨울방학(1.1~2.28 또는 12.20~12.31)에 2권', val: c => c.mine.filter(b => inSeason('winter', b.date)).length },
  { id: 'holiday', icon: '🌕', names: ['명절 독서'], goals: [1], tiers: ['g'], unit: '권', season: '설·추석 연휴', cond: () => '설이나 추석 연휴에 1권', val: c => c.mine.filter(b => inSeason('holiday', b.date)).length },
  { id: 'dawn', icon: '🌙', hidden: true, names: ['새벽의 독서가'], goals: [1], tiers: ['s'], unit: '번', titles: { 0: '새벽의 독서가' }, cond: () => '새벽 4~6시에 기록', val: c => c.mine.filter(b => { const h = new Date(b.at).getHours(); return h >= 4 && h < 6; }).length },
  { id: 'storm', icon: '⚡', hidden: true, names: ['폭풍 독서'], goals: [5], tiers: ['g'], unit: '권', titles: { 0: '폭풍 독서가' }, cond: () => '한 달에 5권', val: c => Math.max(0, ...Array.from({ length: 12 }, (_, i) => c.mine.filter(b => mm(b) === i + 1).length)) },
  { id: 'star', icon: '⭐', hidden: true, names: ['인생 책 수집가'], goals: [5], tiers: ['s'], unit: '권', cond: () => '별 5개 준 책 5권', val: c => c.mine.filter(b => b.stars === 5).length },
  { id: 'same', icon: '🤝', hidden: true, names: ['같은 책 다른 생각'], goals: [1], tiers: ['b'], unit: '권', cond: () => '다른 가족이 읽은 책을 나도 읽기', val: c => c.mine.filter(b => sameAsOther(b, c.all)).length },
  { id: 'house', icon: '🏠', fam: true, names: ['책 읽는 집', '우리집 도서관'], goals: [50, 100], tiers: ['g', 'r'], unit: '권', cond: g => `가족 합계 ${g}권`, val: c => c.all.length },
  { id: 'four', icon: '👨‍👩‍👧‍👦', fam: true, hidden: true, names: ['네 명의 한 권'], goals: [1], tiers: ['r'], unit: '권', cond: () => '가족 4명이 같은 책 읽기', val: c => { const g = {}; c.all.forEach(b => (g[norm(b.title)] = g[norm(b.title)] || new Set()).add(b.name)); return Object.values(g).some(s => s.size >= 4) ? 1 : 0; } }
];
const STEPS = GROUPS.flatMap(g => g.goals.map((goal, i) => ({ id: g.id + i, g, i, goal, t: g.tiers[i], name: g.names[i], title: g.titles && g.titles[i] })));
const stepById = id => STEPS.find(s => s.id === id);

// 날짜순으로 한 권씩 더해 가며 처음 조건을 채운 날을 찾음 → {단계ID: 날짜}
const cache = new Map();
function earnedOf(uid, yb, yr) {
  const key = uid + '|' + yr + '|' + yb.length + '|' + yb.map(b => b.id).join(',').length;
  if (cache.has(key)) return cache.get(key);
  const all = [...yb].sort((a, b) => (a.date + a.at).localeCompare(b.date + b.at));
  const name = (D.users[uid] || {}).name, out = {}, mine = [], seen = [];
  for (const b of all) {
    seen.push(b); if (b.uid === uid) mine.push(b);
    const c = { mine, all: seen, uid, kid: KIDS.includes(name), year: yr };
    for (const g of GROUPS) { const left = STEPS.filter(s => s.g === g && !out[s.id]); if (!left.length) continue; const v = g.val(c); left.forEach(s => { if (v >= s.goal) out[s.id] = b.date; }); }
  }
  cache.set(key, out); return out;
}
const valOf = (g, uid, yb, yr) => g.val({ mine: yb.filter(b => b.uid === uid), all: yb, uid, kid: KIDS.includes((D.users[uid] || {}).name), year: yr });

// ---------- 레벨: 책 1권 = 1레벨, Lv.15 왕관 ----------
const LVNAME = [[0, '시작'], [1, '첫 장'], [5, '독서가'], [10, '탐독가'], [15, '왕관의 독서가'], [25, '책의 달인'], [50, '전설의 독서가']];
function levelOf(uid, yb) { const lv = yb.filter(b => b.uid === uid).length; return { lv, name: LVNAME.filter(x => x[0] <= lv).pop()[1], crown: lv >= CROWN }; }
// ---------- 책갈피 계급: 평생 누적 권수로 이름 옆 색이 바뀜 (매년 초기화 안 함) ----------
// [권수, 색, 클래스, 계급 이름, 한 줄 설명]
const RANKS = [
  [0, '하양', 'w', '새싹 독서가', '모든 독서가는 하얀 책갈피에서 시작해요'],
  [5, '노랑', 'y', '견습 독서가', '반짝이는 윗단이 생겨요'],
  [15, '하늘', 'g', '숲길 탐험가', '탐험가의 띠를 둘러요'],
  [30, '파랑', 'b', '별빛 기사', '가슴에 별이 새겨져요'],
  [50, '빨강', 'r', '불꽃 날개', '드디어 날개가 돋아나요'],
  [80, '보라', 'p', '마법 사서', '큰 날개와 은은한 빛'],
  [120, '검정', 'k', '그림자 군주', '금왕관과 금빛 장식'],
  [200, '금', 'au', '황금 현자', '온몸이 금빛으로 번쩍여요'],
  [300, '무지개', 'rb', '전설의 독서가', '무지개빛으로 반짝이는 전설']];
function rankOf(uid) { const n = Object.values(D.books).filter(b => b.uid === uid).length, i = RANKS.filter(r => r[0] <= n).length - 1; return { n, i, name: RANKS[i][1], cls: RANKS[i][2], title: RANKS[i][3], next: RANKS[i + 1] }; }
// 계급마다 모양도 진화: 책갈피 → 리본 → 별 → 작은 날개 → 큰 날개 → 왕관 → 빛 → 무지개 반짝임
const RFILL = { w: '#ffffff', y: '#ffd23f', g: '#36c6f0', b: '#2f8bff', r: '#ff3b5c', p: '#8a4dff', k: '#1a1a1a', au: 'url(#rkAu)', rb: 'url(#rkRb)' };
function rankSvg(i, cls, big) {
  const W = big ? 64 : 22, fill = RFILL[cls], line = cls === 'w' ? '#b8c2cf' : 'rgba(0,0,0,.25)', deco = cls === 'k' ? '#ffd23f' : '#fff';
  const wingC = cls === 'k' ? '#ffd23f' : i >= 7 ? '#fff6c8' : '#dfe9ff';
  const parts = [];
  if (i >= 4) { const w = i >= 5 ? 1 : .7; parts.push(`<path d="M8 11 C${8 - 7 * w} ${9 - 3 * w} ${8 - 8 * w} 15 8 16 Z" fill="${wingC}" stroke="${line}" stroke-width=".6"/><path d="M24 11 C${24 + 7 * w} ${9 - 3 * w} ${24 + 8 * w} 15 24 16 Z" fill="${wingC}" stroke="${line}" stroke-width=".6"/>`); }
  parts.push(`<path d="M9 6 h14 v22 l-7 -5 l-7 5 Z" fill="${fill}" stroke="${line}" stroke-width=".8" stroke-linejoin="round"/>`);
  if (i >= 1) parts.push(`<path d="M9 6 h14 v3 h-14 Z" fill="rgba(255,255,255,.35)"/>`);
  if (i >= 2) parts.push(`<rect x="9" y="11" width="14" height="2.6" fill="${deco}" opacity=".85"/>`);
  if (i >= 3) parts.push(`<path d="M16 15 l1.3 2.7 3 .4 -2.2 2 .6 3 -2.7 -1.5 -2.7 1.5 .6 -3 -2.2 -2 3 -.4 Z" fill="${deco}"/>`);
  if (i >= 6) parts.push(`<path d="M10.5 5.5 l1.6 -4 2.6 2.6 1.3 -3.4 1.3 3.4 2.6 -2.6 1.6 4 Z" fill="#ffd23f" stroke="#c98a00" stroke-width=".5"/>`);
  const defs = cls === 'au' ? '<defs><linearGradient id="rkAu" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff1a8"/><stop offset=".55" stop-color="#e0a100"/><stop offset="1" stop-color="#fff1a8"/></linearGradient></defs>'
    : cls === 'rb' ? '<defs><linearGradient id="rkRb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ff5577"/><stop offset=".3" stop-color="#ffb800"/><stop offset=".55" stop-color="#3fd18a"/><stop offset=".8" stop-color="#3fa8ff"/><stop offset="1" stop-color="#7b5cff"/></linearGradient></defs>' : '';
  return `<svg class="rk rk-${cls} rk-t${i}${big ? ' big' : ''}" viewBox="0 0 32 30" width="${W}" height="${Math.round(W * 30 / 32)}" aria-hidden="true">${defs}${parts.join('')}</svg>`;
}
const mark = (uid, big) => { const r = rankOf(uid); return `<span class="rkw" title="${r.title}(${r.name} 책갈피) · 평생 ${r.n}권">${rankSvg(r.i, r.cls, big)}</span>`; };
const crown = on => on ? '<span class="bk-crown" title="Lv.15 왕관">👑</span>' : '';
const DEF_REWARD = { crown0: { item: '보상', amount: 100000 } };
// 이달의 미션 보상: rewards/mission 하나를 매달 공통으로 씀. 지급 기록은 payouts/<uid>__<연도>__m01~m12
const rw = id => D.rewards[id] || (/^m\d\d$/.test(id) ? D.rewards.mission : DEF_REWARD[id]);

// ---------- 상태 ----------
const D = { books: {}, rewards: {}, payouts: {}, users: {}, custom: {}, reacts: {}, replies: {}, ready: false, err: '' };
let api = null, user = null, host = null, view = 'shelf', year = String(new Date().getFullYear()), stars = 0, genre = '', cover = '', listeners = [];
const yearBooks = y => Object.entries(D.books).map(([id, b]) => ({ id, ...b })).filter(b => String(b.date).startsWith(y));
const people = () => Object.entries(D.users).map(([uid, v]) => ({ uid, ...v })).filter(p => FAMILY.includes(p.name)).sort((a, b) => FAMILY.indexOf(a.name) - FAMILY.indexOf(b.name));
const customOf = (uid, yr) => Object.entries(D.custom).map(([id, c]) => ({ id: 'cu_' + id, ...c })).filter(c => c.to === uid && String(c.date).startsWith(yr));
const isParent = () => fam.role === 'parent';
const fail = e => toast('저장하지 못했습니다' + (e && e.code === 'permission-denied' ? ' (권한 없음)' : ''));
function toast(t, big) { let el = document.getElementById('bkToast'); if (!el) { el = document.createElement('div'); el.id = 'bkToast'; el.className = 'tv-toast'; document.body.appendChild(el); } el.innerHTML = t; el.classList.toggle('bk-big', !!big); el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), big ? 3200 : 1800); }

async function init() {
  await initFamily();
  onFamily(f => {
    api = f.api; const was = user && user.uid; user = f.state === 'in' ? f.user : null;
    if (user && was !== user.uid) {
      listeners.splice(0).forEach(x => x());
      const put = k => rows => { D[k] = Object.fromEntries(rows); D.ready = true; cache.clear(); draw(true); };
      const err = e => { D.err = '자료를 읽지 못했습니다: ' + (e.code || e.message); draw(); };
      listeners.push(...['books', 'rewards', 'payouts', 'users', 'custom'].map(k => api.watch(k, put(k), err)));
      listeners.push(...['reacts', 'replies'].map(k => api.watch(k, put(k), () => { })));   // 규칙 게시 전엔 조용히 빈 값
      if (api.demo && !Object.keys(api.mem.users || {}).length) seedDemo();
    }
    draw(true);
  });
}
function seedDemo() {
  const names = ['김성진', '강아라', '김소화', '김대건'], uid = n => n === fam.name ? 'demo' : 'u' + names.indexOf(n);
  names.forEach(n => api.set('users/' + uid(n), { name: n }));
  const T = [['데미안', '소설', '헤르만 헤세'], ['아몬드', '소설', '손원평'], ['코스모스', '과학', '칼 세이건'], ['사피엔스', '인문·사회', '유발 하라리'], ['어린 왕자', '소설', '생텍쥐페리'], ['총, 균, 쇠', '역사', '재레드 다이아몬드'], ['나태주 시집', '시·에세이', '나태주'], ['원피스 1', '만화·웹툰', '오다 에이치로'], ['아주 작은 습관의 힘', '자기계발', '제임스 클리어'], ['수레바퀴 아래서', '소설', '헤르만 헤세'], ['파친코', '소설', '이민진'], ['데미안', '소설', '헤르만 헤세']];
  const now = new Date(), y = now.getFullYear(), lastM = now.getMonth() + 1;
  [[2, 14], [3, 9], [0, 6], [1, 4]].forEach(([ui, n]) => { for (let i = 0; i < n; i++) { const m = 1 + Math.floor(i * (lastM - 1) / Math.max(n - 1, 1)), t = T[(i + ui * 3) % T.length]; api.add('books', { uid: uid(names[ui]), name: names[ui], title: t[0], genre: t[1], author: t[2], stars: 3 + (i % 3), note: i % 2 ? '생각보다 훨씬 재미있었다' : '', rec: i === 1, date: `${y}-${String(m).padStart(2, '0')}-${String(3 + i).padStart(2, '0')}`, at: new Date(y, m - 1, 3 + i, ui === 2 && i === 2 ? 5 : 21).toISOString() }); } });
  // 지난해 기록 (명예의 전당 예시)
  [[2, 16], [3, 7], [0, 5], [1, 8]].forEach(([ui, n]) => { for (let i = 0; i < n; i++) api.add('books', { uid: uid(names[ui]), name: names[ui], title: T[i % T.length][0], genre: T[i % T.length][1], stars: 4, note: '', date: `${y - 1}-${String(1 + i % 12).padStart(2, '0')}-10`, at: new Date(y - 1, i % 12, 10, 20).toISOString() }); });
  seedSocial(uid, names);
  api.set('rewards/count1', { item: '문화상품권', amount: 10000 }); api.set('rewards/count2', { item: '치킨', amount: 0 }); api.set('rewards/mission', { item: '문화상품권', amount: 5000 });
  api.add('custom', { to: uid('김대건'), toName: '김대건', name: '시험기간에도 읽은 자', icon: '🛡', note: '중간고사 주간에도 책을 놓지 않았다!', date: `${y}-${String(Math.max(1, lastM - 1)).padStart(2, '0')}-15`, by: '김성진' });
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
  if (user && D.ready) setTimeout(checkCelebrate, 300);
}
const rewardTxt = r => r ? `${esc(r.item)}${r.amount ? ' ' + won(r.amount) + '원' : ''}` : '';
const diamond = (cls, inner, big) => `<i class="dm ${cls}${big ? ' big' : ''}"><span>${inner}</span></i>`;
// 가족 중 처음 딴 사람과 보유 인원 (희귀도)
function famStats(yb, yr) {
  const first = {}, holders = {};
  people().forEach(p => { const e = earnedOf(p.uid, yb, yr); for (const k in e) { holders[k] = (holders[k] || 0) + 1; if (!first[k] || e[k] < first[k].d) first[k] = { d: e[k], n: p.name }; } });
  return { first, holders };
}
const rarity = n => !n ? '아직 아무도 없음' : n === 1 ? '가족 중 1명만 보유' : `가족 중 ${n}명 보유`;
function groupTile(g, e, st, me, yb) {
  const got = STEPS.filter(s => s.g === g && e[s.id]), top = got[got.length - 1], next = STEPS.find(s => s.g === g && !e[s.id]);
  const show = top || !g.hidden, v = valOf(g, user.uid, yb, year);
  const cls = top ? TIER[top.t][1] : 'off', nm = top ? top.name : show ? next.name : '숨은 배지';
  const prog = next && show && !g.hidden ? `<s><i style="width:${Math.min(v / next.goal, 1) * 100}%"></i></s>` : '';
  const isFirst = top && st.first[top.id] && st.first[top.id].n === me;
  const rare = top && st.holders[top.id] === 1 && !g.fam;
  return `<button class="bk-b ${cls}" data-g="${g.id}">${diamond(cls, show ? g.icon : '?')}<b>${esc(nm)}</b>${prog}${isFirst ? '<em>최초</em>' : rare ? '<em class="rare">희귀</em>' : ''}${next && rw(next.id) ? '<u>🎁</u>' : ''}${g.season && !top ? '<u class="lim">⏳</u>' : ''}</button>`;
}
const pinsOf = uid => ((D.users[uid] || {}).pins || []).slice(0, 3);
function pinIcons(uid, yb, yr) {
  const e = earnedOf(uid, yb, yr), cu = customOf(uid, yr);
  return pinsOf(uid).map(id => { const s = stepById(id); if (s && e[id]) return `<i class="pin ${TIER[s.t][1]}" title="${esc(s.name)}">${s.g.icon}</i>`; const c = cu.find(x => x.id === id); return c ? `<i class="pin uq" title="${esc(c.name)}">${esc(c.icon)}</i>` : ''; }).join('');
}
// 가족 책장 페이지: 한 쪽에 5권
const PER = 5; let fpage = 0;
function pager(n) {
  const pages = Math.ceil(n / PER); if (pages <= 1) return '';
  if (fpage >= pages) fpage = pages - 1;
  const st = Math.max(0, Math.min(fpage - 2, pages - 5)), nums = Array.from({ length: Math.min(5, pages) }, (_, i) => st + i);
  return `<div class="bk-pg"><button data-fp="${fpage - 1}" ${fpage ? '' : 'disabled'}>‹</button>${nums.map(i => `<button data-fp="${i}" class="${i === fpage ? 'on' : ''}">${i + 1}</button>`).join('')}<button data-fp="${fpage + 1}" ${fpage < pages - 1 ? '' : 'disabled'}>›</button><small>${n}권</small></div>`;
}
function shelfView() {
  const yb = yearBooks(year), me = fam.name, mine = yb.filter(b => b.uid === user.uid);
  const e = earnedOf(user.uid, yb, year), st = famStats(yb, year), cu = customOf(user.uid, year);
  const cnt = Object.keys(e).length + cu.length, total = STEPS.length + cu.length, title = (D.users[user.uid] || {}).title;
  const due = isParent() ? dueRewards(yb) : [];
  const feed = [...yb].sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at));
  const L = levelOf(user.uid, yb), R = rw('crown0'), now = new Date(), cm = now.getMonth() + 1, isNow = +year === now.getFullYear();
  const ch = CHALLENGES[cm - 1], chDone = isNow && missionDone(mine, yb, cm), MR = rw('mission'), mKey = `${user.uid}__${year}__m${String(cm).padStart(2, '0')}`;
  const k = yb.filter(b => mm(b) === cm && KIDS.includes(b.name)).length, p = yb.filter(b => mm(b) === cm && PARENTS.includes(b.name)).length;
  const season = isNow && ['summer', 'winter', 'holiday'].find(s => inSeason(s, today()));
  const sg = season && GROUPS.find(g => g.id === season), sv = sg && valOf(sg, user.uid, yb, year);
  return `
  ${ladderCard(user.uid)}
  ${newSocial()}<div class="sec bk-feedsec">가족 책장</div>
  <div class="card">${feed.slice(fpage * PER, fpage * PER + PER).map(b => `<div class="bk-it">${coverImg(b)}<div class="bk-bd"><b>${esc(b.title)}</b> ${starTxt(b.stars)}${b.rec ? ' <span class="bk-tag">💌 추천</span>' : ''}${b.genre ? ` <span class="bk-tag">${esc(b.genre)}</span>` : ''}
      <div class="tv-sub">${mark(b.uid)}<span class="bk-who w-${FAMILY.indexOf(b.name)}">${esc(SHORT[b.name] || b.name)}${yb.filter(x => x.uid === b.uid).length >= CROWN ? ' 👑' : ''}</span> ${md(b.date)}${b.author ? ' · ' + esc(b.author) : ''}</div>${noteHtml(b.note)}${social(b)}</div>
      ${b.uid === user.uid ? `<button class="tv-link" data-edit="${esc(b.id)}">수정</button>` : ''}</div>`).join('') || '<div class="tv-sub">아직 기록이 없습니다. 첫 책을 기록해 보세요!</div>'}</div>${pager(feed.length)}
  <section class="card bk-me"><div class="ch"><h3>${mark(user.uid)}${esc(me)}${crown(L.crown)} ${title ? `<span class="bk-ttl">${esc(title)}</span>` : ''}<span class="bk-pins">${pinIcons(user.uid, yb, year)}</span></h3><span class="badge">${year}년 ${mine.length}권</span></div>
    <div class="bk-lv ${L.crown ? 'on' : ''}"><b>Lv.${L.lv}</b><span>${L.name}</span><small>${L.crown ? '👑 왕관 달성!' : `왕관까지 ${CROWN - L.lv}권${R ? ` · 🎁 ${rewardTxt(R)}` : ''}`}</small></div><div class="bk-prog bk-xp"><i style="width:${Math.min(L.lv / CROWN, 1) * 100}%"></i></div>
    ${(() => { const r = rankOf(user.uid); return `<div class="tv-sub bk-rk" data-act="ranks">${mark(user.uid)} ${r.name} 책갈피 · 평생 ${r.n}권${r.next ? ` · ${r.next[0] - r.n}권 더 읽으면 ${r.next[1]}` : ' · 최고 계급!'}</div>`; })()}
    <div class="tv-sub">배지 ${cnt} / ${total} 수집 · 배지를 누르면 다음 모습과 조건이 보여요</div>
    <div class="bk-grid">${GROUPS.map(g => groupTile(g, e, st, me, yb)).join('')}${cu.map(c => `<button class="bk-b uq" data-cu="${esc(c.id)}">${diamond('uq', esc(c.icon))}<b>${esc(c.name)}</b><em class="uq">유일</em></button>`).join('')}</div>
    <div class="bk-acts">${STEPS.some(s => s.title && e[s.id]) ? '<button class="tv-link" data-act="title">칭호 고르기</button>' : ''}${isParent() ? '<button class="tv-link" data-act="custom">🎖 깜짝 배지 주기</button>' : ''}</div>
  </section>
  ${isNow ? missionCard(cm, mine, yb) : ''}
  ${isNow && sg ? `<div class="bk-quests"><div class="card bk-q lim"><small>⏳ 기간 한정 · ${esc(sg.season)}</small><b>${esc(sg.names[0])}</b><span>${e[sg.id + '0'] ? '획득!' : `${sv} / ${sg.goals[0]}권`}</span></div></div>` : ''}
  ${due.sort((a, b) => !!reqOf(b.key.split('__')[0], b.key) - !!reqOf(a.key.split('__')[0], a.key)), ''}${due.length ? `<div class="card bk-due"><h3>🎁 지급할 보상 <span class="bk-cnt">${due.length}</span></h3>${due.map(d => { const uid = d.key.split('__')[0], rq = ((D.users[uid] || {}).req || {})[d.key];
      return `<div class="bk-dr"><div class="bk-dt"><span class="bk-who w-${FAMILY.indexOf(d.name)}">${esc(SHORT[d.name] || d.name)}</span> ${esc(d.s.name)} · <b>${rewardTxt(d.r)}</b>${rq ? '<em class="bk-rq">받기 요청</em>' : ''}</div>
        <div class="bk-pm" data-pmk="${esc(d.key)}">${PAYM.map((m, i) => `<button data-pm="${m}" class="${i ? '' : 'on'}">${m}</button>`).join('')}<button class="bk-pay" data-pay="${esc(d.key)}">지급 완료</button></div></div>`; }).join('')}</div>` : ''}
  ${payLog()}
  <button class="bk-fab" data-act="add">＋ 책 기록</button>
  
  ${D.err ? `<div class="note err">${esc(D.err)}</div>` : ''}
  <p class="note">책 1권마다 1레벨, Lv.15 왕관. 이름 옆 책갈피 색은 평생 읽은 권수로 정해지고 초기화되지 않습니다. 레벨과 배지는 매년 1월에 새로 시작하고, 지난해 기록은 '명예의 전당'에 남습니다.${api.demo ? ' (미리보기: 저장되지 않음)' : ''}</p>`;
}
// 책갈피 계급표: 지금·다음 단계는 모양을 보여 주고, 그 뒤는 실루엣과 ???
function ladderCell(r, i, me, full) {
  const open = full || i <= me.i + 1, cls = i === me.i ? 'cur' : i === me.i + 1 ? 'nx' : i > me.i ? 'up' : 'done';
  return `<div class="${cls}">${rankSvg(i, r[2], true).replace('class="rk', open ? 'class="rk' : 'class="rk sil')}<b>${open ? r[3] : '???'}</b><small>${r[0]}권~</small>${full ? `<em>${r[4]}</em>` : i === me.i + 1 ? '<em>다음 목표!</em>' : i === me.i ? '<em>지금 나</em>' : ''}</div>`;
}
// ---------- 책갈피 계급표: 밤하늘 카드 + 모험 지도 + 책갈피의 탑, 평생 50·100권 큰 보상 ----------
const LIFE = [[50, 'life50'], [100, 'life100']];
const TW = Array.from({ length: 26 }, (_, i) => `<i class="bn-tw" style="left:${(i * 37) % 100}%;top:${(i * 53) % 100}%;animation-delay:-${(i * .37).toFixed(2)}s"></i>`).join('');
const AURA = ['#ffffff', '#ffd23f', '#36c6f0', '#2f8bff', '#ff3b5c', '#8a4dff', '#ffd23f', '#ffcf40', '#ff7ad9'];
const lifeTxt = (id, kid) => { const r = rw(id); return r ? rewardTxt(r) : kid ? '부모님이 준비 중' : '아직 안 적었어요'; };
function ladItems(me) {   // 계급 + 큰 보상을 권수 순서로
  const it = RANKS.map((r, i) => ({ k: 'r', i, n: r[0] }));
  LIFE.forEach(([n, id]) => it.push({ k: 'g', id, n }));
  return it.sort((a, b) => a.n - b.n || (a.k === 'r' ? -1 : 1)).map(x => ({ ...x, st: x.k === 'g' ? (me.n >= x.n ? 's-done' : 's-gift') : x.i === me.i ? 's-cur' : x.i < me.i ? 's-done' : x.i === me.i + 1 ? 's-nx' : 's-lock' }));
}
function ladderCard(uid) {
  const me = rankOf(uid), nx = me.next, prev = RANKS[me.i][0], pct = nx ? Math.min((me.n - prev) / (nx[0] - prev), 1) * 100 : 100;
  const gl = LIFE.find(l => me.n < l[0]);
  const node = x => x.k === 'g'
    ? `<div class="bn-nd is-g ${x.st}"><div class="gl">🎁</div><b>큰 보상</b><small>${x.n}권</small></div>`
    : `<div class="bn-nd ${x.st}" style="--a:${AURA[x.i]}"><div class="gl">${rankSvg(x.i, RANKS[x.i][2], true)}${x.st === 's-lock' ? '<i>🔒</i>' : ''}</div><b>${x.i <= me.i + 1 ? RANKS[x.i][3] : '???'}</b><small>${RANKS[x.i][0]}권</small>${x.st === 's-cur' ? '<em>지금 나</em>' : x.st === 's-nx' ? '<em class="n">NEXT</em>' : ''}</div>`;
  return `<div class="bk-night bk-ladcard" data-act="ranks">${TW}
    <div class="bn-hd"><h3>🔖 책갈피 계급표</h3><span>평생 ${me.n}권</span></div>
    <div class="bn-hero"><div class="bn-ped">${rankSvg(me.i, me.cls, true)}</div><div class="bn-ht"><small>RANK ${me.i + 1} / ${RANKS.length}</small><b>${RANKS[me.i][3]}</b><p>${RANKS[me.i][4]}<br>초기화되지 않아요</p></div></div>
    ${nx ? `<div class="bn-bar"><i style="width:${pct}%"></i></div><div class="bn-bt"><span><b>${nx[0] - me.n}권</b>&nbsp;더 읽으면</span><span>${rankSvg(me.i + 1, nx[2])}<b>${nx[3]}</b></span></div>` : '<div class="bn-bt"><b>최고 계급 달성!</b></div>'}
    ${gl ? `<div class="bn-gift"${isParent() ? ` data-lifew="${gl[1]}"` : ''}>🎁 <b>평생 ${gl[0]}권 큰 보상</b> · ${lifeTxt(gl[1], !isParent())}${isParent() ? ' <u>적기 ✎</u>' : ''}<span>${gl[0] - me.n}권 남음</span></div>` : ''}
    <div class="bn-map">${ladItems(me).map(node).join('')}</div>
    <div class="bn-tap">눌러서 책갈피의 탑 보기 ›</div></div>`;
}
function towerSheet() {
  const me = rankOf(user.uid), kid = !isParent();
  const row = x => {
    if (x.k === 'g') { const paid = (D.payouts[`${user.uid}__life__${x.id}`] || {}).paid;
      return `<div class="bt-r is-g ${x.st}"><span class="bt-g">🎁</span><div><b>평생 ${x.n}권 큰 보상</b><small>${lifeTxt(x.id, kid)}</small></div>${isParent() ? `<button class="tv-link" data-setrw="${x.id}">보상 ${rw(x.id) ? '바꾸기' : '걸기'}</button>` : `<em>${me.n >= x.n ? (paid ? '받음' : '달성! 지급 대기') : `${x.n - me.n}권 남음`}</em>`}</div>`; }
    const r = RANKS[x.i], open = x.i <= me.i + 1;
    return `<div class="bt-r ${x.st}" style="--a:${AURA[x.i]}">${rankSvg(x.i, r[2], true)}<div><b>${open ? r[3] : '???'}</b><small>${r[0]}권~${open ? ' · ' + r[4] : ''}</small></div><em>${x.st === 's-cur' ? '지금 나' : x.st === 's-nx' ? '다음 목표' : x.st === 's-done' ? '✓' : '🔒'}</em></div>`;
  };
  const sh = sheet(`<div class="bk-night bn-sheet">${TW}<div class="bn-hd"><h3>🏰 책갈피의 탑</h3><span>평생 ${me.n}권</span></div>
    <p class="bn-p">평생 읽은 권수로 올라가고 절대 초기화되지 않아요. ???는 바로 앞 단계에 가야 공개돼요. 평생 50권·100권에는 큰 보상이 있어요.</p>
    <div class="bn-tower">${ladItems(me).reverse().map(row).join('')}</div></div>`);
  sh.querySelectorAll('[data-setrw]').forEach(b => b.onclick = () => rewardSheet(b.dataset.setrw));
}

// ---------- 축하 화면(안1): 배지·책갈피 승급·왕관·큰 보상을 화면 가운데 크게, 여러 개면 차례로 ----------
const CF = ['#ffd23f', '#ff6b4a', '#7b5cff', '#3fa8ff', '#ff5a7a', '#ffd23f', '#ff8a3d', '#b48cff'];
function celebrate(list, retro) {
  if (!list.length) return;
  let i = 0; const tt = document.getElementById('bkToast'); if (tt) tt.classList.remove('on'); const ov = document.createElement('div'); ov.className = 'bk-cel'; document.body.appendChild(ov);
  const show = () => {
    const c = list[i];
    ov.innerHTML = `<div class="bc-rays${c.big ? ' big' : ''}"></div>${CF.concat(c.big ? CF : []).map((x, k) => `<i class="bc-cf" style="left:${(k * 13 + 5) % 96}%;background:${x};animation-delay:-${(k * .41).toFixed(2)}s"></i>`).join('')}
      <div class="bc-ic">${c.icon}</div>${c.evo ? `<div class="bc-evo">${c.evo}</div>` : ''}
      <div class="bc-t1">🎉 축하합니다!</div><div class="bc-t2">${c.title}</div><div class="bc-t3">${c.sub}</div>
      ${c.chips && c.chips.length ? `<div class="bc-ch">${c.chips.join('')}</div>` : ''}
      <div class="bc-btn">${c.act ? `<button class="bc-b1" data-cact>${c.act[0]}</button>` : ''}${c.pin ? '<button class="bc-b1" data-cpin>📌 대표 배지로 걸기</button>' : ''}<button class="bc-b2" data-cok>${i < list.length - 1 ? `다음 (${i + 1}/${list.length})` : '확인'}</button>${i < list.length - 1 ? '<button class="bc-sk" data-csk>모두 건너뛰기</button>' : ''}</div>${retro ? '<div class="bc-retro">그동안 모은 배지를 하나씩 축하해요</div>' : ''}`;
    const next = () => { i++; if (i < list.length) show(); else ov.remove(); };
    ov.querySelector('[data-cok]').onclick = next;
    const ca = ov.querySelector('[data-cact]'); if (ca) ca.onclick = () => c.act[1]().then(() => { toast('보상 받기를 요청했어요'); next(); }).catch(fail);
    const sk = ov.querySelector('[data-csk]'); if (sk) sk.onclick = () => ov.remove();
    const pb = ov.querySelector('[data-cpin]'); if (pb) pb.onclick = () => { const cur = pinsOf(user.uid); api.merge('users/' + user.uid, { pins: [...cur.filter(x => x !== c.pin), c.pin].slice(-3) }).then(() => { toast('대표 배지로 걸었습니다'); next(); }).catch(fail); };
  };
  show();
}
// ---------- 이달의 미션 카드 · 보상 요청/지급/받음 ----------
const PAYM = ['카톡 선물', '계좌이체', '현금', '실물'];
const WHO = ['아빠', '엄마', '아빠·엄마'];
const reqOf = (uid, key) => ((D.users[uid] || {}).req || {})[key];
const gotOf = (uid, key) => ((D.users[uid] || {}).got || {})[key];
const reqReward = key => { const u = D.users[user.uid] || {}; return api.merge('users/' + user.uid, { req: { ...(u.req || {}), [key]: new Date().toISOString() } }); };
const gotReward = key => { const u = D.users[user.uid] || {}; return api.merge('users/' + user.uid, { got: { ...(u.got || {}), [key]: new Date().toISOString() } }); };
function rewardBtn(key, done, r) {   // 아이 화면: 요청 → 지급 대기 → 받았어요 확인 → 받음
  if (!done || !r || isParent()) return '';
  const paid = (D.payouts[key] || {}).paid;
  if (gotOf(user.uid, key)) return '<div class="bk-msst">🎁 받음 ✓</div>';
  if (paid) return `<button class="btn" data-msgot="${esc(key)}">🎁 받았어요 확인</button>`;
  if (reqOf(user.uid, key)) return '<div class="bk-msst">요청했어요 · 부모님 지급 대기</div>';
  return `<button class="btn" data-msreq="${esc(key)}">🎁 보상 받기 요청</button>`;
}
function missionCard(cm, mine, yb) {
  const y = +year, ms = msOf(year, cm), ch = chOf(year, cm), r = mrw(year, cm), now = new Date(), left = new Date(y, cm, 0).getDate() - now.getDate();
  const myKey = `${user.uid}__${year}__m${p2(cm)}`, myDone = missionDone(mine, yb, cm);
  const kids = people().filter(p => KIDS.includes(p.name)).map(p => { const pm = yb.filter(b => b.uid === p.uid), ok = missionDone(pm, yb, cm), hit = ok && pm.filter(b => mm(b) === cm).find(b => chOf(year, cm)[1]([b], pm, yb));
    return `<div class="bk-mk"><span class="bk-who w-${FAMILY.indexOf(p.name)}">${esc(SHORT[p.name] || p.name)}</span>${ok ? `<b class="ok">✓ 달성!</b><small>${hit ? `${md(hit.date)} '${esc(hit.title)}'` : ''}</small>` : `<b>도전 중</b><small>${pm.some(b => mm(b) === cm) ? '아직 조건 미달' : '이번 달 기록 없음'}</small>`}</div>`; }).join('');
  const ny = cm === 12 ? y + 1 : y, nm = cm === 12 ? 1 : cm + 1, nextSet = msOf(ny, nm);
  return `<div class="card bk-ms ${myDone ? 'ok' : ''}">
    <div class="bk-mtop">🎯 ${cm}월 미션 <span>${myDone ? '달성!' : `${left}일 남음`}</span></div>
    <h3>${esc(ch[0])}</h3>${ms && ms.msg ? `<p>"${esc(ms.msg)}"</p>` : ''}
    <div class="bk-mrw"><span>🎁</span><div>${r ? `<b>${rewardTxt(r)}</b><small>${ms && ms.who ? `${esc(ms.who)}가 걸었어요` : '부모님이 걸었어요'}</small>` : `<b class="none">아직 보상이 없어요</b><small>${isParent() ? '미션 정하기에서 보상을 적어 주세요' : '부모님이 정하면 여기 보여요'}</small>`}</div></div>
    ${kids ? `<div class="bk-mks">${kids}</div>` : ''}
    ${rewardBtn(myKey, myDone, r)}
    ${isParent() ? `<div class="bk-mact"><button class="tv-link" data-msset="${y}-${cm}">${ms ? '이번 달 미션 바꾸기' : '이번 달 미션·보상 정하기'}</button>${now.getDate() >= 25 && isNow2(y) ? `<button class="tv-link ${nextSet ? '' : 'hot'}" data-msset="${ny}-${nm}">${nextSet ? `${nm}월 미션 바꾸기` : `📅 ${nm}월 미션을 정해 주세요`}</button>` : ''}</div>` : ''}
  </div>`;
}
const isNow2 = y => y === new Date().getFullYear();
function missionSheet(y, mo) {
  const ms = msOf(y, mo) || {}; let ci = ms.ci >= 0 ? ms.ci : mo - 1, who = ms.who || '아빠·엄마';
  const sh = sheet(`<h3>${mo}월 미션 정하기</h3><p class="note">앱이 기록을 보고 자동으로 달성을 판정합니다.</p>
    <select class="input" id="msCi">${CHALLENGES.map((c, i) => `<option value="${i}" ${i === ci ? 'selected' : ''}>${esc(c[0])}</option>`).join('')}</select>
    <div class="tv-sub" style="margin-top:10px">보상 (직접 적기)</div>
    <div class="bk-row"><input class="input" id="msIt" maxlength="40" placeholder="예: 문화상품권, 원하는 책 한 권" value="${esc(ms.item || '')}"><input class="input num" id="msAm" inputmode="numeric" placeholder="금액(선택)" value="${ms.amount || ''}" style="flex:0 0 34%"></div>
    <div class="tv-sub" style="margin-top:10px">누가 걸어요?</div>
    <div class="bk-genres">${WHO.map(w => `<button data-who="${w}" class="${w === who ? 'on' : ''}">${w}</button>`).join('')}</div>
    <input class="input" id="msMsg" maxlength="40" placeholder="한마디 (선택)" value="${esc(ms.msg || '')}">
    <button class="btn" id="msGo" style="margin-top:12px">미션 걸기</button>`);
  sh.querySelectorAll('[data-who]').forEach(b => b.onclick = () => { who = b.dataset.who; sh.querySelectorAll('[data-who]').forEach(x => x.classList.toggle('on', x === b)); });
  sh.querySelector('#msGo').onclick = () => { const it = sh.querySelector('#msIt').value.trim();
    api.set(`rewards/mission-${y}-${p2(mo)}`, { ci: +sh.querySelector('#msCi').value, item: it, amount: +(sh.querySelector('#msAm').value.replace(/[^\d]/g, '') || 0), who, msg: sh.querySelector('#msMsg').value.trim(), by: fam.name })
      .then(() => { close(); toast(`${mo}월 미션을 걸었습니다`); }).catch(fail); };
}
const labelOf = id => { const s = stepById(id); if (s) return s.name + ' 배지'; const m = /^m(\d\d)$/.exec(id); if (m) return `${+m[1]}월 미션`; const l = LIFE.find(x => x[1] === id); return l ? `평생 ${l[0]}권 큰 보상` : id; };
function payLog() {
  const rows = Object.entries(D.payouts).filter(([k, v]) => v.paid && String(v.at || '').startsWith(year)).map(([k, v]) => { const [uid, , id] = k.split('__'); return { k, v, uid, id, name: (D.users[uid] || {}).name || '' }; })
    .filter(x => isParent() || x.uid === user.uid).sort((a, b) => String(b.v.at).localeCompare(String(a.v.at)));
  if (!rows.length) return '';
  const sum = {}; rows.forEach(x => { sum[x.name] = (sum[x.name] || 0) + (x.v.amount || (rw(x.id) || {}).amount || 0); });
  return `<div class="card bk-log"><h3>📒 보상 내역 (${year})</h3>${rows.slice(0, 20).map(x => { const it = x.v.item ? rewardTxt(x.v) : rewardTxt(rw(x.id)); return `<div class="bk-lr"><span class="d">${md(String(x.v.at).slice(0, 10))}</span><span class="bk-who w-${FAMILY.indexOf(x.name)}">${esc(SHORT[x.name] || x.name)}</span><span class="t">${esc(x.v.label || labelOf(x.id))}${it ? ' · ' + it : ''}${x.v.method ? `<small>${esc(x.v.method)}</small>` : ''}</span><em>${gotOf(x.uid, x.k) ? '받음 ✓' : '지급함'}</em></div>`; }).join('')}
    <div class="bk-lsum">올해 합계 · ${Object.entries(sum).filter(([, n]) => n).map(([n, a]) => `${esc(SHORT[n] || n)} ${won(a)}원`).join(' · ') || '금액 없는 보상만'}</div></div>`;
}

// 아직 축하 안 한 것(배지·책갈피 계급·큰 보상)을 모아 축하. 기능 넣기 전에 딴 것도 소급해서 한 번씩 보여 줌.
// 본 것은 users/<uid>.cel 에 기록 → 다른 기기에서도 다시 안 뜸
let celBusy = false;
function celItems() {
  const cy = String(new Date().getFullYear()), yb = yearBooks(cy), e = earnedOf(user.uid, yb, cy), rk = rankOf(user.uid), st = famStats(yb, cy), out = [];
  if (rk.i > 0) out.push({ key: `rank:${rk.i}`, also: Array.from({ length: rk.i }, (_, k) => `rank:${k + 1}`), c: { big: true, icon: `<span class="bc-rk">${rankSvg(rk.i, rk.cls, true)}</span>`, evo: `${rankSvg(rk.i - 1, RANKS[rk.i - 1][2])} ${RANKS[rk.i - 1][3]} › ${rankSvg(rk.i, rk.cls)} ${rk.title}`, title: `책갈피 승급! ${rk.title}`, sub: `평생 ${rk.n}권 · ${RANKS[rk.i][4]}` } });
  LIFE.filter(([need]) => rk.n >= need).forEach(([need, id]) => { const r = rw(id); out.push({ key: 'life:' + id, c: { big: true, icon: '<span class="bc-em">🎁</span>', title: `평생 ${need}권 큰 보상!`, sub: r ? `${rewardTxt(r)}을(를) 받아요` : '부모님께 큰 보상을 받아요', chips: [chip(`평생 ${need}권 달성`, 'rw')] } }); });
  const cmo = new Date().getMonth() + 1, mkey = `${user.uid}__${cy}__m${p2(cmo)}`, mr = mrw(cy, cmo), mset = msOf(cy, cmo);
  if (missionDone(yb.filter(b => b.uid === user.uid), yb, cmo)) out.push({ key: `mission:${cy}-${p2(cmo)}:${CHALLENGES.indexOf(chOf(cy, cmo))}`, c: { big: true, icon: '<span class="bc-em">🎯</span>', title: `${cmo}월 미션 달성!!`, sub: esc(chOf(cy, cmo)[0]), chips: mr ? [chip(`🎁 ${rewardTxt(mr)}${mset && mset.who ? ` · ${esc(mset.who)}가 준비` : ''}`, 'rw')] : [], act: mr && !isParent() && !reqOf(user.uid, mkey) ? ['🎁 보상 받기 요청', () => reqReward(mkey)] : null } });
  Object.keys(e).map(stepById).filter(Boolean).sort((a, b) => 'bsgr'.indexOf(b.t) - 'bsgr'.indexOf(a.t)).forEach(s => { const r = rw(s.id), pv = s.i ? STEPS.find(x => x.g === s.g && x.i === s.i - 1) : null;
    out.push({ key: `${cy}:${s.id}`, c: { big: 'gr'.includes(s.t), pin: s.id, icon: diamond(TIER[s.t][1] + ' bc-dm', s.g.icon), evo: pv ? `${diamond(TIER[pv.t][1] + ' bc-sm', '')} ${esc(pv.name)} › ${diamond(TIER[s.t][1] + ' bc-sm', '')} ${esc(s.name)}` : '',
      title: `'${esc(s.name)}' 배지 획득`, sub: `${TIER[s.t][0]} · ${esc(s.g.cond(s.goal))}${s.title ? `<br>칭호 '${esc(s.title)}'가 열렸어요` : ''}`,
      chips: [st.holders[s.id] === 1 ? chip('👑 가족 중 처음!') : '', r ? chip('🎁 ' + rewardTxt(r), 'rw') : ''].filter(Boolean) } }); });
  return out;
}
function checkCelebrate() {
  if (celBusy || !user || !host || !D.ready || view !== 'shelf' || document.querySelector('.bk-cel')) return false;
  const u = D.users[user.uid]; if (!u || !u.name) return false;
  const done = new Set(u.cel || []), todo = celItems().filter(x => !done.has(x.key));
  if (!todo.length) return false;
  celBusy = true;
  const keys = [...new Set([...done, ...todo.flatMap(x => [x.key, ...(x.also || [])])])];
  api.merge('users/' + user.uid, { cel: keys }).catch(() => { }).finally(() => { celBusy = false; });
  celebrate(todo.map(x => x.c), !u.cel && todo.length > 1);
  return true;
}
const chip = (t, cls) => `<span class="${cls || ''}">${t}</span>`;

function dueRewards(yb) {
  const out = [];
  people().filter(p => KIDS.includes(p.name)).forEach(p => { const e = earnedOf(p.uid, yb, year);
    STEPS.forEach(s => { const r = rw(s.id), key = `${p.uid}__${year}__${s.id}`; if (e[s.id] && r && !(D.payouts[key] || {}).paid) out.push({ name: p.name, s, r, key }); });
    const life = rankOf(p.uid).n; LIFE.forEach(([need, id]) => { const r = rw(id), key = `${p.uid}__life__${id}`; if (life >= need && r && !(D.payouts[key] || {}).paid) out.push({ name: p.name, s: { name: `평생 ${need}권 큰 보상` }, r, key }); });
    const mine = yb.filter(b => b.uid === p.uid);
    for (let mo = 1; mo <= 12; mo++) { const id = 'm' + String(mo).padStart(2, '0'), r = mrw(year, mo), key = `${p.uid}__${year}__${id}`; if (r && missionDone(mine, yb, mo) && !(D.payouts[key] || {}).paid) out.push({ name: p.name, s: { name: `${mo}월 미션` }, r, key }); } });
  return out;
}
function personSummary(p, yb, yr) {
  const n = yb.filter(b => b.uid === p.uid).length, e = earnedOf(p.uid, yb, yr), cu = customOf(p.uid, yr);
  const top = {}; Object.keys(e).map(stepById).forEach(s => { if (!top[s.g.id] || s.i > top[s.g.id].i) top[s.g.id] = s; });
  const best = Object.values(top).sort((a, b) => 'bsgr'.indexOf(b.t) - 'bsgr'.indexOf(a.t)).slice(0, 4);
  return { n, cnt: Object.keys(e).length + cu.length, icons: best.map(s => `<i class="pin ${TIER[s.t][1]}">${s.g.icon}</i>`).join('') + cu.slice(0, 2).map(c => `<i class="pin uq">${esc(c.icon)}</i>`).join('') };
}
function yearView() {
  const all = Object.values(D.books), cur = String(new Date().getFullYear()), years = [...new Set([cur, ...all.map(b => String(b.date).slice(0, 4))])].sort().reverse();
  const yb = yearBooks(year), P = people(), max = Math.max(1, ...P.map(p => yb.filter(b => b.uid === p.uid).length));
  const mon = Array.from({ length: 12 }, (_, i) => yb.filter(b => mm(b) === i + 1).length), mx = Math.max(1, ...mon);
  const past = years.filter(y => y < cur);
  return `
  ${years.length > 1 ? `<div class="seg">${years.map(y => `<button data-yr="${y}" aria-pressed="${y === year}">${y}</button>`).join('')}</div>` : ''}
  <section class="hero tv-hero"><div class="eyebrow">${year}년 우리집 독서</div><div class="big num">${yb.length}<small>권</small></div><div class="sub">가족 합계 · ${P.length}명</div></section>
  <div class="card"><h3>사람별</h3>${P.map(p => { const s = personSummary(p, yb, year), paid = Object.entries(D.payouts).filter(([k, v]) => v.paid && k.startsWith(p.uid + '__' + year + '__')).map(([k]) => rw(k.split('__')[2])).filter(Boolean);
      const gc = paid.reduce((a, r) => a + (r.amount || 0), 0);
      return `<div class="bk-bar"><div class="ch"><b>${mark(p.uid)}${esc(SHORT[p.name] || p.name)}${crown(s.n >= CROWN)}${p.title ? ` <span class="bk-ttl">${esc(p.title)}</span>` : ''}</b><span class="num">Lv.${s.n} · 배지 ${s.cnt}</span></div><div class="bk-prog w-${FAMILY.indexOf(p.name)}"><i style="width:${s.n / max * 100}%"></i></div><div class="bk-pins">${s.icons}</div>${paid.length ? `<div class="tv-sub">받은 보상 ${paid.length}개${gc ? ` · 합계 ${won(gc)}원` : ''}</div>` : ''}</div>`; }).join('')}</div>
  <div class="card"><h3>월별</h3><div class="bk-mon">${mon.map((n, i) => `<div><i style="height:${n / mx * 100}%"></i><b>${n || ''}</b><span>${i + 1}</span></div>`).join('')}</div></div>
  <div class="card"><h3>각자 별 5개 준 책</h3>${P.map(p => { const f = yb.filter(b => b.uid === p.uid && b.stars === 5); return f.length ? `<div class="bk-it"><div><b>${esc(SHORT[p.name] || p.name)}</b><div class="tv-sub">${f.map(b => esc(b.title)).join(' · ')}</div></div></div>` : ''; }).join('') || '<div class="tv-sub">아직 없습니다.</div>'}</div>
  <div class="sec">🏛 명예의 전당</div>
  ${past.map(y => { const b = yearBooks(y), rank = P.map(p => ({ p, ...personSummary(p, b, y) })).sort((a, c) => c.n - a.n);
    return `<div class="card bk-hall"><div class="ch"><h3>${y}년</h3><span class="badge">가족 ${b.length}권</span></div>${rank.map((r, i) => `<div class="bk-hr"><span class="rk">${i === 0 && r.n ? '🏆' : i + 1}</span><b>${mark(r.p.uid)}${esc(SHORT[r.p.name] || r.p.name)}${crown(r.n >= CROWN)}</b><span class="num">Lv.${r.n} · 배지 ${r.cnt}</span><span class="bk-pins">${r.icons}</span></div>`).join('')}</div>`; }).join('') || '<div class="card"><div class="tv-sub">한 해가 끝나면 그해 레벨·왕관·배지가 여기에 영원히 남습니다.</div></div>'}`;
}

// ---------- 시트 ----------
function sheet(html) {
  let bg = document.getElementById('bkBg'), sh = document.getElementById('bkSheet');
  if (!bg) { bg = document.createElement('div'); bg.id = 'bkBg'; bg.className = 'sheet-bg'; document.body.appendChild(bg); sh = document.createElement('section'); sh.id = 'bkSheet'; sh.className = 'sheet'; document.body.appendChild(sh); bg.onclick = close; }
  sh.innerHTML = `<button class="close" data-x aria-label="닫기">✕</button><div class="grab"></div>` + html; bg.hidden = sh.hidden = false;
  sh.querySelector('[data-x]').onclick = close; return sh;
}
function close() { const bg = document.getElementById('bkBg'), sh = document.getElementById('bkSheet'); if (bg) bg.hidden = sh.hidden = true; }
function pinBtn(id) { const on = pinsOf(user.uid).includes(id); return `<button class="btn ghost" data-pin="${esc(id)}">${on ? '대표 배지에서 내리기' : '📌 대표 배지로 걸기 (최대 3개)'}</button>`; }
function bindPin(sh) { const b = sh.querySelector('[data-pin]'); if (b) b.onclick = () => { const id = b.dataset.pin, cur = pinsOf(user.uid), nx = cur.includes(id) ? cur.filter(x => x !== id) : [...cur, id].slice(-3); api.merge('users/' + user.uid, { pins: nx }).then(close).catch(fail); }; }
function groupSheet(gid) {
  const g = GROUPS.find(x => x.id === gid), yb = yearBooks(year), e = earnedOf(user.uid, yb, year), st = famStats(yb, year), v = valOf(g, user.uid, yb, year);
  const steps = STEPS.filter(s => s.g === g), top = steps.filter(s => e[s.id]).pop(), next = steps.find(s => !e[s.id]);
  const show = top || !g.hidden;
  const sh = sheet(`<div class="bk-evo">${steps.map(s => { const got = e[s.id], cls = got ? TIER[s.t][1] : 'sil'; return `<div class="${s === next ? 'nx' : ''}">${diamond(cls, got || (show && s === steps[0]) ? g.icon : '?', s === (top || next))}<small>${TIER[s.t][0]}</small></div>`; }).join('<b class="ar">›</b>')}</div>
    <h2 class="bk-c">${show ? esc((top || next).name) : '숨은 배지'}</h2>
    ${g.fam ? '<p class="bk-c tv-sub">가족 배지 · 함께 모아요</p>' : ''}${g.season ? `<p class="bk-c tv-sub">⏳ 기간 한정 · ${esc(g.season)} · 놓치면 내년까지 기다려야 해요</p>` : ''}
    <div class="bk-steps">${steps.map(s => { const got = e[s.id], r = rw(s.id), f = st.first[s.id]; return `<div class="bk-step ${got ? 'got' : ''}">
      <div class="ch"><b>${TIER[s.t][0]} · ${show || got ? esc(s.name) : '???'}</b><span>${got ? md(got) + ' 획득' : ''}</span></div>
      <div class="tv-sub">${show || got ? esc(g.cond(s.goal)) : '조건은 비밀입니다. 따면 공개돼요.'}${s.title ? ` · 칭호 '${esc(s.title)}'` : ''}</div>
      ${!got && s === next && show && !g.hidden ? `<div class="bk-prog"><i style="width:${Math.min(v / s.goal, 1) * 100}%"></i></div><div class="tv-sub">${v} / ${s.goal}${g.unit}</div>` : ''}
      <div class="tv-sub">${rarity(st.holders[s.id])}${f ? ` · 최초: ${esc(SHORT[f.n] || f.n)}${f.n === fam.name ? ' (나!)' : ''}` : ''}</div>
      ${r ? `<div class="bk-rw">🎁 ${rewardTxt(r)}${got && !isParent() ? ((D.payouts[`${user.uid}__${year}__${s.id}`] || {}).paid ? ' · 받음' : ' · 지급 대기') : ''}</div>` : ''}
      ${isParent() ? `<button class="tv-link" data-setrw="${s.id}">보상 ${r ? '바꾸기' : '걸기'}</button>` : ''}</div>`; }).join('')}</div>
    ${top ? pinBtn(top.id) : ''}`);
  sh.querySelectorAll('[data-setrw]').forEach(b => b.onclick = () => rewardSheet(b.dataset.setrw));
  bindPin(sh);
}
function rewardSheet(id) {
  const s = stepById(id) || (LIFE.find(l => l[1] === id) ? { name: `평생 ${LIFE.find(l => l[1] === id)[0]}권 큰 보상`, t: '' } : { name: '이달의 미션 (매달 공통)', t: '' }), r = D.rewards[id] || (id === 'mission' ? null : rw(id));
  const sh = sheet(`<h3>보상 걸기 · ${esc(s.name)}${s.t ? ` (${TIER[s.t][0]})` : ''}</h3><p class="note">아이들 화면에 목표로 보입니다. 아이가 따면 책장 위 '지급할 보상'에 뜹니다.</p>
    <input class="input" id="bkRi" maxlength="40" list="bkRiL" placeholder="보상 내용을 적어 주세요 (예: 원하는 책 3권, 놀이공원)" value="${r ? esc(r.item) : ''}"><datalist id="bkRiL">${['문화상품권', '용돈', '치킨', '원하는 책', '갖고 싶은 것 하나', '가족 외식 메뉴 고르기'].map(x => `<option value="${x}">`).join('')}</datalist>
    <div class="bk-row"><input class="input num" id="bkRa" inputmode="numeric" placeholder="금액(원, 선택)" value="${r && r.amount ? r.amount : ''}"></div>
    <div class="bk-row"><button class="btn" data-rw="save">저장</button>${D.rewards[id] ? '<button class="btn ghost" data-rw="del">보상 없애기</button>' : ''}</div>`);
  sh.querySelector('[data-rw=save]').onclick = () => { const a = +(sh.querySelector('#bkRa').value.replace(/[^\d]/g, '') || 0); if (!sh.querySelector('#bkRi').value.trim()) return toast('보상 내용을 적어 주세요'); (true ? api.set('rewards/' + id, { item: sh.querySelector('#bkRi').value.trim(), amount: a, by: fam.name }) : Promise.reject({ msg: 1 })).then(() => { close(); toast('보상을 걸었습니다'); }).catch(fail); };
  const dl = sh.querySelector('[data-rw=del]'); if (dl) dl.onclick = () => api.del('rewards/' + id).then(close).catch(fail);
}
function customSheet(cid) {
  const c = Object.entries(D.custom).map(([id, x]) => ({ id: 'cu_' + id, raw: id, ...x })).find(x => x.id === cid);
  const sh = sheet(`<div class="bk-evo">${diamond('uq', esc(c.icon), true)}</div><h2 class="bk-c">${esc(c.name)}</h2><p class="bk-c tv-sub">세상에 하나뿐인 배지 · ${esc(SHORT[c.by] || c.by)}가 ${md(c.date)}에 수여</p>${c.note ? `<p class="bk-c">"${esc(c.note)}"</p>` : ''}
    ${c.to === user.uid ? pinBtn(c.id) : ''}${isParent() ? `<button class="tv-link" data-cudel="${esc(c.raw)}">이 배지 회수하기</button>` : ''}`);
  bindPin(sh);
  const d = sh.querySelector('[data-cudel]'); if (d) d.onclick = () => { if (confirm('이 깜짝 배지를 회수할까요?')) api.del('custom/' + d.dataset.cudel).then(close).catch(fail); };
}
const ICONS = ['🎖', '🛡', '🚀', '💎', '🦁', '🐉', '🌟', '🎓', '🧠', '🏹', '🦉', '🎸'];
function giveSheet() {
  const P = people(); let ic = ICONS[0];
  const sh = sheet(`<h3>🎖 깜짝 배지 주기</h3><p class="note">부모가 직접 이름을 지어 주는 세상에 하나뿐인 배지입니다.</p>
    <div class="seg" id="cuTo">${P.map((p, i) => `<button data-to="${p.uid}" aria-pressed="${KIDS.includes(p.name) && !P.slice(0, i).some(x => KIDS.includes(x.name))}">${esc(SHORT[p.name] || p.name)}</button>`).join('')}</div>
    <input class="input" id="cuName" maxlength="20" placeholder="배지 이름 (예: 시험기간에도 읽은 자)">
    <div class="bk-icons">${ICONS.map(x => `<button data-ic="${x}" class="${x === ic ? 'on' : ''}">${x}</button>`).join('')}</div>
    <input class="input" id="cuNote" maxlength="60" placeholder="한마디 (선택)">
    <button class="btn" id="cuGo">수여하기</button>`);
  sh.querySelectorAll('[data-to]').forEach(b => b.onclick = () => sh.querySelectorAll('[data-to]').forEach(x => x.setAttribute('aria-pressed', x === b)));
  sh.querySelectorAll('[data-ic]').forEach(b => b.onclick = () => { ic = b.dataset.ic; sh.querySelectorAll('[data-ic]').forEach(x => x.classList.toggle('on', x === b)); });
  sh.querySelector('#cuGo').onclick = () => {
    const to = sh.querySelector('[data-to][aria-pressed=true]'), name = sh.querySelector('#cuName').value.trim();
    if (!to || !name) return toast('받을 사람과 배지 이름을 정해 주세요');
    const toName = (D.users[to.dataset.to] || {}).name;
    api.add('custom', { to: to.dataset.to, toName, name, icon: ic, note: sh.querySelector('#cuNote').value.trim(), date: today(), by: fam.name }).then(() => { close(); toast(`${ic} '${esc(name)}' 배지를 수여했습니다`); }).catch(fail);
  };
}
function titleSheet() {
  const e = earnedOf(user.uid, yearBooks(year), year), cur = (D.users[user.uid] || {}).title || '';
  const ts = STEPS.filter(s => s.title && e[s.id]).map(s => s.title);
  const sh = sheet(`<h3>칭호 고르기</h3><p class="note">배지로 해금한 칭호를 이름 옆에 달 수 있어요.</p>
    <div class="bk-titles">${['', ...ts].map(t => `<button class="tv-pill ${t === cur ? '' : 'on'}" data-t="${esc(t)}">${t ? esc(t) : '칭호 없음'}</button>`).join('')}</div>`);
  sh.querySelectorAll('[data-t]').forEach(b => b.onclick = () => api.merge('users/' + user.uid, { title: b.dataset.t }).then(close).catch(fail));
}

// ---------- 반응·한마디 (배민 리뷰처럼) ----------
// reacts/<책ID>__<uid> {book, uid, name, e, at}  사람당 책마다 반응 1개(다른 걸 누르면 바뀜, 같은 걸 누르면 취소)
// replies/<자동ID> {book, uid, name, text(60자), at}  후기 밑 한마디, 내 것만 지우기
const EMO = [['❤️', '좋아요'], ['👍', '공감'], ['😂', '웃겨'], ['🤔', '생각해볼래'], ['📖', '나도 읽을래']];
let openRx = null, openRp = null;
const nm = n => esc(SHORT[n] || n);
const dd = iso => { const d = new Date(iso); return `${d.getMonth() + 1}.${d.getDate()}`; };
const rxOf = id => Object.values(D.reacts).filter(r => r.book === id);
const rpOf = id => Object.entries(D.replies).map(([rid, r]) => ({ rid, ...r })).filter(r => r.book === id).sort((a, b) => String(a.at).localeCompare(String(b.at)));
function social(b) {
  const rs = rxOf(b.id), mineE = (rs.find(r => r.uid === user.uid) || {}).e;
  const cnt = EMO.map(([e]) => [e, rs.filter(r => r.e === e)]).filter(([, a]) => a.length);
  const chips = cnt.map(([e, a]) => `<button class="bk-rx ${e === mineE ? 'on' : ''}" data-rx="${esc(b.id)}" data-e="${e}">${e} ${a.length}</button>`).join('');
  const who = cnt.length ? `<div class="bk-rxw">${cnt.map(([e, a]) => `${e} ${a.map(r => nm(r.name)).join('·')}`).join(' · ')}</div>` : '';
  const pick = openRx === b.id ? `<div class="bk-rxp">${EMO.map(([e, n]) => `<button data-rx="${esc(b.id)}" data-e="${e}" class="${e === mineE ? 'on' : ''}">${e}<small>${n}</small></button>`).join('')}</div>` : '';
  const rps = rpOf(b.id).map(r => `<div class="bk-rp"><span class="bk-who w-${FAMILY.indexOf(r.name)}">${nm(r.name)}</span> ${linky(r.text)} <small>${dd(r.at)}</small>${r.uid === user.uid ? ` <button class="tv-link" data-rpdel="${esc(r.rid)}">지우기</button>` : ''}</div>`).join('');
  const inp = openRp === b.id ? `<div class="bk-rpi"><input class="input" id="rpIn" maxlength="60" placeholder="한마디 남기기 (60자)"><button class="btn" data-rpgo="${esc(b.id)}">등록</button></div>` : '';
  return `<div class="bk-rxs">${chips}<button class="bk-rx add" data-rxo="${esc(b.id)}" aria-label="반응 달기">＋ 반응</button><button class="bk-rx add" data-rpo="${esc(b.id)}">💬 한마디</button></div>${who}${pick}${rps}${inp}`;
}
// 내 후기에 달린 새 반응·한마디 (이 기기에서 마지막으로 확인한 뒤)
const seenKey = () => 'bkSeen_' + user.uid;
function newSocial() {
  let seen = ''; try { seen = localStorage.getItem(seenKey()) || ''; } catch (e) { }
  const my = new Set(Object.entries(D.books).filter(([, b]) => b.uid === user.uid).map(([id]) => id));
  const fresh = [...Object.values(D.reacts), ...Object.values(D.replies)].filter(r => my.has(r.book) && r.uid !== user.uid && String(r.at) > seen);
  if (!seen) { try { localStorage.setItem(seenKey(), new Date().toISOString()); } catch (e) { } return ''; }
  return fresh.length ? `<button class="card bk-new" data-act="seen">💬 내 후기에 새 반응 ${fresh.length}개 <span>${[...new Set(fresh.map(r => nm(r.name)))].join('·')} · 확인</span></button>` : '';
}
function seedSocial(uid, names) {
  const ids = Object.entries(api.mem.books || {}).filter(([, b]) => b.uid === 'demo').map(([id]) => id).slice(-2);
  const t = new Date().toISOString();
  ids.forEach((id, i) => {
    api.set(`reacts/${id}__${uid(names[1])}`, { book: id, uid: uid(names[1]), name: names[1], e: '❤️', at: t });
    if (i === 0) { api.set(`reacts/${id}__${uid(names[2])}`, { book: id, uid: uid(names[2]), name: names[2], e: '📖', at: t }); api.add('replies', { book: id, uid: uid(names[1]), name: names[1], text: '이거 나도 읽어볼게', at: t }); }
  });
  try { localStorage.setItem('bkSeen_demo', '2000'); } catch (e) { }
}

// ---------- 책표지 사진: 폰 사진을 가로 120px로 줄여(약 5~15KB) 책 기록 안에 같이 저장. 사진 저장소는 쓰지 않음 ----------
const okCover = c => typeof c === 'string' && c.startsWith('data:image/');
const coverImg = b => okCover(b.cover) ? `<img class="bk-cv" src="${esc(b.cover)}" alt="">` : '<span class="bk-cv ph">📖</span>';
const coverPick = (id, c) => `<label class="bk-ph"><input type="file" accept="image/*" id="${id}" hidden><span class="bk-cv ${okCover(c) ? '' : 'ph'}" data-cvp="${id}">${okCover(c) ? `<img src="${esc(c)}" alt="">` : '📷'}</span><span><b>표지 사진</b><small>${okCover(c) ? '누르면 바꾸기' : '선택 · 작게 줄여서 저장해요'}</small></span></label>`;
function shrink(file) {
  return new Promise((ok, no) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => { const W = 120, H = Math.round(img.height * W / img.width), c = document.createElement('canvas'); c.width = W; c.height = Math.min(H, 180); c.getContext('2d').drawImage(img, 0, 0, W, H); URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', 0.72)); };
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('사진을 읽지 못했습니다')); }; img.src = url;
  });
}
function bindCover(root, id, set) {
  const f = root.querySelector('#' + id); if (!f) return;
  f.onchange = () => { const file = f.files && f.files[0]; if (!file) return; shrink(file).then(d => { set(d); const sp = root.querySelector(`[data-cvp="${id}"]`); sp.classList.remove('ph'); sp.innerHTML = `<img src="${d}" alt="">`; sp.nextElementSibling.querySelector('small').textContent = '누르면 바꾸기'; }).catch(e => toast(e.message)); };
}

// ---------- 별점(반 개 단위) · 긴 후기 ----------
const NOTE_MAX = 2000;
const starTxt = v => `<span class="bk-st" style="--p:${Math.max(0, Math.min(5, +v || 0)) / 5 * 100}%" title="별 ${+v || 0}개">★★★★★</span>`;
const starCls = (i, v) => i <= v ? 'on' : i - .5 === v ? 'half' : '';
const starPick = (k, v) => `<div class="bk-stars" data-sp="${k}">${[1, 2, 3, 4, 5].map(i => `<button type="button" data-sv="${i}" class="${starCls(i, v)}" aria-label="별 ${i}개">★</button>`).join('')}<span class="bk-sv">${v ? v + '점' : '왼쪽 반을 누르면 반 개'}</span></div>`;
function bindStars(root, k, set) {
  const box = root.querySelector(`[data-sp="${k}"]`); if (!box) return;
  box.querySelectorAll('[data-sv]').forEach(b => b.onclick = ev => { const r = b.getBoundingClientRect(), i = +b.dataset.sv, v = ev.clientX - r.left < r.width / 2 ? i - .5 : i;
    set(v); box.querySelectorAll('[data-sv]').forEach(x => x.className = starCls(+x.dataset.sv, v)); box.querySelector('.bk-sv').textContent = v + '점'; });
}
function bindCount(root, id) {
  const t = root.querySelector('#' + id), c = root.querySelector(`[data-cnt="${id}"]`); if (!t || !c) return;
  const f = () => { c.textContent = t.value.length ? `${t.value.length} / ${NOTE_MAX}자` : ''; t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight + 2, 320) + 'px'; };
  t.addEventListener('input', f); f();
}
const noteHtml = n => { n = String(n || '').trim(); if (!n) return ''; const long = n.length > 90 || n.split('\n').length > 3;
  return `<div class="bk-note${long ? ' clip' : ''}">${linky(n)}</div>${long ? '<button class="tv-link bk-more2" data-more>더보기</button>' : ''}`; };

// 내 기록 수정: 제목·별점·장르·후기·작가·시리즈·추천·날짜. 지우기도 여기서.
function editSheet(id) {
  const b = D.books[id]; if (!b || b.uid !== user.uid) return;
  let st = b.stars || 0, gn = b.genre || '', cv = okCover(b.cover) ? b.cover : '';
  const sh = sheet(`<h3>기록 수정</h3>
    <input class="input" id="edTitle" maxlength="80" placeholder="책 제목" value="${esc(b.title)}">
    <div class="bk-row">${coverPick('edCover', cv)}${cv ? '<button class="tv-link" id="edCvDel">사진 빼기</button>' : ''}</div>
    ${starPick('es', st)}
    <div class="bk-genres">${GENRES.map(x => `<button data-eg="${x}" class="${x === gn ? 'on' : ''}">${x}</button>`).join('')}</div>
    <textarea class="input bk-ta" id="edNote" maxlength="${NOTE_MAX}" rows="5" placeholder="후기 (선택, ${NOTE_MAX}자까지)">${esc(b.note)}</textarea><div class="bk-cnt2" data-cnt="edNote"></div>
    <input class="input" id="edAuthor" maxlength="40" placeholder="작가" value="${esc(b.author)}">
    <input class="input" id="edSeries" maxlength="40" placeholder="시리즈 이름" value="${esc(b.series)}">
    <label class="tv-check"><input type="checkbox" id="edEnd" ${b.seriesEnd ? 'checked' : ''}><span><b>시리즈 마지막 권</b></span></label>
    <label class="tv-check"><input type="checkbox" id="edRec" ${b.rec ? 'checked' : ''}><span><b>가족에게 추천</b></span></label>
    <div class="bk-row"><label class="tv-sub" for="edDate">읽은 날</label><input class="input bk-date" id="edDate" type="date" value="${esc(b.date)}"></div>
    <div class="bk-edb"><button class="btn" id="edSave">저장</button><button class="btn ghost" id="edDel">지우기</button></div>`);
  const q = s => sh.querySelector(s);
  bindCover(sh, 'edCover', d => { cv = d; });
  if (q('#edCvDel')) q('#edCvDel').onclick = () => { cv = ''; const sp = sh.querySelector('[data-cvp="edCover"]'); sp.classList.add('ph'); sp.innerHTML = '📷'; q('#edCvDel').remove(); };
  bindStars(sh, 'es', v => { st = v; }); bindCount(sh, 'edNote');
  sh.querySelectorAll('[data-eg]').forEach(x => x.onclick = () => { gn = gn === x.dataset.eg ? '' : x.dataset.eg; sh.querySelectorAll('[data-eg]').forEach(y => y.classList.toggle('on', y.dataset.eg === gn)); });
  q('#edSave').onclick = () => {
    const title = q('#edTitle').value.trim(); if (!title) return toast('책 제목을 적어 주세요');
    api.merge('books/' + id, { title, stars: st, genre: gn, note: q('#edNote').value.trim(), author: q('#edAuthor').value.trim(), series: q('#edSeries').value.trim(), seriesEnd: q('#edEnd').checked, rec: q('#edRec').checked, date: q('#edDate').value || b.date, cover: cv, edited: new Date().toISOString() })
      .then(() => { cache.clear(); close(); toast('수정했습니다'); }).catch(fail);
  };
  q('#edDel').onclick = () => { if (confirm('이 기록을 지울까요?')) api.del('books/' + id).then(() => { cache.clear(); close(); }).catch(fail); };
}

// ---------- 책 기록하기: 떠 있는 '＋ 책 기록' 버튼 → 아래에서 올라오는 입력 창 ----------
function addSheet() {
  stars = 0; genre = ''; cover = '';
  const sh = sheet(`  <h3>📖 책 기록하기</h3>
    <input class="input" id="bkTitle" maxlength="80" placeholder="책 제목" autocomplete="off"><div class="bk-ac" id="bkAc"></div>
    ${coverPick('bkCover', cover)}
    ${starPick('star', stars)}
    <div class="bk-genres">${GENRES.map(x => `<button data-genre="${x}" class="${x === genre ? 'on' : ''}">${x}</button>`).join('')}</div>
    <textarea class="input bk-ta" id="bkNote" maxlength="${NOTE_MAX}" rows="3" placeholder="후기 (선택, ${NOTE_MAX}자까지)"></textarea><div class="bk-cnt2" data-cnt="bkNote"></div>
    <details class="bk-more"><summary>더보기 (작가 · 시리즈 · 추천 · 날짜)</summary>
      <input class="input" id="bkAuthor" maxlength="40" placeholder="작가 (같은 작가 3권 → 작가 팬 배지)">
      <input class="input" id="bkSeries" maxlength="40" placeholder="시리즈 이름 (예: 해리 포터)">
      <label class="tv-check"><input type="checkbox" id="bkEnd"><span><b>시리즈 마지막 권</b><small>끝까지 읽으면 '시리즈 완주' 배지</small></span></label>
      <label class="tv-check"><input type="checkbox" id="bkRec"><span><b>가족에게 추천</b><small>가족이 읽고 별 4개 이상 주면 '책 추천인' 배지</small></span></label>
      <div class="bk-row"><label class="tv-sub" for="bkDate">읽은 날</label><input class="input bk-date" id="bkDate" type="date" value="${today()}"></div>
    </details>
    <button class="btn" data-act="save">저장</button>
`), $ = q => sh.querySelector(q), $$ = q => sh.querySelectorAll(q);
  bindStars(sh, 'star', v => { stars = v; }); bindCount(sh, 'bkNote');
  $$('[data-genre]').forEach(b => b.onclick = () => { genre = genre === b.dataset.genre ? '' : b.dataset.genre; $$('[data-genre]').forEach(x => x.classList.toggle('on', x.dataset.genre === genre)); });
  bindCover(sh, 'bkCover', d => { cover = d; });
  // 제목 자동 채우기: 가족이 이미 기록한 책
  const ti = $('#bkTitle'), ac = $('#bkAc');
  ti.oninput = () => { const q = norm(ti.value); if (!q) { ac.innerHTML = ''; return; }
    const seen = new Map(); Object.values(D.books).sort((a, b) => String(b.at).localeCompare(String(a.at))).forEach(b => { const k = norm(b.title); if (k.includes(q) && !seen.has(k)) seen.set(k, b); });
    const list = [...seen.values()].slice(0, 4);
    ac.innerHTML = list.map((b, i) => `<button data-ac="${i}"><b>${esc(b.title)}</b><small>${[esc(b.author), esc(b.genre), `${esc(SHORT[b.name] || b.name)}이(가) 읽음`].filter(Boolean).join(' · ')}</small></button>`).join('');
    ac.querySelectorAll('[data-ac]').forEach(x => x.onclick = () => { const b = list[+x.dataset.ac]; ti.value = b.title; $('#bkAuthor').value = b.author || ''; if (b.series) $('#bkSeries').value = b.series;
      genre = b.genre || ''; $$('[data-genre]').forEach(y => y.classList.toggle('on', y.dataset.genre === genre));
      if (okCover(b.cover) && !cover) { cover = b.cover; const sp = sh.querySelector('[data-cvp="bkCover"]'); sp.classList.remove('ph'); sp.innerHTML = `<img src="${b.cover}" alt="">`; sp.nextElementSibling.querySelector('small').textContent = '가족이 올린 표지 · 누르면 바꾸기'; }
      ac.innerHTML = ''; }); };
  const sv = $('[data-act=save]');
  if (sv) sv.onclick = async () => {
    const title = $('#bkTitle').value.trim(), date = $('#bkDate').value || today();
    if (!title) return toast('책 제목을 적어 주세요');
    if (!stars) return toast('별점을 눌러 주세요');
    const y = date.slice(0, 4), before = earnedOf(user.uid, yearBooks(y), y), rk0 = rankOf(user.uid).i, n0 = rankOf(user.uid).n;
    sv.disabled = true;
    try {
      await api.add('books', { uid: user.uid, name: fam.name, title, stars, genre, note: $('#bkNote').value.trim(), author: $('#bkAuthor').value.trim(), series: $('#bkSeries').value.trim(), seriesEnd: $('#bkEnd').checked, rec: $('#bkRec').checked, date, at: new Date().toISOString(), ...(cover ? { cover } : {}) });
      stars = 0; genre = ''; cover = ''; fpage = 0; year = y; cache.clear();
      const yb = yearBooks(y), after = earnedOf(user.uid, yb, y), fresh = STEPS.filter(s => after[s.id] && !before[s.id]), lv = levelOf(user.uid, yb);
      const rk = rankOf(user.uid);
      close(); draw();
      if (!document.querySelector('.bk-cel') && !checkCelebrate()) toast(`<span class="bk-pop">⬆</span><b>레벨 업! Lv.${lv.lv}</b><small>${lv.lv < CROWN ? `왕관까지 ${CROWN - lv.lv}권` : lv.name}</small>`, true);
    } catch (e) { fail(e); sv.disabled = false; }
  };
  setTimeout(() => ti.focus(), 250);
}

// ---------- 동작 ----------
function bind() {
  const $ = s => host.querySelector(s), $$ = s => host.querySelectorAll(s);
  $$('[data-bv]').forEach(b => b.onclick = () => { view = b.dataset.bv; draw(); scrollTo(0, 0); });
  $$('[data-yr]').forEach(b => b.onclick = () => { year = b.dataset.yr; fpage = 0; draw(true); });
  $$('[data-g]').forEach(b => b.onclick = () => groupSheet(b.dataset.g));
  $$('[data-cu]').forEach(b => b.onclick = () => customSheet(b.dataset.cu));
  $$('[data-pm]').forEach(b => b.onclick = () => b.parentNode.querySelectorAll('[data-pm]').forEach(x => x.classList.toggle('on', x === b)));
  $$('[data-pay]').forEach(b => b.onclick = () => { const key = b.dataset.pay, d = dueRewards(yearBooks(year)).find(x => x.key === key), pm = host.querySelector(`[data-pmk="${key}"] .on`);
    api.set('payouts/' + key, { paid: true, at: new Date().toISOString(), by: fam.name, method: pm ? pm.dataset.pm : '', label: d ? d.s.name : '', item: d ? d.r.item : '', amount: d ? d.r.amount || 0 : 0 }).then(() => toast('지급 완료로 표시했습니다')).catch(fail); });
  $$('[data-msreq]').forEach(b => b.onclick = () => reqReward(b.dataset.msreq).then(() => toast('보상 받기를 요청했어요')).catch(fail));
  $$('[data-msgot]').forEach(b => b.onclick = () => gotReward(b.dataset.msgot).then(() => toast('받았어요! 보상 내역에 남겼어요')).catch(fail));
  $$('[data-msset]').forEach(b => b.onclick = () => missionSheet(...b.dataset.msset.split('-').map(Number)));
  $$('[data-edit]').forEach(b => b.onclick = () => editSheet(b.dataset.edit));
  $$('[data-more]').forEach(b => b.onclick = () => { const n = b.previousElementSibling, open = n.classList.toggle('clip'); b.textContent = open ? '더보기' : '접기'; });
  $$('[data-fp]').forEach(b => b.onclick = () => { fpage = +b.dataset.fp; draw(true); const sc = host.querySelector('.bk-feedsec'); if (sc) sc.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  $$('[data-rxo]').forEach(b => b.onclick = () => { openRx = openRx === b.dataset.rxo ? null : b.dataset.rxo; draw(true); });
  $$('[data-rpo]').forEach(b => b.onclick = () => { openRp = openRp === b.dataset.rpo ? null : b.dataset.rpo; draw(true); const i = $('#rpIn'); if (i) i.focus(); });
  $$('[data-rx]').forEach(b => b.onclick = () => {
    const id = b.dataset.rx, e = b.dataset.e, key = `reacts/${id}__${user.uid}`, cur = D.reacts[`${id}__${user.uid}`];
    openRx = null;
    (cur && cur.e === e ? api.del(key) : api.set(key, { book: id, uid: user.uid, name: fam.name, e, at: new Date().toISOString() })).then(() => draw(true)).catch(fail);
  });
  $$('[data-rpgo]').forEach(b => b.onclick = () => {
    const text = $('#rpIn').value.trim(); if (!text) return toast('한마디를 적어 주세요');
    api.add('replies', { book: b.dataset.rpgo, uid: user.uid, name: fam.name, text, at: new Date().toISOString() }).then(() => { openRp = null; draw(true); }).catch(fail);
  });
  $$('[data-rpdel]').forEach(b => b.onclick = () => { if (confirm('이 한마디를 지울까요?')) api.del('replies/' + b.dataset.rpdel).catch(fail); });
  const sn = $('[data-act=seen]'); if (sn) sn.onclick = () => { try { localStorage.setItem(seenKey(), new Date().toISOString()); } catch (e) { } draw(true); };
  $$('[data-setrw]').forEach(b => b.onclick = () => rewardSheet(b.dataset.setrw));
  $$('[data-act=ranks]').forEach(rkb => rkb.onclick = towerSheet);
  $$('[data-lifew]').forEach(b => b.onclick = ev => { ev.stopPropagation(); rewardSheet(b.dataset.lifew); });
  { const m = $('.bn-map .cur'); if (m) m.parentNode.scrollLeft = m.offsetLeft - 90; }
  const tl = $('[data-act=title]'); if (tl) tl.onclick = titleSheet;
  const cg = $('[data-act=custom]'); if (cg) cg.onclick = giveSheet;
  const ad = $('[data-act=add]'); if (ad) ad.onclick = addSheet;
}

let started = false;
export function mount(el) {
  host = el;
  if (!started) { started = true; init().catch(e => { D.err = '책장에 연결하지 못했습니다: ' + e.message; D.ready = true; draw(); }); }
  draw();
}
export function unmount() { host = null; close(); }
export function backToTop() { view = 'shelf'; }
export { RANKS, rankSvg };
