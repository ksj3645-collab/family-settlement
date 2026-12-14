// 여행 '월 고정비로 넣기' → 정산 엑셀 반영용 (PC 전용, travel-sync.ps1 이 부름)
//   node travel-sync.js plan   <out.json>      : 엑셀에 할 일(추가·수정·삭제)을 계산
//   node travel-sync.js commit <done.json>     : 엑셀에 반영한 결과를 여행 저장소에 기록(status '반영')
// 서비스 계정 키(JSON)는 환경변수 FIREBASE_SA 로 받습니다 (파일로 두지 않음).
const fs = require('fs');
const crypto = require('crypto');

const sa = JSON.parse(process.env.FIREBASE_SA || 'null');
if (!sa) { console.error('FIREBASE_SA 가 없습니다.'); process.exit(2); }
const BASE = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;
const WHO = { ar: '아라', sj: '성진' };

async function token() {
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const body = b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3000 });
  const sig = crypto.createSign('RSA-SHA256').update(head + '.' + body).sign(sa.private_key).toString('base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + head + '.' + body + '.' + sig });
  if (!r.ok) throw new Error('토큰 발급 실패 ' + r.status);
  return (await r.json()).access_token;
}
// Firestore REST 값 ↔ JS 값
const dec = v => v == null ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue) : 'doubleValue' in v ? v.doubleValue
  : 'booleanValue' in v ? v.booleanValue : 'nullValue' in v ? null : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, dec(x)]))
  : 'arrayValue' in v ? (v.arrayValue.values || []).map(dec) : 'timestampValue' in v ? v.timestampValue : null;
const enc = v => v == null ? { nullValue: null } : typeof v === 'boolean' ? { booleanValue: v } : typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v })
  : typeof v === 'string' ? { stringValue: v } : Array.isArray(v) ? { arrayValue: { values: v.map(enc) } } : { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) } };

async function list(tok, col) {
  const out = {}; let page = '';
  do {
    const r = await fetch(`${BASE}/${col}?pageSize=300${page ? '&pageToken=' + page : ''}`, { headers: { authorization: 'Bearer ' + tok } });
    if (!r.ok) throw new Error(col + ' 읽기 실패 ' + r.status);
    const j = await r.json();
    (j.documents || []).forEach(d => { out[d.name.split('/').pop()] = dec({ mapValue: { fields: d.fields || {} } }); });
    page = j.nextPageToken || '';
  } while (page);
  return out;
}

async function plan(outFile) {
  const tok = await token();
  const [recs, plans] = await Promise.all([list(tok, 'recs'), list(tok, 'plans')]);
  const acts = [];
  for (const [id, r] of Object.entries(recs)) {
    const s = r.settle; if (!s) continue;
    const p = plans[id] || {};
    const want = s.on && s.who && WHO[s.who] && s.amt > 0 && s.month
      ? { name: `여행비 · ${p.title || id}`, amount: Math.round(s.amt), who: WHO[s.who], date: s.month + '-20' } : null;
    const have = s.excel || null;
    const same = want && have && want.name === have.name && want.amount === have.amount && want.who === have.who && want.date === have.date;
    if (same || (!want && !have)) continue;
    acts.push({ id, remove: have ? have.name : null, add: want });
  }
  fs.writeFileSync(outFile, JSON.stringify(acts));
  console.log('할 일 ' + acts.length + '건');
}

async function commit(doneFile) {
  const done = JSON.parse(fs.readFileSync(doneFile, 'utf8').replace(/^﻿/, ''));
  if (!done.length) return;
  const tok = await token();
  for (const d of [].concat(done)) {
    const fields = d.add ? { excel: d.add, status: '반영', syncedAt: new Date().toISOString() } : { excel: null, status: '빠짐', syncedAt: new Date().toISOString() };
    const mask = Object.keys(fields).map(k => 'updateMask.fieldPaths=settle.' + k).join('&');
    const r = await fetch(`${BASE}/recs/${encodeURIComponent(d.id)}?${mask}`, { method: 'PATCH', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' },
      body: JSON.stringify({ fields: { settle: enc(fields) } }) });
    if (!r.ok) throw new Error(d.id + ' 기록 실패 ' + r.status);
    console.log((d.add ? '반영: ' + d.add.name + ' ' + d.add.amount + '원 ' + d.add.who : '삭제: ' + d.id));
  }
}

const [mode, file] = process.argv.slice(2);
(mode === 'plan' ? plan(file) : mode === 'commit' ? commit(file) : Promise.reject(new Error('mode'))).catch(e => { console.error(e.message); process.exit(1); });
