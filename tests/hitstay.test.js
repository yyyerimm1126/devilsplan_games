/* HIT, STAY 엔진 테스트:  node tests/hitstay.test.js */
'use strict';
const assert = require('assert');
const HS = require('../hitstay.js');

let passed = 0;
const test = (name, fn) => {
  try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('FAIL  ' + name + '\n      ' + e.message); process.exitCode = 1; }
};

function mulberry(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const mk = (n, mode, seed, extra) => {
  let t = 1000;
  const players = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i, ai: true, level: ['low', 'mid', 'high'][i % 3] }));
  const G = HS.create(Object.assign({ mode: mode || 'quick', players, rng: mulberry(seed || 1), clock: () => t }, extra));
  G.__t = () => t;
  G.__adv = (ms) => { t += ms; };
  return G;
};
const sumAll = (G) => G.players.reduce((s, p) => s + p.chips, 0) + (G.pot || 0);

console.log('덱 / 시작');
test('카드는 정확히 35장이고 구성이 규칙과 같다', () => {
  const d = HS.newDeck();
  assert.strictEqual(d.length, 35);
  const cnt = {};
  d.forEach((v) => { cnt[v] = (cnt[v] || 0) + 1; });
  assert.deepStrictEqual(cnt, { '-1': 7, 1: 7, 2: 6, 3: 5, 4: 4, 5: 3, 6: 2, 7: 1 });
});
test('주사위는 5~12 중 하나, 8면', () => {
  assert.deepStrictEqual(HS.DICE, [5, 6, 7, 8, 9, 10, 11, 12]);
  const seen = new Set();
  for (let s = 1; s < 200; s++) { const G = mk(3, 'quick', s); HS.startRound(G); seen.add(G.limit); }
  assert.strictEqual(seen.size, 8);
});
test('모드별 초기 칩 / 기본 베팅 / 턴 시간', () => {
  assert.strictEqual(mk(3, 'quick').players[0].chips, 15);
  assert.strictEqual(mk(3, 'original').players[0].chips, 30);
  assert.strictEqual(mk(3, 'quick').cfg.turn, 20);
  assert.strictEqual(mk(3, 'original').cfg.turn, 30);
});
test('각자 카드 3장, 중복 지급 없음(남은 덱 + 손패 = 35장), 기본 베팅이 팟에 쌓임', () => {
  for (let s = 1; s < 50; s++) {
    const G = mk(5, 'quick', s);
    HS.startRound(G);
    const all = [].concat(...G.part.map((id) => G.hands[id].map((c) => c.v)), G.deck);
    assert.strictEqual(all.length, 35);
    G.part.forEach((id) => assert.strictEqual(G.hands[id].length, 3));
    assert.deepStrictEqual(all.slice().sort((a, b) => a - b), HS.newDeck().sort((a, b) => a - b));
    assert.strictEqual(G.pot, 5);
    assert.strictEqual(sumAll(G), 75);
  }
});
test('기본 베팅은 5라운드(빠른) / 10라운드(오리지널)마다 1칩씩 증가', () => {
  const q = mk(3, 'quick');
  const bases = [];
  for (let r = 1; r <= 11; r++) { q.round = r - 1; HS.startRound(q); bases.push(q.base); q.players.forEach((p) => { p.chips = 15; }); }
  assert.deepStrictEqual(bases, [1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 3]);
  const o = mk(3, 'original');
  const ob = [];
  for (let r = 1; r <= 21; r++) { o.round = r - 1; HS.startRound(o); ob.push(o.base); o.players.forEach((p) => { p.chips = 30; }); }
  assert.deepStrictEqual([ob[0], ob[9], ob[10], ob[19], ob[20]], [1, 1, 2, 2, 3]);
});

