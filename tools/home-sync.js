// 수입지출정산 엑셀(새 파일) → Firestore (PC 전용) – 2026-12-17
//   settle/data : 대리운전 정산(부모 두 사람 읽기)   owner/house : 가계 대시보드(성진만 읽기)
//   node home-sync.js              : auto-sync\config.json 의 excelPath 를 읽어 바뀐 것만 올림
//   node home-sync.js --force      : 바뀐 게 없어도 올림
//   node home-sync.js --dry <xlsx> : 올리지 않고 읽은 값 요약만 출력(확인용)
// 서비스 계정 키(JSON)는 환경변수 FIREBASE_SA 로 받습니다(여행비·대리입력 연동과 같은 키). 금액은 GitHub 에 올리지 않습니다.
// 종료 코드: 0 올림, 3 변경 없음, 1 오류 (watch.ps1 알림용)
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { extractSettle, extractHouse } = require('./home-extract.js');

const TOOLS = __dirname;
const AUTO = path.join(TOOLS, '..', '..', 'auto-sync');
const STATE = path.join(AUTO, 'state-home.json');
const LOG = path.join(AUTO, 'sync.log');
const log = m => { const line = new Date().toLocaleString('ko-KR') + '  [앱 반영] ' + m; console.log(line); try { fs.appendFileSync(LOG, line + os.EOL, 'utf8'); } catch (e) { } };

function loadXLSX() {
  for (const p of [path.join(AUTO, 'lib', 'xlsx.full.min.js'), path.join(TOOLS, '..', 'vendor', 'xlsx.full.min.js'), 'xlsx']) { try { return require(p); } catch (e) { } }
  throw new Error('xlsx 라이브러리를 찾을 수 없습니다 (auto-sync\\lib).');
}
async function readWorkbook(XLSX, file) {
  const tmp = path.join(os.tmpdir(), 'home-sync-' + process.pid + '.xlsx');
  for (let i = 0; i < 6; i++) {
    try { fs.copyFileSync(file, tmp); break; }
    catch (e) { if (i === 5) throw new Error('엑셀 파일을 읽을 수 없습니다: ' + e.message); await new Promise(r => setTimeout(r, 5000)); }
  }
  try { return XLSX.read(fs.readFileSync(tmp), { type: 'buffer' }); } finally { try { fs.unlinkSync(tmp); } catch (e) { } }
}

// ---------- Firestore REST ----------
const enc = v => v == null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };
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
async function put(sa, tok, docPath, data) {
  const url = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/${docPath}`;
  const res = await fetch(url, { method: 'PATCH', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body: JSON.stringify({ fields: enc(data).mapValue.fields }) });
  if (!res.ok) throw new Error(docPath + ' 올리기 실패 ' + res.status);
}

async function main() {
  const args = process.argv.slice(2);
  const XLSX = loadXLSX();
  if (args[0] === '--dry') {
    const wb = XLSX.read(fs.readFileSync(args[1]), { type: 'buffer' });
    const s = extractSettle(XLSX, wb), h = extractHouse(XLSX, wb);
    console.log(JSON.stringify({ settle: { months: s.months.length, first: s.months[0], items: s.items.length, daily: s.daily.length, memo: s.memo },
      house: { months: h.months.length, first: h.months[0], birth: h.birth, transfer: h.transfer && h.transfer.m }, bytes: [JSON.stringify(s).length, JSON.stringify(h).length] }, null, 1));
    return 3;
  }
  const sa = JSON.parse(process.env.FIREBASE_SA || 'null');
  if (!sa) throw new Error('FIREBASE_SA 가 없습니다. tools\\travel-sync-setup.ps1 로 키를 저장했는지 확인하세요.');
  const cfg = JSON.parse(fs.readFileSync(path.join(AUTO, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (!fs.existsSync(cfg.excelPath)) throw new Error('엑셀 파일이 없습니다: ' + cfg.excelPath);
  const wb = await readWorkbook(XLSX, cfg.excelPath);
  const settle = extractSettle(XLSX, wb), house = extractHouse(XLSX, wb);
  const hs = crypto.createHash('sha256').update(JSON.stringify(settle)).digest('hex');
  const hh = crypto.createHash('sha256').update(JSON.stringify(house)).digest('hex');
  let state = {}; try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { }
  const force = args.includes('--force');
  const doS = force || state.settle !== hs, doH = force || state.house !== hh;
  if (!doS && !doH) return 3;
  const tok = await token(sa), at = new Date().toISOString();
  if (doS) await put(sa, tok, 'settle/data', Object.assign({}, settle, { syncedAt: at }));
  if (doH) await put(sa, tok, 'owner/house', Object.assign({}, house, { syncedAt: at }));
  fs.writeFileSync(STATE, JSON.stringify({ settle: hs, house: hh, uploadedAt: at }), 'utf8');
  log((doS ? '대리운전 ' : '') + (doH ? '가계 ' : '') + '반영 완료');
  return 0;
}

if (require.main === module) main().then(c => process.exit(c)).catch(e => { log('오류: ' + e.message); process.exit(1); });
