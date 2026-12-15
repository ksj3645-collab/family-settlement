// 성진 전용 '내 대시보드' → Firestore owner 컬렉션 (주간 흐름·지출 구성·통장별 준비금은 12/16 성진 요청으로 제외) (PC 전용, dash-sync.ps1 이 부름)
//   node dash-sync.js             : 엑셀 대시보드 시트에서 '지금 선택된 달' 값과 연간 월별 요약을 읽어 올림(바뀐 게 없으면 생략)
//   node dash-sync.js --dry <xlsx> : 올리지 않고 읽은 값만 출력(확인용)
// 금액은 공개 저장소(GitHub)에 올리지 않습니다. Firestore 규칙에서 성진 이메일만 읽을 수 있습니다.
// 서비스 계정 키(JSON)는 환경변수 FIREBASE_SA 로 받습니다 (travel-sync 와 같은 키).
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const TOOLS = __dirname;
const AUTO = path.join(TOOLS, '..', '..', 'auto-sync');
const STATE = path.join(AUTO, 'state-dash.json');
const LOG = path.join(AUTO, 'sync.log');
const log = m => { const line = new Date().toLocaleString('ko-KR') + '  [대시보드] ' + m; console.log(line); try { fs.appendFileSync(LOG, line + os.EOL, 'utf8'); } catch (e) { } };

function loadXLSX() {
  for (const p of [path.join(AUTO, 'lib', 'xlsx.full.min.js'), 'xlsx']) { try { return require(p); } catch (e) { } }
  throw new Error('xlsx 라이브러리를 찾을 수 없습니다 (auto-sync\\lib).');
}

// ---------- 엑셀 → 대시보드 값 ----------
const serialToYM = n => { const d = new Date(Math.round((n - 25569) * 86400000)); return d.toISOString().slice(0, 7); };
function extractDash(XLSX, wb) {
  const ws = wb.Sheets['대시보드'];
  if (!ws) throw new Error("'대시보드' 시트가 없습니다.");
  const v = a => { const c = ws[a]; return c ? c.v : null; };
  // 숫자면 정수, '입력 확인' 같은 글자는 그대로, 빈칸은 null
  const n = a => { const x = v(a); return typeof x === 'number' && isFinite(x) ? Math.round(x) : (x === null || x === '' ? null : String(x).trim()); };
  const r = a => { const x = v(a); return typeof x === 'number' && isFinite(x) ? Math.round(x * 10000) / 10000 : (x === null || x === '' ? null : String(x).trim()); };
  const s = a => { const x = v(a); return x === null || x === undefined ? '' : String(x).trim(); };
  const j4 = v('J4');
  if (typeof j4 !== 'number') throw new Error('대시보드 J4(선택 월)를 읽지 못했습니다. 엑셀에서 저장했는지 확인하세요.');
  const month = serialToYM(j4);

  // 월별(12개월): 월정산 시트 4행 날짜, 6 월급, 7 대리운전 배분(예상 포함), 8 보너스, 9 수입 합계, 11 총지출, 12 월 잉여 예상액
  // 운용 목적(12/16 성진): 지출 − 본업(월급+보너스) = 그 달 마이너스가 안 나려면 필요한 대리운전 배분
  const ms = wb.Sheets['월정산'];
  if (!ms) throw new Error("'월정산' 시트가 없습니다.");
  const mv = (r, c) => { const x = ms[XLSX.utils.encode_cell({ r: r - 1, c })]; return x ? x.v : null; };
  const mn = (r, c) => { const x = mv(r, c); return typeof x === 'number' && isFinite(x) ? Math.round(x) : null; };
  const annual = [];
  for (let c = 2; c <= 13; c++) {
    const d = mv(4, c); if (typeof d !== 'number' || mn(9, c) === null || mn(11, c) === null) continue;
    annual.push({ m: serialToYM(d), salary: mn(6, c) || 0, drive: mn(7, c) || 0, bonus: mn(8, c) || 0, income: mn(9, c), expense: mn(11, c), surplus: mn(12, c) });
  }
  const dash = {
    month,
    income: n('B7'), expense: n('F7'), balance: n('J7'),
    incomeMoM: r('P11'), expenseMoM: r('P27'), surplusRate: r('P28'),
    drive: { more: n('B14'), sjUnpaid: n('E14'), arUnpaid: n('H14'), split: n('K14'), note: s('B15') },
    check: s('B43'),
    driveActual: n('E46'), driveForecast: n('L46')
  };
  const year = { year: annual.length ? annual[0].m.slice(0, 4) : month.slice(0, 4), months: annual };
  return { dash, year };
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

async function readWorkbook(XLSX, file) {
  const tmp = path.join(os.tmpdir(), 'dash-sync-' + process.pid + '.xlsx');
  for (let i = 0; i < 6; i++) {
    try { fs.copyFileSync(file, tmp); break; }
    catch (e) { if (i === 5) throw new Error('엑셀 파일을 읽을 수 없습니다: ' + e.message); await new Promise(r => setTimeout(r, 5000)); }
  }
  try { return XLSX.read(fs.readFileSync(tmp), { type: 'buffer' }); } finally { try { fs.unlinkSync(tmp); } catch (e) { } }
}

async function main() {
  const args = process.argv.slice(2);
  const XLSX = loadXLSX();
  if (args[0] === '--dry') {
    const out = extractDash(XLSX, XLSX.read(fs.readFileSync(args[1]), { type: 'buffer' }));
    console.log(JSON.stringify(out, null, 1));
    return;
  }
  const sa = JSON.parse(process.env.FIREBASE_SA || 'null');
  if (!sa) throw new Error('FIREBASE_SA 가 없습니다.');
  const cfg = JSON.parse(fs.readFileSync(path.join(AUTO, 'config.json'), 'utf8'));
  const { dash, year } = extractDash(XLSX, await readWorkbook(XLSX, cfg.excelPath));
  const hash = crypto.createHash('sha256').update(JSON.stringify([dash, year])).digest('hex');
  let state = {}; try { state = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { }
  if (state.hash === hash) return;
  const tok = await token(sa);
  const at = new Date().toISOString();
  await put(sa, tok, 'owner/dash-' + dash.month, Object.assign({}, dash, { syncedAt: at }));
  await put(sa, tok, 'owner/year-' + year.year, Object.assign({}, year, { syncedAt: at }));
  fs.writeFileSync(STATE, JSON.stringify({ hash, month: dash.month, uploadedAt: at }), 'utf8');
  log(dash.month + ' 대시보드 반영');
}

if (require.main === module) main().catch(e => { log('오류: ' + e.message); process.exit(1); });
module.exports = { extractDash };
