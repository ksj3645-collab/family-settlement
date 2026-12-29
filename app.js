/* 가족노트 – 앱 뼈대: 가족 로그인, 위쪽 메뉴, 화면 전환, 아래에서 올라오는 창
 * 각 화면은 dash.js(Monthly)·drive.js(입력)·settle.js(대리운전 정산)·travel.js(여행)·books.js(독서)가 그립니다. */
(function () {
  'use strict';
  const SECTION_KEY = 'family.section';
  const $ = (s, el) => (el || document).querySelector(s);
  const main = $('#main');
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { } }
  };
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let section = store.get(SECTION_KEY) || 'settle';
  document.documentElement.dataset.skin = new URLSearchParams(location.search).get('skin') || store.get('settle.skin') || 'sky';
  // 예전 정산(가족 비밀번호·GitHub 토큰 방식, 2026-12-17 중단)이 기기에 남긴 값 지우기
  ['settle.pw', 'settle.env', 'settle.gh', 'settle.view'].forEach(store.del);

  // 화면 파일은 처음 열 때 한 번만 불러옴
  const mods = {};
  const LOAD = { dash: () => import('./dash.js'), drive: () => import('./drive.js'), settle: () => import('./settle.js'), travel: () => import('./travel.js'), books: () => import('./books.js') };
  const loadSection = k => LOAD[k]().then(m => (mods[k] = m));

  // 가족 로그인(family.js) → 성진: 전부 / 부모: 정산·여행·독서 / 아이: 여행·독서
  let famMod = null, famState = null, famKey = '';
  const signedIn = () => famState && famState.state === 'in' && famState.name;
  const SECTIONS = [['dash', 'Monthly'], ['drive', '입력'], ['settle', '대리운전 정산'], ['travel', '여행'], ['books', '독서']];
  const TITLES = { settle: '대리운전 정산', dash: '월 운용', drive: '대리운전 입력', travel: '우리 가족 여행', books: '우리집 책장' };
  const allowed = () => famState && famState.role === 'parent' ? (famState.owner ? ['dash', 'drive', 'settle', 'travel', 'books'] : ['settle', 'travel', 'books']) : ['travel', 'books'];
  function renderSections() {
    const el = $('#sections');
    el.hidden = !signedIn();
    el.innerHTML = SECTIONS.filter(([k]) => allowed().includes(k)).map(([k, t]) => `<button data-sec="${k}" aria-pressed="${section === k}">${k === 'settle' && allowed().length > 3 ? '대리운전' : t}</button>`).join('');
    el.querySelectorAll('[data-sec]').forEach(b => b.onclick = () => {
      if (section === b.dataset.sec) { // 같은 메뉴를 다시 누르면 그 메뉴의 첫 화면으로
        if (section === 'travel' && mods.travel) { mods.travel.backToList(); render(); }
        if (section === 'books' && mods.books) { mods.books.backToTop(); render(); }
        return;
      }
      section = b.dataset.sec; store.set(SECTION_KEY, section);
      if (updated) return location.reload(); // 새 버전이 받아져 있으면 이때 바꿔 끼움
      render(); window.scrollTo({ top: 0 });
    });
    $('.brand h1').textContent = TITLES[section] || '가족노트';
  }

  function render() {
    if (!signedIn()) return;
    if (!allowed().includes(section)) section = allowed()[0];
    renderSections();
    Object.keys(mods).forEach(k => { if (k !== section) mods[k].unmount(); });
    main.innerHTML = '<div class="empty">여는 중입니다…</div>';
    const sec = section;
    loadSection(sec).then(m => { if (section === sec && signedIn()) m.mount(main); }).catch(e => { main.innerHTML = `<div class="empty">메뉴를 열지 못했습니다. 인터넷 연결을 확인하세요.<br>${esc(e.message)}</div>`; });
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

  function toast(t) {
    let el = $('#toast');
    if (!el) { el = document.createElement('div'); el.id = 'toast'; el.style.cssText = 'position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom));transform:translateX(-50%);background:var(--text);color:var(--bg);padding:10px 16px;border-radius:20px;font-size:13.5px;z-index:20;transition:opacity .3s'; document.body.appendChild(el); }
    el.textContent = t; el.style.opacity = 1; clearTimeout(el._t); el._t = setTimeout(() => el.style.opacity = 0, 1800);
  }

  // ---------- 메뉴 ----------
  let installEvt = null;
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
  $('#btnRefresh').onclick = () => location.reload(); // 자료는 Firestore 에서 실시간으로 받음
  $('#btnMenu').onclick = () => {
    const sh = openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div><h3>메뉴</h3>
      <div class="menu-list" style="margin-top:10px">
        <button data-act="install">홈 화면에 설치하기</button>
        ${famState && famState.role === 'parent' ? `<button data-act="plan">여행 계획 올리기 (엑셀)</button>` : ''}
        ${signedIn() ? `<button data-act="logout">가족 로그아웃 (${esc(famState.name)})</button>` : ''}
      </div>`);
    const on = (a, f) => { const b = sh.querySelector(`[data-act=${a}]`); if (b) b.onclick = f; };
    on('install', installSheet); on('plan', planSheet);
    on('logout', async () => { closeSheet(); await famMod.fam.api.signOut(); toast('로그아웃했습니다'); });
  };

  // 여행 계획 엑셀(앱정보 시트)·명산100 CSV를 읽어 여행 저장소에 올림
  function planSheet() {
    const sh = openSheet(`<button class="close" data-close aria-label="닫기">✕</button><div class="grab"></div><h3>여행 계획 올리기</h3>
      <p class="note" style="margin:6px 0 0">'앱정보' 시트가 있는 여행계획 엑셀을 고르세요. 같은 여행ID는 새 파일로 바뀝니다. BAC 명산100 현황 CSV도 올릴 수 있습니다.</p>
      <div class="field"><input class="input" type="file" id="pf" accept=".xlsx,.csv" multiple></div>
      <div class="err" id="perr"></div><div class="log" id="plog" hidden></div>`);
    sh.querySelector('#pf').onchange = async e => {
      const files = [...e.target.files]; if (!files.length) return;
      const log = sh.querySelector('#plog'); log.hidden = false; log.textContent = '읽는 중…'; sh.querySelector('#perr').textContent = '';
      try {
        await loadScript('vendor/xlsx.full.min.js');
        const m = await loadSection('travel');
        if (!m.isSignedIn()) throw new Error('여행 메뉴에 먼저 로그인해 주세요.');
        log.textContent = (await m.importPlanFiles(files, window.XLSX)).join('\n') + '\n올렸습니다.';
      } catch (err) { log.hidden = true; sh.querySelector('#perr').textContent = err.message; }
    };
  }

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
  function loadScript(src) { return new Promise((res, rej) => { if (window.XLSX) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('엑셀 읽기 도구를 불러오지 못했습니다.')); document.head.appendChild(s); }); }

  // ---------- 시작 ----------
  // 새 버전(sw.js 의 VERSION)이 받아지면: 막 연 참이고 입력 중이 아니면 바로, 아니면 다음 메뉴 전환 때 새 화면으로
  let updated = false;
  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    const had = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!had || updated) return; updated = true;
      const busy = document.querySelector('.sheet:not([hidden]), .bk-cel') || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName);
      if (performance.now() < 10000 && !busy) location.reload();
    });
    navigator.serviceWorker.register('sw.js').catch(() => { });
  }
  boot();

  // ---------- 가족 로그인 ----------
  function boot() {
    main.innerHTML = '<div class="empty">가족노트를 여는 중입니다…</div>';
    $('.brand h1').textContent = TITLES[section] || '가족노트';
    if (LOAD[section]) LOAD[section]().catch(() => { }); // 지난번에 보던 화면 파일을 로그인 확인과 동시에 받아 둠
    import('./family.js').then(m => m.initFamily().then(() => (famMod = m))).then(m => m.onFamily(f => {
      famState = f;
      const k = [f.state, f.user && f.user.uid, f.name, f.role, f.owner].join('|');
      if (k === famKey) return; famKey = k;
      if (f.state === 'out') return famLogin();
      if (f.state === 'in' && !f.name) return pickName();
      render();
    })).catch(e => { main.innerHTML = `<div class="lock"><h2>연결하지 못했습니다</h2><p>인터넷 연결을 확인하고 다시 열어 주세요.<br>${esc(e.message)}</p><button class="btn" onclick="location.reload()">다시 시도</button></div>`; });
  }
  function famLogin() {
    Object.values(mods).forEach(m => m.unmount());
    renderSections();
    $('.brand h1').textContent = '가족노트';
    main.innerHTML = `<div class="lock"><h2>가족 로그인</h2><p>가족 계정으로 로그인해 주세요. 한 번 하면 이 기기에서 계속 유지됩니다.</p>
      <input class="input" id="fEmail" type="email" autocomplete="username" placeholder="이메일">
      <input class="input" id="fPw" type="password" autocomplete="current-password" placeholder="비밀번호" enterkeyhint="go">
      <div class="err" id="fErr"></div><button class="btn" id="fGo">로그인</button></div>`;
    const go = async () => {
      const e = $('#fEmail').value.trim(), p = $('#fPw').value; if (!e || !p) return;
      $('#fGo').disabled = true; $('#fErr').textContent = '확인 중…';
      try { await famMod.fam.api.signIn(e, p); }
      catch (x) { $('#fErr').textContent = /invalid|wrong|user-not-found/.test(x.code || '') ? '이메일이나 비밀번호가 맞지 않습니다.' : '로그인하지 못했습니다: ' + (x.code || x.message); $('#fGo').disabled = false; }
    };
    $('#fGo').onclick = go; $('#fPw').onkeydown = e => { if (e.key === 'Enter') go(); };
  }
  function pickName() {
    renderSections();
    const names = famState.role === 'parent' ? famMod.PARENTS : famMod.KIDS;
    main.innerHTML = `<div class="lock"><h2>누구세요?</h2><p>기록에 표시할 이름을 한 번만 골라 주세요.</p><div class="row2">${names.map(n => `<button class="btn" data-me="${n}">${n}</button>`).join('')}</div></div>`;
    main.querySelectorAll('[data-me]').forEach(b => b.onclick = () => famMod.fam.api.merge('users/' + famState.user.uid, { name: b.dataset.me }).catch(e => toast('저장하지 못했습니다: ' + (e.code || e.message))));
  }
})();

// 휴대폰 키보드가 아래에서 올라오는 입력 창(.sheet)을 가리지 않게: 키보드 높이만큼 창을 올리고, 누른 칸을 보이는 곳으로 스크롤
(function () {
  const vv = window.visualViewport; if (!vv) return;
  const root = document.documentElement;
  const fit = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    root.style.setProperty('--kb', kb + 'px');
    root.style.setProperty('--vvh', vv.height + 'px');
  };
  vv.addEventListener('resize', fit); vv.addEventListener('scroll', fit); fit();
  document.addEventListener('focusin', e => {
    const t = e.target;
    if (!t.matches || !t.matches('input:not([type=checkbox]):not([type=file]), textarea, select') || !t.closest('.sheet')) return;
    setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
  });
})();
