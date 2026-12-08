/* 그라데이션 온라인 1:1 대결 엔진 (DOM·네트워크 없음).
   방장 브라우저가 이 엔진을 돌리며 판정하고, 참가자에게는 view()가 만든 "그 사람이 봐도 되는 정보"만 보낸다.
   시간은 now(ms)를 인자로 받는다. 'a'·'b'는 두 편, side[...]에 {id,name,ai,level}이 들어 있다. */
(function (root) {
  'use strict';
  const GE = root.Gradation || (typeof require !== 'undefined' ? require('./gradation.js') : null);
  const AI = root.GradAI || (typeof require !== 'undefined' ? require('./gradation_ai.js') : null);

  const ARRANGE_MS = 5 * 60 * 1000; // 숫자 배치 제한(규칙과 동일)
  const MOVE_MS = 45 * 1000; // 통 고르기 제한: 넘으면 무작위로 냄
  const AI_MIN_MS = 1200;
  const REVEAL_MS = 2600;
  const REMATCH_MS = 3000;

  const other = GE.other;
  const sideOf = (D, id) => (D.side.a.id === id ? 'a' : D.side.b.id === id ? 'b' : null);
  const unused = (G, s) => G.used[s].map((u, i) => (u ? -1 : i)).filter((i) => i >= 0);

  function create(a, b, now, rng) {
    const D = {
      side: { a: { id: a.id, name: a.name, ai: !!a.ai, level: a.level || 'normal' }, b: { id: b.id, name: b.name, ai: !!b.ai, level: b.level || 'normal' } },
      rng: rng || Math.random,
      phase: 'arrange',
      deadline: 0,
      aiAt: { a: 0, b: 0 },
      arr: { a: null, b: null },
      G: null,
      rec: null,
      until: 0,
      moveDeadline: 0,
      aiMoveAt: 0,
      games: 0, // 동점으로 다시 배치한 횟수 포함
      over: false,
      winnerSide: null,
      forfeit: null,
    };
    beginArrange(D, now);
    return D;
  }

  function beginArrange(D, now) {
    D.phase = 'arrange';
    D.G = null;
    D.rec = null;
    D.arr = { a: null, b: null };
    D.deadline = now + ARRANGE_MS;
    ['a', 'b'].forEach((s) => { D.aiAt[s] = now + 1500 + D.rng() * 3000; });
  }

  function mustAct(D) {
    return D.G.pending ? other(D.G.pending.who) : D.G.lead;
  }

  function setMoveClock(D, now) {
    D.moveDeadline = now + MOVE_MS;
    D.aiMoveAt = now + AI_MIN_MS + D.rng() * 600;
  }

  function startPlay(D, now) {
    D.G = GE.create(D.arr.a, D.arr.b, D.rng() < 0.5 ? 'a' : 'b');
    D.games++;
    D.phase = 'play';
    setMoveClock(D, now);
  }

  function doPick(D, s, bin, now) {
    const G = D.G;
    if (G.pending) {
      D.rec = GE.follow(G, bin);
      D.phase = 'reveal';
      D.until = now + REVEAL_MS;
    } else {
      GE.lead(G, s, bin);
      setMoveClock(D, now);
    }
  }

  /** 사람의 행동. 반환: { ok } 또는 { ok:false, err } */
  function act(D, id, a, now) {
    const s = sideOf(D, id);
    if (!s) return { ok: false, err: '참가자가 아니에요' };
    if (D.over || !a) return { ok: false, err: '이미 끝났어요' };
    if (a.type === 'arrange') {
      if (D.phase !== 'arrange') return { ok: false, err: '지금은 배치 시간이 아니에요' };
      if (D.arr[s]) return { ok: false, err: '이미 제출했어요' };
      const err = GE.validate(a.arr);
      if (err) return { ok: false, err };
      D.arr[s] = a.arr.slice();
      if (D.arr.a && D.arr.b) startPlay(D, now);
      return { ok: true };
    }
    if (a.type === 'pick') {
      if (D.phase !== 'play') return { ok: false, err: '지금은 고를 수 없어요' };
      if (mustAct(D) !== s) return { ok: false, err: '내 차례가 아니에요' };
      if (!Number.isInteger(a.bin) || a.bin < 0 || a.bin >= GE.BINS || D.G.used[s][a.bin]) return { ok: false, err: '이미 쓴 통이에요' };
      doPick(D, s, a.bin, now);
      return { ok: true };
    }
    return { ok: false, err: '알 수 없는 행동' };
  }

  function finish(D, w) {
    D.over = true;
    D.winnerSide = w;
    D.phase = 'done';
  }

  /** 접속이 끊긴 사람은 기권패 */
  function forfeit(D, id) {
    const s = sideOf(D, id);
    if (!s || D.over) return;
    D.forfeit = s;
    finish(D, other(s));
  }

  /** 시간이 흐를 때마다 호출: AI 행동, 제한 시간 처리, 장면 전환. 바뀐 게 있으면 true */
  function tick(D, now) {
    if (D.over) return false;
    let changed = false;
    if (D.phase === 'arrange') {
      ['a', 'b'].forEach((s) => {
        if (D.arr[s]) return;
        const p = D.side[s];
        if (p.ai && now >= D.aiAt[s]) { D.arr[s] = AI.arrange(p.level); changed = true; }
        else if (now >= D.deadline) { D.arr[s] = GE.randomArrangement(); changed = true; }
      });
      if (D.arr.a && D.arr.b) { startPlay(D, now); changed = true; }
    } else if (D.phase === 'play') {
      const s = mustAct(D);
      const p = D.side[s];
      if (p.ai && now >= D.aiMoveAt) {
        doPick(D, s, AI.choose(p.level, GE.viewFor(D.G, s)), now);
        changed = true;
      } else if (!p.ai && now >= D.moveDeadline) {
        const un = unused(D.G, s);
        doPick(D, s, un[Math.floor(D.rng() * un.length)], now);
        changed = true;
      }
    } else if (D.phase === 'reveal') {
      if (now >= D.until) {
        changed = true;
        D.rec = null;
        if (D.G.over) {
          const w = GE.winner(D.G);
          if (w) finish(D, w);
          else { D.phase = 'rematch'; D.until = now + REMATCH_MS; }
        } else {
          D.phase = 'play';
          setMoveClock(D, now);
        }
      }
    } else if (D.phase === 'rematch') {
      if (now >= D.until) { beginArrange(D, now); changed = true; }
    }
    return changed;
  }

  /** id 본인(또는 관전자)이 봐도 되는 정보만 담은 화면 데이터. 상대의 배치·낸 통의 숫자는 공개 전에는 절대 넣지 않는다. */
  function view(D, id, now) {
    const s = sideOf(D, id);
    const me = s || 'a';
    const op = other(me);
    const G = D.G;
    const colorOf = (bin) => GE.LEVEL[bin];
    const v = {
      kind: 'gradation',
      phase: D.phase,
      spectator: !s,
      names: { me: D.side[me].name, opp: D.side[op].name },
      left: Math.max(0, (D.phase === 'arrange' ? D.deadline : D.phase === 'play' ? D.moveDeadline : D.until) - now),
      arranged: { me: !!D.arr[me], opp: !!D.arr[op] },
      over: D.over,
      winner: D.winnerSide ? (D.winnerSide === me ? 'me' : 'opp') : null,
      forfeit: D.forfeit ? (D.forfeit === me ? 'me' : 'opp') : null,
      games: D.games,
    };
    if (G) {
      const left = [0, 0, 0, 0];
      GE.LEVEL.forEach((lv, i) => { if (!G.used[op][i]) left[lv]++; });
      const oppVisible = [left[0] >= 1, left[1] >= 1, left[2] >= 1, left[3] >= 1, left[2] >= 2, left[1] >= 2, left[0] >= 2];
      const toMe = (rec) => ({
        round: rec.round,
        my: rec.vals[me],
        opp: rec.vals[op],
        myBin: rec.bins[me],
        oppBin: rec.bins[op],
        winner: rec.winner === null ? null : rec.winner === me ? 'me' : 'opp',
      });
      v.round = G.round;
      v.rounds = GE.ROUNDS;
      v.iLead = G.lead === me;
      v.myArr = s ? G.arr[me].slice() : null; // 관전자에게는 배치를 보여 주지 않는다
      v.myUsed = G.used[me].slice();
      v.oppVisible = oppVisible;
      v.score = { me: G.score[me], opp: G.score[op] };
      v.pending = {
        me: G.pending && G.pending.who === me ? colorOf(G.pending.bin) : null,
        opp: G.pending && G.pending.who === op ? colorOf(G.pending.bin) : null,
      };
      v.myTurn = D.phase === 'play' && !D.over && s === mustAct(D);
      v.rec = D.rec ? toMe(D.rec) : null;
      v.history = G.history.map(toMe);
    }
    return v;
  }

  /** 대회 결과용 요약 */
  function summary(D) {
    const w = D.winnerSide, l = other(w);
    const G = D.G || { score: { a: 0, b: 0 }, history: [] };
    return {
      winnerId: D.side[w].id,
      loserId: D.side[l].id,
      score: { [D.side[w].id]: G.score[w], [D.side[l].id]: G.score[l] },
      forfeit: D.forfeit ? D.side[D.forfeit].id : null,
      history: G.history.map((h) => ({ round: h.round, [D.side.a.id]: h.vals.a, [D.side.b.id]: h.vals.b, winner: h.winner ? D.side[h.winner].id : null })),
    };
  }

  const api = { create, act, tick, view, forfeit, summary, mustAct, sideOf, ARRANGE_MS, MOVE_MS, REVEAL_MS };
  root.GradDuel = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