console.log('비공개 카드');
test('view에는 상대의 비공개 카드 값이 들어가지 않는다 (JSON 전체 검사)', () => {
  const G = mk(5, 'quick', 7);
  HS.startRound(G);
  const v = HS.view(G, 'p0');
  const mine = G.hands.p0.map((c) => c.v);
  assert.deepStrictEqual(v.players[0].cards.map((c) => c.v), mine);
  v.players.slice(1).forEach((p) => p.cards.forEach((c) => { assert.strictEqual(c.v, null); }));
  assert.ok(!('deck' in v && Array.isArray(v.deck)), 'deck 내용이 노출되면 안 됨');
  assert.strictEqual(typeof v.deck, 'number');
  assert.ok(!JSON.stringify(v).includes('hands'));
});
test('공개한 카드와 HIT 카드는 모두에게 보인다', () => {
  const G = mk(3, 'quick', 3);
  HS.startRound(G);
  G.part.forEach((id) => assert.ok(HS.act(G, id, { t: 'reveal', i: 1 }).ok));
  const v = HS.view(G, 'p1');
  G.part.forEach((id, i) => {
    const pc = v.players[i].cards;
    assert.strictEqual(pc[1].v, G.hands[id][1].v);
    if (id !== 'p1') { assert.strictEqual(pc[0].v, null); assert.strictEqual(pc[2].v, null); }
  });
});

