/* 벽바둑 온라인 진행 엔진 (DOM·네트워크 없음). 방장 브라우저가 돌리고 판정한다.
   2~3명이 말을 번갈아 놓은 뒤(배치), 말 하나를 움직이고 벽을 세우는 수를 반복한다.
   숨겨진 정보가 없어서 모두에게 같은 판을 보여 준다. AI·연결이 끊긴 사람(auto)은 자동으로 둔다. */
(function (root) {
  'use strict';
  const WG = root.Wallgo || (typeof require !== 'undefined' ? require('./wallgo.js') : null);

  const TIMING = { PLACE_MS: 30000, TURN_MS: 60000, AI_PLACE_MS: 1200, AI_TURN_MS: 2400, END_MS: 6000 };

  function create(players, now, rng, opts) {
    rng = rng || Math.random;
    const order = players.map((p) => p.id);
    for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
    const D = {
      T: Object.assign({}, TIMING, (opts && opts.timing) || {}),
      ids: players.map((p) => p.id),
      names: {},
      ai: {},
      auto: {},
      W: WG.create(order),
      last: null,
      deadline: 0,
      aiAt: 0,
      ended: false,
      endAt: 0,
      over: false,
    };
    players.forEach((p) => { D.names[p.id] = p.name; D.ai[p.id] = !!p.ai; D.auto[p.id] = !!p.ai; });
    arm(D, now);
    return D;
  }

  const actor = (D) => (D.W.over ? null : D.W.phase === 'place' ? D.W.seq[D.W.seqIdx].pid : D.W.order[D.W.turn]);

  function arm(D, now) {
    const place = D.W.phase === 'place';
    D.deadline = now + (place ? D.T.PLACE_MS : D.T.TURN_MS);
    D.aiAt = now + (place ? D.T.AI_PLACE_MS : D.T.AI_TURN_MS);
  }

  function endNow(D, now) { D.ended = true; D.endAt = now + D.T.END_MS; }

  function after(D, now) {
    if (D.W.over) endNow(D, now);
    else arm(D, now);
  }

  function doPlace(D, pid, r, c, now) {
    const type = D.W.seq[D.W.seqIdx].type;
    if (!WG.place(D.W, r, c)) return false;
    D.last = { pid, kind: 'place', r, c, type };
    after(D, now);
    return true;
  }

  function doTurn(D, pid, t, now) {
    const from = [t.piece.r, t.piece.c];
    WG.applyTurn(D.W, t);
    D.last = { pid, kind: 'turn', pieceId: t.piece.id, from, to: t.mv.to.slice(), wall: t.face === null ? null : WG.edgeKey(t.mv.to[0], t.mv.to[1], t.face), broke: t.mv.broke || null };
    after(D, now);
  }

  /** a = {type:'place', r, c} | {type:'turn', from:[r,c], to:[r,c], face:0..3|null}. 반환 { ok } | { ok:false, err } */
  function act(D, id, a, now) {
    const W = D.W;
    if (!D.ids.includes(id)) return { ok: false, err: '참가자가 아니에요' };
    if (D.over || D.ended || !a) return { ok: false, err: '지금은 할 수 없어요' };
    if (actor(D) !== id) return { ok: false, err: '내 차례가 아니에요' };
    const inb = (v) => Number.isInteger(v) && v >= 0 && v < WG.N;
    if (a.type === 'place') {
      if (W.phase !== 'place') return { ok: false, err: '지금은 말을 놓을 때가 아니에요' };
      if (!inb(a.r) || !inb(a.c) || WG.pieceAt(W, a.r, a.c)) return { ok: false, err: '놓을 수 없는 칸이에요' };
      doPlace(D, id, a.r, a.c, now);
      return { ok: true };
    }
    if (a.type === 'turn') {
      if (W.phase !== 'play') return { ok: false, err: '아직 말을 놓는 중이에요' };
      if (!Array.isArray(a.from) || !Array.isArray(a.to) || !inb(a.from[0]) || !inb(a.from[1]) || !inb(a.to[0]) || !inb(a.to[1])) return { ok: false, err: '잘못된 수예요' };
      const p = WG.pieceAt(W, a.from[0], a.from[1]);
      if (!p || p.owner !== id) return { ok: false, err: '내 말이 아니에요' };
      const mv = WG.moves(W, p).find((m) => m.to[0] === a.to[0] && m.to[1] === a.to[1]);
      if (!mv) return { ok: false, err: '갈 수 없는 칸이에요' };
      const walls = new Set(W.walls);
      if (mv.broke) walls.delete(mv.broke);
      const faces = WG.facesWith(walls, mv.to[0], mv.to[1]);
      const face = a.face === null || a.face === undefined ? null : a.face;
      if (faces.length ? !faces.includes(face) : face !== null) return { ok: false, err: '벽을 세울 수 없는 면이에요' };
      doTurn(D, id, { piece: p, mv, face }, now);
      return { ok: true };
    }
    return { ok: false, err: '알 수 없는 행동' };
  }

  function setAuto(D, id) {
    if (D.over || !D.ids.includes(id) || D.auto[id]) return;
    D.auto[id] = true;
  }

  /** 시간이 흐르며 생기는 일(AI·시간 초과·종료). 화면을 다시 보내야 하면 true */
  function tick(D, now) {
    if (D.over) return false;
    if (D.ended) {
      if (now < D.endAt) return false;
      D.over = true;
      return true;
    }
    const pid = actor(D);
    if (!pid) { endNow(D, now); return true; }
    const timeout = now >= D.deadline;
    if (!((D.auto[pid] && now >= D.aiAt) || timeout)) return false;
    const smart = D.auto[pid];
    if (D.W.phase === 'place') {
      let rc;
      if (smart) rc = WG.aiPlace(D.W, pid);
      else { const cells = WG.emptyCells(D.W); rc = cells[Math.floor(Math.random() * cells.length)]; }
      doPlace(D, pid, rc[0], rc[1], now);
    } else {
      const t = smart ? WG.aiTurn(D.W, pid) : WG.randomTurn(D.W, pid);
      if (t) doTurn(D, pid, t, now);
      else { WG.endTurn(D.W); after(D, now); }
    }
    return true;
  }

  function view(D, id, now) {
    const W = D.W;
    const a = WG.analyze(W);
    const place = W.phase === 'place' && !D.ended;
    return {
      kind: 'wallgo',
      phase: D.ended ? 'ended' : W.phase,
      spectator: !D.ids.includes(id),
      me: id,
      order: W.order.slice(),
      names: Object.assign({}, D.names),
      actor: actor(D),
      placeType: place ? W.seq[W.seqIdx].type : null,
      seqIdx: W.seqIdx,
      seqLen: W.seq.length,
      walls: Array.from(W.walls),
      pieces: W.pieces.map((p) => ({ id: p.id, owner: p.owner, type: p.type, r: p.r, c: p.c })),
      breaks: Object.assign({}, W.breaks),
      scores: Object.fromEntries(W.order.map((x) => [x, a.scores[x].score])),
      single: a.single,
      last: D.last,
      total: place ? D.T.PLACE_MS : D.T.TURN_MS,
      left: D.ended ? 0 : Math.max(0, D.deadline - now),
      over: D.over,
    };
  }

  function summary(D) {
    const a = WG.analyze(D.W);
    const order = D.ids.slice().sort((x, y) => a.scores[y].score - a.scores[x].score || a.scores[y].max - a.scores[x].max);
    return { game: 'wallgo', order, score: Object.fromEntries(D.ids.map((x) => [x, a.scores[x].score])), max: Object.fromEntries(D.ids.map((x) => [x, a.scores[x].max])), single: a.single };
  }

  const api = { create, act, setAuto, tick, view, summary, actor, TIMING };
  root.WGOnline = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
