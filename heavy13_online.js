/* 무거운 13 온라인 진행 엔진 (DOM·네트워크 없음). 방장 브라우저가 돌리고 판정한다.
   라운드마다 ① 모두 동시에 카드+칩 제출(남의 제출은 공개 순서가 정해질 때까지 비밀) ② 정해진 순서대로 받침대에 올리기(패스 1회)
   를 14라운드 반복하고, 벌점이 적은 순서로 순위를 매긴다. AI·연결이 끊긴 사람(auto)은 자동으로 행동한다. */
(function (root) {
  'use strict';
  const H = root.Heavy13 || (typeof require !== 'undefined' ? require('./heavy13.js') : null);

  const TIMING = { SUBMIT_MS: 40000, PLACE_MS: 20000, AI_MS: 2200, BETWEEN_MS: 4500, END_MS: 6000 };

  function create(players, now, rng, opts) {
    rng = rng || Math.random;
    const ids = players.map((p) => p.id);
    const seats = ids.slice();
    for (let i = seats.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [seats[i], seats[j]] = [seats[j], seats[i]]; }
    const D = {
      H,
      T: Object.assign({}, TIMING, (opts && opts.timing) || {}),
      ids,
      names: {},
      ai: {},
      auto: {}, // AI이거나 연결이 끊긴 사람
      G: H.create(seats, seats[Math.floor(rng() * seats.length)]),
      P: null,
      phase: 'submit',
      subs: {},
      feed: [],
      deadline: 0,
      aiAt: 0,
      betweenAt: 0,
      over: false,
    };
    players.forEach((p) => { D.names[p.id] = p.name; D.ai[p.id] = !!p.ai; D.auto[p.id] = !!p.ai; });
    startRound(D, now);
    return D;
  }

  function startRound(D, now) {
    H.startRound(D.G);
    D.subs = {};
    D.P = null;
    D.phase = 'submit';
    D.deadline = now + D.T.SUBMIT_MS;
    D.ids.forEach((id) => { if (D.auto[id]) D.subs[id] = D.ai[id] ? H.aiSubmit(D.G, id) : H.randomSubmit(D.G, id); });
    if (D.ids.every((id) => D.subs[id])) beginPlace(D, now);
  }

  function beginPlace(D, now) {
    D.P = H.beginPlacement(D.G, D.subs);
    D.phase = 'place';
    pushFeed(D, { t: 'order', ids: D.P.order.slice(), round: D.G.round + 1 });
    armTurn(D, now);
  }

  function armTurn(D, now) {
    D.deadline = now + D.T.PLACE_MS;
    D.aiAt = now + D.T.AI_MS;
  }

  function pushFeed(D, e) { D.feed.push(e); if (D.feed.length > 6) D.feed.shift(); }

  function apply(D, id, act, now) {
    if (act.type === 'pass') {
      H.pass(D.G, D.P, id);
      pushFeed(D, { t: 'pass', id });
    } else {
      const ev = H.place(D.G, D.P, id, act.color);
      pushFeed(D, { t: 'place', id, color: ev.color, value: ev.value, exploded: ev.exploded, taken: ev.taken, total: ev.total });
    }
    advance(D, now);
  }

  function advance(D, now) {
    if (H.current(D.G, D.P)) return armTurn(D, now);
    H.endRound(D.G, D.P);
    D.phase = 'between';
    D.betweenAt = now + (H.finished(D.G) ? D.T.END_MS : D.T.BETWEEN_MS);
  }

  /** 사람의 행동. 반환 { ok } | { ok:false, err } */
  function act(D, id, a, now) {
    if (!D.ids.includes(id)) return { ok: false, err: '참가자가 아니에요' };
    if (D.over || !a) return { ok: false, err: '지금은 할 수 없어요' };
    if (a.type === 'submit') {
      if (D.phase !== 'submit') return { ok: false, err: '지금은 제출할 때가 아니에요' };
      if (D.subs[id]) return { ok: false, err: '이미 제출했어요' };
      if (!Number.isInteger(a.card) || !H.validSubmit(D.G, id, a.card, a.chip)) return { ok: false, err: '낼 수 없는 조합이에요' };
      D.subs[id] = { card: a.card, chip: a.chip };
      if (D.ids.every((x) => D.subs[x])) beginPlace(D, now);
      return { ok: true };
    }
    if (a.type === 'place' || a.type === 'pass') {
      if (D.phase !== 'place') return { ok: false, err: '지금은 올릴 때가 아니에요' };
      const cur = H.current(D.G, D.P);
      if (!cur || cur.id !== id) return { ok: false, err: '내 차례가 아니에요' };
      if (a.type === 'pass') {
        if (!cur.canPass) return { ok: false, err: '패스할 수 없어요' };
        apply(D, id, { type: 'pass' }, now);
        return { ok: true };
      }
      if (cur.chip === 'rainbow' && !H.COLORS.includes(a.color)) return { ok: false, err: '올릴 받침대를 골라 주세요' };
      apply(D, id, { type: 'place', color: a.color }, now);
      return { ok: true };
    }
    return { ok: false, err: '알 수 없는 행동' };
  }

  /** 연결이 끊긴 사람은 이후 자동으로 행동 */
  function setAuto(D, id) {
    if (D.over || !D.ids.includes(id) || D.auto[id]) return;
    D.auto[id] = true;
  }

  function tick(D, now) {
    if (D.over) return false;
    if (D.phase === 'submit') {
      let changed = false;
      D.ids.forEach((id) => {
        if (D.subs[id]) return;
        if (D.auto[id] || now >= D.deadline) { D.subs[id] = H.randomSubmit(D.G, id); changed = true; }
      });
      if (D.ids.every((id) => D.subs[id])) { beginPlace(D, now); return true; }
      return changed;
    }
    if (D.phase === 'place') {
      const cur = H.current(D.G, D.P);
      if (!cur) { advance(D, now); return true; }
      if ((D.auto[cur.id] && now >= D.aiAt) || now >= D.deadline) {
        apply(D, cur.id, H.aiAct(D.G, D.P, cur.id), now);
        return true;
      }
      return false;
    }
    if (D.phase === 'between' && now >= D.betweenAt) {
      if (H.finished(D.G)) { D.over = true; D.phase = 'done'; return true; }
      startRound(D, now);
      return true;
    }
    return false;
  }

  /** id 본인(또는 관전자)이 봐도 되는 정보 */
  function view(D, id, now) {
    const G = D.G, mine = D.ids.includes(id);
    const hand = mine ? G.hands[id] : null;
    let place = null;
    if (D.P && (D.phase === 'place' || D.phase === 'between' || D.phase === 'done')) {
      const cur = D.phase === 'place' ? H.current(G, D.P) : null;
      place = {
        rows: D.P.order.map((x) => {
          const s = D.P.subs[x];
          return { id: x, card: s.card, chip: s.chip, color: D.P.placedColor[x] || null, status: D.P.done[x] ? 'done' : cur && cur.id === x ? 'turn' : D.P.passed[x] ? 'pass' : 'wait' };
        }),
        cur: cur ? { id: cur.id, card: cur.card, chip: cur.chip, canPass: cur.canPass } : null,
      };
    }
    const timed = D.phase === 'submit' || D.phase === 'place';
    return {
      kind: 'heavy13',
      phase: D.phase,
      spectator: !mine,
      me: id,
      round: G.round,
      rounds: H.ROUNDS,
      set: Math.floor(Math.min(G.round, H.ROUNDS - 1) / H.SET) + 1,
      lead: G.lead,
      order: G.order.slice(),
      names: Object.assign({}, D.names),
      penalty: Object.assign({}, G.penalty),
      peds: { red: G.pedestals.red.slice(), green: G.pedestals.green.slice(), blue: G.pedestals.blue.slice() },
      hand: hand ? { cards: hand.cards.slice(), chips: Object.assign({}, hand.chips) } : null,
      submitted: D.phase === 'submit' ? Object.fromEntries(D.ids.map((x) => [x, !!D.subs[x]])) : null,
      place,
      feed: D.feed.slice(),
      left: timed ? Math.max(0, D.deadline - now) : 0,
      over: D.over,
    };
  }

  function summary(D) {
    const G = D.G;
    const order = D.ids.slice().sort((a, b) => G.penalty[a] - G.penalty[b] || G.lastPen[a] - G.lastPen[b]);
    return { game: 'heavy13', order, penalty: Object.assign({}, G.penalty) };
  }

  const api = { create, act, setAuto, tick, view, summary, TIMING };
  root.H13Online = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