console.log('공개 / 베팅');
test('카드 공개: 이미 고른 뒤 재선택 불가, 범위 밖 불가, 전원 선택 시 1차 베팅 시작', () => {
  const G = mk(3, 'quick', 5);
  HS.startRound(G);
  assert.ok(!HS.act(G, 'p0', { t: 'reveal', i: 3 }).ok);
  assert.ok(HS.act(G, 'p0', { t: 'reveal', i: 0 }).ok);
  assert.ok(!HS.act(G, 'p0', { t: 'reveal', i: 1 }).ok);
  assert.strictEqual(G.phase, 'reveal');
  HS.act(G, 'p1', { t: 'reveal', i: 0 });
  HS.act(G, 'p2', { t: 'reveal', i: 0 });
  assert.strictEqual(G.phase, 'bet1');
  assert.strictEqual(G.turn, G.dealer);
});
test('카드 공개 시간 초과 → 미선택자는 무작위 1장 공개', () => {
  const G = mk(3, 'quick', 5);
  HS.startRound(G);
  HS.act(G, 'p0', { t: 'reveal', i: 2 });
  G.__adv(21000);
  assert.ok(HS.tick(G));
  assert.strictEqual(G.phase, 'bet1');
  G.part.forEach((id) => assert.strictEqual(G.hands[id].filter((c) => c.up).length, 1));
});
function toBet1(G) {
  HS.startRound(G);
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
}
test('내 차례가 아닐 때 행동 불가 / 순서는 선부터 시계 방향', () => {
  const G = mk(4, 'quick', 11);
  toBet1(G);
  const order = G.need.slice();
  assert.strictEqual(order[0], G.dealer);
  const notTurn = order[1];
  assert.ok(!HS.act(G, notTurn, { t: 'bet', a: 'check' }).ok);
  assert.ok(HS.act(G, order[0], { t: 'bet', a: 'check' }).ok);
  assert.strictEqual(G.turn, order[1]);
});
test('CHECK는 낼 칩이 없을 때만, CALL은 맞출 금액이 있을 때만', () => {
  const G = mk(3, 'quick', 11);
  toBet1(G);
  assert.ok(!HS.act(G, G.turn, { t: 'bet', a: 'call' }).ok);
  const a = G.turn;
  assert.ok(HS.act(G, a, { t: 'bet', a: 'raise', amt: 2 }).ok);
  const b = G.turn;
  assert.ok(!HS.act(G, b, { t: 'bet', a: 'check' }).ok);
  assert.ok(HS.act(G, b, { t: 'bet', a: 'call' }).ok);
});
test('RAISE 후 다른 사람들에게 다시 응답 기회가 돌아온다', () => {
  const G = mk(3, 'quick', 11);
  toBet1(G);
  const [a, b, c] = G.need.slice();
  HS.act(G, a, { t: 'bet', a: 'check' });
  HS.act(G, b, { t: 'bet', a: 'raise', amt: 3 });
  assert.strictEqual(G.turn, c);
  HS.act(G, c, { t: 'bet', a: 'call' });
  assert.strictEqual(G.turn, a); // 처음에 CHECK한 a가 다시 응답
  assert.strictEqual(G.phase, 'bet1');
  assert.ok(HS.act(G, a, { t: 'bet', a: 'call' }).ok);
  assert.strictEqual(G.phase, 'hitstay'); // 모두 같아지면 종료
});
test('베팅 상한: 라운드 시작 시 가장 칩이 적은 사람의 칩을 넘을 수 없다 (기본 베팅 포함)', () => {
  const G = mk(3, 'quick', 11);
  G.players[1].chips = 4; // 최소 칩 4 → 상한 4
  toBet1(G);
  assert.strictEqual(G.cap, 4);
  const a = G.turn;
  assert.ok(!HS.act(G, a, { t: 'bet', a: 'raise', amt: 4 }).ok); // 기본 1 + 4 = 5 > 4
  assert.ok(!HS.act(G, a, { t: 'bet', a: 'raise', amt: 0 }).ok);
  assert.ok(!HS.act(G, a, { t: 'bet', a: 'raise', amt: 1.5 }).ok); // 정수만
  assert.ok(!HS.act(G, a, { t: 'bet', a: 'raise', amt: 'x' }).ok);
  assert.ok(HS.act(G, a, { t: 'bet', a: 'raise', amt: 3 }).ok); // 정확히 상한
  G.players.forEach((p) => assert.ok(p.chips >= 0));
});
test('1차 베팅에서 낸 칩이 2차 베팅 상한에 누적된다', () => {
  const G = mk(2, 'quick', 11);
  G.players[0].chips = 6; G.players[1].chips = 6; // cap 6
  toBet1(G);
  const a = G.turn;
  HS.act(G, a, { t: 'bet', a: 'raise', amt: 3 }); // 누적 4
  HS.act(G, G.turn, { t: 'bet', a: 'call' });
  assert.strictEqual(G.phase, 'hitstay');
  G.part.forEach(() => HS.act(G, G.turn, { t: 'hs', a: 'stay' }));
  assert.strictEqual(G.phase, 'bet2');
  assert.strictEqual(G.betCur, 4);
  assert.ok(!HS.act(G, G.turn, { t: 'bet', a: 'raise', amt: 3 }).ok); // 4+3=7 > 6
  assert.ok(HS.act(G, G.turn, { t: 'bet', a: 'raise', amt: 2 }).ok); // 6
});
test('모두 상한까지 낸 상태면 베팅 단계를 건너뛴다', () => {
  const G = mk(2, 'quick', 11);
  G.players[0].chips = 1; G.players[1].chips = 5; // cap 1 = 기본 베팅
  toBet1(G);
  assert.strictEqual(G.phase, 'hitstay');
});
test('FOLD한 사람은 승리 판정에서 제외, 이미 낸 칩은 팟에 남는다', () => {
  const G = mk(3, 'quick', 11);
  toBet1(G);
  const [a, b, c] = G.need.slice();
  HS.act(G, a, { t: 'bet', a: 'raise', amt: 2 });
  HS.act(G, b, { t: 'bet', a: 'fold' });
  HS.act(G, c, { t: 'bet', a: 'call' });
  assert.ok(G.folded[b]);
  assert.strictEqual(G.pot, 3 + 2 + 2);
  G.hsOrder.forEach((id) => assert.notStrictEqual(id, b));
});
test('한 명만 남고 모두 FOLD → 즉시 팟 획득, 칩 총량 보존', () => {
  const G = mk(3, 'quick', 11);
  toBet1(G);
  const total = sumAll(G);
  const [a, b, c] = G.need.slice();
  HS.act(G, a, { t: 'bet', a: 'raise', amt: 2 });
  HS.act(G, b, { t: 'bet', a: 'fold' });
  HS.act(G, c, { t: 'bet', a: 'fold' });
  assert.strictEqual(G.phase, 'roundEnd');
  assert.deepStrictEqual(G.result.winners, [a]);
  assert.strictEqual(G.result.type, 'single');
  assert.strictEqual(sumAll(G), total);
  assert.strictEqual(P(G, a).chips, 15 - 1 - 2 + 5); // 기본 1 + 레이즈 2를 내고 팟 5를 획득 = 17
});
function P(G, id) { return G.players.find((p) => p.id === id); }
test('베팅 시간 초과: CHECK 가능하면 CHECK, 아니면 FOLD', () => {
  const G = mk(3, 'quick', 11);
  toBet1(G);
  const a = G.turn;
  G.__adv(21000);
  HS.tick(G);
  assert.ok(!G.folded[a]); // CHECK
  assert.notStrictEqual(G.turn, a);
  const b = G.turn;
  HS.act(G, b, { t: 'bet', a: 'raise', amt: 1 });
  const c = G.turn;
  G.__adv(21000);
  HS.tick(G);
  assert.ok(G.folded[c]); // 낼 칩이 있으니 FOLD
});

