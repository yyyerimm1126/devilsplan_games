/* 무거운 13 온라인 엔진 테스트:  node tests/heavy13_online.test.js */
'use strict';
const assert = require('assert');
const H = require('../heavy13.js');
const D = require('../heavy13_online.js');

let passed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
const P = (id, ai) => ({ id, name: id.toUpperCase(), ai });
const seq = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function runAll(d) {
  let now = 1000;
  for (let i = 0; i < 20000 && !d.over; i++) { D.tick(d, now); now += 400; }
  return now;
}

test('AI만 있는 판은 14라운드를 끝까지 돌고 순위가 나온다', () => {
  for (const n of [2, 4, 8]) {
    const d = D.create([...Array(n)].map((_, i) => P('a' + i, true)), 1000, seq(n));
    runAll(d);
    assert.ok(d.over, n + '명');
    assert.strictEqual(d.G.round, H.ROUNDS);
    const s = D.summary(d);
    assert.strictEqual(s.order.length, n);
    for (let i = 1; i < n; i++) assert.ok(s.penalty[s.order[i - 1]] <= s.penalty[s.order[i]]);
  }
});

test('제출은 모두 낼 때까지 남에게 보이지 않고, 모두 내면 순서가 공개된다', () => {
  const d = D.create([P('h'), P('g'), P('x', true)], 1000, seq(1));
  const hv0 = D.view(d, 'h', 1000);
  assert.strictEqual(hv0.phase, 'submit');
  assert.strictEqual(hv0.place, null);
  assert.deepStrictEqual(hv0.submitted, { h: false, g: false, x: true });
  assert.ok(!JSON.stringify(D.view(d, 'g', 1000)).includes('"chip":'), '남의 제출 내용이 없다');
  assert.strictEqual(D.act(d, 'h', { type: 'submit', card: 3, chip: 'red' }, 1000).ok, true);
  assert.strictEqual(D.act(d, 'h', { type: 'submit', card: 4, chip: 'red' }, 1000).ok, false, '중복 제출');
  assert.strictEqual(D.view(d, 'g', 1000).phase, 'submit');
  assert.strictEqual(D.act(d, 'g', { type: 'submit', card: 9, chip: 'red' }, 1000).ok, false, '없는 카드');
  assert.strictEqual(D.act(d, 'g', { type: 'submit', card: 2, chip: 'gold' }, 1000).ok, false, '없는 칩');
  assert.strictEqual(D.act(d, 'g', { type: 'submit', card: 2, chip: 'blue' }, 1000).ok, true);
  const v = D.view(d, 'g', 1000);
  assert.strictEqual(v.phase, 'place');
  assert.strictEqual(v.place.rows.length, 3);
});

test('남은 카드·칩이 줄고, 쓴 카드는 다시 못 낸다', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(2));
  D.act(d, 'h', { type: 'submit', card: 5, chip: 'rainbow' }, 1000);
  D.act(d, 'g', { type: 'submit', card: 1, chip: 'green' }, 1000);
  const hv = D.view(d, 'h', 1000);
  assert.ok(!hv.hand.cards.includes(5));
  assert.strictEqual(hv.hand.chips.rainbow, 0);
});

test('내 차례만 올릴 수 있고, 레인보우는 받침대를 골라야 하며, 패스는 한 번만', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(3));
  D.act(d, 'h', { type: 'submit', card: 6, chip: 'rainbow' }, 1000);
  D.act(d, 'g', { type: 'submit', card: 2, chip: 'red' }, 1000);
  const cur = D.view(d, 'h', 1000).place.cur;
  assert.strictEqual(cur.id, 'h', '레인보우가 먼저');
  assert.strictEqual(D.act(d, 'g', { type: 'place', color: 'red' }, 1000).ok, false, '내 차례 아님');
  assert.strictEqual(D.act(d, 'h', { type: 'place' }, 1000).ok, false, '받침대 미선택');
  assert.strictEqual(D.act(d, 'h', { type: 'pass' }, 1000).ok, true);
  assert.strictEqual(D.view(d, 'h', 1000).place.cur.id, 'g');
  assert.strictEqual(D.act(d, 'g', { type: 'place', color: 'blue' }, 1000).ok, true, '일반 칩은 칩 색으로 올라간다');
  assert.strictEqual(D.view(d, 'h', 1000).peds.red.length, 1);
  const c2 = D.view(d, 'h', 1000).place.cur;
  assert.strictEqual(c2.id, 'h');
  assert.strictEqual(c2.canPass, false, '패스는 한 번');
  assert.strictEqual(D.act(d, 'h', { type: 'pass' }, 1000).ok, false);
  assert.strictEqual(D.act(d, 'h', { type: 'place', color: 'green' }, 1000).ok, true);
  assert.strictEqual(D.view(d, 'h', 1000).phase, 'between');
});

test('제출 시간이 지나면 무작위로 제출되고, 올리는 시간이 지나면 자동으로 올라간다', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(4));
  D.tick(d, 1000 + D.TIMING.SUBMIT_MS + 1);
  assert.strictEqual(d.phase, 'place');
  const before = d.feed.length;
  D.tick(d, 1000 + D.TIMING.SUBMIT_MS + 1 + D.TIMING.PLACE_MS + 1);
  assert.ok(d.feed.length > before);
});

test('연결이 끊긴 사람은 자동으로 행동해 판이 멈추지 않는다', () => {
  const d = D.create([P('h'), P('g'), P('z')], 1000, seq(5));
  D.setAuto(d, 'g');
  D.setAuto(d, 'z');
  D.act(d, 'h', { type: 'submit', card: 1, chip: 'red' }, 1000);
  D.tick(d, 1001);
  assert.strictEqual(d.phase, 'place');
});

test('관전자는 손패가 없고 행동할 수 없다', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(6));
  const v = D.view(d, 'watcher', 1000);
  assert.strictEqual(v.spectator, true);
  assert.strictEqual(v.hand, null);
  assert.strictEqual(D.act(d, 'watcher', { type: 'submit', card: 1, chip: 'red' }, 1000).ok, false);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
  }
  console.log(`\n${passed}개 통과`);
})();
