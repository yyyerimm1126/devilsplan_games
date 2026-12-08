/* 컬러 링크 온라인 1:1 엔진 테스트:  node tests/colorlink_duel.test.js */
'use strict';
const assert = require('assert');
const CL = require('../colorlink.js');
const D = require('../colorlink_duel.js');

let passed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const P = (id, ai, level) => ({ id, name: id.toUpperCase(), ai, level });
const FAST = { AI_THINK_MS: 1, AI_PROOF_MIN_MS: 1, FLASH_MS: 5, RESULT_MS: 5 };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function runAI(d, limitMs) {
  const t0 = Date.now();
  while (!d.over && Date.now() - t0 < (limitMs || 60000)) { D.tick(d, Date.now()); await sleep(5); }
}

test('AI vs AI 대결은 끝까지 진행되어 승자가 정해진다', async () => {
  for (let s = 1; s <= 4; s++) {
    const d = D.create(P('x', true, 'normal'), P('y', true, 'normal'), Date.now(), mulberry(s), { timing: FAST });
    await runAI(d);
    assert.ok(d.over, 'seed ' + s);
    const sm = D.summary(d);
    assert.notStrictEqual(sm.winnerId, sm.loserId);
    assert.strictEqual(sm.score[sm.winnerId], 1);
  }
});

test('쉬움 AI도 끝까지 진행된다', async () => {
  const d = D.create(P('x', true, 'easy'), P('y', true, 'easy'), Date.now(), mulberry(21), { timing: FAST });
  await runAI(d);
  assert.ok(d.over);
});

test('내 차례가 아니면 못 놓고, 잘못된 배치는 거절한다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(5), { map: 'classic' });
  const first = d.turn === 'a' ? 'h' : 'g';
  const second = first === 'h' ? 'g' : 'h';
  assert.strictEqual(D.act(d, second, { type: 'place', list: [{ cell: 0, color: 0 }] }, now).ok, false, '선공 아님');
  assert.strictEqual(D.act(d, first, { type: 'place', list: [{ cell: 0, color: 0 }, { cell: 1, color: 1 }] }, now).ok, false, '첫 수는 1개');
  assert.strictEqual(D.act(d, first, { type: 'place', list: [{ cell: 999, color: 0 }] }, now).ok, false, '판 밖');
  assert.strictEqual(D.act(d, 'zzz', { type: 'place', list: [{ cell: 0, color: 0 }] }, now).ok, false, '참가자 아님');
  assert.strictEqual(D.act(d, first, { type: 'place', list: [{ cell: 0, color: 0 }] }, now).ok, true);
  assert.strictEqual(D.act(d, first, { type: 'place', list: [{ cell: 1, color: 1 }] }, now).ok, false, '연속으로 못 놓음');
  assert.strictEqual(D.act(d, second, { type: 'place', list: [{ cell: 0, color: 1 }, { cell: 2, color: 2 }] }, now).ok, false, '이미 말이 있는 칸');
  assert.strictEqual(D.act(d, second, { type: 'place', list: [{ cell: 2, color: 3 }, { cell: 3, color: 3 }] }, now).ok, false, '같은 색 두 개');
  assert.strictEqual(D.act(d, second, { type: 'place', list: [{ cell: 2, color: 3 }, { cell: 3, color: 4 }] }, now).ok, true);
});

test('첫 수에는 불가능 선언을 못 하고, 이후에는 선언해서 증명 단계로 간다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(6), { map: 'classic' });
  const first = d.turn === 'a' ? 'h' : 'g';
  const second = first === 'h' ? 'g' : 'h';
  assert.strictEqual(D.act(d, first, { type: 'declare' }, now).ok, false);
  D.act(d, first, { type: 'place', list: [{ cell: 0, color: 0 }] }, now);
  assert.strictEqual(D.act(d, second, { type: 'declare' }, now).ok, true);
  assert.strictEqual(d.phase, 'proof');
  assert.strictEqual(d.last, d.turn === 'a' ? 'b' : 'a' === d.last ? d.last : d.last);
  // 증명자는 놓은 사람(first)
  const v = D.view(d, first, now);
  assert.strictEqual(v.iProve, true);
  assert.strictEqual(D.view(d, second, now).iProve, false);
  assert.strictEqual(D.view(d, second, now).declarer, 'me');
});