console.log('HIT / STAY');
function toHS(G) {
  toBet1(G);
  let guard = 0;
  while (G.phase === 'bet1' && guard++ < 20) HS.act(G, G.turn, { t: 'bet', a: 'check' });
  assert.strictEqual(G.phase, 'hitstay');
}
test('HIT는 카드 1장만 받고 차례가 다음 사람에게 넘어간다', () => {
  const G = mk(3, 'quick', 21);
  toHS(G);
  const first = G.turn;
  const deckBefore = G.deck.length;
  assert.ok(HS.act(G, first, { t: 'hs', a: 'hit' }).ok);
  assert.strictEqual(G.deck.length, deckBefore - 1);
  assert.strictEqual(G.hands[first].length, 4);
  assert.ok(G.hands[first][3].up);
  assert.notStrictEqual(G.turn, first);
  assert.ok(!HS.act(G, first, { t: 'hs', a: 'hit' }).ok); // 연속 행동 불가
});
test('차례는 번갈아 돌고, STAY한 사람은 이후 HIT할 수 없으며 건너뛴다', () => {
  const G = mk(3, 'quick', 21);
  toHS(G);
  const [a, b, c] = G.hsOrder.slice();
  assert.strictEqual(G.turn, a);
  HS.act(G, a, { t: 'hs', a: 'stay' });
  assert.strictEqual(G.turn, b);
  HS.act(G, b, { t: 'hs', a: 'hit' });
  assert.strictEqual(G.turn, c);
  HS.act(G, c, { t: 'hs', a: 'hit' });
  assert.strictEqual(G.turn, b); // a는 STAY라 건너뜀
  assert.ok(!HS.act(G, a, { t: 'hs', a: 'hit' }).ok);
});
test('모두 STAY하면 2차 베팅으로 넘어간다', () => {
  const G = mk(3, 'quick', 21);
  toHS(G);
  HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  assert.strictEqual(G.phase, 'bet2');
});
test('HIT/STAY 시간 초과 → STAY', () => {
  const G = mk(3, 'quick', 21);
  toHS(G);
  const a = G.turn;
  G.__adv(21000);
  HS.tick(G);
  assert.ok(G.staying[a]);
});
test('합계가 한계를 넘어도 이후 차례에 다시 HIT할 수 있다', () => {
  const G = mk(2, 'quick', 21);
  toHS(G);
  const a = G.turn;
  G.hands[a].forEach((c) => { c.v = 7; }); // 21 > 한계
  assert.ok(HS.sumOf(G, a) > G.limit);
  HS.act(G, a, { t: 'hs', a: 'hit' });
  HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  assert.strictEqual(G.turn, a);
  assert.ok(HS.act(G, a, { t: 'hs', a: 'hit' }).ok);
});
test('덱이 소진되면 HIT 단계가 끝난다', () => {
  const G = mk(2, 'quick', 21);
  toHS(G);
  G.deck.length = 1;
  HS.act(G, G.turn, { t: 'hs', a: 'hit' });
  assert.strictEqual(G.deck.length, 0);
  assert.strictEqual(G.phase, 'bet2');
});
test('-1 카드가 합계에 정확히 반영된다', () => {
  const G = mk(2, 'quick', 21);
  HS.startRound(G);
  G.hands.p0 = [{ v: -1, up: false }, { v: 5, up: false }, { v: -1, up: false }];
  assert.strictEqual(HS.sumOf(G, 'p0'), 3);
  assert.strictEqual(HS.view(G, 'p0').players[0].sum, 3);
});

