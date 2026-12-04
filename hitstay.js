/* HIT, STAY 규칙 엔진 + AI + 진행 드라이버 (DOM 의존 없음)
 *
 * - 모든 카드·칩·차례·시간 판정은 이 엔진(G)이 한다. 화면은 view()가 만들어 주는
 *   "그 플레이어에게 보여도 되는 정보"만 받는다. (남의 비공개 카드는 view에 들어가지 않는다)
 * - 혼자 연습: 이 페이지에서 엔진을 직접 돌린다.
 *   온라인: 방장 브라우저가 엔진을 돌리고, 참가자에게는 각자의 view만 보낸다.
 */
(function (root) {
  'use strict';

  const MODES = {
    quick: { name: '빠른 대전', chips: 15, base: 1, every: 5, turn: 20 },
    original: { name: '오리지널 대전', chips: 30, base: 1, every: 10, turn: 30 },
  };
  const DECK_COUNTS = [[-1, 7], [1, 7], [2, 6], [3, 5], [4, 4], [5, 3], [6, 2], [7, 1]]; // 총 35장
  const DICE = [5, 6, 7, 8, 9, 10, 11, 12]; // 8면체
  const ROUND_END_MS = 7000;
  const BETTING = ['bet1', 'bet2'];
  const TIMED = ['reveal', 'bet1', 'bet2', 'hitstay'];

  const newDeck = () => {
    const d = [];
    DECK_COUNTS.forEach(([v, n]) => { for (let i = 0; i < n; i++) d.push(v); });
    return d;
  };
  function shuffle(a, rng) {
    a = a.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  /* ---------- 생성 / 도우미 ---------- */
  function create(opts) {
    const key = MODES[opts.mode] ? opts.mode : 'quick';
    const cfg = MODES[key];
    const G = {
      modeKey: key,
      cfg,
      rng: opts.rng || Math.random,
      clock: opts.clock || Date.now,
      players: opts.players.map((p) => ({
        id: p.id, name: p.name, ai: !!p.ai, level: p.level || 'mid',
        chips: cfg.chips, alive: true, elimRound: null, wins: 0, potWon: 0,
      })),
      round: 0, base: cfg.base, phase: 'init', seq: 0,
      elimGroups: [], final: null, result: null, log: [],
    };
    G.dealer = G.players[Math.floor(G.rng() * G.players.length)].id;
    return G;
  }

  const P = (G, id) => G.players.find((p) => p.id === id);
  const nonFolded = (G) => G.part.filter((id) => !G.folded[id]);
  const sumOf = (G, id) => G.hands[id].reduce((s, c) => s + c.v, 0);
  const bump = (G) => { G.seq++; };
  const setDeadline = (G, ms) => { G.deadline = G.clock() + ms; };
  const setTurn = (G, id) => { G.turn = id; setDeadline(G, G.cfg.turn * 1000); };
  // startId부터 시계 방향(좌석 순서)으로 pred를 만족하는 id 목록
  function cw(G, startId, pred) {
    const all = G.players.map((p) => p.id);
    const s = all.indexOf(startId);
    const out = [];
    for (let k = 0; k < all.length; k++) {
      const id = all[(s + k) % all.length];
      if (pred(id)) out.push(id);
    }
    return out;
  }

  /* ---------- 라운드 시작 ---------- */
  function startRound(G) {
    G.round++;
    G.base = G.cfg.base + Math.floor((G.round - 1) / G.cfg.every);
    G.part = G.players.filter((p) => p.alive).map((p) => p.id);
    G.cap = Math.min(...G.part.map((id) => P(G, id).chips)); // 이번 라운드 누적 베팅 상한
    G.pot = 0;
    G.commit = {};
    G.folded = {};
    G.staying = {};
    G.choice = {};
    G.hands = {};
    G.result = null;
    G.betCur = 0;
    G.need = [];
    G.turn = null;
    G.part.forEach((id) => {
      const pay = Math.min(G.base, G.cap); // STEP 1: 기본 베팅
      P(G, id).chips -= pay;
      G.pot += pay;
      G.commit[id] = pay;
    });
    G.limit = DICE[Math.floor(G.rng() * DICE.length)]; // STEP 2: 주사위 → 한계 숫자
    G.deck = shuffle(newDeck(), G.rng); // 라운드마다 35장을 새로 섞음
    G.part.forEach((id) => {
      G.hands[id] = [G.deck.pop(), G.deck.pop(), G.deck.pop()].map((v) => ({ v, up: false })); // STEP 3
    });
    G.phase = 'reveal';
    setDeadline(G, G.cfg.turn * 1000);
    bump(G);
  }

  /* ---------- 카드 공개 ---------- */
  function finishReveal(G) {
    G.part.forEach((id) => { G.hands[id][G.choice[id]].up = true; });
    startBet(G, 'bet1');
  }

  /* ---------- 베팅 (1차 / 2차) ---------- */
  function startBet(G, phase) {
    G.phase = phase;
    const live = nonFolded(G);
    // 모두 상한까지 냈다면 더 올릴 수 없으므로 이 단계는 건너뛴다
    if (live.every((id) => G.commit[id] >= G.cap)) return endBet(G);
    G.betCur = Math.max(...live.map((id) => G.commit[id]));
    G.need = cw(G, G.dealer, (id) => live.includes(id)); // 선부터 시계 방향
    setTurn(G, G.need[0]);
  }

  function endBet(G) {
    if (G.phase === 'bet1') startHS(G);
    else showdown(G);
  }

  function applyBet(G, id, a, amt) {
    const toCall = G.betCur - G.commit[id];
    if (a === 'check') {
      if (toCall !== 0) return fail('낼 칩이 남아 있어서 CHECK할 수 없어요.');
    } else if (a === 'call') {
      if (toCall <= 0) return fail('맞출 금액이 없어요. CHECK를 선택하세요.');
      P(G, id).chips -= toCall;
      G.pot += toCall;
      G.commit[id] = G.betCur;
    } else if (a === 'raise') {
      amt = Number(amt);
      if (!Number.isInteger(amt) || amt < 1) return fail('올릴 금액은 1칩 이상의 정수여야 해요.');
      const to = G.betCur + amt;
      if (to > G.cap) return fail(`이번 라운드 베팅 상한은 ${G.cap}칩이에요.`);
      const cost = to - G.commit[id];
      if (cost > P(G, id).chips) return fail('칩이 부족해요.');
      P(G, id).chips -= cost;
      G.pot += cost;
      G.commit[id] = to;
      G.betCur = to;
      // 다른 사람들에게 다시 응답 기회
      G.need = cw(G, id, (x) => x !== id && !G.folded[x] && G.part.includes(x));
      bump(G);
      return afterBet(G, true);
    } else if (a === 'fold') {
      G.folded[id] = true;
    } else return fail('알 수 없는 행동이에요.');
    G.need.shift();
    bump(G);
    return afterBet(G, false);
  }

  function afterBet(G) {
    const live = nonFolded(G);
    if (live.length === 1) return settle(G, live, 'single'); // 한 명만 남으면 즉시 팟 획득
    G.need = G.need.filter((x) => !G.folded[x]);
    if (!G.need.length) endBet(G);
    else setTurn(G, G.need[0]);
    return { ok: true };
  }

  /* ---------- HIT / STAY ---------- */
  function startHS(G) {
    G.phase = 'hitstay';
    const live = nonFolded(G);
    G.hsOrder = cw(G, G.dealer, (id) => live.includes(id));
    G.hsIdx = -1;
    G.staying = {};
    advanceHS(G);
  }

  function advanceHS(G) {
    if (!G.deck.length) return startBet(G, 'bet2');
    const n = G.hsOrder.length;
    for (let k = 1; k <= n; k++) {
      const idx = (G.hsIdx + k) % n;
      const id = G.hsOrder[idx];
      if (!G.staying[id]) {
        G.hsIdx = idx;
        return setTurn(G, id);
      }
    }
    return startBet(G, 'bet2'); // 모두 STAY
  }

  function applyHS(G, id, a) {
    if (a === 'hit') {
      if (!G.deck.length) return fail('덱에 카드가 없어요.');
      G.hands[id].push({ v: G.deck.pop(), up: true }); // 카드 딱 1장, 즉시 공개
    } else if (a === 'stay') {
      G.staying[id] = true;
    } else return fail('알 수 없는 행동이에요.');
    bump(G);
    advanceHS(G); // 차례는 반드시 다음 사람에게 넘어간다
    return { ok: true };
  }

  /* ---------- 승부 / 정산 ---------- */
  function showdown(G) {
    G.phase = 'showdown';
    const live = nonFolded(G);
    live.forEach((id) => G.hands[id].forEach((c) => { c.up = true; })); // 최종 카드 공개
    const stat = (id) => ({ sum: sumOf(G, id), count: G.hands[id].length });
    const valid = live.filter((id) => stat(id).sum <= G.limit);
    if (!valid.length) return settle(G, live, 'draw'); // 전원 한계 초과 → 무승부, 균등 분배
    const best = Math.max(...valid.map((id) => stat(id).sum));
    let top = valid.filter((id) => stat(id).sum === best);
    const most = Math.max(...top.map((id) => stat(id).count));
    top = top.filter((id) => stat(id).count === most);
    return settle(G, top, 'win');
  }

  function settle(G, winners, type) {
    // 선부터 시계 방향 순서로 정렬 (나머지 칩 분배 순서)
    const ordered = cw(G, G.dealer, (id) => winners.includes(id));
    const share = Math.floor(G.pot / ordered.length);
    let rest = G.pot - share * ordered.length;
    const gain = {};
    ordered.forEach((id) => {
      gain[id] = share + (rest > 0 ? 1 : 0);
      if (rest > 0) rest--;
      P(G, id).chips += gain[id];
      P(G, id).potWon += gain[id];
      if (type !== 'draw') P(G, id).wins++;
    });
    const sums = {};
    nonFolded(G).forEach((id) => { sums[id] = { sum: sumOf(G, id), count: G.hands[id].length }; });
    G.result = { type, winners: ordered, gain, pot: G.pot, sums, limit: G.limit, round: G.round };
    G.pot = 0;
    G.phase = 'roundEnd';
    G.endAt = G.clock() + ROUND_END_MS;
    G.turn = null;
    bump(G);
    return { ok: true };
  }

  function nextRound(G) {
    if (G.phase !== 'roundEnd') return fail('아직 라운드가 끝나지 않았어요.');
    const out = G.players.filter((p) => p.alive && p.chips <= 0);
    out.forEach((p) => { p.alive = false; p.elimRound = G.round; });
    if (out.length) G.elimGroups.push(out.map((p) => p.id));
    if (G.players.filter((p) => p.alive).length <= 1) {
      G.phase = 'over';
      G.final = standings(G);
      bump(G);
      return { ok: true };
    }
    // 다음 선: 이전 선의 왼쪽(시계 방향 다음) 생존자
    const all = G.players.map((p) => p.id);
    let i = all.indexOf(G.dealer);
    do { i = (i + 1) % all.length; } while (!P(G, all[i]).alive);
    G.dealer = all[i];
    startRound(G);
    return { ok: true };
  }

  function standings(G) {
    const score = (p) => (p.alive ? Infinity : p.elimRound);
    const rows = G.players.map((p) => ({
      id: p.id, name: p.name, chips: p.chips, alive: p.alive, wins: p.wins, potWon: p.potWon,
      rounds: p.alive ? G.round : p.elimRound,
    }));
    rows.forEach((r) => { r.rank = 1 + G.players.filter((o) => score(o) > score(P(G, r.id))).length; });
    rows.sort((a, b) => a.rank - b.rank || b.chips - a.chips);
    return rows;
  }

  function fail(err) { return { ok: false, err }; }

  /* ---------- 행동 입구 (모든 입력은 여기를 지난다) ---------- */
  function act(G, id, action) {
    if (!action || typeof action !== 'object') return fail('잘못된 요청이에요.');
    const p = P(G, id);
    if (!p) return fail('참가자가 아니에요.');
    if (action.t === 'reveal') {
      if (G.phase !== 'reveal') return fail('지금은 카드를 공개할 때가 아니에요.');
      if (!G.part.includes(id)) return fail('이번 라운드 참가자가 아니에요.');
      if (G.choice[id] !== undefined) return fail('이미 공개할 카드를 골랐어요.');
      const i = action.i;
      if (!Number.isInteger(i) || i < 0 || i > 2) return fail('잘못된 카드예요.');
      G.choice[id] = i;
      bump(G);
      if (G.part.every((x) => G.choice[x] !== undefined)) finishReveal(G);
      return { ok: true };
    }
    if (action.t === 'bet') {
      if (!BETTING.includes(G.phase)) return fail('지금은 베팅 시간이 아니에요.');
      if (G.turn !== id) return fail('내 차례가 아니에요.');
      return applyBet(G, id, action.a, action.amt);
    }
    if (action.t === 'hs') {
      if (G.phase !== 'hitstay') return fail('지금은 HIT/STAY 시간이 아니에요.');
      if (G.turn !== id) return fail('내 차례가 아니에요.');
      if (G.staying[id]) return fail('이미 STAY했어요.');
      return applyHS(G, id, action.a);
    }
    return fail('알 수 없는 요청이에요.');
  }

  /* ---------- 제한 시간 (서버 기준) ---------- */
  function tick(G, now) {
    now = now || G.clock();
    if (G.phase === 'roundEnd' && now >= G.endAt) return nextRound(G).ok;
    if (!TIMED.includes(G.phase) || now < G.deadline) return false;
    if (G.phase === 'reveal') {
      // 미선택자는 무작위 카드 1장 공개
      G.part.forEach((id) => { if (G.choice[id] === undefined) G.choice[id] = Math.floor(G.rng() * 3); });
      bump(G);
      finishReveal(G);
    } else if (BETTING.includes(G.phase)) {
      const id = G.turn;
      applyBet(G, id, G.betCur - G.commit[id] === 0 ? 'check' : 'fold'); // CHECK 가능하면 CHECK, 아니면 FOLD
    } else if (G.phase === 'hitstay') {
      applyHS(G, G.turn, 'stay'); // 시간 초과는 STAY
    }
    return true;
  }

  /* ---------- 화면용 정보 (비공개 카드는 본인에게만) ---------- */
  function legal(G, id) {
    const out = {};
    if (G.phase === 'reveal' && G.part.includes(id) && G.choice[id] === undefined) out.reveal = true;
    if (BETTING.includes(G.phase) && G.turn === id) {
      const toCall = G.betCur - G.commit[id];
      const room = G.cap - G.betCur;
      out.bet = { toCall, check: toCall === 0, call: toCall > 0, fold: true, raiseMax: Math.max(0, room), raise: room >= 1 };
    }
    if (G.phase === 'hitstay' && G.turn === id && !G.staying[id]) out.hs = { hit: G.deck.length > 0, stay: true };
    return out;
  }

  function view(G, viewerId, now) {
    now = now || G.clock();
    const inRound = !!G.part && G.phase !== 'init';
    const players = G.players.map((p) => {
      const hand = inRound && G.hands && G.hands[p.id];
      const mine = p.id === viewerId;
      const cards = hand ? hand.map((c) => (mine || c.up ? { v: c.v, up: c.up } : { v: null, up: false })) : [];
      const known = cards.reduce((s, c) => s + (c.v === null ? 0 : c.v), 0);
      return {
        id: p.id, name: p.name, ai: p.ai, chips: p.chips, alive: p.alive,
        in: inRound && G.part.includes(p.id),
        folded: !!(inRound && G.folded && G.folded[p.id]),
        staying: !!(inRound && G.staying && G.staying[p.id]),
        commit: inRound && G.commit ? G.commit[p.id] || 0 : 0,
        chosen: !!(inRound && G.choice && G.choice[p.id] !== undefined),
        cards, known,
        sum: mine && hand ? hand.reduce((s, c) => s + c.v, 0) : null,
        wins: p.wins,
      };
    });
    return {
      me: viewerId, mode: G.modeKey, modeName: G.cfg.name, turnSec: G.cfg.turn,
      phase: G.phase, round: G.round, base: G.base, limit: G.limit, pot: G.pot, cap: G.cap,
      dealer: G.dealer, turn: G.turn, betCur: G.betCur, deck: G.deck ? G.deck.length : 0,
      left: TIMED.includes(G.phase) ? Math.max(0, G.deadline - now) : 0,
      endLeft: G.phase === 'roundEnd' ? Math.max(0, G.endAt - now) : 0,
      players, legal: legal(G, viewerId),
      result: G.phase === 'roundEnd' || G.phase === 'over' ? G.result : null,
      final: G.phase === 'over' ? G.final : null,
      seq: G.seq,
    };
  }

  /* ---------- AI ---------- */
  function unseenCounts(G, id) {
    const c = {};
    DECK_COUNTS.forEach(([v, n]) => { c[v] = n; });
    const seen = (v) => { c[v]--; };
    G.hands[id].forEach((x) => seen(x.v));
    G.part.forEach((o) => { if (o !== id) G.hands[o].forEach((x) => { if (x.up) seen(x.v); }); });
    return c;
  }

  function strengthOf(G, id, lvl) {
    const lim = G.limit;
    const sum = sumOf(G, id);
    let s = sum > lim ? 0.15 : 1 - (lim - sum) / (lim + 2);
    if (lvl !== 'low') {
      // 다른 사람의 공개 카드로 상대 합을 대략 추정 (숨은 카드 평균 1.63)
      let better = 0;
      nonFolded(G).forEach((o) => {
        if (o === id) return;
        const hidden = G.hands[o].filter((x) => !x.up).length;
        const est = G.hands[o].reduce((t, x) => t + (x.up ? x.v : 0), 0) + hidden * 1.63;
        if (est <= lim && est > sum) better++;
      });
      s -= better * (lvl === 'high' ? 0.12 : 0.06);
    } else s += (G.rng() - 0.5) * 0.5;
    return s;
  }

  function aiDecide(G, id) {
    const lvl = P(G, id).level;
    const r = G.rng;
    if (G.phase === 'reveal') {
      const order = [0, 1, 2].sort((a, b) => G.hands[id][a].v - G.hands[id][b].v);
      return { t: 'reveal', i: lvl === 'low' ? Math.floor(r() * 3) : order[1] };
    }
    if (BETTING.includes(G.phase)) {
      const lg = legal(G, id).bet;
      const st = strengthOf(G, id, lvl);
      const thr = { low: 0.35, mid: 0.45, high: 0.5 }[lvl] || 0.45;
      if (lg.check) {
        if (lg.raise && st > 0.8 && r() < (lvl === 'low' ? 0.2 : 0.55)) return { t: 'bet', a: 'raise', amt: Math.max(1, Math.min(lg.raiseMax, 1 + (st > 0.9 && lvl === 'high' ? 1 : 0))) };
        return { t: 'bet', a: 'check' };
      }
      if (lg.raise && st > 0.88 && r() < (lvl === 'low' ? 0.15 : 0.4)) return { t: 'bet', a: 'raise', amt: 1 };
      if (st >= thr || lg.toCall <= Math.max(1, G.pot * 0.12)) return { t: 'bet', a: 'call' };
      return { t: 'bet', a: 'fold' };
    }
    if (G.phase === 'hitstay') {
      const sum = sumOf(G, id);
      if (!G.deck.length) return { t: 'hs', a: 'stay' };
      const c = unseenCounts(G, id);
      const total = Object.values(c).reduce((a, b) => a + b, 0) || 1;
      let up = 0;
      let bust = 0;
      Object.entries(c).forEach(([v, n]) => {
        const ns = sum + Number(v);
        if (sum <= G.limit) {
          if (ns <= G.limit && ns > sum) up += n;
          else if (ns > G.limit) bust += n;
        } else if (ns <= G.limit) up += n;
      });
      const ev = up / total - (sum <= G.limit ? 0.9 * (bust / total) : 0);
      if (sum === G.limit) return { t: 'hs', a: 'stay' };
      if (lvl === 'low') return { t: 'hs', a: r() < 0.5 ? 'hit' : 'stay' };
      const need = sum > G.limit ? 0.2 : lvl === 'high' ? 0.12 : 0.05;
      return { t: 'hs', a: ev > need ? 'hit' : 'stay' };
    }
    return null;
  }

  // 지금 AI가 결정해야 하는 항목 (id 목록)
  function pendingAI(G) {
    if (G.phase === 'reveal') return G.part.filter((id) => P(G, id).ai && G.choice[id] === undefined);
    if ((BETTING.includes(G.phase) || G.phase === 'hitstay') && G.turn && P(G, G.turn).ai) return [G.turn];
    return [];
  }

  /* ---------- 진행 드라이버: 시간 초과 · AI 행동 · 라운드 전환 ---------- */
  function drive(G, onChange) {
    const due = {};
    function step() {
      const now = G.clock();
      let changed = tick(G, now);
      const pend = pendingAI(G);
      const keyOf = (id) => `${id}@${G.round}:${G.phase}${G.phase === 'reveal' ? '' : ':' + G.seq}`;
      Object.keys(due).forEach((k) => { if (!pend.some((id) => k === keyOf(id))) delete due[k]; });
      pend.forEach((id) => {
        const k = keyOf(id);
        if (!due[k]) due[k] = now + 900 + Math.random() * 1800; // 사람처럼 약간 생각하는 시간
        else if (now >= due[k]) {
          delete due[k];
          const a = aiDecide(G, id);
          if (a && act(G, id, a).ok) changed = true;
        }
      });
      if (changed) onChange();
    }
    const timer = setInterval(step, 250);
    return { stop() { clearInterval(timer); }, step };
  }

  const HS = { MODES, DECK_COUNTS, DICE, newDeck, create, startRound, act, tick, view, legal, nextRound, standings, aiDecide, pendingAI, drive, sumOf, ROUND_END_MS };
  root.HS = HS;
  if (typeof module !== 'undefined') module.exports = HS;
})(typeof window !== 'undefined' ? window : globalThis);
