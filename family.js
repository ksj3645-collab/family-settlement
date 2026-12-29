/* 가족노트 – 가족 로그인·저장소 공통 (여행·독서가 같이 씀)
 * Firebase 이메일 로그인 → users/<uid>.name 으로 누구인지 표시
 * 부모/아이 구분: Firestore 규칙에서 부모 이메일만 읽을 수 있는 roles/parent 문서를 읽어 봄
 *   읽히면 부모(정산·여행·독서), 거절되면 아이(여행·독서). 실제 권한은 규칙이 막고, 앱은 화면만 나눕니다.
 *   빨리 열기(2026-12-29): 이 기기에 지난번 로그인·역할·이름과 자료가 있으면 그것으로 먼저 화면을 띄우고,
 *   로그인 확인·역할 확인·새 자료 받기는 뒤에서 합니다. 실제 권한은 그대로 규칙이 막고, 확인 결과가 다르면 화면을 바꿉니다.
 *   성진 전용 '내 대시보드': 성진 이메일만 읽을 수 있는 roles/owner 문서가 읽히면 owner=true (2026-12-15) */
import { FIREBASE_CONFIG } from './travel-config.js';

export const PARENTS = ['김성진', '강아라'];
export const KIDS = ['김소화', '김대건'];

// Firestore 는 배열 안의 배열을 못 받으므로 {_a:[...]} 로 감싸 저장하고 읽을 때 되돌립니다.
const enc = v => Array.isArray(v) ? v.map(x => Array.isArray(x) ? { _a: enc(x) } : enc(x)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;
const dec = v => Array.isArray(v) ? v.map(dec) : v && typeof v === 'object' ? (Array.isArray(v._a) && Object.keys(v).length === 1 ? dec(v._a) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)]))) : v;

let ready = null;
const subs = new Set();
// state: loading | out | in ; role: parent | kid ; name: users/<uid>.name
export const fam = { api: null, user: null, state: 'loading', role: null, owner: false, name: '', demo: false };
const emit = () => subs.forEach(f => { try { f(fam); } catch (e) { console.error(e); } });
export function onFamily(f) { subs.add(f); if (fam.state !== 'loading') f(fam); return () => subs.delete(f); }
export const isParent = () => fam.role === 'parent';

export function initFamily() {
  if (ready) return ready;
  ready = FIREBASE_CONFIG ? initFirebase() : initDemo();
  return ready;
}

// ---------- 이 기기에 남겨 둔 지난번 자료(화면을 먼저 띄우는 용도) ----------
// IndexedDB 'family-saved' : 'uid|컬렉션' → [[문서ID, 내용], ...]. 로그아웃하면 모두 지움. 사진(photos)은 커서 넣지 않음
const NOSAVE = ['photos'];
let sdb = null;
const savedDb = () => sdb || (sdb = new Promise((res, rej) => { const r = indexedDB.open('family-saved', 1); r.onupgradeneeded = () => r.result.createObjectStore('rows'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }));
const savedOp = (mode, f) => savedDb().then(d => new Promise((res, rej) => { const q = f(d.transaction('rows', mode).objectStore('rows')); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); })).catch(() => null);
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } } };
const roleSaved = uid => { const role = ls.get('family.role.' + uid), name = ls.get('family.name.' + uid); return role && name ? { role, name, owner: role === 'parent' && ls.get('family.owner.' + uid) === '1' } : null; };
// Firebase 가 이 기기에 저장해 둔 로그인(없으면 null)
function lastUser() { try { const u = JSON.parse(localStorage.getItem(`firebase:authUser:${FIREBASE_CONFIG.apiKey}:[DEFAULT]`)); return u && u.uid ? { uid: u.uid, email: u.email } : null; } catch (e) { return null; } }