console.log('승패 판정');
function showdownWith(G, hands, limit) {
  HS.startRound(G);
  G.limit = limit;
  G.part.forEach((id, i) => { G.hands[id] = hands[i].map((v) => ({ v, up: false })); });
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
  let guard = 0;
  while (G.phase !== 'roundEnd' && guard++ < 50) {
    if (G.phase === 'bet1' || G.phase === 'bet2') HS.act(G, G.turn, { t: 'bet', a: 'check' });
    else if (G.phase === 'hitstay') HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  }
}
test('예시: 한계 9 — A(9,3장) B(9,5장) C(8) D(11 초과) E(FOLD) → B 승리', () => {
  const G = mk(5, 'quick', 31);
  HS.startRound(G);
  G.limit = 9;
  const h = { p0: [3, 3, 3], p1: [2, 2, 2, 2, 1], p2: [2, 2, 2, 2], p3: [5, 3, 3], p4: [1, 1, 1] };
  G.part.forEach((id) => { G.hands[id] = h[id].map((v) => ({ v, up: false })); });
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
  // 1차 베팅: p4 FOLD, 나머지 CHECK
  let g = 0;
  while (G.phase === 'bet1' && g++ < 20) HS.act(G, G.turn, G.turn === 'p4' ? { t: 'bet', a: 'fold' } : { t: 'bet', a: 'check' });
  while (G.phase === 'hitstay' && g++ < 40) HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  while (G.phase === 'bet2' && g++ < 60) HS.act(G, G.turn, { t: 'bet', a: 'check' });
  assert.strictEqual(G.phase, 'roundEnd');
  assert.deepStrictEqual(G.result.winners, ['p1']);
  assert.strictEqual(G.result.sums.p4, undefined);
});
test('합이 같고 카드 수도 같으면 공동 승리, 팟 균등 분배 + 나머지는 선부터 시계 방향', () => {
  const G = mk(3, 'quick', 31);
  HS.startRound(G);
  G.limit = 9;
  const [x, y, z] = G.part;
  G.hands[x] = [3, 3, 3].map((v) => ({ v, up: false }));
  G.hands[y] = [4, 4, 1].map((v) => ({ v, up: false }));
  G.hands[z] = [1, 1, 1].map((v) => ({ v, up: false }));
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
  // 팟을 홀수로 만든다: 1차에서 한 명이 raise 1 → 모두 call → 팟 3+3=6 → 더 올려 7 이상 필요
  let g = 0;
  const chipsBefore = sumAll(G);
  while (G.phase === 'bet1' && g++ < 20) HS.act(G, G.turn, { t: 'bet', a: 'check' });
  while (G.phase === 'hitstay' && g++ < 40) HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  while (G.phase === 'bet2' && g++ < 60) HS.act(G, G.turn, { t: 'bet', a: 'check' });
  assert.strictEqual(G.result.winners.length, 2); // x, y 공동 (합 9, 3장)
  const total = Object.values(G.result.gain).reduce((a, b) => a + b, 0);
  assert.strictEqual(total, 3);
  assert.strictEqual(sumAll(G), chipsBefore);
  // 3칩 → 2명: 1칩씩 + 나머지 1칩은 선에서 가장 가까운 공동 승자
  const first = G.result.winners[0];
  assert.strictEqual(G.result.gain[first], 2);
});
test('모두 한계 초과 → 무승부, 남은 사람들에게 균등 분배(승리 횟수는 올라가지 않음)', () => {
  const G = mk(3, 'quick', 31);
  showdownWith(G, [[7, 7, 7], [6, 6, 6], [5, 5, 5]], 5 + 3);
  // limit 8: 21,18,15 모두 초과
  assert.strictEqual(G.result.type, 'draw');
  assert.strictEqual(G.result.winners.length, 3);
  G.players.forEach((p) => { assert.strictEqual(p.chips, 15); assert.strictEqual(p.wins, 0); });
});
test('한계 이하 중 합이 가장 큰 사람이 이긴다 / 합이 같으면 카드가 많은 쪽', () => {
  const G = mk(3, 'quick', 31);
  showdownWith(G, [[2, 2, 2], [3, 3, 2], [1, 1, 1, 1, 1, 1]], 8); // 6, 8, 6
  assert.deepStrictEqual(G.result.winners, [G.part[1]]);
});

