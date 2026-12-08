/* 그라데이션 온라인 1:1 엔진 테스트:  node tests/gradation_duel.test.js */
'use strict';
const assert = require('assert');
const GE = require('../gradation.js');
const D = require('../gradation_duel.js');

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
};
function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const P = (id, ai, level) => ({ id, name: id.toUpperCase(), ai, level });
// 시계를 흘려보내며 끝날 때까지 AI끼리 돌린다
function runAll(d, t0) {
  let t = t0 || 0, guard = 0;
  while (!d.over && guard++ < 20000) { t += 250; D.tick(d, t); }
  return t;
}

console.log('AI끼리 끝까지');
test('AI vs AI 대결은 항상 끝나고 승자가 정해진다', () => {
  for (let s = 1; s <= 40; s++) {
    const d = D.create(P('x', true, 'normal'), P('y', true, 'hard'), 0, mulberry(s));
    runAll(d);
    assert.ok(d.over, 'seed ' + s);
    assert.ok(d.winnerSide === 'a' || d.winnerSide === 'b');
    const sm = D.summary(d);
    assert.notStrictEqual(sm.winnerId, sm.loserId);
    assert.ok(sm.score[sm.winnerId] > sm.score[sm.loserId], '승자 점수가 더 높다');
  }
});

console.log('규칙 검증');
test('잘못된 배치는 거절하고, 올바른 배치는 받는다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(1));
  assert.strictEqual(D.act(d, 'h', { type: 'arrange', arr: [9, 9, 9, 9, 9, 9, 9] }, 1).ok, false);
  assert.strictEqual(D.act(d, 'h', { type: 'arrange', arr: [3, 2, 1, 0, 0, 1, 2] }, 1).ok, false);
  assert.strictEqual(D.act(d, 'zzz', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1).ok, false);
  assert.strictEqual(D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1).ok, true);
  assert.strictEqual(D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1).ok, false, '두 번 제출 불가');
  assert.strictEqual(d.phase, 'arrange', '상대를 기다린다');
});
test('둘 다 배치하면 대결이 시작된다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(2));
  D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1);
  D.act(d, 'g', { type: 'arrange', arr: [0, 0, 1, 1, 2, 2, 3] }, 1);
  assert.strictEqual(d.phase, 'play');
});
test('내 차례가 아니면 못 낸다 / 쓴 통은 못 낸다 / 선공→후공 순서', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(3));
  D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1);
  D.act(d, 'g', { type: 'arrange', arr: [0, 0, 1, 1, 2, 2, 3] }, 1);
  const lead = d.G.lead === 'a' ? 'h' : 'g';
  const foll = lead === 'h' ? 'g' : 'h';
  assert.strictEqual(D.act(d, foll, { type: 'pick', bin: 0 }, 2).ok, false, '후공이 먼저 낼 수 없다');
  assert.strictEqual(D.act(d, lead, { type: 'pick', bin: 99 }, 2).ok, false);
  assert.strictEqual(D.act(d, lead, { type: 'pick', bin: 6 }, 2).ok, true);
  assert.strictEqual(D.act(d, lead, { type: 'pick', bin: 5 }, 2).ok, false, '선공이 또 낼 수 없다');
  assert.strictEqual(D.act(d, foll, { type: 'pick', bin: 0 }, 3).ok, true);
  assert.strictEqual(d.phase, 'reveal');
  D.tick(d, 3 + D.REVEAL_MS + 1);
  assert.strictEqual(d.phase, 'play');
});

