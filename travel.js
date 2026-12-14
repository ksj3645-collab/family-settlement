/* 우리 가족 앱 – 여행 메뉴
 * 여행 계획은 성진님 엑셀(앱정보 시트) → 메뉴 '여행 계획 올리기'로 올림
 * 실제 경비·완료·사진·후기·월 고정비 체크는 두 분이 휴대폰에서 입력 (Firebase Firestore, 이메일 로그인)
 * 저장 위치
 *   plans/<여행ID>   여행 계획(엑셀에서 읽은 일정·경비)
 *   recs/<여행ID>    {done, actual, settle:{on, who:'ar'|'sj', amt, month, status:'대기'|'반영', row}}
 *   photos/<자동ID>  {trip, data(줄인 JPEG dataURL), by, at}
 *   reviews/<여행ID>__<uid> {trip, uid, name, text, at}
 *   m100/m<번호>     {date}  여행 없이 인증한 명산
 *   meta/m100        {list:[[산이름, 인증일], ...]}  BAC 앱 기준 목록
 *   users/<uid>      {name:'김성진'|'강아라'}  처음 로그인할 때 고름 (후기·사진 이름 표시)
 * '월 고정비로 넣기'를 체크하면 PC 자동 반영 프로그램이 정산 엑셀 '대리운전 고정비' 표에 넣고 status를 '반영'으로 바꿉니다. */
import { FIREBASE_CONFIG } from './travel-config.js';

const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = n => Math.round(n || 0).toLocaleString('ko-KR');
const ts = s => { const [d, t = '00:00'] = String(s).split(' '); const [y, m, dd] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number); return new Date(y, m - 1, dd, h || 0, mi || 0).getTime(); };
const planSum = t => (t.costs || []).reduce((a, c) => a + (+c[3] || 0), 0);
const mdK = iso => { const [, m, d] = String(iso).split('-'); return `${+m}월 ${parseInt(d, 10)}일`; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const ymK = m => `${m.slice(0, 4)}년 ${+m.slice(5, 7)}월`;
const WHO = { ar: '강아라', sj: '김성진' };
const placeName = s => String(s || '').replace(/\([^)]*\)/g, ' ').split(/\s[·→]\s/)[0].replace(/\s+/g, ' ').trim();
const region = a => (String(a || '').match(/\S+(?:시|군)(?=\s|$)/) || [''])[0];
const mapQuery = it => { const n = placeName(it.place), r = region(it.addr); return n ? (r && !n.includes(r.replace(/(광역|특별)?시$|군$/, '')) ? `${n} ${r}` : n) : it.addr; };
const mapUrl = it => 'https://map.naver.com/p/search/' + encodeURIComponent(mapQuery(it));
const navUrl = it => { const [la, ln] = String(it.xy || '').split(',').map(Number); return (la && ln) ? `nmap://navigation?dlat=${la}&dlng=${ln}&dname=${encodeURIComponent(it.place)}&appname=com.ourfamily.app` : ''; };

// ---------- 저장소: Firebase, 설정이 없으면 미리보기(이 기기 메모리) ----------
const D = { plans: {}, recs: {}, photos: {}, reviews: {}, m100: {}, users: {}, base: [], ready: false, err: '' };
let api = null, user = null, authState = 'loading', host = null, view = 'list', mFilter = 'all', dayPick = {};
const listeners = [];