test('올바른 증명이면 증명자가 이기고, 잘못된 증명은 거절되어 계속 시도할 수 있다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(7), { map: 'classic' });
  const first = d.turn === 'a' ? 'h' : 'g';
  const second = first === 'h' ? 'g' : 'h';
  D.act(d, first, { type: 'place', list: [{ cell: 0, color: 0 }] }, now);
  D.act(d, second, { type: 'declare' }, now);
  const bad = D.act(d, first, { type: 'proofDone', paths: { 0: [0, 1] } }, now);
  assert.strictEqual(bad.ok, false);
  assert.ok(bad.err && bad.err.length > 0);
  assert.strictEqual(d.phase, 'proof', '실패해도 증명 단계 유지');
  assert.strictEqual(D.act(d, second, { type: 'proofDone', paths: {} }, now).ok, false, '선언한 쪽은 증명 불가');
  const r = CL.solve(d.S);
  assert.strictEqual(r.status, 'possible');
  assert.strictEqual(D.act(d, first, { type: 'proofDone', paths: r.paths }, now).ok, true);
  assert.strictEqual(d.phase, 'result');
  assert.strictEqual(D.summary(d).winnerId, first);
});

test('증명 시간이 지나면 선언한 사람이 이긴다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(8), { map: 'classic' });
  const first = d.turn === 'a' ? 'h' : 'g';
  const second = first === 'h' ? 'g' : 'h';
  D.act(d, first, { type: 'place', list: [{ cell: 0, color: 0 }] }, now);
  D.act(d, second, { type: 'declare' }, now);
  D.tick(d, now + D.TIMING.PROOF_MS + 1);
  assert.strictEqual(d.phase, 'result');
  assert.strictEqual(D.summary(d).winnerId, second);
});

test('배치 시간 초과면 상대가 이긴다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(9), { map: 'classic' });
  const first = d.turn === 'a' ? 'h' : 'g';
  D.tick(d, now + D.TIMING.PLACE_MS + 1);
  assert.strictEqual(d.phase, 'result');
  assert.notStrictEqual(D.summary(d).winnerId, first);
});

test('결과 화면이 지나면 대결이 끝난다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(10), { map: 'classic' });
  D.tick(d, now + D.TIMING.PLACE_MS + 1);
  assert.strictEqual(d.over, false);
  D.tick(d, now + D.TIMING.PLACE_MS + 1 + D.TIMING.RESULT_MS + 1);
  assert.strictEqual(d.over, true);
  assert.strictEqual(d.phase, 'done');
});

test('접속이 끊기면 기권패', () => {
  const d = D.create(P('h', false), P('g', false), 1000, mulberry(11), { map: 'classic' });
  D.forfeit(d, 'g');
  assert.ok(d.over);
  assert.strictEqual(D.summary(d).winnerId, 'h');
  assert.strictEqual(D.summary(d).forfeit, 'g');
});

test('화면 데이터는 시점별로 맞고, 관전자는 행동할 수 없다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(12), { map: 'rooms' });
  const first = d.turn === 'a' ? 'h' : 'g';
  const vf = D.view(d, first, now), vs = D.view(d, 'watcher', now);
  assert.strictEqual(vf.myTurn, true);
  assert.strictEqual(vf.mapId, 'rooms');
  assert.strictEqual(vs.spectator, true);
  assert.strictEqual(vs.myTurn, false);
  assert.strictEqual(D.act(d, 'watcher', { type: 'place', list: [{ cell: 0, color: 0 }] }, now).ok, false);
  assert.strictEqual(vf.cells.length, d.board.N);
});

test('늦게 도착한 AI 결과는 무시된다(상태가 바뀐 뒤)', async () => {
  const d = D.create(P('x', true, 'easy'), P('h', false), Date.now(), mulberry(13), { map: 'classic', timing: FAST });
  // 사람이 먼저 놓는 판으로 맞춘다
  if (d.turn === 'a') { d.turn = 'b'; }
  D.act(d, 'h', { type: 'place', list: [{ cell: 0, color: 0 }] }, Date.now());
  D.tick(d, Date.now() + 10); // AI 계산 시작
  const tk = d.token;
  D.forfeit(d, 'x'); // 계산 도중 상태가 바뀜
  await sleep(300);
  assert.ok(d.token > tk);
  assert.strictEqual(d.moves, 1, '늦은 AI 수는 반영되지 않는다');
});

test('증명 포기(기권)하면 선언한 사람이 이기고, 증명자가 아니면 못 한다', () => {
  const now = 1000;
  const d = D.create(P('h', false), P('g', false), now, mulberry(14), { map: 'classic' });
  const first = d.turn === 'a' ? 'h' : 'g';
  const second = first === 'h' ? 'g' : 'h';
  D.act(d, first, { type: 'place', list: [{ cell: 0, color: 0 }] }, now);
  D.act(d, second, { type: 'declare' }, now);
  assert.strictEqual(D.act(d, second, { type: 'giveUp' }, now).ok, false);
  assert.strictEqual(D.act(d, first, { type: 'proofProgress', paths: { 0: [0, 1, 'x', 99999] } }, now).ok, true);
  assert.deepStrictEqual(D.view(d, second, now).live, {});
  assert.strictEqual(D.act(d, first, { type: 'giveUp' }, now).ok, true);
  assert.strictEqual(D.summary(d).winnerId, second);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
  }
  console.log(`\n${passed}개 통과`);
})();