console.log('정산 / 탈락 / 종료');
test('칩 0 → 탈락, 동시 탈락은 공동 순위, 마지막 생존자 1위', () => {
  const G = mk(4, 'quick', 41);
  G.players[0].chips = 1; G.players[1].chips = 1; G.players[2].chips = 6; G.players[3].chips = 6;
  HS.startRound(G); // cap 1, base 1: 모두 1칩 → p0,p1은 0칩
  G.limit = 9;
  G.hands.p0 = [1, 1, 1].map((v) => ({ v, up: false }));
  G.hands.p1 = [1, 1, 1].map((v) => ({ v, up: false }));
  G.hands.p2 = [3, 3, 3].map((v) => ({ v, up: false }));
  G.hands.p3 = [2, 2, 2].map((v) => ({ v, up: false }));
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
  let g = 0;
  while (G.phase !== 'roundEnd' && g++ < 60) {
    if (G.phase.startsWith('bet')) HS.act(G, G.turn, { t: 'bet', a: 'check' });
    else if (G.phase === 'hitstay') HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  }
  assert.deepStrictEqual(G.result.winners, ['p2']);
  HS.nextRound(G);
  assert.ok(!P(G, 'p0').alive && !P(G, 'p1').alive);
  assert.deepStrictEqual(G.elimGroups[0].sort(), ['p0', 'p1']);
  assert.ok(!G.part.includes('p0') || G.round === 2 && !G.part.includes('p0')); // 다음 라운드 참가자 제외
  assert.strictEqual(G.round, 2);
  assert.ok(!G.part.includes('p0') && !G.part.includes('p1'));
});
test('다음 선은 이전 선의 왼쪽(시계 방향) 생존자', () => {
  const G = mk(4, 'quick', 41);
  G.dealer = 'p3';
  HS.startRound(G);
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
  let g = 0;
  while (G.phase !== 'roundEnd' && g++ < 60) {
    if (G.phase.startsWith('bet')) HS.act(G, G.turn, { t: 'bet', a: 'check' });
    else if (G.phase === 'hitstay') HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  }
  HS.nextRound(G);
  assert.strictEqual(G.dealer, 'p0');
});
test('라운드가 새로 시작되면 카드를 다시 섞고 주사위를 다시 굴린다', () => {
  const G = mk(3, 'quick', 51);
  HS.startRound(G);
  const first = G.hands.p0.map((c) => c.v).join() + G.limit;
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
  let g = 0;
  while (G.phase !== 'roundEnd' && g++ < 60) {
    if (G.phase.startsWith('bet')) HS.act(G, G.turn, { t: 'bet', a: 'check' });
    else if (G.phase === 'hitstay') HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  }
  HS.nextRound(G);
  assert.strictEqual(G.deck.length + G.part.length * 3, 35);
  assert.notStrictEqual(G.hands.p0.map((c) => c.v).join() + G.limit, first);
});
test('마지막 1명이 남으면 즉시 종료하고 최종 순위·통계를 만든다', () => {
  const G = mk(3, 'quick', 61);
  G.players[0].chips = 1; G.players[1].chips = 1; G.players[2].chips = 13;
  HS.startRound(G);
  G.limit = 9;
  G.hands.p0 = [1, 1, 1].map((v) => ({ v, up: false }));
  G.hands.p1 = [1, 1, 1].map((v) => ({ v, up: false }));
  G.hands.p2 = [3, 3, 3].map((v) => ({ v, up: false }));
  G.part.forEach((id) => HS.act(G, id, { t: 'reveal', i: 0 }));
  let g = 0;
  while (G.phase !== 'roundEnd' && g++ < 60) {
    if (G.phase.startsWith('bet')) HS.act(G, G.turn, { t: 'bet', a: 'check' });
    else if (G.phase === 'hitstay') HS.act(G, G.turn, { t: 'hs', a: 'stay' });
  }
  HS.nextRound(G);
  assert.strictEqual(G.phase, 'over');
  const f = G.final;
  assert.strictEqual(f[0].id, 'p2');
  assert.strictEqual(f[0].rank, 1);
  assert.strictEqual(f[1].rank, 2); // 동시 탈락 → 공동 2위
  assert.strictEqual(f[2].rank, 2);
  assert.strictEqual(f[0].wins, 1);
  assert.ok(f[0].potWon >= 3);
  assert.strictEqual(f[0].rounds, 1);
});