async function initStore() {
  if (!FIREBASE_CONFIG) return initDemo();
  const [{ initializeApp }, A, F] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(FIREBASE_CONFIG);
  const auth = A.getAuth(app);
  await A.setPersistence(auth, A.browserLocalPersistence).catch(() => { });
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() });
  // Firestore 는 배열 안의 배열을 못 받으므로 {_a:[...]} 로 감싸 저장하고 읽을 때 되돌립니다.
  const enc = v => Array.isArray(v) ? v.map(x => Array.isArray(x) ? { _a: enc(x) } : enc(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;
  const dec = v => Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? (Array.isArray(v._a) && Object.keys(v).length === 1 ? dec(v._a) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]))) : v;
  api = {
    signIn: (e, p) => A.signInWithEmailAndPassword(auth, e, p),
    signOut: () => A.signOut(auth),
    merge: (path, data) => F.setDoc(F.doc(db, path), enc(data), { merge: true }),
    set: (path, data) => F.setDoc(F.doc(db, path), enc(data)),
    del: path => F.deleteDoc(F.doc(db, path)),
    add: (col, data) => F.addDoc(F.collection(db, col), enc(data)),
    removeField: (path, field) => F.updateDoc(F.doc(db, path), { [field]: F.deleteField() }),
    watch: (col, cb) => F.onSnapshot(F.collection(db, col), s => cb(s.docs.map(d => [d.id, dec(d.data())])), e => { D.err = '자료를 읽지 못했습니다: ' + (e.code || e.message); draw(); })
  };
  A.onAuthStateChanged(auth, u => {
    listeners.splice(0).forEach(f => f());
    user = u; authState = u ? 'in' : 'out';
    if (u) subscribe();
    draw();
  });
}
function subscribe() {
  const put = key => rows => { D[key] = Object.fromEntries(rows); D.ready = true; draw(true); };
  listeners.push(api.watch('users', put('users')), api.watch('plans', put('plans')), api.watch('recs', put('recs')), api.watch('reviews', put('reviews')), api.watch('m100', put('m100')),
    api.watch('photos', rows => { const g = {}; rows.forEach(([id, p]) => (g[p.trip] = g[p.trip] || []).push({ id, ...p })); Object.values(g).forEach(a => a.sort((x, y) => String(x.at).localeCompare(String(y.at)))); D.photos = g; draw(true); }),
    api.watch('meta', rows => { const m = rows.find(r => r[0] === 'm100'); D.base = m ? m[1].list || [] : []; draw(true); }));
}
// 미리보기: travel-demo.local.js 가 window.TRAVEL_DEMO 를 넣어 주면 그 자료로 동작(저장은 이 화면에서만)
function initDemo() {
  const s = window.TRAVEL_DEMO || { plans: [], m100: [] };
  D.plans = Object.fromEntries(s.plans.map(p => [p.id, p])); D.base = s.m100; D.recs = s.recs || {}; D.ready = true;
  user = { email: 'demo', uid: 'demo' }; authState = 'in';
  const setPath = (path, data, merge) => { const [c, id] = path.split('/'); const cur = D[c === 'meta' ? '_meta' : c] || (D[c] = {}); cur[id] = merge ? deepMerge(cur[id] || {}, data) : data; if (c === 'meta' && id === 'm100') D.base = data.list; draw(true); };
  api = {
    demo: true, signIn: async () => { }, signOut: async () => { },
    merge: async (p, d) => setPath(p, d, true), set: async (p, d) => setPath(p, d, false),
    del: async p => { const [c, id] = p.split('/'); delete D[c][id]; draw(true); },
    add: async (c, d) => { if (c === 'photos') (D.photos[d.trip] = D.photos[d.trip] || []).push({ id: 'p' + Date.now(), ...d }); draw(true); },
    removeField: async (p, f) => { const [c, id] = p.split('/'); if (D[c][id]) delete D[c][id][f]; draw(true); },
    watch: () => () => { }
  };
}
function deepMerge(a, b) { const o = { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object' ? deepMerge(a[k], b[k]) : b[k]; return o; }

const rec = id => D.recs[id] || {};
const trips = () => Object.values(D.plans).sort((a, b) => ts(b.start) - ts(a.start));
const myName = () => (user && (D.users[user.uid] || {}).name) || '';
const fail = e => toast('저장하지 못했습니다' + (e && e.code === 'permission-denied' ? ' (권한 없음)' : ''));
function toast(t) { let el = document.getElementById('tvToast'); if (!el) { el = document.createElement('div'); el.id = 'tvToast'; el.className = 'tv-toast'; document.body.appendChild(el); } el.textContent = t; el.classList.add('on'); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove('on'), 2200); }

// ---------- 명산100 ----------
const mNorm = s => String(s).replace(/\(.*?(\)|$)/g, '').replace(/[…\s]/g, '');
// 엑셀 '100대명산' 칸이 비어 있으면 등산 정보의 산 이름으로 인증합니다.
const mOf = t => t.m100 || (t.hike && t.hike.name) || '';
// 산행한 날: 일정 중 산 이름이 들어간 날, 없으면 여행 첫날
const hikeDay = t => { const nm = mNorm(mOf(t).split(',')[0]); const d = (t.days || []).find(x => nm && mNorm(JSON.stringify(x)).includes(nm)); return (d && d.d) || t.start.slice(0, 10); };
function mAuto() {
  const out = {};
  trips().filter(t => mOf(t) && rec(t.id).hike === 'done').sort((a, b) => ts(a.start) - ts(b.start)).forEach(t => mOf(t).split(',').forEach(nm => {
    const k = mNorm(nm); if (!k) return;
    const i = D.base.findIndex((m, j) => { const n = mNorm(m[0]); return (n === k || n.startsWith(k) || k.startsWith(n)) && !m[1] && !(D.m100['m' + j] || {}).date && !out[j]; });
    if (i >= 0) out[i] = { date: hikeDay(t), id: t.id, title: t.title };
  }));
  return out;
}
function mDates() { const au = mAuto(); return D.base.map((m, i) => m[1] || (D.m100['m' + i] || {}).date || (au[i] || {}).date || ''); }

// ---------- 화면 ----------
function draw(keep) {
  if (!host) return;
  const y = scrollY;
  if (authState === 'loading') host.innerHTML = `<div class="empty">여행 자료를 불러오는 중입니다…</div>`;
  else if (authState === 'out') host.innerHTML = loginView();
  else if (D.ready && !api.demo && !myName()) host.innerHTML = `<div class="lock"><h2>누구신가요?</h2><p>후기와 사진에 표시할 이름을 한 번만 골라 주세요.</p><div class="row2">${['김성진', '강아라'].map(n => `<button class="btn" data-me="${n}">${n}</button>`).join('')}</div></div>`;
  else if (view === 'm100') host.innerHTML = mountainsView();
  else if (view.startsWith('trip:') && D.plans[view.slice(5)]) host.innerHTML = detailView(D.plans[view.slice(5)]);
  else { view = 'list'; host.innerHTML = listView(); }
  bindAll();
  if (keep) scrollTo(0, y);
}

function loginView() {
  return `<div class="lock"><h2>여행 메뉴 로그인</h2><p>여행 기록은 두 분 계정으로만 보고 쓸 수 있습니다. 한 번 로그인하면 이 기기에서 유지됩니다.</p>
    <input class="input" id="tvEmail" type="email" autocomplete="username" placeholder="이메일" >
    <input class="input" id="tvPw" type="password" autocomplete="current-password" placeholder="비밀번호">
    <div class="err" id="tvErr"></div><button class="btn" id="tvLogin">로그인</button></div>`;
}

function listView() {
  const T = trips(), done = T.filter(t => rec(t.id).done);
  const spent = done.reduce((a, t) => a + (rec(t.id).actual ?? planSum(t)), 0);
  const md = mDates(), mDone = md.filter(Boolean).length, tot = D.base.length || 100;
  const next = [...T].filter(t => !rec(t.id).done && ts(t.start) > Date.now() - 86400000).sort((a, b) => ts(a.start) - ts(b.start))[0];
  const dleft = next ? Math.round((new Date(next.start.slice(0, 10)) - new Date(today())) / 86400000) : null;
  const years = [...new Set(T.map(t => t.start.slice(0, 4)))];
  return `
  <section class="hero tv-hero">
    <div class="eyebrow">${next ? "다음 여행" : "우리 부부 여행"}</div>
    ${next ? `<div class="big num">${dleft > 0 ? 'D-' + dleft : dleft === 0 ? 'D-day' : '여행 중'}</div><div class="sub">${esc(next.title)} · ${esc(next.dateText)}</div>`
      : `<div class="big num">${done.length}<small>번</small></div><div class="sub">다녀온 여행 · 계획 ${T.length}번</div>`}
    <div class="grid3"><div><span>다녀온 여행</span><b class="num">${done.length}번</b></div><div><span>다녀온 경비</span><b class="num">${won(spent)}</b></div><div><span>명산100</span><b class="num">${mDone}/${tot}</b></div></div>
  </section>
  <button class="card tv-mlink" data-go="m100"><div class="ch"><h3>블랙야크 명산100</h3><span class="badge ok">${Math.round(mDone / tot * 100)}%</span></div>
    <div class="mini ok"><i style="width:${mDone / tot * 100}%"></i></div><div class="tv-sub">인증 ${mDone}개 · 남은 산 ${tot - mDone}개 · 목록 보기 →</div></button>
  ${years.map(yr => `<div class="sec">${yr}년</div>${T.filter(t => t.start.startsWith(yr)).map(tripCard).join('')}`).join('') || `<div class="card empty">아직 올린 여행 계획이 없습니다.<br>메뉴 ⋯ → '여행 계획 올리기'에서 엑셀을 올려 주세요.</div>`}
  ${D.err ? `<div class="note err">${esc(D.err)}</div>` : ''}
  <p class="note">완료·경비·사진·후기는 두 분이 같이 보는 곳에 저장됩니다.${api && api.demo ? ' (미리보기: 저장되지 않음)' : ''}</p>`;
}
function tripCard(t) {
  const r = rec(t.id), ph = (D.photos[t.id] || [])[0];
  const left = Math.round((new Date(t.start.slice(0, 10)) - new Date(today())) / 86400000);
  const st = r.settle && r.settle.on ? (r.settle.status === '반영' ? `<span class="badge ok">고정비 반영</span>` : `<span class="badge warn">고정비 대기</span>`) : '';
  return `<button class="card tv-trip" data-trip="${esc(t.id)}">
    ${ph ? `<img class="tv-cover" src="${ph.data}" alt="">` : ''}
    <div class="ch"><small>${esc(t.dateText)} · ${esc(t.nights)}</small>${r.done ? `<span class="badge ok">다녀옴 ${esc(mdK(r.done).replace('월 ', '.').replace('일', ''))}</span>` : left > 0 ? `<span class="badge">D-${left}</span>` : ''}</div>
    <h3>${esc(t.title)}</h3>
    <div class="tv-route">${(t.stops || []).map(s => esc(s[0])).join(' → ')}</div>
    <div class="tv-bot"><b class="num">${won(r.actual ?? planSum(t))}<small class="u">원</small></b><span>${r.actual != null ? '실제 경비' : '계획 경비'} ${st}</span></div>
  </button>`;
}

function detailView(t) {
  const r = rec(t.id), days = t.days || [];
  const di = Math.min(dayPick[t.id] ?? Math.max(0, days.findIndex(d => d.d === today())), days.length - 1);
  const sumDay = n => (t.costs || []).filter(c => c[0] === n).reduce((a, c) => a + c[3], 0);
  const h = t.hike;
  return `
  <button class="tv-back" data-go="list">← 여행 목록</button>
  <section class="hero tv-hero">
    <div class="eyebrow">${esc(t.dateText)} · ${esc(t.nights)}${t.how ? ' · ' + esc(t.how) : ''}</div>
    <div class="tv-title">${esc(t.title)}</div>
    <div class="tv-stops">${(t.stops || []).map(s => `<span>${esc(s[0])}${s[1] ? `<small>${esc(s[1])}</small>` : ''}</span>`).join('<i>→</i>')}</div>
  </section>
  <div class="card tv-done"><div><h3>${r.done ? `${esc(mdK(r.done))}에 다녀왔어요` : '다녀왔으면 완료를 눌러 주세요'}</h3><div class="tv-sub">여행 목록에 완료로 남습니다.</div></div>
    <button class="tv-pill ${r.done ? 'on' : ''}" data-act="done">${r.done ? '완료 취소' : '완료'}</button></div>
  ${mOf(t) && r.done ? `<div class="card tv-done"><div><h3>산행 · ${esc(mOf(t))}</h3><div class="tv-sub">${r.hike === 'done' ? '명산100에 인증했어요.' : r.hike === 'skip' ? '날씨 등으로 산행은 못 했어요. 명산100에는 넣지 않습니다.' : '산에 올랐을 때만 명산100에 인증됩니다.'}</div></div>
    <div class="tv-hk"><button class="tv-pill ${r.hike === 'done' ? '' : 'on'}" data-act="hkdone">올랐어요</button><button class="tv-pill ${r.hike === 'skip' ? 'skip' : 'on'}" data-act="hkskip">못 했어요</button></div></div>` : ''}
  ${h && h.name ? `<div class="card"><div class="ch"><h3>등산 · ${esc(h.name)}</h3>${h.level ? `<span class="badge">${esc(h.level)}</span>` : ''}</div>
    ${h.course ? `<p class="tv-p">${esc(h.course)}</p>` : ''}
    <div class="kpis">${[[h.dist, '정상까지'], [h.up, '오르는 시간'], [h.total, '전체 시간']].filter(x => x[0]).map(([v, l]) => `<div class="kpi"><span>${l}</span><b class="tv-kv">${esc(v)}</b></div>`).join('')}</div>
    ${h.addr ? `<div class="tv-place"><b>들머리 · ${esc(h.start || '')}</b><span>${esc(h.addr)}</span>${links({ place: h.name + ' ' + (h.start || '들머리'), addr: h.addr, xy: h.xy })}</div>` : ''}
    ${h.memo ? `<div class="callout">${esc(h.memo)}</div>` : ''}</div>` : ''}
  ${days.length ? `<div class="sec">일정</div>
  ${days.length > 1 ? `<div class="seg tv-days">${days.map((d, i) => `<button data-day="${i}" aria-pressed="${i === di}">${esc(d.n)}</button>`).join('')}</div>` : ''}
  ${days.filter((_, i) => i === di).map(d => `<div class="card"><div class="ch"><h3>${esc(d.n)} · ${esc(d.w)}</h3><small>${won(sumDay(d.n))}원</small></div>
    ${d.sum ? `<p class="tv-p">${esc(d.sum)}</p>` : ''}
    ${d.items.map(it => `<div class="tv-it ${esc(it.kind)}"><time>${esc(it.t)}</time><div><b>${esc(it.place)}</b>
      <span>${esc(it.todo)}${it.dur ? ` · ${esc(it.dur)}` : ''}</span>${it.memo ? `<em>${esc(it.memo)}</em>` : ''}
      ${it.addr ? `<small>${esc(it.addr)}</small>${links(it)}` : ''}</div>${it.cost != null ? `<b class="num tv-c">${won(it.cost)}</b>` : '<span></span>'}</div>`).join('')}
  </div>`).join('')}` : ''}
  <div class="sec">경비</div>
  <div class="card">
    <div class="kv"><span>계획 경비 (2인)</span><b class="num">${won(planSum(t))}원</b></div>
    ${t.costNote ? `<div class="tv-sub">${esc(t.costNote)}</div>` : ''}
    <div class="field"><label for="tvAct">실제 쓴 돈</label><div class="tv-row"><input class="input num" id="tvAct" inputmode="numeric" placeholder="예: 215000" value="${r.actual ?? ''}"><button class="btn tv-save" data-act="actual">저장</button></div></div>
    <div class="tv-sub">${r.actual != null ? (r.actual > planSum(t) ? `계획보다 ${won(r.actual - planSum(t))}원 더 썼어요.` : r.actual < planSum(t) ? `계획보다 ${won(planSum(t) - r.actual)}원 아꼈어요.` : '계획과 똑같이 썼어요.') : '다녀와서 실제 금액을 넣으면 계획과 비교해 드려요.'}</div>
    ${settleBox(t, r)}
  </div>
  <div class="sec">사진</div>
  <div class="card"><div class="tv-photos">${(D.photos[t.id] || []).map(p => `<figure><img src="${p.data}" alt="여행 사진" data-zoom="${esc(p.id)}">${p.by === (user && user.uid) || api.demo ? `<button data-delph="${esc(p.id)}" aria-label="사진 지우기">✕</button>` : ''}</figure>`).join('') || '<div class="tv-sub">아직 사진이 없습니다. 첫 사진이 목록 카드 표지가 됩니다.</div>'}</div>
    <label class="btn ghost tv-upl">사진 올리기<input type="file" id="tvUpl" accept="image/*" multiple hidden></label><div class="tv-sub" id="tvPhMsg"></div></div>
  <div class="sec">한 줄 후기</div>
  <div class="card">${reviewsOf(t.id).map(v => `<div class="tv-rev"><b>${esc(v.name || '')}</b><p>${esc(v.text)}</p></div>`).join('') || '<div class="tv-sub">아직 후기가 없습니다.</div>'}
    <textarea class="input tv-ta" id="tvRev" maxlength="300" placeholder="편백숲 공기가 정말 좋았어요">${esc((D.reviews[t.id + '__' + (user && user.uid)] || {}).text || '')}</textarea>
    <button class="btn ghost" data-act="review">후기 저장</button></div>
  <p class="note">이동 시간은 추정치입니다. ‘네비’는 네이버 지도 앱이 있어야 열립니다.</p>`;
}
const links = it => { const nv = it.xy ? navUrl(it) : ''; return `<span class="tv-links">${nv ? `<a href="${nv}">네비</a>` : ''}<a href="${mapUrl(it)}" target="_blank" rel="noopener">네이버 지도</a></span>`; };
const reviewsOf = id => Object.values(D.reviews).filter(v => v.trip === id).sort((a, b) => String(a.at).localeCompare(String(b.at)));

function settleBox(t, r) {
  const s = r.settle || {}, on = !!s.on, month = t.start.slice(0, 7);
  const amt = r.actual;
  const state = !on ? '' : s.status === '반영' && s.excel
    ? `<span class="badge ok">반영 완료</span> ${ymK(s.month || month)} 고정비 · ${WHO[s.who] || ''} · ${won(s.amt)}원${s.excel && s.excel.amount !== s.amt ? '<br>금액이 바뀌어 다음 자동 반영 때 고쳐집니다.' : ''}`
    : `<span class="badge warn">반영 대기</span> PC 자동 반영 때 ${ymK(month)} 고정비로 들어갑니다.`;
  const off = !on && s.excel ? `<div class="tv-sub"><span class="badge warn">빼기 대기</span> 체크를 풀어서 다음 자동 반영 때 정산 고정비에서 빠집니다.</div>` : '';
  return `<div class="tv-settle">
    <label class="tv-check"><input type="checkbox" id="tvFix" ${on ? 'checked' : ''} ${amt == null && !on ? 'disabled' : ''}><span><b>월 고정비로 넣기</b><small>${amt == null && !on ? '실제 쓴 돈을 먼저 저장해 주세요.' : `${ymK(month)} 정산 고정비에 ${won(amt ?? s.amt)}원을 넣습니다. 반반 부담한 여행은 체크하지 마세요.`}</small></span></label>
    ${on ? `<div class="seg tv-who">${['ar', 'sj'].map(k => `<button data-who="${k}" aria-pressed="${s.who === k}">${WHO[k]}</button>`).join('')}</div>
      <div class="tv-sub">${s.who ? state : '입금처(누구 고정비로 넣을지)를 골라 주세요.'}</div>` : off}
  </div>`;
}

function mountainsView() {
  const md = mDates(), au = mAuto(), tot = D.base.length, n = md.filter(Boolean).length;
  const idx = D.base.map((_, i) => i);
  const done = idx.filter(i => md[i]).sort((a, b) => md[b].localeCompare(md[a])), left = idx.filter(i => !md[i]);
  const years = {}; done.forEach(i => { const y = md[i].slice(0, 4); years[y] = (years[y] || 0) + 1; });
  return `
  <button class="tv-back" data-go="list">← 여행 목록</button>
  <section class="hero tv-hero"><div class="eyebrow">블랙야크 명산100</div><div class="big num">${n}<small>/ ${tot}</small></div>
    <div class="bar"><i style="width:${tot ? n / tot * 100 : 0}%"></i></div>
    <div class="row"><span>${Object.keys(years).sort().map(y => `${y}년 ${years[y]}개`).join(' · ')}</span><b>남은 산 ${tot - n}개</b></div></section>
  <div class="seg">${[['all', '전체'], ['left', `남은 산 ${left.length}`], ['done', `인증 ${done.length}`]].map(([k, l]) => `<button data-mf="${k}" aria-pressed="${mFilter === k}">${l}</button>`).join('')}</div>
  ${mFilter !== 'done' ? `<div class="card"><h3>남은 산</h3>${left.map(i => `<div class="item"><span class="nm">${esc(D.base[i][0])}</span><span class="st"><button class="tv-pill" data-mdo="${i}">인증했어요</button></span></div>`).join('') || '<div class="empty">모두 인증했어요!</div>'}</div>` : ''}
  ${mFilter !== 'left' ? `<div class="card"><h3>인증한 산</h3>${done.map(i => { const a = !D.base[i][1] && !(D.m100['m' + i] || {}).date ? au[i] : null, mine = !D.base[i][1] && !a;
    return `<div class="item"><span class="nm">${esc(D.base[i][0])}</span><span class="st"><span class="badge ok">인증</span></span>
      <span class="meta">${esc(md[i].replace(/-/g, '.'))}${a ? ` · ${esc(a.title)}` : mine ? ` · <button class="tv-link" data-mundo="${i}">되돌리기</button>` : ''}</span></div>`; }).join('')}</div>` : ''}
  <p class="note">기준은 BAC 앱 목록입니다. 여행 계획에 명산이 적혀 있으면 그 여행을 완료할 때 자동으로 인증됩니다. 여행 없이 다녀온 산만 ‘인증했어요’를 눌러 주세요.</p>`;
}

// ---------- 동작 ----------
function bindAll() {
  const $ = s => host.querySelector(s), $$ = s => host.querySelectorAll(s);
  const go = v => { view = v; draw(); scrollTo(0, 0); };
  $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  $$('[data-trip]').forEach(b => b.onclick = () => go('trip:' + b.dataset.trip));
  $$('[data-mf]').forEach(b => b.onclick = () => { mFilter = b.dataset.mf; draw(true); });
  $$('[data-me]').forEach(b => b.onclick = () => api.set('users/' + user.uid, { name: b.dataset.me }).catch(fail));
  const login = $('#tvLogin');
  if (login) login.onclick = async () => {
    const e = $('#tvEmail').value.trim(), p = $('#tvPw').value; if (!e || !p) return;
    login.disabled = true; $('#tvErr').textContent = '확인 중…';
    try { await api.signIn(e, p); } catch (err) { $('#tvErr').textContent = '이메일 또는 비밀번호가 맞지 않습니다.'; login.disabled = false; }
  };
  $$('[data-mdo]').forEach(b => b.onclick = () => askDate(D.base[+b.dataset.mdo][0], d => api.set('m100/m' + b.dataset.mdo, { date: d }).catch(fail)));
  $$('[data-mundo]').forEach(b => b.onclick = () => api.del('m100/m' + b.dataset.mundo).catch(fail));
  if (!view.startsWith('trip:')) return;
  const id = view.slice(5), t = D.plans[id], path = 'recs/' + id;
  $$('[data-day]').forEach(b => b.onclick = () => { dayPick[id] = +b.dataset.day; draw(true); });
  const act = (a, f) => { const b = host.querySelector(`[data-act="${a}"]`); if (b) b.onclick = f; };
  act('done', () => api.merge(path, { done: rec(id).done ? null : today() }).catch(fail));
  act('hkdone', () => api.merge(path, { hike: rec(id).hike === 'done' ? null : 'done' }).catch(fail));
  act('hkskip', () => api.merge(path, { hike: rec(id).hike === 'skip' ? null : 'skip' }).catch(fail));
  act('actual', () => {
    const v = $('#tvAct').value.replace(/[^\d]/g, ''), nv = v ? Number(v) : null, s = rec(id).settle;
    const patch = { actual: nv };
    if (s && s.on) patch.settle = nv == null ? { on: false } : { amt: nv };
    api.merge(path, patch).then(() => toast('저장했습니다')).catch(fail);
  });
  const fix = $('#tvFix');
  if (fix) fix.onchange = () => {
    const r = rec(id);
    api.merge(path, { settle: fix.checked ? { on: true, amt: r.actual, month: t.start.slice(0, 7), status: '대기', by: myName() } : { on: false } }).catch(fail);
  };
  $$('[data-who]').forEach(b => b.onclick = () => api.merge(path, { settle: { who: b.dataset.who, status: '대기' } }).catch(fail));
  act('review', () => {
    const text = $('#tvRev').value.trim(), key = 'reviews/' + id + '__' + user.uid;
    (text ? api.set(key, { trip: id, uid: user.uid, name: myName(), text, at: new Date().toISOString() }) : api.del(key)).then(() => toast('후기를 저장했습니다')).catch(fail);
  });
  const up = $('#tvUpl');
  if (up) up.onchange = async () => {
    const files = [...up.files].slice(0, 6); if (!files.length) return;
    const msg = $('#tvPhMsg'); msg.textContent = '사진을 줄여서 올리는 중…';
    try { for (const f of files) await api.add('photos', { trip: id, data: await shrink(f), by: user.uid, name: myName(), at: new Date().toISOString() }); msg.textContent = ''; toast('사진을 올렸습니다'); }
    catch (e) { msg.textContent = '사진을 올리지 못했습니다.'; }
  };
  $$('[data-delph]').forEach(b => b.onclick = () => { if (confirmBox('이 사진을 지울까요?')) api.del('photos/' + b.dataset.delph).catch(fail); });
  $$('[data-zoom]').forEach(im => im.onclick = () => { const w = document.createElement('div'); w.className = 'tv-zoom'; w.innerHTML = `<img src="${im.src}" alt="">`; w.onclick = () => w.remove(); document.body.appendChild(w); });
}
// 문서 하나 1MB 제한 → 긴 변 1280px, 약 200KB 이하가 되도록 줄임
async function shrink(file) {
  const img = await createImageBitmap(file);
  for (const [side, q] of [[1280, .78], [1080, .7], [900, .62]]) {
    const k = Math.min(1, side / Math.max(img.width, img.height));
    const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const url = c.toDataURL('image/jpeg', q);
    if (url.length < 300000) return url;
  }
  throw new Error('too big');
}
function confirmBox(t) { try { return window.confirm(t); } catch (e) { return true; } }
function askDate(name, cb) {
  const w = document.createElement('div'); w.className = 'sheet-bg'; const sh = document.createElement('section'); sh.className = 'sheet';
  sh.innerHTML = `<h3>${esc(name)}</h3><div class="field"><label for="tvD">인증한 날짜</label><input class="input" type="date" id="tvD" value="${today()}"></div><div class="row2"><button class="btn ghost" id="tvC">취소</button><button class="btn" id="tvO">저장</button></div>`;
  const close = () => { w.remove(); sh.remove(); };
  document.body.append(w, sh); w.onclick = close; sh.querySelector('#tvC').onclick = close;
  sh.querySelector('#tvO').onclick = () => { const d = sh.querySelector('#tvD').value; if (d) cb(d); close(); };
}

// ---------- 여행 계획 엑셀 올리기 (xlsx_to_app.py 와 같은 규칙) ----------
export async function importPlanFiles(files, XLSX) {
  const out = [];
  for (const f of files) {
    const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
    if (f.name.toLowerCase().endsWith('.csv') || /명산100/.test(f.name)) { const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: '' }); await api.set('meta/m100', { list: rows.map(r => [String(r['산이름']).trim(), String(r['인증일'] || '').trim()]) }); out.push(`명산100 목록 ${rows.length}개`); continue; }
    const t = readTrip(wb, XLSX, f.name); await api.set('plans/' + t.id, t);
    out.push(`${t.title}: 일정 ${t.days.reduce((a, d) => a + d.items.length, 0)}개, 계획 경비 ${won(planSum(t))}원`);
  }
  return out;
}
function readTrip(wb, XLSX, fname) {
  const s = v => v == null ? '' : (v instanceof Date ? `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')} ${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}` : String(v).trim());
  const tstr = v => typeof v === 'number' ? (m => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`)(Math.round((v % 1) * 1440)) : v instanceof Date ? `${String(v.getHours()).padStart(2, '0')}:${String(v.getMinutes()).padStart(2, '0')}` : s(v);
  if (!wb.Sheets['앱정보']) throw new Error(fname + ': 앱정보 시트가 없습니다.');
  const rows = n => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, defval: null, raw: true });
  const info = {}; rows('앱정보').slice(1).forEach(r => { if (s(r[0])) info[s(r[0])] = typeof r[1] === 'number' && /시작|끝/.test(s(r[0])) ? serial(r[1]) : s(r[1]); });
  const sh = rows(wb.SheetNames[0]);
  const hi = sh.slice(0, 10).findIndex(r => r.map(s).includes('시간') && r.map(s).includes('장소'));
  if (hi < 0) throw new Error(fname + ': 일정표 머리글(시간·장소)을 찾지 못했습니다.');
  const H = sh[hi].map(s), col = (...ns) => H.findIndex(h => h && ns.some(n => h.startsWith(n)));
  const [cT, cP, cH, cE, cF, cG, cM, cA, cX] = [col('시간'), col('장소'), col('가는법'), col('소요'), col('일정'), col('비용'), col('비고', '메모'), col('주소'), col('좌표')];
  const days = [], costs = []; let cur = null;
  const st = new Date(info['시작'].slice(0, 10) + 'T00:00:00');
  for (const r of sh.slice(hi + 1)) {
    const a = s(r[0]); if (a.startsWith('합계')) break;
    if (a) { const n = days.length + 1, d = new Date(st); d.setDate(d.getDate() + n - 1);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cur = { d: iso, n: n + '일차', w: `${d.getMonth() + 1}월 ${d.getDate()}일 ${'일월화수목금토'[d.getDay()]}요일`, sum: info[n + '일차요약'] || '', items: [] }; days.push(cur); }
    const t = tstr(r[cT]), place = s(r[cP]); if (!cur || !t || !place) continue;
    const how = s(r[cH]), todo = s(r[cF]), cost = cG >= 0 && typeof r[cG] === 'number' ? r[cG] : null;
    const kind = place.includes('→') && how === '자가용' ? 'move' : todo.includes('식사') ? 'food' : /차박|기상/.test(todo) ? 'stay' : '';
    cur.items.push({ t, place, todo, dur: s(r[cE]), memo: cM >= 0 ? s(r[cM]) : '', addr: cA >= 0 ? s(r[cA]) : '', xy: cX >= 0 ? s(r[cX]) : '', kind, cost });
    if (cost != null) costs.push([cur.n, place, todo, cost]);
  }
  const stops = (info['경로'] || '').split(',').filter(x => x.trim()).map(p => { const [nm, lab, dy] = p.split('/').map(x => x.trim()); return [nm, lab || '', +dy || 1]; });
  const hk = Object.fromEntries([['name', '산이름'], ['course', '코스'], ['start', '들머리'], ['addr', '들머리주소'], ['xy', '들머리좌표'], ['dist', '정상거리'], ['up', '오르는시간'], ['total', '전체시간'], ['level', '난이도'], ['memo', '메모']].map(([k, n]) => [k, info['등산 ' + n] || '']));
  return { hike: hk.name ? hk : null, id: info['여행ID'], title: info['제목'], nights: info['기간'] || '', how: info['방식'] || '', start: info['시작'], end: info['끝'], dateText: info['날짜표시'] || '',
    stops, stay: stops.findIndex(x => x[0] === info['숙박지']), regions: (info['지역'] || '').split(',').map(x => x.trim()).filter(Boolean), m100: info['100대명산'] || '',
    days, costs, costNote: info['경비메모'] || '', src: fname, uploadedAt: new Date().toISOString() };
}
function serial(n) { const d = new Date(Math.round((n - 25569) * 86400000)); const p = x => String(x).padStart(2, '0'); return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`; }

// ---------- 앱에 연결 ----------
let started = false;
export function mount(el) {
  host = el;
  if (!started) { started = true; initStore().then(() => draw()).catch(e => { authState = 'in'; D.err = '여행 저장소에 연결하지 못했습니다: ' + e.message; draw(); }); }
  draw();
}
export function unmount() { host = null; }
export function isSignedIn() { return authState === 'in' && !(api && api.demo); }
export function signOut() { return api && api.signOut(); }
export function backToList() { view = 'list'; }
