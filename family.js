/* 가족노트 – 가족 로그인·저장소 공통 (여행·독서가 같이 씀)
 * Firebase 이메일 로그인 → users/<uid>.name 으로 누구인지 표시
 * 부모/아이 구분: Firestore 규칙에서 부모 이메일만 읽을 수 있는 roles/parent 문서를 읽어 봄
 *   읽히면 부모(정산·여행·독서), 거절되면 아이(여행·독서). 실제 권한은 규칙이 막고, 앱은 화면만 나눕니다.
 *   성진 전용 '내 대시보드': 성진 이메일만 읽을 수 있는 roles/owner 문서가 읽히면 owner=true (2026-12-15) */
import { FIREBASE_CONFIG } from './travel-config.js';

const FB = 'https://www.gstatic.com/firebasejs/13.4.0/';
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

async function initFirebase() {
  const [{ initializeApp }, A, F] = await Promise.all([import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js')]);
  const app = initializeApp(FIREBASE_CONFIG);
  const auth = A.getAuth(app);
  await A.setPersistence(auth, A.browserLocalPersistence).catch(() => { });
  const db = F.initializeFirestore(app, { localCache: F.persistentLocalCache() });
  let errCb = () => { };
  fam.api = {
    signIn: (e, p) => A.signInWithEmailAndPassword(auth, e, p),
    signOut: () => A.signOut(auth),
    merge: (path, data) => F.setDoc(F.doc(db, path), enc(data), { merge: true }),
    set: (path, data) => F.setDoc(F.doc(db, path), enc(data)),
    del: path => F.deleteDoc(F.doc(db, path)),
    add: (col, data) => F.addDoc(F.collection(db, col), enc(data)),
    removeField: (path, field) => F.updateDoc(F.doc(db, path), { [field]: F.deleteField() }),
    watch: (col, cb, onErr) => F.onSnapshot(F.collection(db, col), s => cb(s.docs.map(d => [d.id, dec(d.data())])), e => (onErr || errCb)(e)),
    onError: f => { errCb = f; }
  };
  let unUser = null;
  A.onAuthStateChanged(auth, async u => {
    if (unUser) { unUser(); unUser = null; }
    fam.user = u; fam.name = ''; fam.role = null; fam.owner = false;
    if (!u) { fam.state = 'out'; return emit(); }
    // 부모만 읽을 수 있는 문서(없어도 됨)를 읽어 보고 역할을 정함. 오프라인이면 지난번 값을 씀
    const key = 'family.role.' + u.uid;
    try { await F.getDoc(F.doc(db, 'roles/parent')); fam.role = 'parent'; }
    catch (e) { fam.role = e.code === 'permission-denied' ? 'kid' : (localStorage.getItem(key) || 'kid'); }
    try { localStorage.setItem(key, fam.role); } catch (e) { }
    if (fam.role === 'parent') {
      const ok = 'family.owner.' + u.uid;
      try { await F.getDoc(F.doc(db, 'roles/owner')); fam.owner = true; }
      catch (e) { fam.owner = e.code === 'permission-denied' ? false : localStorage.getItem(ok) === '1'; }
      try { localStorage.setItem(ok, fam.owner ? '1' : '0'); } catch (e) { }
    }
    fam.state = 'in';
    unUser = F.onSnapshot(F.doc(db, 'users/' + u.uid), s => { fam.name = (s.data() || {}).name || ''; emit(); }, () => emit());
  });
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
    removeField: async (p, f) => { const [c, id] = p.split('/'); if (mem[c] && mem[c][id]) delete mem[c][id][f]; fire(c); },
    watch: (c, cb) => { (subsOf[c] = subsOf[c] || []).push(cb); cb(Object.entries(mem[c] || {})); return () => { subsOf[c] = subsOf[c].filter(x => x !== cb); }; },
    onError: () => { }
  };
  setTimeout(emit, 0);
  return Promise.resolve();
}
