// 사용법: node tools/build-data.js <엑셀.xlsx> <출력.json> [--encrypt]
//  --encrypt 시 환경변수 SETTLE_PASSWORD 로 암호화합니다(비밀번호를 명령줄에 쓰지 않기 위해).
const path = require('path');
const fs = require('fs');
const XLSX = require(process.env.XLSX_MODULE || 'xlsx');
const { extract } = require(path.join(__dirname, '..', 'extract.js'));
const { encryptJSON } = require(path.join(__dirname, '..', 'crypto.js'));

(async () => {
  const [src, out, flag] = process.argv.slice(2);
  if (!src || !out) { console.error('usage: node tools/build-data.js <xlsx> <out.json> [--encrypt]'); process.exit(1); }
  const wb = XLSX.read(fs.readFileSync(src), { type: 'buffer' });
  const data = extract(XLSX, wb);
  let payload = data;
  if (flag === '--encrypt') {
    const pw = process.env.SETTLE_PASSWORD;
    if (!pw || pw.length < 8) { console.error('SETTLE_PASSWORD(8자 이상)가 필요합니다.'); process.exit(1); }
    payload = await encryptJSON(data, pw);
  }
  fs.writeFileSync(out, JSON.stringify(payload));
  console.log('weeks', data.weeks.length, 'daily', data.daily.length, 'payments', data.payments.length,
    'fixed', data.fixedItems.length, 'warnings', data.warnings);
})();