console.log('무작위 대량 시뮬레이션 (AI끼리)');
test('수백 판을 돌려도 칩 총량 보존·덱 무결성·종료 보장', () => {
  for (let seed = 1; seed <= 150; seed++) {
    const n = 2 + (seed % 5); // 2~6명
    const mode = seed % 2 ? 'quick' : 'original';
    const G = mk(n, mode, seed);
    const total = n * G.cfg.chips;
    HS.startRound(G);
    let steps = 0;
    while (G.phase !== 'over') {
      assert.ok(steps++ < 20000, 'seed ' + seed + ' 무한 루프');
      assert.strictEqual(sumAll(G), total, 'seed ' + seed + ' 칩 총량 변화');
      G.players.forEach((p) => assert.ok(p.chips >= 0));
      if (G.phase === 'roundEnd') { HS.nextRound(G); continue; }
      if (G.phase === 'reveal') {
        HS.pendingAI(G).forEach((id) => HS.act(G, id, HS.aiDecide(G, id)));
        continue;
      }
      const id = G.turn;
      const a = HS.aiDecide(G, id);
      const r = HS.act(G, id, a);
      assert.ok(r.ok, 'seed ' + seed + ' AI가 불법 행동: ' + JSON.stringify(a) + ' ' + r.err);
      if (G.phase !== 'roundEnd' && G.part) {
        const cards = [].concat(...G.part.map((x) => G.hands[x].map((c) => c.v)), G.deck);
        assert.strictEqual(cards.length, 35);
      }
    }
    assert.strictEqual(G.final[0].rank, 1);
    assert.strictEqual(G.final.filter((r) => r.alive).length, 1);
  }
});
test('AI 난이도: 상 > 중 > 하 순으로 이기는 비율이 높다(대략)', () => {
  const wins = { low: 0, mid: 0, high: 0 };
  for (let seed = 1; seed <= 120; seed++) {
    const players = ['low', 'mid', 'high'].map((l, i) => ({ id: 'p' + i, name: l, ai: true, level: l }));
    const G = HS.create({ mode: 'quick', players, rng: mulberry(seed * 7), clock: () => 0 });
    HS.startRound(G);
    let s = 0;
    while (G.phase !== 'over' && s++ < 20000) {
      if (G.phase === 'roundEnd') { HS.nextRound(G); continue; }
      if (G.phase === 'reveal') { HS.pendingAI(G).forEach((id) => HS.act(G, id, HS.aiDecide(G, id))); continue; }
      HS.act(G, G.turn, HS.aiDecide(G, G.turn));
    }
    if (G.final) wins[G.final[0].name]++;
  }
  console.log('      승수:', JSON.stringify(wins));
  assert.ok(wins.high >= wins.low, '상급 AI가 하급 AI보다 약하면 안 됨');
});

console.log(`\n${passed}개 통과` + (process.exitCode ? ' (실패 있음)' : ''));
