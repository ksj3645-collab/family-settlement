// 대리운전 웹 입력(drive.js) ↔ 정산 엑셀 DATA·지급기록 연동 (PC 전용, drive-sync.ps1 이 부름) – 2026-12-16
//   node drive-sync.js mirror            : 엑셀 DATA·지급기록 값을 Firestore 에 올림(반영된 칸만 맞춤, 웹에서 '반영 대기'인 칸은 건드리지 않음)
//   node drive-sync.js plan <plan.json>  : 웹에서 입력·삭제해 '반영 대기'인 것을 엑셀에 적을 할 일로 저장
//   node drive-sync.js commit <done.json>: 엑셀에 적은 결과를 Firestore 에 '반영'으로 기록(그사이 웹에서 또 고친 건 그대로 대기)
//   node drive-sync.js --dry <xlsx>      : 엑셀에서 읽은 값만 출력(확인용)
// 서비스 계정 키(JSON)는 환경변수 FIREBASE_SA 로 받습니다(여행비·대시보드 연동과 같은 키). 금액은 GitHub 에 올리지 않습니다.
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const TOOLS = __dirname;
const AUTO = path.join(TOOLS, '..', '..', 'auto-sync');
const FROM = '2026-10-01';            // 새 배분방식 적용월부터 올림
const AHEAD_DAYS = 62;                // 오늘부터 두 달 뒤까지(예상 입력)
const NUMS = ['point', 'cash', 'account', 'charge', 'toll', 'supplies', 'other'];
const COL = { point: 3, cash: 4, account: 5, charge: 6, toll: 7, supplies: 8, other: 9, kind: 17 }; // DATA 0-based 열(D~J, R)

function loadXLSX() {
  for (const p of [path.join(AUTO, 'lib', 'xlsx.full.min.js'), 'xlsx']) { try { return require(p); } catch (e) { } }
  throw new Error('xlsx 라이브러리를 찾을 수 없습니다 (auto-sync\\lib).');
}
const serialToYMD = n => new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
const pad = n => String(n).padStart(2, '0');
const localYMD = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());

// ---------- 엑셀 읽기 ----------
function readExcel(XLSX, wb) {
  const ds = wb.Sheets['DATA'];
  if (!ds) throw new Error("'DATA' 시트가 없습니다.");
  const until = localYMD(new Date(Date.now() + AHEAD_DAYS * 86400000));
  const cell = (ws, r, c) => { const x = ws[XLSX.utils.encode_cell({ r, c })]; return x ? x.v : null; };
  const n = v => typeof v === 'number' && isFinite(v) ? Math.round(v) : (v === null || v === undefined || v === '' ? null : (isFinite(Number(v)) ? Math.round(Number(v)) : null));
  const days = {};
  for (let r = 1; r < 1999; r++) {
    const a = cell(ds, r, 0); if (typeof a !== 'number') continue;
    const d = serialToYMD(a); if (d < FROM || d > until) continue;
    const o = { date: d, kind: String(cell(ds, r, COL.kind) || '').trim() || null };
    NUMS.forEach(k => { o[k] = n(cell(ds, r, COL[k])); });
    days[d] = o;
  }
  const ps = wb.Sheets['지급기록'];
  const pays = {};
  if (ps) for (let r = 5; r < 1005; r++) {
    const a = cell(ps, r, 0), b = cell(ps, r, 1);
    if (typeof a !== 'number' || typeof b !== 'number') continue;
    pays[r + 1] = { paid: serialToYMD(a), month: serialToYMD(b), ar: n(cell(ps, r, 2)) || 0, sj: n(cell(ps, r, 3)) || 0, memo: String(cell(ps, r, 4) || '').trim(), row: r + 1 };
  }
  return { days, pays };
}
async function readWorkbook(XLSX, file) {
  const tmp = path.join(os.tmpdir(), 'drive-sync-' + process.pid + '.xlsx');
  for (let i = 0; i < 6; i++) {
    try { fs.copyFileSync(file, tmp); break; }
    catch (e) { if (i === 5) throw new Error('엑셀 파일을 읽을 수 없습니다: ' + e.message); await new Promise(r => setTimeout(r, 5000)); }
  }
  try { return XLSX.read(fs.readFileSync(tmp), { type: 'buffer' }); } finally { try { fs.unlinkSync(tmp); } catch (e) { } }
}