function initFirebase() {
  const fb = import('./vendor/firebase-13.4.0.js').then(F => {
    const app = F.initializeApp(FIREBASE_CONFIG);
    const auth = F.initializeAuth(app, { persistence: [F.browserLocalPersistence, F.indexedDBLocalPersistence] });
    return { F, auth, db: F.initializeFirestore(app, { localCache: F.persistentLocalCache() }) };
  });
  fam.api = {
    signIn: (e, p) => fb.then(({ F, auth }) => F.signInWithEmailAndPassword(auth, e, p)),
    signOut: () => fb.then(({ F, auth }) => F.signOut(auth)),
    merge: (path, data) => fb.then(({ F, db }) => F.setDoc(F.doc(db, path), enc(data), { merge: true })),
    set: (path, data) => fb.then(({ F, db }) => F.setDoc(F.doc(db, path), enc(data))),
    del: path => fb.then(({ F, db }) => F.deleteDoc(F.doc(db, path))),
    add: (col, data) => fb.then(({ F, db }) => F.addDoc(F.collection(db, col), enc(data))),
    // cb(rows): 남겨 둔 자료로 먼저 한 번, 실제 자료가 다르면 다시. onLive: 실제 자료가 처음 도착했을 때 한 번
    watch: (col, cb, onErr, onLive) => {
      const key = (fam.user ? fam.user.uid : '') + '|' + col, keep = !NOSAVE.includes(col);
      let un = null, dead = false, live = false, shown = null, dirty = true;
      if (keep) savedOp('readonly', s => s.get(key)).then(rows => { if (rows && !dead && !live) { shown = JSON.stringify(rows); cb(rows); } });
      fb.then(({ F, db }) => {
        if (dead) return;
        un = F.onSnapshot(F.collection(db, col), { includeMetadataChanges: true }, s => {
          const first = !live, changed = first || s.docChanges().length > 0; live = true;
          if (changed) dirty = true;
          else if (!dirty || s.metadata.fromCache) return;
          const rows = s.docs.map(d => [d.id, dec(d.data())]);
          if (changed && !(first && shown === JSON.stringify(rows))) cb(rows);
          if (first && onLive) onLive();
          if (keep && dirty && !s.metadata.fromCache) { dirty = false; savedOp('readwrite', x => x.put(rows, key)); }
        }, e => { live = true; if (e.code === 'permission-denied') savedOp('readwrite', x => x.delete(key)); onErr(e); });
      }).catch(e => { if (!dead) onErr(e); });
      return () => { dead = true; if (un) un(); };
    }
  };

  // 지난번 로그인으로 먼저 화면 띄우기
  const last = lastUser(), lastRole = last && roleSaved(last.uid);
  if (lastRole) { fam.user = last; Object.assign(fam, lastRole); fam.state = 'in'; }

  const started = fb.then(({ F, auth, db }) => {
    let unUser = null;
    F.onAuthStateChanged(auth, async u => {
      if (unUser) { unUser(); unUser = null; }
      if (!u) { Object.assign(fam, { user: null, state: 'out', role: null, owner: false, name: '' }); savedOp('readwrite', s => s.clear()); return emit(); }
      const old = roleSaved(u.uid);
      fam.user = u;
      if (old) { Object.assign(fam, old); fam.state = 'in'; emit(); }
      else { fam.name = ''; fam.role = null; fam.owner = false; fam.state = 'loading'; }
      // 부모·성진만 읽을 수 있는 문서(없어도 됨)를 읽어 보고 역할을 정함. 확인할 수 없으면(오프라인) 지난번 값을 씀
      const can = path => F.getDoc(F.doc(db, path)).then(() => true, e => e.code === 'permission-denied' ? false : null);
      let roleOk = !!old, nameOk = !!old;
      const done = () => { if (roleOk && nameOk) { fam.state = 'in'; emit(); } };
      unUser = F.onSnapshot(F.doc(db, 'users/' + u.uid), s => {
        if (!s.exists() && s.metadata.fromCache && fam.name) return; // 오프라인이라 아직 모름
        fam.name = (s.data() || {}).name || ''; ls.set('family.name.' + u.uid, fam.name); nameOk = true; done();
      }, () => { nameOk = true; done(); });
      const [p, o] = await Promise.all([can('roles/parent'), can('roles/owner')]);
      if (auth.currentUser !== u) return; // 그새 로그아웃
      fam.role = p === null ? (ls.get('family.role.' + u.uid) || 'kid') : p ? 'parent' : 'kid';
      fam.owner = fam.role === 'parent' && (o === null ? ls.get('family.owner.' + u.uid) === '1' : o);
      ls.set('family.role.' + u.uid, fam.role); ls.set('family.owner.' + u.uid, fam.owner ? '1' : '0');
      roleOk = true; done();
    });
  });
  return lastRole ? Promise.resolve() : started;
}

// 미리보기: 설정이 없으면 이 화면 안에서만 동작(저장 안 됨). ?role=kid 아이 화면, ?role=wife 아라 화면(대시보드 없음)
function initDemo() {
  const q = new URLSearchParams(location.search);
  fam.demo = true; fam.user = { uid: 'demo', email: 'demo' }; fam.state = 'in';
  fam.role = q.get('role') === 'kid' ? 'kid' : 'parent';
  fam.owner = !q.get('role');
  fam.name = fam.role === 'kid' ? '김소화' : q.get('role') === 'wife' ? '강아라' : '김성진';
  const mem = {};
  const subsOf = {};
  const fire = c => (subsOf[c] || []).forEach(cb => cb(Object.entries(mem[c] || {})));
  const put = (path, data, merge) => { const [c, id] = path.split('/'); mem[c] = mem[c] || {}; mem[c][id] = merge ? { ...(mem[c][id] || {}), ...data } : data; fire(c); };
  fam.api = {
    demo: true, mem,
    signIn: async () => { }, signOut: async () => { },
    merge: async (p, d) => put(p, d, true), set: async (p, d) => put(p, d, false),
    del: async p => { const [c, id] = p.split('/'); if (mem[c]) delete mem[c][id]; fire(c); },
    add: async (c, d) => put(c + '/a' + Date.now() + Math.random().toString(36).slice(2, 6), d, false),
    watch: (c, cb, onErr, onLive) => { (subsOf[c] = subsOf[c] || []).push(cb); cb(Object.entries(mem[c] || {})); if (onLive) onLive(); return () => { subsOf[c] = subsOf[c].filter(x => x !== cb); }; }
  };
  setTimeout(emit, 0);
  return Promise.resolve();
}
