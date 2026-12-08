/* 벽바둑 온라인 엔진 테스트:  node tests/wallgo_online.test.js */
'use strict';
const assert = require('assert');
const WG = require('../wallgo.js');
const D = require('../wallgo_online.js');

let passed = 0;
const queue = [];
const test = (name, fn) => queue.push({ name, fn });
const P = (id, ai) => ({ id, name: id.toUpperCase(), ai });
const seq = (a) => () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

function runAll(d) {
  let now = 1000;
  for (let i = 0; i < 40000 && !d.over; i++) { D.tick(d, now); now += 700; }
  return now;
}

test('AI만 있는 2·3인 판은 끝까지 돌고 순위가 나온다', () => {
  for (const n of [2, 3]) {
    for (let k = 0; k < 4; k++) {
      const d = D.create([...Array(n)].map((_, i) => P('a' + i, true)), 1000, seq(n * 10 + k));
      runAll(d);
      assert.ok(d.over, n + '명 #' + k);
      const s = D.summary(d);
      assert.strictEqual(s.order.length, n);
      for (let i = 1; i < n; i++) assert.ok(s.score[s.order[i - 1]] >= s.score[s.order[i]]);
    }
  }
});

test('배치 단계: 자기 차례에 빈 칸에만 놓을 수 있고, 다 놓으면 이동 단계가 된다', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(1));
  const first = D.actor(d), other = d.ids.find((x) => x !== first);
  assert.strictEqual(D.act(d, other, { type: 'place', r: 0, c: 0 }, 1000).ok, false, '내 차례 아님');
  assert.strictEqual(D.act(d, first, { type: 'place', r: 9, c: 0 }, 1000).ok, false, '판 밖');
  assert.strictEqual(D.act(d, first, { type: 'turn', from: [0, 0], to: [0, 1], face: 0 }, 1000).ok, false, '배치 단계에 이동');
  const cells = [];
  for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) cells.push([r, c]);
  let i = 0;
  while (d.W.phase === 'place') {
    const pid = D.actor(d);
    const [r, c] = cells[i++];
    assert.strictEqual(D.act(d, pid, { type: 'place', r, c }, 1000).ok, true);
  }
  assert.strictEqual(D.act(d, D.actor(d), { type: 'place', r: 6, c: 6 }, 1000).ok, false, '이동 단계에 배치');
  assert.strictEqual(D.view(d, 'h', 1000).phase, 'play');
  assert.strictEqual(D.view(d, 'h', 1000).pieces.length, 8);
});

test('이동+벽: 규칙에 맞는 수만 받고, 판이 바뀐다', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(2));
  const spots = [[0, 0], [0, 6], [6, 0], [6, 6], [3, 0], [3, 6], [0, 3], [6, 3]];
  spots.forEach(([r, c]) => D.act(d, D.actor(d), { type: 'place', r, c }, 1000));
  const pid = D.actor(d);
  const mine = d.W.pieces.filter((p) => p.owner === pid);
  const other = d.ids.find((x) => x !== pid);
  assert.strictEqual(D.act(d, other, { type: 'turn', from: [0, 0], to: [0, 1], face: 0 }, 1000).ok, false, '내 차례 아님');
  const p = mine.find((q) => WG.moves(d.W, q).length > 0);
  const mv = WG.moves(d.W, p)[0];
  assert.strictEqual(D.act(d, pid, { type: 'turn', from: [p.r, p.c], to: [p.r + 5, p.c], face: 0 }, 1000).ok, false, '못 가는 칸');
  const enemy = d.W.pieces.find((q) => q.owner !== pid);
  assert.strictEqual(D.act(d, pid, { type: 'turn', from: [enemy.r, enemy.c], to: mv.to, face: 0 }, 1000).ok, false, '남의 말');
  const faces = WG.facesWith(d.W.walls, mv.to[0], mv.to[1]);
  assert.strictEqual(D.act(d, pid, { type: 'turn', from: [p.r, p.c], to: mv.to, face: 7 }, 1000).ok, false, '없는 면');
  const wallsBefore = d.W.walls.size;
  assert.strictEqual(D.act(d, pid, { type: 'turn', from: [p.r, p.c], to: mv.to, face: faces[0] }, 1000).ok, true);
  assert.strictEqual(d.W.walls.size, wallsBefore + 1);
  assert.notStrictEqual(D.actor(d), pid);
  assert.ok(D.view(d, 'g', 1000).last.wall);
});

test('시간이 지나면 자동으로 두고, 연결이 끊긴 사람은 AI가 대신한다', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(3));
  const first = D.actor(d);
  D.tick(d, 1000 + D.TIMING.PLACE_MS + 1);
  assert.strictEqual(d.W.pieces.length, 1, '시간 초과로 한 수 놓임');
  assert.notStrictEqual(D.actor(d), first);
  D.setAuto(d, 'h');
  D.setAuto(d, 'g');
  runAll(d);
  assert.ok(d.over);
});

test('관전자는 같은 판을 보지만 둘 수 없다', () => {
  const d = D.create([P('h'), P('g')], 1000, seq(4));
  const v = D.view(d, 'watcher', 1000);
  assert.strictEqual(v.spectator, true);
  assert.strictEqual(v.pieces.length, 0);
  assert.strictEqual(D.act(d, 'watcher', { type: 'place', r: 0, c: 0 }, 1000).ok, false);
});

(async () => {
  for (const { name, fn } of queue) {
    try { await fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('FAIL  ' + name + '\n      ' + e.stack); process.exitCode = 1; }
  }
  console.log(`\n${passed}개 통과`);
})();