// ---------- Firestore REST ----------
const enc = v => v == null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
const dec = f => f == null ? null : 'nullValue' in f ? null : 'integerValue' in f ? Number(f.integerValue) : 'doubleValue' in f ? f.doubleValue : 'stringValue' in f ? f.stringValue
  : 'booleanValue' in f ? f.booleanValue : 'arrayValue' in f ? (f.arrayValue.values || []).map(dec) : 'mapValue' in f ? Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, x]) => [k, dec(x)])) : null;
async function token(sa) {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const body = b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000 });
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(sa.private_key).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + body + '.' + sig });
  if (!res.ok) throw new Error('토큰 발급 실패 ' + res.status);
  return (await res.json()).access_token;
}
function store(sa, tok) {
  const base = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/`;
  const H = { authorization: 'Bearer ' + tok, 'content-type': 'application/json' };
  return {
    async list(col) {
      const out = {}; let pt = '';
      do {
        const res = await fetch(base + col + '?pageSize=300' + (pt ? '&pageToken=' + encodeURIComponent(pt) : ''), { headers: H });
        if (!res.ok) throw new Error(col + ' 읽기 실패 ' + res.status);
        const j = await res.json();
        (j.documents || []).forEach(d => { out[d.name.split('/').pop()] = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, dec(v)])); });
        pt = j.nextPageToken || '';
      } while (pt);
      return out;
    },
    async put(docPath, data) {
      const res = await fetch(base + docPath, { method: 'PATCH', headers: H, body: JSON.stringify({ fields: enc(data).mapValue.fields }) });
      if (!res.ok) throw new Error(docPath + ' 쓰기 실패 ' + res.status);
    },
    async del(docPath) {
      const res = await fetch(base + docPath, { method: 'DELETE', headers: H });
      if (!res.ok && res.status !== 404) throw new Error(docPath + ' 삭제 실패 ' + res.status);
    }
  };
}

// ---------- 비교 ----------
const nz = v => v == null ? 0 : v;
const sameDay = (a, b) => ['point', 'cash', 'account', 'supplies', 'other'].every(k => nz(a[k]) === nz(b[k])) && ['charge', 'toll'].every(k => (a[k] ?? null) === (b[k] ?? null)) && (a.kind || null) === (b.kind || null);
const emptyDay = o => NUMS.every(k => !o[k]);
const samePay = (a, b) => a.paid === b.paid && (a.month || '').slice(0, 7) === (b.month || '').slice(0, 7) && nz(a.ar) === nz(b.ar) && nz(a.sj) === nz(b.sj) && (a.memo || '') === (b.memo || '');

async function mirror(db, xl) {
  const now = new Date().toISOString();
  const fsDays = await db.list('drive'), fsPays = await db.list('drivepay');
  let n = 0;
  for (const [d, o] of Object.entries(xl.days)) {
    const id = 'd-' + d, cur = fsDays[id];
    if (cur) continue;                                     // 웹이 원본(2026-12-16 결정): 웹에 있는 날은 엑셀 값으로 덮지 않음
    if (!cur && emptyDay(o)) continue;                     // 빈 날은 만들지 않음
    await db.put('drive/' + id, Object.assign({}, o, { st: '반영', by: 'excel', at: now })); n++;
  }
  const byRow = {};
  Object.entries(fsPays).forEach(([id, p]) => { if (p.row) byRow[p.row] = [id, p]; });
  // 엑셀에 적은 뒤 웹 기록만 실패한 송금(대기·행 없음)은 같은 내용의 엑셀 행과 짝지어 '반영'으로 바꿈 → 다음 차례에 또 적는 중복 방지
  const orphans = Object.entries(fsPays).filter(([, p]) => p.st === '대기' && !p.row);
  for (const [row, p] of Object.entries(xl.pays)) {
    if (!byRow[row]) {
      const k = orphans.findIndex(([, q]) => samePay(q, p));
      if (k >= 0) { const [id, q] = orphans.splice(k, 1)[0]; await db.put('drivepay/' + id, Object.assign({}, q, { st: '반영', row: Number(row), syncedAt: now })); byRow[row] = [id, Object.assign({}, q, { st: '반영' })]; n++; continue; }
    }
    const hit = byRow[row];
    if (hit && hit[1].st !== '반영') continue;
    if (hit && samePay(hit[1], p)) continue;
    await db.put('drivepay/' + (hit ? hit[0] : 'x' + row), Object.assign({}, p, { st: '반영', by: 'excel', at: now })); n++;
  }
  for (const [row, [id, p]] of Object.entries(byRow)) {
    if (p.st === '반영' && !xl.pays[row]) { await db.del('drivepay/' + id); n++; }
  }
  return n;
}

async function plan(db) {
  const acts = [];
  const fsDays = await db.list('drive'), fsPays = await db.list('drivepay');
  Object.entries(fsDays).forEach(([id, d]) => {
    if (d.st !== '대기' || !d.date) return;
    const a = { type: 'day', id, at: d.at || '', date: d.date, kind: d.kind || '실적' };
    ['point', 'cash', 'account', 'supplies', 'other'].forEach(k => { a[k] = nz(d[k]); });
    ['charge', 'toll'].forEach(k => { if (k in d) { a['has_' + k] = true; a[k] = d[k]; } });
    acts.push(a);
  });
  Object.entries(fsPays).forEach(([id, p]) => {
    if (p.st === '대기') acts.push({ type: 'pay-add', id, at: p.at || '', paid: p.paid, month: (p.month || '').slice(0, 7) + '-01', ar: nz(p.ar), sj: nz(p.sj), memo: p.memo || '' });
    else if (p.st === '삭제대기' && p.row) acts.push({ type: 'pay-del', id, at: p.at || '', row: p.row, paid: p.paid });
  });
  acts.sort((a, b) => (a.date || a.paid || '').localeCompare(b.date || b.paid || ''));
  return acts;
}

async function commit(db, done) {
  const fsDays = await db.list('drive'), fsPays = await db.list('drivepay');
  const now = new Date().toISOString();
  for (const a of done) {
    if (a.type === 'day') {
      const cur = fsDays[a.id]; if (!cur || (cur.at || '') !== a.at) { console.log('그사이 웹에서 고침, 다음에 반영: ' + a.date); continue; }
      await db.put('drive/' + a.id, Object.assign({}, cur, { st: '반영', syncedAt: now })); console.log('반영: ' + a.date);
    } else if (a.type === 'pay-add') {
      const cur = fsPays[a.id]; if (!cur) continue;
      await db.put('drivepay/' + a.id, Object.assign({}, cur, { st: '반영', row: a.row, syncedAt: now })); console.log('송금 반영: ' + a.paid + ' (' + a.row + '행)');
    } else if (a.type === 'pay-del') {
      await db.del('drivepay/' + a.id); console.log('송금 삭제: ' + a.paid);
    }
  }
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  const XLSX = loadXLSX();
  if (cmd === '--dry') { console.log(JSON.stringify(readExcel(XLSX, XLSX.read(fs.readFileSync(arg), { type: 'buffer' })), null, 1)); return; }
  const sa = JSON.parse(process.env.FIREBASE_SA || 'null');
  if (!sa) throw new Error('FIREBASE_SA 가 없습니다.');
  const db = store(sa, await token(sa));
  if (cmd === 'mirror') {
    const cfg = JSON.parse(fs.readFileSync(path.join(AUTO, 'config.json'), 'utf8'));
    const n = await mirror(db, readExcel(XLSX, await readWorkbook(XLSX, cfg.excelPath)));
    if (n) console.log('엑셀 → 웹 ' + n + '건');
  } else if (cmd === 'plan') {
    const acts = await plan(db);
    fs.writeFileSync(arg, JSON.stringify(acts), 'utf8');
    console.log('할 일 ' + acts.length + '건');
  } else if (cmd === 'commit') {
    const raw = fs.readFileSync(arg, 'utf8').replace(/^﻿/, '');
    const done = JSON.parse(raw); await commit(db, Array.isArray(done) ? done : [done]);
  } else throw new Error('사용법: node drive-sync.js mirror | plan <파일> | commit <파일> | --dry <xlsx>');
}
main().catch(e => { console.error(e.message); process.exit(1); });