console.log('정보 보호 (상대 비밀이 새지 않는다)');
test('상대 시점 화면 데이터에 내 배치·내가 낸 통의 숫자가 없다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(4));
  D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1);
  D.act(d, 'g', { type: 'arrange', arr: [3, 3, 4, 4, 5, 5, 6] }, 1);
  const lead = d.G.lead === 'a' ? 'h' : 'g';
  D.act(d, lead, { type: 'pick', bin: 6 }, 2); // 선공이 6번 통(검정)을 낸 상태
  const other = lead === 'h' ? 'g' : 'h';
  const vOpp = D.view(d, other, 2);
  const text = JSON.stringify(vOpp);
  assert.strictEqual(vOpp.pending.opp, GE.LEVEL[6], '색은 보인다');
  assert.ok(!('bin' in vOpp.pending) && !text.includes('"oppArr"'), '통 번호·상대 배치 필드가 없다');
  assert.strictEqual(vOpp.history.length, 0, '아직 공개된 숫자 없음');
  const leadArr = lead === 'h' ? [0, 1, 2, 3, 4, 5, 6] : [3, 3, 4, 4, 5, 5, 6];
  assert.ok(!text.includes(JSON.stringify(leadArr)), '상대 배치 통째로 노출 금지');
  assert.deepStrictEqual(vOpp.myArr, lead === 'h' ? [3, 3, 4, 4, 5, 5, 6] : [0, 1, 2, 3, 4, 5, 6], '내 배치만 보인다');
});
test('관전자는 어느 쪽 배치도 받지 못한다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(5));
  D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1);
  D.act(d, 'g', { type: 'arrange', arr: [3, 3, 4, 4, 5, 5, 6] }, 1);
  const v = D.view(d, 'watcher', 2);
  assert.strictEqual(v.spectator, true);
  assert.strictEqual(v.myArr, null);
});
test('공개된 뒤에는 양쪽 숫자가 기록에 남는다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(6));
  D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1);
  D.act(d, 'g', { type: 'arrange', arr: [3, 3, 4, 4, 5, 5, 6] }, 1);
  const lead = d.G.lead === 'a' ? 'h' : 'g';
  const foll = lead === 'h' ? 'g' : 'h';
  D.act(d, lead, { type: 'pick', bin: 6 }, 2);
  D.act(d, foll, { type: 'pick', bin: 6 }, 3);
  const v = D.view(d, 'h', 3);
  assert.ok(v.rec && v.rec.my === 6 && v.rec.opp === 6 && v.rec.winner === null);
});

console.log('특수 상황');
test('접속이 끊기면 기권패로 상대가 이긴다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(7));
  D.forfeit(d, 'g');
  assert.ok(d.over);
  assert.strictEqual(D.summary(d).winnerId, 'h');
  assert.strictEqual(D.summary(d).forfeit, 'g');
});
test('배치 시간이 지나면 자동 배치되어 대결이 시작된다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(8));
  D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1);
  D.tick(d, D.ARRANGE_MS + 1);
  assert.strictEqual(d.phase, 'play');
  assert.ok(!GE.validate(d.arr.g || d.arr.b));
});
test('고르는 시간이 지나면 무작위로 내서 진행된다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(9));
  D.act(d, 'h', { type: 'arrange', arr: [0, 1, 2, 3, 4, 5, 6] }, 1);
  D.act(d, 'g', { type: 'arrange', arr: [3, 3, 4, 4, 5, 5, 6] }, 1);
  const t = D.MOVE_MS + 10;
  D.tick(d, t);
  assert.ok(d.G.pending, '선공이 자동으로 냈다');
});
test('무승부뿐이라 동점이면 다시 배치 단계로 간다', () => {
  const d = D.create(P('h', false), P('g', false), 0, mulberry(10));
  const same = [0, 1, 2, 3, 4, 5, 6];
  D.act(d, 'h', { type: 'arrange', arr: same }, 1);
  D.act(d, 'g', { type: 'arrange', arr: same }, 1);
  let t = 1;
  for (let r = 0; r < 7; r++) {
    const L = d.G.lead === 'a' ? 'h' : 'g', F = L === 'h' ? 'g' : 'h';
    D.act(d, L, { type: 'pick', bin: r }, ++t);
    D.act(d, F, { type: 'pick', bin: r }, ++t);
    t += D.REVEAL_MS + 1; D.tick(d, t);
  }
  assert.strictEqual(d.phase, 'rematch');
  t += 4000; D.tick(d, t);
  assert.strictEqual(d.phase, 'arrange');
  assert.strictEqual(d.games, 1);
  assert.ok(!d.over);
});
test('사람 vs AI도 끝까지 진행된다', () => {
  const d = D.create(P('h', false), P('g', true, 'hard'), 0, mulberry(11));
  D.act(d, 'h', { type: 'arrange', arr: GE.randomArrangement() }, 1);
  let t = 1, g = 0;
  while (!d.over && g++ < 5000) {
    t += 300;
    D.tick(d, t);
    if (d.phase === 'arrange' && !d.arr.a && !d.over) D.act(d, 'h', { type: 'arrange', arr: GE.randomArrangement() }, t);
    if (d.phase === 'play' && D.mustAct(d) === 'a') {
      const un = d.G.used.a.map((u, i) => (u ? -1 : i)).filter((i) => i >= 0);
      D.act(d, 'h', { type: 'pick', bin: un[0] }, t);
    }
  }
  assert.ok(d.over);
});

console.log(`\n${passed}개 통과`);
